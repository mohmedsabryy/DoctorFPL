import { revalidateTag } from "next/cache";
import { fetchBootstrap, fetchFixtures } from "@/lib/fpl-api";
import { CACHE_KEYS, tryAcquireLock } from "@/lib/fpl-cache";
import { prisma } from "@/lib/prisma";
import { fixtureRow, gameweekRow, playerRow } from "@/server/sync/mappers";
import { syncMissingPlayerGameweekStats } from "@/server/sync/player-gw-stats";
import {
  recordDetectedPriceChanges,
  type DetectedPriceChangeInput,
} from "@/server/sync/price-changes";
import { runInWaves } from "@/server/sync/waves";
import { TAGS } from "./cache";
import { dispatchOfficialPriceChangesBroadcast } from "./social-notifications";

const BG_PLAYERS_SYNC_TTL_SECONDS = 60 * 60;
const DIFF_WAVE_SIZE = 80;

/**
 * Fast, diff-only self-healing background sync for `/players` (`after()`).
 *
 * Designed specifically for Vercel Serverless `after()` execution limits:
 * fetches `/bootstrap-static/` + `/fixtures/`, compares against current mirror
 * rows, and writes ONLY changed gameweeks, fixtures, and players (avoiding
 * redundant 1,000+ unchanged upserts and multi-MB JSONB snapshots).
 */
export async function triggerPlayersBackgroundSync(): Promise<void> {
  const locked = await tryAcquireLock(
    CACHE_KEYS.playersBgSyncLock(),
    BG_PLAYERS_SYNC_TTL_SECONDS
  );
  if (!locked) return;

  try {
    const [bootRes, fixRes] = await Promise.all([
      fetchBootstrap(),
      fetchFixtures(),
    ]);

    if (bootRes.ok) {
      const [dbGws, dbPlayers] = await Promise.all([
        prisma.gameweek.findMany({
          select: {
            id: true,
            finished: true,
            dataChecked: true,
            isCurrent: true,
            isNext: true,
          },
        }),
        prisma.player.findMany({
          select: {
            id: true,
            nowCost: true,
            costChangeEvent: true,
            status: true,
            chanceOfPlaying: true,
            news: true,
            totalPoints: true,
            eventPoints: true,
            minutes: true,
          },
        }),
      ]);

      const gwMap = new Map(dbGws.map((g) => [g.id, g]));
      const changedEvents = bootRes.data.events.filter((ev) => {
        const cur = gwMap.get(ev.id);
        if (!cur) return true;
        return (
          cur.finished !== Boolean(ev.finished) ||
          cur.dataChecked !== Boolean(ev.data_checked) ||
          cur.isCurrent !== Boolean(ev.is_current) ||
          cur.isNext !== Boolean(ev.is_next)
        );
      });

      if (changedEvents.length > 0) {
        await runInWaves(changedEvents, DIFF_WAVE_SIZE, (ev) => {
          const row = gameweekRow(ev);
          return prisma.gameweek.upsert({
            where: { id: row.id },
            create: row,
            update: row,
            select: { id: true },
          });
        });
      }

      const playerMap = new Map(dbPlayers.map((p) => [p.id, p]));
      const activeEvent =
        bootRes.data.events.find((e) => e.is_current) ??
        bootRes.data.events.find((e) => e.is_next) ??
        null;
      const detectedPriceChanges: DetectedPriceChangeInput[] = [];
      for (const el of bootRes.data.elements) {
        const cur = playerMap.get(el.id);
        if (cur && cur.nowCost > 0 && cur.nowCost !== el.now_cost) {
          detectedPriceChanges.push({
            playerId: el.id,
            oldCost: cur.nowCost,
            newCost: el.now_cost,
          });
        }
      }
      const changedPlayers = bootRes.data.elements.filter((el) => {
        const cur = playerMap.get(el.id);
        if (!cur) return true;

        return (
          cur.totalPoints !== el.total_points ||
          cur.eventPoints !== el.event_points ||
          cur.minutes !== el.minutes ||
          cur.nowCost !== el.now_cost ||
          cur.costChangeEvent !== el.cost_change_event ||
          cur.status !== el.status ||
          cur.chanceOfPlaying !== el.chance_of_playing_next_round ||
          (cur.news ?? "") !== (el.news ?? "").trim()
        );
      });

      if (changedPlayers.length > 0) {
        await runInWaves(changedPlayers, DIFF_WAVE_SIZE, (el) => {
          const row = playerRow(el);
          return prisma.player.upsert({
            where: { id: row.id },
            create: row,
            update: row,
            select: { id: true },
          });
        });
      }

      if (detectedPriceChanges.length > 0) {
        const recorded = await recordDetectedPriceChanges(
          detectedPriceChanges,
          activeEvent?.id ?? null
        );
        if (recorded > 0) {
          await dispatchOfficialPriceChangesBroadcast().catch((err) => {
            console.error("[players-sync] price Telegram dispatch failed:", err);
          });
        }
      }

      await prisma.syncRun.create({
        data: {
          job: "bootstrap",
          status: "SUCCESS",
          finishedAt: new Date(),
        },
        select: { id: true },
      });

      try {
        revalidateTag(TAGS.bootstrap);
      } catch {
        // Safe outside Next request context.
      }
    }

    if (fixRes.ok) {
      const dbFixtures = await prisma.fixture.findMany({
        select: {
          id: true,
          gameweekId: true,
          started: true,
          finished: true,
          homeScore: true,
          awayScore: true,
        },
      });
      const fixMap = new Map(dbFixtures.map((f) => [f.id, f]));
      const changedFixtures = fixRes.data.filter((fx) => {
        const mapped = fixtureRow(fx);
        const cur = fixMap.get(mapped.id);
        if (!cur) return true;
        return (
          cur.gameweekId !== mapped.gameweekId ||
          Boolean(cur.started) !== Boolean(mapped.started) ||
          cur.finished !== mapped.finished ||
          cur.homeScore !== mapped.homeScore ||
          cur.awayScore !== mapped.awayScore
        );
      });

      if (changedFixtures.length > 0) {
        await runInWaves(changedFixtures, DIFF_WAVE_SIZE, (fx) => {
          const row = fixtureRow(fx);
          return prisma.fixture.upsert({
            where: { id: row.id },
            create: row,
            update: row,
            select: { id: true },
          });
        });
      }

      await prisma.syncRun.create({
        data: {
          job: "fixtures",
          status: "SUCCESS",
          finishedAt: new Date(),
        },
        select: { id: true },
      });

      try {
        revalidateTag(TAGS.fixtures);
      } catch {
        // Safe outside Next request context.
      }
    }

    const syncedStats = await syncMissingPlayerGameweekStats(3);
    if (syncedStats > 0) {
      try {
        revalidateTag(TAGS.bootstrap);
      } catch {
        // Safe outside Next request context.
      }
    }
  } catch (error) {
    console.error("[players-sync] diff background refresh failed", error);
  }
}
