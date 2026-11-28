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

const HOME_BASELINE_GOALS = 1.56;
const AWAY_BASELINE_GOALS = 1.3;
const MATCH_BASELINE_GOALS = 1.43;
const STRENGTH_EXPONENT = 1.32;

const FDR_LAMBDA: Record<number, { forGoals: number; againstGoals: number }> = {
  1: { forGoals: 2.15, againstGoals: 0.78 },
  2: { forGoals: 1.78, againstGoals: 1.02 },
  3: { forGoals: 1.43, againstGoals: 1.36 },
  4: { forGoals: 1.12, againstGoals: 1.72 },
  5: { forGoals: 0.86, againstGoals: 2.14 },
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
  const safeAvgAttH = averages.attackHome > 0 ? averages.attackHome : 1120;
  const safeAvgAttA = averages.attackAway > 0 ? averages.attackAway : 1120;
  const safeAvgDefH = averages.defHome > 0 ? averages.defHome : 1120;
  const safeAvgDefA = averages.defAway > 0 ? averages.defAway : 1120;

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
    ? safeAvgDefA / Math.max(800, opp.strengthDefAway)
    : safeAvgDefH / Math.max(800, opp.strengthDefHome);

  const oppAttackRatio = isHome
    ? opp.strengthAttackAway / safeAvgAttA
    : opp.strengthAttackHome / safeAvgAttH;
  const teamDefRatio = isHome
    ? safeAvgDefH / Math.max(800, team.strengthDefHome)
    : safeAvgDefA / Math.max(800, team.strengthDefAway);

  const strengthFor =
    (isHome ? HOME_BASELINE_GOALS : AWAY_BASELINE_GOALS) *
    Math.pow(Math.max(0.25, teamAttackRatio * oppDefRatio), STRENGTH_EXPONENT);
  const strengthAgainst =
    (isHome ? AWAY_BASELINE_GOALS : HOME_BASELINE_GOALS) *
    Math.pow(Math.max(0.25, oppAttackRatio * teamDefRatio), STRENGTH_EXPONENT);

  return {
    lambdaFor: clamp(0.75 * strengthFor + 0.25 * fdrFallback.forGoals, 0.45, 3.1),
    lambdaAgainst: clamp(
      0.75 * strengthAgainst + 0.25 * fdrFallback.againstGoals,
      0.45,
      3.1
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

  if (safeMinutes === 0 && safeTeamFinished >= 2) {
    if (formVal <= 0) {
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
  }

  const startRatio = clamp(safeStarts / finished, 0, 1);
  const minuteRatio = clamp(safeMinutes / (finished * 90), 0, 1);

  // Recent activity adjustment so newly-dropped or newly-nailed players reflect current role
  let recencyMultiplier = 1;
  if (safeTeamFinished >= 4) {
    if (formVal === 0 && startRatio < 0.7) {
      recencyMultiplier = 0.35;
    } else if (formVal >= 4.5 && startRatio < 0.85) {
      recencyMultiplier = 1.18;
    }
  }

  const baseRole60 = clamp(
    (0.86 * startRatio + 0.14 * minuteRatio) * recencyMultiplier,
    0,
    0.96
  );
  const baseRoleSub = clamp(
    ((1 - startRatio) * 0.45 * Math.min(1, minuteRatio * 3.5) +
      startRatio * 0.04) *
      recencyMultiplier,
    0,
    0.55
  );

  const p60 = availFactor * baseRole60;
  const pSub = availFactor * Math.min(1 - baseRole60, baseRoleSub);
  const expectedMins = p60 * 86 + pSub * 24;
  const minsShare = expectedMins / 90;

  // Empirical Bayes per-90 rates (shrunk toward positional priors over 4 full matches)
  const nineties = safeMinutes / 90;
  const priorNineties = 4;
  const posId = input.positionId;

  const priorXg = POS_PRIOR_XG90[posId] ?? 0.15;
  const priorXa = POS_PRIOR_XA90[posId] ?? 0.12;
  const safeXg = Math.max(0, finiteOr(input.expectedGoals, 0));
  const safeXa = Math.max(0, finiteOr(input.expectedAssists, 0));
  const safeGoals = Math.max(0, finiteOr(input.goalsScored, 0));
  const safeAssists = Math.max(0, finiteOr(input.assists, 0));
  const blendedGoals = 0.8 * safeXg + 0.2 * safeGoals;
  const blendedAssists = 0.8 * safeXa + 0.2 * safeAssists;

  let shrunkXg90 =
    (blendedGoals + priorXg * priorNineties) / (nineties + priorNineties);
  const shrunkXa90 =
    (blendedAssists + priorXa * priorNineties) / (nineties + priorNineties);

  if (input.penaltiesOrder === 1) {
    shrunkXg90 += nineties < 5 ? 0.1 : 0.03;
  }

  const defPriorNineties = 3;
  const priorDefcon = POS_PRIOR_DEFCON90[posId] ?? 4;
  const safeDefcon = Math.max(0, finiteOr(input.defcon, 0));
  const safeSaves = Math.max(0, finiteOr(input.saves, 0));
  const safeBonus = Math.max(0, finiteOr(input.bonus, 0));
  const safeYellows = Math.max(0, finiteOr(input.yellowCards, 0));

  const shrunkDefcon90 =
    (safeDefcon + priorDefcon * defPriorNineties) /
    (nineties + defPriorNineties);

  const shrunkSaves90 =
    (safeSaves + 3.0 * defPriorNineties) / (nineties + defPriorNineties);

  const shrunkBonus90 =
    (safeBonus + 0.24 * priorNineties) / (nineties + priorNineties);
  const shrunkYellow90 =
    (safeYellows + 0.13 * 5) / (nineties + 5);

  const goalPts = GOAL_POINTS[posId] ?? 4;

  let sumAppearance = 0;
  let sumAttack = 0;
  let sumCleanSheet = 0;
  let sumDefconOrSaves = 0;
  let sumBonusNet = 0;

  for (const fixture of gwFixtures) {
    const { lambdaFor, lambdaAgainst } = fixtureGoalLambdas(
      input.teamId,
      fixture,
      teamMap,
      averages
    );

    const attackMultiplier = clamp(lambdaFor / MATCH_BASELINE_GOALS, 0.58, 1.58);
    const matchXg = shrunkXg90 * minsShare * attackMultiplier;
    const matchXa = shrunkXa90 * minsShare * attackMultiplier;

    const appPts = 2 * p60 + 1 * pSub;
    const attPts = matchXg * goalPts + matchXa * 3;

    // Clean Sheet & Goals Conceded
    const csProbGiven60 = Math.exp(-0.95 * lambdaAgainst);
    const csPts =
      posId === 1 || posId === 2
        ? 4 * p60 * csProbGiven60
        : posId === 3
          ? 1 * p60 * csProbGiven60
          : 0;

    const concededDeduction =
      posId === 1 || posId === 2
        ? -expectedStepFloor(lambdaAgainst * minsShare, 2, 8)
        : 0;

    // 2026/27 DEFCON (+2 at >=10 DEF / >=12 MID,FWD) or GK Saves (+1 per 3)
    let defOrSavePts = 0;
    if (posId === 1) {
      const saveRate =
        shrunkSaves90 *
        minsShare *
        clamp(lambdaAgainst / MATCH_BASELINE_GOALS, 0.72, 1.4);
      defOrSavePts = expectedStepFloor(saveRate, 3, 12);
    } else {
      const defThreshold = posId === 2 ? 10 : 12;
      const defWorkload = clamp(0.88 + 0.1 * lambdaAgainst, 0.85, 1.18);
      const lambdaDef = shrunkDefcon90 * minsShare * defWorkload;
      defOrSavePts = 2 * poissonTailAtLeast(lambdaDef, defThreshold);
    }

    // Bonus + Discipline + Conceded adjustment
    const matchFavour = clamp(
      Math.pow(lambdaFor / Math.max(0.5, lambdaAgainst), 0.25),
      0.75,
      1.28
    );
    const bonusPts = shrunkBonus90 * minsShare * matchFavour;
    const cardDeduction = -1 * shrunkYellow90 * minsShare;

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
