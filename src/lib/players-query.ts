import { localePath, type Locale } from "../i18n/config";
import {
  availabilityKind,
  isDifferentialBadge,
  DIFFERENTIAL_MAX_NEXT3_AVERAGE,
  DIFFERENTIAL_EASY_FDR,
} from "./player-badges";
import type { PlayerBoardItem } from "./player-types";

/**
 * The URL is the list's state: preset, search, sort, direction, page and the
 * open player. Everything here is pure so the check script can prove the
 * boundaries without a browser.
 */

export const PLAYER_PAGE_SIZE = 50;
export const MAX_SEARCH_LENGTH = 80;

export const PLAYERS_PRESETS = [
  "all",
  "top-scorers",
  "best-fixtures",
  "differentials",
  "injured",
] as const;

export type PlayersPreset = (typeof PLAYERS_PRESETS)[number];

export const PLAYER_SORT_KEYS = [
  "name",
  "team",
  "position",
  "price",
  "points",
  "form",
  "ownership",
  "fixtures",
] as const;

export type PlayerSortKey = (typeof PLAYER_SORT_KEYS)[number];

export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDir = (typeof SORT_DIRECTIONS)[number];

export const PLAYERS_VIEWS = ["cards", "table"] as const;
export type PlayersView = (typeof PLAYERS_VIEWS)[number];
export const DEFAULT_PLAYERS_VIEW: PlayersView = "cards";

export type PlayersQuery = {
  preset: PlayersPreset;
  sort: PlayerSortKey;
  dir: SortDir;
  page: number;
  q: string;
  player: number | null;
  position: number | null;
  team: number | null;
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
  const rawView = first(searchParams.view);
  const view: PlayersView =
    rawView === "table" || rawView === "cards"
      ? rawView
      : DEFAULT_PLAYERS_VIEW;

  return { preset, sort, dir, page, q, player, position, team, view };
}

/**
 * Builds a canonical list URL. Defaults are omitted, so the common case is
 * `/en/players` rather than a long, fragile parameter string.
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

/**
 * Search is a global view: submitting it returns to All, keeps the current
 * sort and closes the dossier. The preset links do the reverse with
 * `presetQuery` so the two modes never fight over the same result set.
 */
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
    preset === "best-fixtures" ? "fixtures" : "points";

  return {
    ...query,
    preset,
    sort,
    dir: defaultDirection(sort),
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
    page: 1,
    player: null,
  };
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function localizedName(row: PlayerBoardItem, locale: Locale): string {
  return locale === "ar" ? (row.webNameAr ?? row.webName) : row.webName;
}

function localizedTeamName(row: PlayerBoardItem, locale: Locale): string {
  return locale === "ar" ? (row.team.nameAr ?? row.team.name) : row.team.name;
}

/**
 * The actionable differential: the badge plus a favourable next three.
 * At least one of the next three fixtures must be genuinely easy (FDR <= 2),
 * so three neutral FDR-3 fixtures do not masquerade as a good run.
 */
function matchesDifferentialPreset(row: PlayerBoardItem): boolean {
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

function matchesPreset(row: PlayerBoardItem, preset: PlayersPreset): boolean {
  switch (preset) {
    case "top-scorers":
      return row.totalPoints > 0;
    case "differentials":
      return matchesDifferentialPreset(row);
    case "injured":
      return availabilityKind(row.status) !== null;
    case "best-fixtures":
    case "all":
      return true;
  }
}

function matchesSearch(
  row: PlayerBoardItem,
  search: string
): boolean {
  if (!search) return true;

  const haystack = [
    row.webName,
    row.webNameAr,
    row.team.name,
    row.team.nameAr,
    row.team.shortName,
    row.team.shortNameAr,
  ]
    .filter((value): value is string => typeof value === "string")
    .map(normalize)
    .join(" ");

  return haystack.includes(search);
}

/**
 * Nulls always sort last, in both directions. A player with no form or no
 * fixture is not "the worst"; they simply have no value to compare yet.
 */
function compareNullable(
  a: number | null,
  b: number | null,
  direction: number
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * direction;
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
    case "form":
      return compareNullable(a.form, b.form, direction);
    case "ownership":
      return compareNullable(
        a.selectedByPercent,
        b.selectedByPercent,
        direction
      );
    case "fixtures":
      return compareNullable(a.next3Average, b.next3Average, direction);
  }
}

export function selectPlayerBoard(
  rows: PlayerBoardItem[],
  query: PlayersQuery,
  locale: Locale
): PlayerBoardSelection {
  const search = normalize(query.q);

  const filtered = rows.filter(
    (row) =>
      matchesPreset(row, query.preset) &&
      (query.position === null || row.position.id === query.position) &&
      (query.team === null || row.team.id === query.team) &&
      matchesSearch(row, search)
  );

  const collator = new Intl.Collator(locale, { sensitivity: "base" });
  const direction = query.dir === "asc" ? 1 : -1;

  const sorted = [...filtered].sort((a, b) => {
    const result = compareRows(a, b, query.sort, direction, collator, locale);
    if (result !== 0) return result;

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
