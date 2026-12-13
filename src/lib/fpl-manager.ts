import {
  fetchManagerEntry,
  fetchManagerHistory,
  fetchManagerPicks,
  fetchManagerTransfers,
  isValidManagerId,
  type FplManagerPicks,
  type FplManagerSummary,
  type FplManagerTransfer,
} from "./fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheMGet,
  cacheSet,
} from "./fpl-cache";
import { prisma } from "./prisma";
import type { FplManagerHistory } from "./profile";
import { allowFplLookup } from "./rate-limit";

/** The `settings.fplId` strings verification can fail with. */
export type FplManagerCopy = {
  invalidId: string;
  rateLimited: string;
  notFound: string;
  unavailable: string;
};

export type FplManagerResult =
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; error: string };

/**
 * The single verification path, shared by the settings field and the signup
 * form. Deliberately one function rather than two call sites of similar logic:
 * duplicated checks drift, and one of them eventually stops checking.
 *
 * Lives here rather than in the "use server" module so it can be exercised
 * directly - session resolution and persistence stay in the thin action layer.
 * The caller always passes a userId taken from the session, never from a
 * client, and the copy to fail with, so this module stays locale-free.
 */
export async function verifyManager(
  userId: string,
  managerId: number,
  copy: FplManagerCopy
): Promise<FplManagerResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, error: copy.invalidId };
  }

  // Cache first (entry:{id} @10m): a hit is served without touching the FPL
  // API, so it must not consume the user's lookup allowance either — that
  // allowance exists to cap OUR calls to the unofficial API.
  const cached = await cacheGet<FplManagerSummary>(CACHE_KEYS.entry(managerId));
  if (cached) return { ok: true, manager: cached.value };

  if (!(await allowFplLookup(userId))) {
    return { ok: false, error: copy.rateLimited };
  }

  const result = await fetchManagerEntry(managerId);
  if (result.ok) {
    // Only successful lookups are cached; not_found and unavailable are
    // answers about right now, not facts to remember.
    await cacheSet(
      CACHE_KEYS.entry(managerId),
      result.manager,
      CACHE_TTL_SECONDS.entry
    );
    return { ok: true, manager: result.manager };
  }

  if (result.reason === "not_found") {
    return { ok: false, error: copy.notFound };
  }
  if (result.reason === "invalid_id") {
    return { ok: false, error: copy.invalidId };
  }
  return { ok: false, error: copy.unavailable };
}

/**
 * Forces a fresh live lookup for an already-linked manager, bypassing the
 * entry cache while still respecting the per-user lookup rate limit.
 */
export async function refreshManager(
  userId: string,
  managerId: number,
  copy: FplManagerCopy
): Promise<FplManagerResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, error: copy.invalidId };
  }

  if (!(await allowFplLookup(userId))) {
    return { ok: false, error: copy.rateLimited };
  }

  const result = await fetchManagerEntry(managerId);
  if (result.ok) {
    await cacheSet(
      CACHE_KEYS.entry(managerId),
      result.manager,
      CACHE_TTL_SECONDS.entry
    );
    return { ok: true, manager: result.manager };
  }

  if (result.reason === "not_found") {
    return { ok: false, error: copy.notFound };
  }
  if (result.reason === "invalid_id") {
    return { ok: false, error: copy.invalidId };
  }
  return { ok: false, error: copy.unavailable };
}

/**
 * Loads the manager's GW-by-GW points, chips, and past seasons from Redis
 * cache or FPL's `/entry/{id}/history/` endpoint. Returns `null` on failure so
 * the profile still renders cleanly.
 */
export async function loadManagerHistory(
  managerId: number | null | undefined,
  forceRefresh = false,
  gameweekId?: number
): Promise<FplManagerHistory | null> {
  if (!isValidManagerId(managerId)) return null;

  const key = CACHE_KEYS.entryHistory(managerId, gameweekId);
  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerHistory>(key);
    if (cached) return cached.value;
  }

  const result = await fetchManagerHistory(managerId);
  if (!result.ok) return null;

  await cacheSet(
    key,
    result.history,
    gameweekId
      ? CACHE_TTL_SECONDS.entryHistory
      : CACHE_TTL_SECONDS.entryHistoryUnscoped
  );
  return result.history;
}

/**
 * Loads a manager's chronological transfer history from Redis cache or FPL's
 * `/entry/{id}/transfers/` endpoint for exact purchase/selling price calculation.
 */
export async function loadManagerTransfers(
  managerId: number | null | undefined,
  forceRefresh = false,
  gameweekId?: number
): Promise<FplManagerTransfer[] | null> {
  if (!isValidManagerId(managerId)) return null;

  const key = CACHE_KEYS.entryTransfers(managerId, gameweekId);
  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerTransfer[]>(key);
    if (cached) return cached.value;
  }

  const result = await fetchManagerTransfers(managerId);
  if (!result.ok) return null;

  await cacheSet(
    key,
    result.transfers,
    gameweekId
      ? CACHE_TTL_SECONDS.entryTransfers
      : CACHE_TTL_SECONDS.entryTransfersUnscoped
  );
  return result.transfers;
}

export type LoadedManagerGwPicks = {
  data: FplManagerPicks;
  sourceGw: number;
  isProjected: boolean;
};

async function readOrFetchSingleGwPicks(
  managerId: number,
  gameweekId: number,
  isFinishedGw: boolean
): Promise<
  | { status: "ok"; data: FplManagerPicks }
  | { status: "not_found" | "unavailable" }
> {
  const key = CACHE_KEYS.entryPicks(managerId, gameweekId);
  const cached = await cacheGet<FplManagerPicks>(key);
  if (cached) {
    return { status: "ok", data: cached.value };
  }

  const fetched = await fetchManagerPicks(managerId, gameweekId);
  if (!fetched.ok) {
    return {
      status: fetched.reason === "not_found" ? "not_found" : "unavailable",
    };
  }

  await cacheSet(
    key,
    fetched.picks,
    isFinishedGw
      ? CACHE_TTL_SECONDS.historicalEntryPicks
      : CACHE_TTL_SECONDS.entryPicks
  );
  return { status: "ok", data: fetched.picks };
}

/**
 * Loads a linked manager's 15-player squad picks for `gameweekId`.
 * When `gameweekId` is an upcoming unlocked gameweek (`404` on FPL), falls back
 * to the current locked gameweek squad (`isProjected: true`).
 */
export async function loadManagerGwPicks(
  managerId: number | null | undefined,
  gameweekId: number,
  options: { knownIsFinished?: boolean } = {}
): Promise<LoadedManagerGwPicks | null> {
  if (!isValidManagerId(managerId) || !Number.isInteger(gameweekId) || gameweekId <= 0) {
    return null;
  }

  let isFinished = options.knownIsFinished;
  if (isFinished === undefined) {
    const targetGwRow = await prisma.gameweek.findUnique({
      where: { id: gameweekId },
      select: { finished: true },
    });
    isFinished = Boolean(targetGwRow?.finished);
  }

  const primary = await readOrFetchSingleGwPicks(
    managerId,
    gameweekId,
    isFinished
  );
  if (primary.status === "ok" && primary.data.entryHistory !== undefined) {
    return { data: primary.data, sourceGw: gameweekId, isProjected: false };
  }
  if (primary.status === "ok") {
    const refreshed = await fetchManagerPicks(managerId, gameweekId);
    if (refreshed.ok) {
      await cacheSet(
        CACHE_KEYS.entryPicks(managerId, gameweekId),
        refreshed.picks,
        isFinished
          ? CACHE_TTL_SECONDS.historicalEntryPicks
          : CACHE_TTL_SECONDS.entryPicks
      );
      return { data: refreshed.picks, sourceGw: gameweekId, isProjected: false };
    }
    return { data: primary.data, sourceGw: gameweekId, isProjected: false };
  }

  if (primary.status === "not_found") {
    const currentGw = await prisma.gameweek.findFirst({
      where: { isCurrent: true },
      select: { id: true, finished: true },
    });
    if (currentGw && currentGw.id < gameweekId) {
      const fallback = await readOrFetchSingleGwPicks(
        managerId,
        currentGw.id,
        currentGw.finished
      );
      if (fallback.status === "ok") {
        return {
          data: fallback.data,
          sourceGw: currentGw.id,
          isProjected: true,
        };
      }
    }
  }

  return null;
}

/**
 * Loads a manager's entry, history, transfers, and GW picks using ONE single
 * Upstash Redis `MGET` round-trip (falling back to parallel FPL API calls ONLY
 * for cache misses, and bypassing Redis reads on `forceRefresh`).
 */
export async function loadManagerLiveBundleBatch(params: {
  managerId: number;
  gameweekId: number;
  isFinishedGw: boolean;
  forceRefresh?: boolean;
}): Promise<{
  entry: FplManagerSummary | null;
  entryFetchedAt: string | null;
  history: FplManagerHistory | null;
  transfers: FplManagerTransfer[] | null;
  picks: LoadedManagerGwPicks | null;
}> {
  const { managerId, gameweekId, isFinishedGw, forceRefresh = false } = params;
  if (!isValidManagerId(managerId) || !Number.isInteger(gameweekId) || gameweekId <= 0) {
    return {
      entry: null,
      entryFetchedAt: null,
      history: null,
      transfers: null,
      picks: null,
    };
  }

  let entry: FplManagerSummary | null = null;
  let entryFetchedAt: string | null = null;
  let history: FplManagerHistory | null = null;
  let transfers: FplManagerTransfer[] | null = null;
  let picks: LoadedManagerGwPicks | null = null;

  if (!forceRefresh) {
    const [cachedEntry, cachedHistory, cachedTransfers, cachedPicks] =
      await cacheMGet<unknown>([
        CACHE_KEYS.entry(managerId),
        CACHE_KEYS.entryHistory(managerId, gameweekId),
        CACHE_KEYS.entryTransfers(managerId, gameweekId),
        CACHE_KEYS.entryPicks(managerId, gameweekId),
      ]);

    const rawEntry = cachedEntry?.value as FplManagerSummary | undefined;
    if (rawEntry && Array.isArray(rawEntry.classicLeagues)) {
      entry = rawEntry;
      entryFetchedAt = cachedEntry?.fetchedAt ?? null;
    }
    if (cachedHistory?.value) {
      history = cachedHistory.value as FplManagerHistory;
    }
    if (Array.isArray(cachedTransfers?.value)) {
      transfers = cachedTransfers.value as FplManagerTransfer[];
    }
    const rawPicks = cachedPicks?.value as FplManagerPicks | undefined;
    if (rawPicks && rawPicks.entryHistory !== undefined) {
      picks = { data: rawPicks, sourceGw: gameweekId, isProjected: false };
    }
  }

  const fetchedFreshEntry = entry === null;
  const [entryRes, historyRes, transfersRes, picksRes] = await Promise.all([
    entry ? Promise.resolve(entry) : loadManagerEntryWithLeagues(managerId, true),
    history
      ? Promise.resolve(history)
      : loadManagerHistory(managerId, true, gameweekId),
    transfers
      ? Promise.resolve(transfers)
      : loadManagerTransfers(managerId, true, gameweekId),
    picks
      ? Promise.resolve(picks)
      : loadManagerGwPicks(managerId, gameweekId, {
          knownIsFinished: isFinishedGw,
        }),
  ]);

  return {
    entry: entryRes,
    entryFetchedAt: entryRes
      ? fetchedFreshEntry
        ? new Date().toISOString()
        : entryFetchedAt
      : null,
    history: historyRes,
    transfers: transfersRes,
    picks: picksRes,
  };
}

/**
 * Loads a manager's entry summary including their `classicLeagues` list,
 * transparently upgrading older cached entries that predate `classicLeagues`.
 */
export async function loadManagerEntryWithLeagues(
  managerId: number | null | undefined,
  forceRefresh = false
): Promise<FplManagerSummary | null> {
  if (!isValidManagerId(managerId)) return null;

  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerSummary>(
      CACHE_KEYS.entry(managerId)
    );
    if (cached && Array.isArray(cached.value.classicLeagues)) {
      return cached.value;
    }
  }

  const fetched = await fetchManagerEntry(managerId);
  if (!fetched.ok) return null;

  await cacheSet(
    CACHE_KEYS.entry(managerId),
    fetched.manager,
    CACHE_TTL_SECONDS.entry
  );
  return fetched.manager;
}

/**
 * Batch-loads locked GW picks for up to 50+ managers (Mini-League rivals or
 * Cohort strata) using a single Redis `MGET` round-trip first, then bounded
 * parallel fetches only for uncached entries.
 */
export async function loadBatchManagerGwPicks(
  managerIds: readonly number[],
  gameweekId: number,
  isFinishedGw: boolean,
  concurrency = 12,
  options: { skipPerEntryCache?: boolean } = {}
): Promise<Map<number, FplManagerPicks>> {
  const uniqueIds = [
    ...new Set(managerIds.filter((id) => isValidManagerId(id))),
  ];
  const result = new Map<number, FplManagerPicks>();
  if (uniqueIds.length === 0 || !Number.isInteger(gameweekId) || gameweekId <= 0) {
    return result;
  }

  const skipPerEntryCache = Boolean(options.skipPerEntryCache);
  const missingIds: number[] = [];

  if (skipPerEntryCache) {
    missingIds.push(...uniqueIds);
  } else {
    const keys = uniqueIds.map((id) => CACHE_KEYS.entryPicks(id, gameweekId));
    const cachedBatch = await cacheMGet<FplManagerPicks>(keys);

    for (let i = 0; i < uniqueIds.length; i += 1) {
      const managerId = uniqueIds[i]!;
      const hit = cachedBatch[i];
      if (hit && hit.value.entryHistory !== undefined) {
        result.set(managerId, hit.value);
      } else {
        missingIds.push(managerId);
      }
    }
  }

  if (missingIds.length === 0) return result;

  const ttl = isFinishedGw
    ? CACHE_TTL_SECONDS.historicalEntryPicks
    : CACHE_TTL_SECONDS.entryPicks;

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), missingIds.length);
  const cacheWrites: Array<{ id: number; picks: FplManagerPicks }> = [];

  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < missingIds.length) {
      const idx = cursor;
      cursor += 1;
      const managerId = missingIds[idx];
      if (managerId === undefined) break;

      const fetched = await fetchManagerPicks(managerId, gameweekId);
      if (fetched.ok) {
        result.set(managerId, fetched.picks);
        if (!skipPerEntryCache) {
          cacheWrites.push({ id: managerId, picks: fetched.picks });
        }
      }
    }
  });

  await Promise.all(workers);
  if (!skipPerEntryCache && cacheWrites.length > 0) {
    // Write in bounded chunks so mini-league refreshes never burst Upstash HTTP sockets
    for (let i = 0; i < cacheWrites.length; i += 16) {
      const chunk = cacheWrites.slice(i, i + 16);
      await Promise.allSettled(
        chunk.map((item) =>
          cacheSet(CACHE_KEYS.entryPicks(item.id, gameweekId), item.picks, ttl)
        )
      );
    }
  }

  return result;
}
