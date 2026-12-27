import { createHash } from "node:crypto";
import Redis from "ioredis";
import { getRedis } from "@/lib/redis";
import { prisma } from "@/lib/prisma";

/**
 * Local-First Redis Cache for Python Optimizer Responses (Hetzner 4GB RAM Safe).
 *
 * Priority order:
 * 1. Local Redis (`LOCAL_REDIS_URL` / `REDIS_URL`, e.g. `redis://127.0.0.1:6379`) via `ioredis`
 *    -> sub-millisecond reads, $0 command cost, zero Upstash egress!
 * 2. Upstash REST Redis (`getRedis()`) if local Redis is not configured.
 * 3. Bounded In-Process LRU Map (`MAX_L1_ENTRIES = 300`) so local dev & deadline spikes
 *    remain fast and resilient even if Redis restarts momentarily.
 */

const XPTS_ACTIVE_VERSION_REDIS_KEY = "xpts:active_version:v1";
const XPTS_ACTIVE_VERSION_DB_KEY = "xpts_active_version_v1";
const MAX_L1_ENTRIES = 300;
const VERSION_MEM_TTL_MS = 25_000;

type L1Entry = {
  value: string;
  expiresAt: number;
};

const l1Map = new Map<string, L1Entry>();

let localRedisClient: Redis | null | undefined;
let localRedisBrokenUntil = 0;

let cachedVersion: { value: string; expiresAt: number } | null = null;

function getLocalRedis(): Redis | null {
  if (Date.now() < localRedisBrokenUntil) return null;
  if (localRedisClient !== undefined) return localRedisClient;

  const url = (
    process.env.LOCAL_REDIS_URL ||
    process.env.REDIS_URL ||
    ""
  ).trim();
  if (!url) {
    localRedisClient = null;
    return null;
  }

  try {
    const client = new Redis(url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 450,
      commandTimeout: 600,
      enableOfflineQueue: true,
      retryStrategy(times) {
        if (times > 2) return null;
        return 150;
      },
    });
    client.on("error", () => {
      localRedisBrokenUntil = Date.now() + 15_000;
    });
    client.on("ready", () => {
      localRedisBrokenUntil = 0;
    });
    localRedisClient = client;
    return client;
  } catch {
    localRedisClient = null;
    return null;
  }
}

function l1Get(key: string): string | null {
  const hit = l1Map.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    l1Map.delete(key);
    return null;
  }
  // LRU touch
  l1Map.delete(key);
  l1Map.set(key, hit);
  return hit.value;
}

function l1Set(key: string, value: string, ttlSec: number): void {
  if (l1Map.size >= MAX_L1_ENTRIES) {
    const oldest = l1Map.keys().next().value;
    if (oldest !== undefined) l1Map.delete(oldest);
  }
  l1Map.set(key, {
    value,
    expiresAt: Date.now() + Math.max(10, ttlSec) * 1000,
  });
}

export async function getOptimizerCache<T>(key: string): Promise<T | null> {
  const mem = l1Get(key);
  if (mem) {
    try {
      return JSON.parse(mem) as T;
    } catch {
      l1Map.delete(key);
    }
  }

  const local = getLocalRedis();
  if (local) {
    try {
      const raw = await local.get(key);
      if (raw) {
        l1Set(key, raw, 120);
        return JSON.parse(raw) as T;
      }
    } catch {
      localRedisBrokenUntil = Date.now() + 15_000;
    }
  }

  const upstash = getRedis();
  if (upstash) {
    try {
      const raw = await upstash.get<string | T>(key);
      if (raw !== null && raw !== undefined) {
        const serialized = typeof raw === "string" ? raw : JSON.stringify(raw);
        l1Set(key, serialized, 120);
        return (typeof raw === "string" ? JSON.parse(raw) : raw) as T;
      }
    } catch {
      // Non-fatal; continue to live Python solver
    }
  }

  return null;
}

export async function setOptimizerCache(
  key: string,
  value: unknown,
  ttlSec = 1800
): Promise<void> {
  const serialized = JSON.stringify(value);
  l1Set(key, serialized, Math.min(ttlSec, 300));

  const local = getLocalRedis();
  if (local) {
    try {
      await local.set(key, serialized, "EX", ttlSec);
      return;
    } catch {
      localRedisBrokenUntil = Date.now() + 15_000;
    }
  }

  const upstash = getRedis();
  if (upstash) {
    try {
      await upstash.set(key, serialized, { ex: ttlSec });
    } catch {
      // Non-fatal
    }
  }
}

export function invalidateLocalOptimizerVersionCache(): void {
  cachedVersion = null;
  l1Map.clear();
}

/**
 * Resolves the active precomputed `player_xpts` `data_version` so every Redis cache key
 * automatically invalidates the instant a new xP cron run or Admin override commits!
 */
export async function getActiveXptsVersion(): Promise<string> {
  if (cachedVersion && cachedVersion.expiresAt > Date.now()) {
    return cachedVersion.value;
  }

  const local = getLocalRedis();
  if (local) {
    try {
      const raw = await local.get(XPTS_ACTIVE_VERSION_REDIS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          data_version?: string;
          reloadToken?: string;
        };
        const ver = parsed?.reloadToken || parsed?.data_version;
        if (ver) {
          cachedVersion = {
            value: ver,
            expiresAt: Date.now() + VERSION_MEM_TTL_MS,
          };
          return ver;
        }
      }
    } catch {
      localRedisBrokenUntil = Date.now() + 15_000;
    }
  }

  const upstash = getRedis();
  if (upstash) {
    try {
      const raw = await upstash.get<
        string | { data_version?: string; reloadToken?: string }
      >(XPTS_ACTIVE_VERSION_REDIS_KEY);
      if (raw) {
        const parsed =
          typeof raw === "string"
            ? (JSON.parse(raw) as {
                data_version?: string;
                reloadToken?: string;
              })
            : raw;
        const ver = parsed?.reloadToken || parsed?.data_version;
        if (ver) {
          cachedVersion = {
            value: ver,
            expiresAt: Date.now() + VERSION_MEM_TTL_MS,
          };
          return ver;
        }
      }
    } catch {
      // Non-fatal fallback to DB
    }
  }

  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: XPTS_ACTIVE_VERSION_DB_KEY },
      select: { value: true },
    });
    const val = row?.value as { activeVersion?: string } | null;
    if (val?.activeVersion) {
      cachedVersion = {
        value: val.activeVersion,
        expiresAt: Date.now() + VERSION_MEM_TTL_MS,
      };
      return val.activeVersion;
    }
  } catch {
    // Non-fatal fallback
  }

  return "v0";
}

export function buildOptimizerCacheKey(
  kind: "xi" | "suggest",
  payload: Record<string, unknown>,
  dataVersion: string
): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex")
    .slice(0, 24);
  return `opt:${kind}:v4:${dataVersion}:${hash}`;
}
