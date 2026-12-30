import { gunzipSync, gzipSync } from "node:zlib";
import { MemoryLruCache } from "./memory-cache";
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
  exclusivePostDeadlineThrottle: () =>
    "lock:exclusive-teams:post-deadline-check:v1",
  exclusiveOfficialRankProbeThrottle: () =>
    "lock:exclusive-teams:official-rank-probe:v1",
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

type CompressedCachedEnvelope = {
  __gz: 1;
  /** Base64-encoded gzipped UTF-8 JSON of `value`. */
  d: string;
  fetchedAt: string;
};

type CacheL1Bucket = "shared" | "entity";

export type CacheL1Policy = {
  bucket: CacheL1Bucket;
  ttlMs: number;
};

const GZIP_MIN_RAW_BYTES = 2_048;
const GZIP_MIN_SAVINGS_RATIO = 0.85;

const sharedL1Cache = new MemoryLruCache<CachedValue<unknown>>(
  "fpl-cache:shared:l1",
  32
);
const entityL1Cache = new MemoryLruCache<CachedValue<unknown>>(
  "fpl-cache:entity:l1",
  250
);
const inflightReads = new Map<string, Promise<CachedValue<unknown> | null>>();
const l1WriteVersion = new Map<string, number>();

function bumpL1Version(key: string): void {
  l1WriteVersion.set(key, (l1WriteVersion.get(key) ?? 0) + 1);
  if (l1WriteVersion.size > 1_000) {
    l1WriteVersion.clear();
  }
}

/**
 * Resolves bounded Tier-1 in-process LRU TTL by key prefix.
 *
 * Coordination flags (`lock:*`, `social:*:done:*`, `live:gw-ready:*`,
 * `exclusive-teams:auto-sync:*`, `doctor-notes:*`) intentionally return `null`
 * so they ALWAYS hit authoritative Upstash Redis.
 */
export function resolveCacheL1Policy(key: string): CacheL1Policy | null {
  if (
    key.startsWith("lock:") ||
    key.startsWith("live:gw-ready:") ||
    key.startsWith("social:deadline-locked:done:") ||
    key.startsWith("social:gw-updated:done:") ||
    key.startsWith("exclusive-teams:auto-sync:") ||
    key.startsWith("doctor-notes:")
  ) {
    return null;
  }

  if (key === "bootstrap:current" || key.startsWith("bootstrap:gw-meta:")) {
    return { bucket: "shared", ttlMs: 60_000 };
  }
  if (key.startsWith("live:cohort:") || key.startsWith("live:near-bucket:")) {
    return { bucket: "shared", ttlMs: 120_000 };
  }
  if (
    key.startsWith("live:pop-transfers:") ||
    key.startsWith("live:window:schedule:") ||
    key.startsWith("social:deadline:next-gw:")
  ) {
    return { bucket: "shared", ttlMs: 60_000 };
  }
  if (
    key.startsWith("price-changes:board:") ||
    key.startsWith("injuries:board:")
  ) {
    return { bucket: "shared", ttlMs: 30_000 };
  }
  if (key.startsWith("dream-team:")) {
    return { bucket: "shared", ttlMs: 20_000 };
  }
  if (key.startsWith("fixtures:gw:")) {
    return { bucket: "shared", ttlMs: 15_000 };
  }
  if (key.startsWith("live:event:")) {
    return { bucket: "shared", ttlMs: 10_000 };
  }
  if (key.startsWith("live:bundle:") || key.startsWith("live:tick:")) {
    return { bucket: "shared", ttlMs: 8_000 };
  }
  if (key.startsWith("entry:picks:")) {
    return { bucket: "entity", ttlMs: 180_000 };
  }
  if (
    key.startsWith("entry:history:gw") ||
    key.startsWith("entry:transfers:gw") ||
    key.startsWith("element:")
  ) {
    return { bucket: "entity", ttlMs: 120_000 };
  }
  if (key.startsWith("league:classic:")) {
    return { bucket: "entity", ttlMs: 60_000 };
  }
  if (key.startsWith("entry:")) {
    return { bucket: "entity", ttlMs: 30_000 };
  }

  return null;
}

function getL1Store(bucket: CacheL1Bucket) {
  return bucket === "shared" ? sharedL1Cache : entityL1Cache;
}

function readL1<T>(key: string): CachedValue<T> | null {
  const policy = resolveCacheL1Policy(key);
  if (!policy) return null;
  const hit = getL1Store(policy.bucket).get(key);
  return hit ? (hit as CachedValue<T>) : null;
}

function writeL1<T>(
  key: string,
  envelope: CachedValue<T>,
  maxTtlSeconds?: number
): void {
  const policy = resolveCacheL1Policy(key);
  if (!policy) return;
  const ttlMs =
    maxTtlSeconds !== undefined
      ? Math.min(policy.ttlMs, Math.max(0, maxTtlSeconds * 1000))
      : policy.ttlMs;
  if (ttlMs <= 0) return;
  getL1Store(policy.bucket).set(key, envelope as CachedValue<unknown>, ttlMs);
}

function deleteL1(key: string): void {
  const policy = resolveCacheL1Policy(key);
  if (!policy) return;
  getL1Store(policy.bucket).delete(key);
}

function isPlainCachedValue(value: unknown): value is CachedValue<unknown> {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return "value" in candidate && typeof candidate.fetchedAt === "string";
}

function isCompressedEnvelope(
  value: unknown
): value is CompressedCachedEnvelope {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.__gz === 1 &&
    typeof candidate.d === "string" &&
    typeof candidate.fetchedAt === "string"
  );
}

/**
 * Compresses large JSON payloads (>= 2 KB) with gzip before writing to Upstash
 * Redis, cutting REST bandwidth and storage by ~75%–88% while staying 100%
 * backward-compatible with uncompressed legacy entries.
 */
export function encodeCachedEnvelope<T>(
  value: T,
  fetchedAt: string
): CachedValue<T> | CompressedCachedEnvelope {
  try {
    const rawJson = JSON.stringify(value);
    if (
      typeof rawJson === "string" &&
      Buffer.byteLength(rawJson, "utf8") >= GZIP_MIN_RAW_BYTES
    ) {
      const compressed = gzipSync(Buffer.from(rawJson, "utf8"), { level: 5 });
      const b64 = compressed.toString("base64");
      if (b64.length < rawJson.length * GZIP_MIN_SAVINGS_RATIO) {
        return { __gz: 1, d: b64, fetchedAt };
      }
    }
  } catch {
    // Fall through to plain JSON envelope
  }
  return { value, fetchedAt };
}

export function decodeCachedEnvelope<T>(stored: unknown): CachedValue<T> | null {
  if (isCompressedEnvelope(stored)) {
    try {
      const json = gunzipSync(Buffer.from(stored.d, "base64")).toString("utf8");
      const value = JSON.parse(json) as T;
      return { value, fetchedAt: stored.fetchedAt };
    } catch {
      return null;
    }
  }
  if (isPlainCachedValue(stored)) {
    return stored as CachedValue<T>;
  }
  return null;
}

export async function cacheGet<T>(key: string): Promise<CachedValue<T> | null> {
  const redis = getRedis();
  if (!redis) return null;

  const l1Hit = readL1<T>(key);
  if (l1Hit) return l1Hit;

  const pending = inflightReads.get(key);
  if (pending) {
    return (await pending) as CachedValue<T> | null;
  }

  const versionAtStart = l1WriteVersion.get(key) ?? 0;
  const readPromise = (async (): Promise<CachedValue<unknown> | null> => {
    try {
      const stored = await redis.get<unknown>(key);
      const decoded = decodeCachedEnvelope<unknown>(stored);
      if (!decoded) return null;
      if ((l1WriteVersion.get(key) ?? 0) === versionAtStart) {
        writeL1(key, decoded);
      }
      return decoded;
    } catch (error) {
      console.error(`[fpl-cache] get ${key} failed`, error);
      return null;
    } finally {
      inflightReads.delete(key);
    }
  })();

  inflightReads.set(key, readPromise);
  return (await readPromise) as CachedValue<T> | null;
}

/**
 * Batched multi-key Redis read (`MGET`) with Tier-1 L1 filtering so loading
 * 50 Mini-League rivals' locked GW picks serves warm entries from RAM in <1ms
 * and fetches ONLY uncached misses in a single Upstash HTTP round-trip.
 */
export async function cacheMGet<T>(
  keys: readonly string[]
): Promise<Array<CachedValue<T> | null>> {
  if (keys.length === 0) return [];
  const redis = getRedis();
  if (!redis) return keys.map(() => null);

  const results: Array<CachedValue<T> | null> = new Array(keys.length).fill(
    null
  );
  const missKeys: string[] = [];
  const missIndices: number[] = [];

  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    const l1Hit = readL1<T>(key);
    if (l1Hit) {
      results[i] = l1Hit;
    } else {
      missKeys.push(key);
      missIndices.push(i);
    }
  }

  if (missKeys.length === 0) {
    return results;
  }

  const missVersions = missKeys.map((k) => l1WriteVersion.get(k) ?? 0);

  try {
    const stored = await redis.mget<Array<unknown>>(...missKeys);
    for (let j = 0; j < missKeys.length; j += 1) {
      const decoded = decodeCachedEnvelope<T>(stored?.[j] ?? null);
      if (decoded) {
        results[missIndices[j]!] = decoded;
        if ((l1WriteVersion.get(missKeys[j]!) ?? 0) === missVersions[j]) {
          writeL1(missKeys[j]!, decoded);
        }
      }
    }
    return results;
  } catch (error) {
    console.error("[fpl-cache] mget failed", error);
    return results;
  }
}

export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  const fetchedAt = new Date().toISOString();
  const plainEnvelope: CachedValue<T> = { value, fetchedAt };
  bumpL1Version(key);
  writeL1(key, plainEnvelope, ttlSeconds);

  const wirePayload = encodeCachedEnvelope(value, fetchedAt);

  try {
    await redis.set(key, wirePayload, { ex: ttlSeconds });
  } catch (error) {
    console.error(`[fpl-cache] set ${key} failed`, error);
  }
}

export async function cacheDel(key: string): Promise<void> {
  bumpL1Version(key);
  deleteL1(key);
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
