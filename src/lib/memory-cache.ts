/**
 * Lightweight, bounded Tier-1 in-process LRU TTL cache stored on `globalThis`.
 *
 * Sits in front of Upstash Redis and Postgres for immutable / short-TTL live
 * snapshots (cohort, live bundle, player metadata, gameweeks, pre-evaluated
 * rank curves) so warm serverless/Node instances serve hot reads in < 1ms
 * instead of downloading 100-170 KB over REST on every request.
 */

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

export class MemoryLruCache<T> {
  private readonly store: Map<string, CacheEntry<T>>;
  private readonly maxEntries: number;

  constructor(namespace: string, maxEntries: number) {
    const root = globalThis as unknown as {
      __doctorfplMemoryCaches?: Record<string, Map<string, CacheEntry<unknown>>>;
    };
    if (!root.__doctorfplMemoryCaches) {
      root.__doctorfplMemoryCaches = {};
    }
    if (!root.__doctorfplMemoryCaches[namespace]) {
      root.__doctorfplMemoryCaches[namespace] = new Map();
    }
    this.store = root.__doctorfplMemoryCaches[namespace] as Map<
      string,
      CacheEntry<T>
    >;
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string, nowMs = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= nowMs) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, nowMs = Date.now()): void {
    if (ttlMs <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, { value, expiresAt: nowMs + ttlMs });

    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  delete(key: string): void {
    this.store.delete(key);
  }
}
