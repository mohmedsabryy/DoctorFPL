import { prisma } from "@/lib/prisma";
import type {
  FdrDataset,
  FdrFixtureDto,
  FdrGameweekDto,
  FdrTeamDto,
} from "@/lib/fdr-model";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";

/**
 * Server-side read service for the `/fdr` Fixture Difficulty Matrix.
 *
 * Fetches all 20 Premier League clubs, 38 Gameweeks, and 380 season fixtures
 * in a single parallel read over the Postgres mirror, wrapped in `cachedRead`
 * (`bootstrap` + `fixtures` cache tags). Every function exports its raw
 * `query*` twin so `scripts/fdr-check.ts` can verify data invariants outside a
 * Next request context.
 */

function asRawObject(raw: unknown): Record<string, unknown> | null {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function rawInt(
  record: Record<string, unknown> | null,
  key: string,
  fallback: number
): number {
  if (!record) return fallback;
  const val = record[key];
  if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val);
  if (typeof val === "string" && val.trim().length > 0) {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return fallback;
}

function clampPrior(value: number): number {
  return Math.min(5, Math.max(1, value));
}

export async function queryFdrDataset(): Promise<Fresh<FdrDataset>> {
  const [teamRows, gameweekRows, fixtureRows, fixturesMeta, bootstrapMeta] =
    await Promise.all([
      prisma.team.findMany({
        orderBy: { shortName: "asc" },
        select: {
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
      prisma.fixture.findMany({
        orderBy: [{ gameweekId: "asc" }, { kickoffTime: "asc" }, { id: "asc" }],
        select: {
          id: true,
          gameweekId: true,
          kickoffTime: true,
          homeTeamId: true,
          awayTeamId: true,
          teamHDifficulty: true,
          teamADifficulty: true,
          homeScore: true,
          awayScore: true,
          finished: true,
          started: true,
        },
      }),
      freshnessMeta("fixtures"),
      freshnessMeta("bootstrap"),
    ]);

  const teams: FdrTeamDto[] = teamRows.map((row) => {
    const raw = asRawObject(row.raw);
    const fallbackStrength = row.strength > 0 ? row.strength : 3;
    const overallHomePrior = clampPrior(
      rawInt(raw, "strength_overall_home", fallbackStrength)
    );
    const overallAwayPrior = clampPrior(
      rawInt(raw, "strength_overall_away", fallbackStrength)
    );

    return {
      id: row.id,
      code: row.code,
      name: row.name,
      nameAr: row.nameAr,
      shortName: row.shortName,
      shortNameAr: row.shortNameAr,
      strength: row.strength,
      strengthAttackHome: row.strengthAttackHome,
      strengthAttackAway: row.strengthAttackAway,
      strengthDefHome: row.strengthDefHome,
      strengthDefAway: row.strengthDefAway,
      overallHomePrior,
      overallAwayPrior,
    };
  });

  const gameweeks: FdrGameweekDto[] = gameweekRows.map((row) => ({
    id: row.id,
    name: row.name,
    deadlineTime: row.deadlineTime.toISOString(),
    finished: row.finished,
    dataChecked: row.dataChecked,
    isCurrent: row.isCurrent,
    isNext: row.isNext,
  }));

  const fixtures: FdrFixtureDto[] = fixtureRows.map((row) => ({
    id: row.id,
    gameweekId: row.gameweekId,
    kickoffTime: row.kickoffTime ? row.kickoffTime.toISOString() : null,
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    homeDifficulty: row.teamHDifficulty,
    awayDifficulty: row.teamADifficulty,
    homeScore: row.homeScore,
    awayScore: row.awayScore,
    finished: row.finished,
    started: row.started,
  }));

  const meta =
    fixturesMeta.source !== "none" ? fixturesMeta : bootstrapMeta;

  return {
    data: {
      teams,
      gameweeks,
      fixtures,
    },
    meta,
  };
}

export const getFdrDataset = cachedRead(queryFdrDataset, ["fdr-dataset-v1"], {
  revalidate: 3600,
  tags: [TAGS.fixtures, TAGS.bootstrap],
});
