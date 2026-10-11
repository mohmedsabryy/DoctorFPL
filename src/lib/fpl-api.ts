/**
 * The FPL API client — the only place in the app that talks to the unofficial
 * FPL API.
 *
 * Transport only, on purpose: it fetches, types and reports failures. Caching
 * (src/lib/fpl-cache.ts), persistence (RawFplSnapshot) and scheduling
 * (src/server/sync/*) are composed by callers, so cache and staleness policy
 * have exactly one home each. Every caller runs server-side — the API is never
 * called from the browser, and bulk reads never fetch from a request path.
 *
 * Deliberately uncached, with an 8s AbortController timeout and typed errors:
 * a timeout, DNS failure, TLS problem or malformed JSON are indistinguishable
 * to callers and all mean "unavailable" — never "does not exist".
 */

import type {
  FplBootstrap,
  FplElementSummary,
  FplEventLive,
  FplFixtures,
} from "./fpl-types";

const FPL_API_BASE = "https://fantasy.premierleague.com/api";
const REQUEST_TIMEOUT_MS = 8000;

/**
 * FPL's edge instant-rejects the dynamic /event/{gw}/live/ path (~30ms, no
 * origin round trip) when a request carries a non-browser User-Agent
 * (observed from Vercel's egress 2026-10-11; CDN-served endpoints are
 * unaffected). This is the only place the app ever sets a User-Agent.
 */
const FPL_USER_AGENT =
  // i18n-exempt: HTTP request header, never rendered.
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const FPL_MANAGER_ID_MIN = 1;
export const FPL_MANAGER_ID_MAX = 100_000_000;

export type FplFetchReason = "invalid_id" | "not_found" | "unavailable";

export type FplFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: FplFetchReason };

export type FplManagerSummary = {
  id: number;
  /** Empty when the API sent none — the UI supplies localised fallback wording. */
  managerName: string;
  /** Empty when the API sent none, same reason. */
  teamName: string;
  countryName: string | null;
  /** ISO 3166-1 alpha-2 for flagcdn, lowercased, or null when unusable. */
  countryIso: string | null;
  /** null when the entry has not played a gameweek yet (FPL returns 0). */
  overallRank: number | null;
  overallPoints: number | null;
};

export type FplLookupResult =
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" };

/**
 * FPL reports the home nations separately, but flagcdn serves them as GB
 * subdivisions rather than two-letter countries.
 */
const ISO_ALIASES: Record<string, string> = {
  en: "gb-eng",
  sc: "gb-sct",
  wl: "gb-wls",
  ni: "gb-nir",
  uk: "gb",
};

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normaliseIso(value: unknown): string | null {
  const raw = asText(value).toLowerCase();
  if (!raw) return null;

  const iso = ISO_ALIASES[raw] ?? raw;
  return /^[a-z]{2}(-[a-z]{3})?$/.test(iso) ? iso : null;
}

function summarise(data: Record<string, unknown>): FplManagerSummary {
  const managerName =
    `${asText(data.player_first_name)} ${asText(data.player_last_name)}`.trim() ||
    asText(data.player_name);

  const rank =
    typeof data.summary_overall_rank === "number"
      ? data.summary_overall_rank
      : null;

  return {
    id: typeof data.id === "number" ? data.id : 0,
    managerName,
    teamName: asText(data.name),
    countryName: asText(data.player_region_name) || null,
    countryIso: normaliseIso(data.player_region_iso_code_short),
    // A brand-new entry has no rank yet and FPL reports 0.
    overallRank: rank && rank > 0 ? rank : null,
    overallPoints:
      typeof data.summary_overall_points === "number"
        ? data.summary_overall_points
        : null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Shape guards for the endpoints the mirror and Redis depend on. A CDN
 * interstitial or a changed payload should surface as "unavailable" here
 * rather than as a crash deep inside a sync job.
 */
function isBootstrap(value: unknown): value is FplBootstrap {
  return (
    isRecord(value) &&
    Array.isArray(value.elements) &&
    Array.isArray(value.teams) &&
    Array.isArray(value.events)
  );
}

function isFixtureList(value: unknown): value is FplFixtures {
  return Array.isArray(value);
}

function isEventLive(value: unknown): value is FplEventLive {
  return isRecord(value) && Array.isArray(value.elements);
}

function isElementSummary(value: unknown): value is FplElementSummary {
  return (
    isRecord(value) &&
    Array.isArray(value.history) &&
    Array.isArray(value.history_past)
  );
}

export function isValidManagerId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= FPL_MANAGER_ID_MIN &&
    value <= FPL_MANAGER_ID_MAX
  );
}

function isPositiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

async function fplGet<T>(path: string): Promise<FplFetchResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${FPL_API_BASE}${path}`, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        accept: "application/json",
        "user-agent": FPL_USER_AGENT,
      },
    });

    if (response.status === 404) return { ok: false, reason: "not_found" };
    if (!response.ok) return { ok: false, reason: "unavailable" };

    const payload = (await response.json()) as T;
    return { ok: true, data: payload };
  } catch {
    // Timeout, DNS failure, TLS problem, malformed JSON - all indistinguishable
    // to callers, and none of them mean "this resource does not exist".
    return { ok: false, reason: "unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchBootstrap(): Promise<FplFetchResult<FplBootstrap>> {
  const result = await fplGet<FplBootstrap>("/bootstrap-static/");
  if (!result.ok) return result;
  if (!isBootstrap(result.data)) return { ok: false, reason: "unavailable" };
  return result;
}

export async function fetchFixtures(): Promise<FplFetchResult<FplFixtures>> {
  const result = await fplGet<FplFixtures>("/fixtures/");
  if (!result.ok) return result;
  if (!isFixtureList(result.data)) return { ok: false, reason: "unavailable" };
  return result;
}

export async function fetchEventLive(
  gameweekId: number
): Promise<FplFetchResult<FplEventLive>> {
  if (!isPositiveId(gameweekId)) return { ok: false, reason: "invalid_id" };

  const result = await fplGet<FplEventLive>(`/event/${gameweekId}/live/`);
  if (!result.ok) return result;
  if (!isEventLive(result.data)) return { ok: false, reason: "unavailable" };
  return result;
}

export async function fetchElementSummary(
  playerId: number
): Promise<FplFetchResult<FplElementSummary>> {
  if (!isPositiveId(playerId)) return { ok: false, reason: "invalid_id" };

  const result = await fplGet<FplElementSummary>(`/element-summary/${playerId}/`);
  if (!result.ok) return result;
  if (!isElementSummary(result.data)) return { ok: false, reason: "unavailable" };
  return result;
}

export async function fetchManagerEntry(
  managerId: number
): Promise<FplLookupResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const result = await fplGet<Record<string, unknown>>(`/entry/${managerId}/`);
  if (!result.ok) return result;

  return { ok: true, manager: summarise(result.data) };
}
