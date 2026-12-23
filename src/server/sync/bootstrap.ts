import { fetchBootstrap } from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheDel,
  cacheSet,
} from "@/lib/fpl-cache";
import { prisma } from "@/lib/prisma";
import { dispatchOfficialPriceChangesBroadcast } from "@/server/services/social-notifications";
import { invalidateLiveWindowScheduleCache } from "./live";
import { gameweekRow, playerRow, positionRow, teamRow } from "./mappers";
import { syncMissingPlayerGameweekStats } from "./player-gw-stats";
import {
  recordDetectedPriceChanges,
  type DetectedPriceChangeInput,
} from "./price-changes";
import { fetchWithRetry } from "./retry";
import type { SyncCounts } from "./runner";
import { writeSnapshot } from "./snapshot";
import { runInWaves } from "./waves";

const WRITE_WAVE = 100;

function decEq(
  existing: { toString(): string } | number | null,
  incoming: { toString(): string } | number | null
): boolean {
  if (existing === null && incoming === null) return true;
  if (existing === null || incoming === null) return false;
  return Math.abs(Number(existing.toString()) - Number(incoming.toString())) < 1e-4;
}

/**
 * Mirrors bootstrap-static into Postgres using diff-only writes with minimal
 * `select: { id: true }` projections (avoiding multi-MB `RETURNING *` egress),
 * snapshots the payload for fallback, and warms `bootstrap:current`.
 */
export async function syncBootstrap(): Promise<SyncCounts> {
  const result = await fetchWithRetry(fetchBootstrap);
  if (!result.ok) {
    throw new Error(`bootstrap-static fetch failed: ${result.reason}`);
  }

  const { elements, teams, element_types, events } = result.data;

  await runInWaves(element_types, WRITE_WAVE, (type) => {
    const row = positionRow(type);
    return prisma.position.upsert({
      where: { id: row.id },
      create: row,
      update: row,
      select: { id: true },
    });
  });

  await runInWaves(teams, WRITE_WAVE, (team) => {
    const row = teamRow(team);
    return prisma.team.upsert({
      where: { id: row.id },
      create: row,
      update: row,
      select: { id: true },
    });
  });

  await runInWaves(events, WRITE_WAVE, (event) => {
    const row = gameweekRow(event);
    return prisma.gameweek.upsert({
      where: { id: row.id },
      create: row,
      update: row,
      select: { id: true },
    });
  });

  const existingPlayers = await prisma.player.findMany({
    select: {
      id: true,
      teamId: true,
      raw: true,
      positionId: true,
      nowCost: true,
      costChangeEvent: true,
      costChangeStart: true,
      status: true,
      chanceOfPlaying: true,
      news: true,
      totalPoints: true,
      eventPoints: true,
      minutes: true,
      goalsScored: true,
      assists: true,
      cleanSheets: true,
      bonus: true,
      bps: true,
      form: true,
      selectedByPercent: true,
      expectedGoals: true,
      expectedAssists: true,
    },
  });
  const existingMap = new Map(existingPlayers.map((p) => [p.id, p]));
  const activeEvent =
    events.find((e) => e.is_current) ?? events.find((e) => e.is_next) ?? null;
  const detectedPriceChanges: DetectedPriceChangeInput[] = [];

  for (const el of elements) {
    const cur = existingMap.get(el.id);
    if (cur && cur.nowCost > 0 && cur.nowCost !== el.now_cost) {
      detectedPriceChanges.push({
        playerId: el.id,
        oldCost: cur.nowCost,
        newCost: el.now_cost,
      });
    }
  }

  const playersToWrite = elements
    .map((el) => playerRow(el))
    .filter((row) => {
      const cur = existingMap.get(row.id);
      if (!cur) return true;
      const prevRaw = cur.raw as Record<string, unknown> | null;
      const nextRaw = row.raw as Record<string, unknown>;
      return (
        prevRaw?.defensive_contribution !== nextRaw.defensive_contribution ||
        prevRaw?.starts !== nextRaw.starts ||
        cur.teamId !== row.teamId ||
        cur.positionId !== row.positionId ||
        cur.nowCost !== row.nowCost ||
        cur.costChangeEvent !== row.costChangeEvent ||
        cur.costChangeStart !== row.costChangeStart ||
        cur.status !== row.status ||
        cur.chanceOfPlaying !== row.chanceOfPlaying ||
        (cur.news ?? "") !== (row.news ?? "") ||
        cur.totalPoints !== row.totalPoints ||
        cur.eventPoints !== row.eventPoints ||
        cur.minutes !== row.minutes ||
        cur.goalsScored !== row.goalsScored ||
        cur.assists !== row.assists ||
        cur.cleanSheets !== row.cleanSheets ||
        cur.bonus !== row.bonus ||
        cur.bps !== row.bps ||
        !decEq(cur.form, row.form) ||
        !decEq(cur.selectedByPercent, row.selectedByPercent) ||
        !decEq(cur.expectedGoals, row.expectedGoals) ||
        !decEq(cur.expectedAssists, row.expectedAssists)
      );
    });

  if (playersToWrite.length > 0) {
    await runInWaves(playersToWrite, WRITE_WAVE, (row) =>
      prisma.player.upsert({
        where: { id: row.id },
        create: row,
        update: row,
        select: { id: true },
      })
    );
  }

  const priceChangesRecorded = await recordDetectedPriceChanges(
    detectedPriceChanges,
    activeEvent?.id ?? null
  );

  if (priceChangesRecorded > 0) {
    await dispatchOfficialPriceChangesBroadcast().catch((err) => {
      console.error("[bootstrap] official price Telegram dispatch failed:", err);
    });
  }

  await writeSnapshot("bootstrap-static", result.data);
  await Promise.all([
    cacheSet(CACHE_KEYS.bootstrap(), result.data, CACHE_TTL_SECONDS.bootstrap),
    cacheDel(CACHE_KEYS.nextDeadlineMeta()),
    invalidateLiveWindowScheduleCache(),
  ]);
  const gwStatRows = await syncMissingPlayerGameweekStats(6);

  return {
    positions: element_types.length,
    teams: teams.length,
    gameweeks: events.length,
    players: elements.length,
    playersUpdated: playersToWrite.length,
    priceChangesRecorded,
    gwStatRows,
  };
}
