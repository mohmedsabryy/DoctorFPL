import type { FixtureDifficulty } from "@/components/fdr/palette";
import {
  resolveUpcomingOpenGameweekId,
  type FdrDataset,
  type FdrFixtureDto,
  type FdrTeamDto,
} from "@/lib/fdr-model";
import {
  fetchManagerEntry,
  isValidManagerId,
  type FplManagerPicks,
  type FplManagerSummary,
  type FplManagerTransfer,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
} from "@/lib/fpl-cache";
import {
  loadManagerGwPicks,
  loadManagerHistory,
  loadManagerTransfers,
} from "@/lib/fpl-manager";
import {
  resolveEffectiveStatusWithOverride,
  type MatchContextTag,
  type PlayerAvailabilityOverrideEntry,
} from "@/lib/planner-intel-types";
import {
  computeOptimalGwXiXpts,
  FPL_FINAL_GW,
  parsePlannerDraftPayload,
  reconstructFreeTransfersFromHistory,
  reconstructSquadPurchasePrices,
} from "@/lib/planner-engine";
import type {
  ClubAttackTrend,
  ClubDefenceTrend,
  PlannerClubHealth,
  PlannerDataset,
  PlannerDraftPayload,
  PlannerGameweekDto,
  PlannerHistoricalChip,
  PlannerLineupPlan,
  PlannerManagerSeed,
  PlannerPlayer,
  PlayerRotationRiskLevel,
  SavedPlannerDraftDto,
} from "@/lib/planner-types";
import {
  dehydratePlannerDataset,
  hydratePlannerDataset,
  type CompactPlannerDataset,
} from "@/lib/planner-wire";
import { playerBadgeSummary } from "@/lib/player-badges";
import { formatPlayerClubName } from "@/lib/player-names";
import type { FormSpark, NextFixture, PlayerTeamRef } from "@/lib/player-types";
import { prisma } from "@/lib/prisma";
import type { FplManagerHistory } from "@/lib/profile";
import {
  applyMarketAndEloClubCalibration,
  calculatePlayerNextGwXpts,
  computeClubAbsenceProfiles,
  computeIterativeClubStrengths,
  computeLeagueStrengthAverages,
  computePlayerTacticalProfile,
  resolvePlayerGwRotationRisk,
  resolvePlayerReturnFromGw,
  resolveRecentMatchRoles,
  type ClubStrengthSynthesisInput,
  type FinishedFixtureStrengthSample,
  type PlayerGwHistoryPoint,
} from "@/lib/xpts";
import {
  buildMarketFixtureMap,
  buildMarketPlayerPropsByKey,
  loadMarketIntelBundle,
} from "@/server/services/market-odds";
import { loadPrecomputedXptsOverlay } from "@/server/services/optimizer-client";
import { loadPlannerIntelConfig } from "@/server/services/planner-intel";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";
import { loadHistoricalMatchEvidence } from "./match-starts";

/**
 * Server-side read & manager-import service for `/planner` (`Team Planner`).
 *
 * Pre-computes multi-Gameweek `DoctorFPL xPts` (`baseGw..38`), club fixture
 * tiles, and optimal Starting XI benchmarks once per cache window (`300s`),
 * enabling sub-millisecond client-side Gameweek switching across all 674 players.
 */

const EMPTY_SPARK: FormSpark = [null, null, null, null, null];

const BOARD_TEAM_SELECT = {
  id: true,
  code: true,
  name: true,
  nameAr: true,
  shortName: true,
  shortNameAr: true,
  strength: true,
  strengthAttackHome: true,
  strengthAttackAway: true,
  strengthDefHome: true,
  strengthDefAway: true,
  raw: true,
} as const;

const OPPONENT_SELECT = {
  id: true,
  code: true,
  shortName: true,
} as const;

const POSITION_SELECT = {
  id: true,
  name: true,
  nameAr: true,
  shortName: true,
} as const;

function dec(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value.toString());
}

function asRawObject(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function rawNum(record: Record<string, unknown> | null, key: string): number | null {
  if (!record) return null;
  const val = record[key];
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim().length > 0) {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function rawInt(
  record: Record<string, unknown> | null,
  key: string,
  fallback = 0
): number {
  const val = rawNum(record, key);
  return val !== null ? Math.trunc(val) : fallback;
}

function rawOrder(
  record: Record<string, unknown> | null,
  key: string
): number | null {
  const val = rawNum(record, key);
  return val !== null && Number.isInteger(val) && val > 0 ? val : null;
}

function per90(
  stat: number,
  minutes: number,
  rawFallback: number | null
): number {
  if (rawFallback !== null) return Math.round(rawFallback * 100) / 100;
  if (minutes < 90) return 0;
  return Math.round(((stat / minutes) * 90) * 100) / 100;
}

function toDiscreteFdr(raw: number | null | undefined): FixtureDifficulty {
  const val = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : 3;
  if (val <= 1) return 1;
  if (val === 2) return 2;
  if (val === 3) return 3;
  if (val === 4) return 4;
  return 5;
}

function isFixtureStartedOrPlayed(
  fixture: {
    finished: boolean;
    started?: boolean | null;
    kickoffTime: Date | null;
  },
  nowMs: number
): boolean {
  if (fixture.finished || fixture.started === true) return true;
  if (fixture.kickoffTime && fixture.kickoffTime.getTime() <= nowMs) {
    return true;
  }
  return false;
}

export async function queryPlannerDataset(): Promise<Fresh<PlannerDataset>> {
  const [players, fixtures, gameweekRows, meta, precomputedXpts] = await Promise.all([
    prisma.player.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        code: true,
        firstName: true,
        secondName: true,
        webName: true,
        webNameAr: true,
        nowCost: true,
        costChangeStart: true,
        costChangeEvent: true,
        totalPoints: true,
        eventPoints: true,
        form: true,
        pointsPerGame: true,
        selectedByPercent: true,
        minutes: true,
        goalsScored: true,
        assists: true,
        cleanSheets: true,
        goalsConceded: true,
        saves: true,
        bonus: true,
        bps: true,
        yellowCards: true,
        redCards: true,
        expectedGoals: true,
        expectedAssists: true,
        expectedGoalInvolvements: true,
        ictIndex: true,
        status: true,
        chanceOfPlaying: true,
        news: true,
        newsAr: true,
        raw: true,
        updatedAt: true,
        team: { select: BOARD_TEAM_SELECT },
        position: { select: POSITION_SELECT },
      },
    }),
    prisma.fixture.findMany({
      orderBy: [{ gameweekId: "asc" }, { kickoffTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        gameweekId: true,
        kickoffTime: true,
        homeTeamId: true,
        awayTeamId: true,
        homeScore: true,
        awayScore: true,
        teamHDifficulty: true,
        teamADifficulty: true,
        finished: true,
        started: true,
        homeTeam: { select: OPPONENT_SELECT },
        awayTeam: { select: OPPONENT_SELECT },
      },
    }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        deadlineTime: true,
        finished: true,
        dataChecked: true,
        isCurrent: true,
        isNext: true,
      },
    }),
    freshnessMeta("bootstrap"),
    loadPrecomputedXptsOverlay(),
  ]);

  const gameweeks: PlannerGameweekDto[] = gameweekRows.map((gw) => ({
    id: gw.id,
    name: gw.name,
    deadlineTime: gw.deadlineTime.toISOString(),
    finished: gw.finished,
    dataChecked: gw.dataChecked,
    isCurrent: gw.isCurrent,
    isNext: gw.isNext,
  }));

  const defaultOpenGwId = resolveUpcomingOpenGameweekId(gameweeks);
  const completedFixtures = fixtures.filter(
    (f) => f.finished && f.gameweekId !== null
  );
  const completedGwIds = [
    ...new Set(completedFixtures.map((f) => f.gameweekId!)),
  ].sort((a, b) => a - b);
  const latestFinishedGwId =
    completedGwIds.length > 0
      ? completedGwIds[completedGwIds.length - 1]!
      : null;
  const completedGwSet = new Set(completedGwIds);
  const lastFive = gameweekRows
    .filter((gw) => completedGwSet.has(gw.id))
    .slice(-5);
  const sparkIndex = new Map<number, number>();
  lastFive.forEach((gw, idx) => {
    sparkIndex.set(gw.id, 5 - lastFive.length + idx);
  });

  const playerTeamById = new Map<number, number>();
  for (const p of players) {
    playerTeamById.set(p.id, p.team.id);
  }

  const sparkByPlayer = new Map<number, FormSpark>();
  const historyByPlayer = new Map<number, PlayerGwHistoryPoint[]>();
  const minutesByPlayerFixture = new Map<number, Map<number, number>>();
  const minutesByPlayerGw = new Map<number, Map<number, number>>();
  const syncedFixtureIds = new Set<number>();
  const fixtureTeamXg = new Map<number, Map<number, number>>();

  const [statRows, publishedLineupRows, intelConfig, matchEvidence, marketIntel] =
    await Promise.all([
      completedFixtures.length > 0
        ? prisma.playerGameweekStat.findMany({
            where: { fixtureId: { in: completedFixtures.map((f) => f.id) } },
            orderBy: [{ gameweekId: "asc" }, { fixtureId: "asc" }],
            select: {
              playerId: true,
              gameweekId: true,
              fixtureId: true,
              minutes: true,
              points: true,
              goals: true,
              assists: true,
              cleanSheet: true,
              defcon: true,
              expectedGoals: true,
              expectedAssists: true,
              bps: true,
              bonus: true,
            },
          })
        : Promise.resolve([]),
      prisma.predictedLineup.findMany({
        where: { gameweekId: defaultOpenGwId, status: "PUBLISHED" },
        select: {
          teamId: true,
          players: {
            where: { isStarting: true },
            select: { playerId: true },
          },
        },
      }),
      loadPlannerIntelConfig(),
      loadHistoricalMatchEvidence(completedGwIds),
      loadMarketIntelBundle(),
    ]);
  const { startsByMatch, historicalSides } = matchEvidence;
  const marketFixturesById = buildMarketFixtureMap(marketIntel.odds);
  const marketPlayerPropsByKey = buildMarketPlayerPropsByKey(marketIntel.odds);
  const hasMarketFixtures = Object.keys(marketFixturesById).length > 0;
  const hasMarketProps = Object.keys(marketPlayerPropsByKey).length > 0;

  const overrideByPlayerId = new Map<number, PlayerAvailabilityOverrideEntry>();
  for (const ov of intelConfig.availabilityOverrides) {
    if (ov.gwId === defaultOpenGwId) {
      overrideByPlayerId.set(ov.playerId, ov);
    }
  }
  const upcomingProjectedSchedule = intelConfig.projectedSchedule.filter(
    (entry) => entry.gwId >= defaultOpenGwId
  );
  const matchContextByTeamGw: Record<string, MatchContextTag> = {};
  for (const mc of intelConfig.matchContexts) {
    if (mc.gwId >= defaultOpenGwId) {
      matchContextByTeamGw[`${mc.teamId}:${mc.gwId}`] = mc.tag;
    }
  }
  const hasMatchContexts = Object.keys(matchContextByTeamGw).length > 0;

  const publishedLineupTeamIds = new Set<number>();
  const predictedStarterIds = new Set<number>();
  for (const lineup of publishedLineupRows) {
    publishedLineupTeamIds.add(lineup.teamId);
    for (const lp of lineup.players) {
      predictedStarterIds.add(lp.playerId);
    }
  }

  const fixtureTeamsById = new Map<
    number,
    { homeTeamId: number; awayTeamId: number }
  >();
  for (const fx of fixtures) {
    fixtureTeamsById.set(fx.id, {
      homeTeamId: fx.homeTeamId,
      awayTeamId: fx.awayTeamId,
    });
  }

  const kickoffByCompletedFixture = new Map(
    completedFixtures.map((f) => [f.id, f.kickoffTime?.getTime() ?? 0])
  );
  const playedCountByFixture = new Map<number, number>();
  for (const s of statRows) {
    if (s.minutes > 0) {
      playedCountByFixture.set(
        s.fixtureId,
        (playedCountByFixture.get(s.fixtureId) ?? 0) + 1
      );
    }
  }
  statRows.sort(
    (a, b) =>
      (kickoffByCompletedFixture.get(a.fixtureId) ?? 0) -
        (kickoffByCompletedFixture.get(b.fixtureId) ?? 0) ||
      a.gameweekId - b.gameweekId ||
      a.fixtureId - b.fixtureId
  );

  for (const stat of statRows) {
    if ((playedCountByFixture.get(stat.fixtureId) ?? 0) < 22) continue;
    syncedFixtureIds.add(stat.fixtureId);

    const statXg = dec(stat.expectedGoals) ?? 0;
    const fxTeams = fixtureTeamsById.get(stat.fixtureId);
    const verifiedHome = historicalSides.get(`${stat.playerId}/${stat.fixtureId}`);
    const currentTeam = playerTeamById.get(stat.playerId);
    const statTeamId =
      verifiedHome !== undefined
        ? verifiedHome
          ? fxTeams?.homeTeamId
          : fxTeams?.awayTeamId
        : currentTeam === fxTeams?.homeTeamId || currentTeam === fxTeams?.awayTeamId
          ? currentTeam
          : undefined;
    if (statTeamId !== undefined && statXg > 0) {
      let byTeam = fixtureTeamXg.get(stat.fixtureId);
      if (!byTeam) {
        byTeam = new Map<number, number>();
        fixtureTeamXg.set(stat.fixtureId, byTeam);
      }
      byTeam.set(statTeamId, (byTeam.get(statTeamId) ?? 0) + statXg);
    }

    let fxMins = minutesByPlayerFixture.get(stat.playerId);
    if (!fxMins) {
      fxMins = new Map<number, number>();
      minutesByPlayerFixture.set(stat.playerId, fxMins);
    }
    fxMins.set(stat.fixtureId, stat.minutes);

    let gwMins = minutesByPlayerGw.get(stat.playerId);
    if (!gwMins) {
      gwMins = new Map<number, number>();
      minutesByPlayerGw.set(stat.playerId, gwMins);
    }
    gwMins.set(stat.gameweekId, (gwMins.get(stat.gameweekId) ?? 0) + stat.minutes);

    const matchedHome = fxTeams && statTeamId === fxTeams.homeTeamId;
    const matchedAway = fxTeams && statTeamId === fxTeams.awayTeamId;
    const officialStart = startsByMatch.get(
      `${stat.playerId}/${stat.fixtureId}/${stat.minutes}`
    );
    const pointEntry: PlayerGwHistoryPoint = {
      gameweekId: stat.gameweekId,
      fixtureId: stat.fixtureId,
      minutes: stat.minutes,
      ...(officialStart !== undefined ? { started: officialStart } : {}),
      points: stat.points,
      goals: stat.goals,
      assists: stat.assists,
      cleanSheet: stat.cleanSheet,
      defcon: stat.defcon ?? 0,
      ...(stat.defcon === null ? { defconMissing: true } : {}),
      expectedGoals: statXg,
      expectedAssists: dec(stat.expectedAssists) ?? 0,
      bps: stat.bps,
      bonus: stat.bonus,
      ...(matchedHome
        ? { opponentId: fxTeams.awayTeamId, isHome: true }
        : matchedAway
          ? { opponentId: fxTeams.homeTeamId, isHome: false }
          : {}),
    };
    const hist = historyByPlayer.get(stat.playerId);
    if (hist) hist.push(pointEntry);
    else historyByPlayer.set(stat.playerId, [pointEntry]);

    const idx = sparkIndex.get(stat.gameweekId);
    if (idx === undefined) continue;
    let spark = sparkByPlayer.get(stat.playerId);
    if (!spark) {
      spark = [null, null, null, null, null];
      sparkByPlayer.set(stat.playerId, spark);
    }
    spark[idx] = (spark[idx] ?? 0) + stat.points;
  }

  const nowMs = Date.now();
  let latestPassedDeadlineMs: number | null = null;
  for (const gw of gameweekRows) {
    if (gw.deadlineTime.getTime() <= nowMs) {
      latestPassedDeadlineMs = gw.deadlineTime.getTime();
    }
  }
  const gw4Row =
    gameweekRows.find((gw) => gw.id === 4) ??
    gameweekRows[Math.min(3, Math.max(0, gameweekRows.length - 1))];
  const midSeasonJoinCutoffMs = gw4Row
    ? gw4Row.deadlineTime.getTime() + 7 * 86_400_000
    : null;

  const teamFinished = new Map<number, number>();
  type FinishedClubFixtureEntry = {
    fixtureId: number;
    gameweekId: number | null;
    kickoffMs: number | null;
    isSynced: boolean;
  };
  const finishedFixtureMeta = new Map<
    number,
    {
      gameweekId: number | null;
      kickoffMs: number | null;
      homeTeamId: number;
      awayTeamId: number;
    }
  >();
  const clubFinishedFixtures = new Map<number, FinishedClubFixtureEntry[]>();
  const finishedFixtureSamples: FinishedFixtureStrengthSample[] = [];
  const allUpcomingByTeam = new Map<number, NextFixture[]>();
  const teamFixtures: PlannerDataset["teamFixtures"] = {};

  const clubRecord = new Map<
    number,
    {
      homePlayed: number;
      homeGoalsFor: number;
      homeGoalsAgainst: number;
      awayPlayed: number;
      awayGoalsFor: number;
      awayGoalsAgainst: number;
      seasonPoints: number;
      recentMatches: Array<{ gf: number; ga: number; pts: number }>;
    }
  >();

  function ensureClubRecord(teamId: number) {
    let rec = clubRecord.get(teamId);
    if (!rec) {
      rec = {
        homePlayed: 0,
        homeGoalsFor: 0,
        homeGoalsAgainst: 0,
        awayPlayed: 0,
        awayGoalsFor: 0,
        awayGoalsAgainst: 0,
        seasonPoints: 0,
        recentMatches: [],
      };
      clubRecord.set(teamId, rec);
    }
    return rec;
  }

  function pushUpcoming(teamId: number, item: NextFixture) {
    const list = allUpcomingByTeam.get(teamId);
    if (list) list.push(item);
    else allUpcomingByTeam.set(teamId, [item]);

    if (!teamFixtures[teamId]) {
      teamFixtures[teamId] = {};
    }
    if (!teamFixtures[teamId]![item.gameweekId]) {
      teamFixtures[teamId]![item.gameweekId] = [];
    }
    const mktFx = marketIntel.odds.fixturesById[item.fixtureId];
    const tile: PlannerDataset["teamFixtures"][number][number][number] = {
      fixtureId: item.fixtureId,
      gameweekId: item.gameweekId,
      opponentId: item.opponent.id,
      opponentCode: item.opponent.code,
      opponentShort: item.opponent.shortName,
      isHome: item.isHome,
      difficulty: toDiscreteFdr(item.difficulty),
      kickoffTime: item.kickoffTime,
    };
    if (mktFx) {
      tile.cleanSheetProb = Math.round(
        (item.isHome ? mktFx.homeCleanSheetProb : mktFx.awayCleanSheetProb) * 1000
      ) / 1000;
      tile.teamExpectedGoals = Math.round(
        (item.isHome ? mktFx.homeExpectedGoals : mktFx.awayExpectedGoals) * 100
      ) / 100;
      tile.winProb = Math.round(
        (item.isHome ? mktFx.homeWinProb : mktFx.awayWinProb) * 1000
      ) / 1000;
      tile.bookmakersCount = mktFx.bookmakersCount;
    }
    teamFixtures[teamId]![item.gameweekId]!.push(tile);
  }

  for (const fixture of fixtures) {
    if (fixture.finished) {
      teamFinished.set(
        fixture.homeTeamId,
        (teamFinished.get(fixture.homeTeamId) ?? 0) + 1
      );
      teamFinished.set(
        fixture.awayTeamId,
        (teamFinished.get(fixture.awayTeamId) ?? 0) + 1
      );

      const fxKickoffMs = fixture.kickoffTime
        ? fixture.kickoffTime.getTime()
        : null;
      const isSynced = syncedFixtureIds.has(fixture.id);
      finishedFixtureMeta.set(fixture.id, {
        gameweekId: fixture.gameweekId,
        kickoffMs: fxKickoffMs,
        homeTeamId: fixture.homeTeamId,
        awayTeamId: fixture.awayTeamId,
      });
      const entry: FinishedClubFixtureEntry = {
        fixtureId: fixture.id,
        gameweekId: fixture.gameweekId,
        kickoffMs: fxKickoffMs,
        isSynced,
      };
      const hList = clubFinishedFixtures.get(fixture.homeTeamId);
      if (hList) hList.push(entry);
      else clubFinishedFixtures.set(fixture.homeTeamId, [entry]);

      const aList = clubFinishedFixtures.get(fixture.awayTeamId);
      if (aList) aList.push(entry);
      else clubFinishedFixtures.set(fixture.awayTeamId, [entry]);

      if (
        typeof fixture.homeScore === "number" &&
        typeof fixture.awayScore === "number"
      ) {
        const homePts =
          fixture.homeScore > fixture.awayScore
            ? 3
            : fixture.homeScore === fixture.awayScore
              ? 1
              : 0;
        const awayPts =
          fixture.awayScore > fixture.homeScore
            ? 3
            : fixture.awayScore === fixture.homeScore
              ? 1
              : 0;

        const homeRec = ensureClubRecord(fixture.homeTeamId);
        homeRec.homePlayed += 1;
        homeRec.homeGoalsFor += fixture.homeScore;
        homeRec.homeGoalsAgainst += fixture.awayScore;
        homeRec.seasonPoints += homePts;
        homeRec.recentMatches.push({
          gf: fixture.homeScore,
          ga: fixture.awayScore,
          pts: homePts,
        });

        const awayRec = ensureClubRecord(fixture.awayTeamId);
        awayRec.awayPlayed += 1;
        awayRec.awayGoalsFor += fixture.awayScore;
        awayRec.awayGoalsAgainst += fixture.homeScore;
        awayRec.seasonPoints += awayPts;
        awayRec.recentMatches.push({
          gf: fixture.awayScore,
          ga: fixture.homeScore,
          pts: awayPts,
        });

        const fxXgByTeam = fixtureTeamXg.get(fixture.id);
        finishedFixtureSamples.push({
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
          gameweekId: fixture.gameweekId,
          homeGoals: fixture.homeScore,
          awayGoals: fixture.awayScore,
          homeXg: isSynced ? (fxXgByTeam?.get(fixture.homeTeamId) ?? 0) : null,
          awayXg: isSynced ? (fxXgByTeam?.get(fixture.awayTeamId) ?? 0) : null,
        });
      }
      continue;
    }

    if (
      fixture.gameweekId === null ||
      fixture.gameweekId < defaultOpenGwId ||
      isFixtureStartedOrPlayed(fixture, nowMs)
    ) {
      continue;
    }

    const kickoffTime = fixture.kickoffTime
      ? fixture.kickoffTime.toISOString()
      : null;

    pushUpcoming(fixture.homeTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.awayTeam,
      isHome: true,
      difficulty: fixture.teamHDifficulty,
    });

    pushUpcoming(fixture.awayTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.homeTeam,
      isHome: false,
      difficulty: fixture.teamADifficulty,
    });
  }

  const teamNext3Average = new Map<number, number | null>();
  for (const [teamId, list] of allUpcomingByTeam) {
    const vals = list
      .slice(0, 3)
      .map((f) => f.difficulty)
      .filter((v): v is number => v !== null);
    teamNext3Average.set(
      teamId,
      vals.length === 0
        ? null
        : Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 100) / 100
    );
  }

  const teamXgTotals = new Map<number, number>();
  const teamXaTotals = new Map<number, number>();
  const teamXgiTotals = new Map<number, number>();
  const teamXgcTotals = new Map<number, number>();
  for (const p of players) {
    const xg = dec(p.expectedGoals) ?? 0;
    const xa = dec(p.expectedAssists) ?? 0;
    const xgi = dec(p.expectedGoalInvolvements) ?? xg + xa;
    if (xg > 0) {
      teamXgTotals.set(p.team.id, (teamXgTotals.get(p.team.id) ?? 0) + xg);
    }
    if (xa > 0) {
      teamXaTotals.set(p.team.id, (teamXaTotals.get(p.team.id) ?? 0) + xa);
    }
    if (xgi > 0) {
      teamXgiTotals.set(p.team.id, (teamXgiTotals.get(p.team.id) ?? 0) + xgi);
    }
    if (p.position.id === 1 && p.minutes > 0) {
      const pRaw = asRawObject(p.raw);
      const gkXgc = rawNum(pRaw, "expected_goals_conceded") ?? 0;
      if (gkXgc > 0) {
        teamXgcTotals.set(p.team.id, (teamXgcTotals.get(p.team.id) ?? 0) + gkXgc);
      }
    }
  }

  const clubSynthesisInputs: ClubStrengthSynthesisInput[] = [];
  const seenClubIds = new Set<number>();
  const uniqueTeamsMap = new Map<number, PlayerTeamRef>();
  const fdrTeamsMap = new Map<number, FdrTeamDto>();

  for (const player of players) {
    const t = player.team;
    if (!uniqueTeamsMap.has(t.id)) {
      uniqueTeamsMap.set(t.id, {
        id: t.id,
        code: t.code,
        name: t.name,
        nameAr: t.nameAr,
        shortName: t.shortName,
        shortNameAr: t.shortNameAr,
      });
    }

    if (seenClubIds.has(t.id)) continue;
    seenClubIds.add(t.id);

    const teamRaw = asRawObject(t.raw);
    const fallbackStr = t.strength > 0 ? t.strength : 3;
    const rawOvHome = rawNum(teamRaw, "strength_overall_home");
    const rawOvAway = rawNum(teamRaw, "strength_overall_away");
    fdrTeamsMap.set(t.id, {
      id: t.id,
      code: t.code,
      name: t.name,
      nameAr: t.nameAr,
      shortName: t.shortName,
      shortNameAr: t.shortNameAr,
      strength: t.strength,
      strengthAttackHome: t.strengthAttackHome,
      strengthAttackAway: t.strengthAttackAway,
      strengthDefHome: t.strengthDefHome,
      strengthDefAway: t.strengthDefAway,
      overallHomePrior: Math.min(
        5,
        Math.max(1, Math.round(rawOvHome ?? fallbackStr))
      ),
      overallAwayPrior: Math.min(
        5,
        Math.max(1, Math.round(rawOvAway ?? fallbackStr))
      ),
    });

    const rec = clubRecord.get(t.id);
    const last5Matches = rec ? rec.recentMatches.slice(-5) : [];
    clubSynthesisInputs.push({
      id: t.id,
      strength: t.strength,
      strengthAttackHome: t.strengthAttackHome,
      strengthAttackAway: t.strengthAttackAway,
      strengthDefHome: t.strengthDefHome,
      strengthDefAway: t.strengthDefAway,
      rawOverallHome: rawNum(teamRaw, "strength_overall_home"),
      rawOverallAway: rawNum(teamRaw, "strength_overall_away"),
      homePlayed: rec?.homePlayed ?? 0,
      homeGoalsFor: rec?.homeGoalsFor ?? 0,
      homeGoalsAgainst: rec?.homeGoalsAgainst ?? 0,
      awayPlayed: rec?.awayPlayed ?? 0,
      awayGoalsFor: rec?.awayGoalsFor ?? 0,
      awayGoalsAgainst: rec?.awayGoalsAgainst ?? 0,
      teamTotalXg: teamXgTotals.get(t.id) ?? 0,
      teamTotalXgc: teamXgcTotals.get(t.id) ?? 0,
      seasonPoints: rec?.seasonPoints ?? 0,
      recent5Played: last5Matches.length,
      recent5GoalsFor: last5Matches.reduce((s, m) => s + m.gf, 0),
      recent5GoalsAgainst: last5Matches.reduce((s, m) => s + m.ga, 0),
      recent5Points: last5Matches.reduce((s, m) => s + m.pts, 0),
    });
  }

  const strengthMap = computeIterativeClubStrengths(
    clubSynthesisInputs,
    finishedFixtureSamples
  );
  const baseStrengthAverages = computeLeagueStrengthAverages(strengthMap.values());
  const strengthAverages = applyMarketAndEloClubCalibration(
    strengthMap,
    baseStrengthAverages,
    fixtures
      .filter((f) => !f.finished && f.gameweekId !== null)
      .map((f) => ({ id: f.id, homeTeamId: f.homeTeamId, awayTeamId: f.awayTeamId })),
    hasMarketFixtures ? marketFixturesById : undefined,
    marketIntel.clubElo?.eloByTeamId
  );

  const clubAbsenceByTeam = computeClubAbsenceProfiles(
    players.map((player) => {
      const raw = asRawObject(player.raw);
      const activeOverride = overrideByPlayerId.get(player.id) ?? null;
      const effectiveAvail = resolveEffectiveStatusWithOverride({
        status: player.status,
        chanceOfPlaying: player.chanceOfPlaying,
        override: activeOverride,
        openGwId: defaultOpenGwId,
      });
      return {
        id: player.id,
        teamId: player.team.id,
        positionId: player.position.id,
        status: effectiveAvail.status,
        chanceOfPlaying: effectiveAvail.chanceOfPlaying,
        minutes: player.minutes,
        expectedGoals: dec(player.expectedGoals) ?? 0,
        expectedAssists: dec(player.expectedAssists) ?? 0,
        penaltiesOrder: rawOrder(raw, "penalties_order"),
        redCards: player.redCards,
        news: player.news,
        openGameweekId: defaultOpenGwId,
        referenceTimeMs: nowMs,
        nextFixtures: allUpcomingByTeam.get(player.team.id) ?? [],
        availabilityOverride: activeOverride
          ? { gwId: activeOverride.gwId, status: activeOverride.status }
          : null,
      };
    }),
    defaultOpenGwId,
    Math.min(FPL_FINAL_GW, defaultOpenGwId + 5)
  );

  const plannerPlayers: PlannerPlayer[] = players.map((player) => {
    const teamFinishedFixtures = teamFinished.get(player.team.id) ?? 0;
    const form = dec(player.form);
    const selectedByPercent = dec(player.selectedByPercent);
    const expectedGoals = dec(player.expectedGoals);
    const expectedAssists = dec(player.expectedAssists);
    const expectedGoalInvolvements = dec(player.expectedGoalInvolvements);
    const raw = asRawObject(player.raw);

    const hasPostDeadlineSync =
      latestPassedDeadlineMs === null ||
      player.updatedAt.getTime() >= latestPassedDeadlineMs;
    const transfersInEvent = hasPostDeadlineSync
      ? rawInt(raw, "transfers_in_event", 0)
      : 0;
    const transfersOutEvent = hasPostDeadlineSync
      ? rawInt(raw, "transfers_out_event", 0)
      : 0;
    const defcon = rawInt(raw, "defensive_contribution", 0);
    const starts = rawInt(raw, "starts", 0);
    const penaltiesSaved = rawInt(raw, "penalties_saved", 0);
    const expectedGoalsConceded = rawNum(raw, "expected_goals_conceded");
    const penaltiesOrder = rawOrder(raw, "penalties_order");
    const cornersOrder = rawOrder(raw, "corners_and_indirect_freekicks_order");
    const freekicksOrder = rawOrder(raw, "direct_freekicks_order");
    const netTransfersEvent = transfersInEvent - transfersOutEvent;

    const allTeamUpcoming = allUpcomingByTeam.get(player.team.id) ?? [];
    const nextFixtures = allTeamUpcoming.slice(0, 5);
    const formSpark = sparkByPlayer.get(player.id) ?? EMPTY_SPARK;

    const playerHist = historyByPlayer.get(player.id) ?? [];
    const playerFxMins = minutesByPlayerFixture.get(player.id);
    const playerGwMins = minutesByPlayerGw.get(player.id);
    const rawJoinStr =
      typeof raw?.team_join_date === "string" ? raw.team_join_date : null;
    const joinMs = rawJoinStr ? Date.parse(rawJoinStr) : Number.NaN;
    const curClubFinished = clubFinishedFixtures.get(player.team.id) ?? [];
    const curClubSynced = curClubFinished.filter((f) => f.isSynced);

    // Detect intra-PL transfers (played on another PL club earlier this season) vs overseas mid-season signings
    const prevClubCounts = new Map<number, number>();
    let lastPrevGwId = 0;
    for (const stat of playerHist) {
      if (stat.minutes <= 0) continue;
      const meta = finishedFixtureMeta.get(stat.fixtureId);
      if (
        meta &&
        meta.homeTeamId !== player.team.id &&
        meta.awayTeamId !== player.team.id
      ) {
        if (stat.gameweekId > lastPrevGwId) {
          lastPrevGwId = stat.gameweekId;
        }
        prevClubCounts.set(
          meta.homeTeamId,
          (prevClubCounts.get(meta.homeTeamId) ?? 0) + 1
        );
        prevClubCounts.set(
          meta.awayTeamId,
          (prevClubCounts.get(meta.awayTeamId) ?? 0) + 1
        );
      }
    }

    let recentClubMinutes: number[] | undefined;
    let eligibleClubFixtures = teamFinishedFixtures;

    if (lastPrevGwId > 0) {
      let prevTeamId: number | null = null;
      let bestCount = 0;
      for (const [tid, count] of prevClubCounts) {
        if (count > bestCount) {
          bestCount = count;
          prevTeamId = tid;
        }
      }
      if (prevTeamId !== null && bestCount >= 2) {
        const prevSynced = (clubFinishedFixtures.get(prevTeamId) ?? []).filter(
          (f) => f.isSynced && (f.gameweekId ?? 0) <= lastPrevGwId
        );
        const postSynced = curClubSynced.filter(
          (f) => (f.gameweekId ?? 0) > lastPrevGwId
        );
        const stitched = [...prevSynced, ...postSynced].slice(-6);
        recentClubMinutes =
          stitched.length > 0
            ? stitched.map((f) => playerFxMins?.get(f.fixtureId) ?? 0)
            : undefined;
      } else {
        const last6 = curClubSynced.slice(-6);
        recentClubMinutes =
          last6.length > 0
            ? last6.map((f) => {
                const direct = playerFxMins?.get(f.fixtureId);
                if (direct !== undefined) return direct;
                if (f.gameweekId !== null && f.gameweekId <= lastPrevGwId) {
                  return playerGwMins?.get(f.gameweekId) ?? 0;
                }
                return 0;
              })
            : undefined;
      }
    } else if (
      midSeasonJoinCutoffMs !== null &&
      Number.isFinite(joinMs) &&
      joinMs > midSeasonJoinCutoffMs
    ) {
      const postJoinFinished = curClubFinished.filter(
        (f) => f.kickoffMs !== null && f.kickoffMs >= joinMs
      );
      const postJoinSynced = postJoinFinished
        .filter((f) => f.isSynced)
        .slice(-6);
      eligibleClubFixtures = postJoinFinished.length;
      recentClubMinutes =
        postJoinSynced.length > 0
          ? postJoinSynced.map((f) => playerFxMins?.get(f.fixtureId) ?? 0)
          : undefined;
    } else {
      const last6 = curClubSynced.slice(-6);
      recentClubMinutes =
        last6.length > 0
          ? last6.map((f) => playerFxMins?.get(f.fixtureId) ?? 0)
          : undefined;
    }

    // When every positive appearance is a known start (e.g. 16 apps, 16 starts),
    // preserve `started = true` even on early <60' substitutions without inventing DGW splits.
    if (
      starts > 0 &&
      playerHist.filter((h) => h.minutes > 0).length === starts &&
      playerHist.reduce((sum, r) => sum + r.minutes, 0) === player.minutes &&
      !playerHist.some((h) => h.started === false)
    ) {
      for (const row of playerHist) {
        if (row.minutes > 0) row.started = true;
      }
    }

    const activeOverride = overrideByPlayerId.get(player.id) ?? null;
    const effectiveAvail = resolveEffectiveStatusWithOverride({
      status: player.status,
      chanceOfPlaying: player.chanceOfPlaying,
      override: activeOverride,
      openGwId: defaultOpenGwId,
    });

    const xptsInput = {
      playerId: player.id,
      lastKickoffMs: curClubFinished[curClubFinished.length - 1]?.kickoffMs ?? null,
      positionId: player.position.id,
      teamId: player.team.id,
      nowCost: player.nowCost,
      status: effectiveAvail.status,
      chanceOfPlaying: effectiveAvail.chanceOfPlaying,
      availabilityOverride: activeOverride
        ? { gwId: activeOverride.gwId, status: activeOverride.status }
        : null,
      ...(hasMatchContexts ? { matchContextByTeamGw } : {}),
      ...(hasMarketFixtures ? { marketFixturesById } : {}),
      ...(hasMarketProps ? { marketPlayerPropsByKey } : {}),
      clubAbsence: clubAbsenceByTeam.get(player.team.id) ?? null,
      minutes: player.minutes,
      starts,
      teamFinishedFixtures,
      eligibleClubFixtures,
      form,
      eventPoints: player.eventPoints,
      formSpark,
      goalsScored: player.goalsScored,
      assists: player.assists,
      expectedGoals: expectedGoals ?? 0,
      expectedAssists: expectedAssists ?? 0,
      defcon,
      saves: player.saves,
      penaltiesSaved,
      bonus: player.bonus,
      yellowCards: player.yellowCards,
      redCards: player.redCards,
      penaltiesOrder,
      nextFixtures: allTeamUpcoming,
      news: player.news,
      openGameweekId: defaultOpenGwId,
      latestFinishedGwId,
      referenceTimeMs: nowMs,
      gwHistory: historyByPlayer.get(player.id),
      recentClubMinutes,
      clubTotalXgi: teamXgiTotals.get(player.team.id) ?? 0,
      clubTotalXg: teamXgTotals.get(player.team.id) ?? 0,
      clubTotalXa: teamXaTotals.get(player.team.id) ?? 0,
      predictedStartProb: publishedLineupTeamIds.has(player.team.id)
        ? predictedStarterIds.has(player.id)
          ? player.status === "d"
            ? Math.min(0.85, Math.max(0.25, (player.chanceOfPlaying ?? 75) / 100))
            : 0.9
          : 0.14
        : null,
      rawSignals: {
        creativityRankType: rawOrder(raw, "creativity_rank_type"),
        threatRankType: rawOrder(raw, "threat_rank_type"),
        ictIndexRankType: rawOrder(raw, "ict_index_rank_type"),
        cornersOrder,
        freekicksOrder,
        priceChangePercent: rawNum(raw, "price_change_percent"),
        netTransfersEvent,
        selectedByPercent,
        transfersInEvent,
      },
    };

    const tacticalProfile = computePlayerTacticalProfile(
      xptsInput,
      strengthMap,
      strengthAverages
    );
    const returnFromGw = resolvePlayerReturnFromGw(
      xptsInput,
      defaultOpenGwId,
      FPL_FINAL_GW
    );
    const recent5Roles = resolveRecentMatchRoles(
      recentClubMinutes,
      starts,
      playerHist
    );
    const xptsByGw: Record<number, number> = {};
    const haulProbByGw: Record<number, number> = {};
    const tailsByGw: Record<number, [number, number]> = {};
    const minutesByGw: NonNullable<PlannerPlayer["minutesByGw"]> = {};
    const rotationRiskByGw: Record<number, PlayerRotationRiskLevel> = {};
    let defaultBreakdown = calculatePlayerNextGwXpts(
      xptsInput,
      defaultOpenGwId,
      strengthMap,
      strengthAverages
    );

    const detailWindowEnd = defaultOpenGwId + 5;
    for (let gw = defaultOpenGwId; gw <= FPL_FINAL_GW; gw += 1) {
      if (gw === defaultOpenGwId) {
        xptsByGw[gw] = defaultBreakdown.total;
        haulProbByGw[gw] = defaultBreakdown.haulProb ?? 0;
        if (defaultBreakdown.tails) tailsByGw[gw] = defaultBreakdown.tails;
        if (defaultBreakdown.minutesForecast?.length) {
          minutesByGw[gw] = defaultBreakdown.minutesForecast;
        }
      } else {
        const bd = calculatePlayerNextGwXpts(
          xptsInput,
          gw,
          strengthMap,
          strengthAverages
        );
        xptsByGw[gw] = bd.total;
        haulProbByGw[gw] = bd.haulProb ?? 0;
        if (gw <= detailWindowEnd) {
          if (bd.tails) tailsByGw[gw] = bd.tails;
          if (bd.minutesForecast?.length) minutesByGw[gw] = bd.minutesForecast;
        }
      }
      rotationRiskByGw[gw] = resolvePlayerGwRotationRisk(
        xptsInput,
        gw,
        strengthMap,
        strengthAverages
      );
    }

    // Account for ~12% 1-match yellow-card ban risk in `GW + 1` when 1 booking away
    if (
      tacticalProfile.onSuspensionTightrope &&
      defaultOpenGwId < FPL_FINAL_GW &&
      (xptsByGw[defaultOpenGwId + 1] ?? 0) > 0
    ) {
      xptsByGw[defaultOpenGwId + 1] =
        Math.round(xptsByGw[defaultOpenGwId + 1]! * 0.88 * 10) / 10;
    }

    // Keep `xPtsBreakdown` aligned with `defaultOpenGwId`
    defaultBreakdown = {
      ...defaultBreakdown,
      opponents: defaultBreakdown.opponents,
    };

    // Single Source of Truth overlay: apply active precomputed 6-GW Python `player_xpts`
    // so Planner pitch & Market Dock match the Python HiGHS optimizer 100%!
    const precomputedPlayer = precomputedXpts?.byPlayerId.get(player.id);
    if (precomputedPlayer) {
      for (const [gwStr, entry] of Object.entries(precomputedPlayer)) {
        const gwNum = Number(gwStr);
        if (!Number.isInteger(gwNum)) continue;
        xptsByGw[gwNum] = Math.round(entry.xpts * 10) / 10;
        rotationRiskByGw[gwNum] = entry.rotationRisk;
        if (gwNum === defaultOpenGwId) {
          defaultBreakdown = {
            ...defaultBreakdown,
            total: Math.round(entry.xpts * 10) / 10,
          };
        }
      }
    }

    const priceMillions = player.nowCost > 0 ? player.nowCost / 10 : 4;
    const valueSeasonRaw = rawNum(raw, "value_season");
    const valueSeason =
      valueSeasonRaw !== null
        ? Math.round(valueSeasonRaw * 10) / 10
        : Math.round((player.totalPoints / priceMillions) * 10) / 10;

    const badges = playerBadgeSummary({
      minutes: player.minutes,
      teamFinishedFixtures,
      status: effectiveAvail.status,
      selectedByPercent,
      form,
    });

    const teamRef = uniqueTeamsMap.get(player.team.id)!;

    return {
      id: player.id,
      code: player.code,
      firstName: player.firstName,
      secondName: player.secondName,
      webName: player.webName,
      webNameAr: player.webNameAr,
      team: teamRef,
      position: player.position,
      nowCost: player.nowCost,
      costChangeStart: player.costChangeStart,
      costChangeEvent: player.costChangeEvent,
      totalPoints: player.totalPoints,
      eventPoints: player.eventPoints,
      form,
      pointsPerGame: dec(player.pointsPerGame),
      selectedByPercent,
      minutes: player.minutes,
      starts,
      goalsScored: player.goalsScored,
      assists: player.assists,
      cleanSheets: player.cleanSheets,
      goalsConceded: player.goalsConceded,
      saves: player.saves,
      bonus: player.bonus,
      bps: player.bps,
      yellowCards: player.yellowCards,
      redCards: player.redCards,
      expectedGoals,
      expectedAssists,
      expectedGoalInvolvements,
      expectedGoalsConceded,
      ictIndex: dec(player.ictIndex),
      xgiPer90: per90(
        expectedGoalInvolvements ?? 0,
        player.minutes,
        rawNum(raw, "expected_goal_involvements_per_90")
      ),
      xgPer90: per90(
        expectedGoals ?? 0,
        player.minutes,
        rawNum(raw, "expected_goals_per_90")
      ),
      xaPer90: per90(
        expectedAssists ?? 0,
        player.minutes,
        rawNum(raw, "expected_assists_per_90")
      ),
      xgcPer90: per90(
        expectedGoalsConceded ?? 0,
        player.minutes,
        rawNum(raw, "expected_goals_conceded_per_90")
      ),
      defcon,
      defconPer90: per90(
        defcon,
        player.minutes,
        rawNum(raw, "defensive_contribution_per_90")
      ),
      savesPer90: per90(player.saves, player.minutes, rawNum(raw, "saves_per_90")),
      penaltiesSaved,
      valueSeason,
      epNext: defaultBreakdown.total,
      xPtsBreakdown: defaultBreakdown,
      transfersInEvent,
      transfersOutEvent,
      netTransfersEvent: transfersInEvent - transfersOutEvent,
      transfersGameweekId: defaultOpenGwId,
      penaltiesOrder,
      cornersOrder,
      freekicksOrder,
      news: player.news,
      newsAr: player.newsAr,
      status: effectiveAvail.status,
      chanceOfPlaying: effectiveAvail.chanceOfPlaying,
      teamFinishedFixtures,
      nextFixtures,
      next3Average: teamNext3Average.get(player.team.id) ?? null,
      formSpark,
      badgeKinds: badges.kinds,
      availability: badges.availability,
      xptsByGw,
      haulProbByGw,
      ...(Object.keys(tailsByGw).length > 0 ? { tailsByGw } : {}),
      ...(Object.keys(minutesByGw).length > 0 ? { minutesByGw } : {}),
      tacticalProfile,
      returnFromGw,
      eligibleClubFixtures,
      recent5Roles,
      rotationRiskByGw,
    };
  });

  const optimalXiXptsByGw: Record<number, number> = {};
  for (let gw = defaultOpenGwId; gw <= FPL_FINAL_GW; gw += 1) {
    optimalXiXptsByGw[gw] = computeOptimalGwXiXpts(plannerPlayers, gw);
  }

  const collator = new Intl.Collator("en", { sensitivity: "base" });
  const sortedTeams = Array.from(uniqueTeamsMap.values()).sort((a, b) =>
    collator.compare(formatPlayerClubName(a), formatPlayerClubName(b))
  );

  // Derive live Premier League table rank (1..20), 5-GW momentum & true attack/defence ratios
  const safeAvgAttH = strengthAverages.attackHome > 0 ? strengthAverages.attackHome : 1160;
  const safeAvgAttA = strengthAverages.attackAway > 0 ? strengthAverages.attackAway : 1160;
  const safeAvgDefH = strengthAverages.defHome > 0 ? strengthAverages.defHome : 1160;
  const safeAvgDefA = strengthAverages.defAway > 0 ? strengthAverages.defAway : 1160;

  const tableRows = sortedTeams.map((t) => {
    const rec = clubRecord.get(t.id);
    const allMatches = rec?.recentMatches ?? [];
    const played = (rec?.homePlayed ?? 0) + (rec?.awayPlayed ?? 0);
    const gf = (rec?.homeGoalsFor ?? 0) + (rec?.awayGoalsFor ?? 0);
    const ga = (rec?.homeGoalsAgainst ?? 0) + (rec?.awayGoalsAgainst ?? 0);
    const pts = rec?.seasonPoints ?? 0;
    const cleanSheets = allMatches.filter((m) => m.ga === 0).length;
    const conceded2PlusCount = allMatches.filter((m) => m.ga >= 2).length;
    let no2PlusStreak = 0;
    for (let i = allMatches.length - 1; i >= 0; i -= 1) {
      if (allMatches[i]!.ga < 2) no2PlusStreak += 1;
      else break;
    }
    const last5 = allMatches.slice(-5);
    return {
      teamId: t.id,
      played,
      pts,
      gd: gf - ga,
      gf,
      ga,
      cleanSheets,
      conceded2PlusCount,
      no2PlusStreak,
      recent5Played: last5.length,
      recent5Points: last5.reduce((s, m) => s + m.pts, 0),
      recent5Gf: last5.reduce((s, m) => s + m.gf, 0),
      recent5Ga: last5.reduce((s, m) => s + m.ga, 0),
      recent5CleanSheets: last5.filter((m) => m.ga === 0).length,
      recent5Conceded2Plus: last5.filter((m) => m.ga >= 2).length,
    };
  });
  tableRows.sort(
    (a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.teamId - b.teamId
  );

  const clubHealthByTeamId: Record<number, PlannerClubHealth> = {};
  tableRows.forEach((row, idx) => {
    const st = strengthMap.get(row.teamId);
    const defenceLeakinessRatio = st
      ? Math.round(
          0.5 *
            (safeAvgDefH / Math.max(760, st.strengthDefHome) +
              safeAvgDefA / Math.max(760, st.strengthDefAway)) *
            100
        ) / 100
      : 1;
    const attackStrengthRatio = st
      ? Math.round(
          0.5 *
            (st.strengthAttackHome / safeAvgAttH +
              st.strengthAttackAway / safeAvgAttA) *
            100
        ) / 100
      : 1;

    const recentDefMomentum = st?.recentDefMomentum ?? 1;
    const recentAttMomentum = st?.recentAttMomentum ?? 1;
    const conceded2PlusRate =
      st?.conceded2PlusRate ??
      (row.played > 0
        ? Math.round((row.conceded2PlusCount / row.played) * 100) / 100
        : 0.38);

    let defTrend: ClubDefenceTrend = "steady";
    if (
      (defenceLeakinessRatio <= 0.8 && row.recent5Ga <= 5) ||
      (row.recent5Played >= 4 &&
        row.recent5Ga <= 3 &&
        row.no2PlusStreak >= 3) ||
      (defenceLeakinessRatio <= 0.86 &&
        recentDefMomentum <= 0.89 &&
        row.recent5Ga <= 4)
    ) {
      defTrend = "fortress";
    } else if (
      defenceLeakinessRatio >= 1.15 ||
      (row.recent5Played >= 4 && row.recent5Ga >= 10) ||
      (recentDefMomentum >= 1.14 && row.recent5Ga >= 8)
    ) {
      defTrend = "leaking";
    } else if (
      row.recent5Played >= 4 &&
      recentDefMomentum <= 0.89 &&
      row.recent5Ga <= 5
    ) {
      defTrend = "improving";
    }

    let attTrend: ClubAttackTrend = "steady";
    if (
      (attackStrengthRatio >= 1.15 && row.recent5Gf >= 8) ||
      (row.recent5Played >= 4 && row.recent5Gf >= 10) ||
      (recentAttMomentum >= 1.14 && row.recent5Gf >= 7)
    ) {
      attTrend = "surging";
    } else if (
      (attackStrengthRatio <= 0.84 && row.recent5Gf <= 5) ||
      (row.recent5Played >= 4 && row.recent5Gf <= 3) ||
      (recentAttMomentum <= 0.86 && row.recent5Gf <= 5)
    ) {
      attTrend = "blunt";
    }

    clubHealthByTeamId[row.teamId] = {
      leagueRank: idx + 1,
      played: row.played,
      seasonPoints: row.pts,
      seasonPpg:
        row.played > 0
          ? Math.round((row.pts / row.played) * 100) / 100
          : 1.35,
      recent5Played: row.recent5Played,
      recent5Points: row.recent5Points,
      recent5Gf: row.recent5Gf,
      recent5Ga: row.recent5Ga,
      defenceLeakinessRatio,
      attackStrengthRatio,
      seasonGf: row.gf,
      seasonGa: row.ga,
      cleanSheets: row.cleanSheets,
      conceded2PlusCount: row.conceded2PlusCount,
      no2PlusStreak: row.no2PlusStreak,
      recent5CleanSheets: row.recent5CleanSheets,
      recent5Conceded2Plus: row.recent5Conceded2Plus,
      recentDefMomentum,
      recentAttMomentum,
      defTrend,
      attTrend,
      conceded2PlusRate,
    };
  });

  const fdrFixtures: FdrFixtureDto[] = fixtures.map((fx) => ({
    id: fx.id,
    gameweekId: fx.gameweekId,
    kickoffTime: fx.kickoffTime ? fx.kickoffTime.toISOString() : null,
    homeTeamId: fx.homeTeamId,
    awayTeamId: fx.awayTeamId,
    homeDifficulty: fx.teamHDifficulty,
    awayDifficulty: fx.teamADifficulty,
    homeScore: fx.homeScore,
    awayScore: fx.awayScore,
    finished: fx.finished,
    started: fx.started,
  }));

  const fdrDataset: FdrDataset = {
    teams: Array.from(fdrTeamsMap.values()).sort((a, b) =>
      a.shortName.localeCompare(b.shortName)
    ),
    gameweeks,
    fixtures: fdrFixtures,
  };

  // Build compact cached Odds API player props lookup (`[gwId][playerId]`) with 0 extra API calls
  const upcomingFixtureById = new Map<number, number>();
  for (const fx of fixtures) {
    if (!fx.finished && fx.gameweekId !== null) {
      upcomingFixtureById.set(fx.id, fx.gameweekId);
    }
  }
  const marketPlayerOddsByGw: NonNullable<PlannerDataset["marketPlayerOddsByGw"]> = {};
  let oddsMaxBookmakers = 0;
  let oddsHasPinnacle = false;
  for (const fxOdds of Object.values(marketIntel.odds.fixturesById)) {
    const fxGw = upcomingFixtureById.get(fxOdds.fixtureId);
    if (fxGw === undefined) continue;
    if (fxOdds.bookmakersCount > oddsMaxBookmakers) {
      oddsMaxBookmakers = fxOdds.bookmakersCount;
    }
    if (fxOdds.hasPinnacle) oddsHasPinnacle = true;
    const propsEntries = Object.entries(fxOdds.playerProps ?? {});
    if (propsEntries.length === 0) continue;
    if (!marketPlayerOddsByGw[fxGw]) marketPlayerOddsByGw[fxGw] = {};
    const gwBucket = marketPlayerOddsByGw[fxGw]!;
    for (const [rawPid, prop] of propsEntries) {
      const pid = Number(rawPid);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      const ags = Math.round(prop.anytimeGoalProb * 1000) / 1000;
      const aa =
        typeof prop.anytimeAssistProb === "number" && Number.isFinite(prop.anytimeAssistProb)
          ? Math.round(prop.anytimeAssistProb * 1000) / 1000
          : undefined;
      const existing = gwBucket[pid];
      if (!existing) {
        gwBucket[pid] = aa !== undefined ? { ags, aa } : { ags };
      } else {
        // Double GW: combine `1 - (1 - p1)(1 - p2)` for at-least-1 goal/assist probability
        const combinedAgs =
          Math.round((1 - (1 - existing.ags) * (1 - ags)) * 1000) / 1000;
        const combinedAa =
          existing.aa !== undefined || aa !== undefined
            ? Math.round(
                (1 - (1 - (existing.aa ?? 0)) * (1 - (aa ?? 0))) * 1000
              ) / 1000
            : undefined;
        gwBucket[pid] =
          combinedAa !== undefined
            ? { ags: combinedAgs, aa: combinedAa }
            : { ags: combinedAgs };
      }
    }
  }
  const hasMarketPlayerOdds = Object.keys(marketPlayerOddsByGw).length > 0;
  const marketOddsMeta =
    oddsMaxBookmakers > 0
      ? {
          updatedAt: marketIntel.odds.propsUpdatedAt ?? marketIntel.odds.matchUpdatedAt ?? marketIntel.odds.updatedAt,
          maxBookmakers: oddsMaxBookmakers,
          hasPinnacle: oddsHasPinnacle,
        }
      : undefined;

  return {
    data: {
      players: plannerPlayers,
      teams: sortedTeams,
      gameweeks,
      teamFixtures,
      optimalXiXptsByGw,
      clubHealthByTeamId,
      fdrDataset,
      ...(upcomingProjectedSchedule.length > 0
        ? { projectedSchedule: upcomingProjectedSchedule }
        : {}),
      ...(hasMarketPlayerOdds ? { marketPlayerOddsByGw } : {}),
      ...(marketOddsMeta ? { marketOddsMeta } : {}),
    },
    meta,
  };
}

async function queryCompactPlannerDataset(): Promise<
  Fresh<CompactPlannerDataset>
> {
  const res = await queryPlannerDataset();
  return {
    data: res.data ? dehydratePlannerDataset(res.data) : null,
    meta: res.meta,
  };
}

export const getCompactPlannerDataset = cachedRead(
  queryCompactPlannerDataset,
  ["planner-dataset-v25"],
  {
    revalidate: 3600,
    tags: [TAGS.bootstrap, TAGS.fixtures, TAGS.content],
  }
);

export async function getPlannerDataset(): Promise<Fresh<PlannerDataset>> {
  const res = await getCompactPlannerDataset();
  return {
    data: res.data ? hydratePlannerDataset(res.data) : null,
    meta: res.meta,
  };
}

async function readOrFetchManagerSummary(
  managerId: number,
  forceRefresh: boolean
): Promise<
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerSummary>(CACHE_KEYS.entry(managerId));
    if (cached) return { ok: true, manager: cached.value };
  }

  const fetched = await fetchManagerEntry(managerId);
  if (!fetched.ok) return fetched;

  await cacheSet(
    CACHE_KEYS.entry(managerId),
    fetched.manager,
    CACHE_TTL_SECONDS.entry
  );
  return { ok: true, manager: fetched.manager };
}

function buildLineupFromFplPicks(picks: FplManagerPicks["picks"]): PlannerLineupPlan {
  const sorted = [...picks].sort((a, b) => a.position - b.position);
  const starterIds = sorted
    .filter((p) => p.position <= 11)
    .map((p) => p.element);
  const benchIds = sorted
    .filter((p) => p.position > 11)
    .map((p) => p.element);
  const captainId = sorted.find((p) => p.isCaptain)?.element ?? starterIds[0] ?? null;
  const viceCaptainId =
    sorted.find((p) => p.isViceCaptain)?.element ??
    starterIds.find((id) => id !== captainId) ??
    null;

  return {
    starterIds,
    benchIds,
    captainId,
    viceCaptainId,
  };
}

function flattenHistoryChips(
  history: FplManagerHistory | null
): PlannerHistoricalChip[] {
  if (!history) return [];
  const out: PlannerHistoricalChip[] = [];
  for (const usage of history.chips) {
    for (const event of usage.events) {
      out.push({ code: usage.code, event });
    }
  }
  out.sort((a, b) => a.event - b.event);
  return out;
}

/**
 * Loads a complete `PlannerManagerSeed` + `PlannerDraftPayload` for any valid
 * FPL Manager ID (`linked` or `imported`), including exact Free Transfers,
 * 50%-profit purchase prices, historical chip usage, and automatic Free-Hit
 * squad reversion when the manager activated Free Hit in the latest locked GW.
 */
export async function loadManagerPlannerSeed({
  managerId,
  baseGw,
  dataset,
  origin,
  forceRefresh = false,
  cacheOnly = false,
}: {
  managerId: number;
  baseGw: number;
  dataset: PlannerDataset;
  origin: "linked" | "imported";
  forceRefresh?: boolean;
  /** When `true` on initial SSR, returns immediately on Redis cache hit and `null` on miss. */
  cacheOnly?: boolean;
}): Promise<{
  ok: true;
  seed: PlannerManagerSeed;
  payload: PlannerDraftPayload;
} | {
  ok: false;
  reason: "invalid_id" | "not_found" | "unavailable" | "cache_miss";
}> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const latestLockedGw = Math.max(1, baseGw - 1);

  if (cacheOnly) {
    const [cEntry, cHist, cTrans, cPicks] = await Promise.all([
      cacheGet<FplManagerSummary>(CACHE_KEYS.entry(managerId)),
      cacheGet<FplManagerHistory>(CACHE_KEYS.entryHistory(managerId, latestLockedGw)),
      cacheGet<FplManagerTransfer[]>(CACHE_KEYS.entryTransfers(managerId, latestLockedGw)),
      cacheGet<FplManagerPicks>(CACHE_KEYS.entryPicks(managerId, latestLockedGw)),
    ]);

    if (
      !cEntry ||
      !cHist ||
      !cTrans ||
      !cPicks ||
      cPicks.value.picks.length !== 15 ||
      (cPicks.value.entryHistory &&
        cPicks.value.entryHistory.event !== latestLockedGw) ||
      !cHist.value.current.some((r) => r.event === latestLockedGw)
    ) {
      return { ok: false, reason: "cache_miss" };
    }

    let effectivePicks = cPicks.value;
    let sourceGw = latestLockedGw;
    let initialBank = cPicks.value.entryHistory?.bank ?? cEntry.value.bank ?? 0;

    if (effectivePicks.activeChip === "freehit" && latestLockedGw > 1) {
      const preFhCached = await cacheGet<FplManagerPicks>(
        CACHE_KEYS.entryPicks(managerId, latestLockedGw - 1)
      );
      if (!preFhCached || preFhCached.value.picks.length !== 15) {
        return { ok: false, reason: "cache_miss" };
      }
      effectivePicks = preFhCached.value;
      sourceGw = latestLockedGw - 1;
      const preFhHistRow = cHist.value.current.find(
        (r) => r.event === latestLockedGw - 1
      );
      initialBank =
        effectivePicks.entryHistory?.bank ?? preFhHistRow?.bank ?? initialBank;
    }

    return finalizeSeedFromLoadedData({
      summary: cEntry.value,
      history: cHist.value,
      transfers: cTrans.value,
      picks: effectivePicks,
      sourceGw,
      initialBank,
      baseGw,
      dataset,
      origin,
    });
  }

  let entryRes = await readOrFetchManagerSummary(managerId, forceRefresh);
  if (!entryRes.ok) return entryRes;

  // Guard against stale pre-deadline `entry:{id}` cache right after a GW deadline flips:
  // if Redis still reports `currentEvent < latestLockedGw` even though `latestLockedGw` is
  // already active (deadline passed >20m ago or marked `isCurrent`), force one fresh entry fetch
  // so managers immediately see their newly locked GW squad & bank instead of last GW's picks.
  if (
    !forceRefresh &&
    typeof entryRes.manager.currentEvent === "number" &&
    entryRes.manager.currentEvent < latestLockedGw
  ) {
    const lockedGwMeta = dataset.gameweeks.find((g) => g.id === latestLockedGw);
    const lockedDeadlineMs = lockedGwMeta
      ? Date.parse(lockedGwMeta.deadlineTime)
      : NaN;
    const deadlinePassed20m =
      Number.isFinite(lockedDeadlineMs) &&
      Date.now() - lockedDeadlineMs >= 20 * 60_000;
    if (lockedGwMeta?.isCurrent || deadlinePassed20m) {
      const refreshed = await readOrFetchManagerSummary(managerId, true);
      if (refreshed.ok) {
        entryRes = refreshed;
      }
    }
  }

  const summary = entryRes.manager;
  const targetLockedGw = latestLockedGw;

  const [initialHistory, initialTransfers, primaryPicks] = await Promise.all([
    loadManagerHistory(managerId, forceRefresh, targetLockedGw),
    loadManagerTransfers(managerId, forceRefresh, targetLockedGw),
    loadManagerGwPicks(managerId, targetLockedGw),
  ]);
  let history = initialHistory;
  let transfers = initialTransfers;

  if (!primaryPicks || primaryPicks.data.picks.length !== 15) {
    return { ok: false, reason: "unavailable" };
  }

  // Guard against stale `entry:history:gw{N}` / `entry:transfers:gw{N}` Redis
  // entries that were cached right after deadline while FPL was still updating:
  // once `targetLockedGw` picks are live, force-refresh history & transfers if
  // the cached history does not yet contain `targetLockedGw` so FT, chips, and
  // purchase/selling prices are 100% post-deadline accurate.
  if (
    !forceRefresh &&
    !primaryPicks.isProjected &&
    primaryPicks.sourceGw === targetLockedGw &&
    (!history || !history.current.some((r) => r.event === targetLockedGw))
  ) {
    const [freshHistory, freshTransfers] = await Promise.all([
      loadManagerHistory(managerId, true, targetLockedGw),
      loadManagerTransfers(managerId, true, targetLockedGw),
    ]);
    if (freshHistory) history = freshHistory;
    if (freshTransfers) transfers = freshTransfers;
  }

  let effectivePicks = primaryPicks.data;
  let sourceGw = primaryPicks.sourceGw;
  let initialBank =
    primaryPicks.data.entryHistory?.bank ??
    (typeof summary.bank === "number" ? summary.bank : 0);

  // Official FPL Free Hit Revert: if `sourceGw` used Free Hit, load `sourceGw - 1`
  if (effectivePicks.activeChip === "freehit" && sourceGw > 1) {
    const reverted = await loadManagerGwPicks(managerId, sourceGw - 1);
    if (reverted && reverted.data.picks.length === 15) {
      effectivePicks = reverted.data;
      sourceGw = reverted.sourceGw;
      const preFhRow = history?.current.find((r) => r.event === sourceGw);
      initialBank =
        effectivePicks.entryHistory?.bank ?? preFhRow?.bank ?? initialBank;
    }
  }

  return finalizeSeedFromLoadedData({
    summary,
    history,
    transfers: transfers ?? [],
    picks: effectivePicks,
    sourceGw,
    initialBank,
    baseGw,
    dataset,
    origin,
  });
}

async function finalizeSeedFromLoadedData({
  summary,
  history,
  transfers,
  picks,
  sourceGw,
  initialBank,
  baseGw,
  dataset,
  origin,
}: {
  summary: FplManagerSummary;
  history: FplManagerHistory | null;
  transfers: FplManagerTransfer[];
  picks: FplManagerPicks;
  sourceGw: number;
  initialBank: number;
  baseGw: number;
  dataset: PlannerDataset;
  origin: "linked" | "imported";
}): Promise<{
  ok: true;
  seed: PlannerManagerSeed;
  payload: PlannerDraftPayload;
}> {
  const squadIds = picks.picks.map((p) => p.element);
  const firstEvent = history?.current[0]?.event ?? 1;
  const historicalChips = flattenHistoryChips(history);

  const playerPriceMap = new Map(
    dataset.players.map((p) => [
      p.id,
      { nowCost: p.nowCost, costChangeStart: p.costChangeStart },
    ])
  );

  let firstEventValueMap: Map<number, number> | undefined;
  if (firstEvent > 1 && squadIds.length > 0) {
    const statRows = await prisma.playerGameweekStat.findMany({
      where: { gameweekId: firstEvent, playerId: { in: squadIds } },
      select: { playerId: true, value: true },
    });
    firstEventValueMap = new Map();
    for (const row of statRows) {
      if (row.value > 0 && !firstEventValueMap.has(row.playerId)) {
        firstEventValueMap.set(row.playerId, row.value);
      }
    }
  }

  const initialSquad = reconstructSquadPurchasePrices({
    squadIds,
    transfers,
    historicalChips,
    firstEvent,
    playerPriceMap,
    firstEventValueMap,
  });

  const initialFreeTransfers = reconstructFreeTransfersFromHistory(
    history?.current ?? []
  );
  const initialLineup = buildLineupFromFplPicks(picks.picks);

  const seed: PlannerManagerSeed = {
    managerId: summary.id,
    managerName: summary.managerName,
    teamName: summary.teamName,
    overallRank: summary.overallRank,
    overallPoints: summary.overallPoints,
    baseGw,
    sourceGw,
    initialBank,
    initialFreeTransfers,
    initialSquad,
    initialLineup,
    historicalChips,
  };

  const recentTransfers = transfers
    .filter(
      (t) =>
        t.event >= Math.max(1, baseGw - 3) &&
        t.event < baseGw &&
        !historicalChips.some((c) => c.event === t.event && c.code === "freehit")
    )
    .map((t) => ({
      event: t.event,
      outId: t.elementOut,
      inId: t.elementIn,
      soldFor: t.elementOutCost,
    }));

  const payload: PlannerDraftPayload = {
    version: 1,
    origin,
    sourceManagerId: summary.id,
    sourceTeamName: summary.teamName || null,
    sourceGw,
    ...(recentTransfers.length > 0 ? { recentTransfers } : {}),
    baseGw,
    initialBank,
    initialFreeTransfers,
    bankOverride: null,
    ftOverride: null,
    initialSquad,
    initialLineup,
    historicalChips,
    decisions: {},
  };

  return { ok: true, seed, payload };
}

export async function listUserPlannerDrafts(
  userId: string,
  fallbackBaseGw: number
): Promise<SavedPlannerDraftDto[]> {
  const rows = await prisma.savedSquad.findMany({
    where: { userId },
    orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
    select: {
      id: true,
      name: true,
      formation: true,
      isActive: true,
      updatedAt: true,
      squad: true,
    },
  });

  const drafts: SavedPlannerDraftDto[] = [];
  for (const row of rows) {
    const parsed = parsePlannerDraftPayload(row.squad, fallbackBaseGw);
    if (!parsed) continue;
    drafts.push({
      id: row.id,
      name: row.name,
      formation: row.formation,
      isActive: row.isActive,
      updatedAt: row.updatedAt.toISOString(),
      payload: parsed,
    });
  }

  return drafts;
}
