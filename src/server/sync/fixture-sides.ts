import { fetchElementSummary } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { writeSnapshot } from "./snapshot";

type FixtureRef = { id: number; homeTeamId: number; awayTeamId: number };
type VerifiedSideRow = [playerId: number, fixtureId: number, wasHome: boolean];

/**
 * Matches a single fixture inside an FPL element-summary history array and returns
 * the verified `was_home` side when both fixture ID and opponent ID agree.
 */
export function verifiedSide(
  fixture: FixtureRef,
  history: unknown[]
): boolean | undefined {
  for (const item of history) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (row.fixture !== fixture.id || typeof row.was_home !== "boolean") continue;
    const expectedOpponent = row.was_home ? fixture.awayTeamId : fixture.homeTeamId;
    if (row.opponent_team === expectedOpponent) return row.was_home;
  }
  return undefined;
}

/**
 * Resolves and caches historical home/away club attribution for players who moved
 * between Premier League clubs mid-season so their prior-club xG never contaminates
 * the wrong side. Fetches at most 10 ambiguous players per 6-hour window.
 */
export async function refreshFixtureSides(
  fixtures: ReadonlyArray<FixtureRef>
): Promise<void> {
  const endpoint = "planner/fixture-sides";
  const last = await prisma.rawFplSnapshot.findFirst({
    where: { endpoint },
    orderBy: { fetchedAt: "desc" },
    select: { payload: true, fetchedAt: true },
  });
  if (last && Date.now() - last.fetchedAt.getTime() < 6 * 3_600_000) return;

  const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
  const sides: VerifiedSideRow[] = [];
  const known = new Set<string>();

  if (Array.isArray(last?.payload)) {
    for (const row of last.payload) {
      if (
        Array.isArray(row) &&
        typeof row[0] === "number" &&
        typeof row[1] === "number" &&
        typeof row[2] === "boolean" &&
        fixtureById.has(row[1])
      ) {
        sides.push([row[0], row[1], row[2]]);
        known.add(`${row[0]}/${row[1]}`);
      }
    }
  }

  const appearances = await prisma.playerGameweekStat.findMany({
    where: { minutes: { gt: 0 } },
    select: {
      playerId: true,
      fixtureId: true,
      player: { select: { teamId: true } },
    },
  });

  const missingByPlayer = new Map<number, FixtureRef[]>();
  for (const row of appearances) {
    const fx = fixtureById.get(row.fixtureId);
    if (
      !fx ||
      row.player.teamId === fx.homeTeamId ||
      row.player.teamId === fx.awayTeamId ||
      known.has(`${row.playerId}/${fx.id}`)
    ) {
      continue;
    }
    const list = missingByPlayer.get(row.playerId) ?? [];
    list.push(fx);
    missingByPlayer.set(row.playerId, list);
  }

  if (missingByPlayer.size === 0 && last) return;

  for (const [playerId, group] of [...missingByPlayer].slice(0, 10)) {
    const res = await fetchElementSummary(playerId);
    if (!res.ok) continue;
    for (const fx of group) {
      const wasHome = verifiedSide(fx, res.data.history);
      if (wasHome !== undefined) {
        sides.push([playerId, fx.id, wasHome]);
      }
    }
  }

  await writeSnapshot(endpoint, sides);
}
