import { prisma } from "@/lib/prisma";

/**
 * The freshness contract for every read (docs/04 §2.2).
 *
 * `updatedAt` is the moment the served data was fetched from the FPL API;
 * `stale` means "older than this resource's freshness window", not "wrong" —
 * the fallback chain deliberately serves older last-known-good data and says
 * so. `source` names where the value came from so a page can render provenance
 * without a second query.
 */

export type FreshSource = "redis" | "postgres" | "snapshot" | "fpl" | "none";

export type FreshMeta = {
  updatedAt: string | null;
  stale: boolean;
  source: FreshSource;
};

export type Fresh<T> = {
  data: T | null;
  meta: FreshMeta;
};

export const FRESHNESS_MS = {
  bootstrap: 30 * 60_000,
  fixtures: 60 * 60_000,
  live: 2 * 60_000,
  element: 24 * 60 * 60_000,
  entry: 10 * 60_000,
} as const;

export function isStale(
  updatedAt: string,
  windowMs: number,
  now = Date.now()
): boolean {
  return now - Date.parse(updatedAt) > windowMs;
}

export type NormalizedJob = "bootstrap" | "fixtures";

/**
 * Freshness for reads of the normalized tables (Team/Player/Gameweek/Fixture):
 * the data itself comes from Postgres, so the sync run is the only clock that
 * matters.
 */
export async function freshnessMeta(job: NormalizedJob): Promise<FreshMeta> {
  const run = await prisma.syncRun.findFirst({
    where: { job, status: "SUCCESS" },
    orderBy: { finishedAt: "desc" },
    select: { finishedAt: true },
  });

  const updatedAt = run?.finishedAt ?? null;
  if (!updatedAt) return { updatedAt: null, stale: true, source: "none" };

  const iso = updatedAt.toISOString();
  return {
    updatedAt: iso,
    stale: isStale(iso, FRESHNESS_MS[job]),
    source: "postgres",
  };
}
