import { prisma } from "@/lib/prisma";

type LiveElementEntry = {
  id: number;
  stats?: { starts?: number; minutes?: number };
  explain?: Array<{ fixture: number }>;
};

export type HistoricalMatchEvidence = {
  /** Official `started` flags keyed by `${playerId}/${fixtureId}/${minutes}` across all finished GWs. */
  startsByMatch: Map<string, boolean>;
  /** Verified mid-season transfer sides keyed by `${playerId}/${fixtureId}` -> `wasHome`. */
  historicalSides: Map<string, boolean>;
};

/**
 * Loads official match-level starting evidence across all completed Gameweeks
 * plus verified mid-season transfer home/away attributions from `RawFplSnapshot`.
 * Shared identically by `/planner` and `/players` so both surfaces keep 100% parity.
 */
export async function loadHistoricalMatchEvidence(
  completedGwIds: ReadonlyArray<number>
): Promise<HistoricalMatchEvidence> {
  const uniqueGws = [...new Set(completedGwIds)].filter(
    (g) => Number.isInteger(g) && g >= 1
  );
  const endpoints = uniqueGws.map((gw) => `event/${gw}/live`);

  const [liveRows, sideSnapshot] = await Promise.all([
    endpoints.length > 0
      ? prisma.rawFplSnapshot.findMany({
          where: { endpoint: { in: endpoints } },
          orderBy: { fetchedAt: "desc" },
          distinct: ["endpoint"],
          select: { endpoint: true, payload: true },
        })
      : Promise.resolve([]),
    prisma.rawFplSnapshot.findFirst({
      where: { endpoint: "planner/fixture-sides" },
      orderBy: { fetchedAt: "desc" },
      select: { payload: true },
    }),
  ]);

  const startsByMatch = new Map<string, boolean>();
  for (const snap of liveRows) {
    const entries = (snap.payload as { elements?: LiveElementEntry[] } | null)
      ?.elements;
    if (!Array.isArray(entries)) continue;
    for (const row of entries) {
      if (
        row.explain?.length !== 1 ||
        !row.stats?.minutes ||
        (row.stats.starts !== 0 && row.stats.starts !== 1)
      ) {
        continue;
      }
      const key = `${row.id}/${row.explain[0]!.fixture}/${row.stats.minutes}`;
      startsByMatch.set(key, row.stats.starts === 1);
    }
  }

  const historicalSides = new Map<string, boolean>();
  if (Array.isArray(sideSnapshot?.payload)) {
    for (const row of sideSnapshot.payload) {
      if (
        Array.isArray(row) &&
        typeof row[0] === "number" &&
        typeof row[1] === "number" &&
        typeof row[2] === "boolean"
      ) {
        historicalSides.set(`${row[0]}/${row[1]}`, row[2]);
      }
    }
  }

  return { startsByMatch, historicalSides };
}
