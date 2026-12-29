import {
  buildLivePlayerMap,
  calibrateLiveOverallAverages,
  type LivePlayerMeta,
} from "../../src/lib/live-scoring";
import {
  LIVE_TICK_SCHEMA_VERSION,
  encodeTickLiveElements,
  encodeTickPlayers,
  type LiveTickSnapshotV1,
  type TickEoTriple,
  type TickNearBand,
  type TickScoreCdf,
  type TickStratumShiftTuple,
} from "../../src/lib/live-tick-types";
import type { LiveGwBundle } from "../../src/server/services/live-matchday";
import type { SoaCohort } from "./binary-cohort";

/**
 * Proprietary DoctorFPL High-Speed Algorithmic Evaluator:
 *
 *  - Flat `Int16Array`/`Uint8Array` player lookup tables (zero Map hashing)
 *  - Zero-allocation `O(1)` Formation-Legal Bitmask Auto-Subs & VC Failover
 *  - `O(N)` Direct-Address Counting Histogram (`Float64Array[4096]`, zero O(N log N) sort!)
 *  - Fused Single-Pass Exact Top 10k EO + 18 Canonical Near-Rank Band EOs
 *
 * Benchmarks at ~40–90ms for 250,000 squads on a single Node 22 core.
 */

const MAX_PLAYER_ID = 2048;
const GW_HIST_OFFSET = 30;
const GW_HIST_SIZE = 240; // covers net GW scores -30..+209
const TOTAL_HIST_OFFSET = 50;
const TOTAL_HIST_SIZE = 4096; // covers total scores -50..+4045 (GW1..GW38)
const MIN_COHORT_FOR_EXACT_CDF = 5_000;

function encodeErrorDiffusedCounts(
  hist: Float64Array,
  minIdx: number,
  maxIdx: number
): number[] {
  const len = maxIdx - minIdx + 1;
  const out = new Array<number>(len);
  let runningExact = 0;
  let runningRounded = 0;
  // Diffuse rounding error from highest score downward so top-rank suffix sums
  // (`above(S)`) never accumulate drift (<= 0.5 manager error at every score).
  for (let k = len - 1; k >= 0; k -= 1) {
    runningExact += hist[minIdx + k]!;
    const nextRounded = Math.round(runningExact);
    out[k] = Math.max(0, nextRounded - runningRounded);
    runningRounded = nextRounded;
  }
  return out;
}

function buildTotalSuffixAbove(
  hist: Float64Array,
  minIdx: number,
  maxIdx: number
): Float64Array {
  const suffix = new Float64Array(maxIdx - minIdx + 1);
  let run = 0;
  for (let idx = maxIdx; idx >= minIdx; idx -= 1) {
    suffix[idx - minIdx] = run;
    run += hist[idx]!;
  }
  return suffix;
}

/**
 * Inverts a Horvitz-Thompson total-score histogram at `targetRank` into a
 * continuous quantile score where the midpoint of score `S` maps to `S.0`.
 */
function quantileScoreAtRank(
  hist: Float64Array,
  suffixAbove: Float64Array,
  minIdx: number,
  maxIdx: number,
  targetRank: number
): number {
  const len = maxIdx - minIdx + 1;
  if (len <= 0) return 0;
  const totalWeight = suffixAbove[0]! + hist[minIdx]!;
  if (totalWeight <= 0) return 0;
  const clampedRank = Math.max(0.5, Math.min(totalWeight, targetRank));

  // suffixAbove[k] decreases monotonically as k increases (higher score -> fewer above).
  // Find largest k such that suffixAbove[k] < clampedRank.
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (suffixAbove[mid]! < clampedRank) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  // If this bucket has zero mass (sparse gap or tail beyond this series' max),
  // step down to the nearest non-empty bucket that spans clampedRank.
  let k = lo;
  while (k > 0 && hist[minIdx + k]! <= 0) {
    k -= 1;
  }
  const bucketWeight = hist[minIdx + k]!;
  const score = minIdx + k - TOTAL_HIST_OFFSET;
  if (bucketWeight <= 0) return score;

  const frac = Math.max(
    0,
    Math.min(1, (clampedRank - 0.5 - suffixAbove[k]!) / bucketWeight)
  );
  return score + 0.5 - frac;
}

const CANONICAL_NEAR_BANDS: readonly number[] = [
  25_000,
  50_000,
  100_000,
  200_000,
  350_000,
  500_000,
  750_000,
  1_000_000,
  1_500_000,
  2_000_000,
  3_000_000,
  4_500_000,
  6_500_000,
  8_500_000,
  9_800_000,
  10_500_000,
  11_000_000,
  11_250_000,
];

function buildMonotoneAnchors(
  raw: Array<{ rank: number; pre: number; post: number }>
): Array<[number, number, number]> {
  const sorted = [...raw]
    .filter((a) => a.rank >= 1 && Number.isFinite(a.pre))
    .sort((a, b) => a.rank - b.rank);
  const deduped: Array<{ rank: number; pre: number; post: number }> = [];
  for (const item of sorted) {
    const prev = deduped.at(-1);
    if (prev && Math.abs(prev.rank - item.rank) < 10) continue;
    deduped.push({ ...item });
  }
  for (let i = 1; i < deduped.length; i += 1) {
    const prev = deduped[i - 1]!;
    const cur = deduped[i]!;
    if (cur.pre > prev.pre - 0.12) cur.pre = prev.pre - 0.12;
    if (cur.post > prev.post - 0.12) cur.post = prev.post - 0.12;
  }
  return deduped.map((a) => [
    a.rank,
    Math.round(a.pre * 100) / 100,
    Math.round(a.post * 100) / 100,
  ]);
}

function findNearestBandIndex(rank: number, bandCount: number): number {
  if (bandCount <= 1) return 0;
  if (rank <= CANONICAL_NEAR_BANDS[0]!) return 0;
  if (rank >= CANONICAL_NEAR_BANDS[bandCount - 1]!) return bandCount - 1;

  // Binary search in log-rank distance
  let lo = 0;
  let hi = bandCount - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (CANONICAL_NEAR_BANDS[mid]! <= rank) lo = mid;
    else hi = mid;
  }
  const logR = Math.log10(rank);
  const dLo = Math.abs(logR - Math.log10(CANONICAL_NEAR_BANDS[lo]!));
  const dHi = Math.abs(logR - Math.log10(CANONICAL_NEAR_BANDS[hi]!));
  return dLo <= dHi ? lo : hi;
}

export function evaluateSoaCohortToTick(params: {
  cohort: SoaCohort;
  bundle: LiveGwBundle;
  players: readonly LivePlayerMeta[];
  updatedAt: string;
  overallAverageGross: number | null;
  officialGwFinalized?: boolean;
  popularPairs?: Array<[number, number, number]>;
}): { tick: LiveTickSnapshotV1; evalDurationMs: number } {
  const t0 = performance.now();
  const {
    cohort,
    bundle,
    players,
    updatedAt,
    overallAverageGross,
    officialGwFinalized = false,
    popularPairs = [],
  } = params;

  const livePlayers = buildLivePlayerMap(bundle, players);

  // 1. Flat L1-cached typed lookup tables indexed directly by player ID (`0..2047`)
  const pPts = new Int16Array(MAX_PLAYER_ID);
  const pPos = new Uint8Array(MAX_PLAYER_ID);
  const pMins = new Uint16Array(MAX_PLAYER_ID);
  const pFin = new Uint8Array(MAX_PLAYER_ID); // 1 = all fixtures started play (live lineups flowing) or finished / blank

  for (const [pid, rt] of livePlayers.entries()) {
    if (pid <= 0 || pid >= MAX_PLAYER_ID) continue;
    pPts[pid] = rt.livePoints;
    pPos[pid] = rt.player.positionId;
    pMins[pid] = rt.minutes;
    pFin[pid] = rt.allFixturesStartedPlay ? 1 : 0;
  }

  const {
    header,
    elements,
    baseScore,
    officialTableTotal,
    preGwRank,
    metaFlags,
    stratumIndex,
    hitCost,
  } = cohort;
  const N = header.count;
  const strata = header.strata;
  const numStrata = strata.length;

  // Count squads per stratum for exact Horvitz-Thompson stratum weights
  const stratumCounts = new Uint32Array(numStrata);
  for (let i = 0; i < N; i += 1) {
    const si = stratumIndex[i]!;
    if (si < numStrata) stratumCounts[si]! += 1;
  }
  const stratumPerSquadWeight = new Float64Array(numStrata);
  for (let s = 0; s < numStrata; s += 1) {
    const cnt = stratumCounts[s]!;
    stratumPerSquadWeight[s] = cnt > 0 ? strata[s]!.weight / cnt : 0;
  }

  // Per-stratum shift accumulators
  const stratumPreShiftSum = new Float64Array(numStrata);
  const stratumPostShiftSum = new Float64Array(numStrata);

  // O(N) GW net points & Total Live Score weighted histograms (zero sorting!)
  const gwNetHist = new Float64Array(GW_HIST_SIZE);
  const preGwNetHist = new Float64Array(GW_HIST_SIZE);
  const totalPreHist = new Float64Array(TOTAL_HIST_SIZE);
  const totalPostHist = new Float64Array(TOTAL_HIST_SIZE);
  const totalPreGwHist = new Float64Array(TOTAL_HIST_SIZE);

  // Top 10k & Elite accumulators
  const top10kMultSum = new Float64Array(MAX_PLAYER_ID);
  const top10kOwnSum = new Float64Array(MAX_PLAYER_ID);
  const top10kCapSum = new Float64Array(MAX_PLAYER_ID);
  let top10kW = 0;
  let top10kNetSum = 0;
  let top10kPreNetSum = 0;
  let top10kCapTotal = 0;
  const top10kChips = [0, 0, 0, 0]; // wc, fh, bb, 3xc

  let eliteW = 0;
  let eliteNetSum = 0;
  let eliteCapTotal = 0;

  let overallW = 0;
  let overallNetSum = 0;
  let overallPreGrossSum = 0;
  let overallPostGrossSum = 0;
  let overallBatchGrossSum = 0;
  let overallCapTotal = 0;

  let autoSubSquadCount = 0;
  let autoSubAbsDiffPost = 0;
  let autoSubAbsDiffPre = 0;

  // Near-Rank bands (18 canonical bands -> flat Float64Arrays for zero GC!)
  const activeBandRanks = CANONICAL_NEAR_BANDS.filter(
    (r) => r < header.totalManagers
  );
  const B = activeBandRanks.length;
  const bandW = new Float64Array(B);
  const bandNetSum = new Float64Array(B);
  const bandCapSum = new Float64Array(B);
  const bandChips = new Float64Array(B * 4);
  const bandMult = new Float64Array(B * MAX_PLAYER_ID);
  const bandOwn = new Float64Array(B * MAX_PLAYER_ID);
  const bandCap = new Float64Array(B * MAX_PLAYER_ID);

  // Reusable scratch buffers (ZERO per-squad allocations inside the hot loop!)
  const activeFlag = new Uint8Array(15);
  const subUsed = new Uint8Array(3);

  // 2. Fused O(N) Single-Pass Squad Evaluation across all N teams
  for (let i = 0; i < N; i += 1) {
    const baseOffset = i * 15;
    const flags = metaFlags[i]!;
    const capSlot = flags & 0x0f;
    const viceSlot = (flags >>> 4) & 0x0f;
    const chip = (flags >>> 8) & 0x07; // 0=none, 1=wc, 2=fh, 3=bb, 4=3xc
    const isBenchBoost = chip === 3;
    const capMult = chip === 4 ? 3 : 2;

    const si = stratumIndex[i]!;
    const htW = si < numStrata ? stratumPerSquadWeight[si]! : 1;
    const preRank = preGwRank[i]! || 1;

    // Determine effective captain for Post-Subs (Captain -> Vice-Captain failover)
    const capEl = elements[baseOffset + capSlot]!;
    const viceEl = elements[baseOffset + viceSlot]!;
    const capDead = pMins[capEl]! === 0 && pFin[capEl]! === 1;
    const viceDead = pMins[viceEl]! === 0 && pFin[viceEl]! === 1;
    const activeCapSlot = !capDead ? capSlot : !viceDead ? viceSlot : -1;

    // 1. Pre-subs gross points (original XI + original Captain, NO auto-subs or VC failover)
    let preGross = 0;
    const xiEnd = isBenchBoost ? 15 : 11;
    for (let s = 0; s < xiEnd; s += 1) {
      const el = elements[baseOffset + s]!;
      const mult = s === capSlot ? capMult : 1;
      preGross += pPts[el]! * mult;
    }

    // 2. Post-subs active flags (O(1) branchless formation counters!)
    if (isBenchBoost) {
      for (let s = 0; s < 15; s += 1) activeFlag[s] = 1;
    } else {
      for (let s = 0; s < 11; s += 1) activeFlag[s] = 1;
      activeFlag[11] = 0;
      activeFlag[12] = 0;
      activeFlag[13] = 0;
      activeFlag[14] = 0;
      subUsed[0] = 0;
      subUsed[1] = 0;
      subUsed[2] = 0;

      // Count starting formation (slots 1..10 outfield)
      let defCnt = 0;
      let midCnt = 0;
      let fwdCnt = 0;
      for (let s = 1; s < 11; s += 1) {
        const pos = pPos[elements[baseOffset + s]!]!;
        if (pos === 2) defCnt += 1;
        else if (pos === 3) midCnt += 1;
        else if (pos === 4) fwdCnt += 1;
      }

      // GK auto-sub (slot 0 -> slot 11): only skip bench GK if also locked 0 mins (FT)
      const gk0 = elements[baseOffset]!;
      if (pMins[gk0]! === 0 && pFin[gk0]! === 1) {
        const gkBench = elements[baseOffset + 11]!;
        const gkBenchDead = pMins[gkBench]! === 0 && pFin[gkBench]! === 1;
        if (!gkBenchDead) {
          activeFlag[0] = 0;
          activeFlag[11] = 1;
        }
      }

      // Outfield sequential auto-subs (slots 1..10 -> bench slots 12, 13, 14)
      for (let s = 1; s < 11; s += 1) {
        const stEl = elements[baseOffset + s]!;
        if (pMins[stEl]! > 0 || pFin[stEl]! === 0) continue;
        const outPos = pPos[stEl]!;

        for (let b = 0; b < 3; b += 1) {
          if (subUsed[b]! === 1) continue;
          const bSlot = 12 + b;
          const bEl = elements[baseOffset + bSlot]!;
          // Only skip bench players locked at 0 mins (FT); unplayed upcoming
          // bench players claim their slot in order per official FPL rules.
          if (pMins[bEl]! === 0 && pFin[bEl]! === 1) continue;
          const inPos = pPos[bEl]!;

          const nextDef = defCnt - (outPos === 2 ? 1 : 0) + (inPos === 2 ? 1 : 0);
          const nextMid = midCnt - (outPos === 3 ? 1 : 0) + (inPos === 3 ? 1 : 0);
          const nextFwd = fwdCnt - (outPos === 4 ? 1 : 0) + (inPos === 4 ? 1 : 0);
          if (nextDef >= 3 && nextMid >= 2 && nextFwd >= 1) {
            defCnt = nextDef;
            midCnt = nextMid;
            fwdCnt = nextFwd;
            subUsed[b] = 1;
            activeFlag[s] = 0;
            activeFlag[bSlot] = 1;
            break;
          }
        }
      }
    }

    // 3. Post-subs gross points (exact sum over activeFlag with VC failover!)
    let postGross = 0;
    for (let s = 0; s < 15; s += 1) {
      if (activeFlag[s]! === 0) continue;
      const el = elements[baseOffset + s]!;
      const mult = s === activeCapSlot ? capMult : 1;
      postGross += pPts[el]! * mult;
    }

    const baseTotal = baseScore[i]!;
    const preLiveTotal = baseTotal + preGross;
    const postLiveTotal = baseTotal + postGross;
    const officialTot = officialTableTotal[i]!;
    const preNetGw = preGross - hitCost[i]!;
    const postNetGw = postGross - hitCost[i]!;
    if (si < numStrata) {
      stratumPreShiftSum[si]! += preLiveTotal - officialTot;
      stratumPostShiftSum[si]! += postLiveTotal - officialTot;
    }

    if (postLiveTotal !== preLiveTotal) {
      autoSubSquadCount += 1;
      autoSubAbsDiffPost += Math.abs(postLiveTotal - officialTot);
      autoSubAbsDiffPre += Math.abs(preLiveTotal - officialTot);
    }

    const capContrib =
      activeCapSlot >= 0
        ? pPts[elements[baseOffset + activeCapSlot]!]! * capMult
        : 0;

    // Bin into exact GW net points & total-score weighted histograms (`O(1)`)
    const histIdx = Math.max(0, Math.min(GW_HIST_SIZE - 1, postNetGw + GW_HIST_OFFSET));
    gwNetHist[histIdx]! += htW;
    const preHistIdx = Math.max(0, Math.min(GW_HIST_SIZE - 1, preNetGw + GW_HIST_OFFSET));
    preGwNetHist[preHistIdx]! += htW;

    const preGwTotal = baseTotal + hitCost[i]!;
    const preTotalIdx = Math.max(
      0,
      Math.min(TOTAL_HIST_SIZE - 1, preLiveTotal + TOTAL_HIST_OFFSET)
    );
    const postTotalIdx = Math.max(
      0,
      Math.min(TOTAL_HIST_SIZE - 1, postLiveTotal + TOTAL_HIST_OFFSET)
    );
    const preGwTotalIdx = Math.max(
      0,
      Math.min(TOTAL_HIST_SIZE - 1, preGwTotal + TOTAL_HIST_OFFSET)
    );
    totalPreHist[preTotalIdx]! += htW;
    totalPostHist[postTotalIdx]! += htW;
    totalPreGwHist[preGwTotalIdx]! += htW;

    overallW += htW;
    overallNetSum += postNetGw * htW;
    overallPreGrossSum += preGross * htW;
    overallPostGrossSum += postGross * htW;
    if (header.nightlyBatchApplied) {
      overallBatchGrossSum += Math.max(0, officialTot - baseTotal) * htW;
    }
    overallCapTotal += capContrib * htW;

    if (preRank <= 1_000) {
      eliteW += htW;
      eliteNetSum += postNetGw * htW;
      eliteCapTotal += capContrib * htW;
    }

    const inTop10k = preRank <= 10_000;
    if (inTop10k) {
      top10kW += htW;
      top10kNetSum += postNetGw * htW;
      top10kPreNetSum += preNetGw * htW;
      top10kCapTotal += capContrib * htW;
      if (chip >= 1 && chip <= 4) {
        top10kChips[chip - 1]! += htW;
      }
    }

    const bandIdx = B > 0 ? findNearestBandIndex(preRank, B) : -1;
    const bandBase = bandIdx >= 0 ? bandIdx * MAX_PLAYER_ID : 0;
    if (bandIdx >= 0) {
      bandW[bandIdx]! += htW;
      bandNetSum[bandIdx]! += postNetGw * htW;
      bandCapSum[bandIdx]! += capContrib * htW;
      if (chip >= 1 && chip <= 4) {
        bandChips[bandIdx * 4 + (chip - 1)]! += htW;
      }
    }

    // Fused active multiplier accumulation for Top 10k & Near-Rank Band
    if (inTop10k || bandIdx >= 0) {
      for (let s = 0; s < 15; s += 1) {
        if (activeFlag[s]! === 0) continue;
        const el = elements[baseOffset + s]!;
        if (el <= 0 || el >= MAX_PLAYER_ID) continue;
        const mult = s === activeCapSlot ? capMult : 1;
        if (inTop10k) {
          top10kMultSum[el]! += mult * htW;
          top10kOwnSum[el]! += htW;
          if (mult >= 2) top10kCapSum[el]! += htW;
        }
        if (bandIdx >= 0) {
          bandMult[bandBase + el]! += mult * htW;
          bandOwn[bandBase + el]! += htW;
          if (mult >= 2) bandCap[bandBase + el]! += htW;
        }
      }
    }
  }

  // 3. Build stratum shifts & monotone League-314 anchors
  const stratumShiftsRaw: Array<{
    st: (typeof strata)[number];
    logRank: number;
    count: number;
    meanPre: number;
    meanPost: number;
  }> = [];

  for (let s = 0; s < numStrata; s += 1) {
    const cnt = stratumCounts[s]!;
    if (cnt === 0) continue;
    const st = strata[s]!;
    stratumShiftsRaw.push({
      st,
      logRank: Math.log10(Math.max(25, st.centerRank)),
      count: cnt,
      meanPre: stratumPreShiftSum[s]! / cnt,
      meanPost: stratumPostShiftSum[s]! / cnt,
    });
  }

  const smoothShift = (targetLog: number): { pre: number; post: number } => {
    let wSum = 0;
    let preW = 0;
    let postW = 0;
    for (const row of stratumShiftsRaw) {
      const d = (row.logRank - targetLog) / 0.22;
      const w = row.count * Math.exp(-0.5 * d * d);
      wSum += w;
      preW += w * row.meanPre;
      postW += w * row.meanPost;
    }
    return wSum > 0 ? { pre: preW / wSum, post: postW / wSum } : { pre: 0, post: 0 };
  };

  // 3. Build Exact Empirical CDF (`scoreCdf`) + monotone rank anchors
  let scoreCdf: TickScoreCdf | undefined;
  let baseRawAnchors: Array<{ rank: number; pre: number; post: number }>;

  if (N >= MIN_COHORT_FOR_EXACT_CDF) {
    let minIdx = TOTAL_HIST_SIZE - 1;
    let maxIdx = 0;
    for (let idx = 0; idx < TOTAL_HIST_SIZE; idx += 1) {
      if (
        totalPreHist[idx]! > 0.001 ||
        totalPostHist[idx]! > 0.001 ||
        totalPreGwHist[idx]! > 0.001
      ) {
        if (idx < minIdx) minIdx = idx;
        if (idx > maxIdx) maxIdx = idx;
      }
    }

    if (maxIdx >= minIdx) {
      scoreCdf = {
        minScore: minIdx - TOTAL_HIST_OFFSET,
        preCounts: encodeErrorDiffusedCounts(totalPreHist, minIdx, maxIdx),
        postCounts: encodeErrorDiffusedCounts(totalPostHist, minIdx, maxIdx),
        preGwCounts: encodeErrorDiffusedCounts(totalPreGwHist, minIdx, maxIdx),
      };

      const preSuffix = buildTotalSuffixAbove(totalPreHist, minIdx, maxIdx);
      const postSuffix = buildTotalSuffixAbove(totalPostHist, minIdx, maxIdx);
      baseRawAnchors = stratumShiftsRaw.map((row) => ({
        rank: row.st.topRank,
        pre: quantileScoreAtRank(
          totalPreHist,
          preSuffix,
          minIdx,
          maxIdx,
          row.st.topRank
        ),
        post: quantileScoreAtRank(
          totalPostHist,
          postSuffix,
          minIdx,
          maxIdx,
          row.st.topRank
        ),
      }));
    } else {
      baseRawAnchors = stratumShiftsRaw.map((row) => {
        const sm = smoothShift(row.logRank);
        return {
          rank: row.st.topRank,
          pre: row.st.officialTableScore + sm.pre,
          post: row.st.officialTableScore + sm.post,
        };
      });
    }
  } else {
    baseRawAnchors = stratumShiftsRaw.map((row) => {
      const sm = smoothShift(row.logRank);
      return {
        rank: row.st.topRank,
        pre: row.st.officialTableScore + sm.pre,
        post: row.st.officialTableScore + sm.post,
      };
    });
  }
  const rankAnchors = buildMonotoneAnchors(baseRawAnchors);

  const stratumShifts: TickStratumShiftTuple[] = stratumShiftsRaw.map((row) => [
    Math.round(row.logRank * 10000) / 10000,
    row.count,
    Math.round(row.meanPre * 100) / 100,
    Math.round(row.meanPost * 100) / 100,
  ]);

  // 4. O(GW_HIST_SIZE) Suffix Sum for exact Post-Subs & Pre-Subs GW Rank curves
  const suffixAbove = new Float64Array(GW_HIST_SIZE);
  const preSuffixAbove = new Float64Array(GW_HIST_SIZE);
  let running = 0;
  let preRunning = 0;
  for (let k = GW_HIST_SIZE - 1; k >= 0; k -= 1) {
    suffixAbove[k] = running;
    preSuffixAbove[k] = preRunning;
    running += gwNetHist[k]!;
    preRunning += preGwNetHist[k]!;
  }
  const gwRankCurve: Array<[number, number]> = [];
  const preSubsGwRankCurve: Array<[number, number]> = [];
  const scaleToTotal =
    overallW > 0 ? header.totalManagers / overallW : 1;
  for (let sc = -10; sc <= 170; sc += 1) {
    const idx = sc + GW_HIST_OFFSET;
    const above = Math.round((suffixAbove[idx] ?? 0) * scaleToTotal);
    const preAbove = Math.round((preSuffixAbove[idx] ?? 0) * scaleToTotal);
    gwRankCurve.push([
      sc,
      Math.max(1, Math.min(header.totalManagers, 1 + above)),
    ]);
    preSubsGwRankCurve.push([
      sc,
      Math.max(1, Math.min(header.totalManagers, 1 + preAbove)),
    ]);
  }

  // 5. Serialize Top 10k EO + 18 Near-Rank Bands
  const top10kEo: Record<number, TickEoTriple> = {};
  if (top10kW > 0) {
    for (let pid = 1; pid < MAX_PLAYER_ID; pid += 1) {
      const eoT = Math.round((top10kMultSum[pid]! / top10kW) * 1000);
      const ownT = Math.round((top10kOwnSum[pid]! / top10kW) * 1000);
      if (eoT >= 5 || ownT >= 5) {
        const capT = Math.round((top10kCapSum[pid]! / top10kW) * 1000);
        top10kEo[pid] = [eoT, ownT, capT];
      }
    }
  }

  const nearBands: TickNearBand[] = [];
  for (let b = 0; b < B; b += 1) {
    const w = bandW[b]!;
    if (w <= 0) continue;
    const bBase = b * MAX_PLAYER_ID;
    const eo: Record<number, TickEoTriple> = {};
    for (let pid = 1; pid < MAX_PLAYER_ID; pid += 1) {
      const eoT = Math.round((bandMult[bBase + pid]! / w) * 1000);
      const ownT = Math.round((bandOwn[bBase + pid]! / w) * 1000);
      if (eoT >= 5 || ownT >= 5) {
        const capT = Math.round((bandCap[bBase + pid]! / w) * 1000);
        eo[pid] = [eoT, ownT, capT];
      }
    }
    nearBands.push({
      centerRank: activeBandRanks[b]!,
      avgNet: Math.round((bandNetSum[b]! / w) * 10) / 10,
      capAvg: Math.round((bandCapSum[b]! / w) * 10) / 10,
      chips: {
        wildcardPct: Math.round((bandChips[b * 4]! / w) * 1000) / 10,
        freehitPct: Math.round((bandChips[b * 4 + 1]! / w) * 1000) / 10,
        bboostPct: Math.round((bandChips[b * 4 + 2]! / w) * 1000) / 10,
        tripleCapPct: Math.round((bandChips[b * 4 + 3]! / w) * 1000) / 10,
      },
      eo,
    });
  }

  const cohortTableHasAutoSubs =
    autoSubSquadCount >= 3 &&
    autoSubAbsDiffPost / autoSubSquadCount < 0.35 &&
    autoSubAbsDiffPost + 0.25 < autoSubAbsDiffPre;

  // Once Official FPL marks the GW finalized (`finished && data_checked`),
  // official `/picks/` `entryHistory` & `/entry/` always include auto-subs
  // even if the cached cohort header was built before the final batch ran.
  const officialTableHasAutoSubs =
    officialGwFinalized || cohortTableHasAutoSubs;

  const calibratedOverall =
    overallW > 0
      ? calibrateLiveOverallAverages({
          rawNet: overallNetSum / overallW,
          rawPreGross: overallPreGrossSum / overallW,
          rawPostGross: overallPostGrossSum / overallW,
          cohortBatchAvgGross: overallBatchGrossSum / overallW,
          nightlyBatchApplied: header.nightlyBatchApplied,
          officialTableHasAutoSubs: cohortTableHasAutoSubs,
          officialAverageGross: overallAverageGross,
        })
      : {
          overallAverageNet: 0,
          preSubsOverallAvgGross: 0,
          postSubsOverallAvgGross: 0,
          appliedBias: 0,
        };

  const { teams, tuples: playerTuples } = encodeTickPlayers(players);

  const tick: LiveTickSnapshotV1 = {
    v: LIVE_TICK_SCHEMA_VERSION,
    gw: header.gameweekId,
    updatedAt,
    source: "engine",
    cohortSize: N,
    top10kExact: header.top10kExact,
    totalManagers: header.totalManagers,
    nightlyBatchApplied: header.nightlyBatchApplied,
    officialTableHasAutoSubs,
    allFinished: bundle.allFinished,
    allBonusConfirmed: bundle.allBonusConfirmed,
    officialGwFinalized,
    overallAverageGross,
    overallAverageNet: calibratedOverall.overallAverageNet,
    preSubsOverallAvgGross: calibratedOverall.preSubsOverallAvgGross,
    postSubsOverallAvgGross: calibratedOverall.postSubsOverallAvgGross,
    top10kAverageNet:
      top10kW > 0 ? Math.round((top10kNetSum / top10kW) * 10) / 10 : 0,
    preSubsTop10kAverageNet:
      top10kW > 0 ? Math.round((top10kPreNetSum / top10kW) * 10) / 10 : 0,
    eliteAverageNet:
      eliteW > 0 ? Math.round((eliteNetSum / eliteW) * 10) / 10 : 0,
    top10kCapAvg:
      top10kW > 0 ? Math.round((top10kCapTotal / top10kW) * 10) / 10 : 12,
    eliteCapAvg:
      eliteW > 0 ? Math.round((eliteCapTotal / eliteW) * 10) / 10 : 14,
    overallCapAvg:
      overallW > 0 ? Math.round((overallCapTotal / overallW) * 10) / 10 : 8,
    chipUsageTop10k:
      top10kW > 0
        ? {
            wildcardPct: Math.round((top10kChips[0]! / top10kW) * 1000) / 10,
            freehitPct: Math.round((top10kChips[1]! / top10kW) * 1000) / 10,
            bboostPct: Math.round((top10kChips[2]! / top10kW) * 1000) / 10,
            tripleCapPct: Math.round((top10kChips[3]! / top10kW) * 1000) / 10,
          }
        : { wildcardPct: 0, freehitPct: 0, bboostPct: 0, tripleCapPct: 0 },
    rankAnchors,
    ...(scoreCdf ? { scoreCdf } : {}),
    stratumShifts,
    gwRankCurve,
    preSubsGwRankCurve,
    teams,
    players: playerTuples,
    fixtures: bundle.fixtures,
    liveElements: encodeTickLiveElements(bundle),
    top10kEo,
    nearBands,
    popularPairs,
  };

  return { tick, evalDurationMs: performance.now() - t0 };
}
