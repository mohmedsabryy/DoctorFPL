import { fetchBootstrap } from "@/lib/fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheSet } from "@/lib/fpl-cache";
import { prisma } from "@/lib/prisma";
import { gameweekRow, playerRow, positionRow, teamRow } from "./mappers";
import { syncMissingPlayerGameweekStats } from "./player-gw-stats";
import { fetchWithRetry } from "./retry";
import type { SyncCounts } from "./runner";
import { writeSnapshot } from "./snapshot";
import { runInWaves } from "./waves";

const WRITE_WAVE = 100;

/**
 * Mirrors bootstrap-static into Postgres, snapshots the payload for fallback,
 * and warms `bootstrap:current`.
 *
 * FK order is load-bearing: positions and teams must exist before players.
 * Writes go out in waves of concurrent upserts (see waves.ts for why).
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
    });
  });

  await runInWaves(teams, WRITE_WAVE, (team) => {
    const row = teamRow(team);
    return prisma.team.upsert({
      where: { id: row.id },
      create: row,
      update: row,
    });
  });

  await runInWaves(events, WRITE_WAVE, (event) => {
    const row = gameweekRow(event);
    return prisma.gameweek.upsert({
      where: { id: row.id },
      create: row,
      update: row,
    });
  });

  await runInWaves(elements, WRITE_WAVE, (element) => {
    const row = playerRow(element);
    return prisma.player.upsert({
      where: { id: row.id },
      create: row,
      update: row,
    });
  });

  await writeSnapshot("bootstrap-static", result.data);
  await cacheSet(CACHE_KEYS.bootstrap(), result.data, CACHE_TTL_SECONDS.bootstrap);
  const gwStatRows = await syncMissingPlayerGameweekStats(6);

  return {
    positions: element_types.length,
    teams: teams.length,
    gameweeks: events.length,
    players: elements.length,
    gwStatRows,
  };
}
