import { createHash } from "node:crypto";
import { getRedis } from "./redis";

export type RateLimitRule = { window: number; max: number };
export type RateLimitResult = { allowed: boolean; retryAfter: number | null };

/**
 * Atomic check-and-increment. Better Auth calls this once per client-initiated
 * auth request; it must never be split into separate GET/SET calls, because two
 * concurrent requests could otherwise both read the same stale counter.
 */
const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return { current, ttl }
`;

const KEY_PREFIX = "ba:ratelimit:";

type LocalBucket = { count: number; expiresAt: number };

/**
 * Per-instance fallback used only when Redis is unreachable or unconfigured.
 * Deliberately degraded rather than open: on Vercel each instance keeps its own
 * counters, so a distributed attacker gets more headroom - but a single
 * instance is still protected, and the site does not go down because Redis did.
 */
const localBuckets = new Map<string, LocalBucket>();

function consumeLocally(key: string, rule: RateLimitRule): RateLimitResult {
  const now = Date.now();
  const existing = localBuckets.get(key);

  if (!existing || existing.expiresAt <= now) {
    localBuckets.set(key, { count: 1, expiresAt: now + rule.window * 1000 });
    return { allowed: true, retryAfter: null };
  }

  existing.count += 1;
  if (existing.count <= rule.max) return { allowed: true, retryAfter: null };

  return {
    allowed: false,
    retryAfter: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
  };
}

export async function consumeRateLimit(
  key: string,
  rule: RateLimitRule
): Promise<RateLimitResult> {
  const redis = getRedis();
  if (!redis) return consumeLocally(key, rule);

  try {
    const raw = (await redis.eval(
      CONSUME_SCRIPT,
      [`${KEY_PREFIX}${key}`],
      [String(rule.window)]
    )) as [number, number];

    const count = Number(raw[0]);
    const ttl = Number(raw[1]);

    if (!Number.isFinite(count)) return consumeLocally(key, rule);
    if (count <= rule.max) return { allowed: true, retryAfter: null };

    return {
      allowed: false,
      retryAfter: Number.isFinite(ttl) && ttl > 0 ? ttl : rule.window,
    };
  } catch (error) {
    console.error("[rate-limit] Redis unavailable, using local fallback", error);
    return consumeLocally(key, rule);
  }
}

export const RECIPIENT_WINDOW_SECONDS = 15 * 60;
export const RECIPIENT_MAX_PER_WINDOW = 3;

/**
 * Per-recipient throttle for outbound transactional email.
 *
 * A per-IP limiter alone cannot stop mailbox flooding: 3 sends per 10s from each
 * of a handful of addresses is thousands of messages an hour into one victim's
 * inbox. This caps sends per ADDRESS regardless of where they come from.
 *
 * The address is hashed first so no email addresses land in Redis keys.
 */
export async function allowRecipientEmail(address: string): Promise<boolean> {
  const digest = createHash("sha256")
    .update(address.trim().toLowerCase())
    .digest("hex")
    .slice(0, 32);

  const result = await consumeRateLimit(`recipient:${digest}`, {
    window: RECIPIENT_WINDOW_SECONDS,
    max: RECIPIENT_MAX_PER_WINDOW,
  });

  return result.allowed;
}

export const PUBLIC_READ_WINDOW_SECONDS = 60;
export const PUBLIC_READ_MAX_PER_WINDOW = 60;

/**
 * The per-client limit for browser-facing read routes (docs/02b §9: 60
 * req/min/IP). The key is a client IP resolved by `clientIp()`; when the
 * platform cannot identify the caller the route skips the limit entirely —
 * sharing one bucket between every anonymous caller would throttle the whole
 * site instead of an abuser.
 *
 * This is deliberately coarse while the site is reached directly; it becomes
 * trustworthy once Cloudflare is the sole ingress (Phase 8) and
 * `cf-connecting-ip` cannot be forged. The route it guards only serves cached
 * data, so a bypass costs bandwidth, never an FPL API call.
 */
export async function allowPublicRead(clientKey: string): Promise<boolean> {
  const result = await consumeRateLimit(`public-read:${clientKey}`, {
    window: PUBLIC_READ_WINDOW_SECONDS,
    max: PUBLIC_READ_MAX_PER_WINDOW,
  });

  return result.allowed;
}

export const FPL_LOOKUP_WINDOW_SECONDS = 10 * 60;
export const FPL_LOOKUP_MAX_PER_WINDOW = 10;

/**
 * Throttles our server-side lookups of the unofficial FPL API.
 *
 * Without this, every signed-in user has an unauthenticated proxy to someone
 * else's API - which is how our IP gets banned and the whole data pipeline dies.
 * A normal link flow costs two lookups (preview, then the verified save).
 * userId is already a cuid, so there is no PII to hash here.
 */
export async function allowFplLookup(userId: string): Promise<boolean> {
  const result = await consumeRateLimit(`fpl-lookup:${userId}`, {
    window: FPL_LOOKUP_WINDOW_SECONDS,
    max: FPL_LOOKUP_MAX_PER_WINDOW,
  });

  return result.allowed;
}

export const ASK_BOOTSTRAP_LOOKUP_WINDOW_SECONDS = 5 * 60;
export const ASK_BOOTSTRAP_LOOKUP_MAX_PER_WINDOW = 20;
export const ASK_BOOTSTRAP_DISTINCT_FPL_MAX = 8;

const localDistinctFplSets = new Map<
  string,
  { ids: Set<number>; expiresAt: number }
>();

/**
 * Throttles ad-hoc FPL ID lookups (via BOTH `?fplId=` query params AND
 * `doctorfpl_live_manager_id` cookie rotation!) so anonymous callers cannot
 * scrape arbitrary FPL IDs through DoctorFPL and trigger an upstream FPL IP ban.
 *
 * Enforces TWO limits simultaneously:
 * 1) Max 20 total ad-hoc lookups per 5-min window per caller/IP.
 * 2) When `targetFplId` is provided, max 8 DISTINCT FPL IDs per 5-min window
 *    (so a legitimate guest refreshing their own team is never blocked, while
 *    cookie-rotation or query-scraping scripts are stopped cold at ID #9).
 */
export async function allowAskBootstrapLookup(
  callerKey: string,
  targetFplId?: number | null
): Promise<boolean> {
  const digest = createHash("sha256")
    .update(callerKey)
    .digest("hex")
    .slice(0, 32);

  const totalResult = await consumeRateLimit(`ask-bootstrap-fpl:${digest}`, {
    window: ASK_BOOTSTRAP_LOOKUP_WINDOW_SECONDS,
    max: ASK_BOOTSTRAP_LOOKUP_MAX_PER_WINDOW,
  });
  if (!totalResult.allowed) return false;

  if (typeof targetFplId !== "number" || !Number.isInteger(targetFplId)) {
    return true;
  }

  const redis = getRedis();
  const distinctKey = `${KEY_PREFIX}ask-bootstrap-distinct:${digest}`;
  if (redis) {
    try {
      await redis.sadd(distinctKey, String(targetFplId));
      await redis.expire(distinctKey, ASK_BOOTSTRAP_LOOKUP_WINDOW_SECONDS);
      const count = await redis.scard(distinctKey);
      return Number(count) <= ASK_BOOTSTRAP_DISTINCT_FPL_MAX;
    } catch (error) {
      console.error(
        "[rate-limit] distinct FPL lookup check failed, using local fallback",
        error
      );
    }
  }

  const now = Date.now();
  const entry = localDistinctFplSets.get(distinctKey);
  if (!entry || entry.expiresAt <= now) {
    localDistinctFplSets.set(distinctKey, {
      ids: new Set([targetFplId]),
      expiresAt: now + ASK_BOOTSTRAP_LOOKUP_WINDOW_SECONDS * 1000,
    });
    return true;
  }
  entry.ids.add(targetFplId);
  return entry.ids.size <= ASK_BOOTSTRAP_DISTINCT_FPL_MAX;
}

/** Throttles Ask Doctor feedback writes per signed-in user to prevent DB spam. */
export async function allowAskFeedback(userId: string): Promise<boolean> {
  const result = await consumeRateLimit(`ask-feedback:${userId}`, {
    window: 60,
    max: 30,
  });
  return result.allowed;
}

/** Throttles `POST /api/planner/optimize-xi` per IP (45 req/min). */
export async function allowOptimizerXi(
  clientKey: string
): Promise<RateLimitResult> {
  return consumeRateLimit(`opt-xi:${clientKey}`, {
    window: 60,
    max: 45,
  });
}

/** Throttles `POST /api/planner/suggest-transfers` per IP (24 req/min) to protect VPS CPU. */
export async function allowOptimizerSuggest(
  clientKey: string
): Promise<RateLimitResult> {
  return consumeRateLimit(`opt-suggest:${clientKey}`, {
    window: 60,
    max: 24,
  });
}
