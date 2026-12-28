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
  FplDreamTeamPayload,
  FplElementSummary,
  FplEventLive,
  FplFixtures,
} from "./fpl-types";
import type {
  FplChipCode,
  FplChipUsage,
  FplManagerGwPoint,
  FplManagerHistory,
  FplPastSeason,
} from "./profile";

const FPL_API_BASE = "https://fantasy.premierleague.com/api";
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CONCURRENT_FPL_REQUESTS = 24;
const MAX_FPL_QUEUE_WAIT_MS = 4500;

let activeFplRequests = 0;
const fplWaitQueue: Array<() => void> = [];

async function acquireFplSlot(): Promise<boolean> {
  if (activeFplRequests < MAX_CONCURRENT_FPL_REQUESTS) {
    activeFplRequests += 1;
    return true;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onGrant = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeFplRequests += 1;
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const idx = fplWaitQueue.indexOf(onGrant);
      if (idx !== -1) fplWaitQueue.splice(idx, 1);
      resolve(false);
    }, MAX_FPL_QUEUE_WAIT_MS);

    fplWaitQueue.push(onGrant);
  });
}

function releaseFplSlot(): void {
  activeFplRequests = Math.max(0, activeFplRequests - 1);
  const next = fplWaitQueue.shift();
  if (next) next();
}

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

export type FplManagerClassicLeague = {
  id: number;
  name: string;
  shortName: string | null;
  leagueType: string;
  rankCount: number | null;
  entryRank: number | null;
  entryLastRank: number | null;
};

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
  eventPoints?: number | null;
  eventRank?: number | null;
  currentEvent?: number | null;
  favouriteTeamId?: number | null;
  /** Squad value at last deadline in tenths of a million. */
  teamValue?: number | null;
  /** Bank balance at last deadline in tenths of a million. */
  bank?: number | null;
  totalTransfers?: number | null;
  classicLeagues?: FplManagerClassicLeague[];
};

export type FplLookupResult =
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" };

export type FplHistoryLookupResult =
  | { ok: true; history: FplManagerHistory }
  | { ok: false; reason: FplFetchReason };

export type FplSquadPick = {
  element: number;
  position: number;
  multiplier: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
};

export type FplAutoSub = {
  elementIn: number;
  elementOut: number;
};

export type FplPicksEntryHistory = {
  event: number;
  points: number;
  totalPoints: number;
  rank: number | null;
  overallRank: number | null;
  bank: number;
  value: number;
  eventTransfers: number;
  eventTransfersCost: number;
  pointsOnBench: number;
};

export type FplManagerPicks = {
  activeChip: FplChipCode | null;
  picks: FplSquadPick[];
  entryHistory?: FplPicksEntryHistory | null;
  automaticSubs?: FplAutoSub[];
};

export type FplClassicLeagueStandingRow = {
  entry: number;
  entryName: string;
  playerName: string;
  rank: number;
  lastRank: number;
  rankSort: number;
  eventTotal: number;
  total: number;
};

export type FplClassicLeagueStandings = {
  league: {
    id: number;
    name: string;
    startEvent: number;
    leagueType: string;
  };
  page: number;
  hasNext: boolean;
  results: FplClassicLeagueStandingRow[];
};

export type FplClassicLeagueLookupResult =
  | { ok: true; standings: FplClassicLeagueStandings }
  | { ok: false; reason: FplFetchReason };

export type FplPicksLookupResult =
  | { ok: true; picks: FplManagerPicks }
  | { ok: false; reason: FplFetchReason };

export type FplManagerTransfer = {
  elementIn: number;
  elementInCost: number;
  elementOut: number;
  elementOutCost: number;
  event: number;
  time: string;
};

export type FplTransfersLookupResult =
  | { ok: true; transfers: FplManagerTransfer[] }
  | { ok: false; reason: FplFetchReason };

const CANONICAL_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

function isChipCode(value: unknown): value is FplChipCode {
  return (
    value === "wildcard" ||
    value === "freehit" ||
    value === "bboost" ||
    value === "3xc"
  );
}

function asPercent(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    return rounded >= 1 && rounded <= 100 ? rounded : null;
  }
  if (typeof value === "string") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      const rounded = Math.round(parsed);
      return rounded >= 1 && rounded <= 100 ? rounded : null;
    }
  }
  return null;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asPositiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
}

function summariseHistory(data: Record<string, unknown>): FplManagerHistory {
  const chipEvents = new Map<FplChipCode, number[]>();
  for (const code of CANONICAL_CHIPS) {
    chipEvents.set(code, []);
  }
  const chipByEvent = new Map<number, FplChipCode>();

  if (Array.isArray(data.chips)) {
    for (const rawChip of data.chips) {
      if (!isRecord(rawChip)) continue;
      const code = rawChip.name;
      const event = asPositiveInt(rawChip.event);
      if (!isChipCode(code) || event === null) continue;
      chipByEvent.set(event, code);
      const list = chipEvents.get(code);
      if (list && !list.includes(event)) list.push(event);
    }
  }

  const chips: FplChipUsage[] = CANONICAL_CHIPS.map((code) => ({
    code,
    events: [...(chipEvents.get(code) ?? [])].sort((a, b) => a - b),
  }));

  const current: FplManagerGwPoint[] = [];
  if (Array.isArray(data.current)) {
    for (const rawRow of data.current) {
      if (!isRecord(rawRow)) continue;
      const event = asPositiveInt(rawRow.event);
      if (event === null) continue;
      current.push({
        event,
        points: asNumber(rawRow.points, 0),
        totalPoints: asNumber(rawRow.total_points, 0),
        rank: asPositiveInt(rawRow.rank),
        overallRank: asPositiveInt(rawRow.overall_rank),
        overallRankPercent: asPercent(rawRow.overall_rank_percentage),
        bank: asNumber(rawRow.bank, 0),
        value: asNumber(rawRow.value, 0),
        transfers: asNumber(rawRow.event_transfers, 0),
        transfersCost: asNumber(rawRow.event_transfers_cost, 0),
        pointsOnBench: asNumber(rawRow.points_on_bench, 0),
        chipUsed: chipByEvent.get(event) ?? null,
      });
    }
    current.sort((a, b) => a.event - b.event);
  }

  const past: FplPastSeason[] = [];
  if (Array.isArray(data.past)) {
    for (const rawPast of data.past) {
      if (!isRecord(rawPast)) continue;
      const seasonName = asText(rawPast.season_name);
      const rank = asPositiveInt(rawPast.rank);
      if (!seasonName || rank === null) continue;
      past.push({
        seasonName,
        totalPoints: asNumber(rawPast.total_points, 0),
        rank,
        rankPercent: asPercent(rawPast.rank_percentage),
      });
    }
  }

  return { current, chips, past };
}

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

function parseClassicLeagues(rawLeagues: unknown): FplManagerClassicLeague[] {
  if (!isRecord(rawLeagues) || !Array.isArray(rawLeagues.classic)) return [];
  const parsed: FplManagerClassicLeague[] = [];
  for (const raw of rawLeagues.classic) {
    if (!isRecord(raw)) continue;
    const id = asPositiveInt(raw.id);
    const name = asText(raw.name);
    if (id === null || !name) continue;
    parsed.push({
      id,
      name,
      shortName: asText(raw.short_name) || null,
      leagueType: asText(raw.league_type) || "s",
      rankCount: asPositiveInt(raw.rank_count),
      entryRank: asPositiveInt(raw.entry_rank),
      entryLastRank: asPositiveInt(raw.entry_last_rank),
    });
  }
  return parsed;
}

function summarise(data: Record<string, unknown>): FplManagerSummary {
  const managerName =
    `${asText(data.player_first_name)} ${asText(data.player_last_name)}`.trim() ||
    asText(data.player_name);

  const rank =
    typeof data.summary_overall_rank === "number"
      ? data.summary_overall_rank
      : null;
  const eventRank =
    typeof data.summary_event_rank === "number"
      ? data.summary_event_rank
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
    eventPoints:
      typeof data.summary_event_points === "number"
        ? data.summary_event_points
        : null,
    eventRank: eventRank && eventRank > 0 ? eventRank : null,
    currentEvent:
      typeof data.current_event === "number" && data.current_event > 0
        ? data.current_event
        : null,
    favouriteTeamId:
      typeof data.favourite_team === "number" &&
      Number.isInteger(data.favourite_team) &&
      data.favourite_team > 0
        ? data.favourite_team
        : null,
    teamValue:
      typeof data.last_deadline_value === "number" && data.last_deadline_value > 0
        ? data.last_deadline_value
        : null,
    bank:
      typeof data.last_deadline_bank === "number" && data.last_deadline_bank >= 0
        ? data.last_deadline_bank
        : null,
    totalTransfers:
      typeof data.last_deadline_total_transfers === "number" &&
      data.last_deadline_total_transfers >= 0
        ? data.last_deadline_total_transfers
        : null,
    classicLeagues: parseClassicLeagues(data.leagues),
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

function isDreamTeamPayload(value: unknown): value is FplDreamTeamPayload {
  return isRecord(value) && Array.isArray(value.team);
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
  const acquired = await acquireFplSlot();
  if (!acquired) return { ok: false, reason: "unavailable" };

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
    releaseFplSlot();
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

/**
 * Fetches the official FPL Dream Team (Team of the Week):
 * - Pass `gameweekId` (`1..38`) for a specific Gameweek's Team of the Week (`/dream-team/{gw}/`).
 * - Omit `gameweekId` for the Season Overall Dream Team (`/dream-team/`).
 */
export async function fetchDreamTeam(
  gameweekId?: number | null
): Promise<FplFetchResult<FplDreamTeamPayload>> {
  if (gameweekId !== undefined && gameweekId !== null) {
    if (!isPositiveId(gameweekId)) return { ok: false, reason: "invalid_id" };
  }

  const path =
    gameweekId !== undefined && gameweekId !== null
      ? `/dream-team/${gameweekId}/`
      : "/dream-team/";

  const result = await fplGet<FplDreamTeamPayload>(path);
  if (!result.ok) return result;
  if (!isDreamTeamPayload(result.data)) {
    return { ok: false, reason: "unavailable" };
  }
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

export async function fetchManagerHistory(
  managerId: number
): Promise<FplHistoryLookupResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const result = await fplGet<Record<string, unknown>>(
    `/entry/${managerId}/history/`
  );
  if (!result.ok) return result;
  if (!isRecord(result.data) || !Array.isArray(result.data.current)) {
    return { ok: false, reason: "unavailable" };
  }

  return { ok: true, history: summariseHistory(result.data) };
}

export async function fetchManagerPicks(
  managerId: number,
  gameweekId: number
): Promise<FplPicksLookupResult> {
  if (!isValidManagerId(managerId) || !isPositiveId(gameweekId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const result = await fplGet<Record<string, unknown>>(
    `/entry/${managerId}/event/${gameweekId}/picks/`
  );
  if (!result.ok) return result;
  if (!isRecord(result.data) || !Array.isArray(result.data.picks)) {
    return { ok: false, reason: "unavailable" };
  }

  const rawChip = result.data.active_chip;
  const activeChip = isChipCode(rawChip) ? rawChip : null;
  const picks: FplSquadPick[] = [];

  for (const item of result.data.picks) {
    if (!isRecord(item)) continue;
    const element = asPositiveInt(item.element);
    const position = asPositiveInt(item.position);
    if (element === null || position === null) continue;
    picks.push({
      element,
      position,
      multiplier: asNumber(item.multiplier, position <= 11 ? 1 : 0),
      isCaptain: Boolean(item.is_captain),
      isViceCaptain: Boolean(item.is_vice_captain),
    });
  }

  picks.sort((a, b) => a.position - b.position);

  let entryHistory: FplPicksEntryHistory | null = null;
  if (isRecord(result.data.entry_history)) {
    const eh = result.data.entry_history;
    const event = asPositiveInt(eh.event) ?? gameweekId;
    entryHistory = {
      event,
      points: asNumber(eh.points, 0),
      totalPoints: asNumber(eh.total_points, 0),
      rank: asPositiveInt(eh.rank),
      overallRank: asPositiveInt(eh.overall_rank),
      bank: asNumber(eh.bank, 0),
      value: asNumber(eh.value, 0),
      eventTransfers: asNumber(eh.event_transfers, 0),
      eventTransfersCost: asNumber(eh.event_transfers_cost, 0),
      pointsOnBench: asNumber(eh.points_on_bench, 0),
    };
  }

  const automaticSubs: FplAutoSub[] = [];
  if (Array.isArray(result.data.automatic_subs)) {
    for (const rawSub of result.data.automatic_subs) {
      if (!isRecord(rawSub)) continue;
      const elementIn = asPositiveInt(rawSub.element_in);
      const elementOut = asPositiveInt(rawSub.element_out);
      if (elementIn !== null && elementOut !== null) {
        automaticSubs.push({ elementIn, elementOut });
      }
    }
  }

  return {
    ok: true,
    picks: { activeChip, picks, entryHistory, automaticSubs },
  };
}

export async function fetchClassicLeagueStandings(
  leagueId: number,
  pageStandings = 1
): Promise<FplClassicLeagueLookupResult> {
  if (!isPositiveId(leagueId) || !isPositiveId(pageStandings)) {
    return { ok: false, reason: "invalid_id" };
  }

  const result = await fplGet<Record<string, unknown>>(
    `/leagues-classic/${leagueId}/standings/?page_standings=${pageStandings}`
  );
  if (!result.ok) return result;

  if (
    !isRecord(result.data) ||
    !isRecord(result.data.league) ||
    !isRecord(result.data.standings) ||
    !Array.isArray(result.data.standings.results)
  ) {
    return { ok: false, reason: "unavailable" };
  }

  const leagueObj = result.data.league;
  const standingsObj = result.data.standings;
  const rawResults = Array.isArray(standingsObj.results)
    ? standingsObj.results
    : [];
  const parsedId = asPositiveInt(leagueObj.id) ?? leagueId;
  const leagueName = asText(leagueObj.name);
  const startEvent = asPositiveInt(leagueObj.start_event) ?? 1;
  const leagueType = asText(leagueObj.league_type) || "x";

  const results: FplClassicLeagueStandingRow[] = [];
  for (const item of rawResults) {
    if (!isRecord(item)) continue;
    const entry = asPositiveInt(item.entry);
    if (entry === null) continue;
    results.push({
      entry,
      entryName: asText(item.entry_name),
      playerName: asText(item.player_name),
      rank: asPositiveInt(item.rank) ?? 0,
      lastRank: asPositiveInt(item.last_rank) ?? 0,
      rankSort: asPositiveInt(item.rank_sort) ?? 0,
      eventTotal: asNumber(item.event_total, 0),
      total: asNumber(item.total, 0),
    });
  }

  return {
    ok: true,
    standings: {
      league: {
        id: parsedId,
        name: leagueName,
        startEvent,
        leagueType,
      },
      page: asPositiveInt(standingsObj.page) ?? pageStandings,
      hasNext: Boolean(standingsObj.has_next),
      results,
    },
  };
}

export async function fetchManagerTransfers(
  managerId: number
): Promise<FplTransfersLookupResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const result = await fplGet<unknown>(`/entry/${managerId}/transfers/`);
  if (!result.ok) return result;
  if (!Array.isArray(result.data)) {
    return { ok: false, reason: "unavailable" };
  }

  const transfers: FplManagerTransfer[] = [];
  for (const raw of result.data) {
    if (!isRecord(raw)) continue;
    const elementIn = asPositiveInt(raw.element_in);
    const elementOut = asPositiveInt(raw.element_out);
    const event = asPositiveInt(raw.event);
    const elementInCost = asNumber(raw.element_in_cost, 0);
    const elementOutCost = asNumber(raw.element_out_cost, 0);
    if (
      elementIn === null ||
      elementOut === null ||
      event === null ||
      elementInCost <= 0
    ) {
      continue;
    }
    transfers.push({
      elementIn,
      elementInCost,
      elementOut,
      elementOutCost,
      event,
      time: asText(raw.time),
    });
  }

  transfers.sort((a, b) => {
    if (a.event !== b.event) return a.event - b.event;
    const ta = Date.parse(a.time);
    const tb = Date.parse(b.time);
    if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
    return 0;
  });

  return { ok: true, transfers };
}
