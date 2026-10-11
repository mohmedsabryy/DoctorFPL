import { fetchFixtures } from "@/lib/fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheSet } from "@/lib/fpl-cache";
import { fixtureIsFinished, type FplFixtures } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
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
 * Mirrors the fixtures endpoint into Postgres, snapshots it, and warms the
 * current + next gameweek caches. Requires bootstrap to have run at least once
 * (teams and gameweeks are FK dependencies).
 */
export async function syncFixtures(): Promise<SyncCounts> {
  const result = await fetchWithRetry(fetchFixtures);
  if (!result.ok) {
    throw new Error(`fixtures fetch failed: ${result.reason}`);
  }

  await runInWaves(result.data, WRITE_WAVE, (fixture) => {
    const row = fixtureRow(fixture);
    return prisma.fixture.upsert({
      where: { id: row.id },
      create: row,
      update: row,
    });
  });

  await writeSnapshot("fixtures", result.data);
  const warmed = await warmFixtureCaches(result.data);

  return { fixtures: result.data.length, warmed };
}
