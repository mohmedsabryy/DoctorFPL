import { calculateSellingPrice } from "./planner-engine";
import type {
  DoctorPriceVerdictKind,
  DoctorPriceVerdictReasonKey,
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  PriceNightProjection,
  PriceOutDecisionKind,
  PriceOutSimulationResult,
  PriceOutStepPoint,
  PriceTacticalTag,
  PriceTimingBucket,
  SquadPlayerValueShield,
  SquadValueShieldStatus,
} from "./price-changes-types";

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

/**
 * Generates fallback UTC midnight deadlines (`00:00:00Z`) when official
 * `game_config.settings.price_change_deadlines` is temporarily absent.
 */
export function resolvePriceDeadlinesIso(
  rawDeadlines?: ReadonlyArray<string> | null,
  now = new Date()
): string[] {
  const valid = (rawDeadlines ?? [])
    .filter((iso) => typeof iso === "string" && Number.isFinite(Date.parse(iso)))
    .filter((iso) => Date.parse(iso) > now.getTime() - 60_000)
    .sort((a, b) => Date.parse(a) - Date.parse(b));

  if (valid.length >= 3) {
    return valid.slice(0, 3);
  }

  const out: string[] = [...valid];
  const baseUtc = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0
    )
  );
  let cursorMs =
    out.length > 0
      ? Date.parse(out[out.length - 1]!) + 24 * 60 * 60 * 1000
      : baseUtc.getTime();

  while (out.length < 3) {
    out.push(new Date(cursorMs).toISOString());
    cursorMs += 24 * 60 * 60 * 1000;
  }

  return out;
}

/**
 * Computes hourly progress velocity (`%/hr`) directly from official 3-night
 * FPL projections (`offset 1 - offset 0` over 24 hours).
 */
export function computeHourlyPercentSpeed(
  projections: ReadonlyArray<PriceNightProjection>
): number {
  const p0 = projections.find((p) => p.offset === 0);
  const p1 = projections.find((p) => p.offset === 1);
  const p2 = projections.find((p) => p.offset === 2);

  if (p0 && p1) {
    return round2((p1.projectedPercent - p0.projectedPercent) / 24);
  }
  if (p1 && p2) {
    return round2((p2.projectedPercent - p1.projectedPercent) / 24);
  }
  return 0;
}

/**
 * Estimates net transfers still required to trigger a ±100% change when a player
 * has active momentum toward the threshold. Uses the exact ratio between official
 * `price_change_hourly_rate` and `hourlyPercentSpeed` (`transfers per 1%`).
 */
export function estimateRemainingTransfersToTrigger(input: {
  priceChangePercent: number;
  hourlyTransferRate: number;
  hourlyPercentSpeed: number;
  lockedUntilIso: string | null;
}): number | null {
  if (input.lockedUntilIso) return null;

  const pct = input.priceChangePercent;
  const rate = input.hourlyTransferRate;
  const speed = input.hourlyPercentSpeed;

  if (!Number.isFinite(pct) || !Number.isFinite(rate) || !Number.isFinite(speed)) {
    return null;
  }

  if (Math.abs(pct) >= 100) return 0;

  // Need meaningful aligned movement toward either +100% or -100%
  const absSpeed = Math.abs(speed);
  const absRate = Math.abs(rate);
  if (absSpeed < 0.015 || absRate < 10) return null;
  if (Math.sign(rate) !== Math.sign(speed)) return null;

  const transfersPerOnePercent = absRate / absSpeed;
  if (!Number.isFinite(transfersPerOnePercent) || transfersPerOnePercent < 50) {
    return null;
  }

  // Distance to target threshold in the direction the player is moving
  const target = rate > 0 ? 100 : -100;
  const remainingPct = Math.abs(target - pct);
  if (remainingPct <= 0 || remainingPct > 180) return null;

  const est = Math.round((remainingPct * transfersPerOnePercent) / 100) * 100;
  return est > 0 ? est : null;
}

/**
 * Classifies when a player is projected to change price based on official
 * 3-night FPL projections & lock state.
 */
export function resolvePriceTimingBucket(input: {
  priceChangePercent: number;
  projections: ReadonlyArray<PriceNightProjection>;
  lockedUntilIso: string | null;
}): PriceTimingBucket {
  if (input.lockedUntilIso) return "locked";

  const p0 = input.projections.find((p) => p.offset === 0);
  const p1 = input.projections.find((p) => p.offset === 1);
  const p2 = input.projections.find((p) => p.offset === 2);

  const hitsTonight =
    Math.abs(input.priceChangePercent) >= 99.5 ||
    (p0 !== undefined &&
      (Math.abs(p0.likelihood) >= 4 || Math.abs(p0.projectedPercent) >= 96));
  if (hitsTonight) return "tonight";

  const hitsTomorrow =
    p1 !== undefined &&
    (Math.abs(p1.likelihood) >= 4 || Math.abs(p1.projectedPercent) >= 96);
  if (hitsTomorrow) return "tomorrow";

  const hitsDay2 =
    p2 !== undefined &&
    (Math.abs(p2.likelihood) >= 4 || Math.abs(p2.projectedPercent) >= 96);
  if (hitsDay2) return "day2";

  const activeWatch =
    Math.abs(input.priceChangePercent) >= 55 ||
    input.projections.some(
      (p) => Math.abs(p.likelihood) >= 3 && Math.abs(p.projectedPercent) >= 60
    );
  if (activeWatch) return "watch";

  return "stable";
}

/**
 * Exclusive DoctorFPL Smart Verdict combining live official FPL price pressure
 * with `DoctorFPL xPts 3.1`, Next-3 calibrated FDR, availability, and tactical
 * trajectory so managers spot bandwagon traps vs genuine value instantly.
 */
export function computeDoctorPriceVerdict(input: {
  priceChangePercent: number;
  peakLikelihood: number;
  lockedUntilIso: string | null;
  gwXpts: number;
  next3AvgFdr: number;
  status: string;
  chanceOfPlaying: number | null;
  positionId: number;
  tacticalTag: PriceTacticalTag;
}): {
  verdict: DoctorPriceVerdictKind;
  reasonKey: DoctorPriceVerdictReasonKey;
} {
  if (input.lockedUntilIso) {
    return { verdict: "locked_watch", reasonKey: "price_locked" };
  }

  const pct = input.priceChangePercent;
  const isRisingPressure = pct >= 45 || input.peakLikelihood >= 3;
  const isFallingPressure = pct <= -45 || input.peakLikelihood <= -3;

  if (!isRisingPressure && !isFallingPressure) {
    return { verdict: "neutral", reasonKey: "quiet_market" };
  }

  const isUnavailable =
    input.status !== "a" &&
    (input.chanceOfPlaying === null || input.chanceOfPlaying <= 50);
  const isDoubtful =
    input.status !== "a" &&
    input.chanceOfPlaying !== null &&
    input.chanceOfPlaying < 100;

  // Position-calibrated xPts baselines (GKP/DEF have lower raw xPts than MID/FWD)
  const strongXpts =
    input.positionId === 1 ? 3.9 : input.positionId === 2 ? 4.1 : 4.7;
  const weakXpts =
    input.positionId === 1 ? 2.6 : input.positionId === 2 ? 2.8 : 3.1;

  if (isRisingPressure && pct >= 0) {
    if (isUnavailable || input.tacticalTag === "dropped_risk") {
      return {
        verdict: "bandwagon_trap",
        reasonKey: "rotation_or_flag_trap",
      };
    }
    if (input.gwXpts >= strongXpts && input.next3AvgFdr <= 3.15) {
      return { verdict: "smart_buy", reasonKey: "strong_xpts_fixtures" };
    }
    if (input.gwXpts >= strongXpts + 0.65 && input.next3AvgFdr <= 3.55) {
      return { verdict: "smart_buy", reasonKey: "high_xpts_momentum" };
    }
    if (input.next3AvgFdr >= 3.65 && input.gwXpts < strongXpts + 0.5) {
      return { verdict: "bandwagon_trap", reasonKey: "tough_fixtures_trap" };
    }
    if (input.gwXpts <= weakXpts) {
      return { verdict: "bandwagon_trap", reasonKey: "low_xpts_hype" };
    }
    if (input.next3AvgFdr <= 3.1 && !isDoubtful) {
      return { verdict: "smart_buy", reasonKey: "strong_xpts_fixtures" };
    }
    return { verdict: "neutral", reasonKey: "quiet_market" };
  }

  // Falling pressure
  if (isUnavailable || input.tacticalTag === "dropped_risk") {
    return { verdict: "justified_sell", reasonKey: "injury_or_flag_sell" };
  }
  if (!isDoubtful && input.tacticalTag === "due_haul" && input.next3AvgFdr <= 3.4) {
    return { verdict: "hold_shield", reasonKey: "due_haul_hold" };
  }
  if (!isDoubtful && input.gwXpts >= strongXpts && input.next3AvgFdr <= 3.25) {
    return { verdict: "hold_shield", reasonKey: "nailed_good_fixtures" };
  }
  if (isDoubtful || input.gwXpts <= weakXpts || input.next3AvgFdr >= 3.55) {
    return {
      verdict: "justified_sell",
      reasonKey: isDoubtful ? "injury_or_flag_sell" : "cooling_tough_run",
    };
  }

  return { verdict: "neutral", reasonKey: "quiet_market" };
}

/**
 * Computes exact FPL 50%-profit Selling Price shield for a manager's 15-player
 * squad against live official price-change pressure.
 */
export function buildManagerSquadPriceShield(input: {
  managerId: number;
  managerName: string;
  teamName: string;
  overallRank: number | null;
  sourceGw: number;
  bankTenths: number;
  freeTransfers: number;
  starterIds: ReadonlySet<number>;
  squadPurchaseList: ReadonlyArray<{ playerId: number; purchasePrice: number }>;
  playerById: ReadonlyMap<number, PriceChangePlayerItem>;
}): ManagerSquadPriceShield {
  const players: SquadPlayerValueShield[] = [];
  let squadValueTenths = 0;
  let totalSellingValueTenths = 0;
  let totalSellableProfitTenths = 0;
  let atRiskCount = 0;
  let atRiskLossTenths = 0;
  let cushionProtectedCount = 0;
  let profitUnlockCount = 0;
  let profitUnlockGainTenths = 0;

  for (const item of input.squadPurchaseList) {
    const p = input.playerById.get(item.playerId);
    if (!p) continue;

    const purchasePrice = Math.max(30, Math.trunc(item.purchasePrice));
    const nowCost = Math.max(30, Math.trunc(p.nowCost));
    const sellingPrice = calculateSellingPrice(purchasePrice, nowCost);
    const sellingIfDrop = calculateSellingPrice(
      purchasePrice,
      Math.max(30, nowCost - 1)
    );
    const sellingIfRise = calculateSellingPrice(purchasePrice, nowCost + 1);

    const sellingDeltaIfDropsOne: -1 | 0 =
      sellingIfDrop < sellingPrice ? -1 : 0;
    const sellingDeltaIfRisesOne: 0 | 1 =
      sellingIfRise > sellingPrice ? 1 : 0;
    const dropCushionTenths: 0 | 1 = sellingDeltaIfDropsOne === 0 ? 1 : 0;
    const risesNeededToUnlock: 1 | 2 = sellingDeltaIfRisesOne === 1 ? 1 : 2;

    const storedProfitTenths = nowCost - purchasePrice;
    const sellableProfitTenths = sellingPrice - purchasePrice;

    const isFallingThreat =
      !p.lockedUntilIso &&
      (p.priceChangePercent <= -65 ||
        p.peakLikelihood <= -4 ||
        (p.timingBucket !== "stable" && p.priceChangePercent <= -55));

    const isRisingActive =
      !p.lockedUntilIso &&
      (p.priceChangePercent >= 65 ||
        p.peakLikelihood >= 4 ||
        (p.timingBucket !== "stable" && p.priceChangePercent >= 55));

    let shieldStatus: SquadValueShieldStatus = "stable";
    if (p.lockedUntilIso) {
      shieldStatus = "locked";
    } else if (isFallingThreat) {
      if (sellingDeltaIfDropsOne === -1) {
        shieldStatus = "danger_drop";
        atRiskCount += 1;
        atRiskLossTenths += 1;
      } else {
        shieldStatus = "cushion_safe";
        cushionProtectedCount += 1;
      }
    } else if (isRisingActive) {
      if (sellingDeltaIfRisesOne === 1) {
        shieldStatus = "profit_unlock";
        profitUnlockCount += 1;
        profitUnlockGainTenths += 1;
      } else {
        shieldStatus = "rising_building";
      }
    }

    squadValueTenths += nowCost;
    totalSellingValueTenths += sellingPrice;
    totalSellableProfitTenths += Math.max(0, sellableProfitTenths);

    players.push({
      playerId: item.playerId,
      isStarter: input.starterIds.has(item.playerId),
      purchasePrice,
      nowCost,
      sellingPrice,
      storedProfitTenths,
      sellableProfitTenths,
      dropCushionTenths,
      sellingDeltaIfDropsOne,
      sellingDeltaIfRisesOne,
      risesNeededToUnlock,
      shieldStatus,
    });
  }

  // Sort squad players by urgency: danger_drop -> profit_unlock -> cushion_safe -> rising_building -> locked -> stable
  const rankOrder: Record<SquadValueShieldStatus, number> = {
    danger_drop: 0,
    profit_unlock: 1,
    cushion_safe: 2,
    rising_building: 3,
    locked: 4,
    stable: 5,
  };

  players.sort((a, b) => {
    const rDiff = rankOrder[a.shieldStatus] - rankOrder[b.shieldStatus];
    if (rDiff !== 0) return rDiff;
    const pa = input.playerById.get(a.playerId);
    const pb = input.playerById.get(b.playerId);
    return (
      Math.abs(pb?.priceChangePercent ?? 0) -
      Math.abs(pa?.priceChangePercent ?? 0)
    );
  });

  return {
    managerId: input.managerId,
    managerName: input.managerName,
    teamName: input.teamName,
    overallRank: input.overallRank,
    sourceGw: input.sourceGw,
    bankTenths: input.bankTenths,
    freeTransfers: input.freeTransfers,
    squadValueTenths,
    totalSellingValueTenths,
    totalSellableProfitTenths,
    atRiskCount,
    atRiskLossTenths,
    cushionProtectedCount,
    profitUnlockCount,
    profitUnlockGainTenths,
    players,
  };
}

function firstTriggerOffsetForDirection(
  player: PriceChangePlayerItem,
  direction: "rise" | "fall"
): number | null {
  if (player.lockedUntilIso) return null;
  for (const offset of [0, 1, 2] as const) {
    const proj = player.projections.find((p) => p.offset === offset);
    if (!proj) continue;
    if (direction === "rise") {
      if (
        proj.likelihood >= 4 ||
        proj.projectedPercent >= 96 ||
        (offset === 0 && player.priceChangePercent >= 99.5)
      ) {
        return offset;
      }
    } else {
      if (
        proj.likelihood <= -4 ||
        proj.projectedPercent <= -96 ||
        (offset === 0 && player.priceChangePercent <= -99.5)
      ) {
        return offset;
      }
    }
  }
  return null;
}

/**
 * Interactive 3-Night "Price-Out Guard" Simulator:
 * Calculates exact transfer budget margin right now, tonight, tomorrow, and
 * +2 days while honoring FPL's 50% selling-price profit cushion for owned players.
 */
export function simulatePriceOutGuard(input: {
  sellPlayer: PriceChangePlayerItem;
  buyPlayer: PriceChangePlayerItem;
  bankTenths: number;
  ownedPurchasePrice?: number | null;
  deadlinesIso: ReadonlyArray<string>;
}): PriceOutSimulationResult {
  const safeBank = Math.trunc(input.bankTenths);
  const ownedPurchase =
    typeof input.ownedPurchasePrice === "number" && input.ownedPurchasePrice > 0
      ? Math.trunc(input.ownedPurchasePrice)
      : null;

  const sellFallOffset = firstTriggerOffsetForDirection(input.sellPlayer, "fall");
  const sellRiseOffset = firstTriggerOffsetForDirection(input.sellPlayer, "rise");
  const buyRiseOffset = firstTriggerOffsetForDirection(input.buyPlayer, "rise");
  const buyFallOffset = firstTriggerOffsetForDirection(input.buyPlayer, "fall");

  const effectiveSell = (nowCost: number) =>
    ownedPurchase !== null
      ? calculateSellingPrice(ownedPurchase, nowCost)
      : nowCost;

  const nowSellEff = effectiveSell(input.sellPlayer.nowCost);
  const nowMargin = safeBank + nowSellEff - input.buyPlayer.nowCost;

  const steps: PriceOutStepPoint[] = [
    {
      stepKey: "now",
      deadlineIso: null,
      sellNowCost: input.sellPlayer.nowCost,
      sellEffectivePrice: nowSellEff,
      buyCost: input.buyPlayer.nowCost,
      marginTenths: nowMargin,
      affordable: nowMargin >= 0,
      sellDropped: false,
      buyRose: false,
      sellCushionSaved: false,
    },
  ];

  const stepKeys = ["tonight", "tomorrow", "day2"] as const;

  for (let offset = 0; offset < 3; offset += 1) {
    const sellDropped = sellFallOffset !== null && offset >= sellFallOffset;
    const sellRose = sellRiseOffset !== null && offset >= sellRiseOffset;
    const buyRose = buyRiseOffset !== null && offset >= buyRiseOffset;
    const buyFell = buyFallOffset !== null && offset >= buyFallOffset;

    const simSellNow =
      input.sellPlayer.nowCost - (sellDropped ? 1 : 0) + (sellRose ? 1 : 0);
    const simBuyNow =
      input.buyPlayer.nowCost + (buyRose ? 1 : 0) - (buyFell ? 1 : 0);

    const simSellEff = effectiveSell(simSellNow);
    const margin = safeBank + simSellEff - simBuyNow;
    const sellCushionSaved = sellDropped && simSellEff === nowSellEff;

    steps.push({
      stepKey: stepKeys[offset]!,
      deadlineIso: input.deadlinesIso[offset] ?? null,
      sellNowCost: simSellNow,
      sellEffectivePrice: simSellEff,
      buyCost: simBuyNow,
      marginTenths: margin,
      affordable: margin >= 0,
      sellDropped,
      buyRose,
      sellCushionSaved,
    });
  }

  const margins = steps.map((s) => s.marginTenths);
  const worstMarginTenths = Math.min(...margins);
  const bestMarginTenths = Math.max(...margins);

  let decision: PriceOutDecisionKind = "safe_to_wait";
  if (nowMargin < 0) {
    decision = "already_unaffordable";
  } else if (!steps[1]!.affordable) {
    decision = "act_tonight";
  } else if (!steps[2]!.affordable) {
    decision = "act_tomorrow";
  } else if (!steps[3]!.affordable) {
    decision = "act_day2";
  } else if (steps[3]!.marginTenths > nowMargin) {
    decision = "wait_gets_cheaper";
  }

  return {
    decision,
    sellPurchasePrice: ownedPurchase,
    sellIsOwned: ownedPurchase !== null,
    nowMarginTenths: nowMargin,
    worstMarginTenths,
    bestMarginTenths,
    steps,
  };
}

/**
 * Formats tenths (`57` -> `£5.7m`). Always LTR-safe.
 */
export function formatTenthsPrice(tenths: number): string {
  const safe = Number.isFinite(tenths) ? tenths : 0;
  return `£${(safe / 10).toFixed(1)}m`;
}

/**
 * Formats signed tenths delta (`+1` -> `+£0.1m`, `-2` -> `-£0.2m`, `0` -> `£0.0m`).
 */
export function formatSignedTenthsPrice(tenths: number): string {
  const safe = Number.isFinite(tenths) ? tenths : 0;
  const abs = Math.abs(safe / 10).toFixed(1);
  if (safe > 0) return `+£${abs}m`;
  if (safe < 0) return `-£${abs}m`;
  return `£0.0m`;
}

export function computeMarketTemperature(
  players: ReadonlyArray<
    Pick<PriceChangePlayerItem, "priceChangePercent" | "hourlyTransferRate">
  >
): {
  marketTemperature: number;
  velocityRisersTotal: number;
  velocityFallersTotal: number;
} {
  let buyVelocity = 0;
  let sellVelocity = 0;

  for (const p of players) {
    if (p.hourlyTransferRate > 0) {
      buyVelocity += p.hourlyTransferRate;
    } else if (p.hourlyTransferRate < 0) {
      sellVelocity += Math.abs(p.hourlyTransferRate);
    }
  }

  const total = buyVelocity + sellVelocity;
  const temperature =
    total > 0 ? Math.round(((buyVelocity - sellVelocity) / total) * 100) : 0;

  return {
    marketTemperature: round1(temperature),
    velocityRisersTotal: Math.round(buyVelocity),
    velocityFallersTotal: Math.round(sellVelocity),
  };
}
