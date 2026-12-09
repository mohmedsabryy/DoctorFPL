import type { NextFixture } from "./player-types";

export type PriceNightProjection = {
  offset: 0 | 1 | 2;
  deadlineIso: string;
  projectedPercent: number;
  /** Official FPL likelihood tier: -5 (very likely fall) .. +5 (very likely rise). */
  likelihood: number;
};

export type PriceTimingBucket =
  | "tonight"
  | "tomorrow"
  | "day2"
  | "watch"
  | "locked"
  | "stable";

export type DoctorPriceVerdictKind =
  | "smart_buy"
  | "bandwagon_trap"
  | "hold_shield"
  | "justified_sell"
  | "locked_watch"
  | "neutral";

export type DoctorPriceVerdictReasonKey =
  | "strong_xpts_fixtures"
  | "high_xpts_momentum"
  | "tough_fixtures_trap"
  | "low_xpts_hype"
  | "rotation_or_flag_trap"
  | "due_haul_hold"
  | "nailed_good_fixtures"
  | "injury_or_flag_sell"
  | "cooling_tough_run"
  | "price_locked"
  | "quiet_market";

export type PriceTacticalTag =
  | "oop"
  | "defcon"
  | "due_haul"
  | "dropped_risk"
  | "returning"
  | null;

export type PriceChangePlayerItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  fullName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  teamName: string;
  teamNameAr: string | null;
  positionId: number;
  positionShort: string;

  /** Current price in tenths (£0.1m), e.g. 57 = £5.7m. */
  nowCost: number;
  /** GW1 / starting price in tenths. */
  startCost: number;
  /** Net price change this Gameweek in tenths (+1, -1, 0). */
  costChangeEvent: number;
  /** Net price change since start of season in tenths. */
  costChangeStart: number;

  /** Official live FPL progress percentage (-100..+100+). */
  priceChangePercent: number;
  /** Official live FPL net transfers per hour. */
  hourlyTransferRate: number;
  /** Derived official progress speed in % per hour (from 3-night projections). */
  hourlyPercentSpeed: number;
  /**
   * Estimated net transfers still needed to cross ±100% when moving toward
   * threshold; null if already crossed, locked, or moving opposite/stalled.
   */
  estimatedTransfersLeft: number | null;

  projections: PriceNightProjection[];
  tonightLikelihood: number;
  /** Strongest signed likelihood across the 3-night horizon (-5..+5). */
  peakLikelihood: number;
  timingBucket: PriceTimingBucket;
  lockedUntilIso: string | null;
  isCalibrating: boolean;

  transfersInEvent: number;
  transfersOutEvent: number;
  netTransfersEvent: number;
  selectedByPercent: number;

  status: string;
  chanceOfPlaying: number | null;
  news: string | null;

  totalPoints: number;
  form: number;
  gwXpts: number;
  xptsGwId: number;
  next3Fixtures: NextFixture[];
  next3AvgFdr: number;

  verdict: DoctorPriceVerdictKind;
  verdictReasonKey: DoctorPriceVerdictReasonKey;
  tacticalTag: PriceTacticalTag;
};

export type PriceChangeTeamOption = {
  id: number;
  code: number;
  shortName: string;
  name: string;
  nameAr: string | null;
};

export type PriceHistoryEventDto = {
  id: string;
  playerId: number;
  changeDate: string; // YYYY-MM-DD UTC
  gameweekId: number | null;
  oldCost: number;
  newCost: number;
  delta: number;
};

export type PriceChangesMarketSummary = {
  likelyRisersTonight: number;
  likelyFallersTonight: number;
  possibleRisers3d: number;
  possibleFallers3d: number;
  lockedCount: number;
  movedThisGwCount: number;
  /** -100 (heavy sell-off) .. +100 (heavy buying surge) across active movers. */
  marketTemperature: number;
  /** Top 6 rising vs top 6 falling hourly net transfer velocity for visual chart. */
  velocityRisersTotal: number;
  velocityFallersTotal: number;
};

export type PriceChangesBoardData = {
  fetchedAtIso: string;
  source: "live_fpl" | "db_fallback";
  activeGw: number;
  nextGw: number;
  deadlinesIso: string[];
  nextDeadlineIso: string;
  summary: PriceChangesMarketSummary;
  players: PriceChangePlayerItem[];
  teams: PriceChangeTeamOption[];
  historyEvents: PriceHistoryEventDto[];
  historyDates: string[];
};

export type SquadValueShieldStatus =
  | "danger_drop"
  | "cushion_safe"
  | "profit_unlock"
  | "rising_building"
  | "locked"
  | "stable";

export type SquadPlayerValueShield = {
  playerId: number;
  isStarter: boolean;
  purchasePrice: number;
  nowCost: number;
  sellingPrice: number;
  /** nowCost - purchasePrice in tenths. */
  storedProfitTenths: number;
  /** sellingPrice - purchasePrice in tenths. */
  sellableProfitTenths: number;
  /**
   * 1 if an odd stored profit absorbs a £0.1m price drop with £0.0m real selling loss,
   * 0 if a £0.1m drop cuts selling price immediately.
   */
  dropCushionTenths: 0 | 1;
  /** Real selling price delta if player drops £0.1m (-1 or 0). */
  sellingDeltaIfDropsOne: -1 | 0;
  /** Real selling price delta if player rises £0.1m (+1 or 0). */
  sellingDeltaIfRisesOne: 0 | 1;
  /** How many £0.1m rises needed to unlock the next +£0.1m selling value (1 or 2). */
  risesNeededToUnlock: 1 | 2;
  shieldStatus: SquadValueShieldStatus;
};

export type ManagerSquadPriceShield = {
  managerId: number;
  managerName: string;
  teamName: string;
  overallRank: number | null;
  sourceGw: number;
  bankTenths: number;
  freeTransfers: number;
  squadValueTenths: number;
  totalSellingValueTenths: number;
  totalSellableProfitTenths: number;
  atRiskCount: number;
  atRiskLossTenths: number;
  cushionProtectedCount: number;
  profitUnlockCount: number;
  profitUnlockGainTenths: number;
  players: SquadPlayerValueShield[];
};

export type PriceOutStepPoint = {
  stepKey: "now" | "tonight" | "tomorrow" | "day2";
  deadlineIso: string | null;
  sellNowCost: number;
  sellEffectivePrice: number;
  buyCost: number;
  marginTenths: number;
  affordable: boolean;
  sellDropped: boolean;
  buyRose: boolean;
  sellCushionSaved: boolean;
};

export type PriceOutDecisionKind =
  | "act_tonight"
  | "act_tomorrow"
  | "act_day2"
  | "safe_to_wait"
  | "wait_gets_cheaper"
  | "already_unaffordable";

export type PriceOutSimulationResult = {
  decision: PriceOutDecisionKind;
  sellPurchasePrice: number | null;
  sellIsOwned: boolean;
  nowMarginTenths: number;
  worstMarginTenths: number;
  bestMarginTenths: number;
  steps: PriceOutStepPoint[];
};
