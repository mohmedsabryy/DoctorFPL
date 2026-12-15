import {
  computeOfficialDreamTeamFallback,
  emptyDreamTeamStats,
  resolveDreamTeamFormation,
  sortDreamTeamLineup,
  type DreamTeamCandidate,
} from "@/lib/dream-team-engine";
import type {
  DreamTeamBoardData,
  DreamTeamGameweekOption,
  DreamTeamMode,
  DreamTeamPlayerItem,
  DreamTeamPlayerStats,
  DreamTeamTeamRef,
} from "@/lib/dream-team-types";
import {
  fetchBootstrap,
  fetchDreamTeam,
  fetchEventLive,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
} from "@/lib/fpl-cache";
import type {
  FplBootstrap,
  FplDreamTeamPayload,
  FplElement,
  FplEvent,
  FplEventLive,
  FplLiveElement,
} from "@/lib/fpl-types";
import { MemoryLruCache } from "@/lib/memory-cache";

/**
 * Zero-Database Official FPL Dream Team Service (`/dream-team` & `/api/dream-team`).
 *
 * Strictly makes ZERO Postgres / Prisma queries:
 * - Reads official FPL `/api/dream-team/{gw}/` & `/api/dream-team/` directly.
 * - Enriches metadata & GW stats from Redis-cached `bootstrap-static` and
 *   `event/{gw}/live` (with L1 in-process MemoryLruCache + L2 Upstash Redis).
 * - Immutable finished GWs (`finished && data_checked`) stay cached in Redis
 *   for 24h and L1 memory for 15m -> sub-millisecond warm reads.
 */

const BOOTSTRAP_L1_TTL_MS = 3 * 60 * 1000;
const FINISHED_L1_TTL_MS = 15 * 60 * 1000;
const LIVE_L1_TTL_MS = 45 * 1000;
const OVERALL_L1_TTL_MS = 5 * 60 * 1000;

const l1BootstrapCache = new MemoryLruCache<FplBootstrap>(
  "dream-team-bootstrap-v1",
  2
);
const l1DreamTeamCache = new MemoryLruCache<DreamTeamBoardData>(
  "dream-team-board-v1",
  42
);

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toPosId(raw: number): 1 | 2 | 3 | 4 {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) return raw;
  return 3;
}

/**
 * Loads `bootstrap-static` strictly from L1 -> Redis -> official FPL API.
 * Never touches Postgres.
 */
async function loadZeroDbBootstrap(): Promise<FplBootstrap | null> {
  const mem = l1BootstrapCache.get("current");
  if (mem) return mem;

  const cached = await cacheGet<FplBootstrap>(CACHE_KEYS.bootstrap());
  if (cached?.value && Array.isArray(cached.value.elements)) {
    l1BootstrapCache.set("current", cached.value, BOOTSTRAP_L1_TTL_MS);
    return cached.value;
  }

  const res = await fetchBootstrap();
  if (!res.ok) return null;

  l1BootstrapCache.set("current", res.data, BOOTSTRAP_L1_TTL_MS);
  cacheSet(CACHE_KEYS.bootstrap(), res.data, CACHE_TTL_SECONDS.bootstrap).catch(
    () => undefined
  );
  return res.data;
}

/**
 * Loads `event/{gw}/live/` strictly from Redis -> official FPL API (zero DB).
 */
async function loadZeroDbLiveEvent(
  gwId: number,
  isFinishedFinal: boolean
): Promise<FplEventLive | null> {
  const key = CACHE_KEYS.liveEvent(gwId);
  const cached = await cacheGet<FplEventLive>(key);
  if (cached?.value && Array.isArray(cached.value.elements)) {
    return cached.value;
  }

  const res = await fetchEventLive(gwId);
  if (!res.ok) return null;

  const ttl = isFinishedFinal
    ? CACHE_TTL_SECONDS.historicalLive
    : CACHE_TTL_SECONDS.liveEvent;
  cacheSet(key, res.data, ttl).catch(() => undefined);
  return res.data;
}

function buildAvailableGameweeks(
  events: readonly FplEvent[]
): {
  availableGameweeks: DreamTeamGameweekOption[];
  latestAvailableGwId: number;
  eventById: Map<number, FplEvent>;
} {
  const eventById = new Map<number, FplEvent>();
  const availableGameweeks: DreamTeamGameweekOption[] = [];

  for (const ev of events) {
    eventById.set(ev.id, ev);
    if (ev.finished || ev.is_current) {
      availableGameweeks.push({
        id: ev.id,
        finished: Boolean(ev.finished),
        dataChecked: Boolean(ev.data_checked),
        isCurrent: Boolean(ev.is_current),
        averageScore:
          typeof ev.average_entry_score === "number" && ev.average_entry_score > 0
            ? ev.average_entry_score
            : null,
        highestScore:
          typeof ev.highest_score === "number" && ev.highest_score > 0
            ? ev.highest_score
            : null,
      });
    }
  }

  availableGameweeks.sort((a, b) => a.id - b.id);

  const currentEv = availableGameweeks.find((g) => g.isCurrent);
  const latestAvailableGwId =
    currentEv?.id ??
    availableGameweeks[availableGameweeks.length - 1]?.id ??
    1;

  return { availableGameweeks, latestAvailableGwId, eventById };
}

function extractLiveStats(liveEl: FplLiveElement | undefined): DreamTeamPlayerStats {
  if (!liveEl?.stats) return emptyDreamTeamStats();
  const s = liveEl.stats;
  return {
    minutes: toNum(s.minutes),
    goals: toNum(s.goals_scored),
    assists: toNum(s.assists),
    cleanSheets: toNum(s.clean_sheets),
    goalsConceded: toNum(s.goals_conceded),
    saves: toNum(s.saves),
    bonus: toNum(s.bonus),
    bps: toNum(s.bps),
    defcon: toNum(s.defensive_contribution),
    yellowCards: toNum(s.yellow_cards),
    redCards: toNum(s.red_cards),
    ownGoals: toNum(s.own_goals),
    penaltiesSaved: toNum(s.penalties_saved),
    penaltiesMissed: toNum(s.penalties_missed),
    expectedGoals: toNum(s.expected_goals),
    expectedAssists: toNum(s.expected_assists),
  };
}

function extractSeasonStats(el: FplElement): DreamTeamPlayerStats {
  return {
    minutes: toNum(el.minutes),
    goals: toNum(el.goals_scored),
    assists: toNum(el.assists),
    cleanSheets: toNum(el.clean_sheets),
    goalsConceded: toNum(el.goals_conceded),
    saves: toNum(el.saves),
    bonus: toNum(el.bonus),
    bps: toNum(el.bps),
    defcon: toNum(el.defensive_contribution),
    yellowCards: toNum(el.yellow_cards),
    redCards: toNum(el.red_cards),
    ownGoals: toNum(el.own_goals),
    penaltiesSaved: toNum(el.penalties_saved),
    penaltiesMissed: toNum(el.penalties_missed),
    expectedGoals: toNum(el.expected_goals),
    expectedAssists: toNum(el.expected_assists),
  };
}

function buildTeamRefMap(bootstrap: FplBootstrap): Map<number, DreamTeamTeamRef> {
  const map = new Map<number, DreamTeamTeamRef>();
  for (const t of bootstrap.teams) {
    map.set(t.id, {
      id: t.id,
      code: t.code,
      name: t.name,
      shortName: t.short_name,
    });
  }
  return map;
}

function buildDreamTeamItem(params: {
  el: FplElement;
  team: DreamTeamTeamRef;
  points: number;
  slotPosition: number;
  isTopPlayer: boolean;
  stats: DreamTeamPlayerStats;
}): DreamTeamPlayerItem {
  const { el, team, points, slotPosition, isTopPlayer, stats } = params;
  return {
    id: el.id,
    code: el.code,
    webName: el.web_name,
    firstName: el.first_name,
    secondName: el.second_name,
    positionId: toPosId(el.element_type),
    team,
    points,
    slotPosition,
    isTopPlayer,
    nowCost: toNum(el.now_cost),
    selectedByPercent: toNum(el.selected_by_percent),
    totalSeasonPoints: toNum(el.total_points),
    dreamteamCount: toNum(el.dreamteam_count),
    stats,
  };
}

function assembleFromOfficialPayload(params: {
  payload: FplDreamTeamPayload;
  mode: DreamTeamMode;
  gameweekId: number | null;
  latestAvailableGwId: number;
  availableGameweeks: DreamTeamGameweekOption[];
  eventMeta: FplEvent | undefined;
  isProvisional: boolean;
  elementById: Map<number, FplElement>;
  teamById: Map<number, DreamTeamTeamRef>;
  liveById: Map<number, FplLiveElement>;
  fetchedAt: string;
}): DreamTeamBoardData | null {
  const {
    payload,
    mode,
    gameweekId,
    latestAvailableGwId,
    availableGameweeks,
    eventMeta,
    isProvisional,
    elementById,
    teamById,
    liveById,
    fetchedAt,
  } = params;

  const topId = payload.top_player?.id ?? null;
  const rawItems: DreamTeamPlayerItem[] = [];

  for (let idx = 0; idx < payload.team.length; idx++) {
    const entry = payload.team[idx];
    const el = elementById.get(entry.element);
    if (!el) continue;
    const team = teamById.get(el.team);
    if (!team) continue;

    const stats =
      mode === "gw"
        ? extractLiveStats(liveById.get(el.id))
        : extractSeasonStats(el);

    rawItems.push(
      buildDreamTeamItem({
        el,
        team,
        points: toNum(entry.points),
        slotPosition: toNum(entry.position, idx + 1),
        isTopPlayer: topId !== null ? el.id === topId : false,
        stats,
      })
    );
  }

  if (rawItems.length === 0) return null;

  const players = sortDreamTeamLineup(rawItems);
  let topPlayer = players.find((p) => p.isTopPlayer);
  if (!topPlayer) {
    topPlayer = [...players].sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      return b.stats.bps - a.stats.bps;
    })[0];
    if (topPlayer) topPlayer.isTopPlayer = true;
  }

  const totalPoints = players.reduce((acc, p) => acc + p.points, 0);
  const formation = resolveDreamTeamFormation(players);

  return {
    mode,
    gameweekId,
    latestAvailableGwId,
    availableGameweeks,
    formation,
    totalPoints,
    averageGwScore:
      mode === "gw" && eventMeta && eventMeta.average_entry_score > 0
        ? eventMeta.average_entry_score
        : null,
    highestGwScore:
      mode === "gw" &&
      eventMeta &&
      typeof eventMeta.highest_score === "number" &&
      eventMeta.highest_score > 0
        ? eventMeta.highest_score
        : null,
    isProvisional,
    topPlayer,
    players,
    fetchedAt,
  };
}

function buildFallbackBoard(params: {
  mode: DreamTeamMode;
  gameweekId: number | null;
  latestAvailableGwId: number;
  availableGameweeks: DreamTeamGameweekOption[];
  eventMeta: FplEvent | undefined;
  elementById: Map<number, FplElement>;
  teamById: Map<number, DreamTeamTeamRef>;
  liveById: Map<number, FplLiveElement>;
  fetchedAt: string;
}): DreamTeamBoardData | null {
  const {
    mode,
    gameweekId,
    latestAvailableGwId,
    availableGameweeks,
    eventMeta,
    elementById,
    teamById,
    liveById,
    fetchedAt,
  } = params;

  const candidates: DreamTeamCandidate[] = [];
  for (const el of elementById.values()) {
    if (!teamById.has(el.team)) continue;
    if (mode === "gw") {
      const live = liveById.get(el.id);
      if (!live) continue;
      candidates.push({
        id: el.id,
        positionId: toPosId(el.element_type),
        points: toNum(live.stats?.total_points),
        bps: toNum(live.stats?.bps),
        minutes: toNum(live.stats?.minutes),
      });
    } else {
      candidates.push({
        id: el.id,
        positionId: toPosId(el.element_type),
        points: toNum(el.total_points),
        bps: toNum(el.bps),
        minutes: toNum(el.minutes),
      });
    }
  }

  const computed = computeOfficialDreamTeamFallback(candidates);
  if (computed.selected.length === 0) return null;

  const topId = computed.topPlayer?.id ?? null;
  const rawItems: DreamTeamPlayerItem[] = [];

  for (let idx = 0; idx < computed.selected.length; idx++) {
    const sel = computed.selected[idx];
    const el = elementById.get(sel.id);
    if (!el) continue;
    const team = teamById.get(el.team);
    if (!team) continue;

    rawItems.push(
      buildDreamTeamItem({
        el,
        team,
        points: sel.points,
        slotPosition: idx + 1,
        isTopPlayer: topId !== null && el.id === topId,
        stats:
          mode === "gw"
            ? extractLiveStats(liveById.get(el.id))
            : extractSeasonStats(el),
      })
    );
  }

  const players = sortDreamTeamLineup(rawItems);
  const topPlayer = players.find((p) => p.isTopPlayer) ?? players[0];
  if (!topPlayer) return null;

  return {
    mode,
    gameweekId,
    latestAvailableGwId,
    availableGameweeks,
    formation: computed.formation,
    totalPoints: computed.totalPoints,
    averageGwScore:
      mode === "gw" && eventMeta && eventMeta.average_entry_score > 0
        ? eventMeta.average_entry_score
        : null,
    highestGwScore:
      mode === "gw" &&
      eventMeta &&
      typeof eventMeta.highest_score === "number" &&
      eventMeta.highest_score > 0
        ? eventMeta.highest_score
        : null,
    isProvisional: true,
    topPlayer,
    players,
    fetchedAt,
  };
}

/**
 * Loads the official FPL Dream Team (for a specific GW or Season Overall) with
 * ZERO database queries — strictly L1 Memory -> L2 Redis -> Official FPL API.
 */
export async function loadDreamTeamBoard(options?: {
  mode?: DreamTeamMode;
  gameweekId?: number | null;
}): Promise<DreamTeamBoardData | null> {
  const bootstrap = await loadZeroDbBootstrap();
  if (!bootstrap) return null;

  const { availableGameweeks, latestAvailableGwId, eventById } =
    buildAvailableGameweeks(bootstrap.events);

  const mode: DreamTeamMode = options?.mode === "overall" ? "overall" : "gw";

  let targetGwId: number | null = null;
  if (mode === "gw") {
    const requested = options?.gameweekId ?? null;
    if (
      requested !== null &&
      availableGameweeks.some((g) => g.id === requested)
    ) {
      targetGwId = requested;
    } else {
      targetGwId = latestAvailableGwId;
    }
  }

  const eventMeta = targetGwId !== null ? eventById.get(targetGwId) : undefined;
  const isFinishedFinal = Boolean(
    mode === "gw" && eventMeta?.finished && eventMeta?.data_checked
  );

  const l1Key = mode === "overall" ? "overall" : `gw:${targetGwId}`;
  const memHit = l1DreamTeamCache.get(l1Key);
  if (memHit) {
    return {
      ...memHit,
      latestAvailableGwId,
      availableGameweeks,
    };
  }

  const redisKey =
    mode === "overall"
      ? CACHE_KEYS.dreamTeamOverall()
      : CACHE_KEYS.dreamTeamGw(targetGwId ?? latestAvailableGwId);

  const redisHit = await cacheGet<DreamTeamBoardData>(redisKey);
  if (redisHit?.value && redisHit.value.players.length > 0) {
    const hydrated: DreamTeamBoardData = {
      ...redisHit.value,
      latestAvailableGwId,
      availableGameweeks,
    };
    const l1Ttl =
      mode === "overall"
        ? OVERALL_L1_TTL_MS
        : isFinishedFinal
          ? FINISHED_L1_TTL_MS
          : LIVE_L1_TTL_MS;
    l1DreamTeamCache.set(l1Key, hydrated, l1Ttl);
    return hydrated;
  }

  const elementById = new Map<number, FplElement>();
  for (const el of bootstrap.elements) {
    elementById.set(el.id, el);
  }
  const teamById = buildTeamRefMap(bootstrap);

  const [dtRes, liveEvent] = await Promise.all([
    fetchDreamTeam(mode === "gw" ? targetGwId : null),
    mode === "gw" && targetGwId !== null
      ? loadZeroDbLiveEvent(targetGwId, isFinishedFinal)
      : Promise.resolve(null),
  ]);

  const liveById = new Map<number, FplLiveElement>();
  if (liveEvent?.elements) {
    for (const el of liveEvent.elements) {
      liveById.set(el.id, el);
    }
  }

  const fetchedAt = new Date().toISOString();
  let board: DreamTeamBoardData | null = null;

  if (dtRes.ok && dtRes.data.team.length > 0) {
    board = assembleFromOfficialPayload({
      payload: dtRes.data,
      mode,
      gameweekId: targetGwId,
      latestAvailableGwId,
      availableGameweeks,
      eventMeta,
      isProvisional: mode === "gw" ? !isFinishedFinal : false,
      elementById,
      teamById,
      liveById,
      fetchedAt,
    });
  } else {
    board = buildFallbackBoard({
      mode,
      gameweekId: targetGwId,
      latestAvailableGwId,
      availableGameweeks,
      eventMeta,
      elementById,
      teamById,
      liveById,
      fetchedAt,
    });
  }

  if (!board) return null;

  const redisTtl =
    mode === "overall"
      ? CACHE_TTL_SECONDS.dreamTeamOverall
      : isFinishedFinal
        ? CACHE_TTL_SECONDS.dreamTeamFinished
        : CACHE_TTL_SECONDS.dreamTeamLive;
  const l1Ttl =
    mode === "overall"
      ? OVERALL_L1_TTL_MS
      : isFinishedFinal
        ? FINISHED_L1_TTL_MS
        : LIVE_L1_TTL_MS;

  l1DreamTeamCache.set(l1Key, board, l1Ttl);
  cacheSet(redisKey, board, redisTtl).catch(() => undefined);

  return board;
}
