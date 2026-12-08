import { fetchEventLive } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";

type ExplainStatItem = {
  identifier?: string;
  points?: number;
  value?: number;
};

type ExplainFixtureEntry = {
  fixture?: number;
  stats?: ExplainStatItem[];
};

function parseDecOrZero(raw: string | number | undefined | null): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readExplainVal(
  stats: ReadonlyArray<ExplainStatItem>,
  id: string
): number {
  let sum = 0;
  for (const s of stats) {
    if (s.identifier === id && typeof s.value === "number") {
      sum += s.value;
    }
  }
  return sum;
}

function readExplainPtsSum(stats: ReadonlyArray<ExplainStatItem>): number {
  let sum = 0;
  for (const s of stats) {
    if (typeof s.points === "number") {
      sum += s.points;
    }
  }
  return sum;
}

/**
 * Self-healing sync of finished Gameweeks into `player_gameweek_stats` (`GW 1..current`).
 *
 * Powers the EWMA time-series trajectory, anti-fluke regression, returning-star
 * detection, and sparklines across `/planner` and `/players` automatically
 * after every finished Premier League Gameweek.
 */
export async function syncMissingPlayerGameweekStats(
  maxGwsPerRun = 4
): Promise<number> {
  // Lightweight check first: avoid loading 674 players + 380 fixtures when all finished GWs are already synced
  const [allGws, existingGwGroups, unfinishedGwGroups] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: { id: true, finished: true, dataChecked: true },
    }),
    prisma.playerGameweekStat.groupBy({
      by: ["gameweekId"],
      _count: { _all: true },
    }),
    prisma.fixture.groupBy({
      by: ["gameweekId", "finished"],
      where: { gameweekId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const gwFixtureCounts = new Map<number, { total: number; finished: number }>();
  for (const grp of unfinishedGwGroups) {
    if (grp.gameweekId === null) continue;
    const prev = gwFixtureCounts.get(grp.gameweekId) ?? { total: 0, finished: 0 };
    gwFixtureCounts.set(grp.gameweekId, {
      total: prev.total + grp._count._all,
      finished: prev.finished + (grp.finished ? grp._count._all : 0),
    });
  }

  const finishedGws = allGws.filter((gw) => {
    if (gw.finished) return true;
    const fc = gwFixtureCounts.get(gw.id);
    return Boolean(fc && fc.total > 0 && fc.finished === fc.total);
  });

  if (finishedGws.length === 0) return 0;

  const syncedCounts = new Map<number, number>(
    existingGwGroups.map((g) => [g.gameweekId, g._count._all])
  );

  const missingGwIds = finishedGws
    .filter((gw) => (syncedCounts.get(gw.id) ?? 0) < 50)
    .map((gw) => gw.id)
    .slice(0, Math.max(1, maxGwsPerRun));

  if (missingGwIds.length === 0) return 0;

  const [players, fixtures] = await Promise.all([
    prisma.player.findMany({
      select: { id: true, teamId: true, nowCost: true },
    }),
    prisma.fixture.findMany({
      where: { gameweekId: { in: missingGwIds } },
      select: {
        id: true,
        gameweekId: true,
        homeTeamId: true,
        awayTeamId: true,
      },
    }),
  ]);

  if (players.length === 0) return 0;

  const playerMap = new Map(players.map((p) => [p.id, p]));
  const validFixtureIds = new Set(fixtures.map((f) => f.id));
  const clubFixtureInGw = new Map<string, number>();
  for (const fx of fixtures) {
    if (fx.gameweekId === null) continue;
    clubFixtureInGw.set(`${fx.gameweekId}:${fx.homeTeamId}`, fx.id);
    clubFixtureInGw.set(`${fx.gameweekId}:${fx.awayTeamId}`, fx.id);
  }

  let totalInserted = 0;

  for (const gwId of missingGwIds) {
    const liveRes = await fetchEventLive(gwId);
    if (!liveRes.ok) continue;

    const batch: Array<{
      playerId: number;
      gameweekId: number;
      fixtureId: number;
      minutes: number;
      points: number;
      bps: number;
      bonus: number;
      goals: number;
      assists: number;
      cleanSheet: boolean;
      goalsConceded: number;
      defcon: number;
      expectedGoals: number;
      expectedAssists: number;
      value: number;
      selected: null;
    }> = [];

    for (const el of liveRes.data.elements) {
      const pMeta = playerMap.get(el.id);
      if (!pMeta) continue;

      const st = el.stats;
      const totalMins = st.minutes ?? 0;
      const totalPts = st.total_points ?? 0;
      if (totalMins <= 0 && totalPts === 0) continue;

      const rawExplain = Array.isArray(el.explain)
        ? (el.explain as ExplainFixtureEntry[])
        : [];
      const validExplains = rawExplain.filter(
        (ex) =>
          typeof ex.fixture === "number" && validFixtureIds.has(ex.fixture)
      );

      const totalXg = parseDecOrZero(st.expected_goals);
      const totalXa = parseDecOrZero(st.expected_assists);

      if (validExplains.length <= 1) {
        const fallbackFxId =
          validExplains[0]?.fixture ??
          clubFixtureInGw.get(`${gwId}:${pMeta.teamId}`);
        if (!fallbackFxId || !validFixtureIds.has(fallbackFxId)) continue;

        batch.push({
          playerId: el.id,
          gameweekId: gwId,
          fixtureId: fallbackFxId,
          minutes: totalMins,
          points: totalPts,
          bps: st.bps ?? 0,
          bonus: st.bonus ?? 0,
          goals: st.goals_scored ?? 0,
          assists: st.assists ?? 0,
          cleanSheet: (st.clean_sheets ?? 0) > 0,
          goalsConceded: st.goals_conceded ?? 0,
          defcon: st.defensive_contribution ?? 0,
          expectedGoals: Math.round(totalXg * 100) / 100,
          expectedAssists: Math.round(totalXa * 100) / 100,
          value: pMeta.nowCost,
          selected: null,
        });
      } else {
        // Multi-fixture (Double / Triple GW) per-match attribution
        for (const ex of validExplains) {
          const fxId = ex.fixture!;
          const exStats = Array.isArray(ex.stats) ? ex.stats : [];
          const fxMins = readExplainVal(exStats, "minutes");
          const fxPts = readExplainPtsSum(exStats);
          if (fxMins <= 0 && fxPts === 0) continue;

          const share =
            totalMins > 0
              ? Math.min(1, Math.max(0, fxMins / totalMins))
              : 1 / validExplains.length;

          batch.push({
            playerId: el.id,
            gameweekId: gwId,
            fixtureId: fxId,
            minutes: fxMins,
            points: fxPts,
            bps: Math.round((st.bps ?? 0) * share),
            bonus: readExplainVal(exStats, "bonus"),
            goals: readExplainVal(exStats, "goals_scored"),
            assists: readExplainVal(exStats, "assists"),
            cleanSheet: readExplainVal(exStats, "clean_sheets") > 0,
            goalsConceded: readExplainVal(exStats, "goals_conceded"),
            defcon: readExplainVal(exStats, "defensive_contribution"),
            expectedGoals: Math.round(totalXg * share * 100) / 100,
            expectedAssists: Math.round(totalXa * share * 100) / 100,
            value: pMeta.nowCost,
            selected: null,
          });
        }
      }
    }

    if (batch.length > 0) {
      const created = await prisma.playerGameweekStat.createMany({
        data: batch,
        skipDuplicates: true,
      });
      totalInserted += created.count;
    }
  }

  return totalInserted;
}
