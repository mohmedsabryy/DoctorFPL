/**
 * PHASE 1 SEAM — deliberately minimal.
 *
 * This is the only place in the app that talks to the unofficial FPL API, and it
 * exists early so the Manager ID flow in settings can verify that an ID is real
 * before saving it. It has NO cache, NO database writes and NO job queue, on
 * purpose: Phase 1 (the FPL Data Pipeline) replaces the internals of this module
 * with the cached, persisted, rate-aware implementation and nothing that calls
 * it has to change.
 *
 * The FPL API is never called from the browser — every caller runs server-side.
 */

const FPL_API_BASE = "https://fantasy.premierleague.com/api";
const REQUEST_TIMEOUT_MS = 8000;

export const FPL_MANAGER_ID_MIN = 1;
export const FPL_MANAGER_ID_MAX = 100_000_000;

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

export function isValidManagerId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= FPL_MANAGER_ID_MIN &&
    value <= FPL_MANAGER_ID_MAX
  );
}

export async function fetchManagerEntry(
  managerId: number
): Promise<FplLookupResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${FPL_API_BASE}/entry/${managerId}/`, {
      signal: controller.signal,
      cache: "no-store",
      headers: { accept: "application/json" },
    });

    if (response.status === 404) return { ok: false, reason: "not_found" };
    if (!response.ok) return { ok: false, reason: "unavailable" };

    const payload = (await response.json()) as Record<string, unknown>;
    return { ok: true, manager: summarise(payload) };
  } catch {
    // Timeout, DNS failure, TLS problem, malformed JSON - all indistinguishable
    // to the user, and none of them mean "this ID does not exist".
    return { ok: false, reason: "unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}
