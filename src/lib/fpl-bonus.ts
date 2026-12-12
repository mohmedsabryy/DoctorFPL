/**
 * Official Fantasy Premier League Bonus Point System (BPS) tie-break rules
 * and Defensive Contribution (DEFCON) positional thresholds.
 */

export type BonusTier = 1 | 2 | 3;

export type BpsCandidate = {
  playerId: number;
  minutes: number;
  bps: number;
};

/**
 * Computes provisional 3 / 2 / 1 bonus points from live BPS totals following
 * official Premier League FPL tie rules:
 * - Tied 1st (2 players): 3, 3, next gets 1.
 * - Tied 1st (3+ players): all get 3, no 2 or 1 awarded.
 * - Sole 1st + tied 2nd (2+ players): 3, then 2 for all tied 2nd, no 1 awarded.
 * - Sole 1st + sole 2nd + tied 3rd (1+ players): 3, 2, then 1 for all tied 3rd.
 */
export function computeProvisionalBonus(
  candidates: BpsCandidate[],
  options: { matchFinished?: boolean } = {}
): Map<number, BonusTier> {
  const result = new Map<number, BonusTier>();
  const active = candidates.filter((item) => item.minutes > 0);
  if (active.length === 0) return result;

  const uniqueScores = [...new Set(active.map((item) => item.bps))].sort(
    (a, b) => b - a
  );
  const topScore = uniqueScores[0];
  if (topScore === undefined || topScore <= 0) return result;

  const groups = uniqueScores.map((score) =>
    active.filter((item) => item.bps === score)
  );

  const firstGroup = groups[0] ?? [];
  // During early in-play minutes (0-0 kickoffs), every starter starts on the
  // baseline +3 appearance BPS, creating a 10-22 way tie for 1st. Suppress
  // provisional bonus until Opta BPS actually separates above baseline.
  if (!options.matchFinished && (topScore <= 3 || firstGroup.length >= 6)) {
    return result;
  }

  for (const entry of firstGroup) {
    result.set(entry.playerId, 3);
  }

  if (firstGroup.length >= 3) {
    return result;
  }

  const secondGroup = groups[1] ?? [];
  if (firstGroup.length === 2) {
    for (const entry of secondGroup) {
      result.set(entry.playerId, 1);
    }
    return result;
  }

  for (const entry of secondGroup) {
    result.set(entry.playerId, 2);
  }

  if (secondGroup.length >= 2) {
    return result;
  }

  const thirdGroup = groups[2] ?? [];
  for (const entry of thirdGroup) {
    result.set(entry.playerId, 1);
  }

  return result;
}

/**
 * Official FPL DEFCON +2 points threshold by position short code:
 * - DEF: 10+ defensive actions (CBI + tackles)
 * - MID / FWD: 12+ defensive actions (CBI + tackles + recoveries)
 * - GKP: null (not eligible)
 */
export function defconThresholdForPosition(positionShort: string): number | null {
  if (positionShort === "DEF") return 10;
  if (positionShort === "MID" || positionShort === "FWD") return 12;
  return null;
}
