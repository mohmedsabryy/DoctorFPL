import type {
  LiveTickSnapshotV1,
  TickScoreCdf,
} from "@/lib/live-tick-types";

/**
 * Pure, zero-I/O live Overall Rank & GW Rank estimator for Exclusive Teams.
 *
 * Uses the globally cached Hetzner Engine `LiveTickSnapshotV1` (`scoreCdf`
 * built from 146k+ Horvitz-Thompson weighted squads, with monotone
 * `rankAnchors` fallback) so all 155 Exclusive Stars receive real-time live
 * overall rank, rank delta arrows, and GW rank in `< 0.1ms` with zero extra
 * FPL API calls or database queries.
 */

type DecodedScoreCdf = {
  minScore: number;
  maxScore: number;
  preCounts: readonly number[];
  postCounts: readonly number[];
  preGwCounts: readonly number[];
  preAbove: Float64Array;
  postAbove: Float64Array;
  preGwAbove: Float64Array;
  preMaxActiveScore: number;
  postMaxActiveScore: number;
};

type ScoreRankAnchor = {
  rank: number;
  preSubsScore: number;
  postSubsScore: number;
};

export type ExclusiveLiveRankContext = {
  gw: number;
  totalManagers: number;
  hasInPlayFixture: boolean;
  allFinished: boolean;
  allBonusConfirmed: boolean;
  officialGwFinalized: boolean;
  officialTableHasAutoSubs: boolean;
  cdf: DecodedScoreCdf | null;
  anchors: ScoreRankAnchor[];
  gwRankCurve: ReadonlyArray<[number, number]>;
};

function decodeScoreCdf(raw: TickScoreCdf | undefined): DecodedScoreCdf | null {
  if (
    !raw ||
    !Array.isArray(raw.preCounts) ||
    raw.preCounts.length === 0 ||
    raw.postCounts.length !== raw.preCounts.length ||
    raw.preGwCounts.length !== raw.preCounts.length
  ) {
    return null;
  }

  const len = raw.preCounts.length;
  const preAbove = new Float64Array(len);
  const postAbove = new Float64Array(len);
  const preGwAbove = new Float64Array(len);

  let runPre = 0;
  let runPost = 0;
  let runPreGw = 0;
  let preMaxIdx = 0;
  let postMaxIdx = 0;

  for (let k = len - 1; k >= 0; k -= 1) {
    const cPre = raw.preCounts[k] ?? 0;
    const cPost = raw.postCounts[k] ?? 0;
    const cPreGw = raw.preGwCounts[k] ?? 0;
    if (cPre > 0 && preMaxIdx === 0) preMaxIdx = k;
    if (cPost > 0 && postMaxIdx === 0) postMaxIdx = k;
    preAbove[k] = runPre;
    postAbove[k] = runPost;
    preGwAbove[k] = runPreGw;
    runPre += cPre;
    runPost += cPost;
    runPreGw += cPreGw;
  }

  if (runPre <= 0 || runPost <= 0) return null;

  return {
    minScore: raw.minScore,
    maxScore: raw.minScore + len - 1,
    preCounts: raw.preCounts,
    postCounts: raw.postCounts,
    preGwCounts: raw.preGwCounts,
    preAbove,
    postAbove,
    preGwAbove,
    preMaxActiveScore: raw.minScore + preMaxIdx,
    postMaxActiveScore: raw.minScore + postMaxIdx,
  };
}

function buildMonotoneAnchors(
  raw: ReadonlyArray<[number, number, number]>
): ScoreRankAnchor[] {
  const sorted = raw
    .map(([rank, preSubsScore, postSubsScore]) => ({
      rank,
      preSubsScore,
      postSubsScore,
    }))
    .filter((a) => a.rank >= 1 && Number.isFinite(a.preSubsScore))
    .sort((a, b) => a.rank - b.rank);

  if (sorted.length === 0) return [];

  const deduped: ScoreRankAnchor[] = [];
  for (const item of sorted) {
    const prev = deduped.at(-1);
    if (prev && Math.abs(prev.rank - item.rank) < 10) continue;
    deduped.push(item);
  }

  for (let i = 1; i < deduped.length; i += 1) {
    const prev = deduped[i - 1]!;
    const cur = deduped[i]!;
    if (cur.preSubsScore > prev.preSubsScore - 0.12) {
      cur.preSubsScore = prev.preSubsScore - 0.12;
    }
    if (cur.postSubsScore > prev.postSubsScore - 0.12) {
      cur.postSubsScore = prev.postSubsScore - 0.12;
    }
  }

  return deduped;
}

export function buildExclusiveLiveRankContext(
  tick: LiveTickSnapshotV1 | null
): ExclusiveLiveRankContext | null {
  if (!tick) return null;

  const cdf = decodeScoreCdf(tick.scoreCdf);
  const anchors = Array.isArray(tick.rankAnchors)
    ? buildMonotoneAnchors(tick.rankAnchors)
    : [];

  if (!cdf && anchors.length === 0) return null;

  const hasInPlayFixture = Array.isArray(tick.fixtures)
    ? tick.fixtures.some((f) => Boolean(f.started) && !Boolean(f.finished))
    : false;

  return {
    gw: tick.gw,
    totalManagers:
      Number.isFinite(tick.totalManagers) && tick.totalManagers > 0
        ? tick.totalManagers
        : 11_350_000,
    hasInPlayFixture,
    allFinished: Boolean(tick.allFinished),
    allBonusConfirmed: Boolean(tick.allBonusConfirmed),
    officialGwFinalized: Boolean(tick.officialGwFinalized),
    officialTableHasAutoSubs: Boolean(tick.officialTableHasAutoSubs),
    cdf,
    anchors,
    gwRankCurve:
      Array.isArray(tick.preSubsGwRankCurve) && tick.preSubsGwRankCurve.length > 0
        ? tick.preSubsGwRankCurve
        : Array.isArray(tick.gwRankCurve)
          ? tick.gwRankCurve
          : [],
  };
}

function resolveTieFraction(
  cdf: DecodedScoreCdf | null,
  prevOverallRank: number | null,
  prevTotalPoints: number | null
): number {
  if (
    !cdf ||
    prevOverallRank === null ||
    prevOverallRank < 1 ||
    prevTotalPoints === null ||
    prevTotalPoints <= 0
  ) {
    return 0.5;
  }

  const idx = Math.round(prevTotalPoints) - cdf.minScore;
  if (idx < 0 || idx >= cdf.preGwCounts.length) return 0.5;
  const tied = cdf.preGwCounts[idx] ?? 0;
  if (tied < 20) return 0.5;

  const above = cdf.preGwAbove[idx] ?? 0;
  const uRaw = (prevOverallRank - 1 - above) / Math.max(1, tied - 1);
  if (!Number.isFinite(uRaw) || uRaw < -0.5 || uRaw > 1.5) return 0.5;
  const uClamped = Math.max(0.05, Math.min(0.95, uRaw));
  // 25% Empirical Bayes shrinkage toward tier midpoint (0.5).
  return 0.5 + 0.75 * (uClamped - 0.5);
}

function lookupCdfPreSubsRank(
  totalPoints: number,
  cdf: DecodedScoreCdf,
  tieFraction: number,
  totalManagers: number
): number {
  const scoreInt = Math.round(totalPoints);
  const counts = cdf.preCounts;
  const aboveArr = cdf.preAbove;
  const maxActive = cdf.preMaxActiveScore;

  if (scoreInt > maxActive) {
    const topIdx = maxActive - cdf.minScore;
    const topTied = counts[topIdx] ?? 1;
    const topRank = Math.max(
      1,
      1 + (aboveArr[topIdx] ?? 0) + tieFraction * Math.max(0, topTied - 1)
    );
    const excess = scoreInt - maxActive;
    return Math.round(
      Math.max(1, Math.min(topRank, topRank * Math.exp(-0.45 * excess)))
    );
  }

  if (scoreInt < cdf.minScore) {
    return totalManagers;
  }

  const idx = scoreInt - cdf.minScore;
  const above = aboveArr[idx] ?? 0;
  const tied = counts[idx] ?? 0;
  return Math.round(
    Math.max(
      1,
      Math.min(totalManagers, 1 + above + tieFraction * Math.max(0, tied - 1))
    )
  );
}

function lookupAnchorsPreSubsRank(
  totalPoints: number,
  anchors: readonly ScoreRankAnchor[],
  totalManagers: number
): number | null {
  if (anchors.length === 0) return null;

  const top = anchors[0]!;
  if (totalPoints >= top.preSubsScore) {
    const excess = totalPoints - top.preSubsScore;
    return Math.round(
      Math.max(1, Math.min(top.rank, top.rank * Math.exp(-0.35 * excess)))
    );
  }

  const bottom = anchors[anchors.length - 1]!;
  if (totalPoints <= bottom.preSubsScore) {
    const deficit = bottom.preSubsScore - totalPoints;
    const prev = anchors.length >= 2 ? anchors[anchors.length - 2]! : null;
    const bottomSlope = prev
      ? Math.max(
          200,
          Math.min(
            35_000,
            (bottom.rank - prev.rank) /
              Math.max(1, prev.preSubsScore - bottom.preSubsScore)
          )
        )
      : 1_500;
    return Math.round(
      Math.max(bottom.rank, Math.min(totalManagers, bottom.rank + deficit * bottomSlope))
    );
  }

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const hi = anchors[i]!;
    const lo = anchors[i + 1]!;
    if (totalPoints <= hi.preSubsScore && totalPoints >= lo.preSubsScore) {
      if (Math.abs(hi.preSubsScore - lo.preSubsScore) < 0.02) {
        return Math.round(hi.rank);
      }
      const t =
        (hi.preSubsScore - totalPoints) / (hi.preSubsScore - lo.preSubsScore);
      const logR =
        Math.log(Math.max(1, hi.rank)) +
        t * (Math.log(Math.max(1, lo.rank)) - Math.log(Math.max(1, hi.rank)));
      return Math.round(Math.max(1, Math.min(totalManagers, Math.exp(logR))));
    }
  }

  return Math.round(bottom.rank);
}

export function estimateExclusiveLiveOverallRank(
  ctx: ExclusiveLiveRankContext,
  totalPoints: number,
  options?: {
    previousOverallRank?: number | null;
    previousTotalPoints?: number | null;
  }
): number | null {
  if (!Number.isFinite(totalPoints)) return null;

  if (ctx.cdf) {
    const tieFraction = resolveTieFraction(
      ctx.cdf,
      options?.previousOverallRank ?? null,
      options?.previousTotalPoints ?? null
    );
    return lookupCdfPreSubsRank(
      totalPoints,
      ctx.cdf,
      tieFraction,
      ctx.totalManagers
    );
  }

  return lookupAnchorsPreSubsRank(totalPoints, ctx.anchors, ctx.totalManagers);
}

export function estimateExclusiveLiveGwRank(
  ctx: ExclusiveLiveRankContext,
  gwNetPoints: number
): number | null {
  const curve = ctx.gwRankCurve;
  if (!Number.isFinite(gwNetPoints) || curve.length === 0) return null;

  const first = curve[0]!;
  if (gwNetPoints <= first[0]) return Math.round(first[1]);

  const last = curve[curve.length - 1]!;
  if (gwNetPoints >= last[0]) return Math.round(last[1]);

  for (let i = 0; i < curve.length - 1; i += 1) {
    const lo = curve[i]!;
    const hi = curve[i + 1]!;
    if (gwNetPoints >= lo[0] && gwNetPoints <= hi[0]) {
      const span = hi[0] - lo[0];
      if (span <= 0) return Math.round(lo[1]);
      const t = (gwNetPoints - lo[0]) / span;
      return Math.round(lo[1] + t * (hi[1] - lo[1]));
    }
  }

  return Math.round(last[1]);
}

/**
 * Resolves the authoritative Overall Rank & GW Rank for an active/non-finalized
 * Exclusive Star GW row:
 *
 * 1. If `isFinalized` or `!useLive`, always returns the stored official DB rank.
 * 2. When `useLive` is active and we have a `liveRankCtx` for this GW:
 *    - Computes the real-time `estimatedOverallRank` from `scoreCdf` / `rankAnchors`.
 *    - If NO fixture is currently in play AND the stored DB snapshot's `totalPoints`
 *      already matches `liveTotalPoints` AND `storedOverallRank` agrees closely with
 *      `estimatedOverallRank` (within 8% or 25k ranks — proving our DB row was
 *      already synced AFTER FPL's latest official matchday batch, not left over
 *      from an earlier day when other managers moved), anchors to the EXACT
 *      official `storedOverallRank`!
 *    - Otherwise (match live, OR DB still holds stale pre-batch points/rank),
 *      returns the real-time `estimatedOverallRank` so the user NEVER sees a
 *      frozen pre-GW or Day-1 rank!
 */
export function resolveExclusiveLiveRanks(params: {
  isFinalized: boolean;
  useLive: boolean;
  storedGwPoints: number;
  storedTotalPoints: number;
  storedOverallRank: number | null;
  storedGwRank: number | null;
  liveGwGross: number;
  liveTotalPoints: number;
  transferCost: number;
  previousOverallRank: number | null;
  previousTotalPoints: number | null;
  liveRankCtx: ExclusiveLiveRankContext | null;
}): {
  overallRank: number | null;
  gwRank: number | null;
} {
  const {
    isFinalized,
    useLive,
    storedGwPoints,
    storedTotalPoints,
    storedOverallRank,
    storedGwRank,
    liveGwGross,
    liveTotalPoints,
    transferCost,
    previousOverallRank,
    previousTotalPoints,
    liveRankCtx,
  } = params;

  if (isFinalized || !useLive || !liveRankCtx) {
    return {
      overallRank: storedOverallRank,
      gwRank: storedGwRank,
    };
  }

  const estimatedOverallRank = estimateExclusiveLiveOverallRank(
    liveRankCtx,
    liveTotalPoints,
    {
      previousOverallRank,
      previousTotalPoints,
    }
  );
  const estimatedGwRank = estimateExclusiveLiveGwRank(
    liveRankCtx,
    liveGwGross - transferCost
  );

  // Can we lock onto the exact official rank already synced in Postgres?
  const storedPointsMatchLive =
    storedTotalPoints === liveTotalPoints && storedGwPoints === liveGwGross;

  const canTrustStoredOfficialRank =
    !liveRankCtx.hasInPlayFixture &&
    storedPointsMatchLive &&
    storedOverallRank !== null &&
    storedOverallRank > 0 &&
    (estimatedOverallRank === null ||
      Math.abs(storedOverallRank - estimatedOverallRank) <=
        Math.max(25_000, Math.round(estimatedOverallRank * 0.08)));

  if (canTrustStoredOfficialRank) {
    return {
      overallRank: storedOverallRank,
      gwRank: storedGwRank ?? estimatedGwRank,
    };
  }

  return {
    overallRank: estimatedOverallRank ?? storedOverallRank,
    gwRank: estimatedGwRank ?? storedGwRank,
  };
}
