import { localePath, type Locale } from "../i18n/config";
import { ar } from "../i18n/dictionaries/ar";
import { en } from "../i18n/dictionaries/en";
import {
  availabilityKind,
  isDifferentialBadge,
  DIFFERENTIAL_MAX_NEXT3_AVERAGE,
  DIFFERENTIAL_EASY_FDR,
} from "./player-badges";
import { normalizeSearchToken, playerArabicFallback } from "./player-names";
import type { PlayerBoardItem } from "./player-types";

/**
 * Canonical URL & in-memory query engine for the `/players` reference hub.
 *
 * Preserves every pure invariant verified by `npm run players:check` while
 * powering smart FPL presets (My Squad, Differentials, Top Transfers In,
 * Set-Piece Takers, Best Fixtures, Injured), Max Budget filtering, 4 analytical
 * table lenses, and "Sell -> Buy" smart replacement matching.
 */

export const PLAYER_PAGE_SIZE = 50;
export const MAX_SEARCH_LENGTH = 80;

export const PLAYERS_PRESETS = [
  "all",
  "my-squad",
  "differentials",
  "transfers-in",
  "set-pieces",
  "best-fixtures",
  "top-scorers",
  "injured",
] as const;

export type PlayersPreset = (typeof PLAYERS_PRESETS)[number];

export const PLAYER_SORT_KEYS = [
  "name",
  "team",
  "position",
  "price",
  "points",
  "gwPoints",
  "form",
  "ownership",
  "netTransfers",
  "goals",
  "assists",
  "xg",
  "xa",
  "xgi",
  "xgi90",
  "cleanSheets",
  "defcon",
  "defcon90",
  "saves",
  "bonus",
  "value",
  "minutes",
  "starts",
  "fixtures",
] as const;

export type PlayerSortKey = (typeof PLAYER_SORT_KEYS)[number];

export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDir = (typeof SORT_DIRECTIONS)[number];

export const PLAYERS_VIEWS = ["auto", "table", "cards"] as const;
export type PlayersView = (typeof PLAYERS_VIEWS)[number];
export const DEFAULT_PLAYERS_VIEW: PlayersView = "auto";

export const PLAYER_TABLE_LENSES = [
  "summary",
  "attack",
  "defcon",
  "value",
] as const;
export type PlayerTableLens = (typeof PLAYER_TABLE_LENSES)[number];
export const DEFAULT_TABLE_LENS: PlayerTableLens = "summary";

/** Standard FPL price ceilings in tenths (£4.5m -> 45, £15.0m -> 150). */
export const PRICE_BRACKETS_TENTHS = [
  45, 50, 55, 60, 65, 70, 75, 80, 90, 105, 125,
] as const;

export type PlayersQuery = {
  preset: PlayersPreset;
  sort: PlayerSortKey;
  dir: SortDir;
  page: number;
  q: string;
  player: number | null;
  position: number | null;
  team: number | null;
  maxCost: number | null;
  sell: number | null;
  lens: PlayerTableLens;
  view: PlayersView;
};

export type PlayerBoardSelection = {
  rows: PlayerBoardItem[];
  total: number;
  page: number;
  pageCount: number;
};

export type PlayersSearchParams = Record<
  string,
  string | string[] | undefined
>;

export type SelectBoardOptions = {
  squadIds?: ReadonlySet<number>;
  bankTenths?: number;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isPlayersPreset(value: string | undefined): value is PlayersPreset {
  return (
    value !== undefined &&
    (PLAYERS_PRESETS as readonly string[]).includes(value)
  );
}

function isPlayerSortKey(value: string | undefined): value is PlayerSortKey {
  return (
    value !== undefined &&
    (PLAYER_SORT_KEYS as readonly string[]).includes(value)
  );
}

function isSortDir(value: string | undefined): value is SortDir {
  return (
    value !== undefined &&
    (SORT_DIRECTIONS as readonly string[]).includes(value)
  );
}

function isTableLens(value: string | undefined): value is PlayerTableLens {
  return (
    value !== undefined &&
    (PLAYER_TABLE_LENSES as readonly string[]).includes(value)
  );
}

function positiveInteger(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function defaultDirection(sort: PlayerSortKey): SortDir {
  return sort === "name" ||
    sort === "team" ||
    sort === "position" ||
    sort === "fixtures"
    ? "asc"
    : "desc";
}

export function parsePlayersQuery(
  searchParams: PlayersSearchParams
): PlayersQuery {
  const rawPreset = first(searchParams.preset);
  const preset = isPlayersPreset(rawPreset) ? rawPreset : "all";

  const rawSort = first(searchParams.sort);
  const sort = isPlayerSortKey(rawSort) ? rawSort : "points";

  const rawDir = first(searchParams.dir);
  const dir = isSortDir(rawDir) ? rawDir : defaultDirection(sort);

  const rawPage = first(searchParams.page);
  const pageNumber = Number(rawPage);
  const page =
    Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;

  const q = (first(searchParams.q) ?? "")
    .trim()
    .slice(0, MAX_SEARCH_LENGTH);

  const player = positiveInteger(first(searchParams.player));
  const rawPos = positiveInteger(first(searchParams.pos));
  const position =
    rawPos !== null && rawPos >= 1 && rawPos <= 4 ? rawPos : null;
  const team = positiveInteger(first(searchParams.team));
  const rawMax = positiveInteger(first(searchParams.max));
  const maxCost = rawMax !== null && rawMax >= 35 && rawMax <= 200 ? rawMax : null;
  const sell = positiveInteger(first(searchParams.sell));

  const rawLens = first(searchParams.lens);
  const lens = isTableLens(rawLens) ? rawLens : DEFAULT_TABLE_LENS;

  const rawView = first(searchParams.view);
  const view: PlayersView =
    rawView === "table" || rawView === "cards" || rawView === "auto"
      ? rawView
      : DEFAULT_PLAYERS_VIEW;

  return {
    preset,
    sort,
    dir,
    page,
    q,
    player,
    position,
    team,
    maxCost,
    sell,
    lens,
    view,
  };
}

/**
 * Builds a canonical list URL. Defaults are omitted so `/en/players` and
 * `/ar/players` stay crisp when unmodified.
 */
export function playersHref(locale: Locale, query: PlayersQuery): string {
  const params = new URLSearchParams();

  if (query.preset !== "all") params.set("preset", query.preset);
  if (query.sort !== "points") params.set("sort", query.sort);
  if (query.dir !== defaultDirection(query.sort)) {
    params.set("dir", query.dir);
  }
  if (query.page > 1) params.set("page", String(query.page));
  if (query.q) params.set("q", query.q);
  if (query.player !== null) params.set("player", String(query.player));
  if (query.position !== null) params.set("pos", String(query.position));
  if (query.team !== null) params.set("team", String(query.team));
  if (query.maxCost !== null) params.set("max", String(query.maxCost));
  if (query.sell !== null) params.set("sell", String(query.sell));
  if (query.lens !== DEFAULT_TABLE_LENS) params.set("lens", query.lens);
  if (query.view !== DEFAULT_PLAYERS_VIEW) params.set("view", query.view);

  const search = params.toString();
  return `${localePath(locale, "/players")}${search ? `?${search}` : ""}`;
}

export function toggleSort(
  query: PlayersQuery,
  sort: PlayerSortKey
): PlayersQuery {
  const dir: SortDir =
    query.sort === sort
      ? query.dir === "asc"
        ? "desc"
        : "asc"
      : defaultDirection(sort);

  return { ...query, sort, dir, page: 1, player: null };
}

export function withSearch(query: PlayersQuery, value: string): PlayersQuery {
  return {
    ...query,
    q: value.trim().slice(0, MAX_SEARCH_LENGTH),
    preset: "all",
    page: 1,
    player: null,
  };
}

export function presetQuery(
  query: PlayersQuery,
  preset: PlayersPreset
): PlayersQuery {
  const sort: PlayerSortKey =
    preset === "best-fixtures"
      ? "fixtures"
      : preset === "transfers-in"
        ? "netTransfers"
        : "points";

  return {
    ...query,
    preset,
    sort,
    dir: defaultDirection(sort),
    sell: null,
    page: 1,
    q: "",
    player: null,
  };
}

export function withPosition(
  query: PlayersQuery,
  position: number | null
): PlayersQuery {
  return { ...query, position, page: 1, player: null };
}

export function withTeam(
  query: PlayersQuery,
  team: number | null
): PlayersQuery {
  return { ...query, team, page: 1, player: null };
}

export function withMaxCost(
  query: PlayersQuery,
  maxCost: number | null
): PlayersQuery {
  return { ...query, maxCost, page: 1, player: null };
}

export function withLens(
  query: PlayersQuery,
  lens: PlayerTableLens
): PlayersQuery {
  const defaultLensSort: Record<PlayerTableLens, PlayerSortKey> = {
    summary: query.sort,
    attack:
      query.sort === "points" ? "xgi90" : query.sort,
    defcon:
      query.sort === "points" ? "defcon90" : query.sort,
    value:
      query.sort === "points" ? "value" : query.sort,
  };
  const nextSort =
    lens === "summary"
      ? query.sort === "xgi90" ||
        query.sort === "defcon90" ||
        query.sort === "value"
        ? "points"
        : query.sort
      : defaultLensSort[lens];

  return {
    ...query,
    lens,
    sort: nextSort,
    dir:
      nextSort === query.sort ? query.dir : defaultDirection(nextSort),
    page: 1,
    player: null,
  };
}

export function withSellPlayer(
  query: PlayersQuery,
  soldPlayer: Pick<PlayerBoardItem, "id" | "position" | "nowCost"> | null,
  bankTenths = 0
): PlayersQuery {
  if (!soldPlayer) {
    return {
      ...query,
      sell: null,
      maxCost: null,
      position: null,
      sort: "points",
      dir: "desc",
      page: 1,
      player: null,
    };
  }

  return {
    ...query,
    preset: "all",
    q: "",
    sell: soldPlayer.id,
    position: soldPlayer.position.id,
    team: null,
    maxCost: soldPlayer.nowCost + Math.max(0, bankTenths),
    sort: "form",
    dir: "desc",
    page: 1,
    player: null,
  };
}

export function withView(
  query: PlayersQuery,
  view: PlayersView
): PlayersQuery {
  return { ...query, view, player: null };
}

export function clearPlayerFilters(query: PlayersQuery): PlayersQuery {
  return {
    ...query,
    preset: "all",
    q: "",
    position: null,
    team: null,
    maxCost: null,
    sell: null,
    page: 1,
    player: null,
  };
}

function localizedName(row: PlayerBoardItem, locale: Locale): string {
  if (locale === "ar") {
    return playerArabicFallback(row.webName, row.webNameAr) ?? row.webName;
  }
  return row.webName;
}

function localizedTeamName(row: PlayerBoardItem, locale: Locale): string {
  const arClubs = ar.settings.clubs as Record<string, string>;
  const enClubs = en.settings.clubs as Record<string, string>;
  if (locale === "ar") {
    return row.team.nameAr ?? arClubs[row.team.shortName] ?? row.team.name;
  }
  return enClubs[row.team.shortName] ?? row.team.name;
}

export function isSetPieceTaker(row: PlayerBoardItem): boolean {
  return (
    (row.penaltiesOrder !== null &&
      row.penaltiesOrder !== undefined &&
      row.penaltiesOrder <= 2) ||
    row.cornersOrder === 1 ||
    row.freekicksOrder === 1
  );
}

/**
 * Actionable differential: low-owned (<5%) nailed fit starter in form with a
 * favourable upcoming 3-fixture run (average <= 3.0 and at least one <= 2).
 */
export function matchesDifferentialPreset(row: PlayerBoardItem): boolean {
  const badge = isDifferentialBadge({
    minutes: row.minutes,
    teamFinishedFixtures: row.teamFinishedFixtures,
    status: row.status,
    selectedByPercent: row.selectedByPercent,
    form: row.form,
  });

  if (!badge) return false;
  if (
    row.next3Average === null ||
    row.next3Average > DIFFERENTIAL_MAX_NEXT3_AVERAGE
  ) {
    return false;
  }

  return row.nextFixtures
    .slice(0, 3)
    .some(
      (fixture) =>
        fixture.difficulty !== null &&
        fixture.difficulty <= DIFFERENTIAL_EASY_FDR
    );
}

function matchesPreset(
  row: PlayerBoardItem,
  preset: PlayersPreset,
  squadIds?: ReadonlySet<number>
): boolean {
  switch (preset) {
    case "my-squad":
      return squadIds ? squadIds.has(row.id) : false;
    case "top-scorers":
      return row.totalPoints > 0;
    case "differentials":
      return matchesDifferentialPreset(row);
    case "transfers-in":
      return (row.netTransfersEvent ?? 0) > 0;
    case "set-pieces":
      return isSetPieceTaker(row);
    case "injured":
      return availabilityKind(row.status) !== null;
    case "best-fixtures":
    case "all":
      return true;
  }
}

const AR_CLUBS = ar.settings.clubs as Record<string, string>;
const AR_CLUBS_SHORT = ar.settings.clubsShort as Record<string, string>;

function matchesSearch(row: PlayerBoardItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;

  const haystack = [
    row.webName,
    row.firstName,
    row.secondName,
    row.firstName && row.secondName
      ? `${row.firstName} ${row.secondName}`
      : null,
    row.webNameAr,
    playerArabicFallback(row.webName, row.webNameAr),
    row.team.name,
    row.team.nameAr,
    row.team.shortName,
    row.team.shortNameAr,
    AR_CLUBS[row.team.shortName],
    AR_CLUBS_SHORT[row.team.shortName],
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .map(normalizeSearchToken)
    .join(" ");

  return haystack.includes(normalizedQuery);
}

function compareNullable(
  a: number | null | undefined,
  b: number | null | undefined,
  direction: number
): number {
  const av = a === undefined ? null : a;
  const bv = b === undefined ? null : b;
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  return (av - bv) * direction;
}

function compareRows(
  a: PlayerBoardItem,
  b: PlayerBoardItem,
  sort: PlayerSortKey,
  direction: number,
  collator: Intl.Collator,
  locale: Locale
): number {
  switch (sort) {
    case "name":
      return (
        collator.compare(localizedName(a, locale), localizedName(b, locale)) *
        direction
      );
    case "team":
      return (
        collator.compare(
          localizedTeamName(a, locale),
          localizedTeamName(b, locale)
        ) * direction
      );
    case "position":
      return (a.position.id - b.position.id) * direction;
    case "price":
      return (a.nowCost - b.nowCost) * direction;
    case "points":
      return (a.totalPoints - b.totalPoints) * direction;
    case "gwPoints":
      return ((a.eventPoints ?? 0) - (b.eventPoints ?? 0)) * direction;
    case "form":
      return compareNullable(a.form, b.form, direction);
    case "ownership":
      return compareNullable(
        a.selectedByPercent,
        b.selectedByPercent,
        direction
      );
    case "netTransfers":
      return (
        ((a.netTransfersEvent ?? 0) - (b.netTransfersEvent ?? 0)) * direction
      );
    case "goals":
      return ((a.goalsScored ?? 0) - (b.goalsScored ?? 0)) * direction;
    case "assists":
      return ((a.assists ?? 0) - (b.assists ?? 0)) * direction;
    case "xg":
      return compareNullable(a.expectedGoals, b.expectedGoals, direction);
    case "xa":
      return compareNullable(a.expectedAssists, b.expectedAssists, direction);
    case "xgi":
      return compareNullable(
        a.expectedGoalInvolvements,
        b.expectedGoalInvolvements,
        direction
      );
    case "xgi90":
      return compareNullable(a.xgiPer90, b.xgiPer90, direction);
    case "cleanSheets":
      return ((a.cleanSheets ?? 0) - (b.cleanSheets ?? 0)) * direction;
    case "defcon":
      return ((a.defcon ?? 0) - (b.defcon ?? 0)) * direction;
    case "defcon90":
      return compareNullable(a.defconPer90, b.defconPer90, direction);
    case "saves":
      return ((a.saves ?? 0) - (b.saves ?? 0)) * direction;
    case "bonus":
      return ((a.bonus ?? 0) - (b.bonus ?? 0)) * direction;
    case "value":
      return compareNullable(a.valueSeason, b.valueSeason, direction);
    case "minutes":
      return (a.minutes - b.minutes) * direction;
    case "starts":
      return ((a.starts ?? 0) - (b.starts ?? 0)) * direction;
    case "fixtures":
      return compareNullable(a.next3Average, b.next3Average, direction);
  }
}

export function selectPlayerBoard(
  rows: PlayerBoardItem[],
  query: PlayersQuery,
  locale: Locale,
  options?: SelectBoardOptions
): PlayerBoardSelection {
  const search = normalizeSearchToken(query.q);
  const soldPlayer =
    query.sell !== null
      ? (rows.find((row) => row.id === query.sell) ?? null)
      : null;

  const effectivePosition =
    query.position ?? (soldPlayer ? soldPlayer.position.id : null);
  const effectiveMaxCost =
    query.maxCost ??
    (soldPlayer
      ? soldPlayer.nowCost + Math.max(0, options?.bankTenths ?? 0)
      : null);

  const filtered = rows.filter((row) => {
    if (soldPlayer) {
      if (row.id === soldPlayer.id) return false;
      if (row.status !== "a") return false;
      if (options?.squadIds?.has(row.id)) return false;
    }

    return (
      matchesPreset(row, query.preset, options?.squadIds) &&
      (effectivePosition === null || row.position.id === effectivePosition) &&
      (query.team === null || row.team.id === query.team) &&
      (effectiveMaxCost === null || row.nowCost <= effectiveMaxCost) &&
      matchesSearch(row, search)
    );
  });

  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  const direction = query.dir === "asc" ? 1 : -1;

  const sorted = [...filtered].sort((a, b) => {
    const result = compareRows(a, b, query.sort, direction, collator, locale);
    if (result !== 0) return result;

    if (b.totalPoints !== a.totalPoints) {
      return b.totalPoints - a.totalPoints;
    }

    const byName = collator.compare(
      localizedName(a, locale),
      localizedName(b, locale)
    );
    if (byName !== 0) return byName;
    return a.id - b.id;
  });

  const total = sorted.length;
  const pageCount = Math.max(1, Math.ceil(total / PLAYER_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(query.page)), pageCount);
  const start = (page - 1) * PLAYER_PAGE_SIZE;

  return {
    rows: sorted.slice(start, start + PLAYER_PAGE_SIZE),
    total,
    page,
    pageCount,
  };
}
