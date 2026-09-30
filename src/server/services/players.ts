import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "./cache";
import { freshnessMeta, type Fresh } from "./freshness";

/**
 * Player-domain reads over the Postgres mirror. Gate 1 ships only the compact
 * index the live panel needs; the filterable list arrives with /players.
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
