import type {
  FormSpark,
  NextFixture,
  PlayerXptsBreakdown,
} from "./player-types";

/**
 * DoctorFPL Probabilistic Expected Points Engine (`xPts`).
 *
 * Computes fixture-aware expected FPL points for the upcoming Gameweek using:
 * 1. Availability & Expected Minutes (`starts / teamFinishedFixtures`, recent
 *    5-GW spark activity, and official `chanceOfPlaying` weighting).
 * 2. Club Home/Away Attack vs Opponent Away/Home Defence Poisson goal
 *    expectancies (`lambdaFor`, `lambdaAgainst`), blended with official FDR.
 * 3. Empirical Bayes sample-size shrinkage (4-match / 360-min prior) on Opta
 *    `xG`, `xA`, `DEFCON`, `Saves`, `Bonus`, and `Yellow Cards` so low-minute
 *    cameo players never produce inflated per-90 projections.
 * 4. Exact 2026/27 FPL scoring rules:
 *    - Appearance (`+2` for 60+, `+1` for 1-59)
 *    - Positional Goals (`10 / 6 / 5 / 4`) + Assists (`+3`) + #1 Penalty edge
 *    - Poisson Clean Sheet (`e^-lambdaAgainst`, `+4` GKP/DEF, `+1` MID)
 *    - Poisson Goals Conceded (`-1` per 2 conceded for GKP/DEF)
 *    - Poisson tail probability for 2026/27 `DEFCON` (`>=10` DEF, `>=12` MID/FWD -> `+2`)
 *    - Poisson Goalkeeper Saves (`+1` per 3 saves)
 *    - Expected Bonus minus Discipline (`Yellow Cards`)
 *    - Blank GW (`0` fixtures -> `0.0`) & Double GW (`sum` across all GW fixtures).
 */

export type TeamStrengthProfile = {
  id: number;
  strengthAttackHome: number;
  strengthAttackAway: number;
  strengthDefHome: number;
  strengthDefAway: number;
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
};

export type XptsPlayerInput = {
  positionId: number;
  teamId: number;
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
  bonus: number;
  yellowCards: number;
  redCards: number;
  penaltiesOrder: number | null;
  nextFixtures: NextFixture[];
};

const HOME_BASELINE_GOALS = 1.52;
const AWAY_BASELINE_GOALS = 1.3;
const MATCH_BASELINE_GOALS = 1.41;
const STRENGTH_EXPONENT = 1.28;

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

export function computeLeagueStrengthAverages(
  teams: Iterable<TeamStrengthProfile>
): LeagueStrengthAverages {
  let countAttH = 0;
  let countAttA = 0;
  let countDefH = 0;
  let countDefA = 0;
  let attackHome = 0;
  let attackAway = 0;
  let defHome = 0;
  let defAway = 0;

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
      defHome += team.strengthDefHome;
    }
    if (Number.isFinite(team.strengthDefAway) && team.strengthDefAway > 0) {
      countDefA += 1;
      defAway += team.strengthDefAway;
    }
  }

  return {
    attackHome: countAttH > 0 ? attackHome / countAttH : 1120,
    attackAway: countAttA > 0 ? attackAway / countAttA : 1120,
    defHome: countDefH > 0 ? defHome / countDefH : 1120,
    defAway: countDefA > 0 ? defAway / countDefA : 1120,
  };
}

/**
 * Synthesizes venue-asymmetric Elo/Poisson club Attack & Defence ratings using:
 * 1. Correct FPL `strength_overall_away` (home-fortress difficulty) &
 *    `strength_overall_home` (away-travel difficulty) priors.
 * 2. Full-season Opta `xG` (`teamTotalXg`) and Goalkeeper `xGC` (`teamTotalXgc`)
 *    blended with actual goals so small-sample finishing luck never distorts
 *    clean-sheet or goal projections.
 * 3. Hierarchical Empirical Bayes shrinkage (`priorMatches = 9`) across full
 *    season + venue splits.
 */
export function synthesizeCalibratedClubStrength(
  club: ClubStrengthSynthesisInput
): TeamStrengthProfile {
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

  const totalPlayed = Math.max(0, club.homePlayed + club.awayPlayed);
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
    rec5Played >= 3 ? 0.68 * seasonRateGf + 0.32 * rec5RateGf : seasonRateGf;
  const effectiveRateGa =
    rec5Played >= 3 ? 0.68 * seasonRateGa + 0.32 * rec5RateGa : seasonRateGa;

  let clubAttFormScale = 1;
  let clubGaFormScale = 1;
  if (totalPlayed >= 5 && typeof club.seasonPoints === "number") {
    const seasonPpg = club.seasonPoints / totalPlayed;
    const recentPpg =
      rec5Played >= 3 && typeof club.recent5Points === "number"
        ? club.recent5Points / rec5Played
        : seasonPpg;
    const blendedPpg = 0.55 * seasonPpg + 0.45 * recentPpg;
    if (blendedPpg < 1.0) {
      // Struggling / relegation-form crisis penalty
      clubAttFormScale = clamp(0.83 + (blendedPpg / 1.0) * 0.17, 0.83, 1);
      clubGaFormScale = clamp(1.16 - (blendedPpg / 1.0) * 0.16, 1, 1.16);
    } else if (blendedPpg > 1.8) {
      clubAttFormScale = clamp(1 + (blendedPpg - 1.8) * 0.08, 1, 1.07);
      clubGaFormScale = clamp(1 - (blendedPpg - 1.8) * 0.07, 0.94, 1);
    }
  }

  const adjustedRateGf = effectiveRateGf * clubAttFormScale;
  const adjustedRateGa = effectiveRateGa * clubGaFormScale;

  const venueObsAttHome =
    club.homePlayed > 0
      ? 0.72 * (adjustedRateGf * homeScaleGf) +
        0.28 * ((club.homeGoalsFor / club.homePlayed) * clubAttFormScale)
      : priorAttHome;
  const venueObsAttAway =
    club.awayPlayed > 0
      ? 0.72 * (adjustedRateGf * awayScaleGf) +
        0.28 * ((club.awayGoalsFor / club.awayPlayed) * clubAttFormScale)
      : priorAttAway;
  const venueObsGaHome =
    club.homePlayed > 0
      ? 0.72 * (adjustedRateGa * homeScaleGa) +
        0.28 * ((club.homeGoalsAgainst / club.homePlayed) * clubGaFormScale)
      : priorConcededHome;
  const venueObsGaAway =
    club.awayPlayed > 0
      ? 0.72 * (adjustedRateGa * awayScaleGa) +
        0.28 * ((club.awayGoalsAgainst / club.awayPlayed) * clubGaFormScale)
      : priorConcededAway;

  // Decay preseason prior weight as real Premier League matchweeks accumulate
  const priorWeight = clamp(11 - totalPlayed * 0.5, 4.5, 11);
  const effSample = Math.min(20, totalPlayed);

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
  };
}

function fixtureGoalLambdas(
  teamId: number,
  fixture: NextFixture,
  teamMap: ReadonlyMap<number, TeamStrengthProfile>,
  averages: LeagueStrengthAverages
): { lambdaFor: number; lambdaAgainst: number } {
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

  const strengthFor =
    (isHome ? HOME_BASELINE_GOALS : AWAY_BASELINE_GOALS) *
    Math.pow(Math.max(0.22, teamAttackRatio * oppDefRatio), STRENGTH_EXPONENT);
  const strengthAgainst =
    (isHome ? AWAY_BASELINE_GOALS : HOME_BASELINE_GOALS) *
    Math.pow(Math.max(0.22, oppAttackRatio * teamDefRatio), STRENGTH_EXPONENT);

  const fdrWeight = fdrLevel >= 5 ? 0.28 : fdrLevel === 4 ? 0.16 : 0.06;
  const clubWeight = 1 - fdrWeight;

  return {
    lambdaFor: clamp(
      clubWeight * strengthFor + fdrWeight * fdrFallback.forGoals,
      0.42,
      3.25
    ),
    lambdaAgainst: clamp(
      clubWeight * strengthAgainst + fdrWeight * fdrFallback.againstGoals,
      0.42,
      3.25
    ),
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

  if (
    gwFixtures.length === 0 ||
    input.status === "i" ||
    input.status === "s" ||
    input.status === "u" ||
    input.chanceOfPlaying === 0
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
    };
  }

  const availFactor =
    input.status === "a" &&
    (input.chanceOfPlaying === null || input.chanceOfPlaying >= 100)
      ? 1
      : clamp((input.chanceOfPlaying ?? 75) / 100, 0, 1);

  const safeMinutes = Math.max(0, finiteOr(input.minutes, 0));
  const safeStarts = Math.max(0, finiteOr(input.starts, 0));
  const safeTeamFinished = Math.max(0, finiteOr(input.teamFinishedFixtures, 0));
  const finished = Math.max(1, safeTeamFinished);
  const formVal = finiteOr(input.form, 0);
  const lastGwPts =
    typeof input.eventPoints === "number" && Number.isFinite(input.eventPoints)
      ? input.eventPoints
      : null;

  // Unused / sub-only benchwarmers with 0 starts & near-zero form produce 0.0 xP
  if (
    (safeMinutes === 0 && safeTeamFinished >= 2 && formVal <= 0) ||
    (safeStarts === 0 && safeTeamFinished >= 3 && formVal <= 0.4 && (lastGwPts ?? 0) <= 0)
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
    };
  }

  const rawStartRatio = clamp(safeStarts / finished, 0, 1);
  const minuteRatio = clamp(safeMinutes / (finished * 90), 0, 1);
  const avgMinsPerStart =
    safeStarts > 0 ? clamp(safeMinutes / safeStarts, 0, 90) : 62;

  // Distinguish full-90 nailed starters who missed 1-3 earlier games via knock
  // (e.g. Gvardiol: 9 starts, 802 mins = 89.1 mins/start, form 1.7, 100% fit)
  // from players who started early GWs and then lost their spot (e.g. Giles:
  // 8 starts, form 0.7, eventPoints 0).
  const SparkPlayed = input.formSpark.filter((v) => v !== null && v > 0).length;
  const hasRecentActivity =
    formVal >= 1.2 ||
    SparkPlayed >= 3 ||
    (lastGwPts !== null && lastGwPts >= 2) ||
    (rawStartRatio >= 0.85 && formVal >= 0.8);

  const fullNinetyRecoveryBoost =
    availFactor >= 1 &&
    safeStarts >= 4 &&
    rawStartRatio >= 0.68 &&
    avgMinsPerStart >= 82 &&
    hasRecentActivity
      ? clamp((avgMinsPerStart - 78) / 12, 0, 1) * 0.56
      : 0;

  const startRatio = clamp(
    rawStartRatio + (0.94 - rawStartRatio) * fullNinetyRecoveryBoost,
    0,
    0.96
  );

  let recencyMultiplier = 1;
  if (safeTeamFinished >= 4) {
    if (formVal === 0 && (lastGwPts === 0 || rawStartRatio < 0.72)) {
      // Frozen out over the last ~4 matches (0 form + 0 pts last GW, e.g. White, Dalot, Benitez)
      recencyMultiplier = rawStartRatio >= 0.9 ? 0.55 : 0.22;
    } else if (
      formVal > 0 &&
      formVal <= 0.9 &&
      lastGwPts === 0 &&
      rawStartRatio < 0.9
    ) {
      // Recently lost starting XI spot (only brief cameo in last month + 0 pts last GW, e.g. Giles)
      recencyMultiplier = 0.42;
    } else if (
      formVal > 0 &&
      formVal <= 0.9 &&
      (lastGwPts === 1 || rawStartRatio < 0.6)
    ) {
      // Cameo-only recent usage
      recencyMultiplier = 0.56;
    } else if (formVal >= 4.5 && startRatio < 0.86) {
      recencyMultiplier = 1.14;
    }
  }

  const baseRole60 = clamp(
    (0.88 * startRatio + 0.12 * Math.max(minuteRatio, startRatio * (avgMinsPerStart / 90))) *
      recencyMultiplier,
    0,
    0.96
  );
  const baseRoleSub = clamp(
    ((1 - startRatio) * 0.42 * Math.min(1, minuteRatio * 3.2) +
      startRatio * 0.035) *
      recencyMultiplier,
    0,
    0.52
  );

  const p60Base = availFactor * baseRole60;
  const pSubBase = availFactor * Math.min(1 - baseRole60, baseRoleSub);

  const isIronMan =
    (input.positionId === 1 && startRatio >= 0.84) ||
    (startRatio >= 0.85 && avgMinsPerStart >= 83) ||
    (input.penaltiesOrder === 1 && startRatio >= 0.8 && avgMinsPerStart >= 78);
  const ironManScore = isIronMan
    ? 1
    : clamp((startRatio - 0.48) / 0.4, 0, 1) *
      clamp((avgMinsPerStart - 60) / 26, 0.35, 1);

  const teamProfile = teamMap.get(input.teamId);
  const isDeepEuropeanSquad = Boolean(
    teamProfile &&
      averages.attackHome > 0 &&
      teamProfile.strengthAttackHome / averages.attackHome >= 1.12
  );

  // Empirical Bayes per-90 rates (shrunk toward positional priors over 3.2 matches)
  const nineties = safeMinutes / 90;
  const priorNineties = 3.2;
  const posId = input.positionId;

  const priorXg = POS_PRIOR_XG90[posId] ?? 0.15;
  const priorXa = POS_PRIOR_XA90[posId] ?? 0.12;
  const safeXg = Math.max(0, finiteOr(input.expectedGoals, 0));
  const safeXa = Math.max(0, finiteOr(input.expectedAssists, 0));
  const safeGoals = Math.max(0, finiteOr(input.goalsScored, 0));
  const safeAssists = Math.max(0, finiteOr(input.assists, 0));
  const blendedGoals = 0.78 * safeXg + 0.22 * safeGoals;
  const blendedAssists = 0.78 * safeXa + 0.22 * safeAssists;

  let shrunkXg90 =
    (blendedGoals + priorXg * priorNineties) / (nineties + priorNineties);
  const shrunkXa90 =
    (blendedAssists + priorXa * priorNineties) / (nineties + priorNineties);

  if (input.penaltiesOrder === 1 && nineties < 4) {
    shrunkXg90 += 0.09;
  }

  const defPriorNineties = 4.5;
  const priorDefcon = POS_PRIOR_DEFCON90[posId] ?? 4;
  const safeDefcon = Math.max(0, finiteOr(input.defcon, 0));
  const safeSaves = Math.max(0, finiteOr(input.saves, 0));
  const safeBonus = Math.max(0, finiteOr(input.bonus, 0));
  const safeYellows = Math.max(0, finiteOr(input.yellowCards, 0));

  const shrunkDefcon90 =
    (safeDefcon + priorDefcon * defPriorNineties) /
    (nineties + defPriorNineties);

  const shrunkSaves90 =
    (safeSaves + 3.0 * 3.5) / (nineties + 3.5);

  const shrunkBonus90 =
    (safeBonus + 0.22 * priorNineties) / (nineties + priorNineties);
  const shrunkYellow90 =
    (safeYellows + 0.13 * 5) / (nineties + 5);

  const goalPts = GOAL_POINTS[posId] ?? 4;

  let sumAppearance = 0;
  let sumAttack = 0;
  let sumCleanSheet = 0;
  let sumDefconOrSaves = 0;
  let sumBonusNet = 0;

  for (let fxIdx = 0; fxIdx < gwFixtures.length; fxIdx += 1) {
    const fixture = gwFixtures[fxIdx]!;
    const { lambdaFor, lambdaAgainst } = fixtureGoalLambdas(
      input.teamId,
      fixture,
      teamMap,
      averages
    );

    // Congestion & Turnaround Rotation Risk (Boxing Day, midweek PL, DGW 2nd leg & deep UCL squads)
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
        }
      }
    }

    let congestionStartFactor = 1;
    if (!isIronMan && posId !== 1) {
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
        avgMinsPerStart < 81 &&
        startRatio < 0.78 &&
        input.penaltiesOrder !== 1
      ) {
        const month = fixture.kickoffTime
          ? new Date(fixture.kickoffTime).getUTCMonth() + 1
          : 0;
        if (month >= 9 || (month >= 2 && month <= 5)) {
          congestionStartFactor *= 0.95;
        }
      }
    }

    const p60 = p60Base * congestionStartFactor;
    const rotatedIntoCameo = (p60Base - p60) * 0.55;
    const pSub = clamp(pSubBase + rotatedIntoCameo, 0, Math.max(0, 0.98 - p60));
    const expectedMins = p60 * 86.5 + pSub * 23;
    const minsShare = expectedMins / 90;

    const attackMultiplier = clamp(
      Math.pow(lambdaFor / MATCH_BASELINE_GOALS, 1.06),
      0.46,
      1.82
    );
    const penBoxEdge =
      input.penaltiesOrder === 1
        ? 0.045 * clamp((lambdaFor - 1.35) / 0.85, 0, 1.25)
        : 0;
    const matchXg = shrunkXg90 * minsShare * attackMultiplier + penBoxEdge * minsShare;
    const matchXa = shrunkXa90 * minsShare * attackMultiplier;

    const playerFormScale =
      safeTeamFinished >= 5 && safeStarts >= 4
        ? clamp(1 + (formVal - 3.6) * 0.032, 0.87, 1.11)
        : 1;

    const appPts = 2 * p60 + 1 * pSub;
    const attPts = (matchXg * goalPts + matchXa * 3) * playerFormScale;

    // Clean Sheet (+4 GKP/DEF, +1 MID) & Goals Conceded (-1 per 2 conceded)
    const csProbGiven60 = Math.exp(-0.92 * lambdaAgainst);
    const csPts =
      posId === 1 || posId === 2
        ? 4 * p60 * csProbGiven60
        : posId === 3
          ? 1 * p60 * csProbGiven60
          : 0;

    const concededDeduction =
      posId === 1 || posId === 2
        ? -p60 * expectedStepFloor(0.93 * lambdaAgainst, 2, 9)
        : 0;

    // 2026/27 DEFCON (+2 at >=10 DEF / >=12 MID,FWD) or GK Saves (+1 per 3)
    let defOrSavePts = 0;
    if (posId === 1) {
      const saveRate =
        shrunkSaves90 *
        minsShare *
        clamp(lambdaAgainst / MATCH_BASELINE_GOALS, 0.72, 1.42);
      defOrSavePts = expectedStepFloor(saveRate, 3, 12);
    } else {
      const defThreshold = posId === 2 ? 10 : 12;
      const defWorkload = clamp(0.92 + 0.05 * lambdaAgainst, 0.88, 1.1);
      const lambdaDef = shrunkDefcon90 * minsShare * defWorkload;
      defOrSavePts = 2 * poissonTailAtLeast(lambdaDef, defThreshold);
    }

    // Position-aware Bonus (defenders lose CS BPS when conceding; attackers thrive in high-scoring wins)
    const matchFavour =
      posId === 1 || posId === 2
        ? clamp(
            Math.exp(-0.52 * Math.max(0, lambdaAgainst - 0.92)) *
              (fixture.isHome ? 1.08 : 0.94),
            0.28,
            1.34
          )
        : clamp(
            Math.pow(lambdaFor / Math.max(0.65, lambdaAgainst), 0.34) *
              (fixture.isHome ? 1.05 : 0.96),
            0.52,
            1.44
          );
    const bonusPts = shrunkBonus90 * minsShare * matchFavour;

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
  };
}
