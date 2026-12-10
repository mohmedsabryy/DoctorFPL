import {
  fetchBootstrap,
  fetchManagerEntry,
  isValidManagerId,
  type FplManagerPicks,
  type FplManagerSummary,
} from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import {
  loadManagerGwPicks,
  loadManagerHistory,
  loadManagerTransfers,
} from "@/lib/fpl-manager";
import type { FplBootstrap, FplElement } from "@/lib/fpl-types";
import { MemoryLruCache } from "@/lib/memory-cache";
import {
  reconstructFreeTransfersFromHistory,
  reconstructSquadPurchasePrices,
} from "@/lib/planner-engine";
import type { PlannerHistoricalChip } from "@/lib/planner-types";
import {
  buildManagerSquadPriceShield,
  computeDoctorPriceVerdict,
  computeHourlyPercentSpeed,
  computeMarketTemperature,
  estimateRemainingTransfersToTrigger,
  resolvePriceDeadlinesIso,
  resolvePriceTimingBucket,
} from "@/lib/price-changes-engine";
import type {
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  PriceChangesBoardData,
  PriceChangeTeamOption,
  PriceHistoryEventDto,
  PriceNightProjection,
  PriceTacticalTag,
} from "@/lib/price-changes-types";
import { prisma } from "@/lib/prisma";
import type { FplManagerHistory } from "@/lib/profile";
import {
  recordDetectedPriceChanges,
  type DetectedPriceChangeInput,
} from "@/server/sync/price-changes";
import { getPlayerBoard, queryPlayerBoard } from "./players";
import { dispatchOfficialPriceChangesBroadcast } from "./social-notifications";

/**
 * Server-side data engine for `/price-changes` (`توقعات تغيّر الأسعار`).
 *
 * Caching strategy (zero-lag, zero Neon bloat):
 * - L1 in-process MemoryLruCache (3 minutes) -> <1ms hot reads
 * - L2 Upstash Redis SWR (`price-changes:board:v1`, 15-min freshness matching
 *   official FPL price update cadence, 2h soft retention) + single-flight lock
 * - Combines live official 2026/27 FPL `bootstrap-static` prediction fields
 *   (`price_change_percent`, `price_change_hourly_rate`, 3-night projections,
 *   `price_change_locked_until`, `price_change_deadlines`) with cached
 *   `DoctorFPL xPts 3.1` + `Next 3` FDR from `getPlayerBoard()` and nightly
 *   `PriceChangeEvent` logs.
 */

const FRESHNESS_MS = 15 * 60 * 1000;
const L1_TTL_MS = 3 * 60 * 1000;
const LOCK_TTL_SECONDS = 90;

const l1BoardCache = new MemoryLruCache<{
  board: PriceChangesBoardData;
  storedAtMs: number;
}>("price-changes-board-v1", 2);

const l1SquadCache = new MemoryLruCache<ManagerSquadPriceShield>(
  "price-changes-squad-v1",
  64
);

function parseNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function parseIntSafe(value: unknown, fallback = 0): number {
  return Math.trunc(parseNum(value, fallback));
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function parseProjections(
  rawProjections: unknown,
  deadlinesIso: readonly string[],
  fallbackPct: number
): PriceNightProjection[] {
  const byOffset = new Map<number, PriceNightProjection>();

  if (Array.isArray(rawProjections)) {
    for (const item of rawProjections) {
      const rec = asRecord(item);
      if (!rec) continue;
      const offset = parseIntSafe(rec.offset, -1);
      if (offset !== 0 && offset !== 1 && offset !== 2) continue;
      const projectedPercent =
        Math.round(parseNum(rec.projected_percent, fallbackPct) * 10) / 10;
      const likelihood = Math.max(
        -5,
        Math.min(5, parseIntSafe(rec.likelihood, 0))
      );
      byOffset.set(offset, {
        offset,
        deadlineIso: deadlinesIso[offset] ?? deadlinesIso[0] ?? new Date().toISOString(),
        projectedPercent,
        likelihood,
      });
    }
  }

  return ([0, 1, 2] as const).map((offset) => {
    const found = byOffset.get(offset);
    if (found) return found;
    return {
      offset,
      deadlineIso:
        deadlinesIso[offset] ?? deadlinesIso[0] ?? new Date().toISOString(),
      projectedPercent: Math.round(fallbackPct * 10) / 10,
      likelihood: 0,
    };
  });
}

function inferTacticalTag(input: {
  positionId: number;
  xgiPer90: number;
  defconPer90: number;
  expectedGoalInvolvements: number;
  goalsScored: number;
  assists: number;
  minutes: number;
  starts: number;
  teamFinishedFixtures: number;
  form: number;
  status: string;
}): PriceTacticalTag {
  if (
    input.positionId === 2 &&
    input.minutes >= 270 &&
    input.xgiPer90 >= 0.24
  ) {
    return "oop";
  }

  if (
    (input.positionId === 2 && input.defconPer90 >= 9.4) ||
    (input.positionId === 3 && input.defconPer90 >= 11.2)
  ) {
    return "defcon";
  }

  const actualGa = input.goalsScored + input.assists;
  if (
    input.minutes >= 360 &&
    input.expectedGoalInvolvements >= 3.2 &&
    input.expectedGoalInvolvements - actualGa >= 1.6
  ) {
    return "due_haul";
  }

  if (
    input.teamFinishedFixtures >= 5 &&
    input.minutes >= 180 &&
    input.starts < Math.floor(input.teamFinishedFixtures * 0.45) &&
    input.form <= 2.2
  ) {
    return "dropped_risk";
  }

  return null;
}

async function loadPlayerBoardSafe() {
  try {
    return await getPlayerBoard();
  } catch {
    return await queryPlayerBoard();
  }
}

async function buildFreshPriceChangesBoard(): Promise<PriceChangesBoardData> {
  const now = new Date();
  const [liveBootRes, boardFresh, dbHistoryRows] = await Promise.all([
    fetchBootstrap(),
    loadPlayerBoardSafe(),
    prisma.priceChangeEvent.findMany({
      orderBy: [{ changeDate: "desc" }, { recordedAt: "desc" }],
      take: 300,
      select: {
        id: true,
        playerId: true,
        gameweekId: true,
        changeDate: true,
        oldCost: true,
        newCost: true,
        delta: true,
      },
    }),
  ]);

  const liveBoot: FplBootstrap | null = liveBootRes.ok ? liveBootRes.data : null;
  const source: "live_fpl" | "db_fallback" = liveBoot ? "live_fpl" : "db_fallback";

  // Fallback raw map from DB only when live FPL bootstrap failed
  const dbRawById = new Map<
    number,
    { raw: Record<string, unknown> | null; costChangeStart: number }
  >();
  if (!liveBoot) {
    const dbPlayers = await prisma.player.findMany({
      select: { id: true, costChangeStart: true, raw: true },
    });
    for (const p of dbPlayers) {
      dbRawById.set(p.id, {
        raw: asRecord(p.raw),
        costChangeStart: p.costChangeStart,
      });
    }
  }

  const liveElById = new Map<number, FplElement>();
  if (liveBoot) {
    for (const el of liveBoot.elements) {
      liveElById.set(el.id, el);
    }
  }

  const deadlinesIso = resolvePriceDeadlinesIso(
    liveBoot?.game_config?.settings?.price_change_deadlines ?? null,
    now
  );

  // Active & next GW resolution
  let activeGw = 1;
  let nextGw = 1;
  if (liveBoot && liveBoot.events.length > 0) {
    const cur = liveBoot.events.find((e) => e.is_current);
    const nxt = liveBoot.events.find((e) => e.is_next);
    activeGw = cur?.id ?? nxt?.id ?? 1;
    nextGw = nxt?.id ?? activeGw;
  } else {
    const gws = await prisma.gameweek.findMany({
      where: { OR: [{ isCurrent: true }, { isNext: true }] },
      select: { id: true, isCurrent: true, isNext: true },
    });
    const cur = gws.find((g) => g.isCurrent);
    const nxt = gws.find((g) => g.isNext);
    activeGw = cur?.id ?? nxt?.id ?? 1;
    nextGw = nxt?.id ?? activeGw;
  }

  const boardRows = boardFresh.data ?? [];

  // Detect any freshly executed nightly changes before the hourly cron runs
  const newlyDetectedChanges: DetectedPriceChangeInput[] = [];
  if (liveBoot) {
    for (const bp of boardRows) {
      const liveEl = liveElById.get(bp.id);
      if (liveEl && bp.nowCost > 0 && liveEl.now_cost !== bp.nowCost) {
        newlyDetectedChanges.push({
          playerId: bp.id,
          oldCost: bp.nowCost,
          newCost: liveEl.now_cost,
        });
      }
    }
    if (newlyDetectedChanges.length > 0) {
      const recorded = await recordDetectedPriceChanges(
        newlyDetectedChanges,
        activeGw,
        now
      ).catch(() => 0);
      if (recorded > 0) {
        void dispatchOfficialPriceChangesBroadcast().catch((err) => {
          console.error("[price-changes] Telegram dispatch failed:", err);
        });
      }
    }
  }

  const teamMap = new Map<number, PriceChangeTeamOption>();
  const players: PriceChangePlayerItem[] = [];

  for (const bp of boardRows) {
    if (!teamMap.has(bp.team.id)) {
      teamMap.set(bp.team.id, {
        id: bp.team.id,
        code: bp.team.code,
        shortName: bp.team.shortName,
        name: bp.team.name,
        nameAr: bp.team.nameAr,
      });
    }

    const liveEl = liveElById.get(bp.id);
    const dbFallback = dbRawById.get(bp.id);
    const rawRec = liveEl
      ? (liveEl as unknown as Record<string, unknown>)
      : (dbFallback?.raw ?? null);

    const nowCost = liveEl ? liveEl.now_cost : bp.nowCost;
    const costChangeEvent = liveEl
      ? liveEl.cost_change_event
      : bp.costChangeEvent;
    const costChangeStart = liveEl
      ? liveEl.cost_change_start
      : (dbFallback?.costChangeStart ?? parseIntSafe(rawRec?.cost_change_start, 0));
    const startCost = Math.max(30, nowCost - costChangeStart);

    const priceChangePercent =
      Math.round(parseNum(rawRec?.price_change_percent, 0) * 10) / 10;
    const hourlyTransferRate = parseIntSafe(
      rawRec?.price_change_hourly_rate,
      0
    );
    const rawLocked =
      typeof rawRec?.price_change_locked_until === "string" &&
      rawRec.price_change_locked_until.trim().length > 0 &&
      Date.parse(rawRec.price_change_locked_until) > now.getTime()
        ? rawRec.price_change_locked_until
        : null;
    const isCalibrating = Boolean(rawRec?.price_change_calibrating);

    const projections = parseProjections(
      rawRec?.price_change_projections,
      deadlinesIso,
      priceChangePercent
    );

    const hourlyPercentSpeed = computeHourlyPercentSpeed(projections);
    const estimatedTransfersLeft = estimateRemainingTransfersToTrigger({
      priceChangePercent,
      hourlyTransferRate,
      hourlyPercentSpeed,
      lockedUntilIso: rawLocked,
    });

    const tonightLikelihood = projections[0]?.likelihood ?? 0;
    let peakLikelihood = tonightLikelihood;
    for (const pr of projections) {
      if (Math.abs(pr.likelihood) > Math.abs(peakLikelihood)) {
        peakLikelihood = pr.likelihood;
      }
    }

    const timingBucket = resolvePriceTimingBucket({
      priceChangePercent,
      projections,
      lockedUntilIso: rawLocked,
    });

    const transfersInEvent = liveEl
      ? parseIntSafe(liveEl.transfers_in_event, bp.transfersInEvent ?? 0)
      : (bp.transfersInEvent ?? parseIntSafe(rawRec?.transfers_in_event, 0));
    const transfersOutEvent = liveEl
      ? parseIntSafe(liveEl.transfers_out_event, bp.transfersOutEvent ?? 0)
      : (bp.transfersOutEvent ?? parseIntSafe(rawRec?.transfers_out_event, 0));
    const netTransfersEvent = transfersInEvent - transfersOutEvent;
    const selectedByPercent = liveEl
      ? Math.round(parseNum(liveEl.selected_by_percent, bp.selectedByPercent ?? 0) * 10) / 10
      : Math.round((bp.selectedByPercent ?? 0) * 10) / 10;

    const status = liveEl ? liveEl.status : bp.status;
    const chanceOfPlaying = liveEl
      ? liveEl.chance_of_playing_next_round
      : bp.chanceOfPlaying;
    const newsRaw = liveEl ? liveEl.news : bp.news;
    const news = newsRaw && newsRaw.trim().length > 0 ? newsRaw.trim() : null;

    const form = liveEl
      ? Math.round(parseNum(liveEl.form, bp.form ?? 0) * 10) / 10
      : Math.round((bp.form ?? 0) * 10) / 10;
    const totalPoints = liveEl ? liveEl.total_points : bp.totalPoints;

    const next3Fixtures = bp.nextFixtures.slice(0, 3);
    const fdrValues = next3Fixtures
      .map((f) => f.difficulty)
      .filter((d): d is number => typeof d === "number" && Number.isFinite(d));
    const next3AvgFdr =
      fdrValues.length > 0
        ? Math.round(
            (fdrValues.reduce((s, v) => s + v, 0) / fdrValues.length) * 100
          ) / 100
        : 3;

    const gwXpts = Math.round((bp.xPtsBreakdown?.total ?? 0) * 10) / 10;
    const xptsGwId = bp.xPtsBreakdown?.gameweekId ?? nextGw;

    const tacticalTag = inferTacticalTag({
      positionId: bp.position.id,
      xgiPer90: bp.xgiPer90 ?? 0,
      defconPer90: bp.defconPer90 ?? 0,
      expectedGoalInvolvements: bp.expectedGoalInvolvements ?? 0,
      goalsScored: bp.goalsScored ?? 0,
      assists: bp.assists ?? 0,
      minutes: bp.minutes,
      starts: bp.starts ?? 0,
      teamFinishedFixtures: bp.teamFinishedFixtures,
      form,
      status,
    });

    const { verdict, reasonKey } = computeDoctorPriceVerdict({
      priceChangePercent,
      peakLikelihood,
      lockedUntilIso: rawLocked,
      gwXpts,
      next3AvgFdr,
      status,
      chanceOfPlaying,
      positionId: bp.position.id,
      tacticalTag,
    });

    const fullName = `${bp.firstName ?? ""} ${bp.secondName ?? ""}`.trim() || bp.webName;

    players.push({
      id: bp.id,
      code: bp.code,
      webName: bp.webName,
      webNameAr: bp.webNameAr,
      fullName,
      teamId: bp.team.id,
      teamCode: bp.team.code,
      teamShort: bp.team.shortName,
      teamName: bp.team.name,
      teamNameAr: bp.team.nameAr,
      positionId: bp.position.id,
      positionShort: bp.position.shortName,
      nowCost,
      startCost,
      costChangeEvent,
      costChangeStart,
      priceChangePercent,
      hourlyTransferRate,
      hourlyPercentSpeed,
      estimatedTransfersLeft,
      projections,
      tonightLikelihood,
      peakLikelihood,
      timingBucket,
      lockedUntilIso: rawLocked,
      isCalibrating,
      transfersInEvent,
      transfersOutEvent,
      netTransfersEvent,
      selectedByPercent,
      status,
      chanceOfPlaying,
      news,
      totalPoints,
      form,
      gwXpts,
      xptsGwId,
      next3Fixtures,
      next3AvgFdr,
      verdict,
      verdictReasonKey: reasonKey,
      tacticalTag,
    });
  }

  // Default order: highest absolute progress / imminent movement first
  players.sort((a, b) => {
    const absDiff =
      Math.abs(b.priceChangePercent) - Math.abs(a.priceChangePercent);
    if (Math.abs(absDiff) >= 0.05) return absDiff;
    return Math.abs(b.hourlyTransferRate) - Math.abs(a.hourlyTransferRate);
  });

  // Summary metrics
  let likelyRisersTonight = 0;
  let likelyFallersTonight = 0;
  let possibleRisers3d = 0;
  let possibleFallers3d = 0;
  let lockedCount = 0;
  let movedThisGwCount = 0;

  for (const p of players) {
    if (p.lockedUntilIso) lockedCount += 1;
    if (p.costChangeEvent !== 0) movedThisGwCount += 1;
    if (!p.lockedUntilIso) {
      const p0 = p.projections[0];
      if (
        p.priceChangePercent >= 95 ||
        (p0 && (p0.likelihood >= 4 || p0.projectedPercent >= 95))
      ) {
        likelyRisersTonight += 1;
      } else if (
        p.priceChangePercent <= -95 ||
        (p0 && (p0.likelihood <= -4 || p0.projectedPercent <= -95))
      ) {
        likelyFallersTonight += 1;
      }

      if (p.peakLikelihood >= 3 && p.priceChangePercent >= 50) {
        possibleRisers3d += 1;
      } else if (p.peakLikelihood <= -3 && p.priceChangePercent <= -50) {
        possibleFallers3d += 1;
      }
    }
  }

  const { marketTemperature, velocityRisersTotal, velocityFallersTotal } =
    computeMarketTemperature(players);

  const teams = [...teamMap.values()].sort((a, b) =>
    a.shortName.localeCompare(b.shortName)
  );

  // Merge any freshly recorded changes into history list immediately
  let historyRows = dbHistoryRows;
  if (newlyDetectedChanges.length > 0) {
    historyRows = await prisma.priceChangeEvent.findMany({
      orderBy: [{ changeDate: "desc" }, { recordedAt: "desc" }],
      take: 300,
      select: {
        id: true,
        playerId: true,
        gameweekId: true,
        changeDate: true,
        oldCost: true,
        newCost: true,
        delta: true,
      },
    });
  }

  const historyEvents: PriceHistoryEventDto[] = historyRows.map((r) => ({
    id: r.id,
    playerId: r.playerId,
    changeDate: r.changeDate,
    gameweekId: r.gameweekId,
    oldCost: r.oldCost,
    newCost: r.newCost,
    delta: r.delta,
  }));

  const historyDates = [...new Set(historyEvents.map((e) => e.changeDate))].sort(
    (a, b) => b.localeCompare(a)
  );

  return {
    fetchedAtIso: now.toISOString(),
    source,
    activeGw,
    nextGw,
    deadlinesIso,
    nextDeadlineIso: deadlinesIso[0] ?? now.toISOString(),
    summary: {
      likelyRisersTonight,
      likelyFallersTonight,
      possibleRisers3d,
      possibleFallers3d,
      lockedCount,
      movedThisGwCount,
      marketTemperature,
      velocityRisersTotal,
      velocityFallersTotal,
    },
    players,
    teams,
    historyEvents,
    historyDates,
  };
}

export async function loadPriceChangesBoard(options?: {
  forceRefresh?: boolean;
}): Promise<{
  board: PriceChangesBoardData;
  needsRefresh: boolean;
}> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const nowMs = Date.now();

  if (!forceRefresh) {
    const mem = l1BoardCache.get("current", nowMs);
    if (mem) {
      return {
        board: mem.board,
        needsRefresh: nowMs - mem.storedAtMs >= FRESHNESS_MS,
      };
    }

    const cached = await cacheGet<PriceChangesBoardData>(
      CACHE_KEYS.priceChangesBoard()
    );
    if (cached && cached.value && Array.isArray(cached.value.players)) {
      const fetchedMs = Date.parse(cached.fetchedAt);
      const ageMs = Number.isFinite(fetchedMs) ? nowMs - fetchedMs : FRESHNESS_MS;
      l1BoardCache.set(
        "current",
        {
          board: cached.value,
          storedAtMs: Number.isFinite(fetchedMs) ? fetchedMs : nowMs,
        },
        L1_TTL_MS,
        nowMs
      );
      return {
        board: cached.value,
        needsRefresh: ageMs >= FRESHNESS_MS,
      };
    }
  }

  const fresh = await buildFreshPriceChangesBoard();
  l1BoardCache.set(
    "current",
    { board: fresh, storedAtMs: nowMs },
    L1_TTL_MS,
    nowMs
  );
  await cacheSet(
    CACHE_KEYS.priceChangesBoard(),
    fresh,
    CACHE_TTL_SECONDS.priceChangesBoardSoft
  );

  return { board: fresh, needsRefresh: false };
}

export async function triggerBackgroundPriceChangesRefresh(): Promise<void> {
  const locked = await tryAcquireLock(
    CACHE_KEYS.priceChangesRefreshLock(),
    LOCK_TTL_SECONDS
  );
  if (!locked) return;

  try {
    const fresh = await buildFreshPriceChangesBoard();
    const nowMs = Date.now();
    l1BoardCache.set(
      "current",
      { board: fresh, storedAtMs: nowMs },
      L1_TTL_MS,
      nowMs
    );
    await cacheSet(
      CACHE_KEYS.priceChangesBoard(),
      fresh,
      CACHE_TTL_SECONDS.priceChangesBoardSoft
    );
  } catch (error) {
    console.error("[price-changes] background SWR refresh failed", error);
  }
}

function flattenChips(
  history: FplManagerHistory | null
): PlannerHistoricalChip[] {
  if (!history) return [];
  const out: PlannerHistoricalChip[] = [];
  for (const item of history.chips) {
    for (const gw of item.events) {
      out.push({ code: item.code, event: gw });
    }
  }
  out.sort((a, b) => a.event - b.event);
  return out;
}

async function readOrFetchEntrySummary(
  managerId: number,
  forceRefresh: boolean
): Promise<
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  if (!forceRefresh) {
    const cached = await cacheGet<FplManagerSummary>(
      CACHE_KEYS.entry(managerId)
    );
    if (cached) return { ok: true, manager: cached.value };
  }
  const fetched = await fetchManagerEntry(managerId);
  if (!fetched.ok) return fetched;
  await cacheSet(
    CACHE_KEYS.entry(managerId),
    fetched.manager,
    CACHE_TTL_SECONDS.entry
  );
  return fetched;
}

/**
 * Loads a manager's exact 15-player Squad Value Shield (Purchase Price, Current
 * Price, 50%-Profit Selling Price, Drop Cushion, and Risk Alerts).
 */
export async function loadManagerSquadPriceShield(
  managerId: number,
  boardPlayers: ReadonlyArray<PriceChangePlayerItem>,
  options?: { forceRefresh?: boolean; activeGw?: number }
): Promise<
  | { ok: true; shield: ManagerSquadPriceShield }
  | { ok: false; reason: "invalid_id" | "not_found" | "unavailable" }
> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, reason: "invalid_id" };
  }

  const forceRefresh = Boolean(options?.forceRefresh);
  const cacheKey = `${managerId}:${options?.activeGw ?? 0}`;
  if (!forceRefresh) {
    const mem = l1SquadCache.get(cacheKey);
    if (mem) return { ok: true, shield: mem };
  }

  const entryRes = await readOrFetchEntrySummary(managerId, forceRefresh);
  if (!entryRes.ok) return entryRes;

  const summary = entryRes.manager;
  const targetGw = Math.max(
    1,
    summary.currentEvent ?? options?.activeGw ?? 1
  );

  const [history, transfers, primaryPicks] = await Promise.all([
    loadManagerHistory(managerId, forceRefresh),
    loadManagerTransfers(managerId, forceRefresh),
    loadManagerGwPicks(managerId, targetGw),
  ]);

  if (!primaryPicks || primaryPicks.data.picks.length === 0) {
    return { ok: false, reason: "unavailable" };
  }

  let effectivePicks: FplManagerPicks = primaryPicks.data;
  let sourceGw = primaryPicks.sourceGw;
  let bankTenths =
    typeof effectivePicks.entryHistory?.bank === "number"
      ? effectivePicks.entryHistory.bank
      : typeof summary.bank === "number"
        ? summary.bank
        : 0;

  // Official FPL Free Hit revert: if latest locked GW used FH, use previous GW squad
  if (effectivePicks.activeChip === "freehit" && sourceGw > 1) {
    const prev = await loadManagerGwPicks(managerId, sourceGw - 1);
    if (prev && prev.data.picks.length > 0) {
      effectivePicks = prev.data;
      sourceGw = prev.sourceGw;
      const preFhRow = history?.current.find((r) => r.event === sourceGw);
      if (preFhRow) {
        bankTenths = preFhRow.bank;
      }
    }
  }

  const squadIds = effectivePicks.picks.map((p) => p.element);
  const starterIds = new Set(
    effectivePicks.picks.filter((p) => p.position <= 11).map((p) => p.element)
  );
  const firstEvent = history?.current[0]?.event ?? 1;
  const historicalChips = flattenChips(history);

  const playerById = new Map(boardPlayers.map((p) => [p.id, p]));
  const playerPriceMap = new Map(
    boardPlayers.map((p) => [
      p.id,
      { nowCost: p.nowCost, costChangeStart: p.costChangeStart },
    ])
  );

  let firstEventValueMap: Map<number, number> | undefined;
  if (firstEvent > 1 && squadIds.length > 0) {
    const statRows = await prisma.playerGameweekStat.findMany({
      where: { gameweekId: firstEvent, playerId: { in: squadIds } },
      select: { playerId: true, value: true },
    });
    firstEventValueMap = new Map();
    for (const row of statRows) {
      if (row.value > 0 && !firstEventValueMap.has(row.playerId)) {
        firstEventValueMap.set(row.playerId, row.value);
      }
    }
  }

  const squadPurchaseList = reconstructSquadPurchasePrices({
    squadIds,
    transfers: transfers ?? [],
    historicalChips,
    firstEvent,
    playerPriceMap,
    firstEventValueMap,
  });

  const freeTransfers = reconstructFreeTransfersFromHistory(
    history?.current ?? []
  );

  const shield = buildManagerSquadPriceShield({
    managerId: summary.id,
    managerName: summary.managerName,
    teamName: summary.teamName,
    overallRank: summary.overallRank,
    sourceGw,
    bankTenths,
    freeTransfers,
    starterIds,
    squadPurchaseList: squadPurchaseList.map((m) => ({
      playerId: m.id,
      purchasePrice: m.purchasePrice,
    })),
    playerById,
  });

  l1SquadCache.set(cacheKey, shield, 5 * 60 * 1000);
  return { ok: true, shield };
}
