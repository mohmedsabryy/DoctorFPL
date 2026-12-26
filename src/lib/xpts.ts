import type {
  ClubLateSeasonMotivation,
  MatchContextTag,
  PlayerAvailabilityOverrideStatus,
} from "./planner-intel-types";
import type {
  PlayerFormState,
  PlayerMarketRole,
  PlayerMatchRoleKind,
  PlayerParticipationTier,
  PlayerPriceSignal,
  PlayerRotationRiskLevel,
  PlayerTacticalProfile,
  PlayerTrajectoryKind,
} from "./planner-types";
import type {
  FixtureMinutes,
  FormSpark,
  NextFixture,
  PlayerXptsBreakdown,
} from "./player-types";

/**
 * DoctorFPL Self-Learning Probabilistic Expected Points Engine (`xPts 7.0`).
 *
 * Combines opponent-adjusted iterative Poisson club ratings, bivariate Dixon-Coles
 * scoreline modelling, continuous state-space minutes (`xMins 2.0`), price-calibrated
 * Empirical Bayes skill estimation, automatic teammate absence redistribution,
 * empirical DEFCON shrinkage, and exact joint tail probabilities (`P>=8 / >=10 / >=15`).
 */

export type TeamStrengthProfile = {
  id: number;
  strengthAttackHome: number;
  strengthAttackAway: number;
  strengthDefHome: number;
  strengthDefAway: number;
  played?: number;
  /** Neutral-venue expected goals scored per match against an average PL side. */
  baselineGf?: number;
  /** Neutral-venue expected goals conceded per match against an average PL side. */
  baselineGa?: number;
  /** Calibrated league-wide home goals per match from the live iterative solver. */
  leagueHomeGoals?: number;
  /** Calibrated league-wide away goals per match from the live iterative solver. */
  leagueAwayGoals?: number;
  /** Ratio `leagueActualGoals / leaguePlayerXg` (~0.92) aligning player Opta xG to goal scale. */
  xgToGoalScale?: number;
  /** Opponent-adjusted recent-6 attacking regime multiplier (`>1.12` surging, `<0.88` blunt). */
  recentAttMomentum?: number;
  /** Opponent-adjusted recent-6 defensive weakness multiplier (`<0.88` fortress, `>1.14` leaking). */
  recentDefMomentum?: number;
  /** Time-decayed Empirical Bayes probability (`0..1`) of conceding `2+` goals in a match. */
  conceded2PlusRate?: number;
  /** Tail-variance haul dispersion multiplier (`0.85..1.15`, compact low-block `<1`, open chaotic `>1`). */
  oppTailFactor?: number;
  /** Live PL table rank (`1..20`) & points for zero-cost late-season motivation calibration (`GW >= 33`). */
  leagueRank?: number;
  seasonPoints?: number;
  lateSeasonMotivation?: ClubLateSeasonMotivation;
};

export type FinishedFixtureStrengthSample = {
  homeTeamId: number;
  awayTeamId: number;
  gameweekId: number | null;
  homeGoals: number;
  awayGoals: number;
  /** Sum of home-side players' Opta `expectedGoals` in this fixture (when synced). */
  homeXg?: number | null;
  /** Sum of away-side players' Opta `expectedGoals` in this fixture (when synced). */
  awayXg?: number | null;
};

export type ClubStrengthSynthesisInput = {
  id: number;
  strength: number;
  strengthAttackHome: number;
  strengthAttackAway: number;
  strengthDefHome: number;
  strengthDefAway: number;
  /** Official FPL `strength_overall_home` (difficulty a home opponent faces vs this club). */
  rawOverallHome: number | null;
  /** Official FPL `strength_overall_away` (difficulty an away opponent faces at this club). */
  rawOverallAway: number | null;
  homePlayed: number;
  homeGoalsFor: number;
  homeGoalsAgainst: number;
  awayPlayed: number;
  awayGoalsFor: number;
  awayGoalsAgainst: number;
  /** Sum of squad Opta `expectedGoals` across played matches. */
  teamTotalXg: number;
  /** Sum of Goalkeepers' Opta `expected_goals_conceded` across played matches. */
  teamTotalXgc: number;
  /** Total Premier League points earned so far this season. */
  seasonPoints?: number;
  /** Recent 5 finished PL matches sample for live club momentum / crisis detection. */
  recent5Played?: number;
  recent5GoalsFor?: number;
  recent5GoalsAgainst?: number;
  recent5Points?: number;
};

export type LeagueStrengthAverages = {
  attackHome: number;
  attackAway: number;
  defHome: number;
  defAway: number;
  leagueHomeGoals?: number;
  leagueAwayGoals?: number;
  xgToGoalScale?: number;
};

export type PlayerGwHistoryPoint = {
  gameweekId: number;
  fixtureId: number;
  minutes: number;
  /** Official FPL match start flag when available from `event/{gw}/live` snapshots. */
  started?: boolean;
  points: number;
  goals: number;
  assists: number;
  cleanSheet: boolean;
  defcon: number;
  /** True when `defcon` was null/unavailable in the stored stat row. */
  defconMissing?: boolean;
  expectedGoals: number;
  expectedAssists: number;
  bps: number;
  bonus: number;
  /** Optional opposing club ID & venue for opponent-adjusted player xGI normalization. */
  opponentId?: number;
  isHome?: boolean;
};

export type PlayerRawTacticalSignals = {
  creativityRankType?: number | null;
  threatRankType?: number | null;
  ictIndexRankType?: number | null;
  cornersOrder?: number | null;
  freekicksOrder?: number | null;
  priceChangePercent?: number | null;
  netTransfersEvent?: number | null;
  selectedByPercent?: number | null;
  transfersInEvent?: number | null;
};

export type MarketFixtureCalibration = {
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  hasPinnacle: boolean;
};

export type MarketPlayerPropCalibration = {
  anytimeGoalProb: number;
  anytimeAssistProb: number | null;
  impliedXgGivenStart: number;
  impliedXaGivenStart: number | null;
  bookmakersCount: number;
};

export type XptsPlayerInput = {
  /** Official FPL Player ID (used for per-fixture market goalscorer/assist prop lookup). */
  playerId?: number | null;
  positionId: number;
  teamId: number;
  /** Current FPL market price in tenths (e.g. `95` = £9.5m) used as a soft Bayesian talent prior. */
  nowCost?: number | null;
  status: string;
  chanceOfPlaying: number | null;
  minutes: number;
  starts: number;
  teamFinishedFixtures: number;
  form: number | null;
  eventPoints?: number | null;
  formSpark: FormSpark;
  goalsScored: number;
  assists: number;
  expectedGoals: number;
  expectedAssists: number;
  defcon: number;
  saves: number;
  penaltiesSaved?: number | null;
  bonus: number;
  yellowCards: number;
  redCards: number;
  penaltiesOrder: number | null;
  nextFixtures: NextFixture[];
  /** Official FPL status/injury/suspension news string (e.g. `"Suspended until 5 Dec"`). */
  news?: string | null;
  /** Active open transfer Gameweek ID for multi-GW recovery curves. */
  openGameweekId?: number | null;
  /** Latest finished Premier League Gameweek ID (`1..38`) for exact rolling last-5-GW windows. */
  latestFinishedGwId?: number | null;
  /** Reference epoch timestamp (ms) for parsing calendar return dates deterministically. */
  referenceTimeMs?: number;
  /** Finished PL fixtures since `team_join_date` for mid-season overseas signings. */
  eligibleClubFixtures?: number | null;
  /** Chronological `player_gameweek_stats` rows (`GW 1..current`) for EWMA learning. */
  gwHistory?: ReadonlyArray<PlayerGwHistoryPoint>;
  /** Minutes played in each of the current club's last `<= 6` finished PL fixtures (oldest first). */
  recentClubMinutes?: ReadonlyArray<number>;
  /** Epoch ms of the club's most recent finished PL fixture kickoff (for turnaround rest hours). */
  lastKickoffMs?: number | null;
  /** Total season `xGI` accumulated by all players on this player's club. */
  clubTotalXgi?: number;
  /** Total season Opta `xG` accumulated by all players on this player's club. */
  clubTotalXg?: number;
  /** Total season Opta `xA` accumulated by all players on this player's club. */
  clubTotalXa?: number;
  /**
   * Published `/lineups` start probability (`0..1`) strictly for `openGameweekId`
   * when the club has a published predicted XI for the upcoming Gameweek.
   */
  predictedStartProb?: number | null;
  /** Admin Press Conference availability override strictly scoped to one GW. */
  availabilityOverride?: {
    gwId: number;
    status: PlayerAvailabilityOverrideStatus;
  } | null;
  /** Optional Admin Match Context / Odds calibration map keyed by `"${teamId}:${gwId}"`. */
  matchContextByTeamGw?: Readonly<Record<string, MatchContextTag>>;
  /** Optional sharp Market Odds match calibration map keyed by official `Fixture.id`. */
  marketFixturesById?: Readonly<Record<number, MarketFixtureCalibration>>;
  /** Optional sharp Market Odds player prop map keyed by `"${playerId}:${fixtureId}"`. */
  marketPlayerPropsByKey?: Readonly<Record<string, MarketPlayerPropCalibration>>;
  /** Optional per-club GW teammate absence profile (backup penalty promotion & xGI share). */
  clubAbsence?: ClubAbsenceProfile | null;
  /** Rank & set-piece metadata extracted from `Player.raw`. */
  rawSignals?: PlayerRawTacticalSignals;
};

export type ClubAbsenceInput = {
  id: number;
  teamId: number;
  positionId: number;
  status: string;
  chanceOfPlaying: number | null;
  minutes: number;
  expectedGoals: number;
  expectedAssists: number;
  penaltiesOrder: number | null;
  redCards?: number;
  news?: string | null;
  openGameweekId?: number | null;
  referenceTimeMs?: number;
  nextFixtures: NextFixture[];
  availabilityOverride?: {
    gwId: number;
    status: PlayerAvailabilityOverrideStatus;
  } | null;
};

export type ClubAbsenceGwImpact = {
  /** True when the club's #1 penalty taker is ruled out (`avail <= 0.15`) in this GW. */
  pen1Out: boolean;
  /** Fraction (`0..0.40`) of club attacking xGI absent due to ruled-out key attackers. */
  missingAttShare: number;
};

export type ClubAbsenceProfile = {
  byGw: Record<number, ClubAbsenceGwImpact>;
};

const HOME_BASELINE_GOALS = 1.52;
const AWAY_BASELINE_GOALS = 1.26;
const MATCH_BASELINE_GOALS = 1.39;
const STRENGTH_EXPONENT = 0.9;
const EWMA_DECAY = 0.8;

/** Venue-aware Tier Priors (1..5): expected GF & GA against an average PL side. */
const HOME_TIER_GF_PRIOR: Record<number, number> = {
  1: 0.94,
  2: 1.16,
  3: 1.46,
  4: 1.88,
  5: 2.34,
};
const AWAY_TIER_GF_PRIOR: Record<number, number> = {
  1: 0.76,
  2: 0.96,
  3: 1.22,
  4: 1.58,
  5: 1.94,
};
const HOME_TIER_GA_PRIOR: Record<number, number> = {
  1: 1.92,
  2: 1.62,
  3: 1.28,
  4: 0.92,
  5: 0.72,
};
const AWAY_TIER_GA_PRIOR: Record<number, number> = {
  1: 2.26,
  2: 1.92,
  3: 1.56,
  4: 1.12,
  5: 0.9,
};

const FDR_LAMBDA: Record<number, { forGoals: number; againstGoals: number }> = {
  1: { forGoals: 2.26, againstGoals: 0.72 },
  2: { forGoals: 1.86, againstGoals: 0.96 },
  3: { forGoals: 1.41, againstGoals: 1.34 },
  4: { forGoals: 1.02, againstGoals: 1.82 },
  5: { forGoals: 0.72, againstGoals: 2.34 },
};

const POS_PRIOR_XG90: Record<number, number> = {
  1: 0.0,
  2: 0.06,
  3: 0.19,
  4: 0.35,
};

const POS_PRIOR_XA90: Record<number, number> = {
  1: 0.01,
  2: 0.07,
  3: 0.16,
  4: 0.12,
};

const POS_PRIOR_DEFCON90: Record<number, number> = {
  1: 0,
  2: 6.2,
  3: 5.0,
  4: 2.3,
};

const GOAL_POINTS: Record<number, number> = {
  1: 10,
  2: 6,
  3: 5,
  4: 4,
};

/**
 * Empirical positional Opta xG -> actual goal conversion factors:
 * Defenders shoot predominantly via contested set-piece headers (~0.65-0.76 G/xG),
 * whereas midfielders (~0.95) and strikers (~1.00) convert foot shots cleanly.
 */
const POS_XG_CONVERSION: Record<number, number> = {
  1: 1.0,
  2: 0.68,
  3: 0.93,
  4: 1.03,
};

/**
 * Empirical Opta xA -> FPL Assist multipliers:
 * Opta xA omits FPL fantasy assists (penalties won, saved-shot rebounds, forced own
 * goals, deflections), which occur systematically more often for forwards (~2.05x) & midfielders (~1.22x).
 */
const POS_XA_TO_FPL_ASSIST: Record<number, number> = {
  1: 1.0,
  2: 1.12,
  3: 1.22,
  4: 2.05,
};

/**
 * Computes soft Bayesian per-90 attacking priors anchored on official FPL market price (`nowCost`)
 * and club scoring environment so elite stars (`£8.0m..£15.8m`) aren't shrunk toward `£4.5m` averages.
 */
function resolvePriceScaledAttackPriors(
  posId: number,
  nowCostTenths: number | null | undefined,
  clubPriorScale: number
): { priorXg: number; priorXa: number; hasPricePrior: boolean } {
  const hasPrice =
    typeof nowCostTenths === "number" &&
    Number.isFinite(nowCostTenths) &&
    nowCostTenths >= 35;

  if (!hasPrice) {
    return {
      priorXg: (POS_PRIOR_XG90[posId] ?? 0.15) * clubPriorScale,
      priorXa: (POS_PRIOR_XA90[posId] ?? 0.12) * clubPriorScale,
      hasPricePrior: false,
    };
  }

  const priceM = nowCostTenths / 10;
  // Blend club scale gently (55%) so club quality already priced into `nowCost` isn't double-counted
  const dampClubScale = 0.45 + 0.55 * clubPriorScale;

  if (posId === 1) {
    return { priorXg: 0.0, priorXa: 0.01, hasPricePrior: true };
  }
  if (posId === 2) {
    const excess = clamp(priceM - 4.0, 0, 3.5);
    return {
      priorXg: (0.045 + 0.013 * excess) * dampClubScale,
      priorXa: (0.055 + 0.018 * excess) * dampClubScale,
      hasPricePrior: true,
    };
  }
  if (posId === 3) {
    const excess = clamp(priceM - 4.5, 0, 8.0);
    return {
      priorXg:
        clamp(0.125 + 0.041 * Math.pow(excess, 0.62), 0.125, 0.275) *
        dampClubScale,
      priorXa:
        clamp(0.108 + 0.026 * Math.pow(excess, 0.62), 0.108, 0.205) *
        dampClubScale,
      hasPricePrior: true,
    };
  }
  const excess = clamp(priceM - 4.5, 0, 10.5);
  return {
    priorXg:
      clamp(0.28 + 0.039 * Math.pow(excess, 0.62), 0.28, 0.455) *
      dampClubScale,
    priorXa:
      clamp(0.088 + 0.011 * Math.pow(excess, 0.62), 0.088, 0.135) *
      dampClubScale,
    hasPricePrior: true,
  };
}

function finiteOr(value: number | null | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  const safe = finiteOr(value, 0);
  return Math.round(safe * 10) / 10;
}

function round2(value: number): number {
  const safe = finiteOr(value, 0);
  return Math.round(safe * 100) / 100;
}

function round3(value: number): number {
  const safe = finiteOr(value, 0);
  return Math.round(safe * 1000) / 1000;
}

function hasPositiveTeamStrength(
  team: TeamStrengthProfile | undefined
): team is TeamStrengthProfile {
  return Boolean(
    team &&
      Number.isFinite(team.strengthAttackHome) &&
      team.strengthAttackHome > 0 &&
      Number.isFinite(team.strengthAttackAway) &&
      team.strengthAttackAway > 0 &&
      Number.isFinite(team.strengthDefHome) &&
      team.strengthDefHome > 0 &&
      Number.isFinite(team.strengthDefAway) &&
      team.strengthDefAway > 0
  );
}

/** Exact Poisson PMF `P(X = k; lambda)`. */
function poissonPmf(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let logP = -lambda + k * Math.log(lambda);
  for (let i = 2; i <= k; i += 1) {
    logP -= Math.log(i);
  }
  return Math.exp(logP);
}

/** Exact Poisson tail probability `P(X >= threshold; lambda)`. */
function poissonTailAtLeast(lambda: number, threshold: number): number {
  if (lambda <= 0) return 0;
  let cdf = 0;
  for (let k = 0; k < threshold; k += 1) {
    cdf += poissonPmf(lambda, k);
  }
  return clamp(1 - cdf, 0, 1);
}

/** Expected `floor(X / step)` for `X ~ Poisson(lambda)` up to `maxK`. */
function expectedStepFloor(lambda: number, step: number, maxK: number): number {
  if (lambda <= 0) return 0;
  let expected = 0;
  for (let k = step; k <= maxK; k += 1) {
    expected += Math.floor(k / step) * poissonPmf(lambda, k);
  }
  return expected;
}

type DixonColesOutcomes = {
  csProbFull: number;
  winProb: number;
  drawProb: number;
  cleanWinProb: number;
  nilNilProb: number;
  expectedGaPenaltyFull: number;
};

/**
 * Exact `0..6 × 0..6` bivariate Dixon-Coles scoreline matrix with bounded low-score
 * correlation (`rho = -0.075`) and modest Negative-Binomial clean-sheet overdispersion.
 * Captures realistic `0-0`/`1-0` outcomes, clean-win BPS magnetism, and exact `>=2` GA penalties.
 */
function computeDixonColesMatchOutcomes(
  lambdaFor: number,
  lambdaAgainst: number
): DixonColesOutcomes {
  const MAX_G = 6;
  const px = new Array<number>(MAX_G + 1);
  const py = new Array<number>(MAX_G + 1);
  let sumX = 0;
  let sumY = 0;
  for (let k = 0; k < MAX_G; k += 1) {
    px[k] = poissonPmf(lambdaFor, k);
    py[k] = poissonPmf(lambdaAgainst, k);
    sumX += px[k]!;
    sumY += py[k]!;
  }
  px[MAX_G] = Math.max(0, 1 - sumX);
  py[MAX_G] = Math.max(0, 1 - sumY);

  const maxNegRho = Math.min(
    0.075,
    0.85 / Math.max(1, lambdaFor),
    0.85 / Math.max(1, lambdaAgainst)
  );
  const rho = -maxNegRho;

  let totalMass = 0;
  let csProbFull = 0;
  let winProb = 0;
  let drawProb = 0;
  let cleanWinProb = 0;
  let nilNilProb = 0;
  let expectedGaPenaltyFull = 0;

  for (let x = 0; x <= MAX_G; x += 1) {
    const pX = px[x]!;
    for (let y = 0; y <= MAX_G; y += 1) {
      let tau = 1;
      if (x === 0 && y === 0) tau = 1 - lambdaFor * lambdaAgainst * rho;
      else if (x === 1 && y === 0) tau = 1 + lambdaAgainst * rho;
      else if (x === 0 && y === 1) tau = 1 + lambdaFor * rho;
      else if (x === 1 && y === 1) tau = 1 - rho;
      const cell = Math.max(0, pX * py[y]! * tau);
      totalMass += cell;
      if (y === 0) {
        csProbFull += cell;
        if (x === 0) nilNilProb += cell;
        else cleanWinProb += cell;
      }
      if (x > y) winProb += cell;
      else if (x === y) drawProb += cell;
      if (y >= 2) expectedGaPenaltyFull += Math.floor(y / 2) * cell;
    }
  }

  const inv = totalMass > 0 ? 1 / totalMass : 1;
  return {
    csProbFull: clamp(csProbFull * inv, 0, 0.85),
    winProb: clamp(winProb * inv, 0, 1),
    drawProb: clamp(drawProb * inv, 0, 1),
    cleanWinProb: clamp(cleanWinProb * inv, 0, 0.85),
    nilNilProb: clamp(nilNilProb * inv, 0, 0.5),
    expectedGaPenaltyFull: Math.max(0, expectedGaPenaltyFull * inv),
  };
}

export function computeLeagueStrengthAverages(
  teams: Iterable<TeamStrengthProfile>
): LeagueStrengthAverages {
  let countAttH = 0;
  let countAttA = 0;
  let countDefH = 0;
  let countDefA = 0;
  let attackHome = 0;
  let attackAway = 0;
  let invDefHome = 0;
  let invDefAway = 0;
  let leagueHomeGoals: number | undefined;
  let leagueAwayGoals: number | undefined;
  let xgToGoalScale: number | undefined;

  for (const team of teams) {
    if (Number.isFinite(team.strengthAttackHome) && team.strengthAttackHome > 0) {
      countAttH += 1;
      attackHome += team.strengthAttackHome;
    }
    if (Number.isFinite(team.strengthAttackAway) && team.strengthAttackAway > 0) {
      countAttA += 1;
      attackAway += team.strengthAttackAway;
    }
    if (Number.isFinite(team.strengthDefHome) && team.strengthDefHome > 0) {
      countDefH += 1;
      invDefHome += 1 / team.strengthDefHome;
    }
    if (Number.isFinite(team.strengthDefAway) && team.strengthDefAway > 0) {
      countDefA += 1;
      invDefAway += 1 / team.strengthDefAway;
    }
    if (
      leagueHomeGoals === undefined &&
      typeof team.leagueHomeGoals === "number" &&
      Number.isFinite(team.leagueHomeGoals) &&
      team.leagueHomeGoals > 0
    ) {
      leagueHomeGoals = team.leagueHomeGoals;
    }
    if (
      leagueAwayGoals === undefined &&
      typeof team.leagueAwayGoals === "number" &&
      Number.isFinite(team.leagueAwayGoals) &&
      team.leagueAwayGoals > 0
    ) {
      leagueAwayGoals = team.leagueAwayGoals;
    }
    if (
      xgToGoalScale === undefined &&
      typeof team.xgToGoalScale === "number" &&
      Number.isFinite(team.xgToGoalScale) &&
      team.xgToGoalScale > 0
    ) {
      xgToGoalScale = team.xgToGoalScale;
    }
  }

  // Use harmonic mean for inverse-weakness defence ratings (`1160 / delta`) so
  // `avgDef / team.strengthDef` has exact mean `1.0` without Jensen's inequality bias.
  return {
    attackHome: countAttH > 0 ? attackHome / countAttH : 1120,
    attackAway: countAttA > 0 ? attackAway / countAttA : 1120,
    defHome: countDefH > 0 && invDefHome > 0 ? countDefH / invDefHome : 1120,
    defAway: countDefA > 0 && invDefAway > 0 ? countDefA / invDefAway : 1120,
    leagueHomeGoals,
    leagueAwayGoals,
    xgToGoalScale,
  };
}

/**
 * Iterative opponent-adjusted Dixon-Coles / Poisson club rating solver (`xPts 4.0`).
 *
 * Uses every finished Premier League fixture with smooth recency time-decay
 * (`exp(-0.045 * gwAge)`) and league-scale-normalized `72%` Opta `xG` + `28%`
 * capped goals to solve multiplicative attack (`alpha_i`) and defence (`delta_i`)
 * strengths adjusted for Strength of Schedule, plus heavily shrunk venue residuals.
 * Falls back cleanly to `synthesizeCalibratedClubStrength` early in the season
 * (`< 20` finished fixtures) or when upstream official FPL Elo strengths exist.
 */
export function computeIterativeClubStrengths(
  clubs: ReadonlyArray<ClubStrengthSynthesisInput>,
  finishedFixtures: ReadonlyArray<FinishedFixtureStrengthSample>
): Map<number, TeamStrengthProfile> {
  const result = new Map<number, TeamStrengthProfile>();
  if (clubs.length === 0) return result;

  const hasOfficialElo = clubs.every(
    (c) =>
      c.strengthAttackHome > 0 &&
      c.strengthAttackAway > 0 &&
      c.strengthDefHome > 0 &&
      c.strengthDefAway > 0
  );

  if (hasOfficialElo || finishedFixtures.length < 20) {
    for (const club of clubs) {
      result.set(club.id, synthesizeCalibratedClubStrength(club));
    }
    return result;
  }

  const clubById = new Map<number, ClubStrengthSynthesisInput>();
  for (const club of clubs) {
    clubById.set(club.id, club);
  }

  // Calibrate per-fixture player-summed Opta xG onto the actual league goal scale
  let syncedGoalsTotal = 0;
  let syncedXgTotal = 0;
  let maxGw = 1;
  for (let i = 0; i < finishedFixtures.length; i += 1) {
    const fx = finishedFixtures[i]!;
    if (fx.gameweekId !== null && fx.gameweekId > maxGw) {
      maxGw = fx.gameweekId;
    }
    const hXg = finiteOr(fx.homeXg, -1);
    const aXg = finiteOr(fx.awayXg, -1);
    if (hXg >= 0 && aXg >= 0 && hXg + aXg > 0.1) {
      syncedGoalsTotal += Math.max(0, fx.homeGoals) + Math.max(0, fx.awayGoals);
      syncedXgTotal += hXg + aXg;
    }
  }
  const xgToGoalScale =
    syncedXgTotal > 10
      ? clamp(syncedGoalsTotal / syncedXgTotal, 0.8, 1.15)
      : 1.0;

  type WeightedFixture = {
    homeId: number;
    awayId: number;
    gw: number;
    homeAttEff: number;
    awayAttEff: number;
    homeDefEff: number;
    awayDefEff: number;
    homeRecentDefEff: number;
    awayRecentDefEff: number;
    homeConceded2Plus: number;
    awayConceded2Plus: number;
    weight: number;
  };

  // Adaptive exponential recency decay:
  // - Early season (GW1..6): gentle ~0.036 preserves full sample stability.
  // - Mid season (GW15): ~0.078 (half-life ~8.9 GWs).
  // - Late season (GW25..38): up to 0.115 (half-life ~6.0 GWs) so a club that
  //   surges or collapses in GW25..30 immediately re-rates instead of living off GW1..12!
  const decayRate = clamp(
    0.036 + Math.max(0, maxGw - 5) * 0.0042,
    0.036,
    0.115
  );

  const weightedFixtures: WeightedFixture[] = [];
  let sumWeight = 0;
  let sumHomeEffW = 0;
  let sumAwayEffW = 0;
  let sum2PlusW = 0;

  for (let i = 0; i < finishedFixtures.length; i += 1) {
    const fx = finishedFixtures[i]!;
    if (!clubById.has(fx.homeTeamId) || !clubById.has(fx.awayTeamId)) continue;

    const gw =
      fx.gameweekId ??
      Math.max(1, Math.ceil(((i + 1) / finishedFixtures.length) * maxGw));
    const age = Math.max(0, maxGw - gw);
    const weight = Math.exp(-decayRate * age);

    const safeHg = Math.min(4.2, Math.max(0, finiteOr(fx.homeGoals, 0)));
    const safeAg = Math.min(4.2, Math.max(0, finiteOr(fx.awayGoals, 0)));
    const hXg = finiteOr(fx.homeXg, -1);
    const aXg = finiteOr(fx.awayXg, -1);

    let homeAttEff = safeHg;
    let awayAttEff = safeAg;
    let homeDefEff = safeAg;
    let awayDefEff = safeHg;
    let homeRecentDefEff = safeAg;
    let awayRecentDefEff = safeHg;
    if (hXg >= 0 && aXg >= 0 && hXg + aXg > 0.1) {
      const normH = clamp(hXg * xgToGoalScale, 0.05, 4.6);
      const normA = clamp(aXg * xgToGoalScale, 0.05, 4.6);
      // Calibrated football analytics blend (`xPts 4.5`):
      // - Attack: 66% Opta xG + 34% capped goals (balances chance volume & clinical finishing).
      // - Defence: 62% Opta xGA + 38% actual goals conceded (respects organized low-block
      //   defences & elite goalkeepers instead of over-penalizing low-GA sides via raw xGA).
      // - Recent regime shift (last 6): 50% xGA + 50% actual GA for sharp form adaptation.
      homeAttEff = 0.66 * normH + 0.34 * safeHg;
      awayAttEff = 0.66 * normA + 0.34 * safeAg;
      homeDefEff = 0.62 * normA + 0.38 * safeAg;
      awayDefEff = 0.62 * normH + 0.38 * safeHg;
      homeRecentDefEff = 0.5 * normA + 0.5 * safeAg;
      awayRecentDefEff = 0.5 * normH + 0.5 * safeHg;
    }

    const homeConceded2Plus = fx.awayGoals >= 2 ? 1 : 0;
    const awayConceded2Plus = fx.homeGoals >= 2 ? 1 : 0;

    weightedFixtures.push({
      homeId: fx.homeTeamId,
      awayId: fx.awayTeamId,
      gw,
      homeAttEff,
      awayAttEff,
      homeDefEff,
      awayDefEff,
      homeRecentDefEff,
      awayRecentDefEff,
      homeConceded2Plus,
      awayConceded2Plus,
      weight,
    });
    sumWeight += weight;
    sumHomeEffW += weight * homeAttEff;
    sumAwayEffW += weight * awayAttEff;
    sum2PlusW += weight * (homeConceded2Plus + awayConceded2Plus);
  }

  if (weightedFixtures.length < 20 || sumWeight <= 0) {
    for (const club of clubs) {
      result.set(club.id, synthesizeCalibratedClubStrength(club));
    }
    return result;
  }

  const league2PlusRate = clamp(sum2PlusW / (2 * sumWeight), 0.22, 0.55);

  const leagueSampleW = clamp(weightedFixtures.length / 50, 0, 1);
  const muHome = clamp(
    leagueSampleW * (sumHomeEffW / sumWeight) +
      (1 - leagueSampleW) * HOME_BASELINE_GOALS,
    1.18,
    1.95
  );
  const muAway = clamp(
    leagueSampleW * (sumAwayEffW / sumWeight) +
      (1 - leagueSampleW) * AWAY_BASELINE_GOALS,
    0.95,
    1.65
  );
  const muAvg = 0.5 * (muHome + muAway);

  // Initialize Empirical Bayes priors per club
  const alpha = new Map<number, number>();
  const delta = new Map<number, number>();
  const priorAlpha = new Map<number, number>();
  const priorDelta = new Map<number, number>();
  const priorWeightByClub = new Map<number, number>();

  for (const club of clubs) {
    const totalPlayed = Math.max(0, club.homePlayed + club.awayPlayed);
    const hasOfficialPrior =
      club.strength > 0 ||
      (club.rawOverallHome !== null && club.rawOverallHome > 0) ||
      (club.rawOverallAway !== null && club.rawOverallAway > 0);

    let pA = 1.0;
    let pD = 1.0;
    if (hasOfficialPrior) {
      const fallbackTier =
        club.strength > 0 ? clamp(Math.round(club.strength), 1, 5) : 3;
      const ovH =
        club.rawOverallHome !== null && club.rawOverallHome > 0
          ? clamp(Math.round(club.rawOverallHome), 1, 5)
          : fallbackTier;
      const ovA =
        club.rawOverallAway !== null && club.rawOverallAway > 0
          ? clamp(Math.round(club.rawOverallAway), 1, 5)
          : fallbackTier;
      const clubHomeTier = Math.max(ovA, ovH);
      const clubAwayTier = Math.min(ovA, ovH);
      const priorGf =
        0.5 * (HOME_TIER_GF_PRIOR[clubHomeTier] ?? 1.46) +
        0.5 * (AWAY_TIER_GF_PRIOR[clubAwayTier] ?? 1.22);
      const priorGa =
        0.5 * (HOME_TIER_GA_PRIOR[clubHomeTier] ?? 1.28) +
        0.5 * (AWAY_TIER_GA_PRIOR[clubAwayTier] ?? 1.56);
      pA = clamp(priorGf / MATCH_BASELINE_GOALS, 0.65, 1.5);
      pD = clamp(priorGa / MATCH_BASELINE_GOALS, 0.6, 1.55);
    }

    priorAlpha.set(club.id, pA);
    priorDelta.set(club.id, pD);
    // Preseason prior shrinks cleanly toward ~1.25 by GW18+ so clubs are rated
    // predominantly on live 2026/27 on-pitch performance without small-sample extremes.
    const pWeight = hasOfficialPrior
      ? clamp(4.8 - totalPlayed * 0.2, 1.25, 4.8)
      : clamp(4.0 - totalPlayed * 0.17, 1.0, 4.0);
    priorWeightByClub.set(club.id, pWeight);
    alpha.set(club.id, pA);
    delta.set(club.id, pD);
  }

  // 14 iterations of exact Gamma-Poisson MAP updates (converges < 1e-5 in < 1ms)
  const ITERATIONS = 14;
  for (let iter = 0; iter < ITERATIONS; iter += 1) {
    const numAtt = new Map<number, number>();
    const denAtt = new Map<number, number>();
    const numDef = new Map<number, number>();
    const denDef = new Map<number, number>();

    for (const club of clubs) {
      const pw = priorWeightByClub.get(club.id) ?? 1.2;
      numAtt.set(club.id, pw * muAvg * (priorAlpha.get(club.id) ?? 1));
      denAtt.set(club.id, pw * muAvg);
      numDef.set(club.id, pw * muAvg * (priorDelta.get(club.id) ?? 1));
      denDef.set(club.id, pw * muAvg);
    }

    for (const fx of weightedFixtures) {
      const aH = alpha.get(fx.homeId) ?? 1;
      const dH = delta.get(fx.homeId) ?? 1;
      const aA = alpha.get(fx.awayId) ?? 1;
      const dA = delta.get(fx.awayId) ?? 1;

      numAtt.set(fx.homeId, (numAtt.get(fx.homeId) ?? 0) + fx.weight * fx.homeAttEff);
      denAtt.set(fx.homeId, (denAtt.get(fx.homeId) ?? 0) + fx.weight * muHome * dA);
      numDef.set(fx.homeId, (numDef.get(fx.homeId) ?? 0) + fx.weight * fx.homeDefEff);
      denDef.set(fx.homeId, (denDef.get(fx.homeId) ?? 0) + fx.weight * muAway * aA);

      numAtt.set(fx.awayId, (numAtt.get(fx.awayId) ?? 0) + fx.weight * fx.awayAttEff);
      denAtt.set(fx.awayId, (denAtt.get(fx.awayId) ?? 0) + fx.weight * muAway * dH);
      numDef.set(fx.awayId, (numDef.get(fx.awayId) ?? 0) + fx.weight * fx.awayDefEff);
      denDef.set(fx.awayId, (denDef.get(fx.awayId) ?? 0) + fx.weight * muHome * aH);
    }

    let sumA = 0;
    let sumD = 0;
    for (const club of clubs) {
      const nextA = clamp(
        (numAtt.get(club.id) ?? 1) / Math.max(0.1, denAtt.get(club.id) ?? 1),
        0.55,
        1.68
      );
      const nextD = clamp(
        (numDef.get(club.id) ?? 1) / Math.max(0.1, denDef.get(club.id) ?? 1),
        0.52,
        1.7
      );
      alpha.set(club.id, nextA);
      delta.set(club.id, nextD);
      sumA += nextA;
      sumD += nextD;
    }

    const meanA = sumA / clubs.length;
    const meanD = sumD / clubs.length;
    if (meanA > 0 && meanD > 0) {
      for (const club of clubs) {
        alpha.set(club.id, (alpha.get(club.id) ?? 1) / meanA);
        delta.set(club.id, (delta.get(club.id) ?? 1) / meanD);
      }
    }
  }

  // Opponent-adjusted Recent-6 Regime-Shift Detector + Time-Decayed `2+ GA` Resistance
  type ClubRecentSample = {
    attObs: number;
    attExp: number;
    defObs: number;
    defExp: number;
    conceded2Plus: number;
    baseWeight: number;
  };
  const clubSamples = new Map<number, ClubRecentSample[]>();

  // Compute heavily shrunk venue-specific attack & defence residuals
  const homeForObs = new Map<number, number>();
  const homeForExp = new Map<number, number>();
  const awayForObs = new Map<number, number>();
  const awayForExp = new Map<number, number>();
  const homeAgObs = new Map<number, number>();
  const homeAgExp = new Map<number, number>();
  const awayAgObs = new Map<number, number>();
  const awayAgExp = new Map<number, number>();

  for (const fx of weightedFixtures) {
    const aH = alpha.get(fx.homeId) ?? 1;
    const dH = delta.get(fx.homeId) ?? 1;
    const aA = alpha.get(fx.awayId) ?? 1;
    const dA = delta.get(fx.awayId) ?? 1;

    const expH = muHome * aH * dA;
    const expA = muAway * aA * dH;

    homeForObs.set(fx.homeId, (homeForObs.get(fx.homeId) ?? 0) + fx.weight * fx.homeAttEff);
    homeForExp.set(fx.homeId, (homeForExp.get(fx.homeId) ?? 0) + fx.weight * expH);
    homeAgObs.set(fx.homeId, (homeAgObs.get(fx.homeId) ?? 0) + fx.weight * fx.homeDefEff);
    homeAgExp.set(fx.homeId, (homeAgExp.get(fx.homeId) ?? 0) + fx.weight * expA);

    awayForObs.set(fx.awayId, (awayForObs.get(fx.awayId) ?? 0) + fx.weight * fx.awayAttEff);
    awayForExp.set(fx.awayId, (awayForExp.get(fx.awayId) ?? 0) + fx.weight * expA);
    awayAgObs.set(fx.awayId, (awayAgObs.get(fx.awayId) ?? 0) + fx.weight * fx.awayDefEff);
    awayAgExp.set(fx.awayId, (awayAgExp.get(fx.awayId) ?? 0) + fx.weight * expH);

    const hList = clubSamples.get(fx.homeId) ?? [];
    hList.push({
      attObs: fx.homeAttEff,
      attExp: expH,
      defObs: fx.homeRecentDefEff,
      defExp: expA,
      conceded2Plus: fx.homeConceded2Plus,
      baseWeight: fx.weight,
    });
    clubSamples.set(fx.homeId, hList);

    const aList = clubSamples.get(fx.awayId) ?? [];
    aList.push({
      attObs: fx.awayAttEff,
      attExp: expA,
      defObs: fx.awayRecentDefEff,
      defExp: expH,
      conceded2Plus: fx.awayConceded2Plus,
      baseWeight: fx.weight,
    });
    clubSamples.set(fx.awayId, aList);
  }

  // Compute per-club regime-shifted attack/defence multipliers & re-center league average
  const shiftedAlpha = new Map<number, number>();
  const shiftedDelta = new Map<number, number>();
  const recentAttMomentumByClub = new Map<number, number>();
  const recentDefMomentumByClub = new Map<number, number>();
  const conceded2PlusRateByClub = new Map<number, number>();
  const oppTailFactorByClub = new Map<number, number>();

  let sumShiftedA = 0;
  let sumShiftedD = 0;
  const REC_PRIOR_ATT = 4.2;
  const REC_PRIOR_DEF = 3.8;

  // Compute league-average underlying season xG & xGC per match so lucky goal-conceding runs
  // (e.g. 12 GA on 18 xGC) or unlucky 5-match GA spikes (e.g. 7 GA on low xGC) never distort
  // multi-GW club strength ratings beyond actual on-pitch chance creation & prevention.
  let xgRateSum = 0;
  let xgRateCount = 0;
  let xgRateMin = Infinity;
  let xgRateMax = 0;
  let xgcRateSum = 0;
  let xgcRateCount = 0;
  let xgcRateMin = Infinity;
  let xgcRateMax = 0;
  for (const club of clubs) {
    const tp = Math.max(0, club.homePlayed + club.awayPlayed);
    if (tp >= 5) {
      if (typeof club.teamTotalXg === "number" && club.teamTotalXg > 0) {
        const r = club.teamTotalXg / tp;
        xgRateSum += r;
        xgRateCount += 1;
        if (r < xgRateMin) xgRateMin = r;
        if (r > xgRateMax) xgRateMax = r;
      }
      if (typeof club.teamTotalXgc === "number" && club.teamTotalXgc > 0) {
        const r = club.teamTotalXgc / tp;
        xgcRateSum += r;
        xgcRateCount += 1;
        if (r < xgcRateMin) xgcRateMin = r;
        if (r > xgcRateMax) xgcRateMax = r;
      }
    }
  }
  const meanXgPerMatch =
    xgRateCount >= 10 && xgRateMax - xgRateMin > 0.08 ? xgRateSum / xgRateCount : 0;
  const meanXgcPerMatch =
    xgcRateCount >= 10 && xgcRateMax - xgcRateMin > 0.08 ? xgcRateSum / xgcRateCount : 0;

  for (const club of clubs) {
    const a = alpha.get(club.id) ?? 1;
    const d = delta.get(club.id) ?? 1;
    const totalPlayedClub = Math.max(0, club.homePlayed + club.awayPlayed);
    const samples = clubSamples.get(club.id) ?? [];
    const last6 = samples.slice(-6);

    let recAttObs = 0;
    let recAttExp = 0;
    let recDefObs = 0;
    let recDefExp = 0;
    for (let idx = 0; idx < last6.length; idx += 1) {
      const s = last6[idx]!;
      const rw = Math.exp(-0.18 * (last6.length - 1 - idx));
      recAttObs += rw * s.attObs;
      recAttExp += rw * s.attExp;
      recDefObs += rw * s.defObs;
      recDefExp += rw * s.defExp;
    }

    const attMom =
      last6.length >= 3
        ? clamp(
            (recAttObs + REC_PRIOR_ATT * muAvg * a) /
              Math.max(0.1, recAttExp + REC_PRIOR_ATT * muAvg * a),
            0.78,
            1.24
          )
        : 1;
    const defMom =
      last6.length >= 3
        ? clamp(
            (recDefObs + REC_PRIOR_DEF * muAvg * d) /
              Math.max(0.1, recDefExp + REC_PRIOR_DEF * muAvg * d),
            0.73,
            1.28
          )
        : 1;

    recentAttMomentumByClub.set(club.id, round2(attMom));
    recentDefMomentumByClub.set(club.id, round2(defMom));

    // Time-decayed 2+ goals conceded rate (blending full season decay + extra recent-5 signal)
    let w2Num = 0;
    let w2Den = 0;
    for (let idx = 0; idx < samples.length; idx += 1) {
      const s = samples[idx]!;
      const isRecent5 = idx >= samples.length - 5;
      const w = s.baseWeight * (isRecent5 ? 1.45 : 1.0);
      w2Num += w * s.conceded2Plus;
      w2Den += w;
    }
    const c2Rate = clamp(
      (w2Num + 4.2 * league2PlusRate) / Math.max(0.1, w2Den + 4.2),
      0.1,
      0.78
    );
    const tailFactor = clamp(
      0.84 + (c2Rate / Math.max(0.24, league2PlusRate)) * 0.16,
      0.85,
      1.15
    );
    conceded2PlusRateByClub.set(club.id, round2(c2Rate));
    oppTailFactorByClub.set(club.id, round3(tailFactor));

    // Anchor iterative goal ratings on full-season underlying xG / xGC to strip finishing & GK luck
    let anchoredA = a;
    if (
      meanXgPerMatch > 0 &&
      totalPlayedClub >= 5 &&
      typeof club.teamTotalXg === "number" &&
      club.teamTotalXg > 0
    ) {
      const xgRatio = clamp((club.teamTotalXg / totalPlayedClub) / meanXgPerMatch, 0.58, 1.65);
      const xgWeight = 0.34 * (totalPlayedClub / (totalPlayedClub + 5));
      anchoredA = (1 - xgWeight) * a + xgWeight * xgRatio;
    }
    let anchoredD = d;
    let hasClubXgcAnchor = false;
    if (
      meanXgcPerMatch > 0 &&
      totalPlayedClub >= 5 &&
      typeof club.teamTotalXgc === "number" &&
      club.teamTotalXgc > 0
    ) {
      hasClubXgcAnchor = true;
      const xgcRatio = clamp((club.teamTotalXgc / totalPlayedClub) / meanXgcPerMatch, 0.64, 1.62);
      const xgcWeight = 0.56 * (totalPlayedClub / (totalPlayedClub + 3.5));
      anchoredD = (1 - xgcWeight) * d + xgcWeight * xgcRatio;
    }

    // Damp noisy 6-match defensive GA momentum when full-season xGC anchor is active while
    // preserving full regime-shift responsiveness during sustained multi-week collapses.
    const defMomExp = hasClubXgcAnchor ? 0.22 : 0.5;
    const sA = clamp(anchoredA * Math.pow(attMom, 0.48), 0.56, 1.7);
    const sD = clamp(anchoredD * Math.pow(defMom, defMomExp), 0.72, 1.72);
    shiftedAlpha.set(club.id, sA);
    shiftedDelta.set(club.id, sD);
    sumShiftedA += sA;
    sumShiftedD += sD;
  }

  const meanShiftedA = sumShiftedA / Math.max(1, clubs.length);
  const meanShiftedD = sumShiftedD / Math.max(1, clubs.length);

  // Pre-compute live PL table ranks & zero-cost Late-Season Motivation (`title_push` / `euro_push` /
  // `relegation_fight` / `beach_mode`), applied strictly in the final 6 Gameweeks (`GW >= 33`).
  const tableRanked = [...clubs].sort((a, b) => {
    const ptsDiff = (b.seasonPoints ?? 0) - (a.seasonPoints ?? 0);
    if (ptsDiff !== 0) return ptsDiff;
    const gdA = a.homeGoalsFor + a.awayGoalsFor - (a.homeGoalsAgainst + a.awayGoalsAgainst);
    const gdB = b.homeGoalsFor + b.awayGoalsFor - (b.homeGoalsAgainst + b.awayGoalsAgainst);
    if (gdB !== gdA) return gdB - gdA;
    return a.id - b.id;
  });
  const rankByClubId = new Map<number, number>();
  const motivationByClubId = new Map<number, ClubLateSeasonMotivation>();
  const pts1 = tableRanked[0]?.seasonPoints ?? 0;
  const pts5 = tableRanked[Math.min(4, Math.max(0, tableRanked.length - 1))]?.seasonPoints ?? 0;
  const pts17 = tableRanked[Math.min(16, Math.max(0, tableRanked.length - 1))]?.seasonPoints ?? 0;
  const pts18 = tableRanked[Math.min(17, Math.max(0, tableRanked.length - 1))]?.seasonPoints ?? 0;
  tableRanked.forEach((club, idx) => {
    const rank = idx + 1;
    const pts = club.seasonPoints ?? 0;
    rankByClubId.set(club.id, rank);
    let mot: ClubLateSeasonMotivation = "neutral";
    if (tableRanked.length >= 10) {
      if (pts1 - pts <= 8) {
        mot = "title_push";
      } else if (
        (rank >= 15 && pts - pts18 <= 6) ||
        (rank >= 18 && pts17 - pts <= 8)
      ) {
        mot = "relegation_fight";
      } else if (rank <= 10 && Math.abs(pts - pts5) <= 6) {
        mot = "euro_push";
      } else if (
        rank >= 9 &&
        rank <= 16 &&
        pts - pts18 >= 10 &&
        pts5 - pts >= 10
      ) {
        mot = "beach_mode";
      }
    }
    motivationByClubId.set(club.id, mot);
  });

  // Venue residuals: allow genuine stadium-fortress attacks to keep home edge while
  // heavily shrinking noisy small-sample defensive home/away splits.
  const VENUE_PRIOR_ATT = 14.0;
  const VENUE_PRIOR_DEF = 24.0;
  for (const club of clubs) {
    const a = (shiftedAlpha.get(club.id) ?? 1) / Math.max(0.1, meanShiftedA);
    const d = (shiftedDelta.get(club.id) ?? 1) / Math.max(0.1, meanShiftedD);
    const totalPlayed = Math.max(0, club.homePlayed + club.awayPlayed);

    const hForP = VENUE_PRIOR_ATT * muHome * a;
    const aForP = VENUE_PRIOR_ATT * muAway * a;
    const hAgP = VENUE_PRIOR_DEF * muAway * d;
    const aAgP = VENUE_PRIOR_DEF * muHome * d;

    const homeAttMod = clamp(
      ((homeForObs.get(club.id) ?? 0) + hForP) /
        Math.max(0.1, (homeForExp.get(club.id) ?? 0) + hForP),
      0.92,
      1.09
    );
    const awayAttMod = clamp(
      ((awayForObs.get(club.id) ?? 0) + aForP) /
        Math.max(0.1, (awayForExp.get(club.id) ?? 0) + aForP),
      0.92,
      1.09
    );
    const homeDefMod = clamp(
      ((homeAgObs.get(club.id) ?? 0) + hAgP) /
        Math.max(0.1, (homeAgExp.get(club.id) ?? 0) + hAgP),
      0.95,
      1.05
    );
    const awayDefMod = clamp(
      ((awayAgObs.get(club.id) ?? 0) + aAgP) /
        Math.max(0.1, (awayAgExp.get(club.id) ?? 0) + aAgP),
      0.95,
      1.05
    );

    const effAttHome = a * homeAttMod;
    const effAttAway = a * awayAttMod;
    const effDefHomeWeakness = Math.max(0.48, d * homeDefMod);
    const effDefAwayWeakness = Math.max(0.48, d * awayDefMod);

    result.set(club.id, {
      id: club.id,
      strengthAttackHome: Math.round(1160 * effAttHome),
      strengthAttackAway: Math.round(1160 * effAttAway),
      strengthDefHome: Math.round(1160 / effDefHomeWeakness),
      strengthDefAway: Math.round(1160 / effDefAwayWeakness),
      played: totalPlayed,
      baselineGf: round3(0.5 * (muHome * effAttHome) + 0.5 * (muAway * effAttAway)),
      baselineGa: round3(
        0.5 * (muAway * effDefHomeWeakness) + 0.5 * (muHome * effDefAwayWeakness)
      ),
      leagueHomeGoals: round3(muHome),
      leagueAwayGoals: round3(muAway),
      xgToGoalScale: round3(xgToGoalScale),
      recentAttMomentum: recentAttMomentumByClub.get(club.id) ?? 1,
      recentDefMomentum: recentDefMomentumByClub.get(club.id) ?? 1,
      conceded2PlusRate: conceded2PlusRateByClub.get(club.id) ?? round2(league2PlusRate),
      oppTailFactor: oppTailFactorByClub.get(club.id) ?? 1,
      leagueRank: rankByClubId.get(club.id),
      seasonPoints: club.seasonPoints ?? 0,
      lateSeasonMotivation: motivationByClubId.get(club.id) ?? "neutral",
    });
  }

  return result;
}

/**
 * Synthesizes venue-asymmetric Elo/Poisson club Attack & Defence ratings using:
 * 1. Correct FPL `strength_overall_away` (home-fortress difficulty) &
 *    `strength_overall_home` (away-travel difficulty) priors.
 * 2. Full-season Opta `xG` (`teamTotalXg`) and Goalkeeper `xGC` (`teamTotalXgc`)
 *    blended with actual goals so small-sample finishing luck never distorts
 *    clean-sheet or goal projections.
 * 3. Recent 5-GW club scoring/conceding form + hierarchical Empirical Bayes shrinkage.
 */
export function synthesizeCalibratedClubStrength(
  club: ClubStrengthSynthesisInput
): TeamStrengthProfile {
  const totalPlayed = Math.max(0, club.homePlayed + club.awayPlayed);

  if (
    club.strengthAttackHome > 0 &&
    club.strengthAttackAway > 0 &&
    club.strengthDefHome > 0 &&
    club.strengthDefAway > 0
  ) {
    return {
      id: club.id,
      strengthAttackHome: club.strengthAttackHome,
      strengthAttackAway: club.strengthAttackAway,
      strengthDefHome: club.strengthDefHome,
      strengthDefAway: club.strengthDefAway,
      played: totalPlayed,
      baselineGf: round3(
        0.5 * HOME_BASELINE_GOALS * (club.strengthAttackHome / 1160) +
          0.5 * AWAY_BASELINE_GOALS * (club.strengthAttackAway / 1160)
      ),
    };
  }

  const fallbackTier = club.strength > 0 ? clamp(Math.round(club.strength), 1, 5) : 3;
  const ovH =
    club.rawOverallHome !== null && club.rawOverallHome > 0
      ? clamp(Math.round(club.rawOverallHome), 1, 5)
      : fallbackTier;
  const ovA =
    club.rawOverallAway !== null && club.rawOverallAway > 0
      ? clamp(Math.round(club.rawOverallAway), 1, 5)
      : fallbackTier;

  // In FPL bootstrap, `strength_overall_away` is the difficulty visiting opponents
  // face AT this club's stadium (`clubHomeTier`), while `strength_overall_home`
  // is the difficulty hosts face when this club travels (`clubAwayTier`).
  const clubHomeTier = Math.max(ovA, ovH);
  const clubAwayTier = Math.min(ovA, ovH);

  const priorAttHome = HOME_TIER_GF_PRIOR[clubHomeTier] ?? 1.54;
  const priorAttAway = AWAY_TIER_GF_PRIOR[clubAwayTier] ?? 1.22;
  const priorConcededHome = HOME_TIER_GA_PRIOR[clubHomeTier] ?? 1.26;
  const priorConcededAway = AWAY_TIER_GA_PRIOR[clubAwayTier] ?? 1.54;

  const totalGf = Math.max(0, club.homeGoalsFor + club.awayGoalsFor);
  const totalGa = Math.max(0, club.homeGoalsAgainst + club.awayGoalsAgainst);

  // Blend Opta underlying xG / xGC with actual goals to filter out finishing noise
  const safeTeamXg =
    totalPlayed > 0 && club.teamTotalXg > 0
      ? clamp(club.teamTotalXg, totalPlayed * 0.55, totalPlayed * 2.85)
      : totalGf;
  const safeTeamXgc =
    totalPlayed > 0 && club.teamTotalXgc > 0
      ? clamp(club.teamTotalXgc, totalPlayed * 0.5, totalPlayed * 2.75)
      : totalGa;

  const underlyingTotalGf = 0.65 * safeTeamXg + 0.35 * totalGf;
  const underlyingTotalGa = 0.65 * safeTeamXgc + 0.35 * totalGa;

  const homeScaleGf = HOME_BASELINE_GOALS / MATCH_BASELINE_GOALS;
  const awayScaleGf = AWAY_BASELINE_GOALS / MATCH_BASELINE_GOALS;
  const homeScaleGa = AWAY_BASELINE_GOALS / MATCH_BASELINE_GOALS;
  const awayScaleGa = HOME_BASELINE_GOALS / MATCH_BASELINE_GOALS;

  const seasonRateGf = totalPlayed > 0 ? underlyingTotalGf / totalPlayed : MATCH_BASELINE_GOALS;
  const seasonRateGa = totalPlayed > 0 ? underlyingTotalGa / totalPlayed : MATCH_BASELINE_GOALS;

  // Blend recent 5-GW scoring/conceding rates & table PPG so clubs in crisis (e.g. 1 pt in 5 GWs)
  // or surging form adjust promptly instead of living off preseason reputation.
  const rec5Played = Math.max(0, club.recent5Played ?? 0);
  const rec5RateGf =
    rec5Played >= 3
      ? clamp((club.recent5GoalsFor ?? 0) / rec5Played, 0.35, 3.1)
      : seasonRateGf;
  const rec5RateGa =
    rec5Played >= 3
      ? clamp((club.recent5GoalsAgainst ?? 0) / rec5Played, 0.35, 3.2)
      : seasonRateGa;

  const effectiveRateGf =
    rec5Played >= 3 ? 0.74 * seasonRateGf + 0.26 * rec5RateGf : seasonRateGf;
  const effectiveRateGa =
    rec5Played >= 3 ? 0.74 * seasonRateGa + 0.26 * rec5RateGa : seasonRateGa;

  // Mild table-crisis / contender discipline (avoids double-counting 5-GW GF/GA already in effectiveRate)
  let clubAttFormScale = 1;
  let clubGaFormScale = 1;
  if (totalPlayed >= 6 && typeof club.seasonPoints === "number") {
    const seasonPpg = club.seasonPoints / totalPlayed;
    const recentPpg =
      rec5Played >= 3 && typeof club.recent5Points === "number"
        ? club.recent5Points / rec5Played
        : seasonPpg;
    const blendedPpg = 0.6 * seasonPpg + 0.4 * recentPpg;
    if (blendedPpg < 0.95) {
      clubAttFormScale = clamp(0.93 + (blendedPpg / 0.95) * 0.07, 0.93, 1);
      clubGaFormScale = clamp(1.06 - (blendedPpg / 0.95) * 0.06, 1, 1.06);
    } else if (blendedPpg > 1.85) {
      clubAttFormScale = clamp(1 + (blendedPpg - 1.85) * 0.05, 1, 1.04);
      clubGaFormScale = clamp(1 - (blendedPpg - 1.85) * 0.04, 0.96, 1);
    }
  }

  const adjustedRateGf = effectiveRateGf * clubAttFormScale;
  const adjustedRateGa = effectiveRateGa * clubGaFormScale;

  const venueObsAttHome =
    club.homePlayed > 0
      ? 0.76 * (adjustedRateGf * homeScaleGf) +
        0.24 * ((club.homeGoalsFor / club.homePlayed) * clubAttFormScale)
      : priorAttHome;
  const venueObsAttAway =
    club.awayPlayed > 0
      ? 0.76 * (adjustedRateGf * awayScaleGf) +
        0.24 * ((club.awayGoalsFor / club.awayPlayed) * clubAttFormScale)
      : priorAttAway;
  const venueObsGaHome =
    club.homePlayed > 0
      ? 0.76 * (adjustedRateGa * homeScaleGa) +
        0.24 * ((club.homeGoalsAgainst / club.homePlayed) * clubGaFormScale)
      : priorConcededHome;
  const venueObsGaAway =
    club.awayPlayed > 0
      ? 0.76 * (adjustedRateGa * awayScaleGa) +
        0.24 * ((club.awayGoalsAgainst / club.awayPlayed) * clubGaFormScale)
      : priorConcededAway;

  // Balanced Empirical Bayes prior weight so club class + stadium home advantage hold steady
  const priorWeight = clamp(12.5 - totalPlayed * 0.42, 6.0, 12.5);
  const effSample = Math.min(22, totalPlayed);

  const postAttHome =
    (effSample * venueObsAttHome + priorWeight * priorAttHome) /
    (effSample + priorWeight);
  const postAttAway =
    (effSample * venueObsAttAway + priorWeight * priorAttAway) /
    (effSample + priorWeight);
  const postConcededHome =
    (effSample * venueObsGaHome + priorWeight * priorConcededHome) /
    (effSample + priorWeight);
  const postConcededAway =
    (effSample * venueObsGaAway + priorWeight * priorConcededAway) /
    (effSample + priorWeight);

  return {
    id: club.id,
    strengthAttackHome: Math.round(1160 * (postAttHome / HOME_BASELINE_GOALS)),
    strengthAttackAway: Math.round(1160 * (postAttAway / AWAY_BASELINE_GOALS)),
    strengthDefHome: Math.round(
      1160 * (AWAY_BASELINE_GOALS / Math.max(0.5, postConcededHome))
    ),
    strengthDefAway: Math.round(
      1160 * (HOME_BASELINE_GOALS / Math.max(0.58, postConcededAway))
    ),
    played: totalPlayed,
    baselineGf: round3(0.5 * postAttHome + 0.5 * postAttAway),
  };
}

/**
 * Anchors multi-GW (`GW+2..GW+38`) club attack & defence ratings on live sharp
 * Market Odds (`GW+0..GW+1`, e.g. Pinnacle) + optional ClubElo ratings via bounded
 * Empirical Bayes shrinkage so fixtures 2–8 weeks ahead inherit sharp market reality
 * (stopping leaky underdogs from over-projecting CS and elite clubs from under-projecting).
 */
export function applyMarketAndEloClubCalibration(
  teamMap: Map<number, TeamStrengthProfile>,
  averages: LeagueStrengthAverages,
  upcomingFixtures: ReadonlyArray<{
    id: number;
    homeTeamId: number;
    awayTeamId: number;
  }>,
  marketFixturesById?: Readonly<Record<number, MarketFixtureCalibration>>,
  clubEloByTeamId?: Readonly<Record<number, { elo: number }>> | null
): LeagueStrengthAverages {
  const attLogSum = new Map<number, number>();
  const attCount = new Map<number, number>();
  const defLogSum = new Map<number, number>();
  const defCount = new Map<number, number>();

  if (marketFixturesById) {
    for (const fx of upcomingFixtures) {
      const mkt = marketFixturesById[fx.id];
      if (!mkt) continue;
      const homeProfile = teamMap.get(fx.homeTeamId);
      const awayProfile = teamMap.get(fx.awayTeamId);
      if (!hasPositiveTeamStrength(homeProfile) || !hasPositiveTeamStrength(awayProfile)) {
        continue;
      }

      const modelHome = fixtureGoalLambdas(
        fx.homeTeamId,
        {
          fixtureId: fx.id,
          gameweekId: 0,
          kickoffTime: null,
          opponent: { id: fx.awayTeamId, code: 0, shortName: "" },
          isHome: true,
          difficulty: 3,
        },
        teamMap,
        averages
      );

      const w = mkt.hasPinnacle ? 1.0 : 0.65;
      const homeAttRatio = clamp(mkt.homeExpectedGoals / Math.max(0.4, modelHome.lambdaFor), 0.62, 1.58);
      const awayAttRatio = clamp(mkt.awayExpectedGoals / Math.max(0.4, modelHome.lambdaAgainst), 0.62, 1.58);

      // Split each match residual equally between attacking side & opposing defence
      const hAttDelta = 0.5 * Math.log(homeAttRatio);
      const aDefDelta = -0.5 * Math.log(homeAttRatio);
      const aAttDelta = 0.5 * Math.log(awayAttRatio);
      const hDefDelta = -0.5 * Math.log(awayAttRatio);

      attLogSum.set(fx.homeTeamId, (attLogSum.get(fx.homeTeamId) ?? 0) + hAttDelta * w);
      attCount.set(fx.homeTeamId, (attCount.get(fx.homeTeamId) ?? 0) + w);
      defLogSum.set(fx.awayTeamId, (defLogSum.get(fx.awayTeamId) ?? 0) + aDefDelta * w);
      defCount.set(fx.awayTeamId, (defCount.get(fx.awayTeamId) ?? 0) + w);

      attLogSum.set(fx.awayTeamId, (attLogSum.get(fx.awayTeamId) ?? 0) + aAttDelta * w);
      attCount.set(fx.awayTeamId, (attCount.get(fx.awayTeamId) ?? 0) + w);
      defLogSum.set(fx.homeTeamId, (defLogSum.get(fx.homeTeamId) ?? 0) + hDefDelta * w);
      defCount.set(fx.homeTeamId, (defCount.get(fx.homeTeamId) ?? 0) + w);
    }
  }

  // Optional zero-cost ClubElo multi-season anchor
  let meanElo = 0;
  let eloN = 0;
  if (clubEloByTeamId) {
    for (const entry of Object.values(clubEloByTeamId)) {
      if (Number.isFinite(entry.elo) && entry.elo > 1000) {
        meanElo += entry.elo;
        eloN += 1;
      }
    }
    if (eloN > 0) meanElo /= eloN;
  }

  for (const [tid, profile] of teamMap.entries()) {
    const aN = attCount.get(tid) ?? 0;
    const dN = defCount.get(tid) ?? 0;
    // Shrink single-match market residuals conservatively so 1 easy/tough GW0 matchup
    // informs multi-GW strength without over-extrapolating across GW+1..GW+38!
    const mktPriorN = eloN >= 10 ? 1.65 : 1.85;
    const mktAttFactor =
      aN > 0
        ? clamp(Math.exp((attLogSum.get(tid)! / (aN + mktPriorN)) * 0.72), 0.89, 1.13)
        : 1;
    const mktDefFactor =
      dN > 0
        ? clamp(Math.exp((defLogSum.get(tid)! / (dN + mktPriorN)) * 0.64), 0.89, 1.12)
        : 1;

    let eloAttFactor = 1;
    let eloDefFactor = 1;
    const eloEntry = clubEloByTeamId?.[tid];
    if (eloN >= 10 && eloEntry && Number.isFinite(eloEntry.elo)) {
      const z = clamp((eloEntry.elo - meanElo) / 140, -1.6, 1.6);
      eloAttFactor = clamp(1 + z * 0.045, 0.93, 1.08);
      eloDefFactor = clamp(1 + z * 0.045, 0.93, 1.08);
    }

    const totAtt = clamp(mktAttFactor * eloAttFactor, 0.88, 1.15);
    const totDef = clamp(mktDefFactor * eloDefFactor, 0.88, 1.13);
    if (Math.abs(totAtt - 1) > 0.002 || Math.abs(totDef - 1) > 0.002) {
      profile.strengthAttackHome = Math.round(profile.strengthAttackHome * totAtt);
      profile.strengthAttackAway = Math.round(profile.strengthAttackAway * totAtt);
      profile.strengthDefHome = Math.round(profile.strengthDefHome * totDef);
      profile.strengthDefAway = Math.round(profile.strengthDefAway * totDef);
      if (typeof profile.baselineGf === "number") {
        profile.baselineGf = round3(clamp(profile.baselineGf * totAtt, 0.78, 2.45));
      }
      if (typeof profile.baselineGa === "number") {
        profile.baselineGa = round3(clamp(profile.baselineGa / totDef, 0.62, 2.45));
      }
    }
  }

  return computeLeagueStrengthAverages(teamMap.values());
}

function fixtureGoalLambdas(
  teamId: number,
  fixture: NextFixture,
  teamMap: ReadonlyMap<number, TeamStrengthProfile>,
  averages: LeagueStrengthAverages,
  matchContextByTeamGw?: Readonly<Record<string, MatchContextTag>>,
  marketFixturesById?: Readonly<Record<number, MarketFixtureCalibration>>
): {
  lambdaFor: number;
  lambdaAgainst: number;
  marketCsProb?: number;
  marketWinProb?: number;
} {
  const fdrLevel = clamp(Math.round(finiteOr(fixture.difficulty, 3)), 1, 5);
  const fdrFallback = FDR_LAMBDA[fdrLevel] ?? FDR_LAMBDA[3]!;

  const team = teamMap.get(teamId);
  const opp = teamMap.get(fixture.opponent.id);
  const safeAvgAttH = averages.attackHome > 0 ? averages.attackHome : 1160;
  const safeAvgAttA = averages.attackAway > 0 ? averages.attackAway : 1160;
  const safeAvgDefH = averages.defHome > 0 ? averages.defHome : 1160;
  const safeAvgDefA = averages.defAway > 0 ? averages.defAway : 1160;

  if (!hasPositiveTeamStrength(team) || !hasPositiveTeamStrength(opp)) {
    return {
      lambdaFor: fdrFallback.forGoals,
      lambdaAgainst: fdrFallback.againstGoals,
    };
  }

  const isHome = fixture.isHome;
  const teamAttackRatio = isHome
    ? team.strengthAttackHome / safeAvgAttH
    : team.strengthAttackAway / safeAvgAttA;
  const oppDefRatio = isHome
    ? safeAvgDefA / Math.max(760, opp.strengthDefAway)
    : safeAvgDefH / Math.max(760, opp.strengthDefHome);

  const oppAttackRatio = isHome
    ? opp.strengthAttackAway / safeAvgAttA
    : opp.strengthAttackHome / safeAvgAttH;
  const teamDefRatio = isHome
    ? safeAvgDefH / Math.max(760, team.strengthDefHome)
    : safeAvgDefA / Math.max(760, team.strengthDefAway);

  const leagueHomeGoals =
    typeof averages.leagueHomeGoals === "number" &&
    Number.isFinite(averages.leagueHomeGoals) &&
    averages.leagueHomeGoals > 0
      ? averages.leagueHomeGoals
      : HOME_BASELINE_GOALS;
  const leagueAwayGoals =
    typeof averages.leagueAwayGoals === "number" &&
    Number.isFinite(averages.leagueAwayGoals) &&
    averages.leagueAwayGoals > 0
      ? averages.leagueAwayGoals
      : AWAY_BASELINE_GOALS;

  const strengthFor =
    (isHome ? leagueHomeGoals : leagueAwayGoals) *
    Math.pow(Math.max(0.22, teamAttackRatio * oppDefRatio), STRENGTH_EXPONENT);
  const strengthAgainst =
    (isHome ? leagueAwayGoals : leagueHomeGoals) *
    Math.pow(Math.max(0.22, oppAttackRatio * teamDefRatio), STRENGTH_EXPONENT);

  // Decay static FPL FDR blending to 0 once clubs have played >= 6 matches so deceptive
  // official FDR colours (e.g. leaky big-name clubs) never distort live xG/xGC reality.
  const minPlayed = Math.min(team.played ?? 10, opp.played ?? 10);
  const earlySeasonScale = clamp((6 - minPlayed) / 6, 0, 1);
  const fdrWeight =
    earlySeasonScale * (fdrLevel >= 5 ? 0.22 : fdrLevel === 4 ? 0.12 : 0.05);
  const clubWeight = 1 - fdrWeight;

  let lambdaFor = clamp(
    clubWeight * strengthFor + fdrWeight * fdrFallback.forGoals,
    0.42,
    3.3
  );
  let lambdaAgainst = clamp(
    clubWeight * strengthAgainst + fdrWeight * fdrFallback.againstGoals,
    0.42,
    3.3
  );

  // Zero-Cost Late-Season Motivation (`GW >= 33` — final 6 Gameweeks):
  // High-stakes clubs pushing for the title/Europe/survival raise urgency while mathematically
  // safe "on the beach" mid-table clubs concede more loosely in May.
  if (fixture.gameweekId !== null && fixture.gameweekId >= 33) {
    const runInScale = clamp((fixture.gameweekId - 32) / 4, 0.45, 1.0);
    const teamMot = team.lateSeasonMotivation ?? "neutral";
    const oppMot = opp.lateSeasonMotivation ?? "neutral";
    if (
      teamMot === "title_push" ||
      teamMot === "relegation_fight" ||
      teamMot === "euro_push"
    ) {
      lambdaFor *= 1 + 0.035 * runInScale;
      lambdaAgainst *= 1 - 0.025 * runInScale;
    }
    if (
      oppMot === "title_push" ||
      oppMot === "relegation_fight" ||
      oppMot === "euro_push"
    ) {
      lambdaAgainst *= 1 + 0.035 * runInScale;
      lambdaFor *= 1 - 0.025 * runInScale;
    }
    if (oppMot === "beach_mode") {
      lambdaFor *= 1 + 0.065 * runInScale;
    }
    if (teamMot === "beach_mode") {
      lambdaAgainst *= 1 + 0.06 * runInScale;
    }
  }

  // Optional Admin Match Context / Market Odds Calibration (strictly GW-scoped)
  if (matchContextByTeamGw && fixture.gameweekId !== null) {
    const ownTag = matchContextByTeamGw[`${teamId}:${fixture.gameweekId}`];
    const oppTag = matchContextByTeamGw[`${fixture.opponent.id}:${fixture.gameweekId}`];
    if (ownTag === "heavy_favorite") {
      lambdaFor *= 1.12;
      lambdaAgainst *= 0.86;
    }
    if (oppTag === "heavy_favorite") {
      lambdaFor *= 0.86;
      lambdaAgainst *= 1.12;
    }
    if (ownTag === "high_scoring_game" || oppTag === "high_scoring_game") {
      lambdaFor *= 1.1;
      lambdaAgainst *= 1.1;
    }
    if (ownTag === "tight_low_scoring" || oppTag === "tight_low_scoring") {
      lambdaFor *= 0.88;
      lambdaAgainst *= 0.86;
    }
    if (ownTag === "must_win_motivation") {
      lambdaFor *= 1.07;
      lambdaAgainst *= 0.94;
    }
    if (oppTag === "must_win_motivation") {
      lambdaAgainst *= 1.07;
      lambdaFor *= 0.94;
    }
    if (ownTag === "european_sandwich") {
      lambdaFor *= 0.97;
    }
    if (oppTag === "european_sandwich") {
      lambdaFor *= 1.03;
    }
    if (ownTag === "rotated_dead_rubber") {
      lambdaFor *= 0.92;
      lambdaAgainst *= 1.14;
    }
    if (oppTag === "rotated_dead_rubber") {
      lambdaFor *= 1.14;
      lambdaAgainst *= 0.92;
    }
  }

  // Anchor directly on sharp Bookmaker Market Odds (Pinnacle / sharp EU consensus) when available!
  // Blending ~78% sharp market expected goals + ~22% iterative xG model outperforms either alone.
  let marketCsProb: number | undefined;
  let marketWinProb: number | undefined;
  const mkt = marketFixturesById?.[fixture.fixtureId];
  if (mkt) {
    const mktFor = fixture.isHome ? mkt.homeExpectedGoals : mkt.awayExpectedGoals;
    const mktAgainst = fixture.isHome ? mkt.awayExpectedGoals : mkt.homeExpectedGoals;
    const mktW = mkt.hasPinnacle ? 0.78 : 0.62;
    lambdaFor = mktW * mktFor + (1 - mktW) * lambdaFor;
    lambdaAgainst = mktW * mktAgainst + (1 - mktW) * lambdaAgainst;
    marketCsProb = fixture.isHome ? mkt.homeCleanSheetProb : mkt.awayCleanSheetProb;
    marketWinProb = fixture.isHome ? mkt.homeWinProb : mkt.awayWinProb;
  }

  return {
    lambdaFor: clamp(lambdaFor, 0.36, 3.6),
    lambdaAgainst: clamp(lambdaAgainst, 0.36, 3.6),
    ...(marketCsProb !== undefined ? { marketCsProb } : {}),
    ...(marketWinProb !== undefined ? { marketWinProb } : {}),
  };
}

const SHORT_MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

export type ParsedNewsReturnInfo = {
  kind: "suspended_until" | "expected_back" | "indefinite" | "none";
  returnUtcMs: number | null;
};

/**
 * Resolves a club's neutral-venue baseline expected goals scored per match
 * (`~0.92..2.05`, league mean `1.41`) so match attack multipliers measure how
 * favourable a fixture is relative to the player's own club environment without
 * double-counting club strength already embedded in `xG/90` and `xA/90`.
 */
export function resolveTeamBaselineGf(
  teamProfile: TeamStrengthProfile | undefined,
  averages: LeagueStrengthAverages
): number {
  if (
    teamProfile &&
    typeof teamProfile.baselineGf === "number" &&
    Number.isFinite(teamProfile.baselineGf) &&
    teamProfile.baselineGf > 0
  ) {
    return clamp(teamProfile.baselineGf, 0.92, 2.05);
  }
  if (hasPositiveTeamStrength(teamProfile)) {
    const safeAvgAttH = averages.attackHome > 0 ? averages.attackHome : 1160;
    const safeAvgAttA = averages.attackAway > 0 ? averages.attackAway : 1160;
    const derived =
      0.5 * HOME_BASELINE_GOALS * (teamProfile.strengthAttackHome / safeAvgAttH) +
      0.5 * AWAY_BASELINE_GOALS * (teamProfile.strengthAttackAway / safeAvgAttA);
    return clamp(derived, 0.92, 2.05);
  }
  return MATCH_BASELINE_GOALS;
}

/**
 * Parses official FPL status/news calendar return dates (`"Suspended until 5 Dec"`,
 * `"Expected back 20 Dec"`, `"Unknown return date"`, `"Suspended indefinitely"`),
 * inferring the correct Aug..May Premier League season year deterministically.
 */
export function parseFplNewsReturnInfo(
  news: string | null | undefined,
  referenceTimeMs: number = Date.now()
): ParsedNewsReturnInfo {
  const clean = typeof news === "string" ? news.trim() : "";
  if (clean.length === 0) {
    return { kind: "none", returnUtcMs: null };
  }
  const lower = clean.toLowerCase();
  if (
    lower.includes("suspended indefinitely") ||
    lower.includes("unknown return date")
  ) {
    return { kind: "indefinite", returnUtcMs: null };
  }

  const suspMatch = lower.match(/suspended until\s+(\d{1,2})\s+([a-z]{3})/i);
  const backMatch = suspMatch
    ? null
    : lower.match(/expected back\s+(\d{1,2})\s+([a-z]{3})/i);
  const match = suspMatch ?? backMatch;
  if (!match?.[1] || !match[2]) {
    return { kind: "none", returnUtcMs: null };
  }

  const day = Number(match[1]);
  const monIdx = SHORT_MONTH_INDEX[match[2].toLowerCase()];
  if (!Number.isInteger(day) || day < 1 || day > 31 || monIdx === undefined) {
    return { kind: "none", returnUtcMs: null };
  }

  const safeRef = Number.isFinite(referenceTimeMs) ? referenceTimeMs : Date.now();
  const refDate = new Date(safeRef);
  const refMonth1 = refDate.getUTCMonth() + 1;
  const seasonStartYear =
    refMonth1 >= 7 ? refDate.getUTCFullYear() : refDate.getUTCFullYear() - 1;

  let year = monIdx >= 6 ? seasonStartYear : seasonStartYear + 1;
  let utcMs = Date.UTC(year, monIdx, day, 0, 0, 0);
  if (utcMs < safeRef - 45 * 86_400_000) {
    year += 1;
    utcMs = Date.UTC(year, monIdx, day, 0, 0, 0);
  }

  return {
    kind: suspMatch ? "suspended_until" : "expected_back",
    returnUtcMs: utcMs,
  };
}

function resolveEarliestKickoffMs(
  gwFixtures: ReadonlyArray<NextFixture>,
  refMs: number,
  gwOffset: number
): number {
  let earliest: number | null = null;
  for (const fx of gwFixtures) {
    if (!fx.kickoffTime) continue;
    const parsed = Date.parse(fx.kickoffTime);
    if (Number.isFinite(parsed) && (earliest === null || parsed < earliest)) {
      earliest = parsed;
    }
  }
  return earliest ?? refMs + gwOffset * 7 * 86_400_000;
}

/**
 * Resolves a player's per-Gameweek availability factor (`0..1`), preventing
 * 1-match suspensions or minor 75%/50% knocks from freezing projections at
 * zero or discounted rates across the entire multi-GW horizon.
 */
export function resolveGwAvailabilityFactor(
  input: XptsPlayerInput,
  gwId: number | null,
  gwFixtures: ReadonlyArray<NextFixture>
): number {
  const ov = input.availabilityOverride;
  if (ov && gwId !== null && gwId === ov.gwId) {
    if (ov.status === "ruled_out") return 0;
    if (ov.status === "doubt_50") {
      if (input.status === "i" || input.status === "s" || input.status === "u") {
        return 0;
      }
      return 0.5;
    }
    if (ov.status === "limited_mins") {
      if (input.status === "i" || input.status === "s" || input.status === "u") {
        return 0;
      }
      return 0.78;
    }
    if (ov.status === "european_rest") {
      if (input.status === "i" || input.status === "s" || input.status === "u") {
        return 0;
      }
      return 0.55;
    }
    if (ov.status === "confirmed_fit") {
      if (input.status === "s" || input.status === "u") {
        return 0;
      }
      return 0.98;
    }
  }

  if (
    input.status === "a" &&
    (input.chanceOfPlaying === null || input.chanceOfPlaying >= 100)
  ) {
    return 1;
  }
  if (input.status === "u") {
    return 0;
  }

  const openGw = input.openGameweekId ?? gwId ?? 1;
  const gwOffset = Math.max(0, (gwId ?? openGw) - openGw);
  const refMs =
    typeof input.referenceTimeMs === "number" &&
    Number.isFinite(input.referenceTimeMs)
      ? input.referenceTimeMs
      : Date.now();
  const earliestKickoffMs = resolveEarliestKickoffMs(
    gwFixtures,
    refMs,
    gwOffset
  );
  const parsedNews = parseFplNewsReturnInfo(input.news, refMs);

  if (input.status === "s") {
    if (parsedNews.kind === "indefinite") return 0;
    if (
      parsedNews.kind === "suspended_until" &&
      parsedNews.returnUtcMs !== null
    ) {
      return earliestKickoffMs >= parsedNews.returnUtcMs ? 1 : 0;
    }
    const banGws = Math.max(0, finiteOr(input.redCards, 0)) > 0 ? 2 : 1;
    return gwOffset >= banGws ? 0.95 : 0;
  }

  if (input.status === "i") {
    // Keep immediate open GW conservative at 0 whenever FPL red-flags an injury
    if (gwOffset === 0) return 0;
    if (
      parsedNews.kind === "expected_back" &&
      parsedNews.returnUtcMs !== null &&
      earliestKickoffMs >= parsedNews.returnUtcMs
    ) {
      const weeksSinceReturn = Math.floor(
        (earliestKickoffMs - parsedNews.returnUtcMs) / (6 * 86_400_000)
      );
      if (weeksSinceReturn <= 0) return 0.72;
      if (weeksSinceReturn === 1) return 0.9;
      return 1;
    }
    return 0;
  }

  if (
    input.status === "d" ||
    (input.chanceOfPlaying !== null &&
      input.chanceOfPlaying > 0 &&
      input.chanceOfPlaying < 100)
  ) {
    if (gwOffset === 0 && input.chanceOfPlaying === 0) {
      return 0;
    }
    if (
      parsedNews.kind === "expected_back" &&
      parsedNews.returnUtcMs !== null &&
      earliestKickoffMs < parsedNews.returnUtcMs
    ) {
      return 0;
    }
    const baseCop = clamp((input.chanceOfPlaying ?? 75) / 100, 0.15, 1);
    if (gwOffset === 0) return baseCop;
    return clamp(baseCop + gwOffset * 0.24, baseCop, 1);
  }

  if (input.chanceOfPlaying === 0) {
    if (gwOffset === 0) return 0;
    if (
      parsedNews.kind === "expected_back" &&
      parsedNews.returnUtcMs !== null &&
      earliestKickoffMs >= parsedNews.returnUtcMs
    ) {
      return 0.72;
    }
    return 0;
  }
  return 1;
}

/**
 * Computes per-club, per-Gameweek teammate absence profiles so that when a club's
 * #1 penalty taker or key attacker (`>=15%` club xGI) is ruled out (`avail <= 0.15`),
 * backup penalty takers (`penaltiesOrder === 2`) automatically inherit penalty equity
 * and fit club attackers receive a bounded attacking share lift (`<= 1.07x`).
 */
export function computeClubAbsenceProfiles(
  players: ReadonlyArray<ClubAbsenceInput>,
  openGwId: number,
  endGwId: number = openGwId + 5
): Map<number, ClubAbsenceProfile> {
  const byTeam = new Map<number, ClubAbsenceInput[]>();
  for (const p of players) {
    let list = byTeam.get(p.teamId);
    if (!list) {
      list = [];
      byTeam.set(p.teamId, list);
    }
    list.push(p);
  }

  const profiles = new Map<number, ClubAbsenceProfile>();
  const safeEnd = Math.max(openGwId, endGwId);

  for (const [teamId, roster] of byTeam) {
    let clubAttXgi = 0;
    let pen1: ClubAbsenceInput | null = null;
    for (const p of roster) {
      if (p.positionId >= 3 && p.minutes >= 90) {
        clubAttXgi += Math.max(0, p.expectedGoals) + Math.max(0, p.expectedAssists);
      }
      if (p.penaltiesOrder === 1) {
        if (!pen1 || p.minutes > pen1.minutes) {
          pen1 = p;
        }
      }
    }

    const keyAttackers =
      clubAttXgi >= 4
        ? roster.filter((p) => {
            if (p.positionId < 3 || p.minutes < 240) return false;
            const share =
              (Math.max(0, p.expectedGoals) + Math.max(0, p.expectedAssists)) /
              clubAttXgi;
            return share >= 0.15;
          })
        : [];

    const byGw: Record<number, ClubAbsenceGwImpact> = {};
    let anyImpact = false;

    const availInGw = (p: ClubAbsenceInput, gw: number): number => {
      const fxs = p.nextFixtures.filter((fx) => fx.gameweekId === gw);
      if (fxs.length === 0) return 1;
      const stubInput: XptsPlayerInput = {
        positionId: p.positionId,
        teamId: p.teamId,
        status: p.status,
        chanceOfPlaying: p.chanceOfPlaying,
        minutes: p.minutes,
        starts: 0,
        teamFinishedFixtures: 1,
        form: null,
        formSpark: [null, null, null, null, null],
        goalsScored: 0,
        assists: 0,
        expectedGoals: p.expectedGoals,
        expectedAssists: p.expectedAssists,
        defcon: 0,
        saves: 0,
        bonus: 0,
        yellowCards: 0,
        redCards: p.redCards ?? 0,
        penaltiesOrder: p.penaltiesOrder,
        nextFixtures: p.nextFixtures,
        news: p.news,
        openGameweekId: p.openGameweekId ?? openGwId,
        referenceTimeMs: p.referenceTimeMs,
        availabilityOverride: p.availabilityOverride,
      };
      let best = 0;
      for (const fx of fxs) {
        const av = resolveGwAvailabilityFactor(stubInput, gw, [fx]);
        if (av > best) best = av;
      }
      return best;
    };

    for (let gw = openGwId; gw <= safeEnd; gw += 1) {
      const pen1Out = pen1 !== null && availInGw(pen1, gw) <= 0.15;
      let missingAttShare = 0;
      if (clubAttXgi >= 4) {
        for (const att of keyAttackers) {
          if (availInGw(att, gw) <= 0.15) {
            missingAttShare +=
              (Math.max(0, att.expectedGoals) + Math.max(0, att.expectedAssists)) /
              clubAttXgi;
          }
        }
      }
      missingAttShare = clamp(missingAttShare, 0, 0.4);
      if (pen1Out || missingAttShare > 0.12) {
        byGw[gw] = { pen1Out, missingAttShare: round3(missingAttShare) };
        anyImpact = true;
      }
    }

    if (anyImpact) {
      profiles.set(teamId, { byGw });
    }
  }

  return profiles;
}

/**
 * Computes the first Gameweek ID (`openGwId..maxGwId`) in which a suspended or
 * injured player is projected to be eligible again (`null` when departed or unknown).
 */
export function resolvePlayerReturnFromGw(
  input: XptsPlayerInput,
  openGwId: number,
  maxGwId = 38
): number | null {
  if (
    input.status === "a" &&
    (input.chanceOfPlaying === null || input.chanceOfPlaying > 0)
  ) {
    return openGwId;
  }
  if (input.status === "d" && (input.chanceOfPlaying ?? 75) > 0) {
    return openGwId;
  }
  if (input.status === "u") {
    return null;
  }

  const scopedInput: XptsPlayerInput = {
    ...input,
    openGameweekId: input.openGameweekId ?? openGwId,
  };
  for (let gw = openGwId; gw <= maxGwId; gw += 1) {
    const fxs = scopedInput.nextFixtures.filter((fx) => fx.gameweekId === gw);
    const factor = resolveGwAvailabilityFactor(scopedInput, gw, fxs);
    if (factor > 0) {
      return gw;
    }
  }
  return null;
}

type InternalCalibration = {
  profile: PlayerTacticalProfile;
  calibratedXg90: number;
  calibratedNpxg90: number;
  calibratedPenXg90: number;
  calibratedXa90: number;
  calibratedDefcon90: number;
  calibratedBonus90: number;
  baseStartProb: number;
  baseRole60: number;
  baseRoleSub: number;
  earlySubRate: number;
  full90Given60Rate: number;
  earlyStartMins: number;
  start60Mins: number;
  cameoMins: number;
  trailingZeros: number;
  rawStartRatio: number;
  isReturningStar: boolean;
  isLongLayoffReturnee: boolean;
  returnedViaStart: boolean;
  isSingleRestCameoIronman: boolean;
  isRotationSlip: boolean;
  isRecentlyReturnedRegular: boolean;
  returnedLast2Started: boolean;
  baseStartBeforeDnp: number;
  baseRole60BeforeSlip: number;
  baseRoleSubBeforeSlip: number;
  p60Base: number;
  pSubBase: number;
  startRatio: number;
  avgMinsPerStart: number;
  expectedStartMins: number;
  comparableDefStarts: number;
  comparableDefHits: number;
};

/**
 * Infers a player's personal minimum-start-minutes threshold (`[46, 60]`) by
 * cross-referencing official FPL `starts` (`K`) against `gwHistory` match minutes.
 *
 * A player subbed off around `51..59` minutes across consecutive starts has their
 * true shortest start preserved as `"start"`, while `<= 45` minute appearances /
 * bench cameos remain `"sub"`. Falls back to `60` when `gwHistory` is absent.
 */
export function resolvePlayerPersonalStartThreshold(
  starts: number | null | undefined,
  gwHistory: ReadonlyArray<PlayerGwHistoryPoint> | undefined
): number {
  const safeK = Math.max(0, Math.round(finiteOr(starts, 0)));
  if (!gwHistory || gwHistory.length === 0 || safeK <= 0) {
    return 60;
  }
  const appMins = gwHistory
    .map((h) => Math.max(0, finiteOr(h.minutes, 0)))
    .filter((m) => m > 0)
    .sort((a, b) => b - a);
  if (appMins.length === 0) {
    return 60;
  }
  if (safeK >= appMins.length) {
    const minApp = appMins[appMins.length - 1]!;
    return clamp(minApp, 46, 60);
  }
  const kthMin = appMins[safeK - 1]!;
  const nextSubMin = appMins[safeK]!;
  const rawCutoff = kthMin > nextSubMin ? kthMin : kthMin + 1;
  return clamp(rawCutoff, 46, 60);
}

function calibratePlayerSkillsAndRole(
  input: XptsPlayerInput,
  teamBaselineGf: number = MATCH_BASELINE_GOALS,
  teamMap?: ReadonlyMap<number, TeamStrengthProfile>,
  averages?: LeagueStrengthAverages
): InternalCalibration {
  const posId = input.positionId;
  const safeMinutes = Math.max(0, finiteOr(input.minutes, 0));
  const safeStarts = Math.max(0, finiteOr(input.starts, 0));
  const safeTeamFinished = Math.max(0, finiteOr(input.teamFinishedFixtures, 0));
  const finished = Math.max(1, safeTeamFinished);
  const hasMidSeasonEligible =
    typeof input.eligibleClubFixtures === "number" &&
    Number.isFinite(input.eligibleClubFixtures) &&
    input.eligibleClubFixtures >= 0 &&
    input.eligibleClubFixtures < safeTeamFinished;
  const effectiveFinished = hasMidSeasonEligible
    ? Math.max(1, safeStarts, Math.max(3, input.eligibleClubFixtures!))
    : finished;
  const nineties = safeMinutes / 90;
  const formVal = finiteOr(input.form, 0);
  const lastGwPts =
    typeof input.eventPoints === "number" && Number.isFinite(input.eventPoints)
      ? input.eventPoints
      : null;

  const isFullyAvailable =
    input.status === "a" &&
    (input.chanceOfPlaying === null || input.chanceOfPlaying >= 100);
  const availFactor = isFullyAvailable
    ? 1
    : input.status === "i" ||
        input.status === "s" ||
        input.status === "u" ||
        input.chanceOfPlaying === 0
      ? 0
      : clamp((input.chanceOfPlaying ?? 75) / 100, 0, 1);

  const safeXg = Math.max(0, finiteOr(input.expectedGoals, 0));
  const safeXa = Math.max(0, finiteOr(input.expectedAssists, 0));
  const safeGoals = Math.max(0, finiteOr(input.goalsScored, 0));
  const safeAssists = Math.max(0, finiteOr(input.assists, 0));
  const safeDefcon = Math.max(0, finiteOr(input.defcon, 0));
  const safeBonus = Math.max(0, finiteOr(input.bonus, 0));
  const safeYellows = Math.max(0, finiteOr(input.yellowCards, 0));

  // Position-specific Opta xG -> Goal & Opta xA -> FPL Assist calibration:
  // Avoids taxing forwards for defender set-piece header misses while capturing
  // real FPL fantasy assists (penalties won, rebounds, deflections) omitted by Opta xA.
  const posXgConv = POS_XG_CONVERSION[posId] ?? 0.96;
  const posXaConv = POS_XA_TO_FPL_ASSIST[posId] ?? 1.22;
  const seasonExpectedGoals = safeXg * posXgConv;
  const assistActualWeight = posId === 4 ? 0.26 : 0.16;
  const blendedSeasonAssists =
    (1 - assistActualWeight) * (safeXa * posXaConv) +
    assistActualWeight * safeAssists;

  // Club & market-price scaled positional priors + set-piece & FPL role intelligence
  const clubPriorScale = clamp(
    teamBaselineGf / MATCH_BASELINE_GOALS,
    0.76,
    1.28
  );
  const pricePriors = resolvePriceScaledAttackPriors(
    posId,
    input.nowCost,
    clubPriorScale
  );
  const creatRank = input.rawSignals?.creativityRankType ?? null;
  const threatRank = input.rawSignals?.threatRankType ?? null;
  const cornersOrder = input.rawSignals?.cornersOrder ?? null;
  const freekicksOrder = input.rawSignals?.freekicksOrder ?? null;

  const priceM =
    typeof input.nowCost === "number" && Number.isFinite(input.nowCost)
      ? input.nowCost / 10
      : 6.0;
  // Mid/budget players who take set pieces or rank top-25 in Threat/Creativity aren't fully priced
  // by `nowCost`, whereas £9.5m+ premiums already bake those roles into their price prior.
  const rolePriorRoom = clamp((10.0 - priceM) / 4.5, 0.2, 1.0);

  const fkXgPrior =
    posId >= 3 && freekicksOrder === 1 ? 0.018 * rolePriorRoom : 0;
  const setPieceXaPrior =
    posId >= 3
      ? (cornersOrder === 1
          ? 0.034
          : cornersOrder === 2
            ? 0.014
            : 0) *
          rolePriorRoom +
        (freekicksOrder === 1 ? 0.012 * rolePriorRoom : 0)
      : 0;
  const fplThreatPrior =
    posId >= 3 && threatRank !== null && threatRank > 0 && threatRank <= 25
      ? clamp((26 - threatRank) / 25, 0, 1) *
        (posId === 4 ? 0.038 : 0.032) *
        rolePriorRoom
      : 0;
  const fplCreatPrior =
    posId >= 3 && creatRank !== null && creatRank > 0 && creatRank <= 25
      ? clamp((26 - creatRank) / 25, 0, 1) * 0.028 * rolePriorRoom
      : 0;

  // 1. Pre-compute OOP tactical role, MID/DEF penalty-vs-open-play decomposition,
  //    opponent-adjusted Huber EWMA & exact rolling last-5-GW window
  const fullHistory = input.gwHistory ?? [];
  const appearances = fullHistory.filter((row) => row.minutes >= 1);

  // Decompose #1 penalty takers (MID/DEF with low open-play median AND FWD with
  // penalty-spike matches) into repeatable open-play `npxG` + shrunk sustainable penalty
  // equity (`penXg`), preventing penalty spikes from double-counting or scaling by open-play
  // fixture multipliers (`^0.96` instead of `^0.45`).
  let medMatchXg = 0;
  if (input.penaltiesOrder === 1 && posId >= 2 && appearances.length >= 5) {
    const sortedMatchXgs = appearances
      .map((a) => Math.max(0, a.expectedGoals))
      .sort((a, b) => a - b);
    medMatchXg = sortedMatchXgs[Math.floor(sortedMatchXgs.length / 2)] ?? 0;
  }
  const hasMidPenDecomp =
    input.penaltiesOrder === 1 &&
    posId <= 3 &&
    appearances.length >= 5 &&
    medMatchXg <= 0.24;
  const hasFwdPenDecomp =
    input.penaltiesOrder === 1 &&
    posId === 4 &&
    appearances.length >= 5;
  const hasPenDecomp = hasMidPenDecomp || hasFwdPenDecomp;

  const inferMatchPenalty = (
    app: PlayerGwHistoryPoint
  ): { penXg: number; penGoals: number } => {
    if (!hasPenDecomp) return { penXg: 0, penGoals: 0 };
    const rawXg = Math.max(0, app.expectedGoals);
    const excess = rawXg - medMatchXg;
    if (hasMidPenDecomp) {
      if (rawXg >= 1.54 && excess >= 1.25 && app.goals >= 2) {
        return {
          penXg: clamp(
            1.57,
            0,
            Math.max(0, rawXg - Math.min(0.08, medMatchXg * 0.4))
          ),
          penGoals: 2,
        };
      }
      if (
        rawXg >= 0.77 &&
        excess >= 0.5 &&
        (app.goals >= 1 || app.points <= 0)
      ) {
        return {
          penXg: clamp(
            0.785,
            0,
            Math.max(0, rawXg - Math.min(0.05, medMatchXg * 0.4))
          ),
          penGoals: app.goals >= 1 ? 1 : 0,
        };
      }
      return { penXg: 0, penGoals: 0 };
    }

    // Forward #1 penalty taker: conservative spike extraction preserving genuine open-play volume
    if (rawXg >= 2.05 && excess >= 1.48 && app.goals >= 2) {
      return {
        penXg: clamp(1.57, 0, Math.max(0, rawXg - Math.min(0.35, medMatchXg * 0.7))),
        penGoals: 2,
      };
    }
    if (
      rawXg >= Math.max(1.22, medMatchXg + 0.78) &&
      (app.goals >= 1 || app.points <= 0)
    ) {
      return {
        penXg: clamp(0.785, 0, Math.max(0, rawXg - Math.min(0.28, medMatchXg * 0.6))),
        penGoals: app.goals >= 1 ? 1 : 0,
      };
    }
    return { penXg: 0, penGoals: 0 };
  };

  // Omit generic `+0.095` penalty prior from open-play prior whenever `hasPenDecomp`
  // models sustainable penalty equity separately (zero double-counting).
  const penXgPrior = hasPenDecomp
    ? 0
    : input.penaltiesOrder === 1
      ? 0.095
      : 0;

  const priorXg = pricePriors.priorXg + penXgPrior + fkXgPrior + fplThreatPrior;
  const priorXa = pricePriors.priorXa + setPieceXaPrior + fplCreatPrior;
  const priorDefcon = POS_PRIOR_DEFCON90[posId] ?? 4.0;

  const resolveHistOppAdj = (row: PlayerGwHistoryPoint): number => {
    if (!teamMap || !averages || typeof row.opponentId !== "number") return 1;
    const opp = teamMap.get(row.opponentId);
    if (!opp || !hasPositiveTeamStrength(opp)) return 1;
    const oppDef = row.isHome ? opp.strengthDefAway : opp.strengthDefHome;
    const avgDef = row.isHome ? averages.defAway : averages.defHome;
    if (!(avgDef > 0 && oppDef > 0)) return 1;
    const oppDefWeak = clamp(avgDef / Math.max(760, oppDef), 0.76, 1.32);
    return 1 / Math.pow(oppDefWeak, 0.42);
  };

  // Single-match season Winsorization cap (preserves genuine explosive hauls while trimming freak >1.5 xG spikes)
  const seasonAppXgCap = posId === 4 ? 1.45 : posId === 3 ? 1.15 : 10;
  let oppTaggedApps = 0;
  let rawHistXgSum = 0;
  let rawHistXaSum = 0;
  let oppAdjHistXgSum = 0;
  let oppAdjHistXaSum = 0;
  let totalInferredPenXg = 0;
  let seasonOutlierTrimXg = 0;
  for (const app of appearances) {
    const { penXg } = inferMatchPenalty(app);
    totalInferredPenXg += penXg;
    const appXg = Math.max(0, Math.max(0, app.expectedGoals) - penXg);
    const appXa = Math.max(0, app.expectedAssists);
    if (posId >= 3 && appearances.length >= 6 && appXg > seasonAppXgCap) {
      seasonOutlierTrimXg += (appXg - seasonAppXgCap) * 0.42;
    }
    rawHistXgSum += appXg;
    rawHistXaSum += appXa;
    if (typeof app.opponentId === "number") {
      oppTaggedApps += 1;
    }
    const oppAdj = resolveHistOppAdj(app);
    oppAdjHistXgSum += appXg * oppAdj;
    oppAdjHistXaSum += appXa * oppAdj;
  }

  const seasonInferredPenXg = hasPenDecomp
    ? Math.min(safeXg * (hasFwdPenDecomp ? 0.42 : 1), totalInferredPenXg)
    : 0;
  const rawOpenPlaySeasonXg = Math.max(0, safeXg - seasonInferredPenXg);
  const boundedSeasonTrim = Math.min(
    rawOpenPlaySeasonXg * 0.24,
    seasonOutlierTrimXg
  );
  const seasonOpenPlayExpectedGoals = Math.max(
    0,
    (rawOpenPlaySeasonXg - boundedSeasonTrim) * posXgConv
  );

  // Opponent-adjusted full-season expected attacking volume strictly for attackers
  // (non-OOP defenders have tiny noisy xG samples where opponent-scaling adds variance)
  const hasOppHistory =
    posId >= 3 &&
    oppTaggedApps >= 4 &&
    teamMap !== undefined &&
    averages !== undefined;
  const oppSeasonXgScale =
    hasOppHistory && rawHistXgSum >= 0.4
      ? clamp(oppAdjHistXgSum / rawHistXgSum, 0.88, 1.13)
      : 1;
  const oppSeasonXaScale =
    hasOppHistory && rawHistXaSum >= 0.3
      ? clamp(oppAdjHistXaSum / rawHistXaSum, 0.88, 1.13)
      : 1;
  const oppAdjustedSeasonXg =
    seasonOpenPlayExpectedGoals * (0.38 + 0.62 * oppSeasonXgScale);
  const oppAdjustedSeasonAssists =
    blendedSeasonAssists * (0.38 + 0.62 * oppSeasonXaScale);

  // Single-match Huber caps for attacker EWMA recency (preserves real ceiling while damping freak spikes)
  const ewmaXgCap = posId === 4 ? 1.15 : posId === 3 ? 0.9 : 10;
  const ewmaXaCap = posId === 3 ? 0.56 : posId === 4 ? 0.46 : 10;

  let wNineties = 0;
  let wGoals = 0;
  let wAssists = 0;
  let wDefcon = 0;

  if (appearances.length >= 3) {
    const mLen = appearances.length;
    for (let i = 0; i < mLen; i += 1) {
      const app = appearances[i]!;
      const decay = Math.pow(EWMA_DECAY, mLen - 1 - i);
      const oppAdj = posId >= 3 ? resolveHistOppAdj(app) : 1;
      const { penXg, penGoals } = inferMatchPenalty(app);
      const rawAppXg = Math.max(0, Math.max(0, app.expectedGoals) - penXg);
      const rawAppGoals = Math.max(0, Math.max(0, app.goals) - penGoals);
      const rawAppXa = Math.max(0, app.expectedAssists);
      const dampedXg =
        rawAppXg <= ewmaXgCap
          ? rawAppXg
          : ewmaXgCap + (rawAppXg - ewmaXgCap) * 0.34;
      const dampedXa =
        rawAppXa <= ewmaXaCap
          ? rawAppXa
          : ewmaXaCap + (rawAppXa - ewmaXaCap) * 0.45;

      wNineties += decay * (app.minutes / 90);
      wGoals +=
        decay *
        oppAdj *
        (0.86 * dampedXg * posXgConv +
          0.14 * Math.min(1.5, rawAppGoals));
      wAssists +=
        decay *
        oppAdj *
        ((1 - assistActualWeight) * dampedXa * posXaConv +
          assistActualWeight * Math.min(1.5, Math.max(0, app.assists)));
      wDefcon += decay * Math.max(0, app.defcon);
    }
  }

  // Exact rolling last-5-GW window anchored on latestFinishedGwId (so a player benched
  // for 8 straight weeks never masquerades as "recent" using September match logs!)
  const maxHistGw =
    typeof input.latestFinishedGwId === "number" &&
    Number.isFinite(input.latestFinishedGwId) &&
    input.latestFinishedGwId > 0
      ? Math.trunc(input.latestFinishedGwId)
      : fullHistory.length > 0
        ? fullHistory[fullHistory.length - 1]!.gameweekId
        : Math.max(1, safeTeamFinished);
  const recent5CutoffGw = Math.max(1, maxHistGw - 4);
  const recent5Rows = fullHistory.filter(
    (row) => row.gameweekId >= recent5CutoffGw && row.minutes >= 1
  );
  const recent5Mins = recent5Rows.reduce(
    (sum, r) => sum + Math.max(0, finiteOr(r.minutes, 0)),
    0
  );
  const recent5Xg = recent5Rows.reduce(
    (sum, r) => sum + Math.max(0, finiteOr(r.expectedGoals, 0)),
    0
  );
  const recent5Xa = recent5Rows.reduce(
    (sum, r) => sum + Math.max(0, finiteOr(r.expectedAssists, 0)),
    0
  );
  const recent5Goals = recent5Rows.reduce(
    (sum, r) => sum + Math.max(0, finiteOr(r.goals, 0)),
    0
  );
  const recent5Assists = recent5Rows.reduce(
    (sum, r) => sum + Math.max(0, finiteOr(r.assists, 0)),
    0
  );
  const recent5Xgi = recent5Xg + recent5Xa;
  const recent5ActualGA = recent5Goals + recent5Assists;
  const recent5XgiDelta = recent5Xgi - recent5ActualGA;
  const seasonXgi = safeXg + safeXa;
  const seasonActualGA = safeGoals + safeAssists;
  const seasonXgiDelta = seasonXgi - seasonActualGA;

  // 2. OOP Attacking Defender Detection (`De Cuyper` winger / inverted wing-back profile)
  const rawSeasonXgi90 =
    nineties >= 1.5 ? (safeXg + safeXa) / nineties : priorXg + priorXa;
  const prelimEwmaXgi90 =
    appearances.length >= 3
      ? (wGoals + wAssists + (priorXg + priorXa) * 3.6) / (wNineties + 3.6)
      : rawSeasonXgi90;
  const effectiveRawXgi90 = Math.max(rawSeasonXgi90, prelimEwmaXgi90);

  let oopIndex = 0;
  if (posId === 2 && safeMinutes >= 210) {
    const xgiScore = clamp((effectiveRawXgi90 - 0.14) / 0.24, 0, 1);
    const creatScore =
      creatRank !== null && creatRank > 0 && creatRank <= 25
        ? clamp((26 - creatRank) / 22, 0, 1)
        : 0;
    const threatScore =
      threatRank !== null && threatRank > 0 && threatRank <= 25
        ? clamp((26 - threatRank) / 22, 0, 1)
        : 0;
    const setPieceScore =
      input.penaltiesOrder === 1
        ? 0.35
        : cornersOrder === 1 || freekicksOrder === 1
          ? 0.16
          : 0;
    oopIndex = round2(
      clamp(
        0.52 * xgiScore +
          0.26 * Math.max(creatScore, threatScore) +
          0.14 * ((creatScore + threatScore) / 2) +
          setPieceScore,
        0,
        1
      )
    );
  }
  const isOopAttacker =
    posId === 2 &&
    safeMinutes >= 240 &&
    (oopIndex >= 0.46 || effectiveRawXgi90 >= 0.27);

  // Match-by-match threat & return consistency (`threatConsistency`, empirically +22%..+31% stronger
  // than raw xGI/90 for predicting future multi-GW attacking points — separates steady creators from 1-match spikes)
  const substantiveApps = appearances.filter((row) => row.minutes >= 45);
  const baseConsRate =
    posId === 4 ? 0.48 : posId === 3 ? 0.38 : isOopAttacker ? 0.34 : 0.42;
  let threatHits = 0;
  for (const row of substantiveApps) {
    if (posId >= 3 || isOopAttacker) {
      const matchConvXgi =
        Math.max(0, row.expectedGoals) * posXgConv +
        Math.max(0, row.expectedAssists) * posXaConv;
      const matchGA = Math.max(0, row.goals) + Math.max(0, row.assists);
      if (matchConvXgi >= 0.24 || matchGA >= 1) {
        threatHits += 1;
      }
    } else if (row.points >= 4) {
      threatHits += 1;
    }
  }
  const threatConsistency = round2(
    clamp(
      (threatHits + baseConsRate * 2.0) / (substantiveApps.length + 2.0),
      0.05,
      0.96
    )
  );

  // Level 1 Hierarchical Empirical Bayes: preserve strong Bayesian shrinkage on defenders (whose
  // raw xGI/90 is noisy `r=+0.025`), while letting attackers' real on-pitch xG/xA dominate after 6..10 90s
  // so £6.0-7.4m breakouts aren't dragged down and £9.0m+ cold premiums aren't subsidized forever.
  const baseAttPriorNineties =
    posId <= 2
      ? isOopAttacker
        ? 2.0
        : clamp(4.4 - Math.max(0, nineties - 4) * 0.12, 2.5, 4.4)
      : pricePriors.hasPricePrior
        ? clamp(2.85 - Math.max(0, nineties - 2) * 0.24, 0.6, 2.85)
        : clamp(2.55 - Math.max(0, nineties - 2) * 0.2, 0.6, 2.55);
  const consPriorAdj =
    posId >= 3 && substantiveApps.length >= 4
      ? clamp(1 - (threatConsistency - baseConsRate) * 0.35, 0.84, 1.18)
      : 1;
  const attPriorNineties = baseAttPriorNineties * consPriorAdj;
  const seasonShrunkXg90 =
    (oppAdjustedSeasonXg + priorXg * attPriorNineties) /
    (nineties + attPriorNineties);
  const seasonShrunkXa90 =
    (oppAdjustedSeasonAssists + priorXa * attPriorNineties) /
    (nineties + attPriorNineties);

  // Level 2 Hierarchical EWMA: smooth opponent-adjusted & Huber-damped recency signal anchored on
  // the player's OWN season rate so 1-match spikes never whip-saw projections while genuine 4-6 GW
  // form surges or slumps clearly separate players.
  let ewmaXg90: number | null = null;
  let ewmaXa90: number | null = null;
  let ewmaDefcon90: number | null = null;
  if (appearances.length >= 3) {
    const ewmaPrior = 2.8;
    ewmaXg90 = (wGoals + seasonShrunkXg90 * ewmaPrior) / (wNineties + ewmaPrior);
    ewmaXa90 = (wAssists + seasonShrunkXa90 * ewmaPrior) / (wNineties + ewmaPrior);
    ewmaDefcon90 = (wDefcon + priorDefcon * 2.4) / (wNineties + 2.4);
  }

  // Heavy Empirical-Bayes shrinkage on #1 penalty takers' penalty equity (MID/DEF & FWD)
  // (PL avg ~0.112-0.132 pens/90 * 0.785 xG = 0.088-0.104 scaled by club attacking quality)
  const penPrior90 = hasMidPenDecomp
    ? 0.088 * clamp(clubPriorScale, 0.75, 1.32)
    : hasFwdPenDecomp
      ? 0.104 * clamp(clubPriorScale, 0.78, 1.32)
      : 0;
  const penPriorNineties = hasMidPenDecomp ? 26.0 : 24.0;
  const calibratedPenXg90 = hasPenDecomp
    ? (seasonInferredPenXg + penPrior90 * penPriorNineties) /
      (nineties + penPriorNineties)
    : 0;

  // Same-unit converted baselines for apples-to-apples EWMA form comparisons
  const seasonConvertedXgi90 =
    nineties >= 1.5
      ? (seasonOpenPlayExpectedGoals +
          calibratedPenXg90 * nineties +
          blendedSeasonAssists) /
        nineties
      : priorXg + calibratedPenXg90 + priorXa;

  const recentEwmaXgi90 =
    ewmaXg90 !== null && ewmaXa90 !== null
      ? ewmaXg90 + calibratedPenXg90 + ewmaXa90
      : seasonConvertedXgi90;

  // Bounded Empirical Bayes Finishing Skill Multiplier calibrated against league-scaled xG
  // (single application, zero double-counting, rewards proven high-volume clinical finishers)
  const xgConfidence = clamp(seasonExpectedGoals / 5.0, 0, 1);
  const finishingSkillFactor = clamp(
    1 +
      xgConfidence *
        ((safeGoals - seasonExpectedGoals) / (seasonExpectedGoals + 14.0)),
    0.93,
    1.1
  );

  // Disciplined season-vs-EWMA blend + centered repeatability calibration for attackers
  const ewmaBlendWeight =
    appearances.length >= 12 ? 0.35 : appearances.length >= 7 ? 0.31 : 0.26;
  const seasonBlendWeight = 1 - ewmaBlendWeight;
  const consistencyFactor =
    posId >= 3 && substantiveApps.length >= 4
      ? clamp(1 + (threatConsistency - baseConsRate) * 0.14, 0.94, 1.06)
      : 1;
  const baseCalibratedNpxg90 =
    ewmaXg90 !== null
      ? seasonBlendWeight * seasonShrunkXg90 + ewmaBlendWeight * ewmaXg90
      : seasonShrunkXg90;
  const calibratedNpxg90 =
    baseCalibratedNpxg90 * finishingSkillFactor * consistencyFactor;
  const calibratedXg90 = calibratedNpxg90 + calibratedPenXg90;
  const calibratedXa90 =
    (ewmaXa90 !== null
      ? seasonBlendWeight * seasonShrunkXa90 + ewmaBlendWeight * ewmaXa90
      : seasonShrunkXa90) * consistencyFactor;

  // 3. DEFCON Monster Detection (`Muharemović` high-volume ball-recovery floor)
  const defPriorNineties = 2.0;
  const seasonDefcon90 =
    (safeDefcon + priorDefcon * defPriorNineties) /
    (nineties + defPriorNineties);
  const calibratedDefcon90 =
    ewmaDefcon90 !== null
      ? 0.68 * seasonDefcon90 + 0.32 * ewmaDefcon90
      : seasonDefcon90;
  const isDefconMonster =
    safeMinutes >= 270 &&
    ((posId === 2 && calibratedDefcon90 >= 9.2) ||
      (posId >= 3 && calibratedDefcon90 >= 10.6));

  // 4. Club Talisman Detection (`Bruno Fernandes` / `Haaland` xGI share + set-piece monopoly)
  const clubFloorXgi = Math.max(8, safeTeamFinished * 1.05);
  const clubDenom = Math.max(clubFloorXgi, finiteOr(input.clubTotalXgi, 0));
  const clubXgiShare = round2(clamp((safeXg + safeXa) / clubDenom, 0, 0.85));
  const isClubTalisman =
    posId >= 3 &&
    safeMinutes >= 330 &&
    (clubXgiShare >= 0.26 ||
      (clubXgiShare >= 0.19 && input.penaltiesOrder === 1) ||
      (clubXgiShare >= 0.24 &&
        (cornersOrder === 1 || freekicksOrder === 1) &&
        calibratedXg90 + calibratedXa90 >= 0.48));

  // 5. Continuous State-Space Minutes & Role Trajectory (`xMins 2.0`)
  const rawStartRatio = clamp(safeStarts / effectiveFinished, 0, 1);
  const minuteRatio = clamp(safeMinutes / (effectiveFinished * 90), 0, 1);
  const avgMinsPerStart =
    safeStarts > 0 ? clamp(safeMinutes / safeStarts, 0, 90) : 62;

  const recentMins = input.recentClubMinutes ?? [];
  const rLen = recentMins.length;
  let trailingZeros = 0;
  for (let i = rLen - 1; i >= 0; i -= 1) {
    if (recentMins[i] === 0) trailingZeros += 1;
    else break;
  }

  const personalStartCutoff = resolvePlayerPersonalStartThreshold(
    input.starts,
    input.gwHistory
  );

  // Recover exact recent roles (`start` | `sub` | `bench`) using official `started` flags
  // matched backwards against `gwHistory` appearances whenever available.
  const recentRolesAll = resolveRecentMatchRolesAll(
    recentMins,
    input.starts,
    input.gwHistory,
    personalStartCutoff
  );
  let trailingStarts = 0;
  for (let i = recentRolesAll.length - 1; i >= 0; i -= 1) {
    if (recentRolesAll[i] === "start") trailingStarts += 1;
    else break;
  }

  const last3Club = recentMins.slice(-3);
  const last5Club = recentMins.slice(-5);
  const last3Roles = recentRolesAll.slice(-3);
  const last5Roles = recentRolesAll.slice(-5);
  const startsLast3 = last3Roles.filter((r) => r === "start").length;
  const cameosLast3 = last3Roles.filter((r) => r === "sub").length;
  const startsLast5 = last5Roles.filter((r) => r === "start").length;
  const cameosLast5 = last5Roles.filter((r) => r === "sub").length;

  // Exponentially weighted recent start & cameo rates across the last <= 6 club matches,
  // plus active-only start rate (excluding trailing zeros) to avoid double-penalizing DNPs.
  let ewmaRoleW = 0;
  let ewmaStartNum = 0;
  let ewmaSubNum = 0;
  for (let i = 0; i < recentRolesAll.length; i += 1) {
    const w = Math.pow(0.75, recentRolesAll.length - 1 - i);
    ewmaRoleW += w;
    if (recentRolesAll[i] === "start") ewmaStartNum += w;
    else if (recentRolesAll[i] === "sub") ewmaSubNum += w;
  }
  const ewmaStartRate = ewmaRoleW > 0 ? ewmaStartNum / ewmaRoleW : rawStartRatio;
  const ewmaSubRate = ewmaRoleW > 0 ? ewmaSubNum / ewmaRoleW : 0;

  const activeEndIdx = Math.max(0, recentRolesAll.length - trailingZeros);
  let activeRoleW = 0;
  let activeStartNum = 0;
  for (let i = 0; i < activeEndIdx; i += 1) {
    const w = Math.pow(0.78, activeEndIdx - 1 - i);
    activeRoleW += w;
    if (recentRolesAll[i] === "start") activeStartNum += w;
  }
  const ewmaActiveStartRate =
    activeRoleW > 0 ? activeStartNum / activeRoleW : rawStartRatio;

  const nonGapMatches = Math.max(1, effectiveFinished - trailingZeros);
  const preGapStartRate = clamp(safeStarts / nonGapMatches, 0, 1);

  // Strict `isReturningStar`: requires clean 1..2 match absence with zero recent sub cameos
  // and proven high-minute regular status (`>=5` starts, `>=80%` pre-gap start rate, `>=78m`).
  // Prevents rotated/benched players (`Calafiori`) or silently long-absent players (`3-4` 0s)
  // from masquerading as ironmen!
  const isReturningStar =
    rLen >= 3 &&
    isFullyAvailable &&
    cameosLast5 === 0 &&
    trailingZeros >= 1 &&
    trailingZeros <= 2 &&
    safeStarts >= 5 &&
    preGapStartRate >= 0.8 &&
    avgMinsPerStart >= 78;

  // Proven regular who missed a 2..3 game layoff and has ALREADY returned to start the latest 1..2 games
  const recent5Zeros = last5Club.filter((m) => m === 0).length;
  const last1Started =
    last5Roles.length >= 1 && last5Roles[last5Roles.length - 1] === "start";
  const returnedLast2Started =
    last5Roles.length >= 2 &&
    last5Roles[last5Roles.length - 1] === "start" &&
    last5Roles[last5Roles.length - 2] === "start";
  const nonRecentGapMatches = Math.max(1, effectiveFinished - recent5Zeros);
  const nonRecentGapStartRate = clamp(safeStarts / nonRecentGapMatches, 0, 1);
  const isRecentlyReturnedRegular =
    rLen >= 4 &&
    isFullyAvailable &&
    trailingZeros === 0 &&
    last1Started &&
    startsLast5 <= 3 &&
    recent5Zeros >= 2 &&
    recent5Zeros <= 3 &&
    safeStarts >= 5 &&
    nonRecentGapStartRate >= 0.78 &&
    avgMinsPerStart >= 75;

  // General Long-Layoff Returning Key Player (`João Pedro`, `Rashford`, `Saka`, etc. — zero hardcoded names!):
  // Detects ANY proven regular starter who missed a multi-game injury/suspension layoff (`>= 2` consecutive
  // club games missed right before their return), is now fully fit (`status === "a"`), and has ALREADY made
  // their comeback (`trailingZeros === 0`, either a recovery cameo OR a start) — preventing them from being
  // misclassified as `dropped_risk` / `fringe` across future GWs & Wildcards!
  let layoffZerosBeforeReturn = 0;
  if (rLen >= 3 && trailingZeros === 0) {
    let idx = rLen - 1;
    let activeTailCount = 0;
    while (idx >= 0 && recentMins[idx]! > 0 && activeTailCount < 2) {
      activeTailCount += 1;
      idx -= 1;
    }
    while (idx >= 0 && recentMins[idx] === 0) {
      layoffZerosBeforeReturn += 1;
      idx -= 1;
    }
  }
  let preLayoffStarts = 0;
  let preLayoffStartRate = 0;
  let hasHistoryLayoffGap = false;
  if (isFullyAvailable && trailingZeros === 0 && appearances.length >= 5) {
    // Scan chronologically for a >= 3 GW gap right before the last 1..2 appearances
    let gapSplitIdx = -1;
    const minCheckIdx = Math.max(1, appearances.length - 2);
    for (let i = appearances.length - 1; i >= minCheckIdx; i -= 1) {
      const curApp = appearances[i]!;
      const prevApp = appearances[i - 1]!;
      if (curApp.gameweekId - prevApp.gameweekId >= 3) {
        gapSplitIdx = i;
        break;
      }
    }
    if (gapSplitIdx >= 4) {
      const preApps = appearances.slice(0, gapSplitIdx);
      const firstPreGw = preApps[0]!.gameweekId;
      const lastPreGw = preApps[preApps.length - 1]!.gameweekId;
      const preSpan = Math.max(preApps.length, lastPreGw - firstPreGw + 1);
      preLayoffStarts = preApps.filter((a) =>
        a.started !== undefined ? a.started : a.minutes >= personalStartCutoff
      ).length;
      preLayoffStartRate = clamp(preLayoffStarts / Math.max(1, preSpan), 0, 1);
      hasHistoryLayoffGap = true;
    }
  }
  const hasLayoffProof =
    (hasHistoryLayoffGap &&
      preLayoffStarts >= 4 &&
      ((preLayoffStartRate >= 0.65 && avgMinsPerStart >= 68) ||
        ((input.nowCost ?? 0) >= 65 &&
          preLayoffStartRate >= 0.55 &&
          avgMinsPerStart >= 65))) ||
    (layoffZerosBeforeReturn >= 2 &&
      safeStarts >= 4 &&
      (input.nowCost ?? 0) >= 60 &&
      avgMinsPerStart >= 72 &&
      clamp(
        safeStarts / Math.max(1, effectiveFinished - layoffZerosBeforeReturn),
        0,
        1
      ) >= 0.62);

  const effectivePreLayoffRate = hasHistoryLayoffGap
    ? preLayoffStartRate
    : clamp(
        safeStarts / Math.max(1, effectiveFinished - Math.max(2, layoffZerosBeforeReturn)),
        0.65,
        0.95
      );

  const isLongLayoffReturnee =
    !isReturningStar &&
    !isRecentlyReturnedRegular &&
    isFullyAvailable &&
    trailingZeros === 0 &&
    hasLayoffProof;

  // Single-cameo rest on an established ironman/talisman (e.g. 15/16 or 16/17 starts + 1 brief cameo rest)
  const isSingleRestCameoIronman =
    rLen >= 4 &&
    isFullyAvailable &&
    trailingZeros === 0 &&
    startsLast5 >= 4 &&
    cameosLast5 === 1 &&
    rawStartRatio >= 0.85 &&
    (isClubTalisman ||
      input.penaltiesOrder === 1 ||
      (safeStarts >= 8 && avgMinsPerStart >= 78));

  const isBreakoutStarter =
    rLen >= 3 &&
    !isRecentlyReturnedRegular &&
    !isLongLayoffReturnee &&
    trailingZeros === 0 &&
    (startsLast3 === 3 || (last5Roles.length >= 4 && startsLast5 >= 4)) &&
    rawStartRatio < 0.78;

  // Proven regular starter who slipped to 2 recent cameos
  const isRotationSlip =
    rLen >= 3 &&
    !isReturningStar &&
    !isRecentlyReturnedRegular &&
    !isLongLayoffReturnee &&
    rawStartRatio >= 0.58 &&
    startsLast5 >= 2 &&
    trailingZeros === 0 &&
    cameosLast3 >= 2;

  const isDroppedRisk =
    rLen >= 3 &&
    !isReturningStar &&
    !isRecentlyReturnedRegular &&
    !isLongLayoffReturnee &&
    !isRotationSlip &&
    (cameosLast3 >= 2 ||
      (last3Club.length >= 2 &&
        last3Club[last3Club.length - 1]! > 0 &&
        last3Club[last3Club.length - 1]! <= 32 &&
        last3Roles[last3Roles.length - 2] !== "start" &&
        startsLast3 === 0) ||
      (isFullyAvailable &&
        trailingZeros >= 2 &&
        startsLast5 <= 2 &&
        rawStartRatio < 0.85) ||
      (isFullyAvailable && trailingZeros >= 3));

  // Measure actual minutes played per start, early-sub rate (<60'), full-90 rate (>=85'),
  // and sub cameo length using official `started` flags when present.
  const actualStartRows = appearances.filter((row) =>
    row.started !== undefined ? row.started : row.minutes >= personalStartCutoff
  );
  const actualSubRows = appearances.filter((row) =>
    row.started !== undefined
      ? !row.started && row.minutes > 0
      : row.minutes > 0 && row.minutes < personalStartCutoff
  );

  let expectedStartMins = clamp(avgMinsPerStart, 68, 89.5);
  let start60Mins = clamp(avgMinsPerStart, 72, 89.8);
  let earlySubRate = posId === 1 ? 0.005 : posId === 2 ? 0.022 : 0.034;
  let full90Given60Rate = posId === 1 ? 0.99 : 0.64;
  let earlyStartMins = 49;
  let cameoMins = posId === 1 ? 30 : 20;

  if (actualStartRows.length >= 2) {
    const seasonStartAvg =
      actualStartRows.reduce((s, r) => s + Math.min(90, r.minutes), 0) /
      actualStartRows.length;
    const last5StartRows = actualStartRows.slice(-5);
    const recentStartAvg =
      last5StartRows.reduce((s, r) => s + Math.min(90, r.minutes), 0) /
      last5StartRows.length;
    const blendedStartAvg = 0.58 * seasonStartAvg + 0.42 * recentStartAvg;
    expectedStartMins = clamp(
      (actualStartRows.length * blendedStartAvg + 1.8 * 82) /
        (actualStartRows.length + 1.8),
      60,
      90
    );

    const starts60Plus = actualStartRows.filter((r) => r.minutes >= 60);
    const earlyStarts = actualStartRows.filter((r) => r.minutes < 60);
    const fullStarts = starts60Plus.filter((r) => r.minutes >= 85);

    const priorEarly =
      posId === 1 ? 0.005 : posId === 2 ? 0.022 : posId === 3 ? 0.036 : 0.032;
    const earlyPriorN = posId === 1 ? 12 : 6.0;
    earlySubRate = clamp(
      (earlyStarts.length + priorEarly * earlyPriorN) /
        (actualStartRows.length + earlyPriorN),
      0.004,
      0.34
    );

    if (starts60Plus.length >= 2) {
      const avg60 =
        starts60Plus.reduce((s, r) => s + Math.min(90, r.minutes), 0) /
        starts60Plus.length;
      const last5_60 = starts60Plus.slice(-5);
      const rec60 =
        last5_60.reduce((s, r) => s + Math.min(90, r.minutes), 0) /
        last5_60.length;
      start60Mins = clamp(
        (starts60Plus.length * (0.6 * avg60 + 0.4 * rec60) + 1.5 * 84) /
          (starts60Plus.length + 1.5),
        66,
        90
      );
      const priorFull = posId === 1 ? 0.985 : posId === 2 ? 0.78 : 0.54;
      full90Given60Rate = clamp(
        (fullStarts.length + priorFull * 3.0) / (starts60Plus.length + 3.0),
        0.1,
        0.99
      );
    }

    if (earlyStarts.length >= 1) {
      const avgEarly =
        earlyStarts.reduce((s, r) => s + r.minutes, 0) / earlyStarts.length;
      earlyStartMins = clamp((earlyStarts.length * avgEarly + 1.5 * 49) / (earlyStarts.length + 1.5), 36, 56);
    }
  } else if (posId === 1) {
    start60Mins = 89.8;
    expectedStartMins = 89.5;
  }

  if (actualSubRows.length >= 2) {
    const avgSub =
      actualSubRows.reduce((s, r) => s + Math.min(45, r.minutes), 0) /
      actualSubRows.length;
    cameoMins = clamp(
      (actualSubRows.length * avgSub + 2.0 * 20) / (actualSubRows.length + 2.0),
      11,
      31
    );
  }

  // Comparable >=60m DEFCON hit history (excluding null/missing rows) for empirical shrinkage
  const defThresholdForHist = posId === 2 ? 10 : 12;
  let comparableDefStarts = 0;
  let comparableDefHits = 0;
  if (posId >= 2) {
    for (const row of appearances) {
      if (row.minutes >= 60 && !row.defconMissing) {
        comparableDefStarts += 1;
        if (row.defcon >= defThresholdForHist) comparableDefHits += 1;
      }
    }
  }

  const hasConfirmedStartSignal =
    (typeof input.predictedStartProb === "number" &&
      Number.isFinite(input.predictedStartProb) &&
      input.predictedStartProb >= 0.5) ||
    input.availabilityOverride?.status === "confirmed_fit";
  const isConfirmedNewSigning = safeMinutes === 0 && hasConfirmedStartSignal;

  // Orthogonal Participation Tier (captures full-season + recent playing-time reality)
  const isImpactSub =
    startsLast5 <= 1 &&
    recent5Mins >= 40 &&
    (recent5ActualGA >= 2 || recent5Xgi >= 0.85);
  let participationTier: PlayerParticipationTier = "rotation";
  if (isConfirmedNewSigning) {
    participationTier = "nailed";
  } else if (isLongLayoffReturnee) {
    participationTier = last1Started ? "nailed" : "rotation";
  } else if (
    !isDroppedRisk &&
    !isRotationSlip &&
    ((posId === 1 &&
      rawStartRatio >= 0.75 &&
      (startsLast5 >= 4 || isRecentlyReturnedRegular)) ||
      (rawStartRatio >= 0.8 &&
        expectedStartMins >= 78 &&
        (startsLast5 >= 4 ||
          (isReturningStar && trailingZeros === 1) ||
          (isRecentlyReturnedRegular && returnedLast2Started))) ||
      (isRecentlyReturnedRegular &&
        returnedLast2Started &&
        nonRecentGapStartRate >= 0.8 &&
        expectedStartMins >= 78))
  ) {
    participationTier = "ironman";
  } else if (
    !isDroppedRisk &&
    !isRotationSlip &&
    ((rawStartRatio >= 0.66 && (startsLast5 >= 3 || isReturningStar)) ||
      isRecentlyReturnedRegular ||
      (startsLast5 >= 4 && safeStarts >= 4))
  ) {
    participationTier = "nailed";
  } else if (
    isRotationSlip ||
    startsLast5 >= 2 ||
    (startsLast5 >= 1 && rawStartRatio >= 0.5)
  ) {
    participationTier = "rotation";
  } else if (isImpactSub) {
    participationTier = "impact_sub";
  } else {
    participationTier = "fringe";
  }

  // Orthogonal Form & Underlying Chance-Creation State (`surging | overdue | steady | overperforming | cold`)
  const isRegularAttacker =
    (posId >= 3 || isOopAttacker) &&
    participationTier !== "fringe" &&
    participationTier !== "impact_sub";
  const hasRealAttackingBaseline =
    (posId === 4 && rawSeasonXgi90 >= 0.24) ||
    (posId === 3 && rawSeasonXgi90 >= 0.26) ||
    (posId === 2 && isOopAttacker && rawSeasonXgi90 >= 0.22);

  const recent5ReturnGames = recent5Rows.filter(
    (r) => Math.max(0, finiteOr(r.goals, 0)) + Math.max(0, finiteOr(r.assists, 0)) >= 1
  ).length;
  const recent5ThreatGames = recent5Rows.filter(
    (r) =>
      Math.max(0, finiteOr(r.expectedGoals, 0)) +
        Math.max(0, finiteOr(r.expectedAssists, 0)) >=
      0.28
  ).length;
  const seasonConvertedXgi = seasonExpectedGoals + safeXa * posXaConv;
  const seasonConvertedDelta = seasonConvertedXgi - seasonActualGA;

  // Last-3-GW cold guard + raw last-5 per-90 check prevent players on 3 straight low-xGI
  // blanks (e.g. 2,2,2 pts) from ever being falsely tagged `surging` / `rising`.
  const recent5RawXgi90 =
    recent5Mins >= 90 ? (recent5Xgi / recent5Mins) * 90 : rawSeasonXgi90;
  const last3CutoffGw = Math.max(1, maxHistGw - 2);
  const last3Rows = fullHistory.filter(
    (row) => row.gameweekId >= last3CutoffGw && row.minutes >= 1
  );
  const last3GA = last3Rows.reduce(
    (sum, r) =>
      sum + Math.max(0, finiteOr(r.goals, 0)) + Math.max(0, finiteOr(r.assists, 0)),
    0
  );
  const last3Xgi = last3Rows.reduce(
    (sum, r) =>
      sum +
      Math.max(0, finiteOr(r.expectedGoals, 0)) +
      Math.max(0, finiteOr(r.expectedAssists, 0)),
    0
  );
  const recent5CleanSheets = recent5Rows.filter(
    (r) => r.cleanSheet && r.minutes >= 60
  ).length;
  const isColdLast3 = last3Rows.length >= 3 && last3GA === 0 && last3Xgi < 0.9;

  // Protect elite high-xG attackers (e.g. Isak 9.42 xG) & returning stars from harsh `cold` (-8%) penalties!
  const isHighXgUnluckyAttacker =
    isRegularAttacker &&
    safeStarts >= 6 &&
    rawSeasonXgi90 >= 0.45 &&
    seasonXgi >= 5.0 &&
    recent5Xgi >= 1.1;

  let formState: PlayerFormState = "steady";
  if (isLongLayoffReturnee) {
    formState = seasonXgiDelta >= 0.8 ? "overdue" : "steady";
  } else if (
    isRegularAttacker &&
    safeStarts >= 4 &&
    seasonXgiDelta >= 0.35 &&
    recent5ActualGA <= 1 &&
    ((recent5Xgi >= 1.65 && recent5XgiDelta >= 0.85) ||
      (seasonXgi >= 3.5 && seasonXgiDelta >= 1.8 && recent5Xgi >= 1.45) ||
      (isHighXgUnluckyAttacker && seasonXgiDelta >= 0.65))
  ) {
    formState = "overdue";
  } else if (
    isRegularAttacker &&
    !isColdLast3 &&
    recent5ReturnGames >= 2 &&
    recent5ThreatGames >= 2 &&
    ((recent5ActualGA >= 3 && recent5Xgi >= 1.55) ||
      (recent5ActualGA >= 2 &&
        appearances.length >= 4 &&
        recent5RawXgi90 >= rawSeasonXgi90 * 0.95 &&
        recentEwmaXgi90 >=
          Math.max(posId === 2 ? 0.24 : 0.36, seasonConvertedXgi90 * 1.08)))
  ) {
    formState = "surging";
  } else if (
    (posId >= 3 || isOopAttacker) &&
    safeMinutes >= 360 &&
    seasonActualGA >= 4 &&
    safeGoals - seasonExpectedGoals >= 1.2 &&
    seasonConvertedDelta <= -2.2 &&
    seasonActualGA / Math.max(1.4, seasonConvertedXgi) >= 1.38
  ) {
    formState = "overperforming";
  } else if (
    !isHighXgUnluckyAttacker &&
    (((posId >= 3 || isOopAttacker) &&
      safeMinutes >= 360 &&
      appearances.length >= 4 &&
      ((startsLast5 >= 3 &&
        recent5ActualGA === 0 &&
        recent5Xgi < 1.35 &&
        formVal < 3.4) ||
        (isColdLast3 && recent5ActualGA <= 1 && recent5Xgi < 1.35) ||
        (hasRealAttackingBaseline &&
          startsLast5 >= 3 &&
          recent5ActualGA <= 1 &&
          recent5Xgi <
            Math.max(0.75, rawSeasonXgi90 * Math.max(1, recent5Mins / 90) * 0.58)) ||
        (hasRealAttackingBaseline &&
          recentEwmaXgi90 < seasonConvertedXgi90 * 0.72 &&
          recent5Xgi < 0.9 &&
          recent5ActualGA === 0))) ||
    (posId === 2 &&
      !isOopAttacker &&
      safeMinutes >= 360 &&
      startsLast5 >= 3 &&
      recent5Mins >= 240 &&
      recent5ActualGA === 0 &&
      recent5CleanSheets === 0 &&
      formVal < 2.6))
  ) {
    formState = "cold";
  }

  let trajectory: PlayerTrajectoryKind = "steady";
  if (isConfirmedNewSigning) {
    trajectory = "steady";
  } else if (isReturningStar || isLongLayoffReturnee) {
    trajectory = "returning_star";
  } else if (isDroppedRisk) {
    trajectory = "dropped_risk";
  } else if (formState === "overdue") {
    trajectory = "due_haul";
  } else if (
    formState === "surging" ||
    (isBreakoutStarter && safeStarts >= 5 && !isColdLast3) ||
    (!isColdLast3 &&
      startsLast3 >= 2 &&
      recent5ThreatGames >= 2 &&
      safeStarts >= 5 &&
      appearances.length >= 4 &&
      recent5RawXgi90 >= rawSeasonXgi90 * 0.95 &&
      recentEwmaXgi90 >=
        Math.max(posId === 2 ? 0.24 : 0.36, seasonConvertedXgi90 * 1.1))
  ) {
    trajectory = "rising";
  } else if (formState === "cold") {
    trajectory = "cooling";
  }

  // Calibrate continuous start probability (`baseStartProb`) & cameo probability (`baseRoleSub`)
  const sparkPlayed = input.formSpark.filter((v) => v !== null && v > 0).length;
  const hasRecentActivity =
    formVal >= 1.2 ||
    sparkPlayed >= 3 ||
    (lastGwPts !== null && lastGwPts >= 2) ||
    (rawStartRatio >= 0.85 && formVal >= 0.8);

  const maxStartCeiling = posId === 1 ? 0.99 : 0.985;
  let startRatio = rawStartRatio;
  let recencyMultiplier = 1;

  // Two-factor non-double-counted state model:
  //   P(start) = P(selected in XI | active) * P(in-squad / match-ready | trailingZeros)
  // `ewmaActiveStartRate` excludes trailing zeros so consecutive DNPs are penalized ONCE.
  if (isConfirmedNewSigning) {
    startRatio = 0.78;
    recencyMultiplier = 1;
    expectedStartMins = 76;
    start60Mins = 79;
  } else if (isReturningStar) {
    // Returning proven regular after 1..2 missed games: honest single-factor GW+0 discount,
    // recovering smoothly over GW+1..GW+4 via `baseStartBeforeDnp`.
    const layoffFactor = trailingZeros === 1 ? 0.8 : 0.58;
    startRatio = clamp(preGapStartRate * layoffFactor, 0.5, 0.85);
    recencyMultiplier = 1;
  } else if (isLongLayoffReturnee) {
    // Proven key starter just returning from a multi-week injury layoff (`João Pedro`, `Rashford`, etc.):
    // Realistic GW+0 fitness ramp (higher if already started latest game; cautious ~62% if 1st cameo back),
    // recovering smoothly over GW+1..GW+3 to full pre-injury starter rate!
    startRatio = last1Started
      ? clamp(effectivePreLayoffRate * 0.86, 0.72, 0.9)
      : clamp(effectivePreLayoffRate * 0.72, 0.56, 0.72);
    recencyMultiplier = 1;
  } else if (isSingleRestCameoIronman) {
    // Established 15/16 ironman/talisman given a single cameo rest: stay strong on GW+0 & recover on GW+1+
    startRatio = clamp(rawStartRatio * 0.95, 0.88, 0.95);
    recencyMultiplier = 1;
  } else if (isRecentlyReturnedRegular) {
    const retBlend = returnedLast2Started ? 0.65 : 0.45;
    const targetRate = clamp(nonRecentGapStartRate * 0.96, 0.74, 0.96);
    startRatio = clamp(
      rawStartRatio * (1 - retBlend) + targetRate * retBlend,
      rawStartRatio,
      0.96
    );
    recencyMultiplier = 1;
  } else if (isBreakoutStarter) {
    const maxBreakoutCap =
      safeStarts <= 3 ? 0.72 : safeStarts === 4 ? 0.82 : 0.93;
    const blendedBreakout =
      0.36 * rawStartRatio +
      0.64 * ewmaActiveStartRate +
      (startsLast3 === 3 ? 0.06 : 0);
    startRatio = clamp(blendedBreakout, rawStartRatio, maxBreakoutCap);
    recencyMultiplier = 1.0;
  } else if (isRotationSlip) {
    // Cameos are ALREADY reflected in `ewmaStartRate`; apply directly without a second multiplier!
    startRatio = clamp(0.42 * rawStartRatio + 0.58 * ewmaStartRate, 0.32, 0.78);
    recencyMultiplier = 1.0;
  } else if (isDroppedRisk) {
    const activeBase =
      rLen >= 3
        ? clamp(0.45 * rawStartRatio + 0.55 * ewmaActiveStartRate, 0.14, 0.85)
        : rawStartRatio;
    if (trailingZeros >= 4) {
      startRatio = activeBase;
      recencyMultiplier = 0.16;
    } else if (trailingZeros === 3) {
      startRatio = activeBase;
      recencyMultiplier = 0.26;
    } else if (trailingZeros === 2) {
      startRatio = activeBase;
      recencyMultiplier = rawStartRatio >= 0.65 ? 0.46 : 0.36;
    } else {
      // Dropped via cameos (`trailingZeros === 0` or `1`) -> `ewmaStartRate` already captures sub slip
      startRatio =
        rLen >= 3
          ? clamp(0.35 * rawStartRatio + 0.65 * ewmaStartRate, 0.12, 0.68)
          : rawStartRatio;
      recencyMultiplier = trailingZeros === 1 ? 0.72 : 0.88;
    }
  } else {
    // Active continuum: blend season rate with active-match EWMA (excluding trailing zeros),
    // then apply a single clean consecutive-DNP availability factor if `trailingZeros >= 1`.
    const recentBlendW = activeEndIdx >= 3 ? 0.42 : activeEndIdx >= 2 ? 0.3 : 0;
    const blendedActive =
      recentBlendW > 0
        ? (1 - recentBlendW) * rawStartRatio + recentBlendW * ewmaActiveStartRate
        : rawStartRatio;
    const fullNinetyRecoveryBoost =
      safeStarts >= 4 &&
      trailingZeros === 0 &&
      trailingStarts >= 2 &&
      rawStartRatio >= 0.68 &&
      avgMinsPerStart >= 80 &&
      hasRecentActivity
        ? clamp((avgMinsPerStart - 76) / 12, 0, 1) * 0.68
        : 0;

    startRatio = clamp(
      blendedActive + (maxStartCeiling - blendedActive) * fullNinetyRecoveryBoost,
      0,
      maxStartCeiling
    );

    if (trailingZeros === 1 && rLen >= 3) {
      recencyMultiplier = rawStartRatio >= 0.7 ? 0.74 : 0.62;
    } else if (trailingZeros === 2 && rLen >= 3) {
      recencyMultiplier = rawStartRatio >= 0.7 ? 0.48 : 0.36;
    } else if (safeTeamFinished >= 4 && rLen === 0) {
      if (formVal === 0 && (lastGwPts === 0 || rawStartRatio < 0.72)) {
        recencyMultiplier = rawStartRatio >= 0.9 ? 0.55 : 0.22;
      } else if (
        formVal > 0 &&
        formVal <= 0.9 &&
        lastGwPts === 0 &&
        rawStartRatio < 0.9
      ) {
        recencyMultiplier = 0.42;
      } else if (
        formVal > 0 &&
        formVal <= 0.9 &&
        (lastGwPts === 1 || rawStartRatio < 0.6)
      ) {
        recencyMultiplier = 0.56;
      } else if (formVal >= 4.5 && startRatio < 0.86) {
        recencyMultiplier = 1.12;
      }
    }
  }

  // Baseline start probability BEFORE GW+0 trailing-zero / layoff decay (for multi-GW recovery)
  const baseStartBeforeDnp = isConfirmedNewSigning
    ? 0.78
    : clamp(
        isReturningStar
          ? preGapStartRate * 0.94
          : isLongLayoffReturnee
            ? Math.max(0.78, effectivePreLayoffRate * 0.94)
            : isSingleRestCameoIronman
              ? Math.max(0.92, rawStartRatio * 0.98)
              : Math.max(startRatio, rawStartRatio * 0.92),
        0,
        maxStartCeiling
      );

  const baseStartProb = isConfirmedNewSigning
    ? 0.78
    : clamp(startRatio * recencyMultiplier, 0, maxStartCeiling);

  const baseRole60BeforeSlip = isConfirmedNewSigning
    ? 0.73
    : clamp(baseStartBeforeDnp * (1 - earlySubRate), 0, maxStartCeiling);

  const baseRole60 = clamp(
    baseStartProb * (1 - earlySubRate),
    0,
    maxStartCeiling
  );

  // Cameo probability anchored on observed recent sub rate + consecutive-DNP decay
  const dnpSubDecay =
    trailingZeros >= 4
      ? 0.2
      : trailingZeros === 3
        ? 0.35
        : trailingZeros === 2
          ? 0.55
          : trailingZeros === 1
            ? 0.75
            : 1;
  const seasonSubPrior = clamp(
    (1 - rawStartRatio) * 0.38 * Math.min(1, minuteRatio * 3.0) +
      rawStartRatio * 0.025,
    0,
    0.46
  );
  const rawSubProb =
    posId === 1
      ? 0.004
      : isConfirmedNewSigning
        ? 0.14
        : isLongLayoffReturnee
          ? last1Started
            ? 0.1
            : clamp(0.95 - baseStartProb, 0.22, 0.36)
          : rLen >= 3
            ? 0.38 * seasonSubPrior + 0.62 * ewmaSubRate
            : seasonSubPrior;
  const baseRoleSubBeforeSlip = isLongLayoffReturnee
    ? 0.06
    : clamp(rawSubProb, 0, 0.55);
  const baseRoleSub = clamp(
    rawSubProb * dnpSubDecay,
    0,
    Math.max(0, 0.985 - baseStartProb)
  );

  const p60Base = availFactor * baseRole60;
  const pSubBase = availFactor * Math.min(1 - baseStartProb, baseRoleSub);

  // 6. Yellow Card Suspension Tightrope & Price Momentum Signal
  const onSuspensionTightrope =
    (safeYellows === 4 && safeTeamFinished < 19) ||
    (safeYellows === 9 && safeTeamFinished < 32);

  const pct = input.rawSignals?.priceChangePercent ?? null;
  const netTr = input.rawSignals?.netTransfersEvent ?? 0;
  const ownPct = input.rawSignals?.selectedByPercent ?? null;
  const trIn = input.rawSignals?.transfersInEvent ?? 0;
  let priceSignal: PlayerPriceSignal = "stable";
  if ((pct !== null && pct >= 75) || netTr >= 65_000) {
    priceSignal = "rising_soon";
  } else if ((pct !== null && pct <= -75) || netTr <= -65_000) {
    priceSignal = "falling_soon";
  }

  // Live FPL Ecosystem Market Role (`template` | `rising_template` | `differential` | `punt`)
  let marketRole: PlayerMarketRole = "differential";
  if (ownPct !== null && ownPct >= 25) {
    marketRole = "template";
  } else if (
    ownPct !== null &&
    ownPct >= 10 &&
    (ownPct >= 18 || trIn >= 85_000)
  ) {
    marketRole = "rising_template";
  } else if (
    participationTier === "rotation" ||
    participationTier === "impact_sub" ||
    participationTier === "fringe" ||
    (safeTeamFinished >= 6 &&
      ownPct !== null &&
      ownPct < 2.0 &&
      rawStartRatio < 0.7 &&
      netTr < 25_000)
  ) {
    marketRole = "punt";
  }

  const calibratedBonus90 =
    (safeBonus + 0.22 * 3.0) / (nineties + 3.0);

  return {
    profile: {
      isOopAttacker,
      oopIndex,
      isDefconMonster,
      calibratedDefcon90: round2(calibratedDefcon90),
      isClubTalisman,
      clubXgiShare,
      trajectory,
      recentEwmaXgi90: round2(calibratedXg90 + calibratedXa90),
      onSuspensionTightrope,
      priceSignal,
      participationTier,
      formState,
      seasonStartPct: Math.round(rawStartRatio * 100),
      avgStartMins: Math.round(expectedStartMins),
      recent5Starts: startsLast5,
      recent5Mins: Math.round(recent5Mins),
      recent5Xg: round2(recent5Xg),
      recent5Xa: round2(recent5Xa),
      recent5Goals,
      recent5Assists,
      seasonXgiDelta: round2(seasonXgiDelta),
      recent5XgiDelta: round2(recent5XgiDelta),
      threatConsistency,
      marketRole,
    },
    calibratedXg90,
    calibratedNpxg90,
    calibratedPenXg90,
    calibratedXa90,
    calibratedDefcon90,
    calibratedBonus90,
    baseStartProb,
    baseRole60,
    baseRoleSub,
    earlySubRate,
    full90Given60Rate,
    earlyStartMins,
    start60Mins,
    cameoMins,
    trailingZeros,
    rawStartRatio,
    isReturningStar,
    isLongLayoffReturnee,
    returnedViaStart: last1Started,
    isSingleRestCameoIronman,
    isRotationSlip,
    isRecentlyReturnedRegular,
    returnedLast2Started,
    baseStartBeforeDnp,
    baseRole60BeforeSlip,
    baseRoleSubBeforeSlip,
    p60Base,
    pSubBase,
    startRatio,
    avgMinsPerStart,
    expectedStartMins,
    comparableDefStarts,
    comparableDefHits,
  };
}

function resolveRecentMatchRolesAll(
  recentClubMinutes: ReadonlyArray<number> | undefined,
  starts: number | null | undefined,
  gwHistory: ReadonlyArray<PlayerGwHistoryPoint> | undefined,
  precomputedCutoff?: number
): PlayerMatchRoleKind[] {
  if (!recentClubMinutes || recentClubMinutes.length === 0) return [];
  const startCutoff =
    precomputedCutoff ?? resolvePlayerPersonalStartThreshold(starts, gwHistory);
  const positiveHist = gwHistory
    ? gwHistory.filter((h) => h.minutes > 0)
    : [];
  let histCursor = positiveHist.length - 1;
  const out = new Array<PlayerMatchRoleKind>(recentClubMinutes.length);

  for (let i = recentClubMinutes.length - 1; i >= 0; i -= 1) {
    const mins = recentClubMinutes[i]!;
    if (mins <= 0) {
      out[i] = "bench";
      continue;
    }
    let officialStarted: boolean | undefined;
    for (let j = histCursor; j >= Math.max(0, histCursor - 2); j -= 1) {
      const row = positiveHist[j]!;
      if (row.minutes === mins) {
        officialStarted = row.started;
        histCursor = j - 1;
        break;
      }
    }
    if (officialStarted !== undefined) {
      out[i] = officialStarted ? "start" : "sub";
    } else {
      out[i] = mins >= startCutoff ? "start" : "sub";
    }
  }
  return out;
}

export function computePlayerTacticalProfile(
  input: XptsPlayerInput,
  teamMap?: ReadonlyMap<number, TeamStrengthProfile>,
  averages?: LeagueStrengthAverages
): PlayerTacticalProfile {
  const teamProfile = teamMap?.get(input.teamId);
  const teamBaselineGf =
    teamProfile && averages
      ? resolveTeamBaselineGf(teamProfile, averages)
      : MATCH_BASELINE_GOALS;
  return calibratePlayerSkillsAndRole(input, teamBaselineGf, teamMap, averages)
    .profile;
}

/**
 * Maps a player's chronological recent club match minutes (`<= 5` finished matches)
 * into clean pitch role tags using official `started` flags when available, falling back
 * to the player's inferred personal start threshold in `[46, 60]`.
 */
export function resolveRecentMatchRoles(
  recentClubMinutes: ReadonlyArray<number> | undefined,
  starts?: number | null,
  gwHistory?: ReadonlyArray<PlayerGwHistoryPoint>
): PlayerMatchRoleKind[] {
  if (!recentClubMinutes || recentClubMinutes.length === 0) return [];
  return resolveRecentMatchRolesAll(recentClubMinutes, starts, gwHistory).slice(
    -5
  );
}

/**
 * Rotation Risk Model 2.0 (`low` | `medium` | `high`).
 *
 * Current-role-first evaluator across 5 real football signals:
 * 1. GW availability / knock / returning-star reintegration (`resolveGwAvailabilityFactor`)
 * 2. Inferred personal start-threshold roles across the last 5 club matches (zero early-season bias)
 * 3. Latest-match & back-to-back benching detection (`4/5` benched last match vs `3/5` last-2 non-starts)
 * 4. Tight turnaround (`<= 76h`) & DGW Pep-roulette exposure for non-talisman deep European squads
 * 5. Nailed core protection (`GKP`, Club Talismans, 1st-choice penalty takers, `84+` min starters).
 */
export function resolvePlayerGwRotationRisk(
  input: XptsPlayerInput,
  targetGameweekId: number,
  teamMap: ReadonlyMap<number, TeamStrengthProfile>,
  averages: LeagueStrengthAverages
): PlayerRotationRiskLevel {
  const ov = input.availabilityOverride;
  if (ov && ov.gwId === targetGameweekId) {
    if (
      ov.status === "ruled_out" ||
      ov.status === "doubt_50" ||
      ov.status === "european_rest"
    ) {
      return "high";
    }
    if (ov.status === "limited_mins") {
      return "medium";
    }
  }

  const gwFixtures = input.nextFixtures.filter(
    (fx) => fx.gameweekId === targetGameweekId
  );
  const gwAvailFactor = resolveGwAvailabilityFactor(
    input,
    targetGameweekId,
    gwFixtures
  );
  if (gwFixtures.length === 0 || gwAvailFactor <= 0.52) {
    return "high";
  }

  const safeStarts = Math.max(0, finiteOr(input.starts, 0));
  const safeTeamFinished = Math.max(0, finiteOr(input.teamFinishedFixtures, 0));
  const hasConfirmedStartForGw =
    (typeof input.predictedStartProb === "number" &&
      Number.isFinite(input.predictedStartProb) &&
      input.predictedStartProb >= 0.5 &&
      (input.openGameweekId == null ||
        targetGameweekId >= input.openGameweekId)) ||
    (ov?.status === "confirmed_fit" && targetGameweekId >= ov.gwId);
  if (safeStarts === 0 && safeTeamFinished >= 3) {
    return hasConfirmedStartForGw ? "medium" : "high";
  }

  const teamProfile = teamMap.get(input.teamId);
  const teamBaselineGf = resolveTeamBaselineGf(teamProfile, averages);
  const cal = calibratePlayerSkillsAndRole(
    input,
    teamBaselineGf,
    teamMap,
    averages
  );

  if (cal.profile.trajectory === "dropped_risk") {
    return "high";
  }

  if (cal.isLongLayoffReturnee) {
    const gwOffsetRot = Math.max(
      0,
      targetGameweekId - (input.openGameweekId ?? targetGameweekId)
    );
    if (gwOffsetRot >= 1) return gwAvailFactor < 0.85 ? "medium" : "low";
    return cal.returnedViaStart
      ? gwAvailFactor < 0.85
        ? "medium"
        : "low"
      : "medium";
  }

  if (cal.isSingleRestCameoIronman) {
    const gwOffsetRot = Math.max(
      0,
      targetGameweekId - (input.openGameweekId ?? targetGameweekId)
    );
    const explicitlyBenchedByLineup =
      gwOffsetRot === 0 &&
      typeof input.predictedStartProb === "number" &&
      input.predictedStartProb < 0.5;
    if (gwAvailFactor >= 0.9 && !explicitlyBenchedByLineup) return "low";
  }

  if (cal.profile.trajectory === "returning_star") {
    return gwAvailFactor < 0.85 ? "high" : "medium";
  }

  if (cal.isRecentlyReturnedRegular && cal.returnedLast2Started && gwAvailFactor >= 0.9) {
    return "low";
  }

  let minTurnaroundHours: number | null = null;
  for (const fx of gwFixtures) {
    if (!fx.kickoffTime) continue;
    const curMs = Date.parse(fx.kickoffTime);
    if (!Number.isFinite(curMs)) continue;
    const chronIdx = input.nextFixtures.findIndex(
      (f) => f.fixtureId === fx.fixtureId
    );
    if (chronIdx > 0) {
      const prevIso = input.nextFixtures[chronIdx - 1]?.kickoffTime;
      if (prevIso) {
        const prevMs = Date.parse(prevIso);
        if (Number.isFinite(prevMs) && curMs > prevMs) {
          const hrs = (curMs - prevMs) / 3_600_000;
          if (minTurnaroundHours === null || hrs < minTurnaroundHours) {
            minTurnaroundHours = hrs;
          }
        }
      }
    } else if (
      chronIdx === 0 &&
      typeof input.lastKickoffMs === "number" &&
      Number.isFinite(input.lastKickoffMs) &&
      curMs > input.lastKickoffMs
    ) {
      const hrs = (curMs - input.lastKickoffMs) / 3_600_000;
      if (minTurnaroundHours === null || hrs < minTurnaroundHours) {
        minTurnaroundHours = hrs;
      }
    }
  }

  const isDgw = gwFixtures.length >= 2;
  const isDeepEuropeanSquad = Boolean(
    teamProfile &&
      averages.attackHome > 0 &&
      teamProfile.strengthAttackHome / averages.attackHome >= 1.12
  );

  const personalCutoff = resolvePlayerPersonalStartThreshold(
    input.starts,
    input.gwHistory
  );
  const recent5 = (input.recentClubMinutes ?? []).slice(-5);
  const roles = resolveRecentMatchRoles(recent5, input.starts, input.gwHistory);
  const recentStartMins = recent5.filter((m) => m >= personalCutoff);
  const avgRecentStartMins =
    recentStartMins.length > 0
      ? recentStartMins.reduce((s, m) => s + m, 0) / recentStartMins.length
      : cal.avgMinsPerStart;

  const isProtectedCore =
    input.positionId === 1 ||
    cal.profile.isClubTalisman ||
    input.penaltiesOrder === 1 ||
    avgRecentStartMins >= 84;

  const ownMatchCtx =
    input.matchContextByTeamGw?.[`${input.teamId}:${targetGameweekId}`];
  if (ownMatchCtx === "rotated_dead_rubber") {
    return isProtectedCore && input.positionId === 1
      ? "low"
      : isProtectedCore
        ? "medium"
        : "high";
  }
  if (ownMatchCtx === "european_sandwich") {
    if (!isProtectedCore) return "high";
    if (input.positionId !== 1 && avgRecentStartMins < 78) return "medium";
  }

  const hasCongestionRotationExposure =
    !isProtectedCore &&
    ((isDeepEuropeanSquad &&
      avgRecentStartMins < 74 &&
      (isDgw || (minTurnaroundHours !== null && minTurnaroundHours <= 76))) ||
      (isDgw && avgRecentStartMins < 71));

  if (roles.length >= 4) {
    const starts5 = roles.filter((r) => r === "start").length;
    const lastRole = roles[roles.length - 1]!;
    const prevRole = roles[roles.length - 2]!;

    if (starts5 >= 5) {
      if (
        gwAvailFactor < 0.9 ||
        (hasCongestionRotationExposure && avgRecentStartMins < 68)
      ) {
        return "medium";
      }
      return "low";
    }

    if (starts5 === 4) {
      const missedLastDueToFlag =
        lastRole === "bench" &&
        input.status !== "a" &&
        safeStarts >= Math.max(4, Math.floor(safeTeamFinished * 0.72));
      const isSingleSubRestOnProvenRegular =
        lastRole === "sub" &&
        cal.rawStartRatio >= 0.78 &&
        avgRecentStartMins >= 72 &&
        gwAvailFactor >= 0.9 &&
        typeof input.predictedStartProb === "number" &&
        input.predictedStartProb >= 0.5;
      const tacticalLastNonStart =
        lastRole !== "start" &&
        !missedLastDueToFlag &&
        !isSingleSubRestOnProvenRegular;

      if (gwAvailFactor < 0.85 && tacticalLastNonStart) {
        return "high";
      }
      if (
        gwAvailFactor < 0.9 ||
        tacticalLastNonStart ||
        hasCongestionRotationExposure
      ) {
        return "medium";
      }
      return "low";
    }

    if (starts5 === 3) {
      if (
        (lastRole !== "start" && prevRole !== "start") ||
        gwAvailFactor < 0.85
      ) {
        return "high";
      }
      return "medium";
    }

    if (starts5 === 2) {
      if (
        lastRole === "start" &&
        prevRole === "start" &&
        gwAvailFactor >= 0.9
      ) {
        return "medium";
      }
      return "high";
    }

    return "high";
  }

  // Fallback for early-season (GW 1..3) or brand-new mid-season signings
  if (roles.length > 0) {
    const startsCount = roles.filter((r) => r === "start").length;
    const rate = startsCount / roles.length;
    const lastR = roles[roles.length - 1]!;
    if (rate >= 0.75 && lastR === "start") {
      return gwAvailFactor < 0.9 ? "medium" : "low";
    }
    if (rate >= 0.5 || (lastR === "start" && gwAvailFactor >= 0.9)) {
      return "medium";
    }
    return "high";
  }

  if (cal.startRatio >= 0.78 && gwAvailFactor >= 0.9) {
    return "low";
  }
  if (cal.startRatio >= 0.48) {
    return "medium";
  }
  return "high";
}

/**
 * Analytical single-fixture tail probabilities (`P>=8`, `P>=10` haul, `P>=15` mega-haul)
 * plus `6..9` medium-return probability (for Double Gameweek convolution).
 */
function computeSingleFixtureHaulAndMediumProb({
  posId,
  p60,
  matchXg,
  matchXa,
  csProbGiven60,
  defTailProb,
  savePts,
  oppTailFactor = 1,
}: {
  posId: number;
  p60: number;
  matchXg: number;
  matchXa: number;
  csProbGiven60: number;
  defTailProb: number;
  savePts: number;
  oppTailFactor?: number;
}): {
  prob8Plus: number;
  haulProb: number;
  prob15Plus: number;
  mediumProb: number;
} {
  if (p60 <= 0.03) {
    return { prob8Plus: 0, haulProb: 0, prob15Plus: 0, mediumProb: 0 };
  }

  // Convert unconditional expected goals/assists into conditional-on-start rates
  const condDenom = Math.max(0.28, p60);
  const lamG = clamp(matchXg / condDenom, 0, 2.4);
  const lamA = clamp(matchXa / condDenom, 0, 2.0);

  const pG0 = Math.exp(-lamG);
  const pG1 = lamG * pG0;
  const pG2Raw = (lamG * lamG * pG0) / 2;
  const pG3PlusRaw = clamp(1 - pG0 - pG1 - pG2Raw, 0, 1);

  const tailScale = clamp(oppTailFactor, 0.84, 1.16);
  const posBraceDispersion = posId === 4 ? 1.18 : posId === 3 ? 1.06 : 1.0;
  const rawPG2Plus = clamp(1 - pG0 - pG1, 0, 1);
  const pG2Plus = clamp(
    rawPG2Plus * posBraceDispersion * Math.pow(tailScale, 0.72),
    0,
    0.85
  );
  const pG3Plus = clamp(
    pG3PlusRaw * (posId === 4 ? 1.24 : 1.1) * Math.pow(tailScale, 0.8),
    0,
    pG2Plus
  );
  const pG2 = Math.max(0, pG2Plus - pG3Plus);

  const pA0 = Math.exp(-lamA);
  const pA1 = lamA * pA0;
  const pA2 = (lamA * lamA * pA0) / 2;
  const pA3Plus = clamp(1 - pA0 - pA1 - pA2, 0, 1);
  const pA2Plus = clamp(1 - pA0 - pA1, 0, 1);

  let cond8 = 0;
  let condHaul = 0;
  let cond15 = 0;
  let condMed = 0;

  if (posId === 1) {
    const csBonus10 = clamp(0.085 + savePts * 0.15, 0, 0.34);
    const csBonus8 = clamp(0.26 + savePts * 0.28, csBonus10, 0.72);
    cond8 = clamp(csProbGiven60 * csBonus8 + (1 - csProbGiven60) * 0.015, 0, 0.75);
    condHaul = clamp(csProbGiven60 * csBonus10, 0, cond8);
    cond15 = clamp(csProbGiven60 * (0.008 + savePts * 0.014), 0, condHaul * 0.35);
    condMed = clamp(csProbGiven60 * (1 - csBonus10), 0, 1 - condHaul);
  } else if (posId === 2) {
    const anyGoal = 1 - pG0;
    const goalHaul =
      anyGoal *
      (csProbGiven60 + (1 - csProbGiven60) * clamp(0.42 + 0.3 * defTailProb, 0, 0.85));
    const twoAssistHaul =
      pG0 * pA2Plus * (csProbGiven60 + (1 - csProbGiven60) * 0.52);
    const oneAssistCsHaul =
      pG0 * pA1 * csProbGiven60 * clamp(0.46 + 0.28 * defTailProb, 0, 0.85);
    const pureDefHaul = pG0 * pA0 * csProbGiven60 * defTailProb * 0.18;

    condHaul = clamp(
      goalHaul + twoAssistHaul + oneAssistCsHaul + pureDefHaul,
      0,
      0.84
    );
    cond8 = clamp(
      anyGoal * 0.96 +
        pG0 * pA2Plus * 0.92 +
        pG0 * pA1 * (csProbGiven60 * 0.96 + (1 - csProbGiven60) * clamp(0.14 + 0.35 * defTailProb, 0, 0.65)) +
        pG0 * pA0 * csProbGiven60 * clamp(0.26 + 0.68 * defTailProb, 0, 0.92),
      condHaul,
      0.92
    );
    cond15 = clamp(
      pG2Plus * 0.92 +
        pG1 * (pA1 + pA2Plus) * (csProbGiven60 * 0.94 + (1 - csProbGiven60) * 0.32) +
        pG1 * pA0 * csProbGiven60 * clamp(0.42 + 0.34 * defTailProb, 0, 0.84) +
        pG0 * pA2Plus * csProbGiven60 * 0.44,
      0,
      Math.min(0.45, condHaul * 0.65)
    );
    condMed = clamp(
      pG0 * pA0 * csProbGiven60 * 0.85 + pG0 * pA1 * (1 - csProbGiven60) * 0.65,
      0,
      1 - condHaul
    );
  } else if (posId === 3) {
    const braceHaul = pG2Plus;
    const goalAssistHaul = pG1 * (1 - pA0);
    const singleGoalHaul =
      pG1 *
      pA0 *
      clamp(0.24 + 0.22 * csProbGiven60 + 0.26 * defTailProb, 0, 0.76);
    const multiAssistHaul =
      pG0 *
      (pA2 * clamp(0.44 + 0.22 * csProbGiven60 + 0.24 * defTailProb, 0, 0.8) +
        pA3Plus * 0.95);

    condHaul = clamp(
      braceHaul + goalAssistHaul + singleGoalHaul + multiAssistHaul,
      0,
      0.88
    );
    cond8 = clamp(
      pG2Plus +
        pG1 * (1 - pA0) +
        pG1 * pA0 * clamp(0.62 + 0.22 * csProbGiven60 + 0.16 * defTailProb, 0, 0.96) +
        pG0 * pA2Plus * 0.94 +
        pG0 * pA1 * clamp(0.14 + 0.18 * csProbGiven60 + 0.26 * defTailProb, 0, 0.6),
      condHaul,
      0.94
    );
    cond15 = clamp(
      pG3Plus * 0.99 +
        pG2 * (1 - pA0) * 0.97 +
        pG2 * pA0 * clamp(0.56 + 0.24 * csProbGiven60 + 0.16 * defTailProb, 0, 0.9) +
        pG1 * pA2Plus * 0.66 +
        pG1 * pA1 * clamp(0.08 + 0.12 * csProbGiven60 + 0.14 * defTailProb, 0, 0.35) +
        pG0 * pA3Plus * 0.32,
      0,
      Math.min(0.55, condHaul * 0.72)
    );
    condMed = clamp(
      pG1 * pA0 * 0.62 + pG0 * pA1 * 0.65 + pG0 * pA0 * defTailProb * 0.45,
      0,
      1 - condHaul
    );
  } else {
    const braceHaul = pG2Plus;
    const goalAssistHaul = pG1 * pA1 * 0.86 + pG1 * pA2Plus * 0.98;
    const singleGoalHaul = pG1 * pA0 * clamp(defTailProb * 0.52, 0, 0.32);
    const multiAssistHaul = pG0 * (pA2 * 0.46 + pA3Plus * 0.95);

    condHaul = clamp(
      braceHaul + goalAssistHaul + singleGoalHaul + multiAssistHaul,
      0,
      0.88
    );
    cond8 = clamp(
      pG2Plus +
        pG1 * (1 - pA0) * 0.98 +
        pG1 * pA0 * clamp(0.46 + 0.26 * defTailProb, 0, 0.8) +
        pG0 * pA2Plus * 0.92 +
        pG0 * pA1 * clamp(0.1 + 0.18 * defTailProb, 0, 0.4),
      condHaul,
      0.94
    );
    cond15 = clamp(
      pG3Plus * 0.99 +
        pG2 * (1 - pA0) * 0.78 +
        pG2 * pA0 * clamp(0.04 + 0.22 * defTailProb, 0, 0.28) +
        pG1 * pA2Plus * 0.52 +
        pG0 * pA3Plus * 0.25,
      0,
      Math.min(0.55, condHaul * 0.7)
    );
    condMed = clamp(pG1 * pA0 * 0.82 + pG0 * pA1 * 0.55, 0, 1 - condHaul);
  }

  const prob8Plus = clamp(p60 * cond8, 0, 0.94);
  const haulProb = clamp(Math.min(prob8Plus, p60 * condHaul), 0, 0.86);
  const prob15Plus = clamp(Math.min(haulProb, p60 * cond15), 0, 0.55);

  return {
    prob8Plus,
    haulProb,
    prob15Plus,
    mediumProb: clamp(p60 * condMed, 0, 0.9),
  };
}

export function calculatePlayerNextGwXpts(
  input: XptsPlayerInput,
  targetGameweekId: number | null,
  teamMap: ReadonlyMap<number, TeamStrengthProfile>,
  averages: LeagueStrengthAverages
): PlayerXptsBreakdown {
  const gwId =
    targetGameweekId ?? input.nextFixtures[0]?.gameweekId ?? null;

  const gwFixtures =
    gwId === null
      ? []
      : input.nextFixtures.filter((fix) => fix.gameweekId === gwId);

  const opponents = gwFixtures.map(
    (fix) => `${fix.opponent.shortName} (${fix.isHome ? "H" : "A"})`
  );

  const legAvailFactors = gwFixtures.map((fix) =>
    resolveGwAvailabilityFactor(input, gwId, [fix])
  );
  const maxLegAvail =
    legAvailFactors.length > 0 ? Math.max(...legAvailFactors) : 0;

  if (gwFixtures.length === 0 || maxLegAvail <= 0) {
    return {
      gameweekId: gwId,
      opponents,
      total: 0,
      appearance: 0,
      attack: 0,
      cleanSheet: 0,
      defconOrSaves: 0,
      bonusNet: 0,
      haulProb: 0,
      tails: [0, 0],
      ...(gwFixtures.length > 0
        ? {
            minutesForecast: gwFixtures.map((): FixtureMinutes => [0, 0, 0, 0, 0]),
          }
        : {}),
    };
  }

  const safeMinutes = Math.max(0, finiteOr(input.minutes, 0));
  const safeStarts = Math.max(0, finiteOr(input.starts, 0));
  const safeTeamFinished = Math.max(0, finiteOr(input.teamFinishedFixtures, 0));
  const formVal = finiteOr(input.form, 0);
  const lastGwPts =
    typeof input.eventPoints === "number" && Number.isFinite(input.eventPoints)
      ? input.eventPoints
      : null;

  const hasConfirmedStartForGw =
    (typeof input.predictedStartProb === "number" &&
      Number.isFinite(input.predictedStartProb) &&
      input.predictedStartProb >= 0.5 &&
      (gwId === null ||
        input.openGameweekId === null ||
        input.openGameweekId === undefined ||
        gwId >= input.openGameweekId)) ||
    (input.availabilityOverride?.status === "confirmed_fit" &&
      (gwId === null || gwId >= input.availabilityOverride.gwId));

  // Unused / sub-only benchwarmers with 0 starts & near-zero form produce 0.0 xP,
  // EXCEPT confirmed new signings listed in published predicted XI or admin-confirmed fit.
  if (
    !hasConfirmedStartForGw &&
    ((safeMinutes === 0 && safeTeamFinished >= 2 && formVal <= 0) ||
      (safeStarts === 0 &&
        safeTeamFinished >= 3 &&
        formVal <= 0.4 &&
        (lastGwPts ?? 0) <= 0))
  ) {
    return {
      gameweekId: gwId,
      opponents,
      total: 0,
      appearance: 0,
      attack: 0,
      cleanSheet: 0,
      defconOrSaves: 0,
      bonusNet: 0,
      haulProb: 0,
      tails: [0, 0],
      minutesForecast: gwFixtures.map((): FixtureMinutes => [0, 0, 0, 0, 0]),
    };
  }

  const teamProfile = teamMap.get(input.teamId);
  const teamBaselineGf = resolveTeamBaselineGf(teamProfile, averages);
  const clubPriorScale = clamp(teamBaselineGf / MATCH_BASELINE_GOALS, 0.75, 1.32);
  const xgToGoalScale = clamp(finiteOr(averages.xgToGoalScale, 1), 0.8, 1.15);
  const cal = calibratePlayerSkillsAndRole(
    input,
    teamBaselineGf,
    teamMap,
    averages
  );
  const posId = input.positionId;
  const nineties = safeMinutes / 90;

  const isIronMan =
    (posId === 1 && cal.startRatio >= 0.84) ||
    (cal.profile.participationTier === "ironman") ||
    (cal.startRatio >= 0.85 && cal.avgMinsPerStart >= 83 && cal.trailingZeros === 0) ||
    (cal.profile.isClubTalisman && cal.startRatio >= 0.8 && cal.trailingZeros === 0) ||
    (input.penaltiesOrder === 1 &&
      cal.startRatio >= 0.8 &&
      cal.avgMinsPerStart >= 78 &&
      cal.trailingZeros === 0);
  const ironManScore = isIronMan
    ? 1
    : clamp((cal.startRatio - 0.48) / 0.4, 0, 1) *
      clamp((cal.avgMinsPerStart - 60) / 26, 0.35, 1);

  const isDeepEuropeanSquad = Boolean(
    teamProfile &&
      averages.attackHome > 0 &&
      teamProfile.strengthAttackHome / averages.attackHome >= 1.12
  );

  const openGw = input.openGameweekId ?? gwId ?? 1;
  const gwOffset = Math.max(0, (gwId ?? openGw) - openGw);
  const maxStartCeiling = posId === 1 ? 0.99 : 0.985;

  // Multi-GW recovery for proven regulars who had a 1..2 GW absence or rotation slip:
  // GW+0 reflects honest immediate caution, while GW+1..GW+4 recovers smoothly toward season baseline.
  let effStartRole = cal.baseStartProb;
  let effRoleSub = cal.baseRoleSub;
  if (cal.isRotationSlip) {
    const slipRecovery =
      gwOffset === 0 ? 0.82 : gwOffset === 1 ? 0.9 : gwOffset === 2 ? 0.95 : 0.98;
    effStartRole = clamp(
      cal.baseStartBeforeDnp * slipRecovery,
      0,
      maxStartCeiling
    );
    const shiftedToCameo = Math.max(0, cal.baseStartBeforeDnp - effStartRole) * 0.52;
    effRoleSub = clamp(
      cal.baseRoleSubBeforeSlip + shiftedToCameo,
      0,
      Math.max(0, 0.98 - effStartRole)
    );
  } else if (gwOffset >= 1 && cal.isLongLayoffReturnee) {
    // Progressive fitness ramp for key stars returning from multi-week injuries (`João Pedro`, `Rashford`):
    // Already-started returnees reach full baseline by GW+1..GW+2; cameo returnees ramp cleanly GW+1 (70%) -> GW+2+ (94%..100%).
    const recFrac = cal.returnedViaStart
      ? gwOffset === 1
        ? 0.84
        : 1.0
      : gwOffset === 1
        ? 0.72
        : gwOffset === 2
          ? 0.94
          : 1.0;
    effStartRole = clamp(
      cal.baseStartProb + (cal.baseStartBeforeDnp - cal.baseStartProb) * recFrac,
      cal.baseStartProb,
      maxStartCeiling
    );
    effRoleSub = clamp(
      cal.baseRoleSub + (cal.baseRoleSubBeforeSlip - cal.baseRoleSub) * recFrac,
      0,
      Math.max(0, 0.98 - effStartRole)
    );
  } else if (gwOffset >= 1 && cal.isSingleRestCameoIronman) {
    effStartRole = clamp(cal.baseStartBeforeDnp, cal.baseStartProb, maxStartCeiling);
    effRoleSub = clamp(cal.baseRoleSubBeforeSlip, 0, Math.max(0, 0.98 - effStartRole));
  } else if (
    gwOffset >= 1 &&
    cal.trailingZeros >= 1 &&
    (cal.isReturningStar || cal.rawStartRatio >= 0.58)
  ) {
    const recFrac =
      cal.isReturningStar
        ? 1 - 1 / (1 + 1.1 * gwOffset)
        : 1 - 1 / (1 + 0.65 * gwOffset);
    effStartRole = clamp(
      cal.baseStartProb + (cal.baseStartBeforeDnp - cal.baseStartProb) * recFrac,
      cal.baseStartProb,
      maxStartCeiling
    );
    effRoleSub = clamp(
      cal.baseRoleSub + (cal.baseRoleSubBeforeSlip - cal.baseRoleSub) * recFrac,
      0,
      Math.max(0, 0.98 - effStartRole)
    );
  }

  const activeOv =
    input.availabilityOverride &&
    gwId !== null &&
    input.availabilityOverride.gwId === gwId
      ? input.availabilityOverride
      : null;

  const gwAbsence =
    gwId !== null ? input.clubAbsence?.byGw[gwId] ?? null : null;

  const safeSaves = Math.max(0, finiteOr(input.saves, 0));
  const safePenSaved = Math.max(0, finiteOr(input.penaltiesSaved, 0));
  const safeYellows = Math.max(0, finiteOr(input.yellowCards, 0));
  const shrunkSaves90 = (safeSaves + 3.0 * 3.5) / (nineties + 3.5);
  const shrunkPenSave90 = (safePenSaved + 0.018 * 18) / (nineties + 18);
  const shrunkYellow90 = (safeYellows + 0.13 * 5) / (nineties + 5);
  const goalPts = GOAL_POINTS[posId] ?? 4;

  const formState = cal.profile.formState ?? "steady";
  const baseTrajectoryScale =
    formState === "surging" || cal.profile.trajectory === "rising"
      ? 1.045
      : formState === "overdue"
        ? posId >= 3 || cal.profile.isOopAttacker
          ? 1.015
          : 1.0
        : formState === "cold" || cal.profile.trajectory === "cooling"
          ? 0.92
          : formState === "overperforming"
            ? 0.975
            : 1.0;

  // Derive bounded player-level sharp Market Prop talent calibration from `openGw` (`>=3` books)
  // so future GWs (`GW+1..GW+4`) inherit Vegas's true assessment of the player's current goal threat
  // (reining in single-match xG/penalty spikes like 2.56 xG outliers while lifting undervalued starters).
  let futurePropTalentRatio = 1;
  if (
    gwOffset >= 1 &&
    posId >= 3 &&
    typeof input.playerId === "number" &&
    input.marketPlayerPropsByKey
  ) {
    const openFx = input.nextFixtures.find((f) => f.gameweekId === openGw);
    const openProp = openFx
      ? input.marketPlayerPropsByKey[`${input.playerId}:${openFx.fixtureId}`]
      : undefined;
    if (openProp && openProp.bookmakersCount >= 3 && openProp.impliedXgGivenStart >= 0.08 && openFx) {
      const { lambdaFor: openLamFor } = fixtureGoalLambdas(
        input.teamId,
        openFx,
        teamMap,
        averages,
        input.matchContextByTeamGw,
        input.marketFixturesById
      );
      const openBottomUp = clamp(Math.pow(openLamFor / teamBaselineGf, 0.96), 0.5, 1.52);
      const openClubXg = finiteOr(input.clubTotalXg, 0);
      let openAttMult = openBottomUp;
      if (openClubXg > 0 && safeTeamFinished >= 4) {
        const openClubRate = clamp(
          0.84 * ((openClubXg * xgToGoalScale) / safeTeamFinished) +
            0.16 * teamBaselineGf,
          0.72,
          2.65
        );
        openAttMult =
          0.68 * clamp(openLamFor / openClubRate, 0.5, 1.66) +
          0.32 * openBottomUp;
      }
      if (cal.profile.isClubTalisman && openAttMult < 1) {
        openAttMult = 0.93 * openAttMult + 0.07;
      }
      const openPenMult = clamp(Math.pow(openAttMult, 0.45), 0.78, 1.22);
      const openModelStartXg =
        cal.calibratedNpxg90 * openAttMult + cal.calibratedPenXg90 * openPenMult;
      if (openModelStartXg >= 0.08) {
        const rawRatio = clamp(openProp.impliedXgGivenStart / openModelStartXg, 0.68, 1.32);
        const shrinkW = openProp.bookmakersCount >= 5 ? 0.58 : 0.44;
        futurePropTalentRatio = clamp(Math.pow(rawRatio, shrinkW), 0.77, 1.19);
      }
    }
  }

  let sumAppearance = 0;
  let sumAttack = 0;
  let sumCleanSheet = 0;
  let sumDefconOrSaves = 0;
  let sumBonusNet = 0;
  const fixtureHauls: Array<{
    prob8Plus: number;
    haulProb: number;
    prob15Plus: number;
    mediumProb: number;
  }> = [];
  const minutesForecast: FixtureMinutes[] = [];

  for (let fxIdx = 0; fxIdx < gwFixtures.length; fxIdx += 1) {
    const fixture = gwFixtures[fxIdx]!;
    const legAvail = legAvailFactors[fxIdx] ?? 0;

    if (legAvail <= 0) {
      minutesForecast.push([0, 0, 0, 0, 0]);
      fixtureHauls.push({
        prob8Plus: 0,
        haulProb: 0,
        prob15Plus: 0,
        mediumProb: 0,
      });
      continue;
    }

    let pStartGwBase = legAvail * effStartRole;
    let pSubGwBase = legAvail * Math.min(1 - effStartRole, effRoleSub);

    // Integrate published `/lineups` start probabilities strictly for the upcoming open GW
    if (
      gwId !== null &&
      input.openGameweekId !== null &&
      input.openGameweekId !== undefined &&
      gwId === input.openGameweekId &&
      typeof input.predictedStartProb === "number" &&
      Number.isFinite(input.predictedStartProb)
    ) {
      const predP = clamp(input.predictedStartProb, 0, 1);
      const predAdj = legAvail * predP;
      if (predP >= 0.5) {
        // Guard against over-inflating chronically benched fringe players (0/5 recent starts)
        // from a single speculative predicted lineup while still restoring regulars after short layoffs.
        const isChronicFringe =
          cal.profile.participationTier === "fringe" &&
          (cal.profile.recent5Starts ?? 0) === 0 &&
          safeMinutes > 0;
        if (isChronicFringe) {
          const cautiousLift = clamp(0.65 * pStartGwBase + 0.35 * predAdj, 0, 0.42);
          pStartGwBase = Math.max(pStartGwBase, cautiousLift);
        } else {
          const anchorStart = Math.max(pStartGwBase, legAvail * cal.baseStartBeforeDnp * 0.85);
          const liftedStart = clamp(0.55 * anchorStart + 0.45 * predAdj, 0, maxStartCeiling);
          pStartGwBase = Math.max(pStartGwBase, liftedStart);
        }
        pSubGwBase = clamp(pSubGwBase, 0, Math.max(0, 0.985 - pStartGwBase));
      } else {
        const droppedStart = clamp(0.58 * pStartGwBase + 0.42 * predAdj, 0.04, pStartGwBase);
        const shiftedToSub = Math.max(0, pStartGwBase - droppedStart) * 0.55;
        pStartGwBase = droppedStart;
        pSubGwBase = clamp(
          pSubGwBase + shiftedToSub,
          0,
          Math.max(0, 0.985 - pStartGwBase)
        );
      }
    }

    // Apply Admin Press Conference Availability Override minutes/start adjustments strictly on target GW
    if (activeOv?.status === "confirmed_fit") {
      pStartGwBase = Math.max(pStartGwBase, legAvail * 0.88);
      pSubGwBase = clamp(pSubGwBase, 0, Math.max(0, 0.985 - pStartGwBase));
    } else if (activeOv?.status === "european_rest") {
      const restStart = pStartGwBase * 0.82;
      const shifted = Math.max(0, pStartGwBase - restStart) * 0.55;
      pStartGwBase = restStart;
      pSubGwBase = clamp(pSubGwBase + shifted, 0, Math.max(0, 0.985 - pStartGwBase));
    }

    const { lambdaFor, lambdaAgainst, marketCsProb, marketWinProb } = fixtureGoalLambdas(
      input.teamId,
      fixture,
      teamMap,
      averages,
      input.matchContextByTeamGw,
      input.marketFixturesById
    );
    const dc = computeDixonColesMatchOutcomes(lambdaFor, lambdaAgainst);

    // Congestion & Turnaround Rotation Risk (including `lastKickoffMs` for upcoming GW+0!)
    let turnaroundHours: number | null = null;
    if (fixture.kickoffTime) {
      const curMs = Date.parse(fixture.kickoffTime);
      if (Number.isFinite(curMs)) {
        const chronIdx = input.nextFixtures.findIndex(
          (f) => f.fixtureId === fixture.fixtureId
        );
        if (chronIdx > 0) {
          const prevIso = input.nextFixtures[chronIdx - 1]?.kickoffTime;
          if (prevIso) {
            const prevMs = Date.parse(prevIso);
            if (Number.isFinite(prevMs) && curMs > prevMs) {
              turnaroundHours = (curMs - prevMs) / 3_600_000;
            }
          }
        } else if (
          chronIdx === 0 &&
          typeof input.lastKickoffMs === "number" &&
          Number.isFinite(input.lastKickoffMs) &&
          curMs > input.lastKickoffMs
        ) {
          turnaroundHours = (curMs - input.lastKickoffMs) / 3_600_000;
        }
      }
    }

    let congestionStartFactor = 1;
    let dgwIronManMinsFactor = 1;
    if (posId !== 1) {
      if (!isIronMan) {
        if (
          fxIdx >= 1 ||
          (turnaroundHours !== null && turnaroundHours <= 86)
        ) {
          congestionStartFactor = 0.86 + 0.14 * ironManScore;
        } else if (turnaroundHours !== null && turnaroundHours <= 116) {
          congestionStartFactor = 0.93 + 0.07 * ironManScore;
        }

        if (
          isDeepEuropeanSquad &&
          cal.avgMinsPerStart < 81 &&
          cal.startRatio < 0.78 &&
          input.penaltiesOrder !== 1
        ) {
          const month = fixture.kickoffTime
            ? new Date(fixture.kickoffTime).getUTCMonth() + 1
            : 0;
          if (month >= 9 || (month >= 2 && month <= 5)) {
            congestionStartFactor *= 0.95;
          }
        }
      } else if (fxIdx >= 1) {
        if (isDeepEuropeanSquad && posId >= 3) {
          congestionStartFactor = 0.97;
        }
        dgwIronManMinsFactor = isDeepEuropeanSquad ? 0.92 : 0.95;
      }

      const fxMatchCtx =
        fixture.gameweekId !== null
          ? input.matchContextByTeamGw?.[`${input.teamId}:${fixture.gameweekId}`]
          : undefined;
      if (fxMatchCtx === "european_sandwich") {
        if (!isIronMan) {
          congestionStartFactor *= 0.84;
        } else if (posId >= 3) {
          dgwIronManMinsFactor *= 0.94;
        }
      } else if (fxMatchCtx === "rotated_dead_rubber") {
        congestionStartFactor *= isIronMan ? 0.88 : 0.72;
      } else if (
        fixture.gameweekId !== null &&
        fixture.gameweekId >= 35 &&
        teamProfile?.lateSeasonMotivation === "beach_mode" &&
        !isIronMan
      ) {
        congestionStartFactor *= 0.94;
      }
    }

    const pStart = clamp(pStartGwBase * congestionStartFactor, 0, maxStartCeiling);
    const rotatedIntoCameo = (pStartGwBase - pStart) * 0.55;
    const pSub = clamp(
      pSubGwBase + rotatedIntoCameo,
      0,
      Math.max(0, 0.985 - pStart)
    );

    const legEarlyRate =
      activeOv?.status === "limited_mins"
        ? clamp(Math.max(cal.earlySubRate, 0.32), 0.01, 0.55)
        : cal.earlySubRate;
    const pEarlyStart = pStart * legEarlyRate;
    const p60 = Math.max(0, pStart - pEarlyStart);
    const legStart60Raw = Math.max(60, cal.start60Mins * dgwIronManMinsFactor);
    const legStart60Mins =
      activeOv?.status === "limited_mins"
        ? Math.min(legStart60Raw, 64)
        : legStart60Raw;
    const pFull = clamp(
      p60 *
        (activeOv?.status === "limited_mins"
          ? cal.full90Given60Rate * 0.35
          : cal.full90Given60Rate * dgwIronManMinsFactor),
      0,
      p60
    );
    const pShort = pEarlyStart + pSub;
    const shortMins =
      pShort > 0.001
        ? (pEarlyStart * cal.earlyStartMins + pSub * cal.cameoMins) / pShort
        : cal.cameoMins;
    const expectedMins =
      p60 * legStart60Mins + pEarlyStart * cal.earlyStartMins + pSub * cal.cameoMins;
    const minsShare = expectedMins / 90;

    minutesForecast.push([
      Math.round(pStart * 100),
      Math.round(p60 * 100),
      Math.round(pFull * 100),
      Math.round(pSub * 100),
      round1(expectedMins),
    ]);

    // Top-Down Team Goal Share Reconciliation + Bottom-Up Matchup Ratio
    // Prioritize top-down conservation against each club's actual Opta player-xG scale (`0.68`)
    // so clinical attacks whose match `lambdaFor` exceeds their player-xG baseline (e.g. high Team xG
    // green runs) truthfully allocate their full projected goals across starters, while high-xG
    // underperforming clubs never double-count above `lambdaFor`.
    const bottomUpMultiplier = clamp(
      Math.pow(lambdaFor / teamBaselineGf, 0.98),
      0.5,
      1.66
    );
    const clubTotalXg = finiteOr(input.clubTotalXg, 0);
    let attackMultiplier = bottomUpMultiplier;
    if (clubTotalXg > 0 && safeTeamFinished >= 4) {
      const rawClubXgRate = (clubTotalXg * xgToGoalScale) / safeTeamFinished;
      const clubGoalRate = clamp(
        0.84 * rawClubXgRate + 0.16 * teamBaselineGf,
        0.72,
        2.65
      );
      const topDownMultiplier = clamp(lambdaFor / clubGoalRate, 0.5, 1.68);
      attackMultiplier = 0.68 * topDownMultiplier + 0.32 * bottomUpMultiplier;
    }

    if (posId >= 3 && lambdaFor >= 1.8) {
      const highClubXgLift = clamp(1 + (lambdaFor - 1.78) * 0.14, 1, 1.11);
      attackMultiplier = clamp(attackMultiplier * highClubXgLift, 0.5, 1.74);
    }

    if (cal.profile.isClubTalisman && attackMultiplier < 1) {
      attackMultiplier = 0.93 * attackMultiplier + 0.07 * 1.0;
    }

    const penMatchMultiplier = clamp(
      Math.pow(attackMultiplier, 0.45),
      0.78,
      1.22
    );
    const penSampleDecay = clamp(10 / (nineties + 10), 0.25, 1);
    const legacyPenBoxEdge =
      cal.calibratedPenXg90 === 0 && input.penaltiesOrder === 1
        ? 0.024 *
          penSampleDecay *
          clamp((lambdaFor - teamBaselineGf) / 0.85, -0.1, 0.85)
        : 0;

    // Automatic Teammate Absence Redistribution:
    // 1. Backup penalty promotion when club's #1 taker is ruled out (`pen1Out`).
    // 2. Bounded open-play share lift (`<= 1.07x`) when key attackers are ruled out.
    const promotedPenXg90 =
      gwAbsence?.pen1Out && input.penaltiesOrder === 2 && posId >= 2
        ? 0.088 * clubPriorScale * penMatchMultiplier
        : 0;
    const absenceAttackLift =
      gwAbsence && gwAbsence.missingAttShare > 0.12 && posId >= 3 && legAvail > 0.5
        ? clamp(1 + gwAbsence.missingAttShare * 0.24, 1, 1.07)
        : 1;

    const oppProfile = teamMap.get(fixture.opponent.id);
    const oppDefWeakness =
      oppProfile && hasPositiveTeamStrength(oppProfile)
        ? fixture.isHome
          ? (averages.defAway > 0 ? averages.defAway : 1160) /
            Math.max(760, oppProfile.strengthDefAway)
          : (averages.defHome > 0 ? averages.defHome : 1160) /
            Math.max(760, oppProfile.strengthDefHome)
        : 1;
    // Decay short-term hot/cold form streaks smoothly over future GWs (`gwOffset >= 1`)
    // so 1-week finishing spikes don't inflate tough GW+3/GW+4 matches and brief cold streaks
    // don't suppress proven starters facing bottom-tier defences (`oppDefWeakness >= 1.15`).
    const horizonFormDecay = Math.pow(0.68, gwOffset);
    const decayedTrajectoryScale = 1 + (baseTrajectoryScale - 1) * horizonFormDecay;
    const fixtureTrajectoryScale =
      formState === "overdue" &&
      (posId >= 3 || cal.profile.isOopAttacker) &&
      oppDefWeakness >= 1.08
        ? 1 + 0.04 * horizonFormDecay
        : formState === "cold" && posId >= 3 && oppDefWeakness >= 1.16
          ? Math.max(decayedTrajectoryScale, 0.99)
          : decayedTrajectoryScale;

    const rawMatchXg =
      Math.max(
        0,
        cal.calibratedNpxg90 * attackMultiplier * absenceAttackLift +
          cal.calibratedPenXg90 * penMatchMultiplier +
          legacyPenBoxEdge +
          promotedPenXg90
      ) *
      minsShare *
      fixtureTrajectoryScale;
    const modelMatchXg =
      clubTotalXg > 0 && safeTeamFinished >= 4
        ? Math.min(rawMatchXg, lambdaFor * 0.56 * minsShare)
        : rawMatchXg;
    const modelMatchXa =
      cal.calibratedXa90 *
      minsShare *
      attackMultiplier *
      absenceAttackLift *
      fixtureTrajectoryScale;

    // Blend sharp Market Anytime Goalscorer / Assist props when >= 2 UK/US books price the player,
    // strictly scaled by `minsShare` (bookmaker props are conditional on starting!).
    const playerProp =
      typeof input.playerId === "number" && input.marketPlayerPropsByKey
        ? input.marketPlayerPropsByKey[`${input.playerId}:${fixture.fixtureId}`]
        : undefined;
    let matchXg = modelMatchXg;
    let matchXa = modelMatchXa;
    if (playerProp && playerProp.bookmakersCount >= 2 && minsShare > 0.01) {
      const mktPlayerXg = playerProp.impliedXgGivenStart * minsShare;
      const propW =
        posId >= 3
          ? playerProp.bookmakersCount >= 4
            ? 0.55
            : playerProp.bookmakersCount >= 3
              ? 0.46
              : 0.34
          : playerProp.bookmakersCount >= 3
            ? 0.28
            : 0.18;
      matchXg = clamp(
        propW * mktPlayerXg + (1 - propW) * modelMatchXg,
        0,
        lambdaFor * 0.58 * minsShare
      );
      if (playerProp.impliedXaGivenStart !== null && posId >= 2) {
        const mktPlayerXa = playerProp.impliedXaGivenStart * minsShare;
        matchXa = clamp(
          0.42 * mktPlayerXa + 0.58 * modelMatchXa,
          0,
          lambdaFor * 0.52 * minsShare
        );
      }
    } else if (futurePropTalentRatio !== 1 && posId >= 3) {
      matchXg = clamp(
        modelMatchXg * futurePropTalentRatio,
        0,
        lambdaFor * 0.58 * minsShare
      );
    }

    const appPts = 2 * p60 + 1 * pShort;
    const attPts = matchXg * goalPts + matchXa * 3;

    // Dixon-Coles Clean Sheet (+4 GKP/DEF, +1 MID) anchored on Market CS when available
    const csExposure =
      posId === 1
        ? 1.0
        : clamp(0.86 + 0.14 * (legStart60Mins / 90), 0.88, 1.0);
    const rawPoiCsFull = Math.max(1e-6, Math.exp(-lambdaAgainst));
    const effFullCs =
      typeof marketCsProb === "number"
        ? 0.72 * marketCsProb + 0.28 * dc.csProbFull
        : dc.csProbFull;
    const dcCsFactor = effFullCs / rawPoiCsFull;
    const csProbGiven60 = clamp(
      Math.exp(-csExposure * lambdaAgainst) * Math.pow(dcCsFactor, csExposure),
      0,
      0.85
    );
    const csPts =
      posId === 1 || posId === 2
        ? 4 * p60 * csProbGiven60
        : posId === 3
          ? 1 * p60 * csProbGiven60
          : 0;

    const shortExposure = shortMins / 90;
    const concededDeduction =
      posId === 1 || posId === 2
        ? -p60 *
            (csExposure >= 0.995
              ? dc.expectedGaPenaltyFull
              : expectedStepFloor(csExposure * lambdaAgainst, 2, 9)) -
          pShort * expectedStepFloor(shortExposure * lambdaAgainst, 2, 6)
        : 0;

    // 2026/27 DEFCON (+2 at >=10 DEF / >=12 MID,FWD) with Empirical Shrinkage + Short-Appearance Tail
    let defOrSavePts = 0;
    let defTailProb = 0;
    let condSavePtsForHaul = 0;
    if (posId === 1) {
      const condSaveLambda =
        shrunkSaves90 *
        (legStart60Mins / 90) *
        clamp(lambdaAgainst / MATCH_BASELINE_GOALS, 0.72, 1.44);
      const condSavePts = expectedStepFloor(condSaveLambda, 3, 12);
      const condPenSavePts =
        5 *
        shrunkPenSave90 *
        clamp(lambdaAgainst / MATCH_BASELINE_GOALS, 0.8, 1.3);
      condSavePtsForHaul = condSavePts;
      const shortSavePts =
        pShort > 0.005
          ? expectedStepFloor(
              shrunkSaves90 *
                shortExposure *
                clamp(lambdaAgainst / MATCH_BASELINE_GOALS, 0.72, 1.44),
              3,
              9
            )
          : 0;
      defOrSavePts = p60 * (condSavePts + condPenSavePts) + pShort * shortSavePts;
    } else {
      const defThreshold = posId === 2 ? 10 : 12;
      const defWorkload = clamp(
        0.97 + 0.02 * lambdaAgainst + (fixture.isHome ? -0.012 : 0.018),
        0.95,
        1.05
      );
      const condLambdaDef =
        cal.calibratedDefcon90 * (legStart60Mins / 90) * defWorkload;
      defTailProb = poissonTailAtLeast(condLambdaDef, defThreshold);
      if (cal.comparableDefStarts >= 3) {
        defTailProb =
          (12 * defTailProb + cal.comparableDefHits) /
          (12 + cal.comparableDefStarts);
      }
      const shortDefTail =
        pShort > 0.01 && shortMins >= 24
          ? poissonTailAtLeast(
              cal.calibratedDefcon90 * shortExposure * defWorkload,
              defThreshold
            )
          : 0;
      defOrSavePts = 2 * (p60 * defTailProb + pShort * shortDefTail);
    }

    // Result-Coupled Expected Bonus (`Expected BPS`) powered by Dixon-Coles win/clean-win odds
    const defMatchFavour = clamp(
      Math.exp(-0.58 * Math.max(0, lambdaAgainst - 0.92)) *
        (fixture.isHome ? 1.07 : 0.95),
      0.25,
      1.34
    );
    const attMatchFavour = clamp(
      Math.pow(lambdaFor / MATCH_BASELINE_GOALS, 0.36) *
        (fixture.isHome ? 1.04 : 0.97) *
        (lambdaAgainst > 2.1 ? 0.94 : 1.0),
      0.62,
      1.42
    );
    const matchFavour =
      posId === 1
        ? defMatchFavour
        : posId === 2
          ? cal.profile.isOopAttacker
            ? 0.52 * defMatchFavour + 0.48 * attMatchFavour
            : defMatchFavour
          : cal.profile.isClubTalisman
            ? Math.max(0.86, attMatchFavour * 1.05)
            : attMatchFavour;

    const histBonusPts = cal.calibratedBonus90 * minsShare * matchFavour;
    const condDenom = Math.max(0.28, p60);
    const condXg = clamp(matchXg / condDenom, 0, 2.4);
    const condXa = clamp(matchXa / condDenom, 0, 2.0);
    const effWinProb =
      typeof marketWinProb === "number"
        ? 0.7 * marketWinProb + 0.3 * dc.winProb
        : dc.winProb;
    const winBpsLift = 0.9 + 0.22 * effWinProb;
    const cleanWinQuality =
      dc.csProbFull > 0.04
        ? clamp((dc.cleanWinProb + 0.8 * dc.nilNilProb) / dc.csProbFull, 0.55, 1.0)
        : 0.78;

    let eventBonusPts = 0;
    if (posId === 4) {
      eventBonusPts = p60 * (1.7 * condXg + 0.6 * condXa) * winBpsLift;
    } else if (posId === 3) {
      eventBonusPts =
        p60 *
        ((1.02 * condXg + 0.62 * condXa) * winBpsLift +
          0.16 * csProbGiven60 +
          0.14 * defTailProb);
    } else if (posId === 2) {
      eventBonusPts =
        p60 *
        (0.76 * condXg +
          0.5 * condXa +
          0.74 * csProbGiven60 * csProbGiven60 * cleanWinQuality +
          0.22 * defTailProb * csProbGiven60);
    } else {
      eventBonusPts =
        p60 *
        (0.58 * csProbGiven60 * cleanWinQuality +
          0.28 * condSavePtsForHaul * (0.45 + 0.55 * csProbGiven60));
    }
    eventBonusPts = clamp(
      eventBonusPts + 0.14 * pShort * (matchXg + matchXa),
      0,
      1.95
    );

    const bonusPts = 0.68 * eventBonusPts + 0.32 * histBonusPts;

    const cardLoad =
      posId === 2
        ? clamp(0.88 + 0.12 * lambdaAgainst, 0.88, 1.26)
        : 1;
    const cardDeduction = -1 * shrunkYellow90 * minsShare * cardLoad;

    sumAppearance += appPts;
    sumAttack += attPts;
    sumCleanSheet += csPts;
    sumDefconOrSaves += defOrSavePts;
    sumBonusNet += bonusPts + cardDeduction + concededDeduction;

    fixtureHauls.push(
      computeSingleFixtureHaulAndMediumProb({
        posId,
        p60,
        matchXg,
        matchXa,
        csProbGiven60,
        defTailProb,
        savePts: condSavePtsForHaul,
        oppTailFactor: oppProfile?.oppTailFactor ?? 1,
      })
    );
  }

  let gwProb8 = 0;
  let gwHaulProb = 0;
  let gwProb15 = 0;
  if (fixtureHauls.length === 1) {
    gwProb8 = fixtureHauls[0]!.prob8Plus;
    gwHaulProb = fixtureHauls[0]!.haulProb;
    gwProb15 = fixtureHauls[0]!.prob15Plus;
  } else if (fixtureHauls.length >= 2) {
    const f1 = fixtureHauls[0]!;
    const f2 = fixtureHauls[1]!;
    const neither8 = (1 - f1.prob8Plus) * (1 - f2.prob8Plus);
    const combined8 = neither8 * f1.mediumProb * f2.mediumProb * 0.92;
    gwProb8 = clamp(1 - neither8 + combined8, 0, 0.97);

    const neitherSingleHaul = (1 - f1.haulProb) * (1 - f2.haulProb);
    const combinedMediumHaul = neitherSingleHaul * f1.mediumProb * f2.mediumProb * 0.85;
    gwHaulProb = clamp(1 - neitherSingleHaul + combinedMediumHaul, 0, Math.min(0.94, gwProb8));

    const neither15 = (1 - f1.prob15Plus) * (1 - f2.prob15Plus);
    const combined15 =
      neither15 *
      (f1.haulProb * f2.mediumProb + f2.haulProb * f1.mediumProb) *
      0.55;
    gwProb15 = clamp(1 - neither15 + combined15, 0, Math.min(0.75, gwHaulProb));
  }

  const rawTotal = Math.max(
    0,
    sumAppearance + sumAttack + sumCleanSheet + sumDefconOrSaves + sumBonusNet
  );

  return {
    gameweekId: gwId,
    opponents,
    total: round1(rawTotal),
    appearance: round2(sumAppearance),
    attack: round2(sumAttack),
    cleanSheet: round2(sumCleanSheet),
    defconOrSaves: round2(sumDefconOrSaves),
    bonusNet: round2(sumBonusNet),
    haulProb: round3(gwHaulProb),
    tails: [round3(gwProb8), round3(gwProb15)],
    minutesForecast,
  };
}
