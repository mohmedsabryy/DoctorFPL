import {
  buildExpectedClubRowsForGw,
  buildExpectedGwRecap,
  buildExpectedMatchCardsForGw,
  buildExpectedPlayerRowsForGw,
  estimateOverallCaptaincyFromTick,
  resolveDefaultExpectedGameweek,
  selectDifferentialPicks,
  selectVisibleExpectedGameweeks,
  sortExpectedClubRows,
  type ExpectedPlayerInput,
} from "@/lib/expected-data-engine";
import { fetchElementSummary } from "@/lib/fpl-api";
import type {
  ExpectedClubRow,
  ExpectedDataDataset,
  ExpectedDataRawFixture,
  ExpectedGameweekOption,
  ExpectedGwRecap,
  ExpectedMatchCard,
  ExpectedPlayerRow,
  ExpectedTeamRef,
} from "@/lib/expected-data-types";
import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";
import { buildLiveTickSnapshot } from "./live-rank";
import { loadMarketIntelBundle } from "./market-odds";
import { queryPlayerBoard } from "./players";

/**
 * Server-side read service for `/expected-data`.
 *
 * Combines cached Market Odds (`market_odds_snapshot_v1`, 0 external API calls
 * per visitor) with the unified `xPts V2.2` player board (`queryPlayerBoard`)
 * and official FPL Gameweeks/Teams/Fixtures so every percentage, club rating,
 * and `xPts` matches `/players` and `/planner` 100%.
 */

export async function queryExpectedDataDataset(): Promise<
  Fresh<ExpectedDataDataset | null>
> {
  const [
    marketBundle,
    boardResult,
    teamRows,
    gwRows,
    dbFixtureRows,
    fixturesMeta,
    bootstrapMeta,
  ] = await Promise.all([
    loadMarketIntelBundle(),
    queryPlayerBoard(),
    prisma.team.findMany({
      orderBy: { shortName: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        nameAr: true,
        shortName: true,
        shortNameAr: true,
      },
    }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        deadlineTime: true,
        finished: true,
        isCurrent: true,
        isNext: true,
        averageScore: true,
        highestScore: true,
      },
    }),
    // Load ALL fixtures for active/unfinished Gameweeks (including Day 1/2
    // matches that already finished) so `/expected-data` always shows the full
    // Gameweek (10/10 fixtures) instead of only the remaining day's matches.
    prisma.fixture.findMany({
      where: {
        gameweekId: { not: null },
        gameweek: { OR: [{ finished: false }, { isCurrent: true }] },
      },
      select: {
        id: true,
        gameweekId: true,
        kickoffTime: true,
        homeTeamId: true,
        awayTeamId: true,
        teamHDifficulty: true,
        teamADifficulty: true,
        finished: true,
      },
    }),
    freshnessMeta("fixtures"),
    freshnessMeta("bootstrap"),
  ]);

  const meta =
    fixturesMeta.source === "none" ? bootstrapMeta : fixturesMeta;

  const snapshot = marketBundle.odds;
  const snapshotFixtures = Object.values(snapshot.fixturesById);
  if (snapshotFixtures.length === 0 || teamRows.length === 0) {
    return { data: null, meta };
  }

  const teamsById = new Map<number, ExpectedTeamRef>();
  for (const t of teamRows) {
    teamsById.set(t.id, {
      id: t.id,
      code: t.code,
      name: t.name,
      nameAr: t.nameAr,
      shortName: t.shortName,
      shortNameAr: t.shortNameAr,
    });
  }

  const dbFixtureById = new Map(dbFixtureRows.map((f) => [f.id, f]));
  const totalScheduledByGw = new Map<number, number>();
  const unfinishedByGw = new Map<number, number>();
  for (const f of dbFixtureRows) {
    if (f.gameweekId === null) continue;
    totalScheduledByGw.set(
      f.gameweekId,
      (totalScheduledByGw.get(f.gameweekId) ?? 0) + 1
    );
    if (!f.finished) {
      unfinishedByGw.set(
        f.gameweekId,
        (unfinishedByGw.get(f.gameweekId) ?? 0) + 1
      );
    }
  }

  const rawFixtures: ExpectedDataRawFixture[] = [];
  for (const fx of snapshotFixtures) {
    const dbFx = dbFixtureById.get(fx.fixtureId);
    // Keep all fixtures belonging to retained (active/unfinished) Gameweeks
    if (!dbFx || dbFx.gameweekId === null) continue;
    rawFixtures.push({
      fixtureId: fx.fixtureId,
      gameweekId: dbFx.gameweekId,
      kickoffTime: dbFx.kickoffTime
        ? dbFx.kickoffTime.toISOString()
        : fx.kickoffTime,
      homeTeamId: dbFx.homeTeamId,
      awayTeamId: dbFx.awayTeamId,
      homeDifficulty: dbFx.teamHDifficulty,
      awayDifficulty: dbFx.teamADifficulty,
      homeWinProb: fx.homeWinProb,
      drawProb: fx.drawProb,
      awayWinProb: fx.awayWinProb,
      over25Prob: fx.over25Prob,
      bttsProb: fx.bttsProb,
      homeExpectedGoals: fx.homeExpectedGoals,
      awayExpectedGoals: fx.awayExpectedGoals,
      homeCleanSheetProb: fx.homeCleanSheetProb,
      awayCleanSheetProb: fx.awayCleanSheetProb,
      bookmakersCount: fx.bookmakersCount,
      hasPinnacle: fx.hasPinnacle,
      playerProps: fx.playerProps,
    });
  }

  if (rawFixtures.length === 0) {
    return { data: null, meta };
  }

  const playersById = new Map<number, ExpectedPlayerInput>();
  for (const p of boardResult.data ?? []) {
    const mf = p.xPtsBreakdown?.minutesForecast;
    const hasMf = Boolean(mf && mf.length > 0);
    const totalExpectedMins = hasMf
      ? mf!.reduce((s, m) => s + m[4], 0)
      : null;
    const modelExpectedMinsPerMatch =
      totalExpectedMins !== null && mf && mf.length > 0
        ? totalExpectedMins / mf.length
        : null;
    const modelStartPct = hasMf
      ? Math.max(...mf!.map((m) => m[0]))
      : null;

    playersById.set(p.id, {
      id: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamId: p.team.id,
      positionId: p.position.id,
      positionShort: p.position.shortName,
      nowCost: p.nowCost,
      selectedByPercent: p.selectedByPercent ?? 0,
      status: p.status,
      chanceOfPlaying: p.chanceOfPlaying,
      penaltiesOrder: p.penaltiesOrder ?? null,
      xaPer90: p.xaPer90 ?? 0,
      seasonMinutes: p.minutes,
      seasonStarts: p.starts,
      nextGwId: p.xPtsBreakdown?.gameweekId ?? null,
      nextGwXpts: p.xPtsBreakdown?.total ?? null,
      nextGwExpectedMins: totalExpectedMins,
      modelExpectedMinsPerMatch,
      modelStartPct,
    });
  }

  const gwIds = [...new Set(rawFixtures.map((f) => f.gameweekId))].sort(
    (a, b) => a - b
  );
  const gwRowById = new Map(gwRows.map((g) => [g.id, g]));

  const clubsByGw: Record<number, ExpectedClubRow[]> = {};
  const matchesByGw: Record<number, ExpectedMatchCard[]> = {};
  const playersByGw: Record<number, ExpectedPlayerRow[]> = {};
  const differentialsByGw: Record<number, ExpectedPlayerRow[]> = {};
  const allGameweeks: ExpectedGameweekOption[] = [];

  for (const gwId of gwIds) {
    const gwRow = gwRowById.get(gwId);
    const clubs = sortExpectedClubRows(
      buildExpectedClubRowsForGw(rawFixtures, teamsById, gwId),
      "cleanSheet"
    );
    const matches = buildExpectedMatchCardsForGw(
      rawFixtures,
      teamsById,
      playersById,
      gwId
    );
    const players = buildExpectedPlayerRowsForGw(
      rawFixtures,
      teamsById,
      playersById,
      gwId
    );
    const differentials = selectDifferentialPicks(players, 5);

    clubsByGw[gwId] = clubs;
    matchesByGw[gwId] = matches;
    playersByGw[gwId] = players;
    differentialsByGw[gwId] = differentials;

    allGameweeks.push({
      id: gwId,
      name: gwRow?.name ?? String(gwId),
      deadlineTime: gwRow?.deadlineTime.toISOString() ?? "",
      isCurrent: Boolean(gwRow?.isCurrent),
      isNext: Boolean(gwRow?.isNext),
      fixtureCount: matches.length,
      unfinishedFixtureCount: unfinishedByGw.get(gwId) ?? 0,
      totalScheduledFixtures: totalScheduledByGw.get(gwId) ?? matches.length,
      hasPlayerProps: players.length > 0,
      playerPropsCount: players.length,
    });
  }

  const gameweeks = selectVisibleExpectedGameweeks(allGameweeks);
  const visibleGwIds = new Set(gameweeks.map((g) => g.id));
  for (const gwId of gwIds) {
    if (!visibleGwIds.has(gwId)) {
      delete clubsByGw[gwId];
      delete matchesByGw[gwId];
      delete playersByGw[gwId];
      delete differentialsByGw[gwId];
    }
  }

  const nowMs = Date.now();
  const nextOpenOption =
    resolveDefaultExpectedGameweek(gameweeks, nowMs) ?? gameweeks[0]!;
  const propsGw =
    gameweeks.find((g) => g.id === nextOpenOption.id && g.hasPlayerProps)?.id ??
    gameweeks.find((g) => g.hasPlayerProps)?.id ??
    null;

  let totalBookmakersMax = 0;
  let hasPinnacleCoverage = false;
  for (const fx of rawFixtures) {
    if (fx.bookmakersCount > totalBookmakersMax) {
      totalBookmakersMax = fx.bookmakersCount;
    }
    if (fx.hasPinnacle) hasPinnacleCoverage = true;
  }

  // Load Latest Finished Gameweek Recap (`GW {n} Recap`) from official FPL mirror (0 extra API credits!)
  const latestFinishedGw = [...gwRows]
    .filter((g) => g.finished)
    .sort((a, b) => b.id - a.id)[0] ?? null;

  let latestRecap: ExpectedGwRecap | null = null;
  if (latestFinishedGw) {
    const [recapStats, recapFixtures, bootSnap, liveSnap] = await Promise.all([
      prisma.playerGameweekStat.findMany({
        where: { gameweekId: latestFinishedGw.id },
        select: {
          playerId: true,
          points: true,
          goals: true,
          minutes: true,
          expectedGoals: true,
          expectedAssists: true,
        },
      }),
      prisma.fixture.findMany({
        where: { gameweekId: latestFinishedGw.id, finished: true },
        select: {
          id: true,
          homeTeamId: true,
          awayTeamId: true,
          teamHDifficulty: true,
          teamADifficulty: true,
          homeScore: true,
          awayScore: true,
        },
      }),
      prisma.rawFplSnapshot.findFirst({
        where: { endpoint: "bootstrap-static" },
        orderBy: { fetchedAt: "desc" },
        select: { payload: true },
      }),
      prisma.rawFplSnapshot.findFirst({
        where: { endpoint: `event/${latestFinishedGw.id}/live` },
        orderBy: { fetchedAt: "desc" },
        select: { payload: true },
      }),
    ]);

    let mostCaptainedId: number | null = null;
    let mostBoughtId: number | null = null;
    const bootPayload = bootSnap?.payload as
      | {
          events?: Array<{
            id?: number;
            most_captained?: number | null;
            most_transferred_in?: number | null;
          }>;
        }
      | null
      | undefined;
    const evSummary = bootPayload?.events?.find(
      (e) => e.id === latestFinishedGw.id
    );
    if (typeof evSummary?.most_captained === "number") {
      mostCaptainedId = evSummary.most_captained;
    }
    if (typeof evSummary?.most_transferred_in === "number") {
      mostBoughtId = evSummary.most_transferred_in;
    }

    // Fetch exact GW transfers-in count for Most Bought + Overall captaincy count/% for Most Captained
    const [boughtSummary, gwTickRes] = await Promise.all([
      mostBoughtId !== null
        ? fetchElementSummary(mostBoughtId).catch(() => null)
        : Promise.resolve(null),
      mostCaptainedId !== null
        ? buildLiveTickSnapshot(latestFinishedGw.id).catch(() => null)
        : Promise.resolve(null),
    ]);

    let mostBoughtCount: number | null = null;
    if (boughtSummary && boughtSummary.ok) {
      const historyRows = boughtSummary.data.history as Array<{
        round?: number;
        transfers_in?: number;
      }>;
      const gwHist = historyRows.find(
        (h) => h.round === latestFinishedGw.id
      );
      if (
        gwHist &&
        typeof gwHist.transfers_in === "number" &&
        Number.isFinite(gwHist.transfers_in) &&
        gwHist.transfers_in > 0
      ) {
        mostBoughtCount = gwHist.transfers_in;
      }
    }

    let mostCaptainedCount: number | null = null;
    let mostCaptainedPct: number | null = null;
    if (mostCaptainedId !== null && gwTickRes && gwTickRes.ok) {
      const tick = gwTickRes.tick;
      const top10kTriple = tick.top10kEo[mostCaptainedId];
      const capEst = estimateOverallCaptaincyFromTick({
        playerId: mostCaptainedId,
        totalManagers: tick.totalManagers,
        top10kCapTenths: top10kTriple ? top10kTriple[2] : null,
        nearBands: tick.nearBands.map((b) => ({
          centerRank: b.centerRank,
          capTenths: b.eo[mostCaptainedId]?.[2] ?? 0,
        })),
      });
      if (capEst && capEst.count > 0) {
        mostCaptainedCount = capEst.count;
        mostCaptainedPct = capEst.pct;
      }
    }

    const teamXgcByTeamId = new Map<number, number>();
    const livePayload = liveSnap?.payload as
      | {
          elements?: Array<{
            id?: number;
            stats?: {
              minutes?: number;
              expected_goals_conceded?: string | number;
            };
          }>;
        }
      | null
      | undefined;
    for (const el of livePayload?.elements ?? []) {
      if (typeof el.id !== "number") continue;
      const p = playersById.get(el.id);
      if (!p) continue;
      const mins = Number(el.stats?.minutes ?? 0);
      const xgc = Number(el.stats?.expected_goals_conceded ?? 0);
      if (mins > 0 && Number.isFinite(xgc)) {
        const prev = teamXgcByTeamId.get(p.teamId) ?? 0;
        if (xgc > prev) teamXgcByTeamId.set(p.teamId, xgc);
      }
    }

    latestRecap = buildExpectedGwRecap({
      gameweekId: latestFinishedGw.id,
      averageScore: latestFinishedGw.averageScore ?? null,
      highestScore: latestFinishedGw.highestScore ?? null,
      mostCaptainedId,
      mostCaptainedCount,
      mostCaptainedPct,
      mostBoughtId,
      mostBoughtCount,
      statRows: recapStats.map((r) => ({
        playerId: r.playerId,
        points: r.points,
        goals: r.goals,
        minutes: r.minutes,
        expectedGoals: r.expectedGoals !== null ? Number(r.expectedGoals) : 0,
        expectedAssists:
          r.expectedAssists !== null ? Number(r.expectedAssists) : 0,
      })),
      fixtures: recapFixtures.map((f) => ({
        fixtureId: f.id,
        homeTeamId: f.homeTeamId,
        awayTeamId: f.awayTeamId,
        homeDifficulty: f.teamHDifficulty,
        awayDifficulty: f.teamADifficulty,
        homeScore: f.homeScore ?? 0,
        awayScore: f.awayScore ?? 0,
      })),
      teamXgcByTeamId,
      teamsById,
      playersById,
    });
  }

  return {
    data: {
      defaultGameweekId: nextOpenOption.id,
      playerPropsGameweekId: propsGw,
      matchUpdatedAt: snapshot.matchUpdatedAt,
      propsUpdatedAt: snapshot.propsUpdatedAt,
      totalBookmakersMax,
      hasPinnacleCoverage,
      gameweeks,
      clubsByGw,
      matchesByGw,
      playersByGw,
      differentialsByGw,
      latestRecap,
    },
    meta,
  };
}

export const getExpectedDataDataset = cachedRead(
  queryExpectedDataDataset,
  ["expected-data-v7"],
  {
    revalidate: 300,
    tags: [TAGS.fixtures, TAGS.bootstrap, TAGS.content],
  }
);
