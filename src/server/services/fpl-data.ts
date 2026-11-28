import type { Prisma } from "@prisma/client";
import { fetchEventLive } from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
} from "@/lib/fpl-cache";
import { prisma } from "@/lib/prisma";
import {
  fixtureIsFinished,
  type FplBootstrap,
  type FplElementSummary,
  type FplEventLive,
  type FplFixtures,
} from "@/lib/fpl-types";
import { FRESHNESS_MS, freshnessMeta, isStale, type Fresh } from "./freshness";

/**
 * Payload reads for the resources that keep their own cache entry.
 *
 * Resolution order: Redis → (caller-specific fallback) → RawFplSnapshot
 * (last-known-good) → null. `meta` tells the caller how old the answer is.
 * The ONE deliberate exception to "no request-driven FPL fetches" is
 * `getLiveEvent`'s lazy historical fetch — bounded to finished gameweeks on
 * a full miss, immutable data, cached for half a day (30 Sep review).
 *
 * Snapshot hits RE-WARM Redis (30 Sep review): every TTL expiry used to drop
 * straight back to pulling a full payload's JSONB out of Neon (the live event
 * is ~562 KB; measured 8-26 s locally), so the second reader of any key now
 * gets cache speed instead of paying the snapshot path again.
 */
async function readThrough<T>(
  cacheKey: string,
  snapshotEndpoints: string[],
  freshnessMs: number,
  ttlSeconds: number,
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
    const data = transform
      ? transform(snapshot.payload)
      : (snapshot.payload as T);
    // Best-effort warm; the snapshot answer is already correct either way.
    cacheSet(cacheKey, data, ttlSeconds).catch(() => undefined);
    return {
      data,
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
    FRESHNESS_MS.bootstrap,
    CACHE_TTL_SECONDS.bootstrap
  );
}

/**
 * Fixtures for one gameweek, cache-first.
 *
 * Fallback chain (30 Sep review): Redis → the normalized mirror → the season
 * snapshot. The mirror sits in between because the snapshot path must pull
 * the WHOLE season's JSONB (measured 15 s cold locally); the mirror answers
 * from a handful of indexed rows and `SyncRun` supplies the meta envelope.
 */
export async function getCachedFixtures(
  gameweekId: number
): Promise<Fresh<FplFixtures>> {
  const cached = await cacheGet<FplFixtures>(CACHE_KEYS.fixtures(gameweekId));
  if (cached) {
    return {
      data: cached.value,
      meta: {
        updatedAt: cached.fetchedAt,
        stale: isStale(cached.fetchedAt, FRESHNESS_MS.fixtures),
        source: "redis",
      },
    };
  }

  const mirrored = await readFixturesFromMirror(gameweekId);
  if (mirrored.length > 0) {
    const hasUnfinished = mirrored.some((fix) => !fix.finished);
    const ttl = hasUnfinished
      ? CACHE_TTL_SECONDS.fixturesLive
      : CACHE_TTL_SECONDS.fixtures;
    cacheSet(CACHE_KEYS.fixtures(gameweekId), mirrored, ttl).catch(
      () => undefined
    );
    return { data: mirrored, meta: await freshnessMeta("fixtures") };
  }

  return readThrough<FplFixtures>(
    CACHE_KEYS.fixtures(gameweekId),
    ["fixtures"],
    FRESHNESS_MS.fixtures,
    CACHE_TTL_SECONDS.fixtures,
    (payload) =>
      Array.isArray(payload)
        ? (payload as FplFixtures)
            .filter((fixture) => fixture.event === gameweekId)
            .map((fixture) => ({
              ...fixture,
              finished: fixtureIsFinished(fixture),
            }))
        : []
  );
}

/** The gameweek's fixtures from the mirror, in the FPL payload's shape. */
async function readFixturesFromMirror(
  gameweekId: number
): Promise<FplFixtures> {
  const rows = await prisma.fixture.findMany({
    where: { gameweekId },
    orderBy: [{ kickoffTime: "asc" }, { id: "asc" }],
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
  });

  return rows.map((row) => ({
    id: row.id,
    event: row.gameweekId,
    kickoff_time: row.kickoffTime ? row.kickoffTime.toISOString() : null,
    team_h: row.homeTeamId,
    team_a: row.awayTeamId,
    team_h_difficulty: row.teamHDifficulty,
    team_a_difficulty: row.teamADifficulty,
    team_h_score: row.homeScore,
    team_a_score: row.awayScore,
    finished: row.finished,
    started: row.started,
  })) as unknown as FplFixtures;
}

/**
 * The live payload for one gameweek.
 *
 * Normal path: Redis → snapshot. When BOTH miss and the gameweek is FINISHED,
 * a lazy upstream fetch fills the gap (30 Sep review): older gameweeks had
 * their snapshots pruned by the previous global retention, so GW1-GW4 panels
 * rendered empty. The result is cached for half a day and persisted as a
 * snapshot, so only the first viewer after eviction pays the call.
 */
export async function getLiveEvent(
  gameweekId: number
): Promise<Fresh<FplEventLive>> {
  const read = await readThrough<FplEventLive>(
    CACHE_KEYS.liveEvent(gameweekId),
    [`event/${gameweekId}/live`],
    FRESHNESS_MS.live,
    CACHE_TTL_SECONDS.liveEvent
  );
  if (read.data !== null) return read;

  const gameweek = await prisma.gameweek.findUnique({
    where: { id: gameweekId },
    select: { finished: true, isCurrent: true, deadlineTime: true },
  });
  const hasStarted =
    Boolean(gameweek?.finished) ||
    Boolean(gameweek?.isCurrent) ||
    (gameweek?.deadlineTime
      ? gameweek.deadlineTime.getTime() <= Date.now()
      : false);
  if (!hasStarted) return read;

  const isHistorical = Boolean(gameweek?.finished);
  const fetched = await fetchEventLive(gameweekId);
  if (!fetched.ok) return read;

  const writes: Promise<unknown>[] = [
    cacheSet(
      CACHE_KEYS.liveEvent(gameweekId),
      fetched.data,
      isHistorical
        ? CACHE_TTL_SECONDS.historicalLive
        : CACHE_TTL_SECONDS.liveEvent
    ).catch(() => undefined),
  ];
  if (isHistorical) {
    writes.push(
      prisma.rawFplSnapshot
        .create({
          data: {
            endpoint: `event/${gameweekId}/live`,
            payload: fetched.data as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined)
    );
  }
  await Promise.all(writes);

  return readThrough<FplEventLive>(
    CACHE_KEYS.liveEvent(gameweekId),
    [`event/${gameweekId}/live`],
    FRESHNESS_MS.live,
    CACHE_TTL_SECONDS.liveEvent
  );
}

export function getElementSummary(
  playerId: number
): Promise<Fresh<FplElementSummary>> {
  return readThrough<FplElementSummary>(
    CACHE_KEYS.element(playerId),
    [`element-summary/${playerId}`],
    FRESHNESS_MS.element,
    CACHE_TTL_SECONDS.element
  );
}
