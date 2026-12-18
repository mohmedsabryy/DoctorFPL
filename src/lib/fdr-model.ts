import { localePath, type Locale } from "@/i18n/config";
import type { FixtureDifficulty } from "@/components/fdr/palette";

/**
 * DoctorFPL Fixture Difficulty Matrix Engine (`Overall` · `For Attack` · `For Defence`).
 *
 * Pure, deterministic scheduling & difficulty calibration engine:
 * 1. Auto-resolves the upcoming open transfer Gameweek (`deadlineTime > now`).
 * 2. Supports preset horizons (`3`, `5`, `8`, `10`, `all`) plus `custom` (`from`..`to`).
 * 3. Calibrates venue-specific club Attack & Defence profiles from official FPL
 *    strength priors blended with Hierarchical Empirical Bayes 2026/27 goals.
 * 4. Evaluates Blank GWs (penalized above single FDR 5) and Double/Triple GWs
 *    (strictly dominating single GWs via multi-appearance upside).
 */

export const FDR_MODES = ["overall", "attack", "defence"] as const;
export type FdrMode = (typeof FDR_MODES)[number];
export const DEFAULT_FDR_MODE: FdrMode = "overall";

export const FDR_HORIZONS = ["3", "5", "8", "10", "all", "custom"] as const;
export type FdrHorizon = (typeof FDR_HORIZONS)[number];
export const DEFAULT_FDR_HORIZON: FdrHorizon = "5";

export const FDR_SORTS = ["easiest", "hardest", "alpha"] as const;
export type FdrSort = (typeof FDR_SORTS)[number];
export const DEFAULT_FDR_SORT: FdrSort = "easiest";

export type FdrQuery = {
  mode: FdrMode;
  horizon: FdrHorizon;
  from: number;
  /** Inclusive end Gameweek when `horizon === "custom"`, otherwise `null`. */
  to: number | null;
  sort: FdrSort;
  /** Optional multi-selected club IDs (`[]` means show all 20 clubs). */
  teams: number[];
};

export type FdrSearchParams = Record<string, string | string[] | undefined>;

export type FdrTeamDto = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
  shortNameAr: string | null;
  strength: number;
  strengthAttackHome: number;
  strengthAttackAway: number;
  strengthDefHome: number;
  strengthDefAway: number;
  overallHomePrior: number;
  overallAwayPrior: number;
};

export type FdrGameweekDto = {
  id: number;
  name: string;
  deadlineTime: string;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
  isNext: boolean;
};

export type FdrFixtureDto = {
  id: number;
  gameweekId: number | null;
  kickoffTime: string | null;
  homeTeamId: number;
  awayTeamId: number;
  homeDifficulty: number | null;
  awayDifficulty: number | null;
  homeScore: number | null;
  awayScore: number | null;
  finished: boolean;
  started: boolean | null;
};

export type FdrDataset = {
  teams: FdrTeamDto[];
  gameweeks: FdrGameweekDto[];
  fixtures: FdrFixtureDto[];
};

export type FdrModeRatings = {
  overall: FixtureDifficulty;
  attack: FixtureDifficulty;
  defence: FixtureDifficulty;
};

export type FdrCellFixture = {
  fixtureId: number;
  gameweekId: number;
  kickoffTime: string | null;
  opponent: FdrTeamDto;
  isHome: boolean;
  finished: boolean;
  started: boolean | null;
  teamScore: number | null;
  opponentScore: number | null;
  difficulty: FixtureDifficulty;
  continuousDifficulty: number;
  ratings: FdrModeRatings;
};

export type FdrGwCell = {
  gameweekId: number;
  kind: "blank" | "single" | "double";
  fixtures: FdrCellFixture[];
  effectiveDifficulty: number;
  tieBreakDifficulty: number;
};

export type FdrClubRow = {
  /** 1-based visual position in the current sort order. */
  displayOrder: number;
  /** True 1..20 schedule ease rank (1 = easiest schedule in active mode/window). */
  scheduleRank: number;
  team: FdrTeamDto;
  cells: FdrGwCell[];
  /** Window average difficulty on the familiar 1..5 FDR scale (Blank/Double aware). */
  averageDifficulty: number;
  /** Nearest integer 1..5 bucket for tinting the summary badge. */
  summaryBucket: FixtureDifficulty;
  tieBreakScore: number;
  fixtureCount: number;
  blankCount: number;
  doubleCount: number;
  easyCount: number;
  hardCount: number;
};

export type ClubVenueProfile = {
  teamId: number;
  expHomeGf: number;
  expAwayGf: number;
  expHomeGa: number;
  expAwayGa: number;
  overallHome: number;
  overallAway: number;
};

export type CalibratedLeagueProfiles = {
  byTeam: ReadonlyMap<number, ClubVenueProfile>;
  meanVenueGf: number;
  meanVenueGa: number;
};

const BLANK_GW_DIFFICULTY = 5.5;
const DOUBLE_GW_EXTRA_FACTOR = 0.32;
const NEUTRAL_GOALS_BASELINE = 1.43;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function finiteOr(value: number | null | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  const safe = finiteOr(value, 3);
  return Math.round(safe * 100) / 100;
}

function toDiscreteFdr(value: number): FixtureDifficulty {
  const clamped = Math.round(clamp(value, 1, 5));
  if (clamped <= 1) return 1;
  if (clamped === 2) return 2;
  if (clamped === 3) return 3;
  if (clamped === 4) return 4;
  return 5;
}

export function isFdrMode(value: string | undefined): value is FdrMode {
  return value === "overall" || value === "attack" || value === "defence";
}

export function isFdrHorizon(value: string | undefined): value is FdrHorizon {
  return (
    value === "3" ||
    value === "5" ||
    value === "8" ||
    value === "10" ||
    value === "all" ||
    value === "custom"
  );
}

export function isFdrSort(value: string | undefined): value is FdrSort {
  return value === "easiest" || value === "hardest" || value === "alpha";
}

/**
 * Automatically resolves the upcoming OPEN Gameweek for transfer planning:
 * - Picks the earliest unfinished Gameweek whose `deadlineTime` is still in
 *   the future (`deadlineTime > nowMs`), so once a Gameweek locks (even while
 *   its matches are still live), `/fdr` starts from the next actionable GW.
 * - Gracefully falls back at the very end of the season (GW 38 post-lock).
 */
export function resolveUpcomingOpenGameweekId(
  gameweeks: readonly FdrGameweekDto[],
  nowMs = Date.now()
): number {
  if (gameweeks.length === 0) return 1;

  const sorted = [...gameweeks].sort((a, b) => a.id - b.id);

  for (const gw of sorted) {
    if (gw.finished) continue;
    const dl = Date.parse(gw.deadlineTime);
    if (!Number.isNaN(dl) && dl > nowMs) {
      return gw.id;
    }
  }

  const flaggedNext = sorted.find((gw) => gw.isNext && !gw.finished);
  if (flaggedNext) return flaggedNext.id;

  const flaggedCurrent = sorted.find((gw) => gw.isCurrent && !gw.finished);
  if (flaggedCurrent) return flaggedCurrent.id;

  const firstUnfinished = sorted.find((gw) => !gw.finished);
  if (firstUnfinished) return firstUnfinished.id;

  return sorted[sorted.length - 1]?.id ?? 1;
}

export function clampFdrStartGw(
  requested: number | null | undefined,
  gameweeks: readonly FdrGameweekDto[],
  defaultOpenGwId: number
): number {
  if (gameweeks.length === 0) return Math.max(1, defaultOpenGwId);

  const ids = gameweeks.map((gw) => gw.id).sort((a, b) => a - b);
  const minGw = ids[0] ?? 1;
  const maxGw = ids[ids.length - 1] ?? 38;

  if (typeof requested !== "number" || !Number.isInteger(requested)) {
    return clamp(defaultOpenGwId, minGw, maxGw);
  }

  if (ids.includes(requested)) return requested;
  return clamp(requested, minGw, maxGw);
}

export function clampCustomRange(
  fromRaw: number,
  toRaw: number,
  gameweeks: readonly FdrGameweekDto[],
  defaultOpenGwId: number
): { from: number; to: number } {
  const from = clampFdrStartGw(fromRaw, gameweeks, defaultOpenGwId);
  const clampedTo = clampFdrStartGw(toRaw, gameweeks, from);
  return {
    from,
    to: Math.max(from, clampedTo),
  };
}

export function parseTeamIdsParam(
  raw: string | undefined,
  knownTeams?: readonly FdrTeamDto[]
): number[] {
  if (!raw) return [];
  const allowed = knownTeams ? new Set(knownTeams.map((t) => t.id)) : null;
  const parsed = new Set<number>();

  for (const part of raw.split(",")) {
    const id = Number(part.trim());
    if (!Number.isInteger(id) || id <= 0 || id > 100) continue;
    if (allowed && !allowed.has(id)) continue;
    parsed.add(id);
  }

  return [...parsed].sort((a, b) => a - b);
}

export function parseFdrQuery(
  searchParams: FdrSearchParams,
  gameweeks: readonly FdrGameweekDto[],
  defaultOpenGwId: number,
  knownTeams?: readonly FdrTeamDto[]
): FdrQuery {
  const rawMode = firstParam(searchParams.mode);
  const mode: FdrMode = isFdrMode(rawMode) ? rawMode : DEFAULT_FDR_MODE;

  const rawSort = firstParam(searchParams.sort);
  const sort: FdrSort = isFdrSort(rawSort) ? rawSort : DEFAULT_FDR_SORT;

  const teams = parseTeamIdsParam(firstParam(searchParams.teams), knownTeams);

  const rawHorizon =
    firstParam(searchParams.horizon) ?? firstParam(searchParams.count);
  const rawFrom = Number(firstParam(searchParams.from));
  const rawTo = Number(firstParam(searchParams.to));

  const hasExplicitCustom =
    rawHorizon === "custom" ||
    (rawHorizon === undefined && Number.isInteger(rawTo));

  if (hasExplicitCustom) {
    const startCandidate = Number.isInteger(rawFrom)
      ? rawFrom
      : defaultOpenGwId;
    const defaultEnd = startCandidate + 4;
    const endCandidate = Number.isInteger(rawTo) ? rawTo : defaultEnd;
    const range = clampCustomRange(
      startCandidate,
      endCandidate,
      gameweeks,
      defaultOpenGwId
    );
    return {
      mode,
      horizon: "custom",
      from: range.from,
      to: range.to,
      sort,
      teams,
    };
  }

  const horizon: FdrHorizon =
    isFdrHorizon(rawHorizon) && rawHorizon !== "custom"
      ? rawHorizon
      : DEFAULT_FDR_HORIZON;

  const from = clampFdrStartGw(
    Number.isInteger(rawFrom) ? rawFrom : null,
    gameweeks,
    defaultOpenGwId
  );

  return { mode, horizon, from, to: null, sort, teams };
}

/**
 * Builds a clean shareable `/fdr` URL, omitting default parameters so the base
 * `/en/fdr` and `/ar/fdr` URLs remain clean when viewing defaults.
 */
export function fdrHref(
  locale: Locale,
  query: FdrQuery,
  defaultOpenGwId: number
): string {
  const params = new URLSearchParams();

  if (query.mode !== DEFAULT_FDR_MODE) params.set("mode", query.mode);

  if (query.horizon === "custom") {
    params.set("horizon", "custom");
    params.set("from", String(query.from));
    params.set("to", String(query.to ?? query.from));
  } else {
    if (query.horizon !== DEFAULT_FDR_HORIZON) {
      params.set("horizon", query.horizon);
    }
    if (query.from !== defaultOpenGwId) {
      params.set("from", String(query.from));
    }
  }

  if (query.sort !== DEFAULT_FDR_SORT) params.set("sort", query.sort);

  if (query.teams.length > 0 && query.teams.length < 20) {
    const sortedTeams = [...new Set(query.teams)].sort((a, b) => a - b);
    params.set("teams", sortedTeams.join(","));
  }

  const qs = params.toString();
  return `${localePath(locale, "/fdr")}${qs ? `?${qs}` : ""}`;
}

export function resolveWindowGameweeks(
  gameweeks: readonly FdrGameweekDto[],
  fromGw: number,
  horizon: FdrHorizon,
  toGw: number | null = null
): FdrGameweekDto[] {
  const sorted = [...gameweeks]
    .filter((gw) => gw.id >= fromGw)
    .sort((a, b) => a.id - b.id);

  if (horizon === "custom") {
    const endGw = toGw !== null ? Math.max(fromGw, toGw) : fromGw;
    return sorted.filter((gw) => gw.id <= endGw);
  }

  if (horizon === "all") return sorted;
  const limit = Number(horizon);
  return sorted.slice(0, Math.max(1, limit));
}

/**
 * Synthesizes venue-calibrated expected goals scored (`Gf`) and conceded (`Ga`)
 * for every Premier League club using Hierarchical Empirical Bayes:
 * - Official FPL `overallHomePrior` / `overallAwayPrior` (or Elo `strength_*`
 *   when > 0) provide a stable pre-season & early-season prior.
 * - Finished 2026/27 Premier League scores update total club attack/defence
 *   rates first, then refine Home vs Away splits so small-sample noise never
 *   inverts obvious home/away strength hierarchies.
 */
export function computeClubVenueProfiles(
  teams: readonly FdrTeamDto[],
  fixtures: readonly FdrFixtureDto[]
): CalibratedLeagueProfiles {
  const recordMap = new Map<
    number,
    {
      hp: number;
      hgf: number;
      hga: number;
      ap: number;
      agf: number;
      aga: number;
    }
  >();

  for (const team of teams) {
    recordMap.set(team.id, {
      hp: 0,
      hgf: 0,
      hga: 0,
      ap: 0,
      agf: 0,
      aga: 0,
    });
  }

  let maxFinishedGw = 1;
  for (const fx of fixtures) {
    if (
      fx.finished &&
      typeof fx.gameweekId === "number" &&
      fx.gameweekId > maxFinishedGw
    ) {
      maxFinishedGw = fx.gameweekId;
    }
  }
  // Adaptive exponential recency decay so FDR matrix shifts smoothly from GW1 to GW38
  // whenever a club surges or collapses mid-to-late season.
  const fdrDecayRate = clamp(
    0.03 + Math.max(0, maxFinishedGw - 5) * 0.0038,
    0.03,
    0.1
  );

  for (const fx of fixtures) {
    if (
      !fx.finished ||
      typeof fx.homeScore !== "number" ||
      typeof fx.awayScore !== "number"
    ) {
      continue;
    }
    const age =
      typeof fx.gameweekId === "number"
        ? Math.max(0, maxFinishedGw - fx.gameweekId)
        : 0;
    const w = Math.exp(-fdrDecayRate * age);
    const cappedHome = Math.min(4.2, Math.max(0, fx.homeScore));
    const cappedAway = Math.min(4.2, Math.max(0, fx.awayScore));

    const homeRec = recordMap.get(fx.homeTeamId);
    if (homeRec) {
      homeRec.hp += w;
      homeRec.hgf += w * cappedHome;
      homeRec.hga += w * cappedAway;
    }
    const awayRec = recordMap.get(fx.awayTeamId);
    if (awayRec) {
      awayRec.ap += w;
      awayRec.agf += w * cappedAway;
      awayRec.aga += w * cappedHome;
    }
  }

  const byTeam = new Map<number, ClubVenueProfile>();
  let sumGf = 0;
  let sumGa = 0;
  let slotCount = 0;

  const positiveAttH = teams.filter((t) => t.strengthAttackHome > 0);
  const avgEloAtt =
    positiveAttH.length > 0
      ? positiveAttH.reduce(
          (acc, t) => acc + (t.strengthAttackHome + t.strengthAttackAway) / 2,
          0
        ) / positiveAttH.length
      : 0;
  const positiveDefH = teams.filter((t) => t.strengthDefHome > 0);
  const avgEloDef =
    positiveDefH.length > 0
      ? positiveDefH.reduce(
          (acc, t) => acc + (t.strengthDefHome + t.strengthDefAway) / 2,
          0
        ) / positiveDefH.length
      : 0;

  for (const team of teams) {
    const rec = recordMap.get(team.id) ?? {
      hp: 0,
      hgf: 0,
      hga: 0,
      ap: 0,
      agf: 0,
      aga: 0,
    };

    const oh = clamp(finiteOr(team.overallHomePrior, 3), 1, 5);
    const oa = clamp(finiteOr(team.overallAwayPrior, 3), 1, 5);
    const overallMid = (oh + oa) / 2;

    let priorGfRate = NEUTRAL_GOALS_BASELINE * (0.68 + (overallMid - 1) * 0.2);
    let priorGaRate = NEUTRAL_GOALS_BASELINE * (1.34 - (overallMid - 1) * 0.19);

    if (
      avgEloAtt > 0 &&
      avgEloDef > 0 &&
      team.strengthAttackHome > 0 &&
      team.strengthAttackAway > 0 &&
      team.strengthDefHome > 0 &&
      team.strengthDefAway > 0
    ) {
      const teamAttElo = (team.strengthAttackHome + team.strengthAttackAway) / 2;
      const teamDefElo = (team.strengthDefHome + team.strengthDefAway) / 2;
      priorGfRate =
        0.5 * priorGfRate +
        0.5 * NEUTRAL_GOALS_BASELINE * (teamAttElo / avgEloAtt);
      priorGaRate =
        0.5 * priorGaRate +
        0.5 * NEUTRAL_GOALS_BASELINE * (avgEloDef / Math.max(800, teamDefElo));
    }

    const totalPlayed = rec.hp + rec.ap;
    const totalGf = rec.hgf + rec.agf;
    const totalGa = rec.hga + rec.aga;

    const clubPriorMatches = clamp(8.5 - maxFinishedGw * 0.25, 2.2, 8.5);
    const clubGfRate =
      (totalGf + clubPriorMatches * priorGfRate) /
      (totalPlayed + clubPriorMatches);
    const clubGaRate =
      (totalGa + clubPriorMatches * priorGaRate) /
      (totalPlayed + clubPriorMatches);

    const venuePriorMatches = 6.5;
    const expHomeGf =
      (rec.hgf + venuePriorMatches * (clubGfRate * 1.1)) /
      (rec.hp + venuePriorMatches);
    const expAwayGf =
      (rec.agf + venuePriorMatches * (clubGfRate * 0.9)) /
      (rec.ap + venuePriorMatches);
    const expHomeGa =
      (rec.hga + venuePriorMatches * (clubGaRate * 0.9)) /
      (rec.hp + venuePriorMatches);
    const expAwayGa =
      (rec.aga + venuePriorMatches * (clubGaRate * 1.1)) /
      (rec.ap + venuePriorMatches);

    byTeam.set(team.id, {
      teamId: team.id,
      expHomeGf,
      expAwayGf,
      expHomeGa,
      expAwayGa,
      overallHome: oh,
      overallAway: oa,
    });

    sumGf += expHomeGf + expAwayGf;
    sumGa += expHomeGa + expAwayGa;
    slotCount += 2;
  }

  return {
    byTeam,
    meanVenueGf: slotCount > 0 ? sumGf / slotCount : NEUTRAL_GOALS_BASELINE,
    meanVenueGa: slotCount > 0 ? sumGa / slotCount : NEUTRAL_GOALS_BASELINE,
  };
}

function ratioToDiscreteFdr(
  ratio: number,
  thresholds: readonly [number, number, number, number]
): FixtureDifficulty {
  if (ratio <= thresholds[0]) return 1;
  if (ratio <= thresholds[1]) return 2;
  if (ratio <= thresholds[2]) return 3;
  if (ratio <= thresholds[3]) return 4;
  return 5;
}

/**
 * Evaluates a single fixture from `teamId`'s perspective across all 3 modes:
 * - `overall`: Official FPL difficulty (`teamHDifficulty` / `teamADifficulty`).
 * - `attack`: How tough it is to score against the opponent's venue defence.
 * - `defence`: How tough it is to keep a Clean Sheet against the opponent's venue attack.
 */
export function evaluateFixtureRatings(
  opponentId: number,
  isHome: boolean,
  officialDifficulty: number | null,
  profiles: CalibratedLeagueProfiles
): {
  ratings: FdrModeRatings;
  continuous: Record<FdrMode, number>;
} {
  const opp = profiles.byTeam.get(opponentId);
  const safeMeanGa = Math.max(0.5, finiteOr(profiles.meanVenueGa, 1.43));
  const safeMeanGf = Math.max(0.5, finiteOr(profiles.meanVenueGf, 1.43));

  const fallbackOverall = opp
    ? toDiscreteFdr(
        isHome ? opp.overallAway - 0.35 : opp.overallHome + 0.25
      )
    : 3;

  const overallDiscrete: FixtureDifficulty =
    typeof officialDifficulty === "number" &&
    Number.isInteger(officialDifficulty) &&
    officialDifficulty >= 1 &&
    officialDifficulty <= 5
      ? (officialDifficulty as FixtureDifficulty)
      : fallbackOverall;

  if (!opp) {
    return {
      ratings: {
        overall: overallDiscrete,
        attack: overallDiscrete,
        defence: overallDiscrete,
      },
      continuous: {
        overall: overallDiscrete,
        attack: overallDiscrete,
        defence: overallDiscrete,
      },
    };
  }

  const oppVenueGa = isHome ? opp.expAwayGa : opp.expHomeGa;
  const attackResistanceRatio = safeMeanGa / Math.max(0.35, oppVenueGa);
  const attackDiscrete = ratioToDiscreteFdr(
    attackResistanceRatio,
    [0.68, 0.88, 1.12, 1.4]
  );
  const attackContinuous = clamp(
    3 + (attackResistanceRatio - 1) * 3.2,
    1,
    5
  );

  const oppVenueGf = isHome ? opp.expAwayGf : opp.expHomeGf;
  const defenceThreatRatio = oppVenueGf / safeMeanGf;
  const defenceDiscrete = ratioToDiscreteFdr(
    defenceThreatRatio,
    [0.68, 0.88, 1.12, 1.32]
  );
  const defenceContinuous = clamp(
    3 + (defenceThreatRatio - 1) * 3.4,
    1,
    5
  );

  const blendedContinuousOverall = clamp(
    0.82 * overallDiscrete +
      0.09 * attackContinuous +
      0.09 * defenceContinuous,
    1,
    5
  );

  return {
    ratings: {
      overall: overallDiscrete,
      attack: attackDiscrete,
      defence: defenceDiscrete,
    },
    continuous: {
      overall: blendedContinuousOverall,
      attack: attackContinuous,
      defence: defenceContinuous,
    },
  };
}

/**
 * Computes the Blank/Double-aware effective difficulty of a single Gameweek cell:
 * - Blank GW (`0` fixtures): `5.5` (strictly worse than playing a single FDR 5).
 * - Single GW (`1` fixture): exact fixture difficulty (`1..5`).
 * - Double/Triple GW (`2+` fixtures): starts from the easiest match `d_min` and
 *   subtracts an appearance-upside bonus `0.32 * (6 - d_extra)` per extra match,
 *   guaranteeing strict dominance (`DGW(a, b) < Single(a)` for every `b`).
 */
export function computeGwCellEffectiveDifficulty(
  difficulties: readonly number[]
): number {
  if (difficulties.length === 0) return BLANK_GW_DIFFICULTY;
  if (difficulties.length === 1) {
    return clamp(finiteOr(difficulties[0], 3), 1, 5);
  }

  const sorted = [...difficulties]
    .map((d) => clamp(finiteOr(d, 3), 1, 5))
    .sort((a, b) => a - b);

  const best = sorted[0] ?? 3;
  let extraBonus = 0;
  for (let i = 1; i < sorted.length; i += 1) {
    const extraDiff = sorted[i] ?? 3;
    extraBonus += DOUBLE_GW_EXTRA_FACTOR * (6 - extraDiff);
  }

  return clamp(best - extraBonus, 0.75, 4.9);
}

/**
 * Builds all 20 club rows for the active Gameweek window, difficulty mode, and
 * sort order, computing Blank/Double counts, window scores, and 1..20 ease ranks.
 */
export function buildFdrMatrixRows({
  dataset,
  windowGameweeks,
  mode,
  sort,
  profiles,
  clubSortLabel,
}: {
  dataset: FdrDataset;
  windowGameweeks: readonly FdrGameweekDto[];
  mode: FdrMode;
  sort: FdrSort;
  profiles?: CalibratedLeagueProfiles;
  clubSortLabel?: (team: FdrTeamDto) => string;
}): FdrClubRow[] {
  if (dataset.teams.length === 0 || windowGameweeks.length === 0) {
    return [];
  }

  const resolvedProfiles =
    profiles ?? computeClubVenueProfiles(dataset.teams, dataset.fixtures);

  const teamMap = new Map<number, FdrTeamDto>();
  for (const team of dataset.teams) {
    teamMap.set(team.id, team);
  }

  const windowSet = new Set(windowGameweeks.map((gw) => gw.id));

  const cellFixturesMap = new Map<string, FdrCellFixture[]>();
  for (const fx of dataset.fixtures) {
    if (fx.gameweekId === null || !windowSet.has(fx.gameweekId)) continue;

    const homeTeam = teamMap.get(fx.homeTeamId);
    const awayTeam = teamMap.get(fx.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    const homeEval = evaluateFixtureRatings(
      awayTeam.id,
      true,
      fx.homeDifficulty,
      resolvedProfiles
    );
    const awayEval = evaluateFixtureRatings(
      homeTeam.id,
      false,
      fx.awayDifficulty,
      resolvedProfiles
    );

    const homeKey = `${homeTeam.id}:${fx.gameweekId}`;
    const homeList = cellFixturesMap.get(homeKey) ?? [];
    homeList.push({
      fixtureId: fx.id,
      gameweekId: fx.gameweekId,
      kickoffTime: fx.kickoffTime,
      opponent: awayTeam,
      isHome: true,
      finished: fx.finished,
      started: fx.started,
      teamScore: fx.homeScore,
      opponentScore: fx.awayScore,
      difficulty: homeEval.ratings[mode],
      continuousDifficulty: homeEval.continuous[mode],
      ratings: homeEval.ratings,
    });
    cellFixturesMap.set(homeKey, homeList);

    const awayKey = `${awayTeam.id}:${fx.gameweekId}`;
    const awayList = cellFixturesMap.get(awayKey) ?? [];
    awayList.push({
      fixtureId: fx.id,
      gameweekId: fx.gameweekId,
      kickoffTime: fx.kickoffTime,
      opponent: homeTeam,
      isHome: false,
      finished: fx.finished,
      started: fx.started,
      teamScore: fx.awayScore,
      opponentScore: fx.homeScore,
      difficulty: awayEval.ratings[mode],
      continuousDifficulty: awayEval.continuous[mode],
      ratings: awayEval.ratings,
    });
    cellFixturesMap.set(awayKey, awayList);
  }

  const rawRows: Omit<FdrClubRow, "displayOrder" | "scheduleRank">[] =
    dataset.teams.map((team) => {
      let sumEffective = 0;
      let sumTieBreak = 0;
      let fixtureCount = 0;
      let blankCount = 0;
      let doubleCount = 0;
      let easyCount = 0;
      let hardCount = 0;

      const cells: FdrGwCell[] = windowGameweeks.map((gw) => {
        const list = cellFixturesMap.get(`${team.id}:${gw.id}`) ?? [];
        list.sort((a, b) => {
          if (a.kickoffTime && b.kickoffTime) {
            return a.kickoffTime.localeCompare(b.kickoffTime);
          }
          if (a.kickoffTime) return -1;
          if (b.kickoffTime) return 1;
          return a.fixtureId - b.fixtureId;
        });

        fixtureCount += list.length;
        if (list.length === 0) blankCount += 1;
        else if (list.length >= 2) doubleCount += 1;

        for (const item of list) {
          if (item.difficulty <= 2) easyCount += 1;
          else if (item.difficulty >= 4) hardCount += 1;
        }

        const effectiveDifficulty = computeGwCellEffectiveDifficulty(
          list.map((item) => item.difficulty)
        );
        const tieBreakDifficulty = computeGwCellEffectiveDifficulty(
          list.map((item) => item.continuousDifficulty)
        );

        sumEffective += effectiveDifficulty;
        sumTieBreak += tieBreakDifficulty;

        return {
          gameweekId: gw.id,
          kind:
            list.length === 0
              ? "blank"
              : list.length === 1
                ? "single"
                : "double",
          fixtures: list,
          effectiveDifficulty,
          tieBreakDifficulty,
        };
      });

      const gwCount = Math.max(1, cells.length);
      const averageDifficulty = round2(sumEffective / gwCount);
      const tieBreakScore = round2(sumTieBreak / gwCount);

      return {
        team,
        cells,
        averageDifficulty,
        summaryBucket: toDiscreteFdr(averageDifficulty),
        tieBreakScore,
        fixtureCount,
        blankCount,
        doubleCount,
        easyCount,
        hardCount,
      };
    });

  const byEase = [...rawRows].sort((a, b) => {
    if (a.averageDifficulty !== b.averageDifficulty) {
      return a.averageDifficulty - b.averageDifficulty;
    }
    if (a.tieBreakScore !== b.tieBreakScore) {
      return a.tieBreakScore - b.tieBreakScore;
    }
    if (a.fixtureCount !== b.fixtureCount) {
      return b.fixtureCount - a.fixtureCount;
    }
    if (a.easyCount !== b.easyCount) {
      return b.easyCount - a.easyCount;
    }
    return a.team.shortName.localeCompare(b.team.shortName);
  });

  const rankByTeamId = new Map<number, number>();
  byEase.forEach((row, idx) => {
    rankByTeamId.set(row.team.id, idx + 1);
  });

  const ranked: FdrClubRow[] = byEase.map((row, idx) => ({
    ...row,
    scheduleRank: idx + 1,
    displayOrder: idx + 1,
  }));

  if (sort === "easiest") {
    return ranked;
  }

  if (sort === "hardest") {
    return [...ranked]
      .reverse()
      .map((row, idx) => ({ ...row, displayOrder: idx + 1 }));
  }

  const collator = new Intl.Collator(undefined, { sensitivity: "base" });
  return [...ranked]
    .sort((a, b) => {
      const labelA = clubSortLabel ? clubSortLabel(a.team) : a.team.name;
      const labelB = clubSortLabel ? clubSortLabel(b.team) : b.team.name;
      return collator.compare(labelA, labelB);
    })
    .map((row, idx) => ({
      ...row,
      scheduleRank: rankByTeamId.get(row.team.id) ?? idx + 1,
      displayOrder: idx + 1,
    }));
}
