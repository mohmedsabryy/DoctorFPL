import { Prisma } from "@prisma/client";
import {
  fetchBootstrap,
  fetchClassicLeagueStandings,
  fetchManagerHistory,
  fetchManagerPicks,
  isValidManagerId,
  type FplClassicLeagueStandingRow,
  type FplManagerClassicLeague,
  type FplManagerPicks,
  type FplManagerTransfer,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import {
  buildClubRankImpacts,
  buildLivePlayerMap,
  buildMatchdayStakes,
  buildSquadEdgeRadar,
  buildThreatPitchSquad,
  calibrateLiveOverallAverages,
  compareViewerWithRival,
  computeEoBreakdown,
  evaluateCompactCohortSquad,
  evaluateSquadLive,
  lookupWhatIfCurveRank,
  resolveLiveOverallAverageDisplay,
  type ClubRankImpactRow,
  type CompactCohortSquad,
  type EdgeRadarItem,
  type EoBreakdownResult,
  type EoPlayerImpactRow,
  type EvaluatedSquadLive,
  type LivePlayerMeta,
  type LivePlayerRuntime,
  type MatchdayStakeCard,
  type PlayerEoDualStat,
  type SpotlightImpactCard,
} from "@/lib/live-scoring";
import {
  loadBatchManagerGwPicks,
  loadManagerHistory,
  loadManagerLiveBundleBatch,
  loadManagerTransfers,
} from "@/lib/fpl-manager";
import { computeDashboardFromTick } from "@/lib/live-client-engine";
import { MemoryLruCache } from "@/lib/memory-cache";
import {
  LIVE_TICK_SCHEMA_VERSION,
  encodeTickLiveElements,
  encodeTickPlayers,
  type LiveTickSnapshotV1,
  type ManagerStaticBundleV1,
  type TickEoTriple,
  type TickNearBand,
  type TickStratumShiftTuple,
} from "@/lib/live-tick-types";
import { getR2Json, isR2Configured, putR2Json, R2_KEYS } from "@/lib/r2-storage";
import { prisma } from "@/lib/prisma";
import { checkSubstitution, type FplPositionId } from "@/lib/fpl-rules";
import type { FplChipCode, FplManagerHistory } from "@/lib/profile";
import { cachedRead, TAGS } from "./cache";
import { listGameweeks, queryGameweeks, type GameweekRef } from "./fixtures";
import type { FreshMeta } from "./freshness";
import {
  getSmartLiveBundle,
  type LiveGwBundle,
  type ProjectedFixture,
} from "./live-matchday";

const FPL_OVERALL_LEAGUE_ID = 314;
const DEFAULT_TOTAL_MANAGERS = 11_350_000;
const COHORT_SNAPSHOT_PREFIX = "live-cohort/v5/gw/";
const COHORT_BUILD_LOCK_SECONDS = 55;
const r2EngineTickMemoryCache = new MemoryLruCache<LiveTickSnapshotV1>(
  "live:r2-tick:l1",
  16
);

async function getFreshHetznerR2Tick(
  gameweekId: number,
  forceFresh = false
): Promise<LiveTickSnapshotV1 | null> {
  if (!isR2Configured()) return null;
  const cacheKey = `r2-tick:${gameweekId}`;
  if (!forceFresh) {
    const mem = r2EngineTickMemoryCache.get(cacheKey);
    if (mem) return mem;
  }

  const tick = await getR2Json<LiveTickSnapshotV1>(R2_KEYS.liveTick(gameweekId));
  if (!tick || tick.v !== LIVE_TICK_SCHEMA_VERSION || tick.source !== "engine") {
    return null;
  }

  const ageMs = Date.now() - Date.parse(tick.updatedAt);
  const hasInPlay = tick.fixtures.some((f) => f.started && !f.finished);
  const maxAgeMs =
    tick.allFinished && tick.allBonusConfirmed
      ? Number.POSITIVE_INFINITY
      : hasInPlay
        ? 120_000
        : 15 * 60_000;

  if (Number.isNaN(ageMs) || ageMs > maxAgeMs) return null;

  r2EngineTickMemoryCache.set(cacheKey, tick, 12_000);
  return tick;
}
const COMPLETE_LEAGUE_MAX_PAGES = 5;
const COMPLETE_LEAGUE_MAX_MEMBERS = COMPLETE_LEAGUE_MAX_PAGES * 50;

type ClassicLeaguePageValue = {
  league: {
    id: number;
    name: string;
    startEvent?: number;
    leagueType?: string;
  };
  page: number;
  hasNext: boolean;
  results: FplClassicLeagueStandingRow[];
};

type BootstrapGwMetaEvent = {
  id: number;
  averageScore: number | null;
  highestScore: number | null;
  highestScoringEntry: number | null;
  rankedCount: number | null;
  chipPlays: Array<{ chip: FplChipCode; count: number }>;
  mostCaptained: number | null;
  mostTransferredIn: number | null;
  topElementId: number | null;
  topElementPoints: number | null;
  transfersMade: number | null;
  finished: boolean;
  dataChecked: boolean;
};

type BootstrapGwMetaSnapshot = {
  totalPlayers: number;
  events: BootstrapGwMetaEvent[];
};

type GlobalGwKingResolved = {
  entry: number;
  teamName: string;
  managerName: string;
  gwPoints: number;
  officialHighestScore: number | null;
  classicLeagueIds: number[];
  standingItem: LiveMiniLeagueStandingItem;
};

type EvaluatedLeagueBaseItem = Omit<
  LiveMiniLeagueStandingItem,
  | "isViewer"
  | "liveLeagueRank"
  | "leagueRankDelta"
  | "pointsGapToLeader"
  | "pointsGapToViewer"
> & {
  officialTotal: number;
};

type CachedLeagueScopeBase = {
  leagueId: number;
  leagueName: string;
  startEvent: number;
  leagueType: string;
  isCompleteLeague: boolean;
  totalMembers: number | null;
  nightlyBatchApplied: boolean;
  isFinishedGw: boolean;
  leaderPoints: number;
  rankedOverall: Array<
    EvaluatedLeagueBaseItem & {
      liveLeagueRank: number;
      leagueRankDelta: number;
      pointsGapToLeader: number;
    }
  >;
};

const gameweeksMemoryCache = new MemoryLruCache<GameweekRef[]>(
  "live:gameweeks:l1",
  2
);
const allPlayersMetaMemoryCache = new MemoryLruCache<LivePlayerMeta[]>(
  "live:players-meta:l1",
  2
);
const cohortMemoryCache = new MemoryLruCache<GwCohortSnapshot>(
  "live:cohort:l1",
  4
);
const nearBucketMemoryCache = new MemoryLruCache<NearRankBucketSnapshot>(
  "live:near-bucket:l1",
  128
);
const popularPairsMemoryCache = new MemoryLruCache<CachedPopularPairs>(
  "live:pop-transfers:l1",
  4
);
const classicLeaguePageMemoryCache = new MemoryLruCache<ClassicLeaguePageValue>(
  "live:classic-page:l1",
  128
);
const managerBatchMemoryCache = new MemoryLruCache<
  Awaited<ReturnType<typeof loadManagerLiveBundleBatch>>
>("live:manager-batch:l1", 128);
const bootstrapGwMetaMemoryCache = new MemoryLruCache<BootstrapGwMetaSnapshot>(
  "live:bootstrap-gw-meta:l1",
  2
);
const globalGwKingMemoryCache = new MemoryLruCache<GlobalGwKingResolved | null>(
  "live:global-gw-king:l1",
  4
);
const leagueScopeBaseMemoryCache = new MemoryLruCache<CachedLeagueScopeBase>(
  "live:league-scope-base:l1",
  32
);
const gwReadyMemoryCache = new MemoryLruCache<boolean>("live:gw-ready:l1", 8);

type EvaluatedCompactSquadResult = ReturnType<typeof evaluateCompactCohortSquad>;

type PreEvaluatedGlobalCohort = {
  evaluatedSquads: Array<{
    sq: CompactCohortSquad;
    ev: EvaluatedCompactSquadResult;
  }>;
  byStratum: Map<
    number,
    Array<{ sq: CompactCohortSquad; ev: EvaluatedCompactSquadResult }>
  >;
  stratumSortedPostNetGws: Map<number, number[]>;
  stratumSortedPreNetGws: Map<number, number[]>;
  stratumRawShifts: Array<{
    st: CohortStratumMeta;
    logRank: number;
    count: number;
    meanPreShift: number;
    meanPostShift: number;
  }>;
  baseRawAnchors: ScoreRankAnchor[];
  anyMatchInPlay: boolean;
  officialTableHasAutoSubs: boolean;
  normalizedTop10k: Map<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >;
  top10kCount: number;
  top10kAverageNet: number;
  preSubsTop10kAverageNet: number;
  top10kCapAvg: number;
  eliteCount: number;
  eliteAverageNet: number;
  eliteCapAvg: number;
  overallWeightSum: number;
  overallAverageNet: number;
  preSubsOverallAvgGross: number;
  postSubsOverallAvgGross: number;
  cohortBatchAvgGross: number;
  overallCapAvg: number;
  chipUsageTop10k: TierChipUsage;
};

const evaluatedGlobalCohortCache = new MemoryLruCache<PreEvaluatedGlobalCohort>(
  "live:eval-cohort:l1",
  6
);

const evaluatedNearBucketCache = new MemoryLruCache<
  Array<{ sq: CompactCohortSquad; ev: EvaluatedCompactSquadResult }>
>("live:eval-near:l1", 128);

const livePlayerMapCache = new MemoryLruCache<
  ReadonlyMap<number, LivePlayerRuntime>
>("live:player-map:l1", 6);

function getCachedLivePlayerMap(
  gameweekId: number,
  bundle: LiveGwBundle | null,
  bundleStamp: string | null | undefined,
  players: readonly LivePlayerMeta[]
): ReadonlyMap<number, LivePlayerRuntime> {
  if (bundle && bundleStamp) {
    const key = `${gameweekId}:${bundleStamp}:${players.length}`;
    const hit = livePlayerMapCache.get(key);
    if (hit) return hit;
    const built = buildLivePlayerMap(bundle, players);
    livePlayerMapCache.set(key, built, 2 * 60_000);
    return built;
  }
  return buildLivePlayerMap(bundle, players);
}

function getPreEvaluatedGlobalCohort(
  cohort: GwCohortSnapshot,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  bundleStamp?: string | null
): PreEvaluatedGlobalCohort {
  const cacheKey = bundleStamp
    ? `${cohort.gameweekId}:${cohort.builtAt}:${bundleStamp}`
    : null;
  if (cacheKey) {
    const hit = evaluatedGlobalCohortCache.get(cacheKey);
    if (hit) return hit;
  }

  const evaluatedSquads = cohort.squads.map((sq) => ({
    sq,
    ev: evaluateCompactCohortSquad(sq, livePlayers),
  }));

  const byStratum = new Map<
    number,
    Array<{ sq: CompactCohortSquad; ev: EvaluatedCompactSquadResult }>
  >();
  for (const item of evaluatedSquads) {
    const list = byStratum.get(item.sq.stratumIndex) ?? [];
    list.push(item);
    byStratum.set(item.sq.stratumIndex, list);
  }

  const stratumSortedPostNetGws = new Map<number, number[]>();
  const stratumSortedPreNetGws = new Map<number, number[]>();
  const stratumRawShifts: PreEvaluatedGlobalCohort["stratumRawShifts"] = [];
  for (const st of cohort.strata) {
    const items = byStratum.get(st.index) ?? [];
    if (items.length === 0) continue;

    let sumPreShift = 0;
    let sumPostShift = 0;
    const postNets: number[] = new Array(items.length);
    const preNets: number[] = new Array(items.length);
    for (let i = 0; i < items.length; i += 1) {
      const x = items[i]!;
      sumPreShift += x.ev.preSubsLiveTotal - x.sq.officialTableTotal;
      sumPostShift += x.ev.postSubsLiveTotal - x.sq.officialTableTotal;
      postNets[i] = x.ev.postSubsNetGw;
      preNets[i] = x.ev.preSubsNetGw;
    }
    postNets.sort((a, b) => a - b);
    preNets.sort((a, b) => a - b);
    stratumSortedPostNetGws.set(st.index, postNets);
    stratumSortedPreNetGws.set(st.index, preNets);

    stratumRawShifts.push({
      st,
      logRank: Math.log10(Math.max(25, st.centerRank)),
      count: items.length,
      meanPreShift: sumPreShift / items.length,
      meanPostShift: sumPostShift / items.length,
    });
  }

  const smoothShiftAtLogRank = (
    targetLog: number
  ): { preShift: number; postShift: number } => {
    let wSum = 0;
    let preWeighted = 0;
    let postWeighted = 0;
    for (const row of stratumRawShifts) {
      const d = (row.logRank - targetLog) / 0.22;
      const w = row.count * Math.exp(-0.5 * d * d);
      wSum += w;
      preWeighted += w * row.meanPreShift;
      postWeighted += w * row.meanPostShift;
    }
    if (wSum <= 0) return { preShift: 0, postShift: 0 };
    return {
      preShift: preWeighted / wSum,
      postShift: postWeighted / wSum,
    };
  };

  const baseRawAnchors: ScoreRankAnchor[] = [];
  for (const row of stratumRawShifts) {
    const { preShift, postShift } = smoothShiftAtLogRank(row.logRank);
    baseRawAnchors.push({
      rank: row.st.topRank,
      preSubsScore: row.st.officialTableScore + preShift,
      postSubsScore: row.st.officialTableScore + postShift,
    });
  }

  let anyMatchInPlay = false;
  for (const rt of livePlayers.values()) {
    if (rt.hasInPlayFixture) {
      anyMatchInPlay = true;
      break;
    }
  }

  let autoSubSquadCount = 0;
  let autoSubAbsDiffFromPost = 0;
  let autoSubAbsDiffFromPre = 0;
  for (const item of evaluatedSquads) {
    if (item.ev.postSubsLiveTotal !== item.ev.preSubsLiveTotal) {
      autoSubSquadCount += 1;
      autoSubAbsDiffFromPost += Math.abs(
        item.ev.postSubsLiveTotal - item.sq.officialTableTotal
      );
      autoSubAbsDiffFromPre += Math.abs(
        item.ev.preSubsLiveTotal - item.sq.officialTableTotal
      );
    }
  }
  const officialTableHasAutoSubs =
    autoSubSquadCount >= 3 &&
    autoSubAbsDiffFromPost / autoSubSquadCount < 0.35 &&
    autoSubAbsDiffFromPost + 0.25 < autoSubAbsDiffFromPre;

  const top10kMap = new Map<
    number,
    { multSum: number; ownSum: number; capSum: number }
  >();
  let top10kCount = 0;
  let top10kNetSum = 0;
  let top10kPreNetSum = 0;
  let top10kCapSum = 0;
  let eliteCount = 0;
  let eliteNetSum = 0;
  let eliteCapSum = 0;
  const top10kChipWeights = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };

  const stratumByIdx = new Map(cohort.strata.map((s) => [s.index, s]));
  for (const item of evaluatedSquads) {
    const preRank = Math.max(1, item.sq.preGwRank);
    const stMeta = stratumByIdx.get(item.sq.stratumIndex);
    const stItemsLen = Math.max(
      1,
      byStratum.get(item.sq.stratumIndex)?.length ?? 1
    );
    const htWeight = stMeta ? stMeta.weight / stItemsLen : 1;

    if (preRank <= 1_000) {
      eliteCount += htWeight;
      eliteNetSum += item.ev.postSubsNetGw * htWeight;
      eliteCapSum += item.ev.captainContribution * htWeight;
    }

    if (preRank <= 10_000) {
      top10kCount += htWeight;
      top10kNetSum += item.ev.postSubsNetGw * htWeight;
      top10kPreNetSum += item.ev.preSubsNetGw * htWeight;
      top10kCapSum += item.ev.captainContribution * htWeight;
      if (item.sq.chip && item.sq.chip in top10kChipWeights) {
        top10kChipWeights[item.sq.chip] += htWeight;
      }
      for (const [elId, mult] of item.ev.activeMultipliers) {
        const cur = top10kMap.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
        cur.multSum += mult * htWeight;
        cur.ownSum += htWeight;
        if (mult >= 2) cur.capSum += htWeight;
        top10kMap.set(elId, cur);
      }
    }
  }

  let overallWeightSum = 0;
  let overallNetWeightedSum = 0;
  let overallPreGrossWeightedSum = 0;
  let overallPostGrossWeightedSum = 0;
  let overallBatchGrossWeightedSum = 0;
  let overallCapWeightedSum = 0;
  for (const st of cohort.strata) {
    const items = byStratum.get(st.index) ?? [];
    if (items.length === 0) continue;
    const perW = st.weight / items.length;
    for (const item of items) {
      overallWeightSum += perW;
      overallNetWeightedSum += item.ev.postSubsNetGw * perW;
      overallPreGrossWeightedSum += (item.ev.preSubsNetGw + item.sq.hitCost) * perW;
      overallPostGrossWeightedSum += (item.ev.postSubsNetGw + item.sq.hitCost) * perW;
      if (cohort.nightlyBatchApplied) {
        const baseScore = item.sq.preGwTotal - item.sq.hitCost;
        overallBatchGrossWeightedSum +=
          Math.max(0, item.sq.officialTableTotal - baseScore) * perW;
      }
      overallCapWeightedSum += item.ev.captainContribution * perW;
    }
  }

  const normalizedTop10k = new Map<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >();
  if (top10kCount > 0) {
    for (const [elId, agg] of top10kMap.entries()) {
      normalizedTop10k.set(elId, {
        eoFraction: agg.multSum / top10kCount,
        ownershipFraction: agg.ownSum / top10kCount,
        captainFraction: agg.capSum / top10kCount,
      });
    }
  }

  const chipUsageTop10k: TierChipUsage =
    top10kCount > 0
      ? {
          wildcardPct:
            Math.round((top10kChipWeights.wildcard / top10kCount) * 1000) / 10,
          freehitPct:
            Math.round((top10kChipWeights.freehit / top10kCount) * 1000) / 10,
          bboostPct:
            Math.round((top10kChipWeights.bboost / top10kCount) * 1000) / 10,
          tripleCapPct:
            Math.round((top10kChipWeights["3xc"] / top10kCount) * 1000) / 10,
        }
      : { wildcardPct: 0, freehitPct: 0, bboostPct: 0, tripleCapPct: 0 };

  const preEval: PreEvaluatedGlobalCohort = {
    evaluatedSquads,
    byStratum,
    stratumSortedPostNetGws,
    stratumSortedPreNetGws,
    stratumRawShifts,
    baseRawAnchors,
    anyMatchInPlay,
    officialTableHasAutoSubs,
    normalizedTop10k,
    top10kCount,
    top10kAverageNet:
      top10kCount > 0 ? Math.round((top10kNetSum / top10kCount) * 10) / 10 : 0,
    preSubsTop10kAverageNet:
      top10kCount > 0 ? Math.round((top10kPreNetSum / top10kCount) * 10) / 10 : 0,
    top10kCapAvg:
      top10kCount > 0 ? Math.round((top10kCapSum / top10kCount) * 10) / 10 : 12,
    eliteCount,
    eliteAverageNet:
      eliteCount > 0 ? Math.round((eliteNetSum / eliteCount) * 10) / 10 : 0,
    eliteCapAvg:
      eliteCount > 0 ? Math.round((eliteCapSum / eliteCount) * 10) / 10 : 14,
    overallWeightSum,
    overallAverageNet:
      overallWeightSum > 0
        ? Math.round((overallNetWeightedSum / overallWeightSum) * 10) / 10
        : 0,
    preSubsOverallAvgGross:
      overallWeightSum > 0
        ? Math.round((overallPreGrossWeightedSum / overallWeightSum) * 10) / 10
        : 0,
    postSubsOverallAvgGross:
      overallWeightSum > 0
        ? Math.round((overallPostGrossWeightedSum / overallWeightSum) * 10) / 10
        : 0,
    cohortBatchAvgGross:
      overallWeightSum > 0 && cohort.nightlyBatchApplied
        ? Math.round((overallBatchGrossWeightedSum / overallWeightSum) * 100) / 100
        : 0,
    overallCapAvg:
      overallWeightSum > 0
        ? Math.round((overallCapWeightedSum / overallWeightSum) * 10) / 10
        : 8,
    chipUsageTop10k,
  };

  if (cacheKey) {
    evaluatedGlobalCohortCache.set(cacheKey, preEval, 5 * 60_000);
  }
  return preEval;
}

function getPreEvaluatedNearBucket(
  squads: readonly CompactCohortSquad[],
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  cacheKey?: string | null
): Array<{ sq: CompactCohortSquad; ev: EvaluatedCompactSquadResult }> {
  if (cacheKey) {
    const hit = evaluatedNearBucketCache.get(cacheKey);
    if (hit) return hit;
  }
  const evaluated = squads.map((sq) => ({
    sq,
    ev: evaluateCompactCohortSquad(sq, livePlayers),
  }));
  if (cacheKey) {
    evaluatedNearBucketCache.set(cacheKey, evaluated, 5 * 60_000);
  }
  return evaluated;
}

function countStrictlyAboveSorted(sortedAsc: readonly number[], score: number): number {
  let lo = 0;
  let hi = sortedAsc.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedAsc[mid]! <= score) lo = mid + 1;
    else hi = mid;
  }
  return sortedAsc.length - lo;
}

async function loadGameweeksCached(): Promise<GameweekRef[]> {
  const mem = gameweeksMemoryCache.get("all");
  if (mem) return mem;

  let list: GameweekRef[];
  try {
    const res = await listGameweeks();
    list = res.data ?? [];
  } catch {
    const res = await queryGameweeks();
    list = res.data ?? [];
  }
  if (list.length > 0) {
    gameweeksMemoryCache.set("all", list, 60_000);
  }
  return list;
}

/**
 * 47 dense stratified pages across Official FPL Overall League (`314`),
 * capturing exact milestone boundaries (`1k`, `10k`, `50k`, `100k`, `250k`,
 * `500k`, `1M`, `2M`, `3M`, `5M`, `10M`, `10.5M`, `10.75M`, `11M`, `11.15M`,
 * `11.25M`), 8 high-precision Top-10k strata (~240 Top-10k squads), and dense
 * coverage across both the active heartland (`100k..4.5M`) and late-starter
 * bottom tail (`10M..11.25M`).
 */
const COHORT_PAGE_SPECS: ReadonlyArray<{
  page: number;
  sampleCount: number;
}> = [
  { page: 1, sampleCount: 30 },
  { page: 5, sampleCount: 28 },
  { page: 20, sampleCount: 30 },
  { page: 50, sampleCount: 30 },
  { page: 90, sampleCount: 30 },
  { page: 130, sampleCount: 30 },
  { page: 165, sampleCount: 30 },
  { page: 200, sampleCount: 32 },
  { page: 260, sampleCount: 16 },
  { page: 420, sampleCount: 15 },
  { page: 650, sampleCount: 14 },
  { page: 1000, sampleCount: 14 },
  { page: 1400, sampleCount: 14 },
  { page: 2000, sampleCount: 14 },
  { page: 2700, sampleCount: 14 },
  { page: 3500, sampleCount: 14 },
  { page: 4400, sampleCount: 14 },
  { page: 5500, sampleCount: 14 },
  { page: 7000, sampleCount: 14 },
  { page: 8800, sampleCount: 14 },
  { page: 11000, sampleCount: 14 },
  { page: 14000, sampleCount: 14 },
  { page: 17500, sampleCount: 14 },
  { page: 21000, sampleCount: 15 },
  { page: 25000, sampleCount: 15 },
  { page: 29500, sampleCount: 15 },
  { page: 34000, sampleCount: 15 },
  { page: 38500, sampleCount: 15 },
  { page: 43000, sampleCount: 15 },
  { page: 47500, sampleCount: 15 },
  { page: 52000, sampleCount: 16 },
  { page: 56500, sampleCount: 16 },
  { page: 61000, sampleCount: 16 },
  { page: 66000, sampleCount: 15 },
  { page: 72000, sampleCount: 14 },
  { page: 79000, sampleCount: 14 },
  { page: 88000, sampleCount: 14 },
  { page: 100000, sampleCount: 12 },
  { page: 120000, sampleCount: 10 },
  { page: 145000, sampleCount: 10 },
  { page: 175000, sampleCount: 10 },
  { page: 200000, sampleCount: 10 },
  { page: 210000, sampleCount: 10 },
  { page: 215000, sampleCount: 10 },
  { page: 220000, sampleCount: 10 },
  { page: 223000, sampleCount: 10 },
  { page: 225000, sampleCount: 10 },
];

export type CohortStratumMeta = {
  index: number;
  page: number;
  topRank: number;
  centerRank: number;
  officialTableScore: number;
  weight: number;
};

export type GwCohortSnapshot = {
  version: 5;
  gameweekId: number;
  totalManagers: number;
  nightlyBatchApplied: boolean;
  builtAt: string;
  strata: CohortStratumMeta[];
  squads: CompactCohortSquad[];
};

type NearRankBucketSnapshot = {
  version: 6;
  gameweekId: number;
  bucketId: number;
  centerRank: number;
  builtAt: string;
  squads: CompactCohortSquad[];
};

export type RankMilestoneItem = {
  key: string;
  targetRank: number;
  requiredScore: number;
  pointsAway: number;
  signedDiffFromViewer: number;
};

export type BestBenchSwapOption = {
  benchPlayer: LivePlayerMeta;
  benchPoints: number;
  outStarter: LivePlayerMeta;
  outStarterPoints: number;
  gainPoints: number;
};

export type PopularGwTransferItem = {
  playerOut: LivePlayerMeta;
  outPoints: number;
  playerIn: LivePlayerMeta;
  inPoints: number;
  pointsDiff: number;
  percent: number;
  isYourMove: boolean;
};

export type WhatIfRankPoint = {
  score: number;
  postSubsRank: number;
  preSubsRank: number;
};

export type CaptainLeaderItem = {
  player: LivePlayerMeta;
  captainPercent: number;
  ownershipPercent: number;
  rawPoints: number;
  doubledPoints: number;
  isYourCaptain: boolean;
};

export type TierChipUsage = {
  wildcardPct: number;
  freehitPct: number;
  bboostPct: number;
  tripleCapPct: number;
};

export type GwTransferMoveItem = {
  playerIn: LivePlayerMeta;
  inPoints: number;
  inCostTenths?: number;
  playerOut: LivePlayerMeta;
  outPoints: number;
  outCostTenths?: number;
  pointsDiff: number;
};

export type GwTransfersReceipt = {
  mode: "made" | "rolled" | "chip";
  moves: GwTransferMoveItem[];
  hitCost: number;
  grossDiff: number;
  netDiff: number;
};

export type LiveRankIntelligence = {
  preGwRank: number | null;
  estimatedLiveRank: number;
  preSubsRank: number;
  postSubsRank: number;
  rankDelta: number | null;
  preSubsRankDelta: number | null;
  rankDeltaPercent: number | null;
  preSubsDeltaPercent: number | null;
  gwRank: number | null;
  preSubsGwRank?: number | null;
  overallRankPercent: number;
  safetyScore: number;
  preSubsSafetyScore: number;
  safetyDelta: number;
  templateRating: number;
  eliteAverageNet: number;
  top10kAverageNet: number;
  preSubsTop10kAverageNet?: number;
  nearRankAverageNet: number;
  overallAverageNet: number;
  overallAverageGross: number | null;
  /** Live Post-Subs Overall GW Average (locks to final Official FPL integer only after GW is finalized). */
  displayOverallAverage?: number;
  /** Live Pre-Subs Overall GW Average (for Pre-Subs toggle parity). */
  preSubsDisplayOverallAverage?: number;
  /** True when Official FPL has finalized the GW (`finished && data_checked`) and `displayOverallAverage` is the official final integer. */
  isOverallAverageOfficialFinal?: boolean;
  totalManagers: number;
  cohortSampleSize: number;
  captainComparison: {
    yourCaptainName: string | null;
    yourCaptainCode: number | null;
    yourCaptainPoints: number;
    nearRankAvg: number;
    top10kAvg: number;
    eliteAvg: number;
    overallAvg: number;
    bestSquadAlternative: {
      player: LivePlayerMeta;
      rawPoints: number;
      missedExtraPoints: number;
    } | null;
  };
  captainLeadersNear: CaptainLeaderItem[];
  captainLeadersTop10k: CaptainLeaderItem[];
  chipUsageNear: TierChipUsage;
  chipUsageTop10k: TierChipUsage;
  starPlayer: SpotlightImpactCard | null;
  flopPlayer: SpotlightImpactCard | null;
  killerPlayer: SpotlightImpactCard | null;
  spotlightsTop10k: {
    star: SpotlightImpactCard | null;
    flop: SpotlightImpactCard | null;
    killer: SpotlightImpactCard | null;
  };
  milestones: RankMilestoneItem[];
  ranksPerPoint: number;
  bestBenchSwap: BestBenchSwapOption | null;
  threatSquadNear: EvaluatedSquadLive | null;
  threatRanksLostNear: Record<number, number>;
  whatIfCurve: WhatIfRankPoint[];
  playerEoMap: Record<number, PlayerEoDualStat>;
  eoNearRank: EoBreakdownResult;
  eoTop10k: EoBreakdownResult;
};

export type LiveFixtureSummary = {
  id: number;
  homeTeamId: number;
  homeShort: string;
  homeCode: number;
  awayTeamId: number;
  awayShort: string;
  awayCode: number;
  homeScore: number | null;
  awayScore: number | null;
  started: boolean;
  finished: boolean;
  minutes: number;
  kickoffTime: string | null;
};

export type SeasonChipsSummary = {
  currentHalf: 1 | 2;
  availableChips: FplChipCode[];
  usedThisHalf: Array<{ code: FplChipCode; gw: number }>;
  allSeasonUsed: Array<{ code: FplChipCode; gw: number }>;
};

export type WhatIfPlayerLiveStats = {
  pts: number;
  mins: number;
  g: number;
  a: number;
  cs: number;
  gc: number;
  sv: number;
  def: number;
  bon: number;
  yc: number;
  rc: number;
  og: number;
  ps: number;
  pm: number;
  fc: number;
  fin: boolean;
  started: boolean;
};

export type LiveManagerDashboardData = {
  gameweekId: number;
  gameweeks: GameweekRef[];
  manager: {
    id: number;
    managerName: string;
    teamName: string;
    countryName: string | null;
    countryIso: string | null;
    favouriteTeamId: number | null;
    teamValueTenths: number | null;
    bankTenths: number | null;
  };
  squad: EvaluatedSquadLive;
  transfersReceipt: GwTransfersReceipt;
  popularTransfers: PopularGwTransferItem[];
  seasonChips: SeasonChipsSummary;
  allPlayers: LivePlayerMeta[];
  whatIfLiveStats: Record<number, WhatIfPlayerLiveStats>;
  rank: LiveRankIntelligence;
  edgeRadar: EdgeRadarItem[];
  matchdayStakes: MatchdayStakeCard[];
  clubImpacts: ClubRankImpactRow[];
  leagues: FplManagerClassicLeague[];
  fixtures: LiveFixtureSummary[];
  allMatchesFinished: boolean;
  allBonusConfirmed: boolean;
  isCohortWarming: boolean;
  meta: FreshMeta;
};

export type LiveMiniLeagueStandingItem = {
  entry: number;
  entryName: string;
  playerName: string;
  isViewer: boolean;
  officialRank: number;
  preGwLeagueRank: number;
  liveLeagueRank: number;
  gwLeagueRank?: number;
  leagueRankDelta: number;
  preGwTotalPoints: number;
  liveGrossGwPoints: number;
  transferHitCost: number;
  liveNetGwPoints: number;
  liveTotalPoints: number;
  pointsGapToLeader: number;
  pointsGapToViewer: number;
  activeChip: EvaluatedSquadLive["activeChip"];
  captainId: number | null;
  captainName: string | null;
  captainPoints: number;
  viceCaptainActivated: boolean;
  playedScoringSlots: number;
  totalScoringSlots: number;
  remainingFixtureAppearances: number;
  squad: EvaluatedSquadLive | null;
};

export type LeagueInsightsScope =
  | "full"
  | "global_overall"
  | "large_standings_only";

export type OfficialOverallChipStat = {
  chip: FplChipCode;
  count: number;
  percent: number;
};

export type OfficialOverallGwSnapshot = {
  rankedManagers: number;
  averageScore: number | null;
  transfersMade: number | null;
  topPlayer: {
    player: LivePlayerMeta;
    points: number;
  } | null;
  mostCaptained: {
    player: LivePlayerMeta;
    rawPoints: number;
    doubledPoints: number;
    isYourCaptain: boolean;
  } | null;
  mostTransferredIn: {
    player: LivePlayerMeta;
  } | null;
  chipsPlayed: OfficialOverallChipStat[];
};

export type LeagueOwnershipPlayerItem = {
  player: LivePlayerMeta;
  ownerCount: number;
  ownerPercent: number;
  captainCount: number;
  captainPercent: number;
  eoPercent: number;
  livePoints: number;
  viewerMultiplier: number;
  isThreat: boolean;
  isUniqueYours: boolean;
};

export type LeagueActiveChipUser = {
  entry: number;
  teamName: string;
  managerName: string;
  chip: FplChipCode;
  gwPoints: number;
  isViewer: boolean;
};

export type LiveMiniLeagueInsights = {
  scope: LeagueInsightsScope;
  sampleSize: number;
  leagueAvgGwPoints: number;
  topCaptains: Array<{
    player: LivePlayerMeta;
    count: number;
    percent: number;
    rawPoints: number;
    doubledPoints: number;
    isYourCaptain: boolean;
  }>;
  chipCounts: {
    wildcard: number;
    freehit: number;
    bboost: number;
    tripleCaptain: number;
  };
  officialOverall: OfficialOverallGwSnapshot | null;
  activeChipUsers: LeagueActiveChipUser[];
  gwAwards: {
    gwKing: {
      entry: number;
      teamName: string;
      managerName: string;
      gwPoints: number;
      isViewer: boolean;
      isFullLeagueExact: boolean;
    } | null;
    biggestClimber: {
      entry: number;
      teamName: string;
      managerName: string;
      rankDelta: number;
      newRank: number;
      isViewer: boolean;
    } | null;
    benchPain: {
      entry: number;
      teamName: string;
      managerName: string;
      benchPoints: number;
      isViewer: boolean;
    } | null;
    bestCaptain: {
      player: LivePlayerMeta;
      multipliedPoints: number;
      count: number;
      percent: number;
      isYourCaptain: boolean;
    } | null;
  };
  leagueOwnership: LeagueOwnershipPlayerItem[];
  biggestLeagueThreat: {
    player: LivePlayerMeta;
    ownerPercent: number;
    eoPercent: number;
    livePoints: number;
  } | null;
  uniqueViewerDifferential: {
    player: LivePlayerMeta;
    rawPoints: number;
    leagueOwnershipPct: number;
    ownerCount: number;
  } | null;
};

export type LiveMiniLeaguePayload = {
  gameweekId: number;
  league: {
    id: number;
    name: string;
    page: number;
    hasNext: boolean;
    totalMembers: number | null;
    totalPages: number | null;
    startEvent: number;
    sortMode: "overall" | "gw";
  };
  standings: LiveMiniLeagueStandingItem[];
  pinnedViewerRow: LiveMiniLeagueStandingItem | null;
  leagueLeader: LiveMiniLeagueStandingItem | null;
  chaseAboveRow: LiveMiniLeagueStandingItem | null;
  highlightRivals: LiveMiniLeagueStandingItem[];
  insights: LiveMiniLeagueInsights;
  meta: FreshMeta;
};

export function resolveActiveLiveGameweekId(
  gameweeks: readonly GameweekRef[],
  nowMs = Date.now()
): number | null {
  if (gameweeks.length === 0) return null;
  const sorted = [...gameweeks].sort((a, b) => a.id - b.id);

  let latestLocked: GameweekRef | null = null;
  for (const gw of sorted) {
    const dl = Date.parse(gw.deadlineTime);
    if (!Number.isNaN(dl) && dl <= nowMs) {
      latestLocked = gw;
    }
  }

  if (latestLocked) return latestLocked.id;
  const current = sorted.find((gw) => gw.isCurrent);
  return current?.id ?? sorted[0]?.id ?? null;
}

const POST_DEADLINE_UPDATE_WINDOW_MS = 6 * 60 * 60_000;

/**
 * Deterministic post-deadline `"The game is being updated"` detector.
 *
 * Right after a Gameweek deadline locks (Friday, Saturday, midweek, or Boxing
 * Day), Official FPL enters maintenance for ~20–45 minutes while processing
 * transfers and locking squads. During this window `/entry/{id}/event/{gw}/picks/`
 * returns 404/503.
 *
 * Probing entry `#1` (which has existed since GW1) cached globally (`25s` while
 * updating, `24h` once ready) lets `/live` display a clean broadcast updating
 * screen WITHOUT leaking old GW squads, and switch automatically the instant
 * official picks open.
 */
export async function checkGameweekUpdatingState(
  requestedGw?: number | null
): Promise<{ isUpdating: boolean; gameweekId: number | null }> {
  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  if (activeGwId === null) {
    return { isUpdating: false, gameweekId: null };
  }

  // Explicit request for an older historical GW never shows the updating screen
  if (
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    requestedGw < activeGwId
  ) {
    return { isUpdating: false, gameweekId: requestedGw };
  }

  const activeGwRef = gameweeks.find((g) => g.id === activeGwId) ?? null;
  if (!activeGwRef || activeGwRef.finished) {
    return { isUpdating: false, gameweekId: activeGwId };
  }

  const memKey = String(activeGwId);
  const memHit = gwReadyMemoryCache.get(memKey);
  if (memHit === true) return { isUpdating: false, gameweekId: activeGwId };
  if (memHit === false) return { isUpdating: true, gameweekId: activeGwId };

  const redisHit = await cacheGet<boolean>(
    CACHE_KEYS.liveGwReadyProbe(activeGwId)
  );
  if (redisHit) {
    gwReadyMemoryCache.set(memKey, redisHit.value, redisHit.value ? 15 * 60_000 : 20_000);
    return { isUpdating: !redisHit.value, gameweekId: activeGwId };
  }

  const deadlineMs = Date.parse(activeGwRef.deadlineTime);
  const msSinceDeadline = Number.isNaN(deadlineMs)
    ? Infinity
    : Date.now() - deadlineMs;
  const inTransitionWindow =
    !activeGwRef.isCurrent ||
    (msSinceDeadline >= 0 && msSinceDeadline <= POST_DEADLINE_UPDATE_WINDOW_MS);

  if (!inTransitionWindow) {
    gwReadyMemoryCache.set(memKey, true, 15 * 60_000);
    return { isUpdating: false, gameweekId: activeGwId };
  }

  const probe = await fetchManagerPicks(1, activeGwId);
  if (probe.ok && probe.picks.picks.length >= 15) {
    gwReadyMemoryCache.set(memKey, true, 15 * 60_000);
    await cacheSet(
      CACHE_KEYS.liveGwReadyProbe(activeGwId),
      true,
      CACHE_TTL_SECONDS.gwReadyTrue
    );
    return { isUpdating: false, gameweekId: activeGwId };
  }

  gwReadyMemoryCache.set(memKey, false, 20_000);
  await cacheSet(
    CACHE_KEYS.liveGwReadyProbe(activeGwId),
    false,
    CACHE_TTL_SECONDS.gwReadyFalse
  );
  return { isUpdating: true, gameweekId: activeGwId };
}

function asPosId(v: number): FplPositionId {
  if (v === 1 || v === 2 || v === 3 || v === 4) return v;
  return 3;
}

export async function queryAllLivePlayersMeta(): Promise<LivePlayerMeta[]> {
  const rows = await prisma.player.findMany({
    select: {
      id: true,
      code: true,
      webName: true,
      teamId: true,
      positionId: true,
      nowCost: true,
      selectedByPercent: true,
      status: true,
      chanceOfPlaying: true,
      minutes: true,
      form: true,
      pointsPerGame: true,
      team: {
        select: {
          code: true,
          shortName: true,
        },
      },
      position: {
        select: {
          shortName: true,
        },
      },
    },
  });

  return rows.map((r) => {
    const posId = asPosId(r.positionId);
    const formNum = r.form ? Number(r.form.toString()) : 0;
    const ppgNum = r.pointsPerGame ? Number(r.pointsPerGame.toString()) : 0;
    const basePrior =
      posId === 1 ? 3.6 : posId === 2 ? 3.8 : posId === 3 ? 4.2 : 4.3;
    const isOut =
      r.status === "i" ||
      r.status === "s" ||
      r.status === "u" ||
      r.chanceOfPlaying === 0;
    let expectedMatchPoints = 0;
    if (!isOut) {
      const observed =
        formNum > 0 && ppgNum > 0
          ? 0.55 * formNum + 0.45 * ppgNum
          : formNum > 0
            ? formNum
            : ppgNum > 0
              ? ppgNum
              : basePrior;
      const weight = r.minutes / (r.minutes + 360);
      const shrunk = weight * observed + (1 - weight) * basePrior;
      const avail =
        r.chanceOfPlaying !== null && r.chanceOfPlaying !== undefined
          ? Math.max(0, Math.min(100, r.chanceOfPlaying)) / 100
          : 1;
      expectedMatchPoints = Math.round(Math.max(1.2, shrunk * avail) * 10) / 10;
    }

    return {
      id: r.id,
      code: r.code,
      webName: r.webName,
      teamId: r.teamId,
      teamCode: r.team.code,
      teamShort: r.team.shortName,
      positionId: posId,
      positionShort: r.position.shortName,
      nowCost: r.nowCost,
      selectedByPercent: r.selectedByPercent
        ? Number(r.selectedByPercent.toString())
        : 0,
      status: r.status,
      expectedMatchPoints,
    };
  });
}

const cachedAllLivePlayersMeta = cachedRead(
  queryAllLivePlayersMeta,
  ["live", "all-players-meta-v2"],
  { revalidate: 3600, tags: [TAGS.bootstrap] }
);

async function loadAllLivePlayersMeta(): Promise<LivePlayerMeta[]> {
  const mem = allPlayersMetaMemoryCache.get("all");
  if (mem) return mem;

  let rows: LivePlayerMeta[];
  try {
    rows = await cachedAllLivePlayersMeta();
  } catch {
    rows = await queryAllLivePlayersMeta();
  }
  if (rows.length > 0) {
    allPlayersMetaMemoryCache.set("all", rows, 5 * 60_000);
  }
  return rows;
}

function computeStratumWeights(
  pages: ReadonlyArray<{
    index: number;
    page: number;
    topRank: number;
    centerRank: number;
    officialTableScore: number;
  }>,
  totalManagers: number
): CohortStratumMeta[] {
  if (pages.length === 0) return [];
  const sorted = [...pages].sort((a, b) => a.centerRank - b.centerRank);

  return sorted.map((item, idx) => {
    const prevCenter = idx === 0 ? 0 : sorted[idx - 1]!.centerRank;
    const nextCenter =
      idx === sorted.length - 1 ? totalManagers : sorted[idx + 1]!.centerRank;

    const lowerBound =
      idx === 0
        ? 0
        : Math.sqrt(Math.max(1, prevCenter) * Math.max(1, item.centerRank));
    const upperBound =
      idx === sorted.length - 1
        ? totalManagers
        : Math.sqrt(Math.max(1, item.centerRank) * Math.max(1, nextCenter));

    const weight = Math.max(1, Math.round(upperBound - lowerBound));
    return {
      index: item.index,
      page: item.page,
      topRank: item.topRank,
      centerRank: item.centerRank,
      officialTableScore: item.officialTableScore,
      weight,
    };
  });
}

function sampleEvenly<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  if (count <= 0) return [];
  if (count === 1) return [items[0]!];
  const picked: T[] = [];
  const step = (items.length - 1) / (count - 1);
  const seen = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const idx = Math.round(i * step);
    if (!seen.has(idx) && items[idx] !== undefined) {
      seen.add(idx);
      picked.push(items[idx]!);
    }
  }
  return picked;
}

function inferPreGwTotalFromLeagueRow(
  row: FplClassicLeagueStandingRow,
  hitCost: number,
  nightlyBatchApplied: boolean
): number {
  if (nightlyBatchApplied) {
    return row.total - row.eventTotal + hitCost;
  }
  return row.total;
}

async function loadBootstrapGwMeta(
  forceRefresh = false
): Promise<BootstrapGwMetaSnapshot | null> {
  const memKey = "meta";
  if (!forceRefresh) {
    const mem = bootstrapGwMetaMemoryCache.get(memKey);
    if (mem) return mem;

    const cached = await cacheGet<BootstrapGwMetaSnapshot>(
      CACHE_KEYS.bootstrapGwMeta()
    );
    if (cached && Array.isArray(cached.value.events)) {
      bootstrapGwMetaMemoryCache.set(memKey, cached.value, 2 * 60_000);
      return cached.value;
    }
  }

  const boot = await fetchBootstrap();
  if (!boot.ok) return null;

  const rawTotal = (boot.data as unknown as Record<string, unknown>)
    .total_players;
  const totalPlayers =
    typeof rawTotal === "number" && rawTotal > 100_000
      ? rawTotal
      : DEFAULT_TOTAL_MANAGERS;

  const validChipCode = (code: string): code is FplChipCode =>
    code === "wildcard" ||
    code === "freehit" ||
    code === "bboost" ||
    code === "3xc";

  const events: BootstrapGwMetaEvent[] = boot.data.events.map((ev) => {
    const chipPlays: Array<{ chip: FplChipCode; count: number }> = [];
    if (Array.isArray(ev.chip_plays)) {
      for (const cp of ev.chip_plays) {
        if (
          cp &&
          typeof cp.chip_name === "string" &&
          validChipCode(cp.chip_name) &&
          typeof cp.num_played === "number" &&
          cp.num_played >= 0
        ) {
          chipPlays.push({ chip: cp.chip_name, count: cp.num_played });
        }
      }
    }
    const topElementId =
      typeof ev.top_element_info?.id === "number" && ev.top_element_info.id > 0
        ? ev.top_element_info.id
        : typeof ev.top_element === "number" && ev.top_element > 0
          ? ev.top_element
          : null;
    const topElementPoints =
      typeof ev.top_element_info?.points === "number"
        ? ev.top_element_info.points
        : null;

    return {
      id: ev.id,
      averageScore:
        typeof ev.average_entry_score === "number" &&
        ev.average_entry_score > 0
          ? ev.average_entry_score
          : null,
      highestScore:
        typeof ev.highest_score === "number" && ev.highest_score > 0
          ? ev.highest_score
          : null,
      highestScoringEntry:
        typeof ev.highest_scoring_entry === "number" &&
        ev.highest_scoring_entry > 0
          ? ev.highest_scoring_entry
          : null,
      rankedCount:
        typeof ev.ranked_count === "number" && ev.ranked_count > 0
          ? ev.ranked_count
          : null,
      chipPlays,
      mostCaptained:
        typeof ev.most_captained === "number" && ev.most_captained > 0
          ? ev.most_captained
          : null,
      mostTransferredIn:
        typeof ev.most_transferred_in === "number" &&
        ev.most_transferred_in > 0
          ? ev.most_transferred_in
          : null,
      topElementId,
      topElementPoints,
      transfersMade:
        typeof ev.transfers_made === "number" && ev.transfers_made >= 0
          ? ev.transfers_made
          : null,
      finished: Boolean(ev.finished),
      dataChecked: Boolean(ev.data_checked),
    };
  });

  const snapshot: BootstrapGwMetaSnapshot = { totalPlayers, events };
  bootstrapGwMetaMemoryCache.set(memKey, snapshot, 2 * 60_000);
  await cacheSet(
    CACHE_KEYS.bootstrapGwMeta(),
    snapshot,
    CACHE_TTL_SECONDS.bootstrapGwMeta
  );
  return snapshot;
}

async function detectTotalManagersFromBootstrap(
  gameweekId?: number
): Promise<number> {
  const meta = await loadBootstrapGwMeta();
  if (meta && gameweekId) {
    const gwMeta = meta.events.find((e) => e.id === gameweekId);
    if (gwMeta?.rankedCount && gwMeta.rankedCount > 100_000) {
      return gwMeta.rankedCount;
    }
  }
  return meta?.totalPlayers ?? DEFAULT_TOTAL_MANAGERS;
}

async function loadGlobalGwKing(params: {
  gameweekId: number;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  bundleStamp: string | null | undefined;
  isFinishedGw: boolean;
  leaderPoints: number;
  forceFresh?: boolean;
}): Promise<{
  totalPlayers: number;
  gwMeta: BootstrapGwMetaEvent | null;
  king: GlobalGwKingResolved | null;
}> {
  const {
    gameweekId,
    livePlayers,
    bundleStamp,
    isFinishedGw,
    leaderPoints,
    forceFresh = false,
  } = params;

  const bootMeta = await loadBootstrapGwMeta(forceFresh);
  const totalPlayers = bootMeta?.totalPlayers ?? DEFAULT_TOTAL_MANAGERS;
  const gwMeta = bootMeta?.events.find((e) => e.id === gameweekId) ?? null;
  const topEntryId = gwMeta?.highestScoringEntry ?? null;
  if (!topEntryId) {
    return { totalPlayers, gwMeta, king: null };
  }

  const cacheKey = `${gameweekId}:${topEntryId}:${bundleStamp ?? "none"}`;
  if (!forceFresh) {
    const mem = globalGwKingMemoryCache.get(cacheKey);
    if (mem !== undefined) {
      return { totalPlayers, gwMeta, king: mem };
    }
  }

  const batch = await loadManagerBundleWithL1({
    managerId: topEntryId,
    gameweekId,
    isFinishedGw,
    forceFresh: false,
  });

  const entry = batch.entry;
  const picks = batch.picks?.data;
  const history = batch.history;

  const hitCost = picks?.entryHistory?.eventTransfersCost ?? 0;
  const preGwTotal = history
    ? (history.current.filter((r) => r.event < gameweekId).at(-1)
        ?.totalPoints ?? 0)
    : Math.max(
        0,
        (entry?.overallPoints ?? 0) - (gwMeta?.highestScore ?? 0) + hitCost
      );

  const evalSquad = picks
    ? evaluateSquadLive(picks, livePlayers, preGwTotal, hitCost)
    : null;

  const activeCapSlot = evalSquad
    ? ([...evalSquad.pitchStarters, ...evalSquad.benchSlots].find(
        (s) => s.element === evalSquad.activeCaptainId
      ) ?? null)
    : null;

  const officialHigh = gwMeta?.highestScore ?? null;
  const liveGross = evalSquad?.grossGwPoints ?? officialHigh ?? 0;
  const liveNet = evalSquad?.netGwPoints ?? officialHigh ?? 0;
  const displayGwPoints =
    isFinishedGw && officialHigh !== null
      ? officialHigh
      : Math.max(officialHigh ?? 0, liveGross);

  const overallLeagueRow = entry?.classicLeagues?.find(
    (l) => l.id === FPL_OVERALL_LEAGUE_ID
  );
  const officialRank =
    overallLeagueRow?.entryRank ?? entry?.overallRank ?? 0;
  const preGwRank =
    overallLeagueRow?.entryLastRank ?? officialRank;
  const liveTotalPoints =
    evalSquad?.liveTotalPoints ?? entry?.overallPoints ?? displayGwPoints;

  const teamName = entry?.teamName || entry?.managerName || `#${topEntryId}`;
  const managerName = entry?.managerName || teamName;

  const standingItem: LiveMiniLeagueStandingItem = {
    entry: topEntryId,
    entryName: teamName,
    playerName: managerName,
    isViewer: false,
    officialRank,
    preGwLeagueRank: preGwRank,
    liveLeagueRank: officialRank,
    leagueRankDelta:
      preGwRank > 0 && officialRank > 0 ? preGwRank - officialRank : 0,
    preGwTotalPoints: preGwTotal,
    liveGrossGwPoints: liveGross,
    transferHitCost: hitCost,
    liveNetGwPoints: liveNet,
    liveTotalPoints,
    pointsGapToLeader:
      leaderPoints > 0 ? liveTotalPoints - leaderPoints : 0,
    pointsGapToViewer: 0,
    activeChip: evalSquad?.activeChip ?? null,
    captainId: evalSquad?.activeCaptainId ?? null,
    captainName: activeCapSlot?.player?.webName ?? null,
    captainPoints: activeCapSlot?.multipliedPoints ?? 0,
    viceCaptainActivated: evalSquad?.viceCaptainActivated ?? false,
    playedScoringSlots: evalSquad?.playedScoringSlots ?? 0,
    totalScoringSlots: evalSquad?.totalScoringSlots ?? 11,
    remainingFixtureAppearances: evalSquad?.remainingFixtureAppearances ?? 0,
    squad: evalSquad,
  };

  const resolved: GlobalGwKingResolved = {
    entry: topEntryId,
    teamName,
    managerName,
    gwPoints: displayGwPoints,
    officialHighestScore: officialHigh,
    classicLeagueIds: (entry?.classicLeagues ?? []).map((l) => l.id),
    standingItem,
  };

  globalGwKingMemoryCache.set(
    cacheKey,
    resolved,
    isFinishedGw ? 15 * 60_000 : 2 * 60_000
  );
  return { totalPlayers, gwMeta, king: resolved };
}

async function readOrFetchClassicLeaguePage(
  leagueId: number,
  page: number,
  forceRefresh = false
) {
  const key = CACHE_KEYS.classicLeague(leagueId, page);
  if (!forceRefresh) {
    const mem = classicLeaguePageMemoryCache.get(key);
    if (mem) return { ok: true as const, standings: mem };

    const cached = await cacheGet<ClassicLeaguePageValue>(key);
    if (cached) {
      classicLeaguePageMemoryCache.set(key, cached.value, 60_000);
      return { ok: true as const, standings: cached.value };
    }
  }

  const fetched = await fetchClassicLeagueStandings(leagueId, page);
  if (!fetched.ok) return fetched;

  classicLeaguePageMemoryCache.set(key, fetched.standings, 60_000);
  await cacheSet(key, fetched.standings, CACHE_TTL_SECONDS.classicLeague);
  return { ok: true as const, standings: fetched.standings };
}

export async function buildAndPersistGwCohort(
  gameweekId: number,
  options: { fastMode?: boolean } = {}
): Promise<GwCohortSnapshot | null> {
  const specs = options.fastMode
    ? COHORT_PAGE_SPECS.filter(
        (s, idx) =>
          idx % 2 === 0 ||
          s.page === 200 ||
          s.page === 2000 ||
          s.page === 20000 ||
          s.page === 54000
      )
    : COHORT_PAGE_SPECS;

  const totalManagers = await detectTotalManagersFromBootstrap(gameweekId);
  const pageResponses: Array<{
    specIndex: number;
    page: number;
    sampleCount: number;
    rows: FplClassicLeagueStandingRow[];
  }> = [];
  for (let i = 0; i < specs.length; i += 16) {
    const chunk = specs.slice(i, i + 16);
    const chunkRes = await Promise.all(
      chunk.map(async (spec, offset) => {
        const res = await fetchClassicLeagueStandings(
          FPL_OVERALL_LEAGUE_ID,
          spec.page
        );
        return {
          specIndex: i + offset,
          page: spec.page,
          sampleCount: spec.sampleCount,
          rows: res.ok ? res.standings.results : [],
        };
      })
    );
    pageResponses.push(...chunkRes);
  }

  const validPages = pageResponses.filter((p) => p.rows.length > 0);
  if (validPages.length < 5) return null;

  const strataCenters = validPages.map((vp, idx) => {
    const firstRow = vp.rows[0]!;
    const firstRank = firstRow.rank > 0 ? firstRow.rank : (vp.page - 1) * 50 + 1;
    const firstSort = firstRow.rankSort || firstRank;
    const lastSort = vp.rows.at(-1)?.rankSort || vp.page * 50;
    const centerRank = Math.max(1, Math.round((firstSort + lastSort) / 2));
    return {
      index: idx,
      page: vp.page,
      topRank: firstRank,
      centerRank,
      officialTableScore: firstRow.total,
      rows: sampleEvenly(
        vp.rows,
        options.fastMode ? Math.min(8, vp.sampleCount) : vp.sampleCount
      ),
    };
  });

  const strata = computeStratumWeights(
    strataCenters.map((s) => ({
      index: s.index,
      page: s.page,
      topRank: s.topRank,
      centerRank: s.centerRank,
      officialTableScore: s.officialTableScore,
    })),
    totalManagers
  );

  const allSampledRows: Array<{
    stratumIndex: number;
    row: FplClassicLeagueStandingRow;
  }> = [];
  for (const sc of strataCenters) {
    for (const row of sc.rows) {
      allSampledRows.push({ stratumIndex: sc.index, row });
    }
  }

  const gwRow = await prisma.gameweek.findUnique({
    where: { id: gameweekId },
    select: { finished: true },
  });
  const isFinishedGw = Boolean(gwRow?.finished);

  const picksMap = await loadBatchManagerGwPicks(
    allSampledRows.map((x) => x.row.entry),
    gameweekId,
    isFinishedGw,
    32,
    { skipPerEntryCache: true }
  );

  // Verify against manager history whether League 314 already includes THIS GW's points.
  // Never rely on `row.eventTotal > 0` alone (FPL keeps GW-1's eventTotal on League 314
  // for 5-15 minutes after deadline before resetting it to 0!).
  let nightlyBatchApplied = false;
  if (allSampledRows.length > 0) {
    const anchorCandidates: typeof allSampledRows = [];
    const seenAnchors = new Set<number>();
    const addAnchor = (x: (typeof allSampledRows)[number] | undefined) => {
      if (!x || seenAnchors.has(x.row.entry) || anchorCandidates.length >= 4) return;
      seenAnchors.add(x.row.entry);
      anchorCandidates.push(x);
    };
    for (const x of allSampledRows) {
      if (x.row.eventTotal > 0) {
        addAnchor(x);
        if (anchorCandidates.length >= 2) break;
      }
    }
    for (const x of allSampledRows) {
      if ((picksMap.get(x.row.entry)?.entryHistory?.eventTransfersCost ?? 0) > 0) {
        addAnchor(x);
        if (anchorCandidates.length >= 3) break;
      }
    }
    addAnchor(allSampledRows[0]);
    addAnchor(allSampledRows[Math.floor(allSampledRows.length / 2)]);

    let appliedVotes = 0;
    let notAppliedVotes = 0;
    for (const anchor of anchorCandidates) {
      const anchorHistory = await fetchManagerHistory(anchor.row.entry);
      if (!anchorHistory.ok) continue;
      const prevTotal =
        gameweekId === 1
          ? 0
          : (anchorHistory.history.current
              .filter((r) => r.event < gameweekId)
              .at(-1)?.totalPoints ?? null);
      if (prevTotal === null) continue;
      const anchorCost =
        picksMap.get(anchor.row.entry)?.entryHistory?.eventTransfersCost ?? 0;
      const diffIfApplied = Math.abs(
        anchor.row.total - anchor.row.eventTotal + anchorCost - prevTotal
      );
      const diffIfNotApplied = Math.abs(anchor.row.total - prevTotal);
      if (diffIfApplied === diffIfNotApplied) continue;
      if (diffIfApplied < diffIfNotApplied) appliedVotes += 1;
      else notAppliedVotes += 1;
    }
    nightlyBatchApplied = appliedVotes > notAppliedVotes;
  }

  const squads: CompactCohortSquad[] = [];
  for (const item of allSampledRows) {
    const picks = picksMap.get(item.row.entry);
    if (!picks || picks.picks.length < 15) continue;

    const hitCost = picks.entryHistory?.eventTransfersCost ?? 0;
    const preGwTotal = inferPreGwTotalFromLeagueRow(
      item.row,
      hitCost,
      nightlyBatchApplied
    );
    const cap =
      picks.picks.find((p) => p.isCaptain)?.element ?? picks.picks[0]!.element;
    const vice =
      picks.picks.find((p) => p.isViceCaptain)?.element ??
      picks.picks[1]!.element;

    squads.push({
      entry: item.row.entry,
      stratumIndex: item.stratumIndex,
      preGwTotal,
      preGwRank: nightlyBatchApplied
        ? item.row.lastRank > 0
          ? item.row.lastRank
          : item.row.rank
        : item.row.rank,
      officialTableTotal: item.row.total,
      hitCost,
      chip: picks.activeChip,
      captainId: cap,
      viceId: vice,
      elements: picks.picks.map((p) => p.element),
    });
  }

  if (squads.length < 40) return null;

  const snapshot: GwCohortSnapshot = {
    version: 5,
    gameweekId,
    totalManagers,
    nightlyBatchApplied,
    builtAt: new Date().toISOString(),
    strata,
    squads,
  };

  cohortMemoryCache.set(String(gameweekId), snapshot, 15 * 60_000);
  await cacheSet(
    CACHE_KEYS.liveCohort(gameweekId),
    snapshot,
    CACHE_TTL_SECONDS.liveCohort
  );

  if (!options.fastMode) {
    const endpoint = `${COHORT_SNAPSHOT_PREFIX}${gameweekId}`;
    try {
      await prisma.$transaction([
        prisma.rawFplSnapshot.deleteMany({ where: { endpoint } }),
        prisma.rawFplSnapshot.create({
          data: {
            endpoint,
            payload: snapshot as unknown as Prisma.InputJsonValue,
          },
          select: { id: true },
        }),
      ]);
    } catch (error) {
      console.error("[live-rank] failed persisting cohort snapshot", error);
    }
  }

  return snapshot;
}

function isCohortSnapshot(val: unknown): val is GwCohortSnapshot {
  if (typeof val !== "object" || val === null) return false;
  const rec = val as Record<string, unknown>;
  return (
    rec.version === 5 &&
    typeof rec.gameweekId === "number" &&
    Array.isArray(rec.strata) &&
    Array.isArray(rec.squads) &&
    rec.squads.length > 0
  );
}

export async function getOrLoadGwCohort(gameweekId: number): Promise<{
  cohort: GwCohortSnapshot | null;
  needsFullUpgrade: boolean;
}> {
  const memKey = String(gameweekId);
  const memCohort = cohortMemoryCache.get(memKey);
  if (memCohort) {
    const isFull = memCohort.strata.length >= 38;
    return { cohort: memCohort, needsFullUpgrade: !isFull };
  }

  const cached = await cacheGet<GwCohortSnapshot>(
    CACHE_KEYS.liveCohort(gameweekId)
  );
  if (cached && isCohortSnapshot(cached.value)) {
    const isFull = cached.value.strata.length >= 38;
    cohortMemoryCache.set(memKey, cached.value, isFull ? 15 * 60_000 : 60_000);
    return { cohort: cached.value, needsFullUpgrade: !isFull };
  }

  const endpoint = `${COHORT_SNAPSHOT_PREFIX}${gameweekId}`;
  try {
    const dbSnap = await prisma.rawFplSnapshot.findFirst({
      where: { endpoint },
      orderBy: { fetchedAt: "desc" },
      select: { payload: true },
    });
    if (dbSnap && isCohortSnapshot(dbSnap.payload)) {
      cohortMemoryCache.set(memKey, dbSnap.payload, 15 * 60_000);
      await cacheSet(
        CACHE_KEYS.liveCohort(gameweekId),
        dbSnap.payload,
        CACHE_TTL_SECONDS.liveCohort
      );
      return { cohort: dbSnap.payload, needsFullUpgrade: false };
    }
  } catch (error) {
    console.error("[live-rank] db cohort read failed", error);
  }

  const locked = await tryAcquireLock(
    CACHE_KEYS.liveCohortBuildLock(gameweekId),
    COHORT_BUILD_LOCK_SECONDS
  );
  if (!locked) {
    return { cohort: null, needsFullUpgrade: false };
  }

  const fastCohort = await buildAndPersistGwCohort(gameweekId, {
    fastMode: true,
  });
  return { cohort: fastCohort, needsFullUpgrade: Boolean(fastCohort) };
}

export async function triggerBackgroundFullCohortBuild(
  gameweekId: number,
  options: { forceRebuild?: boolean } = {}
): Promise<void> {
  const lockKey = options.forceRebuild
    ? `${CACHE_KEYS.liveCohortBuildLock(gameweekId)}:nightly-refresh`
    : `${CACHE_KEYS.liveCohortBuildLock(gameweekId)}:full`;
  const locked = await tryAcquireLock(lockKey, 90);
  if (!locked) return;
  await buildAndPersistGwCohort(gameweekId, { fastMode: false });
}

export type NearBucketWarmParams = {
  gameweekId: number;
  targetRank: number;
  totalManagers: number;
  strata: readonly CohortStratumMeta[] | undefined;
  nightlyBatchApplied: boolean;
  isFinishedGw: boolean;
};

export async function triggerBackgroundNearBucketWarm(
  params: NearBucketWarmParams
): Promise<void> {
  await getOrLoadNearRankBucket({
    ...params,
    deferColdBuild: false,
  });
}

function estimateLocalRanksPerPoint(
  targetRank: number,
  strata: readonly CohortStratumMeta[] | undefined
): number {
  if (!strata || strata.length < 2) {
    if (targetRank >= 10_800_000) return 2_200;
    if (targetRank >= 10_000_000) return 8_500;
    return 35_000;
  }
  for (let i = 0; i < strata.length - 1; i += 1) {
    const hi = strata[i]!;
    const lo = strata[i + 1]!;
    if (targetRank >= hi.centerRank && targetRank <= lo.centerRank) {
      const dScore = Math.max(1, hi.officialTableScore - lo.officialTableScore);
      return Math.max(400, Math.round((lo.centerRank - hi.centerRank) / dScore));
    }
  }
  const last = strata[strata.length - 1]!;
  const prev = strata[strata.length - 2]!;
  const dScore = Math.max(1, prev.officialTableScore - last.officialTableScore);
  return Math.max(400, Math.round((last.centerRank - prev.centerRank) / dScore));
}

/**
 * Loads or builds a dedicated unbiased `Near-Rank` local sub-cohort (~360
 * real squads right around the manager's Pre-GW rank bucket, covering every
 * rank from `#15k` through the `#11.3M` late-starter bottom tail).
 *
 * Uses an adaptive dispersion radius scaled by true local `ranksPerPoint` so
 * bottom-tail late starters (`#10.5M–#11.3M`, where 1 pt ≈ 1k–5k ranks) are
 * matched against real `#11M` peers rather than `#9.5M` dead GW1 accounts,
 * sampled via a 32-interval Golden-Ratio Kronecker Grid to eliminate Official
 * FPL `League 314` tie-band transfer-sort aliasing.
 */
async function getOrLoadNearRankBucket(params: {
  gameweekId: number;
  targetRank: number | null;
  totalManagers: number;
  strata: readonly CohortStratumMeta[] | undefined;
  nightlyBatchApplied: boolean;
  isFinishedGw: boolean;
  deferColdBuild?: boolean;
}): Promise<{
  squads: CompactCohortSquad[];
  cacheKey: string;
  builtAt: string;
  bucketId: number;
} | null> {
  const {
    gameweekId,
    targetRank,
    totalManagers,
    strata,
    nightlyBatchApplied,
    isFinishedGw,
    deferColdBuild = false,
  } = params;
  if (targetRank === null || targetRank < 15_000) return null;

  const safeMaxRank = Math.max(1_000_000, totalManagers - 60_000);
  const maxValidPage = Math.max(1, Math.floor((totalManagers - 120_000) / 50));
  const clampedRank = Math.min(safeMaxRank, Math.max(15_000, targetRank));

  // Fine buckets across the game (100k linear buckets above 9.5M so 10.5M / 11.0M / 11.2M never merge!)
  const bucketId =
    clampedRank >= 9_500_000
      ? 10_000 + Math.round((clampedRank - 9_500_000) / 100_000)
      : Math.round(Math.log10(clampedRank) * 32);
  const centerRank =
    clampedRank >= 9_500_000
      ? 9_500_000 + (bucketId - 10_000) * 100_000
      : Math.round(10 ** (bucketId / 32));

  const cacheKey = CACHE_KEYS.liveNearBucket(gameweekId, bucketId);
  const memSnap = nearBucketMemoryCache.get(cacheKey);
  if (memSnap && memSnap.squads.length >= 40) {
    return {
      squads: memSnap.squads,
      cacheKey,
      builtAt: memSnap.builtAt,
      bucketId,
    };
  }

  const cached = await cacheGet<NearRankBucketSnapshot>(cacheKey);
  if (
    cached &&
    cached.value.version === 6 &&
    Array.isArray(cached.value.squads) &&
    cached.value.squads.length >= 40
  ) {
    nearBucketMemoryCache.set(cacheKey, cached.value, 15 * 60_000);
    return {
      squads: cached.value.squads,
      cacheKey,
      builtAt: cached.value.builtAt,
      bucketId,
    };
  }

  // Never block a user's live HTTP request with 392 upstream FPL calls when deferred!
  if (deferColdBuild) return null;

  const locked = await tryAcquireLock(
    CACHE_KEYS.liveNearBucketLock(gameweekId, bucketId),
    30
  );
  if (!locked) return null;

  const centerPage = Math.max(
    1,
    Math.min(maxValidPage, Math.ceil(centerRank / 50))
  );
  let selectedRows: FplClassicLeagueStandingRow[] = [];

  if (!nightlyBatchApplied) {
    const pages = [
      ...new Set(
        [-8, -6, -4, -2, 0, 2, 4, 6, 8].map((d) =>
          Math.max(1, Math.min(maxValidPage, centerPage + d))
        )
      ),
    ];
    const pageResponses = await Promise.all(
      pages.map((p) => readOrFetchClassicLeaguePage(FPL_OVERALL_LEAGUE_ID, p))
    );
    const allRows = pageResponses.flatMap((res) =>
      res.ok ? res.standings.results : []
    );
    selectedRows = sampleEvenly(allRows, 360);
  } else {
    const localRpp = estimateLocalRanksPerPoint(centerRank, strata);
    const adaptivePageRadius = Math.max(
      900,
      Math.round((localRpp * 38) / 50)
    );
    const pageRadius = Math.min(
      Math.round(centerPage * 0.45),
      adaptivePageRadius
    );
    const loPage = Math.max(1, centerPage - pageRadius);
    const hiPage = Math.min(maxValidPage, centerPage + pageRadius);

    const K = 32;
    const span = Math.max(K, hiPage - loPage);
    const GOLDEN_RATIO_CONJ = 0.61803398875;
    const gridPages = [
      ...new Set(
        Array.from({ length: K }, (_, k) => {
          const phase = ((k + 1) * GOLDEN_RATIO_CONJ) % 1;
          const p = Math.round(loPage + ((k + phase) / K) * span);
          return Math.max(1, Math.min(maxValidPage, p));
        })
      ),
    ];

    // Fetch in 2 chunks of 16 so FPL's standings endpoint never throttles bursts
    const pageResponses: Array<
      Awaited<ReturnType<typeof readOrFetchClassicLeaguePage>>
    > = [];
    for (let i = 0; i < gridPages.length; i += 16) {
      const chunk = gridPages.slice(i, i + 16);
      const chunkRes = await Promise.all(
        chunk.map((p) => readOrFetchClassicLeaguePage(FPL_OVERALL_LEAGUE_ID, p))
      );
      pageResponses.push(...chunkRes);
    }

    const matchedRows: FplClassicLeagueStandingRow[] = [];
    const rankHalfWidth = Math.min(
      centerRank * 0.145,
      Math.max(100_000, localRpp * 30)
    );
    const minPre = Math.max(1, centerRank - rankHalfWidth);
    const maxPre = Math.min(totalManagers, centerRank + rankHalfWidth);
    for (const res of pageResponses) {
      if (!res.ok) continue;
      for (const row of res.standings.results) {
        const rPre = row.lastRank > 0 ? row.lastRank : row.rank;
        if (rPre >= minPre && rPre <= maxPre) {
          matchedRows.push(row);
        }
      }
    }
    selectedRows = sampleEvenly(matchedRows, 360);
  }

  if (selectedRows.length < 40) return null;

  const picksMap = await loadBatchManagerGwPicks(
    selectedRows.map((r) => r.entry),
    gameweekId,
    isFinishedGw,
    36,
    { skipPerEntryCache: true }
  );

  const squads: CompactCohortSquad[] = [];
  for (const row of selectedRows) {
    const picks = picksMap.get(row.entry);
    if (!picks || picks.picks.length < 15) continue;

    const hitCost = picks.entryHistory?.eventTransfersCost ?? 0;
    const preGwTotal = inferPreGwTotalFromLeagueRow(
      row,
      hitCost,
      nightlyBatchApplied
    );
    const cap =
      picks.picks.find((p) => p.isCaptain)?.element ?? picks.picks[0]!.element;
    const vice =
      picks.picks.find((p) => p.isViceCaptain)?.element ??
      picks.picks[1]!.element;

    squads.push({
      entry: row.entry,
      stratumIndex: -1,
      preGwTotal,
      preGwRank: row.lastRank > 0 ? row.lastRank : row.rank,
      officialTableTotal: row.total,
      hitCost,
      chip: picks.activeChip,
      captainId: cap,
      viceId: vice,
      elements: picks.picks.map((p) => p.element),
    });
  }

  if (squads.length < 40) return null;

  const snapshot: NearRankBucketSnapshot = {
    version: 6,
    gameweekId,
    bucketId,
    centerRank,
    builtAt: new Date().toISOString(),
    squads,
  };

  nearBucketMemoryCache.set(cacheKey, snapshot, 15 * 60_000);
  await cacheSet(
    cacheKey,
    snapshot,
    isFinishedGw
      ? CACHE_TTL_SECONDS.liveNearBucketFinished
      : CACHE_TTL_SECONDS.liveNearBucketActive
  );

  return { squads, cacheKey, builtAt: snapshot.builtAt, bucketId };
}

type ScoreRankAnchor = {
  rank: number;
  preSubsScore: number;
  postSubsScore: number;
};

/**
 * Monotone log-rank interpolation across Official `League 314` anchors shifted
 * by exact real-time cohort live gains (`preSubs` vs `postSubs`).
 */
function buildMonotoneAnchors(raw: ScoreRankAnchor[]): ScoreRankAnchor[] {
  const sorted = [...raw]
    .filter((a) => a.rank >= 1 && Number.isFinite(a.preSubsScore))
    .sort((a, b) => a.rank - b.rank);

  if (sorted.length === 0) return [];

  // Deduplicate identical ranks
  const deduped: ScoreRankAnchor[] = [];
  for (const item of sorted) {
    const prev = deduped.at(-1);
    if (prev && Math.abs(prev.rank - item.rank) < 10) continue;
    deduped.push({ ...item });
  }

  // Enforce strictly decreasing score as rank increases so every segment has smooth positive slope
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

  // Find bounding bracket [upperRankAnchor (higher score), lowerRankAnchor (lower score)]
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
        t *
          (Math.log(Math.max(1, lo.rank)) - Math.log(Math.max(1, hi.rank)));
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

function computeTemplateRating(
  userEval: EvaluatedSquadLive,
  top10kEoMap: ReadonlyMap<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >
): number {
  if (top10kEoMap.size === 0) return 50;

  // Template ceiling: top 11 EO players + 2x on highest-EO captain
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

  return Math.max(
    0,
    Math.min(99, Math.round((userOverlap / maxOverlap) * 100))
  );
}

function buildSpotlightTriplets(
  userEval: EvaluatedSquadLive,
  nearEoMap: ReadonlyMap<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >,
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
      Math.round((slot.effectiveMultiplier - eoFrac) * slot.rawPoints * 10) /
      10;

    const card: SpotlightImpactCard = {
      player: slot.player,
      rawPoints: slot.rawPoints,
      multipliedPoints: slot.multipliedPoints,
      userMultiplier: slot.effectiveMultiplier,
      eoPercent: Math.round(eoFrac * 1000) / 10,
      netImpactPoints: impact,
      ranksSwung: 0,
    };

    // Only highlight `star` if the player genuinely returned (`>= 4` raw pts)!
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

    // Smart Gameweek Letdown score: blanking Captain > expensive/high-impact blanking starter > worst rank drag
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

export function computeLiveRankIntelligence(params: {
  userPreGwRank: number | null;
  userPreGwTotal: number;
  userEval: EvaluatedSquadLive;
  officialEntryHistory: FplManagerPicks["entryHistory"];
  liveOverallLeagueRank?: number | null;
  officialOverallPoints?: number | null;
  officialOverallRank?: number | null;
  officialEntryFetchedAt?: string | null;
  fixtures?: readonly ProjectedFixture[];
  exactPreGwPageRow: FplClassicLeagueStandingRow | null;
  nearBucketSquads?: CompactCohortSquad[] | null;
  nearBucketCacheKey?: string | null;
  bundleStamp?: string | null;
  lean?: boolean;
  cohort: GwCohortSnapshot | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  overallAverageGross: number | null;
  allFinished?: boolean;
  allBonusConfirmed?: boolean;
  officialGwFinalized?: boolean;
  fallbackTotalManagers?: number;
}): LiveRankIntelligence {
  const {
    userPreGwRank,
    userPreGwTotal,
    userEval,
    officialEntryHistory,
    liveOverallLeagueRank = null,
    officialOverallPoints = null,
    officialOverallRank = null,
    officialEntryFetchedAt = null,
    fixtures = [],
    nearBucketSquads = null,
    nearBucketCacheKey = null,
    bundleStamp = null,
    lean = false,
    cohort,
    livePlayers,
    overallAverageGross,
    allFinished = false,
    allBonusConfirmed = false,
    officialGwFinalized = false,
    fallbackTotalManagers = DEFAULT_TOTAL_MANAGERS,
  } = params;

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

  const bestBenchSwap = computeBestBenchSwap(userEval);

  const emptyChips: TierChipUsage = {
    wildcardPct: 0,
    freehitPct: 0,
    bboostPct: 0,
    tripleCapPct: 0,
  };

  if (!cohort || cohort.squads.length === 0) {
    const emptyMap = new Map<
      number,
      { eoFraction: number; ownershipFraction: number; captainFraction: number }
    >();
    const fallbackEo = computeEoBreakdown(userEval, emptyMap, livePlayers);
    const avgNet = overallAverageGross ?? userEval.netGwPoints;
    const baseRank =
      officialEntryHistory?.overallRank ??
      userPreGwRank ??
      Math.round(fallbackTotalManagers * 0.25);

    const playerEoMap: Record<number, PlayerEoDualStat> = {};
    for (const [pid, rt] of livePlayers.entries()) {
      if (
        rt.player.selectedByPercent >= 1 ||
        (userEval.multiplierByElement[pid] ?? 0) > 0
      ) {
        playerEoMap[pid] = {
          top10kEo: rt.player.selectedByPercent,
          nearEo: rt.player.selectedByPercent,
          nearOwn: rt.player.selectedByPercent,
          nearCap: 0,
          top10kOwn: rt.player.selectedByPercent,
          top10kCap: 0,
          own: rt.player.selectedByPercent,
        };
      }
    }

    return {
      preGwRank: userPreGwRank,
      estimatedLiveRank: baseRank,
      preSubsRank: baseRank,
      postSubsRank: baseRank,
      rankDelta: userPreGwRank !== null ? userPreGwRank - baseRank : null,
      preSubsRankDelta: userPreGwRank !== null ? userPreGwRank - baseRank : null,
      rankDeltaPercent: 0,
      preSubsDeltaPercent: 0,
      gwRank: officialEntryHistory?.rank ?? null,
      preSubsGwRank: officialEntryHistory?.rank ?? null,
      overallRankPercent:
        Math.round((baseRank / fallbackTotalManagers) * 1000) / 10,
      safetyScore: avgNet,
      preSubsSafetyScore: avgNet,
      safetyDelta: userEval.netGwPoints - avgNet,
      templateRating: 55,
      eliteAverageNet: avgNet,
      top10kAverageNet: avgNet,
      preSubsTop10kAverageNet: avgNet,
      nearRankAverageNet: avgNet,
      overallAverageNet: avgNet,
      overallAverageGross,
      displayOverallAverage: overallAverageGross ?? avgNet,
      preSubsDisplayOverallAverage: overallAverageGross ?? avgNet,
      isOverallAverageOfficialFinal: Boolean(
        officialGwFinalized &&
          allFinished &&
          allBonusConfirmed &&
          overallAverageGross !== null &&
          overallAverageGross > 0
      ),
      totalManagers: fallbackTotalManagers,
      cohortSampleSize: 0,
      captainComparison: {
        yourCaptainName: activeCapSlot?.player?.webName ?? null,
        yourCaptainCode: activeCapSlot?.player?.code ?? null,
        yourCaptainPoints: activeCapSlot?.multipliedPoints ?? 0,
        nearRankAvg: 8,
        top10kAvg: 12,
        eliteAvg: 14,
        overallAvg: 8,
        bestSquadAlternative,
      },
      captainLeadersNear: [],
      captainLeadersTop10k: [],
      chipUsageNear: emptyChips,
      chipUsageTop10k: emptyChips,
      starPlayer: null,
      flopPlayer: null,
      killerPlayer: null,
      spotlightsTop10k: { star: null, flop: null, killer: null },
      milestones: [],
      ranksPerPoint: 0,
      bestBenchSwap,
      threatSquadNear: null,
      threatRanksLostNear: {},
      whatIfCurve: [],
      playerEoMap,
      eoNearRank: fallbackEo,
      eoTop10k: fallbackEo,
    };
  }

  const totalManagers = cohort.totalManagers || fallbackTotalManagers;
  const preEval = getPreEvaluatedGlobalCohort(cohort, livePlayers, bundleStamp);
  const {
    evaluatedSquads,
    byStratum,
    stratumSortedPostNetGws,
    stratumSortedPreNetGws,
    baseRawAnchors,
    anyMatchInPlay,
    officialTableHasAutoSubs,
    normalizedTop10k,
    top10kCount,
    eliteCount,
    overallWeightSum,
    chipUsageTop10k,
  } = preEval;

  // Always derive anchors and Safety Score strictly from the cohort's own
  // atomic League-314 strata (`baseRawAnchors`) so live-updating League-314
  // rows fetched at visit time can never double-count GW points.
  const anchors = buildMonotoneAnchors(baseRawAnchors);

  const rawInterpPreSubs = interpolateExactRankFromAnchors(
    userEval.preSubsLiveTotalPoints,
    anchors,
    "preSubs",
    totalManagers
  );
  const rawInterpPostSubs = interpolateExactRankFromAnchors(
    userEval.liveTotalPoints,
    anchors,
    "postSubs",
    totalManagers
  );

  let anyFixtureStartedForAnchor = anyMatchInPlay;
  let anyProvisionalBonusInGw = false;
  for (const rt of livePlayers.values()) {
    if (rt.startedFixtures > 0 || rt.finishedFixtures > 0) {
      anyFixtureStartedForAnchor = true;
    }
    if (rt.provisionalBonus > 0) anyProvisionalBonusInGw = true;
    if (anyFixtureStartedForAnchor && anyProvisionalBonusInGw) break;
  }

  const preKickoffOfficialRank =
    !anyFixtureStartedForAnchor &&
    userEval.grossGwPoints === 0 &&
    liveOverallLeagueRank &&
    liveOverallLeagueRank > 0
      ? liveOverallLeagueRank
      : null;

  const historyOfficialRank =
    officialEntryHistory?.overallRank && officialEntryHistory.overallRank > 0
      ? officialEntryHistory.overallRank
      : null;

  const canAnchorOfficial = Boolean(
    userEval.provisionalBonusTotal === 0 && !anyMatchInPlay
  );

  const latestFinishedFixtureReadyMs = fixtures.reduce((maxMs, fix) => {
    if (!fix.finished || !fix.kickoff_time) return maxMs;
    const ko = Date.parse(fix.kickoff_time);
    if (Number.isNaN(ko)) return maxMs;
    return Math.max(maxMs, ko + 150 * 60_000);
  }, 0);

  const effectiveOfficialHasAutoSubs = Boolean(
    officialTableHasAutoSubs || officialGwFinalized
  );

  let officialCalibrationMode: "postSubs" | "preSubs" | "none" = "none";
  let resolvedAnchorOfficialRank: number | null = null;
  let rankCalibRatio = 1;

  if (preKickoffOfficialRank !== null) {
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
    anyFixtureStartedForAnchor &&
    !anyProvisionalBonusInGw &&
    effectiveOfficialHasAutoSubs &&
    officialOverallRank &&
    officialOverallRank > 0 &&
    officialOverallPoints === userEval.liveTotalPoints &&
    latestFinishedFixtureReadyMs > 0
  ) {
    const entryFetchedMs = officialEntryFetchedAt
      ? Date.parse(officialEntryFetchedAt)
      : NaN;
    if (
      officialGwFinalized ||
      (Number.isFinite(entryFetchedMs) &&
        entryFetchedMs >= latestFinishedFixtureReadyMs)
    ) {
      const candidateRatio =
        officialOverallRank / Math.max(1, rawInterpPostSubs);
      if (candidateRatio >= 0.92 && candidateRatio <= 1.08) {
        officialCalibrationMode = "postSubs";
        resolvedAnchorOfficialRank = officialOverallRank;
        rankCalibRatio = candidateRatio;
      }
    }
  } else if (
    canAnchorOfficial &&
    anyFixtureStartedForAnchor &&
    !anyProvisionalBonusInGw &&
    !effectiveOfficialHasAutoSubs &&
    officialOverallRank &&
    officialOverallRank > 0 &&
    officialOverallPoints === userEval.preSubsLiveTotalPoints &&
    latestFinishedFixtureReadyMs > 0
  ) {
    const entryFetchedMs = officialEntryFetchedAt
      ? Date.parse(officialEntryFetchedAt)
      : NaN;
    if (
      Number.isFinite(entryFetchedMs) &&
      entryFetchedMs >= latestFinishedFixtureReadyMs
    ) {
      const candidateRatio =
        officialOverallRank / Math.max(1, rawInterpPreSubs);
      if (candidateRatio >= 0.92 && candidateRatio <= 1.08) {
        officialCalibrationMode = "preSubs";
        resolvedAnchorOfficialRank = officialOverallRank;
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
    const raw = interpolateExactRankFromAnchors(
      score,
      anchors,
      mode,
      totalManagers
    );
    return Math.max(1, Math.min(totalManagers, raw * rankCalibRatio));
  };

  const calibratedRank = (
    score: number,
    mode: "preSubs" | "postSubs"
  ): number => Math.round(calibratedExactRank(score, mode));

  const preSubsRank = calibratedRank(
    userEval.preSubsLiveTotalPoints,
    "preSubs"
  );
  const postSubsRank = calibratedRank(userEval.liveTotalPoints, "postSubs");

  const calibratedScoreAtRank = (
    targetRank: number,
    mode: "preSubs" | "postSubs"
  ): number =>
    interpolateScoreAtRank(
      Math.max(1, targetRank / Math.max(0.25, rankCalibRatio)),
      anchors,
      mode
    );

  // Safety Score derived directly from the monotone `anchors` curve so it stays
  // 100% locked to Live Overall Rank with zero time-skew double-counting.
  const refRankForSafety = userPreGwRank ?? postSubsRank;
  const preSubsRequiredTotal = calibratedScoreAtRank(
    refRankForSafety,
    "preSubs"
  );
  const postSubsRequiredTotal = calibratedScoreAtRank(
    refRankForSafety,
    "postSubs"
  );

  // Safety Score = minimum integer GW points needed to avoid a Red Arrow
  // (using ceiling with tiny tie tolerance so Red Arrow never says "Right on Safety").
  const preSubsSafetyScore =
    Math.ceil(preSubsRequiredTotal - userPreGwTotal - 0.02) || 0;
  const safetyScore =
    Math.ceil(postSubsRequiredTotal - userPreGwTotal - 0.02) || 0;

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

  let anyFixtureStarted = anyMatchInPlay;
  if (!anyFixtureStarted) {
    for (const rt of livePlayers.values()) {
      if (rt.startedFixtures > 0 || rt.finishedFixtures > 0) {
        anyFixtureStarted = true;
        break;
      }
    }
  }

  // Estimate Post-Subs & Pre-Subs GW Rank once at least one match has kicked off
  // (before kickoff, keep `null` -> "–" like FPL; never trust stale entryHistory.rank!).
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
    let gwStrictAbove = 0;
    for (const st of cohort.strata) {
      const sortedNets = stratumSortedPostNetGws.get(st.index);
      if (!sortedNets || sortedNets.length === 0) continue;
      const aboveCount = countStrictlyAboveSorted(
        sortedNets,
        userEval.netGwPoints
      );
      gwStrictAbove += st.weight * (aboveCount / sortedNets.length);
    }
    gwRank = Math.max(1, Math.min(totalManagers, 1 + Math.round(gwStrictAbove)));
  }

  let preSubsGwRank: number | null = canTrustOfficialPreGwRank
    ? (officialEntryHistory?.rank ?? null)
    : null;
  if (anyFixtureStarted && preSubsGwRank === null) {
    let preGwStrictAbove = 0;
    for (const st of cohort.strata) {
      const sortedNets = stratumSortedPreNetGws.get(st.index);
      if (!sortedNets || sortedNets.length === 0) continue;
      const aboveCount = countStrictlyAboveSorted(
        sortedNets,
        userEval.preSubsNetGwPoints
      );
      preGwStrictAbove += st.weight * (aboveCount / sortedNets.length);
    }
    preSubsGwRank = Math.max(
      1,
      Math.min(totalManagers, 1 + Math.round(preGwStrictAbove))
    );
  }

  // Zero-Survivorship-Bias Near-Rank Aggregation (Top 10k / Elite / Overall pre-computed ONCE per live bundle!)
  const targetRankForNear = userPreGwRank ?? postSubsRank;
  const nearMap = new Map<
    number,
    { multSum: number; ownSum: number; capSum: number }
  >();
  let nearWeightTotal = 0;
  let nearNetWeightedSum = 0;
  let nearCapWeightedSum = 0;
  const nearChipWeights = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };

  const hasDedicatedNearBucket = Boolean(
    nearBucketSquads && nearBucketSquads.length >= 40
  );
  const localNearRpp = estimateLocalRanksPerPoint(
    targetRankForNear,
    cohort.strata
  );

  if (!hasDedicatedNearBucket) {
    const fallbackNearMaxDist =
      targetRankForNear >= 9_500_000
        ? Math.max(250_000, localNearRpp * 45)
        : Math.max(250, targetRankForNear) *
          (targetRankForNear < 15_000 ? 0.45 : 0.30);
    const fallbackNearSigma = Math.max(100, fallbackNearMaxDist * 0.5);
    const stratumByIdx = new Map(cohort.strata.map((s) => [s.index, s]));

    for (const item of evaluatedSquads) {
      const preRank = Math.max(1, item.sq.preGwRank);
      const absDist = Math.abs(preRank - targetRankForNear);
      if (absDist > fallbackNearMaxDist) continue;
      const stMeta = stratumByIdx.get(item.sq.stratumIndex);
      const stItemsLen = Math.max(
        1,
        byStratum.get(item.sq.stratumIndex)?.length ?? 1
      );
      const htWeight = stMeta ? stMeta.weight / stItemsLen : 1;
      const kernelVal = Math.exp(-0.5 * (absDist / fallbackNearSigma) ** 2);
      const nearW = htWeight * kernelVal;
      nearWeightTotal += nearW;
      nearNetWeightedSum += item.ev.postSubsNetGw * nearW;
      nearCapWeightedSum += item.ev.captainContribution * nearW;
      if (!lean && item.sq.chip && item.sq.chip in nearChipWeights) {
        nearChipWeights[item.sq.chip] += nearW;
      }
      for (const [elId, mult] of item.ev.activeMultipliers) {
        const cur = nearMap.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
        cur.multSum += mult * nearW;
        cur.ownSum += nearW;
        if (mult >= 2) cur.capSum += nearW;
        nearMap.set(elId, cur);
      }
    }
  } else if (nearBucketSquads) {
    const linearSigma = Math.min(
      Math.max(250, targetRankForNear * 0.15),
      Math.max(80_000, localNearRpp * 24)
    );
    const evaluatedNear = getPreEvaluatedNearBucket(
      nearBucketSquads,
      livePlayers,
      nearBucketCacheKey && bundleStamp
        ? `${nearBucketCacheKey}:${bundleStamp}`
        : null
    );
    for (const { sq, ev } of evaluatedNear) {
      const preRank = Math.max(1, sq.preGwRank);
      const dist = (preRank - targetRankForNear) / linearSigma;
      const nearW = Math.max(0.15, Math.exp(-0.5 * dist * dist));
      nearWeightTotal += nearW;
      nearNetWeightedSum += ev.postSubsNetGw * nearW;
      nearCapWeightedSum += ev.captainContribution * nearW;
      if (!lean && sq.chip && sq.chip in nearChipWeights) {
        nearChipWeights[sq.chip] += nearW;
      }
      for (const [elId, mult] of ev.activeMultipliers) {
        const cur = nearMap.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
        cur.multSum += mult * nearW;
        cur.ownSum += nearW;
        if (mult >= 2) cur.capSum += nearW;
        nearMap.set(elId, cur);
      }
    }
  }

  const normalizedNear = new Map<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >();
  if (nearWeightTotal > 0) {
    for (const [elId, agg] of nearMap.entries()) {
      normalizedNear.set(elId, {
        eoFraction: agg.multSum / nearWeightTotal,
        ownershipFraction: agg.ownSum / nearWeightTotal,
        captainFraction: agg.capSum / nearWeightTotal,
      });
    }
  }

  const playerEoMap: Record<number, PlayerEoDualStat> = {};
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
      playerEoMap[pid] = {
        top10kEo: Math.round(t10 * 1000) / 10,
        nearEo: Math.round(nr * 1000) / 10,
        nearOwn: Math.round((nrStat?.ownershipFraction ?? rt.player.selectedByPercent / 100) * 1000) / 10,
        nearCap: Math.round((nrStat?.captainFraction ?? 0) * 1000) / 10,
        top10kOwn: Math.round((t10Stat?.ownershipFraction ?? 0) * 1000) / 10,
        top10kCap: Math.round((t10Stat?.captainFraction ?? 0) * 1000) / 10,
        own: rt.player.selectedByPercent,
      };
    }
  }

  const extractTopCaptains = (
    tierMap: ReadonlyMap<
      number,
      { eoFraction: number; ownershipFraction: number; captainFraction: number }
    >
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

  const captainLeadersNear = lean ? [] : extractTopCaptains(normalizedNear);
  const captainLeadersTop10k = lean ? [] : extractTopCaptains(normalizedTop10k);

  const chipUsageNear: TierChipUsage =
    !lean && nearWeightTotal > 0
      ? {
          wildcardPct:
            Math.round((nearChipWeights.wildcard / nearWeightTotal) * 1000) /
            10,
          freehitPct:
            Math.round((nearChipWeights.freehit / nearWeightTotal) * 1000) / 10,
          bboostPct:
            Math.round((nearChipWeights.bboost / nearWeightTotal) * 1000) / 10,
          tripleCapPct:
            Math.round((nearChipWeights["3xc"] / nearWeightTotal) * 1000) / 10,
        }
      : emptyChips;

  const top10kAverageNet =
    top10kCount > 0 ? preEval.top10kAverageNet : safetyScore;
  const preSubsTop10kAverageNet =
    top10kCount > 0 ? preEval.preSubsTop10kAverageNet : preSubsSafetyScore;
  const eliteAverageNet =
    eliteCount > 0 ? preEval.eliteAverageNet : top10kAverageNet;
  const nearRankAverageNet =
    nearWeightTotal > 0
      ? Math.round((nearNetWeightedSum / nearWeightTotal) * 10) / 10
      : safetyScore;
  const calibratedOverall =
    overallWeightSum > 0
      ? calibrateLiveOverallAverages({
          rawNet: preEval.overallAverageNet,
          rawPreGross: preEval.preSubsOverallAvgGross,
          rawPostGross: preEval.postSubsOverallAvgGross,
          cohortBatchAvgGross: preEval.cohortBatchAvgGross,
          nightlyBatchApplied: cohort.nightlyBatchApplied,
          officialTableHasAutoSubs,
          officialAverageGross: overallAverageGross,
        })
      : null;
  const overallAverageNet =
    calibratedOverall !== null
      ? calibratedOverall.overallAverageNet
      : overallAverageGross ?? safetyScore;
  const {
    displayOverallAverage,
    preSubsDisplayOverallAverage,
    isOverallAverageOfficialFinal,
  } = resolveLiveOverallAverageDisplay({
    anyFixtureStarted,
    allFinished,
    allBonusConfirmed,
    anyMatchInPlay,
    anyProvisionalBonusInGw,
    officialGwFinalized,
    officialTableHasAutoSubs,
    officialAverageGross: overallAverageGross,
    preSubsOverallAvgGross: calibratedOverall?.preSubsOverallAvgGross ?? null,
    postSubsOverallAvgGross: calibratedOverall?.postSubsOverallAvgGross ?? null,
    overallAverageNet,
  });

  const templateRating = computeTemplateRating(userEval, normalizedTop10k);
  const spotlights = buildSpotlightTriplets(userEval, normalizedNear, livePlayers);
  const spotlightsTop10k = buildSpotlightTriplets(
    userEval,
    normalizedTop10k,
    livePlayers
  );

  // Rank Milestones (14 rungs from World Top 1 down to Top 5M)
  const milestones: RankMilestoneItem[] = MILESTONE_SPECS.filter(
    (m) => m.targetRank < totalManagers
  ).map((m) => {
    const req = Math.ceil(calibratedScoreAtRank(m.targetRank, "postSubs"));
    return {
      key: m.key,
      targetRank: m.targetRank,
      requiredScore: req,
      pointsAway: Math.max(0, req - userEval.liveTotalPoints),
      signedDiffFromViewer: userEval.liveTotalPoints - req,
    };
  });

  // Compact Calibrated What-If Curve around user's live total (`-35 .. +65` pts)
  // Guaranteed `postSubsRank === rank.postSubsRank` at `delta === 0` (zero calibration drift!)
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

  // Exact calibrated local rank sensitivity (places swung per 1 net point around viewer's live total)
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

  const hydrateTriplet = (t: {
    star: SpotlightImpactCard | null;
    flop: SpotlightImpactCard | null;
    killer: SpotlightImpactCard | null;
  }) => {
    if (t.star) t.star.ranksSwung = exactCardSwing(t.star);
    if (t.flop) t.flop.ranksSwung = exactCardSwing(t.flop);
    if (t.killer) t.killer.ranksSwung = exactCardSwing(t.killer);
  };
  hydrateTriplet(spotlights);
  hydrateTriplet(spotlightsTop10k);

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
    playerEoMap,
    userEval,
    ranksPerPoint,
    whatIfCurve,
    postSubsRank,
  });

  const overallRankPercent =
    Math.max(0.1, Math.round((postSubsRank / totalManagers) * 1000) / 10);

  return {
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
    overallRankPercent,
    safetyScore,
    preSubsSafetyScore,
    safetyDelta: userEval.netGwPoints - safetyScore,
    templateRating,
    eliteAverageNet,
    top10kAverageNet,
    preSubsTop10kAverageNet,
    nearRankAverageNet,
    overallAverageNet,
    overallAverageGross,
    displayOverallAverage,
    preSubsDisplayOverallAverage,
    isOverallAverageOfficialFinal,
    totalManagers,
    cohortSampleSize: cohort.squads.length,
    captainComparison: {
      yourCaptainName: activeCapSlot?.player?.webName ?? null,
      yourCaptainCode: activeCapSlot?.player?.code ?? null,
      yourCaptainPoints: activeCapSlot?.multipliedPoints ?? 0,
      nearRankAvg:
        nearWeightTotal > 0
          ? Math.round((nearCapWeightedSum / nearWeightTotal) * 10) / 10
          : 8,
      top10kAvg: preEval.top10kCapAvg,
      eliteAvg: preEval.eliteCapAvg,
      overallAvg: preEval.overallCapAvg,
      bestSquadAlternative,
    },
    captainLeadersNear,
    captainLeadersTop10k,
    chipUsageNear,
    chipUsageTop10k: lean ? emptyChips : chipUsageTop10k,
    starPlayer: spotlights.star,
    flopPlayer: spotlights.flop,
    killerPlayer: spotlights.killer,
    spotlightsTop10k,
    milestones,
    ranksPerPoint,
    bestBenchSwap,
    threatSquadNear: threatPitch.squad,
    threatRanksLostNear: threatPitch.ranksLostByElement,
    whatIfCurve,
    playerEoMap,
    eoNearRank,
    eoTop10k,
  };
}

function sortClassicLeaguesForUi(
  leagues: readonly FplManagerClassicLeague[]
): FplManagerClassicLeague[] {
  return [...leagues]
    .filter((l) => l.name.trim().length > 0)
    .sort((a, b) => {
      const aPrivate = a.leagueType === "x" ? 0 : 1;
      const bPrivate = b.leagueType === "x" ? 0 : 1;
      if (aPrivate !== bPrivate) return aPrivate - bPrivate;
      const aSize = a.rankCount ?? Number.MAX_SAFE_INTEGER;
      const bSize = b.rankCount ?? Number.MAX_SAFE_INTEGER;
      return aSize - bSize || a.id - b.id;
    });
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

const ALL_SEASON_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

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

  const availableChips = ALL_SEASON_CHIPS.filter((c) => !usedInHalfSet.has(c));
  return {
    currentHalf,
    availableChips,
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
    return {
      mode: "chip",
      moves: [],
      hitCost: 0,
      grossDiff: 0,
      netDiff: 0,
    };
  }

  const gwTransfers = (transfers ?? []).filter((t) => t.event === gameweekId);
  if (gwTransfers.length === 0) {
    return {
      mode: "rolled",
      moves: [],
      hitCost: 0,
      grossDiff: 0,
      netDiff: 0,
    };
  }

  // Collapse chain transfers (`A -> B` and `B -> C` => `A -> C`) cleanly
  const netOutIds: number[] = [];
  const netInIds: number[] = [];

  for (const tr of gwTransfers) {
    const outIdxInIns = netInIds.indexOf(tr.elementOut);
    if (outIdxInIns !== -1) {
      netInIds.splice(outIdxInIns, 1);
    } else {
      netOutIds.push(tr.elementOut);
    }

    const inIdxInOuts = netOutIds.indexOf(tr.elementIn);
    if (inIdxInOuts !== -1) {
      netOutIds.splice(inIdxInOuts, 1);
    } else {
      netInIds.push(tr.elementIn);
    }
  }

  if (netInIds.length === 0 || netOutIds.length === 0) {
    return {
      mode: "rolled",
      moves: [],
      hitCost: 0,
      grossDiff: 0,
      netDiff: 0,
    };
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
    // Match outgoing player with same position first
    let matchIdx = remainingOuts.findIndex(
      (oid) => livePlayers.get(oid)?.player.positionId === inRt.player.positionId
    );
    if (matchIdx === -1) matchIdx = 0;
    const outId = remainingOuts.splice(matchIdx, 1)[0];
    if (outId === undefined) continue;
    const outRt = livePlayers.get(outId);
    if (!outRt) continue;

    const inPoints = inRt.livePoints;
    const outPoints = outRt.livePoints;
    moves.push({
      playerIn: inRt.player,
      inPoints,
      inCostTenths: inCostById.get(inId) ?? inRt.player.nowCost,
      playerOut: outRt.player,
      outPoints,
      outCostTenths: outCostById.get(outId) ?? outRt.player.nowCost,
      pointsDiff: inPoints - outPoints,
    });
  }

  if (moves.length === 0) {
    return {
      mode: "rolled",
      moves: [],
      hitCost: 0,
      grossDiff: 0,
      netDiff: 0,
    };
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

type CachedPopularPairs = {
  sampleSize: number;
  pairs: Array<{ outId: number; inId: number; pct: number }>;
};

type R2PopularTransfersPayload = {
  gameweekId: number;
  sampleSize: number;
  computedAt: string;
  pairs: Array<[number, number, number]>;
};

async function readCachedPopularPairs(
  gameweekId: number
): Promise<CachedPopularPairs | null> {
  if (gameweekId <= 1) return null;
  const memKey = String(gameweekId);
  const mem = popularPairsMemoryCache.get(memKey);
  if (mem && mem.pairs.length > 0) return mem;

  const hit = await cacheGet<CachedPopularPairs>(
    CACHE_KEYS.popularTransfers(gameweekId)
  );
  if (hit && Array.isArray(hit.value.pairs) && hit.value.pairs.length > 0) {
    popularPairsMemoryCache.set(memKey, hit.value, 15 * 60_000);
    return hit.value;
  }

  if (isR2Configured()) {
    const r2Hit = await getR2Json<R2PopularTransfersPayload>(
      R2_KEYS.popularTransfers(gameweekId)
    );
    if (
      r2Hit &&
      r2Hit.gameweekId === gameweekId &&
      Array.isArray(r2Hit.pairs) &&
      r2Hit.pairs.length > 0
    ) {
      const normalized: CachedPopularPairs = {
        sampleSize: r2Hit.sampleSize,
        pairs: r2Hit.pairs
          .filter(
            (p) =>
              Array.isArray(p) &&
              p.length === 3 &&
              p[0] > 0 &&
              p[1] > 0 &&
              p[2] > 0
          )
          .map(([outId, inId, pct]) => ({ outId, inId, pct })),
      };
      if (normalized.pairs.length > 0) {
        popularPairsMemoryCache.set(memKey, normalized, 15 * 60_000);
        void cacheSet(
          CACHE_KEYS.popularTransfers(gameweekId),
          normalized,
          CACHE_TTL_SECONDS.popularTransfers
        );
        return normalized;
      }
    }
  }

  return null;
}

async function overlayPopularPairsOnTick(
  gameweekId: number,
  tick: LiveTickSnapshotV1
): Promise<{ tick: LiveTickSnapshotV1; needsWarm: boolean }> {
  if (gameweekId <= 1 || tick.popularPairs.length > 0) {
    return { tick, needsWarm: false };
  }
  const cached = await readCachedPopularPairs(gameweekId);
  if (cached && cached.pairs.length > 0) {
    return {
      tick: {
        ...tick,
        popularPairs: cached.pairs.map((p) => [p.outId, p.inId, p.pct]),
      },
      needsWarm: false,
    };
  }
  return { tick, needsWarm: true };
}

async function buildAndCachePopularPairs(
  gameweekId: number,
  cohort: GwCohortSnapshot | null,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>
): Promise<CachedPopularPairs | null> {
  if (gameweekId <= 1) return null;
  const gotLock = await tryAcquireLock(
    CACHE_KEYS.popularTransfersLock(gameweekId),
    25
  );
  if (!gotLock) return null;

  let sampledEntryIds: number[] = [];
  let skipChipCheck = false;

  if (cohort && cohort.squads.length > 0) {
    const topRanked = [...cohort.squads]
      .filter((s) => s.chip !== "wildcard" && s.chip !== "freehit")
      .sort((a, b) => a.preGwRank - b.preGwRank)
      .slice(0, 120);
    sampledEntryIds = sampleEvenly(topRanked, 48).map((s) => s.entry);
    skipChipCheck = true;
  } else {
    // Independent Top-10K fallback when standalone Hetzner engine owns the cohort
    const samplePages = [1, 20, 50, 100, 150, 195];
    const pageResults = await Promise.all(
      samplePages.map((page) => fetchClassicLeagueStandings(314, page))
    );
    const seen = new Set<number>();
    for (const res of pageResults) {
      if (!res.ok || res.standings.results.length === 0) continue;
      for (const row of sampleEvenly(res.standings.results, 8)) {
        if (seen.has(row.entry)) continue;
        seen.add(row.entry);
        sampledEntryIds.push(row.entry);
      }
    }
  }

  if (sampledEntryIds.length < 10) return null;

  const pairCounts = new Map<string, number>();
  let sampledManagers = 0;

  const batchSize = 12;
  for (let i = 0; i < sampledEntryIds.length; i += batchSize) {
    const chunk = sampledEntryIds.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (entryId) => ({
        entryId,
        list: await loadManagerTransfers(entryId),
      }))
    );
    for (const { entryId, list } of results) {
      if (!list) continue;
      const gwMoves = list.filter((t) => t.event === gameweekId);

      // Guard against Wildcard/Free-Hit floods when sampled directly from League 314
      if (!skipChipCheck && gwMoves.length >= 4) {
        const picksRes = await fetchManagerPicks(entryId, gameweekId);
        if (
          picksRes.ok &&
          (picksRes.picks.activeChip === "wildcard" ||
            picksRes.picks.activeChip === "freehit")
        ) {
          continue;
        }
        if (!picksRes.ok && gwMoves.length >= 7) {
          continue;
        }
      }

      sampledManagers += 1;
      if (gwMoves.length === 0) continue;

      const netOut: number[] = [];
      const netIn: number[] = [];
      for (const tr of gwMoves) {
        const outIdx = netIn.indexOf(tr.elementOut);
        if (outIdx !== -1) netIn.splice(outIdx, 1);
        else netOut.push(tr.elementOut);

        const inIdx = netOut.indexOf(tr.elementIn);
        if (inIdx !== -1) netOut.splice(inIdx, 1);
        else netIn.push(tr.elementIn);
      }
      const remOuts = [...netOut];
      const seenPairs = new Set<string>();
      for (const inId of netIn) {
        const inPos = livePlayers.get(inId)?.player.positionId;
        let idx = remOuts.findIndex(
          (oid) => livePlayers.get(oid)?.player.positionId === inPos
        );
        if (idx === -1) idx = 0;
        const outId = remOuts.splice(idx, 1)[0];
        if (outId === undefined || outId === inId) continue;
        const key = `${outId}:${inId}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }

  if (sampledManagers < 10) return null;

  const pairs = [...pairCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([k, count]) => {
      const [o, n] = k.split(":").map(Number);
      return {
        outId: o ?? 0,
        inId: n ?? 0,
        pct: Math.round((count / sampledManagers) * 1000) / 10,
      };
    })
    .filter((p) => p.outId > 0 && p.inId > 0 && p.pct > 0);

  if (pairs.length === 0) return null;

  const cachedPayload: CachedPopularPairs = { sampleSize: sampledManagers, pairs };
  popularPairsMemoryCache.set(String(gameweekId), cachedPayload, 15 * 60_000);
  await cacheSet(
    CACHE_KEYS.popularTransfers(gameweekId),
    cachedPayload,
    CACHE_TTL_SECONDS.popularTransfers
  );
  if (isR2Configured()) {
    const r2Payload: R2PopularTransfersPayload = {
      gameweekId,
      sampleSize: sampledManagers,
      computedAt: new Date().toISOString(),
      pairs: pairs.map((p) => [p.outId, p.inId, p.pct]),
    };
    void putR2Json(R2_KEYS.popularTransfers(gameweekId), r2Payload, {
      cacheControl:
        "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      gzip: true,
    });
  }
  return cachedPayload;
}

export async function triggerBackgroundPopularTransfersWarm(
  gameweekId: number
): Promise<void> {
  if (gameweekId <= 1) return;
  const existing = await readCachedPopularPairs(gameweekId);
  if (existing) return;
  const [cohortState, { bundle }, players] = await Promise.all([
    getOrLoadGwCohort(gameweekId),
    getSmartLiveBundle(gameweekId),
    loadAllLivePlayersMeta(),
  ]);
  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    bundle.data ?? null,
    bundle.meta.updatedAt,
    players
  );
  await buildAndCachePopularPairs(
    gameweekId,
    cohortState.cohort ?? null,
    livePlayers
  );
}

function hydratePopularTransfers(
  cachedPayload: CachedPopularPairs | null,
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  userReceipt: GwTransfersReceipt
): PopularGwTransferItem[] {
  if (!cachedPayload) return [];

  const userMoveKeys = new Set(
    userReceipt.moves.map((m) => `${m.playerOut.id}:${m.playerIn.id}`)
  );

  const hydrated: PopularGwTransferItem[] = [];
  for (const pair of cachedPayload.pairs) {
    const outRt = livePlayers.get(pair.outId);
    const inRt = livePlayers.get(pair.inId);
    if (!outRt || !inRt) continue;
    hydrated.push({
      playerOut: outRt.player,
      outPoints: outRt.livePoints,
      playerIn: inRt.player,
      inPoints: inRt.livePoints,
      pointsDiff: inRt.livePoints - outRt.livePoints,
      percent: pair.pct,
      isYourMove: userMoveKeys.has(`${pair.outId}:${pair.inId}`),
    });
  }
  return hydrated;
}

function buildWhatIfLiveStatsMap(
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>,
  extraIncludeIds?: ReadonlySet<number>
): Record<number, WhatIfPlayerLiveStats> {
  const whatIfLiveStats: Record<number, WhatIfPlayerLiveStats> = {};
  for (const [pid, rt] of livePlayers.entries()) {
    if (
      rt.minutes > 0 ||
      rt.startedFixtures > 0 ||
      rt.fixtureCount > 1 ||
      extraIncludeIds?.has(pid)
    ) {
      whatIfLiveStats[pid] = {
        pts: rt.livePoints,
        mins: rt.minutes,
        g: rt.goals,
        a: rt.assists,
        cs: rt.cleanSheetsCount,
        gc: rt.goalsConceded,
        sv: rt.saves,
        def: rt.defconEarnedCount,
        bon: rt.confirmedBonus + rt.provisionalBonus,
        yc: rt.yellowCards,
        rc: rt.redCards,
        og: rt.ownGoals,
        ps: rt.penaltiesSaved,
        pm: rt.penaltiesMissed,
        fc: Math.max(1, rt.fixtureCount),
        fin: rt.allFixturesFinished,
        started: rt.startedFixtures > 0,
      };
    }
  }
  return whatIfLiveStats;
}

function slimPlayerEoMapForClient(
  full: Record<number, PlayerEoDualStat>
): Record<number, PlayerEoDualStat> {
  const out: Record<number, PlayerEoDualStat> = {};
  for (const [k, v] of Object.entries(full)) {
    out[Number(k)] = {
      nearEo: v.nearEo,
      top10kEo: v.top10kEo,
    };
  }
  return out;
}

function resolvePreGwRankFallback(params: {
  gameweekId: number;
  prevHistoryRank: number | null;
  picks: FplManagerPicks;
  preGwTotalPoints: number;
  overallLeague: FplManagerClassicLeague | undefined;
}): number | null {
  const { gameweekId, prevHistoryRank, picks, preGwTotalPoints, overallLeague } =
    params;
  if (prevHistoryRank !== null && prevHistoryRank > 0) return prevHistoryRank;
  if (gameweekId <= 1) return null;

  const eh = picks.entryHistory;
  if (
    eh?.overallRank &&
    eh.overallRank > 0 &&
    eh.points === 0 &&
    eh.totalPoints === preGwTotalPoints
  ) {
    return eh.overallRank;
  }

  if (
    overallLeague?.entryLastRank &&
    overallLeague.entryLastRank > 0 &&
    overallLeague.entryRank &&
    overallLeague.entryRank !== overallLeague.entryLastRank
  ) {
    return overallLeague.entryLastRank;
  }

  return null;
}

async function loadManagerBundleWithL1(params: {
  managerId: number;
  gameweekId: number;
  isFinishedGw: boolean;
  forceFresh: boolean;
}) {
  const key = `${params.managerId}:${params.gameweekId}`;
  if (!params.forceFresh) {
    const mem = managerBatchMemoryCache.get(key);
    if (mem) return mem;
  }

  const loaded = await loadManagerLiveBundleBatch({
    managerId: params.managerId,
    gameweekId: params.gameweekId,
    isFinishedGw: params.isFinishedGw,
    forceRefresh: params.forceFresh,
  });

  // One immediate retry if FPL `/entry/{id}/history/` failed transiently so we
  // never lose `preGwRank` or poison caches with `history: null`.
  if (loaded.entry && loaded.picks && loaded.history === null) {
    loaded.history = await loadManagerHistory(
      params.managerId,
      true,
      params.gameweekId
    );
  }

  if (loaded.entry && loaded.picks && loaded.history !== null) {
    managerBatchMemoryCache.set(
      key,
      loaded,
      params.isFinishedGw ? 300_000 : 120_000
    );
  }
  return loaded;
}

/**
 * Ultra-fast poll guard for `/api/live/manager?lite=1&since=<iso>`:
 * checks whether the underlying live matchday bundle timestamp has changed
 * without running cohort evaluation, DB queries, or full payload serialization.
 */
export async function checkLiveBundleUnchanged(
  requestedGw: number | null,
  sinceIso: string
): Promise<{
  unchanged: boolean;
  gameweekId: number | null;
  needsLiveRefresh: boolean;
  meta: FreshMeta | null;
}> {
  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  const gameweekId =
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    activeGwId !== null &&
    requestedGw <= activeGwId
      ? requestedGw
      : activeGwId;
  if (!gameweekId) {
    return {
      unchanged: false,
      gameweekId: null,
      needsLiveRefresh: false,
      meta: null,
    };
  }

  const { bundle, needsBackgroundRefresh } = await getSmartLiveBundle(
    gameweekId
  );
  const updatedAt = bundle.meta.updatedAt;
  const unchanged = Boolean(updatedAt && updatedAt === sinceIso);
  return {
    unchanged,
    gameweekId,
    needsLiveRefresh: needsBackgroundRefresh,
    meta: bundle.meta,
  };
}

/**
 * Globally shareable Tab 4 (`What-If?`) player & live-event catalog.
 * Identical for every manager in the world for a given Gameweek, so it is
 * cached at both CDN/HTTP and L1 memory layers and loaded lazily on Tab 4.
 */
export async function loadLiveWhatIfCatalog(requestedGw?: number | null): Promise<{
  ok: true;
  gameweekId: number;
  allPlayers: LivePlayerMeta[];
  whatIfLiveStats: Record<number, WhatIfPlayerLiveStats>;
  allMatchesFinished: boolean;
  allBonusConfirmed: boolean;
  needsLiveRefresh: boolean;
  meta: FreshMeta;
} | { ok: false; reason: "unavailable" }> {
  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  const gameweekId =
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    activeGwId !== null &&
    requestedGw <= activeGwId
      ? requestedGw
      : activeGwId;

  if (!gameweekId) return { ok: false, reason: "unavailable" };

  const [{ bundle, needsBackgroundRefresh }, players] = await Promise.all([
    getSmartLiveBundle(gameweekId),
    loadAllLivePlayersMeta(),
  ]);

  const liveBundle: LiveGwBundle | null = bundle.data ?? null;
  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    liveBundle,
    bundle.meta.updatedAt,
    players
  );
  const whatIfLiveStats = buildWhatIfLiveStatsMap(livePlayers);

  return {
    ok: true,
    gameweekId,
    allPlayers: players,
    whatIfLiveStats,
    allMatchesFinished: Boolean(liveBundle?.allFinished),
    allBonusConfirmed: Boolean(liveBundle?.allBonusConfirmed),
    needsLiveRefresh: needsBackgroundRefresh,
    meta: bundle.meta,
  };
}

export async function loadLiveManagerDashboard(
  managerId: number,
  requestedGw?: number | null,
  options: {
    forceFresh?: boolean;
    lean?: boolean;
    deferColdSecondaryBuilds?: boolean;
  } = {}
): Promise<
  | {
      ok: true;
      data: LiveManagerDashboardData;
      needsLiveRefresh: boolean;
      needsFullCohortBuild: boolean;
      needsNightlyCohortRebuild: boolean;
      needsPopularTransfersWarm: boolean;
      pendingNearBucketWarm: NearBucketWarmParams | null;
    }
  | {
      ok: false;
      reason: "invalid_id" | "not_found" | "unavailable";
    }
  | {
      ok: false;
      reason: "gameweek_updating";
      gameweekId: number;
    }
> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const lean = Boolean(options.lean);
  const deferColdSecondaryBuilds = Boolean(options.deferColdSecondaryBuilds);
  const forceFresh = Boolean(options.forceFresh);

  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  const gameweekId =
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    activeGwId !== null &&
    requestedGw <= activeGwId
      ? requestedGw
      : activeGwId;

  if (!gameweekId) {
    return { ok: false, reason: "unavailable" };
  }

  const activeGwRef = gameweeks.find((gw) => gw.id === gameweekId) ?? null;
  const isFinishedGwMeta = Boolean(activeGwRef?.finished);

  // Never show old GW squads during FPL's post-deadline `"The game is being updated"` window!
  if (gameweekId === activeGwId && !isFinishedGwMeta) {
    const upd = await checkGameweekUpdatingState(gameweekId);
    if (upd.isUpdating) {
      return { ok: false, reason: "gameweek_updating", gameweekId };
    }
  }

  // Fast Path: when the standalone Hetzner Engine has a fresh 150k-squad R2 tick,
  // compute SSR directly from it in ~3ms (Exact Top 10k + 18 Near-Rank bands, 0 Redis cohort reads!).
  const r2EngineTick = await getFreshHetznerR2Tick(gameweekId, forceFresh);
  if (r2EngineTick) {
    const [staticRes, overlaid] = await Promise.all([
      loadManagerStaticBundle(managerId, gameweekId, { forceFresh }),
      overlayPopularPairsOnTick(gameweekId, r2EngineTick),
    ]);
    if (staticRes.ok) {
      const data = computeDashboardFromTick({
        staticBundle: staticRes.bundle,
        tick: overlaid.tick,
        gameweeks: staticRes.gameweeks,
        lean,
      });
      return {
        ok: true,
        data,
        needsLiveRefresh: false,
        needsFullCohortBuild: false,
        needsNightlyCohortRebuild: false,
        needsPopularTransfersWarm: overlaid.needsWarm,
        pendingNearBucketWarm: null,
      };
    }
    if (staticRes.reason === "gameweek_updating") {
      return {
        ok: false,
        reason: "gameweek_updating",
        gameweekId: staticRes.gameweekId,
      };
    }
    if (staticRes.reason === "not_found" || staticRes.reason === "invalid_id") {
      return { ok: false, reason: staticRes.reason };
    }
  }

  const [
    managerBatch,
    { bundle, needsBackgroundRefresh },
    players,
    cohortState,
    cachedPopularPairsWave1,
  ] = await Promise.all([
    loadManagerBundleWithL1({
      managerId,
      gameweekId,
      isFinishedGw: isFinishedGwMeta,
      forceFresh,
    }),
    getSmartLiveBundle(gameweekId, { forceFresh }),
    loadAllLivePlayersMeta(),
    getOrLoadGwCohort(gameweekId),
    readCachedPopularPairs(gameweekId),
  ]);

  const managerEntry = managerBatch.entry;
  const managerHistory = managerBatch.history;
  const managerTransfers = managerBatch.transfers;
  const loadedPicks = managerBatch.picks;

  if (!managerEntry) {
    return { ok: false, reason: "not_found" };
  }
  if (loadedPicks?.isProjected) {
    return { ok: false, reason: "gameweek_updating", gameweekId };
  }
  if (!loadedPicks?.data) {
    if (gameweekId === activeGwId && !isFinishedGwMeta) {
      const deadlineMs = activeGwRef ? Date.parse(activeGwRef.deadlineTime) : NaN;
      if (
        !activeGwRef?.isCurrent ||
        (!Number.isNaN(deadlineMs) &&
          Date.now() - deadlineMs <= POST_DEADLINE_UPDATE_WINDOW_MS)
      ) {
        return { ok: false, reason: "gameweek_updating", gameweekId };
      }
    }
    return { ok: false, reason: "unavailable" };
  }

  const liveBundle: LiveGwBundle | null = bundle.data ?? null;
  const bundleStamp = bundle.meta.updatedAt ?? null;
  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    liveBundle,
    bundleStamp,
    players
  );

  const prevHistoryRow = managerHistory?.current
    .filter((r) => r.event < gameweekId)
    .at(-1);
  const currentHistoryRow = managerHistory?.current.find(
    (r) => r.event === gameweekId
  );

  const preGwTotalPoints = prevHistoryRow
    ? prevHistoryRow.totalPoints
    : loadedPicks.data.entryHistory
      ? Math.max(
          0,
          loadedPicks.data.entryHistory.totalPoints -
            loadedPicks.data.entryHistory.points +
            loadedPicks.data.entryHistory.eventTransfersCost
        )
      : 0;

  const overallLeagueMeta = (managerEntry.classicLeagues ?? []).find(
    (l) => l.id === FPL_OVERALL_LEAGUE_ID
  );
  const preGwRank = resolvePreGwRankFallback({
    gameweekId,
    prevHistoryRank: prevHistoryRow?.overallRank ?? null,
    picks: loadedPicks.data,
    preGwTotalPoints,
    overallLeague: overallLeagueMeta,
  });
  const hitCost =
    loadedPicks.data.entryHistory?.eventTransfersCost ??
    currentHistoryRow?.transfersCost ??
    0;

  const fallbackTotalManagers =
    overallLeagueMeta?.rankCount ?? DEFAULT_TOTAL_MANAGERS;
  const effectiveTotalManagers =
    cohortState.cohort?.totalManagers ?? fallbackTotalManagers;
  const nearTargetRank =
    preGwRank ?? loadedPicks.data.entryHistory?.overallRank ?? null;

  const shouldBuildPopularNow =
    gameweekId > 1 && !cachedPopularPairsWave1 && !deferColdSecondaryBuilds;
  const needsPopularTransfersWarm =
    gameweekId > 1 && !cachedPopularPairsWave1 && deferColdSecondaryBuilds;

  // Wave 2 (parallel): unbiased Near-Rank bucket (+ cold Popular Transfers if synchronous)
  const [nearBucketResult, builtPopularPairs] = await Promise.all([
    getOrLoadNearRankBucket({
      gameweekId,
      targetRank: nearTargetRank,
      totalManagers: effectiveTotalManagers,
      strata: cohortState.cohort?.strata,
      nightlyBatchApplied: cohortState.cohort?.nightlyBatchApplied ?? true,
      isFinishedGw: Boolean(liveBundle?.allFinished) || isFinishedGwMeta,
      deferColdBuild: deferColdSecondaryBuilds,
    }),
    shouldBuildPopularNow
      ? buildAndCachePopularPairs(
          gameweekId,
          cohortState.cohort ?? null,
          livePlayers
        )
      : Promise.resolve(null),
  ]);

  const squadEval = evaluateSquadLive(
    loadedPicks.data,
    livePlayers,
    preGwTotalPoints,
    hitCost
  );

  const rankIntel = computeLiveRankIntelligence({
    userPreGwRank: preGwRank,
    userPreGwTotal: preGwTotalPoints,
    userEval: squadEval,
    officialEntryHistory: loadedPicks.data.entryHistory,
    liveOverallLeagueRank: overallLeagueMeta?.entryRank ?? null,
    officialOverallPoints: managerEntry.overallPoints ?? null,
    officialOverallRank:
      managerEntry.overallRank ?? overallLeagueMeta?.entryRank ?? null,
    officialEntryFetchedAt: managerBatch.entryFetchedAt ?? null,
    fixtures: liveBundle?.fixtures ?? [],
    exactPreGwPageRow: null,
    nearBucketSquads: nearBucketResult?.squads ?? null,
    nearBucketCacheKey: nearBucketResult
      ? `${nearBucketResult.cacheKey}:${nearBucketResult.builtAt}`
      : null,
    bundleStamp,
    lean,
    cohort: cohortState.cohort,
    livePlayers,
    overallAverageGross: activeGwRef?.averageScore ?? null,
    allFinished: Boolean(liveBundle?.allFinished),
    allBonusConfirmed: Boolean(liveBundle?.allBonusConfirmed),
    officialGwFinalized: Boolean(
      activeGwRef?.finished && activeGwRef?.dataChecked
    ),
    fallbackTotalManagers,
  });

  const sortedLeagues = sortClassicLeaguesForUi(
    managerEntry.classicLeagues ?? []
  );
  const fixtureSummaries = buildFixtureSummaries(
    liveBundle?.fixtures ?? [],
    players
  );
  const edgeRadar = buildSquadEdgeRadar(squadEval);
  const matchdayStakes = buildMatchdayStakes({
    fixtures: fixtureSummaries,
    userEval: squadEval,
    playerEoMap: rankIntel.playerEoMap,
    livePlayers,
    ranksPerPoint: rankIntel.ranksPerPoint,
    whatIfCurve: rankIntel.whatIfCurve,
    postSubsRank: rankIntel.postSubsRank,
  });
  const clubImpacts = buildClubRankImpacts({
    fixtures: fixtureSummaries,
    userEval: squadEval,
    playerEoMap: rankIntel.playerEoMap,
    livePlayers,
    ranksPerPoint: rankIntel.ranksPerPoint,
    whatIfCurve: rankIntel.whatIfCurve,
    postSubsRank: rankIntel.postSubsRank,
  });
  const transfersReceipt = buildGwTransfersReceipt({
    transfers: managerTransfers,
    gameweekId,
    activeChip: squadEval.activeChip,
    hitCost: squadEval.transferHitCost,
    livePlayers,
  });
  const popularTransfers = hydratePopularTransfers(
    cachedPopularPairsWave1 ?? builtPopularPairs,
    livePlayers,
    transfersReceipt
  );
  const seasonChips = buildSeasonChipsSummary(managerHistory, gameweekId);

  let whatIfLiveStats: Record<number, WhatIfPlayerLiveStats> = {};
  if (!lean) {
    const squadElementSet = new Set<number>([
      ...squadEval.pitchStarters.map((s) => s.element),
      ...squadEval.benchSlots.map((s) => s.element),
    ]);
    whatIfLiveStats = buildWhatIfLiveStatsMap(livePlayers, squadElementSet);
  }

  const finalRankIntel = lean
    ? {
        ...rankIntel,
        playerEoMap: slimPlayerEoMapForClient(rankIntel.playerEoMap),
      }
    : rankIntel;

  const pendingNearBucketWarm: NearBucketWarmParams | null =
    deferColdSecondaryBuilds &&
    !nearBucketResult &&
    nearTargetRank !== null &&
    nearTargetRank >= 15_000
      ? {
          gameweekId,
          targetRank: nearTargetRank,
          totalManagers: effectiveTotalManagers,
          strata: cohortState.cohort?.strata,
          nightlyBatchApplied: cohortState.cohort?.nightlyBatchApplied ?? true,
          isFinishedGw: Boolean(liveBundle?.allFinished) || isFinishedGwMeta,
        }
      : null;

  const nightlyBatchFlipped = Boolean(
    cohortState.cohort &&
      !cohortState.cohort.nightlyBatchApplied &&
      overallLeagueMeta?.entryRank &&
      overallLeagueMeta.entryLastRank &&
      overallLeagueMeta.entryRank !== overallLeagueMeta.entryLastRank
  );

  return {
    ok: true,
    needsLiveRefresh: needsBackgroundRefresh,
    needsFullCohortBuild:
      cohortState.cohort === null || cohortState.needsFullUpgrade,
    needsNightlyCohortRebuild: nightlyBatchFlipped,
    needsPopularTransfersWarm,
    pendingNearBucketWarm,
    data: {
      gameweekId,
      gameweeks: gameweeks.filter(
        (gw) => activeGwId === null || gw.id <= activeGwId
      ),
      manager: {
        id: managerEntry.id,
        managerName: managerEntry.managerName,
        teamName: managerEntry.teamName,
        countryName: managerEntry.countryName,
        countryIso: managerEntry.countryIso,
        favouriteTeamId: managerEntry.favouriteTeamId ?? null,
        teamValueTenths: managerEntry.teamValue ?? null,
        bankTenths: managerEntry.bank ?? null,
      },
      squad: squadEval,
      transfersReceipt,
      popularTransfers,
      seasonChips,
      allPlayers: lean ? [] : players,
      whatIfLiveStats,
      rank: finalRankIntel,
      edgeRadar,
      matchdayStakes,
      clubImpacts,
      leagues: sortedLeagues,
      fixtures: fixtureSummaries,
      allMatchesFinished: Boolean(liveBundle?.allFinished),
      allBonusConfirmed: Boolean(liveBundle?.allBonusConfirmed),
      isCohortWarming: cohortState.cohort === null,
      meta: bundle.meta,
    },
  };
}

function buildBaseRowItem(params: {
  row: FplClassicLeagueStandingRow;
  picks: FplManagerPicks | undefined;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  nightlyBatchApplied: boolean;
  exactPreGwTotalOverride?: number | null;
}): EvaluatedLeagueBaseItem {
  const {
    row,
    picks,
    livePlayers,
    nightlyBatchApplied,
    exactPreGwTotalOverride = null,
  } = params;

  const hitCost = picks?.entryHistory?.eventTransfersCost ?? 0;
  const preGwTotalPoints =
    exactPreGwTotalOverride !== null
      ? exactPreGwTotalOverride
      : inferPreGwTotalFromLeagueRow(row, hitCost, nightlyBatchApplied);

  const preGwLeagueRank = nightlyBatchApplied
    ? row.lastRank > 0
      ? row.lastRank
      : row.rank
    : row.rank > 0
      ? row.rank
      : row.lastRank;

  if (!picks) {
    const fallbackTotal = nightlyBatchApplied
      ? row.total
      : row.total + row.eventTotal;
    return {
      entry: row.entry,
      entryName: row.entryName,
      playerName: row.playerName,
      officialRank: row.rank,
      officialTotal: row.total,
      preGwLeagueRank,
      preGwTotalPoints,
      liveGrossGwPoints: row.eventTotal,
      transferHitCost: 0,
      liveNetGwPoints: row.eventTotal,
      liveTotalPoints: fallbackTotal,
      activeChip: null,
      captainId: null,
      captainName: null,
      captainPoints: 0,
      viceCaptainActivated: false,
      playedScoringSlots: 0,
      totalScoringSlots: 11,
      remainingFixtureAppearances: 0,
      squad: null,
    };
  }

  const evalSquad = evaluateSquadLive(
    picks,
    livePlayers,
    preGwTotalPoints,
    hitCost
  );

  const activeCapSlot =
    [...evalSquad.pitchStarters, ...evalSquad.benchSlots].find(
      (s) => s.element === evalSquad.activeCaptainId
    ) ?? null;

  return {
    entry: row.entry,
    entryName: row.entryName,
    playerName: row.playerName,
    officialRank: row.rank,
    officialTotal: row.total,
    preGwLeagueRank,
    preGwTotalPoints,
    liveGrossGwPoints: evalSquad.grossGwPoints,
    transferHitCost: evalSquad.transferHitCost,
    liveNetGwPoints: evalSquad.netGwPoints,
    liveTotalPoints: evalSquad.liveTotalPoints,
    activeChip: evalSquad.activeChip,
    captainId: evalSquad.activeCaptainId,
    captainName: activeCapSlot?.player?.webName ?? null,
    captainPoints: activeCapSlot?.multipliedPoints ?? 0,
    viceCaptainActivated: evalSquad.viceCaptainActivated,
    playedScoringSlots: evalSquad.playedScoringSlots,
    totalScoringSlots: evalSquad.totalScoringSlots,
    remainingFixtureAppearances: evalSquad.remainingFixtureAppearances,
    squad: evalSquad,
  };
}

function rankLeagueBaseItems(params: {
  rawItems: readonly EvaluatedLeagueBaseItem[];
  pageOffset: number;
  leaderPointsOverride?: number | null;
  isCompleteLeague: boolean;
  isFinishedGw: boolean;
  nightlyBatchApplied: boolean;
}): {
  leaderPoints: number;
  ranked: CachedLeagueScopeBase["rankedOverall"];
} {
  const {
    rawItems,
    pageOffset,
    leaderPointsOverride = null,
    isCompleteLeague,
    isFinishedGw,
    nightlyBatchApplied,
  } = params;

  const sorted = [...rawItems].sort(
    (a, b) =>
      b.liveTotalPoints - a.liveTotalPoints ||
      b.liveNetGwPoints - a.liveNetGwPoints ||
      a.officialRank - b.officialRank
  );

  const preGwFallbackRanks = new Map<number, number>();
  if (isCompleteLeague && rawItems.some((r) => r.preGwLeagueRank === 0)) {
    const byPreTotal = [...rawItems].sort(
      (a, b) =>
        b.preGwTotalPoints - a.preGwTotalPoints ||
        a.preGwLeagueRank - b.preGwLeagueRank
    );
    let prevPts: number | null = null;
    let currentRank = 1;
    byPreTotal.forEach((item, idx) => {
      if (prevPts === null || item.preGwTotalPoints < prevPts) {
        currentRank = idx + 1;
        prevPts = item.preGwTotalPoints;
      }
      preGwFallbackRanks.set(item.entry, currentRank);
    });
  }

  const leaderPoints =
    leaderPointsOverride !== null
      ? leaderPointsOverride
      : (sorted[0]?.liveTotalPoints ?? 0);

  let prevLiveTotal: number | null = null;
  let tiedLiveRank = pageOffset + 1;

  const ranked = sorted.map((item, idx) => {
    if (prevLiveTotal === null || item.liveTotalPoints < prevLiveTotal) {
      tiedLiveRank = pageOffset + idx + 1;
      prevLiveTotal = item.liveTotalPoints;
    }

    const useOfficialRank =
      isFinishedGw &&
      nightlyBatchApplied &&
      item.officialRank > 0 &&
      item.liveTotalPoints === item.officialTotal;

    const liveLeagueRank = useOfficialRank ? item.officialRank : tiedLiveRank;
    const baselinePreRank =
      item.preGwLeagueRank > 0
        ? item.preGwLeagueRank
        : isCompleteLeague
          ? (preGwFallbackRanks.get(item.entry) ?? 0)
          : 0;

    return {
      ...item,
      preGwLeagueRank: baselinePreRank,
      liveLeagueRank,
      leagueRankDelta:
        baselinePreRank > 0 ? baselinePreRank - liveLeagueRank : 0,
      pointsGapToLeader: item.liveTotalPoints - leaderPoints,
    };
  });

  return { leaderPoints, ranked };
}

function materializeStandingItem(
  row: CachedLeagueScopeBase["rankedOverall"][number],
  viewerManagerId: number | null,
  viewerLiveTotal: number | null,
  gwLeagueRank?: number
): LiveMiniLeagueStandingItem {
  const { officialTotal: _omit, ...rest } = row;
  void _omit;
  return {
    ...rest,
    isViewer: viewerManagerId !== null && row.entry === viewerManagerId,
    gwLeagueRank,
    pointsGapToViewer:
      viewerLiveTotal !== null ? row.liveTotalPoints - viewerLiveTotal : 0,
  };
}

async function loadLeagueScopeBase(params: {
  leagueId: number;
  gameweekId: number;
  knownTotalMembers: number | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  bundleStamp: string | null | undefined;
  isFinishedGw: boolean;
  forceFresh: boolean;
}): Promise<
  | { ok: true; base: CachedLeagueScopeBase; page1: ClassicLeaguePageValue }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  const {
    leagueId,
    gameweekId,
    knownTotalMembers,
    livePlayers,
    bundleStamp,
    isFinishedGw,
    forceFresh,
  } = params;

  const cacheKey = `${leagueId}:${gameweekId}:${bundleStamp ?? "none"}`;
  if (!forceFresh) {
    const cachedBase = leagueScopeBaseMemoryCache.get(cacheKey);
    const cachedPage1 = classicLeaguePageMemoryCache.get(
      CACHE_KEYS.classicLeague(leagueId, 1)
    );
    if (cachedBase && cachedPage1) {
      return { ok: true, base: cachedBase, page1: cachedPage1 };
    }
  }

  // Never bypass Redis for classic league standings pages during routine live
  // ticks — official FPL standings only mutate during the overnight batch!
  const page1Res = await readOrFetchClassicLeaguePage(leagueId, 1, false);
  if (!page1Res.ok) {
    return { ok: false, reason: page1Res.reason };
  }
  const page1 = page1Res.standings;
  const startEvent = page1.league.startEvent ?? 1;
  const leagueType = page1.league.leagueType ?? "x";

  let isCompleteLeague = !page1.hasNext;
  const baseRows: FplClassicLeagueStandingRow[] = [...page1.results];

  if (page1.hasNext) {
    const definitelyLarge =
      leagueId === FPL_OVERALL_LEAGUE_ID ||
      (knownTotalMembers !== null &&
        knownTotalMembers > COMPLETE_LEAGUE_MAX_MEMBERS);

    if (!definitelyLarge) {
      const pagesToFetch =
        knownTotalMembers !== null
          ? Array.from(
              {
                length: Math.max(
                  1,
                  Math.min(
                    COMPLETE_LEAGUE_MAX_PAGES,
                    Math.ceil(knownTotalMembers / 50)
                  ) - 1
                ),
              },
              (_, i) => i + 2
            )
          : [2, 3, 4, 5, 6];

      const extraRes = await Promise.all(
        pagesToFetch.map((p) =>
          readOrFetchClassicLeaguePage(leagueId, p, false)
        )
      );

      let overflow = false;
      const validExtraPages: ClassicLeaguePageValue[] = [];
      for (let i = 0; i < extraRes.length; i += 1) {
        const res = extraRes[i]!;
        const pNum = pagesToFetch[i]!;
        if (!res.ok) continue;
        if (pNum > COMPLETE_LEAGUE_MAX_PAGES) {
          if (res.standings.results.length > 0) overflow = true;
          continue;
        }
        if (res.standings.results.length > 0) {
          validExtraPages.push(res.standings);
          if (pNum === COMPLETE_LEAGUE_MAX_PAGES && res.standings.hasNext) {
            overflow = true;
          }
        }
      }

      // If knownTotalMembers was slightly stale and the last expected page still hasNext,
      // probe remaining pages up to COMPLETE_LEAGUE_MAX_PAGES + 1.
      const lastFetched = validExtraPages.at(-1);
      if (
        !overflow &&
        knownTotalMembers !== null &&
        lastFetched &&
        lastFetched.hasNext &&
        lastFetched.page < COMPLETE_LEAGUE_MAX_PAGES
      ) {
        const tailPages: number[] = [];
        for (
          let p = lastFetched.page + 1;
          p <= COMPLETE_LEAGUE_MAX_PAGES + 1;
          p += 1
        ) {
          tailPages.push(p);
        }
        const tailRes = await Promise.all(
          tailPages.map((p) =>
            readOrFetchClassicLeaguePage(leagueId, p, false)
          )
        );
        for (let i = 0; i < tailRes.length; i += 1) {
          const res = tailRes[i]!;
          const pNum = tailPages[i]!;
          if (!res.ok) continue;
          if (pNum > COMPLETE_LEAGUE_MAX_PAGES) {
            if (res.standings.results.length > 0) overflow = true;
            continue;
          }
          if (res.standings.results.length > 0) {
            validExtraPages.push(res.standings);
            if (pNum === COMPLETE_LEAGUE_MAX_PAGES && res.standings.hasNext) {
              overflow = true;
            }
          }
        }
      }

      if (!overflow) {
        isCompleteLeague = true;
        const seen = new Set(baseRows.map((r) => r.entry));
        for (const extraPage of validExtraPages) {
          for (const row of extraPage.results) {
            if (!seen.has(row.entry)) {
              seen.add(row.entry);
              baseRows.push(row);
            }
          }
        }
      }
    }
  }

  const picksByEntry = await loadBatchManagerGwPicks(
    baseRows.map((r) => r.entry),
    gameweekId,
    isFinishedGw,
    20
  );

  const nightlyBatchApplied = baseRows.some((r) => r.eventTotal > 0);
  const rawBaseItems = baseRows.map((row) =>
    buildBaseRowItem({
      row,
      picks: picksByEntry.get(row.entry),
      livePlayers,
      nightlyBatchApplied,
    })
  );

  const { leaderPoints, ranked } = rankLeagueBaseItems({
    rawItems: rawBaseItems,
    pageOffset: 0,
    isCompleteLeague,
    isFinishedGw,
    nightlyBatchApplied,
  });

  const base: CachedLeagueScopeBase = {
    leagueId: page1.league.id,
    leagueName: page1.league.name,
    startEvent,
    leagueType,
    isCompleteLeague,
    totalMembers: isCompleteLeague ? ranked.length : knownTotalMembers,
    nightlyBatchApplied,
    isFinishedGw,
    leaderPoints,
    rankedOverall: ranked,
  };

  leagueScopeBaseMemoryCache.set(
    cacheKey,
    base,
    isFinishedGw ? 5 * 60_000 : 45_000
  );

  return { ok: true, base, page1 };
}

function buildInsightsFromSquads(params: {
  sampleRows: readonly LiveMiniLeagueStandingItem[];
  viewerLeagueRow: LiveMiniLeagueStandingItem | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  viewerManagerId: number | null;
}): LiveMiniLeagueInsights {
  const { sampleRows, viewerLeagueRow, livePlayers, viewerManagerId } = params;

  const squadsInSample = sampleRows.filter((s) => s.squad !== null);
  const sampleSize = squadsInSample.length;
  const viewerInSample =
    viewerManagerId !== null &&
    squadsInSample.some((s) => s.entry === viewerManagerId);

  const capCounts = new Map<number, number>();
  const ownerCounts = new Map<number, number>();
  const multSums = new Map<number, number>();
  const chipCounts = {
    wildcard: 0,
    freehit: 0,
    bboost: 0,
    tripleCaptain: 0,
  };
  const activeChipUsers: LeagueActiveChipUser[] = [];

  let gwPtsTotal = 0;
  let gwKing: LiveMiniLeagueInsights["gwAwards"]["gwKing"] = null;
  let biggestClimber: LiveMiniLeagueInsights["gwAwards"]["biggestClimber"] =
    null;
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

  const viewerCaptainId = viewerLeagueRow?.squad?.activeCaptainId ?? null;
  const viewerMultMap = viewerLeagueRow?.squad?.multiplierByElement ?? {};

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
  const bestCaptain: LiveMiniLeagueInsights["gwAwards"]["bestCaptain"] =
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
    const edge = item.eoPercent / 100 - item.viewerMultiplier;
    const damage = edge * item.livePoints;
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
  if (viewerLeagueRow?.squad && sampleSize >= 2) {
    const activeViewerSlots = [
      ...viewerLeagueRow.squad.pitchStarters,
      ...viewerLeagueRow.squad.benchSlots,
    ].filter((s) => s.isActiveScoring && s.player !== null);

    for (const slot of activeViewerSlots) {
      const pid = slot.element;
      const owners = ownerCounts.get(pid) ?? (viewerInSample ? 1 : 0);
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
    gwAwards: {
      gwKing,
      biggestClimber,
      benchPain,
      bestCaptain,
    },
    leagueOwnership: leagueOwnershipAll.slice(0, 18),
    biggestLeagueThreat,
    uniqueViewerDifferential,
  };
}

function buildOfficialOverallInsights(params: {
  gwMeta: BootstrapGwMetaEvent | null;
  totalPlayers: number;
  fallbackAverageScore: number | null;
  globalGwKing: GlobalGwKingResolved | null;
  viewerLeagueRow: LiveMiniLeagueStandingItem | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  viewerManagerId: number | null;
}): LiveMiniLeagueInsights {
  const {
    gwMeta,
    totalPlayers,
    fallbackAverageScore,
    globalGwKing,
    viewerLeagueRow,
    livePlayers,
    viewerManagerId,
  } = params;

  const rankedManagers =
    gwMeta?.rankedCount && gwMeta.rankedCount > 0
      ? gwMeta.rankedCount
      : totalPlayers;
  const averageScore = gwMeta?.averageScore ?? fallbackAverageScore ?? null;
  const leagueAvgGwPoints =
    averageScore !== null ? Math.round(averageScore * 10) / 10 : 0;

  const gwKing: LiveMiniLeagueInsights["gwAwards"]["gwKing"] = globalGwKing
    ? {
        entry: globalGwKing.entry,
        teamName: globalGwKing.teamName,
        managerName: globalGwKing.managerName,
        gwPoints: globalGwKing.gwPoints,
        isViewer:
          viewerManagerId !== null && globalGwKing.entry === viewerManagerId,
        isFullLeagueExact: true,
      }
    : null;

  const viewerCaptainId = viewerLeagueRow?.squad?.activeCaptainId ?? null;

  const topPlayerRt = gwMeta?.topElementId
    ? (livePlayers.get(gwMeta.topElementId) ?? null)
    : null;
  const topPlayer = topPlayerRt
    ? {
        player: topPlayerRt.player,
        points: gwMeta?.topElementPoints ?? topPlayerRt.livePoints,
      }
    : null;

  const mostCapRt = gwMeta?.mostCaptained
    ? (livePlayers.get(gwMeta.mostCaptained) ?? null)
    : null;
  const mostCaptained = mostCapRt
    ? {
        player: mostCapRt.player,
        rawPoints: mostCapRt.livePoints,
        doubledPoints: mostCapRt.livePoints * 2,
        isYourCaptain: viewerCaptainId === mostCapRt.player.id,
      }
    : null;

  const mostBoughtRt = gwMeta?.mostTransferredIn
    ? (livePlayers.get(gwMeta.mostTransferredIn) ?? null)
    : null;
  const mostTransferredIn = mostBoughtRt
    ? { player: mostBoughtRt.player }
    : null;

  const canonicalChips: readonly FplChipCode[] = [
    "freehit",
    "bboost",
    "3xc",
    "wildcard",
  ];
  const countByChip = new Map<FplChipCode, number>();
  for (const cp of gwMeta?.chipPlays ?? []) {
    countByChip.set(cp.chip, cp.count);
  }
  const chipsPlayed: OfficialOverallChipStat[] = canonicalChips
    .map((chip) => {
      const count = countByChip.get(chip) ?? 0;
      const percent =
        rankedManagers > 0
          ? Math.round((count / rankedManagers) * 1000) / 10
          : 0;
      return { chip, count, percent };
    })
    .sort((a, b) => b.count - a.count);

  const officialOverall: OfficialOverallGwSnapshot = {
    rankedManagers,
    averageScore,
    transfersMade: gwMeta?.transfersMade ?? null,
    topPlayer,
    mostCaptained,
    mostTransferredIn,
    chipsPlayed,
  };

  return {
    scope: "global_overall",
    sampleSize: rankedManagers,
    leagueAvgGwPoints,
    topCaptains: [],
    chipCounts: {
      wildcard: countByChip.get("wildcard") ?? 0,
      freehit: countByChip.get("freehit") ?? 0,
      bboost: countByChip.get("bboost") ?? 0,
      tripleCaptain: countByChip.get("3xc") ?? 0,
    },
    officialOverall,
    activeChipUsers: [],
    gwAwards: {
      gwKing,
      biggestClimber: null,
      benchPain: null,
      bestCaptain: null,
    },
    leagueOwnership: [],
    biggestLeagueThreat: null,
    uniqueViewerDifferential: null,
  };
}

function buildEmptyLargeLeagueInsights(): LiveMiniLeagueInsights {
  return {
    scope: "large_standings_only",
    sampleSize: 0,
    leagueAvgGwPoints: 0,
    topCaptains: [],
    chipCounts: {
      wildcard: 0,
      freehit: 0,
      bboost: 0,
      tripleCaptain: 0,
    },
    officialOverall: null,
    activeChipUsers: [],
    gwAwards: {
      gwKing: null,
      biggestClimber: null,
      benchPain: null,
      bestCaptain: null,
    },
    leagueOwnership: [],
    biggestLeagueThreat: null,
    uniqueViewerDifferential: null,
  };
}

export async function loadLiveMiniLeagueStandings(params: {
  leagueId: number;
  gameweekId: number;
  viewerManagerId?: number | null;
  page?: number;
  sort?: "overall" | "gw";
  forceFresh?: boolean;
}): Promise<
  | { ok: true; data: LiveMiniLeaguePayload; needsLiveRefresh: boolean }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  const {
    leagueId,
    gameweekId,
    viewerManagerId = null,
    page = 1,
    sort = "overall",
    forceFresh = false,
  } = params;

  if (!Number.isInteger(leagueId) || leagueId <= 0) {
    return { ok: false, reason: "invalid_id" };
  }

  const [
    { bundle, needsBackgroundRefresh },
    players,
    gameweeks,
    viewerBatch,
  ] = await Promise.all([
    getSmartLiveBundle(gameweekId, { forceFresh }),
    loadAllLivePlayersMeta(),
    loadGameweeksCached(),
    viewerManagerId
      ? loadManagerBundleWithL1({
          managerId: viewerManagerId,
          gameweekId,
          isFinishedGw: false,
          forceFresh: false,
        })
      : Promise.resolve(null),
  ]);

  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    bundle.data ?? null,
    bundle.meta.updatedAt,
    players
  );
  const gwRow = gameweeks.find((g) => g.id === gameweekId) ?? null;
  const isFinishedGw =
    Boolean(gwRow?.finished) || Boolean(bundle.data?.allFinished);
  const viewerHistory = viewerBatch?.history ?? null;
  const viewerEntry = viewerBatch?.entry ?? null;
  const viewerLeagueInfo = viewerEntry?.classicLeagues?.find(
    (l) => l.id === leagueId
  );

  const exactViewerPreGwTotal = viewerHistory
    ? (viewerHistory.current
        .filter((r) => r.event < gameweekId)
        .at(-1)?.totalPoints ?? 0)
    : null;

  const baseRes = await loadLeagueScopeBase({
    leagueId,
    gameweekId,
    knownTotalMembers: viewerLeagueInfo?.rankCount ?? null,
    livePlayers,
    bundleStamp: bundle.meta.updatedAt,
    isFinishedGw,
    forceFresh,
  });

  if (!baseRes.ok) {
    return { ok: false, reason: baseRes.reason };
  }

  const { base, page1 } = baseRes;
  const isOverallLeague = leagueId === FPL_OVERALL_LEAGUE_ID;

  // -------------------------------------------------------------------------
  // TIER 1: COMPLETE MINI-LEAGUE (<= 250 members / 1..5 pages)
  // Full-league standings, full-league Overall/This-GW sort, and 100% consistent
  // full-league insights across every pagination page.
  // -------------------------------------------------------------------------
  if (base.isCompleteLeague) {
    const viewerRawRow =
      viewerManagerId !== null
        ? (base.rankedOverall.find((r) => r.entry === viewerManagerId) ?? null)
        : null;
    const viewerLiveTotal = viewerRawRow?.liveTotalPoints ?? null;

    const allOverallItems = base.rankedOverall.map((row) =>
      materializeStandingItem(row, viewerManagerId, viewerLiveTotal)
    );

    const byGwAll = [...allOverallItems].sort(
      (a, b) =>
        b.liveNetGwPoints - a.liveNetGwPoints ||
        b.liveTotalPoints - a.liveTotalPoints ||
        a.liveLeagueRank - b.liveLeagueRank
    );
    const gwRankByEntry = new Map<number, number>();
    let prevGwPts: number | null = null;
    let currentGwRank = 1;
    byGwAll.forEach((item, idx) => {
      if (prevGwPts === null || item.liveNetGwPoints < prevGwPts) {
        currentGwRank = idx + 1;
        prevGwPts = item.liveNetGwPoints;
      }
      gwRankByEntry.set(item.entry, currentGwRank);
    });

    const orderedFull =
      sort === "gw"
        ? byGwAll.map((item) => ({
            ...item,
            gwLeagueRank: gwRankByEntry.get(item.entry) ?? item.liveLeagueRank,
          }))
        : allOverallItems.map((item) => ({
            ...item,
            gwLeagueRank: gwRankByEntry.get(item.entry) ?? item.liveLeagueRank,
          }));

    const totalMembers = orderedFull.length;
    const totalPages = Math.max(1, Math.ceil(totalMembers / 50));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const startIdx = (safePage - 1) * 50;
    const standings = orderedFull.slice(startIdx, startIdx + 50);
    const hasNext = safePage < totalPages;

    const viewerOverallIdx =
      viewerManagerId !== null
        ? allOverallItems.findIndex((r) => r.entry === viewerManagerId)
        : -1;
    const viewerFullRow =
      viewerOverallIdx >= 0 ? allOverallItems[viewerOverallIdx]! : null;
    const viewerInPage =
      viewerManagerId !== null &&
      standings.some((s) => s.entry === viewerManagerId);
    const pinnedViewerRow =
      !viewerInPage && viewerFullRow ? viewerFullRow : null;

    const leagueLeader = allOverallItems[0] ?? null;
    const chaseAboveRow =
      viewerOverallIdx > 0 ? allOverallItems[viewerOverallIdx - 1]! : null;

    const insights = buildInsightsFromSquads({
      sampleRows: allOverallItems,
      viewerLeagueRow: viewerFullRow,
      livePlayers,
      viewerManagerId,
    });

    const inPageEntries = new Set(standings.map((s) => s.entry));
    const fullByEntry = new Map(allOverallItems.map((r) => [r.entry, r]));
    const highlightEntries = new Set<number>();
    if (insights.gwAwards.gwKing) {
      highlightEntries.add(insights.gwAwards.gwKing.entry);
    }
    if (insights.gwAwards.biggestClimber) {
      highlightEntries.add(insights.gwAwards.biggestClimber.entry);
    }
    if (insights.gwAwards.benchPain) {
      highlightEntries.add(insights.gwAwards.benchPain.entry);
    }
    for (const u of insights.activeChipUsers.slice(0, 12)) {
      highlightEntries.add(u.entry);
    }
    const highlightRivals: LiveMiniLeagueStandingItem[] = [];
    for (const eid of highlightEntries) {
      if (inPageEntries.has(eid) || eid === viewerManagerId) continue;
      const found = fullByEntry.get(eid);
      if (found && found.squad) highlightRivals.push(found);
    }

    return {
      ok: true,
      needsLiveRefresh: needsBackgroundRefresh,
      data: {
        gameweekId,
        league: {
          id: base.leagueId,
          name: base.leagueName,
          page: safePage,
          hasNext,
          totalMembers,
          totalPages,
          startEvent: base.startEvent,
          sortMode: sort,
        },
        standings,
        pinnedViewerRow,
        leagueLeader,
        chaseAboveRow,
        highlightRivals,
        insights,
        meta: bundle.meta,
      },
    };
  }

  // -------------------------------------------------------------------------
  // TIERS 2 & 3: LARGE LEAGUES (> 250 members)
  // - Overall (314): 100% exact official FPL GW stats from bootstrap-static
  //   (official GW Top Scorer, official GW Avg, official chip_plays counts & %,
  //   top player, most captained, transfers made — zero statistical sampling!).
  // - Other Large Leagues (> 250): Exact standings table + pagination + pinned
  //   viewer rank + real #1 gap + 1v1 Rival Duel, with zero partial insights.
  // -------------------------------------------------------------------------
  const [requestedPageRes, globalKingBundle] = await Promise.all([
    page === 1
      ? Promise.resolve({ ok: true as const, standings: page1 })
      : readOrFetchClassicLeaguePage(leagueId, page, false),
    isOverallLeague
      ? loadGlobalGwKing({
          gameweekId,
          livePlayers,
          bundleStamp: bundle.meta.updatedAt,
          isFinishedGw,
          leaderPoints: base.leaderPoints,
          forceFresh,
        })
      : Promise.resolve(null),
  ]);

  if (!requestedPageRes.ok) {
    return { ok: false, reason: requestedPageRes.reason };
  }

  const currentPage = requestedPageRes.standings;
  let currentPageRanked: CachedLeagueScopeBase["rankedOverall"];

  if (page === 1) {
    currentPageRanked = base.rankedOverall;
  } else {
    const pagePicks = await loadBatchManagerGwPicks(
      currentPage.results.map((r) => r.entry),
      gameweekId,
      isFinishedGw,
      20
    );
    const pageRaw = currentPage.results.map((row) =>
      buildBaseRowItem({
        row,
        picks: pagePicks.get(row.entry),
        livePlayers,
        nightlyBatchApplied: base.nightlyBatchApplied,
      })
    );
    currentPageRanked = rankLeagueBaseItems({
      rawItems: pageRaw,
      pageOffset: (currentPage.page - 1) * 50,
      leaderPointsOverride: base.leaderPoints,
      isCompleteLeague: false,
      isFinishedGw,
      nightlyBatchApplied: base.nightlyBatchApplied,
    }).ranked;
  }

  const viewerInCurrentPage =
    viewerManagerId !== null &&
    currentPageRanked.some((r) => r.entry === viewerManagerId);

  let pinnedViewerRow: LiveMiniLeagueStandingItem | null = null;
  let viewerLiveTotal: number | null =
    viewerInCurrentPage && viewerManagerId !== null
      ? (currentPageRanked.find((r) => r.entry === viewerManagerId)
          ?.liveTotalPoints ?? null)
      : null;

  if (viewerManagerId !== null && !viewerInCurrentPage) {
    // Check if viewer is already evaluated on Page 1 (e.g. Top 50 member browsing Page 2)
    const viewerOnPage1 = base.rankedOverall.find(
      (r) => r.entry === viewerManagerId
    );
    if (viewerOnPage1) {
      viewerLiveTotal = viewerOnPage1.liveTotalPoints;
      pinnedViewerRow = materializeStandingItem(
        viewerOnPage1,
        viewerManagerId,
        viewerLiveTotal
      );
    } else if (
      base.startEvent === 1 &&
      viewerEntry &&
      viewerBatch?.picks?.data &&
      exactViewerPreGwTotal !== null &&
      viewerLeagueInfo?.entryRank
    ) {
      // Zero-latency synthesis for startEvent=1 leagues at ANY rank (even #3M+ or #11M!)
      const vPicks = viewerBatch.picks.data;
      const vHit = vPicks.entryHistory?.eventTransfersCost ?? 0;
      const vEval = evaluateSquadLive(
        vPicks,
        livePlayers,
        exactViewerPreGwTotal,
        vHit
      );
      const vCapSlot =
        [...vEval.pitchStarters, ...vEval.benchSlots].find(
          (s) => s.element === vEval.activeCaptainId
        ) ?? null;
      const officialRank = viewerLeagueInfo.entryRank;
      const preGwRank = base.nightlyBatchApplied
        ? viewerLeagueInfo.entryLastRank && viewerLeagueInfo.entryLastRank > 0
          ? viewerLeagueInfo.entryLastRank
          : officialRank
        : officialRank;
      viewerLiveTotal = vEval.liveTotalPoints;
      pinnedViewerRow = {
        entry: viewerManagerId,
        entryName: viewerEntry.teamName || viewerEntry.managerName,
        playerName: viewerEntry.managerName,
        isViewer: true,
        officialRank,
        preGwLeagueRank: preGwRank,
        liveLeagueRank: officialRank,
        leagueRankDelta:
          preGwRank > 0 && officialRank > 0 ? preGwRank - officialRank : 0,
        preGwTotalPoints: exactViewerPreGwTotal,
        liveGrossGwPoints: vEval.grossGwPoints,
        transferHitCost: vEval.transferHitCost,
        liveNetGwPoints: vEval.netGwPoints,
        liveTotalPoints: vEval.liveTotalPoints,
        pointsGapToLeader: vEval.liveTotalPoints - base.leaderPoints,
        pointsGapToViewer: 0,
        activeChip: vEval.activeChip,
        captainId: vEval.activeCaptainId,
        captainName: vCapSlot?.player?.webName ?? null,
        captainPoints: vCapSlot?.multipliedPoints ?? 0,
        viceCaptainActivated: vEval.viceCaptainActivated,
        playedScoringSlots: vEval.playedScoringSlots,
        totalScoringSlots: vEval.totalScoringSlots,
        remainingFixtureAppearances: vEval.remainingFixtureAppearances,
        squad: vEval,
      };
    } else if (viewerLeagueInfo?.entryRank) {
      const viewerPage = Math.max(1, Math.ceil(viewerLeagueInfo.entryRank / 50));
      if (viewerPage !== page && viewerPage <= 50_000) {
        const vPageRes = await readOrFetchClassicLeaguePage(leagueId, viewerPage);
        if (vPageRes.ok) {
          const extRow =
            vPageRes.standings.results.find(
              (r) => r.entry === viewerManagerId
            ) ?? null;
          if (extRow) {
            const vPicksMap = await loadBatchManagerGwPicks(
              [extRow.entry],
              gameweekId,
              isFinishedGw,
              1
            );
            const vBase = buildBaseRowItem({
              row: extRow,
              picks: vPicksMap.get(extRow.entry),
              livePlayers,
              nightlyBatchApplied: base.nightlyBatchApplied,
              exactPreGwTotalOverride:
                base.startEvent === 1 ? exactViewerPreGwTotal : null,
            });
            viewerLiveTotal = vBase.liveTotalPoints;
            const { officialTotal: _omit, ...restBase } = vBase;
            void _omit;
            pinnedViewerRow = {
              ...restBase,
              isViewer: true,
              liveLeagueRank: vBase.officialRank,
              leagueRankDelta:
                vBase.preGwLeagueRank > 0 && vBase.officialRank > 0
                  ? vBase.preGwLeagueRank - vBase.officialRank
                  : 0,
              pointsGapToLeader: vBase.liveTotalPoints - base.leaderPoints,
              pointsGapToViewer: 0,
            };
          }
        }
      }
    }
  }

  const standings = currentPageRanked.map((row) =>
    materializeStandingItem(row, viewerManagerId, viewerLiveTotal)
  );
  const top50Items = base.rankedOverall.map((row) =>
    materializeStandingItem(row, viewerManagerId, viewerLiveTotal)
  );
  const leagueLeader = top50Items[0] ?? null;

  const viewerLeagueRow =
    standings.find((s) => s.isViewer) ?? pinnedViewerRow ?? null;

  const globalGwKing = globalKingBundle?.king ?? null;

  const insights: LiveMiniLeagueInsights = isOverallLeague
    ? buildOfficialOverallInsights({
        gwMeta: globalKingBundle?.gwMeta ?? null,
        totalPlayers: globalKingBundle?.totalPlayers ?? DEFAULT_TOTAL_MANAGERS,
        fallbackAverageScore: gwRow?.averageScore ?? null,
        globalGwKing,
        viewerLeagueRow,
        livePlayers,
        viewerManagerId,
      })
    : buildEmptyLargeLeagueInsights();

  const inPageEntries = new Set(standings.map((s) => s.entry));
  const highlightRivals: LiveMiniLeagueStandingItem[] = [];
  if (
    isOverallLeague &&
    globalGwKing &&
    globalGwKing.standingItem.squad &&
    !inPageEntries.has(globalGwKing.entry) &&
    (viewerManagerId === null || globalGwKing.entry !== viewerManagerId)
  ) {
    highlightRivals.push({
      ...globalGwKing.standingItem,
      pointsGapToViewer:
        viewerLiveTotal !== null
          ? globalGwKing.standingItem.liveTotalPoints - viewerLiveTotal
          : 0,
    });
  }

  const totalMembers =
    viewerLeagueInfo?.rankCount ??
    (isOverallLeague
      ? (globalKingBundle?.gwMeta?.rankedCount ??
        globalKingBundle?.totalPlayers ??
        DEFAULT_TOTAL_MANAGERS)
      : base.totalMembers);
  const totalPages =
    totalMembers !== null ? Math.max(1, Math.ceil(totalMembers / 50)) : null;

  return {
    ok: true,
    needsLiveRefresh: needsBackgroundRefresh,
    data: {
      gameweekId,
      league: {
        id: base.leagueId,
        name: base.leagueName,
        page: currentPage.page,
        hasNext: currentPage.hasNext,
        totalMembers,
        totalPages,
        startEvent: base.startEvent,
        sortMode: "overall",
      },
      standings,
      pinnedViewerRow,
      leagueLeader,
      chaseAboveRow: null,
      highlightRivals,
      insights,
      meta: bundle.meta,
    },
  };
}

/**
 * Loads a Mini-League rival's GW transfer receipt & remaining season chips
 * (all Redis-cached) for Room 2 of the 1v1 Rival Duel dialog.
 */
export async function loadRivalSpyData(
  rivalManagerId: number,
  gameweekId: number
): Promise<{
  transfersReceipt: GwTransfersReceipt;
  seasonChips: SeasonChipsSummary;
} | null> {
  if (!isValidManagerId(rivalManagerId) || gameweekId <= 0) return null;

  const [gameweeks, { bundle }, players, rivalBatch] = await Promise.all([
    loadGameweeksCached(),
    getSmartLiveBundle(gameweekId),
    loadAllLivePlayersMeta(),
    loadManagerBundleWithL1({
      managerId: rivalManagerId,
      gameweekId,
      isFinishedGw: false,
      forceFresh: false,
    }),
  ]);
  void gameweeks;

  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    bundle.data ?? null,
    bundle.meta.updatedAt,
    players
  );
  const activeChip = rivalBatch.picks?.data.activeChip ?? null;
  const hitCost = rivalBatch.picks?.data.entryHistory?.eventTransfersCost ?? 0;

  return {
    transfersReceipt: buildGwTransfersReceipt({
      transfers: rivalBatch.transfers,
      gameweekId,
      activeChip,
      hitCost,
      livePlayers,
    }),
    seasonChips: buildSeasonChipsSummary(rivalBatch.history, gameweekId),
  };
}

const liveTickMemoryCache = new MemoryLruCache<LiveTickSnapshotV1>(
  "live:tick-snap:l1",
  6
);

const CANONICAL_NEAR_BAND_RANKS: readonly number[] = [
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

function computeNearBandFromPreEval(
  centerRank: number,
  cohort: GwCohortSnapshot,
  preEval: PreEvaluatedGlobalCohort
): TickNearBand {
  const localNearRpp = estimateLocalRanksPerPoint(centerRank, cohort.strata);
  const maxDist =
    centerRank >= 9_500_000
      ? Math.max(250_000, localNearRpp * 45)
      : Math.max(250, centerRank) * (centerRank < 15_000 ? 0.45 : 0.3);
  const sigma = Math.max(100, maxDist * 0.5);
  const stratumByIdx = new Map(cohort.strata.map((s) => [s.index, s]));

  const eoAgg = new Map<
    number,
    { multSum: number; ownSum: number; capSum: number }
  >();
  let wTotal = 0;
  let netSum = 0;
  let capSum = 0;
  const chipW = { wildcard: 0, freehit: 0, bboost: 0, "3xc": 0 };

  for (const item of preEval.evaluatedSquads) {
    const preRank = Math.max(1, item.sq.preGwRank);
    const absDist = Math.abs(preRank - centerRank);
    if (absDist > maxDist) continue;
    const stMeta = stratumByIdx.get(item.sq.stratumIndex);
    const stLen = Math.max(
      1,
      preEval.byStratum.get(item.sq.stratumIndex)?.length ?? 1
    );
    const htW = stMeta ? stMeta.weight / stLen : 1;
    const nearW = htW * Math.exp(-0.5 * (absDist / sigma) ** 2);
    wTotal += nearW;
    netSum += item.ev.postSubsNetGw * nearW;
    capSum += item.ev.captainContribution * nearW;
    if (item.sq.chip && item.sq.chip in chipW) {
      chipW[item.sq.chip] += nearW;
    }
    for (const [elId, mult] of item.ev.activeMultipliers) {
      const cur = eoAgg.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
      cur.multSum += mult * nearW;
      cur.ownSum += nearW;
      if (mult >= 2) cur.capSum += nearW;
      eoAgg.set(elId, cur);
    }
  }

  const eo: Record<number, TickEoTriple> = {};
  if (wTotal > 0) {
    for (const [elId, agg] of eoAgg.entries()) {
      const eoT = Math.round((agg.multSum / wTotal) * 1000);
      const ownT = Math.round((agg.ownSum / wTotal) * 1000);
      const capT = Math.round((agg.capSum / wTotal) * 1000);
      if (eoT >= 5 || ownT >= 5) {
        eo[elId] = [eoT, ownT, capT];
      }
    }
  }

  return {
    centerRank,
    avgNet:
      wTotal > 0
        ? Math.round((netSum / wTotal) * 10) / 10
        : preEval.overallAverageNet,
    capAvg:
      wTotal > 0 ? Math.round((capSum / wTotal) * 10) / 10 : preEval.overallCapAvg,
    chips:
      wTotal > 0
        ? {
            wildcardPct: Math.round((chipW.wildcard / wTotal) * 1000) / 10,
            freehitPct: Math.round((chipW.freehit / wTotal) * 1000) / 10,
            bboostPct: Math.round((chipW.bboost / wTotal) * 1000) / 10,
            tripleCapPct: Math.round((chipW["3xc"] / wTotal) * 1000) / 10,
          }
        : { wildcardPct: 0, freehitPct: 0, bboostPct: 0, tripleCapPct: 0 },
    eo,
  };
}

/**
 * Builds (or serves from L1/R2/Redis) the globally shareable `LiveTickSnapshotV1`
 * (~25-35 KB gzipped) used by all clients for `< 2ms` browser-side live rank,
 * pitch, match-impact, and mini-league recomputation.
 *
 * When the standalone Hetzner Engine has published a fresher `source: "engine"`
 * tick to Cloudflare R2 (`<= 120s` old during live play), serves it directly!
 */
export async function buildLiveTickSnapshot(
  requestedGw?: number | null,
  options: { forceFresh?: boolean; publishToR2?: boolean } = {}
): Promise<
  | {
      ok: true;
      tick: LiveTickSnapshotV1;
      needsLiveRefresh: boolean;
      needsFullCohortBuild: boolean;
      needsPopularTransfersWarm: boolean;
    }
  | { ok: false; reason: "unavailable" }
  | { ok: false; reason: "gameweek_updating"; gameweekId: number }
> {
  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  const gameweekId =
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    activeGwId !== null &&
    requestedGw <= activeGwId
      ? requestedGw
      : activeGwId;

  if (!gameweekId) return { ok: false, reason: "unavailable" };

  if (gameweekId === activeGwId) {
    const upd = await checkGameweekUpdatingState(gameweekId);
    if (upd.isUpdating) {
      return { ok: false, reason: "gameweek_updating", gameweekId };
    }
  }

  // Prefer fresh standalone Hetzner Engine snapshot on R2 even on `forceFresh`
  // (bypasses L1 cache to pull the latest 150k-squad tick without downgrading to fallback).
  const r2Tick = await getFreshHetznerR2Tick(
    gameweekId,
    Boolean(options.forceFresh)
  );
  if (r2Tick) {
    const overlaid = await overlayPopularPairsOnTick(gameweekId, r2Tick);
    return {
      ok: true,
      tick: overlaid.tick,
      needsLiveRefresh: false,
      needsFullCohortBuild: false,
      needsPopularTransfersWarm: overlaid.needsWarm,
    };
  }

  const activeGwRef = gameweeks.find((gw) => gw.id === gameweekId) ?? null;

  const [
    { bundle, needsBackgroundRefresh },
    players,
    cohortState,
    cachedPopularPairs,
  ] = await Promise.all([
    getSmartLiveBundle(gameweekId, { forceFresh: Boolean(options.forceFresh) }),
    loadAllLivePlayersMeta(),
    getOrLoadGwCohort(gameweekId),
    readCachedPopularPairs(gameweekId),
  ]);

  const liveBundle = bundle.data ?? null;
  const bundleStamp = bundle.meta.updatedAt ?? new Date().toISOString();
  const cohort = cohortState.cohort;

  const memKey = `${gameweekId}:${bundleStamp}:${cohort?.builtAt ?? "none"}:${cachedPopularPairs?.pairs.length ?? 0}`;
  if (!options.forceFresh) {
    const memHit = liveTickMemoryCache.get(memKey);
    if (memHit) {
      return {
        ok: true,
        tick: memHit,
        needsLiveRefresh: needsBackgroundRefresh,
        needsFullCohortBuild:
          cohort === null || cohortState.needsFullUpgrade,
        needsPopularTransfersWarm: gameweekId > 1 && !cachedPopularPairs,
      };
    }
  }

  const livePlayers = getCachedLivePlayerMap(
    gameweekId,
    liveBundle,
    bundleStamp,
    players
  );
  const { teams, tuples: playerTuples } = encodeTickPlayers(players);
  const liveElements = encodeTickLiveElements(liveBundle);
  const totalManagers = cohort?.totalManagers ?? DEFAULT_TOTAL_MANAGERS;

  let rankAnchors: Array<[number, number, number]> = [];
  let stratumShifts: TickStratumShiftTuple[] = [];
  let gwRankCurve: Array<[number, number]> = [];
  let preSubsGwRankCurve: Array<[number, number]> = [];
  const top10kEo: Record<number, TickEoTriple> = {};
  let nearBands: TickNearBand[] = [];
  let officialTableHasAutoSubs = false;
  let top10kAverageNet = activeGwRef?.averageScore ?? 0;
  let preSubsTop10kAverageNet = top10kAverageNet;
  let eliteAverageNet = top10kAverageNet;
  let overallAverageNet = activeGwRef?.averageScore ?? 0;
  let preSubsOverallAvgGross = overallAverageNet;
  let postSubsOverallAvgGross = overallAverageNet;
  let top10kCapAvg = 12;
  let eliteCapAvg = 14;
  let overallCapAvg = 8;
  let chipUsageTop10k: TierChipUsage = {
    wildcardPct: 0,
    freehitPct: 0,
    bboostPct: 0,
    tripleCapPct: 0,
  };

  if (cohort && cohort.squads.length > 0) {
    const preEval = getPreEvaluatedGlobalCohort(cohort, livePlayers, bundleStamp);
    rankAnchors = preEval.baseRawAnchors.map((a) => [
      a.rank,
      a.preSubsScore,
      a.postSubsScore,
    ]);
    stratumShifts = preEval.stratumRawShifts.map((s) => [
      s.logRank,
      s.count,
      s.meanPreShift,
      s.meanPostShift,
    ]);

    // Precompute O(log N) Post-Subs & Pre-Subs GW Rank curves for net GW scores `-10..170`
    gwRankCurve = [];
    preSubsGwRankCurve = [];
    for (let sc = -10; sc <= 170; sc += 1) {
      let strictlyAbove = 0;
      let preStrictlyAbove = 0;
      for (const st of cohort.strata) {
        const sortedNets = preEval.stratumSortedPostNetGws.get(st.index);
        if (sortedNets && sortedNets.length > 0) {
          const above = countStrictlyAboveSorted(sortedNets, sc);
          strictlyAbove += st.weight * (above / sortedNets.length);
        }
        const sortedPreNets = preEval.stratumSortedPreNetGws.get(st.index);
        if (sortedPreNets && sortedPreNets.length > 0) {
          const preAbove = countStrictlyAboveSorted(sortedPreNets, sc);
          preStrictlyAbove += st.weight * (preAbove / sortedPreNets.length);
        }
      }
      gwRankCurve.push([
        sc,
        Math.max(1, Math.min(totalManagers, 1 + Math.round(strictlyAbove))),
      ]);
      preSubsGwRankCurve.push([
        sc,
        Math.max(1, Math.min(totalManagers, 1 + Math.round(preStrictlyAbove))),
      ]);
    }

    for (const [elId, stat] of preEval.normalizedTop10k.entries()) {
      const eoT = Math.round(stat.eoFraction * 1000);
      const ownT = Math.round(stat.ownershipFraction * 1000);
      const capT = Math.round(stat.captainFraction * 1000);
      if (eoT >= 5 || ownT >= 5) {
        top10kEo[elId] = [eoT, ownT, capT];
      }
    }

    nearBands = CANONICAL_NEAR_BAND_RANKS.filter(
      (r) => r < totalManagers
    ).map((r) => computeNearBandFromPreEval(r, cohort, preEval));

    officialTableHasAutoSubs = preEval.officialTableHasAutoSubs;
    top10kAverageNet = preEval.top10kAverageNet;
    preSubsTop10kAverageNet = preEval.preSubsTop10kAverageNet;
    eliteAverageNet = preEval.eliteAverageNet;
    const calibratedFallbackOverall =
      preEval.overallWeightSum > 0
        ? calibrateLiveOverallAverages({
            rawNet: preEval.overallAverageNet,
            rawPreGross: preEval.preSubsOverallAvgGross,
            rawPostGross: preEval.postSubsOverallAvgGross,
            cohortBatchAvgGross: preEval.cohortBatchAvgGross,
            nightlyBatchApplied: cohort.nightlyBatchApplied,
            officialTableHasAutoSubs: preEval.officialTableHasAutoSubs,
            officialAverageGross: activeGwRef?.averageScore ?? null,
          })
        : null;
    overallAverageNet =
      calibratedFallbackOverall?.overallAverageNet ?? preEval.overallAverageNet;
    preSubsOverallAvgGross =
      calibratedFallbackOverall?.preSubsOverallAvgGross ??
      preEval.preSubsOverallAvgGross;
    postSubsOverallAvgGross =
      calibratedFallbackOverall?.postSubsOverallAvgGross ??
      preEval.postSubsOverallAvgGross;
    top10kCapAvg = preEval.top10kCapAvg;
    eliteCapAvg = preEval.eliteCapAvg;
    overallCapAvg = preEval.overallCapAvg;
    chipUsageTop10k = preEval.chipUsageTop10k;
  }

  const tick: LiveTickSnapshotV1 = {
    v: LIVE_TICK_SCHEMA_VERSION,
    gw: gameweekId,
    updatedAt: bundleStamp,
    source: "fallback",
    cohortSize: cohort?.squads.length ?? 0,
    top10kExact: false,
    totalManagers,
    nightlyBatchApplied: cohort?.nightlyBatchApplied ?? true,
    officialTableHasAutoSubs,
    allFinished: Boolean(liveBundle?.allFinished),
    allBonusConfirmed: Boolean(liveBundle?.allBonusConfirmed),
    officialGwFinalized: Boolean(
      activeGwRef?.finished && activeGwRef?.dataChecked
    ),
    overallAverageGross: activeGwRef?.averageScore ?? null,
    overallAverageNet,
    preSubsOverallAvgGross,
    postSubsOverallAvgGross,
    top10kAverageNet,
    preSubsTop10kAverageNet,
    eliteAverageNet,
    top10kCapAvg,
    eliteCapAvg,
    overallCapAvg,
    chipUsageTop10k,
    rankAnchors,
    stratumShifts,
    gwRankCurve,
    preSubsGwRankCurve,
    teams,
    players: playerTuples,
    fixtures: liveBundle?.fixtures ?? [],
    liveElements,
    top10kEo,
    nearBands,
    popularPairs: (cachedPopularPairs?.pairs ?? []).map((p) => [
      p.outId,
      p.inId,
      p.pct,
    ]),
  };

  const isImmutable = tick.allFinished && tick.allBonusConfirmed;
  liveTickMemoryCache.set(memKey, tick, isImmutable ? 120_000 : 12_000);

  if (options.publishToR2 && isR2Configured()) {
    const cacheControl = isImmutable
      ? "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400"
      : "public, max-age=15, s-maxage=15, stale-while-revalidate=30";
    void putR2Json(R2_KEYS.liveTick(gameweekId), tick, {
      cacheControl,
      gzip: true,
    });
  }

  return {
    ok: true,
    tick,
    needsLiveRefresh: needsBackgroundRefresh,
    needsFullCohortBuild: cohort === null || cohortState.needsFullUpgrade,
    needsPopularTransfersWarm: gameweekId > 1 && !cachedPopularPairs,
  };
}

/**
 * Loads the manager's immutable Gameweek static bundle (`ManagerStaticBundleV1`)
 * fetched ONCE per GW/session so browser live polls never touch `/api/live/manager`.
 * Also persists a compact copy to Cloudflare R2 (`7d` cache) when configured.
 */
export async function loadManagerStaticBundle(
  managerId: number,
  requestedGw?: number | null,
  options: { forceFresh?: boolean } = {}
): Promise<
  | { ok: true; bundle: ManagerStaticBundleV1; gameweeks: GameweekRef[] }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
  | { ok: false; reason: "gameweek_updating"; gameweekId: number }
> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const gameweeks = await loadGameweeksCached();
  const activeGwId = resolveActiveLiveGameweekId(gameweeks);
  const gameweekId =
    requestedGw &&
    Number.isInteger(requestedGw) &&
    requestedGw > 0 &&
    activeGwId !== null &&
    requestedGw <= activeGwId
      ? requestedGw
      : activeGwId;
  if (!gameweekId) return { ok: false, reason: "unavailable" };

  const activeGwRef = gameweeks.find((gw) => gw.id === gameweekId) ?? null;
  const isFinishedGw = Boolean(activeGwRef?.finished);

  if (gameweekId === activeGwId && !isFinishedGw) {
    const upd = await checkGameweekUpdatingState(gameweekId);
    if (upd.isUpdating) {
      return { ok: false, reason: "gameweek_updating", gameweekId };
    }
  }

  const managerBatch = await loadManagerBundleWithL1({
    managerId,
    gameweekId,
    isFinishedGw,
    forceFresh: Boolean(options.forceFresh),
  });

  if (!managerBatch.entry) return { ok: false, reason: "not_found" };
  if (managerBatch.picks?.isProjected) {
    return { ok: false, reason: "gameweek_updating", gameweekId };
  }
  if (!managerBatch.picks?.data) return { ok: false, reason: "unavailable" };

  const entry = managerBatch.entry;
  const history = managerBatch.history;
  const transfers = managerBatch.transfers;
  const picks = managerBatch.picks.data;

  const prevHistoryRow = history?.current
    .filter((r) => r.event < gameweekId)
    .at(-1);
  const currentHistoryRow = history?.current.find(
    (r) => r.event === gameweekId
  );

  const preGwTotalPoints = prevHistoryRow
    ? prevHistoryRow.totalPoints
    : picks.entryHistory
      ? Math.max(
          0,
          picks.entryHistory.totalPoints -
            picks.entryHistory.points +
            picks.entryHistory.eventTransfersCost
        )
      : 0;

  const overallLeagueMeta = (entry.classicLeagues ?? []).find(
    (l) => l.id === FPL_OVERALL_LEAGUE_ID
  );
  const preGwRank = resolvePreGwRankFallback({
    gameweekId,
    prevHistoryRank: prevHistoryRow?.overallRank ?? null,
    picks,
    preGwTotalPoints,
    overallLeague: overallLeagueMeta,
  });
  const hitCost =
    picks.entryHistory?.eventTransfersCost ??
    currentHistoryRow?.transfersCost ??
    0;

  const staticBundle: ManagerStaticBundleV1 = {
    v: 1,
    gameweekId,
    fetchedAt: new Date().toISOString(),
    manager: {
      id: entry.id,
      managerName: entry.managerName,
      teamName: entry.teamName,
      countryName: entry.countryName,
      countryIso: entry.countryIso,
      favouriteTeamId: entry.favouriteTeamId ?? null,
      teamValueTenths: entry.teamValue ?? null,
      bankTenths: entry.bank ?? null,
    },
    picks,
    transfers,
    history,
    leagues: sortClassicLeaguesForUi(entry.classicLeagues ?? []),
    preGwTotalPoints,
    preGwRank,
    hitCost,
    exactPreGwPageRow: null,
    officialOverallPoints: entry.overallPoints ?? null,
    officialOverallRank:
      entry.overallRank ?? overallLeagueMeta?.entryRank ?? null,
    officialEntryFetchedAt: managerBatch.entryFetchedAt ?? null,
  };

  // Never persist an incomplete bundle (`history: null`) to R2 so transient
  // upstream FPL hiccups can never poison CDN/browser polls with `preGwRank: null`.
  if (isR2Configured() && history !== null) {
    void putR2Json(R2_KEYS.managerStatic(gameweekId, managerId), staticBundle, {
      cacheControl: "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      gzip: true,
    });
  }

  return {
    ok: true,
    bundle: staticBundle,
    gameweeks: gameweeks.filter(
      (gw) => activeGwId === null || gw.id <= activeGwId
    ),
  };
}

export { compareViewerWithRival };
