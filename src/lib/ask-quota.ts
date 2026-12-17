import { createHash, randomUUID } from "node:crypto";
import {
  ASK_BURST_SECONDS,
  ASK_GLOBAL_DAILY_LIMIT,
  ASK_GLOBAL_MINUTE_LIMIT,
  ASK_GLOBAL_PAUSE_PCT,
  ASK_GLOBAL_WARN_PCT,
  ASK_GUEST_DAILY_LIMIT,
  ASK_GUEST_IP_BURST_SECONDS,
  ASK_GUEST_IP_DAILY_LIMIT,
  ASK_INFLIGHT_TTL_SECONDS,
  ASK_STAFF_DAILY_LIMIT,
  ASK_USER_DAILY_LIMIT,
  ASK_USER_IP_DAILY_LIMIT,
  type AskExperienceMode,
  type AskGlobalControlMode,
  type AskQuotaStatus,
  type AskQuotaTier,
  type AskServiceStatus,
} from "@/lib/ask-types";
import { normalizeRateLimitIp } from "@/lib/client-ip";
import { getRedis } from "@/lib/redis";

const QUOTA_PREFIX = "ask:quota:v1:";
const BURST_PREFIX = "ask:burst:v1:";
const INFLIGHT_PREFIX = "ask:inflight:v1:";
const GLOBAL_MIN_PREFIX = "ask:global:min:v1:";
const GLOBAL_DAY_PREFIX = "ask:global:day:v1:";
const GLOBAL_SETTINGS_KEY = "ask:global:settings:v1";
const SETTINGS_CACHE_TTL_MS = 5_000;
const MAX_LOCAL_MAP_SIZE = 2500;

export type AskGlobalSettings = {
  experienceMode: AskExperienceMode;
  dailyLimit: number;
  minuteLimit: number;
  warnPct: number;
  pausePct: number;
  mode: AskGlobalControlMode;
};

export type AskGlobalBudgetReservation = {
  allowed: boolean;
  retryAfterSeconds: number | null;
  dayKey: string;
  usedToday: number;
  dailyLimit: number;
  usagePct: number;
  warnPct: number;
  pausePct: number;
  paused: boolean;
  pauseReason: "quota_threshold" | "manual_pause" | null;
  crossedWarn: boolean;
  crossedPause: boolean;
  serviceStatus: AskServiceStatus;
};

export type AskQuotaIdentity = {
  tier: AskQuotaTier;
  limit: number;
  subjectKey: string;
  /** Legacy alias kept for guest callers (matches `ipBucketKey` when tier === "guest"). */
  guestIpKey: string | null;
  guestIpLimit: number;
  /**
   * Secondary IP-scoped daily bucket:
   * - Guests: 8/day + 2s IP burst (blocks incognito / cookie clearing).
   * - Signed-in non-staff users: 40/day, 0s IP burst (blocks throwaway account farms
   *   without throttling two legitimate users on shared home Wi-Fi).
   * - Staff: disabled (`null`).
   */
  ipBucketKey: string | null;
  ipBucketLimit: number;
  ipBucketBurstSeconds: number;
};

type LocalDailyCounter = {
  used: number;
  resetAtMs: number;
};

type LocalBurstEntry = {
  expiresAtMs: number;
};

type LocalInFlightEntry = {
  token: string;
  expiresAtMs: number;
};

const localDailyCounters = new Map<string, LocalDailyCounter>();
const localBurstLocks = new Map<string, LocalBurstEntry>();
const localInFlightLocks = new Map<string, LocalInFlightEntry>();
const localGlobalCounters = new Map<string, LocalDailyCounter>();
let cachedGlobalSettings: {
  value: AskGlobalSettings;
  expiresAtMs: number;
} | null = null;
let localSettingsOverride: Partial<AskGlobalSettings> | null = null;

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeControlMode(val: unknown): AskGlobalControlMode {
  if (val === "paused" || val === "force_open") return val;
  return "auto";
}

function normalizeExperienceMode(val: unknown): AskExperienceMode {
  return val === "ai" ? "ai" : "guided";
}

function getEnvDefaultGlobalSettings(): AskGlobalSettings {
  const experienceMode = normalizeExperienceMode(process.env.ASK_EXPERIENCE_MODE);
  const dailyLimit = clampInt(
    process.env.ASK_GLOBAL_DAILY_LIMIT,
    10,
    100_000,
    ASK_GLOBAL_DAILY_LIMIT
  );
  const minuteLimit = clampInt(
    process.env.ASK_GLOBAL_MINUTE_LIMIT,
    5,
    2000,
    ASK_GLOBAL_MINUTE_LIMIT
  );
  const pausePct = clampInt(
    process.env.ASK_GLOBAL_PAUSE_PCT,
    20,
    100,
    ASK_GLOBAL_PAUSE_PCT
  );
  const warnPct = Math.min(
    pausePct,
    clampInt(process.env.ASK_GLOBAL_WARN_PCT, 10, 99, ASK_GLOBAL_WARN_PCT)
  );
  return {
    experienceMode,
    dailyLimit,
    minuteLimit,
    warnPct,
    pausePct,
    mode: "auto",
  };
}

function mergeGlobalSettings(
  raw: Partial<Record<keyof AskGlobalSettings, unknown>> | null | undefined
): AskGlobalSettings {
  const defaults = getEnvDefaultGlobalSettings();
  if (!raw) return defaults;
  const experienceMode = normalizeExperienceMode(
    raw.experienceMode ?? defaults.experienceMode
  );
  const dailyLimit = clampInt(raw.dailyLimit, 10, 100_000, defaults.dailyLimit);
  const minuteLimit = clampInt(raw.minuteLimit, 5, 2000, defaults.minuteLimit);
  const pausePct = clampInt(raw.pausePct, 20, 100, defaults.pausePct);
  const warnPct = Math.min(
    pausePct,
    clampInt(raw.warnPct, 10, 99, defaults.warnPct)
  );
  const mode = normalizeControlMode(raw.mode ?? defaults.mode);
  return { experienceMode, dailyLimit, minuteLimit, warnPct, pausePct, mode };
}

/** Loads live Ask Doctor global quota & auto-pause settings from Redis (5s L1 cache). */
export async function getAskGlobalSettings(
  bypassCache = false
): Promise<AskGlobalSettings> {
  const now = Date.now();
  if (!bypassCache && cachedGlobalSettings && cachedGlobalSettings.expiresAtMs > now) {
    return cachedGlobalSettings.value;
  }

  const redis = getRedis();
  if (redis) {
    try {
      const raw = await redis.get<unknown>(GLOBAL_SETTINGS_KEY);
      const parsed =
        typeof raw === "string"
          ? (JSON.parse(raw) as Partial<AskGlobalSettings>)
          : (raw as Partial<AskGlobalSettings> | null);
      const merged = mergeGlobalSettings(parsed ?? localSettingsOverride);
      cachedGlobalSettings = {
        value: merged,
        expiresAtMs: now + SETTINGS_CACHE_TTL_MS,
      };
      return merged;
    } catch {
      // Fall back to local/env settings
    }
  }

  const merged = mergeGlobalSettings(localSettingsOverride);
  cachedGlobalSettings = {
    value: merged,
    expiresAtMs: now + SETTINGS_CACHE_TTL_MS,
  };
  return merged;
}

/** Updates live Ask Doctor global quota limits, thresholds, or pause mode immediately. */
export async function saveAskGlobalSettings(
  patch: Partial<AskGlobalSettings>
): Promise<AskGlobalSettings> {
  const current = await getAskGlobalSettings(true);
  const next = mergeGlobalSettings({
    ...current,
    ...patch,
  });
  localSettingsOverride = next;
  cachedGlobalSettings = {
    value: next,
    expiresAtMs: Date.now() + SETTINGS_CACHE_TTL_MS,
  };

  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(GLOBAL_SETTINGS_KEY, JSON.stringify(next));
    } catch (error) {
      console.error("[ask-quota] failed to persist global settings", error);
    }
  }

  return next;
}

/** Clears Redis & local global settings overrides (restoring env defaults). */
export async function resetAskGlobalSettings(): Promise<void> {
  localSettingsOverride = null;
  cachedGlobalSettings = null;
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(GLOBAL_SETTINGS_KEY);
  } catch {
    // Safe no-op
  }
}

function pruneLocalMap<T extends { resetAtMs?: number; expiresAtMs?: number }>(
  map: Map<string, T>,
  now: number
): void {
  if (map.size < MAX_LOCAL_MAP_SIZE) return;
  for (const [k, v] of map.entries()) {
    const exp = v.expiresAtMs ?? v.resetAtMs ?? 0;
    if (exp <= now) {
      map.delete(k);
    }
  }
  while (map.size >= MAX_LOCAL_MAP_SIZE) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

export function resolveAskQuotaTier(
  userId: string | null | undefined,
  role: string | null | undefined
): AskQuotaTier {
  if (!userId) return "guest";
  if (role === "ADMIN" || role === "EDITOR") return "staff";
  return "user";
}

export function limitForAskTier(tier: AskQuotaTier): number {
  if (tier === "staff") return ASK_STAFF_DAILY_LIMIT;
  if (tier === "user") return ASK_USER_DAILY_LIMIT;
  return ASK_GUEST_DAILY_LIMIT;
}

function sha256Short(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 32);
}

/**
 * Builds a privacy-preserving quota identity with IPv6 `/64` normalization.
 * - Staff are keyed strictly by `userId` (no IP cap).
 * - Signed-in users carry `userId` (10/day) + IP-scoped abuse cap (40/day).
 * - Guests carry BOTH a browser-scoped `subjectKey` (3/day) AND an IP-scoped
 *   `guestIpKey` (8/day + 2s IP burst lock) so clearing cookies, rotating IPv6
 *   host bits, or opening Incognito tabs cannot bypass quotas.
 * Raw IPs are never stored in Redis keys.
 */
export function buildAskQuotaIdentity(params: {
  userId?: string | null;
  role?: string | null;
  ip?: string | null;
  visitorId?: string | null;
}): AskQuotaIdentity {
  const tier = resolveAskQuotaTier(params.userId, params.role);
  const limit = limitForAskTier(tier);
  const normalizedIp =
    normalizeRateLimitIp(params.ip) ??
    (params.ip?.trim() ? params.ip.trim().slice(0, 64) : "");

  if (params.userId) {
    const userIpKey =
      tier === "user" && normalizedIp
        ? `uip:${sha256Short(`user-ip:${normalizedIp}`)}`
        : null;
    return {
      tier,
      limit,
      subjectKey: `u:${params.userId}`,
      guestIpKey: null,
      guestIpLimit: 0,
      ipBucketKey: userIpKey,
      ipBucketLimit: userIpKey ? ASK_USER_IP_DAILY_LIMIT : 0,
      ipBucketBurstSeconds: 0,
    };
  }

  const normalizedVisitor = params.visitorId?.trim() || "";
  const rawSeed = normalizedVisitor
    ? `vid:${normalizedVisitor}|ip:${normalizedIp}`
    : `ip:${normalizedIp || "anon"}`;

  const guestIpKey = normalizedIp
    ? `gip:${sha256Short(`guest-ip:${normalizedIp}`)}`
    : null;

  return {
    tier: "guest",
    limit,
    subjectKey: `g:${sha256Short(rawSeed)}`,
    guestIpKey,
    guestIpLimit: guestIpKey ? ASK_GUEST_IP_DAILY_LIMIT : 0,
    ipBucketKey: guestIpKey,
    ipBucketLimit: guestIpKey ? ASK_GUEST_IP_DAILY_LIMIT : 0,
    ipBucketBurstSeconds: guestIpKey ? ASK_GUEST_IP_BURST_SECONDS : 0,
  };
}

export function getUtcDayWindow(now = new Date()): {
  dayKey: string;
  resetAtMs: number;
  resetAtIso: string;
  ttlSeconds: number;
} {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const dayKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(
    day
  ).padStart(2, "0")}`;
  const resetAtMs = Date.UTC(year, month, day + 1, 0, 0, 0, 0);
  const ttlSeconds = Math.max(60, Math.ceil((resetAtMs - now.getTime()) / 1000));

  return {
    dayKey,
    resetAtMs,
    resetAtIso: new Date(resetAtMs).toISOString(),
    ttlSeconds,
  };
}

function quotaRedisKey(subjectKey: string, dayKey: string): string {
  return `${QUOTA_PREFIX}${dayKey}:${subjectKey}`;
}

function burstRedisKey(subjectKey: string): string {
  return `${BURST_PREFIX}${subjectKey}`;
}

function inFlightRedisKey(subjectKey: string): string {
  return `${INFLIGHT_PREFIX}${subjectKey}`;
}

/**
 * Atomic dual-bucket reserve script:
 * KEYS[1] = subject burstKey
 * KEYS[2] = subject quotaKey
 * Optional (IP bucket for guests or signed-in non-staff):
 * KEYS[3] = IP burstKey
 * KEYS[4] = IP quotaKey
 *
 * ARGV[1] = subject limit
 * ARGV[2] = daily TTL seconds
 * ARGV[3] = subject burst TTL seconds
 * ARGV[4] = IP daily limit (0 when unused)
 * ARGV[5] = IP burst TTL seconds (0 when unused)
 *
 * Returns `{ statusCode, subjectUsed, retryAfter, ipUsed }`:
 *   statusCode: 0 = ok, 1 = burst_limit, 2 = subject daily_limit, 3 = IP daily_limit
 */
const RESERVE_LUA = `
local burstKey = KEYS[1]
local quotaKey = KEYS[2]
local limit = tonumber(ARGV[1])
local dailyTtl = tonumber(ARGV[2])
local burstTtl = tonumber(ARGV[3])
local ipLimit = tonumber(ARGV[4] or '0')
local ipBurstTtl = tonumber(ARGV[5] or '0')
local hasIpBucket = (#KEYS >= 4 and ipLimit > 0)

local burstLeft = redis.call('TTL', burstKey)
if burstLeft and burstLeft > 0 then
  local cur = tonumber(redis.call('GET', quotaKey) or '0')
  local ipCur = hasIpBucket and tonumber(redis.call('GET', KEYS[4]) or '0') or 0
  return { 1, cur, burstLeft, ipCur }
end

if hasIpBucket and ipBurstTtl > 0 then
  local ipBurstLeft = redis.call('TTL', KEYS[3])
  if ipBurstLeft and ipBurstLeft > 0 then
    local cur = tonumber(redis.call('GET', quotaKey) or '0')
    local ipCur = tonumber(redis.call('GET', KEYS[4]) or '0')
    return { 1, cur, ipBurstLeft, ipCur }
  end
end

local current = tonumber(redis.call('GET', quotaKey) or '0')
local ipCurrent = hasIpBucket and tonumber(redis.call('GET', KEYS[4]) or '0') or 0

if current >= limit then
  local ttl = redis.call('TTL', quotaKey)
  if ttl < 1 then ttl = dailyTtl end
  return { 2, current, ttl, ipCurrent }
end

if hasIpBucket and ipCurrent >= ipLimit then
  local ttl = redis.call('TTL', KEYS[4])
  if ttl < 1 then ttl = dailyTtl end
  return { 3, current, ttl, ipCurrent }
end

local nextVal = redis.call('INCR', quotaKey)
if nextVal == 1 then
  redis.call('EXPIRE', quotaKey, dailyTtl)
end
if burstTtl > 0 then
  redis.call('SET', burstKey, '1', 'EX', burstTtl)
end

local nextIpVal = ipCurrent
if hasIpBucket then
  nextIpVal = redis.call('INCR', KEYS[4])
  if nextIpVal == 1 then
    redis.call('EXPIRE', KEYS[4], dailyTtl)
  end
  if ipBurstTtl > 0 then
    redis.call('SET', KEYS[3], '1', 'EX', ipBurstTtl)
  end
end

return { 0, nextVal, 0, nextIpVal }
`;

/**
 * Atomic refund script clamped at >= 0 across both subject and optional IP buckets.
 * KEYS[1] = subject quotaKey, KEYS[2] = subject burstKey
 * Optional KEYS[3] = IP quotaKey, KEYS[4] = IP burstKey
 */
const REFUND_LUA = `
local quotaKey = KEYS[1]
local burstKey = KEYS[2]
redis.call('DEL', burstKey)

local nextVal = 0
local current = tonumber(redis.call('GET', quotaKey) or '0')
if current > 0 then
  nextVal = redis.call('DECR', quotaKey)
  if nextVal < 0 then
    redis.call('SET', quotaKey, '0', 'KEEPTTL')
    nextVal = 0
  end
end

local nextIpVal = 0
if #KEYS >= 4 then
  local ipQuotaKey = KEYS[3]
  local ipBurstKey = KEYS[4]
  redis.call('DEL', ipBurstKey)
  local ipCur = tonumber(redis.call('GET', ipQuotaKey) or '0')
  if ipCur > 0 then
    nextIpVal = redis.call('DECR', ipQuotaKey)
    if nextIpVal < 0 then
      redis.call('SET', ipQuotaKey, '0', 'KEEPTTL')
      nextIpVal = 0
    end
  end
end

return { nextVal, nextIpVal }
`;

/**
 * Global emergency circuit breaker Lua script protecting Gemini API spend.
 * KEYS[1] = minute counter, KEYS[2] = daily counter
 * ARGV[1] = minute limit, ARGV[2] = effective daily limit (90% auto-pause or 100% hard cap), ARGV[3] = daily TTL
 * Returns `{ allowed (1|0), retryAfter, currentOrNextDay, blockedBy (0=none, 1=minute, 2=day) }`
 */
const GLOBAL_CIRCUIT_LUA = `
local minKey = KEYS[1]
local dayKey = KEYS[2]
local minLimit = tonumber(ARGV[1])
local dayLimit = tonumber(ARGV[2])
local dayTtl = tonumber(ARGV[3])

local curDay = tonumber(redis.call('GET', dayKey) or '0')
if curDay >= dayLimit then
  local ttl = redis.call('TTL', dayKey)
  if ttl < 1 then ttl = dayTtl end
  return { 0, ttl, curDay, 2 }
end

local curMin = tonumber(redis.call('GET', minKey) or '0')
if curMin >= minLimit then
  local ttl = redis.call('TTL', minKey)
  if ttl < 1 then ttl = 60 end
  return { 0, ttl, curDay, 1 }
end

local nextMin = redis.call('INCR', minKey)
if nextMin == 1 then
  redis.call('EXPIRE', minKey, 65)
end

local nextDay = redis.call('INCR', dayKey)
if nextDay == 1 then
  redis.call('EXPIRE', dayKey, dayTtl)
end

return { 1, 0, nextDay, 0 }
`;

/**
 * Atomic single- or dual-key in-flight lock acquire:
 * Ensures neither subject key nor (for guests) IP key already has an active stream.
 */
const ACQUIRE_INFLIGHT_LUA = `
for i = 1, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then
    return 0
  end
end
for i = 1, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'EX', tonumber(ARGV[2]))
end
return 1
`;

/** Safe compare-and-delete release for per-subject (+ optional guest IP) in-flight stream locks. */
const RELEASE_INFLIGHT_LUA = `
local deleted = 0
for i = 1, #KEYS do
  if redis.call('GET', KEYS[i]) == ARGV[1] then
    deleted = deleted + redis.call('DEL', KEYS[i])
  end
end
return deleted
`;

function buildStatus(params: {
  identity: AskQuotaIdentity;
  used: number;
  ipUsed?: number;
  resetAtIso: string;
  allowed: boolean;
  reason: AskQuotaStatus["reason"];
  retryAfterSeconds: number | null;
}): AskQuotaStatus {
  const safeUsed = Math.max(0, Math.floor(params.used));
  const subjectRem = Math.max(0, params.identity.limit - safeUsed);
  const ipRem =
    params.identity.ipBucketKey && params.identity.ipBucketLimit > 0
      ? Math.max(
          0,
          params.identity.ipBucketLimit -
            Math.max(0, Math.floor(params.ipUsed ?? 0))
        )
      : subjectRem;
  const remaining = Math.min(subjectRem, ipRem);

  return {
    allowed: params.allowed,
    tier: params.identity.tier,
    used: safeUsed,
    limit: params.identity.limit,
    remaining,
    resetAtIso: params.resetAtIso,
    retryAfterSeconds: params.retryAfterSeconds,
    reason: params.reason,
  };
}

function readLocalDaily(key: string, now: number): number {
  const entry = localDailyCounters.get(key);
  return entry && entry.resetAtMs > now ? entry.used : 0;
}

function peekLocally(
  identity: AskQuotaIdentity,
  dayKey: string,
  resetAtMs: number,
  resetAtIso: string
): AskQuotaStatus {
  const now = Date.now();
  const used = readLocalDaily(quotaRedisKey(identity.subjectKey, dayKey), now);
  const ipUsed = identity.ipBucketKey
    ? readLocalDaily(quotaRedisKey(identity.ipBucketKey, dayKey), now)
    : 0;
  const ipExhausted =
    Boolean(identity.ipBucketKey) && ipUsed >= identity.ipBucketLimit;
  const allowed = used < identity.limit && !ipExhausted;
  return buildStatus({
    identity,
    used,
    ipUsed,
    resetAtIso,
    allowed,
    reason: allowed ? "ok" : "daily_limit",
    retryAfterSeconds: allowed
      ? null
      : Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
  });
}

function reserveLocally(
  identity: AskQuotaIdentity,
  dayKey: string,
  resetAtMs: number,
  resetAtIso: string,
  burstSeconds: number
): AskQuotaStatus {
  const now = Date.now();
  pruneLocalMap(localDailyCounters, now);
  pruneLocalMap(localBurstLocks, now);

  const qKey = quotaRedisKey(identity.subjectKey, dayKey);
  const bKey = burstRedisKey(identity.subjectKey);
  const ipQKey = identity.ipBucketKey
    ? quotaRedisKey(identity.ipBucketKey, dayKey)
    : null;
  const ipBKey =
    identity.ipBucketKey && identity.ipBucketBurstSeconds > 0
      ? burstRedisKey(identity.ipBucketKey)
      : null;

  const existingBurst = localBurstLocks.get(bKey);
  const currentUsed = readLocalDaily(qKey, now);
  const currentIpUsed = ipQKey ? readLocalDaily(ipQKey, now) : 0;

  if (existingBurst && existingBurst.expiresAtMs > now) {
    return buildStatus({
      identity,
      used: currentUsed,
      ipUsed: currentIpUsed,
      resetAtIso,
      allowed: false,
      reason: "burst_limit",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existingBurst.expiresAtMs - now) / 1000)
      ),
    });
  }

  if (ipBKey) {
    const existingIpBurst = localBurstLocks.get(ipBKey);
    if (existingIpBurst && existingIpBurst.expiresAtMs > now) {
      return buildStatus({
        identity,
        used: currentUsed,
        ipUsed: currentIpUsed,
        resetAtIso,
        allowed: false,
        reason: "burst_limit",
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existingIpBurst.expiresAtMs - now) / 1000)
        ),
      });
    }
  }

  if (currentUsed >= identity.limit) {
    return buildStatus({
      identity,
      used: currentUsed,
      ipUsed: currentIpUsed,
      resetAtIso,
      allowed: false,
      reason: "daily_limit",
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    });
  }

  if (ipQKey && currentIpUsed >= identity.ipBucketLimit) {
    return buildStatus({
      identity,
      used: currentUsed,
      ipUsed: currentIpUsed,
      resetAtIso,
      allowed: false,
      reason: "daily_limit",
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    });
  }

  const nextUsed = currentUsed + 1;
  localDailyCounters.set(qKey, { used: nextUsed, resetAtMs });
  if (burstSeconds > 0) {
    localBurstLocks.set(bKey, { expiresAtMs: now + burstSeconds * 1000 });
  }

  let nextIpUsed = currentIpUsed;
  if (ipQKey) {
    nextIpUsed = currentIpUsed + 1;
    localDailyCounters.set(ipQKey, { used: nextIpUsed, resetAtMs });
    if (ipBKey && burstSeconds > 0) {
      localBurstLocks.set(ipBKey, {
        expiresAtMs:
          now + Math.min(burstSeconds, identity.ipBucketBurstSeconds) * 1000,
      });
    }
  }

  return buildStatus({
    identity,
    used: nextUsed,
    ipUsed: nextIpUsed,
    resetAtIso,
    allowed: true,
    reason: "ok",
    retryAfterSeconds: null,
  });
}

function refundLocally(
  identity: AskQuotaIdentity,
  dayKey: string,
  resetAtIso: string
): AskQuotaStatus {
  const now = Date.now();
  const qKey = quotaRedisKey(identity.subjectKey, dayKey);
  const bKey = burstRedisKey(identity.subjectKey);
  localBurstLocks.delete(bKey);

  let nextUsed = 0;
  const existing = localDailyCounters.get(qKey);
  if (existing && existing.resetAtMs > now) {
    existing.used = Math.max(0, existing.used - 1);
    nextUsed = existing.used;
  }

  let nextIpUsed = 0;
  if (identity.ipBucketKey) {
    const ipQKey = quotaRedisKey(identity.ipBucketKey, dayKey);
    const ipBKey = burstRedisKey(identity.ipBucketKey);
    localBurstLocks.delete(ipBKey);
    const existingIp = localDailyCounters.get(ipQKey);
    if (existingIp && existingIp.resetAtMs > now) {
      existingIp.used = Math.max(0, existingIp.used - 1);
      nextIpUsed = existingIp.used;
    }
  }

  const allowed =
    nextUsed < identity.limit &&
    (!identity.ipBucketKey || nextIpUsed < identity.ipBucketLimit);

  return buildStatus({
    identity,
    used: nextUsed,
    ipUsed: nextIpUsed,
    resetAtIso,
    allowed,
    reason: allowed ? "ok" : "daily_limit",
    retryAfterSeconds: null,
  });
}

function computePauseThresholdCount(dailyLimit: number, pausePct: number): number {
  return Math.max(1, Math.floor((dailyLimit * pausePct) / 100));
}

function computeWarnThresholdCount(dailyLimit: number, warnPct: number): number {
  return Math.max(1, Math.floor((dailyLimit * warnPct) / 100));
}

function buildServiceStatus(params: {
  usedToday: number;
  settings: AskGlobalSettings;
  resetAtIso: string;
}): AskServiceStatus {
  const usedToday = Math.max(0, Math.floor(params.usedToday));
  const dailyLimit = params.settings.dailyLimit;
  const usagePct = Math.min(100, Math.round((usedToday / dailyLimit) * 100));
  const pauseCount = computePauseThresholdCount(
    dailyLimit,
    params.settings.pausePct
  );

  let paused = false;
  let reason: AskServiceStatus["reason"] = null;
  if (params.settings.mode === "paused") {
    paused = true;
    reason = "manual_pause";
  } else if (
    params.settings.mode === "auto" &&
    usedToday >= pauseCount
  ) {
    paused = true;
    reason = "quota_threshold";
  } else if (usedToday >= dailyLimit) {
    paused = true;
    reason = "quota_threshold";
  }

  return {
    experienceMode: params.settings.experienceMode,
    paused,
    reason,
    mode: params.settings.mode,
    usedToday,
    dailyLimit,
    usagePct,
    warnPct: params.settings.warnPct,
    pausePct: params.settings.pausePct,
    resetAtIso: params.resetAtIso,
  };
}

/**
 * Reads today's live global Ask Doctor usage & pause state (never increments counters).
 * Drives the `/ask` Maintenance/Capacity Shield and `/admin/ask` Quota Control Panel.
 */
export async function getAskServiceStatus(
  now = new Date(),
  bypassSettingsCache = false
): Promise<AskServiceStatus> {
  const window = getUtcDayWindow(now);
  const settings = await getAskGlobalSettings(bypassSettingsCache);
  const dayKey = `${GLOBAL_DAY_PREFIX}${window.dayKey}`;
  let usedToday = 0;

  const redis = getRedis();
  if (redis) {
    try {
      const raw = await redis.get<number | string | null>(dayKey);
      const parsed = raw === null || raw === undefined ? 0 : Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        usedToday = parsed;
      }
    } catch {
      const localDay = localGlobalCounters.get(dayKey);
      usedToday =
        localDay && localDay.resetAtMs > now.getTime() ? localDay.used : 0;
    }
  } else {
    const localDay = localGlobalCounters.get(dayKey);
    usedToday =
      localDay && localDay.resetAtMs > now.getTime() ? localDay.used : 0;
  }

  return buildServiceStatus({
    usedToday,
    settings,
    resetAtIso: window.resetAtIso,
  });
}

function reserveGlobalLocally(params: {
  minKey: string;
  dayKey: string;
  minuteLimit: number;
  effectiveDayLimit: number;
  nowMs: number;
  resetAtMs: number;
  ttlSeconds: number;
}): {
  allowed: boolean;
  retryAfterSeconds: number | null;
  usedToday: number;
  blockedBy: "none" | "minute" | "day";
} {
  pruneLocalMap(localGlobalCounters, params.nowMs);
  const dayEntry = localGlobalCounters.get(params.dayKey);
  const curDay =
    dayEntry && dayEntry.resetAtMs > params.nowMs ? dayEntry.used : 0;
  if (curDay >= params.effectiveDayLimit) {
    return {
      allowed: false,
      retryAfterSeconds: params.ttlSeconds,
      usedToday: curDay,
      blockedBy: "day",
    };
  }
  const minEntry = localGlobalCounters.get(params.minKey);
  const curMin =
    minEntry && minEntry.resetAtMs > params.nowMs ? minEntry.used : 0;
  if (curMin >= params.minuteLimit) {
    return {
      allowed: false,
      retryAfterSeconds: 60,
      usedToday: curDay,
      blockedBy: "minute",
    };
  }
  const nextDay = curDay + 1;
  localGlobalCounters.set(params.minKey, {
    used: curMin + 1,
    resetAtMs: params.nowMs + 65_000,
  });
  localGlobalCounters.set(params.dayKey, {
    used: nextDay,
    resetAtMs: params.resetAtMs,
  });
  return {
    allowed: true,
    retryAfterSeconds: null,
    usedToday: nextDay,
    blockedBy: "none",
  };
}

/**
 * Checks and consumes 1 slot from the global site-wide Ask Doctor emergency
 * spend circuit breaker (per-minute cap + dynamic 90% auto-pause threshold).
 * NEVER fails open on Redis errors — falls back to a tightened local limiter.
 * Returns exact threshold crossing flags (`crossedWarn`, `crossedPause`) so the
 * caller can dispatch deduplicated Telegram founder alerts cleanly.
 */
export async function reserveGlobalAskBudget(
  now = new Date()
): Promise<AskGlobalBudgetReservation> {
  const settings = await getAskGlobalSettings();
  const window = getUtcDayWindow(now);
  const minuteBucket = Math.floor(now.getTime() / 60_000);
  const minKey = `${GLOBAL_MIN_PREFIX}${minuteBucket}`;
  const dayRedisKey = `${GLOBAL_DAY_PREFIX}${window.dayKey}`;

  if (settings.mode === "paused") {
    const status = await getAskServiceStatus(now);
    return {
      allowed: false,
      retryAfterSeconds: window.ttlSeconds,
      dayKey: window.dayKey,
      usedToday: status.usedToday,
      dailyLimit: settings.dailyLimit,
      usagePct: status.usagePct,
      warnPct: settings.warnPct,
      pausePct: settings.pausePct,
      paused: true,
      pauseReason: "manual_pause",
      crossedWarn: false,
      crossedPause: false,
      serviceStatus: status,
    };
  }

  const pauseCount = computePauseThresholdCount(
    settings.dailyLimit,
    settings.pausePct
  );
  const warnCount = computeWarnThresholdCount(
    settings.dailyLimit,
    settings.warnPct
  );
  const effectiveDayLimit =
    settings.mode === "force_open" ? settings.dailyLimit : pauseCount;

  const finalize = (res: {
    allowed: boolean;
    retryAfterSeconds: number | null;
    usedToday: number;
    blockedBy: "none" | "minute" | "day";
  }): AskGlobalBudgetReservation => {
    const serviceStatus = buildServiceStatus({
      usedToday: res.usedToday,
      settings,
      resetAtIso: window.resetAtIso,
    });
    const crossedPause =
      res.usedToday >= pauseCount && settings.mode !== "force_open";
    const crossedWarn =
      !crossedPause &&
      res.usedToday >= warnCount &&
      settings.warnPct < settings.pausePct;
    return {
      allowed: res.allowed,
      retryAfterSeconds: res.retryAfterSeconds,
      dayKey: window.dayKey,
      usedToday: res.usedToday,
      dailyLimit: settings.dailyLimit,
      usagePct: serviceStatus.usagePct,
      warnPct: settings.warnPct,
      pausePct: settings.pausePct,
      paused: res.blockedBy === "day" || serviceStatus.paused,
      pauseReason:
        res.blockedBy === "day"
          ? "quota_threshold"
          : serviceStatus.reason,
      crossedWarn,
      crossedPause,
      serviceStatus,
    };
  };

  const redis = getRedis();
  if (!redis) {
    return finalize(
      reserveGlobalLocally({
        minKey,
        dayKey: dayRedisKey,
        minuteLimit: settings.minuteLimit,
        effectiveDayLimit,
        nowMs: now.getTime(),
        resetAtMs: window.resetAtMs,
        ttlSeconds: window.ttlSeconds,
      })
    );
  }

  try {
    const raw = (await redis.eval(
      GLOBAL_CIRCUIT_LUA,
      [minKey, dayRedisKey],
      [
        String(settings.minuteLimit),
        String(effectiveDayLimit),
        String(window.ttlSeconds),
      ]
    )) as [number, number, number, number];
    const ok = Number(raw?.[0]) === 1;
    const retry = Number(raw?.[1]);
    const usedToday = Math.max(0, Number(raw?.[2] ?? 0));
    const blockedCode = Number(raw?.[3] ?? 0);
    return finalize({
      allowed: ok,
      retryAfterSeconds: ok
        ? null
        : Number.isFinite(retry) && retry > 0
          ? retry
          : 60,
      usedToday,
      blockedBy: blockedCode === 2 ? "day" : blockedCode === 1 ? "minute" : "none",
    });
  } catch (error) {
    console.error(
      "[ask-quota] global circuit check failed, using tightened local fallback",
      error
    );
    return finalize(
      reserveGlobalLocally({
        minKey,
        dayKey: dayRedisKey,
        minuteLimit: Math.min(settings.minuteLimit, 30),
        effectiveDayLimit: Math.min(effectiveDayLimit, 500),
        nowMs: now.getTime(),
        resetAtMs: window.resetAtMs,
        ttlSeconds: window.ttlSeconds,
      })
    );
  }
}

/**
 * Acquires an atomic single-stream concurrency lock per subject (+ optional guest IP
 * secondary key) so no caller can stack parallel 50-second Gemini SSE streams via
 * cookie rotation or waiting past the burst lock.
 */
export async function acquireAskInFlightLock(
  subjectKey: string,
  ttlSeconds = ASK_INFLIGHT_TTL_SECONDS,
  secondaryKey?: string | null
): Promise<{ acquired: boolean; token: string | null }> {
  const token = randomUUID();
  const keys = [inFlightRedisKey(subjectKey)];
  if (secondaryKey && secondaryKey !== subjectKey) {
    keys.push(inFlightRedisKey(secondaryKey));
  }

  const redis = getRedis();
  if (redis) {
    try {
      const res = await redis.eval(ACQUIRE_INFLIGHT_LUA, keys, [
        token,
        String(ttlSeconds),
      ]);
      if (Number(res) === 1) {
        return { acquired: true, token };
      }
      return { acquired: false, token: null };
    } catch (error) {
      console.error("[ask-quota] inflight acquire failed, using local fallback", error);
    }
  }

  const now = Date.now();
  pruneLocalMap(localInFlightLocks, now);
  for (const k of keys) {
    const existing = localInFlightLocks.get(k);
    if (existing && existing.expiresAtMs > now) {
      return { acquired: false, token: null };
    }
  }
  for (const k of keys) {
    localInFlightLocks.set(k, {
      token,
      expiresAtMs: now + ttlSeconds * 1000,
    });
  }
  return { acquired: true, token };
}

/** Releases an acquired single- or dual-key in-flight lock safely (compare-and-delete by token). */
export async function releaseAskInFlightLock(
  subjectKey: string,
  token: string | null,
  secondaryKey?: string | null
): Promise<void> {
  if (!token) return;
  const keys = [inFlightRedisKey(subjectKey)];
  if (secondaryKey && secondaryKey !== subjectKey) {
    keys.push(inFlightRedisKey(secondaryKey));
  }

  for (const k of keys) {
    const existingLocal = localInFlightLocks.get(k);
    if (existingLocal && existingLocal.token === token) {
      localInFlightLocks.delete(k);
    }
  }

  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.eval(RELEASE_INFLIGHT_LUA, keys, [token]);
  } catch {
    // TTL will clean up automatically
  }
}

/** Read-only check of the caller's daily quota without consuming a credit. */
export async function peekAskQuota(
  identity: AskQuotaIdentity,
  now = new Date()
): Promise<AskQuotaStatus> {
  const window = getUtcDayWindow(now);
  const redis = getRedis();
  if (!redis) {
    return peekLocally(
      identity,
      window.dayKey,
      window.resetAtMs,
      window.resetAtIso
    );
  }

  try {
    const qKey = quotaRedisKey(identity.subjectKey, window.dayKey);
    const ipQKey = identity.ipBucketKey
      ? quotaRedisKey(identity.ipBucketKey, window.dayKey)
      : null;

    const [rawSub, rawIp] = await Promise.all([
      redis.get<number | string | null>(qKey),
      ipQKey ? redis.get<number | string | null>(ipQKey) : Promise.resolve(null),
    ]);

    const used = rawSub === null || rawSub === undefined ? 0 : Number(rawSub);
    const ipUsed = rawIp === null || rawIp === undefined ? 0 : Number(rawIp);

    if (!Number.isFinite(used) || !Number.isFinite(ipUsed)) {
      return peekLocally(
        identity,
        window.dayKey,
        window.resetAtMs,
        window.resetAtIso
      );
    }

    const ipExhausted = Boolean(ipQKey) && ipUsed >= identity.ipBucketLimit;
    const allowed = used < identity.limit && !ipExhausted;
    return buildStatus({
      identity,
      used,
      ipUsed,
      resetAtIso: window.resetAtIso,
      allowed,
      reason: allowed ? "ok" : "daily_limit",
      retryAfterSeconds: allowed ? null : window.ttlSeconds,
    });
  } catch (error) {
    console.error("[ask-quota] peek failed, using local fallback", error);
    return peekLocally(
      identity,
      window.dayKey,
      window.resetAtMs,
      window.resetAtIso
    );
  }
}

/**
 * Atomically checks burst lock + daily quota (including guest & user IP dual-bucket)
 * and reserves 1 question slot.
 * Call `refundAskQuota` ONLY on genuine upstream server failures (never on client abort,
 * never on safety blocks, and never on blocked injection/off-topic attempts).
 */
export async function reserveAskQuota(
  identity: AskQuotaIdentity,
  options?: { burstSeconds?: number; now?: Date }
): Promise<AskQuotaStatus> {
  const burstSeconds = options?.burstSeconds ?? ASK_BURST_SECONDS;
  const window = getUtcDayWindow(options?.now);
  const redis = getRedis();

  if (!redis) {
    return reserveLocally(
      identity,
      window.dayKey,
      window.resetAtMs,
      window.resetAtIso,
      burstSeconds
    );
  }

  try {
    const keys = [
      burstRedisKey(identity.subjectKey),
      quotaRedisKey(identity.subjectKey, window.dayKey),
    ];
    const ipBurstSeconds =
      burstSeconds > 0 && identity.ipBucketBurstSeconds > 0
        ? Math.min(burstSeconds, identity.ipBucketBurstSeconds)
        : 0;
    if (identity.ipBucketKey && identity.ipBucketLimit > 0) {
      keys.push(
        burstRedisKey(identity.ipBucketKey),
        quotaRedisKey(identity.ipBucketKey, window.dayKey)
      );
    }

    const raw = (await redis.eval(
      RESERVE_LUA,
      keys,
      [
        String(identity.limit),
        String(window.ttlSeconds),
        String(burstSeconds),
        String(identity.ipBucketKey ? identity.ipBucketLimit : 0),
        String(identity.ipBucketKey ? ipBurstSeconds : 0),
      ]
    )) as [number, number, number, number];

    const statusCode = Number(raw?.[0]);
    const used = Number(raw?.[1]);
    const retryAfter = Number(raw?.[2]);
    const ipUsed = Number(raw?.[3] ?? 0);

    if (!Number.isFinite(statusCode) || !Number.isFinite(used)) {
      return reserveLocally(
        identity,
        window.dayKey,
        window.resetAtMs,
        window.resetAtIso,
        burstSeconds
      );
    }

    if (statusCode === 1) {
      return buildStatus({
        identity,
        used,
        ipUsed,
        resetAtIso: window.resetAtIso,
        allowed: false,
        reason: "burst_limit",
        retryAfterSeconds:
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter
            : Math.max(1, burstSeconds),
      });
    }

    if (statusCode === 2 || statusCode === 3) {
      return buildStatus({
        identity,
        used,
        ipUsed,
        resetAtIso: window.resetAtIso,
        allowed: false,
        reason: "daily_limit",
        retryAfterSeconds:
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter
            : window.ttlSeconds,
      });
    }

    return buildStatus({
      identity,
      used,
      ipUsed,
      resetAtIso: window.resetAtIso,
      allowed: true,
      reason: "ok",
      retryAfterSeconds: null,
    });
  } catch (error) {
    console.error("[ask-quota] reserve failed, using local fallback", error);
    return reserveLocally(
      identity,
      window.dayKey,
      window.resetAtMs,
      window.resetAtIso,
      burstSeconds
    );
  }
}

/** Refunds 1 reserved daily credit and clears the burst lock on genuine upstream error. */
export async function refundAskQuota(
  identity: AskQuotaIdentity,
  now = new Date()
): Promise<AskQuotaStatus> {
  const window = getUtcDayWindow(now);
  const redis = getRedis();

  if (!redis) {
    return refundLocally(identity, window.dayKey, window.resetAtIso);
  }

  try {
    const keys = [
      quotaRedisKey(identity.subjectKey, window.dayKey),
      burstRedisKey(identity.subjectKey),
    ];
    if (identity.ipBucketKey) {
      keys.push(
        quotaRedisKey(identity.ipBucketKey, window.dayKey),
        burstRedisKey(identity.ipBucketKey)
      );
    }

    const raw = (await redis.eval(REFUND_LUA, keys, [])) as [number, number];
    const nextUsed = Number(raw?.[0]);
    const nextIpUsed = Number(raw?.[1] ?? 0);
    if (!Number.isFinite(nextUsed)) {
      return refundLocally(identity, window.dayKey, window.resetAtIso);
    }
    const allowed =
      nextUsed < identity.limit &&
      (!identity.ipBucketKey || nextIpUsed < identity.ipBucketLimit);
    return buildStatus({
      identity,
      used: nextUsed,
      ipUsed: nextIpUsed,
      resetAtIso: window.resetAtIso,
      allowed,
      reason: allowed ? "ok" : "daily_limit",
      retryAfterSeconds: null,
    });
  } catch (error) {
    console.error("[ask-quota] refund failed, using local fallback", error);
    return refundLocally(identity, window.dayKey, window.resetAtIso);
  }
}

/** Test-only cleanup helper for isolated quota verification keys. */
export async function clearAskQuotaKey(
  identity: AskQuotaIdentity,
  now = new Date()
): Promise<void> {
  const window = getUtcDayWindow(now);
  const keysToDelete = [
    quotaRedisKey(identity.subjectKey, window.dayKey),
    burstRedisKey(identity.subjectKey),
    inFlightRedisKey(identity.subjectKey),
  ];
  if (identity.ipBucketKey) {
    keysToDelete.push(
      quotaRedisKey(identity.ipBucketKey, window.dayKey),
      burstRedisKey(identity.ipBucketKey),
      inFlightRedisKey(identity.ipBucketKey)
    );
  }

  for (const k of keysToDelete) {
    localDailyCounters.delete(k);
    localBurstLocks.delete(k);
    localInFlightLocks.delete(k);
  }

  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(...keysToDelete);
  } catch {
    // Safe test cleanup no-op
  }
}

/** Test-only cleanup helper for isolated global daily/minute counters on synthetic dates. */
export async function clearGlobalAskDayKey(now: Date): Promise<void> {
  const window = getUtcDayWindow(now);
  const minuteBucket = Math.floor(now.getTime() / 60_000);
  const minKey = `${GLOBAL_MIN_PREFIX}${minuteBucket}`;
  const dayKey = `${GLOBAL_DAY_PREFIX}${window.dayKey}`;

  localGlobalCounters.delete(minKey);
  localGlobalCounters.delete(dayKey);

  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(minKey, dayKey);
  } catch {
    // Safe test cleanup no-op
  }
}
