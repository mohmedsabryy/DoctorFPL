import { fetchElementSummary } from "@/lib/fpl-api";
import { cacheGet, cacheSet } from "@/lib/fpl-cache";
import {
  resolveEffectiveStatusWithOverride,
  type MatchContextTag,
  type PlayerAvailabilityOverrideEntry,
} from "@/lib/planner-intel-types";
import { prisma } from "@/lib/prisma";
import { playerBadgeSummary } from "@/lib/player-badges";
import type {
  FormSpark,
  NextFixture,
  PlayerBoardItem,
  PlayerDetail,
  PlayerHistoryItem,
} from "@/lib/player-types";
import {
  applyMarketAndEloClubCalibration,
  calculatePlayerNextGwXpts,
  computeClubAbsenceProfiles,
  computeIterativeClubStrengths,
  computeLeagueStrengthAverages,
  type ClubStrengthSynthesisInput,
  type FinishedFixtureStrengthSample,
  type PlayerGwHistoryPoint,
} from "@/lib/xpts";
import { cachedRead, TAGS } from "./cache";
import { loadHistoricalMatchEvidence } from "./match-starts";
import {
  buildMarketFixtureMap,
  buildMarketPlayerPropsByKey,
  loadMarketIntelBundle,
} from "./market-odds";
import { loadPlannerIntelConfig } from "./planner-intel";
import {
  FRESHNESS_MS,
  freshnessMeta,
  isStale,
  type Fresh,
  type FreshMeta,
} from "./freshness";

/**
 * Player-domain reads over the Postgres mirror + on-demand Redis-cached
 * match-by-match history for the open dossier.
 */

export type PlayerRef = {
  id: number;
  code: number;
  webName: string;
  teamId: number;
  positionId: number;
  /** GKP/DEF/MID/FWD — the stats table labels rows "team · position". */
  positionShort: string;
};

const TEAM_SELECT = {
  id: true,
  code: true,
  name: true,
  nameAr: true,
  shortName: true,
  shortNameAr: true,
} as const;

const BOARD_TEAM_SELECT = {
  ...TEAM_SELECT,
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

const EMPTY_SPARK: FormSpark = [null, null, null, null, null];
const LIVE_HISTORY_TTL_SECONDS = 6 * 60 * 60;

/** Prisma Decimal -> number, or null when the column is null. */
function dec(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value.toString());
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

function rawInt(record: Record<string, unknown> | null, key: string, fallback = 0): number {
  const val = rawNum(record, key);
  return val !== null ? Math.trunc(val) : fallback;
}

function rawOrder(record: Record<string, unknown> | null, key: string): number | null {
  const val = rawNum(record, key);
  return val !== null && Number.isInteger(val) && val > 0 ? val : null;
}

function asRawObject(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function per90(stat: number, minutes: number, rawFallback: number | null): number {
  if (rawFallback !== null) return Math.round(rawFallback * 100) / 100;
  if (minutes < 90) return 0;
  return Math.round(((stat / minutes) * 90) * 100) / 100;
}

function push<T>(map: Map<number, T[]>, key: number, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * A fixture is no longer "upcoming" as soon as it has finished, officially
 * started, or crossed its scheduled kick-off timestamp.
 */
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

export async function queryPlayerIndexForTeams(
  teamIds: number[]
): Promise<Fresh<PlayerRef[]>> {
  if (teamIds.length === 0) {
    return { data: [], meta: await freshnessMeta("bootstrap") };
  }

  const [rows, meta] = await Promise.all([
    prisma.player.findMany({
      where: { teamId: { in: teamIds } },
      orderBy: [{ teamId: "asc" }, { id: "asc" }],
      select: {
        id: true,
        code: true,
        webName: true,
        teamId: true,
        positionId: true,
        position: { select: { shortName: true } },
      },
    }),
    freshnessMeta("bootstrap"),
  ]);

  return {
    data: rows.map((row) => ({
      id: row.id,
      code: row.code,
      webName: row.webName,
      teamId: row.teamId,
      positionId: row.positionId,
      positionShort: row.position.shortName,
    })),
    meta,
  };
}

export const playerIndexForTeams = cachedRead(
  queryPlayerIndexForTeams,
  ["player-index"],
  { revalidate: 1800, tags: [TAGS.bootstrap] }
);

export async function queryPlayerBoard(): Promise<Fresh<PlayerBoardItem[]>> {
  const [players, fixtures, gameweeks, meta] = await Promise.all([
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
      orderBy: [
        { gameweekId: "asc" },
        { kickoffTime: "asc" },
        { id: "asc" },
      ],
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
        deadlineTime: true,
        finished: true,
        isCurrent: true,
        isNext: true,
      },
    }),
    freshnessMeta("bootstrap"),
  ]);

  const nowMs = Date.now();
  const current = gameweeks.find((gameweek) => gameweek.isCurrent);
  const next = gameweeks.find((gameweek) => gameweek.isNext);

  // Latest deadline that has already locked, and the next open transfer GW
  let latestPassedDeadlineGw: (typeof gameweeks)[number] | null = null;
  let openTransferGw: (typeof gameweeks)[number] | null = null;
  for (const gw of gameweeks) {
    if (gw.deadlineTime.getTime() <= nowMs) {
      latestPassedDeadlineGw = gw;
    } else if (!openTransferGw) {
      openTransferGw = gw;
    }
  }

  const transfersGameweekId =
    openTransferGw?.id ??
    next?.id ??
    (current ? (current.finished ? current.id + 1 : current.id) : 1);

  const activeMatchdayGwId =
    latestPassedDeadlineGw && !latestPassedDeadlineGw.finished
      ? latestPassedDeadlineGw.id
      : current && !current.finished
        ? current.id
        : null;

  const minUpcomingGw = activeMatchdayGwId ?? transfersGameweekId;
  const latestPassedDeadlineMs = latestPassedDeadlineGw
    ? latestPassedDeadlineGw.deadlineTime.getTime()
    : null;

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
  const lastFive = gameweeks
    .filter((gameweek) => completedGwSet.has(gameweek.id))
    .slice(-5);
  const sparkIndex = new Map<number, number>();
  lastFive.forEach((gameweek, index) => {
    sparkIndex.set(gameweek.id, 5 - lastFive.length + index);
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
        where: { gameweekId: transfersGameweekId, status: "PUBLISHED" },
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
    if (ov.gwId === transfersGameweekId) {
      overrideByPlayerId.set(ov.playerId, ov);
    }
  }
  const matchContextByTeamGw: Record<string, MatchContextTag> = {};
  for (const mc of intelConfig.matchContexts) {
    if (mc.gwId >= transfersGameweekId) {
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

    const index = sparkIndex.get(stat.gameweekId);
    if (index === undefined) continue;

    let spark = sparkByPlayer.get(stat.playerId);
    if (!spark) {
      spark = [null, null, null, null, null];
      sparkByPlayer.set(stat.playerId, spark);
    }
    spark[index] = (spark[index] ?? 0) + stat.points;
  }

  const gw4Row =
    gameweeks.find((gw) => gw.id === 4) ??
    gameweeks[Math.min(3, Math.max(0, gameweeks.length - 1))];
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
  const nextByTeam = new Map<number, NextFixture[]>();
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
      push(clubFinishedFixtures, fixture.homeTeamId, entry);
      push(clubFinishedFixtures, fixture.awayTeamId, entry);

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
      fixture.gameweekId < minUpcomingGw ||
      isFixtureStartedOrPlayed(fixture, nowMs)
    ) {
      continue;
    }

    const kickoffTime = fixture.kickoffTime
      ? fixture.kickoffTime.toISOString()
      : null;

    push(nextByTeam, fixture.homeTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.awayTeam,
      isHome: true,
      difficulty: fixture.teamHDifficulty,
    });
    push(nextByTeam, fixture.awayTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.homeTeam,
      isHome: false,
      difficulty: fixture.teamADifficulty,
    });
  }

  const teamNext3Average = new Map<number, number | null>();
  for (const [teamId, list] of nextByTeam) {
    const values = list
      .slice(0, 3)
      .map((fixture) => fixture.difficulty)
      .filter((value): value is number => value !== null);
    teamNext3Average.set(
      teamId,
      values.length === 0
        ? null
        : Math.round(
            (values.reduce((sum, value) => sum + value, 0) / values.length) *
              100
          ) / 100
    );
    nextByTeam.set(teamId, list.slice(0, 5));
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
  for (const player of players) {
    if (seenClubIds.has(player.team.id)) continue;
    seenClubIds.add(player.team.id);

    const t = player.team;
    const teamRaw = asRawObject(t.raw);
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
        openGwId: transfersGameweekId,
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
        openGameweekId: transfersGameweekId,
        referenceTimeMs: nowMs,
        nextFixtures: nextByTeam.get(player.team.id) ?? [],
        availabilityOverride: activeOverride
          ? { gwId: activeOverride.gwId, status: activeOverride.status }
          : null,
      };
    }),
    minUpcomingGw,
    Math.min(38, transfersGameweekId + 5)
  );

  const rows: PlayerBoardItem[] = players.map((player) => {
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
    const nextFixtures = nextByTeam.get(player.team.id) ?? [];
    const formSpark = sparkByPlayer.get(player.id) ?? EMPTY_SPARK;

    // If the club still has an unplayed match in the active matchday GW, project
    // that GW; once their match starts/finishes, automatically project the next
    // open transfer GW (`transfersGameweekId`), preserving real Blank GW 0.0s.
    const targetPlayerGwId =
      activeMatchdayGwId !== null &&
      nextFixtures.some((fix) => fix.gameweekId === activeMatchdayGwId)
        ? activeMatchdayGwId
        : transfersGameweekId;

    const playerHist = historyByPlayer.get(player.id) ?? [];
    const playerFxMins = minutesByPlayerFixture.get(player.id);
    const playerGwMins = minutesByPlayerGw.get(player.id);
    const rawJoinStr =
      typeof raw?.team_join_date === "string" ? raw.team_join_date : null;
    const joinMs = rawJoinStr ? Date.parse(rawJoinStr) : Number.NaN;
    const curClubFinished = clubFinishedFixtures.get(player.team.id) ?? [];
    const curClubSynced = curClubFinished.filter((f) => f.isSynced);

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
    const netTransfersEvent = transfersInEvent - transfersOutEvent;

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
      openGwId: transfersGameweekId,
    });

    const xPtsBreakdown = calculatePlayerNextGwXpts(
      {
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
        nextFixtures,
        news: player.news,
        openGameweekId: transfersGameweekId,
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
      },
      targetPlayerGwId,
      strengthMap,
      strengthAverages
    );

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

    const teamRef = {
      id: player.team.id,
      code: player.team.code,
      name: player.team.name,
      nameAr: player.team.nameAr,
      shortName: player.team.shortName,
      shortNameAr: player.team.shortNameAr,
    };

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
      savesPer90: per90(
        player.saves,
        player.minutes,
        rawNum(raw, "saves_per_90")
      ),
      penaltiesSaved,
      valueSeason,
      epNext: xPtsBreakdown.total,
      xPtsBreakdown,
      transfersInEvent,
      transfersOutEvent,
      netTransfersEvent: transfersInEvent - transfersOutEvent,
      transfersGameweekId,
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
    };
  });

  return { data: rows, meta };
}

export const getPlayerBoard = cachedRead(queryPlayerBoard, ["player-board-v21"], {
  revalidate: 3600,
  tags: [TAGS.bootstrap, TAGS.fixtures, TAGS.content],
});

/** One dossier row. Nailed needs the team's finished-fixture count too. */
export async function queryPlayerDetail(
  id: number
): Promise<Fresh<PlayerDetail | null>> {
  const player = await prisma.player.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      firstName: true,
      secondName: true,
      webName: true,
      webNameAr: true,
      nowCost: true,
      costChangeEvent: true,
      totalPoints: true,
      eventPoints: true,
      minutes: true,
      goalsScored: true,
      assists: true,
      cleanSheets: true,
      goalsConceded: true,
      bonus: true,
      bps: true,
      yellowCards: true,
      redCards: true,
      saves: true,
      form: true,
      pointsPerGame: true,
      selectedByPercent: true,
      ictIndex: true,
      expectedGoals: true,
      expectedAssists: true,
      expectedGoalInvolvements: true,
      status: true,
      chanceOfPlaying: true,
      news: true,
      newsAr: true,
      raw: true,
      team: { select: TEAM_SELECT },
      position: { select: POSITION_SELECT },
    },
  });

  if (!player) {
    return { data: null, meta: await freshnessMeta("bootstrap") };
  }

  const [teamFinishedFixtures, meta] = await Promise.all([
    prisma.fixture.count({
      where: {
        finished: true,
        OR: [
          { homeTeamId: player.team.id },
          { awayTeamId: player.team.id },
        ],
      },
    }),
    freshnessMeta("bootstrap"),
  ]);

  const form = dec(player.form);
  const selectedByPercent = dec(player.selectedByPercent);
  const expectedGoals = dec(player.expectedGoals);
  const expectedAssists = dec(player.expectedAssists);
  const expectedGoalInvolvements = dec(player.expectedGoalInvolvements);
  const raw = asRawObject(player.raw);
  const defcon = rawInt(raw, "defensive_contribution", 0);
  const transfersIn = rawInt(raw, "transfers_in_event", 0);
  const transfersOut = rawInt(raw, "transfers_out_event", 0);
  const priceMillions = player.nowCost > 0 ? player.nowCost / 10 : 4;
  const valueSeasonRaw = rawNum(raw, "value_season");

  const badges = playerBadgeSummary({
    minutes: player.minutes,
    teamFinishedFixtures,
    status: player.status,
    selectedByPercent,
    form,
  });

  return {
    data: {
      id: player.id,
      code: player.code,
      firstName: player.firstName,
      secondName: player.secondName,
      webName: player.webName,
      webNameAr: player.webNameAr,
      team: player.team,
      position: player.position,
      nowCost: player.nowCost,
      costChangeEvent: player.costChangeEvent,
      totalPoints: player.totalPoints,
      eventPoints: player.eventPoints,
      minutes: player.minutes,
      starts: rawInt(raw, "starts", 0),
      goalsScored: player.goalsScored,
      assists: player.assists,
      cleanSheets: player.cleanSheets,
      goalsConceded: player.goalsConceded,
      bonus: player.bonus,
      bps: player.bps,
      yellowCards: player.yellowCards,
      redCards: player.redCards,
      saves: player.saves,
      form,
      pointsPerGame: dec(player.pointsPerGame),
      selectedByPercent,
      ictIndex: dec(player.ictIndex),
      expectedGoals,
      expectedAssists,
      expectedGoalInvolvements,
      xgiPer90: per90(
        expectedGoalInvolvements ?? 0,
        player.minutes,
        rawNum(raw, "expected_goal_involvements_per_90")
      ),
      defcon,
      defconPer90: per90(
        defcon,
        player.minutes,
        rawNum(raw, "defensive_contribution_per_90")
      ),
      valueSeason:
        valueSeasonRaw !== null
          ? Math.round(valueSeasonRaw * 10) / 10
          : Math.round((player.totalPoints / priceMillions) * 10) / 10,
      netTransfersEvent: transfersIn - transfersOut,
      penaltiesOrder: rawOrder(raw, "penalties_order"),
      cornersOrder: rawOrder(raw, "corners_and_indirect_freekicks_order"),
      freekicksOrder: rawOrder(raw, "direct_freekicks_order"),
      status: player.status,
      chanceOfPlaying: player.chanceOfPlaying,
      news: player.news,
      newsAr: player.newsAr,
      badgeKinds: badges.kinds,
      availability: badges.availability,
    },
    meta,
  };
}

export const getPlayerDetail = cachedRead(queryPlayerDetail, ["player-detail-v2"], {
  revalidate: 1800,
  tags: [TAGS.bootstrap],
});

/**
 * Per-gameweek history from the normalized `player_gameweek_stats` mirror.
 * Preserved verbatim for `players:check` and future scheduled jobs.
 */
async function historyMeta(): Promise<FreshMeta> {
  const run = await prisma.syncRun.findFirst({
    where: { job: "element-summary", status: "SUCCESS" },
    orderBy: { finishedAt: "desc" },
    select: { finishedAt: true },
  });

  if (!run?.finishedAt) {
    return { updatedAt: null, stale: true, source: "none" };
  }

  const iso = run.finishedAt.toISOString();
  return {
    updatedAt: iso,
    stale: isStale(iso, FRESHNESS_MS.element),
    source: "postgres",
  };
}

export async function queryPlayerHistory(
  id: number
): Promise<Fresh<PlayerHistoryItem[]>> {
  const [player, meta] = await Promise.all([
    prisma.player.findUnique({
      where: { id },
      select: { teamId: true },
    }),
    historyMeta(),
  ]);

  if (!player) return { data: null, meta };

  const rows = await prisma.playerGameweekStat.findMany({
    where: { playerId: id },
    orderBy: [{ gameweekId: "desc" }, { fixtureId: "desc" }],
    select: {
      gameweekId: true,
      fixtureId: true,
      minutes: true,
      points: true,
      goals: true,
      assists: true,
      cleanSheet: true,
      goalsConceded: true,
      defcon: true,
      bonus: true,
      bps: true,
      value: true,
      expectedGoals: true,
      expectedAssists: true,
      fixture: {
        select: {
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
          homeTeam: { select: OPPONENT_SELECT },
          awayTeam: { select: OPPONENT_SELECT },
        },
      },
    },
  });

  return {
    data: rows.map((row) => {
      const isHome = row.fixture.homeTeamId === player.teamId;

      return {
        gameweekId: row.gameweekId,
        fixtureId: row.fixtureId,
        opponent: isHome
          ? row.fixture.awayTeam
          : row.fixture.homeTeam,
        isHome,
        homeScore: row.fixture.homeScore,
        awayScore: row.fixture.awayScore,
        minutes: row.minutes,
        points: row.points,
        goals: row.goals,
        assists: row.assists,
        cleanSheets: row.cleanSheet ? 1 : 0,
        goalsConceded: row.goalsConceded,
        defcon: row.defcon ?? 0,
        bonus: row.bonus,
        bps: row.bps,
        expectedGoals: dec(row.expectedGoals),
        expectedAssists: dec(row.expectedAssists),
        value: row.value,
      };
    }),
    meta,
  };
}

export const getPlayerHistory = cachedRead(
  queryPlayerHistory,
  ["player-history"],
  { revalidate: 86400, tags: [TAGS.playerPages] }
);

/**
 * Loads match-by-match GW history for one player dossier.
 * Uses the normalized DB table when populated, and falls back seamlessly to
 * Redis-cached (`6h`) live `fetchElementSummary(id)` so the Dossier GW History
 * tab always displays real 2026/27 match logs.
 */
export async function getLivePlayerHistory(
  playerId: number
): Promise<PlayerHistoryItem[]> {
  if (!Number.isInteger(playerId) || playerId <= 0) return [];

  const mirrorHistory = await queryPlayerHistory(playerId);
  if (mirrorHistory.data && mirrorHistory.data.length > 0) {
    return mirrorHistory.data;
  }

  const redisKey = `player:history:v2:${playerId}`;
  const cached = await cacheGet<PlayerHistoryItem[]>(redisKey);
  if (cached) return cached.value;

  const [fetched, teams] = await Promise.all([
    fetchElementSummary(playerId),
    prisma.team.findMany({ select: OPPONENT_SELECT }),
  ]);

  if (!fetched.ok || !Array.isArray(fetched.data.history)) {
    return [];
  }

  const teamMap = new Map(teams.map((team) => [team.id, team]));
  const items: PlayerHistoryItem[] = [];

  for (const rawEntry of fetched.data.history) {
    const entry = asRawObject(rawEntry);
    if (!entry) continue;

    const round = rawInt(entry, "round", 0);
    const fixtureId = rawInt(entry, "fixture", 0);
    const oppId = rawInt(entry, "opponent_team", 0);
    const opponent = teamMap.get(oppId);
    if (round <= 0 || !opponent) continue;

    items.push({
      gameweekId: round,
      fixtureId,
      opponent,
      isHome: Boolean(entry.was_home),
      homeScore: rawNum(entry, "team_h_score"),
      awayScore: rawNum(entry, "team_a_score"),
      minutes: rawInt(entry, "minutes", 0),
      points: rawInt(entry, "total_points", 0),
      goals: rawInt(entry, "goals_scored", 0),
      assists: rawInt(entry, "assists", 0),
      cleanSheets: rawInt(entry, "clean_sheets", 0),
      goalsConceded: rawInt(entry, "goals_conceded", 0),
      ownGoals: rawInt(entry, "own_goals", 0),
      penaltiesSaved: rawInt(entry, "penalties_saved", 0),
      penaltiesMissed: rawInt(entry, "penalties_missed", 0),
      yellowCards: rawInt(entry, "yellow_cards", 0),
      redCards: rawInt(entry, "red_cards", 0),
      saves: rawInt(entry, "saves", 0),
      defcon: rawInt(entry, "defensive_contribution", 0),
      bonus: rawInt(entry, "bonus", 0),
      bps: rawInt(entry, "bps", 0),
      expectedGoals: rawNum(entry, "expected_goals"),
      expectedAssists: rawNum(entry, "expected_assists"),
      value: rawInt(entry, "value", 0),
    });
  }

  items.sort((a, b) => b.gameweekId - a.gameweekId || b.fixtureId - a.fixtureId);
  await cacheSet(redisKey, items, LIVE_HISTORY_TTL_SECONDS);
  return items;
}

export async function queryTeamUpcomingFixtures(): Promise<
  Record<number, NextFixture[]>
> {
  const [fixtures, gameweeks] = await Promise.all([
    prisma.fixture.findMany({
      where: { finished: false },
      orderBy: [
        { gameweekId: "asc" },
        { kickoffTime: "asc" },
        { id: "asc" },
      ],
      select: {
        id: true,
        gameweekId: true,
        kickoffTime: true,
        homeTeamId: true,
        awayTeamId: true,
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
        deadlineTime: true,
        finished: true,
        isCurrent: true,
        isNext: true,
      },
    }),
  ]);

  const nowMs = Date.now();
  const finishedGameweeks = gameweeks.filter((gw) => gw.finished);
  const current = gameweeks.find((gw) => gw.isCurrent);
  const next = gameweeks.find((gw) => gw.isNext);
  const latestFinished = finishedGameweeks[finishedGameweeks.length - 1];

  let latestPassedDeadlineGw: (typeof gameweeks)[number] | null = null;
  let openTransferGw: (typeof gameweeks)[number] | null = null;
  for (const gw of gameweeks) {
    if (gw.deadlineTime.getTime() <= nowMs) {
      latestPassedDeadlineGw = gw;
    } else if (!openTransferGw) {
      openTransferGw = gw;
    }
  }

  const activeMatchdayGwId =
    latestPassedDeadlineGw && !latestPassedDeadlineGw.finished
      ? latestPassedDeadlineGw.id
      : current && !current.finished
        ? current.id
        : null;
  const minUpcomingGw =
    activeMatchdayGwId ??
    openTransferGw?.id ??
    next?.id ??
    (latestFinished ? latestFinished.id + 1 : 1);

  const map = new Map<number, NextFixture[]>();

  for (const fixture of fixtures) {
    if (
      fixture.gameweekId === null ||
      fixture.gameweekId < minUpcomingGw ||
      isFixtureStartedOrPlayed(fixture, nowMs)
    ) {
      continue;
    }
    const kickoffTime = fixture.kickoffTime
      ? fixture.kickoffTime.toISOString()
      : null;

    push(map, fixture.homeTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.awayTeam,
      isHome: true,
      difficulty: fixture.teamHDifficulty,
    });
    push(map, fixture.awayTeamId, {
      fixtureId: fixture.id,
      gameweekId: fixture.gameweekId,
      kickoffTime,
      opponent: fixture.homeTeam,
      isHome: false,
      difficulty: fixture.teamADifficulty,
    });
  }

  const record: Record<number, NextFixture[]> = {};
  for (const [teamId, list] of map) {
    record[teamId] = list.slice(0, 15);
  }
  return record;
}

export const getTeamUpcomingFixtures = cachedRead(
  queryTeamUpcomingFixtures,
  ["team-upcoming-fixtures-v3"],
  { revalidate: 120, tags: [TAGS.bootstrap, TAGS.fixtures] }
);
