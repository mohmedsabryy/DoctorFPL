import { Prisma } from "@prisma/client";
import {
  fetchBootstrap,
  fetchClassicLeagueStandings,
  fetchManagerHistory,
  isValidManagerId,
  type FplClassicLeagueStandingRow,
  type FplManagerClassicLeague,
  type FplManagerPicks,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import {
  buildLivePlayerMap,
  compareViewerWithRival,
  computeEoBreakdown,
  evaluateCompactCohortSquad,
  evaluateSquadLive,
  type CompactCohortSquad,
  type EoBreakdownResult,
  type EvaluatedSquadLive,
  type LivePlayerMeta,
  type LivePlayerRuntime,
} from "@/lib/live-scoring";
import {
  loadBatchManagerGwPicks,
  loadManagerEntryWithLeagues,
  loadManagerGwPicks,
  loadManagerHistory,
} from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import type { FplPositionId } from "@/lib/fpl-rules";
import { cachedRead, TAGS } from "./cache";
import { queryGameweeks, type GameweekRef } from "./fixtures";
import type { FreshMeta } from "./freshness";
import {
  getSmartLiveBundle,
  type LiveGwBundle,
  type ProjectedFixture,
} from "./live-matchday";

const FPL_OVERALL_LEAGUE_ID = 314;
const DEFAULT_TOTAL_MANAGERS = 11_350_000;
const COHORT_SNAPSHOT_PREFIX = "live-cohort/v1/gw/";
const COHORT_BUILD_LOCK_SECONDS = 30;

/**
 * 20 stratified pages across Official FPL's Overall League (`314`), spanning
 * `#1` -> `Top 10k` (dense 6 strata) -> `100k` -> `500k` -> `1M` -> `9.5M`.
 */
const COHORT_PAGE_SPECS: ReadonlyArray<{
  page: number;
  sampleCount: number;
}> = [
  { page: 1, sampleCount: 18 },
  { page: 6, sampleCount: 16 },
  { page: 20, sampleCount: 18 },
  { page: 60, sampleCount: 18 },
  { page: 120, sampleCount: 18 },
  { page: 200, sampleCount: 20 },
  { page: 500, sampleCount: 16 },
  { page: 1000, sampleCount: 16 },
  { page: 2000, sampleCount: 16 },
  { page: 4000, sampleCount: 14 },
  { page: 7000, sampleCount: 14 },
  { page: 10000, sampleCount: 14 },
  { page: 15000, sampleCount: 13 },
  { page: 20000, sampleCount: 14 },
  { page: 30000, sampleCount: 12 },
  { page: 45000, sampleCount: 12 },
  { page: 70000, sampleCount: 11 },
  { page: 100000, sampleCount: 10 },
  { page: 140000, sampleCount: 10 },
  { page: 190000, sampleCount: 10 },
];

export type CohortStratumMeta = {
  index: number;
  page: number;
  centerRank: number;
  weight: number;
  isTop10k: boolean;
};

export type GwCohortSnapshot = {
  version: 1;
  gameweekId: number;
  totalManagers: number;
  nightlyBatchApplied: boolean;
  builtAt: string;
  strata: CohortStratumMeta[];
  squads: CompactCohortSquad[];
};

export type LiveRankIntelligence = {
  preGwRank: number | null;
  estimatedLiveRank: number;
  /** Positive = Green Arrow (improved rank); Negative = Red Arrow (dropped). */
  rankDelta: number | null;
  rankDeltaPercent: number | null;
  safetyScore: number;
  /** `netGwPoints - safetyScore`: >= 0 means holding/gaining rank. */
  safetyDelta: number;
  top10kAverageNet: number;
  nearRankAverageNet: number;
  overallAverageGross: number | null;
  totalManagers: number;
  cohortSampleSize: number;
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
  kickoffTime: string | null;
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
  rank: LiveRankIntelligence;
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
  /** Positive = moved up in Mini-League; Negative = moved down. */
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

export type LiveMiniLeaguePayload = {
  gameweekId: number;
  league: {
    id: number;
    name: string;
    page: number;
    hasNext: boolean;
  };
  standings: LiveMiniLeagueStandingItem[];
  pinnedViewerRow: LiveMiniLeagueStandingItem | null;
  meta: FreshMeta;
};

/**
 * Resolves the active Gameweek for `/live`:
 * Always selects the latest Gameweek whose deadline has already locked
 * (`deadlineTime <= nowMs`), keeping that GW active even after `finished && dataChecked`
 * until the next Gameweek's deadline locks.
 */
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

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    webName: r.webName,
    teamId: r.teamId,
    teamCode: r.team.code,
    teamShort: r.team.shortName,
    positionId: asPosId(r.positionId),
    positionShort: r.position.shortName,
    nowCost: r.nowCost,
    selectedByPercent: r.selectedByPercent ? Number(r.selectedByPercent.toString()) : 0,
    status: r.status,
  }));
}

const cachedAllLivePlayersMeta = cachedRead(
  queryAllLivePlayersMeta,
  ["live", "all-players-meta-v1"],
  { revalidate: 300, tags: [TAGS.bootstrap] }
);

async function loadAllLivePlayersMeta(): Promise<LivePlayerMeta[]> {
  try {
    return await cachedAllLivePlayersMeta();
  } catch {
    return queryAllLivePlayersMeta();
  }
}

/**
 * Standard normal CDF approximation (Abramowitz & Stegun 7.1.26, max error 1.5e-7)
 * used for smooth within-stratum integer score interpolation.
 */
function normalCdf(z: number): number {
  if (z <= -8) return 0;
  if (z >= 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t -
      0.284496736) *
      t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function computeStratumWeights(
  pages: ReadonlyArray<{ index: number; page: number; centerRank: number }>,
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
      centerRank: item.centerRank,
      weight,
      isTop10k: item.page <= 200,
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

async function detectTotalManagersFromBootstrap(): Promise<number> {
  const boot = await fetchBootstrap();
  if (boot.ok) {
    const raw = (boot.data as unknown as Record<string, unknown>).total_players;
    if (typeof raw === "number" && raw > 100_000) {
      return raw;
    }
  }
  return DEFAULT_TOTAL_MANAGERS;
}

/**
 * Builds the Gameweek Stratified Cohort Snapshot from Official FPL League `314`,
 * persists it in both Upstash Redis and Neon `RawFplSnapshot` (`live-cohort/v1/gw/{gw}`).
 */
export async function buildAndPersistGwCohort(
  gameweekId: number,
  options: { fastMode?: boolean } = {}
): Promise<GwCohortSnapshot | null> {
  const specs = options.fastMode
    ? COHORT_PAGE_SPECS.filter((_, idx) => idx % 2 === 0 || idx < 4)
    : COHORT_PAGE_SPECS;

  const [totalManagers, pageResponses] = await Promise.all([
    detectTotalManagersFromBootstrap(),
    Promise.all(
      specs.map(async (spec, idx) => {
        const res = await fetchClassicLeagueStandings(
          FPL_OVERALL_LEAGUE_ID,
          spec.page
        );
        return {
          specIndex: idx,
          page: spec.page,
          sampleCount: spec.sampleCount,
          rows: res.ok ? res.standings.results : [],
        };
      })
    ),
  ]);

  const validPages = pageResponses.filter((p) => p.rows.length > 0);
  if (validPages.length < 4) return null;

  const strataCenters = validPages.map((vp, idx) => {
    const firstRank = vp.rows[0]?.rankSort || (vp.page - 1) * 50 + 1;
    const lastRank = vp.rows.at(-1)?.rankSort || vp.page * 50;
    const centerRank = Math.max(1, Math.round((firstRank + lastRank) / 2));
    return {
      index: idx,
      page: vp.page,
      centerRank,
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
      centerRank: s.centerRank,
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
    20
  );

  // Calibrate exact `nightlyBatchApplied` flag using 1 history lookup on anchor entry
  let nightlyBatchApplied = allSampledRows.some((x) => x.row.eventTotal > 0);
  if (!nightlyBatchApplied && allSampledRows.length > 0) {
    const anchor =
      allSampledRows.find((x) => {
        const p = picksMap.get(x.row.entry);
        return (p?.entryHistory?.eventTransfersCost ?? 0) > 0;
      }) ?? allSampledRows[0]!;

    const anchorHistory = await fetchManagerHistory(anchor.row.entry);
    if (anchorHistory.ok) {
      const prevRow = anchorHistory.history.current
        .filter((r) => r.event < gameweekId)
        .at(-1);
      const prevTotal = prevRow?.totalPoints ?? 0;
      const anchorCost =
        picksMap.get(anchor.row.entry)?.entryHistory?.eventTransfersCost ?? 0;
      const diffIfApplied = Math.abs(
        anchor.row.total - anchor.row.eventTotal + anchorCost - prevTotal
      );
      const diffIfNotApplied = Math.abs(anchor.row.total - prevTotal);
      nightlyBatchApplied = diffIfApplied < diffIfNotApplied;
    }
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
    const cap = picks.picks.find((p) => p.isCaptain)?.element ?? picks.picks[0]!.element;
    const vice =
      picks.picks.find((p) => p.isViceCaptain)?.element ?? picks.picks[1]!.element;

    squads.push({
      entry: item.row.entry,
      stratumIndex: item.stratumIndex,
      preGwTotal,
      preGwRank: item.row.lastRank > 0 ? item.row.lastRank : item.row.rank,
      hitCost,
      chip: picks.activeChip,
      captainId: cap,
      viceId: vice,
      elements: picks.picks.map((p) => p.element),
    });
  }

  if (squads.length < 40) return null;

  const snapshot: GwCohortSnapshot = {
    version: 1,
    gameweekId,
    totalManagers,
    nightlyBatchApplied,
    builtAt: new Date().toISOString(),
    strata,
    squads,
  };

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
    rec.version === 1 &&
    typeof rec.gameweekId === "number" &&
    Array.isArray(rec.strata) &&
    Array.isArray(rec.squads) &&
    rec.squads.length > 0
  );
}

/**
 * Reads the Gameweek Cohort Snapshot from Redis -> Postgres `RawFplSnapshot` ->
 * or builds a fast initial cohort immediately and schedules full enrichment.
 */
export async function getOrLoadGwCohort(gameweekId: number): Promise<{
  cohort: GwCohortSnapshot | null;
  needsFullUpgrade: boolean;
}> {
  const cached = await cacheGet<GwCohortSnapshot>(
    CACHE_KEYS.liveCohort(gameweekId)
  );
  if (cached && isCohortSnapshot(cached.value)) {
    const isFull = cached.value.strata.length >= 16;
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
  gameweekId: number
): Promise<void> {
  const locked = await tryAcquireLock(
    `${CACHE_KEYS.liveCohortBuildLock(gameweekId)}:full`,
    60
  );
  if (!locked) return;
  await buildAndPersistGwCohort(gameweekId, { fastMode: false });
}

type EvaluatedStratumStats = {
  meta: CohortStratumMeta;
  preScores: number[];
  liveScores: number[];
  netGwScores: number[];
  preSigma: number;
  liveSigma: number;
};

function computeSampleSigma(values: readonly number[]): number {
  if (values.length <= 1) return 2.0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) /
    (values.length - 1);
  return Math.max(1.5, Math.min(8.0, 0.35 * Math.sqrt(variance)));
}

function evaluateRankAtScore(
  score: number,
  strataStats: readonly EvaluatedStratumStats[],
  mode: "pre" | "live",
  totalManagers: number
): number {
  if (strataStats.length === 0) return Math.round(totalManagers / 2);

  // Continuity tie-group top-of-tie adjustment (+0.45 matches Official FPL tie rule)
  const threshold = score + 0.45;
  let strictAboveCount = 0;

  for (const st of strataStats) {
    const arr = mode === "live" ? st.liveScores : st.preScores;
    const sigma = mode === "live" ? st.liveSigma : st.preSigma;
    if (arr.length === 0) continue;

    let probAbove = 0;
    for (const val of arr) {
      probAbove += normalCdf((val - threshold) / sigma);
    }
    probAbove /= arr.length;
    strictAboveCount += st.meta.weight * probAbove;
  }

  const rawRank = 1 + Math.round(strictAboveCount);
  return Math.max(1, Math.min(totalManagers, rawRank));
}

function invertScoreForTargetRank(
  targetRank: number,
  strataStats: readonly EvaluatedStratumStats[],
  mode: "pre" | "live",
  totalManagers: number
): number {
  let lo = -50;
  let hi = 4000;
  for (let iter = 0; iter < 32; iter += 1) {
    const mid = (lo + hi) / 2;
    const r = evaluateRankAtScore(mid, strataStats, mode, totalManagers);
    if (r > targetRank) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Evaluates Baseline-Anchored Stratified Live Rank, Exact Safety Score,
 * Top-10k EO, and Gaussian Rank-Neighborhood EO in ~3ms.
 */
export function computeLiveRankIntelligence(params: {
  userPreGwRank: number | null;
  userPreGwTotal: number;
  userEval: EvaluatedSquadLive;
  cohort: GwCohortSnapshot | null;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  overallAverageGross: number | null;
  fallbackTotalManagers?: number;
}): LiveRankIntelligence {
  const {
    userPreGwRank,
    userPreGwTotal,
    userEval,
    cohort,
    livePlayers,
    overallAverageGross,
    fallbackTotalManagers = DEFAULT_TOTAL_MANAGERS,
  } = params;

  if (!cohort || cohort.squads.length === 0) {
    const emptyMap = new Map<
      number,
      { eoFraction: number; ownershipFraction: number; captainFraction: number }
    >();
    const fallbackEo = computeEoBreakdown(userEval, emptyMap, livePlayers);
    const avgNet = overallAverageGross ?? userEval.netGwPoints;
    const safetyDelta = userEval.netGwPoints - avgNet;
    const baseRank = userPreGwRank ?? Math.round(fallbackTotalManagers * 0.25);

    return {
      preGwRank: userPreGwRank,
      estimatedLiveRank: baseRank,
      rankDelta: userPreGwRank !== null ? 0 : null,
      rankDeltaPercent: userPreGwRank !== null ? 0 : null,
      safetyScore: avgNet,
      safetyDelta,
      top10kAverageNet: avgNet,
      nearRankAverageNet: avgNet,
      overallAverageGross,
      totalManagers: fallbackTotalManagers,
      cohortSampleSize: 0,
      eoNearRank: fallbackEo,
      eoTop10k: fallbackEo,
    };
  }

  const totalManagers = cohort.totalManagers || fallbackTotalManagers;
  const byStratum = new Map<
    number,
    Array<{
      squad: CompactCohortSquad;
      netGw: number;
      liveTotal: number;
      activeMultipliers: Array<[number, number]>;
    }>
  >();

  for (const sq of cohort.squads) {
    const ev = evaluateCompactCohortSquad(sq, livePlayers);
    const list = byStratum.get(sq.stratumIndex) ?? [];
    list.push({
      squad: sq,
      netGw: ev.netGwPoints,
      liveTotal: ev.liveTotalPoints,
      activeMultipliers: ev.activeMultipliers,
    });
    byStratum.set(sq.stratumIndex, list);
  }

  const strataStats: EvaluatedStratumStats[] = [];
  for (const meta of cohort.strata) {
    const items = byStratum.get(meta.index) ?? [];
    if (items.length === 0) continue;
    const preScores = items.map((x) => x.squad.preGwTotal);
    const liveScores = items.map((x) => x.liveTotal);
    const netGwScores = items.map((x) => x.netGw);

    strataStats.push({
      meta,
      preScores,
      liveScores,
      netGwScores,
      preSigma: computeSampleSigma(preScores),
      liveSigma: computeSampleSigma(liveScores),
    });
  }

  // Pre-kickoff anchor: only applies before matches start so t=0 has 0 drift;
  // once matches are underway, the pure Horvitz-Thompson live empirical CDF is unbiased.
  const anyMatchStarted = Array.from(livePlayers.values()).some(
    (rt) => rt.startedFixtures > 0
  );
  let baselineScoreOffset = 0;
  if (!anyMatchStarted && userPreGwRank !== null && userPreGwRank > 0) {
    const impliedPreScore = invertScoreForTargetRank(
      userPreGwRank,
      strataStats,
      "pre",
      totalManagers
    );
    const rawOffset = impliedPreScore - userPreGwTotal;
    baselineScoreOffset = Math.max(-3.0, Math.min(3.0, rawOffset));
  }

  const anchoredLiveScore = userEval.liveTotalPoints + baselineScoreOffset;
  const estimatedLiveRank = evaluateRankAtScore(
    anchoredLiveScore,
    strataStats,
    "live",
    totalManagers
  );

  // Safety Score: exact net GW score required so live rank <= preGwRank
  let safetyScore = overallAverageGross ?? 0;
  if (userPreGwRank !== null && userPreGwRank > 0) {
    const targetLiveTotal = invertScoreForTargetRank(
      userPreGwRank,
      strataStats,
      "live",
      totalManagers
    );
    safetyScore = Math.round(
      targetLiveTotal - baselineScoreOffset - userPreGwTotal
    );
  } else {
    const midScore = invertScoreForTargetRank(
      estimatedLiveRank,
      strataStats,
      "live",
      totalManagers
    );
    safetyScore = Math.round(midScore - userPreGwTotal);
  }

  const rankDelta =
    userPreGwRank !== null ? userPreGwRank - estimatedLiveRank : null;
  const rankDeltaPercent =
    userPreGwRank !== null && userPreGwRank > 0 && rankDelta !== null
      ? Math.round((rankDelta / userPreGwRank) * 1000) / 10
      : null;

  // Compute Top 10k EO & Average Net Points
  const top10kMap = new Map<
    number,
    { multSum: number; ownSum: number; capSum: number }
  >();
  let top10kWeightTotal = 0;
  let top10kNetWeightedSum = 0;

  // Compute Near-My-Rank EO & Average Net Points via Gaussian kernel in log10(rank)
  const targetRankForEo = userPreGwRank ?? estimatedLiveRank;
  const targetLogRank = Math.log10(Math.max(50, targetRankForEo));
  const nearMap = new Map<
    number,
    { multSum: number; ownSum: number; capSum: number }
  >();
  let nearWeightTotal = 0;
  let nearNetWeightedSum = 0;

  for (const meta of cohort.strata) {
    const items = byStratum.get(meta.index) ?? [];
    if (items.length === 0) continue;

    // Top 10k aggregation (weighted proportionally by stratum width inside Top 10k)
    if (meta.isTop10k) {
      const perSquadWeight = meta.weight / items.length;
      for (const item of items) {
        top10kWeightTotal += perSquadWeight;
        top10kNetWeightedSum += item.netGw * perSquadWeight;
        for (const [elId, mult] of item.activeMultipliers) {
          const cur = top10kMap.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
          cur.multSum += mult * perSquadWeight;
          cur.ownSum += perSquadWeight;
          if (mult >= 2) cur.capSum += perSquadWeight;
          top10kMap.set(elId, cur);
        }
      }
    }

    // Near-Rank Gaussian kernel (bandwidth 0.42 in log10 rank -> focuses tightly around user's tier)
    const distLog = (Math.log10(Math.max(50, meta.centerRank)) - targetLogRank) / 0.42;
    const kernelWeight = Math.exp(-0.5 * distLog * distLog);
    const perSquadNearWeight = kernelWeight / items.length;

    for (const item of items) {
      nearWeightTotal += perSquadNearWeight;
      nearNetWeightedSum += item.netGw * perSquadNearWeight;
      for (const [elId, mult] of item.activeMultipliers) {
        const cur = nearMap.get(elId) ?? { multSum: 0, ownSum: 0, capSum: 0 };
        cur.multSum += mult * perSquadNearWeight;
        cur.ownSum += perSquadNearWeight;
        if (mult >= 2) cur.capSum += perSquadNearWeight;
        nearMap.set(elId, cur);
      }
    }
  }

  const normalizedTop10k = new Map<
    number,
    { eoFraction: number; ownershipFraction: number; captainFraction: number }
  >();
  if (top10kWeightTotal > 0) {
    for (const [elId, agg] of top10kMap.entries()) {
      normalizedTop10k.set(elId, {
        eoFraction: agg.multSum / top10kWeightTotal,
        ownershipFraction: agg.ownSum / top10kWeightTotal,
        captainFraction: agg.capSum / top10kWeightTotal,
      });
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

  const top10kAverageNet =
    top10kWeightTotal > 0
      ? Math.round((top10kNetWeightedSum / top10kWeightTotal) * 10) / 10
      : safetyScore;
  const nearRankAverageNet =
    nearWeightTotal > 0
      ? Math.round((nearNetWeightedSum / nearWeightTotal) * 10) / 10
      : safetyScore;

  return {
    preGwRank: userPreGwRank,
    estimatedLiveRank,
    rankDelta,
    rankDeltaPercent,
    safetyScore,
    safetyDelta: userEval.netGwPoints - safetyScore,
    top10kAverageNet,
    nearRankAverageNet,
    overallAverageGross,
    totalManagers,
    cohortSampleSize: cohort.squads.length,
    eoNearRank: computeEoBreakdown(userEval, normalizedNear, livePlayers),
    eoTop10k: computeEoBreakdown(userEval, normalizedTop10k, livePlayers),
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
        kickoffTime: fix.kickoff_time,
      };
    });
}

/**
 * Primary loader for a manager's complete Live Rank, Live Squad & Leagues Hub.
 */
export async function loadLiveManagerDashboard(
  managerId: number,
  requestedGw?: number | null,
  options: { forceFresh?: boolean } = {}
): Promise<{
  ok: true;
  data: LiveManagerDashboardData;
  needsLiveRefresh: boolean;
  needsFullCohortBuild: boolean;
} | {
  ok: false;
  reason: "invalid_id" | "not_found" | "unavailable";
}> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const gameweeksRes = await queryGameweeks();
  const gameweeks = gameweeksRes.data ?? [];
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

  const [
    managerEntry,
    managerHistory,
    loadedPicks,
    { bundle, needsBackgroundRefresh },
    allPlayers,
    cohortState,
    gwDbRow,
  ] = await Promise.all([
    loadManagerEntryWithLeagues(managerId, Boolean(options.forceFresh)),
    loadManagerHistory(managerId, Boolean(options.forceFresh)),
    loadManagerGwPicks(managerId, gameweekId),
    getSmartLiveBundle(gameweekId, { forceFresh: options.forceFresh }),
    loadAllLivePlayersMeta(),
    getOrLoadGwCohort(gameweekId),
    prisma.gameweek.findUnique({
      where: { id: gameweekId },
      select: { averageScore: true },
    }),
  ]);

  if (!managerEntry) {
    return { ok: false, reason: "not_found" };
  }
  if (!loadedPicks?.data) {
    return { ok: false, reason: "unavailable" };
  }

  const players = allPlayers;
  const liveBundle: LiveGwBundle | null = bundle.data ?? null;
  const livePlayers = buildLivePlayerMap(liveBundle, players);

  // Exact Pre-GW baseline from chronological history (`event < gameweekId`)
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

  const preGwRank = prevHistoryRow?.overallRank ?? null;
  const hitCost =
    loadedPicks.data.entryHistory?.eventTransfersCost ??
    currentHistoryRow?.transfersCost ??
    0;

  const squadEval = evaluateSquadLive(
    loadedPicks.data,
    livePlayers,
    preGwTotalPoints,
    hitCost
  );

  const overallLeagueMeta = (managerEntry.classicLeagues ?? []).find(
    (l) => l.id === FPL_OVERALL_LEAGUE_ID
  );
  const fallbackTotalManagers =
    overallLeagueMeta?.rankCount ?? DEFAULT_TOTAL_MANAGERS;

  const rankIntel = computeLiveRankIntelligence({
    userPreGwRank: preGwRank,
    userPreGwTotal: preGwTotalPoints,
    userEval: squadEval,
    cohort: cohortState.cohort,
    livePlayers,
    overallAverageGross: gwDbRow?.averageScore ?? null,
    fallbackTotalManagers,
  });

  const sortedLeagues = sortClassicLeaguesForUi(
    managerEntry.classicLeagues ?? []
  );

  return {
    ok: true,
    needsLiveRefresh: needsBackgroundRefresh,
    needsFullCohortBuild:
      cohortState.cohort === null || cohortState.needsFullUpgrade,
    data: {
      gameweekId,
      gameweeks: gameweeks.filter((gw) => activeGwId === null || gw.id <= activeGwId),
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
      rank: rankIntel,
      leagues: sortedLeagues,
      fixtures: buildFixtureSummaries(liveBundle?.fixtures ?? [], players),
      allMatchesFinished: Boolean(liveBundle?.allFinished),
      allBonusConfirmed: Boolean(liveBundle?.allBonusConfirmed),
      isCohortWarming: cohortState.cohort === null,
      meta: bundle.meta,
    },
  };
}

async function readOrFetchClassicLeaguePage(
  leagueId: number,
  page: number,
  forceRefresh = false
) {
  const key = CACHE_KEYS.classicLeague(leagueId, page);
  if (!forceRefresh) {
    const cached = await cacheGet<{
      league: { id: number; name: string };
      page: number;
      hasNext: boolean;
      results: FplClassicLeagueStandingRow[];
    }>(key);
    if (cached) return { ok: true as const, standings: cached.value };
  }

  const fetched = await fetchClassicLeagueStandings(leagueId, page);
  if (!fetched.ok) return fetched;

  await cacheSet(key, fetched.standings, CACHE_TTL_SECONDS.classicLeague);
  return { ok: true as const, standings: fetched.standings };
}

function buildStandingRowItem(params: {
  row: FplClassicLeagueStandingRow;
  picks: FplManagerPicks | undefined;
  livePlayers: ReadonlyMap<number, LivePlayerRuntime>;
  nightlyBatchApplied: boolean;
  viewerId: number | null;
  exactViewerPreGwTotal: number | null;
}): Omit<
  LiveMiniLeagueStandingItem,
  | "liveLeagueRank"
  | "leagueRankDelta"
  | "pointsGapToLeader"
  | "pointsGapToViewer"
> {
  const {
    row,
    picks,
    livePlayers,
    nightlyBatchApplied,
    viewerId,
    exactViewerPreGwTotal,
  } = params;

  const isViewer = viewerId !== null && row.entry === viewerId;
  const hitCost = picks?.entryHistory?.eventTransfersCost ?? 0;
  const preGwTotalPoints =
    isViewer && exactViewerPreGwTotal !== null
      ? exactViewerPreGwTotal
      : inferPreGwTotalFromLeagueRow(row, hitCost, nightlyBatchApplied);

  const preGwLeagueRank = row.lastRank > 0 ? row.lastRank : row.rank;

  if (!picks) {
    const fallbackTotal = nightlyBatchApplied
      ? row.total
      : row.total + row.eventTotal;
    return {
      entry: row.entry,
      entryName: row.entryName,
      playerName: row.playerName,
      isViewer,
      officialRank: row.rank,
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
    isViewer,
    officialRank: row.rank,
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

/**
 * Loads a Classic Mini-League page (`50` managers) + optional pinned viewer row,
 * recalculating every manager's live GW net points, auto-subs, provisional bonus,
 * live total points, and live Mini-League rank in real time.
 */
export async function loadLiveMiniLeagueStandings(params: {
  leagueId: number;
  gameweekId: number;
  viewerManagerId?: number | null;
  page?: number;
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
    forceFresh = false,
  } = params;

  if (!Number.isInteger(leagueId) || leagueId <= 0) {
    return { ok: false, reason: "invalid_id" };
  }

  const [
    leagueRes,
    { bundle, needsBackgroundRefresh },
    players,
    gwRow,
    viewerHistory,
    viewerEntry,
  ] = await Promise.all([
    readOrFetchClassicLeaguePage(leagueId, page, forceFresh),
    getSmartLiveBundle(gameweekId, { forceFresh }),
    loadAllLivePlayersMeta(),
    prisma.gameweek.findUnique({
      where: { id: gameweekId },
      select: { finished: true },
    }),
    viewerManagerId ? loadManagerHistory(viewerManagerId) : Promise.resolve(null),
    viewerManagerId
      ? loadManagerEntryWithLeagues(viewerManagerId)
      : Promise.resolve(null),
  ]);

  if (!leagueRes.ok) {
    return { ok: false, reason: leagueRes.reason };
  }

  const standingsPage = leagueRes.standings;
  const livePlayers = buildLivePlayerMap(bundle.data ?? null, players);
  const isFinishedGw = Boolean(gwRow?.finished);

  // Check if viewer is in this league on a different page so we can pin their row
  const viewerInPage =
    viewerManagerId !== null &&
    standingsPage.results.some((r) => r.entry === viewerManagerId);
  const viewerLeagueInfo = viewerEntry?.classicLeagues?.find(
    (l) => l.id === leagueId
  );

  let externalViewerRow: FplClassicLeagueStandingRow | null = null;
  if (
    viewerManagerId !== null &&
    !viewerInPage &&
    viewerLeagueInfo?.entryRank
  ) {
    const viewerPage = Math.max(1, Math.ceil(viewerLeagueInfo.entryRank / 50));
    if (viewerPage !== page && viewerPage <= 50000) {
      const vPageRes = await readOrFetchClassicLeaguePage(leagueId, viewerPage);
      if (vPageRes.ok) {
        externalViewerRow =
          vPageRes.standings.results.find((r) => r.entry === viewerManagerId) ??
          null;
      }
    }
  }

  const allEntryIds = [
    ...standingsPage.results.map((r) => r.entry),
    ...(externalViewerRow ? [externalViewerRow.entry] : []),
  ];

  const picksByEntry = await loadBatchManagerGwPicks(
    allEntryIds,
    gameweekId,
    isFinishedGw,
    15
  );

  const exactViewerPreGwTotal = viewerHistory
    ? (viewerHistory.current
        .filter((r) => r.event < gameweekId)
        .at(-1)?.totalPoints ?? 0)
    : null;

  // Detect whether FPL's official league table already includes partial GW points & hits
  let nightlyBatchApplied = standingsPage.results.some((r) => r.eventTotal > 0);
  if (!nightlyBatchApplied && exactViewerPreGwTotal !== null) {
    const vRow =
      standingsPage.results.find((r) => r.entry === viewerManagerId) ??
      externalViewerRow;
    if (vRow && viewerManagerId !== null) {
      const vCost =
        picksByEntry.get(viewerManagerId)?.entryHistory?.eventTransfersCost ?? 0;
      const diffApplied = Math.abs(
        vRow.total - vRow.eventTotal + vCost - exactViewerPreGwTotal
      );
      const diffPre = Math.abs(vRow.total - exactViewerPreGwTotal);
      nightlyBatchApplied = diffApplied < diffPre;
    }
  }

  // Recompute pre-GW league rank order on Page 1 so live arrows reflect true pre-GW movement
  const rawItems = standingsPage.results.map((row) =>
    buildStandingRowItem({
      row,
      picks: picksByEntry.get(row.entry),
      livePlayers,
      nightlyBatchApplied,
      viewerId: viewerManagerId,
      exactViewerPreGwTotal,
    })
  );

  // Sort by Live Total Points DESC -> Live Net GW DESC -> official rankSort ASC
  const sorted = [...rawItems].sort(
    (a, b) =>
      b.liveTotalPoints - a.liveTotalPoints ||
      b.liveNetGwPoints - a.liveNetGwPoints ||
      a.officialRank - b.officialRank
  );

  const pageOffset = (standingsPage.page - 1) * 50;

  // Compute pre-GW rank within Page 1 when on Page 1 (fixes FPL's Sunday `last_rank` overwrite!)
  const preGwOrderRanks = new Map<number, number>();
  if (standingsPage.page === 1) {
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
      preGwOrderRanks.set(item.entry, currentRank);
    });
  }

  let leaderPoints = sorted[0]?.liveTotalPoints ?? 0;
  let viewerLiveTotal =
    sorted.find((x) => x.isViewer)?.liveTotalPoints ?? null;

  let pinnedBase: ReturnType<typeof buildStandingRowItem> | null = null;
  if (externalViewerRow) {
    pinnedBase = buildStandingRowItem({
      row: externalViewerRow,
      picks: picksByEntry.get(externalViewerRow.entry),
      livePlayers,
      nightlyBatchApplied,
      viewerId: viewerManagerId,
      exactViewerPreGwTotal,
    });
    viewerLiveTotal = pinnedBase.liveTotalPoints;
    if (standingsPage.page > 1 && pinnedBase.liveTotalPoints > leaderPoints) {
      leaderPoints = pinnedBase.liveTotalPoints;
    }
  }

  let prevLiveTotal: number | null = null;
  let tiedLiveRank = pageOffset + 1;

  const standings: LiveMiniLeagueStandingItem[] = sorted.map((item, idx) => {
    if (prevLiveTotal === null || item.liveTotalPoints < prevLiveTotal) {
      tiedLiveRank = pageOffset + idx + 1;
      prevLiveTotal = item.liveTotalPoints;
    }
    const baselinePreRank =
      standingsPage.page === 1
        ? (preGwOrderRanks.get(item.entry) ?? item.preGwLeagueRank)
        : item.preGwLeagueRank;

    return {
      ...item,
      preGwLeagueRank: baselinePreRank,
      liveLeagueRank: tiedLiveRank,
      leagueRankDelta:
        baselinePreRank > 0 ? baselinePreRank - tiedLiveRank : 0,
      pointsGapToLeader: item.liveTotalPoints - leaderPoints,
      pointsGapToViewer:
        viewerLiveTotal !== null ? item.liveTotalPoints - viewerLiveTotal : 0,
    };
  });

  const pinnedViewerRow: LiveMiniLeagueStandingItem | null = pinnedBase
    ? {
        ...pinnedBase,
        liveLeagueRank: pinnedBase.officialRank,
        leagueRankDelta:
          pinnedBase.preGwLeagueRank > 0
            ? pinnedBase.preGwLeagueRank - pinnedBase.officialRank
            : 0,
        pointsGapToLeader: pinnedBase.liveTotalPoints - leaderPoints,
        pointsGapToViewer: 0,
      }
    : null;

  return {
    ok: true,
    needsLiveRefresh: needsBackgroundRefresh,
    data: {
      gameweekId,
      league: {
        id: standingsPage.league.id,
        name: standingsPage.league.name,
        page: standingsPage.page,
        hasNext: standingsPage.hasNext,
      },
      standings,
      pinnedViewerRow,
      meta: bundle.meta,
    },
  };
}

export { compareViewerWithRival };
