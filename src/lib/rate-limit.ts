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
