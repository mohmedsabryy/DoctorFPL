import type { FplManagerPicks, FplManagerTransfer } from "./fpl-api";
import { checkSubstitution } from "./fpl-rules";
import {
  buildClubRankImpacts,
  buildLivePlayerMap,
  buildMatchdayStakes,
  buildSquadEdgeRadar,
  buildThreatPitchSquad,
  computeEoBreakdown,
  evaluateSquadLive,
  lookupWhatIfCurveRank,
  resolveLiveOverallAverageDisplay,
  type EoBreakdownResult,
  type EoPlayerImpactRow,
  type EvaluatedSquadLive,
  type LivePlayerMeta,
  type LivePlayerRuntime,
  type PlayerEoDualStat,
  type SpotlightImpactCard,
} from "./live-scoring";
import {
  decodeTickLiveBundle,
  decodeTickPlayers,
  type LiveTickSnapshotV1,
  type ManagerStaticBundleV1,
  type TickEoTriple,
  type TickNearBand,
  type TickScoreCdf,
} from "./live-tick-types";
import type { FplChipCode, FplManagerHistory } from "./profile";
import type { GameweekRef } from "@/server/services/fixtures";
import type { ProjectedFixture } from "@/server/services/live-matchday";
import type {
  BestBenchSwapOption,
  CaptainLeaderItem,
  GwTransferMoveItem,
  GwTransfersReceipt,
  LeagueActiveChipUser,
  LeagueOwnershipPlayerItem,
  LiveFixtureSummary,
  LiveManagerDashboardData,
  LiveMiniLeagueInsights,
  LiveMiniLeaguePayload,
  LiveMiniLeagueStandingItem,
  LiveRankIntelligence,
  PopularGwTransferItem,
  RankMilestoneItem,
  SeasonChipsSummary,
  TierChipUsage,
  WhatIfRankPoint,
} from "@/server/services/live-rank";

/**
 * Pure Client-Side (and Node-safe) Live Recomputation Engine (`< 2ms`).
 *
 * Combines ONE immutable `ManagerStaticBundleV1` (fetched once per GW) with
 * the globally CDN-cached `LiveTickSnapshotV1` (~25-35 KB gzipped) to compute
 * the entire `/live` dashboard & complete Mini-League standings locally with
 * ZERO server invocations, ZERO Redis commands, and ZERO FPL API calls.
 */

type ScoreRankAnchor = {
  rank: number;
  preSubsScore: number;
  postSubsScore: number;
};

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

function resolveUserTieFraction(
  cdf: DecodedScoreCdf | null,
  userPreGwRank: number | null,
  userPreGwTotal: number
): number {
  if (
    !cdf ||
    userPreGwRank === null ||
    userPreGwRank < 1 ||
    userPreGwTotal <= 0
  ) {
    return 0.5;
  }
  const idx = userPreGwTotal - cdf.minScore;
  if (idx < 0 || idx >= cdf.preGwCounts.length) return 0.5;
  const tied = cdf.preGwCounts[idx] ?? 0;
  if (tied < 20) return 0.5;
  const above = cdf.preGwAbove[idx] ?? 0;
  const uRaw = (userPreGwRank - 1 - above) / Math.max(1, tied - 1);
  // Guard against late-GW joiners or mismatched pre-GW ranks falling outside the tier.
  if (!Number.isFinite(uRaw) || uRaw < -0.5 || uRaw > 1.5) return 0.5;
  const uClamped = Math.max(0.05, Math.min(0.95, uRaw));
  // 25% Empirical Bayes shrinkage toward tier midpoint (0.5).
  return 0.5 + 0.75 * (uClamped - 0.5);
}

function lookupCdfIntegerRank(
  scoreInt: number,
  cdf: DecodedScoreCdf,
  mode: "preSubs" | "postSubs",
  tieFraction: number,
  totalManagers: number
): number {
  const counts = mode === "postSubs" ? cdf.postCounts : cdf.preCounts;
  const aboveArr = mode === "postSubs" ? cdf.postAbove : cdf.preAbove;
  const maxActive =
    mode === "postSubs" ? cdf.postMaxActiveScore : cdf.preMaxActiveScore;

  if (scoreInt > maxActive) {
    const topIdx = maxActive - cdf.minScore;
    const topTied = counts[topIdx] ?? 1;
    const topRank = Math.max(
      1,
      1 + (aboveArr[topIdx] ?? 0) + tieFraction * Math.max(0, topTied - 1)
    );
    const excess = scoreInt - maxActive;
    return Math.max(1, Math.min(topRank, topRank * Math.exp(-0.45 * excess)));
  }

  if (scoreInt < cdf.minScore) {
    return totalManagers;
  }

  const idx = scoreInt - cdf.minScore;
  const above = aboveArr[idx] ?? 0;
  const tied = counts[idx] ?? 0;
  return Math.max(
    1,
    Math.min(totalManagers, 1 + above + tieFraction * Math.max(0, tied - 1))
  );
}

function lookupCdfExactRank(
  score: number,
  cdf: DecodedScoreCdf,
  mode: "preSubs" | "postSubs",
  tieFraction: number,
  totalManagers: number
): number {
  const floorS = Math.floor(score);
  const frac = score - floorS;
  if (frac < 1e-6) {
    return lookupCdfIntegerRank(floorS, cdf, mode, tieFraction, totalManagers);
  }
  const rLo = lookupCdfIntegerRank(
    floorS,
    cdf,
    mode,
    tieFraction,
    totalManagers
  );
  const rHi = lookupCdfIntegerRank(
    floorS + 1,
    cdf,
    mode,
    tieFraction,
    totalManagers
  );
  return rLo + frac * (rHi - rLo);
}

function findMinScoreForRank(
  targetRank: number,
  mode: "preSubs" | "postSubs",
  cdf: DecodedScoreCdf,
  rankAtScore: (score: number, m: "preSubs" | "postSubs") => number
): number {
  let lo = cdf.minScore - 20;
  let hi = cdf.maxScore + 120;
  if (rankAtScore(lo, mode) <= targetRank) return lo;
  if (rankAtScore(hi, mode) > targetRank) return hi;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rankAtScore(mid, mode) <= targetRank) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
}

type NormalizedEoEntry = {
  eoFraction: number;
  ownershipFraction: number;
  captainFraction: number;
};

const MILESTONE_SPECS: ReadonlyArray<{ key: string; targetRank: number }> = [
  { key: "top1", targetRank: 1 },
  { key: "100", targetRank: 100 },
  { key: "1k", targetRank: 1_000 },
  { key: "5k", targetRank: 5_000 },
  { key: "10k", targetRank: 10_000 },
  { key: "25k", targetRank: 25_000 },
  { key: "50k", targetRank: 50_000 },
  { key: "100k", targetRank: 100_000 },
  { key: "250k", targetRank: 250_000 },
  { key: "500k", targetRank: 500_000 },
  { key: "1m", targetRank: 1_000_000 },
  { key: "2m", targetRank: 2_000_000 },
  { key: "3m", targetRank: 3_000_000 },
  { key: "5m", targetRank: 5_000_000 },
];

const ALL_SEASON_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

function buildMonotoneAnchors(raw: ScoreRankAnchor[]): ScoreRankAnchor[] {
  const sorted = [...raw]
    .filter((a) => a.rank >= 1 && Number.isFinite(a.preSubsScore))
    .sort((a, b) => a.rank - b.rank);

  if (sorted.length === 0) return [];

  const deduped: ScoreRankAnchor[] = [];
  for (const item of sorted) {
    const prev = deduped.at(-1);
    if (prev && Math.abs(prev.rank - item.rank) < 10) continue;
    deduped.push({ ...item });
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

function interpolateExactRankFromAnchors(
  score: number,
  anchors: readonly ScoreRankAnchor[],
  mode: "preSubs" | "postSubs",
  totalManagers: number
): number {
  if (anchors.length === 0) return totalManagers * 0.25;

  const pickScore = (a: ScoreRankAnchor) =>
    mode === "postSubs" ? a.postSubsScore : a.preSubsScore;

  const top = anchors[0]!;
  if (score >= pickScore(top)) {
    const excess = score - pickScore(top);
    const est = top.rank * Math.exp(-0.35 * excess);
    return Math.max(1, Math.min(top.rank, est));
  }

  const bottom = anchors[anchors.length - 1]!;
  if (score <= pickScore(bottom)) {
    const deficit = pickScore(bottom) - score;
    const prev = anchors.length >= 2 ? anchors[anchors.length - 2]! : null;
    const bottomSlope = prev
      ? Math.max(
          200,
          Math.min(
            35_000,
            (bottom.rank - prev.rank) /
              Math.max(1, pickScore(prev) - pickScore(bottom))
          )
        )
      : 1_500;
    const est = bottom.rank + deficit * bottomSlope;
    return Math.max(bottom.rank, Math.min(totalManagers, est));
  }

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const hi = anchors[i]!;
    const lo = anchors[i + 1]!;
    const sHi = pickScore(hi);
    const sLo = pickScore(lo);

    if (score <= sHi && score >= sLo) {
      if (Math.abs(sHi - sLo) < 0.02) {
        return hi.rank;
      }
      const t = (sHi - score) / (sHi - sLo);
      const logR =
        Math.log(Math.max(1, hi.rank)) +
        t * (Math.log(Math.max(1, lo.rank)) - Math.log(Math.max(1, hi.rank)));
      return Math.max(1, Math.min(totalManagers, Math.exp(logR)));
    }
  }

  return bottom.rank;
}

function interpolateScoreAtRank(
  targetRank: number,
  anchors: readonly ScoreRankAnchor[],
  mode: "preSubs" | "postSubs"
): number {
  if (anchors.length === 0) return 0;
  const pickScore = (a: ScoreRankAnchor) =>
    mode === "postSubs" ? a.postSubsScore : a.preSubsScore;

  if (targetRank <= anchors[0]!.rank) return pickScore(anchors[0]!);
  const last = anchors[anchors.length - 1]!;
  if (targetRank >= last.rank) return pickScore(last);

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const hi = anchors[i]!;
    const lo = anchors[i + 1]!;
    if (targetRank >= hi.rank && targetRank <= lo.rank) {
      const denom =
        Math.log(Math.max(1, lo.rank)) - Math.log(Math.max(1, hi.rank));
      const t =
        denom > 0
          ? (Math.log(Math.max(1, targetRank)) -
              Math.log(Math.max(1, hi.rank))) /
            denom
          : 0;
      return pickScore(hi) + t * (pickScore(lo) - pickScore(hi));
    }
  }

  return pickScore(last);
}

function lookupGwRankFromCurve(
  netGwPoints: number,
  curve: readonly [number, number][],
  totalManagers: number
): number | null {
  if (curve.length === 0) return null;
  if (netGwPoints <= curve[0]![0]) return curve[0]![1];
  const last = curve[curve.length - 1]!;
  if (netGwPoints >= last[0]) return last[1];

  let lo = 0;
  let hi = curve.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (curve[mid]![0] <= netGwPoints) lo = mid;
    else hi = mid;
  }
  const [x0, y0] = curve[lo]!;
  const [x1, y1] = curve[hi]!;
  if (x0 === netGwPoints) return y0;
  if (x1 === netGwPoints) return y1;
  const t = x1 > x0 ? (netGwPoints - x0) / (x1 - x0) : 0;
  return Math.max(1, Math.min(totalManagers, Math.round(y0 + t * (y1 - y0))));
}

function decodeEoRecord(
  rec: Record<number, TickEoTriple>
): Map<number, NormalizedEoEntry> {
  const map = new Map<number, NormalizedEoEntry>();
  for (const [pidStr, triple] of Object.entries(rec)) {
    map.set(Number(pidStr), {
      eoFraction: triple[0] / 1000,
      ownershipFraction: triple[1] / 1000,
      captainFraction: triple[2] / 1000,
    });
  }
  return map;
}

function interpolateNearBand(
  targetRank: number,
  bands: readonly TickNearBand[],
  fallbackTop10k: ReadonlyMap<number, NormalizedEoEntry>,
  fallbackAvgNet: number,
  fallbackCapAvg: number,
  fallbackChips: TierChipUsage
): {
  eoMap: Map<number, NormalizedEoEntry>;
  avgNet: number;
  capAvg: number;
  chips: TierChipUsage;
} {
  if (bands.length === 0) {
    return {
      eoMap: new Map(fallbackTop10k),
      avgNet: fallbackAvgNet,
      capAvg: fallbackCapAvg,
      chips: fallbackChips,
    };
  }

  if (targetRank <= bands[0]!.centerRank) {
    const b = bands[0]!;
    return {
      eoMap: decodeEoRecord(b.eo),
      avgNet: b.avgNet,
      capAvg: b.capAvg,
      chips: b.chips,
    };
  }
  const last = bands[bands.length - 1]!;
  if (targetRank >= last.centerRank) {
    return {
      eoMap: decodeEoRecord(last.eo),
      avgNet: last.avgNet,
      capAvg: last.capAvg,
      chips: last.chips,
    };
  }

  let lo = bands[0]!;
  let hi = last;
  for (let i = 0; i < bands.length - 1; i += 1) {
    const a = bands[i]!;
    const b = bands[i + 1]!;
    if (targetRank >= a.centerRank && targetRank <= b.centerRank) {
      lo = a;
      hi = b;
      break;
    }
  }

  const logA = Math.log10(Math.max(10, lo.centerRank));
  const logB = Math.log10(Math.max(10, hi.centerRank));
  const logT = Math.log10(Math.max(10, targetRank));
  const t = logB > logA ? Math.max(0, Math.min(1, (logT - logA) / (logB - logA))) : 0;
  const wA = 1 - t;
  const wB = t;

  const eoMap = new Map<number, NormalizedEoEntry>();
  const allKeys = new Set<string>([
    ...Object.keys(lo.eo),
    ...Object.keys(hi.eo),
  ]);
  for (const k of allKeys) {
    const pid = Number(k);
    const a = lo.eo[pid] ?? [0, 0, 0];
    const b = hi.eo[pid] ?? [0, 0, 0];
    eoMap.set(pid, {
      eoFraction: (a[0] * wA + b[0] * wB) / 1000,
      ownershipFraction: (a[1] * wA + b[1] * wB) / 1000,
      captainFraction: (a[2] * wA + b[2] * wB) / 1000,
    });
  }

  return {
    eoMap,
    avgNet: Math.round((lo.avgNet * wA + hi.avgNet * wB) * 10) / 10,
    capAvg: Math.round((lo.capAvg * wA + hi.capAvg * wB) * 10) / 10,
    chips: {
      wildcardPct:
        Math.round((lo.chips.wildcardPct * wA + hi.chips.wildcardPct * wB) * 10) /
        10,
      freehitPct:
        Math.round((lo.chips.freehitPct * wA + hi.chips.freehitPct * wB) * 10) /
        10,
      bboostPct:
        Math.round((lo.chips.bboostPct * wA + hi.chips.bboostPct * wB) * 10) / 10,
      tripleCapPct:
        Math.round(
          (lo.chips.tripleCapPct * wA + hi.chips.tripleCapPct * wB) * 10
        ) / 10,
    },
  };
}

function computeTemplateRating(
  userEval: EvaluatedSquadLive,
  top10kEoMap: ReadonlyMap<number, NormalizedEoEntry>
): number {
  if (top10kEoMap.size === 0) return 50;
  const sortedEos = [...top10kEoMap.values()]
    .map((x) => x.eoFraction)
    .sort((a, b) => b - a);
  const top11Sum = sortedEos
    .slice(0, 11)
    .reduce((sum, v) => sum + Math.min(1, v), 0);
  const bestCapExtra = Math.min(1, sortedEos[0] ?? 0);
  const maxOverlap = Math.max(1, top11Sum + bestCapExtra);

  let userOverlap = 0;
  for (const [elStr, mult] of Object.entries(userEval.multiplierByElement)) {
    if (mult <= 0) continue;
    const eo = top10kEoMap.get(Number(elStr))?.eoFraction ?? 0;
    userOverlap += Math.min(mult, eo);
  }
  return Math.max(0, Math.min(99, Math.round((userOverlap / maxOverlap) * 100)));
}

function buildSpotlightTriplets(
  userEval: EvaluatedSquadLive,
  nearEoMap: ReadonlyMap<number, NormalizedEoEntry>,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): {
  star: SpotlightImpactCard | null;
  flop: SpotlightImpactCard | null;
  killer: SpotlightImpactCard | null;
} {
  const activeOwnedSlots = [
    ...userEval.pitchStarters,
    ...userEval.benchSlots,
  ].filter(
    (s) =>
      s.isActiveScoring &&
      s.player !== null &&
      (s.minutes > 0 || s.allFixturesFinished)
  );

  let star: SpotlightImpactCard | null = null;
  let flop: SpotlightImpactCard | null = null;
  let bestFlopScore = -Infinity;

  for (const slot of activeOwnedSlots) {
    if (!slot.player) continue;
    const eoFrac =
      nearEoMap.get(slot.element)?.eoFraction ??
      slot.player.selectedByPercent / 100;
    const impact =
      Math.round((slot.effectiveMultiplier - eoFrac) * slot.rawPoints * 10) / 10;

    const card: SpotlightImpactCard = {
      player: slot.player,
      rawPoints: slot.rawPoints,
      multipliedPoints: slot.multipliedPoints,
      userMultiplier: slot.effectiveMultiplier,
      eoPercent: Math.round(eoFrac * 1000) / 10,
      netImpactPoints: impact,
      ranksSwung: 0,
    };

    if (
      slot.rawPoints >= 4 &&
      card.netImpactPoints >= 0.8 &&
      (!star ||
        card.netImpactPoints > star.netImpactPoints ||
        (card.netImpactPoints === star.netImpactPoints &&
          card.multipliedPoints > star.multipliedPoints))
    ) {
      star = card;
    }

    let letdownScore = -Infinity;
    if (slot.rawPoints <= 3) {
      const capPenalty = slot.effectiveMultiplier >= 2 ? 45 : 0;
      const priceWeight = Math.max(0, (slot.player.nowCost - 45) * 0.35);
      letdownScore =
        50 + capPenalty + priceWeight - slot.rawPoints * 9 - impact * 1.5;
    } else if (impact <= -1.0) {
      letdownScore = 15 - impact * 2;
    }

    if (letdownScore > bestFlopScore) {
      bestFlopScore = letdownScore;
      flop = card;
    }
  }

  if (flop && star && flop.player.id === star.player.id && activeOwnedSlots.length > 1) {
    flop = null;
  }

  let killer: SpotlightImpactCard | null = null;
  for (const [playerId, rt] of livePlayers.entries()) {
    if (rt.livePoints < 5) continue;
    if (flop && playerId === flop.player.id) continue;
    const userMult = userEval.multiplierByElement[playerId] ?? 0;
    const eoFrac =
      nearEoMap.get(playerId)?.eoFraction ?? rt.player.selectedByPercent / 100;
    if (eoFrac <= userMult) continue;

    const impact = Math.round((userMult - eoFrac) * rt.livePoints * 10) / 10;
    if (impact <= -1.0 && (!killer || impact < killer.netImpactPoints)) {
      killer = {
        player: rt.player,
        rawPoints: rt.livePoints,
        multipliedPoints: rt.livePoints * userMult,
        userMultiplier: userMult,
        eoPercent: Math.round(eoFrac * 1000) / 10,
        netImpactPoints: impact,
        ranksSwung: 0,
      };
    }
  }

  return { star, flop, killer };
}

function computeBestBenchSwap(
  userEval: EvaluatedSquadLive
): BestBenchSwapOption | null {
  if (userEval.activeChip === "bboost") return null;
  const starterRules = userEval.pitchStarters.map((s) => ({
    id: s.element,
    positionId: s.positionId,
    slot: s,
  }));
  const benchRules = userEval.benchSlots.map((b) => ({
    id: b.element,
    positionId: b.positionId,
    slot: b,
  }));

  let best: BestBenchSwapOption | null = null;
  for (const b of benchRules) {
    if (!b.slot.player) continue;
    for (const s of starterRules) {
      if (!s.slot.player) continue;
      if (s.slot.element === userEval.activeCaptainId) continue;
      const gain = b.slot.rawPoints - s.slot.rawPoints;
      if (gain < 2) continue;
      if (!checkSubstitution(starterRules, benchRules, s.id, b.id).allowed) {
        continue;
      }
      if (
        !best ||
        gain > best.gainPoints ||
        (gain === best.gainPoints && b.slot.rawPoints > best.benchPoints)
      ) {
        best = {
          benchPlayer: b.slot.player,
          benchPoints: b.slot.rawPoints,
          outStarter: s.slot.player,
          outStarterPoints: s.slot.rawPoints,
          gainPoints: gain,
        };
      }
    }
  }
  return best;
}

function buildFixtureSummaries(
  fixtures: readonly ProjectedFixture[],
  players: readonly LivePlayerMeta[]
): LiveFixtureSummary[] {
  const clubMeta = new Map<number, { short: string; code: number }>();
  for (const p of players) {
    if (!clubMeta.has(p.teamId)) {
      clubMeta.set(p.teamId, { short: p.teamShort, code: p.teamCode });
    }
  }
  return [...fixtures]
    .sort((a, b) => {
      const ta = a.kickoff_time ? Date.parse(a.kickoff_time) : 0;
      const tb = b.kickoff_time ? Date.parse(b.kickoff_time) : 0;
      return ta - tb || a.id - b.id;
    })
    .map((fix) => {
      const home = clubMeta.get(fix.team_h);
      const away = clubMeta.get(fix.team_a);
      return {
        id: fix.id,
        homeTeamId: fix.team_h,
        homeShort: home?.short ?? "---",
        homeCode: home?.code ?? 0,
        awayTeamId: fix.team_a,
        awayShort: away?.short ?? "---",
        awayCode: away?.code ?? 0,
        homeScore: fix.team_h_score,
        awayScore: fix.team_a_score,
        started: Boolean(fix.started) || fix.finished,
        finished: fix.finished,
        minutes: fix.minutes ?? 0,
        kickoffTime: fix.kickoff_time,
      };
    });
}

function buildSeasonChipsSummary(
  history: FplManagerHistory | null,
  currentGwId: number
): SeasonChipsSummary {
  const currentHalf: 1 | 2 = currentGwId <= 19 ? 1 : 2;
  const allSeasonUsed: Array<{ code: FplChipCode; gw: number }> = [];
  const usedInHalfSet = new Set<FplChipCode>();
  const usedThisHalf: Array<{ code: FplChipCode; gw: number }> = [];

  for (const ch of history?.chips ?? []) {
    for (const gw of ch.events) {
      allSeasonUsed.push({ code: ch.code, gw });
      const inCurrentHalf = currentHalf === 1 ? gw <= 19 : gw >= 20;
      if (inCurrentHalf) {
        usedInHalfSet.add(ch.code);
        usedThisHalf.push({ code: ch.code, gw });
      }
    }
  }
  allSeasonUsed.sort((a, b) => a.gw - b.gw);
  usedThisHalf.sort((a, b) => a.gw - b.gw);

  return {
    currentHalf,
    availableChips: ALL_SEASON_CHIPS.filter((c) => !usedInHalfSet.has(c)),
    usedThisHalf,
    allSeasonUsed,
  };
}

function buildGwTransfersReceipt(params: {
  transfers: readonly FplManagerTransfer[] | null;
  gameweekId: number;
  activeChip: FplChipCode | null;
  hitCost: number;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
}): GwTransfersReceipt {
  const { transfers, gameweekId, activeChip, hitCost, livePlayers } = params;

  if (activeChip === "wildcard" || activeChip === "freehit") {
    return { mode: "chip", moves: [], hitCost: 0, grossDiff: 0, netDiff: 0 };
  }

  const gwTransfers = (transfers ?? []).filter((t) => t.event === gameweekId);
  if (gwTransfers.length === 0) {
    return { mode: "rolled", moves: [], hitCost: 0, grossDiff: 0, netDiff: 0 };
  }

  const netOutIds: number[] = [];
  const netInIds: number[] = [];
  for (const tr of gwTransfers) {
    const outIdxInIns = netInIds.indexOf(tr.elementOut);
    if (outIdxInIns !== -1) netInIds.splice(outIdxInIns, 1);
    else netOutIds.push(tr.elementOut);

    const inIdxInOuts = netOutIds.indexOf(tr.elementIn);
    if (inIdxInOuts !== -1) netOutIds.splice(inIdxInOuts, 1);
    else netInIds.push(tr.elementIn);
  }
  if (netInIds.length === 0 || netOutIds.length === 0) {
    return { mode: "rolled", moves: [], hitCost: 0, grossDiff: 0, netDiff: 0 };
  }

  const inCostById = new Map<number, number>();
  const outCostById = new Map<number, number>();
  for (const tr of gwTransfers) {
    if (tr.elementInCost > 0) inCostById.set(tr.elementIn, tr.elementInCost);
    if (tr.elementOutCost > 0) outCostById.set(tr.elementOut, tr.elementOutCost);
  }

  const remainingOuts = [...netOutIds];
  const moves: GwTransferMoveItem[] = [];
  for (const inId of netInIds) {
    const inRt = livePlayers.get(inId);
    if (!inRt) continue;
    let matchIdx = remainingOuts.findIndex(
      (oid) => livePlayers.get(oid)?.player.positionId === inRt.player.positionId
    );
    if (matchIdx === -1) matchIdx = 0;
    const outId = remainingOuts.splice(matchIdx, 1)[0];
    if (outId === undefined) continue;
    const outRt = livePlayers.get(outId);
    if (!outRt) continue;

    moves.push({
      playerIn: inRt.player,
      inPoints: inRt.livePoints,
      inCostTenths: inCostById.get(inId) ?? inRt.player.nowCost,
      playerOut: outRt.player,
      outPoints: outRt.livePoints,
      outCostTenths: outCostById.get(outId) ?? outRt.player.nowCost,
      pointsDiff: inRt.livePoints - outRt.livePoints,
    });
  }

  if (moves.length === 0) {
    return { mode: "rolled", moves: [], hitCost: 0, grossDiff: 0, netDiff: 0 };
  }
  const grossDiff = moves.reduce((sum, m) => sum + m.pointsDiff, 0);
  return {
    mode: "made",
    moves,
    hitCost,
    grossDiff,
    netDiff: grossDiff - hitCost,
  };
}

function hydratePopularTransfers(
  pairs: readonly [number, number, number][],
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  userReceipt: GwTransfersReceipt
): PopularGwTransferItem[] {
  const userMoveKeys = new Set(
    userReceipt.moves.map((m) => `${m.playerOut.id}:${m.playerIn.id}`)
  );
  const out: PopularGwTransferItem[] = [];
  for (const [outId, inId, pct] of pairs) {
    const outRt = livePlayers.get(outId);
    const inRt = livePlayers.get(inId);
    if (!outRt || !inRt) continue;
    out.push({
      playerOut: outRt.player,
      outPoints: outRt.livePoints,
      playerIn: inRt.player,
      inPoints: inRt.livePoints,
      pointsDiff: inRt.livePoints - outRt.livePoints,
      percent: pct,
      isYourMove: userMoveKeys.has(`${outId}:${inId}`),
    });
  }
  return out;
}

/**
 * Rebuilds the ENTIRE `LiveManagerDashboardData` locally from a cached
 * `ManagerStaticBundleV1` + a CDN-delivered `LiveTickSnapshotV1` in `< 2ms`.
 */
export function computeDashboardFromTick(params: {
  staticBundle: ManagerStaticBundleV1;
  tick: LiveTickSnapshotV1;
  gameweeks: GameweekRef[];
  lean?: boolean;
}): LiveManagerDashboardData {
  const { staticBundle, tick, gameweeks, lean = true } = params;
  const players = decodeTickPlayers(tick.teams, tick.players);
  const liveBundle = decodeTickLiveBundle(tick);
  const livePlayers = buildLivePlayerMap(liveBundle, players);

  const userEval = evaluateSquadLive(
    staticBundle.picks,
    livePlayers,
    staticBundle.preGwTotalPoints,
    staticBundle.hitCost
  );

  const totalManagers = tick.totalManagers || 11_350_000;
  const userPreGwRank = staticBundle.preGwRank;
  const userPreGwTotal = staticBundle.preGwTotalPoints;
  const officialEntryHistory = staticBundle.picks.entryHistory;

  // Always build anchors strictly from `tick.rankAnchors` (captured atomically
  // from the cohort's League 314 strata at the exact same snapshot timestamp).
  // Never mix a per-manager League 314 row fetched at visit time `T2` with
  // cohort `stratumShifts` measured from `T1` — in live-updating FPL tables,
  // `T2` already includes live GW points and adding `postShift` double-counts
  // the entire Gameweek in both Safety Score and rank anchors.
  const rawAnchors: ScoreRankAnchor[] = tick.rankAnchors.map(
    ([rank, preSubsScore, postSubsScore]) => ({
      rank,
      preSubsScore,
      postSubsScore,
    })
  );

  const anchors = buildMonotoneAnchors(rawAnchors);
  const decodedCdf = decodeScoreCdf(tick.scoreCdf);
  const userTieFraction = resolveUserTieFraction(
    decodedCdf,
    userPreGwRank,
    userPreGwTotal
  );

  const rawRankAtScore = (
    score: number,
    mode: "preSubs" | "postSubs"
  ): number =>
    decodedCdf
      ? lookupCdfExactRank(
          score,
          decodedCdf,
          mode,
          userTieFraction,
          totalManagers
        )
      : interpolateExactRankFromAnchors(score, anchors, mode, totalManagers);

  let anyMatchInPlay = false;
  let anyFixtureStarted = false;
  let anyProvisionalBonusInGw = false;
  for (const rt of livePlayers.values()) {
    if (rt.hasInPlayFixture) anyMatchInPlay = true;
    if (rt.startedFixtures > 0 || rt.finishedFixtures > 0) {
      anyFixtureStarted = true;
    }
    if (rt.provisionalBonus > 0) anyProvisionalBonusInGw = true;
    if (anyMatchInPlay && anyFixtureStarted && anyProvisionalBonusInGw) break;
  }

  const rawInterpPreSubs = rawRankAtScore(
    userEval.preSubsLiveTotalPoints,
    "preSubs"
  );
  const rawInterpPostSubs = rawRankAtScore(userEval.liveTotalPoints, "postSubs");

  const overallLeagueMeta =
    staticBundle.leagues.find((l) => l.id === 314) ?? null;
  const preKickoffOfficialRank =
    !anyFixtureStarted &&
    userEval.grossGwPoints === 0 &&
    overallLeagueMeta?.entryRank &&
    overallLeagueMeta.entryRank > 0
      ? overallLeagueMeta.entryRank
      : null;

  const historyOfficialRank =
    officialEntryHistory?.overallRank && officialEntryHistory.overallRank > 0
      ? officialEntryHistory.overallRank
      : null;

  const canAnchorOfficial = Boolean(
    userEval.provisionalBonusTotal === 0 && !anyMatchInPlay
  );

  const latestFinishedFixtureReadyMs = tick.fixtures.reduce((maxMs, fix) => {
    if (!fix.finished || !fix.kickoff_time) return maxMs;
    const ko = Date.parse(fix.kickoff_time);
    if (Number.isNaN(ko)) return maxMs;
    // Require 150 mins after kickoff (~45 mins after FT) so FPL's post-match
    // `/entry/{id}/` rank batch has settled across all managers.
    return Math.max(maxMs, ko + 150 * 60_000);
  }, 0);

  const activeGwMetaForAvg = gameweeks.find((g) => g.id === tick.gw);
  const officialGwFinalized = Boolean(
    tick.officialGwFinalized ||
      (activeGwMetaForAvg?.finished && activeGwMetaForAvg?.dataChecked)
  );
  // Once Official FPL finalizes a GW (`finished && data_checked`), official
  // `/picks/` `entryHistory` & `/entry/` always reflect post-subs totals/ranks
  // even if the cohort snapshot was sampled before the final auto-sub batch.
  const effectiveOfficialHasAutoSubs = Boolean(
    tick.officialTableHasAutoSubs || officialGwFinalized
  );

  let officialCalibrationMode: "postSubs" | "preSubs" | "none" = "none";
  let resolvedAnchorOfficialRank: number | null = null;
  let rankCalibRatio = 1;

  if (preKickoffOfficialRank !== null) {
    // Before kickoff (0 pitch pts), FPL's Overall league `entryRank` already reflects
    // exact post-hit ranks (including -4/-8 deductions), whereas `picks.entryHistory`
    // stays pinned to pre-GW rank until the first match updates.
    officialCalibrationMode = "postSubs";
    resolvedAnchorOfficialRank = preKickoffOfficialRank;
    rankCalibRatio =
      preKickoffOfficialRank / Math.max(1, rawInterpPostSubs);
  } else if (
    canAnchorOfficial &&
    historyOfficialRank !== null &&
    effectiveOfficialHasAutoSubs &&
    officialEntryHistory?.totalPoints === userEval.liveTotalPoints
  ) {
    officialCalibrationMode = "postSubs";
    resolvedAnchorOfficialRank = historyOfficialRank;
    rankCalibRatio =
      historyOfficialRank / Math.max(1, rawInterpPostSubs);
  } else if (
    canAnchorOfficial &&
    historyOfficialRank !== null &&
    !effectiveOfficialHasAutoSubs &&
    officialEntryHistory?.totalPoints === userEval.preSubsLiveTotalPoints
  ) {
    officialCalibrationMode = "preSubs";
    resolvedAnchorOfficialRank = historyOfficialRank;
    rankCalibRatio =
      historyOfficialRank / Math.max(1, rawInterpPreSubs);
  } else if (
    canAnchorOfficial &&
    anyFixtureStarted &&
    !anyProvisionalBonusInGw &&
    effectiveOfficialHasAutoSubs &&
    staticBundle.officialOverallRank &&
    staticBundle.officialOverallRank > 0 &&
    staticBundle.officialOverallPoints === userEval.liveTotalPoints &&
    latestFinishedFixtureReadyMs > 0
  ) {
    const entryFetchedMs = staticBundle.officialEntryFetchedAt
      ? Date.parse(staticBundle.officialEntryFetchedAt)
      : NaN;
    if (
      officialGwFinalized ||
      (Number.isFinite(entryFetchedMs) &&
        entryFetchedMs >= latestFinishedFixtureReadyMs)
    ) {
      const candidateRatio =
        staticBundle.officialOverallRank / Math.max(1, rawInterpPostSubs);
      if (candidateRatio >= 0.92 && candidateRatio <= 1.08) {
        officialCalibrationMode = "postSubs";
        resolvedAnchorOfficialRank = staticBundle.officialOverallRank;
        rankCalibRatio = candidateRatio;
      }
    }
  } else if (
    canAnchorOfficial &&
    anyFixtureStarted &&
    !anyProvisionalBonusInGw &&
    !effectiveOfficialHasAutoSubs &&
    staticBundle.officialOverallRank &&
    staticBundle.officialOverallRank > 0 &&
    staticBundle.officialOverallPoints === userEval.preSubsLiveTotalPoints &&
    latestFinishedFixtureReadyMs > 0
  ) {
    // Between matchdays (e.g. Sunday night before Monday Night Football), FPL
    // updates `/entry/{id}/` immediately while `/picks/` `entryHistory` can lag
    // behind on the previous day's batch. Anchor safely when the entry fetch is
    // strictly newer than the latest matchday batch and agrees within ±8% of CDF.
    const entryFetchedMs = staticBundle.officialEntryFetchedAt
      ? Date.parse(staticBundle.officialEntryFetchedAt)
      : NaN;
    if (Number.isFinite(entryFetchedMs) && entryFetchedMs >= latestFinishedFixtureReadyMs) {
      const candidateRatio =
        staticBundle.officialOverallRank / Math.max(1, rawInterpPreSubs);
      if (candidateRatio >= 0.92 && candidateRatio <= 1.08) {
        officialCalibrationMode = "preSubs";
        resolvedAnchorOfficialRank = staticBundle.officialOverallRank;
        rankCalibRatio = candidateRatio;
      }
    }
  }

  const calibratedExactRank = (
    score: number,
    mode: "preSubs" | "postSubs"
  ): number => {
    if (
      officialCalibrationMode === "postSubs" &&
      mode === "postSubs" &&
      resolvedAnchorOfficialRank !== null &&
      Math.abs(score - userEval.liveTotalPoints) < 1e-6
    ) {
      return resolvedAnchorOfficialRank;
    }
    if (
      officialCalibrationMode === "preSubs" &&
      mode === "preSubs" &&
      resolvedAnchorOfficialRank !== null &&
      Math.abs(score - userEval.preSubsLiveTotalPoints) < 1e-6
    ) {
      return resolvedAnchorOfficialRank;
    }
    const raw = rawRankAtScore(score, mode);
    return Math.max(1, Math.min(totalManagers, raw * rankCalibRatio));
  };

  const calibratedRank = (score: number, mode: "preSubs" | "postSubs") =>
    Math.round(calibratedExactRank(score, mode));

  const preSubsRank = calibratedRank(
    userEval.preSubsLiveTotalPoints,
    "preSubs"
  );
  const postSubsRank = calibratedRank(userEval.liveTotalPoints, "postSubs");

  const calibratedScoreAtRank = (
    targetRank: number,
    mode: "preSubs" | "postSubs"
  ) =>
    interpolateScoreAtRank(
      Math.max(1, targetRank / Math.max(0.25, rankCalibRatio)),
      anchors,
      mode
    );

  const refRankForSafety = userPreGwRank ?? postSubsRank;

  // Safety Score = minimum integer GW points needed to avoid a Red Arrow.
  // When exact Empirical CDF is present, solve directly by binary search on
  // `calibratedRank(total, mode) <= refRankForSafety` so Safety Score and the
  // Green/Red Arrow badge can never contradict each other.
  let preSubsSafetyScore: number;
  let safetyScore: number;
  if (decodedCdf) {
    preSubsSafetyScore =
      findMinScoreForRank(
        refRankForSafety,
        "preSubs",
        decodedCdf,
        calibratedRank
      ) - userPreGwTotal;
    safetyScore =
      findMinScoreForRank(
        refRankForSafety,
        "postSubs",
        decodedCdf,
        calibratedRank
      ) - userPreGwTotal;
  } else {
    const preSubsRequiredTotal = calibratedScoreAtRank(
      refRankForSafety,
      "preSubs"
    );
    const postSubsRequiredTotal = calibratedScoreAtRank(
      refRankForSafety,
      "postSubs"
    );
    preSubsSafetyScore =
      Math.ceil(preSubsRequiredTotal - userPreGwTotal - 0.02) || 0;
    safetyScore =
      Math.ceil(postSubsRequiredTotal - userPreGwTotal - 0.02) || 0;
  }

  const rankDelta =
    userPreGwRank !== null ? userPreGwRank - postSubsRank : null;
  const preSubsRankDelta =
    userPreGwRank !== null ? userPreGwRank - preSubsRank : null;
  const rankDeltaPercent =
    userPreGwRank !== null && userPreGwRank > 0 && rankDelta !== null
      ? Math.round((rankDelta / userPreGwRank) * 1000) / 10
      : null;
  const preSubsDeltaPercent =
    userPreGwRank !== null && userPreGwRank > 0 && preSubsRankDelta !== null
      ? Math.round((preSubsRankDelta / userPreGwRank) * 1000) / 10
      : null;

  const canTrustOfficialPostGwRank = Boolean(
    !anyMatchInPlay &&
      userEval.provisionalBonusTotal === 0 &&
      effectiveOfficialHasAutoSubs &&
      officialEntryHistory?.rank &&
      officialEntryHistory.rank > 0 &&
      officialEntryHistory.totalPoints === userEval.liveTotalPoints
  );
  const canTrustOfficialPreGwRank = Boolean(
    !anyMatchInPlay &&
      userEval.provisionalBonusTotal === 0 &&
      !effectiveOfficialHasAutoSubs &&
      officialEntryHistory?.rank &&
      officialEntryHistory.rank > 0 &&
      officialEntryHistory.totalPoints === userEval.preSubsLiveTotalPoints
  );

  let gwRank: number | null = canTrustOfficialPostGwRank
    ? (officialEntryHistory?.rank ?? null)
    : null;
  if (anyFixtureStarted && gwRank === null) {
    gwRank =
      lookupGwRankFromCurve(
        userEval.netGwPoints,
        tick.gwRankCurve,
        totalManagers
      ) ??
      officialEntryHistory?.rank ??
      null;
  }

  let preSubsGwRank: number | null = canTrustOfficialPreGwRank
    ? (officialEntryHistory?.rank ?? null)
    : null;
  if (anyFixtureStarted && preSubsGwRank === null) {
    preSubsGwRank =
      lookupGwRankFromCurve(
        userEval.preSubsNetGwPoints,
        tick.preSubsGwRankCurve ?? tick.gwRankCurve,
        totalManagers
      ) ??
      gwRank ??
      null;
  }

  const {
    displayOverallAverage,
    preSubsDisplayOverallAverage,
    isOverallAverageOfficialFinal,
  } = resolveLiveOverallAverageDisplay({
    anyFixtureStarted,
    allFinished: tick.allFinished,
    allBonusConfirmed: tick.allBonusConfirmed,
    anyMatchInPlay,
    anyProvisionalBonusInGw,
    officialGwFinalized,
    officialTableHasAutoSubs: effectiveOfficialHasAutoSubs,
    officialAverageGross: tick.overallAverageGross,
    preSubsOverallAvgGross: tick.preSubsOverallAvgGross,
    postSubsOverallAvgGross: tick.postSubsOverallAvgGross,
    overallAverageNet: tick.overallAverageNet,
  });
  const preSubsTop10kAverageNet =
    tick.preSubsTop10kAverageNet ?? tick.top10kAverageNet;

  const normalizedTop10k = decodeEoRecord(tick.top10kEo);
  const targetRankForNear = userPreGwRank ?? postSubsRank;
  const nearResolved = interpolateNearBand(
    targetRankForNear,
    tick.nearBands,
    normalizedTop10k,
    tick.overallAverageNet,
    tick.overallCapAvg,
    tick.chipUsageTop10k
  );
  const normalizedNear = nearResolved.eoMap;

  const fullPlayerEoMap: Record<number, PlayerEoDualStat> = {};
  for (const [pid, rt] of livePlayers.entries()) {
    const t10Stat = normalizedTop10k.get(pid);
    const nrStat = normalizedNear.get(pid);
    const t10 = t10Stat?.eoFraction ?? 0;
    const nr = nrStat?.eoFraction ?? rt.player.selectedByPercent / 100;
    if (
      t10 >= 0.005 ||
      nr >= 0.005 ||
      rt.player.selectedByPercent >= 0.5 ||
      (userEval.multiplierByElement[pid] ?? 0) > 0
    ) {
      fullPlayerEoMap[pid] = {
        top10kEo: Math.round(t10 * 1000) / 10,
        nearEo: Math.round(nr * 1000) / 10,
        nearOwn:
          Math.round(
            (nrStat?.ownershipFraction ?? rt.player.selectedByPercent / 100) *
              1000
          ) / 10,
        nearCap: Math.round((nrStat?.captainFraction ?? 0) * 1000) / 10,
        top10kOwn: Math.round((t10Stat?.ownershipFraction ?? 0) * 1000) / 10,
        top10kCap: Math.round((t10Stat?.captainFraction ?? 0) * 1000) / 10,
        own: rt.player.selectedByPercent,
      };
    }
  }

  const activeCapSlot =
    [...userEval.pitchStarters, ...userEval.benchSlots].find(
      (s) => s.element === userEval.activeCaptainId
    ) ?? null;
  const activeCapRaw = activeCapSlot?.rawPoints ?? 0;
  const extraMultFactor = userEval.activeChip === "3xc" ? 2 : 1;
  let bestAltSlot: (typeof userEval.pitchStarters)[number] | null = null;
  for (const s of [...userEval.pitchStarters, ...userEval.benchSlots]) {
    if (!s.isActiveScoring || !s.player) continue;
    if (s.element === userEval.activeCaptainId) continue;
    if (
      s.rawPoints > activeCapRaw &&
      (!bestAltSlot || s.rawPoints > bestAltSlot.rawPoints)
    ) {
      bestAltSlot = s;
    }
  }
  const bestSquadAlternative =
    bestAltSlot && bestAltSlot.player
      ? {
          player: bestAltSlot.player,
          rawPoints: bestAltSlot.rawPoints,
          missedExtraPoints:
            (bestAltSlot.rawPoints - activeCapRaw) * extraMultFactor,
        }
      : null;

  const extractTopCaptains = (
    tierMap: ReadonlyMap<number, NormalizedEoEntry>
  ): CaptainLeaderItem[] => {
    const list: CaptainLeaderItem[] = [];
    for (const [pid, st] of tierMap.entries()) {
      if (st.captainFraction < 0.01) continue;
      const rt = livePlayers.get(pid);
      if (!rt) continue;
      list.push({
        player: rt.player,
        captainPercent: Math.round(st.captainFraction * 1000) / 10,
        ownershipPercent: Math.round(st.ownershipFraction * 1000) / 10,
        rawPoints: rt.livePoints,
        doubledPoints: rt.livePoints * 2,
        isYourCaptain: pid === userEval.activeCaptainId,
      });
    }
    list.sort((a, b) => b.captainPercent - a.captainPercent);
    return list.slice(0, 5);
  };

  const milestones: RankMilestoneItem[] = MILESTONE_SPECS.filter(
    (m) => m.targetRank < totalManagers
  ).map((m) => {
    const req = decodedCdf
      ? findMinScoreForRank(m.targetRank, "postSubs", decodedCdf, calibratedRank)
      : Math.ceil(calibratedScoreAtRank(m.targetRank, "postSubs"));
    return {
      key: m.key,
      targetRank: m.targetRank,
      requiredScore: req,
      pointsAway: Math.max(0, req - userEval.liveTotalPoints),
      signedDiffFromViewer: userEval.liveTotalPoints - req,
    };
  });

  const whatIfCurve: WhatIfRankPoint[] = [];
  const centerScore = userEval.liveTotalPoints;
  for (let delta = -35; delta <= 65; delta += 1) {
    const sc = centerScore + delta;
    whatIfCurve.push({
      score: sc,
      preSubsRank: calibratedRank(sc, "preSubs"),
      postSubsRank: calibratedRank(sc, "postSubs"),
    });
  }

  const rankAtMinus2 = calibratedExactRank(centerScore - 2, "postSubs");
  const rankAtPlus2 = calibratedExactRank(centerScore + 2, "postSubs");
  const ranksPerPoint = Math.max(
    1,
    Math.round(Math.abs(rankAtMinus2 - rankAtPlus2) / 4)
  );

  const computeRanksSwung = (exactNetImpactPoints: number): number => {
    if (Math.abs(exactNetImpactPoints) < 0.05) return 0;
    const rankWithout = lookupWhatIfCurveRank(
      centerScore - exactNetImpactPoints,
      whatIfCurve,
      postSubsRank,
      totalManagers
    );
    return rankWithout - postSubsRank;
  };

  const exactCardSwing = (card: SpotlightImpactCard): number =>
    computeRanksSwung(
      (card.userMultiplier - card.eoPercent / 100) * card.rawPoints
    );

  const spotlights = buildSpotlightTriplets(
    userEval,
    normalizedNear,
    livePlayers
  );
  const spotlightsTop10k = buildSpotlightTriplets(
    userEval,
    normalizedTop10k,
    livePlayers
  );
  if (spotlights.star) spotlights.star.ranksSwung = exactCardSwing(spotlights.star);
  if (spotlights.flop) spotlights.flop.ranksSwung = exactCardSwing(spotlights.flop);
  if (spotlights.killer) {
    spotlights.killer.ranksSwung = exactCardSwing(spotlights.killer);
  }
  if (spotlightsTop10k.star) {
    spotlightsTop10k.star.ranksSwung = exactCardSwing(spotlightsTop10k.star);
  }
  if (spotlightsTop10k.flop) {
    spotlightsTop10k.flop.ranksSwung = exactCardSwing(spotlightsTop10k.flop);
  }
  if (spotlightsTop10k.killer) {
    spotlightsTop10k.killer.ranksSwung = exactCardSwing(spotlightsTop10k.killer);
  }

  const hydrateEoRanks = (bd: EoBreakdownResult): EoBreakdownResult => {
    const hydrate = (rows: EoPlayerImpactRow[]) =>
      rows.map((r) => ({
        ...r,
        ranksSwung: computeRanksSwung(
          (r.userMultiplier - r.eoPercent / 100) * r.livePoints
        ),
      }));
    return {
      boosters: hydrate(bd.boosters),
      threatsScored: hydrate(bd.threatsScored),
      threatsRemaining: hydrate(bd.threatsRemaining),
      rivalBlanks: hydrate(bd.rivalBlanks),
    };
  };

  const emptyEoResult: EoBreakdownResult = {
    boosters: [],
    threatsScored: [],
    threatsRemaining: [],
    rivalBlanks: [],
  };
  const emptyChips: TierChipUsage = {
    wildcardPct: 0,
    freehitPct: 0,
    bboostPct: 0,
    tripleCapPct: 0,
  };

  const eoNearRank = lean
    ? spotlights.killer
      ? emptyEoResult
      : (() => {
          const full = hydrateEoRanks(
            computeEoBreakdown(userEval, normalizedNear, livePlayers)
          );
          return {
            boosters: [],
            threatsScored: full.threatsScored.slice(0, 1),
            threatsRemaining: [],
            rivalBlanks: [],
          };
        })()
    : hydrateEoRanks(computeEoBreakdown(userEval, normalizedNear, livePlayers));

  const eoTop10k = lean
    ? emptyEoResult
    : hydrateEoRanks(computeEoBreakdown(userEval, normalizedTop10k, livePlayers));

  const threatPitch = buildThreatPitchSquad({
    livePlayers,
    playerEoMap: fullPlayerEoMap,
    userEval,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
  });

  const slimEoMap: Record<number, PlayerEoDualStat> = {};
  if (lean) {
    for (const [k, v] of Object.entries(fullPlayerEoMap)) {
      slimEoMap[Number(k)] = { nearEo: v.nearEo, top10kEo: v.top10kEo };
    }
  }

  const rankIntel: LiveRankIntelligence = {
    preGwRank: userPreGwRank,
    estimatedLiveRank: postSubsRank,
    preSubsRank,
    postSubsRank,
    rankDelta,
    preSubsRankDelta,
    rankDeltaPercent,
    preSubsDeltaPercent,
    gwRank,
    preSubsGwRank,
    overallRankPercent: Math.max(
      0.1,
      Math.round((postSubsRank / totalManagers) * 1000) / 10
    ),
    safetyScore,
    preSubsSafetyScore,
    safetyDelta: userEval.netGwPoints - safetyScore,
    templateRating: computeTemplateRating(userEval, normalizedTop10k),
    eliteAverageNet: tick.eliteAverageNet,
    top10kAverageNet: tick.top10kAverageNet,
    preSubsTop10kAverageNet,
    nearRankAverageNet: nearResolved.avgNet,
    overallAverageNet: tick.overallAverageNet,
    overallAverageGross: tick.overallAverageGross,
    displayOverallAverage,
    preSubsDisplayOverallAverage,
    isOverallAverageOfficialFinal,
    totalManagers,
    cohortSampleSize: tick.cohortSize,
    captainComparison: {
      yourCaptainName: activeCapSlot?.player?.webName ?? null,
      yourCaptainCode: activeCapSlot?.player?.code ?? null,
      yourCaptainPoints: activeCapSlot?.multipliedPoints ?? 0,
      nearRankAvg: nearResolved.capAvg,
      top10kAvg: tick.top10kCapAvg,
      eliteAvg: tick.eliteCapAvg,
      overallAvg: tick.overallCapAvg,
      bestSquadAlternative,
    },
    captainLeadersNear: lean ? [] : extractTopCaptains(normalizedNear),
    captainLeadersTop10k: lean ? [] : extractTopCaptains(normalizedTop10k),
    chipUsageNear: lean ? emptyChips : nearResolved.chips,
    chipUsageTop10k: lean ? emptyChips : tick.chipUsageTop10k,
    starPlayer: spotlights.star,
    flopPlayer: spotlights.flop,
    killerPlayer: spotlights.killer,
    spotlightsTop10k,
    milestones,
    ranksPerPoint,
    bestBenchSwap: computeBestBenchSwap(userEval),
    threatSquadNear: threatPitch.squad,
    threatRanksLostNear: threatPitch.ranksLostByElement,
    whatIfCurve,
    playerEoMap: lean ? slimEoMap : fullPlayerEoMap,
    eoNearRank,
    eoTop10k,
  };

  const fixtureSummaries = buildFixtureSummaries(tick.fixtures, players);
  const edgeRadar = buildSquadEdgeRadar(userEval);
  const matchdayStakes = buildMatchdayStakes({
    fixtures: fixtureSummaries,
    userEval,
    playerEoMap: fullPlayerEoMap,
    livePlayers,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
  });
  const clubImpacts = buildClubRankImpacts({
    fixtures: fixtureSummaries,
    userEval,
    playerEoMap: fullPlayerEoMap,
    livePlayers,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
  });
  const transfersReceipt = buildGwTransfersReceipt({
    transfers: staticBundle.transfers,
    gameweekId: tick.gw,
    activeChip: userEval.activeChip,
    hitCost: userEval.transferHitCost,
    livePlayers,
  });
  const popularTransfers = hydratePopularTransfers(
    tick.popularPairs,
    livePlayers,
    transfersReceipt
  );
  const seasonChips = buildSeasonChipsSummary(staticBundle.history, tick.gw);

  return {
    gameweekId: tick.gw,
    gameweeks,
    manager: staticBundle.manager,
    squad: userEval,
    transfersReceipt,
    popularTransfers,
    seasonChips,
    allPlayers: lean ? [] : players,
    whatIfLiveStats: {},
    rank: rankIntel,
    edgeRadar,
    matchdayStakes,
    clubImpacts,
    leagues: staticBundle.leagues,
    fixtures: fixtureSummaries,
    allMatchesFinished: tick.allFinished,
    allBonusConfirmed: tick.allBonusConfirmed,
    isCohortWarming: tick.cohortSize === 0,
    meta: {
      updatedAt: tick.updatedAt,
      stale: false,
      source: "redis",
    },
  };
}

function reconstructPicksFromEvaluatedSquad(
  sq: EvaluatedSquadLive,
  hitCost: number
): FplManagerPicks {
  const allSlots = [...sq.pitchStarters, ...sq.benchSlots].sort(
    (a, b) => a.originalSlot - b.originalSlot
  );
  return {
    activeChip: sq.activeChip,
    entryHistory: {
      event: 0,
      points: sq.grossGwPoints,
      totalPoints: sq.liveTotalPoints,
      rank: null,
      overallRank: null,
      bank: 0,
      value: 0,
      eventTransfers: 0,
      eventTransfersCost: hitCost,
      pointsOnBench: sq.benchPoints,
    },
    automaticSubs: [],
    picks: allSlots.map((slot) => ({
      element: slot.element,
      position: slot.originalSlot,
      multiplier:
        slot.isCaptain
          ? sq.activeChip === "3xc"
            ? 3
            : 2
          : slot.originalSlot <= 11 || sq.activeChip === "bboost"
            ? 1
            : 0,
      isCaptain: slot.isCaptain,
      isViceCaptain: slot.isViceCaptain,
    })),
  };
}

function reEvaluateStandingItem(
  item: LiveMiniLeagueStandingItem,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): LiveMiniLeagueStandingItem {
  if (!item.squad) return item;
  const picks = reconstructPicksFromEvaluatedSquad(
    item.squad,
    item.transferHitCost
  );
  const ev = evaluateSquadLive(
    picks,
    livePlayers,
    item.preGwTotalPoints,
    item.transferHitCost
  );
  const activeCapSlot =
    [...ev.pitchStarters, ...ev.benchSlots].find(
      (s) => s.element === ev.activeCaptainId
    ) ?? null;

  return {
    ...item,
    liveGrossGwPoints: ev.grossGwPoints,
    liveNetGwPoints: ev.netGwPoints,
    liveTotalPoints: ev.liveTotalPoints,
    activeChip: ev.activeChip,
    captainId: ev.activeCaptainId,
    captainName: activeCapSlot?.player?.webName ?? null,
    captainPoints: activeCapSlot?.multipliedPoints ?? 0,
    viceCaptainActivated: ev.viceCaptainActivated,
    playedScoringSlots: ev.playedScoringSlots,
    totalScoringSlots: ev.totalScoringSlots,
    remainingFixtureAppearances: ev.remainingFixtureAppearances,
    squad: ev,
  };
}

function rebuildCompleteLeagueInsights(params: {
  rows: readonly LiveMiniLeagueStandingItem[];
  viewerRow: LiveMiniLeagueStandingItem | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  viewerManagerId: number | null;
}): LiveMiniLeagueInsights {
  const { rows, viewerRow, livePlayers, viewerManagerId } = params;
  const squadsInSample = rows.filter((r) => r.squad !== null);
  const sampleSize = squadsInSample.length;
  const viewerInSample =
    viewerManagerId !== null &&
    squadsInSample.some((s) => s.entry === viewerManagerId);

  const capCounts = new Map<number, number>();
  const ownerCounts = new Map<number, number>();
  const multSums = new Map<number, number>();
  const chipCounts = { wildcard: 0, freehit: 0, bboost: 0, tripleCaptain: 0 };
  const activeChipUsers: LeagueActiveChipUser[] = [];

  let gwPtsTotal = 0;
  let gwKing: LiveMiniLeagueInsights["gwAwards"]["gwKing"] = null;
  let biggestClimber: LiveMiniLeagueInsights["gwAwards"]["biggestClimber"] = null;
  let benchPain: LiveMiniLeagueInsights["gwAwards"]["benchPain"] = null;

  for (const row of squadsInSample) {
    const sq = row.squad!;
    gwPtsTotal += row.liveNetGwPoints;

    if (!gwKing || row.liveNetGwPoints > gwKing.gwPoints) {
      gwKing = {
        entry: row.entry,
        teamName: row.entryName || row.playerName,
        managerName: row.playerName,
        gwPoints: row.liveNetGwPoints,
        isViewer: row.isViewer,
        isFullLeagueExact: true,
      };
    }
    if (
      row.leagueRankDelta > 0 &&
      (!biggestClimber || row.leagueRankDelta > biggestClimber.rankDelta)
    ) {
      biggestClimber = {
        entry: row.entry,
        teamName: row.entryName || row.playerName,
        managerName: row.playerName,
        rankDelta: row.leagueRankDelta,
        newRank: row.liveLeagueRank,
        isViewer: row.isViewer,
      };
    }
    if (
      row.activeChip !== "bboost" &&
      sq.benchPoints >= 6 &&
      (!benchPain || sq.benchPoints > benchPain.benchPoints)
    ) {
      benchPain = {
        entry: row.entry,
        teamName: row.entryName || row.playerName,
        managerName: row.playerName,
        benchPoints: sq.benchPoints,
        isViewer: row.isViewer,
      };
    }
    if (sq.activeCaptainId) {
      capCounts.set(
        sq.activeCaptainId,
        (capCounts.get(sq.activeCaptainId) ?? 0) + 1
      );
    }
    if (sq.activeChip) {
      if (sq.activeChip === "wildcard") chipCounts.wildcard += 1;
      else if (sq.activeChip === "freehit") chipCounts.freehit += 1;
      else if (sq.activeChip === "bboost") chipCounts.bboost += 1;
      else if (sq.activeChip === "3xc") chipCounts.tripleCaptain += 1;
      activeChipUsers.push({
        entry: row.entry,
        teamName: row.entryName || row.playerName,
        managerName: row.playerName,
        chip: sq.activeChip,
        gwPoints: row.liveNetGwPoints,
        isViewer: row.isViewer,
      });
    }
    for (const [elStr, mult] of Object.entries(sq.multiplierByElement)) {
      if (mult > 0) {
        const elId = Number(elStr);
        ownerCounts.set(elId, (ownerCounts.get(elId) ?? 0) + 1);
        multSums.set(elId, (multSums.get(elId) ?? 0) + mult);
      }
    }
  }

  activeChipUsers.sort((a, b) => b.gwPoints - a.gwPoints);
  const leagueAvgGwPoints =
    sampleSize > 0 ? Math.round((gwPtsTotal / sampleSize) * 10) / 10 : 0;
  const viewerCaptainId = viewerRow?.squad?.activeCaptainId ?? null;
  const viewerMultMap = viewerRow?.squad?.multiplierByElement ?? {};

  const topCaptains = [...capCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([pid, count]) => {
      const rt = livePlayers.get(pid);
      if (!rt) return null;
      return {
        player: rt.player,
        count,
        percent: sampleSize > 0 ? Math.round((count / sampleSize) * 100) : 0,
        rawPoints: rt.livePoints,
        doubledPoints: rt.livePoints * 2,
        isYourCaptain: viewerCaptainId === pid,
      };
    })
    .filter(
      (x): x is LiveMiniLeagueInsights["topCaptains"][number] => x !== null
    );

  const bestCaptainEntry = [...topCaptains].sort(
    (a, b) => b.doubledPoints - a.doubledPoints || b.count - a.count
  )[0];
  const bestCaptain =
    bestCaptainEntry && bestCaptainEntry.doubledPoints > 0
      ? {
          player: bestCaptainEntry.player,
          multipliedPoints: bestCaptainEntry.doubledPoints,
          count: bestCaptainEntry.count,
          percent: bestCaptainEntry.percent,
          isYourCaptain: bestCaptainEntry.isYourCaptain,
        }
      : null;

  const leagueOwnershipAll: LeagueOwnershipPlayerItem[] = [];
  if (sampleSize > 0) {
    for (const [pid, owners] of ownerCounts.entries()) {
      const rt = livePlayers.get(pid);
      if (!rt) continue;
      const caps = capCounts.get(pid) ?? 0;
      const mSum = multSums.get(pid) ?? owners;
      const ownerPercent = Math.round((owners / sampleSize) * 100);
      const captainPercent = Math.round((caps / sampleSize) * 100);
      const eoPercent = Math.round((mSum / sampleSize) * 100);
      const viewerMultiplier = viewerMultMap[pid] ?? 0;
      const isThreat =
        (viewerMultiplier === 0 && eoPercent >= 25) ||
        (viewerMultiplier > 0 && eoPercent >= viewerMultiplier * 100 + 25);
      const isUniqueYours =
        viewerMultiplier > 0 && owners === 1 && sampleSize >= 2;
      leagueOwnershipAll.push({
        player: rt.player,
        ownerCount: owners,
        ownerPercent,
        captainCount: caps,
        captainPercent,
        eoPercent,
        livePoints: rt.livePoints,
        viewerMultiplier,
        isThreat,
        isUniqueYours,
      });
    }
  }
  leagueOwnershipAll.sort(
    (a, b) =>
      b.eoPercent - a.eoPercent ||
      b.ownerCount - a.ownerCount ||
      b.livePoints - a.livePoints
  );

  let biggestLeagueThreat: LiveMiniLeagueInsights["biggestLeagueThreat"] = null;
  let maxThreatScore = 0;
  for (const item of leagueOwnershipAll) {
    if (!item.isThreat || item.livePoints < 4) continue;
    const damage = (item.eoPercent / 100 - item.viewerMultiplier) * item.livePoints;
    if (damage > maxThreatScore) {
      maxThreatScore = damage;
      biggestLeagueThreat = {
        player: item.player,
        ownerPercent: item.ownerPercent,
        eoPercent: item.eoPercent,
        livePoints: item.livePoints,
      };
    }
  }

  let uniqueViewerDifferential: LiveMiniLeagueInsights["uniqueViewerDifferential"] =
    null;
  if (viewerRow?.squad && sampleSize >= 2) {
    const activeViewerSlots = [
      ...viewerRow.squad.pitchStarters,
      ...viewerRow.squad.benchSlots,
    ].filter((s) => s.isActiveScoring && s.player !== null);
    for (const slot of activeViewerSlots) {
      const owners = ownerCounts.get(slot.element) ?? (viewerInSample ? 1 : 0);
      const pct = Math.round((owners / sampleSize) * 100);
      if (pct > 30 && owners > 1) continue;
      if (slot.rawPoints < 4 && slot.allFixturesFinished) continue;
      if (
        !uniqueViewerDifferential ||
        slot.rawPoints > uniqueViewerDifferential.rawPoints ||
        (slot.rawPoints === uniqueViewerDifferential.rawPoints &&
          pct < uniqueViewerDifferential.leagueOwnershipPct)
      ) {
        uniqueViewerDifferential = {
          player: slot.player!,
          rawPoints: slot.rawPoints,
          leagueOwnershipPct: pct,
          ownerCount: owners,
        };
      }
    }
  }

  return {
    scope: "full",
    sampleSize,
    leagueAvgGwPoints,
    topCaptains,
    chipCounts,
    officialOverall: null,
    activeChipUsers,
    gwAwards: { gwKing, biggestClimber, benchPain, bestCaptain },
    leagueOwnership: leagueOwnershipAll.slice(0, 18),
    biggestLeagueThreat,
    uniqueViewerDifferential,
  };
}

/**
 * Re-evaluates a loaded Mini-League payload locally in `< 5ms` from a new
 * `LiveTickSnapshotV1` without firing ANY `/api/live/league` or FPL requests!
 *
 * For single-page complete leagues (`<= 50` members, the vast majority of
 * private leagues), standings + ranks + gaps + insights stay 100% exact.
 * For multi-page leagues, returns `null` only if a full cross-page re-sort
 * requires server pagination (which still hits Redis L1/L2, NEVER bypassing cache).
 */
export function recomputeMiniLeagueFromTick(params: {
  prev: LiveMiniLeaguePayload;
  tick: LiveTickSnapshotV1;
  viewerManagerId: number | null;
}): LiveMiniLeaguePayload | null {
  const { prev, tick, viewerManagerId } = params;
  if (prev.gameweekId !== tick.gw) return null;

  // Multi-page complete leagues (> 50 members) need all pages for cross-page sort;
  // let the caller do a gentle Redis-cached fetch (without `forceFresh`!).
  if (prev.insights.scope === "full" && (prev.league.totalPages ?? 1) > 1) {
    return null;
  }

  const players = decodeTickPlayers(tick.teams, tick.players);
  const livePlayers = buildLivePlayerMap(decodeTickLiveBundle(tick), players);

  const updatedStandings = prev.standings.map((item) =>
    reEvaluateStandingItem(item, livePlayers)
  );
  const updatedPinned = prev.pinnedViewerRow
    ? reEvaluateStandingItem(prev.pinnedViewerRow, livePlayers)
    : null;
  const updatedLeaderRaw = prev.leagueLeader
    ? reEvaluateStandingItem(prev.leagueLeader, livePlayers)
    : null;
  const updatedHighlights = prev.highlightRivals.map((item) =>
    reEvaluateStandingItem(item, livePlayers)
  );

  const pageOffset = (prev.league.page - 1) * 50;
  const byOverall = [...updatedStandings].sort(
    (a, b) =>
      b.liveTotalPoints - a.liveTotalPoints ||
      b.liveNetGwPoints - a.liveNetGwPoints ||
      a.officialRank - b.officialRank
  );

  const leaderPoints =
    prev.league.page === 1
      ? (byOverall[0]?.liveTotalPoints ?? 0)
      : (updatedLeaderRaw?.liveTotalPoints ?? byOverall[0]?.liveTotalPoints ?? 0);

  let prevTotal: number | null = null;
  let tiedRank = pageOffset + 1;
  const rankedOverall = byOverall.map((item, idx) => {
    if (prevTotal === null || item.liveTotalPoints < prevTotal) {
      tiedRank = pageOffset + idx + 1;
      prevTotal = item.liveTotalPoints;
    }
    const liveLeagueRank = tiedRank;
    const leagueRankDelta =
      item.preGwLeagueRank > 0 ? item.preGwLeagueRank - liveLeagueRank : 0;
    return {
      ...item,
      liveLeagueRank,
      leagueRankDelta,
      pointsGapToLeader: item.liveTotalPoints - leaderPoints,
    };
  });

  const viewerRow =
    rankedOverall.find((r) => r.isViewer) ?? updatedPinned ?? null;
  const viewerLiveTotal = viewerRow?.liveTotalPoints ?? null;

  const withViewerGaps = rankedOverall.map((item) => ({
    ...item,
    pointsGapToViewer:
      viewerLiveTotal !== null ? item.liveTotalPoints - viewerLiveTotal : 0,
  }));

  const byGw = [...withViewerGaps].sort(
    (a, b) =>
      b.liveNetGwPoints - a.liveNetGwPoints ||
      b.liveTotalPoints - a.liveTotalPoints ||
      a.liveLeagueRank - b.liveLeagueRank
  );
  const gwRankMap = new Map<number, number>();
  let prevGw: number | null = null;
  let curGwRank = 1;
  byGw.forEach((item, idx) => {
    if (prevGw === null || item.liveNetGwPoints < prevGw) {
      curGwRank = idx + 1;
      prevGw = item.liveNetGwPoints;
    }
    gwRankMap.set(item.entry, curGwRank);
  });

  const standings = (
    prev.league.sortMode === "gw" ? byGw : withViewerGaps
  ).map((item) => ({
    ...item,
    gwLeagueRank: gwRankMap.get(item.entry) ?? item.liveLeagueRank,
  }));

  const viewerIdxOverall = withViewerGaps.findIndex((r) => r.isViewer);
  const chaseAboveRow =
    prev.insights.scope === "full" && viewerIdxOverall > 0
      ? withViewerGaps[viewerIdxOverall - 1]!
      : prev.chaseAboveRow
        ? reEvaluateStandingItem(prev.chaseAboveRow, livePlayers)
        : null;

  const leagueLeader =
    prev.league.page === 1 ? (withViewerGaps[0] ?? null) : updatedLeaderRaw;

  const insights =
    prev.insights.scope === "full"
      ? rebuildCompleteLeagueInsights({
          rows: withViewerGaps,
          viewerRow,
          livePlayers,
          viewerManagerId,
        })
      : prev.insights;

  return {
    ...prev,
    standings,
    pinnedViewerRow: updatedPinned
      ? {
          ...updatedPinned,
          pointsGapToLeader: updatedPinned.liveTotalPoints - leaderPoints,
          pointsGapToViewer: 0,
        }
      : null,
    leagueLeader,
    chaseAboveRow,
    highlightRivals: updatedHighlights.map((h) => ({
      ...h,
      pointsGapToLeader: h.liveTotalPoints - leaderPoints,
      pointsGapToViewer:
        viewerLiveTotal !== null ? h.liveTotalPoints - viewerLiveTotal : 0,
    })),
    insights,
    meta: {
      updatedAt: tick.updatedAt,
      stale: false,
      source: "redis",
    },
  };
}
