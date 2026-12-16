import { createHash } from "node:crypto";
import {
  ASK_BURST_SECONDS,
  ASK_GUEST_DAILY_LIMIT,
  ASK_STAFF_DAILY_LIMIT,
  ASK_USER_DAILY_LIMIT,
  type AskQuotaStatus,
  type AskQuotaTier,
} from "@/lib/ask-types";
import { getRedis } from "@/lib/redis";

const QUOTA_PREFIX = "ask:quota:v1:";
const BURST_PREFIX = "ask:burst:v1:";

export type AskQuotaIdentity = {
  tier: AskQuotaTier;
  limit: number;
  subjectKey: string;
};

type LocalDailyCounter = {
  used: number;
  resetAtMs: number;
};

type LocalBurstEntry = {
  expiresAtMs: number;
};

const localDailyCounters = new Map<string, LocalDailyCounter>();
const localBurstLocks = new Map<string, LocalBurstEntry>();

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
 * Builds a privacy-preserving quota identity.
 * Signed-in users are keyed strictly by `userId`.
 * Guests are keyed by a SHA-256 digest of their visitor cookie + client IP
 * (never storing raw IPs in Redis keys).
 */
export function buildAskQuotaIdentity(params: {
  userId?: string | null;
  role?: string | null;
  ip?: string | null;
  visitorId?: string | null;
}): AskQuotaIdentity {
  const tier = resolveAskQuotaTier(params.userId, params.role);
  const limit = limitForAskTier(tier);

  if (params.userId) {
    return {
      tier,
      limit,
      subjectKey: `u:${params.userId}`,
    };
  }

  const normalizedVisitor = params.visitorId?.trim() || "";
  const normalizedIp = params.ip?.trim() || "";
  const rawSeed = normalizedVisitor
    ? `vid:${normalizedVisitor}|ip:${normalizedIp}`
    : `ip:${normalizedIp || "anon"}`;

  return {
    tier: "guest",
    limit,
    subjectKey: `g:${sha256Short(rawSeed)}`,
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

function quotaRedisKey(identity: AskQuotaIdentity, dayKey: string): string {
  return `${QUOTA_PREFIX}${dayKey}:${identity.subjectKey}`;
}

function burstRedisKey(identity: AskQuotaIdentity): string {
  return `${BURST_PREFIX}${identity.subjectKey}`;
}

/**
 * Atomic reserve script:
 * 1) Rejects if a short burst lock exists (`ASK_BURST_SECONDS`).
 * 2) Rejects if current daily count is already at or above `limit`.
 * 3) Otherwise increments daily counter (setting TTL until UTC midnight) and sets burst lock.
 * Returns `{ statusCode, used, retryAfter }` where statusCode: 0 = ok, 1 = burst, 2 = daily_limit.
 */
const RESERVE_LUA = `
local burstKey = KEYS[1]
local quotaKey = KEYS[2]
local limit = tonumber(ARGV[1])
local dailyTtl = tonumber(ARGV[2])
local burstTtl = tonumber(ARGV[3])

local burstLeft = redis.call('TTL', burstKey)
if burstLeft and burstLeft > 0 then
  local cur = tonumber(redis.call('GET', quotaKey) or '0')
  return { 1, cur, burstLeft }
end

local current = tonumber(redis.call('GET', quotaKey) or '0')
if current >= limit then
  local ttl = redis.call('TTL', quotaKey)
  if ttl < 1 then ttl = dailyTtl end
  return { 2, current, ttl }
end

local nextVal = redis.call('INCR', quotaKey)
if nextVal == 1 then
  redis.call('EXPIRE', quotaKey, dailyTtl)
end
if burstTtl > 0 then
  redis.call('SET', burstKey, '1', 'EX', burstTtl)
end
return { 0, nextVal, 0 }
`;

/** Atomic refund script clamped at >= 0 so failed upstream calls never cost a user credit. */
const REFUND_LUA = `
local quotaKey = KEYS[1]
local burstKey = KEYS[2]
local current = tonumber(redis.call('GET', quotaKey) or '0')
redis.call('DEL', burstKey)
if current <= 0 then
  return 0
end
local nextVal = redis.call('DECR', quotaKey)
if nextVal < 0 then
  redis.call('SET', quotaKey, '0', 'KEEPTTL')
  return 0
end
return nextVal
`;

function buildStatus(params: {
  identity: AskQuotaIdentity;
  used: number;
  resetAtIso: string;
  allowed: boolean;
  reason: AskQuotaStatus["reason"];
  retryAfterSeconds: number | null;
}): AskQuotaStatus {
  const safeUsed = Math.max(0, Math.floor(params.used));
  const remaining = Math.max(0, params.identity.limit - safeUsed);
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

function peekLocally(
  identity: AskQuotaIdentity,
  dayKey: string,
  resetAtMs: number,
  resetAtIso: string
): AskQuotaStatus {
  const key = quotaRedisKey(identity, dayKey);
  const now = Date.now();
  const entry = localDailyCounters.get(key);
  const used = entry && entry.resetAtMs > now ? entry.used : 0;
  const allowed = used < identity.limit;
  return buildStatus({
    identity,
    used,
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
  const qKey = quotaRedisKey(identity, dayKey);
  const bKey = burstRedisKey(identity);

  const existingBurst = localBurstLocks.get(bKey);
  const existingQuota = localDailyCounters.get(qKey);
  const currentUsed =
    existingQuota && existingQuota.resetAtMs > now ? existingQuota.used : 0;

  if (existingBurst && existingBurst.expiresAtMs > now) {
    return buildStatus({
      identity,
      used: currentUsed,
      resetAtIso,
      allowed: false,
      reason: "burst_limit",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existingBurst.expiresAtMs - now) / 1000)
      ),
    });
  }

  if (currentUsed >= identity.limit) {
    return buildStatus({
      identity,
      used: currentUsed,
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

  return buildStatus({
    identity,
    used: nextUsed,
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
  const qKey = quotaRedisKey(identity, dayKey);
  const bKey = burstRedisKey(identity);
  localBurstLocks.delete(bKey);

  const existing = localDailyCounters.get(qKey);
  if (!existing || existing.resetAtMs <= now) {
    return buildStatus({
      identity,
      used: 0,
      resetAtIso,
      allowed: true,
      reason: "ok",
      retryAfterSeconds: null,
    });
  }

  existing.used = Math.max(0, existing.used - 1);
  return buildStatus({
    identity,
    used: existing.used,
    resetAtIso,
    allowed: existing.used < identity.limit,
    reason: "ok",
    retryAfterSeconds: null,
  });
}

/** Read-only check of the caller's daily quota without consuming a credit. */
export async function peekAskQuota(
  identity: AskQuotaIdentity,
  now = new Date()
): Promise<AskQuotaStatus> {
  const window = getUtcDayWindow(now);
  const redis = getRedis();
  if (!redis) {
    return peekLocally(identity, window.dayKey, window.resetAtMs, window.resetAtIso);
  }

  try {
    const raw = await redis.get<number | string | null>(
      quotaRedisKey(identity, window.dayKey)
    );
    const used = raw === null || raw === undefined ? 0 : Number(raw);
    if (!Number.isFinite(used)) {
      return peekLocally(
        identity,
        window.dayKey,
        window.resetAtMs,
        window.resetAtIso
      );
    }
    const allowed = used < identity.limit;
    return buildStatus({
      identity,
      used,
      resetAtIso: window.resetAtIso,
      allowed,
      reason: allowed ? "ok" : "daily_limit",
      retryAfterSeconds: allowed ? null : window.ttlSeconds,
    });
  } catch (error) {
    console.error("[ask-quota] peek failed, using local fallback", error);
    return peekLocally(identity, window.dayKey, window.resetAtMs, window.resetAtIso);
  }
}

/**
 * Atomically checks burst lock + daily quota and reserves 1 question slot.
 * Call `refundAskQuota` if the AI upstream errors out before delivering a reply.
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
    const raw = (await redis.eval(
      RESERVE_LUA,
      [burstRedisKey(identity), quotaRedisKey(identity, window.dayKey)],
      [String(identity.limit), String(window.ttlSeconds), String(burstSeconds)]
    )) as [number, number, number];

    const statusCode = Number(raw?.[0]);
    const used = Number(raw?.[1]);
    const retryAfter = Number(raw?.[2]);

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
        resetAtIso: window.resetAtIso,
        allowed: false,
        reason: "burst_limit",
        retryAfterSeconds:
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter
            : Math.max(1, burstSeconds),
      });
    }

    if (statusCode === 2) {
      return buildStatus({
        identity,
        used,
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

/** Refunds 1 reserved daily credit and clears the burst lock on upstream error. */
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
    const nextUsed = Number(
      await redis.eval(
        REFUND_LUA,
        [quotaRedisKey(identity, window.dayKey), burstRedisKey(identity)],
        []
      )
    );
    if (!Number.isFinite(nextUsed)) {
      return refundLocally(identity, window.dayKey, window.resetAtIso);
    }
    return buildStatus({
      identity,
      used: nextUsed,
      resetAtIso: window.resetAtIso,
      allowed: nextUsed < identity.limit,
      reason: "ok",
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
  const qKey = quotaRedisKey(identity, window.dayKey);
  const bKey = burstRedisKey(identity);
  localDailyCounters.delete(qKey);
  localBurstLocks.delete(bKey);
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(qKey, bKey);
  } catch {
    // Safe cleanup no-op.
  }
}
