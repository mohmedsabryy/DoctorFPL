import IoRedis from "ioredis";
import { Redis as UpstashRedis } from "@upstash/redis";

export type RedisSetOptions = {
  ex?: number;
  nx?: boolean;
};

/**
 * Minimal unified Redis interface shared by both local loopback Redis (`ioredis`)
 * and Upstash REST (`@upstash/redis`) so every cache, rate limiter, and quota
 * service runs at <0.3ms with $0 command cost on Hetzner VPS while keeping
 * seamless Upstash fallback when `LOCAL_REDIS_URL` is unset.
 */
export interface RedisClientLike {
  get<T = unknown>(key: string): Promise<T | null>;
  mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T>;
  set(
    key: string,
    value: unknown,
    opts?: RedisSetOptions
  ): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
  eval<T = unknown>(
    script: string,
    keys: string[],
    args: Array<string | number>
  ): Promise<T>;
  sadd(key: string, ...members: string[]): Promise<number>;
  scard(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  hincrby(key: string, field: string, increment: number): Promise<number>;
  hgetall<T extends Record<string, unknown> = Record<string, string | number>>(
    key: string
  ): Promise<T | null>;
  ping(): Promise<string>;
}

function encodeLocalValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function decodeLocalValue<T>(raw: string | null): T | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return raw as unknown as T;
    }
  }
  return raw as unknown as T;
}

class LocalIoRedisAdapter implements RedisClientLike {
  constructor(private readonly io: IoRedis) {}

  async get<T = unknown>(key: string): Promise<T | null> {
    const raw = await this.io.get(key);
    return decodeLocalValue<T>(raw);
  }

  async mget<T extends unknown[] = unknown[]>(...keys: string[]): Promise<T> {
    if (keys.length === 0) return [] as unknown as T;
    const rawList = await this.io.mget(...keys);
    return rawList.map((raw) => decodeLocalValue<unknown>(raw)) as T;
  }

  async set(
    key: string,
    value: unknown,
    opts?: RedisSetOptions
  ): Promise<string | null> {
    const encoded = encodeLocalValue(value);
    const hasEx =
      opts?.ex !== undefined && Number.isFinite(opts.ex) && opts.ex > 0;
    const ttl = hasEx ? Math.max(1, Math.floor(opts!.ex!)) : 0;

    if (hasEx && opts?.nx) {
      return this.io.set(key, encoded, "EX", ttl, "NX");
    }
    if (hasEx) {
      return this.io.set(key, encoded, "EX", ttl);
    }
    if (opts?.nx) {
      return this.io.set(key, encoded, "NX");
    }
    return this.io.set(key, encoded);
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.io.del(...keys);
  }

  async eval<T = unknown>(
    script: string,
    keys: string[],
    args: Array<string | number>
  ): Promise<T> {
    return (await this.io.eval(
      script,
      keys.length,
      ...keys,
      ...args.map(String)
    )) as T;
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.io.sadd(key, ...members);
  }

  async scard(key: string): Promise<number> {
    return this.io.scard(key);
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.io.expire(key, Math.max(1, Math.floor(seconds)));
  }

  async ttl(key: string): Promise<number> {
    return this.io.ttl(key);
  }

  async hincrby(key: string, field: string, increment: number): Promise<number> {
    return this.io.hincrby(key, field, increment);
  }

  async hgetall<
    T extends Record<string, unknown> = Record<string, string | number>,
  >(key: string): Promise<T | null> {
    const res = await this.io.hgetall(key);
    if (!res || Object.keys(res).length === 0) return null;
    return res as unknown as T;
  }

  async ping(): Promise<string> {
    return this.io.ping();
  }
}

let localAdapter: RedisClientLike | null | undefined;
let localBrokenUntil = 0;
let upstashClient: RedisClientLike | null | undefined;

function getUpstashClient(): RedisClientLike | null {
  if (upstashClient !== undefined) return upstashClient;

  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  upstashClient =
    url && token
      ? (new UpstashRedis({ url, token }) as unknown as RedisClientLike)
      : null;
  return upstashClient;
}

function getLocalAdapter(): RedisClientLike | null {
  if (Date.now() < localBrokenUntil) return null;
  if (localAdapter !== undefined) return localAdapter;

  const url = (
    process.env.LOCAL_REDIS_URL ||
    process.env.REDIS_URL ||
    ""
  ).trim();
  if (!url) {
    localAdapter = null;
    return null;
  }

  try {
    const io = new IoRedis(url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 500,
      commandTimeout: 800,
      enableOfflineQueue: true,
      retryStrategy(times) {
        return Math.min(times * 200, 3000);
      },
    });
    io.on("error", () => {
      localBrokenUntil = Date.now() + 10_000;
    });
    io.on("ready", () => {
      localBrokenUntil = 0;
    });
    localAdapter = new LocalIoRedisAdapter(io);
    return localAdapter;
  } catch {
    localAdapter = null;
    return null;
  }
}

/**
 * Returns the active Redis client:
 * 1. Local loopback Redis (`LOCAL_REDIS_URL` / `REDIS_URL`) when configured & healthy.
 * 2. Upstash REST Redis (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) fallback.
 * 3. `null` when neither is configured.
 */
export function getRedis(): RedisClientLike | null {
  const local = getLocalAdapter();
  if (local) return local;
  return getUpstashClient();
}
