import {
  computeCaptaincyAdvice,
  computeHoldShieldTip,
  evaluateSquadGwProjection,
  FPL_FINAL_GW,
  FPL_HIT_COST,
  FPL_MAX_FREE_TRANSFERS,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  isIncomingScheduleTrap,
} from "./planner-engine";
import { FPL_SQUAD_SIZE } from "./fpl-rules";
import {
  analyzeSquadXray,
  isHeadToHeadHomeToAwaySwap,
} from "./squad-xray";
import type {
  DoctorComboPlan,
  DoctorMilpGwMove,
  DoctorMilpGwStep,
  DoctorMilpSummary,
  DoctorStrategyStyle,
  DoctorSuggestReport,
  DoctorTransferLeg,
  DoctorUserConstraints,
  PlannerDataset,
  PlannerNextGwSlot,
  PlannerPlayer,
  PlannerRecentTransfer,
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
  SmartUpgradeReasonKind,
  SquadXraySummary,
} from "./planner-types";
import type { FplChipCode } from "./profile";

/**
 * Pure client-safe MILP hydrator, Post-MILP Sanity Gate & Squad X-Ray Bridge
 * (`src/lib/milp-client-bridge.ts`).
 *
 * Keeps the 1.5MB `highs` WebAssembly binary strictly on the server while guaranteeing
 * that every recommended GW0 move passes the exact same 15-player Squad X-Ray,
 * Head-to-Head, Buy-Window, Bench-Fodder, and Tiered-Roll discipline across both
 * `/planner` and `/ask`.
 */

export type SerializedMilpPayload = {
  solver: "highs_milp";
  status: "Optimal" | "Feasible";
  solveMs: number;
  horizonGws: number[];
  style: DoctorStrategyStyle;
  totalHorizonXiNetGain: number;
  immediateGwNetGain: number;
  roadmap: Array<{
    gameweekId: number;
    freeTransfersBefore: number;
    freeTransfersAfter: number;
    hitsTaken: number;
    bankAfterTenths: number;
    projectedXiXpts: number;
    captainId: number | null;
    captainName: string | null;
    moves: Array<{
      outId: number;
      inId: number;
      outSellingPrice: number;
      inCost: number;
      gwXptsGain: number;
      horizonXptsGain: number;
    }>;
  }>;
};

function round1(val: number): number {
  return Number.isFinite(val) ? Math.round(val * 10) / 10 : 0;
}

function getClubGwSlotsRange(
  teamFixtures: PlannerDataset["teamFixtures"],
  teamId: number,
  startGw: number,
  count: number
): PlannerNextGwSlot[] {
  const out: PlannerNextGwSlot[] = [];
  for (let i = 0; i < count && startGw + i <= FPL_FINAL_GW; i += 1) {
    const g = startGw + i;
    out.push({
      gameweekId: g,
      fixtures: teamFixtures[teamId]?.[g] ?? [],
    });
  }
  return out;
}

function inferMilpLegReason(
  outNode: ResolvedSquadPlayer,
  inPlayer: PlannerPlayer,
  allMoves: ReadonlyArray<DoctorMilpGwMove>,
  gw: number,
  captainId: number | null,
  teamFixtures: PlannerDataset["teamFixtures"]
): SmartUpgradeReasonKind {
  if (
    outNode.isFlaggedOut ||
    (outNode.isDoubtful && (outNode.player.chanceOfPlaying ?? 75) <= 50)
  ) {
    return "fix_injury";
  }
  if (outNode.gwFixtures.length === 0) return "fix_blank";
  if (outNode.gwXpts < 1.4) return "fix_non_playing";
  if (captainId === inPlayer.id && getPlayerGwXpts(inPlayer, gw) >= 6.0) {
    return "captain_upgrade";
  }
  if ((teamFixtures[inPlayer.team.id]?.[gw]?.length ?? 0) >= 2) return "dgw_target";

  // Only label `funding_enabler` when cash freed ACTUALLY funds a pricier companion move
  // AND the incoming player isn't primarily a massive points upgrade on their own!
  const freesCash = inPlayer.nowCost <= outNode.sellingPrice - 6;
  const companionSpendsCash = allMoves.some(
    (other) =>
      other.outPlayer.id !== outNode.player.id &&
      other.inCost > other.outSellingPrice + 4
  );
  const thisMove = allMoves.find((m) => m.outPlayer.id === outNode.player.id);
  if (freesCash && companionSpendsCash && (thisMove?.horizonXptsGain ?? 0) < 3.5) {
    return "funding_enabler";
  }

  if (inPlayer.position.id === 2 && inPlayer.tacticalProfile?.isOopAttacker) {
    return "oop_attacker";
  }
  if (inPlayer.position.id === 2 && inPlayer.tacticalProfile?.isDefconMonster) {
    return "defcon_floor";
  }
  if (
    outNode.player.rotationRiskByGw?.[gw] === "high" ||
    outNode.player.rotationRiskByGw?.[gw] === "medium"
  ) {
    return "nailed_upgrade";
  }
  if (
    inPlayer.tacticalProfile?.isClubTalisman &&
    getPlayerGwXpts(inPlayer, gw) >= 5.2
  ) {
    return "talisman_edge";
  }
  if (inPlayer.tacticalProfile?.formState === "surging") return "rising_trend";
  return "starter_upgrade";
}

export function hydrateSerializedMilp(
  raw: SerializedMilpPayload,
  dataset: PlannerDataset
): DoctorMilpSummary | null {
  const playerById = new Map(dataset.players.map((p) => [p.id, p]));
  const roadmap: DoctorMilpGwStep[] = [];

  for (const step of raw.roadmap) {
    const moves: DoctorMilpGwMove[] = [];
    for (const mv of step.moves) {
      const outP = playerById.get(mv.outId);
      const inP = playerById.get(mv.inId);
      if (!outP || !inP) continue;
      moves.push({
        outPlayer: outP,
        inPlayer: inP,
        outSellingPrice: mv.outSellingPrice,
        inCost: mv.inCost,
        gwXptsGain: mv.gwXptsGain,
        horizonXptsGain: mv.horizonXptsGain,
      });
    }
    roadmap.push({
      gameweekId: step.gameweekId,
      freeTransfersBefore: step.freeTransfersBefore,
      freeTransfersAfter: step.freeTransfersAfter,
      hitsTaken: step.hitsTaken,
      bankAfterTenths: step.bankAfterTenths,
      projectedXiXpts: step.projectedXiXpts,
      captainId: step.captainId,
      captainName: step.captainName,
      moves,
    });
  }

  if (roadmap.length === 0) return null;
  return {
    solver: raw.solver,
    status: raw.status,
    solveMs: raw.solveMs,
    horizonGws: raw.horizonGws,
    style: raw.style,
    totalHorizonXiNetGain: raw.totalHorizonXiNetGain,
    immediateGwNetGain: raw.immediateGwNetGain,
    roadmap,
  };
}

/**
 * Post-MILP Tactical Sanity Gate: verifies that a proposed GW0 move set passes
 * every non-negotiable FPL discipline rule (no H2H home->away swap, no bench-fodder
 * waste, no schedule trap entry, no negative-GW0 early buy on healthy players, and
 * clears the X-Ray-calibrated Roll threshold).
 */
function passesPostMilpSanityGate({
  moves,
  gw0,
  gwXiNetGain,
  horizonXiNetGain,
  extraHitCost,
  ftRemaining,
  xray,
  dataset,
  plannedChipsByGw,
  isBbActiveOrNext,
}: {
  moves: ReadonlyArray<DoctorMilpGwMove>;
  gw0: number;
  gwXiNetGain: number;
  horizonXiNetGain: number;
  extraHitCost: number;
  ftRemaining: number;
  xray: SquadXraySummary;
  dataset: PlannerDataset;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  isBbActiveOrNext: boolean;
}): boolean {
  if (moves.length === 0) return true;

  const xrayById = new Map(xray.players.map((r) => [r.node.player.id, r]));
  let fixesUrgent = false;
  let sellsProtected = false;
  let sellsCoreLock = false;

  for (const mv of moves) {
    const outXr = xrayById.get(mv.outPlayer.id);
    if (outXr?.verdict === "urgent_sell") fixesUrgent = true;
    if (outXr?.verdict === "core_lock") sellsCoreLock = true;
    if (outXr?.protectedFromCasualSell) sellsProtected = true;

    // 1. Block wasteful bench-fodder swaps outside BB UNLESS the bundle genuinely upgrades
    //    the Starting XI (e.g., Palmer->Barnes + dead fodder -> Calvert-Lewin for +14.2 xP!)
    if (
      !isBbActiveOrNext &&
      outXr?.slotRole === "bench_fodder" &&
      (horizonXiNetGain < 4.5 || gwXiNetGain < 1.0)
    ) {
      return false;
    }

    // 2. Never sell a fit HOME player to buy their AWAY opponent in the exact same match
    if (
      outXr?.verdict !== "urgent_sell" &&
      isHeadToHeadHomeToAwaySwap({
        outPlayer: mv.outPlayer,
        inPlayer: mv.inPlayer,
        gw: gw0,
        teamFixtures: dataset.teamFixtures,
      })
    ) {
      return false;
    }

    // 3. Never buy directly into an indisputable 2-GW schedule trap
    if (
      isIncomingScheduleTrap({
        player: mv.inPlayer,
        gw: gw0,
        isFreeHit: false,
        teamFixtures: dataset.teamFixtures,
        clubHealthByTeamId: dataset.clubHealthByTeamId,
        plannedChipsByGw,
      })
    ) {
      return false;
    }
  }

  // 4. Never liquidate an untouchable Core Lock without a truly massive jump
  if (sellsCoreLock && horizonXiNetGain < 4.5) {
    return false;
  }

  // 5. Never make a single non-urgent move that LOSES immediate GW0 points — wait 1 GW instead!
  if (!fixesUrgent && moves.length === 1 && gwXiNetGain < -0.25) {
    return false;
  }

  // 6. Paid hits require real multi-GW payback unless fixing urgent fires
  if (extraHitCost > 0) {
    const minHitNet = fixesUrgent ? 1.5 : 3.2;
    if (horizonXiNetGain < minHitNet) return false;
  }

  // 7. At 5 FT (cap) or GW38 finale, any net-positive clean upgrade is allowed
  if (ftRemaining >= FPL_MAX_FREE_TRANSFERS || gw0 >= FPL_FINAL_GW) {
    return horizonXiNetGain >= 0.4 || gwXiNetGain >= 0.3;
  }

  // 8. X-Ray-calibrated Roll FT discipline:
  //    - Healthy squad (0 urgent & 0 sell candidates): require decisive gain to spend FT
  //    - Selling a protected hold_now asset: require strong gain + positive GW0 impact
  //    - Fixing a sell_candidate: clean moderate bar
  if (fixesUrgent) {
    return horizonXiNetGain >= 0.5 || gwXiNetGain >= 0.5;
  }
  if (sellsProtected) {
    return horizonXiNetGain >= 3.0 && gwXiNetGain >= 0.2;
  }
  if (xray.squadIsHealthyToRoll) {
    const healthyBar = ftRemaining <= 1 ? 2.6 : ftRemaining === 2 ? 2.0 : 1.5;
    return horizonXiNetGain >= healthyBar && gwXiNetGain >= 0;
  }
  const normalBar = ftRemaining <= 1 ? 1.5 : 1.1;
  return horizonXiNetGain >= normalBar && gwXiNetGain >= -0.2;
}

export function mergeMilpIntoDoctorReport({
  baseReport,
  milp,
  gwState,
  dataset,
  isFreeSetupGw = false,
  plannedChipsByGw,
  recentTransfers,
  userConstraints,
}: {
  baseReport: DoctorSuggestReport;
  milp: DoctorMilpSummary | null;
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>;
  userConstraints?: DoctorUserConstraints;
}): DoctorSuggestReport {
  const squadXray: SquadXraySummary | null = gwState.isCompleteSquad
    ? (baseReport.squadXray ??
      analyzeSquadXray({
        gwState,
        dataset,
        isFreeSetupGw,
        horizonGws: baseReport.horizonGwsCount,
        plannedChipsByGw,
        recentTransfers,
        userConstraints,
        includeReplacements: true,
      }))
    : null;

  if (!milp || milp.roadmap.length === 0 || !gwState.isCompleteSquad) {
    return squadXray ? { ...baseReport, squadXray } : baseReport;
  }

  const gw0 = gwState.gameweekId;
  const step0 = milp.roadmap[0]!;
  if (step0.gameweekId !== gw0) {
    return squadXray ? { ...baseReport, squadXray } : baseReport;
  }

  const isOverBudget = gwState.bankTenths < 0;
  const isChipUnlimited =
    isFreeSetupGw ||
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit";
  const isBbActiveOrNext =
    gwState.activeChip === "bboost" ||
    plannedChipsByGw?.[gw0 + 1] === "bboost";

  const hasExplicitUserOverrides =
    (userConstraints?.lockedPlayerIds?.length ?? 0) > 0 ||
    (userConstraints?.excludedPlayerIds?.length ?? 0) > 0 ||
    (userConstraints?.style !== undefined && userConstraints.style !== "balanced");

  if (
    baseReport.verdictKind === "crisis_chip" &&
    !isChipUnlimited &&
    !isOverBudget &&
    !hasExplicitUserOverrides
  ) {
    return { ...baseReport, milpSummary: milp, squadXray };
  }

  const ownedNodeById = new Map(gwState.squad.map((s) => [s.player.id, s]));

  // Verify every GW0 outgoing player still exists in current squad (guard against race during fast clicks)
  for (const mv of step0.moves) {
    if (!ownedNodeById.has(mv.outPlayer.id)) {
      return squadXray ? { ...baseReport, squadXray } : baseReport;
    }
  }

  if (
    isChipUnlimited &&
    (gwState.activeChip === "wildcard" || gwState.activeChip === "freehit")
  ) {
    const chip = gwState.activeChip;
    const moves = step0.moves.map((m) => ({
      outId: m.outPlayer.id,
      inId: m.inPlayer.id,
    }));
    if (moves.length > 0) {
      const topChanges = [...step0.moves]
        .sort((a, b) =>
          chip === "freehit"
            ? b.gwXptsGain - a.gwXptsGain
            : b.horizonXptsGain - a.horizonXptsGain
        )
        .slice(0, 5)
        .map((m) => ({
          outPlayer: m.outPlayer,
          inPlayer: m.inPlayer,
          gwDelta: m.gwXptsGain,
          horizonDelta: m.horizonXptsGain,
        }));

      const soldRebuildIds = new Set(moves.map((m) => m.outId));
      return {
        ...baseReport,
        style: milp.style,
        comboPlans: [],
        chipRebuildPlan: {
          chip,
          moves,
          movesCount: moves.length,
          keptCount: FPL_SQUAD_SIZE - moves.length,
          bankAfterTenths: step0.bankAfterTenths,
          benchCostTenths: baseReport.chipRebuildPlan?.benchCostTenths ?? 170,
          gwXiNetGain: milp.immediateGwNetGain,
          horizonXiNetGain: milp.totalHorizonXiNetGain,
          horizonGwsCount: milp.horizonGws.length,
          topChanges,
        },
        captaincy: computeCaptaincyAdvice(
          gwState,
          dataset.clubHealthByTeamId,
          soldRebuildIds,
          { includeBench: true }
        ),
        holdShieldTip: null,
        milpSummary: milp,
        squadXray,
      };
    }
    return { ...baseReport, milpSummary: milp, squadXray };
  }

  const gw0Moves = step0.moves;
  const evalGws = milp.horizonGws;

  const basePlayers = gwState.squad.map((s) => s.player);
  const gw0RepMap = new Map(gw0Moves.map((m) => [m.outPlayer.id, m.inPlayer]));
  const postGw0Players = basePlayers.map((p) => gw0RepMap.get(p.id) ?? p);

  let baseSum = 0;
  let postSum = 0;
  let baseGw0 = 0;
  let postGw0 = 0;
  for (let w = 0; w < evalGws.length; w += 1) {
    const g = evalGws[w]!;
    const chipW = g === gw0 ? gwState.activeChip : (plannedChipsByGw?.[g] ?? null);
    const bEv = evaluateSquadGwProjection(basePlayers, dataset.teamFixtures, g, chipW, gw0);
    const pEv = evaluateSquadGwProjection(postGw0Players, dataset.teamFixtures, g, chipW, gw0);
    if (w === 0) {
      baseGw0 = bEv.xiXpts;
      postGw0 = pEv.xiXpts;
    }
    baseSum += bEv.xiXpts;
    postSum += pEv.xiXpts;
  }

  const extraHitCost = step0.hitsTaken * FPL_HIT_COST;
  const gwXiNetGain = round1(postGw0 - baseGw0 - extraHitCost);
  const horizonXiNetGain = round1(postSum - baseSum - extraHitCost);

  const step1 = milp.roadmap[1] ?? null;
  let milpRollTip = baseReport.rollIntoNextGwTip;
  if (gw0Moves.length === 0) {
    if (step1 && step1.moves.length >= 1 && milp.totalHorizonXiNetGain >= 1.5) {
      const hasDgw = step1.moves.some(
        (m) =>
          (dataset.teamFixtures[m.inPlayer.team.id]?.[step1.gameweekId]?.length ?? 0) >= 2
      );
      const isWcNextGw = plannedChipsByGw?.[step1.gameweekId] === "wildcard";
      milpRollTip = {
        nextGw: step1.gameweekId,
        nextGwFreeTransfers: step1.freeTransfersBefore,
        legs: step1.moves.map((m) => ({
          outPlayer: m.outPlayer,
          inPlayer: m.inPlayer,
        })),
        nextGwHorizonGain: Math.max(0.1, milp.totalHorizonXiNetGain),
        edgeOverActingNow: Math.max(0.1, milp.totalHorizonXiNetGain),
        hasDgwTarget: hasDgw,
        rollReasonKind: isWcNextGw
          ? "preserve_for_wc"
          : baseReport.ftRemaining === 1 && step1.moves.length >= 2
            ? "unlock_combo"
            : "better_entry",
      };
    } else {
      milpRollTip = null;
    }
  } else {
    milpRollTip = null;
  }

  // Over-budget hit discipline: if MILP took a paid hit while a clean 0-hit free
  // budget fix exists in `baseReport` without sacrificing major horizon EV, prefer the free fix!
  const baseFreeBudgetPlan =
    isOverBudget &&
    extraHitCost > 0 &&
    baseReport.comboPlans[0] &&
    baseReport.comboPlans[0].extraHitCost === 0 &&
    baseReport.comboPlans[0].bankAfterTenths >= 0 &&
    horizonXiNetGain < baseReport.comboPlans[0].horizonXiNetGain + 2.8
      ? baseReport.comboPlans[0]
      : null;

  if (baseFreeBudgetPlan) {
    const soldFreeIds = new Set(
      baseFreeBudgetPlan.legs.map((l) => l.outPlayer.player.id)
    );
    return {
      ...baseReport,
      style: milp.style,
      verdictKind: "balance_budget",
      comboPlans: [baseFreeBudgetPlan],
      rollIntoNextGwTip: null,
      captaincy: computeCaptaincyAdvice(
        gwState,
        dataset.clubHealthByTeamId,
        soldFreeIds,
        { includeBench: true }
      ),
      holdShieldTip: computeHoldShieldTip(gwState, dataset, soldFreeIds),
      milpSummary: milp,
      squadXray,
    };
  }

  // Post-MILP Tactical Sanity Gate (strictly guards against irrational GW0 moves)
  const milpGw0PassesSanity =
    isChipUnlimited ||
    isOverBudget ||
    !squadXray ||
    passesPostMilpSanityGate({
      moves: gw0Moves,
      gw0,
      gwXiNetGain,
      horizonXiNetGain,
      extraHitCost,
      ftRemaining: baseReport.ftRemaining,
      xray: squadXray,
      dataset,
      plannedChipsByGw,
      isBbActiveOrNext,
    });

  if (gw0Moves.length === 0 || !milpGw0PassesSanity) {
    const holdVerdict = isOverBudget
      ? "balance_budget"
      : gw0 >= FPL_FINAL_GW
        ? "keep_squad"
        : baseReport.ftRemaining === 0
          ? "avoid_hit"
          : "roll_ft";
    return {
      ...baseReport,
      style: milp.style,
      verdictKind: holdVerdict,
      comboPlans: [],
      rollIntoNextGwTip: holdVerdict === "roll_ft" ? milpRollTip : null,
      captaincy: computeCaptaincyAdvice(
        gwState,
        dataset.clubHealthByTeamId,
        new Set(),
        { includeBench: true }
      ),
      holdShieldTip:
        holdVerdict === "roll_ft" || holdVerdict === "keep_squad"
          ? null
          : computeHoldShieldTip(gwState, dataset, new Set()),
      milpSummary: milp,
      squadXray,
    };
  }

  const legs: DoctorTransferLeg[] = [];
  for (const mv of gw0Moves) {
    const outNode = ownedNodeById.get(mv.outPlayer.id);
    if (!outNode) continue;
    legs.push({
      outPlayer: outNode,
      inPlayer: mv.inPlayer,
      outSellingPrice: outNode.sellingPrice,
      inCost: mv.inPlayer.nowCost,
      priceDeltaTenths: mv.inPlayer.nowCost - outNode.sellingPrice,
      outGwXpts: outNode.gwXpts,
      inGwXpts: getPlayerGwXpts(mv.inPlayer, gw0),
      outHorizonXpts: getPlayerHorizonXpts(outNode.player, gw0, evalGws.length),
      inHorizonXpts: getPlayerHorizonXpts(mv.inPlayer, gw0, evalGws.length),
      outHorizonSlots: getClubGwSlotsRange(
        dataset.teamFixtures,
        outNode.player.team.id,
        gw0,
        evalGws.length
      ),
      inHorizonSlots: getClubGwSlotsRange(
        dataset.teamFixtures,
        mv.inPlayer.team.id,
        gw0,
        evalGws.length
      ),
      reasonKind: inferMilpLegReason(
        outNode,
        mv.inPlayer,
        gw0Moves,
        gw0,
        step0.captainId,
        dataset.teamFixtures
      ),
    });
  }

  if (legs.length === 0) {
    return { ...baseReport, style: milp.style, milpSummary: milp, squadXray };
  }

  const hasFundingLeg = legs.some((l) => l.reasonKind === "funding_enabler");
  const plan: DoctorComboPlan = {
    id: `milp-${legs.map((l) => `${l.outPlayer.player.id}-${l.inPlayer.id}`).join("_")}`,
    planKind: hasFundingLeg && legs.length >= 2 ? "funding_combo" : "primary_optimal",
    legs,
    movesCount: legs.length,
    extraHitCost,
    bankAfterTenths: step0.bankAfterTenths,
    gwXiNetGain,
    horizonXiNetGain,
    horizonGwsCount: evalGws.length,
    freeTransfersNextGw: step0.freeTransfersAfter,
  };

  const nextVerdict = isOverBudget
    ? "balance_budget"
    : extraHitCost > 0
      ? "take_hit"
      : baseReport.ftRemaining >= FPL_MAX_FREE_TRANSFERS && gw0 < FPL_FINAL_GW
        ? "max_ft_use"
        : "use_ft";

  const finalSoldIds = new Set(legs.map((l) => l.outPlayer.player.id));

  return {
    ...baseReport,
    style: milp.style,
    verdictKind: nextVerdict,
    comboPlans: [plan],
    rollIntoNextGwTip: milpRollTip,
    captaincy: computeCaptaincyAdvice(
      gwState,
      dataset.clubHealthByTeamId,
      finalSoldIds,
      { includeBench: true }
    ),
    holdShieldTip: computeHoldShieldTip(gwState, dataset, finalSoldIds),
    milpSummary: milp,
    squadXray,
  };
}
