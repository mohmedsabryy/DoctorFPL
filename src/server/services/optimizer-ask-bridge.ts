import type {
  DoctorSuggestBundleResponse,
  OptimizerChipCode,
  OptimizerChipMode,
  OptimizerTransferReasonCode,
} from "@/lib/optimizer-types";
import {
  computeDoctorSuggest,
  getRemainingFreeTransfers,
} from "@/lib/planner-engine";
import type {
  DoctorComboPlan,
  DoctorSuggestReport,
  DoctorTransferLeg,
  DoctorUserConstraints,
  PlannerDataset,
  PlannerNextGwSlot,
  PlannerRecentTransfer,
  ResolvedPlannerGwState,
  SmartUpgradeReasonKind,
} from "@/lib/planner-types";
import type { FplChipCode } from "@/lib/profile";
import { callDoctorSuggestBundle } from "@/server/services/optimizer-client";

function mapOptimizerReasonToSmartKind(
  code: OptimizerTransferReasonCode
): SmartUpgradeReasonKind {
  switch (code) {
    case "funding_enabler":
      return "funding_enabler";
    case "injury_replacement":
      return "fix_injury";
    case "blank_gw_cover":
      return "fix_blank";
    case "double_gw_target":
      return "dgw_target";
    case "captaincy_upgrade":
      return "captain_upgrade";
    case "clean_sheet_odds":
      return "odds_clean_sheet";
    case "goal_threat_odds":
      return "odds_goal_threat";
    case "fixture_swing":
      return "fixture_swing";
    case "elite_consensus_buy":
      return "rising_trend";
    case "starter_upgrade":
    default:
      return "starter_upgrade";
  }
}

function mapOptimizerVerdict(
  bundle: DoctorSuggestBundleResponse,
  base: DoctorSuggestReport
): DoctorSuggestReport["verdictKind"] {
  const v = bundle.suggest.verdict_code;
  if (v === "balance_budget") return "balance_budget";
  if (v === "roll_for_flexibility" || v === "hold_no_hit") return "roll_ft";
  if (v === "worth_the_hit" || v === "emergency_hit") return "take_hit";
  if (v === "wildcard_rebuild" || v === "free_hit_rebuild") return "chip_active";
  if (
    bundle.chips.recommended_chip === "wildcard" ||
    bundle.chips.recommended_chip === "free_hit"
  ) {
    return "crisis_chip";
  }
  if (v === "burn_guard_use_ft" && bundle.suggest.transfers_count === 0) {
    return "max_ft_use";
  }
  if (bundle.suggest.transfers_count > 0) return "use_ft";
  return base.verdictKind;
}

/**
 * Unified Server-Side Doctor Suggest bridge for Ask Doctor (`ask-tools.ts`).
 * Calls the authoritative Python FastAPI HiGHS MILP microservice first (single source of
 * truth shared with the Team Planner UI), and falls back cleanly to `computeDoctorSuggest`
 * only if the Python service is momentarily offline.
 */
export async function computeUnifiedDoctorSuggestForAsk(params: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  horizonGws?: number;
  isFreeSetupGw?: boolean;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>;
  userConstraints?: DoctorUserConstraints;
}): Promise<DoctorSuggestReport> {
  const base = computeDoctorSuggest(params);
  if (!params.gwState.isCompleteSquad) return base;

  const { gwState, dataset, userConstraints } = params;
  const availableChips: OptimizerChipCode[] = [];
  if (
    gwState.chips.wildcard?.status === "available" ||
    gwState.chips.wildcard?.status === "active"
  ) {
    availableChips.push("wildcard");
  }
  if (
    gwState.chips.freehit?.status === "available" ||
    gwState.chips.freehit?.status === "active"
  ) {
    availableChips.push("free_hit");
  }
  if (
    gwState.chips.bboost?.status === "available" ||
    gwState.chips.bboost?.status === "active"
  ) {
    availableChips.push("bench_boost");
  }
  if (
    gwState.chips["3xc"]?.status === "available" ||
    gwState.chips["3xc"]?.status === "active"
  ) {
    availableChips.push("triple_captain");
  }

  const chipMode: OptimizerChipMode =
    gwState.activeChip === "wildcard"
      ? "wildcard"
      : gwState.activeChip === "freehit"
        ? "free_hit"
        : gwState.activeChip === "bboost"
          ? "bench_boost"
          : gwState.activeChip === "3xc"
            ? "triple_captain"
            : "none";

  let bundle: DoctorSuggestBundleResponse;
  try {
    bundle = await callDoctorSuggestBundle({
      squad: gwState.squad.map((s) => ({
        player_id: s.player.id,
        selling_price: s.sellingPrice,
      })),
      bank: gwState.bankTenths,
      freeTransfers: Math.max(
        0,
        Math.min(5, getRemainingFreeTransfers(gwState))
      ),
      availableChips,
      gw: gwState.gameweekId,
      chipMode,
      lockedPlayerIds: [...(userConstraints?.lockedPlayerIds ?? [])],
      excludedPlayerIds: [...(userConstraints?.excludedPlayerIds ?? [])],
    });
  } catch {
    return base;
  }

  const squadById = new Map(gwState.squad.map((s) => [s.player.id, s]));
  const playerById = new Map(dataset.players.map((p) => [p.id, p]));
  const legs: DoctorTransferLeg[] = [];
  const horizonGws = bundle.suggest.horizon_gws;
  const buildSlots = (teamId: number): PlannerNextGwSlot[] =>
    horizonGws.slice(0, 5).map((g) => ({
      gameweekId: g,
      fixtures: dataset.teamFixtures[teamId]?.[g] ?? [],
    }));

  for (const leg of bundle.suggest.transfers) {
    const outNode = squadById.get(leg.out_player.player_id);
    const inPlayer = playerById.get(leg.in_player.player_id);
    if (!outNode || !inPlayer) continue;
    legs.push({
      outPlayer: outNode,
      inPlayer,
      outSellingPrice: leg.out_selling_price,
      inCost: leg.in_cost,
      priceDeltaTenths: leg.in_cost - leg.out_selling_price,
      outGwXpts: leg.out_player.gw_xp,
      inGwXpts: leg.in_player.gw_xp,
      outHorizonXpts: leg.out_player.weighted_5gw_xp,
      inHorizonXpts: leg.in_player.weighted_5gw_xp,
      outHorizonSlots: buildSlots(outNode.player.team.id),
      inHorizonSlots: buildSlots(inPlayer.team.id),
      reasonKind: mapOptimizerReasonToSmartKind(leg.reason_code),
    });
  }

  const hasFundingLeg = legs.some((l) => l.reasonKind === "funding_enabler");
  const comboPlans: DoctorComboPlan[] =
    legs.length > 0
      ? [
          {
            id: `py-highs-${bundle.suggest.gw}-${legs.map((l) => `${l.outPlayer.player.id}-${l.inPlayer.id}`).join("_")}`,
            planKind: hasFundingLeg ? "funding_combo" : "primary_optimal",
            legs,
            movesCount: bundle.suggest.transfers_count,
            extraHitCost: bundle.suggest.hit_cost,
            bankAfterTenths: bundle.suggest.remaining_bank,
            gwXiNetGain: bundle.suggest.gw1_net_gain,
            horizonXiNetGain: bundle.suggest.weighted_5gw_net_gain,
            horizonGwsCount: Math.max(1, bundle.suggest.horizon_gws.length),
            freeTransfersNextGw: bundle.suggest.free_transfers_after,
          },
        ]
      : [];

  const recChip: FplChipCode | null =
    bundle.chips.recommended_chip === "wildcard"
      ? "wildcard"
      : bundle.chips.recommended_chip === "free_hit"
        ? "freehit"
        : bundle.chips.recommended_chip === "bench_boost"
          ? "bboost"
          : bundle.chips.recommended_chip === "triple_captain"
            ? "3xc"
            : null;

  return {
    ...base,
    horizonGwsCount: Math.max(1, bundle.suggest.horizon_gws.length),
    verdictKind: mapOptimizerVerdict(bundle, base),
    recommendedChipCode: recChip,
    comboPlans,
    ftRemaining: bundle.suggest.free_transfers_before,
    nextGwFtIfRoll: Math.min(5, bundle.suggest.free_transfers_before + 1),
  };
}
