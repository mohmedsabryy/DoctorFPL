import { fetchFixtures } from "@/lib/fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheSet } from "@/lib/fpl-cache";
import { fixtureIsFinished, type FplFixtures } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
import { invalidateLiveWindowScheduleCache } from "./live";
import { fixtureRow } from "./mappers";
import { fetchWithRetry } from "./retry";
import type { SyncCounts } from "./runner";
import { writeSnapshot } from "./snapshot";
import { runInWaves } from "./waves";

const WRITE_WAVE = 100;

/**
 * Warms `fixtures:gw:{gw}` for the gameweeks the app is about to show. The
 * current/next flags come from the mirror (bootstrap owns them), so before the
 * first bootstrap there is nothing to warm.
 */
async function warmFixtureCaches(fixtures: FplFixtures): Promise<number> {
  const gameweeks = await prisma.gameweek.findMany({
    where: { OR: [{ isCurrent: true }, { isNext: true }] },
    select: { id: true },
  });

  for (const { id } of gameweeks) {
    const forGameweek = fixtures
      .filter((fixture) => fixture.event === id)
      .map((fixture) => ({
        ...fixture,
        finished: fixtureIsFinished(fixture),
      }));
    await cacheSet(
      CACHE_KEYS.fixtures(id),
      forGameweek,
      CACHE_TTL_SECONDS.fixtures
    );
  }

  return gameweeks.length;
}

/**
 * Mirrors the fixtures endpoint into Postgres using diff-only writes with
 * `select: { id: true }`, snapshots it, and warms the current + next gameweek
 * caches. Requires bootstrap to have run at least once.
 */
export async function syncFixtures(): Promise<SyncCounts> {
  const result = await fetchWithRetry(fetchFixtures);
  if (!result.ok) {
    throw new Error(`fixtures fetch failed: ${result.reason}`);
  }

  const existing = await prisma.fixture.findMany({
    select: {
      id: true,
      gameweekId: true,
      kickoffTime: true,
      started: true,
      finished: true,
      homeScore: true,
      awayScore: true,
      teamHDifficulty: true,
      teamADifficulty: true,
    },
  });
  const existingMap = new Map(existing.map((f) => [f.id, f]));

  const rowsToWrite = result.data
    .map((fixture) => fixtureRow(fixture))
    .filter((row) => {
      const cur = existingMap.get(row.id);
      if (!cur) return true;
      const curKo = cur.kickoffTime ? cur.kickoffTime.getTime() : null;
      const nextKo = row.kickoffTime ? row.kickoffTime.getTime() : null;
      return (
        cur.gameweekId !== row.gameweekId ||
        curKo !== nextKo ||
        cur.started !== row.started ||
        cur.finished !== row.finished ||
        cur.homeScore !== row.homeScore ||
        cur.awayScore !== row.awayScore ||
        cur.teamHDifficulty !== row.teamHDifficulty ||
        cur.teamADifficulty !== row.teamADifficulty
      );
    });

  if (rowsToWrite.length > 0) {
    await runInWaves(rowsToWrite, WRITE_WAVE, (row) =>
      prisma.fixture.upsert({
        where: { id: row.id },
        create: row,
        update: row,
        select: { id: true },
      })
    );
  }

  await writeSnapshot("fixtures", result.data);
  const [warmed] = await Promise.all([
    warmFixtureCaches(result.data),
    invalidateLiveWindowScheduleCache(),
  ]);

  return {
    fixtures: result.data.length,
    fixturesUpdated: rowsToWrite.length,
    warmed,
  };
}
