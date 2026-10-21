import { prisma } from "@/lib/prisma";
import { playerBadgeSummary } from "@/lib/player-badges";
import type {
  FormSpark,
  NextFixture,
  PlayerBoardItem,
  PlayerDetail,
  PlayerHistoryItem,
} from "@/lib/player-types";
import { cachedRead, TAGS } from "./cache";
import {
  FRESHNESS_MS,
  freshnessMeta,
  isStale,
  type Fresh,
  type FreshMeta,
} from "./freshness";

/**
 * Player-domain reads over the Postgres mirror.
 *
 * The board is one cached read rather than a query per filter: 668 players and
 * 380 fixtures are small enough to sort in memory, and it keeps the only
 * derived sort (next-three FDR) out of raw SQL. The page then paginates the
 * filtered rows.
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

/** Prisma Decimal -> number, or null when the column is null. */
function dec(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value.toString());
}

function push<T>(map: Map<number, T[]>, key: number, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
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

/**
 * The whole list in one read: player rows, every fixture (for finished-team
 * counts and the next five per side), the gameweek flags that anchor "next",
 * and the last five finished gameweeks for the form spark.
 *
 * `player_gameweek_stats` is empty until the element-summary job lands, so the
 * spark slots are all null today; the UI renders its neutral placeholder and
 * needs no change when the rows arrive.
 */
export async function queryPlayerBoard(): Promise<Fresh<PlayerBoardItem[]>> {
  const [players, fixtures, gameweeks, meta] = await Promise.all([
    prisma.player.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        code: true,
        webName: true,
        webNameAr: true,
        nowCost: true,
        costChangeEvent: true,
        totalPoints: true,
        form: true,
        selectedByPercent: true,
        minutes: true,
        status: true,
        chanceOfPlaying: true,
        team: { select: TEAM_SELECT },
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
        teamHDifficulty: true,
        teamADifficulty: true,
        finished: true,
        homeTeam: { select: OPPONENT_SELECT },
        awayTeam: { select: OPPONENT_SELECT },
      },
    }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        finished: true,
        isCurrent: true,
        isNext: true,
      },
    }),
    freshnessMeta("bootstrap"),
  ]);

  // Form spark: last five finished gameweeks, oldest -> newest. A blank
  // gameweek stays null; a double gameweek sums its points into one slot.
  const finishedGameweeks = gameweeks.filter((gameweek) => gameweek.finished);
  const lastFive = finishedGameweeks.slice(-5);
  const sparkIndex = new Map<number, number>();
  lastFive.forEach((gameweek, index) => {
    sparkIndex.set(gameweek.id, 5 - lastFive.length + index);
  });

  const sparkByPlayer = new Map<number, FormSpark>();
  if (lastFive.length > 0) {
    const statRows = await prisma.playerGameweekStat.findMany({
      where: { gameweekId: { in: lastFive.map((row) => row.id) } },
      select: { playerId: true, gameweekId: true, points: true },
    });

    for (const stat of statRows) {
      const index = sparkIndex.get(stat.gameweekId);
      if (index === undefined) continue;

      let spark = sparkByPlayer.get(stat.playerId);
      if (!spark) {
        spark = [null, null, null, null, null];
        sparkByPlayer.set(stat.playerId, spark);
      }
      spark[index] = (spark[index] ?? 0) + stat.points;
    }
  }

  const current = gameweeks.find((gameweek) => gameweek.isCurrent);
  const next = gameweeks.find((gameweek) => gameweek.isNext);
  const latestFinished = finishedGameweeks[finishedGameweeks.length - 1];
  const anchor = current
    ? current.finished
      ? current.id + 1
      : current.id
    : (next?.id ?? (latestFinished ? latestFinished.id + 1 : 1));

  const teamFinished = new Map<number, number>();
  const nextByTeam = new Map<number, NextFixture[]>();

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
      continue;
    }

    if (
      fixture.gameweekId === null ||
      fixture.gameweekId < anchor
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

  const rows: PlayerBoardItem[] = players.map((player) => {
    const teamFinishedFixtures = teamFinished.get(player.team.id) ?? 0;
    const form = dec(player.form);
    const selectedByPercent = dec(player.selectedByPercent);
    const badges = playerBadgeSummary({
      minutes: player.minutes,
      teamFinishedFixtures,
      status: player.status,
      selectedByPercent,
      form,
    });

    return {
      id: player.id,
      code: player.code,
      webName: player.webName,
      webNameAr: player.webNameAr,
      team: player.team,
      position: player.position,
      nowCost: player.nowCost,
      costChangeEvent: player.costChangeEvent,
      totalPoints: player.totalPoints,
      form,
      selectedByPercent,
      minutes: player.minutes,
      status: player.status,
      chanceOfPlaying: player.chanceOfPlaying,
      teamFinishedFixtures,
      nextFixtures: nextByTeam.get(player.team.id) ?? [],
      next3Average: teamNext3Average.get(player.team.id) ?? null,
      formSpark: sparkByPlayer.get(player.id) ?? EMPTY_SPARK,
      badgeKinds: badges.kinds,
      availability: badges.availability,
    };
  });

  return { data: rows, meta };
}

export const getPlayerBoard = cachedRead(queryPlayerBoard, ["player-board"], {
  revalidate: 1800,
  tags: [TAGS.bootstrap, TAGS.fixtures],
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
      webName: player.webName,
      webNameAr: player.webNameAr,
      team: player.team,
      position: player.position,
      nowCost: player.nowCost,
      costChangeEvent: player.costChangeEvent,
      totalPoints: player.totalPoints,
      eventPoints: player.eventPoints,
      minutes: player.minutes,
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
      expectedGoals: dec(player.expectedGoals),
      expectedAssists: dec(player.expectedAssists),
      expectedGoalInvolvements: dec(player.expectedGoalInvolvements),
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

export const getPlayerDetail = cachedRead(queryPlayerDetail, ["player-detail"], {
  revalidate: 1800,
  tags: [TAGS.bootstrap],
});

/**
 * Per-gameweek history, one row per fixture (double gameweeks supported).
 *
 * The element-summary nightly job that fills `player_gameweek_stats` lands in
 * Gate 4. Until then the read is empty and says so; the cache tag already
 * exists, so the job only has to revalidate `player-pages`.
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
      bonus: true,
      bps: true,
      expectedGoals: true,
      expectedAssists: true,
      fixture: {
        select: {
          homeTeamId: true,
          awayTeamId: true,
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
        minutes: row.minutes,
        points: row.points,
        goals: row.goals,
        assists: row.assists,
        bonus: row.bonus,
        bps: row.bps,
        expectedGoals: dec(row.expectedGoals),
        expectedAssists: dec(row.expectedAssists),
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
