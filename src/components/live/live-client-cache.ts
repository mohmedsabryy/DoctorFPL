"use client";

import {
  hydrateMiniLeaguePayload,
  hydrateWhatIfCatalog,
  type CompactMiniLeagueWire,
  type CompactWhatIfCatalogWire,
} from "@/lib/live-wire";
import type { LivePlayerMeta } from "@/lib/live-scoring";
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
