import { getRedis } from "./redis";

/**
 * Redis cache layer for FPL payloads.
 *
 * Key patterns and TTLs are the documented ones (docs/02b-api-contract.md §3.2,
 * mirrored in docs/04-phase1-data-pipeline.md §2.1). One builder per shape, so
 * a typo cannot silently write a key nothing reads:
 *
 *   bootstrap:current     players/teams/prices/statuses   @15m
 *   fixtures:gw:{gw}      fixture list + difficulty       @10m
 *   live:event:{gw}       live points/BPS/DEFCON          @30s
 *   element:{id}          element-summary history         @6h
 *   entry:{managerId}     manager entry lookups           @10m
 *
 * Values are wrapped as { value, fetchedAt } so a reader can compute
 * meta.stale without a second key. Everything degrades silently when Redis is
 * unconfigured, and a Redis error is never allowed to break a job or a read —
 * the caller falls through to Postgres, a snapshot, or the live source.
 */

export const CACHE_KEYS = {
  bootstrap: () => "bootstrap:current",
  bootstrapGwMeta: () => "bootstrap:gw-meta:v2",
  fixtures: (gameweekId: number) => `fixtures:gw:${gameweekId}`,
  liveEvent: (gameweekId: number) => `live:event:${gameweekId}`,
  liveBundle: (gameweekId: number) => `live:bundle:v1:${gameweekId}`,
  liveTickSnapshot: (gameweekId: number) => `live:tick:v1:${gameweekId}`,
  liveTickBuildLock: (gameweekId: number) => `lock:live:tick:v1:${gameweekId}`,
  liveGwReadyProbe: (gameweekId: number) => `live:gw-ready:v1:${gameweekId}`,
  liveWindowSchedule: () => "live:window:schedule:v1",
  liveRefreshLock: (gameweekId: number) => `lock:live:bundle:${gameweekId}`,
  dbFixtureSyncLock: (gameweekId: number) =>
    `lock:db:fixtures:${gameweekId}`,
  dbGameweekSyncLock: () => "lock:db:gameweeks",
  playersBgSyncLock: () => "lock:bg:players-sync",
  element: (playerId: number) => `element:${playerId}`,
  entry: (managerId: number) => `entry:${managerId}`,
  entryHistory: (managerId: number, gameweekId?: number) =>
    gameweekId
      ? `entry:history:gw${gameweekId}:${managerId}`
      : `entry:history:${managerId}`,
  entryTransfers: (managerId: number, gameweekId?: number) =>
    gameweekId
      ? `entry:transfers:gw${gameweekId}:${managerId}`
      : `entry:transfers:${managerId}`,
  entryPicks: (managerId: number, gameweekId: number) =>
    `entry:picks:${managerId}:${gameweekId}`,
  classicLeague: (leagueId: number, page: number) =>
    `league:classic:v1:${leagueId}:p:${page}`,
  liveCohort: (gameweekId: number) => `live:cohort:v5:${gameweekId}`,
  liveCohortBuildLock: (gameweekId: number) =>
    `lock:live:cohort:v5:${gameweekId}`,
  liveNearBucket: (gameweekId: number, bucketId: number) =>
    `live:near-bucket:v6:${gameweekId}:b:${bucketId}`,
  liveNearBucketLock: (gameweekId: number, bucketId: number) =>
    `lock:live:near-bucket:v6:${gameweekId}:b:${bucketId}`,
  popularTransfers: (gameweekId: number) =>
    `live:pop-transfers:v1:${gameweekId}`,
  popularTransfersLock: (gameweekId: number) =>
    `lock:live:pop-transfers:v1:${gameweekId}`,
  priceChangesBoard: () => "price-changes:board:v1",
  priceChangesRefreshLock: () => "lock:price-changes:refresh:v1",
  injuriesBoard: () => "injuries:board:v1",
  injuriesRefreshLock: () => "lock:injuries:refresh:v1",
  priceChangesNotifyLock: (changeDate: string) =>
    `lock:social:price-official:${changeDate}`,
  pricePredictionNotifyLock: (changeDate: string) =>
    `lock:social:price-predict:${changeDate}`,
  nextDeadlineMeta: () => "social:deadline:next-gw:v2",
  deadlineCheckThrottle: () => "lock:social:deadline:tick",
  deadlineTierLock: (gameweekId: number, tier: string) =>
    `lock:social:deadline:gw${gameweekId}:${tier}`,
  deadlineLockedLock: (gameweekId: number) =>
    `lock:social:deadline-locked:gw${gameweekId}`,
  deadlineLockedDone: (gameweekId: number) =>
    `social:deadline-locked:done:gw${gameweekId}`,
  gwUpdatedLock: (gameweekId: number) =>
    `lock:social:gw-updated:gw${gameweekId}`,
  gwUpdatedDone: (gameweekId: number) =>
    `social:gw-updated:done:gw${gameweekId}`,
  doctorNotesStatusSnapshot: () => "doctor-notes:player-status:v1",
  doctorNotesRunLock: (phase: string) => `lock:doctor-notes:${phase}`,
  dreamTeamGw: (gameweekId: number) => `dream-team:v1:gw:${gameweekId}`,
  dreamTeamOverall: () => "dream-team:v1:overall",
  exclusiveSyncLock: () => "lock:exclusive-teams:sync:v1",
  exclusiveAutoSyncGw: (gameweekId: number, phase: string) =>
    `exclusive-teams:auto-sync:v1:gw:${gameweekId}:${phase}`,
} as const;

export const CACHE_TTL_SECONDS = {
  bootstrap: 15 * 60,
  bootstrapGwMeta: 10 * 60,
  fixtures: 10 * 60,
  /**
   * While a match is in play the live job re-warms the fixtures payload on the
   * same 30s cadence as the live one, so on-page scores never wait for the
   * 30-minute fixtures sync (Phase 2 decision 5). Cache-only — scores are not
   * snapshotted; last-known-good remains the scheduled sync's payload.
   */
  fixturesLive: 30,
  liveEvent: 30,
  /**
   * A finished gameweek's live payload never changes (30 Sep review): the
   * lazy historical fetch caches it for half a day — long enough that only
   * the first visitor after eviction pays the one upstream call.
   */
  historicalLive: 12 * 60 * 60,
  element: 6 * 60 * 60,
  /** Manager entry metadata (team name, classic league list). */
  entry: 30 * 60,
  /** GW-scoped history never mutates mid-GW (and flips immediately on next GW deadline!). */
  entryHistory: 6 * 60 * 60,
  /** Unscoped history (e.g. /profile) stays short to stay fresh across deadlines. */
  entryHistoryUnscoped: 10 * 60,
  /** GW-scoped transfers never mutate once the deadline passes (flips cleanly on Boxing Day!). */
  entryTransfers: 6 * 60 * 60,
  entryTransfersUnscoped: 10 * 60,
  /** Locked 15-player GW picks are 100% immutable once the deadline passes. */
  entryPicks: 7 * 24 * 60 * 60,
  historicalEntryPicks: 7 * 24 * 60 * 60,
  /** Official classic league standings only mutate on FPL's nightly batch. */
  classicLeague: 15 * 60,
  liveCohort: 24 * 60 * 60,
  /** Locked near-rank bucket squads stay immutable within the GW (rebuilt post-nightly-batch). */
  liveNearBucketActive: 12 * 60 * 60,
  liveNearBucketFinished: 24 * 60 * 60,
  popularTransfers: 6 * 60 * 60,
  /** Soft Redis retention for SWR live bundles (freshness window is 25s). */
  liveBundleSoft: 15 * 60,
  /** Soft Redis retention for shared CDN live tick snapshots (`tick.json`). */
  liveTickSoft: 15 * 60,
  liveTickHistorical: 12 * 60 * 60,
  /** Post-deadline FPL gameweek readiness probe TTLs. */
  gwReadyTrue: 24 * 60 * 60,
  gwReadyFalse: 25,
  /** Cached matchday kickoff schedule so 1-min QStash live checks make 0 DB queries outside match windows. */
  liveWindowSchedule: 15 * 60,
  /** Finished gameweeks with confirmed bonus stay cached for 12 hours. */
  liveBundleHistorical: 12 * 60 * 60,
  /** Price changes board soft Redis TTL (freshness window is 15m matching FPL cadence). */
  priceChangesBoardSoft: 2 * 60 * 60,
  /** Injuries & disciplinary board soft Redis TTL (freshness window is 15m). */
  injuriesBoardSoft: 2 * 60 * 60,
  /** Cached next GW deadline schedule so 1-min live ticks make 0 DB queries off-window. */
  nextDeadlineMeta: 15 * 60,
  /** Official finished GW Dream Team is immutable — cache in Redis for 24h (zero DB pressure). */
  dreamTeamFinished: 24 * 60 * 60,
  /** Live or provisional GW Dream Team refreshes every 60s. */
  dreamTeamLive: 60,
  /** Season Overall Dream Team caches for 15 minutes (60s during live play). */
  dreamTeamOverall: 15 * 60,
} as const;

export type CachedValue<T> = {
  value: T;
  /** ISO timestamp of the FPL fetch that produced `value`. */
  fetchedAt: string;
};

function isCachedValue(value: unknown): value is CachedValue<unknown> {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return "value" in candidate && typeof candidate.fetchedAt === "string";
}

export async function cacheGet<T>(key: string): Promise<CachedValue<T> | null> {
  const redis = getRedis();
  if (!redis) return null;

  try {
    const stored = await redis.get<CachedValue<T>>(key);
    if (!isCachedValue(stored)) return null;
    return stored as CachedValue<T>;
  } catch (error) {
    console.error(`[fpl-cache] get ${key} failed`, error);
    return null;
  }
}

/**
 * Batched multi-key Redis read (`MGET`) so loading 50 Mini-League rivals'
 * locked GW picks takes a single Upstash HTTP round-trip (~8ms) instead of 50.
 */
export async function cacheMGet<T>(
  keys: readonly string[]
): Promise<Array<CachedValue<T> | null>> {
  if (keys.length === 0) return [];
  const redis = getRedis();
  if (!redis) return keys.map(() => null);

  try {
    const stored = await redis.mget<Array<CachedValue<T> | null>>(...keys);
    return keys.map((_, idx) => {
      const item = stored?.[idx] ?? null;
      return isCachedValue(item) ? (item as CachedValue<T>) : null;
    });
  } catch (error) {
    console.error("[fpl-cache] mget failed", error);
    return keys.map(() => null);
  }
}

export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  const envelope: CachedValue<T> = {
    value,
    fetchedAt: new Date().toISOString(),
  };

  try {
    await redis.set(key, envelope, { ex: ttlSeconds });
  } catch (error) {
    console.error(`[fpl-cache] set ${key} failed`, error);
  }
}

export async function cacheDel(key: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    await redis.del(key);
  } catch (error) {
    console.error(`[fpl-cache] del ${key} failed`, error);
  }
}

const memoryLocks = new Map<string, number>();

/**
 * Distributed single-flight lock (`SET key 1 NX EX ttlSeconds`) so concurrent
 * refreshes during a live goal spike trigger at most ONE upstream FPL fetch
 * and ZERO redundant database writes. Falls back to an in-process timestamp
 * lock when Redis is unconfigured.
 */
export async function tryAcquireLock(
  key: string,
  ttlSeconds: number
): Promise<boolean> {
  const now = Date.now();
  const localExpiry = memoryLocks.get(key) ?? 0;
  if (localExpiry > now) return false;

  const redis = getRedis();
  if (!redis) {
    memoryLocks.set(key, now + ttlSeconds * 1000);
    return true;
  }

  try {
    const acquired = await redis.set(key, "1", { nx: true, ex: ttlSeconds });
    if (acquired === "OK") {
      memoryLocks.set(key, now + ttlSeconds * 1000);
      return true;
    }
    return false;
  } catch {
    memoryLocks.set(key, now + ttlSeconds * 1000);
    return true;
  }
}
