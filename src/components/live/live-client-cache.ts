"use client";

import {
  hydrateMiniLeaguePayload,
  hydrateWhatIfCatalog,
  type CompactMiniLeagueWire,
  type CompactWhatIfCatalogWire,
} from "@/lib/live-wire";
import type { LivePlayerMeta } from "@/lib/live-scoring";
import type {
  LiveTickSnapshotV1,
  ManagerStaticBundleV1,
} from "@/lib/live-tick-types";
import type {
  GwTransfersReceipt,
  LiveMiniLeaguePayload,
  SeasonChipsSummary,
  WhatIfPlayerLiveStats,
} from "@/server/services/live-rank";

/**
 * Lightweight client-side SWR & inflight deduplication store for `/live`.
 *
 * Keeps Tab 3 (`Leagues`), 1v1 Rival Spy, and Tab 4 (`What-If?` player catalog)
 * warm across tab switches so revisiting a tab or rival renders in 0ms without
 * wiping state or firing redundant network fetches.
 */

type TimedEntry<T> = {
  value: T;
  savedAt: number;
};

const LEAGUE_CACHE_TTL_MS = 60_000;
const RIVAL_SPY_CACHE_TTL_MS = 3 * 60_000;
const WHATIF_CACHE_TTL_MS = 2 * 60_000;
const MANAGER_STATIC_STORAGE_PREFIX = "doctorfpl:live:static:v2:";
const MANAGER_STATIC_SESSION_TTL_MS = 2 * 60 * 60_000;
const CDN_TICK_MAX_STALE_MS = 120_000;

const PUBLIC_LIVE_CDN_URL = (process.env.NEXT_PUBLIC_LIVE_CDN_URL ?? "")
  .trim()
  .replace(/\/+$/, "");

type TickCacheEntry = {
  tick: LiveTickSnapshotV1;
  etag: string | null;
  fetchedAt: number;
};

const tickCache = new Map<number, TickCacheEntry>();
const inflightTicks = new Map<
  string,
  Promise<{ status: "updated" | "unchanged"; tick: LiveTickSnapshotV1 } | null>
>();

const managerStaticCache = new Map<string, ManagerStaticBundleV1>();
const inflightManagerStatic = new Map<
  string,
  Promise<ManagerStaticBundleV1 | null>
>();

const leagueCache = new Map<string, TimedEntry<LiveMiniLeaguePayload>>();
const inflightLeagues = new Map<string, Promise<LiveMiniLeaguePayload | null>>();
const rememberedLeagueByManager = new Map<number, number>();

export type RivalSpyClientData = {
  transfersReceipt: GwTransfersReceipt;
  seasonChips: SeasonChipsSummary;
};

const rivalSpyCache = new Map<string, TimedEntry<RivalSpyClientData>>();
const inflightRivalSpy = new Map<string, Promise<RivalSpyClientData | null>>();

export type WhatIfCatalogClientData = {
  gameweekId: number;
  allPlayers: LivePlayerMeta[];
  whatIfLiveStats: Record<number, WhatIfPlayerLiveStats>;
  updatedAt: string | null;
};

const whatIfCatalogCache = new Map<string, TimedEntry<WhatIfCatalogClientData>>();
const inflightWhatIfCatalog = new Map<
  string,
  Promise<WhatIfCatalogClientData | null>
>();

function pruneMap<K, V>(map: Map<K, V>, maxSize: number): void {
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function leagueCacheKey(params: {
  leagueId: number;
  gameweekId: number;
  viewerManagerId: number;
  page: number;
  sort?: "overall" | "gw";
}): string {
  return `${params.leagueId}:${params.gameweekId}:${params.viewerManagerId}:${params.page}:${params.sort ?? "overall"}`;
}

export function getRememberedLeagueId(viewerManagerId: number): number | null {
  return rememberedLeagueByManager.get(viewerManagerId) ?? null;
}

export function rememberLeagueId(
  viewerManagerId: number,
  leagueId: number
): void {
  rememberedLeagueByManager.set(viewerManagerId, leagueId);
  pruneMap(rememberedLeagueByManager, 16);
}

export function getCachedMiniLeague(params: {
  leagueId: number;
  gameweekId: number;
  viewerManagerId: number;
  page: number;
  sort?: "overall" | "gw";
}): { payload: LiveMiniLeaguePayload; isFresh: boolean } | null {
  const key = leagueCacheKey(params);
  const entry = leagueCache.get(key);
  if (!entry) return null;
  const age = Date.now() - entry.savedAt;
  return { payload: entry.value, isFresh: age <= LEAGUE_CACHE_TTL_MS };
}

export async function fetchMiniLeagueCached(params: {
  leagueId: number;
  gameweekId: number;
  viewerManagerId: number;
  page: number;
  sort?: "overall" | "gw";
  forceFresh?: boolean;
}): Promise<LiveMiniLeaguePayload | null> {
  const key = leagueCacheKey(params);
  if (!params.forceFresh) {
    const hit = getCachedMiniLeague(params);
    if (hit?.isFresh) return hit.payload;
  }

  const inflight = inflightLeagues.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<LiveMiniLeaguePayload | null> => {
    try {
      const qs = new URLSearchParams({
        leagueId: String(params.leagueId),
        gw: String(params.gameweekId),
        viewerId: String(params.viewerManagerId),
        page: String(params.page),
        wire: "1",
      });
      if (params.sort === "gw") qs.set("sort", "gw");
      if (params.forceFresh) qs.set("refresh", "1");

      const res = await fetch(`/api/live/league?${qs.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: CompactMiniLeagueWire | LiveMiniLeaguePayload;
      };
      if (!json.data) return null;

      const hydrated = hydrateMiniLeaguePayload(json.data);
      leagueCache.set(key, { value: hydrated, savedAt: Date.now() });
      pruneMap(leagueCache, 24);
      return hydrated;
    } catch {
      return null;
    } finally {
      inflightLeagues.delete(key);
    }
  })();

  inflightLeagues.set(key, promise);
  return promise;
}

export function getCachedRivalSpy(
  rivalManagerId: number,
  gameweekId: number
): RivalSpyClientData | null {
  const key = `${rivalManagerId}:${gameweekId}`;
  const entry = rivalSpyCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > RIVAL_SPY_CACHE_TTL_MS) {
    rivalSpyCache.delete(key);
    return null;
  }
  return entry.value;
}

export async function fetchRivalSpyCached(
  rivalManagerId: number,
  gameweekId: number
): Promise<RivalSpyClientData | null> {
  const cached = getCachedRivalSpy(rivalManagerId, gameweekId);
  if (cached) return cached;

  const key = `${rivalManagerId}:${gameweekId}`;
  const inflight = inflightRivalSpy.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<RivalSpyClientData | null> => {
    try {
      const res = await fetch(
        `/api/live/rival-spy?id=${rivalManagerId}&gw=${gameweekId}`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: RivalSpyClientData };
      if (!json.data) return null;
      rivalSpyCache.set(key, { value: json.data, savedAt: Date.now() });
      pruneMap(rivalSpyCache, 40);
      return json.data;
    } catch {
      return null;
    } finally {
      inflightRivalSpy.delete(key);
    }
  })();

  inflightRivalSpy.set(key, promise);
  return promise;
}

function whatIfKey(gameweekId: number, updatedAt: string | null): string {
  return `${gameweekId}:${updatedAt ?? "latest"}`;
}

export function getCachedWhatIfCatalog(
  gameweekId: number,
  updatedAt: string | null
): WhatIfCatalogClientData | null {
  const exact = whatIfCatalogCache.get(whatIfKey(gameweekId, updatedAt));
  if (exact) return exact.value;

  const byGw = whatIfCatalogCache.get(String(gameweekId));
  if (byGw && Date.now() - byGw.savedAt <= WHATIF_CACHE_TTL_MS) {
    return byGw.value;
  }
  return null;
}

export async function fetchWhatIfCatalogCached(
  gameweekId: number,
  updatedAt: string | null
): Promise<WhatIfCatalogClientData | null> {
  const exactKey = whatIfKey(gameweekId, updatedAt);
  const exact = whatIfCatalogCache.get(exactKey);
  if (exact) return exact.value;

  const inflight = inflightWhatIfCatalog.get(exactKey);
  if (inflight) return inflight;

  const promise = (async (): Promise<WhatIfCatalogClientData | null> => {
    try {
      const res = await fetch(`/api/live/whatif-catalog?gw=${gameweekId}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: CompactWhatIfCatalogWire };
      if (!json.data) return null;
      const hydrated = hydrateWhatIfCatalog(json.data);
      const entry = { value: hydrated, savedAt: Date.now() };
      whatIfCatalogCache.set(exactKey, entry);
      whatIfCatalogCache.set(String(gameweekId), entry);
      pruneMap(whatIfCatalogCache, 8);
      return hydrated;
    } catch {
      return null;
    } finally {
      inflightWhatIfCatalog.delete(exactKey);
    }
  })();

  inflightWhatIfCatalog.set(exactKey, promise);
  return promise;
}

export function getLatestLiveTick(
  gameweekId: number
): LiveTickSnapshotV1 | null {
  return tickCache.get(gameweekId)?.tick ?? null;
}

export function updateCachedMiniLeague(
  params: {
    leagueId: number;
    gameweekId: number;
    viewerManagerId: number;
    page: number;
    sort?: "overall" | "gw";
  },
  payload: LiveMiniLeaguePayload
): void {
  const key = leagueCacheKey(params);
  leagueCache.set(key, { value: payload, savedAt: Date.now() });
  pruneMap(leagueCache, 24);
}

async function fetchTickFromUrl(
  url: string,
  prevEntry: TickCacheEntry | undefined,
  forceFresh: boolean
): Promise<
  | { status: "unchanged"; tick: LiveTickSnapshotV1 }
  | { status: "updated"; tick: LiveTickSnapshotV1; etag: string | null }
  | null
> {
  const headers: Record<string, string> = {};
  if (!forceFresh && prevEntry?.etag) {
    headers["If-None-Match"] = prevEntry.etag;
  }
  const res = await fetch(url, {
    headers,
    cache: forceFresh ? "no-store" : "default",
  });
  if (res.status === 304 && prevEntry) {
    return { status: "unchanged", tick: prevEntry.tick };
  }
  if (!res.ok) return null;
  const tick = (await res.json()) as LiveTickSnapshotV1;
  if (!tick || tick.v !== 1 || !Array.isArray(tick.fixtures)) return null;
  const etag = res.headers.get("etag");
  return { status: "updated", tick, etag };
}

/**
 * Fetches the globally shared `LiveTickSnapshotV1` with automatic failover:
 *  1. Reads directly from `NEXT_PUBLIC_LIVE_CDN_URL` (Cloudflare R2 + CDN)
 *     when configured and fresh (`<= 120s` during live play).
 *  2. Automatically falls back to `/api/live/tick?gw={gw}` (Vercel Edge CDN)
 *     whenever CDN is unset, unreachable, or stale > 120s.
 * Uses `ETag` (`If-None-Match`) so unchanged polls return `304 Not Modified`.
 */
export async function fetchLiveTickCached(
  gameweekId: number,
  options: { forceFresh?: boolean } = {}
): Promise<{ status: "updated" | "unchanged"; tick: LiveTickSnapshotV1 } | null> {
  const forceFresh = Boolean(options.forceFresh);
  const inflightKey = `${gameweekId}:${forceFresh ? "f" : "n"}`;
  const existing = inflightTicks.get(inflightKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const prevEntry = tickCache.get(gameweekId);

      // 1. Primary path: direct Cloudflare CDN tick from standalone Hetzner Engine
      // Always prefer Hetzner's 150k-squad tick even on manual Refresh (using
      // `cache: "no-store"` so Refresh never downgrades to the 720-squad fallback!).
      if (PUBLIC_LIVE_CDN_URL) {
        try {
          const cdnRes = await fetchTickFromUrl(
            `${PUBLIC_LIVE_CDN_URL}/live/gw${gameweekId}/tick.json`,
            prevEntry,
            forceFresh
          );
          if (cdnRes) {
            const ageMs = Math.max(
              0,
              Date.now() - Date.parse(cdnRes.tick.updatedAt)
            );
            const isImmutable =
              cdnRes.tick.allFinished && cdnRes.tick.allBonusConfirmed;
            if (isImmutable || (Number.isFinite(ageMs) && ageMs <= CDN_TICK_MAX_STALE_MS)) {
              if (cdnRes.status === "updated") {
                tickCache.set(gameweekId, {
                  tick: cdnRes.tick,
                  etag: cdnRes.etag,
                  fetchedAt: Date.now(),
                });
              }
              return { status: cdnRes.status, tick: cdnRes.tick };
            }
          }
        } catch {
          // Seamless fallback to Next.js CDN tick endpoint below
        }
      }

      // 2. Fallback / Phase 1 primary path: `/api/live/tick`
      const qs = new URLSearchParams({ gw: String(gameweekId) });
      if (forceFresh) qs.set("refresh", "1");
      const apiRes = await fetchTickFromUrl(
        `/api/live/tick?${qs.toString()}`,
        prevEntry,
        forceFresh
      );
      if (!apiRes) return null;
      if (apiRes.status === "updated") {
        tickCache.set(gameweekId, {
          tick: apiRes.tick,
          etag: apiRes.etag,
          fetchedAt: Date.now(),
        });
      }
      return { status: apiRes.status, tick: apiRes.tick };
    } catch {
      return null;
    } finally {
      inflightTicks.delete(inflightKey);
    }
  })();

  inflightTicks.set(inflightKey, promise);
  return promise;
}

function isValidManagerStaticBundle(
  bundle: ManagerStaticBundleV1 | null | undefined,
  managerId: number,
  gameweekId: number
): bundle is ManagerStaticBundleV1 {
  if (
    !bundle ||
    bundle.v !== 1 ||
    bundle.gameweekId !== gameweekId ||
    bundle.manager?.id !== managerId
  ) {
    return false;
  }
  // Reject incomplete bundles where FPL `/history/` failed transiently (which
  // drops `preGwRank` to `null` and flips Safety Score to the user's own pts).
  if (bundle.history === null) return false;
  return true;
}

export function getCachedManagerStatic(
  managerId: number,
  gameweekId: number
): ManagerStaticBundleV1 | null {
  const key = `${gameweekId}:${managerId}`;
  const mem = managerStaticCache.get(key);
  if (mem && isValidManagerStaticBundle(mem, managerId, gameweekId)) {
    return mem;
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(
        `${MANAGER_STATIC_STORAGE_PREFIX}${key}`
      );
      if (raw) {
        const parsed = JSON.parse(raw) as ManagerStaticBundleV1;
        const ageMs = Date.now() - Date.parse(parsed.fetchedAt);
        if (
          isValidManagerStaticBundle(parsed, managerId, gameweekId) &&
          Number.isFinite(ageMs) &&
          ageMs <= MANAGER_STATIC_SESSION_TTL_MS
        ) {
          managerStaticCache.set(key, parsed);
          pruneMap(managerStaticCache, 16);
          return parsed;
        }
      }
    } catch {
      // Safe no-op on restricted storage.
    }
  }
  return null;
}

function saveManagerStaticToCache(bundle: ManagerStaticBundleV1): void {
  if (!isValidManagerStaticBundle(bundle, bundle.manager?.id, bundle.gameweekId)) {
    return;
  }
  const key = `${bundle.gameweekId}:${bundle.manager.id}`;
  managerStaticCache.set(key, bundle);
  pruneMap(managerStaticCache, 16);
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(
        `${MANAGER_STATIC_STORAGE_PREFIX}${key}`,
        JSON.stringify(bundle)
      );
    } catch {
      // Safe no-op if storage quota is full.
    }
  }
}

/**
 * Loads the manager's immutable Gameweek static bundle ONCE per session/GW so
 * live matchday updates compute 100% locally in the browser via `tick.json`.
 */
export async function fetchManagerStaticCached(
  managerId: number,
  gameweekId: number,
  options: { forceFresh?: boolean } = {}
): Promise<ManagerStaticBundleV1 | null> {
  const forceFresh = Boolean(options.forceFresh);
  if (!forceFresh) {
    const cached = getCachedManagerStatic(managerId, gameweekId);
    if (cached) return cached;
  }

  const key = `${gameweekId}:${managerId}:${forceFresh ? "f" : "n"}`;
  const existing = inflightManagerStatic.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      // Try R2 CDN direct hit first when configured
      let r2HadIncomplete = false;
      if (PUBLIC_LIVE_CDN_URL && !forceFresh) {
        try {
          const cdnRes = await fetch(
            `${PUBLIC_LIVE_CDN_URL}/m/gw${gameweekId}/${managerId}.json`
          );
          if (cdnRes.ok) {
            const bundle = (await cdnRes.json()) as ManagerStaticBundleV1;
            if (isValidManagerStaticBundle(bundle, managerId, gameweekId)) {
              saveManagerStaticToCache(bundle);
              return bundle;
            }
            r2HadIncomplete = true;
          }
        } catch {
          // Fall through to `/api/live/manager-static`
        }
      }

      const qs = new URLSearchParams({
        id: String(managerId),
        gw: String(gameweekId),
      });
      if (forceFresh || r2HadIncomplete) qs.set("refresh", "1");
      const res = await fetch(`/api/live/manager-static?${qs.toString()}`);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: ManagerStaticBundleV1 };
      if (!json.data || json.data.v !== 1) return null;
      saveManagerStaticToCache(json.data);
      return json.data;
    } catch {
      return null;
    } finally {
      inflightManagerStatic.delete(key);
    }
  })();

  inflightManagerStatic.set(key, promise);
  return promise;
}
