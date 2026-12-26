import {
  computeCaptaincyAdvice,
  computeHoldShieldTip,
  evaluateSquadGwProjection,
  extractPlayerGwOddsMetrics,
  FPL_FINAL_GW,
  FPL_HIT_COST,
  FPL_MAX_FREE_TRANSFERS,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  hasUpcomingSpecialGw,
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
  dataset: PlannerDataset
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
  if ((dataset.teamFixtures[inPlayer.team.id]?.[gw]?.length ?? 0) >= 2) {
    return "dgw_target";
  }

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

  // Direct Odds API proof reasons (high conviction bookmaker signal)
  const inOdds = extractPlayerGwOddsMetrics(inPlayer, gw, dataset);
  const outOdds = extractPlayerGwOddsMetrics(outNode.player, gw, dataset);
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

  if (inPlayer.position.id === 2 && inPlayer.tacticalProfile?.isOopAttacker) {
    return "oop_attacker";
  }
  if (inPlayer.position.id === 2 && inPlayer.tacticalProfile?.isDefconMonster) {
    return "defcon_floor";
  }
  if (
    inPlayer.tacticalProfile?.isClubTalisman &&
    getPlayerGwXpts(inPlayer, gw) >= 5.2
  ) {
    return "talisman_edge";
  }
  if (inPlayer.tacticalProfile?.formState === "surging") return "rising_trend";

  // Only label `nailed_upgrade` when outgoing player genuinely has rotation/fringe risk
  const outTier = outNode.player.tacticalProfile?.participationTier;
  const outActuallyNailed = outTier === "ironman" || outTier === "nailed";
  if (
    !outActuallyNailed &&
    (outNode.player.rotationRiskByGw?.[gw] === "high" ||
      outNode.player.rotationRiskByGw?.[gw] === "medium")
  ) {
    return "nailed_upgrade";
  }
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
  let sellsFitGreenStarter = false;

  for (const mv of moves) {
    const outXr = xrayById.get(mv.outPlayer.id);
    if (outXr?.verdict === "urgent_sell") fixesUrgent = true;
    if (outXr?.verdict === "core_lock") sellsCoreLock = true;
    if (outXr?.protectedFromCasualSell) sellsProtected = true;
    if (
      outXr &&
      outXr.isStarter &&
      outXr.hasEasyFixtureNow &&
      outXr.verdict !== "urgent_sell" &&
      outXr.verdict !== "sell_candidate" &&
      outXr.node.player.tacticalProfile?.formState !== "cold"
    ) {
      sellsFitGreenStarter = true;
    }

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

  // 4. Never liquidate an untouchable Core Lock without a genuinely strong jump
  if (sellsCoreLock && horizonXiNetGain < 3.6) {
    return false;
  }

  // 5. Avoid 1-move immediate GW0 downgrades UNLESS it unlocks a major multi-GW fixture swing!
  const strongSwingOverride =
    gwXiNetGain >= -0.6 &&
    horizonXiNetGain >= (ftRemaining <= 1 ? 3.6 : 2.6);
  if (!fixesUrgent && moves.length === 1 && gwXiNetGain < -0.25 && !strongSwingOverride) {
    return false;
  }

  // 6. Paid hits require real multi-GW payback AND must never liquidate a fit green-fixture starter!
  if (extraHitCost > 0) {
    if (sellsFitGreenStarter) return false;
    const minHitNet = fixesUrgent ? 1.5 : 3.2;
    if (horizonXiNetGain < minHitNet) return false;
  }

  // 7. At 5 FT (burn ceiling) or GW38 finale, any net-positive clean upgrade is allowed!
  const nearSpecialGw = hasUpcomingSpecialGw(dataset, gw0, 3);
  if (ftRemaining >= FPL_MAX_FREE_TRANSFERS || gw0 >= FPL_FINAL_GW) {
    return horizonXiNetGain >= 0.2 || gwXiNetGain >= 0.2;
  }
  // 7B. At 4 FT in a normal GW (no imminent DGW/BGW), prefer spending 1 FT over hitting 5-FT wall
  if (ftRemaining === 4 && !nearSpecialGw && extraHitCost === 0) {
    return horizonXiNetGain >= 0.5 || gwXiNetGain >= 0.35;
  }

  // 8. Calibrated Roll FT discipline (no artificial over-rolling when strong upgrades exist!):
  //    - Fixing urgent fire: act on any positive gain
  //    - Selling protected hold_now asset: require solid +2.2 horizon gain
  //    - Healthy squad (0 urgent & 0 sell): roll at 1 FT below +2.0, at 2 FT below +1.35, at 3 FT below +0.85
  //    - Squad with sell candidates: act decisively at +1.15 (1 FT) / +0.85 (2 FT) / +0.65 (3 FT)
  if (fixesUrgent) {
    return horizonXiNetGain >= 0.5 || gwXiNetGain >= 0.5;
  }
  if (sellsProtected) {
    return (
      horizonXiNetGain >= 2.2 &&
      (gwXiNetGain >= 0 || (gwXiNetGain >= -0.55 && horizonXiNetGain >= 3.8))
    );
  }
  if (xray.squadIsHealthyToRoll) {
    const healthyBar =
      ftRemaining <= 1
        ? 2.0
        : ftRemaining === 2
          ? 1.35
          : !nearSpecialGw
            ? 0.85
            : 1.25;
    return (
      horizonXiNetGain >= healthyBar &&
      (gwXiNetGain >= -0.1 || (gwXiNetGain >= -0.55 && horizonXiNetGain >= 3.6))
    );
  }
  const normalBar = ftRemaining <= 1 ? 1.15 : ftRemaining === 2 ? 0.85 : 0.65;
  return (
    horizonXiNetGain >= normalBar &&
    (gwXiNetGain >= -0.3 || (gwXiNetGain >= -0.6 && horizonXiNetGain >= 3.0))
  );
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
      // Compute true bench cost of the MILP rebuilt 15-player squad
      const milpRepMap = new Map(step0.moves.map((m) => [m.outPlayer.id, m.inPlayer]));
      const rebuiltPlayers = gwState.squad.map(
        (s) => milpRepMap.get(s.player.id) ?? s.player
      );
      const effCost = (p: PlannerPlayer) =>
        ownedNodeById.get(p.id)?.sellingPrice ?? p.nowCost;
      const gksSorted = rebuiltPlayers
        .filter((p) => p.position.id === 1)
        .sort((a, b) =>
          chip === "freehit"
            ? getPlayerGwXpts(b, gw0) - getPlayerGwXpts(a, gw0)
            : getPlayerHorizonXpts(b, gw0, milp.horizonGws.length) -
              getPlayerHorizonXpts(a, gw0, milp.horizonGws.length)
        );
      const outsSorted = rebuiltPlayers
        .filter((p) => p.position.id !== 1)
        .sort((a, b) =>
          chip === "freehit"
            ? getPlayerGwXpts(b, gw0) - getPlayerGwXpts(a, gw0)
            : getPlayerHorizonXpts(b, gw0, milp.horizonGws.length) -
              getPlayerHorizonXpts(a, gw0, milp.horizonGws.length)
        );
      const milpBenchCost = [
        ...(gksSorted[1] ? [gksSorted[1]] : []),
        ...outsSorted.slice(10),
      ].reduce((sum, p) => sum + effCost(p), 0);

      // Best-of-Both Quality Guard: compare MILP rebuild vs Baseline rebuild on exact same
      // horizon (`gwXiNetGain` for Free Hit; `horizonXiNetGain` for Wildcard) and ALWAYS keep
      // whichever rebuild genuinely delivers higher projected points!
      const basePlan = baseReport.chipRebuildPlan;
      const baseBeatsMilp = Boolean(
        basePlan &&
          basePlan.chip === chip &&
          basePlan.movesCount > 0 &&
          (chip === "freehit"
            ? basePlan.gwXiNetGain > milp.immediateGwNetGain + 0.15
            : basePlan.horizonGwsCount === milp.horizonGws.length &&
              basePlan.horizonXiNetGain > milp.totalHorizonXiNetGain + 0.25)
      );

      if (baseBeatsMilp && basePlan) {
        const soldBaseIds = new Set(basePlan.moves.map((m) => m.outId));
        return {
          ...baseReport,
          style: "balanced",
          comboPlans: [],
          chipRebuildPlan: basePlan,
          captaincy: computeCaptaincyAdvice(
            gwState,
            dataset.clubHealthByTeamId,
            soldBaseIds,
            { includeBench: true, dataset }
          ),
          holdShieldTip: null,
          milpSummary: milp,
          squadXray,
        };
      }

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
        style: "balanced",
        comboPlans: [],
        chipRebuildPlan: {
          chip,
          moves,
          movesCount: moves.length,
          keptCount: FPL_SQUAD_SIZE - moves.length,
          bankAfterTenths: step0.bankAfterTenths,
          benchCostTenths: milpBenchCost,
          gwXiNetGain: milp.immediateGwNetGain,
          horizonXiNetGain: milp.totalHorizonXiNetGain,
          horizonGwsCount: milp.horizonGws.length,
          topChanges,
        },
        captaincy: computeCaptaincyAdvice(
          gwState,
          dataset.clubHealthByTeamId,
          soldRebuildIds,
          { includeBench: true, dataset }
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
        { includeBench: true, dataset }
      ),
      holdShieldTip: computeHoldShieldTip(gwState, dataset, soldFreeIds),
      milpSummary: milp,
      squadXray,
    };
  }

  // Post-MILP Tactical Sanity Gate (strictly guards against irrational GW0 moves)
  const nearSpecialGw = hasUpcomingSpecialGw(dataset, gw0, 3);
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
    const milpRejectedNotRolled = gw0Moves.length > 0 && !milpGw0PassesSanity;
    // Identify any bench-fodder or fit-green-hit outgoing IDs that specifically caused the
    // sanity rejection so the base-report fallback never re-leaks the exact rejected sale!
    const rejectedBlockedOutIds = new Set<number>();
    if (milpRejectedNotRolled && squadXray) {
      const xrMap = new Map(squadXray.players.map((r) => [r.node.player.id, r]));
      for (const mv of gw0Moves) {
        const xr = xrMap.get(mv.outPlayer.id);
        if (
          xr?.slotRole === "bench_fodder" ||
          xr?.verdict === "core_lock" ||
          (extraHitCost > 0 &&
            xr?.isStarter &&
            xr.hasEasyFixtureNow &&
            xr.verdict !== "urgent_sell" &&
            xr.verdict !== "sell_candidate")
        ) {
          rejectedBlockedOutIds.add(mv.outPlayer.id);
        }
      }
    }
    // Helper: filter `baseReport.comboPlans` through the exact same Post-MILP Sanity Gate
    const sanityCheckedBasePlans =
      !isOverBudget && !isChipUnlimited
        ? baseReport.comboPlans.filter((cand) => {
            if (
              rejectedBlockedOutIds.size > 0 &&
              cand.legs.some((l) => rejectedBlockedOutIds.has(l.outPlayer.player.id))
            ) {
              return false;
            }
            if (!squadXray) return true;
            const asMoves: DoctorMilpGwMove[] = cand.legs.map((l) => ({
              outPlayer: l.outPlayer.player,
              inPlayer: l.inPlayer,
              outSellingPrice: l.outSellingPrice,
              inCost: l.inCost,
              gwXptsGain: round1(l.inGwXpts - l.outGwXpts),
              horizonXptsGain: round1(l.inHorizonXpts - l.outHorizonXpts),
            }));
            return passesPostMilpSanityGate({
              moves: asMoves,
              gw0,
              gwXiNetGain: cand.gwXiNetGain,
              horizonXiNetGain: cand.horizonXiNetGain,
              extraHitCost: cand.extraHitCost,
              ftRemaining: baseReport.ftRemaining,
              xray: squadXray,
              dataset,
              plannedChipsByGw,
              isBbActiveOrNext,
            });
          })
        : [];

    // 1. If MILP WANTED TO ACT in GW0 (`gw0Moves.length > 0`) but its specific GW0 move
    //    (e.g. pre-funding core sell or selling a green starter for a -4 hit) was blocked by
    //    the Sanity Gate, NEVER erroneously flip an active squad to `roll_ft` when `baseReport`
    //    has a clean, sanity-verified upgrade ready to execute!
    if (milpRejectedNotRolled && sanityCheckedBasePlans.length > 0) {
      const topBase = sanityCheckedBasePlans[0]!;
      const fallbackSoldIds = new Set(
        topBase.legs.map((l) => l.outPlayer.player.id)
      );
      const fallbackVerdict =
        topBase.extraHitCost > 0
          ? "take_hit"
          : baseReport.ftRemaining >= FPL_MAX_FREE_TRANSFERS && gw0 < FPL_FINAL_GW
            ? "max_ft_use"
            : "use_ft";
      return {
        ...baseReport,
        style: "balanced",
        verdictKind: fallbackVerdict,
        comboPlans: sanityCheckedBasePlans.slice(0, 2),
        rollIntoNextGwTip: null,
        captaincy: computeCaptaincyAdvice(
          gwState,
          dataset.clubHealthByTeamId,
          fallbackSoldIds,
          { includeBench: true, dataset }
        ),
        holdShieldTip: computeHoldShieldTip(gwState, dataset, fallbackSoldIds),
        milpSummary: milp,
        squadXray,
      };
    }

    // 2. Hard 5-FT Burn Lock & 4-FT Smart Spend Guard:
    //    - NEVER tell a manager with 5 FT to "roll" (rolling at 5 FT burns a free transfer!).
    //    - At 4 FT in a normal GW (no imminent DGW/BGW), keep baseReport's clean free upgrade
    //      rather than rolling blindly into the 5-FT ceiling!
    const baseFreeUpgrade =
      baseReport.comboPlans[0] && baseReport.comboPlans[0].extraHitCost === 0
        ? baseReport.comboPlans[0]
        : null;
    if (
      !isOverBudget &&
      !isChipUnlimited &&
      gw0 < FPL_FINAL_GW &&
      baseFreeUpgrade &&
      (baseReport.ftRemaining >= FPL_MAX_FREE_TRANSFERS ||
        (baseReport.ftRemaining === 4 &&
          !nearSpecialGw &&
          (baseFreeUpgrade.horizonXiNetGain >= 0.65 ||
            baseFreeUpgrade.gwXiNetGain >= 0.4)))
    ) {
      const baseSoldIds = new Set(
        baseFreeUpgrade.legs.map((l) => l.outPlayer.player.id)
      );
      const freePlans = baseReport.comboPlans
        .filter((p) => p.extraHitCost === 0)
        .slice(0, 2);
      return {
        ...baseReport,
        style: "balanced",
        verdictKind:
          baseReport.ftRemaining >= FPL_MAX_FREE_TRANSFERS
            ? "max_ft_use"
            : "use_ft",
        comboPlans: freePlans.length > 0 ? freePlans : [baseFreeUpgrade],
        rollIntoNextGwTip: null,
        captaincy: computeCaptaincyAdvice(
          gwState,
          dataset.clubHealthByTeamId,
          baseSoldIds,
          { includeBench: true, dataset }
        ),
        holdShieldTip: computeHoldShieldTip(gwState, dataset, baseSoldIds),
        milpSummary: milp,
        squadXray,
      };
    }

    const holdVerdict = isOverBudget
      ? "balance_budget"
      : gw0 >= FPL_FINAL_GW || baseReport.ftRemaining >= FPL_MAX_FREE_TRANSFERS
        ? "keep_squad"
        : baseReport.ftRemaining === 0
          ? "avoid_hit"
          : "roll_ft";
    return {
      ...baseReport,
      style: "balanced",
      verdictKind: holdVerdict,
      comboPlans: [],
      rollIntoNextGwTip:
        holdVerdict === "roll_ft" &&
        (baseReport.ftRemaining <= 3 || nearSpecialGw)
          ? milpRollTip
          : null,
      captaincy: computeCaptaincyAdvice(
        gwState,
        dataset.clubHealthByTeamId,
        new Set(),
        { includeBench: true, dataset }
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
    const inOdds = extractPlayerGwOddsMetrics(mv.inPlayer, gw0, dataset);
    const outOdds = extractPlayerGwOddsMetrics(outNode.player, gw0, dataset);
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
        dataset
      ),
      inAnytimeGoalPct: inOdds.anytimeGoalPct,
      inCleanSheetPct: inOdds.cleanSheetPct,
      inTeamXg: inOdds.teamXg,
      outCleanSheetPct: outOdds.cleanSheetPct,
      oddsBacked: inOdds.hasOdds,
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

  // Surface up to 1 strong club-diverse Alternative Plan from `baseReport.comboPlans`
  // so managers see top distinct-club options (e.g. Liverpool/Chelsea/Arsenal alongside Leeds/etc.)!
  const displayedPlans: DoctorComboPlan[] = [plan];
  const milpInTeams = new Set(legs.map((l) => l.inPlayer.team.id));
  const milpSig = legs
    .map((l) => `${l.outPlayer.player.id}->${l.inPlayer.id}`)
    .sort()
    .join(",");

  const minAltGain = Math.max(2.0, plan.horizonXiNetGain * 0.65);
  const altCandidate =
    baseReport.comboPlans.find((cand) => {
      if (cand.extraHitCost > plan.extraHitCost) return false;
      const candSig = cand.legs
        .map((l) => `${l.outPlayer.player.id}->${l.inPlayer.id}`)
        .sort()
        .join(",");
      if (candSig === milpSig) return false;
      const allDistinctClubs = cand.legs.every(
        (l) => !milpInTeams.has(l.inPlayer.team.id)
      );
      if (!allDistinctClubs) return false;
      if (!isOverBudget && cand.horizonXiNetGain < minAltGain) return false;
      if (!isOverBudget && cand.gwXiNetGain < -0.55) return false;
      if (squadXray && !isOverBudget && !isChipUnlimited) {
        const asMilpMoves: DoctorMilpGwMove[] = cand.legs.map((l) => ({
          outPlayer: l.outPlayer.player,
          inPlayer: l.inPlayer,
          outSellingPrice: l.outSellingPrice,
          inCost: l.inCost,
          gwXptsGain: round1(l.inGwXpts - l.outGwXpts),
          horizonXptsGain: round1(l.inHorizonXpts - l.outHorizonXpts),
        }));
        return passesPostMilpSanityGate({
          moves: asMilpMoves,
          gw0,
          gwXiNetGain: cand.gwXiNetGain,
          horizonXiNetGain: cand.horizonXiNetGain,
          extraHitCost: cand.extraHitCost,
          ftRemaining: baseReport.ftRemaining,
          xray: squadXray,
          dataset,
          plannedChipsByGw,
          isBbActiveOrNext,
        });
      }
      return true;
    }) ?? null;

  if (altCandidate) {
    displayedPlans.push({
      ...altCandidate,
      planKind: "tactical_alt",
    });
  }

  const finalSoldIds = new Set(legs.map((l) => l.outPlayer.player.id));

  return {
    ...baseReport,
    style: milp.style,
    verdictKind: nextVerdict,
    comboPlans: displayedPlans,
    rollIntoNextGwTip: milpRollTip,
    captaincy: computeCaptaincyAdvice(
      gwState,
      dataset.clubHealthByTeamId,
      finalSoldIds,
      { includeBench: true, dataset }
    ),
    holdShieldTip: computeHoldShieldTip(gwState, dataset, finalSoldIds),
    milpSummary: milp,
    squadXray,
  };
}
