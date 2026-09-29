import { CACHE_KEYS, cacheGet } from "@/lib/fpl-cache";
import { prisma } from "@/lib/prisma";
import type {
  FplBootstrap,
  FplElementSummary,
  FplEventLive,
  FplFixtures,
} from "@/lib/fpl-types";
import { FRESHNESS_MS, isStale, type Fresh } from "./freshness";

/**
 * Payload reads for the resources that keep their own cache entry.
 *
 * Resolution order: Redis → RawFplSnapshot (last-known-good) → null. Nothing
 * here calls the FPL API — a user request must never be the reason the
 * unofficial API gets hit; `meta` tells the caller how old the answer is.
 *
 * Snapshots are FullPayload snapshots: the fixtures snapshot holds the whole
 * season, so its reader filters down to the requested gameweek.
 */

async function readThrough<T>(
  cacheKey: string,
  snapshotEndpoints: string[],
  freshnessMs: number,
  transform?: (payload: unknown) => T
): Promise<Fresh<T>> {
  const cached = await cacheGet<T>(cacheKey);
  if (cached) {
    return {
      data: cached.value,
      meta: {
        updatedAt: cached.fetchedAt,
        stale: isStale(cached.fetchedAt, freshnessMs),
        source: "redis",
      },
    };
  }

  for (const endpoint of snapshotEndpoints) {
    const snapshot = await prisma.rawFplSnapshot.findFirst({
      where: { endpoint },
      orderBy: { fetchedAt: "desc" },
      select: { payload: true, fetchedAt: true },
    });
    if (!snapshot) continue;

    const updatedAt = snapshot.fetchedAt.toISOString();
    return {
      data: transform
        ? transform(snapshot.payload)
        : (snapshot.payload as T),
      meta: {
        updatedAt,
        stale: isStale(updatedAt, freshnessMs),
        source: "snapshot",
      },
    };
  }

  return { data: null, meta: { updatedAt: null, stale: true, source: "none" } };
}

export function getCachedBootstrap(): Promise<Fresh<FplBootstrap>> {
  return readThrough<FplBootstrap>(
    CACHE_KEYS.bootstrap(),
    ["bootstrap-static"],
    FRESHNESS_MS.bootstrap
  );
}

export function getCachedFixtures(
  gameweekId: number
): Promise<Fresh<FplFixtures>> {
  return readThrough<FplFixtures>(
    CACHE_KEYS.fixtures(gameweekId),
    ["fixtures"],
    FRESHNESS_MS.fixtures,
    (payload) =>
      Array.isArray(payload)
        ? (payload as FplFixtures).filter(
            (fixture) => fixture.event === gameweekId
          )
        : []
  );
}

export function getLiveEvent(gameweekId: number): Promise<Fresh<FplEventLive>> {
  return readThrough<FplEventLive>(
    CACHE_KEYS.liveEvent(gameweekId),
    [`event/${gameweekId}/live`],
    FRESHNESS_MS.live
  );
}

export function getElementSummary(
  playerId: number
): Promise<Fresh<FplElementSummary>> {
  return readThrough<FplElementSummary>(
    CACHE_KEYS.element(playerId),
    [`element-summary/${playerId}`],
    FRESHNESS_MS.element
  );
}
