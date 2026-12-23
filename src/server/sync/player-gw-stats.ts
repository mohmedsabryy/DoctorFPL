import { fetchEventLive } from "@/lib/fpl-api";
import type { FplEventLive } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
import { refreshFixtureSides } from "./fixture-sides";
import { writeSnapshot } from "./snapshot";
import { runInWaves } from "./waves";

const UPDATE_WAVE = 80;
/** Snapshot fallback is only trusted once fetched >= 115 min after latest target kickoff. */
const SNAPSHOT_POST_KICKOFF_MS = 115 * 60_000;

type ExplainStatItem = {
  identifier?: string;
  points?: number;
  value?: number;
};

type ExplainFixtureEntry = {
  fixture?: number;
  stats?: ExplainStatItem[];
};

type StatBatchRow = {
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
  defcon: number | null;
  expectedGoals: number | null;
  expectedAssists: number | null;
  value: number;
  selected: null;
};

function parseDecNullable(raw: string | number | undefined | null): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim().length > 0) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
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

function isLivePayload(value: unknown): value is FplEventLive {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { elements?: unknown }).elements)
  );
}

async function resolveEventLiveForFinishedFixtures(
  gwId: number,
  latestTargetKickoffMs: number | null
): Promise<{ data: FplEventLive; official: boolean } | null> {
  const liveRes = await fetchEventLive(gwId);
  if (liveRes.ok && liveRes.data.elements.length > 0) {
    return { data: liveRes.data, official: true };
  }

  const snap = await prisma.rawFplSnapshot.findFirst({
    where: { endpoint: `event/${gwId}/live` },
    orderBy: { fetchedAt: "desc" },
    select: { fetchedAt: true, payload: true },
  });
  if (!snap || !isLivePayload(snap.payload)) return null;

  if (
    latestTargetKickoffMs !== null &&
    snap.fetchedAt.getTime() < latestTargetKickoffMs + SNAPSHOT_POST_KICKOFF_MS
  ) {
    return null;
  }

  return { data: snap.payload, official: false };
}

/**
 * Self-healing per-fixture sync of finished Premier League matches into
 * `player_gameweek_stats`.
 *
 * Syncs finished fixtures immediately (even while later matches in the same
 * Gameweek — such as Monday Night Football — are still pending), and refreshes
 * any recently synced fixture once official FPL bonus points are confirmed
 * (`_sum.bonus > 0`), preventing stale prior-GW data across `/lineups`,
 * `/players`, and `/planner`.
 */
export async function syncMissingPlayerGameweekStats(
  maxGwsPerRun = 4
): Promise<number> {
  const [finishedFixtures, existingFxGroups] = await Promise.all([
    prisma.fixture.findMany({
      where: {
        finished: true,
        gameweekId: { not: null },
      },
      select: {
        id: true,
        gameweekId: true,
        homeTeamId: true,
        awayTeamId: true,
        kickoffTime: true,
      },
    }),
    prisma.playerGameweekStat.groupBy({
      by: ["fixtureId"],
      _count: { _all: true },
      _sum: { bonus: true },
    }),
  ]);

  if (finishedFixtures.length === 0) return 0;

  // Periodically reconcile the last 5 GWs against official FPL feeds so late Opta
  // xG / xA / DEFCON / bonus corrections land automatically in Postgres.
  const recentGwIds = [
    ...new Set(
      finishedFixtures.flatMap((f) => (f.gameweekId !== null ? [f.gameweekId] : []))
    ),
  ]
    .sort((a, b) => b - a)
    .slice(0, 5);
  const reviewSnaps = await prisma.rawFplSnapshot.findMany({
    where: { endpoint: { in: recentGwIds.map((id) => `planner/review/${id}`) } },
    select: { endpoint: true, fetchedAt: true },
    orderBy: { fetchedAt: "asc" },
  });
  const reviewedAtByEndpoint = new Map(
    reviewSnaps.map((r) => [r.endpoint, r.fetchedAt.getTime()])
  );
  const dueReconcileGws = new Set(
    recentGwIds.filter((id, idx) => {
      const lastMs = reviewedAtByEndpoint.get(`planner/review/${id}`);
      const windowHours = idx < 2 ? 6 : 24;
      return !lastMs || Date.now() - lastMs >= windowHours * 3_600_000;
    })
  );
  await refreshFixtureSides(finishedFixtures).catch(() => undefined);

  const syncedCountByFx = new Map<number, number>();
  const syncedBonusByFx = new Map<number, number>();
  for (const grp of existingFxGroups) {
    syncedCountByFx.set(grp.fixtureId, grp._count._all);
    syncedBonusByFx.set(grp.fixtureId, grp._sum.bonus ?? 0);
  }

  const missingFxByGw = new Map<number, Set<number>>();
  const refreshFxByGw = new Map<number, Set<number>>();
  const latestKickoffByGw = new Map<number, number>();
  const finishedFixtureById = new Map<
    number,
    { id: number; gameweekId: number; homeTeamId: number; awayTeamId: number }
  >();
  const clubFixturesByGwKey = new Map<string, number[]>();

  for (const fx of finishedFixtures) {
    if (fx.gameweekId === null) continue;
    const gwId = fx.gameweekId;
    finishedFixtureById.set(fx.id, {
      id: fx.id,
      gameweekId: gwId,
      homeTeamId: fx.homeTeamId,
      awayTeamId: fx.awayTeamId,
    });

    const homeKey = `${gwId}:${fx.homeTeamId}`;
    const awayKey = `${gwId}:${fx.awayTeamId}`;
    const homeList = clubFixturesByGwKey.get(homeKey) ?? [];
    homeList.push(fx.id);
    clubFixturesByGwKey.set(homeKey, homeList);
    const awayList = clubFixturesByGwKey.get(awayKey) ?? [];
    awayList.push(fx.id);
    clubFixturesByGwKey.set(awayKey, awayList);

    const existingCount = syncedCountByFx.get(fx.id) ?? 0;
    const existingBonus = syncedBonusByFx.get(fx.id) ?? 0;

    if (existingCount === 0) {
      let set = missingFxByGw.get(gwId);
      if (!set) {
        set = new Set<number>();
        missingFxByGw.set(gwId, set);
      }
      set.add(fx.id);
    } else if (existingBonus === 0 || dueReconcileGws.has(gwId)) {
      let set = refreshFxByGw.get(gwId);
      if (!set) {
        set = new Set<number>();
        refreshFxByGw.set(gwId, set);
      }
      set.add(fx.id);
    } else {
      continue;
    }

    if (fx.kickoffTime) {
      const koMs = fx.kickoffTime.getTime();
      const prev = latestKickoffByGw.get(gwId) ?? 0;
      if (koMs > prev) latestKickoffByGw.set(gwId, koMs);
    }
  }

  const targetGwSet = new Set<number>([
    ...missingFxByGw.keys(),
    ...refreshFxByGw.keys(),
  ]);
  if (targetGwSet.size === 0) return 0;

  // Prioritize newest Gameweeks first so the active GW always syncs immediately.
  const targetGwIds = [...targetGwSet]
    .sort((a, b) => b - a)
    .slice(0, Math.max(1, maxGwsPerRun));

  const players = await prisma.player.findMany({
    select: { id: true, teamId: true, nowCost: true },
  });
  if (players.length === 0) return 0;

  const playerMap = new Map(players.map((p) => [p.id, p]));
  let totalChanged = 0;

  for (const gwId of targetGwIds) {
    const missingSet = missingFxByGw.get(gwId) ?? new Set<number>();
    const refreshSet = refreshFxByGw.get(gwId) ?? new Set<number>();
    const targetFxIds = new Set<number>([...missingSet, ...refreshSet]);
    if (targetFxIds.size === 0) continue;

    const response = await resolveEventLiveForFinishedFixtures(
      gwId,
      latestKickoffByGw.get(gwId) ?? null
    );
    if (!response) continue;
    const liveData = response.data;
    // Never overwrite reconciled rows with an older snapshot fallback.
    if (!response.official) {
      targetFxIds.clear();
      for (const id of missingSet) targetFxIds.add(id);
      if (targetFxIds.size === 0) continue;
    }

    const insertBatch: StatBatchRow[] = [];
    const refreshBatch: StatBatchRow[] = [];

    const pushRow = (row: StatBatchRow) => {
      if (missingSet.has(row.fixtureId)) insertBatch.push(row);
      else if (refreshSet.has(row.fixtureId)) refreshBatch.push(row);
    };

    for (const el of liveData.elements) {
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
          typeof ex.fixture === "number" && finishedFixtureById.has(ex.fixture)
      );

      const totalXg = parseDecNullable(st.expected_goals);
      const totalXa = parseDecNullable(st.expected_assists);

      if (rawExplain.length <= 1) {
        const explainedFxId =
          rawExplain.length === 1 && typeof rawExplain[0]?.fixture === "number"
            ? rawExplain[0].fixture
            : undefined;
        const clubFxList = clubFixturesByGwKey.get(`${gwId}:${pMeta.teamId}`);
        const fallbackFxId =
          explainedFxId !== undefined
            ? finishedFixtureById.has(explainedFxId)
              ? explainedFxId
              : undefined
            : clubFxList && clubFxList.length === 1
              ? clubFxList[0]
              : undefined;
        if (!fallbackFxId || !targetFxIds.has(fallbackFxId)) continue;

        pushRow({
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
          defcon: st.defensive_contribution ?? null,
          expectedGoals: totalXg === null ? null : Math.round(totalXg * 100) / 100,
          expectedAssists: totalXa === null ? null : Math.round(totalXa * 100) / 100,
          value: pMeta.nowCost,
          selected: null,
        });
      } else {
        // Multi-fixture (Double / Triple GW) per-match attribution
        for (const ex of validExplains) {
          const fxId = ex.fixture!;
          if (!targetFxIds.has(fxId)) continue;
          const exStats = Array.isArray(ex.stats) ? ex.stats : [];
          const fxMins = readExplainVal(exStats, "minutes");
          const fxPts = readExplainPtsSum(exStats);
          if (fxMins <= 0 && fxPts === 0) continue;

          const share =
            totalMins > 0
              ? Math.min(1, Math.max(0, fxMins / totalMins))
              : 1 / validExplains.length;

          pushRow({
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
            expectedGoals:
              totalXg === null ? null : Math.round(totalXg * share * 100) / 100,
            expectedAssists:
              totalXa === null ? null : Math.round(totalXa * share * 100) / 100,
            value: pMeta.nowCost,
            selected: null,
          });
        }
      }
    }

    if (insertBatch.length > 0) {
      const created = await prisma.playerGameweekStat.createMany({
        data: insertBatch,
        skipDuplicates: true,
      });
      totalChanged += created.count;
    }

    if (refreshBatch.length > 0) {
      const existingRows = await prisma.playerGameweekStat.findMany({
        where: { fixtureId: { in: [...refreshSet] } },
        select: {
          playerId: true,
          fixtureId: true,
          minutes: true,
          points: true,
          bps: true,
          bonus: true,
          goals: true,
          assists: true,
          cleanSheet: true,
          goalsConceded: true,
          defcon: true,
          expectedGoals: true,
          expectedAssists: true,
        },
      });
      const existingByKey = new Map(
        existingRows.map((r) => [`${r.playerId}:${r.fixtureId}`, r])
      );

      const newRefreshRows: StatBatchRow[] = [];
      const changedRefreshRows: StatBatchRow[] = [];

      for (const row of refreshBatch) {
        const cur = existingByKey.get(`${row.playerId}:${row.fixtureId}`);
        if (!cur) {
          newRefreshRows.push(row);
          continue;
        }
        if (
          cur.minutes !== row.minutes ||
          cur.points !== row.points ||
          cur.bps !== row.bps ||
          cur.bonus !== row.bonus ||
          cur.goals !== row.goals ||
          cur.assists !== row.assists ||
          cur.cleanSheet !== row.cleanSheet ||
          cur.goalsConceded !== row.goalsConceded ||
          (row.defcon !== null && cur.defcon !== row.defcon) ||
          (row.expectedGoals !== null &&
            (cur.expectedGoals === null ||
              Number(cur.expectedGoals) !== row.expectedGoals)) ||
          (row.expectedAssists !== null &&
            (cur.expectedAssists === null ||
              Number(cur.expectedAssists) !== row.expectedAssists))
        ) {
          changedRefreshRows.push(row);
        }
      }

      if (newRefreshRows.length > 0) {
        const created = await prisma.playerGameweekStat.createMany({
          data: newRefreshRows,
          skipDuplicates: true,
        });
        totalChanged += created.count;
      }

      if (changedRefreshRows.length > 0) {
        await runInWaves(changedRefreshRows, UPDATE_WAVE, (row) =>
          prisma.playerGameweekStat.update({
            where: {
              playerId_fixtureId: {
                playerId: row.playerId,
                fixtureId: row.fixtureId,
              },
            },
            data: {
              minutes: row.minutes,
              points: row.points,
              bps: row.bps,
              bonus: row.bonus,
              goals: row.goals,
              assists: row.assists,
              cleanSheet: row.cleanSheet,
              goalsConceded: row.goalsConceded,
              defcon: row.defcon ?? undefined,
              expectedGoals: row.expectedGoals ?? undefined,
              expectedAssists: row.expectedAssists ?? undefined,
            },
            select: { id: true },
          })
        );
        totalChanged += changedRefreshRows.length;
      }
    }

    if (response.official && (dueReconcileGws.has(gwId) || missingSet.size > 0)) {
      await writeSnapshot(`event/${gwId}/live`, liveData);
      await writeSnapshot(`planner/review/${gwId}`, {
        fixtures: [...targetFxIds],
      });
    }
  }

  return totalChanged;
}
