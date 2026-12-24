import {
  buildExpectedClubRowsForGw,
  buildExpectedMatchCardsForGw,
  buildExpectedPlayerRowsForGw,
  selectDifferentialPicks,
  sortExpectedClubRows,
  type ExpectedPlayerInput,
} from "@/lib/expected-data-engine";
import type {
  ExpectedClubRow,
  ExpectedDataDataset,
  ExpectedDataRawFixture,
  ExpectedGameweekOption,
  ExpectedMatchCard,
  ExpectedPlayerRow,
  ExpectedTeamRef,
} from "@/lib/expected-data-types";
import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";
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
      },
    }),
    prisma.fixture.findMany({
      where: { finished: false, gameweekId: { not: null } },
      select: {
        id: true,
        gameweekId: true,
        kickoffTime: true,
        homeTeamId: true,
        awayTeamId: true,
        teamHDifficulty: true,
        teamADifficulty: true,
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

  const rawFixtures: ExpectedDataRawFixture[] = [];
  for (const fx of snapshotFixtures) {
    const dbFx = dbFixtureById.get(fx.fixtureId);
    // Keep only upcoming/unfinished fixtures still in the schedule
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
      nextGwId: p.xPtsBreakdown?.gameweekId ?? null,
      nextGwXpts: p.xPtsBreakdown?.total ?? null,
      nextGwExpectedMins:
        p.xPtsBreakdown?.minutesForecast &&
        p.xPtsBreakdown.minutesForecast.length > 0
          ? p.xPtsBreakdown.minutesForecast.reduce((s, m) => s + m[4], 0)
          : null,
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
  const gameweeks: ExpectedGameweekOption[] = [];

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

    gameweeks.push({
      id: gwId,
      name: gwRow?.name ?? String(gwId),
      deadlineTime: gwRow?.deadlineTime.toISOString() ?? "",
      isCurrent: Boolean(gwRow?.isCurrent),
      isNext: Boolean(gwRow?.isNext),
      fixtureCount: matches.length,
      hasPlayerProps: players.length > 0,
      playerPropsCount: players.length,
    });
  }

  const nowMs = Date.now();
  const nextOpenOption =
    gameweeks.find((g) => g.deadlineTime && Date.parse(g.deadlineTime) > nowMs) ??
    gameweeks.find((g) => g.isNext) ??
    gameweeks[0]!;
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
    },
    meta,
  };
}

export const getExpectedDataDataset = cachedRead(
  queryExpectedDataDataset,
  ["expected-data-v2"],
  {
    revalidate: 300,
    tags: [TAGS.fixtures, TAGS.bootstrap, TAGS.content],
  }
);
