import {
  FPL_MAX_PER_CLUB,
  FPL_SQUAD_QUOTA,
  FPL_SQUAD_SIZE,
  FPL_STARTING_BOUNDS,
  FPL_STARTING_SIZE,
  checkSubstitution,
  countPositions,
  getFormationLabel,
  isValidStartingXi,
  type FplPositionId,
} from "./fpl-rules";
import type { FplManagerTransfer } from "./fpl-api";
import type {
  ProjectedChipAdvisory,
  ProjectedSpecialGwEntry,
} from "./planner-intel-types";
import type {
  ChipRadarRecommendation,
  ChipTipItem,
  DoctorBenchCoverTip,
  DoctorCaptainPick,
  DoctorCaptainReasonKind,
  DoctorCaptaincyAdvice,
  DoctorChipCrisisReason,
  DoctorChipRebuildPlan,
  DoctorComboPlan,
  DoctorComboPlanKind,
  DoctorHoldShieldTip,
  DoctorPlannedChipContext,
  DoctorRollNextGwTip,
  DoctorRouteTimingKind,
  DoctorStrategyStyle,
  DoctorSuggestReport,
  DoctorTargetRoute,
  DoctorTargetRouteKind,
  DoctorTargetSolverResult,
  DoctorTransferLeg,
  DoctorUserConstraints,
  DoctorVerdictKind,
  ExpertRatingBreakdown,
  ExpertRatingInsight,
  PlannerChipAvailability,
  PlannerChipHalf,
  PlannerClubHealth,
  PlannerDataset,
  PlannerDraftOrigin,
  PlannerDraftPayload,
  PlannerGwDecision,
  PlannerGwFixtureTile,
  PlannerHistoricalChip,
  PlannerLineupPlan,
  PlannerNextGwSlot,
  PlannerPlayer,
  PlannerPriceSignalEntry,
  PlannerPriceSignalMap,
  PlannerPriceUrgencyResult,
  PlannerRecentTransfer,
  PlannerSquadMember,
  PlannerTransferMove,
  ResolvedGwTransferPair,
  ResolvedPitchSlot,
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
  SmartTransferSuggestion,
  SmartUpgradeReasonKind,
} from "./planner-types";
import type { FplChipCode, FplManagerGwPoint } from "./profile";

/**
 * DoctorFPL Pure Multi-Gameweek Team Planner Engine (`planner-engine.ts`).
 *
 * Implements 100% official 2026/27 Fantasy Premier League rules:
 * - Selling price 50% profit rule (`purchasePrice + floor((nowCost - purchasePrice) / 2)`),
 *   absorbing 100% of price drops, with zero value loss on same-GW sell + re-buy.
 * - Up to 5 banked Free Transfers (`1..5`), net transfer collapsing (`A->B->C` = 1 move),
 *   and `-4` hit deduction per extra transfer.
 * - Wildcard & Free Hit preserve banked Free Transfers without adding +1 or resetting to 1.
 * - Free Hit reverts squad, purchase prices, bank, and lineup automatically in the next GW,
 *   and blocks consecutive Free Hit activations (including across GW 19 -> GW 20).
 * - Two-half Chip sets: Half 1 expires after GW 19; Half 2 renews automatically in GW 20.
 * - Multi-GW `DoctorFPL xPts` projections (`2x` C, `3x` TC, `15-player` BB, net of hits),
 *   `Auto-Pick Best XI`, `Hit Worth-It` 3-GW horizon calculator, `Smart Upgrades`, and `Chip Radar`.
 */

export const FPL_MAX_FREE_TRANSFERS = 5;
export const FPL_HIT_COST = 4;
export const FPL_HALF_SEASON_SPLIT_GW = 19;
export const FPL_FINAL_GW = 38;
export const FPL_SCRATCH_BUDGET_TENTHS = 1000;
export const DEFAULT_DOCTOR_HORIZON_GWS = 5;
export const DOCTOR_SUGGEST_WINDOW_GWS = 3;

export function getDoctorSuggestMaxGw(baseGw: number): number {
  return Math.min(FPL_FINAL_GW, baseGw + DOCTOR_SUGGEST_WINDOW_GWS - 1);
}

export function isDoctorSuggestAvailableForGw(
  gw: number,
  baseGw: number
): boolean {
  return gw >= baseGw && gw <= getDoctorSuggestMaxGw(baseGw);
}

/**
 * Returns `true` when an FPL-linked/imported planner draft predates the latest
 * Gameweek deadline (`currentBaseGw - 1`) and should automatically pull the
 * manager's real post-deadline squad, bank, selling prices, free transfers,
 * lineup, and chips from official FPL. Never touches `"scratch"` drafts.
 */
export function isPlannerDraftStaleForGw(
  payload: PlannerDraftPayload,
  currentBaseGw: number
): boolean {
  if (payload.origin === "scratch") return false;
  if (currentBaseGw <= 1) return false;
  if (payload.baseGw < currentBaseGw) return true;
  const latestLockedGw = currentBaseGw - 1;
  if (
    typeof payload.sourceGw === "number" &&
    payload.sourceGw < latestLockedGw
  ) {
    const usedFreeHitInLockedGw = payload.historicalChips.some(
      (c) => c.code === "freehit" && c.event === latestLockedGw
    );
    if (!usedFreeHitInLockedGw) return true;
  }
  return false;
}

/**
 * Returns `true` only when a fetched manager seed actually reflects the newly
 * locked Gameweek (`currentBaseGw - 1`), rather than a temporary pre-update
 * 404 fallback to the previous Gameweek while FPL is still updating right
 * after a deadline.
 */
export function isSeedFreshForCurrentGw(
  payload: PlannerDraftPayload,
  currentBaseGw: number
): boolean {
  if (currentBaseGw <= 1) return true;
  const latestLockedGw = currentBaseGw - 1;
  if (payload.baseGw < currentBaseGw) return false;
  if (typeof payload.sourceGw !== "number") return true;
  if (payload.sourceGw >= latestLockedGw) return true;
  return payload.historicalChips.some(
    (c) => c.code === "freehit" && c.event === latestLockedGw
  );
}

export const ALL_FPL_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

/**
 * Remaining unspent Free Transfers in a resolved Gameweek state
 * (preserving full banked FTs on Wildcard / Free Hit).
 */
export function getRemainingFreeTransfers(
  gwState: ResolvedPlannerGwState
): number {
  if (
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit"
  ) {
    return gwState.freeTransfersAvailable;
  }
  return Math.max(0, gwState.freeTransfersAvailable - gwState.transfersCount);
}

/**
 * Shared tonight & multi-night price-change urgency resolver used identically across
 * Team Planner (`DoctorSuggestPanel`) and Ask Doctor (`ask-tools.ts`).
 *
 * When `options` includes `bankAfterTenths` and/or `outSellingPrices`, accounts for
 * exact FPL 50%-profit resale cushions and computes the exact `shortfallTenths` if an
 * overnight rise/drop would break the transfer plan's affordability!
 */
export function resolveTransferPriceUrgency(
  outIds: ReadonlyArray<number>,
  inIds: ReadonlyArray<number>,
  priceById:
    | PlannerPriceSignalMap
    | ReadonlyMap<number, PlannerPriceSignalEntry>
    | null
    | undefined,
  options?: {
    bankAfterTenths?: number;
    outSellingPrices?: Readonly<
      Record<number, { purchasePrice: number; nowCost: number }>
    >;
    deadlineIso?: string | null;
    nowMs?: number;
  }
): PlannerPriceUrgencyResult | null {
  if (!priceById) return null;
  const isMap =
    "get" in priceById &&
    typeof (priceById as ReadonlyMap<number, unknown>).get === "function";
  const lookup = (id: number): PlannerPriceSignalEntry | undefined =>
    isMap
      ? (priceById as ReadonlyMap<number, PlannerPriceSignalEntry>).get(id)
      : (priceById as PlannerPriceSignalMap)[id];

  const nowMs = options?.nowMs ?? Date.now();
  const deadlineMs = options?.deadlineIso
    ? Date.parse(options.deadlineIso)
    : Number.NaN;
  const bankAfter = options?.bankAfterTenths;

  const isFreshMarket = (entry: PlannerPriceSignalEntry | undefined): boolean => {
    if (!entry?.market?.asOf || !Array.isArray(entry.market.nights)) {
      return false;
    }
    const asOfMs = Date.parse(entry.market.asOf);
    if (!Number.isFinite(asOfMs)) return false;
    return Math.abs(nowMs - asOfMs) <= 24 * 3_600_000;
  };

  // Compute expected pre-deadline cost drift (tenths) from fresh multi-night projections
  let projectedRiseTenths = 0;
  let projectedDropLossTenths = 0;
  let primaryRiser: string | null = null;
  let primaryFaller: string | null = null;

  for (const id of inIds) {
    const item = lookup(id);
    if (!item) continue;
    let delta = 0;
    if (isFreshMarket(item) && item.market) {
      for (const night of item.market.nights) {
        const nMs = Date.parse(night.deadlineIso);
        if (Number.isFinite(deadlineMs) && Number.isFinite(nMs) && nMs >= deadlineMs) {
          continue;
        }
        const nightRises =
          night.projectedPercent >= 200
            ? 2
            : night.likelihood >= 3 || night.projectedPercent >= 95
              ? 1
              : 0;
        if (nightRises > delta) delta = nightRises;
      }
    }
    if (delta === 0 && item.tonightLikelihood >= 3) {
      delta = 1;
    }
    if (delta > 0) {
      projectedRiseTenths += delta;
      if (!primaryRiser) primaryRiser = item.webName;
    }
  }

  for (const id of outIds) {
    const item = lookup(id);
    if (!item) continue;
    let rawDrop = 0;
    if (isFreshMarket(item) && item.market) {
      for (const night of item.market.nights) {
        const nMs = Date.parse(night.deadlineIso);
        if (Number.isFinite(deadlineMs) && Number.isFinite(nMs) && nMs >= deadlineMs) {
          continue;
        }
        const nightDrops =
          night.projectedPercent <= -200
            ? 2
            : night.likelihood <= -3 || night.projectedPercent <= -95
              ? 1
              : 0;
        if (nightDrops > rawDrop) rawDrop = nightDrops;
      }
    }
    if (rawDrop === 0 && item.tonightLikelihood <= -3) {
      rawDrop = 1;
    }
    if (rawDrop > 0) {
      const priceMeta = options?.outSellingPrices?.[id];
      if (priceMeta) {
        const sellNow = calculateSellingPrice(
          priceMeta.purchasePrice,
          priceMeta.nowCost
        );
        const sellAfter = calculateSellingPrice(
          priceMeta.purchasePrice,
          Math.max(35, priceMeta.nowCost - rawDrop)
        );
        const actualLoss = Math.max(0, sellNow - sellAfter);
        if (actualLoss > 0) {
          projectedDropLossTenths += actualLoss;
          if (!primaryFaller) primaryFaller = item.webName;
        }
      } else {
        projectedDropLossTenths += rawDrop;
        if (!primaryFaller) primaryFaller = item.webName;
      }
    }
  }

  const totalCostPressure = projectedRiseTenths + projectedDropLossTenths;
  const shortfallTenths =
    typeof bankAfter === "number" && Number.isFinite(bankAfter)
      ? Math.max(0, totalCostPressure - Math.max(0, bankAfter))
      : undefined;

  if (primaryRiser) {
    return {
      urgency: "buy_tonight",
      playerName: primaryRiser,
      ...(shortfallTenths !== undefined && shortfallTenths > 0
        ? { shortfallTenths }
        : {}),
    };
  }
  if (primaryFaller) {
    return {
      urgency: "sell_tonight",
      playerName: primaryFaller,
      ...(shortfallTenths !== undefined && shortfallTenths > 0
        ? { shortfallTenths }
        : {}),
    };
  }
  return { urgency: "safe_to_wait", playerName: null };
}

/**
 * Extracts all planned chips across `horizonMap` into a compact GW -> chip map
 * shared identically by Team Planner and Ask Doctor solvers.
 */
export function extractPlannedChipsByGw(
  horizonMap: ReadonlyMap<number, ResolvedPlannerGwState> | null | undefined
): Record<number, FplChipCode | null> {
  const out: Record<number, FplChipCode | null> = {};
  if (!horizonMap) return out;
  for (const [gw, state] of horizonMap.entries()) {
    if (state.activeChip) {
      out[gw] = state.activeChip;
    }
  }
  return out;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function toPosId(raw: number): FplPositionId {
  if (raw === 1 || raw === 2 || raw === 3 || raw === 4) return raw;
  return 3;
}

export function makeEmptySlotToken(posId: FplPositionId, index: number): number {
  return -(posId * 100 + clampInt(index, 1, 99));
}

export function isEmptySlotToken(id: number): boolean {
  return Number.isInteger(id) && id <= -101 && id >= -499;
}

export function emptySlotPosFromToken(id: number): FplPositionId {
  return toPosId(Math.trunc(Math.abs(id) / 100));
}

export function allocateNextEmptySlotToken(
  posId: FplPositionId,
  usedTokens: ReadonlySet<number>
): number {
  for (let seq = 1; seq <= 20; seq += 1) {
    const candidate = makeEmptySlotToken(posId, seq);
    if (!usedTokens.has(candidate)) return candidate;
  }
  return makeEmptySlotToken(posId, 21);
}

const DEFAULT_EMPTY_SCRATCH_LINEUP: PlannerLineupPlan = {
  starterIds: [
    -101,
    -201,
    -202,
    -203,
    -204,
    -301,
    -302,
    -303,
    -304,
    -401,
    -402,
  ],
  benchIds: [-102, -205, -305, -403],
  captainId: null,
  viceCaptainId: null,
};

export function chipHalfForGw(gameweekId: number): PlannerChipHalf {
  return gameweekId <= FPL_HALF_SEASON_SPLIT_GW ? 1 : 2;
}

/**
 * Official FPL Selling Price rule (all values in tenths, e.g. `65` = £6.5m):
 * - Price drop or unchanged (`nowCost <= purchasePrice`): sell at `nowCost`.
 * - Price rise (`nowCost > purchasePrice`): keep 50% of profit rounded down.
 */
export function calculateSellingPrice(
  purchasePrice: number,
  nowCost: number
): number {
  const safePurchase = Math.max(30, Math.trunc(purchasePrice));
  const safeNow = Math.max(30, Math.trunc(nowCost));
  if (safeNow <= safePurchase) {
    return safeNow;
  }
  const profit = safeNow - safePurchase;
  return Math.min(safeNow, safePurchase + Math.floor(profit / 2));
}

/**
 * Simulates official FPL Free Transfer accumulation from the manager's inaugural
 * Gameweek through their latest completed/locked Gameweek.
 */
export function reconstructFreeTransfersFromHistory(
  currentRows: ReadonlyArray<FplManagerGwPoint>
): number {
  if (currentRows.length === 0) return 1;

  const sorted = [...currentRows].sort((a, b) => a.event - b.event);
  let ft = 1;

  for (let i = 1; i < sorted.length; i += 1) {
    const row = sorted[i]!;
    if (row.chipUsed === "wildcard" || row.chipUsed === "freehit") {
      ft = clampInt(ft, 1, FPL_MAX_FREE_TRANSFERS);
      continue;
    }
    const used = Math.max(0, Math.trunc(row.transfers));
    const remaining = Math.max(0, ft - used);
    ft = Math.min(FPL_MAX_FREE_TRANSFERS, remaining + 1);
  }

  return clampInt(ft, 1, FPL_MAX_FREE_TRANSFERS);
}

/**
 * Reconstructs each squad player's exact purchase price from `/entry/{id}/transfers/`,
 * ignoring temporary Free Hit GWs and falling back to GW1 price (`nowCost - costChangeStart`)
 * or first-event snapshot value when held continuously since team creation.
 */
export function reconstructSquadPurchasePrices({
  squadIds,
  transfers,
  historicalChips,
  firstEvent,
  playerPriceMap,
  firstEventValueMap,
}: {
  squadIds: ReadonlyArray<number>;
  transfers: ReadonlyArray<FplManagerTransfer>;
  historicalChips: ReadonlyArray<PlannerHistoricalChip>;
  firstEvent: number;
  playerPriceMap: ReadonlyMap<number, { nowCost: number; costChangeStart: number }>;
  firstEventValueMap?: ReadonlyMap<number, number>;
}): PlannerSquadMember[] {
  const freeHitEvents = new Set<number>(
    historicalChips
      .filter((chip) => chip.code === "freehit")
      .map((chip) => chip.event)
  );
  const latestWildcardEvent = historicalChips.reduce<number>(
    (maxEv, chip) => (chip.code === "wildcard" ? Math.max(maxEv, chip.event) : maxEv),
    0
  );

  const permanentTransfers = transfers.filter(
    (tr) => !freeHitEvents.has(tr.event)
  );

  return squadIds.map((playerId) => {
    for (let i = permanentTransfers.length - 1; i >= 0; i -= 1) {
      const tr = permanentTransfers[i]!;
      if (tr.elementIn === playerId && tr.elementInCost > 0) {
        if (latestWildcardEvent === 0 || tr.event >= latestWildcardEvent) {
          return { id: playerId, purchasePrice: tr.elementInCost };
        }
        break;
      }
    }

    const meta = playerPriceMap.get(playerId);
    // FPL's `/transfers/` endpoint omits Wildcard transfers: when a manager has played
    // a Wildcard and the player was not bought in a post-Wildcard transfer, NEVER fall back
    // to GW1 price (which fabricates phantom profit) — use current `nowCost` cleanly.
    if (latestWildcardEvent > 0 && meta) {
      return { id: playerId, purchasePrice: Math.max(35, meta.nowCost) };
    }

    if (firstEvent > 1 && firstEventValueMap?.has(playerId)) {
      const historicalVal = firstEventValueMap.get(playerId)!;
      if (historicalVal > 0) {
        return { id: playerId, purchasePrice: historicalVal };
      }
    }

    if (meta) {
      const gw1Price = Math.max(35, meta.nowCost - meta.costChangeStart);
      return { id: playerId, purchasePrice: gw1Price };
    }

    return { id: playerId, purchasePrice: 45 };
  });
}

function isPlayerOut(player: PlannerPlayer): boolean {
  return (
    player.status === "i" ||
    player.status === "s" ||
    player.status === "u" ||
    player.chanceOfPlaying === 0
  );
}

function isPlayerDoubtful(player: PlannerPlayer): boolean {
  return (
    !isPlayerOut(player) &&
    (player.status === "d" ||
      (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100))
  );
}

export function isPlayerOutInGw(
  player: PlannerPlayer,
  gameweekId: number
): boolean {
  if (player.status === "u") return true;
  if (
    player.status === "i" ||
    player.status === "s" ||
    player.chanceOfPlaying === 0
  ) {
    if (
      typeof player.returnFromGw === "number" &&
      gameweekId >= player.returnFromGw
    ) {
      return false;
    }
    return true;
  }
  return false;
}

function isPlayerDoubtfulInGw(
  player: PlannerPlayer,
  gameweekId: number,
  openGwId?: number
): boolean {
  if (isPlayerOutInGw(player, gameweekId)) return false;
  if (
    player.status === "d" ||
    (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100)
  ) {
    if (
      typeof openGwId === "number" &&
      gameweekId >= openGwId + 2 &&
      (player.chanceOfPlaying ?? 75) >= 50
    ) {
      return false;
    }
    return true;
  }
  return false;
}

export function getPlayerGwXpts(
  player: PlannerPlayer,
  gameweekId: number
): number {
  const val = player.xptsByGw[gameweekId];
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
}

export function getPlayerGwHaulProb(
  player: PlannerPlayer,
  gameweekId: number
): number {
  const pre = player.haulProbByGw?.[gameweekId];
  if (typeof pre === "number" && Number.isFinite(pre)) return pre;
  const xpts = getPlayerGwXpts(player, gameweekId);
  if (xpts <= 0) return 0;
  const xgiBonus = Math.min(0.12, (player.xgiPer90 ?? 0) * 0.16);
  const oopScale = player.tacticalProfile?.isOopAttacker ? 0.96 : 0.72;
  const posScale =
    player.position.id >= 3 ? 1.0 : player.position.id === 2 ? oopScale : 0.35;
  return Math.max(
    0,
    Math.min(0.75, ((xpts - 2.2) * 0.048 + xgiBonus) * posScale)
  );
}

export function getPlayerHorizonXpts(
  player: PlannerPlayer,
  fromGw: number,
  count: number
): number {
  let sum = 0;
  const end = Math.min(FPL_FINAL_GW, fromGw + count - 1);
  for (let gw = fromGw; gw <= end; gw += 1) {
    sum += getPlayerGwXpts(player, gw);
  }
  return round1(sum);
}

/** Exact sum of a player's projected xPts over an explicit list of Gameweek IDs (FH/WC aware). */
export function sumWindowXpts(
  player: PlannerPlayer,
  gws: ReadonlyArray<number>
): number {
  let sum = 0;
  for (const gw of gws) {
    sum += getPlayerGwXpts(player, gw);
  }
  return round1(sum);
}

/**
 * Resolves the exact evaluated Gameweek window for Doctor Suggest & Ask Doctor,
 * advancing strictly by scored (non-FH) Gameweeks and stopping before any planned Wildcard
 * even when a planned Free Hit sits in between.
 */
export function resolveDoctorTransferWindow({
  gw,
  isFreeHit,
  horizonGws,
  plannedChipsByGw,
}: {
  gw: number;
  isFreeHit: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): {
  evalGwList: number[];
  deadEndWcGw: number | null;
  skipFhGws: Set<number>;
  prepBbGw: number | null;
  plannedChipContext: DoctorPlannedChipContext | null;
} {
  const requestedHorizon =
    typeof horizonGws === "number" && horizonGws >= 1
      ? Math.min(8, Math.trunc(horizonGws))
      : DEFAULT_DOCTOR_HORIZON_GWS;

  let deadEndWcGw: number | null = null;
  const skipFhGws = new Set<number>();
  let prepBbGw: number | null = null;

  if (isFreeHit) {
    return {
      evalGwList: [gw],
      deadEndWcGw: null,
      skipFhGws,
      prepBbGw: null,
      plannedChipContext: null,
    };
  }

  const evalGwList: number[] = [gw];
  if (plannedChipsByGw) {
    if (plannedChipsByGw[gw] === "bboost") {
      prepBbGw = gw;
    }
    for (
      let g = gw + 1;
      g <= FPL_FINAL_GW && evalGwList.length < requestedHorizon;
      g += 1
    ) {
      const chip = plannedChipsByGw[g] ?? null;
      if (chip === "wildcard") {
        deadEndWcGw = g;
        break;
      }
      if (chip === "freehit") {
        skipFhGws.add(g);
        continue;
      }
      if (chip === "bboost" && g === gw + 1 && prepBbGw === null) {
        prepBbGw = g;
      }
      evalGwList.push(g);
    }
  } else {
    for (
      let g = gw + 1;
      g <= FPL_FINAL_GW && evalGwList.length < requestedHorizon;
      g += 1
    ) {
      evalGwList.push(g);
    }
  }

  const plannedChipContext: DoctorPlannedChipContext | null =
    deadEndWcGw !== null
      ? { kind: "dead_end_wc", chipGw: deadEndWcGw }
      : prepBbGw !== null && prepBbGw > gw
        ? { kind: "prep_bb", chipGw: prepBbGw }
        : skipFhGws.size > 0
          ? { kind: "skip_fh", chipGw: Math.min(...skipFhGws) }
          : null;

  return {
    evalGwList,
    deadEndWcGw,
    skipFhGws,
    prepBbGw,
    plannedChipContext,
  };
}

/**
 * Computes exact probability (`0..1`) that a player plays `0` minutes in `gw`,
 * using `minutesByGw` (`xMins 2.0`) when present or calibrated status/tier fallback.
 */
function getPlayerGwNoShowProb(
  player: PlannerPlayer,
  gw: number,
  gwFixtures: ReadonlyArray<{ isHome: boolean; difficulty: number }>
): number {
  if (isPlayerOutInGw(player, gw) || gwFixtures.length === 0) return 1;
  const xpts = getPlayerGwXpts(player, gw);
  if (xpts <= 0) return 1;

  const minsForecast = player.minutesByGw?.[gw];
  if (minsForecast && minsForecast.length > 0) {
    let prodNoPlay = 1;
    for (const leg of minsForecast) {
      const playProb = Math.min(0.995, Math.max(0, (leg[0] + leg[3]) / 100));
      prodNoPlay *= 1 - playProb;
    }
    return Math.min(1, Math.max(0.005, prodNoPlay));
  }

  if (player.status === "d" || (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100)) {
    const pPlay = Math.min(0.92, Math.max(0.15, (player.chanceOfPlaying ?? 75) / 100));
    return 1 - pPlay;
  }
  const tier = player.tacticalProfile?.participationTier;
  if (tier === "ironman") return 0.03;
  if (tier === "nailed") return 0.08;
  if (tier === "rotation") return 0.24;
  if (tier === "impact_sub") return 0.38;
  if (tier === "fringe") return 0.72;
  const fin = Math.max(1, player.teamFinishedFixtures || 1);
  const startRatio = Math.min(1, (player.starts ?? 0) / fin);
  return Math.min(0.85, Math.max(0.04, 1 - Math.min(0.96, startRatio + 0.08)));
}

function getPlayerGwTails(
  player: PlannerPlayer,
  gw: number
): [number, number] | null {
  const t = player.tailsByGw?.[gw];
  if (t && t.length === 2 && Number.isFinite(t[0]) && Number.isFinite(t[1])) {
    return t;
  }
  return null;
}

/**
 * Checks whether two players share a match fixture in `gw` (same club OR playing
 * against each other) so Vice-Captain selection diversifies against postponements.
 */
function doPlayersShareGwFixture(
  a: PlannerPlayer,
  b: PlannerPlayer,
  aFixtures: ReadonlyArray<{ opponentId: number }>,
  bFixtures: ReadonlyArray<{ opponentId: number }>
): boolean {
  if (a.team.id === b.team.id) return true;
  if (aFixtures.some((fx) => fx.opponentId === b.team.id)) return true;
  if (bFixtures.some((fx) => fx.opponentId === a.team.id)) return true;
  return false;
}

/**
 * Selects the optimal Smart Vice-Captain from `pool`, maximizing captaincy merit
 * minus minutes risk while penalizing candidates that share the Captain's exact
 * match fixture (protecting against weather/postponement wipeouts!).
 */
function selectSmartViceCaptain<T extends { player: PlannerPlayer }>({
  pool,
  captain,
  gw,
  getFixtures,
}: {
  pool: ReadonlyArray<T>;
  captain: T | null;
  gw: number;
  getFixtures: (
    p: PlannerPlayer
  ) => ReadonlyArray<{ opponentId: number; isHome: boolean; difficulty: number }>;
}): { vice: T | null; sharesFixture: boolean } {
  if (!captain || pool.length === 0) {
    return { vice: null, sharesFixture: false };
  }
  const capFx = getFixtures(captain.player);

  const nonGk = pool.filter(
    (item) => item.player.id !== captain.player.id && item.player.position.id !== 1
  );
  const candidates =
    nonGk.length > 0
      ? nonGk
      : pool.filter((item) => item.player.id !== captain.player.id);

  if (candidates.length === 0) {
    return { vice: null, sharesFixture: false };
  }

  let best: T | null = null;
  let bestScore = -Infinity;
  let bestShares = false;

  for (const item of candidates) {
    const p = item.player;
    const fxs = getFixtures(p);
    const xpts = getPlayerGwXpts(p, gw);
    const noShow = getPlayerGwNoShowProb(p, gw, fxs);
    const shares = doPlayersShareGwFixture(captain.player, p, capFx, fxs);
    const merit = scoreSquadCaptainMerit(p, gw, xpts, fxs);
    const minsPen = noShow * 3.2;
    const sharedFixturePen = shares ? 1.85 : 0;
    const score = merit - minsPen - sharedFixturePen;

    if (
      score > bestScore ||
      (score === bestScore &&
        best !== null &&
        xpts > getPlayerGwXpts(best.player, gw))
    ) {
      bestScore = score;
      best = item;
      bestShares = shares;
    }
  }

  return { vice: best, sharesFixture: bestShares };
}

/**
 * Selects the mathematical optimal 11-player Starting XI + Captain (`2x`) for a
 * single Gameweek across the entire Premier League pool (respecting `1 GKP`,
 * `3-5 DEF`, `2-5 MID`, `1-3 FWD`, and `<= 3` per club) to benchmark Squad Rating (`0..100`).
 */
export function computeOptimalGwXiXpts(
  players: ReadonlyArray<PlannerPlayer>,
  gameweekId: number
): number {
  const sorted = [...players]
    .map((p) => ({
      player: p,
      pos: toPosId(p.position.id),
      xpts: getPlayerGwXpts(p, gameweekId),
    }))
    .filter((item) => item.xpts > 0)
    .sort((a, b) => b.xpts - a.xpts);

  const clubCounts = new Map<number, number>();
  const posCounts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const picked: Array<{ xpts: number; pos: FplPositionId }> = [];

  const canTake = (teamId: number) =>
    (clubCounts.get(teamId) ?? 0) < FPL_MAX_PER_CLUB;

  const takeMinimums = (pos: FplPositionId, minCount: number) => {
    for (const item of sorted) {
      if (posCounts[pos] >= minCount) break;
      if (item.pos !== pos) continue;
      if (!canTake(item.player.team.id)) continue;
      picked.push({ xpts: item.xpts, pos });
      posCounts[pos] += 1;
      clubCounts.set(
        item.player.team.id,
        (clubCounts.get(item.player.team.id) ?? 0) + 1
      );
      item.xpts = -1;
    }
  };

  takeMinimums(1, FPL_STARTING_BOUNDS[1].min);
  takeMinimums(2, FPL_STARTING_BOUNDS[2].min);
  takeMinimums(3, FPL_STARTING_BOUNDS[3].min);
  takeMinimums(4, FPL_STARTING_BOUNDS[4].min);

  const remaining = sorted
    .filter((item) => item.xpts >= 0 && item.pos !== 1)
    .sort((a, b) => b.xpts - a.xpts);

  for (const item of remaining) {
    if (picked.length >= FPL_STARTING_SIZE) break;
    if (posCounts[item.pos] >= FPL_STARTING_BOUNDS[item.pos].max) continue;
    if (!canTake(item.player.team.id)) continue;
    picked.push({ xpts: item.xpts, pos: item.pos });
    posCounts[item.pos] += 1;
    clubCounts.set(
      item.player.team.id,
      (clubCounts.get(item.player.team.id) ?? 0) + 1
    );
  }

  if (picked.length === 0) return 60;
  picked.sort((a, b) => b.xpts - a.xpts);
  const sum = picked.reduce((acc, item) => acc + item.xpts, 0);
  const captainBonus = picked[0]?.xpts ?? 0;
  return Math.max(10, round1(sum + captainBonus));
}

/**
 * Given a squad (`0..15` players) and a candidate lineup plan, reconciles a
 * valid Starting XI + Bench + Captain + Vice-Captain.
 */
export function reconcileLineupForSquad(
  squadMembers: ReadonlyArray<PlannerSquadMember>,
  preferred: PlannerLineupPlan | null | undefined,
  playerMap: ReadonlyMap<number, PlannerPlayer>,
  gameweekId: number
): PlannerLineupPlan {
  const validPlayers = squadMembers
    .map((m) => playerMap.get(m.id))
    .filter((p): p is PlannerPlayer => p !== undefined);

  if (validPlayers.length === 0) {
    return {
      starterIds: [...DEFAULT_EMPTY_SCRATCH_LINEUP.starterIds],
      benchIds: [...DEFAULT_EMPTY_SCRATCH_LINEUP.benchIds],
      captainId: null,
      viceCaptainId: null,
    };
  }

  const squadSet = new Set(validPlayers.map((p) => p.id));

  if (validPlayers.length < FPL_SQUAD_SIZE) {
    // Partial squad (1..14 players): preserve exact starter/bench positions and keep `+ POS` empty tokens in-place!
    const realPosCounts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const p of validPlayers) {
      realPosCounts[toPosId(p.position.id)] += 1;
    }
    const emptyNeededByPos: Record<FplPositionId, number> = {
      1: Math.max(0, FPL_SQUAD_QUOTA[1] - realPosCounts[1]),
      2: Math.max(0, FPL_SQUAD_QUOTA[2] - realPosCounts[2]),
      3: Math.max(0, FPL_SQUAD_QUOTA[3] - realPosCounts[3]),
      4: Math.max(0, FPL_SQUAD_QUOTA[4] - realPosCounts[4]),
    };
    const emptyUsedByPos: Record<FplPositionId, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
    };

    const usedTokens = new Set<number>();
    const seenReal = new Set<number>();
    const starterIds: number[] = [];
    const benchIds: number[] = [];

    const slotPos = (id: number): FplPositionId =>
      id > 0 ? toPosId(playerMap.get(id)!.position.id) : emptySlotPosFromToken(id);

    const processPreferredList = (
      source: ReadonlyArray<number>,
      target: number[],
      maxCap: number
    ) => {
      for (const id of source) {
        if (target.length >= maxCap) break;
        if (id > 0) {
          if (squadSet.has(id) && !seenReal.has(id)) {
            seenReal.add(id);
            target.push(id);
          } else if (!squadSet.has(id) && playerMap.has(id)) {
            const removedPos = toPosId(playerMap.get(id)!.position.id);
            if (emptyUsedByPos[removedPos] < emptyNeededByPos[removedPos]) {
              const tok = allocateNextEmptySlotToken(removedPos, usedTokens);
              usedTokens.add(tok);
              emptyUsedByPos[removedPos] += 1;
              target.push(tok);
            }
          }
        } else if (isEmptySlotToken(id) && !usedTokens.has(id)) {
          const pos = emptySlotPosFromToken(id);
          if (emptyUsedByPos[pos] < emptyNeededByPos[pos]) {
            usedTokens.add(id);
            emptyUsedByPos[pos] += 1;
            target.push(id);
          }
        }
      }
    };

    if (preferred) {
      processPreferredList(preferred.starterIds, starterIds, FPL_STARTING_SIZE);
      processPreferredList(preferred.benchIds, benchIds, 4);
    }

    // Place any unplaced real squad members into matching empty tokens first, else append
    for (const p of validPlayers) {
      if (seenReal.has(p.id)) continue;
      seenReal.add(p.id);
      const pos = toPosId(p.position.id);

      const sEmptyIdx = starterIds.findIndex(
        (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === pos
      );
      if (sEmptyIdx !== -1) {
        starterIds[sEmptyIdx] = p.id;
        emptyUsedByPos[pos] = Math.max(0, emptyUsedByPos[pos] - 1);
        continue;
      }

      const bEmptyIdx = benchIds.findIndex(
        (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === pos
      );
      if (bEmptyIdx !== -1) {
        benchIds[bEmptyIdx] = p.id;
        emptyUsedByPos[pos] = Math.max(0, emptyUsedByPos[pos] - 1);
        continue;
      }

      const starterPosCount = starterIds.filter((id) => slotPos(id) === pos).length;
      if (
        starterIds.length < FPL_STARTING_SIZE &&
        starterPosCount < FPL_STARTING_BOUNDS[pos].max
      ) {
        starterIds.push(p.id);
      } else {
        benchIds.push(p.id);
      }
    }

    // Top up any remaining empty quota tokens so `starterIds.length + benchIds.length === 15`
    for (const pos of [1, 2, 3, 4] as const) {
      while (emptyUsedByPos[pos] < emptyNeededByPos[pos]) {
        const tok = allocateNextEmptySlotToken(pos, usedTokens);
        usedTokens.add(tok);
        emptyUsedByPos[pos] += 1;

        const starterPosCount = starterIds.filter((id) => slotPos(id) === pos).length;
        if (
          starterIds.length < FPL_STARTING_SIZE &&
          starterPosCount < FPL_STARTING_BOUNDS[pos].max
        ) {
          starterIds.push(tok);
        } else {
          benchIds.push(tok);
        }
      }
    }

    // Ensure goalkeeper slot sits at bench index 0 if present on bench
    const benchGkIdx = benchIds.findIndex((id) => slotPos(id) === 1);
    if (benchGkIdx > 0) {
      const [gkSlot] = benchIds.splice(benchGkIdx, 1);
      benchIds.unshift(gkSlot!);
    }

    // Stable sort starters by position group (1..4) so within-row column order stays untouched
    starterIds.sort((a, b) => slotPos(a) - slotPos(b));

    const realStarters = starterIds.filter((id) => id > 0);
    const cap =
      preferred?.captainId && realStarters.includes(preferred.captainId)
        ? preferred.captainId
        : (realStarters[0] ?? null);
    const vice =
      preferred?.viceCaptainId &&
      preferred.viceCaptainId !== cap &&
      realStarters.includes(preferred.viceCaptainId)
        ? preferred.viceCaptainId
        : (realStarters.find((id) => id !== cap) ?? null);

    return {
      starterIds,
      benchIds,
      captainId: cap,
      viceCaptainId: vice,
    };
  }

  // Full 15-player squad: preserve preferred starters/bench if already a legal XI
  if (preferred) {
    const prefStarters = preferred.starterIds.filter((id) => squadSet.has(id));
    const prefBench = preferred.benchIds.filter(
      (id) => squadSet.has(id) && !prefStarters.includes(id)
    );
    const uniqueStarters = Array.from(new Set(prefStarters));
    const uniqueBench = Array.from(new Set(prefBench));

    if (
      uniqueStarters.length === FPL_STARTING_SIZE &&
      uniqueBench.length === 4
    ) {
      const starterShapes = uniqueStarters.map((id) => ({
        positionId: toPosId(playerMap.get(id)!.position.id),
      }));
      const gkInBenchIdx = uniqueBench.findIndex(
        (id) => toPosId(playerMap.get(id)!.position.id) === 1
      );

      if (isValidStartingXi(starterShapes) && gkInBenchIdx !== -1) {
        const orderedBench = [
          uniqueBench[gkInBenchIdx]!,
          ...uniqueBench.filter((_, idx) => idx !== gkInBenchIdx),
        ];
        const sortedStarters = [...uniqueStarters].sort((a, b) => {
          const pa = playerMap.get(a)!;
          const pb = playerMap.get(b)!;
          return pa.position.id - pb.position.id;
        });

        const byXpts = [...sortedStarters].sort(
          (a, b) =>
            getPlayerGwXpts(playerMap.get(b)!, gameweekId) -
            getPlayerGwXpts(playerMap.get(a)!, gameweekId)
        );
        const cap =
          preferred.captainId && sortedStarters.includes(preferred.captainId)
            ? preferred.captainId
            : (byXpts[0] ?? sortedStarters[0]!);
        const vice =
          preferred.viceCaptainId &&
          preferred.viceCaptainId !== cap &&
          sortedStarters.includes(preferred.viceCaptainId)
            ? preferred.viceCaptainId
            : (byXpts.find((id) => id !== cap) ?? sortedStarters[1]!);

        return {
          starterIds: sortedStarters,
          benchIds: orderedBench,
          captainId: cap,
          viceCaptainId: vice,
        };
      }
    }
  }

  // Fallback to optimal XI selection from the 15 players
  return optimizeLineupForSquad(squadMembers, playerMap, gameweekId);
}

const LEGAL_FORMATIONS: ReadonlyArray<readonly [number, number, number]> = [
  [3, 4, 3],
  [3, 5, 2],
  [4, 3, 3],
  [4, 4, 2],
  [4, 5, 1],
  [5, 3, 2],
  [5, 4, 1],
  [5, 2, 3],
];

/**
 * 1-Tap Optimizer (`Auto-Pick Best XI & Captain`):
 * Evaluates all 8 official FPL formations to maximize calibrated `DoctorFPL xPts`,
 * avoids unnecessary tough-fixture defensive double-ups on close ties, selects
 * a nailed high-ceiling Captain `(C)` & fixture-diversified Vice-Captain `(V)`
 * aligned with `Expected Points`, and orders bench substitutes strictly by
 * auto-sub value (`1. Sub -> 3. Sub`).
 */
export function optimizeLineupForSquad(
  squadMembers: ReadonlyArray<PlannerSquadMember>,
  playerMap: ReadonlyMap<number, PlannerPlayer>,
  gameweekId: number,
  teamFixtures?: PlannerDataset["teamFixtures"],
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): PlannerLineupPlan {
  const valid = squadMembers
    .map((m) => playerMap.get(m.id))
    .filter((p): p is PlannerPlayer => p !== undefined);

  if (valid.length < FPL_SQUAD_SIZE) {
    return reconcileLineupForSquad(squadMembers, null, playerMap, gameweekId);
  }

  const getFixturesForPlayer = (p: PlannerPlayer) => {
    const fromDataset = teamFixtures?.[p.team.id]?.[gameweekId];
    if (fromDataset) return fromDataset;
    return p.nextFixtures
      .filter((f) => f.gameweekId === gameweekId)
      .map((f) => ({
        isHome: f.isHome,
        difficulty: f.difficulty ?? 3,
        opponentId: f.opponent.id,
      }));
  };

  const starterSelectionValue = (p: PlannerPlayer): number => {
    const xpts = getPlayerGwXpts(p, gameweekId);
    const outPenalty = isPlayerOutInGw(p, gameweekId) || xpts <= 0 ? -100 : 0;
    const fxs = getFixturesForPlayer(p);
    const hasHome = fxs.some((f) => f.isHome);
    const isDgw = fxs.length >= 2;
    const startsRatio =
      p.teamFinishedFixtures > 0
        ? (p.starts ?? 0) / p.teamFinishedFixtures
        : 0.75;
    const fullyFit =
      !isPlayerOutInGw(p, gameweekId) &&
      (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100);
    const doubtMicro =
      p.chanceOfPlaying !== null && p.chanceOfPlaying < 75 ? -0.03 : 0;

    // Micro tie-breakers (< 0.045 total so higher displayed xPts ALWAYS wins,
    // while exact xPts ties break realistically toward Home, nailed & attacking upside)
    const tieBreak =
      (isDgw ? 0.022 : hasHome ? 0.015 : 0) +
      (fullyFit && startsRatio >= 0.75 ? 0.012 : 0) +
      (p.position.id >= 3 ? 0.008 : 0) +
      (p.penaltiesOrder === 1 ? 0.005 : 0) +
      doubtMicro;

    return xpts + outPenalty + tieBreak;
  };

  const gkps = valid
    .filter((p) => toPosId(p.position.id) === 1)
    .sort((a, b) => starterSelectionValue(b) - starterSelectionValue(a));
  const defs = valid
    .filter((p) => toPosId(p.position.id) === 2)
    .sort((a, b) => starterSelectionValue(b) - starterSelectionValue(a));
  const mids = valid
    .filter((p) => toPosId(p.position.id) === 3)
    .sort((a, b) => starterSelectionValue(b) - starterSelectionValue(a));
  const fwds = valid
    .filter((p) => toPosId(p.position.id) === 4)
    .sort((a, b) => starterSelectionValue(b) - starterSelectionValue(a));

  const bestGk = gkps[0];
  let bestXi: PlannerPlayer[] | null = null;
  let bestXiScore = -Infinity;

  for (const [dCount, mCount, fCount] of LEGAL_FORMATIONS) {
    if (
      !bestGk ||
      defs.length < dCount ||
      mids.length < mCount ||
      fwds.length < fCount
    ) {
      continue;
    }

    const candidateXi = [
      bestGk,
      ...defs.slice(0, dCount),
      ...mids.slice(0, mCount),
      ...fwds.slice(0, fCount),
    ];

    let totalScore = candidateXi.reduce(
      (acc, p) => acc + starterSelectionValue(p),
      0
    );

    // Penalize stacking 2+ GKP/DEF starters from the same club in tough fixtures (FDR >= 4)
    const defClubCounts = new Map<number, { count: number; tough: boolean }>();
    for (const p of candidateXi) {
      if (toPosId(p.position.id) > 2) continue;
      const fxs = getFixturesForPlayer(p);
      const isTough =
        fxs.length === 0 ||
        (fxs.length === 1 && (fxs[0]?.difficulty ?? 3) >= 4);
      const prev = defClubCounts.get(p.team.id);
      defClubCounts.set(p.team.id, {
        count: (prev?.count ?? 0) + 1,
        tough: (prev?.tough ?? false) || isTough,
      });
    }
    for (const entry of defClubCounts.values()) {
      if (entry.count >= 2 && entry.tough) {
        totalScore -= 0.08 * (entry.count - 1);
      }
    }

    // Slight preference for balanced 3- or 4-defender formations on dead-even ties
    if (dCount <= 4 && fCount >= 2) {
      totalScore += 0.006;
    }

    if (totalScore > bestXiScore) {
      bestXiScore = totalScore;
      bestXi = candidateXi;
    }
  }

  const starterSet = new Set<number>(
    (bestXi ?? valid.slice(0, FPL_STARTING_SIZE)).map((p) => p.id)
  );

  const starters = valid
    .filter((p) => starterSet.has(p.id))
    .sort(
      (a, b) =>
        a.position.id - b.position.id ||
        starterSelectionValue(b) - starterSelectionValue(a)
    );

  const benchGk = gkps.find((p) => !starterSet.has(p.id)) ?? gkps[1];
  const benchOutfield = valid
    .filter((p) => !starterSet.has(p.id) && p.id !== benchGk?.id)
    .sort((a, b) => starterSelectionValue(b) - starterSelectionValue(a));

  // Unified Captaincy & Vice-Captaincy Selection (100% aligned with `computeCaptaincyAdvice`
  // and Ask Doctor `get_captaincy_analysis` / `get_team_audit_and_best_xi`).
  const isCleanStarterCandidate = (p: PlannerPlayer): boolean => {
    if (isPlayerOutInGw(p, gameweekId)) return false;
    if (isPlayerDoubtfulInGw(p, gameweekId)) return false;
    const fxs = getFixturesForPlayer(p);
    return fxs.length > 0 && getPlayerGwXpts(p, gameweekId) > 0;
  };

  const fitCaptainPool = starters.filter(isCleanStarterCandidate);
  const captainPool = fitCaptainPool.length > 0 ? fitCaptainPool : starters;

  const startersByCaptainScore = [...captainPool].sort((a, b) => {
    const xptsA = getPlayerGwXpts(a, gameweekId);
    const xptsB = getPlayerGwXpts(b, gameweekId);
    const scoreA = scoreNormalCaptainMetrics({
      player: a,
      gw: gameweekId,
      gwXpts: xptsA,
      gwFixtures: getFixturesForPlayer(a),
      clubHealthByTeamId,
    });
    const scoreB = scoreNormalCaptainMetrics({
      player: b,
      gw: gameweekId,
      gwXpts: xptsB,
      gwFixtures: getFixturesForPlayer(b),
      clubHealthByTeamId,
    });
    return scoreB - scoreA || xptsB - xptsA;
  });
  const captainPlayer = startersByCaptainScore[0] ?? starters[0] ?? null;
  const captainId = captainPlayer?.id ?? null;

  const fitVicePool = starters.filter(
    (p) =>
      p.id !== captainId &&
      toPosId(p.position.id) !== 1 &&
      isCleanStarterCandidate(p)
  );
  const viceBasePool =
    fitVicePool.length > 0
      ? fitVicePool
      : starters.filter((p) => p.id !== captainId);

  const smartVice = selectSmartViceCaptain({
    pool: viceBasePool.map((player) => ({ player })),
    captain: captainPlayer ? { player: captainPlayer } : null,
    gw: gameweekId,
    getFixtures: getFixturesForPlayer,
  });

  const viceCaptainId =
    smartVice.vice?.player.id ?? starters.find((s) => s.id !== captainId)?.id ?? null;

  return {
    starterIds: starters.map((p) => p.id),
    benchIds: [
      ...(benchGk ? [benchGk.id] : []),
      ...benchOutfield.map((p) => p.id),
    ],
    captainId,
    viceCaptainId,
  };
}

/**
 * Auto-completes any empty slots in a partial squad (or builds a complete
 * £100.0m 15-player squad from scratch) maximizing upcoming 5-GW `DoctorFPL xPts`
 * (or strictly 1-GW `baseGw` ceiling + minimal-cost bench when `isFreeHit` is active)
 * while strictly respecting budget (`bank >= 0`), positional quotas, and `<= 3` per club.
 */
export function autoCompleteSquadWithinBudget({
  currentSquad,
  availableBankTenths,
  players,
  baseGw,
  isFreeHit = false,
  teamFixtures,
}: {
  currentSquad: ReadonlyArray<PlannerSquadMember>;
  availableBankTenths: number;
  players: ReadonlyArray<PlannerPlayer>;
  baseGw: number;
  isFreeHit?: boolean;
  teamFixtures?: PlannerDataset["teamFixtures"];
}): { squad: PlannerSquadMember[]; remainingBankTenths: number } {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const workingSquad: PlannerSquadMember[] = [];
  const usedIds = new Set<number>();
  const clubCounts = new Map<number, number>();
  const posCounts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  const getFixturesForGw = (
    p: PlannerPlayer,
    gwId: number
  ): ReadonlyArray<{ isHome: boolean; difficulty: number | null }> => {
    const fromDataset = teamFixtures?.[p.team.id]?.[gwId];
    if (fromDataset !== undefined) return fromDataset;
    return p.nextFixtures.filter((fx) => fx.gameweekId === gwId);
  };

  for (const member of currentSquad) {
    const p = playerMap.get(member.id);
    if (!p || usedIds.has(p.id)) continue;
    const pos = toPosId(p.position.id);
    if (posCounts[pos] >= FPL_SQUAD_QUOTA[pos]) continue;
    if ((clubCounts.get(p.team.id) ?? 0) >= FPL_MAX_PER_CLUB) continue;

    workingSquad.push(member);
    usedIds.add(p.id);
    posCounts[pos] += 1;
    clubCounts.set(p.team.id, (clubCounts.get(p.team.id) ?? 0) + 1);
  }

  let bank = availableBankTenths;

  // Reserve enough budget for cheap PLAYING starters on outfield bench slots when affordable;
  // on 1-GW Free Hit, reserve strictly minimal legal bench floors to funnel max cash into XI.
  const minFloorByPos: Record<FplPositionId, number> = {
    1: 40,
    2: 43,
    3: 48,
    4: 52,
  };
  const absoluteMinByPos: Record<FplPositionId, number> = {
    1: 40,
    2: 40,
    3: 45,
    4: 45,
  };
  const minPlayingByPos: Record<FplPositionId, number> = {
    1: 999,
    2: 999,
    3: 999,
    4: 999,
  };
  for (const p of players) {
    const pos = toPosId(p.position.id);
    if (p.nowCost > 0 && p.nowCost < absoluteMinByPos[pos]) {
      absoluteMinByPos[pos] = p.nowCost;
    }
    if (
      p.nowCost > 0 &&
      !isPlayerOutInGw(p, baseGw) &&
      getPlayerGwXpts(p, baseGw) >= 2.2 &&
      p.nowCost < minPlayingByPos[pos]
    ) {
      minPlayingByPos[pos] = p.nowCost;
    }
  }
  for (const pos of [2, 3, 4] as const) {
    if (isFreeHit) {
      minFloorByPos[pos] = absoluteMinByPos[pos];
    } else {
      const cap = pos === 2 ? 45 : pos === 3 ? 50 : 56;
      minFloorByPos[pos] =
        minPlayingByPos[pos] < 999
          ? Math.min(cap, Math.max(absoluteMinByPos[pos], minPlayingByPos[pos]))
          : absoluteMinByPos[pos];
    }
  }
  minFloorByPos[1] = absoluteMinByPos[1];

  const reserveNeededForRemaining = (
    counts: Record<FplPositionId, number>,
    afterPos: FplPositionId
  ): number => {
    let needed = 0;
    for (const pos of [1, 2, 3, 4] as const) {
      const slotsLeft =
        FPL_SQUAD_QUOTA[pos] - counts[pos] - (pos === afterPos ? 1 : 0);
      if (slotsLeft > 0) {
        needed += slotsLeft * minFloorByPos[pos];
      }
    }
    return needed;
  };

  // Order missing slots so the core Starters pick first, followed by Bench Enablers.
  // In Free Hit mode, build all 11 starters first (choosing the strongest 11th-slot position
  // dynamically between 5th MID / 3rd FWD / 4th DEF for the target GW) then 4 minimal bench slots.
  let targetOrder: Array<{ pos: FplPositionId; benchRole: boolean }> = [
    { pos: 1, benchRole: false },
    { pos: 4, benchRole: false },
    { pos: 3, benchRole: false },
    { pos: 3, benchRole: false },
    { pos: 2, benchRole: false },
    { pos: 2, benchRole: false },
    { pos: 4, benchRole: false },
    { pos: 3, benchRole: false },
    { pos: 2, benchRole: false },
    { pos: 3, benchRole: false },
    { pos: 4, benchRole: true },
    { pos: 2, benchRole: true },
    { pos: 3, benchRole: true },
    { pos: 2, benchRole: true },
    { pos: 1, benchRole: true },
  ];

  if (isFreeHit) {
    const posBest5thMid = players
      .filter((p) => toPosId(p.position.id) === 3 && !isPlayerOutInGw(p, baseGw) && getFixturesForGw(p, baseGw).length > 0)
      .map((p) => getPlayerGwXpts(p, baseGw))
      .sort((a, b) => b - a)[4] ?? 0;
    const posBest3rdFwd = players
      .filter((p) => toPosId(p.position.id) === 4 && !isPlayerOutInGw(p, baseGw) && getFixturesForGw(p, baseGw).length > 0)
      .map((p) => getPlayerGwXpts(p, baseGw))
      .sort((a, b) => b - a)[2] ?? 0;
    const posBest4thDef = players
      .filter((p) => toPosId(p.position.id) === 2 && !isPlayerOutInGw(p, baseGw) && getFixturesForGw(p, baseGw).length > 0)
      .map((p) => getPlayerGwXpts(p, baseGw))
      .sort((a, b) => b - a)[3] ?? 0;

    const flexPos: FplPositionId =
      posBest5thMid >= posBest3rdFwd && posBest5thMid >= posBest4thDef
        ? 3
        : posBest3rdFwd >= posBest4thDef
          ? 4
          : 2;

    const benchOutfieldOrder: FplPositionId[] =
      flexPos === 3
        ? [4, 2, 2]
        : flexPos === 4
          ? [3, 2, 2]
          : [4, 3, 2];

    targetOrder = [
      { pos: 1, benchRole: false },
      { pos: 4, benchRole: false },
      { pos: 3, benchRole: false },
      { pos: 3, benchRole: false },
      { pos: 2, benchRole: false },
      { pos: 2, benchRole: false },
      { pos: 4, benchRole: false },
      { pos: 3, benchRole: false },
      { pos: 2, benchRole: false },
      { pos: 3, benchRole: false },
      { pos: flexPos, benchRole: false },
      ...benchOutfieldOrder.map((p) => ({ pos: p, benchRole: true })),
      { pos: 1, benchRole: true },
    ];
  }

  const remainingByPos: Record<FplPositionId, number> = {
    1: Math.max(0, FPL_SQUAD_QUOTA[1] - posCounts[1]),
    2: Math.max(0, FPL_SQUAD_QUOTA[2] - posCounts[2]),
    3: Math.max(0, FPL_SQUAD_QUOTA[3] - posCounts[3]),
    4: Math.max(0, FPL_SQUAD_QUOTA[4] - posCounts[4]),
  };

  const missingSlots: Array<{ pos: FplPositionId; benchRole: boolean }> = [];
  for (const step of targetOrder) {
    if (remainingByPos[step.pos] > 0) {
      missingSlots.push(step);
      remainingByPos[step.pos] -= 1;
    }
  }

  missingSlots.forEach(({ pos, benchRole }) => {
    const reserveAfter = reserveNeededForRemaining(posCounts, pos);
    const maxAffordable = bank - reserveAfter;
    const isBenchBudgetSlot = benchRole;

    const scoreAutoPickCandidate = (p: PlannerPlayer): number => {
      const gw0 = getPlayerGwXpts(p, baseGw);
      const immediateFixtures = getFixturesForGw(p, baseGw);

      if (isFreeHit) {
        if (isBenchBudgetSlot) {
          // Minimize Free Hit bench cost first, breaking ties toward playing enablers
          const playBonus = immediateFixtures.length > 0 && gw0 >= 1.5 ? 0.6 : 0;
          return -p.nowCost * 2.5 + gw0 * 0.45 + playBonus;
        }
        let fhFixtureAdj = 0;
        if (immediateFixtures.length === 0) {
          fhFixtureAdj -= 14.0;
        } else {
          const bestDiff = Math.min(
            ...immediateFixtures.map((fx) => fx.difficulty ?? 3)
          );
          const hasHome = immediateFixtures.some((fx) => fx.isHome);
          if (bestDiff <= 2) fhFixtureAdj += hasHome ? 1.3 : 0.85;
          else if (bestDiff === 4) fhFixtureAdj -= pos <= 2 ? 2.2 : 1.1;
          else if (bestDiff >= 5) fhFixtureAdj -= pos <= 2 ? 4.0 : 2.4;
          if (immediateFixtures.length >= 2) fhFixtureAdj += 2.4;
        }
        return gw0 * 2.15 + getPlayerGwHaulProb(p, baseGw) * 6.5 + fhFixtureAdj;
      }

      const gw1 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 1));
      const gw2 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 2));
      const gw3 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 3));
      const gw4 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 4));
      const frontWeighted =
        gw0 * 1.7 + gw1 * 1.32 + gw2 * 1.05 + gw3 * 0.82 + gw4 * 0.68;

      const nextGwFixtures =
        baseGw < FPL_FINAL_GW ? getFixturesForGw(p, baseGw + 1) : [];
      let fixtureAdjustment = 0;
      if (immediateFixtures.length === 0) {
        fixtureAdjustment -= 5.5;
      } else {
        const bestDiff = Math.min(
          ...immediateFixtures.map((fx) => fx.difficulty ?? 3)
        );
        const hasHome = immediateFixtures.some((fx) => fx.isHome);
        if (bestDiff <= 2) fixtureAdjustment += hasHome ? 1.4 : 0.9;
        else if (bestDiff === 4) fixtureAdjustment -= pos <= 2 ? 2.4 : 1.3;
        else if (bestDiff >= 5) fixtureAdjustment -= pos <= 2 ? 4.2 : 2.6;
        if (immediateFixtures.length >= 2) fixtureAdjustment += 2.2;
      }

      if (nextGwFixtures.length > 0) {
        const nextDiff = Math.min(
          ...nextGwFixtures.map((fx) => fx.difficulty ?? 3)
        );
        if (nextDiff <= 2) fixtureAdjustment += 0.65;
        else if (nextDiff >= 5) fixtureAdjustment -= 0.9;
      }

      if (isBenchBudgetSlot) {
        const horizon5 = getPlayerHorizonXpts(p, baseGw, 5);
        return (horizon5 + fixtureAdjustment * 0.35) / Math.max(4, p.nowCost / 10);
      }
      return frontWeighted + fixtureAdjustment;
    };

    const filterAutoPickPool = (strictFixtures: boolean) =>
      players.filter((p) => {
        if (toPosId(p.position.id) !== pos) return false;
        if (usedIds.has(p.id)) return false;
        if ((clubCounts.get(p.team.id) ?? 0) >= FPL_MAX_PER_CLUB) return false;
        if (p.nowCost > maxAffordable) return false;
        if (pos === 1 && !isBenchBudgetSlot && p.nowCost > (isFreeHit ? 62 : 56)) {
          return false;
        }
        if (isFreeHit && isBenchBudgetSlot && strictFixtures) {
          if (p.nowCost > absoluteMinByPos[pos] + 4) return false;
        }
        if (isPlayerOutInGw(p, baseGw)) return false;

        if (strictFixtures && !isBenchBudgetSlot) {
          if (isPlayerDoubtfulInGw(p, baseGw)) return false;
          const gwFx = getFixturesForGw(p, baseGw);
          if (gwFx.length === 0) return false;
          const allBrutal = gwFx.every((fx) => (fx.difficulty ?? 3) >= 5);
          if (allBrutal && gwFx.length === 1) return false;
          if (
            pos <= 2 &&
            gwFx.length === 1 &&
            (gwFx[0]!.difficulty ?? 3) >= 4 &&
            !gwFx[0]!.isHome
          ) {
            return false;
          }
        }
        return true;
      });

    const strictCandidates = filterAutoPickPool(true).sort(
      (a, b) =>
        scoreAutoPickCandidate(b) - scoreAutoPickCandidate(a) ||
        b.totalPoints - a.totalPoints
    );

    const relaxedCandidates =
      strictCandidates.length > 0
        ? strictCandidates
        : filterAutoPickPool(false).sort(
            (a, b) =>
              scoreAutoPickCandidate(b) - scoreAutoPickCandidate(a) ||
              b.totalPoints - a.totalPoints
          );

    const pick =
      relaxedCandidates[0] ??
      players
        .filter(
          (p) =>
            toPosId(p.position.id) === pos &&
            !usedIds.has(p.id) &&
            (clubCounts.get(p.team.id) ?? 0) < FPL_MAX_PER_CLUB
        )
        .sort((a, b) => a.nowCost - b.nowCost)[0];

    if (pick) {
      workingSquad.push({ id: pick.id, purchasePrice: pick.nowCost });
      usedIds.add(pick.id);
      posCounts[pos] += 1;
      clubCounts.set(pick.team.id, (clubCounts.get(pick.team.id) ?? 0) + 1);
      bank -= pick.nowCost;
    }
  });

  return { squad: workingSquad, remainingBankTenths: bank };
}

/**
 * Builds a clean default starter draft (`£100.0m`) for unlinked/guest visitors so
 * `/planner` opens with a live playable 15-man 2026/27 squad in under 3 seconds.
 */
export function buildDefaultStarterDraft(
  players: ReadonlyArray<PlannerPlayer>,
  baseGw: number
): PlannerDraftPayload {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const { squad, remainingBankTenths } = autoCompleteSquadWithinBudget({
    currentSquad: [],
    availableBankTenths: FPL_SCRATCH_BUDGET_TENTHS,
    players,
    baseGw,
  });

  const initialLineup = optimizeLineupForSquad(squad, playerMap, baseGw);

  return {
    version: 1,
    origin: "scratch",
    sourceManagerId: null,
    sourceTeamName: null,
    baseGw,
    initialBank: Math.max(0, remainingBankTenths),
    initialFreeTransfers: 1,
    bankOverride: null,
    ftOverride: null,
    initialSquad: squad,
    initialLineup,
    historicalChips: [],
    decisions: {},
  };
}

/**
 * Builds an empty 0-player £100.0m scratch draft when the user chooses
 * "Clear & Build from Scratch".
 */
export function buildEmptyScratchDraft(baseGw: number): PlannerDraftPayload {
  return {
    version: 1,
    origin: "scratch",
    sourceManagerId: null,
    sourceTeamName: null,
    baseGw,
    initialBank: FPL_SCRATCH_BUDGET_TENTHS,
    initialFreeTransfers: 1,
    bankOverride: null,
    ftOverride: null,
    initialSquad: [],
    initialLineup: {
      starterIds: [...DEFAULT_EMPTY_SCRATCH_LINEUP.starterIds],
      benchIds: [...DEFAULT_EMPTY_SCRATCH_LINEUP.benchIds],
      captainId: null,
      viceCaptainId: null,
    },
    historicalChips: [],
    decisions: {},
  };
}

function mapLineupThroughMoves(
  baseLineup: PlannerLineupPlan,
  moves: ReadonlyArray<PlannerTransferMove>,
  playerMap: ReadonlyMap<number, PlannerPlayer>
): PlannerLineupPlan {
  let starterIds = [...baseLineup.starterIds];
  let benchIds = [...baseLineup.benchIds];
  let captainId = baseLineup.captainId;
  let viceCaptainId = baseLineup.viceCaptainId;

  const usedTokens = new Set<number>(
    [...starterIds, ...benchIds].filter((id) => isEmptySlotToken(id))
  );

  for (const move of moves) {
    if (move.outId > 0 && move.inId > 0) {
      if (!starterIds.includes(move.inId) && !benchIds.includes(move.inId)) {
        starterIds = starterIds.map((id) =>
          id === move.outId ? move.inId : id
        );
        benchIds = benchIds.map((id) => (id === move.outId ? move.inId : id));
      }
      if (captainId === move.outId) captainId = move.inId;
      if (viceCaptainId === move.outId) viceCaptainId = move.inId;
    } else if (move.outId > 0 && move.inId === 0) {
      const outPos = toPosId(playerMap.get(move.outId)?.position.id ?? 3);
      const token = allocateNextEmptySlotToken(outPos, usedTokens);
      usedTokens.add(token);
      starterIds = starterIds.map((id) => (id === move.outId ? token : id));
      benchIds = benchIds.map((id) => (id === move.outId ? token : id));
      if (captainId === move.outId) captainId = null;
      if (viceCaptainId === move.outId) viceCaptainId = null;
    } else if (move.outId === 0 && move.inId > 0) {
      if (!starterIds.includes(move.inId) && !benchIds.includes(move.inId)) {
        const inPos = toPosId(playerMap.get(move.inId)?.position.id ?? 3);
        const sEmptyIdx = starterIds.findIndex(
          (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === inPos
        );
        if (sEmptyIdx !== -1) {
          starterIds[sEmptyIdx] = move.inId;
        } else {
          const bEmptyIdx = benchIds.findIndex(
            (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === inPos
          );
          if (bEmptyIdx !== -1) {
            benchIds[bEmptyIdx] = move.inId;
          } else {
            starterIds.push(move.inId);
          }
        }
      }
    }
  }

  return { starterIds, benchIds, captainId, viceCaptainId };
}

function getNext3ClubFixtures(
  teamFixtures: PlannerDataset["teamFixtures"],
  teamId: number,
  fromGw: number
): PlannerGwFixtureTile[] {
  const out: PlannerGwFixtureTile[] = [];
  const byGw = teamFixtures[teamId] ?? {};
  for (let gw = fromGw; gw <= FPL_FINAL_GW && out.length < 3; gw += 1) {
    const list = byGw[gw];
    if (list && list.length > 0) {
      for (const fx of list) {
        if (out.length < 3) out.push(fx);
      }
    }
  }
  return out;
}

function getNext3ClubGwSlots(
  teamFixtures: PlannerDataset["teamFixtures"],
  teamId: number,
  fromGw: number
): PlannerNextGwSlot[] {
  const out: PlannerNextGwSlot[] = [];
  const byGw = teamFixtures[teamId] ?? {};
  const endGw = Math.min(FPL_FINAL_GW, fromGw + 2);
  for (let gw = fromGw; gw <= endGw; gw += 1) {
    out.push({
      gameweekId: gw,
      fixtures: byGw[gw] ?? [],
    });
  }
  return out;
}

const REALISTIC_XI_BUDGET_TENTHS = 835;

/**
 * Computes a budget-realistic (`£83.5m` Starting XI, leaving `£16.5m` for 4 bench slots)
 * single-GW ceiling + #1 league captain projection for `Expert Rating` calibration.
 */
function computeRealisticGwBenchmark(
  players: ReadonlyArray<PlannerPlayer>,
  gameweekId: number
): { realisticXi2x: number; topCaptainXpts: number } {
  let topCaptainXpts = 6;
  const activePool: Array<{
    player: PlannerPlayer;
    pos: FplPositionId;
    xpts: number;
  }> = [];

  for (const p of players) {
    if (isPlayerOut(p)) continue;
    const xpts = getPlayerGwXpts(p, gameweekId);
    if (xpts > topCaptainXpts) topCaptainXpts = xpts;
    if (xpts > 0) {
      activePool.push({
        player: p,
        pos: toPosId(p.position.id),
        xpts,
      });
    }
  }

  if (activePool.length === 0) {
    return { realisticXi2x: 56, topCaptainXpts };
  }

  // Rank candidates by composite value + raw projection so £83.5m picks genuine stars + top value starters
  const ranked = [...activePool].sort((a, b) => {
    const scoreA = a.xpts * 0.76 + (a.xpts / Math.max(4, a.player.nowCost / 10)) * 2.1;
    const scoreB = b.xpts * 0.76 + (b.xpts / Math.max(4, b.player.nowCost / 10)) * 2.1;
    return scoreB - scoreA || b.xpts - a.xpts;
  });

  const usedIds = new Set<number>();
  const clubCounts = new Map<number, number>();
  const posCounts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const starters: Array<{ player: PlannerPlayer; pos: FplPositionId; xpts: number }> = [];
  let budgetLeft = REALISTIC_XI_BUDGET_TENTHS;

  const canAdd = (cand: { player: PlannerPlayer; pos: FplPositionId }, slotsRemainingAfter: number) => {
    if (usedIds.has(cand.player.id)) return false;
    if ((clubCounts.get(cand.player.team.id) ?? 0) >= FPL_MAX_PER_CLUB) return false;
    if (cand.pos === 1 && cand.player.nowCost > 58) return false;
    const minFloorNeeded = slotsRemainingAfter * 43;
    return cand.player.nowCost <= budgetLeft - minFloorNeeded;
  };

  const takePosMinimum = (pos: FplPositionId, minCount: number) => {
    for (const cand of ranked) {
      if (posCounts[pos] >= minCount) break;
      if (cand.pos !== pos) continue;
      const slotsAfter = FPL_STARTING_SIZE - starters.length - 1;
      if (!canAdd(cand, slotsAfter)) continue;
      starters.push(cand);
      usedIds.add(cand.player.id);
      posCounts[pos] += 1;
      clubCounts.set(cand.player.team.id, (clubCounts.get(cand.player.team.id) ?? 0) + 1);
      budgetLeft -= cand.player.nowCost;
    }
  };

  takePosMinimum(1, 1);
  takePosMinimum(2, 3);
  takePosMinimum(3, 2);
  takePosMinimum(4, 1);

  for (const cand of ranked) {
    if (starters.length >= FPL_STARTING_SIZE) break;
    if (cand.pos === 1) continue;
    if (posCounts[cand.pos] >= FPL_STARTING_BOUNDS[cand.pos].max) continue;
    const slotsAfter = FPL_STARTING_SIZE - starters.length - 1;
    if (!canAdd(cand, slotsAfter)) continue;
    starters.push(cand);
    usedIds.add(cand.player.id);
    posCounts[cand.pos] += 1;
    clubCounts.set(cand.player.team.id, (clubCounts.get(cand.player.team.id) ?? 0) + 1);
    budgetLeft -= cand.player.nowCost;
  }

  // Local 1-for-1 ceiling upgrade pass using leftover budget up to £83.5m
  const byPureXpts = [...activePool].sort((a, b) => b.xpts - a.xpts);
  for (let i = 0; i < starters.length && budgetLeft > 0; i += 1) {
    const cur = starters[i]!;
    for (const cand of byPureXpts) {
      if (cand.pos !== cur.pos || usedIds.has(cand.player.id)) continue;
      if (cand.xpts <= cur.xpts + 0.1) break;
      const extraCost = cand.player.nowCost - cur.player.nowCost;
      if (extraCost > budgetLeft) continue;
      const nextClubCount =
        (clubCounts.get(cand.player.team.id) ?? 0) -
        (cand.player.team.id === cur.player.team.id ? 1 : 0);
      if (nextClubCount >= FPL_MAX_PER_CLUB) continue;

      usedIds.delete(cur.player.id);
      clubCounts.set(cur.player.team.id, (clubCounts.get(cur.player.team.id) ?? 1) - 1);
      starters[i] = cand;
      usedIds.add(cand.player.id);
      clubCounts.set(cand.player.team.id, (clubCounts.get(cand.player.team.id) ?? 0) + 1);
      budgetLeft -= extraCost;
      break;
    }
  }

  const totalBase = starters.reduce((acc, s) => acc + s.xpts, 0);
  const bestCap = starters.reduce((mx, s) => (s.xpts > mx ? s.xpts : mx), 0);
  return {
    realisticXi2x: Math.max(20, round1(totalBase + bestCap)),
    topCaptainXpts,
  };
}

/**
 * Multi-dimensional `DoctorFPL Expert Rating` engine (`0.0% .. 99.4%`).
 *
 * Evaluates every club situation and every player situation across 5 weighted pillars:
 * 1. Starting XI Firepower, Benched-Points Check & Club Defensive Matchup Fit (`48%`)
 * 2. Captaincy & Vice-Captaincy Ceiling vs Own Squad & League Talisman (`16%`)
 * 3. 3-Gameweek Club Schedule Horizon, Fixture Swings & Triple-Up Trap Detection (`16%`)
 * 4. Player Minutes Security, Injury/Doubt Flags & Auto-Sub Bench Cover (`12%`)
 * 5. Budget Utilization (Idle Bank Cash / Over-Budget) & 3-GW Hit EV Discipline (`8%`)
 */
function evaluateExpertSquadRating({
  gw,
  squadResolved,
  startersResolved,
  benchResolved,
  activeArmbandId,
  captainId,
  viceCaptainId,
  validatedChip,
  currentBank,
  hitCost,
  horizonTransferNetXpts,
  pureXi2x,
  playerMap,
  teamFixtures,
  benchmarksByGw,
  optimalXiXptsByGw,
}: {
  gw: number;
  squadResolved: ReadonlyArray<ResolvedSquadPlayer>;
  startersResolved: ReadonlyArray<ResolvedSquadPlayer>;
  benchResolved: ReadonlyArray<ResolvedSquadPlayer>;
  activeArmbandId: number | null;
  captainId: number | null;
  viceCaptainId: number | null;
  validatedChip: FplChipCode | null;
  currentBank: number;
  hitCost: number;
  horizonTransferNetXpts: number;
  pureXi2x: number;
  playerMap: ReadonlyMap<number, PlannerPlayer>;
  teamFixtures: PlannerDataset["teamFixtures"];
  benchmarksByGw: ReadonlyMap<number, { realisticXi2x: number; topCaptainXpts: number }>;
  optimalXiXptsByGw: Record<number, number>;
}): ExpertRatingBreakdown {
  if (squadResolved.length === 0 || startersResolved.length === 0) {
    return {
      overallPct: 0,
      lineupScore: 0,
      captaincyScore: 0,
      fixtureHorizonScore: 0,
      availabilityBenchScore: 0,
      efficiencyScore: 0,
      insights: [{ kind: "incomplete_squad", picked: squadResolved.length }],
    };
  }

  const insights: Array<{ priority: number; item: ExpertRatingInsight }> = [];
  const isComplete = squadResolved.length === FPL_SQUAD_SIZE;
  if (!isComplete) {
    insights.push({
      priority: 100,
      item: { kind: "incomplete_squad", picked: squadResolved.length },
    });
  }

  const gwBench = benchmarksByGw.get(gw) ?? {
    realisticXi2x: 62,
    topCaptainXpts: 7.5,
  };
  const leagueDreamXi =
    optimalXiXptsByGw[gw] ?? gwBench.realisticXi2x * 1.1;

  // Strict benchmark blending £83.5m ceiling with unconstrained league ceiling (zero freebie inflation)
  const strictTargetBenchmark =
    validatedChip === "freehit"
      ? gwBench.realisticXi2x * 0.55 + leagueDreamXi * 0.45
      : gwBench.realisticXi2x * 0.72 + leagueDreamXi * 0.28;

  // ── Pillar 1: Starting XI Strength, Bench Optimization & Matchup Risk (48%) ──
  const xiRatio = pureXi2x / Math.max(18, strictTargetBenchmark);
  let lineupScore =
    Math.pow(Math.min(1.02, Math.max(0, xiRatio)), 1.08) * 93.5;

  // Check if user left higher-xP healthy players on the bench
  if (isComplete && validatedChip !== "bboost") {
    const optimalOwn = optimizeLineupForSquad(
      squadResolved.map((s) => ({
        id: s.player.id,
        purchasePrice: s.purchasePrice,
      })),
      playerMap,
      gw,
      teamFixtures
    );
    const optStarterSet = new Set(optimalOwn.starterIds);
    let optimalOwnXi2x = 0;
    for (const s of squadResolved) {
      if (!optStarterSet.has(s.player.id)) continue;
      optimalOwnXi2x +=
        s.player.id === optimalOwn.captainId ? s.gwXpts * 2 : s.gwXpts;
    }
    const benchLeftDelta = round1(Math.max(0, optimalOwnXi2x - pureXi2x));
    if (benchLeftDelta >= 0.7) {
      lineupScore -= Math.min(16, benchLeftDelta * 3.1);
      insights.push({
        priority: 78,
        item: { kind: "bench_points_left", deltaPts: benchLeftDelta },
      });
    }
  }

  // Per-starter fixture difficulty & away variance + club defensive double-up check
  const defStartersByClub = new Map<
    number,
    { count: number; clubShort: string; fixtures: PlannerGwFixtureTile[] }
  >();
  let toughStarterPenalty = 0;

  for (const s of startersResolved) {
    if (s.gwFixtures.length === 1) {
      const fx = s.gwFixtures[0]!;
      if (fx.difficulty >= 5) toughStarterPenalty += 2.1;
      else if (fx.difficulty === 4) toughStarterPenalty += 1.0;
      if (!fx.isHome && fx.difficulty >= 3) toughStarterPenalty += 0.35;
    }

    if (s.player.position.id <= 2) {
      const prev = defStartersByClub.get(s.player.team.id);
      if (prev) {
        prev.count += 1;
      } else {
        defStartersByClub.set(s.player.team.id, {
          count: 1,
          clubShort: s.player.team.shortName,
          fixtures: s.gwFixtures,
        });
      }
    }
  }
  lineupScore -= Math.min(14, toughStarterPenalty);

  for (const entry of defStartersByClub.values()) {
    if (entry.count >= 2) {
      const isToughOrBlank =
        entry.fixtures.length === 0 ||
        entry.fixtures.every((fx) => fx.difficulty >= 4);
      const isCleanSheetFriendly =
        entry.fixtures.length > 0 &&
        entry.fixtures.some((fx) => fx.difficulty <= 2 && fx.isHome);
      if (isToughOrBlank) {
        lineupScore -= 4.5;
        insights.push({
          priority: 62,
          item: { kind: "defensive_double_tough", clubShort: entry.clubShort },
        });
      } else if (isCleanSheetFriendly) {
        lineupScore += 0.8;
      }
    }
  }
  lineupScore = clampInt(Math.round(lineupScore), 15, 93);

  // ── Pillar 2: Captaincy & Vice-Captaincy Ceiling Intelligence (16%) ──
  const capNode = startersResolved.find((s) => s.player.id === captainId);
  const viceNode = startersResolved.find((s) => s.player.id === viceCaptainId);
  const bestOwnStarter = [...startersResolved]
    .filter((s) => !s.isFlaggedOut && s.gwFixtures.length > 0)
    .sort((a, b) => b.gwXpts - a.gwXpts)[0];

  let captaincyScore = 82;
  if (!capNode || capNode.isFlaggedOut || capNode.gwFixtures.length === 0) {
    captaincyScore = 26;
    insights.push({ priority: 92, item: { kind: "captain_flagged" } });
  } else {
    const ownCapRatio =
      bestOwnStarter && bestOwnStarter.gwXpts > 0
        ? capNode.gwXpts / bestOwnStarter.gwXpts
        : 1;
    const leagueCapRatio =
      gwBench.topCaptainXpts > 0 ? capNode.gwXpts / gwBench.topCaptainXpts : 1;

    captaincyScore =
      (Math.pow(Math.min(1, Math.max(0, ownCapRatio)), 1.35) * 0.56 +
        Math.pow(Math.min(1, Math.max(0, leagueCapRatio)), 0.95) * 0.44) *
      94;

    // Penalize captaining into a tough away match (`FDR >= 4` Away)
    if (
      capNode.gwFixtures.length === 1 &&
      !capNode.gwFixtures[0]!.isHome &&
      capNode.gwFixtures[0]!.difficulty >= 4
    ) {
      captaincyScore -= 9;
    }

    if (
      bestOwnStarter &&
      bestOwnStarter.player.id !== capNode.player.id &&
      bestOwnStarter.gwXpts - capNode.gwXpts >= 0.5
    ) {
      const capGain = round1(bestOwnStarter.gwXpts - capNode.gwXpts);
      captaincyScore -= Math.min(26, capGain * 6.5);
      insights.push({
        priority: 82,
        item: {
          kind: "suboptimal_captain",
          bestPlayer: bestOwnStarter.player.webName,
          gainPts: capGain,
        },
      });
    }
    if (!viceNode || viceNode.isFlaggedOut || viceNode.gwFixtures.length === 0) {
      captaincyScore -= 6;
    }
  }
  void activeArmbandId;
  captaincyScore = clampInt(Math.round(captaincyScore), 18, 94);

  // ── Pillar 3: 3-GW Club Schedule Horizon & Triple-Up Trap Check (16%) ──
  const horizonEndGw = Math.min(FPL_FINAL_GW, gw + 2);
  let bench3GwTarget = 0;
  for (let g = gw; g <= horizonEndGw; g += 1) {
    const gReal = benchmarksByGw.get(g)?.realisticXi2x ?? 60;
    const gOpt = optimalXiXptsByGw[g] ?? gReal * 1.08;
    bench3GwTarget += gReal * 0.74 + gOpt * 0.26;
  }
  const sortedBy3Gw = [...squadResolved].sort(
    (a, b) => b.next3Xpts - a.next3Xpts
  );
  const top11HorizonSum = sortedBy3Gw
    .slice(0, 11)
    .reduce((acc, s) => acc + s.next3Xpts, 0);
  const top3GwCapBonus = sortedBy3Gw[0]?.next3Xpts ?? 0;
  const user3GwCore = top11HorizonSum + top3GwCapBonus;

  let fixtureHorizonScore =
    Math.pow(
      Math.min(1.02, Math.max(0, user3GwCore / Math.max(25, bench3GwTarget))),
      1.05
    ) * 93;

  if (validatedChip !== "freehit") {
    const clubSquadCounts = new Map<
      number,
      { count: number; clubShort: string }
    >();
    for (const s of squadResolved) {
      const prev = clubSquadCounts.get(s.player.team.id);
      if (prev) prev.count += 1;
      else {
        clubSquadCounts.set(s.player.team.id, {
          count: 1,
          clubShort: s.player.team.shortName,
        });
      }
    }

    for (const [teamId, info] of clubSquadCounts.entries()) {
      if (info.count >= 3) {
        let blankCount = 0;
        let diffSum = 0;
        let fxCount = 0;
        for (let g = gw; g <= horizonEndGw; g += 1) {
          const list = teamFixtures[teamId]?.[g] ?? [];
          if (list.length === 0) {
            blankCount += 1;
          } else {
            for (const fx of list) {
              diffSum += fx.difficulty;
              fxCount += 1;
            }
          }
        }
        const avgDiff = fxCount > 0 ? diffSum / fxCount : 5;
        if (blankCount > 0 || avgDiff >= 3.8) {
          fixtureHorizonScore -= 7.5;
          insights.push({
            priority: 58,
            item: { kind: "club_schedule_trap", clubShort: info.clubShort },
          });
        }
      }
    }
  }

  const dgwStarters = startersResolved.filter(
    (s) => s.gwFixtures.length >= 2
  ).length;
  if (dgwStarters > 0) {
    fixtureHorizonScore += Math.min(4, dgwStarters * 1.1);
  }
  fixtureHorizonScore = clampInt(Math.round(fixtureHorizonScore), 18, 93);

  // ── Pillar 4: Player Availability, Minutes Security & Bench Cover (12%) ──
  let availabilityBenchScore = 93;
  let unavailableOrDoubtfulStarters = 0;

  for (const s of startersResolved) {
    const teamFin = Math.max(1, s.player.teamFinishedFixtures || 1);
    const startRate = (s.player.starts ?? 0) / teamFin;

    if (s.isFlaggedOut || s.gwFixtures.length === 0) {
      availabilityBenchScore -= 22;
      unavailableOrDoubtfulStarters += 1;
    } else if (s.isDoubtful) {
      availabilityBenchScore -= 10;
      unavailableOrDoubtfulStarters += 1;
    } else if (s.player.teamFinishedFixtures >= 4 && startRate < 0.75) {
      availabilityBenchScore -= 3.5;
    }
  }

  if (unavailableOrDoubtfulStarters > 0) {
    insights.push({
      priority: 86,
      item: { kind: "flagged_starters", count: unavailableOrDoubtfulStarters },
    });
  }

  const outfieldBench = benchResolved.slice(1);
  const viableOutfieldSubs = outfieldBench.filter(
    (b) =>
      !b.isFlaggedOut &&
      !b.isDoubtful &&
      b.gwFixtures.length > 0 &&
      b.gwXpts >= 2.2
  ).length;

  if (validatedChip === "bboost") {
    const deadBench = benchResolved.filter(
      (b) => b.isFlaggedOut || b.gwFixtures.length === 0 || b.gwXpts < 1.4
    ).length;
    availabilityBenchScore -= deadBench * 18;
  } else if (isComplete) {
    if (viableOutfieldSubs >= 2) {
      availabilityBenchScore += 1;
    } else if (viableOutfieldSubs === 0) {
      availabilityBenchScore -= 15;
      insights.push({ priority: 52, item: { kind: "thin_bench" } });
    } else {
      availabilityBenchScore -= 5;
    }
  }
  availabilityBenchScore = clampInt(
    Math.round(availabilityBenchScore),
    15,
    94
  );

  // ── Pillar 5: Budget Deployment & 3-GW Transfer Hit Discipline (8%) ──
  let efficiencyScore = 92;
  if (currentBank < 0) {
    efficiencyScore = 18;
    insights.push({
      priority: 96,
      item: {
        kind: "over_budget",
        deficit: (Math.abs(currentBank) / 10).toFixed(1),
      },
    });
  } else if (isComplete && currentBank >= 22 && xiRatio < 0.96) {
    efficiencyScore -= Math.min(38, ((currentBank - 14) / 10) * 7.8);
    if (currentBank >= 28) {
      insights.push({
        priority: 55,
        item: { kind: "idle_bank", bank: (currentBank / 10).toFixed(1) },
      });
    }
  }

  if (hitCost > 0 && horizonTransferNetXpts < 0) {
    efficiencyScore -= Math.min(32, Math.abs(horizonTransferNetXpts) * 5.2 + 4);
    insights.push({
      priority: 68,
      item: { kind: "negative_hit", cost: hitCost },
    });
  }
  efficiencyScore = clampInt(Math.round(efficiencyScore), 15, 93);

  const rawWeighted =
    lineupScore * 0.48 +
    captaincyScore * 0.16 +
    fixtureHorizonScore * 0.16 +
    availabilityBenchScore * 0.12 +
    efficiencyScore * 0.08;

  const completenessFactor = isComplete
    ? 1
    : (squadResolved.length / FPL_SQUAD_SIZE) * 0.82;
  const ceilingCap = validatedChip !== null ? 94.5 : 93.2;
  const overallPct = Math.min(
    ceilingCap,
    Math.max(0, round1(rawWeighted * completenessFactor))
  );

  insights.sort((a, b) => b.priority - a.priority);
  const topInsights = insights.slice(0, 2).map((entry) => entry.item);
  if (topInsights.length === 0) {
    topInsights.push({ kind: "optimal_ready" });
  }

  return {
    overallPct,
    lineupScore,
    captaincyScore,
    fixtureHorizonScore,
    availabilityBenchScore,
    efficiencyScore,
    insights: topInsights,
  };
}

const benchmarkCache = new WeakMap<
  PlannerDataset,
  Map<number, { realisticXi2x: number; topCaptainXpts: number }>
>();

function getDatasetGwBenchmarks(
  dataset: PlannerDataset
): Map<number, { realisticXi2x: number; topCaptainXpts: number }> {
  const existing = benchmarkCache.get(dataset);
  if (existing) return existing;
  const map = new Map<number, { realisticXi2x: number; topCaptainXpts: number }>();
  for (let gw = 1; gw <= FPL_FINAL_GW; gw += 1) {
    map.set(gw, computeRealisticGwBenchmark(dataset.players, gw));
  }
  benchmarkCache.set(dataset, map);
  return map;
}

/**
 * Simulates the entire multi-Gameweek plan from `draft.baseGw` through `GW 38`
 * in a single deterministic pass, returning the resolved state for every Gameweek.
 */
export function simulatePlannerHorizon(
  draft: PlannerDraftPayload,
  dataset: PlannerDataset
): Map<number, ResolvedPlannerGwState> {
  const playerMap = new Map(dataset.players.map((p) => [p.id, p]));
  const benchmarksByGw = getDatasetGwBenchmarks(dataset);
  const startGw = clampInt(draft.baseGw, 1, FPL_FINAL_GW);

  const officialHalf1 = new Map<FplChipCode, number>();
  const officialHalf2 = new Map<FplChipCode, number>();
  for (const item of draft.historicalChips) {
    if (item.event >= startGw) continue;
    const targetMap = item.event <= FPL_HALF_SEASON_SPLIT_GW ? officialHalf1 : officialHalf2;
    if (!targetMap.has(item.code)) {
      targetMap.set(item.code, item.event);
    }
  }

  // First pass: validate planned chips across `startGw..38` respecting half-season pools & no consecutive FH
  const validChipByGw = new Map<number, FplChipCode>();
  const plannedHalf1 = new Map<FplChipCode, number>();
  const plannedHalf2 = new Map<FplChipCode, number>();

  let prevChipForValidation: FplChipCode | null =
    draft.historicalChips.find((c) => c.event === startGw - 1)?.code ?? null;

  for (let gw = startGw; gw <= FPL_FINAL_GW; gw += 1) {
    const dec = draft.decisions[String(gw)];
    const requested = dec?.chip ?? null;
    const half = chipHalfForGw(gw);
    const officialUsed = half === 1 ? officialHalf1 : officialHalf2;
    const plannedUsed = half === 1 ? plannedHalf1 : plannedHalf2;

    if (
      requested &&
      !officialUsed.has(requested) &&
      !plannedUsed.has(requested) &&
      !(requested === "freehit" && prevChipForValidation === "freehit")
    ) {
      validChipByGw.set(gw, requested);
      plannedUsed.set(requested, gw);
      prevChipForValidation = requested;
    } else {
      prevChipForValidation = null;
    }
  }

  let runningSquad: PlannerSquadMember[] = draft.initialSquad.filter((m) =>
    playerMap.has(m.id)
  );
  let runningBank: number =
    draft.bankOverride !== null ? draft.bankOverride : draft.initialBank;
  let runningFt: number = clampInt(
    draft.ftOverride !== null ? draft.ftOverride : draft.initialFreeTransfers,
    1,
    FPL_MAX_FREE_TRANSFERS
  );
  let runningLineup: PlannerLineupPlan = reconcileLineupForSquad(
    runningSquad,
    draft.initialLineup,
    playerMap,
    startGw
  );

  let prevActiveChip: FplChipCode | null =
    draft.historicalChips.find((c) => c.event === startGw - 1)?.code ?? null;

  const results = new Map<number, ResolvedPlannerGwState>();

  for (let gw = startGw; gw <= FPL_FINAL_GW; gw += 1) {
    const half = chipHalfForGw(gw);
    const decision: PlannerGwDecision = draft.decisions[String(gw)] ?? {
      transfers: [],
      chip: null,
      lineup: null,
    };

    const preGwSquad = runningSquad.map((m) => ({ ...m }));
    const preGwBank = runningBank;
    const preGwLineup: PlannerLineupPlan = {
      starterIds: [...runningLineup.starterIds],
      benchIds: [...runningLineup.benchIds],
      captainId: runningLineup.captainId,
      viceCaptainId: runningLineup.viceCaptainId,
    };

    const preSquadById = new Map(preGwSquad.map((m) => [m.id, m]));
    const currentSquad = preGwSquad.map((m) => ({ ...m }));
    let currentBank = preGwBank;
    const appliedMoves: PlannerTransferMove[] = [];

    for (let tIdx = 0; tIdx < decision.transfers.length; tIdx += 1) {
      const move = decision.transfers[tIdx]!;
      if (move.outId > 0 && move.inId === 0) {
        const idx = currentSquad.findIndex((m) => m.id === move.outId);
        const outP = playerMap.get(move.outId);
        if (idx === -1 || !outP) continue;
        const removed = currentSquad[idx]!;
        const sellVal = calculateSellingPrice(removed.purchasePrice, outP.nowCost);
        currentSquad.splice(idx, 1);
        currentBank += sellVal;
        appliedMoves.push(move);
        continue;
      }

      if (move.outId === 0 && move.inId > 0) {
        const inP = playerMap.get(move.inId);
        if (!inP) continue;
        if (currentSquad.some((m) => m.id === move.inId)) continue;
        const pos = toPosId(inP.position.id);
        const currentPosCount = currentSquad.filter(
          (m) => toPosId(playerMap.get(m.id)!.position.id) === pos
        ).length;
        if (currentPosCount >= FPL_SQUAD_QUOTA[pos]) continue;
        const clubCount = currentSquad.filter(
          (m) => playerMap.get(m.id)!.team.id === inP.team.id
        ).length;
        if (clubCount >= FPL_MAX_PER_CLUB) continue;

        const orig = preSquadById.get(move.inId);
        if (orig) {
          const restoreCost = calculateSellingPrice(orig.purchasePrice, inP.nowCost);
          currentSquad.push({ id: move.inId, purchasePrice: orig.purchasePrice });
          currentBank -= restoreCost;
        } else {
          currentSquad.push({ id: move.inId, purchasePrice: inP.nowCost });
          currentBank -= inP.nowCost;
        }
        appliedMoves.push(move);
        continue;
      }

      if (move.outId > 0 && move.inId > 0 && move.outId !== move.inId) {
        const outIdx = currentSquad.findIndex((m) => m.id === move.outId);
        const outP = playerMap.get(move.outId);
        const inP = playerMap.get(move.inId);
        if (outIdx === -1 || !outP || !inP) continue;
        if (outP.position.id !== inP.position.id) continue;
        if (currentSquad.some((m) => m.id === move.inId)) continue;

        const clubCountAfterOut = currentSquad.filter(
          (m, idx) => idx !== outIdx && playerMap.get(m.id)!.team.id === inP.team.id
        ).length;

        // Support legal FPL simultaneous 3/3 <-> 3/3 cross-club batch transfers in the same GW
        let freedByPairedLaterMove = false;
        if (clubCountAfterOut === FPL_MAX_PER_CLUB) {
          freedByPairedLaterMove = decision.transfers
            .slice(tIdx + 1)
            .some((later) => {
              if (later.outId <= 0 || later.outId === move.outId) return false;
              if (!currentSquad.some((m) => m.id === later.outId)) return false;
              const laterOutP = playerMap.get(later.outId);
              if (!laterOutP || laterOutP.team.id !== inP.team.id) return false;
              if (later.inId === 0) return true;
              const laterInP = playerMap.get(later.inId);
              return Boolean(
                laterInP &&
                  laterInP.id !== move.inId &&
                  laterInP.team.id !== inP.team.id &&
                  laterInP.position.id === laterOutP.position.id &&
                  !currentSquad.some((m) => m.id === later.inId)
              );
            });
        }
        if (clubCountAfterOut >= FPL_MAX_PER_CLUB && !freedByPairedLaterMove) {
          continue;
        }

        const outMember = currentSquad[outIdx]!;
        const sellVal = calculateSellingPrice(outMember.purchasePrice, outP.nowCost);

        const orig = preSquadById.get(move.inId);
        const buyCost = orig
          ? calculateSellingPrice(orig.purchasePrice, inP.nowCost)
          : inP.nowCost;
        const nextPurchasePrice = orig ? orig.purchasePrice : inP.nowCost;

        currentSquad[outIdx] = {
          id: move.inId,
          purchasePrice: nextPurchasePrice,
        };
        currentBank += sellVal - buyCost;
        appliedMoves.push(move);
      }
    }

    const isCompleteSquad = currentSquad.length === FPL_SQUAD_SIZE;
    const validatedChip = isCompleteSquad ? (validChipByGw.get(gw) ?? null) : null;

    // Net transfer diff between `preGwSquad` and `currentSquad`
    const preSet = new Set(preGwSquad.map((m) => m.id));
    const postSet = new Set(currentSquad.map((m) => m.id));
    const removedMembers = preGwSquad.filter((m) => !postSet.has(m.id));
    const addedMembers = currentSquad.filter((m) => !preSet.has(m.id));

    const isFreeScratchSetup = draft.origin === "scratch" && gw === startGw;
    const transfersCount = isFreeScratchSetup
      ? 0
      : Math.max(addedMembers.length, removedMembers.length);

    let freeTransfersUsed = 0;
    let extraTransfersCount = 0;
    let hitCost = 0;
    let freeTransfersNextGw = runningFt;

    if (isFreeScratchSetup) {
      freeTransfersNextGw = 1;
    } else if (validatedChip === "wildcard" || validatedChip === "freehit") {
      freeTransfersUsed = 0;
      extraTransfersCount = 0;
      hitCost = 0;
      freeTransfersNextGw = runningFt;
    } else {
      freeTransfersUsed = Math.min(runningFt, transfersCount);
      extraTransfersCount = Math.max(0, transfersCount - runningFt);
      hitCost = extraTransfersCount * FPL_HIT_COST;
      freeTransfersNextGw = Math.min(
        FPL_MAX_FREE_TRANSFERS,
        runningFt - freeTransfersUsed + 1
      );
    }

    // Pair net removed -> net added by position for clean Transfer Receipt & Horizon Verdict
    const transferPairs: ResolvedGwTransferPair[] = [];
    if (!isFreeScratchSetup) {
      const unusedIn = [...addedMembers];
      for (const outM of removedMembers) {
        const outP = playerMap.get(outM.id);
        if (!outP) continue;
        const matchIdx = unusedIn.findIndex(
          (inM) => playerMap.get(inM.id)?.position.id === outP.position.id
        );
        if (matchIdx === -1) continue;
        const inM = unusedIn.splice(matchIdx, 1)[0]!;
        const inP = playerMap.get(inM.id)!;
        const outSell = calculateSellingPrice(outM.purchasePrice, outP.nowCost);
        const gwDelta = round1(
          getPlayerGwXpts(inP, gw) - getPlayerGwXpts(outP, gw)
        );
        const h3Delta = round1(
          getPlayerHorizonXpts(inP, gw, 3) - getPlayerHorizonXpts(outP, gw, 3)
        );
        transferPairs.push({
          outPlayer: outP,
          inPlayer: inP,
          outSellingPrice: outSell,
          inCost: inP.nowCost,
          priceDelta: inP.nowCost - outSell,
          gwXptsDelta: gwDelta,
          horizon3XptsDelta: h3Delta,
        });
      }
    }

    // Carry forward the manager's exact Starting XI, bench order, and Captain/Vice-Captain
    // faithfully across future Gameweeks (just like real FPL) unless the manager explicitly
    // edits the lineup or approves "Optimize Team" (`تحسين فريقك`).
    const mappedLineup = mapLineupThroughMoves(
      decision.lineup ?? preGwLineup,
      appliedMoves,
      playerMap
    );
    const resolvedLineup: PlannerLineupPlan = reconcileLineupForSquad(
      currentSquad,
      mappedLineup,
      playerMap,
      gw
    );

    const resolvePlayerNode = (member: PlannerSquadMember): ResolvedSquadPlayer => {
      const p = playerMap.get(member.id)!;
      const gwFixtures = dataset.teamFixtures[p.team.id]?.[gw] ?? [];
      const next3Fixtures = getNext3ClubFixtures(
        dataset.teamFixtures,
        p.team.id,
        gw
      );
      const next3GwSlots = getNext3ClubGwSlots(
        dataset.teamFixtures,
        p.team.id,
        gw
      );
      return {
        player: p,
        purchasePrice: member.purchasePrice,
        sellingPrice: calculateSellingPrice(member.purchasePrice, p.nowCost),
        nowCost: p.nowCost,
        gwXpts: getPlayerGwXpts(p, gw),
        next3Xpts: getPlayerHorizonXpts(p, gw, 3),
        gwFixtures,
        next3Fixtures,
        next3GwSlots,
        isTransferredInThisGw: !isFreeScratchSetup && !preSet.has(member.id),
        isFlaggedOut: isPlayerOutInGw(p, gw),
        isDoubtful: isPlayerDoubtfulInGw(p, gw, startGw),
      };
    };

    const memberById = new Map(currentSquad.map((m) => [m.id, m]));
    const resolvedById = new Map(
      currentSquad.map((m) => [m.id, resolvePlayerNode(m)])
    );
    const squadResolved = Array.from(resolvedById.values());

    const toPitchSlot = (id: number): ResolvedPitchSlot | null => {
      if (id > 0) {
        const node = resolvedById.get(id);
        return node ? { kind: "player", node } : null;
      }
      if (isEmptySlotToken(id)) {
        return { kind: "empty", token: id, posId: emptySlotPosFromToken(id) };
      }
      return null;
    };

    const starterSlots = resolvedLineup.starterIds
      .map(toPitchSlot)
      .filter((s): s is ResolvedPitchSlot => s !== null);
    const benchSlots = resolvedLineup.benchIds
      .map(toPitchSlot)
      .filter((s): s is ResolvedPitchSlot => s !== null);

    const startersResolved = starterSlots
      .filter(
        (s): s is Extract<ResolvedPitchSlot, { kind: "player" }> =>
          s.kind === "player"
      )
      .map((s) => s.node);
    const benchResolved = benchSlots
      .filter(
        (s): s is Extract<ResolvedPitchSlot, { kind: "player" }> =>
          s.kind === "player"
      )
      .map((s) => s.node);
    void memberById;

    const posCounts = countPositions(
      squadResolved.map((item) => ({
        positionId: toPosId(item.player.position.id),
      }))
    );
    const emptySlotsByPos: Record<FplPositionId, number> = {
      1: Math.max(0, FPL_SQUAD_QUOTA[1] - posCounts[1]),
      2: Math.max(0, FPL_SQUAD_QUOTA[2] - posCounts[2]),
      3: Math.max(0, FPL_SQUAD_QUOTA[3] - posCounts[3]),
      4: Math.max(0, FPL_SQUAD_QUOTA[4] - posCounts[4]),
    };

    // Captaincy & Chip xPts math
    const capNode = startersResolved.find(
      (s) => s.player.id === resolvedLineup.captainId
    );
    const viceNode = startersResolved.find(
      (s) => s.player.id === resolvedLineup.viceCaptainId
    );
    const activeArmbandId =
      capNode && !capNode.isFlaggedOut && capNode.gwXpts > 0
        ? capNode.player.id
        : viceNode && !viceNode.isFlaggedOut && viceNode.gwXpts > 0
          ? viceNode.player.id
          : (resolvedLineup.captainId ?? null);

    const captainExtraMultiplier = validatedChip === "3xc" ? 2 : 1;

    let startersXpts = 0;
    for (const s of startersResolved) {
      const base = s.gwXpts;
      startersXpts +=
        s.player.id === activeArmbandId
          ? base * (1 + captainExtraMultiplier)
          : base;
    }

    const benchXpts = round1(
      benchResolved.reduce((acc, b) => acc + b.gwXpts, 0)
    );
    const rawGwXpts = round1(
      startersXpts + (validatedChip === "bboost" ? benchXpts : 0)
    );
    const netGwXpts = round1(rawGwXpts - hitCost);

    let pureXi2x = 0;
    for (const s of startersResolved) {
      pureXi2x += s.player.id === activeArmbandId ? s.gwXpts * 2 : s.gwXpts;
    }

    const raw3GwGain = transferPairs.reduce(
      (sum, pair) => sum + pair.horizon3XptsDelta,
      0
    );
    const horizonTransferNetXpts = round1(raw3GwGain - hitCost);

    const expertBreakdown = evaluateExpertSquadRating({
      gw,
      squadResolved,
      startersResolved,
      benchResolved,
      activeArmbandId,
      captainId: resolvedLineup.captainId,
      viceCaptainId: resolvedLineup.viceCaptainId,
      validatedChip,
      currentBank,
      hitCost,
      horizonTransferNetXpts,
      pureXi2x,
      playerMap,
      teamFixtures: dataset.teamFixtures,
      benchmarksByGw,
      optimalXiXptsByGw: dataset.optimalXiXptsByGw,
    });
    const expertRating = expertBreakdown.overallPct;
    const squadRating = clampInt(Math.round(expertRating), 0, 100);

    const squadSellingValueTenths = squadResolved.reduce(
      (sum, s) => sum + s.sellingPrice,
      0
    );
    const squadNowValueTenths = squadResolved.reduce(
      (sum, s) => sum + s.nowCost,
      0
    );

    // Chip availability map for this GW
    const officialUsedMap = half === 1 ? officialHalf1 : officialHalf2;
    const plannedUsedMap = half === 1 ? plannedHalf1 : plannedHalf2;
    const chipsRecord = {} as Record<FplChipCode, PlannerChipAvailability>;

    for (const code of ALL_FPL_CHIPS) {
      const officialGw = officialUsedMap.get(code) ?? null;
      const plannedGw = plannedUsedMap.get(code) ?? null;
      const expiresAfterGw = half === 1 ? FPL_HALF_SEASON_SPLIT_GW : null;

      let status: PlannerChipAvailability["status"] = "available";
      let usedInGw: number | null = null;

      if (validatedChip === code) {
        status = "active";
        usedInGw = gw;
      } else if (officialGw !== null) {
        status = "used_official";
        usedInGw = officialGw;
      } else if (plannedGw !== null && plannedGw !== gw) {
        status = "used_plan";
        usedInGw = plannedGw;
      } else if (!isCompleteSquad) {
        status = "blocked_incomplete_squad";
      } else if (code === "freehit" && prevActiveChip === "freehit") {
        status = "blocked_consecutive_fh";
      } else if (validatedChip !== null && validatedChip !== code) {
        status = "blocked_other_chip";
      }

      chipsRecord[code] = {
        code,
        half,
        status,
        usedInGw,
        expiresAfterGw,
      };
    }

    const flaggedStartersCount = startersResolved.filter(
      (s) => s.isFlaggedOut || s.isDoubtful
    ).length;
    const blankStartersCount = startersResolved.filter(
      (s) => s.gwFixtures.length === 0
    ).length;
    const flaggedCaptain = Boolean(
      capNode && (capNode.isFlaggedOut || capNode.gwFixtures.length === 0)
    );

    const starterPosCounts = countPositions(
      startersResolved.map((s) => ({
        positionId: toPosId(s.player.position.id),
      }))
    );
    const formationLabel =
      startersResolved.length === FPL_STARTING_SIZE
        ? getFormationLabel(
            startersResolved.map((s) => ({
              positionId: toPosId(s.player.position.id),
            }))
          )
        : `${starterPosCounts[2]}-${starterPosCounts[3]}-${starterPosCounts[4]}`;

    results.set(gw, {
      gameweekId: gw,
      half,
      isCompleteSquad,
      squad: squadResolved,
      starters: startersResolved,
      bench: benchResolved,
      starterSlots,
      benchSlots,
      emptySlotsByPos,
      captainId: resolvedLineup.captainId,
      viceCaptainId: resolvedLineup.viceCaptainId,
      formationLabel,
      activeChip: validatedChip,
      chips: chipsRecord,
      freeTransfersAvailable: runningFt,
      freeTransfersNextGw,
      transfersCount,
      freeTransfersUsed,
      extraTransfersCount,
      hitCost,
      transferPairs,
      preGwBankTenths: preGwBank,
      bankTenths: currentBank,
      squadSellingValueTenths,
      squadNowValueTenths,
      rawGwXpts,
      netGwXpts,
      benchXpts,
      horizonTransferNetXpts,
      squadRating,
      expertRating,
      expertBreakdown,
      warnings: {
        overBudget: currentBank < 0,
        incompleteSquad: !isCompleteSquad,
        flaggedStartersCount,
        blankStartersCount,
        flaggedCaptain,
      },
    });

    // Advance state to `gw + 1` (Free Hit reverts squad, bank, and lineup!)
    if (validatedChip === "freehit") {
      runningSquad = preGwSquad;
      runningBank = preGwBank;
      runningLineup = preGwLineup;
    } else {
      runningSquad = currentSquad;
      runningBank = currentBank;
      runningLineup = resolvedLineup;
    }
    runningFt = freeTransfersNextGw;
    prevActiveChip = validatedChip;
  }

  return results;
}

/**
 * Smart Upgrades 2.0:
 * Prioritizes Starting XI impact, urgent problem resolution (injured/suspended/blank/dropped
 * starters or red-fixture walls), minutes nailedness, and 4-GW schedule upside while avoiding
 * incoming Blank/brutal-Away traps and deprioritizing sideways bench-fodder swaps.
 */
export function suggestSmartTransfers({
  gwState,
  dataset,
  focusPlayerId = null,
  limit = 6,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  focusPlayerId?: number | null;
  limit?: number;
}): SmartTransferSuggestion[] {
  if (gwState.squad.length === 0) return [];

  const gw = gwState.gameweekId;
  const currentIds = new Set(gwState.squad.map((s) => s.player.id));
  const starterIdsSet = new Set(gwState.starters.map((s) => s.player.id));
  const clubCounts = new Map<number, number>();
  for (const s of gwState.squad) {
    clubCounts.set(
      s.player.team.id,
      (clubCounts.get(s.player.team.id) ?? 0) + 1
    );
  }

  const extraHitForOneMoreMove =
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit" ||
    gwState.transfersCount < gwState.freeTransfersAvailable
      ? 0
      : FPL_HIT_COST;

  const outCandidates = focusPlayerId
    ? gwState.squad.filter((s) => s.player.id === focusPlayerId)
    : gwState.squad;

  const weakestStarterXptsByPos = new Map<number, number>();
  for (const s of gwState.starters) {
    const cur = weakestStarterXptsByPos.get(s.player.position.id);
    if (cur === undefined || s.gwXpts < cur) {
      weakestStarterXptsByPos.set(s.player.position.id, s.gwXpts);
    }
  }

  const isFh = gwState.activeChip === "freehit";
  const isOverBudget = gwState.bankTenths < 0;
  const smartBenchmarks = computeLeagueAnchorBenchmarks(
    dataset,
    gw,
    isFh ? 1 : Math.min(4, FPL_FINAL_GW - gw + 1)
  );
  const topPoolByPos = new Map<number, PlannerPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const list = dataset.players
      .filter((p) => {
        if (p.position.id !== pos || currentIds.has(p.id)) return false;
        return isEligibleIncomingTransferTarget({
          player: p,
          gw,
          isFreeHit: isFh,
          teamFixtures: dataset.teamFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
        });
      })
      .sort(
        (a, b) =>
          getPlayerGwXpts(b, gw) * 1.15 +
          getPlayerHorizonXpts(b, gw, 5) -
          (getPlayerGwXpts(a, gw) * 1.15 + getPlayerHorizonXpts(a, gw, 5))
      )
      .slice(0, 48);
    topPoolByPos.set(pos, list);
  }

  const scoredSuggestions: Array<{
    priorityScore: number;
    item: SmartTransferSuggestion;
  }> = [];
  const usedInIds = new Set<number>();

  for (const outNode of outCandidates) {
    // Never automatically suggest selling a fit Franchise Anchor unless the user explicitly focused them
    if (
      !focusPlayerId &&
      isFranchiseCoreAnchor({
        node: outNode,
        gw,
        isFreeHit: isFh,
        horizonGwsCount: isFh ? 1 : Math.min(4, FPL_FINAL_GW - gw + 1),
        teamFixtures: dataset.teamFixtures,
        benchmarks: smartBenchmarks,
      })
    ) {
      continue;
    }

    const isStarter = starterIdsSet.has(outNode.player.id);
    const maxBudget = outNode.sellingPrice + gwState.bankTenths;
    if (maxBudget < 35) continue;
    const pool = topPoolByPos.get(outNode.player.position.id) ?? [];

    const outAvgFdr3 =
      outNode.next3Fixtures.length > 0
        ? outNode.next3Fixtures.reduce((acc, f) => acc + f.difficulty, 0) /
          outNode.next3Fixtures.length
        : 5;

    const isNonPlaying =
      !outNode.isFlaggedOut &&
      !outNode.isDoubtful &&
      outNode.gwFixtures.length > 0 &&
      outNode.gwXpts < 1.3;
    const isBenchGkDead =
      !isStarter && outNode.player.position.id === 1 && isNonPlaying;

    // Never auto-suggest swapping a healthy playing backup GK when a fit starting GK is already active
    if (
      !focusPlayerId &&
      !isStarter &&
      outNode.player.position.id === 1 &&
      !isBenchGkDead &&
      !isOverBudget &&
      gwState.activeChip !== "bboost" &&
      gwState.activeChip !== "wildcard" &&
      gwState.activeChip !== "freehit"
    ) {
      const hasFitStartingGk = gwState.starters.some(
        (s) =>
          s.player.position.id === 1 &&
          !s.isFlaggedOut &&
          !(s.isDoubtful && (s.player.chanceOfPlaying ?? 75) <= 50) &&
          s.gwFixtures.length > 0 &&
          s.gwXpts >= 2.8
      );
      if (hasFitStartingGk) continue;
    }

    const bbAvailableInHalf = gwState.chips.bboost.status === "available";
    const outIsRotVuln = isPlayerRotationVulnerable(outNode.player, gw);
    const outProfile = outNode.player.tacticalProfile;

    let urgencyBonus = 0;
    let reasonKind: SmartUpgradeReasonKind = "starter_upgrade";
    const isSevereDoubt =
      outNode.isDoubtful && (outNode.player.chanceOfPlaying ?? 75) <= 50;
    if (outNode.isFlaggedOut || isSevereDoubt) {
      urgencyBonus = isStarter ? 5.8 : 1.8;
      reasonKind = "fix_injury";
    } else if (outNode.isDoubtful) {
      // Mild 75% yellow knock: surface awareness without triggering knee-jerk sell alerts on stars
      urgencyBonus = isStarter ? 0.45 : 0.1;
      reasonKind = "starter_upgrade";
    } else if (outNode.gwFixtures.length === 0) {
      urgencyBonus = isStarter ? 5.2 : 1.4;
      reasonKind = "fix_blank";
    } else if (isNonPlaying) {
      urgencyBonus = isStarter
        ? 4.8
        : isBenchGkDead
          ? bbAvailableInHalf
            ? 3.1
            : 2.1
          : bbAvailableInHalf
            ? 2.2
            : 1.2;
      reasonKind = "fix_non_playing";
    } else if (outAvgFdr3 >= 3.9) {
      urgencyBonus = isStarter ? 2.1 : 0.4;
      reasonKind = "fixture_swing";
    }

    // Rotation-vulnerable starters are much better sell targets than ironmen / DEFCON monsters
    let outRetentionAdj = 0;
    if (!focusPlayerId && !outNode.isFlaggedOut && !isSevereDoubt && !isFh) {
      if (outIsRotVuln) {
        outRetentionAdj += (outProfile?.recent5Starts ?? 5) <= 3 ? 1.4 : 0.9;
      } else {
        if (outProfile?.isDefconMonster && outNode.player.position.id === 2) {
          outRetentionAdj -= 0.9;
        }
        if (outProfile?.isOopAttacker && outNode.player.position.id === 2) {
          outRetentionAdj -= 0.8;
        }
        const outH4 = getPlayerHorizonXpts(outNode.player, gw, 4);
        const posTop = Math.max(
          10,
          smartBenchmarks.posTopHorizonXpts[outNode.player.position.id] ?? 18
        );
        if (outH4 / posTop >= 0.88) {
          outRetentionAdj -= 1.0;
        }
      }
    }

    const outHasEasyHomeThisGw = outNode.gwFixtures.some(
      (f) => f.isHome && f.difficulty <= 2
    );

    for (const cand of pool) {
      if (cand.nowCost > maxBudget) continue;
      const clubCountAfterOut =
        (clubCounts.get(cand.team.id) ?? 0) -
        (cand.team.id === outNode.player.team.id ? 1 : 0);
      if (clubCountAfterOut >= FPL_MAX_PER_CLUB) continue;

      // Avoid suggesting a player who blanks next GW unless Free Hit is active
      if (
        gw < FPL_FINAL_GW &&
        gwState.activeChip !== "freehit" &&
        (dataset.teamFixtures[cand.team.id]?.[gw + 1] ?? []).length === 0
      ) {
        continue;
      }

      const candGwXpts = getPlayerGwXpts(cand, gw);
      const gwGain = round1(candGwXpts - outNode.gwXpts);
      const candNext3Xpts = getPlayerHorizonXpts(cand, gw, 3);
      const h3Gain = round1(candNext3Xpts - outNode.next3Xpts);
      const net3GwAfterHit = round1(h3Gain - extraHitForOneMoreMove);

      if (!isOverBudget && h3Gain <= 0.6) continue;
      // Never suggest selling a fit starter who has an easy Home (FDR 1-2) match this GW for a GW downgrade
      if (
        !isOverBudget &&
        isStarter &&
        !outNode.isFlaggedOut &&
        !isSevereDoubt &&
        !isNonPlaying &&
        !outIsRotVuln &&
        outHasEasyHomeThisGw &&
        outNode.gwXpts >= 4.2 &&
        gwGain < 0.25
      ) {
        continue;
      }
      if (
        !isOverBudget &&
        extraHitForOneMoreMove > 0 &&
        net3GwAfterHit < 0.4 &&
        urgencyBonus < 4
      ) {
        continue;
      }

      const inNext3 = getNext3ClubFixtures(
        dataset.teamFixtures,
        cand.team.id,
        gw
      );
      const inAvgFdr3 =
        inNext3.length > 0
          ? inNext3.reduce((acc, f) => acc + f.difficulty, 0) / inNext3.length
          : 4;

      // Position-calibrated threshold: GKs span a narrower xP range than attackers
      const weakestSamePosStarter =
        weakestStarterXptsByPos.get(cand.position.id) ?? 4.5;
      const jumpDelta = cand.position.id === 1 ? 0.3 : 0.75;
      const jumpsIntoXi =
        !isStarter && candGwXpts >= weakestSamePosStarter + jumpDelta;
      const roleWeight =
        isStarter || gwState.activeChip === "bboost"
          ? 1
          : isBenchGkDead
            ? jumpsIntoXi
              ? 0.94
              : bbAvailableInHalf
                ? 0.8
                : 0.62
            : jumpsIntoXi
              ? 0.74
              : isNonPlaying && bbAvailableInHalf
                ? 0.56
                : 0.26;

      const finalReason: SmartUpgradeReasonKind =
        reasonKind === "starter_upgrade" &&
        outIsRotVuln &&
        !isPlayerRotationVulnerable(cand, gw)
          ? "nailed_upgrade"
          : reasonKind === "starter_upgrade" &&
              cand.team.id !== outNode.player.team.id &&
              inAvgFdr3 <= 2.5 &&
              outAvgFdr3 - inAvgFdr3 >= 0.45
            ? "fixture_swing"
            : reasonKind === "fixture_swing" &&
                cand.team.id === outNode.player.team.id
              ? "starter_upgrade"
              : reasonKind;

      const fin = Math.max(1, cand.teamFinishedFixtures || 1);
      const nailedBonus = ((cand.starts ?? 0) / fin) >= 0.88 ? 0.7 : 0;
      const fixtureEaseBonus = Math.max(0, (3.3 - inAvgFdr3) * 0.95);
      const scheduleSoftPen = computeIncomingSchedulePenalty({
        player: cand,
        gw,
        isFreeHit: isFh,
        teamFixtures: dataset.teamFixtures,
        clubHealthByTeamId: dataset.clubHealthByTeamId,
      });

      const priorityScore =
        (net3GwAfterHit * 1.15 +
          gwGain * 0.9 +
          urgencyBonus +
          outRetentionAdj +
          nailedBonus +
          fixtureEaseBonus +
          scheduleSoftPen) *
        roleWeight;

      if (!focusPlayerId && usedInIds.has(cand.id)) continue;

      scoredSuggestions.push({
        priorityScore,
        item: {
          outPlayer: outNode,
          inPlayer: cand,
          outSellingPrice: outNode.sellingPrice,
          inCost: cand.nowCost,
          bankAfterTenths:
            gwState.bankTenths + outNode.sellingPrice - cand.nowCost,
          outNext3Xpts: outNode.next3Xpts,
          inNext3Xpts: candNext3Xpts,
          gwXptsGain: gwGain,
          horizon3XptsGain: h3Gain,
          net3GwGainAfterHit: net3GwAfterHit,
          inGwFixtures: dataset.teamFixtures[cand.team.id]?.[gw] ?? [],
          inNext3Fixtures: inNext3,
          reasonKind: finalReason,
        },
      });

      if (!focusPlayerId) {
        usedInIds.add(cand.id);
        break;
      }
    }
  }

  scoredSuggestions.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      b.item.net3GwGainAfterHit - a.item.net3GwGainAfterHit
  );

  const topPicks = scoredSuggestions.slice(0, limit);

  // Ensure a non-playing Goalkeeper upgrade (e.g. 0.0 xP Dubravka) is surfaced
  // instead of being buried under 6 outfield moves when affordable GK upgrades exist
  if (!focusPlayerId && topPicks.length >= limit) {
    const hasGkInTop = topPicks.some(
      (entry) => entry.item.outPlayer.player.position.id === 1
    );
    if (!hasGkInTop) {
      const deadGkUpgrade = scoredSuggestions.find(
        (entry) =>
          entry.item.outPlayer.player.position.id === 1 &&
          entry.item.reasonKind === "fix_non_playing"
      );
      if (deadGkUpgrade) {
        topPicks[limit - 1] = deadGkUpgrade;
      }
    }
  }

  return topPicks.map((entry) => entry.item);
}

const DOCTOR_HORIZON_WEIGHTS = [1.0, 0.9, 0.82, 0.74, 0.65] as const;

function isClubInSevereCrisis(
  teamId: number,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): boolean {
  const h = clubHealthByTeamId?.[teamId];
  if (!h || h.played < 6) return false;
  if (h.leagueRank >= 18 && h.recent5Points <= 4) return true;
  if (h.recent5Played >= 4 && h.recent5Points <= 2 && h.seasonPpg < 1.0) {
    return true;
  }
  return false;
}

export function isOpponentTopContender(
  opponentId: number,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): boolean {
  const h = clubHealthByTeamId?.[opponentId];
  if (!h || h.played < 6) return false;
  return h.leagueRank <= 2 && h.seasonPpg >= 1.85;
}

export function getOpponentLeakiness(
  opponentId: number,
  fallbackDifficulty: number,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): number {
  const h = clubHealthByTeamId?.[opponentId];
  if (
    h &&
    h.played >= 4 &&
    Number.isFinite(h.defenceLeakinessRatio) &&
    h.defenceLeakinessRatio > 0
  ) {
    return h.defenceLeakinessRatio;
  }
  if (fallbackDifficulty <= 2) return 1.22;
  if (fallbackDifficulty === 3) return 1.0;
  if (fallbackDifficulty === 4) return 0.82;
  return 0.7;
}

function getOpponentAttackThreat(
  opponentId: number,
  fallbackDifficulty: number,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): number {
  const h = clubHealthByTeamId?.[opponentId];
  if (
    h &&
    h.played >= 4 &&
    Number.isFinite(h.attackStrengthRatio) &&
    h.attackStrengthRatio > 0
  ) {
    return h.attackStrengthRatio;
  }
  if (fallbackDifficulty <= 2) return 0.82;
  if (fallbackDifficulty === 3) return 1.0;
  if (fallbackDifficulty === 4) return 1.18;
  return 1.32;
}

/**
 * Role-aware True Matchup Difficulty (`1.5` plum .. `5.2` iron wall):
 * - Attackers & OOP Wingers measure the opponent's true defensive leakiness (`xGC` + `GA` + 5-GW form),
 *   so leaky "big-name" red-FDR clubs (e.g. 23-GA Chelsea) are recognized as exploitable!
 * - Goalkeepers & pure Defenders measure the opponent's true attacking firepower.
 */
export function getTrueMatchupDifficulty(
  player: PlannerPlayer,
  fx: { opponentId: number; difficulty: number; isHome: boolean },
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): number {
  const isAttackerOrOop =
    player.position.id >= 3 || Boolean(player.tacticalProfile?.isOopAttacker);
  const venueShift = fx.isHome ? -0.18 : 0.2;
  const oppHealth = clubHealthByTeamId?.[fx.opponentId];
  const hasPlayedSample = Boolean(oppHealth && oppHealth.played >= 5);
  const contenderBump = isOpponentTopContender(
    fx.opponentId,
    clubHealthByTeamId
  )
    ? 0.28
    : 0;

  if (isAttackerOrOop) {
    const leak = getOpponentLeakiness(
      fx.opponentId,
      fx.difficulty,
      clubHealthByTeamId
    );
    const defTrendAdj = !hasPlayedSample
      ? 0
      : oppHealth!.defTrend === "fortress"
        ? 0.18
        : oppHealth!.defTrend === "leaking" && oppHealth!.recent5Ga >= 10
          ? -0.16
          : 0;
    // Symmetric linear-centered scale around 3.0 (mean leak = 1.0) so mid-table clubs
    // stay ~2.8..3.4 instead of blowing up via 1/x nonlinearity while fortresses reach ~4.1..4.4.
    const rawBase = 3.0 + (1.0 - leak) * 2.15;
    return Math.min(
      4.9,
      Math.max(1.5, rawBase + venueShift + contenderBump + defTrendAdj)
    );
  }

  const attThreat = getOpponentAttackThreat(
    fx.opponentId,
    fx.difficulty,
    clubHealthByTeamId
  );
  const attTrendAdj = !hasPlayedSample
    ? 0
    : oppHealth!.attTrend === "surging" || oppHealth!.recent5Gf >= 11
      ? 0.2
      : oppHealth!.attTrend === "blunt" && oppHealth!.recent5Gf <= 4
        ? -0.18
        : 0;
  const awayTopHalfBump =
    !fx.isHome && hasPlayedSample && oppHealth!.leagueRank <= 8 ? 0.12 : 0;
  const rawBase = 3.0 + (attThreat - 1.0) * 2.35;
  return Math.min(
    4.9,
    Math.max(
      1.5,
      rawBase + venueShift + contenderBump + attTrendAdj + awayTopHalfBump
    )
  );
}

/**
 * Principled Buy-Window Hard Gate:
 * Hard-blocks ONLY indisputable mathematical traps (Blank GWs, away trips to Top-2 title
 * fortresses, genuine back-to-back brutal walls, or true 1-week honey traps immediately
 * followed by a 3-GW wall). Never blacklists half the league — smooth fixture quality is
 * scored continuously via `computeIncomingSchedulePenalty` and 5-GW `xPts`.
 */
export function isIncomingScheduleTrap({
  player,
  gw,
  isFreeHit,
  teamFixtures,
  clubHealthByTeamId,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  gw: number;
  isFreeHit: boolean;
  teamFixtures: PlannerDataset["teamFixtures"];
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): boolean {
  const teamId = player.team.id;
  const curFx = teamFixtures[teamId]?.[gw] ?? [];
  if (curFx.length === 0) return true;

  if (curFx.length === 1) {
    const f0 = curFx[0]!;
    // Block immediate away visit to a Top-2 title contender, or any Defender/GKP facing Top-2.
    // Never hard-block an elite attacker hosting a contender at home when followed by easy games!
    if (
      isOpponentTopContender(f0.opponentId, clubHealthByTeamId) &&
      (!f0.isHome || player.position.id <= 2)
    ) {
      return true;
    }
  }

  const nextGwBypassedByChip =
    plannedChipsByGw?.[gw + 1] === "freehit" ||
    plannedChipsByGw?.[gw + 1] === "wildcard";

  if (!isFreeHit && !nextGwBypassedByChip && gw < FPL_FINAL_GW) {
    const nextFx = teamFixtures[teamId]?.[gw + 1] ?? [];
    // Never hard-block a club enjoying an active Double GW (`curFx.length >= 2`) just because
    // it blanks in `gw + 1` (classic Carabao/FA Cup DGW -> BGW sequence); let the multi-GW XI
    // simulator weigh the DGW upside against GW+1 bench cover honestly!
    if (nextFx.length === 0 && curFx.length < 2) return true;

    if (curFx.length === 1 && nextFx.length === 1) {
      const f0 = curFx[0]!;
      const f1 = nextFx[0]!;
      if (f0.difficulty >= 4 && f1.difficulty >= 4) {
        return true;
      }
      const td0 = getTrueMatchupDifficulty(player, f0, clubHealthByTeamId);
      const td1 = getTrueMatchupDifficulty(player, f1, clubHealthByTeamId);
      // Genuine back-to-back brutal gauntlet on the calibrated scale
      if (td0 >= 3.68 && td1 >= 3.68) {
        return true;
      }
      // Genuine back-to-back tough Away gauntlet against two strong opponents
      if (
        !f0.isHome &&
        !f1.isHome &&
        td0 >= 3.42 &&
        td1 >= 3.42 &&
        (td0 + td1) / 2 >= 3.55
      ) {
        return true;
      }
    }

    // Multi-GW Entry Window Check (GW..GW+3, respecting planned WC/FH and active/near DGWs)
    if (curFx.length === 1 && nextFx.length === 1) {
      const upcomingTds: number[] = [];
      let hasNearDgw = false;
      for (let offset = 0; offset < 4 && gw + offset <= FPL_FINAL_GW; offset += 1) {
        const g = gw + offset;
        if (offset > 0 && plannedChipsByGw?.[g] === "wildcard") break;
        if (offset > 0 && plannedChipsByGw?.[g] === "freehit") continue;
        const fxs = teamFixtures[teamId]?.[g] ?? [];
        if (fxs.length >= 2) {
          hasNearDgw = true;
          break;
        }
        if (fxs.length === 1) {
          upcomingTds.push(
            getTrueMatchupDifficulty(player, fxs[0]!, clubHealthByTeamId)
          );
        }
      }

      if (!hasNearDgw && upcomingTds.length >= 4) {
        // True 1-Week Honey Trap: GW+1 MUST already be tough (never flag 2-week easy runs!)
        // followed immediately by a sustained 3-GW brutal wall (e.g. EVE: SUN H -> MCI H, LEE A, AVL H)
        const next3 = upcomingTds.slice(1, 4);
        const next3Avg = (next3[0]! + next3[1]! + next3[2]!) / 3;
        const next3ToughCount = next3.filter((td) => td >= 3.55).length;
        const isDefOrNonPremium =
          player.position.id <= 2 || player.nowCost < 85;
        if (
          isDefOrNonPremium &&
          next3[0]! >= 3.45 &&
          next3Avg >= 3.65 &&
          next3ToughCount >= 2
        ) {
          return true;
        }

        // Sustained 4-GW brutal wall (3+ genuinely tough matches averaging >= 3.65)
        const avg4 =
          (upcomingTds[0]! +
            upcomingTds[1]! +
            upcomingTds[2]! +
            upcomingTds[3]!) /
          4;
        const tough4Count = upcomingTds.filter((td) => td >= 3.62).length;
        if (tough4Count >= 3 && avg4 >= 3.65) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Smooth Buy-Window entry score (`-3.2 .. +0.95`) aligned with the calibrated `1.5..4.9`
 * matchup scale: rewards players entering genuinely easy GW0 + 3-GW runs while applying
 * real entry-timing friction against buying right before Top-2 contenders, tough away
 * games, or 1-week honey traps (so the solver waits 1 GW or picks cleaner entry targets!).
 */
export function computeIncomingSchedulePenalty({
  player,
  gw,
  isFreeHit,
  teamFixtures,
  clubHealthByTeamId,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  gw: number;
  isFreeHit: boolean;
  teamFixtures: PlannerDataset["teamFixtures"];
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): number {
  const teamId = player.team.id;
  const curFx = teamFixtures[teamId]?.[gw] ?? [];
  if (curFx.length === 0) return -4.0;

  const isTalisman = Boolean(player.tacticalProfile?.isClubTalisman);
  const isEliteClass =
    player.nowCost >= 85 ||
    isTalisman ||
    getPlayerHorizonXpts(player, gw, 5) >= 24.5;
  const classRelief = isEliteClass ? 0.72 : 1.0;

  let penalty = 0;

  if (curFx.length === 1) {
    const f0 = curFx[0]!;
    const td0 = getTrueMatchupDifficulty(player, f0, clubHealthByTeamId);
    if (f0.difficulty >= 4 || td0 >= 3.32) {
      penalty -=
        Math.min(1.75, Math.max(0.55, (td0 - 3.0) * 1.35)) * classRelief;
    } else if (f0.difficulty <= 2 || td0 <= 2.55) {
      penalty += 0.42;
    }
    if (isOpponentTopContender(f0.opponentId, clubHealthByTeamId)) {
      penalty -= (f0.isHome ? 0.65 : 1.1) * classRelief;
    }
  } else if (curFx.length >= 2) {
    penalty += 0.55;
  }

  const nextGwBypassedByChip =
    plannedChipsByGw?.[gw + 1] === "freehit" ||
    plannedChipsByGw?.[gw + 1] === "wildcard";

  if (!isFreeHit && !nextGwBypassedByChip && gw < FPL_FINAL_GW) {
    const nextFx = teamFixtures[teamId]?.[gw + 1] ?? [];
    if (curFx.length === 1 && nextFx.length === 1) {
      const td0 = getTrueMatchupDifficulty(player, curFx[0]!, clubHealthByTeamId);
      const td1 = getTrueMatchupDifficulty(player, nextFx[0]!, clubHealthByTeamId);
      const avg2 = (td0 + td1) / 2;
      if (avg2 >= 3.32) {
        penalty -= Math.min(1.15, (avg2 - 3.15) * 1.15) * classRelief;
      }
    }

    // Full 5-GW Buy-Window quality: reward easy 3-GW AND 5-GW green runs across all 20 clubs,
    // discount tough 3-GW/5-GW gauntlets, and catch 1-week honey traps (e.g. SUN H -> MCI, LEE, AVL).
    const run5Tds: number[] = [];
    let green5Count = 0;
    let hasNearDgw = false;
    for (let offset = 0; offset < 5 && gw + offset <= FPL_FINAL_GW; offset += 1) {
      const g = gw + offset;
      if (offset > 0 && plannedChipsByGw?.[g] === "wildcard") break;
      if (offset > 0 && plannedChipsByGw?.[g] === "freehit") continue;
      const fxs = teamFixtures[teamId]?.[g] ?? [];
      if (fxs.length >= 2) {
        hasNearDgw = true;
        green5Count += 1;
        run5Tds.push(1.75);
      } else if (fxs.length === 1) {
        const fx = fxs[0]!;
        const td = getTrueMatchupDifficulty(player, fx, clubHealthByTeamId);
        if (fx.difficulty <= 2 || td <= 2.68) green5Count += 1;
        run5Tds.push(td);
      }
    }
    const run3 = run5Tds.slice(0, 3);
    if (run3.length >= 2) {
      const avg3 = run3.reduce((a, b) => a + b, 0) / run3.length;
      if (avg3 <= 2.68) {
        penalty += 0.48;
      } else if (avg3 >= 3.15) {
        penalty -= Math.min(1.25, (avg3 - 3.05) * 1.35) * classRelief;
      }
    }
    if (run5Tds.length >= 4) {
      const avg5 = run5Tds.reduce((a, b) => a + b, 0) / run5Tds.length;
      const tough5Count = run5Tds.filter((td) => td >= 3.4).length;
      if (avg5 <= 2.74 || (avg5 <= 2.86 && green5Count >= 3)) {
        // Genuine 4-5 GW green fixture run (e.g. Chelsea / Arsenal / Liverpool)
        penalty += Math.min(0.62, Math.max(0.28, (2.92 - avg5) * 1.55));
      } else if (!hasNearDgw && avg5 >= 3.16 && tough5Count >= 2) {
        penalty -= Math.min(0.65, (avg5 - 3.08) * 1.35) * classRelief;
      }
    }
    if (!hasNearDgw && run5Tds.length >= 4) {
      const next3 = run5Tds.slice(1, 4);
      const next3Avg = (next3[0]! + next3[1]! + next3[2]!) / 3;
      const next3Tough = next3.filter((td) => td >= 3.35).length;
      if (next3[0]! >= 3.3 && next3Avg >= 3.36 && next3Tough >= 2) {
        penalty -= 1.35 * classRelief;
      }
    }
  }

  if (isClubInSevereCrisis(teamId, clubHealthByTeamId)) {
    const hasSoftNow = curFx.some(
      (f) => getTrueMatchupDifficulty(player, f, clubHealthByTeamId) <= 2.75
    );
    if (!hasSoftNow) {
      penalty -= isTalisman ? 0.35 : 0.8;
    }
  }

  return Math.max(-3.2, Math.min(1.25, penalty));
}

/**
 * Unified Solver 2.0 eligibility check for incoming transfer candidates:
 * - Excludes red-flagged/suspended/departed players & `<75%` doubts (keeping `75%` knocks
 *   like `Calvert-Lewin` eligible on multi-GW horizons while blocking them on 1-GW Free Hit).
 * - Hard-blocks ONLY Blank GWs (never blacklisting 10 clubs for tough fixtures).
 * - Unlocks mid-season breakouts (`>=3` starts in last 5 GWs or `nailed/ironman` tier)
 *   even when full-season `starts / played < 50%` (e.g. `Mateta`).
 */
export function isEligibleIncomingTransferTarget({
  player,
  gw,
  isFreeHit,
  teamFixtures,
  clubHealthByTeamId,
  strictFullFit = false,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  gw: number;
  isFreeHit: boolean;
  teamFixtures: PlannerDataset["teamFixtures"];
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  strictFullFit?: boolean;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): boolean {
  if (
    player.status === "i" ||
    player.status === "s" ||
    player.status === "u" ||
    isPlayerOutInGw(player, gw)
  ) {
    return false;
  }
  if (player.status === "d") {
    if (isFreeHit || strictFullFit) return false;
    if ((player.chanceOfPlaying ?? 0) < 75) return false;
  } else if (player.chanceOfPlaying !== null && player.chanceOfPlaying < 75) {
    return false;
  }

  if (player.tacticalProfile?.trajectory === "dropped_risk") return false;
  if (
    isIncomingScheduleTrap({
      player,
      gw,
      isFreeHit,
      teamFixtures,
      clubHealthByTeamId,
      plannedChipsByGw,
    })
  ) {
    return false;
  }

  const totalFin = player.teamFinishedFixtures || 0;
  const eligFin = Math.max(1, player.eligibleClubFixtures ?? totalFin ?? 1);
  const startsCount = player.starts ?? 0;
  const isMidSeasonSigning =
    typeof player.eligibleClubFixtures === "number" &&
    player.eligibleClubFixtures < totalFin;
  if (isMidSeasonSigning) {
    return startsCount >= 2 && startsCount / eligFin >= 0.6;
  }

  const tier = player.tacticalProfile?.participationTier;
  const recent5Starts = player.tacticalProfile?.recent5Starts ?? 0;
  const isBreakoutNailed =
    recent5Starts >= 3 && player.minutes >= 240 && startsCount >= 3;
  if (tier === "ironman" || tier === "nailed" || isBreakoutNailed) {
    return true;
  }

  const startRatio = startsCount / eligFin;
  const traj = player.tacticalProfile?.trajectory;
  const minReqStartRatio = totalFin >= 6 ? 0.5 : 0.58;
  if (
    totalFin >= 4 &&
    startRatio < minReqStartRatio &&
    !(traj === "returning_star" && startsCount >= 5)
  ) {
    return false;
  }
  return true;
}

type LeagueAnchorBenchmarks = {
  leagueTopHorizonXpts: number;
  leagueTopGwXpts: number;
  posTopHorizonXpts: Record<number, number>;
  posTopGwXpts: Record<number, number>;
};

/**
 * Computes dynamic league-wide & per-position projection ceilings for the active
 * horizon so asset-retention rules self-calibrate across every season and GW
 * without ever hardcoding a single player name.
 */
export function computeLeagueAnchorBenchmarks(
  dataset: PlannerDataset,
  gw: number,
  horizonGwsCount: number
): LeagueAnchorBenchmarks {
  let leagueTopHorizonXpts = 0;
  let leagueTopGwXpts = 0;
  const posTopHorizonXpts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const posTopGwXpts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  for (const p of dataset.players) {
    if (isPlayerOutInGw(p, gw)) continue;
    const gwXp = getPlayerGwXpts(p, gw);
    const hXp = getPlayerHorizonXpts(p, gw, horizonGwsCount);
    const pos = p.position.id;
    if (hXp > leagueTopHorizonXpts) leagueTopHorizonXpts = hXp;
    if (gwXp > leagueTopGwXpts) leagueTopGwXpts = gwXp;
    if (hXp > (posTopHorizonXpts[pos] ?? 0)) posTopHorizonXpts[pos] = hXp;
    if (gwXp > (posTopGwXpts[pos] ?? 0)) posTopGwXpts[pos] = gwXp;
  }

  return {
    leagueTopHorizonXpts,
    leagueTopGwXpts,
    posTopHorizonXpts,
    posTopGwXpts,
  };
}

/**
 * Checks whether a cheap player is a genuinely regular-playing budget enabler
 * (fit 100%, non-fringe, starting regularly) rather than 0-minute bench fodder.
 */
function isRegularPlayingBudgetEnabler(p: PlannerPlayer): boolean {
  if (p.status !== "a") return false;
  if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 100) return false;
  const tier = p.tacticalProfile?.participationTier;
  if (tier === "fringe") return false;
  if (p.tacticalProfile?.trajectory === "dropped_risk") return false;
  const recentStarts = p.tacticalProfile?.recent5Starts ?? 0;
  const totalFin = p.teamFinishedFixtures || 0;
  if (totalFin >= 5) {
    return recentStarts >= 2 || (p.minutes >= 360 && (p.starts ?? 0) >= 4);
  }
  return p.minutes >= 90 || recentStarts >= 1;
}

/**
 * Pure data-driven detection of genuine minutes / rotation vulnerability.
 * Distinguishes true tactical rotation risk (e.g. `3/5` recent starts, `medium`/`high`
 * rotation tier) from a 1-GW `75%` yellow knock on an otherwise `5/5` ironman.
 */
export function isPlayerRotationVulnerable(
  player: PlannerPlayer,
  gw: number
): boolean {
  const tp = player.tacticalProfile;
  const rot = player.rotationRiskByGw?.[gw];
  if (tp?.trajectory === "dropped_risk") return true;
  if (
    tp?.participationTier === "rotation" ||
    tp?.participationTier === "impact_sub" ||
    tp?.participationTier === "fringe"
  ) {
    return true;
  }

  // A 1-GW 75% yellow knock, single cameo rest, or post-layoff reintegration (starting
  // the last 2+ consecutive matches at `low` rotation risk) on a proven regular is NOT
  // tactical rotation vulnerability!
  const fin = player.teamFinishedFixtures || 0;
  const seasonStartRate = fin > 0 ? (player.starts ?? 0) / fin : 1;
  const r5Roles = player.recent5Roles ?? [];
  const startedLast2Consecutive =
    r5Roles.length >= 2 &&
    r5Roles[r5Roles.length - 1] === "start" &&
    r5Roles[r5Roles.length - 2] === "start";
  const isProvenIronmanNoise =
    tp?.participationTier === "ironman" &&
    seasonStartRate >= 0.78 &&
    rot !== "high" &&
    ((tp?.recent5Starts ?? 0) >= 4 || (rot === "low" && startedLast2Consecutive)) &&
    (player.status === "a" || (player.chanceOfPlaying ?? 0) >= 75);
  if (isProvenIronmanNoise) return false;

  if (rot === "high" || rot === "medium") return true;
  if (
    fin >= 5 &&
    typeof tp?.recent5Starts === "number" &&
    tp.recent5Starts <= 3 &&
    !(rot === "low" && startedLast2Consecutive && tp?.participationTier === "nailed")
  ) {
    return true;
  }
  return false;
}

/**
 * Universal, name-agnostic Franchise Core Anchor classifier (`GW1..GW37`):
 * Identifies healthy, nailed, mega-ownership super-premium captaincy pillars whose
 * sale triggers both a 2–3 transfer price re-entry wall and catastrophic Effective
 * Ownership rank exposure. Automatically releases the player if injured, suspended,
 * blanking (`gw` or `gw+1`), dropped/rotated, or in genuine multi-GW output collapse.
 */
export function isFranchiseCoreAnchor({
  node,
  gw,
  isFreeHit,
  horizonGwsCount,
  teamFixtures,
  benchmarks,
}: {
  node: ResolvedSquadPlayer;
  gw: number;
  isFreeHit: boolean;
  horizonGwsCount: number;
  teamFixtures: PlannerDataset["teamFixtures"];
  benchmarks: LeagueAnchorBenchmarks;
}): boolean {
  // No multi-GW re-entry wall on 1-GW Free Hit or GW 38 final day
  if (isFreeHit || gw >= FPL_FINAL_GW) return false;

  const p = node.player;
  const isSevereDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
  if (node.isFlaggedOut || isSevereDoubt) return false;
  if (node.gwFixtures.length === 0) return false;

  const nextGwFx = teamFixtures[p.team.id]?.[gw + 1] ?? [];
  if (nextGwFx.length === 0) return false;

  const tp = p.tacticalProfile;
  if (isPlayerRotationVulnerable(p, gw)) return false;

  const fin = Math.max(1, p.teamFinishedFixtures || 1);
  const startRatio = (p.starts ?? 0) / fin;
  if (
    tp?.participationTier !== "ironman" &&
    tp?.participationTier !== "nailed" &&
    startRatio < 0.72
  ) {
    return false;
  }

  const own = p.selectedByPercent ?? 0;
  const horizonXp = getPlayerHorizonXpts(p, gw, horizonGwsCount);
  const gwXp = node.gwXpts;
  const topH = Math.max(horizonGwsCount * 3.5, benchmarks.leagueTopHorizonXpts);
  const topGw = Math.max(5.5, benchmarks.leagueTopGwXpts);

  // Tier 0: Mega-Template Super-Premium (£13.0m+, >=50% own, elite sustained output)
  if (node.nowCost >= 130 && own >= 50 && horizonXp >= topH * 0.72) {
    return true;
  }

  // Tier 1: Super-Premium Captaincy Pillar (£11.5m+, >=42% own, top-tier xP & not cold)
  if (
    node.nowCost >= 115 &&
    own >= 42 &&
    tp?.formState !== "cold" &&
    (horizonXp >= topH * 0.85 || gwXp >= topGw * 0.85)
  ) {
    return true;
  }

  // Tier 2: Undisputed #1 League Projection + Massive Ownership (£10.0m+, >=50% own)
  if (
    node.nowCost >= 100 &&
    own >= 50 &&
    tp?.formState !== "cold" &&
    horizonXp >= topH * 0.94
  ) {
    return true;
  }

  return false;
}

/**
 * Detects whether a fit, NAILED (non-rotation) starter is in:
 * - an immediate `[gw, gw+1]` favourable 2-GW run (`immediateTwoGwPlum`),
 * - an upcoming `[gw+1, gw+2]` favourable 2-GW run (`nextTwoGwPlum`), or
 * - an immediate plum GW0 + strong 3-GW run with >= 2 plum fixtures (`immediatePlumStrongRun`).
 * Rotation-vulnerable players never receive nailed-starter fixture protection.
 */
export function getProtectedGreenRunStatus(
  node: ResolvedSquadPlayer,
  gw: number,
  isFreeHit: boolean,
  teamFixtures: PlannerDataset["teamFixtures"],
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): {
  immediateTwoGwPlum: boolean;
  nextTwoGwPlum: boolean;
  immediatePlumStrongRun: boolean;
} {
  const empty = {
    immediateTwoGwPlum: false,
    nextTwoGwPlum: false,
    immediatePlumStrongRun: false,
  };
  if (isFreeHit || gw >= FPL_FINAL_GW) return empty;
  const isSevereDoubt =
    node.isDoubtful && (node.player.chanceOfPlaying ?? 75) <= 50;
  if (node.isFlaggedOut || isSevereDoubt) return empty;
  if (isPlayerRotationVulnerable(node.player, gw)) return empty;

  const fin = Math.max(1, node.player.teamFinishedFixtures || 1);
  const startRatio = (node.player.starts ?? 0) / fin;
  if (node.gwXpts < 2.4 && startRatio < 0.7) return empty;

  const isPlumSlot = (list: ReadonlyArray<PlannerGwFixtureTile>): boolean => {
    if (list.length >= 2) return true;
    if (list.length === 0) return false;
    const fx = list[0]!;
    if (fx.difficulty <= 2) return true;
    return (
      getTrueMatchupDifficulty(node.player, fx, clubHealthByTeamId) <= 2.72
    );
  };

  const hasSevereWallOrBlank = (
    list: ReadonlyArray<PlannerGwFixtureTile>
  ): boolean => {
    if (list.length === 0) return true;
    return list.length === 1 && list[0]!.difficulty >= 5;
  };

  const fx0 = teamFixtures[node.player.team.id]?.[gw] ?? [];
  const fx1 = teamFixtures[node.player.team.id]?.[gw + 1] ?? [];
  const fx2 =
    gw + 2 <= FPL_FINAL_GW
      ? (teamFixtures[node.player.team.id]?.[gw + 2] ?? [])
      : [];

  const p0 = isPlumSlot(fx0);
  const p1 = isPlumSlot(fx1);
  const p2 = gw + 2 <= FPL_FINAL_GW && isPlumSlot(fx2);
  const immediateTwoGwPlum = p0 && p1;
  const nextTwoGwPlum = gw + 2 <= FPL_FINAL_GW && p1 && p2;
  const plumCount3 = (p0 ? 1 : 0) + (p1 ? 1 : 0) + (p2 ? 1 : 0);
  const immediatePlumStrongRun =
    !immediateTwoGwPlum &&
    p0 &&
    node.gwXpts >= 4.4 &&
    plumCount3 >= 2 &&
    !hasSevereWallOrBlank(fx1) &&
    !hasSevereWallOrBlank(fx2);

  return {
    immediateTwoGwPlum,
    nextTwoGwPlum,
    immediatePlumStrongRun,
  };
}

export function getClubGwSlotsRange(
  teamFixtures: PlannerDataset["teamFixtures"],
  teamId: number,
  fromGw: number,
  count: number
): PlannerNextGwSlot[] {
  const out: PlannerNextGwSlot[] = [];
  const byGw = teamFixtures[teamId] ?? {};
  const endGw = Math.min(FPL_FINAL_GW, fromGw + Math.max(1, count) - 1);
  for (let g = fromGw; g <= endGw; g += 1) {
    out.push({
      gameweekId: g,
      fixtures: byGw[g] ?? [],
    });
  }
  return out;
}

function getSlotAvgDifficulty(slots: ReadonlyArray<PlannerNextGwSlot>): {
  avgFdr: number;
  blankCount: number;
  dgwCount: number;
} {
  if (slots.length === 0) {
    return { avgFdr: 3.5, blankCount: 0, dgwCount: 0 };
  }
  let sum = 0;
  let blankCount = 0;
  let dgwCount = 0;
  for (const s of slots) {
    if (s.fixtures.length === 0) {
      blankCount += 1;
      sum += 5.2;
    } else if (s.fixtures.length >= 2) {
      dgwCount += 1;
      const best = Math.min(...s.fixtures.map((f) => f.difficulty));
      sum += Math.max(1.2, best - 0.65);
    } else {
      const fx = s.fixtures[0]!;
      sum += fx.difficulty + (fx.isHome ? -0.15 : 0.15);
    }
  }
  return { avgFdr: sum / slots.length, blankCount, dgwCount };
}

type SquadGwEvalResult = {
  xiXpts: number;
  captainId: number | null;
  captainXpts: number;
  benchSafety: number;
};

type ScoredPlayerGw = {
  id: number;
  pos: 1 | 2 | 3 | 4;
  xpts: number;
  out: boolean;
  pNoShow: number;
  capScore: number;
};

function insertScoredDesc(arr: ScoredPlayerGw[], item: ScoredPlayerGw): void {
  let i = arr.length;
  arr.push(item);
  while (i > 0 && arr[i - 1]!.xpts < item.xpts) {
    arr[i] = arr[i - 1]!;
    i -= 1;
  }
  arr[i] = item;
}

/**
 * Exact O(15) Legal Starting XI + Formation-Respecting Auto-Sub EV + Captain/Vice Handover
 * projection for any 15-player squad in a Gameweek (`Doctor Solver 4.0`).
 *
 * Accounts for:
 * - GKP auto-sub EV (`startGk.pNoShow * benchGk.xpts`)
 * - Formation-constrained outfield auto-sub cover (`3 DEF`, `2 MID`, `1 FWD` minimums)
 *   cascading cleanly through `B1 -> B2 -> B3`
 * - Captain -> Vice-Captain armband handover EV (`cap.pNoShow * vice.xpts * mult`)
 * - Bench Boost (`15` players) and Triple Captain (`3x` armband) when active.
 */
export function evaluateSquadGwProjection(
  squadPlayers: ReadonlyArray<PlannerPlayer>,
  teamFixtures: PlannerDataset["teamFixtures"],
  gw: number,
  chipInGw: FplChipCode | null,
  baseGw?: number,
  scoredCache?: Map<number, ScoredPlayerGw>
): SquadGwEvalResult {
  const n = squadPlayers.length;
  if (n === 0) {
    return { xiXpts: 0, captainId: null, captainXpts: 0, benchSafety: 0 };
  }

  const knockDecay =
    baseGw !== undefined && gw >= baseGw + 2
      ? 0
      : baseGw !== undefined && gw === baseGw + 1
        ? 0.35
        : 1;

  const scoreOne = (p: PlannerPlayer): ScoredPlayerGw => {
    if (scoredCache) {
      const hit = scoredCache.get(p.id);
      if (hit) return hit;
    }
    const xpts = getPlayerGwXpts(p, gw);
    const out = isPlayerOutInGw(p, gw);
    const fxs = teamFixtures[p.team.id]?.[gw] ?? [];
    const pos = toPosId(p.position.id);
    const pNoShow = getPlayerGwNoShowProb(p, gw, fxs);
    const rawKnockPenalty =
      !out && p.chanceOfPlaying !== null && p.chanceOfPlaying < 75
        ? -0.85
        : !out && p.chanceOfPlaying !== null && p.chanceOfPlaying < 100
          ? -0.25
          : 0;
    const knockPenalty = rawKnockPenalty * knockDecay;
    const capScore =
      out || xpts <= 0
        ? -100
        : xpts +
          knockPenalty +
          (pos >= 3 ? 0.045 : pos === 2 ? 0 : -0.06) +
          (p.penaltiesOrder === 1 ? 0.022 : 0) +
          (fxs.length >= 2 ? 0.02 : fxs.some((f) => f.isHome) ? 0.012 : 0);
    const rec: ScoredPlayerGw = { id: p.id, pos, xpts, out, pNoShow, capScore };
    if (scoredCache) scoredCache.set(p.id, rec);
    return rec;
  };

  if (chipInGw === "bboost") {
    let bestCap: ScoredPlayerGw | null = null;
    let secondCap: ScoredPlayerGw | null = null;
    let total = 0;
    for (let i = 0; i < n; i += 1) {
      const item = scoreOne(squadPlayers[i]!);
      total += item.xpts;
      if (!item.out) {
        if (!bestCap || item.capScore > bestCap.capScore) {
          secondCap = bestCap;
          bestCap = item;
        } else if (!secondCap || item.capScore > secondCap.capScore) {
          secondCap = item;
        }
      }
    }
    const capXpts = bestCap?.xpts ?? 0;
    const viceHandover =
      bestCap && secondCap ? bestCap.pNoShow * secondCap.xpts : 0;
    return {
      xiXpts: round1(total + capXpts + viceHandover),
      captainId: bestCap?.id ?? null,
      captainXpts: capXpts,
      benchSafety: 0,
    };
  }

  const gks: ScoredPlayerGw[] = [];
  const defs: ScoredPlayerGw[] = [];
  const mids: ScoredPlayerGw[] = [];
  const fwds: ScoredPlayerGw[] = [];

  for (let i = 0; i < n; i += 1) {
    const item = scoreOne(squadPlayers[i]!);
    if (item.pos === 1) insertScoredDesc(gks, item);
    else if (item.pos === 2) insertScoredDesc(defs, item);
    else if (item.pos === 3) insertScoredDesc(mids, item);
    else insertScoredDesc(fwds, item);
  }

  const startGk = gks[0] ?? null;
  const benchGk = gks[1] ?? null;

  let bestCap: ScoredPlayerGw | null = null;
  let secondCap: ScoredPlayerGw | null = null;
  let xiSum = 0;
  let starterCount = 0;
  let startDefCount = 0;
  let startMidCount = 0;
  let startFwdCount = 0;
  let missDef = 0;
  let missMid = 0;
  let missFwd = 0;

  const addStarter = (st: ScoredPlayerGw): void => {
    starterCount += 1;
    xiSum += st.xpts;
    if (st.pos === 2) {
      startDefCount += 1;
      missDef += st.pNoShow;
    } else if (st.pos === 3) {
      startMidCount += 1;
      missMid += st.pNoShow;
    } else if (st.pos === 4) {
      startFwdCount += 1;
      missFwd += st.pNoShow;
    }
    if (!st.out) {
      if (!bestCap || st.capScore > bestCap.capScore) {
        secondCap = bestCap;
        bestCap = st;
      } else if (!secondCap || st.capScore > secondCap.capScore) {
        secondCap = st;
      }
    }
  };

  if (startGk) addStarter(startGk);

  const minDef = Math.min(defs.length, FPL_STARTING_BOUNDS[2].min);
  const minMid = Math.min(mids.length, FPL_STARTING_BOUNDS[3].min);
  const minFwd = Math.min(fwds.length, FPL_STARTING_BOUNDS[4].min);
  for (let i = 0; i < minDef; i += 1) addStarter(defs[i]!);
  for (let i = 0; i < minMid; i += 1) addStarter(mids[i]!);
  for (let i = 0; i < minFwd; i += 1) addStarter(fwds[i]!);

  const flexOutfield: ScoredPlayerGw[] = [];
  for (let i = minDef; i < defs.length; i += 1) insertScoredDesc(flexOutfield, defs[i]!);
  for (let i = minMid; i < mids.length; i += 1) insertScoredDesc(flexOutfield, mids[i]!);
  for (let i = minFwd; i < fwds.length; i += 1) insertScoredDesc(flexOutfield, fwds[i]!);

  const neededFlex = Math.min(
    flexOutfield.length,
    Math.max(0, FPL_STARTING_SIZE - starterCount)
  );
  for (let i = 0; i < neededFlex; i += 1) addStarter(flexOutfield[i]!);

  // Exact GKP Auto-Sub EV
  const gkSubEv = startGk && benchGk ? startGk.pNoShow * benchGk.xpts : 0;

  // Formation-Respecting Outfield Auto-Sub EV (`B1 -> B2 -> B3`)
  let reqDef = startDefCount <= FPL_STARTING_BOUNDS[2].min ? missDef : 0;
  let reqMid = startMidCount <= FPL_STARTING_BOUNDS[3].min ? missMid : 0;
  let reqFwd = startFwdCount <= FPL_STARTING_BOUNDS[4].min ? missFwd : 0;
  let flexMiss = Math.max(0, missDef + missMid + missFwd - (reqDef + reqMid + reqFwd));
  let outfieldSubEv = 0;

  for (let i = neededFlex; i < flexOutfield.length; i += 1) {
    const bn = flexOutfield[i]!;
    if (bn.xpts <= 0 || bn.pNoShow >= 0.999) continue;
    const pPlay = Math.max(0, 1 - bn.pNoShow);
    let usedConstrained = 0;
    if (bn.pos === 2) {
      usedConstrained = Math.min(1, reqDef);
      if (usedConstrained > 0) reqDef = Math.max(0, reqDef - usedConstrained * pPlay);
    } else if (bn.pos === 3) {
      usedConstrained = Math.min(1, reqMid);
      if (usedConstrained > 0) reqMid = Math.max(0, reqMid - usedConstrained * pPlay);
    } else if (bn.pos === 4) {
      usedConstrained = Math.min(1, reqFwd);
      if (usedConstrained > 0) reqFwd = Math.max(0, reqFwd - usedConstrained * pPlay);
    }
    const remCap = Math.max(0, 1 - usedConstrained);
    const usedFlex = Math.min(remCap, flexMiss);
    if (usedFlex > 0) {
      flexMiss = Math.max(0, flexMiss - usedFlex * pPlay);
    }
    const subUse = usedConstrained + usedFlex;
    if (subUse > 0) {
      outfieldSubEv += subUse * bn.xpts;
    }
  }

  const capMultExtra = chipInGw === "3xc" ? 2 : 1;
  const resolvedBestCap = bestCap as ScoredPlayerGw | null;
  const resolvedSecondCap = secondCap as ScoredPlayerGw | null;
  const capXpts = resolvedBestCap?.xpts ?? 0;
  const viceHandoverEv =
    resolvedBestCap && resolvedSecondCap
      ? resolvedBestCap.pNoShow * resolvedSecondCap.xpts * capMultExtra
      : 0;

  // Lightweight tie-breaker for future-GW bench flexibility (immediate cover already inside Auto-Sub EV!)
  const bench0 = flexOutfield[neededFlex];
  const bench1 = flexOutfield[neededFlex + 1];
  const benchSafety =
    (bench0?.xpts ?? 0) * 0.05 +
    (bench1?.xpts ?? 0) * 0.025 +
    (benchGk?.xpts ?? 0) * 0.015;

  return {
    xiXpts: round1(
      xiSum +
        capXpts * capMultExtra +
        viceHandoverEv +
        gkSubEv +
        outfieldSubEv
    ),
    captainId: resolvedBestCap?.id ?? null,
    captainXpts: capXpts,
    benchSafety,
  };
}

type RawMovePair = {
  outNode: ResolvedSquadPlayer;
  inPlayer: PlannerPlayer;
};

type EvaluatedMoveBundle = {
  orderedPairs: RawMovePair[];
  legs: DoctorTransferLeg[];
  movesCount: number;
  additionalMoves: number;
  extraHitCost: number;
  bankAfterTenths: number;
  gwRawGain: number;
  gwXiNetGain: number;
  horizonRawGain: number;
  horizonXiNetGain: number;
  horizonGwsCount: number;
  freeTransfersNextGw: number;
  postGwCaptainId: number | null;
  strategicScore: number;
};

function orderMovePairsForExecution(
  pairs: ReadonlyArray<RawMovePair>,
  preClubCounts: ReadonlyMap<number, number>
): RawMovePair[] {
  if (pairs.length <= 1) return [...pairs];
  return [...pairs].sort((a, b) => {
    const aFreesCappedClub =
      a.outNode.player.team.id !== a.inPlayer.team.id &&
      (preClubCounts.get(a.outNode.player.team.id) ?? 0) >= FPL_MAX_PER_CLUB
        ? 1
        : 0;
    const bFreesCappedClub =
      b.outNode.player.team.id !== b.inPlayer.team.id &&
      (preClubCounts.get(b.outNode.player.team.id) ?? 0) >= FPL_MAX_PER_CLUB
        ? 1
        : 0;
    if (bFreesCappedClub !== aFreesCappedClub) {
      return bFreesCappedClub - aFreesCappedClub;
    }
    const aNetCash = a.outNode.sellingPrice - a.inPlayer.nowCost;
    const bNetCash = b.outNode.sellingPrice - b.inPlayer.nowCost;
    return bNetCash - aNetCash;
  });
}

/**
 * Extracts cached Market Odds API proof metrics (Clean Sheet %, Anytime Goalscorer %,
 * Team Expected Goals, Win %) for a player in a specific Gameweek (`0` extra API calls).
 */
export function extractPlayerGwOddsMetrics(
  player: PlannerPlayer,
  gw: number,
  dataset?: PlannerDataset
): {
  anytimeGoalPct: number | null;
  cleanSheetPct: number | null;
  teamXg: number | null;
  winPct: number | null;
  hasOdds: boolean;
} {
  if (!dataset) {
    return {
      anytimeGoalPct: null,
      cleanSheetPct: null,
      teamXg: null,
      winPct: null,
      hasOdds: false,
    };
  }
  const fxs = dataset.teamFixtures[player.team.id]?.[gw] ?? [];
  const prop = dataset.marketPlayerOddsByGw?.[gw]?.[player.id];
  const anytimeGoalPct =
    prop && Number.isFinite(prop.ags) && prop.ags > 0
      ? Math.round(prop.ags * 100)
      : null;

  const csVals = fxs
    .map((fx) => fx.cleanSheetProb)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const cleanSheetPct =
    csVals.length > 0
      ? Math.round((1 - csVals.reduce((acc, p) => acc * (1 - p), 1)) * 100)
      : null;

  const xgVals = fxs
    .map((fx) => fx.teamExpectedGoals)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const teamXg =
    xgVals.length > 0 ? round1(xgVals.reduce((s, v) => s + v, 0)) : null;

  const winVals = fxs
    .map((fx) => fx.winProb)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const winPct =
    winVals.length > 0
      ? Math.round(
          (winVals.reduce((s, v) => s + v, 0) / winVals.length) * 100
        )
      : null;

  return {
    anytimeGoalPct,
    cleanSheetPct,
    teamXg,
    winPct,
    hasOdds:
      anytimeGoalPct !== null || cleanSheetPct !== null || teamXg !== null,
  };
}

/**
 * Returns true when an official or projected Blank/Double Gameweek is approaching
 * within `gw + 1 .. gw + lookahead` — the legitimate FPL reason to hoard 3..4 FTs.
 */
export function hasUpcomingSpecialGw(
  dataset: PlannerDataset,
  gw: number,
  lookahead = 3
): boolean {
  const endGw = Math.min(FPL_FINAL_GW, gw + lookahead);
  for (let g = gw + 1; g <= endGw; g += 1) {
    let blankClubs = 0;
    let doubleClubs = 0;
    for (const team of dataset.teams) {
      const count = dataset.teamFixtures[team.id]?.[g]?.length ?? 0;
      if (count === 0) blankClubs += 1;
      else if (count >= 2) doubleClubs += 1;
    }
    if (blankClubs >= 2 || doubleClubs >= 2) return true;
  }
  const projected = dataset.projectedSchedule ?? [];
  for (const entry of projected) {
    if (entry.gwId > gw && entry.gwId <= endGw) {
      return true;
    }
  }
  return false;
}

function classifyLegReason({
  pair,
  allPairs,
  gw,
  postGwCaptainId,
  preClubCounts,
  outHorizonSlots,
  inHorizonSlots,
  clubHealthByTeamId,
  dataset,
}: {
  pair: RawMovePair;
  allPairs: ReadonlyArray<RawMovePair>;
  gw: number;
  postGwCaptainId: number | null;
  preClubCounts: ReadonlyMap<number, number>;
  outHorizonSlots: ReadonlyArray<PlannerNextGwSlot>;
  inHorizonSlots: ReadonlyArray<PlannerNextGwSlot>;
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  dataset?: PlannerDataset;
}): SmartUpgradeReasonKind {
  const { outNode, inPlayer } = pair;
  const cashFreed = outNode.sellingPrice - inPlayer.nowCost;
  const otherUpgrades = allPairs.some(
    (other) =>
      other !== pair && other.inPlayer.nowCost > other.outNode.sellingPrice + 4
  );
  const otherEntersOutClub = allPairs.some(
    (other) =>
      other !== pair && other.inPlayer.team.id === outNode.player.team.id
  );

  if (
    otherEntersOutClub &&
    (preClubCounts.get(outNode.player.team.id) ?? 0) >= FPL_MAX_PER_CLUB &&
    inPlayer.team.id !== outNode.player.team.id
  ) {
    return "club_slot_unlock";
  }

  if (cashFreed >= 8 && otherUpgrades) {
    return "funding_enabler";
  }

  const isSevereOutDoubt =
    outNode.isDoubtful && (outNode.player.chanceOfPlaying ?? 75) <= 50;
  if (outNode.isFlaggedOut || isSevereOutDoubt) {
    return "fix_injury";
  }

  if (outNode.gwFixtures.length === 0) {
    return "fix_blank";
  }

  const isNonPlaying =
    (outNode.gwFixtures.length > 0 && outNode.gwXpts < 1.3) ||
    outNode.player.tacticalProfile?.trajectory === "dropped_risk";
  if (isNonPlaying) {
    return "fix_non_playing";
  }

  const curInFxForCap = inHorizonSlots[0]?.fixtures ?? [];
  const isToughSingleAwayForCap =
    curInFxForCap.length === 1 &&
    !curInFxForCap[0]!.isHome &&
    curInFxForCap[0]!.difficulty >= 4;

  if (
    postGwCaptainId === inPlayer.id &&
    !isToughSingleAwayForCap &&
    getPlayerGwXpts(inPlayer, gw) >= 6.0 &&
    inPlayer.id !== outNode.player.id
  ) {
    return "captain_upgrade";
  }

  const hasImmediateOrNextDgw = inHorizonSlots
    .slice(0, 2)
    .some((s) => s.fixtures.length >= 2);
  if (hasImmediateOrNextDgw) {
    return "dgw_target";
  }

  const inOdds = extractPlayerGwOddsMetrics(inPlayer, gw, dataset);
  const outOdds = extractPlayerGwOddsMetrics(outNode.player, gw, dataset);
  const inProfile = inPlayer.tacticalProfile;

  // Direct Market Odds API proof reasons (high conviction bookmaker signal)
  if (
    inPlayer.position.id >= 3 &&
    inOdds.anytimeGoalPct !== null &&
    inOdds.anytimeGoalPct >= 38 &&
    (outOdds.anytimeGoalPct === null ||
      inOdds.anytimeGoalPct - outOdds.anytimeGoalPct >= 7)
  ) {
    return "odds_goal_threat";
  }

  if (
    inPlayer.position.id <= 2 &&
    inOdds.cleanSheetPct !== null &&
    inOdds.cleanSheetPct >= 38 &&
    (outOdds.cleanSheetPct === null ||
      inOdds.cleanSheetPct - outOdds.cleanSheetPct >= 8)
  ) {
    return "odds_clean_sheet";
  }

  if (inProfile?.isOopAttacker) {
    return "oop_attacker";
  }

  const curInFx = inHorizonSlots[0]?.fixtures ?? [];
  if (
    (inPlayer.position.id >= 3 || inProfile?.isOopAttacker) &&
    curInFx.some(
      (fx) =>
        fx.difficulty >= 3 &&
        getOpponentLeakiness(fx.opponentId, fx.difficulty, clubHealthByTeamId) >= 1.16
    )
  ) {
    return "leaky_opponent_def";
  }

  if (inProfile?.isClubTalisman && getPlayerGwXpts(inPlayer, gw) >= 5.4) {
    return "talisman_edge";
  }

  if (inProfile?.isDefconMonster && inPlayer.position.id === 2) {
    return "defcon_floor";
  }

  if (inProfile?.trajectory === "rising") {
    return "rising_trend";
  }

  if (inProfile?.trajectory === "due_haul") {
    return "due_haul";
  }

  const outStats = getSlotAvgDifficulty(outHorizonSlots);
  const inStats = getSlotAvgDifficulty(inHorizonSlots);
  const sameClubSwap = outNode.player.team.id === inPlayer.team.id;
  if (
    !sameClubSwap &&
    outStats.avgFdr - inStats.avgFdr >= 0.45 &&
    (inStats.avgFdr <= 2.75 || outStats.avgFdr - inStats.avgFdr >= 0.85)
  ) {
    return "fixture_swing";
  }

  // Only label "Safer minutes" (`nailed_upgrade`) when the outgoing player truly has
  // rotation/fringe risk — NEVER when selling a nailed starter (e.g. Evanilson)!
  const outTier = outNode.player.tacticalProfile?.participationTier;
  const outActuallyNailed = outTier === "ironman" || outTier === "nailed";
  if (
    !outActuallyNailed &&
    isPlayerRotationVulnerable(outNode.player, gw) &&
    !isPlayerRotationVulnerable(inPlayer, gw)
  ) {
    return "nailed_upgrade";
  }

  return "starter_upgrade";
}

function buildSquadEvaluatorContext(
  gwState: ResolvedPlannerGwState,
  dataset: PlannerDataset,
  isFreeSetupGw: boolean,
  horizonGwsOverride?: number,
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>,
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>,
  _legacyStyle: DoctorStrategyStyle = "balanced"
) {
  void _legacyStyle;
  const style: DoctorStrategyStyle = "balanced";
  const gw = gwState.gameweekId;
  const isFreeHit = gwState.activeChip === "freehit";
  const isChipUnlimited =
    isFreeSetupGw ||
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit";

  const {
    evalGwList,
    deadEndWcGw,
    skipFhGws,
    prepBbGw: rawPrepBbGw,
    plannedChipContext,
  } = resolveDoctorTransferWindow({
    gw,
    isFreeHit,
    horizonGws: horizonGwsOverride,
    plannedChipsByGw,
  });
  const prepBbGw =
    gwState.activeChip === "bboost" ? gw : rawPrepBbGw;

  const horizonGwsCount = evalGwList.length;
  const evalGwsCount = evalGwList.length;

  const basePlayers = gwState.squad.map((s) => s.player);
  const scoredCacheByGwIdx = evalGwList.map(
    () => new Map<number, ScoredPlayerGw>()
  );
  const baseProj: SquadGwEvalResult[] = [];
  for (let k = 0; k < evalGwList.length; k += 1) {
    const g = evalGwList[k]!;
    const chipInGw =
      g === gw ? gwState.activeChip : (plannedChipsByGw?.[g] ?? null);
    baseProj.push(
      evaluateSquadGwProjection(
        basePlayers,
        dataset.teamFixtures,
        g,
        chipInGw,
        gw,
        scoredCacheByGwIdx[k]
      )
    );
  }

  const preClubCounts = new Map<number, number>();
  const preDefByClub = new Map<number, number>();
  for (const s of gwState.squad) {
    preClubCounts.set(
      s.player.team.id,
      (preClubCounts.get(s.player.team.id) ?? 0) + 1
    );
    if (s.player.position.id <= 2) {
      preDefByClub.set(
        s.player.team.id,
        (preDefByClub.get(s.player.team.id) ?? 0) + 1
      );
    }
  }

  // Index recently bought players (last 1..3 GWs) for principled anti-whipsaw discipline
  const recentBuyAgeByPlayerId = new Map<number, number>();
  if (recentTransfers && recentTransfers.length > 0) {
    for (const tr of recentTransfers) {
      const age = gw - tr.event;
      if (age >= 1 && age <= 3) {
        const prev = recentBuyAgeByPlayerId.get(tr.inId);
        if (prev === undefined || age < prev) {
          recentBuyAgeByPlayerId.set(tr.inId, age);
        }
      }
    }
  }

  const ftRemaining = isChipUnlimited
    ? 99
    : getRemainingFreeTransfers(gwState);
  const benchmarks = computeLeagueAnchorBenchmarks(dataset, gw, horizonGwsCount);

  // Hoist squad-invariant lookups & memoized caches ONCE per solve (zero per-combo waste!)
  const starterIdsSet = new Set(gwState.starters.map((s) => s.player.id));
  const isAvailableSquadNode = (node: ResolvedSquadPlayer): boolean => {
    if (node.isFlaggedOut || node.gwFixtures.length === 0) return false;
    const isSevereDoubt =
      node.isDoubtful && (node.player.chanceOfPlaying ?? 75) <= 50;
    if (isSevereDoubt) return false;
    return node.gwXpts >= 2.0;
  };
  const playingStartersCount = gwState.starters.filter(isAvailableSquadNode).length;
  const playingBenchCount = gwState.bench.filter(isAvailableSquadNode).length;
  const healthyPlayingGkIds = new Set<number>();
  const anchorOutIds = new Set<number>();
  const outGreenStatusById = new Map<
    number,
    ReturnType<typeof getProtectedGreenRunStatus>
  >();
  const outRunStatsById = new Map<number, ReturnType<typeof getSlotAvgDifficulty>>();
  const outFutureStatsById = new Map<number, ReturnType<typeof getSlotAvgDifficulty>>();
  const outCurGwStatsById = new Map<number, ReturnType<typeof getSlotAvgDifficulty>>();
  type OutgoingDiagnostic = {
    outTd0: number;
    outAvgTd3: number;
    outAvgTd4: number;
    outGw0Easy: boolean;
    isColdOrStruggling: boolean;
    outBadScheduleScore: number;
    outPoorFormScore: number;
  };
  const outDiagById = new Map<number, OutgoingDiagnostic>();
  const futureSpanCount =
    deadEndWcGw !== null ? Math.max(0, Math.min(3, deadEndWcGw - (gw + 1))) : 3;

  for (const s of gwState.squad) {
    if (s.player.position.id === 1) {
      const isSevDoubt =
        s.isDoubtful && (s.player.chanceOfPlaying ?? 75) <= 50;
      if (
        !s.isFlaggedOut &&
        !isSevDoubt &&
        s.gwFixtures.length > 0 &&
        s.gwXpts >= 2.8 &&
        !isPlayerRotationVulnerable(s.player, gw)
      ) {
        healthyPlayingGkIds.add(s.player.id);
      }
    }
    if (
      isFranchiseCoreAnchor({
        node: s,
        gw,
        isFreeHit,
        horizonGwsCount,
        teamFixtures: dataset.teamFixtures,
        benchmarks,
      })
    ) {
      anchorOutIds.add(s.player.id);
    }
    outGreenStatusById.set(
      s.player.id,
      getProtectedGreenRunStatus(
        s,
        gw,
        isFreeHit,
        dataset.teamFixtures,
        dataset.clubHealthByTeamId
      )
    );
    outRunStatsById.set(
      s.player.id,
      getSlotAvgDifficulty(
        getClubGwSlotsRange(
          dataset.teamFixtures,
          s.player.team.id,
          gw,
          Math.min(4, horizonGwsCount)
        )
      )
    );
    if (futureSpanCount > 0) {
      outFutureStatsById.set(
        s.player.id,
        getSlotAvgDifficulty(
          getClubGwSlotsRange(
            dataset.teamFixtures,
            s.player.team.id,
            Math.min(FPL_FINAL_GW, gw + 1),
            futureSpanCount
          )
        )
      );
    }
    outCurGwStatsById.set(
      s.player.id,
      getSlotAvgDifficulty(
        getClubGwSlotsRange(dataset.teamFixtures, s.player.team.id, gw, 1)
      )
    );

    // Dynamic per-player outgoing diagnostic using ALL real FPL stats + calibrated schedule
    const p = s.player;
    const tp = p.tacticalProfile;
    const fxs0 = s.gwFixtures;
    const outTd0 =
      fxs0.length === 0
        ? 5.0
        : fxs0.length >= 2
          ? 1.75
          : getTrueMatchupDifficulty(p, fxs0[0]!, dataset.clubHealthByTeamId);
    const outGw0Easy =
      fxs0.length >= 2 ||
      (fxs0.length === 1 &&
        (fxs0[0]!.difficulty <= 2 || outTd0 <= 2.58));

    const runTds: number[] = [];
    for (let off = 0; off < 4 && gw + off <= FPL_FINAL_GW; off += 1) {
      const g = gw + off;
      if (off > 0 && plannedChipsByGw?.[g] === "wildcard") break;
      if (off > 0 && plannedChipsByGw?.[g] === "freehit") continue;
      const list = dataset.teamFixtures[p.team.id]?.[g] ?? [];
      if (list.length === 0) runTds.push(4.8);
      else if (list.length >= 2) runTds.push(1.75);
      else runTds.push(getTrueMatchupDifficulty(p, list[0]!, dataset.clubHealthByTeamId));
    }
    const td3Slice = runTds.slice(0, 3);
    const outAvgTd3 =
      td3Slice.length > 0
        ? td3Slice.reduce((a, b) => a + b, 0) / td3Slice.length
        : outTd0;
    const outAvgTd4 =
      runTds.length > 0
        ? runTds.reduce((a, b) => a + b, 0) / runTds.length
        : outTd0;

    const r5Starts = tp?.recent5Starts ?? 0;
    const r5Ret = (tp?.recent5Goals ?? 0) + (tp?.recent5Assists ?? 0);
    const r5Xgi = (tp?.recent5Xg ?? 0) + (tp?.recent5Xa ?? 0);
    const formVal = p.form ?? 0;

    const isColdOrStruggling =
      tp?.formState === "cold" ||
      tp?.trajectory === "cooling" ||
      (p.position.id >= 3 &&
        r5Starts >= 3 &&
        r5Ret === 0 &&
        r5Xgi < 1.45 &&
        formVal < 3.4) ||
      (p.position.id >= 3 &&
        r5Starts >= 4 &&
        r5Ret <= 1 &&
        r5Xgi < 1.05 &&
        formVal < 3.5) ||
      (p.position.id === 2 &&
        !tp?.isOopAttacker &&
        r5Starts >= 3 &&
        r5Ret === 0 &&
        formVal < 2.65 &&
        outAvgTd3 >= 2.9);

    let outBadScheduleScore = 0;
    if (!outGw0Easy && outAvgTd4 >= 3.2) {
      outBadScheduleScore += Math.min(1.25, (outAvgTd4 - 3.05) * 1.45);
    }
    if (outTd0 >= 3.5) {
      outBadScheduleScore += Math.min(0.45, (outTd0 - 3.35) * 0.7);
    }

    let outPoorFormScore = 0;
    if (isColdOrStruggling) {
      outPoorFormScore =
        r5Ret === 0 && formVal < 2.8 && r5Xgi < 1.0 ? 1.25 : 0.85;
    } else if (
      p.position.id >= 2 &&
      r5Starts >= 3 &&
      formVal < 3.1 &&
      s.gwXpts < 3.8 &&
      tp?.formState !== "surging" &&
      tp?.formState !== "overdue"
    ) {
      outPoorFormScore = 0.42;
    }

    outDiagById.set(s.player.id, {
      outTd0,
      outAvgTd3,
      outAvgTd4,
      outGw0Easy,
      isColdOrStruggling,
      outBadScheduleScore,
      outPoorFormScore,
    });
  }

  const clubHorizonSlotsCache = new Map<number, PlannerNextGwSlot[]>();
  const getClubHorizonSlots = (teamId: number): PlannerNextGwSlot[] => {
    let cached = clubHorizonSlotsCache.get(teamId);
    if (!cached) {
      cached = getClubGwSlotsRange(
        dataset.teamFixtures,
        teamId,
        gw,
        horizonGwsCount
      );
      clubHorizonSlotsCache.set(teamId, cached);
    }
    return cached;
  };

  const incomingSchedPenCache = new Map<number, number>();
  const getIncomingSchedPen = (player: PlannerPlayer): number => {
    const cached = incomingSchedPenCache.get(player.id);
    if (cached !== undefined) return cached;
    const val = computeIncomingSchedulePenalty({
      player,
      gw,
      isFreeHit,
      teamFixtures: dataset.teamFixtures,
      clubHealthByTeamId: dataset.clubHealthByTeamId,
      plannedChipsByGw,
    });
    incomingSchedPenCache.set(player.id, val);
    return val;
  };

  const windowXptsCache = new Map<number, number>();
  const getCachedWindowXpts = (player: PlannerPlayer): number => {
    const cached = windowXptsCache.get(player.id);
    if (cached !== undefined) return cached;
    const val = sumWindowXpts(player, evalGwList);
    windowXptsCache.set(player.id, val);
    return val;
  };

  return {
    gw,
    isFreeHit,
    isChipUnlimited,
    isFreeSetupGw,
    horizonGwsCount,
    evalGwsCount,
    evalGwList,
    plannedChipsByGw,
    deadEndWcGw,
    skipFhGws,
    prepBbGw,
    plannedChipContext,
    basePlayers,
    baseProj,
    scoredCacheByGwIdx,
    preClubCounts,
    preDefByClub,
    starterIdsSet,
    playingStartersCount,
    playingBenchCount,
    healthyPlayingGkIds,
    anchorOutIds,
    outGreenStatusById,
    outRunStatsById,
    outFutureStatsById,
    outCurGwStatsById,
    outDiagById,
    futureSpanCount,
    getClubHorizonSlots,
    getIncomingSchedPen,
    getCachedWindowXpts,
    recentBuyAgeByPlayerId,
    ftRemaining,
    benchmarks,
    style,
  };
}

function buildEvaluatedBundleLegs({
  orderedPairs,
  gw,
  postGwCaptainId,
  ctx,
  dataset,
}: {
  orderedPairs: ReadonlyArray<RawMovePair>;
  gw: number;
  postGwCaptainId: number | null;
  ctx: ReturnType<typeof buildSquadEvaluatorContext>;
  dataset: PlannerDataset;
}): DoctorTransferLeg[] {
  return orderedPairs.map((pair) => {
    const outHorizonSlots = ctx.getClubHorizonSlots(pair.outNode.player.team.id);
    const inHorizonSlots = ctx.getClubHorizonSlots(pair.inPlayer.team.id);
    const reasonKind = classifyLegReason({
      pair,
      allPairs: orderedPairs,
      gw,
      postGwCaptainId,
      preClubCounts: ctx.preClubCounts,
      outHorizonSlots,
      inHorizonSlots,
      clubHealthByTeamId: dataset.clubHealthByTeamId,
      dataset,
    });
    const inOdds = extractPlayerGwOddsMetrics(pair.inPlayer, gw, dataset);
    const outOdds = extractPlayerGwOddsMetrics(pair.outNode.player, gw, dataset);

    return {
      outPlayer: pair.outNode,
      inPlayer: pair.inPlayer,
      outSellingPrice: pair.outNode.sellingPrice,
      inCost: pair.inPlayer.nowCost,
      priceDeltaTenths: pair.inPlayer.nowCost - pair.outNode.sellingPrice,
      outGwXpts: pair.outNode.gwXpts,
      inGwXpts: getPlayerGwXpts(pair.inPlayer, gw),
      outHorizonXpts: ctx.getCachedWindowXpts(pair.outNode.player),
      inHorizonXpts: ctx.getCachedWindowXpts(pair.inPlayer),
      outHorizonSlots,
      inHorizonSlots,
      reasonKind,
      inAnytimeGoalPct: inOdds.anytimeGoalPct,
      inCleanSheetPct: inOdds.cleanSheetPct,
      inTeamXg: inOdds.teamXg,
      outCleanSheetPct: outOdds.cleanSheetPct,
      oddsBacked: inOdds.hasOdds,
    };
  });
}

function evaluateCandidateMoveSet({
  rawPairs,
  gwState,
  dataset,
  ctx,
  allowTargetOverrideId = null,
  explicitSellPlayerId = null,
  allowFranchiseAnchorSell = false,
  skipLegs = false,
}: {
  rawPairs: ReadonlyArray<RawMovePair>;
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  ctx: ReturnType<typeof buildSquadEvaluatorContext>;
  allowTargetOverrideId?: number | null;
  explicitSellPlayerId?: number | null;
  allowFranchiseAnchorSell?: boolean;
  skipLegs?: boolean;
}): EvaluatedMoveBundle | null {
  if (rawPairs.length === 0) return null;

  const orderedPairs =
    rawPairs.length === 1
      ? [rawPairs[0]!]
      : orderMovePairsForExecution(rawPairs, ctx.preClubCounts);
  let totalSell = 0;
  let totalBuy = 0;

  if (orderedPairs.length === 1) {
    const p0 = orderedPairs[0]!;
    if (
      p0.outNode.player.id === p0.inPlayer.id ||
      p0.outNode.player.position.id !== p0.inPlayer.position.id
    ) {
      return null;
    }
    totalSell = p0.outNode.sellingPrice;
    totalBuy = p0.inPlayer.nowCost;
  } else if (orderedPairs.length === 2) {
    const p0 = orderedPairs[0]!;
    const p1 = orderedPairs[1]!;
    const o0 = p0.outNode.player.id;
    const i0 = p0.inPlayer.id;
    const o1 = p1.outNode.player.id;
    const i1 = p1.inPlayer.id;
    if (
      o0 === i0 ||
      o1 === i1 ||
      o0 === o1 ||
      i0 === i1 ||
      p0.outNode.player.position.id !== p0.inPlayer.position.id ||
      p1.outNode.player.position.id !== p1.inPlayer.position.id
    ) {
      return null;
    }
    totalSell = p0.outNode.sellingPrice + p1.outNode.sellingPrice;
    totalBuy = p0.inPlayer.nowCost + p1.inPlayer.nowCost;
  } else {
    const outIds = new Set<number>();
    const inIds = new Set<number>();
    for (const pair of orderedPairs) {
      const outId = pair.outNode.player.id;
      const inId = pair.inPlayer.id;
      if (outId === inId) return null;
      if (pair.outNode.player.position.id !== pair.inPlayer.position.id) {
        return null;
      }
      if (outIds.has(outId) || inIds.has(inId)) return null;
      outIds.add(outId);
      inIds.add(inId);
      totalSell += pair.outNode.sellingPrice;
      totalBuy += pair.inPlayer.nowCost;
    }
  }

  const bankAfterTenths = gwState.bankTenths + totalSell - totalBuy;
  if (bankAfterTenths < 0) return null;

  // Build post-move 15-player squad & verify unique IDs + <= 3 per club (zero Map/Set alloc for 1..2 moves)
  const nextPlayers: PlannerPlayer[] = new Array(gwState.squad.length);
  if (orderedPairs.length === 1) {
    const out0 = orderedPairs[0]!.outNode.player;
    const in0 = orderedPairs[0]!.inPlayer;
    const inTeam = in0.team.id;
    const clubAfter =
      (ctx.preClubCounts.get(inTeam) ?? 0) -
      (out0.team.id === inTeam ? 1 : 0) +
      1;
    if (clubAfter > FPL_MAX_PER_CLUB) return null;
    for (let i = 0; i < gwState.squad.length; i += 1) {
      const pl = gwState.squad[i]!.player;
      if (pl.id === out0.id) {
        nextPlayers[i] = in0;
      } else {
        if (pl.id === in0.id) return null;
        nextPlayers[i] = pl;
      }
    }
  } else if (orderedPairs.length === 2) {
    const out0 = orderedPairs[0]!.outNode.player;
    const in0 = orderedPairs[0]!.inPlayer;
    const out1 = orderedPairs[1]!.outNode.player;
    const in1 = orderedPairs[1]!.inPlayer;
    const t0 = in0.team.id;
    const t1 = in1.team.id;
    const c0 =
      (ctx.preClubCounts.get(t0) ?? 0) -
      (out0.team.id === t0 ? 1 : 0) -
      (out1.team.id === t0 ? 1 : 0) +
      1 +
      (t1 === t0 ? 1 : 0);
    if (c0 > FPL_MAX_PER_CLUB) return null;
    if (t1 !== t0) {
      const c1 =
        (ctx.preClubCounts.get(t1) ?? 0) -
        (out0.team.id === t1 ? 1 : 0) -
        (out1.team.id === t1 ? 1 : 0) +
        1;
      if (c1 > FPL_MAX_PER_CLUB) return null;
    }
    for (let i = 0; i < gwState.squad.length; i += 1) {
      const pl = gwState.squad[i]!.player;
      if (pl.id === out0.id) {
        nextPlayers[i] = in0;
      } else if (pl.id === out1.id) {
        nextPlayers[i] = in1;
      } else {
        if (pl.id === in0.id || pl.id === in1.id) return null;
        nextPlayers[i] = pl;
      }
    }
  } else {
    const clubCheck = new Map<number, number>();
    const seenPlayerIds = new Set<number>();
    const replacementByOutId = new Map(
      orderedPairs.map((p) => [p.outNode.player.id, p.inPlayer])
    );
    for (let i = 0; i < gwState.squad.length; i += 1) {
      const member = gwState.squad[i]!;
      const chosen = replacementByOutId.get(member.player.id) ?? member.player;
      if (seenPlayerIds.has(chosen.id)) return null;
      seenPlayerIds.add(chosen.id);
      const nextClubCount = (clubCheck.get(chosen.team.id) ?? 0) + 1;
      if (nextClubCount > FPL_MAX_PER_CLUB) return null;
      clubCheck.set(chosen.team.id, nextClubCount);
      nextPlayers[i] = chosen;
    }
  }

  let additionalMoves = 0;
  for (const pair of orderedPairs) {
    if (!pair.outNode.isTransferredInThisGw) {
      additionalMoves += 1;
    }
  }

  const extraHitCost = ctx.isChipUnlimited
    ? 0
    : Math.max(0, additionalMoves - ctx.ftRemaining) * FPL_HIT_COST;

  const isOverBudget = gwState.bankTenths < 0;

  // Fail-fast structural blocks BEFORE running the 5-GW Auto-Sub EV loop
  for (const pair of orderedPairs) {
    const { outNode, inPlayer } = pair;
    const isExplicitSell = explicitSellPlayerId === outNode.player.id;
    const isOutStarter = ctx.starterIdsSet.has(outNode.player.id);
    if (
      !isExplicitSell &&
      allowTargetOverrideId === null &&
      !allowFranchiseAnchorSell &&
      ctx.anchorOutIds.has(outNode.player.id)
    ) {
      return null;
    }
    if (
      outNode.player.position.id === 1 &&
      allowTargetOverrideId === null &&
      !isExplicitSell &&
      !ctx.isChipUnlimited &&
      ctx.prepBbGw === null &&
      !isOverBudget &&
      ctx.healthyPlayingGkIds.size >= 1 &&
      !isOutStarter
    ) {
      return null;
    }
    const isSevOutDoubt =
      outNode.isDoubtful && (outNode.player.chanceOfPlaying ?? 75) <= 50;
    if (
      !outNode.isFlaggedOut &&
      !isSevOutDoubt &&
      !ctx.isFreeHit &&
      !isExplicitSell &&
      allowTargetOverrideId === null &&
      !isOverBudget
    ) {
      const greenStatus = ctx.outGreenStatusById.get(outNode.player.id);
      if (greenStatus) {
        if (
          greenStatus.immediateTwoGwPlum &&
          extraHitCost > 0 &&
          outNode.gwXpts >= 4.0
        ) {
          return null;
        }
        const hasAnyGreen =
          greenStatus.immediateTwoGwPlum ||
          greenStatus.nextTwoGwPlum ||
          greenStatus.immediatePlumStrongRun;
        if (
          hasAnyGreen &&
          inPlayer.nowCost < outNode.sellingPrice - 3 &&
          ctx.getCachedWindowXpts(inPlayer) <
            ctx.getCachedWindowXpts(outNode.player) - 0.5
        ) {
          return null;
        }
      }
    }
  }

  const freeTransfersNextGw = ctx.isFreeSetupGw
    ? 1
    : ctx.isChipUnlimited
      ? gwState.freeTransfersAvailable
      : Math.min(
          FPL_MAX_FREE_TRANSFERS,
          Math.max(0, ctx.ftRemaining - additionalMoves) + 1
        );

  let horizonRawGain = 0;
  let weightedGain = 0;
  let postGwCaptainId: number | null = null;
  let gwRawGain = 0;

  for (let k = 0; k < ctx.evalGwList.length; k += 1) {
    const g = ctx.evalGwList[k]!;
    const chipInGw =
      g === ctx.gw ? gwState.activeChip : (ctx.plannedChipsByGw?.[g] ?? null);
    const post = evaluateSquadGwProjection(
      nextPlayers,
      dataset.teamFixtures,
      g,
      chipInGw,
      ctx.gw,
      ctx.scoredCacheByGwIdx[k]
    );
    const base = ctx.baseProj[k]!;
    const diff = post.xiXpts - base.xiXpts;

    if (k === 0) {
      gwRawGain = diff;
      postGwCaptainId = post.captainId;
    }
    if (k < ctx.horizonGwsCount) {
      horizonRawGain += diff;
    }
    const w = DOCTOR_HORIZON_WEIGHTS[k] ?? 0.6;
    weightedGain += w * (diff + (post.benchSafety - base.benchSafety));
  }

  const gwXiNetGain = round1(gwRawGain - extraHitCost);
  const horizonXiNetGain = round1(horizonRawGain - extraHitCost);

  // Strategic adjustments: Franchise anchor shield, dynamic squad sellability, fixture-timing
  // asymmetry, head-to-head guard, marginal FT cost & disciplined over-budget hit efficiency.
  let strategicAdj = -extraHitCost * (isOverBudget ? 1.35 : 1.12);

  // Principled Marginal Free-Transfer Option Cost for multi-move free plans:
  // Spending a 2nd or 3rd banked Free Transfer MUST genuinely earn more than banking that FT
  // so 2-3 FT squads prefer 1 crisp optimal upgrade over padding weak extra legs!
  if (
    !ctx.isChipUnlimited &&
    !isOverBudget &&
    allowTargetOverrideId === null &&
    explicitSellPlayerId === null &&
    ctx.gw < FPL_FINAL_GW &&
    ctx.deadEndWcGw !== ctx.gw + 1 &&
    additionalMoves >= 2
  ) {
    const freeMovesSpent = Math.min(additionalMoves, ctx.ftRemaining);
    for (let m = 2; m <= freeMovesSpent; m += 1) {
      const remBeforeThisMove = ctx.ftRemaining - (m - 1);
      const margFt = getMarginalFtOptionValue({
        ftRemaining: remBeforeThisMove,
        gw: ctx.gw,
        isChipUnlimited: false,
        deadEndNextGw: false,
      });
      if (margFt > 0) {
        strategicAdj -= margFt * 1.15;
      }
    }
  }

  // Penalize creating correlated same-club GKP/DEF stacks outside DGWs (clean-sheet wipeout risk)
  if (!ctx.isFreeHit) {
    const preDefByClub = ctx.preDefByClub;
    const postDefByClub = new Map<number, number>();
    for (const p of nextPlayers) {
      if (p.position.id <= 2) {
        postDefByClub.set(p.team.id, (postDefByClub.get(p.team.id) ?? 0) + 1);
      }
    }
    const inDefByClub = new Map<number, number>();
    for (const pair of orderedPairs) {
      if (pair.inPlayer.position.id <= 2) {
        inDefByClub.set(
          pair.inPlayer.team.id,
          (inDefByClub.get(pair.inPlayer.team.id) ?? 0) + 1
        );
      }
    }
    for (const [teamId, postDefCount] of postDefByClub.entries()) {
      const preDefCount = preDefByClub.get(teamId) ?? 0;
      const curTeamFx = dataset.teamFixtures[teamId]?.[ctx.gw] ?? [];
      if (curTeamFx.length >= 2) continue;

      if (postDefCount >= 3 && postDefCount > preDefCount) {
        strategicAdj -= 2.2;
      } else if ((inDefByClub.get(teamId) ?? 0) >= 2) {
        // Spending 2 transfers in the same GW to double up on one club's defence concentrates CS risk
        strategicAdj -= 1.95;
      } else if (postDefCount === 2 && postDefCount > preDefCount) {
        // Light correlation nudge when adding a 2nd defender/GK from a club already owned defensively
        const health = dataset.clubHealthByTeamId?.[teamId];
        const isEliteTitleDef =
          health !== undefined &&
          health.played >= 6 &&
          health.leagueRank <= 3 &&
          health.defenceLeakinessRatio <= 0.72;
        strategicAdj -= isEliteTitleDef ? 0.3 : 0.6;
      }
    }
  }

  const {
    starterIdsSet,
    playingStartersCount,
    playingBenchCount,
    healthyPlayingGkIds,
  } = ctx;

  for (const pair of orderedPairs) {
    const { outNode, inPlayer } = pair;
    const isExplicitTarget = allowTargetOverrideId === inPlayer.id;
    const isExplicitSell = explicitSellPlayerId === outNode.player.id;
    const outProfile = outNode.player.tacticalProfile;
    const inProfile = inPlayer.tacticalProfile;
    const isOutStarter = starterIdsSet.has(outNode.player.id);
    const isSevereOutDoubt =
      outNode.isDoubtful && (outNode.player.chanceOfPlaying ?? 75) <= 50;
    const isMildOutDoubt = outNode.isDoubtful && !isSevereOutDoubt;

    // Goalkeeper Transfer Discipline (universal FPL rule):
    // Never waste a regular transfer swapping a Goalkeeper (especially a backup GK!)
    // when the manager ALREADY owns a healthy, regular-starting GK — outside Wildcard,
    // Free Hit, Bench Boost (active OR planned next GW!), over-budget balancing, or a massive DGW starter upgrade.
    if (
      outNode.player.position.id === 1 &&
      allowTargetOverrideId === null &&
      !isExplicitSell &&
      !ctx.isChipUnlimited &&
      ctx.prepBbGw === null &&
      !isOverBudget &&
      healthyPlayingGkIds.size >= 1
    ) {
      const inHasNearDgw =
        (dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw]?.length ?? 0) >= 2 ||
        (ctx.gw < FPL_FINAL_GW &&
          (dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw + 1]?.length ?? 0) >= 2);
      if (!isOutStarter) {
        // Backup GK swap while starting GK is fit & playing: strictly blocked outside BB/WC/FH
        return null;
      }
      if (healthyPlayingGkIds.has(outNode.player.id)) {
        // Fit starting GK already playing: only consider a GK move for a DGW or huge >= +3.5 xP jump
        if (!inHasNearDgw && (horizonRawGain < 3.5 || gwRawGain < 1.0)) {
          return null;
        }
      }
    }

    // Franchise Core Anchor Shield (zero hardcoded names):
    // Protects healthy, nailed, mega-ownership super-premium captaincy pillars from
    // being liquidated automatically or casually sacrificed to fund other signings.
    const isOutAnchor = !isExplicitSell && ctx.anchorOutIds.has(outNode.player.id);

    if (isOutAnchor) {
      if (allowTargetOverrideId === null) {
        if (!allowFranchiseAnchorSell) {
          return null;
        }
        // Last-resort over-budget fallback still carries steep structural friction
        strategicAdj -= 10.0;
      } else {
        // Inside "Get Player X" routes, heavily prefer routes that KEEP the franchise anchor
        strategicAdj -= 8.5;
      }
    }

    // Bench-Fodder Preservation: never waste a transfer or budget upgrading a £3.9m..£4.5m
    // 14th/15th-man bench enabler (e.g. Hughes £4.2m) when 11 starters + bench cover already play
    // (automatically unlocked when Bench Boost is active OR planned next GW!).
    if (
      allowTargetOverrideId === null &&
      !ctx.isChipUnlimited &&
      ctx.prepBbGw === null &&
      !isOutStarter &&
      outNode.sellingPrice <= 45 &&
      outNode.gwXpts < 1.5 &&
      playingStartersCount >= 11 &&
      playingBenchCount >= 1
    ) {
      if (orderedPairs.length === 1) {
        if (gwRawGain < 1.4 || horizonRawGain < 4.4) {
          return null;
        }
      } else if (inPlayer.nowCost > outNode.sellingPrice) {
        // When over-budget, never take a multi-move hit to upgrade bench fodder!
        if (isOverBudget && extraHitCost >= 8) {
          return null;
        }
        // In a 2-move combo, spending extra cash on a £4.2m bench fodder defeats the funding purpose
        if (gwRawGain < 2.2) {
          return null;
        }
      }
    }

    // 1-GW Suspension Hold Guard: never take a -4 hit (and strongly prefer free bench cover)
    // when a core starter is only serving a 1-match ban and returns next GW with >= 4.2 xP.
    const isOneGwBanReturningNext =
      outNode.player.status === "s" &&
      outNode.player.returnFromGw === ctx.gw + 1 &&
      getPlayerGwXpts(outNode.player, ctx.gw + 1) >= 4.2;
    if (
      allowTargetOverrideId === null &&
      !ctx.isFreeHit &&
      !isOverBudget &&
      isOneGwBanReturningNext &&
      playingBenchCount >= 1
    ) {
      if (extraHitCost > 0) {
        return null;
      }
      strategicAdj -= 2.35;
    }

    // Universal Outgoing Asset Retention, Conditional TV Friction & Anti-Whipsaw Guard
    if (!outNode.isFlaggedOut && !isSevereOutDoubt && !ctx.isFreeHit && !isExplicitSell) {
      const retentionScale = isMildOutDoubt ? 0.55 : 1.0;
      const lockedProfit = Math.max(0, outNode.nowCost - outNode.sellingPrice);

      const outFin = Math.max(1, outNode.player.teamFinishedFixtures || 1);
      const outStartRatio = (outNode.player.starts ?? 0) / outFin;
      const outRot = outNode.player.rotationRiskByGw?.[ctx.gw];
      const outTier = outProfile?.participationTier;
      const outR5s = outProfile?.recent5Starts;
      const outAvgMins = outProfile?.avgStartMins;
      const outIsRotVuln = isPlayerRotationVulnerable(outNode.player, ctx.gw);
      const outH = ctx.getCachedWindowXpts(outNode.player);
      const inH = ctx.getCachedWindowXpts(inPlayer);
      const inGw = getPlayerGwXpts(inPlayer, ctx.gw);
      const isLegPointsUpgrade = inH >= outH + 0.5 && inGw >= outNode.gwXpts;
      const isLegDowngrade = inH < outH - 0.5;

      // Conditional Selling-Value Friction: protect locked team value on strong nailed assets,
      // but never penalize banking profits when exiting cold, rotated, or tough-run players!
      const outRunStats = ctx.outRunStatsById.get(outNode.player.id)!;
      const posTopHForTv = Math.max(
        10,
        ctx.benchmarks.posTopHorizonXpts[outNode.player.position.id] ?? 18
      );
      const isStrongHoldForTv =
        !outIsRotVuln &&
        outProfile?.formState !== "cold" &&
        outRunStats.avgFdr < 3.45 &&
        outH / posTopHForTv >= 0.7;
      const tvWeight = isStrongHoldForTv ? 0.32 : 0.14;
      strategicAdj -= lockedProfit * tvWeight * retentionScale;

      // Anti-Whipsaw Guard: avoid knee-jerk reversing a player bought in the last 1..3 GWs
      // unless injured, blanking, dropped/fringe, or clearly outclassed by a major upgrade.
      const recentBuyAge = ctx.recentBuyAgeByPlayerId.get(outNode.player.id);
      if (
        recentBuyAge !== undefined &&
        !isOverBudget &&
        outNode.gwFixtures.length > 0 &&
        outProfile?.trajectory !== "dropped_risk" &&
        outTier !== "fringe"
      ) {
        const whipsawPen =
          recentBuyAge === 1 ? 1.8 : recentBuyAge === 2 ? 1.2 : 0.7;
        strategicAdj -= whipsawPen * retentionScale;
      }

      const outDiag = ctx.outDiagById.get(outNode.player.id);
      const outIsColdOrStruggling = Boolean(outDiag?.isColdOrStruggling);
      const outAvgTd4 = outDiag?.outAvgTd4 ?? 3.0;
      const outGw0Easy = Boolean(outDiag?.outGw0Easy);

      // 1. Minutes Security vs Rotation Vulnerability (starter-aware!)
      if (
        outProfile?.trajectory === "dropped_risk" ||
        outTier === "fringe" ||
        outTier === "impact_sub"
      ) {
        const dropBonus =
          !isOutStarter &&
          !isOverBudget &&
          playingStartersCount >= 11 &&
          playingBenchCount >= 1
            ? 0.65
            : 1.75;
        strategicAdj += dropBonus;
      } else if (outIsRotVuln) {
        let rotSellBonus = outRot === "high" ? 1.55 : 1.05;
        if (typeof outR5s === "number" && outR5s <= 3) {
          rotSellBonus += 0.55;
        }
        if (typeof outAvgMins === "number" && outAvgMins < 78) {
          rotSellBonus += 0.2;
        }
        // Bench Rotation Discipline: a bench player with rotation risk is NOT an urgent fire
        // when 11 starters + bench cover already play — never let a 0-XI-gain bench swap
        // outscore real Starting XI upgrades!
        if (
          !isOverBudget &&
          !isOutStarter &&
          playingStartersCount >= 11 &&
          playingBenchCount >= 1
        ) {
          rotSellBonus *= 0.28;
        } else if (
          !isOverBudget &&
          outNode.gwFixtures.length > 0 &&
          playingStartersCount >= 11 &&
          playingBenchCount >= 1 &&
          outRunStats.avgFdr <= 2.55
        ) {
          rotSellBonus *= 0.45;
        }
        strategicAdj += rotSellBonus;
      } else if (
        !outIsColdOrStruggling &&
        outAvgTd4 < 3.3 &&
        (outTier === "ironman" || outStartRatio >= 0.88) &&
        (outR5s ?? 5) >= 4
      ) {
        // Only shield ironmen who are ACTUALLY performing & not entering a tough fixture wall!
        const ironmanShield =
          outStartRatio >= 0.92 && (outR5s ?? 5) >= 5 ? 0.85 : 0.55;
        strategicAdj -= ironmanShield * retentionScale;
      }

      // Dynamic Outgoing Bad-Schedule & Cold-Form Sell Urgency (prefer selling cold/tough-run slots first!)
      if (!isOverBudget && allowTargetOverrideId === null && outDiag) {
        if (outDiag.outBadScheduleScore > 0) {
          strategicAdj += outDiag.outBadScheduleScore;
        }
        if (outDiag.outPoorFormScore > 0) {
          strategicAdj += outDiag.outPoorFormScore;
        }
      }

      // 2. Positional Elite Tier, DEFCON Floor, OOP Threat & Hot Form Protection
      if (!outIsRotVuln) {
        const posTopH = Math.max(
          10,
          ctx.benchmarks.posTopHorizonXpts[outNode.player.position.id] ?? 18
        );
        const posShare = outH / posTopH;
        if (posShare >= 0.86 && !outIsColdOrStruggling) {
          strategicAdj -=
            Math.min(1.5, (posShare - 0.84) * 9.0) * retentionScale;
        }

        if (
          outProfile?.isDefconMonster &&
          outNode.player.position.id === 2 &&
          !outIsColdOrStruggling
        ) {
          strategicAdj -= 0.85 * retentionScale;
        } else if (
          outProfile?.isOopAttacker &&
          outNode.player.position.id === 2 &&
          !outIsColdOrStruggling
        ) {
          strategicAdj -= 0.8 * retentionScale;
        }

        const outRecent5Returns =
          (outProfile?.recent5Goals ?? 0) + (outProfile?.recent5Assists ?? 0);
        const isBlazingHotForm =
          (outR5s ?? 0) >= 3 &&
          (outNode.player.form ?? 0) >= 6.0 &&
          (outProfile?.formState === "surging" || outRecent5Returns >= 3);

        if (
          isBlazingHotForm &&
          allowTargetOverrideId === null &&
          !isOverBudget
        ) {
          // Never casually sell a fit, blazing-hot player (e.g. Manzambi 1G+4A, Barnes 5G+1A)
          if (orderedPairs.length === 1 && horizonRawGain < 4.5) {
            return null;
          }
          strategicAdj -= 2.25 * retentionScale;
        } else if (
          outProfile?.formState === "surging" ||
          (outProfile?.formState === "overdue" && !outIsColdOrStruggling)
        ) {
          strategicAdj -= 0.55 * retentionScale;
        }

        // Imminent Easy-Fixture Opportunity-Cost Guard:
        // Never casually sell a fit, nailed player right before an easy GW0 fixture —
        // especially into a HARDER GW0 matchup (even if cold: wait 1 GW!) OR sideways into
        // another easy GW0 matchup when the owned player isn't cold.
        if (
          allowTargetOverrideId === null &&
          !isOverBudget &&
          outNode.gwFixtures.length === 1 &&
          outGw0Easy
        ) {
          const outTd0 = outDiag?.outTd0 ?? 2.4;
          const inCurFx0 = dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw]?.[0];
          const inTd0 = inCurFx0
            ? getTrueMatchupDifficulty(
                inPlayer,
                inCurFx0,
                dataset.clubHealthByTeamId
              )
            : 4.5;
          if (inTd0 > outTd0 + 0.6 || inTd0 > 2.95) {
            // Selling easy GW0 into a tougher GW0 opponent: hold 1 GW even if cold!
            const coldMult = outIsColdOrStruggling ? 0.72 : 1.0;
            strategicAdj -= 2.55 * retentionScale * coldMult;
          } else {
            // Selling easy GW0 into another easy GW0 opponent: strong friction unless cold
            const coldMult = outIsColdOrStruggling ? 0.38 : 1.0;
            strategicAdj -= 1.95 * retentionScale * coldMult;
          }
        }
      }

      // Head-to-Head Same-Match Timing Guard:
      // Never sell a fit, playing HOME starter to buy their AWAY opponent in the EXACT SAME
      // match for a marginal GW0 edge — wait 1 GW or upgrade a weaker non-head-to-head slot!
      if (
        allowTargetOverrideId === null &&
        !isOverBudget &&
        outNode.gwFixtures.length === 1
      ) {
        const outFx0 = outNode.gwFixtures[0]!;
        const inFxs0 = dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw] ?? [];
        if (
          inFxs0.length === 1 &&
          outFx0.opponentId === inPlayer.team.id
        ) {
          const gwEdge = inGw - outNode.gwXpts;
          if (outFx0.isHome && !inFxs0[0]!.isHome) {
            if (!outIsRotVuln && gwEdge < 1.0) {
              return null;
            }
            strategicAdj -= gwEdge < 1.5 ? 2.85 : 1.75;
          } else if (gwEdge < 0.8) {
            strategicAdj -= 0.9;
          }
        }
      }

      // 3. Template Ownership & High-Price Re-Entry Friction
      if (
        !outIsRotVuln &&
        isOutStarter &&
        outStartRatio >= 0.8 &&
        (outNode.player.selectedByPercent ?? 0) >= 40 &&
        outNode.gwXpts >= 4.5
      ) {
        const ownPen = outNode.gwFixtures.some((f) => f.isHome) ? 1.1 : 0.75;
        strategicAdj -= ownPen * retentionScale;
      }
      if (
        !outIsRotVuln &&
        outNode.nowCost >= 100 &&
        outH >= ctx.benchmarks.leagueTopHorizonXpts * 0.78
      ) {
        strategicAdj -= 0.7 * retentionScale;
      }

      // 4. Smart Green-Run Protection (nailed non-rotation starters only;
      // NEVER hard-blocks over-budget balancing or cheaper points upgrades!)
      const greenStatus = ctx.outGreenStatusById.get(outNode.player.id)!;
      const hasAnyGreenRun =
        greenStatus.immediateTwoGwPlum ||
        greenStatus.nextTwoGwPlum ||
        greenStatus.immediatePlumStrongRun;

      // In normal positive-bank mode, never downgrade a nailed green-run starter just to free cash
      if (
        allowTargetOverrideId === null &&
        !isOverBudget &&
        hasAnyGreenRun &&
        isLegDowngrade &&
        inPlayer.nowCost < outNode.sellingPrice - 3
      ) {
        return null;
      }

      // In normal positive-bank mode, never take a -4 hit selling a nailed starter ALREADY in a 2-GW plum run
      if (
        allowTargetOverrideId === null &&
        !isOverBudget &&
        greenStatus.immediateTwoGwPlum &&
        extraHitCost > 0 &&
        outNode.gwXpts >= 4.0
      ) {
        return null;
      }

      const greenScale = isOverBudget
        ? 0.45
        : outIsColdOrStruggling
          ? 0.45
          : isLegPointsUpgrade
            ? 0.85
            : 1.0;
      if (greenStatus.immediateTwoGwPlum) {
        strategicAdj -=
          (outProfile?.isClubTalisman ? 3.8 : 3.0) *
          greenScale *
          retentionScale;
      } else if (greenStatus.immediatePlumStrongRun) {
        strategicAdj -=
          (outProfile?.isClubTalisman ? 2.6 : 2.1) *
          greenScale *
          retentionScale;
      } else if (greenStatus.nextTwoGwPlum) {
        strategicAdj -=
          (outProfile?.isClubTalisman ? 3.1 : 2.45) *
          greenScale *
          retentionScale;
      }

      // Exact FPL selling-price parity: if outPlayer is about to drop in price AND loses £0.1m resale value
      if (outProfile?.priceSignal === "falling_soon") {
        const sellAfterDrop = calculateSellingPrice(
          outNode.purchasePrice,
          Math.max(35, outNode.nowCost - 1)
        );
        if (sellAfterDrop < outNode.sellingPrice) {
          strategicAdj += 0.38;
        }
      }

      const futureSpanCount = ctx.futureSpanCount;
      const futureStats = ctx.outFutureStatsById.get(outNode.player.id);
      if (futureSpanCount > 0 && futureStats && futureStats.dgwCount > 0) {
        strategicAdj -= 2.9 * retentionScale;
      }
      const curGwStats = ctx.outCurGwStatsById.get(outNode.player.id)!;
      if (
        futureSpanCount > 0 &&
        futureStats &&
        !hasAnyGreenRun &&
        !outIsRotVuln &&
        curGwStats.avgFdr >= 3.4 &&
        futureStats.blankCount === 0 &&
        futureStats.avgFdr <= 2.75 &&
        outNode.gwXpts >= 2.3
      ) {
        strategicAdj -=
          (isOverBudget ? 0.95 : 2.1) * retentionScale;
      }
    }

    // Incoming schedule traps, discipline tightrope, price momentum & minutes security
    const nextGwBypassedByChip =
      ctx.deadEndWcGw === ctx.gw + 1 || ctx.skipFhGws.has(ctx.gw + 1);
    if (
      !isExplicitTarget &&
      !ctx.isFreeHit &&
      !nextGwBypassedByChip &&
      ctx.gw < FPL_FINAL_GW
    ) {
      const curGwFx = dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw] ?? [];
      const nextGwFx =
        dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw + 1] ?? [];
      if (nextGwFx.length === 0) {
        if (curGwFx.length >= 2) {
          // DGW -> BGW sequence: 5-GW XI simulation already counts 0 pts in GW+1;
          // apply only calibrated bench-cover friction instead of a harsh -2.8 double-penalty.
          strategicAdj -=
            playingBenchCount >= 2 ? 0.55 : playingBenchCount === 1 ? 1.15 : 2.1;
        } else {
          strategicAdj -= 2.8;
        }
      } else if (nextGwFx.length >= 2) {
        strategicAdj += 0.85;
      }

      if (inProfile?.onSuspensionTightrope) {
        strategicAdj -= 0.55;
      }
    }

    if (!isExplicitTarget) {
      strategicAdj += ctx.getIncomingSchedPen(inPlayer);
      if (inProfile?.priceSignal === "rising_soon") {
        strategicAdj += 0.32;
      } else if (inProfile?.priceSignal === "falling_soon") {
        strategicAdj -= 0.28;
      }
      if (inPlayer.position.id === 2 && !isOverBudget) {
        // Role & Threat Balance for Defenders: reward attacking fullbacks/OOP/set-piece defenders
        // entering good clean-sheet runs; stop zero-threat CBs from hijacking buys via DEFCON alone.
        const inNineties = Math.max(1, (inPlayer.minutes || 0) / 90);
        const inAtt90 =
          ((inPlayer.expectedGoals ?? 0) + (inPlayer.expectedAssists ?? 0)) /
          inNineties;
        const inSeasonReturns =
          (inPlayer.goalsScored ?? 0) + (inPlayer.assists ?? 0);
        const defTds: number[] = [];
        for (
          let off = 0;
          off < 3 && ctx.gw + off <= FPL_FINAL_GW;
          off += 1
        ) {
          const fxs = dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw + off] ?? [];
          if (fxs.length === 1) {
            defTds.push(
              getTrueMatchupDifficulty(
                inPlayer,
                fxs[0]!,
                dataset.clubHealthByTeamId
              )
            );
          } else if (fxs.length >= 2) {
            defTds.push(1.8);
          }
        }
        const avg3Def =
          defTds.length > 0
            ? defTds.reduce((a, b) => a + b, 0) / defTds.length
            : 3.1;

        if (inProfile?.isOopAttacker || inAtt90 >= 0.2) {
          strategicAdj += avg3Def <= 3.0 ? 0.42 : 0.22;
        } else if (inAtt90 < 0.14 && inSeasonReturns <= 1) {
          if (inProfile?.isDefconMonster && avg3Def <= 2.75) {
            strategicAdj += 0.15;
          } else if (avg3Def >= 3.02) {
            strategicAdj -= 0.65;
          }
        } else if (inProfile?.isDefconMonster) {
          strategicAdj += avg3Def <= 2.95 ? 0.2 : 0;
        }
      } else if (inProfile?.isOopAttacker) {
        strategicAdj += 0.25;
      }
    }

    const fin = Math.max(1, inPlayer.teamFinishedFixtures || 1);
    const startRatio = (inPlayer.starts ?? 0) / fin;
    const inTier = inProfile?.participationTier;
    if (inTier === "ironman" || startRatio >= 0.85) {
      strategicAdj += 0.42;
    } else if (
      inTier === "nailed" ||
      inProfile?.trajectory === "rising" ||
      inProfile?.trajectory === "returning_star"
    ) {
      strategicAdj += 0.28;
    } else if (inTier === "rotation") {
      strategicAdj -= 0.24;
    }

    const inFormState = inProfile?.formState;
    if (!isExplicitTarget) {
      if (inFormState === "overdue") {
        const curInFx0 = dataset.teamFixtures[inPlayer.team.id]?.[ctx.gw]?.[0];
        const oppLeak = curInFx0
          ? getOpponentLeakiness(
              curInFx0.opponentId,
              curInFx0.difficulty,
              dataset.clubHealthByTeamId
            )
          : 1;
        strategicAdj += oppLeak >= 1.1 ? 0.4 : 0.22;
      } else if (inFormState === "surging") {
        strategicAdj += 0.28;
      } else if (inFormState === "overperforming") {
        strategicAdj -= 0.16;
      } else if (inFormState === "cold") {
        strategicAdj -= 0.35;
      }
    }

    if (
      !isExplicitSell &&
      !outNode.isFlaggedOut &&
      outProfile?.formState === "cold"
    ) {
      strategicAdj += 0.25;
    }

    // Direct Cached Odds API Precision Alignment (0 extra API calls):
    // Sharpens defender Clean Sheet % evaluation, attacker Anytime Goalscorer % & Team xG,
    // and amplifies immediate GW0 market probabilities during Free Hit & Bench Boost.
    if (!isExplicitTarget) {
      const inOdds = extractPlayerGwOddsMetrics(inPlayer, ctx.gw, dataset);
      const outOdds = extractPlayerGwOddsMetrics(outNode.player, ctx.gw, dataset);
      const fhWeight = ctx.isFreeHit ? 1.85 : ctx.prepBbGw === ctx.gw ? 1.35 : 1.0;

      if (inPlayer.position.id <= 2 && inOdds.cleanSheetPct !== null) {
        const outCs = outOdds.cleanSheetPct ?? 26;
        const csDelta = (inOdds.cleanSheetPct - outCs) / 100;
        strategicAdj += Math.max(-0.55, Math.min(0.85, csDelta * 1.6 * fhWeight));
      } else if (inPlayer.position.id >= 3) {
        if (inOdds.anytimeGoalPct !== null) {
          const outAgs = outOdds.anytimeGoalPct ?? 24;
          const agsDelta = (inOdds.anytimeGoalPct - outAgs) / 100;
          strategicAdj += Math.max(-0.5, Math.min(0.9, agsDelta * 1.8 * fhWeight));
        }
        if (inOdds.teamXg !== null) {
          const outXg = outOdds.teamXg ?? 1.35;
          const xgDelta = inOdds.teamXg - outXg;
          strategicAdj += Math.max(-0.3, Math.min(0.45, xgDelta * 0.28 * fhWeight));
        }
      }
    }
  }

  const legs: DoctorTransferLeg[] = skipLegs
    ? []
    : buildEvaluatedBundleLegs({
        orderedPairs,
        gw: ctx.gw,
        postGwCaptainId,
        ctx,
        dataset,
      });

  return {
    orderedPairs,
    legs,
    movesCount: orderedPairs.length,
    additionalMoves,
    extraHitCost,
    bankAfterTenths,
    gwRawGain: round1(gwRawGain),
    gwXiNetGain,
    horizonRawGain: round1(horizonRawGain),
    horizonXiNetGain,
    horizonGwsCount: ctx.horizonGwsCount,
    freeTransfersNextGw,
    postGwCaptainId,
    strategicScore: weightedGain + strategicAdj,
  };
}

function buildDoctorCandidatePools(
  dataset: PlannerDataset,
  squadIds: ReadonlySet<number>,
  gw: number,
  isFreeHit: boolean,
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>
): {
  upgradePoolByPos: Map<number, PlannerPlayer[]>;
  enablerPoolByPos: Map<number, PlannerPlayer[]>;
} {
  const upgradePoolByPos = new Map<number, PlannerPlayer[]>();
  const enablerPoolByPos = new Map<number, PlannerPlayer[]>();

  for (const pos of [1, 2, 3, 4]) {
    const validForPos = dataset.players.filter((p) => {
      if (p.position.id !== pos || squadIds.has(p.id)) return false;
      return isEligibleIncomingTransferTarget({
        player: p,
        gw,
        isFreeHit,
        teamFixtures: dataset.teamFixtures,
        clubHealthByTeamId: dataset.clubHealthByTeamId,
        plannedChipsByGw,
      });
    });

    const upgrades = [...validForPos]
      .sort((a, b) => {
        const scoreA = isFreeHit
          ? getPlayerGwXpts(a, gw)
          : getPlayerGwXpts(a, gw) * 1.05 + getPlayerHorizonXpts(a, gw, 5);
        const scoreB = isFreeHit
          ? getPlayerGwXpts(b, gw)
          : getPlayerGwXpts(b, gw) * 1.05 + getPlayerHorizonXpts(b, gw, 5);
        return scoreB - scoreA || b.totalPoints - a.totalPoints;
      })
      .slice(0, 64);

    const maxEnablerPrice = pos === 1 ? 48 : pos === 2 ? 49 : 58;
    const enablers = validForPos
      .filter((p) => {
        if (p.nowCost > maxEnablerPrice) return false;
        const gwXp = getPlayerGwXpts(p, gw);
        const h5 = getPlayerHorizonXpts(p, gw, 5);
        return gwXp >= 2.2 || (!isFreeHit && h5 >= 14.5);
      })
      .sort((a, b) => {
        const valA =
          (getPlayerGwXpts(a, gw) + getPlayerHorizonXpts(a, gw, 5) * 0.4) /
          Math.max(3.8, a.nowCost / 10);
        const valB =
          (getPlayerGwXpts(b, gw) + getPlayerHorizonXpts(b, gw, 5) * 0.4) /
          Math.max(3.8, b.nowCost / 10);
        return valB - valA || a.nowCost - b.nowCost;
      })
      .slice(0, 24);

    upgradePoolByPos.set(pos, upgrades);
    enablerPoolByPos.set(pos, enablers);
  }

  return { upgradePoolByPos, enablerPoolByPos };
}

function computeBenchCoverTip(
  gwState: ResolvedPlannerGwState
): DoctorBenchCoverTip | null {
  if (
    !gwState.isCompleteSquad ||
    gwState.activeChip === "bboost" ||
    gwState.starters.length === 0 ||
    gwState.bench.length === 0
  ) {
    return null;
  }

  const starterSlots = gwState.starters.map((s) => ({
    id: s.player.id,
    positionId: toPosId(s.player.position.id),
  }));
  const benchSlots = gwState.bench.map((b) => ({
    id: b.player.id,
    positionId: toPosId(b.player.position.id),
  }));

  let best: DoctorBenchCoverTip | null = null;
  let bestIsUrgent = false;
  for (const st of gwState.starters) {
    const stUrgent =
      st.isFlaggedOut ||
      st.isDoubtful ||
      st.gwFixtures.length === 0 ||
      st.gwXpts < 3.1;

    for (const bn of gwState.bench) {
      if (bn.isFlaggedOut || bn.isDoubtful || bn.gwFixtures.length === 0) {
        continue;
      }
      if (bn.gwXpts < 2.2) continue;
      const gain = round1(bn.gwXpts - st.gwXpts);
      const minGain = stUrgent ? 0.8 : 1.0;
      if (gain < minGain) continue;

      const legal = checkSubstitution(
        starterSlots,
        benchSlots,
        st.player.id,
        bn.player.id
      ).allowed;
      if (!legal) continue;

      const urgentPriorityWin =
        (st.isFlaggedOut || st.gwFixtures.length === 0) && !bestIsUrgent;
      const urgentPriorityLoss =
        !(st.isFlaggedOut || st.gwFixtures.length === 0) && bestIsUrgent;
      if (urgentPriorityLoss) continue;

      if (!best || urgentPriorityWin || gain > best.gwGain) {
        best = { starterOut: st, benchIn: bn, gwGain: gain };
        bestIsUrgent = st.isFlaggedOut || st.gwFixtures.length === 0;
      }
    }
  }

  return best;
}

export function computeHoldShieldTip(
  gwState: ResolvedPlannerGwState,
  dataset: PlannerDataset,
  excludedIds: ReadonlySet<number>
): DoctorHoldShieldTip | null {
  const gw = gwState.gameweekId;
  if (gw >= FPL_FINAL_GW || gwState.activeChip === "freehit") return null;

  let bestScore = 0;
  let bestTip: DoctorHoldShieldTip | null = null;

  for (const node of gwState.squad) {
    if (excludedIds.has(node.player.id)) continue;
    if (node.isFlaggedOut || node.isDoubtful) continue;

    // Must be a notable owned/valued starter facing a GENUINELY tough single GW match now
    const isNotableAsset =
      node.nowCost >= 56 ||
      (node.player.selectedByPercent ?? 0) >= 12 ||
      node.nowCost - node.sellingPrice >= 2;
    if (!isNotableAsset) continue;

    const curFx = node.gwFixtures;
    if (curFx.length !== 1) continue;
    const td0 = getTrueMatchupDifficulty(
      node.player,
      curFx[0]!,
      dataset.clubHealthByTeamId
    );
    const curOdds = extractPlayerGwOddsMetrics(node.player, gw, dataset);
    // Odds API reality check: a defender with >= 36% bookmaker CS% or attacker with >= 40% AGS%
    // is NOT actually facing a scary match even if static FPL FDR is high!
    if (
      (node.player.position.id <= 2 &&
        curOdds.cleanSheetPct !== null &&
        curOdds.cleanSheetPct >= 36) ||
      (node.player.position.id >= 3 &&
        curOdds.anytimeGoalPct !== null &&
        curOdds.anytimeGoalPct >= 40)
    ) {
      continue;
    }
    const oddsConfirmsToughNow =
      (node.player.position.id <= 2 &&
        curOdds.cleanSheetPct !== null &&
        curOdds.cleanSheetPct <= 21) ||
      (node.player.position.id >= 3 &&
        curOdds.teamXg !== null &&
        curOdds.teamXg <= 1.05);
    const isToughNow =
      curFx[0]!.difficulty >= 4 || td0 >= 3.55 || oddsConfirmsToughNow;
    if (!isToughNow) continue;

    const futureCount = Math.min(3, FPL_FINAL_GW - gw);
    if (futureCount < 2) continue;
    const futureSlots = getClubGwSlotsRange(
      dataset.teamFixtures,
      node.player.team.id,
      gw + 1,
      futureCount
    );
    const futureStats = getSlotAvgDifficulty(futureSlots);
    if (futureStats.blankCount > 0) continue;
    // Must be followed by genuinely favourable fixtures (avg <= 2.6 or DGW) — not grey away traps
    const easyFutureCount = futureSlots.filter(
      (s) => s.fixtures.length >= 2 || (s.fixtures[0]?.difficulty ?? 4) <= 2
    ).length;
    if (futureStats.dgwCount === 0 && (futureStats.avgFdr > 2.68 || easyFutureCount < 1)) {
      continue;
    }

    const futureXpts = getPlayerHorizonXpts(node.player, gw + 1, futureCount);
    const minFutureXp = node.player.position.id >= 3 ? 12.0 : 10.2;
    if (futureXpts < minFutureXp) continue;

    const nextGwOdds = extractPlayerGwOddsMetrics(node.player, gw + 1, dataset);
    const lockedProfitTenths = Math.max(0, node.nowCost - node.sellingPrice);
    const score =
      futureXpts +
      (3.2 - futureStats.avgFdr) * 3.5 +
      futureStats.dgwCount * 4.0 +
      easyFutureCount * 1.2 +
      lockedProfitTenths * 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestTip = {
        playerNode: node,
        lockedProfitTenths,
        currentFixtures: curFx,
        futureSlots,
        futureXpts,
        nextCleanSheetPct:
          node.player.position.id <= 2 ? nextGwOdds.cleanSheetPct : null,
        nextAnytimeGoalPct:
          node.player.position.id >= 3 ? nextGwOdds.anytimeGoalPct : null,
      };
    }
  }

  return bestTip;
}

function hasRecentConsecutiveBlanks(
  player: PlannerPlayer,
  count = 2
): boolean {
  const spark = player.formSpark;
  if (!Array.isArray(spark)) return false;
  const recent = spark.filter((v): v is number => typeof v === "number");
  if (recent.length < count) return false;
  return recent.slice(-count).every((pts) => pts <= 3);
}

/**
 * Shared secondary captaincy / Vice-Captain merit scorer used identically across
 * Team Planner (`optimizeLineupForSquad`) and Ask Doctor (`get_captaincy_analysis`
 * & `get_team_audit_and_best_xi`).
 */
export function scoreSquadCaptainMerit(
  p: PlannerPlayer,
  gwId: number,
  gwXpts: number,
  gwFixtures: ReadonlyArray<{ isHome: boolean; difficulty: number }>
): number {
  const haul = getPlayerGwHaulProb(p, gwId);
  const formVal = p.form ?? 0;
  const isDgw = gwFixtures.length >= 2;
  const eliteOopDef =
    p.position.id === 2 &&
    (isDgw ||
      (Boolean(p.tacticalProfile?.isOopAttacker) &&
        haul >= 0.22 &&
        formVal >= 4.0 &&
        gwXpts >= 6.0));
  const posBonus = p.position.id >= 3 ? 0.65 : eliteOopDef ? -0.1 : -1.05;
  const formBonus = formVal >= 5.0 ? 0.2 : 0;
  const homeBonus = isDgw ? 0.35 : gwFixtures[0]?.isHome ? 0.18 : -0.15;
  const hardAwayPen =
    !isDgw && !gwFixtures[0]?.isHome && (gwFixtures[0]?.difficulty ?? 3) >= 4
      ? -0.6
      : 0;
  return (
    gwXpts * 1.45 +
    haul * 10 +
    posBonus +
    formBonus +
    homeBonus +
    hardAwayPen
  );
}

/**
 * Shared Safe / Template Captain scorer (`normal`): Mean xP + Haul Floor +
 * True Effective-Ownership (EO) Rank Shield, shared identically by
 * `computeCaptaincyAdvice` and `optimizeLineupForSquad` (Auto-Pick).
 */
function scoreNormalCaptainMetrics({
  player,
  gw,
  gwXpts,
  gwFixtures,
  clubHealthByTeamId,
  dataset,
}: {
  player: PlannerPlayer;
  gw: number;
  gwXpts: number;
  gwFixtures: ReadonlyArray<{ opponentId: number; difficulty: number; isHome: boolean }>;
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  dataset?: PlannerDataset;
}): number {
  const isDgw = gwFixtures.length >= 2;
  const haulProb = getPlayerGwHaulProb(player, gw);
  const tails = getPlayerGwTails(player, gw);
  const prob8Plus = tails ? tails[0] : Math.min(0.9, haulProb * 1.45);
  const own = player.selectedByPercent ?? 0;
  const profile = player.tacticalProfile;
  const avgMatchDiff =
    gwFixtures.length === 0
      ? 4.5
      : gwFixtures.reduce(
          (acc, fx) =>
            acc + getTrueMatchupDifficulty(player, fx, clubHealthByTeamId),
          0
        ) / gwFixtures.length;

  const eoShield =
    own >= 50
      ? 1.9 + Math.min(0.95, (own - 50) * 0.032)
      : Math.min(1.72, Math.pow(Math.max(0, own) / 48, 0.92) * 1.72);
  const roleBonus =
    player.position.id >= 3
      ? 0.38
      : player.position.id === 2
        ? profile?.isOopAttacker
          ? -0.15
          : -0.75
        : -1.8;

  const inCrisis = isClubInSevereCrisis(player.team.id, clubHealthByTeamId);
  const crisisPen = inCrisis
    ? profile?.isClubTalisman && avgMatchDiff <= 2.8
      ? -0.25
      : -1.25
    : 0;

  const matchupAdj = isDgw
    ? 1.25
    : Math.min(0.18, Math.max(-0.22, (3.08 - avgMatchDiff) * 0.12));
  const penBonus = player.penaltiesOrder === 1 ? 0.28 : 0;
  const formVal = player.form ?? 0;
  const formAdj =
    formVal >= 5.5
      ? 0.22
      : formVal < 2.8 && profile?.trajectory !== "returning_star"
        ? -0.22
        : 0;
  const droppedPen = profile?.trajectory === "dropped_risk" ? -2.2 : 0;

  // Direct Market Odds API calibration (Anytime Goalscorer % + Club Expected Goals)
  const odds = extractPlayerGwOddsMetrics(player, gw, dataset);
  const oddsBoost =
    (odds.anytimeGoalPct !== null ? (odds.anytimeGoalPct / 100) * 1.85 : 0) +
    (odds.teamXg !== null && player.position.id >= 3
      ? Math.max(-0.2, Math.min(0.55, (odds.teamXg - 1.45) * 0.32))
      : 0);

  return (
    gwXpts * 1.44 +
    haulProb * 3.4 +
    prob8Plus * 1.15 +
    eoShield +
    roleBonus +
    matchupAdj +
    penBonus +
    formAdj +
    crisisPen +
    droppedPen +
    oddsBoost
  );
}

export function computeCaptaincyAdvice(
  gwState: ResolvedPlannerGwState,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>,
  soldInPrimaryPlanIds: ReadonlySet<number> = new Set(),
  options?: { includeBench?: boolean; dataset?: PlannerDataset }
): DoctorCaptaincyAdvice {
  const gw = gwState.gameweekId;
  const dataset = options?.dataset;
  const pool =
    options?.includeBench || gwState.starters.length === 0
      ? gwState.squad
      : gwState.starters;
  const allFitPlaying = pool.filter(
    (s) =>
      !s.isFlaggedOut &&
      !s.isDoubtful &&
      s.gwFixtures.length > 0 &&
      s.gwXpts > 0
  );
  if (allFitPlaying.length === 0) {
    return { normal: null, aggressive: null };
  }

  // Never contradict Option 1's outgoing transfer on EITHER captaincy card
  const retainedFitPlaying = allFitPlaying.filter(
    (s) => !soldInPrimaryPlanIds.has(s.player.id)
  );
  const fitPlaying =
    retainedFitPlaying.length > 0 ? retainedFitPlaying : allFitPlaying;

  const captainMultiplier: 2 | 3 = gwState.activeChip === "3xc" ? 3 : 2;

  const getAvgTrueMatchDiff = (s: ResolvedSquadPlayer): number => {
    if (s.gwFixtures.length === 0) return 4.5;
    const sum = s.gwFixtures.reduce(
      (acc, fx) =>
        acc + getTrueMatchupDifficulty(s.player, fx, clubHealthByTeamId),
      0
    );
    return sum / s.gwFixtures.length;
  };

  const getMaxOpponentLeak = (s: ResolvedSquadPlayer): number => {
    if (s.gwFixtures.length === 0) return 0.85;
    return Math.max(
      ...s.gwFixtures.map((fx) =>
        getOpponentLeakiness(fx.opponentId, fx.difficulty, clubHealthByTeamId)
      )
    );
  };

  const scoreNormal = (s: ResolvedSquadPlayer): number =>
    scoreNormalCaptainMetrics({
      player: s.player,
      gw,
      gwXpts: s.gwXpts,
      gwFixtures: s.gwFixtures,
      clubHealthByTeamId,
      dataset,
    });

  const sortedNormal = [...fitPlaying].sort(
    (a, b) => scoreNormal(b) - scoreNormal(a) || b.gwXpts - a.gwXpts
  );
  const normalNode = sortedNormal[0]!;
  const normalOwn = round1(normalNode.player.selectedByPercent ?? 0);
  const normalHaulPct = Math.round(
    getPlayerGwHaulProb(normalNode.player, gw) * 100
  );
  const normalProfile = normalNode.player.tacticalProfile;
  const normalOdds = extractPlayerGwOddsMetrics(normalNode.player, gw, dataset);
  const normalReason: DoctorCaptainReasonKind =
    normalNode.gwFixtures.length >= 2
      ? "dgw_standout"
      : normalOdds.anytimeGoalPct !== null && normalOdds.anytimeGoalPct >= 44
        ? "odds_goal_machine"
        : normalOwn >= 48
          ? "template_shield"
          : normalProfile?.isOopAttacker
            ? "oop_dual_ceiling"
            : normalNode.gwFixtures.some((f) => f.isHome && f.difficulty <= 2)
              ? "home_banker"
              : normalOwn >= 28
                ? "template_shield"
                : "highest_xpts";

  const normalPick: DoctorCaptainPick = {
    mode: "normal",
    node: normalNode,
    ownershipPct: normalOwn,
    gwXpts: normalNode.gwXpts,
    haulProbPct: normalHaulPct,
    captainTotalPts: round1(normalNode.gwXpts * captainMultiplier),
    captainMultiplier,
    fixtures: normalNode.gwFixtures,
    reasonKind: normalReason,
    isCurrentCaptain: gwState.captainId === normalNode.player.id,
    anytimeGoalPct: normalOdds.anytimeGoalPct,
    teamXg: normalOdds.teamXg,
    cleanSheetPct: normalNode.player.position.id <= 2 ? normalOdds.cleanSheetPct : null,
  };

  // 2. Differential Pick (`aggressive`):
  // Scans ALL outfield roles (including OOP Winger-Defenders like `De Cuyper`, Club Talismans
  // like `Bruno`, DEFCON + Attack threats, and Away / Red-FDR attackers facing leaky defences)
  // using Haul Ceiling `P(pts >= 10)` + Mean xP + Low-Ownership Rank Leverage.
  const isCandidateEligibleForDiff = (
    s: ResolvedSquadPlayer,
    maxOwnCap: number
  ): boolean => {
    if (s.player.id === normalNode.player.id) return false;
    if (soldInPrimaryPlanIds.has(s.player.id)) return false;
    if (s.player.position.id === 1) return false;

    const own = s.player.selectedByPercent ?? 0;
    if (own >= maxOwnCap) return false;

    const profile = s.player.tacticalProfile;
    if (profile?.trajectory === "dropped_risk") return false;

    const haulProb = getPlayerGwHaulProb(s.player, gw);
    const isDgw = s.gwFixtures.length >= 2;
    const avgMatchDiff = getAvgTrueMatchDiff(s);

    // Defenders qualify only when playing in-form OOP Winger/Wing-Back, in a DGW,
    // or carrying genuine high-haul + DEFCON/xGI upside (blocks cold defenders from stealing armband)
    if (s.player.position.id === 2) {
      const formVal = s.player.form ?? 0;
      const hasDefCeiling =
        isDgw ||
        (Boolean(profile?.isOopAttacker) &&
          haulProb >= 0.18 &&
          (formVal >= 3.5 || s.gwXpts >= 6.0)) ||
        (haulProb >= 0.18 &&
          formVal >= 3.8 &&
          ((s.player.xgiPer90 ?? 0) >= 0.24 ||
            Boolean(profile?.isDefconMonster)));
      if (!hasDefCeiling) return false;
    }

    // Reject tough Away fixtures (FDR >= 4 or tough calibrated matchup) unless the player
    // genuinely carries elite xPts & haul ceiling — never let a talisman tag give a free pass
    // to a 4.4 xP / 16% haul away trap (e.g. Barnes at BRE A).
    const firstFx = s.gwFixtures[0]!;
    const isHardAwayFixture =
      !isDgw &&
      !firstFx.isHome &&
      (firstFx.difficulty >= 4 || avgMatchDiff >= 3.85);
    if (isHardAwayFixture && (s.gwXpts < 5.2 || haulProb < 0.19)) {
      return false;
    }

    // Crisis clubs: Talismans qualify against average/leaky defences; peripheral players require soft matchups
    if (isClubInSevereCrisis(s.player.team.id, clubHealthByTeamId)) {
      const talismanOk =
        Boolean(profile?.isClubTalisman) &&
        avgMatchDiff <= 3.12 &&
        s.gwXpts >= 4.6;
      const softMatchOk = avgMatchDiff <= 2.62 && s.gwXpts >= 4.8;
      if (!talismanOk && !softMatchOk) return false;
    }

    if (s.gwXpts < 4.5 || haulProb < 0.16) return false;

    const maxGap =
      normalNode.gwFixtures.length >= 2 && !isDgw ? 3.5 : 2.15;
    if (normalNode.gwXpts - s.gwXpts > maxGap) return false;

    return true;
  };

  // Tiered differential ownership waterfall:
  // 1. Prefer genuine squad differentials (`< 20%` owned) whenever a genuinely competitive
  //    high-ceiling option exists (`>= 5.0 xP`, `>= 18%` haul, within `1.6 xP` of Safe pick).
  // 2. Otherwise fall back to best honest Alternative (`isTrueDifferential = false`) — NEVER
  //    mislabeled a 20%+ owned player (like 26% Barnes) as a "Differential"!
  const tier1MinXpts = Math.max(5.0, normalNode.gwXpts - 1.6);
  let isTrueDifferentialPool = true;
  let diffEligible = fitPlaying.filter(
    (s) =>
      isCandidateEligibleForDiff(s, 20) &&
      s.gwXpts >= tier1MinXpts &&
      getPlayerGwHaulProb(s.player, gw) >= 0.18
  );
  if (diffEligible.length === 0) {
    diffEligible = fitPlaying.filter((s) => isCandidateEligibleForDiff(s, 20));
  }
  if (diffEligible.length === 0 && normalOwn >= 30) {
    isTrueDifferentialPool = false;
    const relativeCap = Math.min(52, Math.max(25, normalOwn - 15));
    diffEligible = fitPlaying.filter((s) =>
      isCandidateEligibleForDiff(s, relativeCap)
    );
  }
  if (diffEligible.length === 0) {
    isTrueDifferentialPool = false;
    diffEligible = fitPlaying.filter((s) => {
      if (s.player.id === normalNode.player.id) return false;
      if (s.player.position.id < 2) return false;
      if (s.player.tacticalProfile?.trajectory === "dropped_risk") return false;
      if (s.gwXpts < 3.8) return false;
      const own = s.player.selectedByPercent ?? 0;
      return own < 20 || own <= normalOwn - 12;
    });
  }

  let aggressivePick: DoctorCaptainPick | null = null;
  if (diffEligible.length > 0) {
    const scoreAggressive = (s: ResolvedSquadPlayer): number => {
      const own = s.player.selectedByPercent ?? 0;
      const haulProb = getPlayerGwHaulProb(s.player, gw);
      const tails = getPlayerGwTails(s.player, gw);
      const megaHaulProb = tails ? tails[1] : haulProb * 0.22;
      const profile = s.player.tacticalProfile;
      const avgMatchDiff = getAvgTrueMatchDiff(s);
      const isDgw = s.gwFixtures.length >= 2;
      const formVal = s.player.form ?? 0;
      const recentTwoBlanks = hasRecentConsecutiveBlanks(s.player, 2);
      const recentThreeBlanks = hasRecentConsecutiveBlanks(s.player, 3);
      const sOdds = extractPlayerGwOddsMetrics(s.player, gw, dataset);

      // Ground differential captaincy in xPts + calibrated 10+ haul + 15+ mega-haul + live Odds API AGS%
      const upsideCore =
        s.gwXpts * 1.5 +
        haulProb * 9.5 +
        megaHaulProb * 14.0 +
        (sOdds.anytimeGoalPct !== null ? (sOdds.anytimeGoalPct / 100) * 2.2 : 0) +
        (sOdds.teamXg !== null && s.player.position.id >= 3
          ? Math.max(-0.2, Math.min(0.55, (sOdds.teamXg - 1.45) * 0.35))
          : 0);
      const posEdge =
        s.player.position.id >= 3
          ? 0.35
          : profile?.isOopAttacker
            ? -0.25
            : -0.95;
      const leverageAnchor = normalOwn >= 65 ? 30 : normalOwn >= 50 ? 25 : 20;
      const lowOwnLeverage = Math.min(
        0.55,
        Math.max(-0.15, (leverageAnchor - own) * 0.025)
      );
      const talismanEdge = profile?.isClubTalisman ? 0.22 : 0;
      const formEdge = recentThreeBlanks
        ? -0.85
        : recentTwoBlanks
          ? -0.48
          : formVal >= 5.5
            ? 0.38
            : formVal >= 4.2
              ? 0.14
              : formVal < 3.5 && profile?.trajectory !== "returning_star"
                ? -0.35
                : 0;
      const trajectoryEdge =
        profile?.formState === "surging" && !recentTwoBlanks
          ? 0.42
          : profile?.formState === "overdue" && s.player.position.id >= 3
            ? getMaxOpponentLeak(s) >= 1.1
              ? 0.42
              : 0.24
            : profile?.formState === "cold" || profile?.trajectory === "cooling"
              ? -0.65
              : profile?.formState === "overperforming"
                ? -0.15
                : 0;
      const oppHealth0 = s.gwFixtures[0]
        ? clubHealthByTeamId?.[s.gwFixtures[0].opponentId]
        : undefined;
      const fortressPen =
        !isDgw &&
        s.player.position.id >= 3 &&
        oppHealth0?.defTrend === "fortress" &&
        (oppHealth0.no2PlusStreak ?? 0) >= 3
          ? -0.22
          : 0;
      const defconEdge = profile?.isDefconMonster ? 0.15 : 0;
      const homeEdge = isDgw
        ? 0.15
        : s.gwFixtures[0]?.isHome
          ? 0.15
          : -0.12;
      const matchupEdge =
        (isDgw
          ? 1.35
          : Math.min(0.28, Math.max(-0.28, (3.05 - avgMatchDiff) * 0.18))) +
        homeEdge;
      const setPieceEdge =
        s.player.penaltiesOrder === 1
          ? 0.22
          : s.player.cornersOrder === 1 || s.player.freekicksOrder === 1
            ? 0.1
            : 0;
      const inCrisis = isClubInSevereCrisis(
        s.player.team.id,
        clubHealthByTeamId
      );
      const crisisPen = inCrisis
        ? profile?.isClubTalisman
          ? -0.35
          : -1.15
        : 0;

      return (
        upsideCore +
        posEdge +
        lowOwnLeverage +
        talismanEdge +
        formEdge +
        trajectoryEdge +
        defconEdge +
        matchupEdge +
        fortressPen +
        setPieceEdge +
        crisisPen
      );
    };

    const sortedAgg = [...diffEligible].sort(
      (a, b) => scoreAggressive(b) - scoreAggressive(a) || b.gwXpts - a.gwXpts
    );
    const aggNode = sortedAgg[0]!;
    const aggOwn = round1(aggNode.player.selectedByPercent ?? 0);
    const aggHaulProb = getPlayerGwHaulProb(aggNode.player, gw);
    const aggHaulPct = Math.round(aggHaulProb * 100);
    const aggProfile = aggNode.player.tacticalProfile;
    const bestDiff = Math.min(...aggNode.gwFixtures.map((f) => f.difficulty));
    const maxOppLeak = getMaxOpponentLeak(aggNode);

    const aggOdds = extractPlayerGwOddsMetrics(aggNode.player, gw, dataset);

    const aggReason: DoctorCaptainReasonKind =
      aggNode.gwFixtures.length >= 2
        ? "dgw_standout"
        : aggOdds.anytimeGoalPct !== null && aggOdds.anytimeGoalPct >= 42
          ? "odds_goal_machine"
          : aggProfile?.isOopAttacker
            ? "oop_dual_ceiling"
            : maxOppLeak >= 1.16 && bestDiff >= 3
              ? "leaky_defence_exploit"
              : aggProfile?.isClubTalisman &&
                  aggNode.player.penaltiesOrder === 1
                ? "talisman_monopoly"
                : aggProfile?.trajectory === "rising" ||
                    aggProfile?.trajectory === "due_haul"
                  ? "rising_form_surge"
                  : aggProfile?.isDefconMonster &&
                      (aggNode.player.xgiPer90 ?? 0) >= 0.16
                    ? "defcon_plus_attack"
                    : aggOwn < 16 && aggHaulProb >= 0.17
                      ? "low_own_explosive"
                      : aggNode.player.penaltiesOrder === 1 ||
                          aggNode.player.cornersOrder === 1 ||
                          aggNode.player.freekicksOrder === 1
                        ? "set_piece_punt"
                        : bestDiff <= 2
                          ? "green_fixture_punt"
                          : "lowest_own_attacker";

    // Strictly honest Differential classification: ONLY `< 20%` owned players earn the Differential badge!
    const qualifiesAsTrueDiff =
      isTrueDifferentialPool &&
      aggOwn < 20 &&
      normalNode.gwXpts - aggNode.gwXpts <= 2.25;

    aggressivePick = {
      mode: "aggressive",
      node: aggNode,
      ownershipPct: aggOwn,
      gwXpts: aggNode.gwXpts,
      haulProbPct: aggHaulPct,
      captainTotalPts: round1(aggNode.gwXpts * captainMultiplier),
      captainMultiplier,
      fixtures: aggNode.gwFixtures,
      reasonKind: aggReason,
      isCurrentCaptain: gwState.captainId === aggNode.player.id,
      isTrueDifferential: qualifiesAsTrueDiff,
      anytimeGoalPct: aggOdds.anytimeGoalPct,
      teamXg: aggOdds.teamXg,
      cleanSheetPct: aggNode.player.position.id <= 2 ? aggOdds.cleanSheetPct : null,
    };
  }

  // Smart Non-Shared-Fixture Vice-Captain (100% synced with `optimizeLineupForSquad`)
  const viceLookupById = new Map(fitPlaying.map((node) => [node.player.id, node]));
  const smartVice = selectSmartViceCaptain({
    pool: fitPlaying,
    captain: normalNode,
    gw,
    getFixtures: (p) => viceLookupById.get(p.id)?.gwFixtures ?? [],
  });

  return {
    normal: normalPick,
    aggressive: aggressivePick,
    viceCaptain: smartVice.vice ?? null,
    viceSharesFixture: smartVice.sharesFixture,
  };
}

export type LeagueCaptaincyBoard = {
  featured: PlannerPlayer[];
  extraOptions: PlannerPlayer[];
  safeId: number | null;
  diffId: number | null;
};

/**
 * League-wide FPL Captaincy Engine (shared by Ask Doctor general captaincy mode).
 *
 * Ranks attacking captaincy merit (xPts + 10+ point haul ceiling + EO rank shield +
 * live recent form + home matchup quality), filters out low-ceiling defenders, and
 * enforces club diversity so top attacking options across clubs (e.g. MCI, BHA, BOU,
 * ARS, LEE) surface cleanly instead of raw xPts centre-backs or same-club duplicates.
 */
export function computeLeagueCaptaincyBoard({
  dataset,
  gwId,
}: {
  dataset: PlannerDataset;
  gwId: number;
}): LeagueCaptaincyBoard {
  const clubHealthByTeamId = dataset.clubHealthByTeamId;

  const isFitCandidate = (p: PlannerPlayer, strictDefGate: boolean): boolean => {
    if (p.position.id === 1) return false;
    if (p.status === "i" || p.status === "s" || p.status === "u") return false;
    if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 75) return false;
    const fxs = dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    if (fxs.length === 0) return false;
    const xpts = getPlayerGwXpts(p, gwId);
    if (xpts < (strictDefGate ? 3.8 : 0.1)) return false;

    const profile = p.tacticalProfile;
    if (strictDefGate) {
      if (profile?.trajectory === "dropped_risk") return false;
      if (p.rotationRiskByGw?.[gwId] === "high") return false;
      if (p.position.id === 2) {
        const isDgw = fxs.length >= 2;
        const haulProb = getPlayerGwHaulProb(p, gwId);
        const formVal = p.form ?? 0;
        // Defenders only earn league-wide captaincy cards on a DGW or elite in-form OOP explosion
        const qualifies =
          isDgw ||
          (Boolean(profile?.isOopAttacker) &&
            haulProb >= 0.22 &&
            formVal >= 4.0 &&
            xpts >= 6.0);
        if (!qualifies) return false;
      }
    }
    return true;
  };

  let pool = dataset.players.filter((p) => isFitCandidate(p, true));
  if (pool.length < 4) {
    pool = dataset.players.filter((p) => isFitCandidate(p, false));
  }
  if (pool.length === 0) {
    return { featured: [], extraOptions: [], safeId: null, diffId: null };
  }

  const getAvgDiff = (p: PlannerPlayer): number => {
    const fxs = dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    if (fxs.length === 0) return 4.5;
    const sum = fxs.reduce(
      (acc, fx) => acc + getTrueMatchupDifficulty(p, fx, clubHealthByTeamId),
      0
    );
    return sum / fxs.length;
  };

  const scoreSafe = (p: PlannerPlayer): number => {
    const fxs = dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    const isDgw = fxs.length >= 2;
    const xpts = getPlayerGwXpts(p, gwId);
    const haulProb = getPlayerGwHaulProb(p, gwId);
    const own = p.selectedByPercent ?? 0;
    const profile = p.tacticalProfile;
    const avgDiff = getAvgDiff(p);
    const formVal = p.form ?? 0;

    const eoShield =
      own >= 50
        ? 1.9 + Math.min(0.95, (own - 50) * 0.032)
        : Math.min(1.72, Math.pow(Math.max(0, own) / 48, 0.92) * 1.72);
    const roleBonus = p.position.id >= 3 ? 0.4 : -0.45;
    const matchupAdj = isDgw
      ? 1.25
      : Math.min(0.18, Math.max(-0.22, (3.08 - avgDiff) * 0.12));
    const penBonus = p.penaltiesOrder === 1 ? 0.25 : 0;
    const formAdj =
      formVal >= 5.5
        ? 0.25
        : formVal < 3.0 && profile?.trajectory !== "returning_star"
          ? -0.25
          : 0;
    const crisisPen = isClubInSevereCrisis(p.team.id, clubHealthByTeamId)
      ? profile?.isClubTalisman && avgDiff <= 2.8
        ? -0.25
        : -1.1
      : 0;

    return (
      xpts * 1.48 +
      haulProb * 4.2 +
      eoShield +
      roleBonus +
      matchupAdj +
      penBonus +
      formAdj +
      crisisPen
    );
  };

  const scoreUpside = (p: PlannerPlayer): number => {
    const fxs = dataset.teamFixtures[p.team.id]?.[gwId] ?? [];
    const isDgw = fxs.length >= 2;
    const xpts = getPlayerGwXpts(p, gwId);
    const haulProb = getPlayerGwHaulProb(p, gwId);
    const profile = p.tacticalProfile;
    const avgDiff = getAvgDiff(p);
    const formVal = p.form ?? 0;

    const roleBonus = p.position.id >= 3 ? 0.35 : -0.35;
    const recentTwoBlanks = hasRecentConsecutiveBlanks(p, 2);
    const recentThreeBlanks = hasRecentConsecutiveBlanks(p, 3);
    const homeEdge = isDgw ? 0.15 : fxs[0]?.isHome ? 0.15 : -0.12;
    const matchupAdj =
      (isDgw
        ? 1.35
        : Math.min(0.28, Math.max(-0.28, (3.05 - avgDiff) * 0.18))) + homeEdge;
    const formEdge = recentThreeBlanks
      ? -0.8
      : recentTwoBlanks
        ? -0.42
        : formVal >= 5.5
          ? 0.42
          : formVal >= 4.2
            ? 0.16
            : formVal < 3.5 && profile?.trajectory !== "returning_star"
              ? -0.35
              : 0;
    const trajEdge =
      profile?.formState === "surging" && !recentTwoBlanks
        ? 0.42
        : profile?.formState === "overdue" && p.position.id >= 3
          ? 0.28
          : profile?.formState === "cold" || profile?.trajectory === "cooling"
            ? -0.65
            : profile?.formState === "overperforming"
              ? -0.15
              : 0;
    const penBonus =
      p.penaltiesOrder === 1
        ? 0.22
        : p.cornersOrder === 1 || p.freekicksOrder === 1
          ? 0.08
          : 0;
    const talismanBonus = profile?.isClubTalisman ? 0.22 : 0;
    const crisisPen = isClubInSevereCrisis(p.team.id, clubHealthByTeamId)
      ? profile?.isClubTalisman
        ? -0.35
        : -1.1
      : 0;

    const clubAttTrend = clubHealthByTeamId?.[p.team.id]?.attTrend;
    const clubAttAdj =
      clubAttTrend === "surging" ? 0.14 : clubAttTrend === "blunt" ? -0.22 : 0;

    return (
      xpts * 1.54 +
      haulProb * 10.5 +
      roleBonus +
      matchupAdj +
      formEdge +
      trajEdge +
      penBonus +
      talismanBonus +
      clubAttAdj +
      crisisPen
    );
  };

  const sortedSafe = [...pool].sort(
    (a, b) =>
      scoreSafe(b) - scoreSafe(a) ||
      getPlayerGwXpts(b, gwId) - getPlayerGwXpts(a, gwId)
  );
  const safePick = sortedSafe[0]!;
  const safeOwn = safePick.selectedByPercent ?? 0;

  const sortedUpside = [...pool].sort(
    (a, b) =>
      scoreUpside(b) - scoreUpside(a) ||
      getPlayerGwXpts(b, gwId) - getPlayerGwXpts(a, gwId)
  );

  const featured: PlannerPlayer[] = [safePick];
  const seenIds = new Set<number>([safePick.id]);
  const featuredClubs = new Set<number>([safePick.team.id]);

  // Slot 2: Top overall attacking alternative (different club unless DGW)
  const viceCand =
    sortedUpside.find((p) => {
      if (seenIds.has(p.id)) return false;
      const isDgw = (dataset.teamFixtures[p.team.id]?.[gwId]?.length ?? 0) >= 2;
      return isDgw || !featuredClubs.has(p.team.id);
    }) ?? sortedUpside.find((p) => !seenIds.has(p.id));

  if (viceCand) {
    featured.push(viceCand);
    seenIds.add(viceCand.id);
    featuredClubs.add(viceCand.team.id);
  }

  // Slot 3: Best true attacking Differential pick (<22% first, then <30% if Safe >=58%)
  const diffCap = 22;
  const diffRelaxedCap = safeOwn >= 58 ? 30 : 25;
  const diffAnchor = 18;
  const scoreDiff = (p: PlannerPlayer): number => {
    const own = p.selectedByPercent ?? 0;
    const ownEdge = Math.min(0.55, Math.max(-0.15, (diffAnchor - own) * 0.028));
    return scoreUpside(p) + ownEdge;
  };

  const pickDiff = (cap: number, requireNewClub: boolean): PlannerPlayer | null => {
    const cands = pool.filter((p) => {
      if (seenIds.has(p.id)) return false;
      if ((p.selectedByPercent ?? 0) >= cap) return false;
      if (requireNewClub && featuredClubs.has(p.team.id)) return false;
      return true;
    });
    if (cands.length === 0) return null;
    cands.sort((a, b) => scoreDiff(b) - scoreDiff(a));
    return cands[0]!;
  };

  let diffId: number | null = null;
  if (viceCand && (viceCand.selectedByPercent ?? 0) < diffCap) {
    // If #2 overall is already a true low-owned differential, keep it as diff
    // and let slots 3 & 4 show the next two distinct-club attacking options.
    diffId = viceCand.id;
  } else {
    const diffPick =
      pickDiff(diffCap, true) ??
      pickDiff(diffRelaxedCap, true) ??
      pickDiff(diffCap, false) ??
      pickDiff(diffRelaxedCap, false);
    if (diffPick) {
      diffId = diffPick.id;
      featured.push(diffPick);
      seenIds.add(diffPick.id);
      featuredClubs.add(diffPick.team.id);
    }
  }

  // Fill up to 4 featured visual cards with distinct-club attacking upside picks
  for (const p of sortedUpside) {
    if (featured.length >= 4) break;
    if (seenIds.has(p.id)) continue;
    const isDgw = (dataset.teamFixtures[p.team.id]?.[gwId]?.length ?? 0) >= 2;
    if (!isDgw && featuredClubs.has(p.team.id)) continue;
    featured.push(p);
    seenIds.add(p.id);
    featuredClubs.add(p.team.id);
  }
  for (const p of sortedUpside) {
    if (featured.length >= 4) break;
    if (seenIds.has(p.id)) continue;
    featured.push(p);
    seenIds.add(p.id);
  }

  // Extra strong attacking options (#5..#8) for Ask Doctor LLM awareness
  // (allows up to 2 per club so e.g. both Tavernier & Evanilson vs COV H are visible)
  const extraOptions: PlannerPlayer[] = [];
  const clubCounts = new Map<number, number>();
  for (const p of featured) {
    clubCounts.set(p.team.id, (clubCounts.get(p.team.id) ?? 0) + 1);
  }
  for (const p of sortedUpside) {
    if (extraOptions.length >= 5) break;
    if (seenIds.has(p.id)) continue;
    if ((clubCounts.get(p.team.id) ?? 0) >= 2) continue;
    extraOptions.push(p);
    seenIds.add(p.id);
    clubCounts.set(p.team.id, (clubCounts.get(p.team.id) ?? 0) + 1);
  }

  return {
    featured,
    extraOptions,
    safeId: safePick.id,
    diffId: diffId ?? featured[1]?.id ?? null,
  };
}

/**
 * Full 15-Player Wildcard & Free Hit Squad Optimizer (`Doctor Solver 4.0`).
 *
 * Maximizes exact discounted Auto-Sub EV (`evaluateSquadGwProjection`) across the active
 * decision horizon (`1 GW` ceiling + lean bench for Free Hit; `5 GW` horizon + playing bench
 * depth + selling-value retention for Wildcard) via fast Coordinate-Ascent (`1-for-1` + `2-for-2`
 * budget/club rebalancing) in `<12ms`, strictly guaranteeing `2/5/5/3`, `<= 3/club`, and `bank >= 0`.
 */
function computeChipFullRebuildPlan({
  gwState,
  dataset,
  ctx,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  ctx: ReturnType<typeof buildSquadEvaluatorContext>;
}): DoctorChipRebuildPlan | null {
  if (!gwState.isCompleteSquad) return null;
  const chip: "wildcard" | "freehit" =
    gwState.activeChip === "freehit" ? "freehit" : "wildcard";
  const isFh = chip === "freehit";
  const gw = ctx.gw;

  // Wildcard builds a true long-term 8-GW structural squad (skipping any planned FH GW);
  // Free Hit maximizes pure 1-GW ceiling strictly for `gw`.
  const rebuildEvalGws: number[] = isFh
    ? [gw]
    : (() => {
        const list: number[] = [];
        for (let g = gw; g <= FPL_FINAL_GW && list.length < 8; g += 1) {
          if (g !== gw && ctx.plannedChipsByGw?.[g] === "freehit") continue;
          list.push(g);
        }
        return list.length > 0 ? list : [gw];
      })();
  const rebuildScoredCaches = rebuildEvalGws.map(
    () => new Map<number, ScoredPlayerGw>()
  );
  const WC_HORIZON_WEIGHTS = [1.0, 0.96, 0.92, 0.88, 0.84, 0.8, 0.76, 0.72];

  const ownedById = new Map(gwState.squad.map((s) => [s.player.id, s]));
  const totalBudget =
    gwState.bankTenths +
    gwState.squad.reduce((sum, s) => sum + s.sellingPrice, 0);
  if (totalBudget < 650) return null;

  // Cost of keeping an owned player equals their sellingPrice (preserving exact FPL resale value!)
  const effectiveCost = (p: PlannerPlayer): number =>
    ownedById.get(p.id)?.sellingPrice ?? p.nowCost;

  const hasBbInRebuildWindow = rebuildEvalGws.some(
    (g) => (g === gw ? gwState.activeChip : ctx.plannedChipsByGw?.[g]) === "bboost"
  );

  // Objective evaluator for a complete 15-player squad
  const scoreSquad = (
    players15: ReadonlyArray<PlannerPlayer>,
    remainingBank: number
  ): { objective: number; gwXi: number; horizonXi: number; benchCost: number } => {
    let gwXi = 0;
    let horizonXi = 0;
    let weighted = 0;
    for (let k = 0; k < rebuildEvalGws.length; k += 1) {
      const g = rebuildEvalGws[k]!;
      const chipInG =
        g === gw ? chip : (ctx.plannedChipsByGw?.[g] ?? null);
      const res = evaluateSquadGwProjection(
        players15,
        dataset.teamFixtures,
        g,
        chipInG,
        gw,
        rebuildScoredCaches[k]
      );
      if (k === 0) gwXi = res.xiXpts;
      horizonXi += res.xiXpts;
      const w = isFh ? 1.0 : (WC_HORIZON_WEIGHTS[k] ?? 0.68);
      weighted += w * (res.xiXpts + res.benchSafety * (isFh ? 0.12 : 1.05));
    }

    // Measure bench cost (4 lowest-xP non-starting slots)
    const gks = players15
      .filter((p) => p.position.id === 1)
      .sort((a, b) =>
        isFh
          ? getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
          : sumWindowXpts(b, rebuildEvalGws) - sumWindowXpts(a, rebuildEvalGws)
      );
    const outs = players15
      .filter((p) => p.position.id !== 1)
      .sort((a, b) =>
        isFh
          ? getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
          : sumWindowXpts(b, rebuildEvalGws) - sumWindowXpts(a, rebuildEvalGws)
      );
    const benchGk = gks[1] ?? null;
    const benchPlayers = [
      ...(benchGk ? [benchGk] : []),
      ...outs.slice(10),
    ];
    const benchCost = benchPlayers.reduce((sum, p) => sum + effectiveCost(p), 0);

    // Structural realism:
    // - Wildcard (8 GWs): retain locked selling value, encourage 2+ playing outfield bench enablers,
    //   and avoid wasting £10.5m+ on two expensive GKs outside Bench Boost.
    // - Free Hit (1 GW): pour maximum budget into the 11 starters + Odds API GW0 ceiling!
    let structureBonus = 0;
    if (!isFh) {
      for (const p of players15) {
        const owned = ownedById.get(p.id);
        if (owned) {
          const locked = Math.max(0, owned.nowCost - owned.sellingPrice);
          structureBonus += locked * 0.22;
        }
      }
      const playingOutBench = benchPlayers.filter(
        (p) =>
          p.position.id >= 2 &&
          sumWindowXpts(p, rebuildEvalGws) >= rebuildEvalGws.length * 2.1
      ).length;
      if (playingOutBench >= 2) structureBonus += 0.65;
      else if (playingOutBench === 0) structureBonus -= 1.4;
      if (!hasBbInRebuildWindow && benchGk && effectiveCost(benchGk) > 43) {
        structureBonus -= (effectiveCost(benchGk) - 43) * 0.22;
      }
    } else {
      // Free Hit: Odds API GW0 sharpness on Starting XI + lean bench discipline
      const fhStarters = [
        ...(gks[0] ? [gks[0]] : []),
        ...outs.slice(0, 10),
      ];
      for (const stP of fhStarters) {
        const odds = extractPlayerGwOddsMetrics(stP, gw, dataset);
        if (stP.position.id <= 2 && odds.cleanSheetPct !== null) {
          structureBonus += ((odds.cleanSheetPct - 28) / 100) * 0.9;
        } else if (stP.position.id >= 3) {
          if (odds.anytimeGoalPct !== null) {
            structureBonus += ((odds.anytimeGoalPct - 25) / 100) * 1.1;
          }
          if (odds.teamXg !== null) {
            structureBonus += Math.max(-0.15, Math.min(0.28, (odds.teamXg - 1.45) * 0.16));
          }
        }
      }
      structureBonus -= Math.max(0, benchCost - 165) * 0.08;
    }

    // Tiny bank tie-breaker so leftover cash doesn't break ties arbitrarily
    const bankTie = Math.min(0.2, Math.max(0, remainingBank) * 0.004);
    return {
      objective: weighted + structureBonus + bankTie,
      gwXi: round1(gwXi),
      horizonXi: round1(horizonXi),
      benchCost,
    };
  };

  // Identify top 8 easiest-schedule / highest-xG clubs across the active rebuild horizon
  // so NO green-run club (Chelsea, Liverpool, Arsenal, etc.) is ever blind-spotted!
  const greenClubIds = new Set<number>(
    dataset.teams
      .map((t) => {
        let fdrSum = 0;
        let fxCnt = 0;
        let gw0Xg = 0;
        for (const g of rebuildEvalGws) {
          for (const fx of dataset.teamFixtures[t.id]?.[g] ?? []) {
            fdrSum += fx.difficulty;
            fxCnt += 1;
            if (g === gw && typeof fx.teamExpectedGoals === "number") {
              gw0Xg += fx.teamExpectedGoals;
            }
          }
        }
        const avgFdr = fxCnt > 0 ? fdrSum / fxCnt : 4.5;
        return {
          id: t.id,
          score: isFh ? gw0Xg * 1.6 - avgFdr : -avgFdr + gw0Xg * 0.25,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.id)
  );

  // 1. Build clean candidate pools per position (top value/ceiling starters + green-run stars + cheapest enablers)
  const candByPos = new Map<number, PlannerPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const eligible = dataset.players.filter((p) => {
      if (p.position.id !== pos) return false;
      if (isPlayerOutInGw(p, gw)) return false;
      if (isFh && (p.status === "d" || (p.chanceOfPlaying !== null && p.chanceOfPlaying < 75))) {
        return false;
      }
      if (p.tacticalProfile?.trajectory === "dropped_risk") return false;
      return true;
    });
    const byCeiling = [...eligible]
      .filter((p) =>
        !isFh
          ? sumWindowXpts(p, rebuildEvalGws) >= rebuildEvalGws.length * 2.2
          : isEligibleIncomingTransferTarget({
              player: p,
              gw,
              isFreeHit: true,
              teamFixtures: dataset.teamFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
              plannedChipsByGw: ctx.plannedChipsByGw,
            })
      )
      .sort((a, b) => {
        const sa = isFh
          ? getPlayerGwXpts(a, gw) + getPlayerGwHaulProb(a, gw) * 2.5
          : sumWindowXpts(a, rebuildEvalGws) + getPlayerGwXpts(a, gw) * 0.35;
        const sb = isFh
          ? getPlayerGwXpts(b, gw) + getPlayerGwHaulProb(b, gw) * 2.5
          : sumWindowXpts(b, rebuildEvalGws) + getPlayerGwXpts(b, gw) * 0.35;
        return sb - sa || a.nowCost - b.nowCost;
      })
      .slice(0, 28);

    const greenClubPicks = [...eligible]
      .filter((p) => greenClubIds.has(p.team.id) && p.status === "a")
      .sort((a, b) =>
        isFh
          ? getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
          : sumWindowXpts(b, rebuildEvalGws) - sumWindowXpts(a, rebuildEvalGws)
      )
      .slice(0, 10);

    const byValue = [...eligible]
      .filter((p) => p.nowCost <= (pos === 1 ? 46 : pos === 2 ? 48 : 56))
      .sort((a, b) => {
        const va =
          (isFh ? getPlayerGwXpts(a, gw) : sumWindowXpts(a, rebuildEvalGws)) /
          Math.max(3.8, a.nowCost / 10);
        const vb =
          (isFh ? getPlayerGwXpts(b, gw) : sumWindowXpts(b, rebuildEvalGws)) /
          Math.max(3.8, b.nowCost / 10);
        return vb - va || a.nowCost - b.nowCost;
      })
      .slice(0, 8);

    const cheapest = [...eligible]
      .sort((a, b) => a.nowCost - b.nowCost || getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw))
      .slice(0, 4);

    const ownedSamePos = gwState.squad
      .filter((s) => s.player.position.id === pos && !s.isFlaggedOut)
      .map((s) => s.player);

    candByPos.set(
      pos,
      Array.from(
        new Map(
          [...byCeiling, ...greenClubPicks, ...byValue, ...cheapest, ...ownedSamePos].map(
            (p) => [p.id, p]
          )
        ).values()
      )
    );
  }

  // 2. Seed initial candidate squad via `autoCompleteSquadWithinBudget`
  // On Wildcard, pre-seed fit Franchise Core Anchors so elite value pillars start anchored;
  // on Free Hit, start from a fresh slate with zero sunk-cost bias.
  const seedMembers: PlannerSquadMember[] = [];
  let seedSpent = 0;
  if (!isFh) {
    for (const s of gwState.squad) {
      if (
        isFranchiseCoreAnchor({
          node: s,
          gw,
          isFreeHit: false,
          horizonGwsCount: ctx.horizonGwsCount,
          teamFixtures: dataset.teamFixtures,
          benchmarks: ctx.benchmarks,
        })
      ) {
        seedMembers.push({ id: s.player.id, purchasePrice: s.purchasePrice });
        seedSpent += s.sellingPrice;
      }
    }
  }
  const autoSeed = autoCompleteSquadWithinBudget({
    currentSquad: seedMembers,
    availableBankTenths: Math.max(0, totalBudget - seedSpent),
    players: dataset.players,
    baseGw: gw,
    isFreeHit: isFh,
    teamFixtures: dataset.teamFixtures,
  });

  const playerMap = new Map(dataset.players.map((p) => [p.id, p]));
  let working = autoSeed.squad
    .map((m) => playerMap.get(m.id))
    .filter((p): p is PlannerPlayer => Boolean(p));
  if (working.length !== FPL_SQUAD_SIZE) return null;

  let workingBank =
    totalBudget - working.reduce((sum, p) => sum + effectiveCost(p), 0);
  if (workingBank < 0) return null;

  const baseEval = scoreSquad(ctx.basePlayers, Math.max(0, gwState.bankTenths));
  let workingEval = scoreSquad(working, workingBank);

  // If the current squad is already better than the cold seed, optimize directly from current squad!
  if (
    gwState.bankTenths >= 0 &&
    baseEval.objective > workingEval.objective
  ) {
    working = [...ctx.basePlayers];
    workingBank = gwState.bankTenths;
    workingEval = baseEval;
  }

  // 3. Fast Coordinate-Ascent Local Search (1-for-1 + 2-for-2 rebalancing, max 3 passes)
  const rebuildClubCounts = (arr: ReadonlyArray<PlannerPlayer>) => {
    const m = new Map<number, number>();
    for (const p of arr) m.set(p.team.id, (m.get(p.team.id) ?? 0) + 1);
    return m;
  };

  for (let pass = 0; pass < 3; pass += 1) {
    let improved = false;

    // 3a. 1-for-1 same-position upgrades
    for (let idx = 0; idx < working.length; idx += 1) {
      const cur = working[idx]!;
      const curCost = effectiveCost(cur);
      const idSet = new Set(working.map((p) => p.id));
      const clubs = rebuildClubCounts(working);
      const pool = candByPos.get(cur.position.id) ?? [];

      let bestCand: PlannerPlayer | null = null;
      let bestEval = workingEval;
      let bestBank = workingBank;

      for (const cand of pool) {
        if (idSet.has(cand.id)) continue;
        const candCost = effectiveCost(cand);
        const nextBank = workingBank + curCost - candCost;
        if (nextBank < 0) continue;
        const clubAfter =
          (clubs.get(cand.team.id) ?? 0) -
          (cand.team.id === cur.team.id ? 1 : 0) +
          1;
        if (clubAfter > FPL_MAX_PER_CLUB) continue;

        const nextArr = [...working];
        nextArr[idx] = cand;
        const ev = scoreSquad(nextArr, nextBank);
        if (ev.objective > bestEval.objective + 0.08) {
          bestCand = cand;
          bestEval = ev;
          bestBank = nextBank;
        }
      }

      if (bestCand) {
        working[idx] = bestCand;
        workingBank = bestBank;
        workingEval = bestEval;
        improved = true;
      }
    }

    // 3b. 2-for-2 budget/club-slot rebalancing (upgrade star + fund via enabler)
    const workingIds = new Set(working.map((p) => p.id));
    const topDesirableStars = [4, 3, 2]
      .flatMap((pos) => (candByPos.get(pos) ?? []).slice(0, 8))
      .filter((p) => !workingIds.has(p.id))
      .sort((a, b) =>
        isFh
          ? getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
          : sumWindowXpts(b, rebuildEvalGws) - sumWindowXpts(a, rebuildEvalGws)
      )
      .slice(0, 10);

    for (const star of topDesirableStars) {
      if (working.some((p) => p.id === star.id)) continue;
      const starCost = effectiveCost(star);
      const samePosIndices = working
        .map((p, idx) => ({ p, idx }))
        .filter((x) => x.p.position.id === star.position.id)
        .sort((a, b) =>
          isFh
            ? getPlayerGwXpts(a.p, gw) - getPlayerGwXpts(b.p, gw)
            : sumWindowXpts(a.p, rebuildEvalGws) - sumWindowXpts(b.p, rebuildEvalGws)
        )
        .slice(0, 2);

      let appliedPair = false;
      for (const { p: outA, idx: idxA } of samePosIndices) {
        const deficit = starCost - (workingBank + effectiveCost(outA));
        if (deficit <= 0) continue; // already tested in 1-for-1

        // Find expendable funding slots that can release >= deficit
        const fundSlots = working
          .map((p, idx) => ({ p, idx }))
          .filter((x) => x.idx !== idxA && effectiveCost(x.p) >= 44 + deficit)
          .sort((a, b) => effectiveCost(b.p) - effectiveCost(a.p))
          .slice(0, 4);

        for (const { p: outB, idx: idxB } of fundSlots) {
          const remBudgetForB =
            workingBank + effectiveCost(outA) + effectiveCost(outB) - starCost;
          const poolB = (candByPos.get(outB.position.id) ?? []).filter(
            (cand) =>
              cand.id !== star.id &&
              !working.some((w) => w.id === cand.id) &&
              effectiveCost(cand) <= remBudgetForB
          );
          if (poolB.length === 0) continue;

          const topPartnerB = poolB[0]!;
          const nextArr = [...working];
          nextArr[idxA] = star;
          nextArr[idxB] = topPartnerB;

          const clubs = rebuildClubCounts(nextArr);
          let clubsValid = true;
          for (const cnt of clubs.values()) {
            if (cnt > FPL_MAX_PER_CLUB) {
              clubsValid = false;
              break;
            }
          }
          if (!clubsValid) continue;

          const nextBank = remBudgetForB - effectiveCost(topPartnerB);
          const ev = scoreSquad(nextArr, nextBank);
          if (ev.objective > workingEval.objective + 0.15) {
            working = nextArr;
            workingBank = nextBank;
            workingEval = ev;
            improved = true;
            appliedPair = true;
            break;
          }
        }
        if (appliedPair) break;
      }
    }

    if (!improved) break;
  }

  // 4. Compute exact minimal positional transfer diff against `gwState.squad`
  const workingIdSet = new Set(working.map((p) => p.id));
  const removed = ctx.basePlayers.filter((p) => !workingIdSet.has(p.id));
  const added = working.filter((p) => !ownedById.has(p.id));

  if (removed.length === 0 || removed.length !== added.length) return null;

  const moves: PlannerTransferMove[] = [];
  const changes: DoctorChipRebuildPlan["topChanges"] = [];
  const unusedAdded = [...added];

  // Pair removed -> added strictly by position, prioritizing outgoing capped clubs first
  const preClubs = ctx.preClubCounts;
  const sortedRemoved = [...removed].sort((a, b) => {
    const ca = (preClubs.get(a.team.id) ?? 0) >= FPL_MAX_PER_CLUB ? 1 : 0;
    const cb = (preClubs.get(b.team.id) ?? 0) >= FPL_MAX_PER_CLUB ? 1 : 0;
    return cb - ca || effectiveCost(b) - effectiveCost(a);
  });

  for (const outP of sortedRemoved) {
    const matchIdx = unusedAdded.findIndex(
      (inP) => inP.position.id === outP.position.id
    );
    if (matchIdx === -1) return null;
    const inP = unusedAdded.splice(matchIdx, 1)[0]!;
    moves.push({ outId: outP.id, inId: inP.id });
    changes.push({
      outPlayer: outP,
      inPlayer: inP,
      gwDelta: round1(getPlayerGwXpts(inP, gw) - getPlayerGwXpts(outP, gw)),
      horizonDelta: round1(
        sumWindowXpts(inP, rebuildEvalGws) - sumWindowXpts(outP, rebuildEvalGws)
      ),
    });
  }

  const gwXiNetGain = round1(workingEval.gwXi - baseEval.gwXi);
  const horizonXiNetGain = round1(workingEval.horizonXi - baseEval.horizonXi);
  const minThreshold = isFh ? 1.5 : 3.0;
  if ((isFh ? gwXiNetGain : horizonXiNetGain) < minThreshold) {
    return null;
  }

  changes.sort((a, b) =>
    isFh
      ? b.gwDelta - a.gwDelta || b.horizonDelta - a.horizonDelta
      : b.horizonDelta - a.horizonDelta || b.gwDelta - a.gwDelta
  );

  return {
    chip,
    moves,
    movesCount: moves.length,
    keptCount: FPL_SQUAD_SIZE - moves.length,
    bankAfterTenths: workingBank,
    benchCostTenths: workingEval.benchCost,
    gwXiNetGain,
    horizonXiNetGain,
    horizonGwsCount: rebuildEvalGws.length,
    topChanges: changes.slice(0, 5),
  };
}

/**
 * Principled Tiered Free Transfer Option Value (`Doctor Solver 4.0`):
 * Quantifies the marginal expected points value of banking an extra Free Transfer
 * (`1->2 FT` unlocks free 2-move combos; `5 FT` risks burning a transfer!).
 */
export function getMarginalFtOptionValue({
  ftRemaining,
  gw,
  isChipUnlimited,
  deadEndNextGw,
  hasNearSpecialGw = false,
}: {
  ftRemaining: number;
  gw: number;
  isChipUnlimited: boolean;
  deadEndNextGw: boolean;
  hasNearSpecialGw?: boolean;
}): number {
  if (isChipUnlimited || gw >= FPL_FINAL_GW || deadEndNextGw) return 0;
  // 5 FT: strictly penalize burning a free transfer at the FPL ceiling!
  if (ftRemaining >= FPL_MAX_FREE_TRANSFERS) return -1.5;
  // 4 FT: rolling hits the 5-FT ceiling next GW — only save if an imminent DGW/BGW justifies it
  if (ftRemaining === 4) return hasNearSpecialGw ? 0.15 : -0.55;
  // 3 FT: ample flexibility already banked — spend freely on real upgrades outside imminent DGW/BGW
  if (ftRemaining === 3) return hasNearSpecialGw ? 0.55 : 0.1;
  if (ftRemaining === 2) return hasNearSpecialGw ? 1.05 : 0.55;
  if (ftRemaining === 1) return hasNearSpecialGw ? 1.65 : 1.15;
  return 0;
}

/**
 * Doctor Suggest (`اقتراحات الدكتور`) — Doctor Solver 4.0 Multi-GW Transfer,
 * Auto-Sub EV, Chip Rebuild, Hit Economics & EO-Aware Captaincy Brain.
 */
export function computeDoctorSuggest({
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws,
  plannedChipsByGw,
  recentTransfers,
  userConstraints,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>;
  userConstraints?: DoctorUserConstraints;
}): DoctorSuggestReport {
  const gw = gwState.gameweekId;
  const squadIds = new Set(gwState.squad.map((s) => s.player.id));
  const userLockedIds = new Set<number>(userConstraints?.lockedPlayerIds ?? []);
  const userExcludedIds = new Set<number>(userConstraints?.excludedPlayerIds ?? []);
  const ctx = buildSquadEvaluatorContext(
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints?.style ?? "balanced"
  );

  // Popular high-upside targets not currently in the user's squad (for "How to Get Player X?" quick pills)
  // Enforces strict 1-per-club diversity + positional balance (FWD/MID/DEF) so the same 2 clubs never dominate.
  const popularTargets: PlannerPlayer[] = [];
  const targetClubCap = new Map<number, number>();
  const rankedTargets = dataset.players
    .filter((p) => {
      if (squadIds.has(p.id) || userExcludedIds.has(p.id) || p.nowCost < 48) return false;
      return isEligibleIncomingTransferTarget({
        player: p,
        gw,
        isFreeHit: ctx.isFreeHit,
        teamFixtures: dataset.teamFixtures,
        clubHealthByTeamId: dataset.clubHealthByTeamId,
        plannedChipsByGw: ctx.plannedChipsByGw,
      });
    })
    .sort((a, b) => {
      const momentumA = Math.min(1.4, Math.max(0, (a.transfersInEvent ?? 0) / 140_000));
      const momentumB = Math.min(1.4, Math.max(0, (b.transfersInEvent ?? 0) / 140_000));
      const schedA = ctx.getIncomingSchedPen(a) * 1.45;
      const schedB = ctx.getIncomingSchedPen(b) * 1.45;
      const scoreA =
        getPlayerGwXpts(a, gw) * 1.05 +
        getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount) +
        schedA +
        momentumA;
      const scoreB =
        getPlayerGwXpts(b, gw) * 1.05 +
        getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount) +
        schedB +
        momentumB;
      return scoreB - scoreA || b.totalPoints - a.totalPoints;
    });

  const usedPopularIds = new Set<number>();
  const pickPopular = (posFilter: number | null, maxPerClub: number): boolean => {
    for (const cand of rankedTargets) {
      if (usedPopularIds.has(cand.id)) continue;
      if (posFilter !== null && cand.position.id !== posFilter) continue;
      const tc = targetClubCap.get(cand.team.id) ?? 0;
      if (tc >= maxPerClub) continue;
      targetClubCap.set(cand.team.id, tc + 1);
      usedPopularIds.add(cand.id);
      popularTargets.push(cand);
      return true;
    }
    return false;
  };

  // Seed at least 1 top FWD, 1 top MID, and 1 top DEF from distinct clubs first, then fill best remaining (1/club)
  pickPopular(4, 1);
  pickPopular(3, 1);
  pickPopular(2, 1);
  while (popularTargets.length < 6 && pickPopular(null, 1)) {
    // filled with unique-club top targets
  }
  while (popularTargets.length < 6 && pickPopular(null, 2)) {
    // fallback if fewer than 6 distinct clubs available
  }
  popularTargets.sort(
    (a, b) =>
      getPlayerGwXpts(b, gw) * 1.15 +
      getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount) -
      (getPlayerGwXpts(a, gw) * 1.15 +
        getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount))
  );

  const nextGwFtIfRoll = Math.min(
    FPL_MAX_FREE_TRANSFERS,
    Math.max(1, ctx.ftRemaining + 1)
  );

  if (!gwState.isCompleteSquad) {
    return {
      horizonGameweeks: ctx.evalGwList,
      verdictKind: ctx.isChipUnlimited ? "chip_active" : "use_ft",
      ftRemaining: ctx.isChipUnlimited ? gwState.freeTransfersAvailable : ctx.ftRemaining,
      nextGwFtIfRoll,
      recommendedChipCode: null,
      recommendedChipReason: null,
      collisionStartersCount: 0,
      crisisCount: 0,
      horizonGwsCount: ctx.horizonGwsCount,
      benchCoverTip: null,
      holdShieldTip: null,
      plannedChipContext: ctx.plannedChipContext,
      rollIntoNextGwTip: null,
      chipRebuildPlan: null,
      captaincy: computeCaptaincyAdvice(
        gwState,
        dataset.clubHealthByTeamId,
        new Set(),
        { includeBench: true }
      ),
      comboPlans: [],
      singleAlternatives: [],
      popularTargets,
    };
  }

  const isOverBudget = gwState.bankTenths < 0;
  const benchCoverTip = computeBenchCoverTip(gwState);
  const { upgradePoolByPos, enablerPoolByPos } = buildDoctorCandidatePools(
    dataset,
    squadIds,
    gw,
    ctx.isFreeHit,
    ctx.plannedChipsByGw
  );
  if (userExcludedIds.size > 0) {
    for (const pos of [1, 2, 3, 4]) {
      const up = upgradePoolByPos.get(pos);
      if (up) upgradePoolByPos.set(pos, up.filter((p) => !userExcludedIds.has(p.id)));
      const en = enablerPoolByPos.get(pos);
      if (en) enablerPoolByPos.set(pos, en.filter((p) => !userExcludedIds.has(p.id)));
    }
  }

  // When over-budget, also prepare cheapest regular-playing enablers (plus last-resort
  // cheapest non-out players only when no regular starter fits) so surgical 1-move budget
  // balancers (e.g. rotation DEF £5.5m -> playing £3.9m DEF) are always discovered.
  const cheapestPlayingByPos = new Map<number, PlannerPlayer[]>();
  const cheapestFallbackByPos = new Map<number, PlannerPlayer[]>();
  if (isOverBudget) {
    for (const pos of [1, 2, 3, 4]) {
      const posAvailable = dataset.players.filter(
        (p) =>
          p.position.id === pos &&
          !squadIds.has(p.id) &&
          !isPlayerOutInGw(p, gw) &&
          !isIncomingScheduleTrap({
            player: p,
            gw,
            isFreeHit: ctx.isFreeHit,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw: ctx.plannedChipsByGw,
          })
      );
      cheapestPlayingByPos.set(
        pos,
        posAvailable
          .filter(
            (p) =>
              isRegularPlayingBudgetEnabler(p) &&
              (getPlayerHorizonXpts(p, gw, ctx.horizonGwsCount) >= 7.0 ||
                getPlayerGwXpts(p, gw) >= 2.0)
          )
          .sort(
            (a, b) =>
              a.nowCost - b.nowCost ||
              getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount) -
                getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount)
          )
          .slice(0, 14)
      );
      cheapestFallbackByPos.set(
        pos,
        dataset.players
          .filter(
            (p) =>
              p.position.id === pos &&
              !squadIds.has(p.id) &&
              !isPlayerOutInGw(p, gw)
          )
          .sort(
            (a, b) =>
              a.nowCost - b.nowCost ||
              getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
          )
          .slice(0, 6)
      );
    }
  }

  // Exclude players the manager JUST transferred in during this GW or explicitly locked from sell suggestions
  const autoSellCandidates = gwState.squad.filter(
    (s) => !s.isTransferredInThisGw && !userLockedIds.has(s.player.id)
  );

  const isNodeAnchor = (node: ResolvedSquadPlayer): boolean =>
    isFranchiseCoreAnchor({
      node,
      gw,
      isFreeHit: ctx.isFreeHit,
      horizonGwsCount: ctx.horizonGwsCount,
      teamFixtures: dataset.teamFixtures,
      benchmarks: ctx.benchmarks,
    });

  const brokenSquadPlayers = autoSellCandidates.filter(
    (s) => s.isFlaggedOut || s.gwFixtures.length === 0 || s.gwXpts < 1.2
  );
  const isNodePlayableCover = (b: ResolvedSquadPlayer): boolean =>
    !b.isFlaggedOut &&
    !(b.isDoubtful && (b.player.chanceOfPlaying ?? 75) <= 50) &&
    b.gwFixtures.length > 0 &&
    b.gwXpts >= 2.2;
  const isNodeBrokenStarter = (s: ResolvedSquadPlayer): boolean =>
    s.isFlaggedOut || s.gwFixtures.length === 0 || s.gwXpts < 1.3;

  // Legal formation-aware urgent fire count: backup GK can ONLY cover starting GK,
  // and outfield minimums (3 DEF / 2 MID / 1 FWD) require matching-position bench cover!
  const starterGk = gwState.starters.find((s) => s.player.position.id === 1);
  const benchGk = gwState.bench.find((b) => b.player.position.id === 1);
  const unplayableGkFire =
    starterGk && isNodeBrokenStarter(starterGk) && !(benchGk && isNodePlayableCover(benchGk))
      ? 1
      : 0;

  const startOutfield = gwState.starters.filter((s) => s.player.position.id >= 2);
  const benchOutfieldCover = gwState.bench.filter(
    (b) => b.player.position.id >= 2 && isNodePlayableCover(b)
  );
  const brokenOutfield = startOutfield.filter(isNodeBrokenStarter);
  const fitStartPos: Record<2 | 3 | 4, number> = { 2: 0, 3: 0, 4: 0 };
  for (const st of startOutfield) {
    if (!isNodeBrokenStarter(st)) {
      fitStartPos[st.player.position.id as 2 | 3 | 4] += 1;
    }
  }
  const coverPool = [...benchOutfieldCover];
  let legalOutfieldCovers = 0;
  // First satisfy minimum positional floors (3 DEF, 2 MID, 1 FWD)
  for (const pos of [2, 3, 4] as const) {
    let deficit = Math.max(0, FPL_STARTING_BOUNDS[pos].min - fitStartPos[pos]);
    while (deficit > 0) {
      const idx = coverPool.findIndex((b) => b.player.position.id === pos);
      if (idx === -1) break;
      coverPool.splice(idx, 1);
      legalOutfieldCovers += 1;
      deficit -= 1;
    }
  }
  // Remaining outfield bench covers can fill any remaining broken outfield starter
  const remainingBrokenOut = Math.max(0, brokenOutfield.length - legalOutfieldCovers);
  legalOutfieldCovers += Math.min(remainingBrokenOut, coverPool.length);

  const urgentFireCount =
    unplayableGkFire + Math.max(0, brokenOutfield.length - legalOutfieldCovers);

  const allowTwoMoveSearch =
    ctx.isChipUnlimited ||
    ctx.ftRemaining >= 1 ||
    urgentFireCount >= 2 ||
    isOverBudget;

  const sortPoolByProjectedValue = (list: ReadonlyArray<PlannerPlayer>): PlannerPlayer[] =>
    Array.from(new Map(list.map((p) => [p.id, p])).values()).sort((a, b) => {
      const scoreA = ctx.isFreeHit
        ? getPlayerGwXpts(a, gw)
        : getPlayerGwXpts(a, gw) * 1.05 +
          getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount);
      const scoreB = ctx.isFreeHit
        ? getPlayerGwXpts(b, gw)
        : getPlayerGwXpts(b, gw) * 1.05 +
          getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount);
      return scoreB - scoreA || b.totalPoints - a.totalPoints;
    });

  const scoreOutSellPriority = (node: ResolvedSquadPlayer): number => {
    const p = node.player;
    const tp = p.tacticalProfile;
    const isSevereDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
    const isMildDoubt = node.isDoubtful && !isSevereDoubt;
    const isRotVuln = isPlayerRotationVulnerable(p, gw);
    const hXp = getPlayerHorizonXpts(p, gw, ctx.horizonGwsCount);
    const posTopH = Math.max(
      10,
      ctx.benchmarks.posTopHorizonXpts[p.position.id] ?? 18
    );

    let prio =
      (node.isFlaggedOut ? 6.5 : isSevereDoubt ? 3.8 : isMildDoubt ? 1.0 : 0) +
      (node.gwFixtures.length === 0 ? 5.2 : 0) +
      Math.max(0, 4.8 - node.gwXpts) +
      Math.max(0, 18.5 - hXp) * 0.22;

    if (
      tp?.trajectory === "dropped_risk" ||
      tp?.participationTier === "fringe" ||
      tp?.participationTier === "impact_sub"
    ) {
      prio += 2.6;
    } else if (isRotVuln) {
      prio += p.rotationRiskByGw?.[gw] === "high" ? 2.4 : 1.7;
      if ((tp?.recent5Starts ?? 5) <= 3) prio += 0.7;
    } else {
      if (tp?.participationTier === "ironman" && hXp / posTopH >= 0.88) {
        prio -= 2.1;
      }
      if (tp?.isDefconMonster && p.position.id === 2) {
        prio -= 1.2;
      }
      if (tp?.isOopAttacker && p.position.id === 2) {
        prio -= 1.0;
      }
    }

    // Incorporate live form & upcoming schedule into 2-move/3-move outgoing priority
    const diag = ctx.outDiagById.get(p.id);
    if (diag) {
      prio += diag.outBadScheduleScore * 1.15 + diag.outPoorFormScore * 1.15;
      if (diag.outGw0Easy && !diag.isColdOrStruggling && !isRotVuln) {
        prio -= 1.35;
      }
    }

    // Only boost high-priced slots as funding levers when over-budget or currently under-projecting
    if (isOverBudget || node.gwXpts < 5.0) {
      prio += Math.max(0, (node.sellingPrice - 58) * 0.028);
    }

    if (isNodeAnchor(node)) {
      prio -= 12.0;
    }
    return prio;
  };

  const runCandidateSearch = (allowFranchiseAnchorSell: boolean) => {
    // Pre-sort candidate pools ONCE per position (4 sorts instead of ~210 redundant sorts!)
    const starsAByPos = new Map<number, PlannerPlayer[]>();
    const starsBByPos = new Map<number, PlannerPlayer[]>();
    const poolBByPos = new Map<number, PlannerPlayer[]>();
    const poolAByPos = new Map<number, PlannerPlayer[]>();
    const singlePoolByPos = new Map<number, PlannerPlayer[]>();
    for (const pos of [1, 2, 3, 4]) {
      const upg = upgradePoolByPos.get(pos) ?? [];
      const enb = enablerPoolByPos.get(pos) ?? [];
      const chp = cheapestPlayingByPos.get(pos) ?? [];
      singlePoolByPos.set(
        pos,
        isOverBudget
          ? Array.from(new Map([...upg, ...enb, ...chp].map((p) => [p.id, p])).values())
          : upg
      );
      starsAByPos.set(
        pos,
        sortPoolByProjectedValue([
          ...upg.slice(0, 26),
          ...(isOverBudget ? enb.slice(0, 8) : []),
        ])
      );
      starsBByPos.set(
        pos,
        sortPoolByProjectedValue([
          ...upg.slice(0, 20),
          ...(isOverBudget ? enb.slice(0, 8) : []),
        ])
      );
      poolBByPos.set(
        pos,
        sortPoolByProjectedValue([
          ...upg.slice(0, 26),
          ...enb.slice(0, 14),
          ...(isOverBudget ? chp.slice(0, 10) : []),
        ])
      );
      poolAByPos.set(
        pos,
        sortPoolByProjectedValue([
          ...upg.slice(0, 20),
          ...enb.slice(0, 14),
          ...(isOverBudget ? chp.slice(0, 10) : []),
        ])
      );
    }

    // 1. Evaluate all legal 1-Move upgrades (or over-budget balancers)
    const singlesRaw: EvaluatedMoveBundle[] = [];
    for (const outNode of autoSellCandidates) {
      if (!allowFranchiseAnchorSell && isNodeAnchor(outNode)) continue;
      const pos = outNode.player.position.id;
      const maxSingleCost = outNode.sellingPrice + gwState.bankTenths;
      if (maxSingleCost < 35) continue;

      const uniqueBasePool = singlePoolByPos.get(pos) ?? [];
      const hasAffordableActive = uniqueBasePool.some(
        (c) => c.nowCost <= maxSingleCost
      );
      const pool =
        isOverBudget && !hasAffordableActive
          ? [
              ...uniqueBasePool,
              ...(cheapestFallbackByPos.get(pos) ?? []),
            ]
          : uniqueBasePool;

      for (const cand of pool) {
        if (cand.nowCost > maxSingleCost) continue;
        const res = evaluateCandidateMoveSet({
          rawPairs: [{ outNode, inPlayer: cand }],
          gwState,
          dataset,
          ctx,
          allowFranchiseAnchorSell,
          skipLegs: true,
        });
        if (!res) continue;
        if (res.horizonRawGain <= 0.5 && res.gwRawGain <= 0.4 && !isOverBudget) {
          continue;
        }
        singlesRaw.push(res);
      }
    }
    singlesRaw.sort(
      (a, b) =>
        b.strategicScore - a.strategicScore ||
        b.horizonXiNetGain - a.horizonXiNetGain
    );
    const singles: EvaluatedMoveBundle[] = singlesRaw.slice(0, 32).map((b) => ({
      ...b,
      legs: buildEvaluatedBundleLegs({
        orderedPairs: b.orderedPairs,
        gw,
        postGwCaptainId: b.postGwCaptainId,
        ctx,
        dataset,
      }),
    }));

    // 2. Evaluate smart 2-Move Combos (Funding Star + Enabler, Club Unlock, or Dual Upgrade)
    const twoMoves: EvaluatedMoveBundle[] = [];
    const eligibleTwoMoveOut = allowFranchiseAnchorSell
      ? autoSellCandidates
      : autoSellCandidates.filter((s) => !isNodeAnchor(s));

    // Skip 2-move loop completely if a 2-move combo would incur a blocked -8 hit (0 FT, <2 urgent fires, positive bank)
    const twoMoveHitCost = ctx.isChipUnlimited
      ? 0
      : Math.max(0, 2 - ctx.ftRemaining) * FPL_HIT_COST;
    const canRunTwoMove =
      allowTwoMoveSearch &&
      eligibleTwoMoveOut.length >= 2 &&
      !(twoMoveHitCost >= 8 && urgentFireCount < 2 && !isOverBudget);

    if (canRunTwoMove) {
      // Rank top 12 sellable slots using rotation-aware sell priority (never evicting rotation players via raw price)
      const rankedOut = [...eligibleTwoMoveOut]
        .sort((a, b) => scoreOutSellPriority(b) - scoreOutSellPriority(a))
        .slice(0, 12);

      for (let i = 0; i < rankedOut.length; i += 1) {
        const outA = rankedOut[i]!;
        const posA = outA.player.position.id;
        const starsA = starsAByPos.get(posA) ?? [];
        const uniquePoolA = poolAByPos.get(posA) ?? [];

        for (let j = i + 1; j < rankedOut.length; j += 1) {
          const outB = rankedOut[j]!;
          const posB = outB.player.position.id;
          const combinedCap =
            gwState.bankTenths + outA.sellingPrice + outB.sellingPrice;
          if (combinedCap < 76) continue;

          const uniquePoolB = poolBByPos.get(posB) ?? [];
          const starsB = starsBByPos.get(posB) ?? [];
          const testedPairKeys = new Set<string>();

          const canPairClubs = (inTeam1: number, inTeam2: number): boolean => {
            const outT1 = outA.player.team.id;
            const outT2 = outB.player.team.id;
            const countAfter1 =
              (ctx.preClubCounts.get(inTeam1) ?? 0) -
              (outT1 === inTeam1 ? 1 : 0) -
              (outT2 === inTeam1 ? 1 : 0) +
              1 +
              (inTeam2 === inTeam1 ? 1 : 0);
            if (countAfter1 > FPL_MAX_PER_CLUB) return false;
            const countAfter2 =
              (ctx.preClubCounts.get(inTeam2) ?? 0) -
              (outT1 === inTeam2 ? 1 : 0) -
              (outT2 === inTeam2 ? 1 : 0) +
              1 +
              (inTeam1 === inTeam2 ? 1 : 0);
            return countAfter2 <= FPL_MAX_PER_CLUB;
          };

          const pushTwoMoveCandidate = (
            pair1: RawMovePair,
            pair2: RawMovePair
          ) => {
            const in1 = pair1.inPlayer.id;
            const in2 = pair2.inPlayer.id;
            const pairKey = in1 < in2 ? `${in1}:${in2}` : `${in2}:${in1}`;
            if (testedPairKeys.has(pairKey)) return;
            testedPairKeys.add(pairKey);

            const bundle = evaluateCandidateMoveSet({
              rawPairs: [pair1, pair2],
              gwState,
              dataset,
              ctx,
              allowFranchiseAnchorSell,
              skipLegs: true,
            });
            if (!bundle) return;
            if (bundle.extraHitCost >= 8 && urgentFireCount < 2 && !isOverBudget) {
              return;
            }
            if (
              bundle.extraHitCost === 4 &&
              bundle.horizonXiNetGain < 1.8 &&
              urgentFireCount < 2 &&
              !isOverBudget
            ) {
              return;
            }
            if (bundle.horizonRawGain <= 1.2 && !isOverBudget) return;
            twoMoves.push(bundle);
          };

          // Direction 1: Best target in slot A + Best fitting partner/enabler in slot B
          for (const inA of starsA) {
            if (inA.nowCost > combinedCap - 38) continue;
            const remBudget = combinedCap - inA.nowCost;
            const bestB = uniquePoolB.find(
              (candB) =>
                candB.id !== inA.id &&
                candB.nowCost <= remBudget &&
                canPairClubs(inA.team.id, candB.team.id)
            );
            if (!bestB) continue;

            pushTwoMoveCandidate(
              { outNode: outA, inPlayer: inA },
              { outNode: outB, inPlayer: bestB }
            );

            // If both incoming defenders/GKs share the exact same club, also evaluate
            // the top club-diversified partner so non-doubled defences compete fairly.
            if (
              inA.position.id <= 2 &&
              bestB.position.id <= 2 &&
              inA.team.id === bestB.team.id
            ) {
              const altDiffClubB = uniquePoolB.find(
                (candB) =>
                  candB.id !== inA.id &&
                  candB.team.id !== inA.team.id &&
                  candB.nowCost <= remBudget &&
                  canPairClubs(inA.team.id, candB.team.id)
              );
              if (altDiffClubB) {
                pushTwoMoveCandidate(
                  { outNode: outA, inPlayer: inA },
                  { outNode: outB, inPlayer: altDiffClubB }
                );
              }
            }
          }

          // Direction 2: Best target in slot B + Best fitting partner/enabler in slot A
          for (const inB of starsB) {
            if (inB.nowCost > combinedCap - 38) continue;
            const remBudget = combinedCap - inB.nowCost;
            const bestA = uniquePoolA.find(
              (candA) =>
                candA.id !== inB.id &&
                candA.nowCost <= remBudget &&
                canPairClubs(candA.team.id, inB.team.id)
            );
            if (!bestA) continue;

            pushTwoMoveCandidate(
              { outNode: outA, inPlayer: bestA },
              { outNode: outB, inPlayer: inB }
            );

            if (
              inB.position.id <= 2 &&
              bestA.position.id <= 2 &&
              inB.team.id === bestA.team.id
            ) {
              const altDiffClubA = uniquePoolA.find(
                (candA) =>
                  candA.id !== inB.id &&
                  candA.team.id !== inB.team.id &&
                  candA.nowCost <= remBudget &&
                  canPairClubs(candA.team.id, inB.team.id)
              );
              if (altDiffClubA) {
                pushTwoMoveCandidate(
                  { outNode: outA, inPlayer: altDiffClubA },
                  { outNode: outB, inPlayer: inB }
                );
              }
            }
          }
        }
      }
    }

    // Deduplicate 2-move bundles by unordered incoming+outgoing signature & build legs ONLY for top 16
    const seenComboKeys = new Set<string>();
    const uniqueTwo: EvaluatedMoveBundle[] = [];
    twoMoves.sort(
      (a, b) =>
        b.strategicScore - a.strategicScore ||
        b.horizonXiNetGain - a.horizonXiNetGain
    );
    for (const b of twoMoves) {
      const key = [
        ...b.orderedPairs.map((p) => `o${p.outNode.player.id}`).sort(),
        ...b.orderedPairs.map((p) => `i${p.inPlayer.id}`).sort(),
      ].join(":");
      if (seenComboKeys.has(key)) continue;
      seenComboKeys.add(key);
      uniqueTwo.push({
        ...b,
        legs: buildEvaluatedBundleLegs({
          orderedPairs: b.orderedPairs,
          gw,
          postGwCaptainId: b.postGwCaptainId,
          ctx,
          dataset,
        }),
      });
      if (uniqueTwo.length >= 16) break;
    }

    return { singleEvaluated: singles, uniqueTwoMove: uniqueTwo };
  };

  // Primary search strictly protects Franchise Anchors; ONLY fall back to selling one
  // in over-budget mode if literally ZERO non-anchor legal balancing routes exist.
  let { singleEvaluated, uniqueTwoMove } = runCandidateSearch(false);
  if (
    isOverBudget &&
    singleEvaluated.length === 0 &&
    uniqueTwoMove.length === 0
  ) {
    ({ singleEvaluated, uniqueTwoMove } = runCandidateSearch(true));
  }

  // 2B. Smart 3-Move Free Mini-Rebuild when manager holds 3..5 FT AND squad has >= 3 clear weak links
  const uniqueThreeMove: EvaluatedMoveBundle[] = [];
  if (
    !ctx.isChipUnlimited &&
    !isOverBudget &&
    ctx.ftRemaining >= 3 &&
    uniqueTwoMove.length > 0
  ) {
    const isSquadWeakLink = (node: ResolvedSquadPlayer): boolean => {
      if (isNodeAnchor(node)) return false;
      const p = node.player;
      if (p.position.id === 1 && ctx.prepBbGw === null && ctx.healthyPlayingGkIds.size >= 1) {
        return false;
      }
      const isSevDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
      if (node.isFlaggedOut || isSevDoubt || node.gwFixtures.length === 0) {
        return true;
      }
      const tp = p.tacticalProfile;
      if (
        isPlayerRotationVulnerable(p, gw) ||
        tp?.trajectory === "dropped_risk" ||
        tp?.participationTier === "fringe" ||
        tp?.participationTier === "impact_sub"
      ) {
        return true;
      }
      if (
        tp?.formState === "cold" ||
        tp?.trajectory === "cooling" ||
        ((p.form ?? 0) < 2.8 && p.position.id >= 2 && node.gwXpts < 3.6)
      ) {
        return true;
      }
      // Tough 4-GW upcoming schedule on a modest-projection slot
      let toughCount = 0;
      let tdSum = 0;
      let tdCnt = 0;
      for (let off = 0; off < 4 && gw + off <= FPL_FINAL_GW; off += 1) {
        const fxs = dataset.teamFixtures[p.team.id]?.[gw + off] ?? [];
        if (fxs.length === 1) {
          const td = getTrueMatchupDifficulty(p, fxs[0]!, dataset.clubHealthByTeamId);
          tdSum += td;
          tdCnt += 1;
          if (td >= 3.55) toughCount += 1;
        }
      }
      return tdCnt >= 3 && tdSum / tdCnt >= 3.45 && toughCount >= 2 && node.gwXpts < 4.2;
    };

    const weakLinkOuts = autoSellCandidates
      .filter(isSquadWeakLink)
      .sort((a, b) => scoreOutSellPriority(b) - scoreOutSellPriority(a));

    if (weakLinkOuts.length >= 3) {
      const threeRaw: EvaluatedMoveBundle[] = [];
      const tested3Keys = new Set<string>();
      const seedTwos = uniqueTwoMove.filter((b) => b.extraHitCost === 0).slice(0, 8);

      for (const b2 of seedTwos) {
        const usedOutIds = new Set(b2.orderedPairs.map((p) => p.outNode.player.id));
        const usedInIds = new Set(b2.orderedPairs.map((p) => p.inPlayer.id));
        const extraOuts = weakLinkOuts
          .filter((w) => !usedOutIds.has(w.player.id))
          .slice(0, 4);

        for (const outC of extraOuts) {
          const remCap = b2.bankAfterTenths + outC.sellingPrice;
          if (remCap < 38) continue;
          const poolC = (upgradePoolByPos.get(outC.player.position.id) ?? [])
            .filter(
              (cand) =>
                !usedInIds.has(cand.id) &&
                cand.id !== outC.player.id &&
                cand.nowCost <= remCap
            )
            .slice(0, 6);

          for (const inC of poolC) {
            const rawPairs3: RawMovePair[] = [
              ...b2.orderedPairs,
              { outNode: outC, inPlayer: inC },
            ];
            const sig = [
              ...rawPairs3.map((x) => `o${x.outNode.player.id}`).sort(),
              ...rawPairs3.map((x) => `i${x.inPlayer.id}`).sort(),
            ].join(":");
            if (tested3Keys.has(sig)) continue;
            tested3Keys.add(sig);

            const b3 = evaluateCandidateMoveSet({
              rawPairs: rawPairs3,
              gwState,
              dataset,
              ctx,
              allowFranchiseAnchorSell: false,
              skipLegs: true,
            });
            if (!b3 || b3.extraHitCost > 0) continue;
            // Strict marginal bar: the 3rd transfer must genuinely earn its Free Transfer!
            if (
              b3.horizonXiNetGain < b2.horizonXiNetGain + 2.6 ||
              b3.strategicScore < b2.strategicScore + 1.5
            ) {
              continue;
            }
            threeRaw.push(b3);
          }
        }
      }

      threeRaw.sort(
        (a, b) =>
          b.strategicScore - a.strategicScore ||
          b.horizonXiNetGain - a.horizonXiNetGain
      );
      const seen3 = new Set<string>();
      for (const b of threeRaw) {
        const key = [
          ...b.orderedPairs.map((p) => `o${p.outNode.player.id}`).sort(),
          ...b.orderedPairs.map((p) => `i${p.inPlayer.id}`).sort(),
        ].join(":");
        if (seen3.has(key)) continue;
        seen3.add(key);
        uniqueThreeMove.push({
          ...b,
          legs: buildEvaluatedBundleLegs({
            orderedPairs: b.orderedPairs,
            gw,
            postGwCaptainId: b.postGwCaptainId,
            ctx,
            dataset,
          }),
        });
        if (uniqueThreeMove.length >= 4) break;
      }
    }
  }

  // 3. Evaluate Plan Justification & Determine Doctor's Strategic GW Verdict First
  const bestSingleOverBudget = isOverBudget ? (singleEvaluated[0] ?? null) : null;
  const starterIdsForOverBudget = new Set(
    gwState.starters.map((s) => s.player.id)
  );
  const isPlanJustified = (bundle: EvaluatedMoveBundle): boolean => {
    if (isOverBudget) {
      if (
        bestSingleOverBudget &&
        bundle.movesCount >= 2 &&
        bundle.extraHitCost > bestSingleOverBudget.extraHitCost
      ) {
        // Never take an extra -4 hit (e.g. -8 total) when balancing budget if it wastes cash
        // upgrading bench fodder or fails to clearly justify the extra hit over a 1-move fix.
        const upgradesBenchFodder = bundle.legs.some(
          (l) =>
            !starterIdsForOverBudget.has(l.outPlayer.player.id) &&
            l.outSellingPrice <= 45 &&
            l.inCost > l.outSellingPrice
        );
        if (upgradesBenchFodder) return false;
        if (
          bundle.horizonXiNetGain < bestSingleOverBudget.horizonXiNetGain + 1.5 &&
          bundle.strategicScore < bestSingleOverBudget.strategicScore + 1.0
        ) {
          return false;
        }
      }
      return true;
    }
    if (bundle.extraHitCost === 0) {
      if (bundle.movesCount >= 3) {
        return (
          bundle.horizonXiNetGain >= 5.2 &&
          bundle.gwXiNetGain >= 0.5 &&
          bundle.strategicScore >= 1.8
        );
      }
      if (bundle.movesCount === 2) {
        return (
          bundle.horizonXiNetGain >= 2.8 &&
          bundle.gwXiNetGain >= 0 &&
          bundle.strategicScore >= 1.1
        );
      }
      return (
        bundle.horizonXiNetGain >= 1.1 &&
        bundle.gwXiNetGain >= -0.4 &&
        bundle.strategicScore >= 0.55
      );
    }
    if (bundle.extraHitCost === 4) {
      if (urgentFireCount >= 1) {
        return bundle.horizonXiNetGain >= 1.8 && bundle.gwRawGain >= 2.1;
      }
      return bundle.horizonXiNetGain >= 3.2 && bundle.gwXiNetGain >= -0.6;
    }
    return urgentFireCount >= 2 && bundle.horizonXiNetGain >= 2.2;
  };

  const validCandidates = [
    ...singleEvaluated.slice(0, 14),
    ...uniqueTwoMove.slice(0, 10),
    ...uniqueThreeMove.slice(0, 4),
  ]
    .filter(isPlanJustified)
    .sort((a, b) => {
      const hitStepsA = a.extraHitCost / FPL_HIT_COST;
      const hitStepsB = b.extraHitCost / FPL_HIT_COST;
      const hitPrefA = a.strategicScore - hitStepsA * 0.55;
      const hitPrefB = b.strategicScore - hitStepsB * 0.55;
      return hitPrefB - hitPrefA;
    });

  const crisisStarters = gwState.starters.filter(
    (s) =>
      s.isFlaggedOut ||
      (s.isDoubtful && (s.player.chanceOfPlaying ?? 75) <= 50) ||
      s.gwFixtures.length === 0 ||
      s.gwXpts < 1.5
  ).length;
  const blankStartersNow = gwState.starters.filter(
    (s) => s.gwFixtures.length === 0
  ).length;
  const nextGwSquadPlaysCount =
    gw < FPL_FINAL_GW
      ? gwState.squad.filter(
          (s) =>
            !isPlayerOutInGw(s.player, gw + 1) &&
            (dataset.teamFixtures[s.player.team.id]?.[gw + 1]?.length ?? 0) > 0
        ).length
      : 0;
  const totalCrisisCount = Math.max(crisisStarters, brokenSquadPlayers.length);
  const wcAvailable = gwState.chips.wildcard.status === "available";
  const fhAvailable = gwState.chips.freehit.status === "available";
  const bankedFtsCoverCrisis =
    !ctx.isChipUnlimited && ctx.ftRemaining >= Math.max(3, urgentFireCount);
  const isOneGwBlankWave =
    blankStartersNow >= 3 && nextGwSquadPlaysCount >= 12;

  // Smart Head-to-Head Squad Collision & 1-GW Fixture Bottleneck Detection (for Free Hit)
  const starterTeamIds = new Set(gwState.starters.map((s) => s.player.team.id));
  const clashFixtureKeys = new Set<string>();
  let collisionStartersCount = 0;
  let toughStartersGw = 0;
  let starterDiffGwSum = 0;
  let starterDiffGwCnt = 0;
  let starterDiffNext3Sum = 0;
  let starterDiffNext3Cnt = 0;

  for (const st of gwState.starters) {
    const tId = st.player.team.id;
    const fxs = st.gwFixtures;
    if (fxs.length === 0) {
      toughStartersGw += 1;
      starterDiffGwSum += 4.8;
      starterDiffGwCnt += 1;
    } else {
      let collides = false;
      for (const fx of fxs) {
        if (starterTeamIds.has(fx.opponentId) && fx.opponentId !== tId) {
          collides = true;
          const a = Math.min(tId, fx.opponentId);
          const b = Math.max(tId, fx.opponentId);
          clashFixtureKeys.add(`${a}-${b}`);
        }
      }
      if (collides) collisionStartersCount += 1;

      if (fxs.length === 1) {
        const td0 = getTrueMatchupDifficulty(
          st.player,
          fxs[0]!,
          dataset.clubHealthByTeamId
        );
        starterDiffGwSum += td0;
        starterDiffGwCnt += 1;
        if (td0 >= 3.6) toughStartersGw += 1;
      } else {
        starterDiffGwSum += 1.8;
        starterDiffGwCnt += 1;
      }
    }

    for (let off = 1; off <= 3 && gw + off <= FPL_FINAL_GW; off += 1) {
      const fxsNext = dataset.teamFixtures[tId]?.[gw + off] ?? [];
      if (fxsNext.length === 1) {
        starterDiffNext3Sum += getTrueMatchupDifficulty(
          st.player,
          fxsNext[0]!,
          dataset.clubHealthByTeamId
        );
        starterDiffNext3Cnt += 1;
      } else if (fxsNext.length >= 2) {
        starterDiffNext3Sum += 1.8;
        starterDiffNext3Cnt += 1;
      }
    }
  }

  const avgStarterDiffGw =
    starterDiffGwCnt > 0 ? starterDiffGwSum / starterDiffGwCnt : 3.0;
  const avgStarterDiffNext3 =
    starterDiffNext3Cnt > 0 ? starterDiffNext3Sum / starterDiffNext3Cnt : 3.0;

  // Smart Multi-GW Squad Decay / Tough Extended Schedule Detection (for Wildcard)
  let decayCoreCount = 0;
  if (wcAvailable && !ctx.isChipUnlimited && !isOverBudget && ctx.ftRemaining <= 2 && gw <= FPL_FINAL_GW - 2) {
    const coreNodes = [
      ...gwState.starters,
      ...gwState.bench.filter((b) => b.player.position.id >= 2).slice(0, 2),
    ];
    for (const node of coreNodes) {
      const p = node.player;
      const tp = p.tacticalProfile;
      const isSevDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
      if (
        node.isFlaggedOut ||
        isSevDoubt ||
        tp?.trajectory === "dropped_risk" ||
        tp?.participationTier === "fringe" ||
        p.rotationRiskByGw?.[gw] === "high"
      ) {
        decayCoreCount += 1;
        continue;
      }
      let td4Sum = 0;
      let td4Cnt = 0;
      let tough4 = 0;
      for (let off = 0; off < 4 && gw + off <= FPL_FINAL_GW; off += 1) {
        const fxs = dataset.teamFixtures[p.team.id]?.[gw + off] ?? [];
        if (fxs.length === 1) {
          const td = getTrueMatchupDifficulty(p, fxs[0]!, dataset.clubHealthByTeamId);
          td4Sum += td;
          td4Cnt += 1;
          if (td >= 3.5) tough4 += 1;
        } else if (fxs.length >= 2) {
          td4Sum += 1.8;
          td4Cnt += 1;
        }
      }
      const avg4 = td4Cnt > 0 ? td4Sum / td4Cnt : 3.0;
      const isColdOrWeak =
        tp?.formState === "cold" ||
        tp?.trajectory === "cooling" ||
        ((p.form ?? 0) < 3.0 && node.gwXpts < 3.7);
      const isBrutalRun = td4Cnt >= 3 && avg4 >= 3.45 && tough4 >= 2;
      if (isBrutalRun || (isColdOrWeak && avg4 >= 3.1)) {
        decayCoreCount += 1;
      }
    }
  }

  let recommendedChipCode: FplChipCode | null = null;
  let recommendedChipReason: DoctorChipCrisisReason | null = null;
  let chipCrisisDisplayCount = totalCrisisCount;

  if (!ctx.isChipUnlimited && !isOverBudget) {
    if (
      totalCrisisCount >= 4 &&
      urgentFireCount >= 3 &&
      !bankedFtsCoverCrisis &&
      (wcAvailable || fhAvailable)
    ) {
      if (isOneGwBlankWave) {
        recommendedChipCode = fhAvailable ? "freehit" : "wildcard";
        recommendedChipReason = "blank_wave";
        chipCrisisDisplayCount = Math.max(blankStartersNow, totalCrisisCount);
      } else {
        recommendedChipCode = wcAvailable ? "wildcard" : "freehit";
        recommendedChipReason = "injuries_crisis";
        chipCrisisDisplayCount = totalCrisisCount;
      }
    } else if (
      fhAvailable &&
      collisionStartersCount >= 6 &&
      clashFixtureKeys.size >= 2 &&
      avgStarterDiffGw >= 3.15
    ) {
      recommendedChipCode = "freehit";
      recommendedChipReason = "squad_collision";
      chipCrisisDisplayCount = collisionStartersCount;
    } else if (
      fhAvailable &&
      toughStartersGw >= 6 &&
      avgStarterDiffGw >= 3.55 &&
      gw < FPL_FINAL_GW &&
      avgStarterDiffNext3 <= 3.15
    ) {
      recommendedChipCode = "freehit";
      recommendedChipReason = "gw_bottleneck";
      chipCrisisDisplayCount = toughStartersGw;
    } else if (
      wcAvailable &&
      ctx.ftRemaining <= 2 &&
      gw <= FPL_FINAL_GW - 2 &&
      decayCoreCount >= 6
    ) {
      // Confirm Wildcard actually delivers a genuine structural leap before recommending it
      const wcProbeState: ResolvedPlannerGwState = {
        ...gwState,
        activeChip: "wildcard",
      };
      const wcProbe = computeChipFullRebuildPlan({
        gwState: wcProbeState,
        dataset,
        ctx,
      });
      if (wcProbe && wcProbe.movesCount >= 5 && wcProbe.horizonXiNetGain >= 16.0) {
        recommendedChipCode = "wildcard";
        recommendedChipReason = "horizon_decay";
        chipCrisisDisplayCount = decayCoreCount;
      }
    }
  }

  // Count actionable weak links across the Starting XI & active squad so the Roll bar
  // adapts dynamically to REAL squad health (strong squads roll; squads with cold/tough-run/rotated
  // slots or idle £2.0m+ bank act instead of double-rolling GW17 & GW18!).
  let actionableWeakLinks = 0;
  for (const node of autoSellCandidates) {
    if (isNodeAnchor(node)) continue;
    const p = node.player;
    if (p.position.id === 1 && ctx.prepBbGw === null && ctx.healthyPlayingGkIds.size >= 1) {
      continue;
    }
    const isStarterNode = ctx.starterIdsSet.has(p.id);
    const diag = ctx.outDiagById.get(p.id);
    const isSevereDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
    if (node.isFlaggedOut || isSevereDoubt || node.gwFixtures.length === 0) {
      actionableWeakLinks += isStarterNode ? 2 : 1;
      continue;
    }
    if (
      isStarterNode &&
      (isPlayerRotationVulnerable(p, gw) ||
        p.tacticalProfile?.trajectory === "dropped_risk")
    ) {
      actionableWeakLinks += 1;
      continue;
    }
    if (
      diag &&
      (diag.isColdOrStruggling || (!diag.outGw0Easy && diag.outAvgTd4 >= 3.35)) &&
      (isStarterNode || node.sellingPrice >= 58)
    ) {
      actionableWeakLinks += 1;
    }
  }
  const hasIdleBank = gwState.bankTenths >= 12;
  const nearSpecialGw = hasUpcomingSpecialGw(dataset, gw, 3);

  const baseFtOptionValue = getMarginalFtOptionValue({
    ftRemaining: ctx.ftRemaining,
    gw,
    isChipUnlimited: ctx.isChipUnlimited,
    deadEndNextGw: ctx.deadEndWcGw === gw + 1,
    hasNearSpecialGw: nearSpecialGw,
  });
  const weakLinkRollScale =
    actionableWeakLinks >= 2
      ? 0.45
      : actionableWeakLinks === 1 || hasIdleBank
        ? 0.68
        : 1.0;
  const effectiveFtOptionValue =
    baseFtOptionValue > 0
      ? baseFtOptionValue * weakLinkRollScale
      : baseFtOptionValue;

  // Unified Roll threshold:
  // - 5 FT: any net-positive upgrade beats burning a free transfer!
  // - 4 FT (no imminent DGW/BGW): act on any clean >= +0.65 horizon / +0.4 GW upgrade instead of hitting 5 FT wall.
  // - 3 FT (no imminent DGW/BGW): spend on clear upgrades (~+1.1..+1.35) especially when holding £1.2m+ bank.
  const minHorizonToSpendFt =
    ctx.ftRemaining >= FPL_MAX_FREE_TRANSFERS && gw < FPL_FINAL_GW
      ? 0.25
      : ctx.ftRemaining === 4 && !nearSpecialGw
        ? 0.65
        : ctx.ftRemaining === 3 && !nearSpecialGw
          ? Math.max(0.85, 1.25 + effectiveFtOptionValue * 0.65 - (hasIdleBank ? 0.25 : 0))
          : Math.max(0.7, 1.45 + effectiveFtOptionValue * 0.88);
  const minGwToSpendFt =
    ctx.ftRemaining >= FPL_MAX_FREE_TRANSFERS && gw < FPL_FINAL_GW
      ? 0.2
      : ctx.ftRemaining === 4 && !nearSpecialGw
        ? 0.4
        : Math.max(0.5, 0.7 + Math.max(0, effectiveFtOptionValue) * 0.35);

  // Never let a low-XI-gain bench swap hijack `bestFreeCandidate` and hide genuine XI upgrades!
  const freeCandidates = validCandidates.filter((b) => b.extraHitCost === 0);
  const positiveFreeCandidates = freeCandidates.filter(
    (b) => b.horizonXiNetGain >= 0.25 || b.gwXiNetGain >= 0.2
  );
  const actionableFreeCandidates = freeCandidates.filter(
    (b) =>
      b.horizonXiNetGain >= minHorizonToSpendFt ||
      b.gwXiNetGain >= minGwToSpendFt
  );
  const bestFreeCandidate =
    actionableFreeCandidates[0] ??
    (ctx.ftRemaining >= FPL_MAX_FREE_TRANSFERS
      ? positiveFreeCandidates[0]
      : null) ??
    freeCandidates[0] ??
    null;
  const bestHitCandidate =
    validCandidates.find((b) => b.extraHitCost === 4) ?? null;

  let verdictKind: DoctorVerdictKind = "use_ft";
  if (isOverBudget) {
    verdictKind = "balance_budget";
  } else if (ctx.isChipUnlimited) {
    verdictKind = "chip_active";
  } else if (recommendedChipCode !== null) {
    verdictKind = "crisis_chip";
  } else if (
    !ctx.isChipUnlimited &&
    ctx.ftRemaining >= FPL_MAX_FREE_TRANSFERS &&
    gw < FPL_FINAL_GW
  ) {
    // Hard 5-FT burn lock: NEVER roll at 5 FT! Always spend on best positive free upgrade if any exists.
    verdictKind =
      positiveFreeCandidates.length > 0 ? "max_ft_use" : "keep_squad";
  } else if (!ctx.isChipUnlimited && ctx.ftRemaining === 0) {
    if (bestHitCandidate) {
      verdictKind = "take_hit";
    } else {
      verdictKind = gw >= FPL_FINAL_GW ? "keep_squad" : "avoid_hit";
    }
  } else {
    // User has 1..4 Free Transfers remaining
    if (
      bestHitCandidate &&
      validCandidates[0] === bestHitCandidate &&
      bestHitCandidate.horizonXiNetGain >= 3.2 &&
      (!bestFreeCandidate ||
        bestHitCandidate.horizonXiNetGain - bestFreeCandidate.horizonXiNetGain >=
          2.0)
    ) {
      verdictKind = "take_hit";
    } else if (
      urgentFireCount === 0 &&
      !isOverBudget &&
      actionableFreeCandidates.length === 0
    ) {
      verdictKind = gw >= FPL_FINAL_GW ? "keep_squad" : "roll_ft";
    } else {
      verdictKind = "use_ft";
    }
  }

  // Multi-GW Lookahead (`Roll Now -> Free 2-Move Next GW`):
  // Only evaluate rolling lookahead when holding 1..3 FT (or 4 FT strictly ahead of a DGW/BGW);
  // never preach rolling into the 5-FT ceiling during normal Gameweeks!
  let rollIntoNextGwTip: DoctorRollNextGwTip | null = null;
  if (
    !ctx.isChipUnlimited &&
    !isOverBudget &&
    ctx.ftRemaining >= 1 &&
    (ctx.ftRemaining <= 3 || (ctx.ftRemaining === 4 && nearSpecialGw)) &&
    gw < FPL_FINAL_GW &&
    urgentFireCount === 0 &&
    ctx.deadEndWcGw !== gw + 1 &&
    !ctx.skipFhGws.has(gw + 1)
  ) {
    const nextGw = gw + 1;
    const nextGwFt = Math.min(FPL_MAX_FREE_TRANSFERS, ctx.ftRemaining + 1);
    const futureGws = ctx.evalGwList.filter((g) => g >= nextGw);
    if (futureGws.length >= 2) {
      const baseFutureSum = futureGws.reduce((sum, g) => {
        const idx = ctx.evalGwList.indexOf(g);
        return sum + (idx >= 0 ? ctx.baseProj[idx]!.xiXpts : 0);
      }, 0);
      const actNowBestGain = Math.max(
        bestFreeCandidate?.horizonXiNetGain ?? 0,
        bestHitCandidate?.horizonXiNetGain ?? -99
      );

      type RollCandidatePair = {
        legs: Array<{ outPlayer: PlannerPlayer; inPlayer: PlannerPlayer }>;
      };
      const rollPairMap = new Map<string, RollCandidatePair>();
      const pushRollPair = (
        legs: Array<{ outPlayer: PlannerPlayer; inPlayer: PlannerPlayer }>
      ) => {
        if (legs.length !== 2) return;
        const [l1, l2] = legs as [
          { outPlayer: PlannerPlayer; inPlayer: PlannerPlayer },
          { outPlayer: PlannerPlayer; inPlayer: PlannerPlayer },
        ];
        if (l1.outPlayer.id === l2.outPlayer.id || l1.inPlayer.id === l2.inPlayer.id) {
          return;
        }
        // Avoid proposing defensive double-ups on non-DGW clubs in Roll Lookahead
        for (const leg of [l1, l2]) {
          if (leg.inPlayer.position.id <= 2) {
            const tId = leg.inPlayer.team.id;
            const isDgwNext =
              (dataset.teamFixtures[tId]?.[nextGw]?.length ?? 0) >= 2;
            if (!isDgwNext) {
              const preDef = ctx.preDefByClub.get(tId) ?? 0;
              const removedDef =
                (l1.outPlayer.position.id <= 2 && l1.outPlayer.team.id === tId ? 1 : 0) +
                (l2.outPlayer.position.id <= 2 && l2.outPlayer.team.id === tId ? 1 : 0);
              const addedDef =
                (l1.inPlayer.position.id <= 2 && l1.inPlayer.team.id === tId ? 1 : 0) +
                (l2.inPlayer.position.id <= 2 && l2.inPlayer.team.id === tId ? 1 : 0);
              const postDef = preDef - removedDef + addedDef;
              if (postDef >= 2 && postDef > preDef) return;
            }
          }
        }
        const key = [
          `o${Math.min(l1.outPlayer.id, l2.outPlayer.id)}-${Math.max(l1.outPlayer.id, l2.outPlayer.id)}`,
          `i${Math.min(l1.inPlayer.id, l2.inPlayer.id)}-${Math.max(l1.inPlayer.id, l2.inPlayer.id)}`,
        ].join(":");
        if (!rollPairMap.has(key)) {
          rollPairMap.set(key, { legs });
        }
      };

      // Source A: Current-GW 2-move combos that would cost a hit now (or unlock a GW+1 DGW)
      const isProtectedRollSell = (outPlayer: PlannerPlayer): boolean => {
        if (userLockedIds.has(outPlayer.id)) return true;
        if (isPlayerOutInGw(outPlayer, nextGw)) return false;
        const tp = outPlayer.tacticalProfile;
        const r5Ret = (tp?.recent5Goals ?? 0) + (tp?.recent5Assists ?? 0);
        if (
          (tp?.recent5Starts ?? 0) >= 3 &&
          (outPlayer.form ?? 0) >= 6.0 &&
          (tp?.formState === "surging" || r5Ret >= 3)
        ) {
          return true;
        }
        // Protect elite nailed defenders/attackers holding strong multi-GW projection
        if (
          outPlayer.position.id === 2 &&
          !isPlayerRotationVulnerable(outPlayer, nextGw) &&
          getPlayerHorizonXpts(outPlayer, nextGw, Math.min(3, futureGws.length)) >= 12.6
        ) {
          return true;
        }
        const nextFx = dataset.teamFixtures[outPlayer.team.id]?.[nextGw] ?? [];
        if (nextFx.length >= 2) return true;
        if (
          nextFx.length === 1 &&
          !isPlayerRotationVulnerable(outPlayer, nextGw)
        ) {
          const tdNext = getTrueMatchupDifficulty(
            outPlayer,
            nextFx[0]!,
            dataset.clubHealthByTeamId
          );
          if (tdNext <= 2.5) return true;
        }
        return false;
      };

      const isValidRollBuy = (inPlayer: PlannerPlayer): boolean => {
        if (
          isIncomingScheduleTrap({
            player: inPlayer,
            gw: nextGw,
            isFreeHit: false,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw: ctx.plannedChipsByGw,
          })
        ) {
          return false;
        }
        const nextFx = dataset.teamFixtures[inPlayer.team.id]?.[nextGw] ?? [];
        if (inPlayer.position.id === 2 && nextFx.length === 1) {
          const inNineties = Math.max(1, (inPlayer.minutes || 0) / 90);
          const inAtt90 =
            ((inPlayer.expectedGoals ?? 0) + (inPlayer.expectedAssists ?? 0)) /
            inNineties;
          const inRet = (inPlayer.goalsScored ?? 0) + (inPlayer.assists ?? 0);
          const tdNext = getTrueMatchupDifficulty(
            inPlayer,
            nextFx[0]!,
            dataset.clubHealthByTeamId
          );
          if (inAtt90 < 0.12 && inRet <= 1 && tdNext > 2.85) {
            return false;
          }
        }
        return true;
      };

      for (const b of uniqueTwoMove) {
        if (rollPairMap.size >= 6) break;
        if (b.movesCount !== 2) continue;
        if (b.extraHitCost === 0 && ctx.ftRemaining >= 2) continue;
        if (
          !b.legs.every(
            (l) =>
              !isProtectedRollSell(l.outPlayer.player) &&
              isValidRollBuy(l.inPlayer)
          )
        ) {
          continue;
        }
        pushRollPair(
          b.legs.map((l) => ({
            outPlayer: l.outPlayer.player,
            inPlayer: l.inPlayer,
          }))
        );
      }

      // Source B: Dedicated `nextGw` 2-move discovery (catches GW+1 DGW/swing targets
      // that blanked or had poor value in `gw`, plus funding combos below the -4 hit bar)
      const rollOuts = gwState.squad
        .filter(
          (s) =>
            s.player.position.id !== 1 &&
            !isProtectedRollSell(s.player) &&
            !isFranchiseCoreAnchor({
              node: s,
              gw: nextGw,
              isFreeHit: false,
              horizonGwsCount: futureGws.length,
              teamFixtures: dataset.teamFixtures,
              benchmarks: ctx.benchmarks,
            })
        )
        .sort(
          (a, b) =>
            getPlayerHorizonXpts(a.player, nextGw, futureGws.length) -
            getPlayerHorizonXpts(b.player, nextGw, futureGws.length)
        )
        .slice(0, 4);

      const nextGwStarsByPos = new Map<number, PlannerPlayer[]>();
      const nextGwEnablersByPos = new Map<number, PlannerPlayer[]>();
      for (const pos of [2, 3, 4]) {
        const eligibleNext = dataset.players.filter(
          (p) =>
            p.position.id === pos &&
            !squadIds.has(p.id) &&
            !userExcludedIds.has(p.id) &&
            isEligibleIncomingTransferTarget({
              player: p,
              gw: nextGw,
              isFreeHit: false,
              teamFixtures: dataset.teamFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
              plannedChipsByGw: ctx.plannedChipsByGw,
            }) &&
            isValidRollBuy(p)
        );
        const stars = [...eligibleNext]
          .sort((a, b) => {
            const scoreA =
              getPlayerGwXpts(a, nextGw) * 1.35 +
              getPlayerHorizonXpts(a, nextGw, futureGws.length);
            const scoreB =
              getPlayerGwXpts(b, nextGw) * 1.35 +
              getPlayerHorizonXpts(b, nextGw, futureGws.length);
            return scoreB - scoreA || b.totalPoints - a.totalPoints;
          })
          .slice(0, 3);
        const maxEnabCost = pos === 2 ? 49 : 58;
        const enablers = eligibleNext
          .filter((p) => p.nowCost <= maxEnabCost && isRegularPlayingBudgetEnabler(p))
          .sort(
            (a, b) =>
              getPlayerHorizonXpts(b, nextGw, futureGws.length) -
                getPlayerHorizonXpts(a, nextGw, futureGws.length) ||
              a.nowCost - b.nowCost
          )
          .slice(0, 2);
        nextGwStarsByPos.set(pos, stars);
        nextGwEnablersByPos.set(pos, enablers);
      }

      for (let i = 0; i < rollOuts.length && rollPairMap.size < 14; i += 1) {
        const outA = rollOuts[i]!;
        for (let j = i + 1; j < rollOuts.length && rollPairMap.size < 14; j += 1) {
          const outB = rollOuts[j]!;
          const cap = gwState.bankTenths + outA.sellingPrice + outB.sellingPrice;
          const poolA = nextGwStarsByPos.get(outA.player.position.id) ?? [];
          const poolB = [
            ...(nextGwStarsByPos.get(outB.player.position.id) ?? []),
            ...(nextGwEnablersByPos.get(outB.player.position.id) ?? []),
          ];
          const canClubs = (t1: number, t2: number): boolean => {
            const o1 = outA.player.team.id;
            const o2 = outB.player.team.id;
            const c1 =
              (ctx.preClubCounts.get(t1) ?? 0) -
              (o1 === t1 ? 1 : 0) -
              (o2 === t1 ? 1 : 0) +
              1 +
              (t2 === t1 ? 1 : 0);
            if (c1 > FPL_MAX_PER_CLUB) return false;
            const c2 =
              (ctx.preClubCounts.get(t2) ?? 0) -
              (o1 === t2 ? 1 : 0) -
              (o2 === t2 ? 1 : 0) +
              1 +
              (t1 === t2 ? 1 : 0);
            return c2 <= FPL_MAX_PER_CLUB;
          };

          for (const inA of poolA) {
            const rem = cap - inA.nowCost;
            const inB = poolB.find(
              (cand) =>
                cand.id !== inA.id &&
                cand.nowCost <= rem &&
                canClubs(inA.team.id, cand.team.id)
            );
            if (!inB) continue;
            pushRollPair([
              { outPlayer: outA.player, inPlayer: inA },
              { outPlayer: outB.player, inPlayer: inB },
            ]);
            break;
          }
        }
      }

      let bestRollTip: DoctorRollNextGwTip | null = null;
      const minRollHorizon = verdictKind === "roll_ft" ? 3.5 : 4.5;
      const minRollEdge = verdictKind === "roll_ft" ? 0.8 : 2.2;
      for (const cand of rollPairMap.values()) {
        const repMap = new Map(
          cand.legs.map((l) => [l.outPlayer.id, l.inPlayer])
        );
        const postPlayers = ctx.basePlayers.map((p) => repMap.get(p.id) ?? p);
        let postFutureSum = 0;
        for (const g of futureGws) {
          const chipInG = ctx.plannedChipsByGw?.[g] ?? null;
          postFutureSum += evaluateSquadGwProjection(
            postPlayers,
            dataset.teamFixtures,
            g,
            chipInG,
            gw
          ).xiXpts;
        }
        const nextGwHorizonGain = round1(postFutureSum - baseFutureSum);
        const edgeOverActingNow = round1(nextGwHorizonGain - actNowBestGain);
        if (
          nextGwHorizonGain >= minRollHorizon &&
          edgeOverActingNow >= minRollEdge
        ) {
          const hasDgwTarget = cand.legs.some(
            (l) =>
              (dataset.teamFixtures[l.inPlayer.team.id]?.[nextGw]?.length ?? 0) >=
              2
          );
          if (
            !bestRollTip ||
            nextGwHorizonGain + (hasDgwTarget ? 1.0 : 0) >
              bestRollTip.nextGwHorizonGain + (bestRollTip.hasDgwTarget ? 1.0 : 0)
          ) {
            bestRollTip = {
              nextGw,
              nextGwFreeTransfers: nextGwFt,
              legs: cand.legs,
              nextGwHorizonGain,
              edgeOverActingNow,
              hasDgwTarget,
              rollReasonKind:
                ctx.deadEndWcGw === nextGw
                  ? "preserve_for_wc"
                  : ctx.ftRemaining === 1 && cand.legs.length >= 2
                    ? "unlock_combo"
                    : "better_entry",
            };
          }
        }
      }
      rollIntoNextGwTip = bestRollTip;
      // Fair Apples-to-Apples Roll Flip: ONLY flip `use_ft -> roll_ft` when holding 1 FT
      // (holding 2+ FT already unlocks 2-move combos!), the current single move is marginal,
      // AND rolling unlocks a genuine structural 2-move funding combo or GW+1 DGW that
      // clearly beats executing 1 move now + keeping 1 FT next GW!
      const isStructuralRollUnlock = Boolean(
        rollIntoNextGwTip &&
          (rollIntoNextGwTip.hasDgwTarget ||
            rollIntoNextGwTip.legs.some((leg) => {
              const outNode = gwState.squad.find(
                (s) => s.player.id === leg.outPlayer.id
              );
              return (
                outNode !== undefined &&
                leg.inPlayer.nowCost > outNode.sellingPrice + gwState.bankTenths
              );
            }))
      );
      if (
        rollIntoNextGwTip &&
        ctx.ftRemaining === 1 &&
        verdictKind === "use_ft" &&
        bestFreeCandidate &&
        isStructuralRollUnlock &&
        bestFreeCandidate.gwXiNetGain < 1.1 &&
        bestFreeCandidate.horizonXiNetGain < 2.9 &&
        rollIntoNextGwTip.edgeOverActingNow >= 3.8
      ) {
        verdictKind = "roll_ft";
      }
    }
  }

  // Enforce 100% harmony: never display a -4 Hit combo when the Doctor's verdict advises against hits!
  const allowHitInDisplayedPlans =
    verdictKind === "take_hit" ||
    verdictKind === "crisis_chip" ||
    verdictKind === "balance_budget";
  const harmoniousCandidates = allowHitInDisplayedPlans
    ? validCandidates
    : verdictKind === "use_ft" && actionableFreeCandidates.length > 0
      ? actionableFreeCandidates
      : freeCandidates;

  const toComboPlan = (
    bundle: EvaluatedMoveBundle,
    idx: number,
    primaryBundle: EvaluatedMoveBundle | null
  ): DoctorComboPlan => {
    const hasFundingLeg = bundle.legs.some(
      (l) =>
        l.reasonKind === "funding_enabler" ||
        l.reasonKind === "club_slot_unlock"
    );
    let planKind: DoctorComboPlanKind = "primary_optimal";
    if (idx > 0) {
      if (hasFundingLeg && bundle.movesCount >= 2) {
        planKind = "funding_combo";
      } else if (
        bundle.movesCount === 1 &&
        primaryBundle &&
        primaryBundle.movesCount >= 2 &&
        ctx.ftRemaining >= 2
      ) {
        planKind = "save_ft_single";
      } else {
        planKind = "tactical_alt";
      }
    } else if (hasFundingLeg && bundle.movesCount >= 2) {
      planKind = "funding_combo";
    }

    return {
      id: `plan-${idx + 1}-${bundle.legs.map((l) => `${l.outPlayer.player.id}-${l.inPlayer.id}`).join("_")}`,
      planKind,
      legs: bundle.legs,
      movesCount: bundle.movesCount,
      extraHitCost: bundle.extraHitCost,
      bankAfterTenths: bundle.bankAfterTenths,
      gwXiNetGain: bundle.gwXiNetGain,
      horizonXiNetGain: bundle.horizonXiNetGain,
      horizonGwsCount: bundle.horizonGwsCount,
      freeTransfersNextGw: bundle.freeTransfersNextGw,
    };
  };

  const isHoldOrRollVerdict =
    verdictKind === "roll_ft" ||
    verdictKind === "avoid_hit" ||
    verdictKind === "keep_squad";

  // Full Wildcard / Free Hit Squad Rebuild Blueprint when unlimited chip is active
  const chipRebuildPlan = ctx.isChipUnlimited
    ? computeChipFullRebuildPlan({ gwState, dataset, ctx })
    : null;

  // Focused Dual-Option Architecture (Best Plan + 1 Club-Diverse Strong Alternative):
  // - On Roll / Hold / Avoid-Hit OR active Wildcard/Free Hit rebuild: ZERO competing regular transfer cards.
  // - On active transfer verdicts: Plan A (highest-conviction optimal move) + up to 1 strong
  //   club-diverse alternative Plan B (distinct incoming club(s), same-or-lower hit cost, high EV)
  //   so managers aren't tunnel-visioned onto a single club when multiple green-run options shine!
  const comboPlans: DoctorComboPlan[] = [];
  const planA = harmoniousCandidates[0] ?? null;

  if (!isHoldOrRollVerdict && !chipRebuildPlan && planA) {
    comboPlans.push(toComboPlan(planA, 0, null));

    const planAInTeams = new Set(planA.legs.map((l) => l.inPlayer.team.id));
    const planASig = planA.legs
      .map((l) => `${l.outPlayer.player.id}->${l.inPlayer.id}`)
      .sort()
      .join(",");

    const minAltHorizon = Math.max(
      1.8,
      planA.horizonXiNetGain * 0.65
    );
    const planB =
      harmoniousCandidates.find((cand) => {
        if (cand === planA) return false;
        if (cand.extraHitCost > planA.extraHitCost) return false;
        const candSig = cand.legs
          .map((l) => `${l.outPlayer.player.id}->${l.inPlayer.id}`)
          .sort()
          .join(",");
        if (candSig === planASig) return false;
        // Require completely distinct incoming clubs so Plan B genuinely widens club perspective
        const allDistinctClubs = cand.legs.every(
          (l) => !planAInTeams.has(l.inPlayer.team.id)
        );
        if (!allDistinctClubs) return false;
        if (!isOverBudget && cand.horizonXiNetGain < minAltHorizon) return false;
        if (!isOverBudget && cand.gwXiNetGain < -0.55) return false;
        return cand.strategicScore >= planA.strategicScore - 3.2;
      }) ?? null;

    if (planB) {
      comboPlans.push(toComboPlan(planB, 1, planA));
    }
  }

  // 5. Hold / Patience Shield & Non-Contradictory Captaincy Advice
  // Only exclude Option 1's outgoing players when the verdict actually advises executing moves
  // (never exclude players on a `roll_ft`, `keep_squad`, or `avoid_hit` verdict), and always
  // scan all 15 squad members (`includeBench: true`) so Planner & Ask Doctor stay 100% aligned.
  const primaryPlanExecuted = !isHoldOrRollVerdict;
  const planASoldIds = new Set(
    primaryPlanExecuted
      ? [
          ...(comboPlans[0]?.legs ?? []).map((l) => l.outPlayer.player.id),
          ...(chipRebuildPlan?.moves ?? []).map((m) => m.outId),
        ]
      : []
  );
  const captaincy = computeCaptaincyAdvice(
    gwState,
    dataset.clubHealthByTeamId,
    planASoldIds,
    { includeBench: true, dataset }
  );
  const holdShieldTip =
    verdictKind === "roll_ft" || verdictKind === "keep_squad"
      ? null
      : computeHoldShieldTip(gwState, dataset, planASoldIds);

  // Detect live Odds API coverage for this Gameweek & Half-1 chip expiry alert (GW 17..19)
  const hasGwOddsCoverage =
    Boolean(dataset.marketPlayerOddsByGw?.[gw]) ||
    gwState.squad.some((s) =>
      s.gwFixtures.some(
        (fx) =>
          typeof fx.cleanSheetProb === "number" ||
          typeof fx.teamExpectedGoals === "number"
      )
    );
  const expiringHalf1Chips: FplChipCode[] =
    gw >= FPL_HALF_SEASON_SPLIT_GW - 2 && gw <= FPL_HALF_SEASON_SPLIT_GW
      ? ALL_FPL_CHIPS.filter((code) => gwState.chips[code]?.status === "available")
      : [];

  // 6. Strict Max-2 Editorial Discipline: never flood the user with 4+ extra single swaps
  const singleAlternatives: DoctorTransferLeg[] = [];

  return {
    horizonGameweeks: ctx.evalGwList,
    style: "balanced",
    verdictKind,
    ftRemaining: ctx.isChipUnlimited
      ? gwState.freeTransfersAvailable
      : ctx.ftRemaining,
    nextGwFtIfRoll,
    recommendedChipCode,
    recommendedChipReason,
    collisionStartersCount,
    crisisCount: chipCrisisDisplayCount,
    horizonGwsCount: ctx.horizonGwsCount,
    benchCoverTip,
    holdShieldTip,
    plannedChipContext: ctx.plannedChipContext,
    rollIntoNextGwTip,
    chipRebuildPlan,
    oddsCoverageGw: hasGwOddsCoverage ? gw : null,
    ...(expiringHalf1Chips.length > 0 ? { expiringHalf1Chips } : {}),
    captaincy,
    comboPlans,
    singleAlternatives,
    popularTargets,
  };
}

/**
 * Target Player Route Solver ("إزاي أجيب اللاعب X؟"):
 * Finds the best 1-move direct, 2-move funding / club-slot-unlock / keep-stars,
 * or 3-move deep routes to bring `targetPlayerId` into `gwState.squad`.
 */
export function solveTargetPlayerRoutes({
  targetPlayerId,
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws,
  plannedChipsByGw,
  userConstraints,
}: {
  targetPlayerId: number;
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  userConstraints?: DoctorUserConstraints;
}): DoctorTargetSolverResult | null {
  const targetPlayer = dataset.players.find((p) => p.id === targetPlayerId);
  if (!targetPlayer) return null;

  const gw = gwState.gameweekId;
  const ctx = buildSquadEvaluatorContext(
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw
  );
  const targetGwXpts = getPlayerGwXpts(targetPlayer, gw);
  const targetHorizonXpts = getPlayerHorizonXpts(
    targetPlayer,
    gw,
    ctx.horizonGwsCount
  );
  const targetHorizonSlots = getClubGwSlotsRange(
    dataset.teamFixtures,
    targetPlayer.team.id,
    gw,
    ctx.horizonGwsCount
  );

  const squadIds = new Set(gwState.squad.map((s) => s.player.id));
  const alreadyOwned = squadIds.has(targetPlayer.id);
  const isTargetFlagged =
    isPlayerOut(targetPlayer) || isPlayerDoubtful(targetPlayer);
  const isTargetBlankGw =
    (dataset.teamFixtures[targetPlayer.team.id]?.[gw] ?? []).length === 0;

  if (alreadyOwned || !gwState.isCompleteSquad) {
    return {
      targetPlayer,
      targetGwXpts,
      targetHorizonXpts,
      targetHorizonSlots,
      alreadyOwned,
      isTargetFlagged,
      isTargetBlankGw,
      clubCapBlockedDirect: false,
      minDirectDeficitTenths: 0,
      routes: [],
    };
  }

  const lockedSet = new Set<number>(userConstraints?.lockedPlayerIds ?? []);
  const excludedSet = new Set<number>(userConstraints?.excludedPlayerIds ?? []);
  const samePosSquadAll = gwState.squad.filter(
    (s) => s.player.position.id === targetPlayer.position.id
  );
  const samePosUnlocked = samePosSquadAll.filter((s) => !lockedSet.has(s.player.id));
  const samePosSquad = samePosUnlocked.length > 0 ? samePosUnlocked : samePosSquadAll;
  const preTargetClubCount = ctx.preClubCounts.get(targetPlayer.team.id) ?? 0;
  const hasSamePosTeammate = samePosSquad.some(
    (s) => s.player.team.id === targetPlayer.team.id
  );
  const clubCapBlockedDirect =
    preTargetClubCount >= FPL_MAX_PER_CLUB && !hasSamePosTeammate;

  let maxDirectSell = 0;
  let maxDirectSellPlayerName: string | null = null;
  for (const s of samePosSquad) {
    const clubAfter =
      preTargetClubCount - (s.player.team.id === targetPlayer.team.id ? 1 : 0);
    if (clubAfter >= FPL_MAX_PER_CLUB) continue;
    if (s.sellingPrice > maxDirectSell) {
      maxDirectSell = s.sellingPrice;
      maxDirectSellPlayerName = s.player.webName;
    }
  }
  const minDirectDeficitTenths = clubCapBlockedDirect
    ? Math.max(
        0,
        targetPlayer.nowCost -
          (gwState.bankTenths +
            Math.max(0, ...samePosSquad.map((s) => s.sellingPrice)))
      )
    : Math.max(0, targetPlayer.nowCost - (gwState.bankTenths + maxDirectSell));

  const classifyTiming = (bundle: EvaluatedMoveBundle): DoctorRouteTimingKind => {
    if (bundle.extraHitCost === 0) return "execute_free_now";
    if (bundle.extraHitCost === 4) {
      if (bundle.horizonXiNetGain >= 1.8 && bundle.gwXiNetGain >= -1.6) {
        return "hit_worth_it_now";
      }
      if (ctx.ftRemaining >= 1 && gw < FPL_FINAL_GW) {
        return "roll_for_next_gw";
      }
    }
    return "multi_gw_or_wc";
  };

  // 1. Direct 1-Move Routes
  const directCandidates: Array<{
    bundle: EvaluatedMoveBundle;
    kind: DoctorTargetRouteKind;
  }> = [];
  for (const outSame of samePosSquad) {
    const bundle = evaluateCandidateMoveSet({
      rawPairs: [{ outNode: outSame, inPlayer: targetPlayer }],
      gwState,
      dataset,
      ctx,
      allowTargetOverrideId: targetPlayer.id,
    });
    if (bundle) {
      directCandidates.push({ bundle, kind: "direct_1" });
    }
  }
  directCandidates.sort(
    (a, b) => b.bundle.strategicScore - a.bundle.strategicScore
  );

  // 2. 2-Move Unlock Routes (Funding, 3/3 Club-Slot Unlocker, or Keep-Stars Pairing)
  const { upgradePoolByPos, enablerPoolByPos } = buildDoctorCandidatePools(
    dataset,
    squadIds,
    gw,
    ctx.isFreeHit,
    ctx.plannedChipsByGw
  );

  const cheapestPlayingByPos = new Map<number, PlannerPlayer[]>();
  const cheapestFodderByPos = new Map<number, PlannerPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const posEligible = dataset.players.filter(
      (p) =>
        p.position.id === pos &&
        !squadIds.has(p.id) &&
        !excludedSet.has(p.id) &&
        p.id !== targetPlayer.id &&
        !isPlayerOut(p)
    );
    const activeEnablers = posEligible
      .filter(isRegularPlayingBudgetEnabler)
      .sort(
        (a, b) =>
          a.nowCost - b.nowCost ||
          getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount) -
            getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount)
      )
      .slice(0, 12);
    const fallbackFodder = posEligible
      .filter((p) => !isRegularPlayingBudgetEnabler(p))
      .sort(
        (a, b) =>
          a.nowCost - b.nowCost ||
          getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw)
      )
      .slice(0, 6);
    cheapestPlayingByPos.set(pos, activeEnablers);
    cheapestFodderByPos.set(pos, fallbackFodder);
  }

  const directSoldStarOnly =
    directCandidates.length > 0 &&
    directCandidates.every(
      (c) =>
        c.bundle.orderedPairs[0]!.outNode.nowCost >= 86 ||
        c.bundle.orderedPairs[0]!.outNode.gwXpts >= 5.3
    );

  const twoMoveCandidates: Array<{
    bundle: EvaluatedMoveBundle;
    kind: DoctorTargetRouteKind;
  }> = [];

  for (const outSame of samePosSquad) {
    for (const outOther of gwState.squad) {
      if (outOther.player.id === outSame.player.id) continue;
      if (lockedSet.has(outOther.player.id)) continue;
      const availForPartner =
        gwState.bankTenths +
        outSame.sellingPrice +
        outOther.sellingPrice -
        targetPlayer.nowCost;
      if (availForPartner < 38) continue;

      const partnerPoolActive = [
        ...(upgradePoolByPos.get(outOther.player.position.id) ?? []).slice(0, 18),
        ...(enablerPoolByPos.get(outOther.player.position.id) ?? []),
        ...(cheapestPlayingByPos.get(outOther.player.position.id) ?? []),
      ].filter((p) => !excludedSet.has(p.id));
      const outSameClub = outSame.player.team.id;
      const outOtherClub = outOther.player.team.id;
      const targetClubAfterOut =
        (ctx.preClubCounts.get(targetPlayer.team.id) ?? 0) -
        (outSameClub === targetPlayer.team.id ? 1 : 0) -
        (outOtherClub === targetPlayer.team.id ? 1 : 0) +
        1;
      if (targetClubAfterOut > FPL_MAX_PER_CLUB) continue;

      const filterLegalPartner = (list: PlannerPlayer[]) =>
        Array.from(new Map(list.map((p) => [p.id, p])).values()).filter((p) => {
          if (p.id === targetPlayer.id || p.nowCost > availForPartner) {
            return false;
          }
          const partnerClubAfter =
            (ctx.preClubCounts.get(p.team.id) ?? 0) -
            (outSameClub === p.team.id ? 1 : 0) -
            (outOtherClub === p.team.id ? 1 : 0) +
            (targetPlayer.team.id === p.team.id ? 1 : 0) +
            1;
          return partnerClubAfter <= FPL_MAX_PER_CLUB;
        });

      // Strictly prefer regular-playing enablers; only fall back to 0-minute bench fodder
      // when NO real playing player fits the remaining budget.
      const activeLegal = filterLegalPartner(partnerPoolActive);
      const partnerPool =
        activeLegal.length > 0
          ? activeLegal
          : filterLegalPartner(
              cheapestFodderByPos.get(outOther.player.position.id) ?? []
            );

      // Evaluate top 2 highest-value affordable partners for this `(outSame, outOther)` pair
      const topPartners = partnerPool
        .sort(
          (a, b) =>
            getPlayerGwXpts(b, gw) +
            getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount) -
            (getPlayerGwXpts(a, gw) +
              getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount))
        )
        .slice(0, 2);

      for (const partner of topPartners) {
        const bundle = evaluateCandidateMoveSet({
          rawPairs: [
            { outNode: outSame, inPlayer: targetPlayer },
            { outNode: outOther, inPlayer: partner },
          ],
          gwState,
          dataset,
          ctx,
          allowTargetOverrideId: targetPlayer.id,
        });
        if (!bundle) continue;

        const kind: DoctorTargetRouteKind =
          clubCapBlockedDirect &&
          outOther.player.team.id === targetPlayer.team.id
            ? "club_unlock_2"
            : directSoldStarOnly &&
                outSame.nowCost < 82 &&
                outSame.gwXpts < 5.1
              ? "keep_stars_2"
              : "funding_2";

        twoMoveCandidates.push({ bundle, kind });
      }
    }
  }
  twoMoveCandidates.sort(
    (a, b) => b.bundle.strategicScore - a.bundle.strategicScore
  );

  // Assemble up to Top 2 distinct routes
  const selected: Array<{
    bundle: EvaluatedMoveBundle;
    kind: DoctorTargetRouteKind;
  }> = [];

  const routeSellsAnchor = (bundle: EvaluatedMoveBundle): boolean =>
    bundle.orderedPairs.some((p) =>
      isFranchiseCoreAnchor({
        node: p.outNode,
        gw,
        isFreeHit: ctx.isFreeHit,
        horizonGwsCount: ctx.horizonGwsCount,
        teamFixtures: dataset.teamFixtures,
        benchmarks: ctx.benchmarks,
      })
    );

  if (directCandidates.length > 0) {
    const direct0 = directCandidates[0]!;
    const keepStarAlt = twoMoveCandidates.find(
      (c) =>
        (c.kind === "keep_stars_2" || !routeSellsAnchor(c.bundle)) &&
        c.bundle.orderedPairs.every(
          (p) =>
            p.outNode.player.id !==
            direct0.bundle.orderedPairs[0]!.outNode.player.id
        )
    );

    // If the only direct 1-move swap sacrifices a fit Franchise Anchor, lead with
    // the 2-move route that KEEPS the anchor and surface the direct swap as Route #2.
    if (routeSellsAnchor(direct0.bundle) && keepStarAlt) {
      selected.push(keepStarAlt);
      selected.push(direct0);
    } else {
      selected.push(direct0);
      if (keepStarAlt && keepStarAlt.kind === "keep_stars_2") {
        selected.push(keepStarAlt);
      } else if (directCandidates[1]) {
        selected.push(directCandidates[1]);
      } else if (twoMoveCandidates[0]) {
        selected.push(twoMoveCandidates[0]);
      }
    }
  } else if (twoMoveCandidates.length > 0) {
    const first = twoMoveCandidates[0]!;
    selected.push(first);
    const firstOutSameId =
      first.bundle.legs.find((l) => l.inPlayer.id === targetPlayer.id)?.outPlayer
        .player.id ?? null;
    const firstSoldKey = first.bundle.legs
      .map((l) => l.outPlayer.player.id)
      .sort()
      .join("-");
    // Prefer a genuinely diverse Route #2 that sells a DIFFERENT same-position player
    // (e.g. Route #1 keeps Mbeumo via Manzambi + bench DEF, Route #2 sells Mbeumo -> target + playing DEF).
    const diverseOutSameRoute = twoMoveCandidates.find((c) => {
      const outSameId =
        c.bundle.legs.find((l) => l.inPlayer.id === targetPlayer.id)?.outPlayer
          .player.id ?? null;
      return outSameId !== null && outSameId !== firstOutSameId;
    });
    const fallbackDistinctTwo = twoMoveCandidates.find((c) => {
      const k = c.bundle.legs
        .map((l) => l.outPlayer.player.id)
        .sort()
        .join("-");
      return k !== firstSoldKey;
    });
    const secondTwo = diverseOutSameRoute ?? fallbackDistinctTwo;
    if (secondTwo) {
      selected.push(secondTwo);
    }
  } else {
    // 3-Move Deep Fallback for ultra-expensive targets (e.g. £15m+ with £0.0m bank & cheap forwards)
    const bestSameOut = [...samePosSquad].sort(
      (a, b) => b.sellingPrice - a.sellingPrice
    )[0];
    if (bestSameOut) {
      const otherSquad = gwState.squad
        .filter((s) => s.player.id !== bestSameOut.player.id)
        .sort((a, b) => b.sellingPrice - a.sellingPrice)
        .slice(0, 6);

      let bestDeep: EvaluatedMoveBundle | null = null;
      for (let i = 0; i < otherSquad.length; i += 1) {
        for (let j = i + 1; j < otherSquad.length; j += 1) {
          const o1 = otherSquad[i]!;
          const o2 = otherSquad[j]!;
          const rem =
            gwState.bankTenths +
            bestSameOut.sellingPrice +
            o1.sellingPrice +
            o2.sellingPrice -
            targetPlayer.nowCost;
          if (rem < 76) continue;
          const p1Pool = [
            ...(cheapestPlayingByPos.get(o1.player.position.id) ?? []),
            ...(cheapestFodderByPos.get(o1.player.position.id) ?? []),
          ];
          const p2Pool = [
            ...(cheapestPlayingByPos.get(o2.player.position.id) ?? []),
            ...(cheapestFodderByPos.get(o2.player.position.id) ?? []),
          ];
          const p1 = p1Pool.find((c) => c.nowCost <= rem - 38);
          if (!p1) continue;
          const p2 = p2Pool.find(
            (c) => c.id !== p1.id && c.nowCost <= rem - p1.nowCost
          );
          if (!p2) continue;

          const bundle = evaluateCandidateMoveSet({
            rawPairs: [
              { outNode: bestSameOut, inPlayer: targetPlayer },
              { outNode: o1, inPlayer: p1 },
              { outNode: o2, inPlayer: p2 },
            ],
            gwState,
            dataset,
            ctx,
            allowTargetOverrideId: targetPlayer.id,
          });
          if (
            bundle &&
            (!bestDeep || bundle.strategicScore > bestDeep.strategicScore)
          ) {
            bestDeep = bundle;
          }
        }
      }
      if (bestDeep) {
        selected.push({ bundle: bestDeep, kind: "deep_3" });
      }
    }
  }

  const routes: DoctorTargetRoute[] = selected.map(({ bundle, kind }, idx) => ({
    id: `route-${idx + 1}-${targetPlayer.id}-${bundle.legs.map((l) => l.outPlayer.player.id).join("_")}`,
    routeKind: kind,
    legs: bundle.legs,
    movesCount: bundle.movesCount,
    extraHitCost: bundle.extraHitCost,
    bankAfterTenths: bundle.bankAfterTenths,
    gwXiNetGain: bundle.gwXiNetGain,
    horizonXiNetGain: bundle.horizonXiNetGain,
    horizonGwsCount: bundle.horizonGwsCount,
    timingKind: classifyTiming(bundle),
  }));

  return {
    targetPlayer,
    targetGwXpts,
    targetHorizonXpts,
    targetHorizonSlots,
    alreadyOwned,
    isTargetFlagged,
    isTargetBlankGw,
    clubCapBlockedDirect,
    minDirectDeficitTenths,
    maxDirectSellPlayerName,
    maxDirectSellTenths: maxDirectSell,
    routes,
  };
}

export type DoctorSellReplacementOption = {
  plan: DoctorComboPlan;
  inPlayer: PlannerPlayer;
  directGwGain: number;
  directHorizonGain: number;
};

export type DoctorSellReplacementResult = {
  outNode: ResolvedSquadPlayer;
  horizonGwsCount: number;
  ftRemaining: number;
  maxBudgetTenths: number;
  verdict: "make_move" | "roll" | "hit_worth_it";
  featured: DoctorSellReplacementOption[];
  otherOptions: DoctorSellReplacementOption[];
};

/**
 * Outgoing Player Replacement Solver ("أبيع اللاعب X ولا لأ؟ وأجيب مين مكانه؟"):
 * Evaluates strictly fit (`status === "a"`, 100% available), regular-starting,
 * budget-legal & club-cap-legal same-position replacements for a specific squad
 * player using the exact multi-GW Starting XI simulator.
 */
export function solveSellPlayerReplacements({
  sellPlayerId,
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws,
  plannedChipsByGw,
  maxFeatured = 2,
  maxOther = 3,
}: {
  sellPlayerId: number;
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  maxFeatured?: number;
  maxOther?: number;
}): DoctorSellReplacementResult | null {
  if (!gwState.isCompleteSquad) return null;
  const outNode = gwState.squad.find((s) => s.player.id === sellPlayerId);
  if (!outNode) return null;

  const gw = gwState.gameweekId;
  const pos = outNode.player.position.id;
  const ctx = buildSquadEvaluatorContext(
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw
  );
  const squadIds = new Set(gwState.squad.map((s) => s.player.id));
  const maxBudgetTenths = outNode.sellingPrice + Math.max(0, gwState.bankTenths);

  const { upgradePoolByPos } = buildDoctorCandidatePools(
    dataset,
    squadIds,
    gw,
    ctx.isFreeHit,
    ctx.plannedChipsByGw
  );

  const isStrictlyFitReplacement = (p: PlannerPlayer): boolean => {
    if (p.position.id !== pos || squadIds.has(p.id)) return false;
    if (p.nowCost > maxBudgetTenths) return false;
    return isEligibleIncomingTransferTarget({
      player: p,
      gw,
      isFreeHit: ctx.isFreeHit,
      teamFixtures: dataset.teamFixtures,
      clubHealthByTeamId: dataset.clubHealthByTeamId,
      strictFullFit: true,
      plannedChipsByGw: ctx.plannedChipsByGw,
    });
  };

  // Combine global upgrade pool with top affordable same-position fit starters so
  // budget/mid-priced gems (e.g. £4.2m-£6.0m defenders) are never crowded out.
  const affordableSorted = dataset.players
    .filter(isStrictlyFitReplacement)
    .sort((a, b) => {
      const scoreA = ctx.isFreeHit
        ? getPlayerGwXpts(a, gw)
        : getPlayerGwXpts(a, gw) * 1.05 +
          getPlayerHorizonXpts(a, gw, ctx.horizonGwsCount);
      const scoreB = ctx.isFreeHit
        ? getPlayerGwXpts(b, gw)
        : getPlayerGwXpts(b, gw) * 1.05 +
          getPlayerHorizonXpts(b, gw, ctx.horizonGwsCount);
      return scoreB - scoreA || b.totalPoints - a.totalPoints;
    })
    .slice(0, 48);

  const mergedMap = new Map<number, PlannerPlayer>();
  for (const p of upgradePoolByPos.get(pos) ?? []) {
    if (isStrictlyFitReplacement(p)) mergedMap.set(p.id, p);
  }
  for (const p of affordableSorted) {
    if (!mergedMap.has(p.id)) mergedMap.set(p.id, p);
  }

  const outGwXpts = getPlayerGwXpts(outNode.player, gw);
  const outHorizonXpts = getPlayerHorizonXpts(
    outNode.player,
    gw,
    ctx.horizonGwsCount
  );

  const evaluated: Array<{
    bundle: EvaluatedMoveBundle;
    inPlayer: PlannerPlayer;
    directGwGain: number;
    directHorizonGain: number;
  }> = [];

  for (const cand of mergedMap.values()) {
    const bundle = evaluateCandidateMoveSet({
      rawPairs: [{ outNode, inPlayer: cand }],
      gwState,
      dataset,
      ctx,
      allowTargetOverrideId: cand.id,
      explicitSellPlayerId: outNode.player.id,
    });
    if (!bundle) continue;
    evaluated.push({
      bundle,
      inPlayer: cand,
      directGwGain: round1(getPlayerGwXpts(cand, gw) - outGwXpts),
      directHorizonGain: round1(
        getPlayerHorizonXpts(cand, gw, ctx.horizonGwsCount) - outHorizonXpts
      ),
    });
  }

  evaluated.sort(
    (a, b) =>
      b.bundle.strategicScore - a.bundle.strategicScore ||
      b.bundle.horizonXiNetGain - a.bundle.horizonXiNetGain ||
      b.directHorizonGain - a.directHorizonGain ||
      b.inPlayer.totalPoints - a.inPlayer.totalPoints
  );

  const toOption = (
    entry: (typeof evaluated)[number],
    idx: number
  ): DoctorSellReplacementOption => ({
    plan: {
      id: `replace-${idx + 1}-${outNode.player.id}-${entry.inPlayer.id}`,
      planKind: idx === 0 ? "primary_optimal" : "tactical_alt",
      legs: entry.bundle.legs,
      movesCount: entry.bundle.movesCount,
      extraHitCost: entry.bundle.extraHitCost,
      bankAfterTenths: entry.bundle.bankAfterTenths,
      gwXiNetGain: entry.bundle.gwXiNetGain,
      horizonXiNetGain: entry.bundle.horizonXiNetGain,
      horizonGwsCount: entry.bundle.horizonGwsCount,
      freeTransfersNextGw: entry.bundle.freeTransfersNextGw,
    },
    inPlayer: entry.inPlayer,
    directGwGain: entry.directGwGain,
    directHorizonGain: entry.directHorizonGain,
  });

  const featuredEntries: Array<(typeof evaluated)[number]> = [];
  const usedIds = new Set<number>();

  if (evaluated[0]) {
    featuredEntries.push(evaluated[0]);
    usedIds.add(evaluated[0].inPlayer.id);
  }

  if (maxFeatured >= 2 && evaluated.length >= 2) {
    const firstTeamId = evaluated[0]!.inPlayer.team.id;
    const rawRunnerUp = evaluated[1]!;
    const diverseRunnerUp = evaluated.find(
      (e) =>
        !usedIds.has(e.inPlayer.id) &&
        e.inPlayer.team.id !== firstTeamId &&
        rawRunnerUp.bundle.horizonXiNetGain - e.bundle.horizonXiNetGain <= 0.8
    );
    const pick2 = diverseRunnerUp ?? rawRunnerUp;
    featuredEntries.push(pick2);
    usedIds.add(pick2.inPlayer.id);
  }

  const featured = featuredEntries.map((entry, idx) => toOption(entry, idx));
  const otherOptions = evaluated
    .filter((e) => !usedIds.has(e.inPlayer.id))
    .slice(0, maxOther)
    .map((entry, idx) => toOption(entry, featured.length + idx));

  const best = featuredEntries[0]?.bundle ?? null;
  const outBroken =
    outNode.isFlaggedOut ||
    outNode.gwFixtures.length === 0 ||
    (outNode.player.chanceOfPlaying !== null &&
      outNode.player.chanceOfPlaying <= 50);

  let verdict: DoctorSellReplacementResult["verdict"] = "roll";
  if (best) {
    if (best.extraHitCost > 0) {
      verdict =
        (outBroken && best.horizonXiNetGain >= 1.5) ||
        best.horizonXiNetGain >= 3.0
          ? "hit_worth_it"
          : "roll";
    } else {
      verdict =
        (outBroken && best.horizonXiNetGain >= 0.5) ||
        best.horizonXiNetGain >= 1.5 ||
        best.gwXiNetGain >= 1.2
          ? "make_move"
          : "roll";
    }
  }

  return {
    outNode,
    horizonGwsCount: ctx.horizonGwsCount,
    ftRemaining: ctx.isChipUnlimited
      ? gwState.freeTransfersAvailable
      : ctx.ftRemaining,
    maxBudgetTenths,
    verdict,
    featured,
    otherOptions,
  };
}

type ScoredChipCandidate = ChipTipItem & {
  score: number;
  playerObj?: PlannerPlayer;
  /** True when a DGW Bench Boost requires a preceding Wildcard (`WC -> BB`) to rebuild a dead bench. */
  requiresPrecedingWc?: boolean;
};

function computePureStateXi2x(state: ResolvedPlannerGwState): number {
  if (state.starters.length === 0) return 0;
  let sum = 0;
  let maxStarter = 0;
  for (const s of state.starters) {
    sum += s.gwXpts;
    if (!s.isFlaggedOut && s.gwXpts > maxStarter) {
      maxStarter = s.gwXpts;
    }
  }
  return round1(sum + maxStarter);
}

/**
 * Evaluates a squad player's true explosive Haul Ceiling for Triple Captain
 * (`Chip Strategy 4.0`, aligned with `xPts 6.5` & `Captaincy Intelligence 2.0`):
 * - Scans all 15 squad members (excluding GKPs always).
 * - Focuses Single-GW Triple Captain strictly on Attackers (`FWD` & `MID`); Defenders
 *   (`position.id === 2`, e.g. Arsenal/Brighton DEFs with 2 weak opponents) unlock ONLY
 *   in Double/Triple Gameweeks unless `allowEmergencyFallback` is set.
 * - Anchors scoring directly in calibrated `gwXpts` + analytical `haulProb` (`P(pts >= 10)`),
 *   paired with opponent defensive exploitability vs iron-fortress / gritty-away protection
 *   (avoiding burning TC against fortress defences like `HUL` / `TOT` or gritty Away `FDR 3`
 *   when a `6.0+ xP` attacker faces a bottom-tier leaking defence, while still keeping elite
 *   stars ahead of weak `4.8 xP` punts), decaying near-term form/3-blank guards, and
 *   future-GW yellow-card suspension tightrope risk (`GW <= 19` / `GW <= 32`).
 */
function scoreTcStarterCandidate(
  node: ResolvedSquadPlayer,
  gw: number,
  activeGw: number,
  allowEmergencyFallback: boolean,
  clubHealthByTeamId?: Record<number, PlannerClubHealth>
): number | null {
  if (node.isFlaggedOut || node.isDoubtful || node.gwXpts <= 0) return null;
  const fxList = node.gwFixtures;
  if (fxList.length === 0) return null;

  // NEVER recommend Triple Captain on a Goalkeeper — even in emergency fallback
  if (node.player.position.id === 1) return null;

  const isDgw = fxList.length >= 2;
  const profile = node.player.tacticalProfile;
  const isOopDef =
    node.player.position.id === 2 && Boolean(profile?.isOopAttacker);
  // Single-GW TC is strictly for Attackers (FWD/MID); Defenders unlock ONLY in DGWs
  // (e.g. Arsenal/Brighton DEF facing two weak opponents in a Double GW).
  if (!allowEmergencyFallback && node.player.position.id === 2 && !isDgw) {
    return null;
  }

  const rotRisk = node.player.rotationRiskByGw?.[gw];
  const isDroppedOrHighRot =
    profile?.trajectory === "dropped_risk" || rotRisk === "high";
  if (!allowEmergencyFallback && isDroppedOrHighRot) {
    return null;
  }

  const haulProb = getPlayerGwHaulProb(node.player, gw);
  const gwsAhead = Math.max(0, gw - activeGw);
  const nearTermWeight =
    gwsAhead === 0 ? 1 : gwsAhead === 1 ? 0.5 : gwsAhead === 2 ? 0.25 : 0;

  // Core expected value + explosive 10+ haul ceiling (`gwXpts` & `haulProb` already embed
  // Home/Away venue, opponent defensive leakiness, penalties, and NB brace dispersion).
  const coreXpts = node.gwXpts * 1.52;
  const haulBonus = haulProb * 10.8;

  // Position ceiling: strikers carry the fattest 15+ brace/hat-trick tail;
  // defenders qualify cleanly in DGWs with a mild edge toward attackers/OOP wing-backs.
  const roleCeilingAdj =
    node.player.position.id === 4
      ? 0.35
      : node.player.position.id === 3
        ? 0
        : isDgw
          ? isOopDef
            ? -0.1
            : -0.4
          : -3.5;

  const talismanBonus = profile?.isClubTalisman ? 0.32 : 0;
  const penTieBreaker = node.player.penaltiesOrder === 1 ? 0.18 : 0;
  const minutesPenalty = isDroppedOrHighRot
    ? -2.2
    : profile?.participationTier === "rotation" || rotRisk === "medium"
      ? -0.65
      : 0;

  // Near-term live form & 3-blank cold guard (decays smoothly to 0 for distant GWs)
  let formAdj = 0;
  if (nearTermWeight > 0) {
    const recentThreeBlanks = hasRecentConsecutiveBlanks(node.player, 3);
    const recentTwoBlanks = hasRecentConsecutiveBlanks(node.player, 2);
    const formVal = node.player.form ?? 0;
    const rawForm = recentThreeBlanks
      ? -0.8
      : recentTwoBlanks
        ? -0.4
        : formVal >= 5.5
          ? 0.28
          : formVal < 3.2 && profile?.trajectory !== "returning_star"
            ? -0.3
            : 0;
    const rawTraj =
      profile?.formState === "surging" && !recentTwoBlanks
        ? 0.28
        : profile?.formState === "cold" || profile?.trajectory === "cooling"
          ? -0.55
          : 0;
    formAdj = (rawForm + rawTraj) * nearTermWeight;
  }

  // Yellow-card suspension tightrope risk ONLY for future GWs before PL reset cutoffs
  // (`GW 19` for 5 yellows, `GW 32` for 10 yellows). `GW + 1` already has a 12% xPts
  // discount in `planner.ts`, so apply a light chip-lock caution at `+1` and fuller risk
  // weighting at `+2..+3` where `xptsByGw` is undiscounted; `0` when `gw === activeGw`.
  const inYellowTightropeWindow =
    gwsAhead > 0 &&
    Boolean(profile?.onSuspensionTightrope) &&
    ((activeGw <= FPL_HALF_SEASON_SPLIT_GW && gw <= FPL_HALF_SEASON_SPLIT_GW) ||
      (activeGw > FPL_HALF_SEASON_SPLIT_GW && activeGw <= 32 && gw <= 32));
  const tightropePen = !inYellowTightropeWindow
    ? 0
    : gwsAhead === 1
      ? -0.25
      : gwsAhead === 2
        ? -0.75
        : -1.05;

  const clubAttTrend = clubHealthByTeamId?.[node.player.team.id]?.attTrend;
  const clubAttAdj =
    clubAttTrend === "surging" ? 0.15 : clubAttTrend === "blunt" ? -0.22 : 0;

  if (!isDgw) {
    const fx = fxList[0]!;
    const oppLeak = getOpponentLeakiness(
      fx.opponentId,
      fx.difficulty,
      clubHealthByTeamId
    );
    const oppHealth = clubHealthByTeamId?.[fx.opponentId];
    const trueDiff = getTrueMatchupDifficulty(
      node.player,
      fx,
      clubHealthByTeamId
    );
    const isOppFortress =
      oppHealth?.defTrend === "fortress" || oppLeak <= 0.86;

    if (!allowEmergencyFallback) {
      // NEVER suggest Triple Captain in a tough Away match (`FDR >= 4`, iron away wall,
      // or Away against a Fortress defence) or a single `FDR 5` / elite fortress wall
      if (
        !fx.isHome &&
        (fx.difficulty >= 4 || trueDiff >= 3.65 || isOppFortress)
      ) {
        return null;
      }
      if (fx.difficulty >= 5 || trueDiff >= 4.25) return null;
      // Away `FDR 3` requires elite projection (`>= 6.2 xP`) or genuinely soft opponent defence
      if (
        !fx.isHome &&
        fx.difficulty === 3 &&
        trueDiff >= 3.05 &&
        node.gwXpts < 6.2
      ) {
        return null;
      }
    }

    // Opponent defensive exploitability vs Fortress / Gritty-Away protection:
    // Strongly rewards attacking stars facing bottom-tier leaking defences at Home
    // (`IPS`, `COV`, `CRY`, `MUN`), penalizes iron-fortress opponents (`HUL`, `TOT`)
    // and gritty Away FDR-3 fixtures (`EVE A`), while preserving a clean margin so
    // weak `4.8 xP` punts never hijack TC from elite `6.7+ xP` superstars.
    let exploitEdge = 0;
    if (fx.isHome) {
      if (isOppFortress) {
        exploitEdge = -1.25;
      } else if (oppLeak >= 1.32) {
        exploitEdge = 1.4;
      } else if (oppLeak >= 1.12 || fx.difficulty <= 2) {
        exploitEdge = 0.95;
      } else {
        exploitEdge = 0.2;
      }
    } else if (oppLeak >= 1.25 && fx.difficulty <= 2) {
      exploitEdge = 0.35;
    } else if (oppLeak >= 1.15 && fx.difficulty <= 3) {
      exploitEdge = -0.35;
    } else {
      exploitEdge = -1.6;
    }

    const crisisPen = isClubInSevereCrisis(
      node.player.team.id,
      clubHealthByTeamId
    )
      ? profile?.isClubTalisman && trueDiff <= 2.8
        ? -0.35
        : -1.1
      : 0;

    return (
      coreXpts +
      haulBonus +
      roleCeilingAdj +
      talismanBonus +
      penTieBreaker +
      minutesPenalty +
      formAdj +
      tightropePen +
      clubAttAdj +
      exploitEdge +
      crisisPen
    );
  }

  // Double / Triple Gameweek (`fxList.length >= 2`): `gwXpts` & `haulProb` already combine
  // both fixtures; reward 2-weak-opponent doubles (including Arsenal/elite DEFs) and guard
  // against tough double-away traps.
  let trueDiffSum = 0;
  let easyLegs = 0;
  let allToughAway = true;

  for (const fx of fxList) {
    const trueDiff = getTrueMatchupDifficulty(
      node.player,
      fx,
      clubHealthByTeamId
    );
    trueDiffSum += trueDiff;
    if (
      (fx.isHome && (fx.difficulty <= 2 || trueDiff <= 2.55)) ||
      (!fx.isHome && fx.difficulty <= 2 && trueDiff <= 2.35)
    ) {
      easyLegs += 1;
    }
    if (fx.isHome || (fx.difficulty <= 3 && trueDiff <= 3.45)) {
      allToughAway = false;
    }
  }

  const avgTrueDiff = trueDiffSum / fxList.length;
  const dgwDiffEdge = Math.min(
    0.45,
    Math.max(-0.55, (3.0 - avgTrueDiff) * 0.34)
  );
  const dgwContextAdj =
    easyLegs >= 2 ? 2.4 : easyLegs === 1 ? 1.85 : allToughAway ? -1.4 : 1.0;
  const crisisPen = isClubInSevereCrisis(
    node.player.team.id,
    clubHealthByTeamId
  )
    ? profile?.isClubTalisman && avgTrueDiff <= 2.8
      ? -0.35
      : -1.1
    : 0;

  return (
    coreXpts +
    haulBonus +
    roleCeilingAdj +
    talismanBonus +
    penTieBreaker +
    minutesPenalty +
    formAdj +
    tightropePen +
    clubAttAdj +
    dgwDiffEdge +
    dgwContextAdj +
    crisisPen
  );
}

/**
 * Smart Non-Overlapping 4-Chip Strategy Engine 4.0:
 * - Triple Captain: Scans all 15 squad members (Attackers lead SGWs; Defenders unlock ONLY
 *   in Double GWs), targets genuine leaking/exploitable defences over iron fortresses (`HUL`/`TOT`)
 *   and gritty Away FDR-3 fixtures (`EVE A`), and discounts future-GW 4-yellow tightrope risk.
 * - Bench Boost: Evaluates full 15-player readiness & matchup ease (not only the 4 bench slots),
 *   strictly honest to real `benchXpts`, AND unlocks `Wildcard (GW N-1) -> Bench Boost (DGW N)`
 *   when a League DGW exists and Wildcard is available to rebuild a weak pre-WC bench.
 * - Wildcard: Weighs multi-GW sustained tough fixture runs + injury crises (respecting 4-5 banked FTs)
 *   + pre-DGW `WC -> BB / TC` setups while avoiding GW 38 traps.
 * - Free Hit: Covers Blank GW waves, Unowned Mega-DGW surges, and isolated 1-GW injury/fixture
 *   bottlenecks with immediate `GW + 1` rebound.
 */
export function computeChipWindowRadar(
  horizonMap: ReadonlyMap<number, ResolvedPlannerGwState>,
  activeGw: number,
  optimalXiXptsByGw?: Record<number, number>,
  teamFixtures?: PlannerDataset["teamFixtures"],
  clubHealthByTeamId?: Record<number, PlannerClubHealth>,
  projectedSchedule?: ReadonlyArray<ProjectedSpecialGwEntry>
): ChipRadarRecommendation {
  const activeState = horizonMap.get(activeGw);
  const expiringHalf1Chips: FplChipCode[] = [];
  const gwsLeftInHalf1 =
    activeGw <= FPL_HALF_SEASON_SPLIT_GW
      ? FPL_HALF_SEASON_SPLIT_GW - activeGw + 1
      : 0;

  if (activeState && activeGw <= FPL_HALF_SEASON_SPLIT_GW) {
    for (const code of ALL_FPL_CHIPS) {
      const info = activeState.chips[code];
      if (
        info.status === "available" ||
        info.status === "blocked_other_chip" ||
        info.status === "blocked_consecutive_fh"
      ) {
        expiringHalf1Chips.push(code);
      }
    }
  }

  // Pre-scan league-wide Double GWs & Blank GWs across all 20 clubs when `teamFixtures` is available
  const leagueDgwClubsByGw = new Map<number, number>();
  const leagueBlankClubsByGw = new Map<number, number>();
  if (teamFixtures) {
    const teamIds = Object.keys(teamFixtures).map(Number);
    for (let g = activeGw; g <= FPL_FINAL_GW; g += 1) {
      let dgwClubs = 0;
      let blankClubs = 0;
      for (const tId of teamIds) {
        const cnt = (teamFixtures[tId]?.[g] ?? []).length;
        if (cnt >= 2) dgwClubs += 1;
        else if (cnt === 0) blankClubs += 1;
      }
      leagueDgwClubsByGw.set(g, dgwClubs);
      leagueBlankClubsByGw.set(g, blankClubs);
    }
  }

  const candidatesByChip = new Map<FplChipCode, ScoredChipCandidate[]>();
  const scheduledTips: ChipTipItem[] = [];
  const scheduledGws = new Set<number>();
  const blockedAdvisoryTips: ChipTipItem[] = [];
  let bbFallbackAdvisory: ChipTipItem | null = null;
  let hasStandaloneBbCandidate = false;

  for (const code of ALL_FPL_CHIPS) {
    let wStart = activeGw;
    let wEnd = FPL_FINAL_GW;
    let half: PlannerChipHalf = chipHalfForGw(activeGw);

    if (activeGw <= FPL_HALF_SEASON_SPLIT_GW) {
      const h1Status = activeState?.chips[code].status;
      if (h1Status === "used_official") {
        wStart = FPL_HALF_SEASON_SPLIT_GW + 1;
        wEnd = FPL_FINAL_GW;
        half = 2;
      } else {
        wStart = activeGw;
        wEnd = FPL_HALF_SEASON_SPLIT_GW;
        half = 1;
      }
    } else {
      const h2Status = activeState?.chips[code].status;
      if (h2Status === "used_official") {
        continue;
      }
      wStart = activeGw;
      wEnd = FPL_FINAL_GW;
      half = 2;
    }

    const sampleWindowState = horizonMap.get(wStart);
    const sampleChipInfo = sampleWindowState?.chips[code];
    if (sampleChipInfo?.status === "used_official") {
      continue;
    }

    // Respect chips already explicitly scheduled by the user in this half (`used_plan` / `active`):
    // pin them cleanly as `scheduled: true` and reserve their GW so no other chip collides.
    if (
      (sampleChipInfo?.status === "used_plan" ||
        sampleChipInfo?.status === "active") &&
      sampleChipInfo.usedInGw !== null &&
      sampleChipInfo.usedInGw >= activeGw
    ) {
      const schedGw = sampleChipInfo.usedInGw;
      const schedState = horizonMap.get(schedGw);
      scheduledGws.add(schedGw);
      let gainPts = 0;
      let playerWebName: string | undefined;
      if (schedState) {
        if (code === "bboost") {
          gainPts = round1(schedState.benchXpts);
        } else if (code === "3xc") {
          const cap = schedState.starters.find(
            (s) => s.player.id === schedState.captainId
          );
          gainPts = round1(cap?.gwXpts ?? 0);
          playerWebName = cap?.player.webName;
        } else {
          const pure = computePureStateXi2x(schedState);
          const opt = optimalXiXptsByGw?.[schedGw] ?? Math.max(pure + 5, 65);
          gainPts = round1(Math.max(4, Math.min(25, (opt - pure) * 0.7)));
        }
      }
      scheduledTips.push({
        code,
        half,
        gameweekId: schedGw,
        gainPts,
        scheduled: true,
        ...(playerWebName ? { playerWebName } : {}),
      });
      continue;
    }

    // Track whether Wildcard is also available in this same chip half (enables `WC -> BB (DGW)`)
    const wcAvailableInSameHalf =
      sampleWindowState !== undefined &&
      sampleWindowState.chips.wildcard.status !== "used_official";

    const list: ScoredChipCandidate[] = [];

    const collectTcForWindow = (emergencyFallback: boolean) => {
      for (let gw = wStart; gw <= wEnd; gw += 1) {
        const state = horizonMap.get(gw);
        if (!state || !state.isCompleteSquad) continue;
        if (state.activeChip !== null && state.activeChip !== "3xc") continue;

        let bestNode: ResolvedSquadPlayer | null = null;
        let bestHaulScore = -Infinity;

        // Scan ALL 15 squad members so an attacker temporarily benched in a GW override is never missed
        for (const s of state.squad) {
          const haulScore = scoreTcStarterCandidate(
            s,
            gw,
            activeGw,
            emergencyFallback,
            clubHealthByTeamId
          );
          if (haulScore === null) continue;
          if (haulScore > bestHaulScore) {
            bestHaulScore = haulScore;
            bestNode = s;
          }
        }

        if (!bestNode) continue;
        const fxList = bestNode.gwFixtures;
        // i18n-exempt: universal FPL H/A venue letter inside compact match tag
        const venueChar = (isHome: boolean) => (isHome ? "H" : "A");
        const fixtureLabel =
          fxList.length >= 2
            ? fxList
                .slice(0, 2)
                .map((f) => `${f.opponentShort.toUpperCase()}(${venueChar(f.isHome)})`)
                .join("+")
            : fxList[0]
              ? `${fxList[0].opponentShort.toUpperCase()} (${venueChar(fxList[0].isHome)})`
              : "";

        list.push({
          code: "3xc",
          half,
          gameweekId: gw,
          gainPts: round1(bestNode.gwXpts),
          playerWebName: bestNode.player.webName,
          fixtureLabel,
          playerObj: bestNode.player,
          isDgwChip: fxList.length >= 2,
          // Weighted strongly so TC claims its prime Easy-Home / DGW slot without getting bumped to an away trap!
          score: bestHaulScore * 2.15,
        });
      }
    };

    if (code === "3xc") {
      collectTcForWindow(false);
      if (list.length === 0) {
        collectTcForWindow(true);
      }
    } else {
      for (let gw = wStart; gw <= wEnd; gw += 1) {
        const state = horizonMap.get(gw);
        if (!state || !state.isCompleteSquad) continue;
        if (state.activeChip !== null && state.activeChip !== code) continue;

        const leagueDgwCount = leagueDgwClubsByGw.get(gw) ?? 0;
        const leagueBlankCount = leagueBlankClubsByGw.get(gw) ?? 0;

        if (code === "bboost") {
          const isPlayingMember = (m: ResolvedSquadPlayer) =>
            !m.isFlaggedOut &&
            !m.isDoubtful &&
            m.gwFixtures.length > 0 &&
            m.gwXpts >= 1.4;
          const hasFavorableMatch = (m: ResolvedSquadPlayer) =>
            m.gwFixtures.some(
              (f) =>
                f.difficulty <= 2 ||
                getTrueMatchupDifficulty(m.player, f, clubHealthByTeamId) <= 2.75 ||
                (f.isHome && f.difficulty <= 3)
            );

          // Evaluate BOTH bench readiness AND full 15-player squad health + matchup ease
          const playingBench = state.bench.filter(isPlayingMember);
          const playingStarters = state.starters.filter(isPlayingMember);
          const playingBenchCount = playingBench.length;
          const playingSquadCount = playingBenchCount + playingStarters.length;
          const deadBenchCount = 4 - playingBenchCount;
          const isDgwWeek =
            playingBench.filter((b) => b.gwFixtures.length >= 2).length >= 2 ||
            leagueDgwCount >= 4;

          // If current pre-WC bench has 2+ dead players, allow BB ONLY as a paired
          // `Wildcard (gw - 1 | gw - 2) -> Bench Boost (DGW gw)` chain when a League DGW
          // exists and Wildcard is available in the same half to rebuild all 15 slots!
          if (
            playingBenchCount < 3 ||
            (state.benchXpts < 7.2 && !isDgwWeek)
          ) {
            const canPairWithPreDgwWc =
              wcAvailableInSameHalf &&
              leagueDgwCount >= 4 &&
              gw > wStart;
            if (canPairWithPreDgwWc) {
              list.push({
                code: "bboost",
                half,
                gameweekId: gw,
                gainPts: round1(Math.max(state.benchXpts, 14.0)),
                playingBenchCount: 4,
                isDgwChip: true,
                requiresPrecedingWc: true,
                score:
                  Math.max(state.benchXpts, 14.0) * 1.45 +
                  4 * 1.5 +
                  leagueDgwCount * 1.15 +
                  5.5,
              });
            }
            continue;
          }

          hasStandaloneBbCandidate = true;
          const homeEasyBenchCount = playingBench.filter(hasFavorableMatch).length;
          const easySquadCount =
            homeEasyBenchCount +
            playingStarters.filter(hasFavorableMatch).length;
          const dgwBenchCount = playingBench.filter(
            (b) => b.gwFixtures.length >= 2
          ).length;
          const fullSquadReadinessAdj =
            playingSquadCount === 15
              ? 2.2
              : playingSquadCount === 14
                ? 1.0
                : -Math.max(0, 13 - playingSquadCount) * 3.5;

          const bbScore =
            state.benchXpts * 1.45 +
            playingBenchCount * 1.5 -
            deadBenchCount * 6.0 +
            homeEasyBenchCount * 0.85 +
            easySquadCount * 0.42 +
            fullSquadReadinessAdj +
            dgwBenchCount * 2.4 +
            (leagueDgwCount >= 4 ? 5.5 : 0) +
            (half === 1 && gwsLeftInHalf1 > 0 && gwsLeftInHalf1 <= 3 ? 2.5 : 0);

          list.push({
            code: "bboost",
            half,
            gameweekId: gw,
            // Strictly honest to the manager's actual bench xPts (zero fake DGW inflation)
            gainPts: round1(state.benchXpts),
            playingBenchCount,
            isDgwChip: isDgwWeek,
            score: bbScore,
          });
        } else if (code === "freehit") {
          const prevChip = horizonMap.get(gw - 1)?.activeChip;
          const nextChip = horizonMap.get(gw + 1)?.activeChip;
          if (
            prevChip === "freehit" ||
            nextChip === "freehit" ||
            state.chips.freehit.status === "blocked_consecutive_fh"
          ) {
            continue;
          }

          const pureXi = computePureStateXi2x(state);
          const optXi = optimalXiXptsByGw?.[gw] ?? Math.max(pureXi + 6, 66);
          const nextState = horizonMap.get(gw + 1);
          const nextPureXi = nextState ? computePureStateXi2x(nextState) : pureXi;

          const hardOrBlankCount = state.starters.filter(
            (s) =>
              s.gwFixtures.length === 0 ||
              s.gwFixtures.every(
                (f) =>
                  f.difficulty >= 4 ||
                  getTrueMatchupDifficulty(s.player, f, clubHealthByTeamId) >= 3.65
              )
          ).length;
          const flaggedStartersCount = state.starters.filter(
            (s) => s.isFlaggedOut || s.isDoubtful
          ).length;

          const ownedDgwStarters = state.starters.filter(
            (s) => s.gwFixtures.length >= 2
          ).length;
          const isBlankWave =
            leagueBlankCount >= 4 || state.warnings.blankStartersCount >= 2;
          const isUnownedDgwSurge =
            leagueDgwCount >= 4 &&
            ownedDgwStarters <= Math.max(2, Math.floor(leagueDgwCount * 0.45));
          const fhReason: "blank_wave" | "dgw_surge" | "fixture_bottleneck" =
            isBlankWave
              ? "blank_wave"
              : isUnownedDgwSurge
                ? "dgw_surge"
                : "fixture_bottleneck";

          // Rebound bonus: FH shines when THIS week is awful/blank/injured/unowned-DGW, and NEXT week rebounds!
          const reboundEdge = Math.max(0, nextPureXi - pureXi);
          const ceilingGap = Math.max(0, optXi - pureXi);
          const dgwSurgeBonus = isUnownedDgwSurge
            ? 10.5 + Math.max(0, leagueDgwCount - ownedDgwStarters) * 1.4
            : 0;
          const rawScore =
            ceilingGap * 1.15 +
            state.warnings.blankStartersCount * 4.8 +
            flaggedStartersCount * 2.0 +
            (leagueBlankCount >= 4 ? 6.5 : 0) +
            hardOrBlankCount * 1.15 +
            reboundEdge * 0.75 +
            dgwSurgeBonus +
            (half === 1 && gwsLeftInHalf1 > 0 && gwsLeftInHalf1 <= 3 ? 2.5 : 0);

          const honestGain = Math.min(
            25,
            Math.max(2.5, Math.max(ceilingGap * 0.72, rawScore * 0.48))
          );

          list.push({
            code: "freehit",
            half,
            gameweekId: gw,
            gainPts: round1(honestGain),
            hardOrBlankCount,
            fhReason,
            dgwTeamsCount: isUnownedDgwSurge ? leagueDgwCount : undefined,
            isDgwChip: isUnownedDgwSurge,
            score: rawScore,
          });
        } else if (code === "wildcard") {
          const hEnd = Math.min(wEnd, gw + 3);
          const span = hEnd - gw + 1;
          if (span < 2 && wEnd - wStart >= 2) continue;

          let gapSum = 0;
          let toughStartersSum = 0;
          let horizonGwsScanned = 0;
          for (let g = gw; g <= hEnd; g += 1) {
            const st = horizonMap.get(g);
            if (!st) continue;
            horizonGwsScanned += 1;
            const pure = computePureStateXi2x(st);
            const opt = optimalXiXptsByGw?.[g] ?? Math.max(pure + 5, 65);
            gapSum += Math.max(0, opt - pure);
            toughStartersSum += st.starters.filter(
              (s) =>
                s.gwFixtures.length === 0 ||
                s.gwFixtures.every(
                  (f) =>
                    f.difficulty >= 4 ||
                    getTrueMatchupDifficulty(s.player, f, clubHealthByTeamId) >=
                      3.65
                )
            ).length;
          }
          const avgToughOverHorizon =
            horizonGwsScanned > 0 ? toughStartersSum / horizonGwsScanned : 0;

          // 1. Check Urgent Squad Crisis in `gw === activeGw` (respecting banked 4..5 FTs!)
          const flaggedOrDeadSquadCount = state.squad.filter((s) => {
            if (s.isFlaggedOut || s.isDoubtful) return true;
            const fin = Math.max(
              1,
              s.player.eligibleClubFixtures ?? s.player.teamFinishedFixtures ?? 1
            );
            return (
              s.player.teamFinishedFixtures >= 4 &&
              (s.player.starts ?? 0) / fin < 0.35 &&
              s.nowCost >= 48
            );
          }).length;
          const toughStartersCount = state.starters.filter(
            (s) =>
              s.gwFixtures.length === 0 ||
              s.gwFixtures.every(
                (f) =>
                  f.difficulty >= 4 ||
                  getTrueMatchupDifficulty(s.player, f, clubHealthByTeamId) >= 3.65
              )
          ).length;
          const crisisIssues =
            flaggedOrDeadSquadCount + Math.floor(toughStartersCount / 2);
          // Do NOT waste a Crisis Wildcard when manager holds 4..5 remaining Free Transfers that fix issues free!
          const remFtInGw = getRemainingFreeTransfers(state);
          const bankedFtsCoverCrisis =
            remFtInGw >= Math.max(4, flaggedOrDeadSquadCount);
          const isCrisisWc =
            gw === activeGw &&
            !bankedFtsCoverCrisis &&
            (flaggedOrDeadSquadCount >= 3 ||
              (crisisIssues >= 4 && remFtInGw <= 2));

          // 2. Check Pre-Double GW Setup (`WC` in `gw`, followed by a League DGW in `gw + 1` or `gw + 2`)
          const dgwNext1 =
            gw + 1 <= wEnd ? (leagueDgwClubsByGw.get(gw + 1) ?? 0) : 0;
          const dgwNext2 =
            gw + 2 <= wEnd ? (leagueDgwClubsByGw.get(gw + 2) ?? 0) : 0;
          const targetDgw =
            dgwNext1 >= 4 ? gw + 1 : dgwNext2 >= 4 ? gw + 2 : undefined;

          const avgGap = gapSum / Math.max(1, span);
          const longevityWeight = span >= 4 ? 1.1 : span === 3 ? 1 : 0.8;
          let rawScore =
            avgGap * 1.95 * longevityWeight + avgToughOverHorizon * 0.85;
          let wcReason: "crisis" | "dgw_setup" | "swing" = "swing";

          if (isCrisisWc) {
            rawScore += crisisIssues * 3.4;
            wcReason = "crisis";
          } else if (targetDgw !== undefined) {
            rawScore += 11.5;
            wcReason = "dgw_setup";
          }

          // Half-1 expiry urgency (GW 17..19) & avoid low-value final-day GW 38 Wildcards
          if (half === 1 && gwsLeftInHalf1 > 0 && gwsLeftInHalf1 <= 3) {
            rawScore += 4.0;
          }
          if (gw === FPL_FINAL_GW) {
            rawScore -= 6.0;
          }

          list.push({
            code: "wildcard",
            half,
            gameweekId: gw,
            gainPts: round1(Math.max(4.5, Math.min(26, gapSum * 0.44 + (targetDgw ? 3.5 : 0)))),
            horizonEndGw: hEnd,
            wcReason,
            crisisCount: crisisIssues,
            dgwTargetGw: targetDgw,
            score: rawScore,
          });
        }
      }
    }

    list.sort((a, b) => b.score - a.score || a.gameweekId - b.gameweekId);
    if (list.length > 0) {
      candidatesByChip.set(code, list.slice(0, 7));
    }
    if (code === "bboost" && !hasStandaloneBbCandidate && sampleWindowState?.isCompleteSquad) {
      const activePlayingBench = sampleWindowState.bench.filter(
        (b) =>
          !b.isFlaggedOut &&
          !b.isDoubtful &&
          b.gwFixtures.length > 0 &&
          b.gwXpts >= 1.4
      ).length;
      const nonPlayingBenchCount = Math.max(0, 4 - activePlayingBench);
      bbFallbackAdvisory = {
        code: "bboost",
        half,
        gameweekId: 0,
        gainPts: 0,
        playingBenchCount: activePlayingBench,
        nonPlayingBenchCount,
        blockedReason: "bench_not_ready",
      };
    }
  }

  // Combinatorial joint solver across all <= 4 chips with `WC -> BB / TC` synergy & zero GW collisions!
  const chipKeys = Array.from(candidatesByChip.keys());
  let bestCombo: ScoredChipCandidate[] = [];
  let bestTotalScore = -Infinity;

  const isComboValid = (combo: ReadonlyArray<ScoredChipCandidate>): boolean => {
    const bb = combo.find((c) => c.code === "bboost");
    if (bb?.requiresPrecedingWc) {
      const wc = combo.find((c) => c.code === "wildcard");
      if (!wc || wc.half !== bb.half) return false;
      const diff = bb.gameweekId - wc.gameweekId;
      if (diff !== 1 && diff !== 2) return false;
    }
    return true;
  };

  const computeComboSynergy = (combo: ReadonlyArray<ScoredChipCandidate>): number => {
    let bonus = 0;
    const wc = combo.find((c) => c.code === "wildcard");
    const bb = combo.find((c) => c.code === "bboost");
    const tc = combo.find((c) => c.code === "3xc");
    if (wc && bb && wc.half === bb.half) {
      const diff = bb.gameweekId - wc.gameweekId;
      if (diff === 1 || diff === 2) {
        // Classic elite FPL chain: Wildcard into Bench Boost 1-2 weeks later!
        bonus += bb.isDgwChip ? 13.5 : 4.5;
      } else if (diff < 0) {
        // Playing Bench Boost before Wildcard with an unoptimized bench is usually weaker
        bonus -= 2.5;
      }
    }
    if (wc && tc && wc.half === tc.half && tc.isDgwChip) {
      const diff = tc.gameweekId - wc.gameweekId;
      if (diff === 1 || diff === 2) {
        bonus += 6.0;
      }
    }
    return bonus;
  };

  const search = (
    idx: number,
    usedGws: Set<number>,
    acc: ScoredChipCandidate[],
    sumScore: number
  ) => {
    if (idx >= chipKeys.length) {
      if (!isComboValid(acc)) return;
      const totalWithSynergy = sumScore + computeComboSynergy(acc);
      if (
        acc.length > bestCombo.length ||
        (acc.length === bestCombo.length && totalWithSynergy > bestTotalScore)
      ) {
        bestCombo = [...acc];
        bestTotalScore = totalWithSynergy;
      }
      return;
    }

    const key = chipKeys[idx]!;
    const options = candidatesByChip.get(key) ?? [];

    for (const opt of options) {
      if (usedGws.has(opt.gameweekId)) continue;
      usedGws.add(opt.gameweekId);
      acc.push(opt);
      search(idx + 1, usedGws, acc, sumScore + opt.score);
      acc.pop();
      usedGws.delete(opt.gameweekId);
    }

    // Always allow skipping a chip so a higher-value chip (e.g. TC/BB on GW38)
    // isn't crowded out by a lower-value chip when remaining Gameweeks are scarce.
    search(idx + 1, usedGws, acc, sumScore);
  };

  search(0, new Set<number>(scheduledGws), [], 0);

  // If Bench Boost couldn't be placed standalone OR via a valid `WC -> DGW BB` chain,
  // surface the actionable `Fix Bench` advisory instead.
  if (bbFallbackAdvisory && !bestCombo.some((c) => c.code === "bboost")) {
    blockedAdvisoryTips.push(bbFallbackAdvisory);
  }

  const playableTips: ChipTipItem[] = bestCombo
    .sort((a, b) => a.gameweekId - b.gameweekId)
    .map((item) => ({
      code: item.code,
      half: item.half,
      gameweekId: item.gameweekId,
      gainPts: item.gainPts,
      playerWebName: item.playerWebName,
      fixtureLabel: item.fixtureLabel,
      playingBenchCount: item.playingBenchCount,
      hardOrBlankCount: item.hardOrBlankCount,
      horizonEndGw: item.horizonEndGw,
      wcReason: item.wcReason,
      crisisCount: item.crisisCount,
      dgwTargetGw: item.dgwTargetGw,
      isDgwChip: item.isDgwChip,
      fhReason: item.fhReason,
      dgwTeamsCount: item.dgwTeamsCount,
      requiresPrecedingWc: item.requiresPrecedingWc,
    }));

  // Place H1 advisories at the top, then scheduled & recommended playable chips in GW order, then H2 advisories
  const mergedPlayable = [...scheduledTips, ...playableTips].sort(
    (a, b) => a.gameweekId - b.gameweekId
  );
  const orderedTips: ChipTipItem[] = [
    ...blockedAdvisoryTips.filter((t) => t.half === 1),
    ...mergedPlayable,
    ...blockedAdvisoryTips.filter((t) => t.half === 2),
  ];

  const bbWinner = bestCombo.find((c) => c.code === "bboost") ?? null;
  const tcWinner = bestCombo.find((c) => c.code === "3xc") ?? null;

  // Advisory Projected DGW/BGW Windows (unconfirmed by FPL yet, strictly separated from official fixtures)
  const projectedAdvisories: ProjectedChipAdvisory[] = [];
  if (projectedSchedule && projectedSchedule.length > 0) {
    for (const entry of projectedSchedule) {
      if (entry.gwId < activeGw || entry.gwId > FPL_FINAL_GW) continue;
      const officialDgw = leagueDgwClubsByGw.get(entry.gwId) ?? 0;
      const officialBgw = leagueBlankClubsByGw.get(entry.gwId) ?? 0;
      if (
        (entry.kind === "dgw" && officialDgw >= 2) ||
        (entry.kind === "bgw" && officialBgw >= 2) ||
        (entry.kind === "mixed" && officialDgw >= 2 && officialBgw >= 2)
      ) {
        continue;
      }
      projectedAdvisories.push({
        gwId: entry.gwId,
        kind: entry.kind,
        probabilityPct: entry.probabilityPct,
        teamCount: entry.teamIds.length,
        noteAr: entry.noteAr,
        noteEn: entry.noteEn,
      });
    }
    projectedAdvisories.sort((a, b) => a.gwId - b.gwId);
  }

  return {
    tips: orderedTips,
    bestBenchBoostGw: bbWinner
      ? { gameweekId: bbWinner.gameweekId, benchXpts: bbWinner.gainPts }
      : null,
    bestTripleCaptainGw:
      tcWinner && tcWinner.playerObj
        ? {
            gameweekId: tcWinner.gameweekId,
            player: tcWinner.playerObj,
            playerXpts: tcWinner.gainPts,
            extraTcGain: tcWinner.gainPts,
          }
        : null,
    expiringHalf1Chips,
    gwsLeftInHalf1,
    ...(projectedAdvisories.length > 0 ? { projectedAdvisories } : {}),
  };
}

/**
 * Pure helper to swap a starter and bench player inside a GW lineup while
 * enforcing all 8 legal FPL formations (`checkSubstitution`).
 */
export function swapStarterAndBenchInLineup(
  gwState: ResolvedPlannerGwState,
  starterId: number,
  benchId: number
): PlannerLineupPlan | null {
  const starterSlots = gwState.starters.map((s) => ({
    id: s.player.id,
    positionId: toPosId(s.player.position.id),
  }));
  const benchSlots = gwState.bench.map((b) => ({
    id: b.player.id,
    positionId: toPosId(b.player.position.id),
  }));

  const verdict = checkSubstitution(starterSlots, benchSlots, starterId, benchId);
  if (!verdict.allowed) return null;

  const nextStarters = gwState.starterSlots.map((s) => {
    const rawId = s.kind === "player" ? s.node.player.id : s.token;
    return rawId === starterId ? benchId : rawId;
  });
  const nextBench = gwState.benchSlots.map((b) => {
    const rawId = b.kind === "player" ? b.node.player.id : b.token;
    return rawId === benchId ? starterId : rawId;
  });

  const nextCap =
    gwState.captainId === starterId ? benchId : gwState.captainId;
  const nextVice =
    gwState.viceCaptainId === starterId ? benchId : gwState.viceCaptainId;

  return {
    starterIds: nextStarters,
    benchIds: nextBench,
    captainId: nextCap,
    viceCaptainId: nextVice,
  };
}

/**
 * Pure helper to reorder two outfield bench slots (`index 1..3`; `index 0` is GKP).
 */
export function swapOutfieldBenchOrder(
  gwState: ResolvedPlannerGwState,
  firstId: number,
  secondId: number
): PlannerLineupPlan | null {
  const ids = gwState.benchSlots.map((b) =>
    b.kind === "player" ? b.node.player.id : b.token
  );
  const idxA = ids.indexOf(firstId);
  const idxB = ids.indexOf(secondId);
  if (idxA <= 0 || idxB <= 0 || idxA === idxB) return null;

  const nextBench = [...ids];
  nextBench[idxA] = secondId;
  nextBench[idxB] = firstId;

  return {
    starterIds: gwState.starterSlots.map((s) =>
      s.kind === "player" ? s.node.player.id : s.token
    ),
    benchIds: nextBench,
    captainId: gwState.captainId,
    viceCaptainId: gwState.viceCaptainId,
  };
}

/**
 * Runtime shape validator for untrusted `SavedSquad.squad` JSON or `localStorage` drafts.
 */
export function parsePlannerDraftPayload(
  raw: unknown,
  fallbackBaseGw: number
): PlannerDraftPayload | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return null;

  const origin: PlannerDraftOrigin =
    obj.origin === "linked" || obj.origin === "imported" || obj.origin === "scratch"
      ? obj.origin
      : "scratch";

  const baseGw =
    typeof obj.baseGw === "number" && Number.isInteger(obj.baseGw)
      ? clampInt(obj.baseGw, 1, FPL_FINAL_GW)
      : fallbackBaseGw;

  const initialSquad: PlannerSquadMember[] = [];
  if (Array.isArray(obj.initialSquad)) {
    for (const item of obj.initialSquad) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.id === "number" &&
        Number.isInteger(rec.id) &&
        rec.id > 0 &&
        typeof rec.purchasePrice === "number" &&
        Number.isFinite(rec.purchasePrice)
      ) {
        initialSquad.push({
          id: rec.id,
          purchasePrice: Math.max(30, Math.trunc(rec.purchasePrice)),
        });
      }
    }
  }

  const rawLineup =
    typeof obj.initialLineup === "object" && obj.initialLineup !== null
      ? (obj.initialLineup as Record<string, unknown>)
      : {};

  const toIntList = (v: unknown): number[] =>
    Array.isArray(v)
      ? v.filter(
          (n): n is number =>
            typeof n === "number" &&
            Number.isInteger(n) &&
            (n > 0 || isEmptySlotToken(n))
        )
      : [];

  const initialLineup: PlannerLineupPlan = {
    starterIds: toIntList(rawLineup.starterIds),
    benchIds: toIntList(rawLineup.benchIds),
    captainId:
      typeof rawLineup.captainId === "number" && rawLineup.captainId > 0
        ? rawLineup.captainId
        : null,
    viceCaptainId:
      typeof rawLineup.viceCaptainId === "number" && rawLineup.viceCaptainId > 0
        ? rawLineup.viceCaptainId
        : null,
  };

  const historicalChips: PlannerHistoricalChip[] = [];
  if (Array.isArray(obj.historicalChips)) {
    for (const item of obj.historicalChips) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      const code = rec.code;
      const event = rec.event;
      if (
        (code === "wildcard" ||
          code === "freehit" ||
          code === "bboost" ||
          code === "3xc") &&
        typeof event === "number" &&
        Number.isInteger(event) &&
        event >= 1 &&
        event <= FPL_FINAL_GW
      ) {
        historicalChips.push({ code, event });
      }
    }
  }

  const decisions: Record<string, PlannerGwDecision> = {};
  if (
    typeof obj.decisions === "object" &&
    obj.decisions !== null &&
    !Array.isArray(obj.decisions)
  ) {
    for (const [gwKey, rawDec] of Object.entries(
      obj.decisions as Record<string, unknown>
    )) {
      const gwNum = Number(gwKey);
      if (!Number.isInteger(gwNum) || gwNum < 1 || gwNum > FPL_FINAL_GW) {
        continue;
      }
      if (typeof rawDec !== "object" || rawDec === null) continue;
      const decRec = rawDec as Record<string, unknown>;

      const transfers: PlannerTransferMove[] = [];
      if (Array.isArray(decRec.transfers)) {
        for (const tr of decRec.transfers) {
          if (typeof tr !== "object" || tr === null) continue;
          const trRec = tr as Record<string, unknown>;
          const outId =
            typeof trRec.outId === "number" && Number.isInteger(trRec.outId) && trRec.outId >= 0
              ? trRec.outId
              : -1;
          const inId =
            typeof trRec.inId === "number" && Number.isInteger(trRec.inId) && trRec.inId >= 0
              ? trRec.inId
              : -1;
          if (outId >= 0 && inId >= 0 && (outId > 0 || inId > 0)) {
            transfers.push({ outId, inId });
          }
        }
      }

      const rawChip = decRec.chip;
      const chip: FplChipCode | null =
        rawChip === "wildcard" ||
        rawChip === "freehit" ||
        rawChip === "bboost" ||
        rawChip === "3xc"
          ? rawChip
          : null;

      let lineup: PlannerLineupPlan | null = null;
      if (
        typeof decRec.lineup === "object" &&
        decRec.lineup !== null &&
        !Array.isArray(decRec.lineup)
      ) {
        const lRec = decRec.lineup as Record<string, unknown>;
        lineup = {
          starterIds: toIntList(lRec.starterIds),
          benchIds: toIntList(lRec.benchIds),
          captainId:
            typeof lRec.captainId === "number" && lRec.captainId > 0
              ? lRec.captainId
              : null,
          viceCaptainId:
            typeof lRec.viceCaptainId === "number" && lRec.viceCaptainId > 0
              ? lRec.viceCaptainId
              : null,
        };
      }

      decisions[String(gwNum)] = { transfers, chip, lineup };
    }
  }

  const sourceGw =
    typeof obj.sourceGw === "number" &&
    Number.isInteger(obj.sourceGw) &&
    obj.sourceGw >= 1 &&
    obj.sourceGw <= FPL_FINAL_GW
      ? obj.sourceGw
      : undefined;

  const recentTransfers: PlannerRecentTransfer[] = [];
  if (Array.isArray(obj.recentTransfers)) {
    for (const item of obj.recentTransfers) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.event === "number" &&
        Number.isInteger(rec.event) &&
        rec.event >= 1 &&
        rec.event <= FPL_FINAL_GW &&
        typeof rec.inId === "number" &&
        Number.isInteger(rec.inId) &&
        rec.inId > 0 &&
        typeof rec.outId === "number" &&
        Number.isInteger(rec.outId) &&
        rec.outId > 0
      ) {
        recentTransfers.push({
          event: rec.event,
          inId: rec.inId,
          outId: rec.outId,
          soldFor:
            typeof rec.soldFor === "number" && Number.isFinite(rec.soldFor)
              ? Math.trunc(rec.soldFor)
              : 0,
        });
      }
    }
  }

  return {
    version: 1,
    origin,
    sourceManagerId:
      typeof obj.sourceManagerId === "number" && obj.sourceManagerId > 0
        ? obj.sourceManagerId
        : null,
    sourceTeamName:
      typeof obj.sourceTeamName === "string" ? obj.sourceTeamName.slice(0, 80) : null,
    baseGw,
    ...(sourceGw !== undefined ? { sourceGw } : {}),
    ...(recentTransfers.length > 0 ? { recentTransfers } : {}),
    initialBank:
      typeof obj.initialBank === "number" && Number.isFinite(obj.initialBank)
        ? Math.trunc(obj.initialBank)
        : 0,
    initialFreeTransfers:
      typeof obj.initialFreeTransfers === "number"
        ? clampInt(obj.initialFreeTransfers, 1, FPL_MAX_FREE_TRANSFERS)
        : 1,
    bankOverride:
      typeof obj.bankOverride === "number" && Number.isFinite(obj.bankOverride)
        ? Math.trunc(obj.bankOverride)
        : null,
    ftOverride:
      typeof obj.ftOverride === "number" && Number.isFinite(obj.ftOverride)
        ? clampInt(obj.ftOverride, 1, FPL_MAX_FREE_TRANSFERS)
        : null,
    initialSquad,
    initialLineup,
    historicalChips,
    decisions,
  };
}

/**
 * Extracts all unique player IDs touched by a draft (for `SavedSquad.playerIds` GIN index).
 */
export function collectDraftPlayerIds(draft: PlannerDraftPayload): number[] {
  const set = new Set<number>();
  for (const m of draft.initialSquad) {
    if (m.id > 0) set.add(m.id);
  }
  for (const dec of Object.values(draft.decisions)) {
    for (const tr of dec.transfers) {
      if (tr.inId > 0) set.add(tr.inId);
    }
  }
  return Array.from(set);
}
