import {
  fetchManagerEntry,
  fetchManagerHistory,
  isValidManagerId,
  type FplManagerSummary,
} from "./fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheGet, cacheSet } from "./fpl-cache";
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
  forceRefresh = false
): Promise<FplManagerHistory | null> {
  if (!isValidManagerId(managerId)) return null;

  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerHistory>(
      CACHE_KEYS.entryHistory(managerId)
    );
    if (cached) return cached.value;
  }

  const result = await fetchManagerHistory(managerId);
  if (!result.ok) return null;

  await cacheSet(
    CACHE_KEYS.entryHistory(managerId),
    result.history,
    CACHE_TTL_SECONDS.entryHistory
  );
  return result.history;
}
