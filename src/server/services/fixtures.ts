import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";

/**
 * Fixture-domain reads over the Postgres mirror.
 *
 * Gameweek rows come from the bootstrap job, so their freshness and cache tag
 * follow `bootstrap`, not `fixtures` — the Phase 2 plan's caching matrix said
 * "gameweeks" under fixtures, but the writing job is bootstrap and the meta
 * must name its real clock. Fixture rows come from the fixtures job.
 *
 * Every function here ships a raw `query*` twin the check scripts can call
 * without a Next request context (see ./cache).
 */

export type TeamRef = {
  id: number;
  code: number;
  name: string;
  shortName: string;
};

export type GameweekRef = {
  id: number;
  name: string;
  deadlineTime: string;
  finished: boolean;
  isCurrent: boolean;
  isNext: boolean;
};

export type GameweekContext = {
  current: GameweekRef | null;
  next: GameweekRef | null;
};

export type FixtureListItem = {
  id: number;
  gameweekId: number | null;
  kickoffTime: string | null;
  home: TeamRef;
  away: TeamRef;
  homeDifficulty: number | null;
  awayDifficulty: number | null;
  homeScore: number | null;
  awayScore: number | null;
  finished: boolean;
  started: boolean | null;
};

const TEAM_SELECT = {
  id: true,
  code: true,
  name: true,
  shortName: true,
} as const;

function toGameweekRef(row: {
  id: number;
  name: string;
  deadlineTime: Date;
  finished: boolean;
  isCurrent: boolean;
  isNext: boolean;
}): GameweekRef {
  return {
    id: row.id,
    name: row.name,
    deadlineTime: row.deadlineTime.toISOString(),
    finished: row.finished,
    isCurrent: row.isCurrent,
    isNext: row.isNext,
  };
}

export async function queryGameweeks(): Promise<Fresh<GameweekRef[]>> {
  const [rows, meta] = await Promise.all([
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
    freshnessMeta("bootstrap"),
  ]);

  return { data: rows.map(toGameweekRef), meta };
}

export async function queryGameweekContext(): Promise<Fresh<GameweekContext>> {
  const all = await queryGameweeks();
  const refs = all.data ?? [];

  return {
    data: {
      current: refs.find((row) => row.isCurrent) ?? null,
      next: refs.find((row) => row.isNext) ?? null,
    },
    meta: all.meta,
  };
}

export async function queryGameweekFixtures(
  gameweekId: number
): Promise<Fresh<FixtureListItem[]>> {
  const [rows, meta] = await Promise.all([
    prisma.fixture.findMany({
      where: { gameweekId },
      orderBy: [{ kickoffTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        gameweekId: true,
        kickoffTime: true,
        teamHDifficulty: true,
        teamADifficulty: true,
        homeScore: true,
        awayScore: true,
        finished: true,
        started: true,
        homeTeam: { select: TEAM_SELECT },
        awayTeam: { select: TEAM_SELECT },
      },
    }),
    freshnessMeta("fixtures"),
  ]);

  return {
    data: rows.map((row) => ({
      id: row.id,
      gameweekId: row.gameweekId,
      kickoffTime: row.kickoffTime ? row.kickoffTime.toISOString() : null,
      home: row.homeTeam,
      away: row.awayTeam,
      homeDifficulty: row.teamHDifficulty,
      awayDifficulty: row.teamADifficulty,
      homeScore: row.homeScore,
      awayScore: row.awayScore,
      finished: row.finished,
      started: row.started,
    })),
    meta,
  };
}

export const listGameweeks = cachedRead(queryGameweeks, ["gameweeks"], {
  revalidate: 1800,
  tags: [TAGS.bootstrap],
});

export const getGameweekContext = cachedRead(
  queryGameweekContext,
  ["gameweek-context"],
  { revalidate: 1800, tags: [TAGS.bootstrap] }
);

export const listGameweekFixtures = cachedRead(
  queryGameweekFixtures,
  ["gameweek-fixtures"],
  { revalidate: 3600, tags: [TAGS.fixtures] }
);
