import "server-only";

import { resolveExclusiveAvatarKey } from "@/lib/exclusive-avatars";
import {
  buildExclusiveLiveRankContext,
  resolveExclusiveLiveRanks,
  type ExclusiveLiveRankContext,
} from "@/lib/exclusive-live-rank";
import {
  EXCLUSIVE_CATEGORIES,
  mapFplChipToEnum,
  maskFplManagerId,
  resolveSafeFormation,
  slugFromCategory,
  type AdminExclusiveStarRow,
  type ExclusiveAllTimeStatsBundle,
  type ExclusiveAllTimeStatsMode,
  type ExclusiveAllTimeStatsSnapshot,
  type ExclusiveCareerSeason,
  type ExclusiveCareerSummary,
  type ExclusiveCategoryBoard,
  type ExclusiveCategoryCounts,
  type ExclusiveCategoryKey,
  type ExclusiveChipCode,
  type ExclusiveChipSeasonEntry,
  type ExclusiveChipUsageStat,
  type ExclusiveCompactAutoSub,
  type ExclusiveCompactPick,
  type ExclusiveCompactTransfer,
  type ExclusiveGwHistoryChip,
  type ExclusiveGwTransferItem,
  type ExclusivePitchMatchState,
  type ExclusivePitchPlayer,
  type ExclusiveSparkPoint,
  type ExclusiveStarCardItem,
  type ExclusiveStarDetailData,
  type ExclusiveStarGwView,
  type ExclusiveStarPublicProfile,
  type ExclusiveStatPlayerEntry,
} from "@/lib/exclusive-teams-types";
import { fetchEventLive, fetchFixtures } from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
} from "@/lib/fpl-cache";
import type { FplEventLive, FplFixture } from "@/lib/fpl-types";
import {
  LIVE_TICK_SCHEMA_VERSION,
  type LiveTickSnapshotV1,
} from "@/lib/live-tick-types";
import { MemoryLruCache } from "@/lib/memory-cache";
import { prisma } from "@/lib/prisma";
import { getR2Json, isR2Configured, R2_KEYS } from "@/lib/r2-storage";
import { cachedRead, TAGS } from "@/server/services/cache";

/**
 * ZERO-LEAK Exclusive Teams Read Service.
 *
 * SECURITY GUARANTEES:
 * 1. `PUBLIC_STAR_SELECT` physically NEVER selects `fplManagerId` or `syncError`.
 * 2. When `star.privacyShield === true`, `overallRank`, `gwRank`, `rankDelta`,
 *    `previousOverallRank`, `countryIso`, `career`, and sparkline ranks are ALL
 *    coerced to `null` before returning from any public serializer.
 * 3. Admin listing (`listAdminExclusiveStars`) IMMEDIATELY masks `fplManagerId`
 *    via `maskFplManagerId()` and never returns the raw numeric ID.
 */

const PUBLIC_STAR_SELECT = {
  id: true,
  slug: true,
  category: true,
  nameAr: true,
  nameEn: true,
  bioAr: true,
  bioEn: true,
  photoUrl: true,
  avatarKey: true,
  clubCode: true,
  clubLabelAr: true,
  clubLabelEn: true,
  allTimeRank: true,
  sortOrder: true,
  privacyShield: true,
  countryIso: true,
  chipsHistory: true,
  careerSeasons: true,
  lastSyncedGw: true,
  createdAt: true,
} as const;

type PlayerLookupEntry = {
  id: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShortName: string;
  positionId: number;
  status: string;
  chanceOfPlaying: number | null;
};

type LiveElementPoint = {
  points: number;
  minutes: number;
};

type TeamGwFixtureEntry = {
  opponentShort: string;
  isHome: boolean;
  difficulty: number;
  started: boolean;
  finished: boolean;
};

type TeamGwFixtureStatus = {
  matchState: ExclusivePitchMatchState;
  fixtureLabel: string | null;
  fixtureDifficulty: number | null;
};

const LIVE_OVERLAY_L1_TTL_MS = 35_000;
const liveOverlayL1 = new MemoryLruCache<Map<number, LiveElementPoint>>(
  "exclusive-live-overlay-v1",
  4
);
const liveRankCtxL1 = new MemoryLruCache<ExclusiveLiveRankContext>(
  "exclusive-live-rank-ctx-v1",
  4
);
const gwFixtureStateL1 = new MemoryLruCache<Map<number, TeamGwFixtureStatus>>(
  "exclusive-gw-fixture-state-v1",
  4
);

const ALL_CHIP_CODES: readonly ExclusiveChipCode[] = ["WC", "FH", "BB", "TC"];

function parseCompactPicks(raw: unknown): ExclusiveCompactPick[] {
  if (!Array.isArray(raw)) return [];
  const out: ExclusiveCompactPick[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const e = Number(rec.e);
    const p = Number(rec.p);
    const m = Number(rec.m);
    if (!Number.isInteger(e) || !Number.isInteger(p)) continue;
    const pts =
      typeof rec.pts === "number" && Number.isFinite(rec.pts)
        ? rec.pts
        : undefined;
    out.push({
      e,
      p,
      m: Number.isFinite(m) ? m : p <= 11 ? 1 : 0,
      c: Boolean(rec.c),
      v: Boolean(rec.v),
      pts,
    });
  }
  out.sort((a, b) => a.p - b.p);
  return out;
}

function parseCompactTransfers(raw: unknown): ExclusiveCompactTransfer[] {
  if (!Array.isArray(raw)) return [];
  const out: ExclusiveCompactTransfer[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const inId = Number(rec.in);
    const outId = Number(rec.out);
    if (Number.isInteger(inId) && Number.isInteger(outId)) {
      out.push({ in: inId, out: outId });
    }
  }
  return out;
}

function parseCompactAutoSubs(raw: unknown): ExclusiveCompactAutoSub[] {
  if (!Array.isArray(raw)) return [];
  const out: ExclusiveCompactAutoSub[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const inId = Number(rec.in);
    const outId = Number(rec.out);
    if (Number.isInteger(inId) && Number.isInteger(outId)) {
      out.push({ in: inId, out: outId });
    }
  }
  return out;
}

function parseChipsHistory(
  raw: unknown,
  fallbackGws?: ReadonlyArray<{ gameweekId: number; activeChip: string | null }>
): ExclusiveChipSeasonEntry[] {
  const byCode = new Map<ExclusiveChipCode, number[]>();
  for (const code of ALL_CHIP_CODES) byCode.set(code, []);

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const code = mapFplChipToEnum(typeof rec.c === "string" ? rec.c : null);
      if (!code || !Array.isArray(rec.e)) continue;
      const list = byCode.get(code)!;
      for (const ev of rec.e) {
        const n = Number(ev);
        if (Number.isInteger(n) && n >= 1 && n <= 38 && !list.includes(n)) {
          list.push(n);
        }
      }
    }
  }

  // Merge any active chips recorded on synced GWs so history is always up to date
  if (fallbackGws) {
    for (const gw of fallbackGws) {
      const code = mapFplChipToEnum(gw.activeChip);
      if (!code) continue;
      const list = byCode.get(code)!;
      if (!list.includes(gw.gameweekId)) list.push(gw.gameweekId);
    }
  }

  return ALL_CHIP_CODES.map((code) => ({
    code,
    events: [...(byCode.get(code) ?? [])].sort((a, b) => a - b),
  }));
}

function parseCareerSummary(
  raw: unknown,
  privacyShield: boolean
): ExclusiveCareerSummary | null {
  if (privacyShield || !Array.isArray(raw) || raw.length === 0) return null;

  const seasons: ExclusiveCareerSeason[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const seasonName = typeof rec.s === "string" ? rec.s.trim() : "";
    const rank = Number(rec.r);
    const totalPoints = Number(rec.p);
    if (!seasonName || !Number.isInteger(rank) || rank <= 0) continue;
    seasons.push({
      seasonName,
      rank,
      totalPoints: Number.isFinite(totalPoints) ? totalPoints : 0,
    });
  }

  if (seasons.length === 0) return null;

  let best = seasons[0]!;
  let top10kCount = 0;
  let top100kCount = 0;

  for (const s of seasons) {
    if (s.rank < best.rank) best = s;
    if (s.rank <= 10_000) top10kCount++;
    if (s.rank <= 100_000) top100kCount++;
  }

  // Present newest season first
  const descending = [...seasons].reverse();

  return {
    seasonsCount: seasons.length,
    bestRank: best.rank,
    bestSeasonName: best.seasonName,
    top10kCount,
    top100kCount,
    seasons: descending,
  };
}

function computeRankDelta(
  currentRank: number | null,
  previousRank: number | null,
  privacyShield: boolean
): number | null {
  if (privacyShield || currentRank === null || previousRank === null) {
    return null;
  }
  // Positive delta = improved rank (green arrow up), negative = dropped (red arrow down)
  return previousRank - currentRank;
}

function emptyCategoryCounts(): ExclusiveCategoryCounts {
  return {
    FOOTBALLERS: 0,
    ALL_TIME: 0,
    ARAB_CREATORS: 0,
    FPL_CREATORS: 0,
  };
}

async function queryPlayerLookupMap(): Promise<Record<number, PlayerLookupEntry>> {
  const rows = await prisma.player.findMany({
    select: {
      id: true,
      code: true,
      webName: true,
      teamId: true,
      positionId: true,
      status: true,
      chanceOfPlaying: true,
      team: {
        select: {
          code: true,
          shortName: true,
        },
      },
    },
  });

  const record: Record<number, PlayerLookupEntry> = {};
  for (const row of rows) {
    record[row.id] = {
      id: row.id,
      code: row.code,
      webName: row.webName,
      teamId: row.teamId,
      teamCode: row.team.code,
      teamShortName: row.team.shortName,
      positionId: row.positionId,
      status: row.status,
      chanceOfPlaying: row.chanceOfPlaying,
    };
  }
  return record;
}

const getCachedPlayerLookupMap = cachedRead(
  queryPlayerLookupMap,
  ["exclusive-player-lookup-v1"],
  { revalidate: 1800, tags: [TAGS.bootstrap] }
);

async function loadActiveGwState(): Promise<{
  currentGwId: number | null;
  isLiveGw: boolean;
}> {
  const now = new Date();
  const current = await prisma.gameweek.findFirst({
    where: {
      OR: [{ isCurrent: true }, { deadlineTime: { lte: now } }],
    },
    orderBy: [{ id: "desc" }],
    select: {
      id: true,
      finished: true,
      dataChecked: true,
      isCurrent: true,
    },
  });

  if (!current) return { currentGwId: null, isLiveGw: false };
  const isLiveGw = !(current.finished && current.dataChecked);
  return { currentGwId: current.id, isLiveGw };
}

const getCachedActiveGwState = cachedRead(
  loadActiveGwState,
  ["exclusive-active-gw-v1"],
  { revalidate: 120, tags: [TAGS.bootstrap, TAGS.fixtures] }
);

async function loadLiveOverlayMap(
  gwId: number
): Promise<Map<number, LiveElementPoint> | null> {
  const key = String(gwId);
  const mem = liveOverlayL1.get(key);
  if (mem) return mem;

  let payload: FplEventLive | null = null;
  const cached = await cacheGet<FplEventLive>(CACHE_KEYS.liveEvent(gwId));
  if (cached?.value && Array.isArray(cached.value.elements)) {
    payload = cached.value;
  } else {
    const fetched = await fetchEventLive(gwId);
    if (fetched.ok) {
      payload = fetched.data;
      await cacheSet(
        CACHE_KEYS.liveEvent(gwId),
        fetched.data,
        CACHE_TTL_SECONDS.liveEvent
      );
    }
  }

  if (!payload) return null;

  const map = new Map<number, LiveElementPoint>();
  for (const el of payload.elements) {
    const pts =
      typeof el.stats?.total_points === "number" &&
      Number.isFinite(el.stats.total_points)
        ? el.stats.total_points
        : 0;
    const mins =
      typeof el.stats?.minutes === "number" &&
      Number.isFinite(el.stats.minutes)
        ? el.stats.minutes
        : 0;
    map.set(el.id, { points: pts, minutes: mins });
  }

  liveOverlayL1.set(key, map, LIVE_OVERLAY_L1_TTL_MS);
  return map;
}

/**
 * Loads the globally cached Hetzner Engine (R2) or Redis fallback
 * `LiveTickSnapshotV1` and pre-decodes its `scoreCdf` + `rankAnchors` once
 * per 35s in L1 RAM so all 155 Exclusive Stars get real-time live overall
 * rank & GW rank in `< 0.1ms` with zero extra FPL API or DB queries.
 */
async function loadLiveRankContext(
  gwId: number
): Promise<ExclusiveLiveRankContext | null> {
  const key = String(gwId);
  const mem = liveRankCtxL1.get(key);
  if (mem) return mem;

  let tick: LiveTickSnapshotV1 | null = null;

  if (isR2Configured()) {
    try {
      const r2Tick = await getR2Json<LiveTickSnapshotV1>(
        R2_KEYS.liveTick(gwId)
      );
      if (
        r2Tick &&
        r2Tick.v === LIVE_TICK_SCHEMA_VERSION &&
        r2Tick.gw === gwId
      ) {
        tick = r2Tick;
      }
    } catch {
      // Fall through cleanly to Redis tick cache
    }
  }

  if (!tick) {
    const cached = await cacheGet<LiveTickSnapshotV1>(
      CACHE_KEYS.liveTickSnapshot(gwId)
    );
    if (
      cached?.value &&
      cached.value.v === LIVE_TICK_SCHEMA_VERSION &&
      cached.value.gw === gwId
    ) {
      tick = cached.value;
    }
  }

  const ctx = buildExclusiveLiveRankContext(tick);
  if (ctx) {
    liveRankCtxL1.set(key, ctx, LIVE_OVERLAY_L1_TTL_MS);
  }
  return ctx;
}

type RawGwFixtureLite = {
  homeTeamId: number;
  awayTeamId: number;
  started: boolean;
  finished: boolean;
  teamHDifficulty: number;
  teamADifficulty: number;
  kickoffMs: number;
};

function buildTeamFixtureStatusMap(
  fixtures: readonly RawGwFixtureLite[],
  teamShortById: ReadonlyMap<number, string>
): Map<number, TeamGwFixtureStatus> {
  const byTeam = new Map<number, TeamGwFixtureEntry[]>();
  const sorted = [...fixtures].sort((a, b) => a.kickoffMs - b.kickoffMs);

  for (const fx of sorted) {
    const homeShort = teamShortById.get(fx.homeTeamId) ?? "";
    const awayShort = teamShortById.get(fx.awayTeamId) ?? "";

    const homeList = byTeam.get(fx.homeTeamId) ?? [];
    homeList.push({
      opponentShort: awayShort,
      isHome: true,
      difficulty: fx.teamHDifficulty,
      started: fx.started,
      finished: fx.finished,
    });
    byTeam.set(fx.homeTeamId, homeList);

    const awayList = byTeam.get(fx.awayTeamId) ?? [];
    awayList.push({
      opponentShort: homeShort,
      isHome: false,
      difficulty: fx.teamADifficulty,
      started: fx.started,
      finished: fx.finished,
    });
    byTeam.set(fx.awayTeamId, awayList);
  }

  const out = new Map<number, TeamGwFixtureStatus>();
  for (const [teamId, list] of byTeam.entries()) {
    const hasLive = list.some((f) => f.started && !f.finished);
    const hasFinished = list.some((f) => f.finished);
    const upcoming = list.filter((f) => !f.started && !f.finished);

    if (hasLive) {
      out.set(teamId, {
        matchState: "live",
        fixtureLabel: null,
        fixtureDifficulty: null,
      });
    } else if (!hasFinished && upcoming.length > 0) {
      const label =
        upcoming.length === 1
          ? upcoming[0]!.opponentShort
            ? `${upcoming[0]!.opponentShort} (${upcoming[0]!.isHome ? "H" : "A"})`
            : null
          : upcoming
              .filter((f) => f.opponentShort)
              .slice(0, 2)
              .map((f) => `${f.opponentShort}(${f.isHome ? "H" : "A"})`)
              .join(" ") || null;
      out.set(teamId, {
        matchState: "upcoming",
        fixtureLabel: label,
        fixtureDifficulty: upcoming[0]!.difficulty,
      });
    } else {
      out.set(teamId, {
        matchState: "finished",
        fixtureLabel: null,
        fixtureDifficulty: null,
      });
    }
  }

  return out;
}

type FixtureDifficultyPair = {
  homeDifficulty: number;
  awayDifficulty: number;
  homeShort: string;
  awayShort: string;
};

async function queryGwFixtureDifficulties(
  gwId: number
): Promise<Record<number, FixtureDifficultyPair>> {
  const rows = await prisma.fixture.findMany({
    where: { gameweekId: gwId },
    select: {
      id: true,
      teamHDifficulty: true,
      teamADifficulty: true,
      homeTeam: { select: { shortName: true } },
      awayTeam: { select: { shortName: true } },
    },
  });
  const map: Record<number, FixtureDifficultyPair> = {};
  for (const r of rows) {
    map[r.id] = {
      homeDifficulty: r.teamHDifficulty ?? 3,
      awayDifficulty: r.teamADifficulty ?? 3,
      homeShort: r.homeTeam.shortName ?? "",
      awayShort: r.awayTeam.shortName ?? "",
    };
  }
  return map;
}

const getCachedGwFixtureDifficulties = cachedRead(
  queryGwFixtureDifficulties,
  ["exclusive-gw-fdr-v1"],
  { revalidate: 3600, tags: [TAGS.fixtures] }
);

async function loadGwTeamFixtureStateMap(
  gwId: number,
  playerLookup: Record<number, PlayerLookupEntry>
): Promise<Map<number, TeamGwFixtureStatus> | null> {
  const key = String(gwId);
  const mem = gwFixtureStateL1.get(key);
  if (mem) return mem;

  const teamShortById = new Map<number, string>();
  for (const p of Object.values(playerLookup)) {
    if (p.teamId > 0 && p.teamShortName && !teamShortById.has(p.teamId)) {
      teamShortById.set(p.teamId, p.teamShortName);
    }
  }

  let rawList: RawGwFixtureLite[] = [];

  // 1. Prefer 30s-fresh Redis live bundle fixtures (includes `finished_provisional`),
  //    joined with cached official FDR difficulties (since ProjectedFixture omits FDR).
  const [liveBundle, fdrByFixtureId] = await Promise.all([
    cacheGet<{ fixtures?: FplFixture[] }>(CACHE_KEYS.liveBundle(gwId)),
    getCachedGwFixtureDifficulties(gwId),
  ]);
  const bundleFixtures = Array.isArray(liveBundle?.value?.fixtures)
    ? liveBundle.value.fixtures
    : null;

  const fplFixtures =
    bundleFixtures && bundleFixtures.length > 0
      ? bundleFixtures
      : ((await cacheGet<FplFixture[]>(CACHE_KEYS.fixtures(gwId)))?.value ??
        null);

  const gwFplFixtures = Array.isArray(fplFixtures)
    ? fplFixtures.filter((f) => f.event === gwId)
    : [];

  if (gwFplFixtures.length > 0) {
    rawList = gwFplFixtures.map((f) => {
      const dbFdr = fdrByFixtureId[f.id];
      if (dbFdr?.homeShort && !teamShortById.has(f.team_h)) {
        teamShortById.set(f.team_h, dbFdr.homeShort);
      }
      if (dbFdr?.awayShort && !teamShortById.has(f.team_a)) {
        teamShortById.set(f.team_a, dbFdr.awayShort);
      }
      return {
        homeTeamId: f.team_h,
        awayTeamId: f.team_a,
        started: Boolean(f.started),
        finished: Boolean(f.finished || f.finished_provisional),
        teamHDifficulty: f.team_h_difficulty ?? dbFdr?.homeDifficulty ?? 3,
        teamADifficulty: f.team_a_difficulty ?? dbFdr?.awayDifficulty ?? 3,
        kickoffMs: f.kickoff_time ? Date.parse(f.kickoff_time) || 0 : 0,
      };
    });
  } else {
    // 2. Fetch official FPL fixtures once, filter to this GW, and cache briefly in Redis
    const fetched = await fetchFixtures();
    const fetchedGw = fetched.ok
      ? fetched.data.filter((f) => f.event === gwId)
      : [];
    if (fetchedGw.length > 0) {
      await cacheSet(CACHE_KEYS.fixtures(gwId), fetchedGw, 60);
      rawList = fetchedGw.map((f) => ({
        homeTeamId: f.team_h,
        awayTeamId: f.team_a,
        started: Boolean(f.started),
        finished: Boolean(f.finished || f.finished_provisional),
        teamHDifficulty: f.team_h_difficulty ?? 3,
        teamADifficulty: f.team_a_difficulty ?? 3,
        kickoffMs: f.kickoff_time ? Date.parse(f.kickoff_time) || 0 : 0,
      }));
    } else {
      // 3. Fallback to Postgres fixtures table
      const dbFixtures = await prisma.fixture.findMany({
        where: { gameweekId: gwId },
        select: {
          homeTeamId: true,
          awayTeamId: true,
          started: true,
          finished: true,
          teamHDifficulty: true,
          teamADifficulty: true,
          kickoffTime: true,
          homeTeam: { select: { shortName: true } },
          awayTeam: { select: { shortName: true } },
        },
        orderBy: { kickoffTime: "asc" },
      });
      for (const f of dbFixtures) {
        if (f.homeTeam.shortName) teamShortById.set(f.homeTeamId, f.homeTeam.shortName);
        if (f.awayTeam.shortName) teamShortById.set(f.awayTeamId, f.awayTeam.shortName);
      }
      rawList = dbFixtures.map((f) => ({
        homeTeamId: f.homeTeamId,
        awayTeamId: f.awayTeamId,
        started: Boolean(f.started),
        finished: Boolean(f.finished),
        teamHDifficulty: f.teamHDifficulty ?? 3,
        teamADifficulty: f.teamADifficulty ?? 3,
        kickoffMs: f.kickoffTime ? f.kickoffTime.getTime() : 0,
      }));
    }
  }

  if (rawList.length === 0) return null;

  const statusMap = buildTeamFixtureStatusMap(rawList, teamShortById);
  gwFixtureStateL1.set(key, statusMap, LIVE_OVERLAY_L1_TTL_MS);
  return statusMap;
}

/**
 * Lightweight live-matchday points overlay context shared with the Homepage
 * Exclusive Teams showcase (`35s` L1 RAM cache + Redis SWR, zero DB bloat).
 */
export async function loadExclusiveLivePointsContext(): Promise<{
  currentGwId: number | null;
  isLiveGw: boolean;
  liveMap: Map<number, LiveElementPoint> | null;
  liveRankCtx: ExclusiveLiveRankContext | null;
}> {
  const { currentGwId, isLiveGw } = await getCachedActiveGwState();
  if (!isLiveGw || currentGwId === null) {
    return { currentGwId, isLiveGw, liveMap: null, liveRankCtx: null };
  }
  const [liveMap, liveRankCtx] = await Promise.all([
    loadLiveOverlayMap(currentGwId),
    loadLiveRankContext(currentGwId),
  ]);
  return { currentGwId, isLiveGw, liveMap, liveRankCtx };
}

/**
 * Pure serializer converting a stored GW row + live overlay into a strict
 * public `ExclusiveStarGwView`. Enforces Privacy Shield strictly.
 */
export function buildPublicStarGwView(params: {
  gwRow: {
    gameweekId: number;
    formation: string;
    activeChip: ExclusiveChipCode | null;
    gwPoints: number;
    transferCost: number;
    transfersCount: number;
    pointsOnBench: number;
    totalPoints: number;
    teamValue: number | null;
    bank: number | null;
    overallRank: number | null;
    gwRank: number | null;
    picks: unknown;
    transfers: unknown;
    autoSubs: unknown;
    isFinalized: boolean;
  };
  previousOverallRank: number | null;
  previousTotalPoints?: number | null;
  privacyShield: boolean;
  isLiveGw: boolean;
  playerLookup: Record<number, PlayerLookupEntry>;
  liveMap: Map<number, LiveElementPoint> | null;
  liveRankCtx?: ExclusiveLiveRankContext | null;
  teamFixtureMap?: Map<number, TeamGwFixtureStatus> | null;
}): ExclusiveStarGwView {
  const {
    gwRow,
    previousOverallRank,
    previousTotalPoints = null,
    privacyShield,
    isLiveGw,
    playerLookup,
    liveMap,
    liveRankCtx = null,
    teamFixtureMap = null,
  } = params;
  const compactPicks = parseCompactPicks(gwRow.picks);
  const compactTransfers = parseCompactTransfers(gwRow.transfers);
  const compactAutoSubs = parseCompactAutoSubs(gwRow.autoSubs);

  const subbedInIds = new Set(compactAutoSubs.map((s) => s.in));
  const subbedOutIds = new Set(compactAutoSubs.map((s) => s.out));

  const useLive = isLiveGw && !gwRow.isFinalized && liveMap !== null;

  const starters: ExclusivePitchPlayer[] = [];
  const bench: ExclusivePitchPlayer[] = [];
  let captain: ExclusivePitchPlayer | null = null;
  let vice: ExclusivePitchPlayer | null = null;

  let liveGwGross = 0;
  let liveBenchPoints = 0;
  let defCount = 0;
  let midCount = 0;
  let fwdCount = 0;

  for (const pk of compactPicks) {
    const meta = playerLookup[pk.e];
    const liveEntry = useLive ? liveMap.get(pk.e) : undefined;
    const rawPoints = liveEntry ? liveEntry.points : (pk.pts ?? 0);
    const isStarter = pk.p <= 11;
    const effectiveMult =
      gwRow.activeChip === "BB" && !isStarter ? Math.max(1, pk.m) : pk.m;
    const displayPoints = isStarter
      ? rawPoints * Math.max(1, pk.m > 0 ? pk.m : pk.c ? 2 : 1)
      : rawPoints;

    if (useLive) {
      if (effectiveMult > 0) {
        liveGwGross += rawPoints * effectiveMult;
      }
      if (!isStarter) {
        liveBenchPoints += rawPoints;
      }
    }

    const posId = meta?.positionId ?? (pk.p === 1 || pk.p === 12 ? 1 : 3);
    if (isStarter) {
      if (posId === 2) defCount++;
      else if (posId === 3) midCount++;
      else if (posId === 4) fwdCount++;
    }

    const autoSubState: "in" | "out" | null = subbedInIds.has(pk.e)
      ? "in"
      : subbedOutIds.has(pk.e)
        ? "out"
        : null;

    const teamId = meta?.teamId ?? 0;
    const teamFixtureStatus =
      isLiveGw && !gwRow.isFinalized && teamFixtureMap
        ? teamFixtureMap.get(teamId)
        : undefined;
    const matchState: ExclusivePitchMatchState =
      isLiveGw && !gwRow.isFinalized && teamFixtureMap
        ? teamFixtureStatus
          ? teamFixtureStatus.matchState
          : "upcoming"
        : "finished";
    const fixtureLabel =
      matchState === "upcoming"
        ? (teamFixtureStatus?.fixtureLabel ?? "—")
        : null;
    const fixtureDifficulty =
      matchState === "upcoming"
        ? (teamFixtureStatus?.fixtureDifficulty ?? null)
        : null;

    const pitchPlayer: ExclusivePitchPlayer = {
      id: pk.e,
      code: meta?.code ?? 0,
      webName: meta?.webName ?? `#${pk.e}`,
      teamId,
      teamCode: meta?.teamCode ?? 0,
      teamShortName: meta?.teamShortName ?? "",
      positionId: posId,
      slotPosition: pk.p,
      multiplier: pk.m,
      isCaptain: pk.c,
      isVice: pk.v,
      rawPoints,
      displayPoints,
      autoSubState,
      status: meta?.status ?? "a",
      chanceOfPlaying: meta?.chanceOfPlaying ?? null,
      isPlayingNow:
        matchState === "live" ||
        (matchState !== "upcoming" && Boolean(liveEntry && liveEntry.minutes > 0)),
      matchState,
      fixtureLabel,
      fixtureDifficulty,
    };

    if (pk.c) captain = pitchPlayer;
    if (pk.v) vice = pitchPlayer;

    if (isStarter) starters.push(pitchPlayer);
    else bench.push(pitchPlayer);
  }

  starters.sort((a, b) => {
    if (a.positionId !== b.positionId) return a.positionId - b.positionId;
    return a.slotPosition - b.slotPosition;
  });
  bench.sort((a, b) => a.slotPosition - b.slotPosition);

  const transfers: ExclusiveGwTransferItem[] = [];
  for (const tr of compactTransfers) {
    const outMeta = playerLookup[tr.out];
    const inMeta = playerLookup[tr.in];
    if (!outMeta || !inMeta) continue;
    transfers.push({
      outPlayer: {
        id: outMeta.id,
        code: outMeta.code,
        webName: outMeta.webName,
        teamCode: outMeta.teamCode,
        positionId: outMeta.positionId,
      },
      inPlayer: {
        id: inMeta.id,
        code: inMeta.code,
        webName: inMeta.webName,
        teamCode: inMeta.teamCode,
        positionId: inMeta.positionId,
      },
    });
  }

  const finalGwPoints = useLive ? liveGwGross : gwRow.gwPoints;
  const finalTotalPoints = useLive
    ? previousTotalPoints !== null
      ? previousTotalPoints + liveGwGross - gwRow.transferCost
      : gwRow.totalPoints + (liveGwGross - gwRow.gwPoints)
    : gwRow.totalPoints;
  const finalBenchPoints = useLive ? liveBenchPoints : gwRow.pointsOnBench;

  const resolvedRanks = resolveExclusiveLiveRanks({
    isFinalized: gwRow.isFinalized,
    useLive,
    storedGwPoints: gwRow.gwPoints,
    storedTotalPoints: gwRow.totalPoints,
    storedOverallRank: gwRow.overallRank,
    storedGwRank: gwRow.gwRank,
    liveGwGross: finalGwPoints,
    liveTotalPoints: finalTotalPoints,
    transferCost: gwRow.transferCost,
    previousOverallRank,
    previousTotalPoints,
    liveRankCtx,
  });

  const exposedRank = privacyShield ? null : resolvedRanks.overallRank;
  const exposedPrevRank = privacyShield ? null : previousOverallRank;

  return {
    gameweekId: gwRow.gameweekId,
    formation: resolveSafeFormation(defCount, midCount, fwdCount),
    activeChip: gwRow.activeChip,
    gwPoints: finalGwPoints,
    transferCost: gwRow.transferCost,
    transfersCount: gwRow.transfersCount,
    pointsOnBench: finalBenchPoints,
    totalPoints: finalTotalPoints,
    teamValueTenths: gwRow.teamValue,
    bankTenths: gwRow.bank,
    overallRank: exposedRank,
    previousOverallRank: exposedPrevRank,
    rankDelta: computeRankDelta(exposedRank, exposedPrevRank, privacyShield),
    gwRank: privacyShield ? null : resolvedRanks.gwRank,
    isLive: useLive,
    isFinalized: gwRow.isFinalized,
    starters,
    bench,
    captain,
    vice,
    transfers,
  };
}

export async function queryExclusiveCategoryCounts(): Promise<ExclusiveCategoryCounts> {
  const counts = emptyCategoryCounts();
  const grouped = await prisma.exclusiveStar.groupBy({
    by: ["category"],
    where: { active: true },
    _count: { id: true },
  });
  for (const row of grouped) {
    counts[row.category as ExclusiveCategoryKey] = row._count.id;
  }
  return counts;
}

const getCachedCategoryCounts = cachedRead(
  queryExclusiveCategoryCounts,
  ["exclusive-category-counts-v2"],
  { revalidate: 600, tags: [TAGS.exclusiveTeams] }
);

export const getExclusiveCategoryCounts = getCachedCategoryCounts;

async function queryCategoryRawStars(category: ExclusiveCategoryKey) {
  return prisma.exclusiveStar.findMany({
    where: {
      category,
      active: true,
    },
    select: {
      ...PUBLIC_STAR_SELECT,
      gws: {
        orderBy: { gameweekId: "desc" },
        take: 10,
        select: {
          gameweekId: true,
          activeChip: true,
          gwPoints: true,
          transferCost: true,
          totalPoints: true,
          teamValue: true,
          bank: true,
          overallRank: true,
          captainPlayerId: true,
          picks: true,
          transfers: true,
          isFinalized: true,
        },
      },
    },
    orderBy:
      category === "ALL_TIME"
        ? [{ allTimeRank: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }]
        : [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

const getCachedCategoryRawStars = cachedRead(
  queryCategoryRawStars,
  ["exclusive-category-stars-v2"],
  { revalidate: 600, tags: [TAGS.exclusiveTeams] }
);

/**
 * Queries ALL synced GWs for active `ALL_TIME` stars strictly without secret IDs
 * so both Full-Season and Selected-GW All-Time aggregate stats are 100% accurate.
 */
async function queryAllTimeAggregateRows() {
  return prisma.exclusiveStar.findMany({
    where: {
      category: "ALL_TIME",
      active: true,
    },
    select: {
      id: true,
      chipsHistory: true,
      gws: {
        orderBy: { gameweekId: "asc" },
        select: {
          gameweekId: true,
          activeChip: true,
          captainPlayerId: true,
          picks: true,
          transfers: true,
        },
      },
    },
  });
}

const getCachedAllTimeAggregateRows = cachedRead(
  queryAllTimeAggregateRows,
  ["exclusive-all-time-aggregate-v1"],
  { revalidate: 600, tags: [TAGS.exclusiveTeams] }
);

type AllTimeAggRow = Awaited<ReturnType<typeof queryAllTimeAggregateRows>>[number];

function computeAllTimeStatsSnapshot(params: {
  rows: readonly AllTimeAggRow[];
  playerLookup: Record<number, PlayerLookupEntry>;
  mode: ExclusiveAllTimeStatsMode;
  targetGwId: number | null;
}): ExclusiveAllTimeStatsSnapshot | null {
  const { rows, playerLookup, mode, targetGwId } = params;
  if (rows.length === 0) return null;

  const captainCounts = new Map<number, number>();
  const selectedCounts = new Map<number, number>();
  const starterCounts = new Map<number, number>();
  const transferInCounts = new Map<number, number>();
  const transferOutCounts = new Map<number, number>();
  const chipUsedCounts = new Map<ExclusiveChipCode, number>();

  let managersCount = 0;
  let totalManagerGws = 0;

  if (mode === "gw") {
    if (targetGwId === null) return null;
    for (const star of rows) {
      const gw = star.gws.find((g) => g.gameweekId === targetGwId);
      if (!gw) continue;
      managersCount++;
      totalManagerGws++;

      if (gw.captainPlayerId !== null) {
        captainCounts.set(
          gw.captainPlayerId,
          (captainCounts.get(gw.captainPlayerId) ?? 0) + 1
        );
      }

      const compactPicks = parseCompactPicks(gw.picks);
      const seen = new Set<number>();
      for (const pk of compactPicks) {
        if (seen.has(pk.e)) continue;
        seen.add(pk.e);
        selectedCounts.set(pk.e, (selectedCounts.get(pk.e) ?? 0) + 1);
        if (pk.p <= 11) {
          starterCounts.set(pk.e, (starterCounts.get(pk.e) ?? 0) + 1);
        }
      }

      if (gw.activeChip) {
        const chip = gw.activeChip as ExclusiveChipCode;
        chipUsedCounts.set(chip, (chipUsedCounts.get(chip) ?? 0) + 1);
      }

      const transfers = parseCompactTransfers(gw.transfers);
      const uniqueIns = new Set(transfers.map((t) => t.in));
      for (const inId of uniqueIns) {
        transferInCounts.set(inId, (transferInCounts.get(inId) ?? 0) + 1);
      }
      const uniqueOuts = new Set(transfers.map((t) => t.out));
      for (const outId of uniqueOuts) {
        transferOutCounts.set(outId, (transferOutCounts.get(outId) ?? 0) + 1);
      }
    }

    if (managersCount === 0) return null;
  } else {
    // Full Season Mode across all synced GWs of every active All-Time manager
    for (const star of rows) {
      if (star.gws.length === 0) continue;
      managersCount++;

      const parsedChips = parseChipsHistory(star.chipsHistory, star.gws);
      for (const ch of parsedChips) {
        if (ch.events.length > 0) {
          chipUsedCounts.set(ch.code, (chipUsedCounts.get(ch.code) ?? 0) + 1);
        }
      }

      const managerBought = new Set<number>();
      const managerSold = new Set<number>();

      for (const gw of star.gws) {
        totalManagerGws++;
        if (gw.captainPlayerId !== null) {
          captainCounts.set(
            gw.captainPlayerId,
            (captainCounts.get(gw.captainPlayerId) ?? 0) + 1
          );
        }

        const compactPicks = parseCompactPicks(gw.picks);
        const seen = new Set<number>();
        for (const pk of compactPicks) {
          if (seen.has(pk.e)) continue;
          seen.add(pk.e);
          selectedCounts.set(pk.e, (selectedCounts.get(pk.e) ?? 0) + 1);
          if (pk.p <= 11) {
            starterCounts.set(pk.e, (starterCounts.get(pk.e) ?? 0) + 1);
          }
        }

        const transfers = parseCompactTransfers(gw.transfers);
        for (const tr of transfers) {
          managerBought.add(tr.in);
          managerSold.add(tr.out);
        }
      }

      for (const inId of managerBought) {
        transferInCounts.set(inId, (transferInCounts.get(inId) ?? 0) + 1);
      }
      for (const outId of managerSold) {
        transferOutCounts.set(outId, (transferOutCounts.get(outId) ?? 0) + 1);
      }
    }

    if (managersCount === 0 || totalManagerGws === 0) return null;
  }

  const rankPlayers = (
    countsMap: Map<number, number>,
    denominator: number,
    limit: number,
    tieBreakMap?: Map<number, number>
  ): ExclusiveStatPlayerEntry[] => {
    const safeDenom = Math.max(1, denominator);
    const entries: ExclusiveStatPlayerEntry[] = [];
    for (const [playerId, count] of countsMap.entries()) {
      const meta = playerLookup[playerId];
      if (!meta) continue;
      entries.push({
        id: meta.id,
        code: meta.code,
        webName: meta.webName,
        teamCode: meta.teamCode,
        count,
        denominator: safeDenom,
        percent: Math.round((count / safeDenom) * 100),
      });
    }
    entries.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (tieBreakMap) {
        const ta = tieBreakMap.get(a.id) ?? 0;
        const tb = tieBreakMap.get(b.id) ?? 0;
        if (tb !== ta) return tb - ta;
      }
      const capA = captainCounts.get(a.id) ?? 0;
      const capB = captainCounts.get(b.id) ?? 0;
      if (capB !== capA) return capB - capA;
      return a.webName.localeCompare(b.webName);
    });
    return entries.slice(0, limit);
  };

  const chipsUsage: ExclusiveChipUsageStat[] = ALL_CHIP_CODES.map((chip) => {
    const usedCount = chipUsedCounts.get(chip) ?? 0;
    return {
      chip,
      usedCount,
      usedPercent: Math.round((usedCount / Math.max(1, managersCount)) * 100),
    };
  });

  const selectionDenom = mode === "gw" ? managersCount : totalManagerGws;

  return {
    mode,
    gameweekId: mode === "gw" ? targetGwId : null,
    managersCount,
    mostCaptained: rankPlayers(captainCounts, selectionDenom, 5),
    mostSelected: rankPlayers(selectedCounts, selectionDenom, 6, starterCounts),
    mostTransferredIn: rankPlayers(transferInCounts, managersCount, 5),
    mostTransferredOut: rankPlayers(transferOutCounts, managersCount, 5),
    chipsUsage,
  };
}

/**
 * Public read for `/api/exclusive-teams/all-time-stats?gw=X` (or `?mode=season`).
 */
export async function getAllTimeStatsSnapshot(
  mode: ExclusiveAllTimeStatsMode,
  gwId: number | null
): Promise<ExclusiveAllTimeStatsSnapshot | null> {
  const [rows, playerLookup] = await Promise.all([
    getCachedAllTimeAggregateRows(),
    getCachedPlayerLookupMap(),
  ]);
  return computeAllTimeStatsSnapshot({
    rows,
    playerLookup,
    mode,
    targetGwId: gwId,
  });
}

/**
 * Public read for `/exclusive-teams/[category]`.
 */
export async function getExclusiveCategoryBoard(
  category: ExclusiveCategoryKey
): Promise<ExclusiveCategoryBoard> {
  const isAllTimeCategory = category === "ALL_TIME";
  const [rawStars, categoryCounts, playerLookup, activeGwState, allTimeRows] =
    await Promise.all([
      getCachedCategoryRawStars(category),
      getCachedCategoryCounts(),
      getCachedPlayerLookupMap(),
      getCachedActiveGwState(),
      isAllTimeCategory ? getCachedAllTimeAggregateRows() : Promise.resolve([]),
    ]);

  const [liveMap, liveRankCtx] =
    activeGwState.isLiveGw && activeGwState.currentGwId !== null
      ? await Promise.all([
          loadLiveOverlayMap(activeGwState.currentGwId),
          loadLiveRankContext(activeGwState.currentGwId),
        ])
      : [null, null];

  let statsGwId: number | null = activeGwState.currentGwId;
  const maxStarGw = rawStars.reduce(
    (max, s) => Math.max(max, s.gws[0]?.gameweekId ?? 0),
    0
  );
  if (maxStarGw > 0 && (statsGwId === null || maxStarGw < statsGwId)) {
    statsGwId = maxStarGw;
  }

  const stars: ExclusiveStarCardItem[] = rawStars.map((star) => {
    const latest = star.gws[0] ?? null;
    const prevGw = star.gws[1] ?? null;
    const resolvedAvatar = resolveExclusiveAvatarKey(star.slug, star.avatarKey);
    const isRowLive = Boolean(
      latest &&
        activeGwState.isLiveGw &&
        latest.gameweekId === activeGwState.currentGwId &&
        !latest.isFinalized &&
        liveMap !== null
    );

    let latestGwPoints: number | null = latest ? latest.gwPoints : null;
    let totalPoints: number | null = latest ? latest.totalPoints : null;
    let captainPoints: number | null = null;

    if (latest) {
      const compactPicks = parseCompactPicks(latest.picks);
      if (isRowLive && liveMap) {
        let liveGross = 0;
        for (const pk of compactPicks) {
          const pts = liveMap.get(pk.e)?.points ?? pk.pts ?? 0;
          const mult =
            latest.activeChip === "BB" && pk.p >= 12
              ? Math.max(1, pk.m)
              : pk.m;
          if (mult > 0) liveGross += pts * mult;
          if (pk.c) {
            captainPoints = pts * Math.max(2, pk.m > 0 ? pk.m : 2);
          }
        }
        latestGwPoints = liveGross;
        totalPoints =
          prevGw !== null
            ? prevGw.totalPoints + liveGross - latest.transferCost
            : latest.totalPoints + (liveGross - latest.gwPoints);
      } else if (latest.captainPlayerId !== null) {
        const capPick = compactPicks.find(
          (pk) => pk.e === latest.captainPlayerId
        );
        if (capPick && typeof capPick.pts === "number") {
          captainPoints =
            capPick.pts * Math.max(2, capPick.m > 0 ? capPick.m : 2);
        }
      }
    }

    const resolvedLatestRank = latest
      ? resolveExclusiveLiveRanks({
          isFinalized: latest.isFinalized,
          useLive: isRowLive,
          storedGwPoints: latest.gwPoints,
          storedTotalPoints: latest.totalPoints,
          storedOverallRank: latest.overallRank,
          storedGwRank: null,
          liveGwGross: latestGwPoints ?? latest.gwPoints,
          liveTotalPoints: totalPoints ?? latest.totalPoints,
          transferCost: latest.transferCost,
          previousOverallRank: prevGw?.overallRank ?? null,
          previousTotalPoints: prevGw?.totalPoints ?? null,
          liveRankCtx,
        }).overallRank
      : null;

    const capMeta =
      latest?.captainPlayerId != null
        ? playerLookup[latest.captainPlayerId]
        : undefined;

    const sparkline: ExclusiveSparkPoint[] = [...star.gws]
      .reverse()
      .map((g, idx, arr) => {
        const isLast = idx === arr.length - 1;
        return {
          gw: g.gameweekId,
          points:
            isLast && isRowLive && latestGwPoints !== null
              ? latestGwPoints
              : g.gwPoints,
          rank: star.privacyShield
            ? null
            : isLast && isRowLive
              ? resolvedLatestRank
              : g.overallRank,
        };
      });

    const exposedRank = star.privacyShield ? null : resolvedLatestRank;
    const exposedPrevRank = star.privacyShield
      ? null
      : (prevGw?.overallRank ?? null);

    return {
      id: star.id,
      slug: star.slug,
      category: star.category as ExclusiveCategoryKey,
      categorySlug: slugFromCategory(star.category as ExclusiveCategoryKey),
      nameAr: star.nameAr,
      nameEn: star.nameEn,
      bioAr: star.bioAr,
      bioEn: star.bioEn,
      photoUrl: star.photoUrl,
      avatarKey: resolvedAvatar,
      clubCode: star.clubCode,
      clubLabelAr: star.clubLabelAr,
      clubLabelEn: star.clubLabelEn,
      allTimeRank: star.allTimeRank,
      privacyShield: star.privacyShield,
      countryIso: star.privacyShield ? null : star.countryIso,
      latestGwId: latest?.gameweekId ?? null,
      latestGwPoints,
      latestTransferCost: latest?.transferCost ?? 0,
      latestActiveChip: (latest?.activeChip as ExclusiveChipCode | null) ?? null,
      latestCaptain: capMeta
        ? {
            id: capMeta.id,
            code: capMeta.code,
            webName: capMeta.webName,
            teamCode: capMeta.teamCode,
            points: captainPoints,
          }
        : null,
      totalPoints,
      overallRank: exposedRank,
      previousOverallRank: exposedPrevRank,
      rankDelta: computeRankDelta(
        exposedRank,
        exposedPrevRank,
        star.privacyShield
      ),
      teamValueTenths: latest?.teamValue ?? null,
      bankTenths: latest?.bank ?? null,
      sparkline,
      isLiveGw: isRowLive,
    };
  });

  // Build All-Time Managers Aggregate Stats Bundle (Latest GW + Season + Available GWs)
  let allTimeStats: ExclusiveAllTimeStatsBundle | null = null;
  if (isAllTimeCategory && allTimeRows.length > 0) {
    const gwSet = new Set<number>();
    for (const s of allTimeRows) {
      for (const g of s.gws) gwSet.add(g.gameweekId);
    }
    const availableGameweeks = Array.from(gwSet).sort((a, b) => a - b);
    const resolvedLatestGw =
      statsGwId !== null && gwSet.has(statsGwId)
        ? statsGwId
        : availableGameweeks.length > 0
          ? availableGameweeks[availableGameweeks.length - 1]!
          : null;

    const latestGwStats = computeAllTimeStatsSnapshot({
      rows: allTimeRows,
      playerLookup,
      mode: "gw",
      targetGwId: resolvedLatestGw,
    });
    const seasonStats = computeAllTimeStatsSnapshot({
      rows: allTimeRows,
      playerLookup,
      mode: "season",
      targetGwId: null,
    });

    if (latestGwStats && seasonStats) {
      allTimeStats = {
        availableGameweeks,
        latestGwStats,
        seasonStats,
      };
    }
  }

  return {
    category,
    categorySlug: slugFromCategory(category),
    activeGwId: statsGwId,
    isLiveGw: Boolean(
      activeGwState.isLiveGw &&
        statsGwId !== null &&
        statsGwId === activeGwState.currentGwId
    ),
    categoryCounts,
    stars,
    allTimeStats,
  };
}

async function queryPublicStarBySlug(slug: string) {
  return prisma.exclusiveStar.findFirst({
    where: { slug, active: true },
    select: {
      ...PUBLIC_STAR_SELECT,
      gws: {
        orderBy: { gameweekId: "asc" },
        select: {
          gameweekId: true,
          gwPoints: true,
          totalPoints: true,
          transferCost: true,
          transfersCount: true,
          activeChip: true,
          overallRank: true,
          isFinalized: true,
        },
      },
    },
  });
}

const getCachedPublicStarBySlug = cachedRead(
  queryPublicStarBySlug,
  ["exclusive-star-profile-v3"],
  { revalidate: 600, tags: [TAGS.exclusiveTeams] }
);

async function queryStarGwSnapshot(starId: string, gameweekId: number) {
  return prisma.exclusiveStarGw.findUnique({
    where: {
      starId_gameweekId: {
        starId,
        gameweekId,
      },
    },
    select: {
      gameweekId: true,
      formation: true,
      activeChip: true,
      gwPoints: true,
      transferCost: true,
      transfersCount: true,
      pointsOnBench: true,
      totalPoints: true,
      teamValue: true,
      bank: true,
      overallRank: true,
      gwRank: true,
      picks: true,
      transfers: true,
      autoSubs: true,
      isFinalized: true,
    },
  });
}

const getCachedStarGwSnapshot = cachedRead(
  queryStarGwSnapshot,
  ["exclusive-star-gw-v2"],
  { revalidate: 600, tags: [TAGS.exclusiveTeams] }
);

/**
 * Full public detail view for `/exclusive-teams/[category]/[slug]`.
 */
export async function getExclusiveStarDetail(
  slug: string,
  requestedGwId?: number | null
): Promise<ExclusiveStarDetailData | null> {
  const [starRow, categoryCounts, playerLookup, activeGwState] =
    await Promise.all([
      getCachedPublicStarBySlug(slug),
      getCachedCategoryCounts(),
      getCachedPlayerLookupMap(),
      getCachedActiveGwState(),
    ]);

  if (!starRow) return null;

  let bestGwPoints: number | null = null;
  let bestGwId: number | null = null;
  let totalSeasonTransfers = 0;
  let totalSeasonHits = 0;

  for (const g of starRow.gws) {
    if (bestGwPoints === null || g.gwPoints > bestGwPoints) {
      bestGwPoints = g.gwPoints;
      bestGwId = g.gameweekId;
    }
    totalSeasonTransfers += g.transfersCount;
    totalSeasonHits += g.transferCost;
  }

  const starProfile: ExclusiveStarPublicProfile = {
    id: starRow.id,
    slug: starRow.slug,
    category: starRow.category as ExclusiveCategoryKey,
    categorySlug: slugFromCategory(starRow.category as ExclusiveCategoryKey),
    nameAr: starRow.nameAr,
    nameEn: starRow.nameEn,
    bioAr: starRow.bioAr,
    bioEn: starRow.bioEn,
    photoUrl: starRow.photoUrl,
    avatarKey: resolveExclusiveAvatarKey(starRow.slug, starRow.avatarKey),
    clubCode: starRow.clubCode,
    clubLabelAr: starRow.clubLabelAr,
    clubLabelEn: starRow.clubLabelEn,
    allTimeRank: starRow.allTimeRank,
    privacyShield: starRow.privacyShield,
    countryIso: starRow.privacyShield ? null : starRow.countryIso,
    chipsHistory: parseChipsHistory(starRow.chipsHistory, starRow.gws),
    career: parseCareerSummary(starRow.careerSeasons, starRow.privacyShield),
    bestGwPoints,
    bestGwId,
    totalSeasonTransfers,
    totalSeasonHits,
  };

  const availableIds = starRow.gws.map((g) => g.gameweekId);
  const chosenGwId =
    requestedGwId && availableIds.includes(requestedGwId)
      ? requestedGwId
      : availableIds.length > 0
        ? availableIds[availableIds.length - 1]!
        : null;

  let activeGw: ExclusiveStarGwView | null = null;
  let liveActivePoints: number | null = null;
  let liveActiveRank: number | null = null;

  if (chosenGwId !== null) {
    const gwRow = await getCachedStarGwSnapshot(starRow.id, chosenGwId);
    if (gwRow) {
      const chosenIdx = starRow.gws.findIndex(
        (g) => g.gameweekId === chosenGwId
      );
      const prevGwRow = chosenIdx > 0 ? starRow.gws[chosenIdx - 1] : null;
      const prevRank = prevGwRow?.overallRank ?? null;
      const prevTotalPoints = prevGwRow?.totalPoints ?? null;

      const isRowLive = Boolean(
        activeGwState.isLiveGw &&
          gwRow.gameweekId === activeGwState.currentGwId &&
          !gwRow.isFinalized
      );
      const [liveMap, liveRankCtx, teamFixtureMap] = isRowLive
        ? await Promise.all([
            loadLiveOverlayMap(gwRow.gameweekId),
            loadLiveRankContext(gwRow.gameweekId),
            loadGwTeamFixtureStateMap(gwRow.gameweekId, playerLookup),
          ])
        : [null, null, null];
      activeGw = buildPublicStarGwView({
        gwRow: {
          ...gwRow,
          activeChip: (gwRow.activeChip as ExclusiveChipCode | null) ?? null,
        },
        previousOverallRank: prevRank,
        previousTotalPoints: prevTotalPoints,
        privacyShield: starRow.privacyShield,
        isLiveGw: isRowLive,
        playerLookup,
        liveMap,
        liveRankCtx,
        teamFixtureMap,
      });
      if (isRowLive) {
        liveActivePoints = activeGw.gwPoints;
        liveActiveRank = activeGw.overallRank;
      }
    }
  }

  const history: ExclusiveGwHistoryChip[] = starRow.gws.map((g) => {
    const isLive = Boolean(
      activeGwState.isLiveGw &&
        g.gameweekId === activeGwState.currentGwId &&
        !g.isFinalized
    );
    return {
      gameweekId: g.gameweekId,
      gwPoints:
        isLive && liveActivePoints !== null ? liveActivePoints : g.gwPoints,
      transferCost: g.transferCost,
      activeChip: (g.activeChip as ExclusiveChipCode | null) ?? null,
      overallRank: starRow.privacyShield
        ? null
        : isLive && liveActiveRank !== null
          ? liveActiveRank
          : g.overallRank,
      isLive,
    };
  });

  return {
    star: starProfile,
    activeGw,
    history,
    categoryCounts,
  };
}

/**
 * Lightweight GW-only read used by `/api/exclusive-teams/[slug]?gw=X`.
 */
export async function getExclusiveStarGwView(
  slug: string,
  gwId: number
): Promise<ExclusiveStarGwView | null> {
  const [starRow, playerLookup, activeGwState] = await Promise.all([
    getCachedPublicStarBySlug(slug),
    getCachedPlayerLookupMap(),
    getCachedActiveGwState(),
  ]);

  if (!starRow) return null;

  const gwRow = await getCachedStarGwSnapshot(starRow.id, gwId);
  if (!gwRow) return null;

  const chosenIdx = starRow.gws.findIndex((g) => g.gameweekId === gwId);
  const prevGwRow = chosenIdx > 0 ? starRow.gws[chosenIdx - 1] : null;
  const prevRank = prevGwRow?.overallRank ?? null;
  const prevTotalPoints = prevGwRow?.totalPoints ?? null;

  const isRowLive = Boolean(
    activeGwState.isLiveGw &&
      gwRow.gameweekId === activeGwState.currentGwId &&
      !gwRow.isFinalized
  );
  const [liveMap, liveRankCtx, teamFixtureMap] = isRowLive
    ? await Promise.all([
        loadLiveOverlayMap(gwRow.gameweekId),
        loadLiveRankContext(gwRow.gameweekId),
        loadGwTeamFixtureStateMap(gwRow.gameweekId, playerLookup),
      ])
    : [null, null, null];

  return buildPublicStarGwView({
    gwRow: {
      ...gwRow,
      activeChip: (gwRow.activeChip as ExclusiveChipCode | null) ?? null,
    },
    previousOverallRank: prevRank,
    previousTotalPoints: prevTotalPoints,
    privacyShield: starRow.privacyShield,
    isLiveGw: isRowLive,
    playerLookup,
    liveMap,
    liveRankCtx,
    teamFixtureMap,
  });
}

/**
 * Admin-only listing returning masked FPL IDs (`••••482`).
 */
export async function listAdminExclusiveStars(): Promise<{
  stars: AdminExclusiveStarRow[];
  clubs: Array<{
    id: number;
    code: number;
    name: string;
    nameAr: string | null;
    shortName: string;
  }>;
  counts: ExclusiveCategoryCounts;
}> {
  const [rows, teams] = await Promise.all([
    prisma.exclusiveStar.findMany({
      select: {
        id: true,
        slug: true,
        category: true,
        nameAr: true,
        nameEn: true,
        bioAr: true,
        bioEn: true,
        photoUrl: true,
        avatarKey: true,
        clubCode: true,
        clubLabelAr: true,
        clubLabelEn: true,
        allTimeRank: true,
        sortOrder: true,
        privacyShield: true,
        active: true,
        fplManagerId: true,
        lastSyncedGw: true,
        lastSyncedAt: true,
        syncError: true,
        _count: {
          select: { gws: true },
        },
      },
      orderBy: [
        { category: "asc" },
        { allTimeRank: "asc" },
        { sortOrder: "asc" },
        { createdAt: "desc" },
      ],
    }),
    prisma.team.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        nameAr: true,
        shortName: true,
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const counts = emptyCategoryCounts();
  const stars: AdminExclusiveStarRow[] = rows.map((row) => {
    const cat = row.category as ExclusiveCategoryKey;
    counts[cat] = (counts[cat] ?? 0) + 1;
    return {
      id: row.id,
      slug: row.slug,
      category: cat,
      nameAr: row.nameAr,
      nameEn: row.nameEn,
      bioAr: row.bioAr,
      bioEn: row.bioEn,
      photoUrl: row.photoUrl,
      avatarKey: row.avatarKey,
      resolvedAvatarKey: resolveExclusiveAvatarKey(row.slug, row.avatarKey),
      clubCode: row.clubCode,
      clubLabelAr: row.clubLabelAr,
      clubLabelEn: row.clubLabelEn,
      allTimeRank: row.allTimeRank,
      sortOrder: row.sortOrder,
      privacyShield: row.privacyShield,
      active: row.active,
      maskedFplId: maskFplManagerId(row.fplManagerId),
      lastSyncedGw: row.lastSyncedGw,
      lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
      syncError: row.syncError,
      syncedGwCount: row._count.gws,
    };
  });

  for (const cat of EXCLUSIVE_CATEGORIES) {
    if (!(cat.key in counts)) counts[cat.key] = 0;
  }

  return { stars, clubs: teams, counts };
}
