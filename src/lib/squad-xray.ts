import { FPL_MAX_PER_CLUB } from "./fpl-rules";
import {
  computeIncomingSchedulePenalty,
  computeLeagueAnchorBenchmarks,
  DEFAULT_DOCTOR_HORIZON_GWS,
  FPL_FINAL_GW,
  getClubGwSlotsRange,
  getOpponentLeakiness,
  getPlayerGwHaulProb,
  getPlayerGwXpts,
  getProtectedGreenRunStatus,
  getTrueMatchupDifficulty,
  isEligibleIncomingTransferTarget,
  isFranchiseCoreAnchor,
  isIncomingScheduleTrap,
  isPlayerOutInGw,
  isPlayerRotationVulnerable,
  resolveDoctorTransferWindow,
  sumWindowXpts,
} from "./planner-engine";
import type {
  DoctorUserConstraints,
  PlannerClubHealth,
  PlannerDataset,
  PlannerPlayer,
  PlannerRecentTransfer,
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
  SquadXrayNearBudgetTarget,
  SquadXrayPlayerReport,
  SquadXrayReasonCode,
  SquadXrayReplacementBucket,
  SquadXrayReplacementOption,
  SquadXraySlotRole,
  SquadXraySummary,
  SquadXrayVerdict,
} from "./planner-types";
import type { FplChipCode } from "./profile";

/**
 * DoctorFPL 15-Player Squad X-Ray & Entry-Timing Intelligence Engine (`src/lib/squad-xray.ts`).
 *
 * Pure, deterministic (`<2ms`), zero-hardcoded-name triage layer that evaluates EVERY member
 * of a manager's 15-player squad across 6 dimensions:
 * 1. Minutes & availability security (injury, suspension, blank, rotation, fringe/dropped)
 * 2. True repeatable underlying level (`levelScore`: horizon xP share, threat consistency, role)
 * 3. Multi-GW fixture timing lens (easy GW0 vs easy GW+1..+3 vs fixture turn vs brutal run)
 * 4. Squad slot function (franchise core, key starter, weak link, bench cover, bench fodder)
 * 5. Clear sellability verdict (`urgent_sell | sell_candidate | watch | hold_now | core_lock`)
 *    plus calibrated MILP sell-friction so HiGHS MILP & UI share ONE single FPL brain
 * 6. Entry-timing-verified replacement shortlist (`safest | upside | value`) blocking
 *    head-to-head home->away swaps, 2-GW tough entry walls, non-DGW defensive double-ups,
 *    and early negative-GW0 buys.
 */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
}

function round2(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

const VERDICT_RANK: Record<SquadXrayVerdict, number> = {
  urgent_sell: 5,
  sell_candidate: 4,
  watch: 3,
  hold_now: 2,
  core_lock: 1,
};

/**
 * Checks whether buying `inPlayer` while selling `outPlayer` in `gw` would constitute
 * an irrational Head-to-Head same-match Home->Away swap (e.g., selling BOU striker at home
 * vs AVL to buy AVL striker away at BOU in the exact same fixture).
 */
export function isHeadToHeadHomeToAwaySwap({
  outPlayer,
  inPlayer,
  gw,
  teamFixtures,
}: {
  outPlayer: PlannerPlayer;
  inPlayer: PlannerPlayer;
  gw: number;
  teamFixtures: PlannerDataset["teamFixtures"];
}): boolean {
  if (isPlayerOutInGw(outPlayer, gw)) return false;
  const outFxs = teamFixtures[outPlayer.team.id]?.[gw] ?? [];
  const inFxs = teamFixtures[inPlayer.team.id]?.[gw] ?? [];
  if (outFxs.length !== 1 || inFxs.length !== 1) return false;
  const outFx = outFxs[0]!;
  const inFx = inFxs[0]!;
  if (outFx.opponentId !== inPlayer.team.id) return false;
  if (!outFx.isHome || inFx.isHome) return false;
  const outGwXp = getPlayerGwXpts(outPlayer, gw);
  const inGwXp = getPlayerGwXpts(inPlayer, gw);
  return inGwXp < outGwXp + 1.1;
}

function computeAvgMatchupDifficulty({
  player,
  startGw,
  count,
  teamFixtures,
  clubHealthByTeamId,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  startGw: number;
  count: number;
  teamFixtures: PlannerDataset["teamFixtures"];
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): number {
  let sum = 0;
  let n = 0;
  for (let off = 0; off < count && startGw + off <= FPL_FINAL_GW; off += 1) {
    const g = startGw + off;
    if (off > 0 && plannedChipsByGw?.[g] === "wildcard") break;
    if (off > 0 && plannedChipsByGw?.[g] === "freehit") continue;
    const fxs = teamFixtures[player.team.id]?.[g] ?? [];
    if (fxs.length === 0) {
      sum += 4.8;
      n += 1;
    } else if (fxs.length >= 2) {
      sum += 1.75;
      n += 1;
    } else {
      sum += getTrueMatchupDifficulty(player, fxs[0]!, clubHealthByTeamId);
      n += 1;
    }
  }
  return n > 0 ? sum / n : 3.0;
}

function findFirstCleanEntryGw({
  player,
  fromGw,
  teamFixtures,
  clubHealthByTeamId,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  fromGw: number;
  teamFixtures: PlannerDataset["teamFixtures"];
  clubHealthByTeamId?: Record<number, PlannerClubHealth>;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): number | null {
  for (let off = 1; off <= 3 && fromGw + off <= FPL_FINAL_GW; off += 1) {
    const g = fromGw + off;
    const fxs = teamFixtures[player.team.id]?.[g] ?? [];
    if (fxs.length === 0) continue;
    const trap = isIncomingScheduleTrap({
      player,
      gw: g,
      isFreeHit: false,
      teamFixtures,
      clubHealthByTeamId,
      plannedChipsByGw,
    });
    if (trap) continue;
    if (fxs.length >= 2) return g;
    const td = getTrueMatchupDifficulty(player, fxs[0]!, clubHealthByTeamId);
    if (td <= 3.05) return g;
  }
  return null;
}

function computePlayerLevelScore({
  player,
  horizonXp,
  posTopHorizon,
}: {
  player: PlannerPlayer;
  horizonXp: number;
  posTopHorizon: number;
}): number {
  const tp = player.tacticalProfile;
  const posShare = clamp(horizonXp / Math.max(10, posTopHorizon), 0, 1.05);
  let score = posShare * 48;

  const consistency = tp?.threatConsistency ?? 0.44;
  score += clamp(consistency, 0.05, 0.95) * 18;

  const tier = tp?.participationTier;
  if (tier === "ironman") score += 18;
  else if (tier === "nailed") score += 14;
  else if (tier === "rotation") score += 6;
  else if (tier === "impact_sub") score += 3;

  if (tp?.isClubTalisman) score += 7;
  if (player.penaltiesOrder === 1) score += 5;
  if (player.position.id === 2 && tp?.isOopAttacker) score += 7;
  if (player.position.id === 2 && tp?.isDefconMonster) score += 5;
  if (tp?.formState === "surging") score += 5;
  else if (tp?.formState === "overdue") score += 3;
  else if (tp?.formState === "cold") score -= 7;
  else if (tp?.formState === "overperforming") score -= 2;

  return Math.round(clamp(score, 0, 100));
}

function buildSmartReplacementsForNode({
  outNode,
  outReportMeta,
  gw,
  evalGws,
  gwState,
  dataset,
  isFreeHit,
  plannedChipsByGw,
  excludedSet,
  preClubCounts,
  preDefByClub,
  squadIds,
  benchmarks,
}: {
  outNode: ResolvedSquadPlayer;
  outReportMeta: {
    isUrgent: boolean;
    isHold: boolean;
    isWatch: boolean;
    outHorizonXp: number;
    outGwXp: number;
  };
  gw: number;
  evalGws: ReadonlyArray<number>;
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeHit: boolean;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  excludedSet: ReadonlySet<number>;
  preClubCounts: ReadonlyMap<number, number>;
  preDefByClub: ReadonlyMap<number, number>;
  squadIds: ReadonlySet<number>;
  benchmarks: ReturnType<typeof computeLeagueAnchorBenchmarks>;
}): {
  replacements: SquadXrayReplacementOption[];
  nearBudgetTarget: SquadXrayNearBudgetTarget | null;
} {
  const outP = outNode.player;
  const pos = outP.position.id;
  const maxAffordable = outNode.sellingPrice + Math.max(0, gwState.bankTenths);
  if (maxAffordable < 38) return { replacements: [], nearBudgetTarget: null };

  const clubHealth = dataset.clubHealthByTeamId;
  const posTopH = Math.max(10, benchmarks.posTopHorizonXpts[pos] ?? 20);

  type ScoredCandidate = {
    player: PlannerPlayer;
    gwXp: number;
    horizonXp: number;
    gwGain: number;
    horizonGain: number;
    cleanEntryNow: boolean;
    waitUntilGw: number | null;
    safestScore: number;
    upsideScore: number;
    valueScore: number;
  };

  const candidates: ScoredCandidate[] = [];
  let bestNearBudget: SquadXrayNearBudgetTarget | null = null;

  for (const cand of dataset.players) {
    if (cand.position.id !== pos) continue;
    if (cand.id === outP.id || squadIds.has(cand.id)) continue;
    if (excludedSet.has(cand.id)) continue;

    // Enforce <= 3 players per club
    const postClubCount =
      (preClubCounts.get(cand.team.id) ?? 0) -
      (outP.team.id === cand.team.id ? 1 : 0) +
      1;
    if (postClubCount > FPL_MAX_PER_CLUB) continue;

    // Enforce strict incoming eligibility (injury/rotation/schedule trap gate)
    if (
      !isEligibleIncomingTransferTarget({
        player: cand,
        gw,
        isFreeHit,
        teamFixtures: dataset.teamFixtures,
        clubHealthByTeamId: clubHealth,
        plannedChipsByGw,
      })
    ) {
      continue;
    }

    // Track standout target just £0.1m..£1.5m above direct budget (for 2-move unlock shortcut!)
    if (cand.nowCost > maxAffordable) {
      const deficitTenths = cand.nowCost - maxAffordable;
      if (
        !outReportMeta.isHold &&
        !outReportMeta.isWatch &&
        deficitTenths >= 1 &&
        deficitTenths <= 15
      ) {
        const candH = sumWindowXpts(cand, evalGws);
        const hGain = round1(candH - outReportMeta.outHorizonXp);
        if (
          hGain >= 3.0 &&
          (!bestNearBudget ||
            hGain > bestNearBudget.horizonGain + 0.4 ||
            (Math.abs(hGain - bestNearBudget.horizonGain) <= 0.4 &&
              deficitTenths < bestNearBudget.deficitTenths))
        ) {
          bestNearBudget = {
            player: cand,
            deficitTenths,
            horizonGain: hGain,
          };
        }
      }
      continue;
    }

    // Hard-block Head-to-Head Home -> Away same-match swap
    if (
      !outReportMeta.isUrgent &&
      isHeadToHeadHomeToAwaySwap({
        outPlayer: outP,
        inPlayer: cand,
        gw,
        teamFixtures: dataset.teamFixtures,
      })
    ) {
      continue;
    }

    const gwXp = getPlayerGwXpts(cand, gw);
    const horizonXp = sumWindowXpts(cand, evalGws);
    if (horizonXp < 8.0 && gwXp < 2.2) continue;

    const gwGain = round1(gwXp - outReportMeta.outGwXp);
    const horizonGain = round1(horizonXp - outReportMeta.outHorizonXp);

    // Avoid creating non-DGW defensive double-ups on non-elite defences
    let defDoublePenalty = 0;
    if (pos <= 2 && !isFreeHit) {
      const hasDgwNow =
        (dataset.teamFixtures[cand.team.id]?.[gw]?.length ?? 0) >= 2 ||
        (gw < FPL_FINAL_GW &&
          (dataset.teamFixtures[cand.team.id]?.[gw + 1]?.length ?? 0) >= 2);
      const postDefClub =
        (preDefByClub.get(cand.team.id) ?? 0) -
        (outP.position.id <= 2 && outP.team.id === cand.team.id ? 1 : 0) +
        1;
      if (!hasDgwNow && postDefClub >= 2) {
        const clubH = clubHealth?.[cand.team.id];
        const leak = clubH?.defenceLeakinessRatio ?? 1.0;
        const leagueRank = clubH?.leagueRank ?? 10;
        defDoublePenalty = leagueRank <= 2 && leak <= 0.76 ? 0.5 : 2.1;
      }
    }

    const schedPen = computeIncomingSchedulePenalty({
      player: cand,
      gw,
      isFreeHit,
      teamFixtures: dataset.teamFixtures,
      clubHealthByTeamId: clubHealth,
      plannedChipsByGw,
    });
    const curFxs = dataset.teamFixtures[cand.team.id]?.[gw] ?? [];
    const td0 =
      curFxs.length === 0
        ? 5.0
        : curFxs.length >= 2
          ? 1.75
          : getTrueMatchupDifficulty(cand, curFxs[0]!, clubHealth);

    const earlyNegativeLoss =
      !outReportMeta.isUrgent && gwGain < -0.25 && td0 > 2.85;
    const toughImmediateEntry = td0 >= 3.55 && curFxs.length === 1;
    const cleanEntryNow = !earlyNegativeLoss && !toughImmediateEntry;
    const waitUntilGw = cleanEntryNow
      ? null
      : findFirstCleanEntryGw({
          player: cand,
          fromGw: gw,
          teamFixtures: dataset.teamFixtures,
          clubHealthByTeamId: clubHealth,
          plannedChipsByGw,
        });

    const levelScore = computePlayerLevelScore({
      player: cand,
      horizonXp,
      posTopHorizon: posTopH,
    });
    const haul = getPlayerGwHaulProb(cand, gw);
    const own = cand.selectedByPercent ?? 0;
    const tp = cand.tacticalProfile;
    const tierBonus =
      tp?.participationTier === "ironman"
        ? 1.2
        : tp?.participationTier === "nailed"
          ? 0.6
          : -0.9;
    const cleanBonus = cleanEntryNow ? 1.4 : -1.2;

    const safestScore =
      horizonXp +
      gwXp * 0.65 +
      tierBonus +
      schedPen * 0.75 +
      cleanBonus +
      (levelScore / 100) * 2.4 +
      Math.min(0.6, (own / 100) * 1.1) -
      defDoublePenalty;

    const lowOwnBoost =
      horizonXp >= posTopH * 0.72
        ? own <= 12
          ? 1.35
          : own <= 22
            ? 0.7
            : 0
        : 0;
    const upsideScore =
      horizonXp +
      gwXp * 0.75 +
      haul * 9.0 +
      lowOwnBoost +
      (tp?.formState === "surging" ? 0.85 : tp?.formState === "overdue" ? 0.5 : 0) +
      schedPen * 0.55 +
      (cleanEntryNow ? 1.0 : -0.9) -
      defDoublePenalty;

    const savingsTenths = outNode.sellingPrice - cand.nowCost;
    const valueScore =
      savingsTenths >= 4
        ? horizonXp +
          gwXp * 0.45 +
          Math.min(2.6, savingsTenths * 0.16) +
          tierBonus * 0.8 +
          schedPen * 0.6 +
          cleanBonus -
          defDoublePenalty
        : -999;

    candidates.push({
      player: cand,
      gwXp,
      horizonXp,
      gwGain,
      horizonGain,
      cleanEntryNow,
      waitUntilGw,
      safestScore,
      upsideScore,
      valueScore,
    });
  }

  if (candidates.length === 0) {
    return { replacements: [], nearBudgetTarget: bestNearBudget };
  }

  const chosen: SquadXrayReplacementOption[] = [];
  const usedIds = new Set<number>();
  const usedTeamIds = new Set<number>();

  const pickBest = (
    bucket: SquadXrayReplacementBucket,
    list: ScoredCandidate[],
    scoreFn: (c: ScoredCandidate) => number
  ) => {
    const filtered = list.filter((c) => !usedIds.has(c.player.id));
    if (filtered.length === 0) return;
    filtered.sort((a, b) => scoreFn(b) - scoreFn(a));
    // Prefer a distinct club when a strong alternative from another club sits within 1.4 score points
    const topRaw = filtered[0]!;
    const diverseAlt =
      usedTeamIds.has(topRaw.player.team.id)
        ? filtered.find(
            (c) =>
              !usedTeamIds.has(c.player.team.id) &&
              scoreFn(topRaw) - scoreFn(c) <= 1.4
          )
        : undefined;
    const best = diverseAlt ?? topRaw;
    if (bucket === "value" && best.valueScore <= -500) return;
    // Never recommend negative-gain downgrades or negative-GW0 punts on non-urgent players!
    if (!outReportMeta.isUrgent) {
      if (bucket === "value") {
        const savingsTenths = outNode.sellingPrice - best.player.nowCost;
        // Require strictly non-negative horizon gain for value alternatives on non-urgent slots
        if (savingsTenths < 5 || best.horizonGain < 0.2) {
          return;
        }
        if (
          (outReportMeta.isHold || outReportMeta.isWatch) &&
          best.gwGain < -0.25 &&
          !(best.horizonGain >= 3.0)
        ) {
          return;
        }
      } else {
        const minUpgradeGain = outReportMeta.isHold
          ? 1.4
          : outReportMeta.isWatch
            ? 1.0
            : 0.6;
        const immediateSmash = best.horizonGain >= 0 && best.gwGain >= 0.9;
        if (best.horizonGain < minUpgradeGain && !immediateSmash) return;
        // On Hold / Watch players, allow slight GW0 dips (-0.45..0) if 5-GW upside is massive (>= +3.2)!
        if (
          (outReportMeta.isHold || outReportMeta.isWatch) &&
          best.gwGain < -0.45 &&
          !(best.waitUntilGw !== null && best.horizonGain >= 3.0)
        ) {
          return;
        }
      }
    }
    usedIds.add(best.player.id);
    usedTeamIds.add(best.player.team.id);
    chosen.push({
      bucket,
      player: best.player,
      costTenths: best.player.nowCost,
      priceDeltaTenths: best.player.nowCost - outNode.sellingPrice,
      gwXpts: round1(best.gwXp),
      horizonXpts: round1(best.horizonXp),
      gwGain: best.gwGain,
      horizonGain: best.horizonGain,
      horizonSlots: getClubGwSlotsRange(
        dataset.teamFixtures,
        best.player.team.id,
        gw,
        Math.min(4, evalGws.length)
      ),
      cleanEntryNow: best.cleanEntryNow,
      waitUntilGw: best.waitUntilGw,
    });
  };

  const cleanList = candidates.filter((c) => c.cleanEntryNow);
  const primaryPool = cleanList.length >= 2 ? cleanList : candidates;

  pickBest("safest", primaryPool, (c) => c.safestScore);
  pickBest("upside", primaryPool, (c) => c.upsideScore);
  pickBest(
    "value",
    candidates.filter((c) => c.valueScore > -500),
    (c) => c.valueScore
  );

  const bestAffordableHorizonGain = chosen.reduce(
    (max, r) => Math.max(max, r.horizonGain),
    -99
  );
  const finalNearBudget =
    bestNearBudget &&
    (chosen.length === 0 ||
      bestNearBudget.horizonGain >= bestAffordableHorizonGain + 1.8)
      ? bestNearBudget
      : null;

  return { replacements: chosen, nearBudgetTarget: finalNearBudget };
}

/**
 * Full 15-Player Squad X-Ray Analyzer (`analyzeSquadXray`).
 * Evaluates every squad member's true level, minutes security, fixture-timing window,
 * sellability verdict, MILP protection friction, and entry-timed replacement options.
 */
export function analyzeSquadXray({
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws = DEFAULT_DOCTOR_HORIZON_GWS,
  plannedChipsByGw,
  recentTransfers,
  userConstraints,
  includeReplacements = true,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>;
  userConstraints?: DoctorUserConstraints;
  includeReplacements?: boolean;
}): SquadXraySummary {
  const gw = gwState.gameweekId;
  const isFreeHit = gwState.activeChip === "freehit";
  const isChipUnlimited =
    isFreeSetupGw ||
    gwState.activeChip === "wildcard" ||
    gwState.activeChip === "freehit";

  const { evalGwList, prepBbGw } = resolveDoctorTransferWindow({
    gw,
    isFreeHit,
    horizonGws,
    plannedChipsByGw,
  });
  const evalGws = evalGwList.slice(0, Math.max(1, Math.min(5, evalGwList.length)));
  const isBbPrep = gwState.activeChip === "bboost" || prepBbGw !== null;

  const starterIds = new Set(gwState.starters.map((s) => s.player.id));
  const squadIds = new Set(gwState.squad.map((s) => s.player.id));
  const lockedSet = new Set<number>(userConstraints?.lockedPlayerIds ?? []);
  const excludedSet = new Set<number>(userConstraints?.excludedPlayerIds ?? []);

  const recentBuyAgeById = new Map<number, number>();
  for (const tr of recentTransfers ?? []) {
    const age = gw - tr.event;
    if (age >= 1 && age <= 2) {
      const prev = recentBuyAgeById.get(tr.inId);
      if (prev === undefined || age < prev) recentBuyAgeById.set(tr.inId, age);
    }
  }

  const benchmarks = computeLeagueAnchorBenchmarks(dataset, gw, evalGws.length);
  const clubHealth = dataset.clubHealthByTeamId;

  const preClubCounts = new Map<number, number>();
  const preDefByClub = new Map<number, number>();
  let healthyPlayingGkCount = 0;
  let playingStartersCount = 0;
  let playingBenchCount = 0;

  const isPlayableNode = (n: ResolvedSquadPlayer): boolean => {
    if (n.isFlaggedOut || n.gwFixtures.length === 0) return false;
    if (n.isDoubtful && (n.player.chanceOfPlaying ?? 75) <= 50) return false;
    return n.gwXpts >= 2.0;
  };

  for (const s of gwState.squad) {
    preClubCounts.set(s.player.team.id, (preClubCounts.get(s.player.team.id) ?? 0) + 1);
    if (s.player.position.id <= 2) {
      preDefByClub.set(s.player.team.id, (preDefByClub.get(s.player.team.id) ?? 0) + 1);
    }
    if (starterIds.has(s.player.id)) {
      if (isPlayableNode(s)) playingStartersCount += 1;
    } else if (isPlayableNode(s)) {
      playingBenchCount += 1;
    }
    if (
      s.player.position.id === 1 &&
      !s.isFlaggedOut &&
      !(s.isDoubtful && (s.player.chanceOfPlaying ?? 75) <= 50) &&
      s.gwFixtures.length > 0 &&
      s.gwXpts >= 2.8 &&
      !isPlayerRotationVulnerable(s.player, gw)
    ) {
      healthyPlayingGkCount += 1;
    }
  }

  const reports: SquadXrayPlayerReport[] = [];

  for (const node of gwState.squad) {
    const p = node.player;
    const pos = p.position.id;
    const tp = p.tacticalProfile;
    const isStarter = starterIds.has(p.id);
    const isUserLocked = lockedSet.has(p.id) || node.isTransferredInThisGw;
    const isAnchor = isFranchiseCoreAnchor({
      node,
      gw,
      isFreeHit,
      horizonGwsCount: evalGws.length,
      teamFixtures: dataset.teamFixtures,
      benchmarks,
    });

    const gwFxs = dataset.teamFixtures[p.team.id]?.[gw] ?? [];
    const isBlankNow = gwFxs.length === 0;
    const isOutNow = node.isFlaggedOut || isPlayerOutInGw(p, gw);
    const isSevereDoubt = node.isDoubtful && (p.chanceOfPlaying ?? 75) <= 50;
    const isOneGwBanReturningNext =
      p.status === "s" &&
      p.returnFromGw === gw + 1 &&
      getPlayerGwXpts(p, gw + 1) >= 4.2;

    const isRotVuln = isPlayerRotationVulnerable(p, gw);
    const isDroppedOrFringe =
      tp?.trajectory === "dropped_risk" ||
      tp?.participationTier === "fringe" ||
      tp?.participationTier === "impact_sub";

    const gwMatchupDifficulty = isBlankNow
      ? 5.0
      : gwFxs.length >= 2
        ? 1.75
        : getTrueMatchupDifficulty(p, gwFxs[0]!, clubHealth);
    const next3MatchupDifficulty = computeAvgMatchupDifficulty({
      player: p,
      startGw: gw,
      count: 3,
      teamFixtures: dataset.teamFixtures,
      clubHealthByTeamId: clubHealth,
      plannedChipsByGw,
    });
    const next4MatchupDifficulty = computeAvgMatchupDifficulty({
      player: p,
      startGw: gw,
      count: 4,
      teamFixtures: dataset.teamFixtures,
      clubHealthByTeamId: clubHealth,
      plannedChipsByGw,
    });
    const future3MatchupDifficulty =
      gw < FPL_FINAL_GW
        ? computeAvgMatchupDifficulty({
            player: p,
            startGw: gw + 1,
            count: 3,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: clubHealth,
            plannedChipsByGw,
          })
        : next3MatchupDifficulty;

    let hasNearDgw = false;
    for (let off = 0; off <= 2 && gw + off <= FPL_FINAL_GW; off += 1) {
      if ((dataset.teamFixtures[p.team.id]?.[gw + off]?.length ?? 0) >= 2) {
        hasNearDgw = true;
        break;
      }
    }

    const oppLeak0 =
      gwFxs.length === 1
        ? getOpponentLeakiness(gwFxs[0]!.opponentId, gwFxs[0]!.difficulty, clubHealth)
        : 1.0;
    const oppAtt0 =
      gwFxs.length === 1
        ? (clubHealth?.[gwFxs[0]!.opponentId]?.attackStrengthRatio ?? 1.0)
        : 1.0;

    const hasEasyFixtureNow =
      gwFxs.length >= 2 ||
      (gwFxs.length === 1 &&
        (gwFxs[0]!.difficulty <= 2 ||
          gwMatchupDifficulty <= 2.68 ||
          (pos >= 3 && oppLeak0 >= 1.2) ||
          (pos === 2 && (node.gwXpts >= 4.5 || oppAtt0 <= 0.85))));

    const greenStatus = getProtectedGreenRunStatus(
      node,
      gw,
      isFreeHit,
      dataset.teamFixtures,
      clubHealth
    );

    let futureEasyCount = 0;
    for (let off = 1; off <= 3 && gw + off <= FPL_FINAL_GW; off += 1) {
      const fxs = dataset.teamFixtures[p.team.id]?.[gw + off] ?? [];
      if (fxs.length >= 2) {
        futureEasyCount += 1;
      } else if (fxs.length === 1) {
        const td = getTrueMatchupDifficulty(p, fxs[0]!, clubHealth);
        if (fxs[0]!.difficulty <= 2 || td <= 2.72) futureEasyCount += 1;
      }
    }
    const hasEasyRunNext =
      greenStatus.immediateTwoGwPlum ||
      greenStatus.nextTwoGwPlum ||
      greenStatus.immediatePlumStrongRun ||
      (futureEasyCount >= 2 && future3MatchupDifficulty <= 2.88);

    const fixtureTurnsToughNext =
      !hasNearDgw && hasEasyFixtureNow && future3MatchupDifficulty >= 3.35;

    const horizonXp = sumWindowXpts(p, evalGws);
    const posTopH = Math.max(10, benchmarks.posTopHorizonXpts[pos] ?? 20);
    const posShare = horizonXp / posTopH;
    const levelScore = computePlayerLevelScore({
      player: p,
      horizonXp,
      posTopHorizon: posTopH,
    });

    const r5Starts = tp?.recent5Starts ?? 0;
    const r5Returns = (tp?.recent5Goals ?? 0) + (tp?.recent5Assists ?? 0);
    const r5Xgi = (tp?.recent5Xg ?? 0) + (tp?.recent5Xa ?? 0);
    const formVal = p.form ?? 0;

    const isBlazingForm =
      !isOutNow &&
      !isSevereDoubt &&
      !isRotVuln &&
      r5Starts >= 3 &&
      ((formVal >= 5.6 && (r5Returns >= 2 || r5Xgi >= 1.65)) ||
        (tp?.formState === "surging" && formVal >= 4.8));

    const isColdOrStruggling =
      tp?.formState === "cold" ||
      tp?.trajectory === "cooling" ||
      (pos >= 3 &&
        r5Starts >= 3 &&
        r5Returns === 0 &&
        r5Xgi < 1.4 &&
        formVal < 3.4) ||
      (pos >= 3 &&
        r5Starts >= 4 &&
        r5Returns <= 1 &&
        r5Xgi < 1.05 &&
        formVal < 3.5) ||
      (pos === 2 &&
        !tp?.isOopAttacker &&
        r5Starts >= 3 &&
        r5Returns === 0 &&
        formVal < 2.65 &&
        next3MatchupDifficulty >= 2.95);

    const isBenchFodder =
      !isStarter &&
      !isBbPrep &&
      node.sellingPrice <= 45 &&
      node.gwXpts < 1.8 &&
      playingStartersCount >= 11 &&
      playingBenchCount >= 1;

    const isProtectedGk =
      pos === 1 &&
      !isBbPrep &&
      healthyPlayingGkCount >= 1 &&
      (!isStarter || (!isOutNow && !isSevereDoubt && !isBlankNow && node.gwXpts >= 2.8));

    const lockedProfit = Math.max(0, node.nowCost - node.sellingPrice);
    const recentAge = recentBuyAgeById.get(p.id);
    const recentFric =
      recentAge === 1 ? 0.85 : recentAge === 2 ? 0.45 : 0;
    const isStarterWorthyLevel =
      posShare >= 0.66 || node.gwXpts >= 4.4 || horizonXp >= posTopH * 0.66;

    let verdict: SquadXrayVerdict = "hold_now";
    let slotRole: SquadXraySlotRole = isStarter ? "performing_starter" : "bench_cover";
    let primaryReason: SquadXrayReasonCode = "strong_value_starter";
    let sellScore = 26;
    let protectedFromCasualSell = true;
    let recommendedMilpSellFriction = 0.85;

    // 1. User Lock / Franchise Anchor (Absolute Core)
    if (isUserLocked) {
      verdict = "core_lock";
      slotRole = "franchise_core";
      primaryReason = "franchise_anchor";
      sellScore = 2;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 12.0;
    } else if (isAnchor && !isChipUnlimited) {
      verdict = "core_lock";
      slotRole = "franchise_core";
      primaryReason = "franchise_anchor";
      sellScore = 4;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 12.0;
    }
    // 2. Bench Fodder (14th/15th-man enabler — NEVER waste solo FT outside Bench Boost,
    //    while keeping calibrated MILP friction so 2-move bench-to-Starting-XI upgrades unlock!)
    else if (isBenchFodder) {
      verdict = "hold_now";
      slotRole = "bench_fodder";
      primaryReason = "bench_fodder_hold";
      sellScore = 8;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 1.05;
    }
    // 3. Protected Healthy Goalkeeper (outside Bench Boost)
    else if (isProtectedGk) {
      verdict = "hold_now";
      slotRole = isStarter ? "performing_starter" : "bench_cover";
      primaryReason = "reliable_gk";
      sellScore = 10;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = isStarter ? 2.4 : 3.0;
    }
    // 4. Urgent Fires (Injured, Suspended >1GW, Blanking Starter, Dropped Starter)
    else if (
      (isOutNow && !isOneGwBanReturningNext) ||
      (isSevereDoubt && isStarter)
    ) {
      verdict = "urgent_sell";
      slotRole = "urgent_fire";
      primaryReason = "injured_or_suspended";
      sellScore = isStarter ? 96 : 84;
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = 0;
    } else if (isBlankNow && isStarter && !hasNearDgw) {
      verdict = "urgent_sell";
      slotRole = "urgent_fire";
      primaryReason = "blank_gw";
      sellScore = 90;
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = 0;
    } else if (isDroppedOrFringe && (isStarter || node.sellingPrice >= 52)) {
      verdict = "urgent_sell";
      slotRole = "urgent_fire";
      primaryReason = "dropped_or_fringe";
      sellScore = isStarter ? 88 : 78;
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = 0.05;
    }
    // 5. 1-GW Suspension Returning Next GW with Bench Cover -> Hold!
    else if (isOneGwBanReturningNext && playingBenchCount >= 1) {
      verdict = "hold_now";
      slotRole = "key_starter";
      primaryReason = "easy_run_ahead";
      sellScore = 22;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 1.85;
    }
    // 6. Rotation Vulnerable (non-bench-fodder, e.g., Calafiori)
    else if (isRotVuln) {
      verdict = isStarter || node.sellingPrice >= 50 ? "sell_candidate" : "watch";
      slotRole = isStarter ? "weak_link" : "bench_cover";
      primaryReason = "rotation_risk";
      sellScore =
        (p.rotationRiskByGw?.[gw] === "high" ? 74 : 64) +
        (isStarter ? 6 : -10);
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = isStarter ? 0.15 : 0.45;
    }
    // 7. Elite Performing Core (Truly top positional tier, nailed, fit, not cold)
    else if (
      !isColdOrStruggling &&
      posShare >= 0.88 &&
      levelScore >= 75 &&
      (hasEasyFixtureNow || hasEasyRunNext || isBlazingForm || node.gwXpts >= 4.8)
    ) {
      verdict = "core_lock";
      slotRole = "key_starter";
      primaryReason = hasNearDgw
        ? "dgw_ahead"
        : isBlazingForm
          ? "blazing_form"
          : hasEasyFixtureNow
            ? "easy_fixture_now"
            : hasEasyRunNext
              ? "easy_run_ahead"
              : "strong_value_starter";
      sellScore = clamp(Math.round(16 - (posShare - 0.88) * 40), 8, 16);
      protectedFromCasualSell = true;
      recommendedMilpSellFriction =
        hasEasyFixtureNow || hasNearDgw ? 1.85 : 1.5;
    }
    // 8. Near DGW / Blazing Form / Easy Fixture Now / Easy Run Next (only protect starter-worthy output!)
    else if (hasNearDgw) {
      verdict = "hold_now";
      slotRole = isStarter ? "key_starter" : "bench_cover";
      primaryReason = "dgw_ahead";
      sellScore = 15;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 2.15;
    } else if (isBlazingForm) {
      verdict = fixtureTurnsToughNext ? "watch" : "hold_now";
      slotRole = isStarter ? "key_starter" : "performing_starter";
      primaryReason = "blazing_form";
      sellScore = fixtureTurnsToughNext ? 34 : 18;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = hasEasyFixtureNow ? 1.55 : 1.2;
    } else if (hasEasyFixtureNow && !isColdOrStruggling && isStarterWorthyLevel) {
      verdict = fixtureTurnsToughNext ? "watch" : "hold_now";
      slotRole = isStarter ? "performing_starter" : "bench_cover";
      primaryReason = fixtureTurnsToughNext
        ? "fixture_turn_watch"
        : "easy_fixture_now";
      sellScore = fixtureTurnsToughNext ? 38 : 20;
      protectedFromCasualSell = !fixtureTurnsToughNext;
      recommendedMilpSellFriction = fixtureTurnsToughNext
        ? 0.85
        : node.gwXpts >= 4.7 || oppLeak0 >= 1.28 || gwFxs[0]?.difficulty === 2
          ? 1.25
          : 1.0;
    } else if (hasEasyRunNext && !isColdOrStruggling && isStarterWorthyLevel) {
      verdict = "hold_now";
      slotRole = isStarter ? "performing_starter" : "bench_cover";
      primaryReason = "easy_run_ahead";
      sellScore = 24;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 1.05;
    }
    // 9. Cold / Struggling Players (timing-sensitive without artificial GW0->GW1 cliffs!)
    else if (isColdOrStruggling) {
      if (hasEasyFixtureNow && (gwMatchupDifficulty <= 2.48 || node.gwXpts >= 4.7)) {
        verdict = "watch";
        slotRole = isStarter ? "weak_link" : "bench_cover";
        primaryReason = "easy_fixture_now";
        sellScore = 48;
        protectedFromCasualSell = false;
        recommendedMilpSellFriction = 0.48;
      } else if (
        next4MatchupDifficulty >= 3.12 ||
        gwMatchupDifficulty >= 3.25
      ) {
        verdict = "sell_candidate";
        slotRole = "weak_link";
        primaryReason = "cold_and_tough_run";
        sellScore = clamp(
          Math.round(68 + (next4MatchupDifficulty - 3.0) * 14),
          64,
          80
        );
        protectedFromCasualSell = false;
        recommendedMilpSellFriction = 0.12;
      } else if (
        gwFxs.length === 1 &&
        gwFxs[0]!.isHome &&
        node.gwXpts >= 4.5
      ) {
        verdict = "watch";
        slotRole = isStarter ? "weak_link" : "bench_cover";
        primaryReason = "cold_form";
        sellScore = 46;
        protectedFromCasualSell = false;
        recommendedMilpSellFriction = 0.4;
      } else {
        verdict = "sell_candidate";
        slotRole = "weak_link";
        primaryReason = "cold_form";
        sellScore = 62;
        protectedFromCasualSell = false;
        recommendedMilpSellFriction = 0.15;
      }
    }
    // 10. Tough Multi-GW Schedule Wall OR Low-Ceiling Starter Weak Link
    else if (
      (!hasEasyFixtureNow &&
        next4MatchupDifficulty >= 3.3 &&
        node.gwXpts < 4.4) ||
      (isStarter && !isStarterWorthyLevel && pos >= 2 && node.gwXpts < 4.15)
    ) {
      verdict = isStarter || node.sellingPrice >= 50 ? "sell_candidate" : "watch";
      slotRole = isStarter ? "weak_link" : "bench_cover";
      primaryReason =
        next4MatchupDifficulty >= 3.3 ? "tough_run_ahead" : "strong_value_starter";
      sellScore = clamp(
        Math.round(58 + Math.max(0, next4MatchupDifficulty - 3.1) * 14),
        56,
        74
      );
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = 0.18;
    }
    // 11. Solid Non-Starter Bench Cover
    else if (!isStarter) {
      verdict = "hold_now";
      slotRole = "bench_cover";
      primaryReason = "solid_bench_cover";
      sellScore = 28;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 0.95;
    }
    // 12. Solid Performing Regular Starter
    else if (
      (node.gwXpts >= 4.3 && next3MatchupDifficulty <= 3.35) ||
      (node.gwXpts >= 4.6 && future3MatchupDifficulty < 3.55) ||
      (levelScore >= 72 && future3MatchupDifficulty < 3.55)
    ) {
      verdict = "hold_now";
      slotRole = "performing_starter";
      primaryReason = "strong_value_starter";
      sellScore = 26;
      protectedFromCasualSell = true;
      recommendedMilpSellFriction = 0.9;
    } else {
      verdict = "watch";
      slotRole = "performing_starter";
      primaryReason =
        future3MatchupDifficulty >= 3.25 ? "fixture_turn_watch" : "strong_value_starter";
      sellScore = 42;
      protectedFromCasualSell = false;
      recommendedMilpSellFriction = 0.45;
    }

    // Add locked selling-value profit & anti-whipsaw friction cleanly
    const tvWeight = protectedFromCasualSell ? 0.15 : 0.06;
    recommendedMilpSellFriction = round2(
      recommendedMilpSellFriction +
        (verdict === "urgent_sell" ? 0 : lockedProfit * tvWeight + recentFric)
    );

    const shouldComputeReplacements =
      includeReplacements &&
      verdict !== "core_lock" &&
      slotRole !== "bench_fodder" &&
      (pos !== 1 || verdict === "urgent_sell" || isBbPrep);

    const replacementRes = shouldComputeReplacements
      ? buildSmartReplacementsForNode({
          outNode: node,
          outReportMeta: {
            isUrgent: verdict === "urgent_sell",
            isHold: verdict === "hold_now",
            isWatch: verdict === "watch",
            outHorizonXp: horizonXp,
            outGwXp: node.gwXpts,
          },
          gw,
          evalGws,
          gwState,
          dataset,
          isFreeHit,
          plannedChipsByGw,
          excludedSet,
          preClubCounts,
          preDefByClub,
          squadIds,
          benchmarks,
        })
      : { replacements: [], nearBudgetTarget: null };

    reports.push({
      node,
      isStarter,
      sellScore: Math.round(clamp(sellScore, 0, 100)),
      levelScore,
      verdict,
      slotRole,
      primaryReason,
      protectedFromCasualSell,
      recommendedMilpSellFriction,
      gwMatchupDifficulty: round2(gwMatchupDifficulty),
      next3MatchupDifficulty: round2(next3MatchupDifficulty),
      hasNearDgw,
      hasEasyFixtureNow,
      hasEasyRunNext,
      horizonSlots: getClubGwSlotsRange(
        dataset.teamFixtures,
        p.team.id,
        gw,
        Math.min(4, evalGws.length)
      ),
      replacements: replacementRes.replacements,
      nearBudgetTarget: replacementRes.nearBudgetTarget,
    });
  }

  // Sort from highest sell urgency down to untouchable core
  reports.sort(
    (a, b) =>
      VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict] ||
      b.sellScore - a.sellScore ||
      a.levelScore - b.levelScore
  );

  let urgentCount = 0;
  let sellCandidateCount = 0;
  let watchCount = 0;
  let holdCount = 0;
  let coreCount = 0;
  const topSellIds: number[] = [];

  for (const r of reports) {
    if (r.verdict === "urgent_sell") {
      urgentCount += 1;
      if (topSellIds.length < 3) topSellIds.push(r.node.player.id);
    } else if (r.verdict === "sell_candidate") {
      sellCandidateCount += 1;
      if (topSellIds.length < 3) topSellIds.push(r.node.player.id);
    } else if (r.verdict === "watch") {
      watchCount += 1;
    } else if (r.verdict === "hold_now") {
      holdCount += 1;
    } else {
      coreCount += 1;
    }
  }

  return {
    gameweekId: gw,
    horizonGws: evalGws,
    players: reports,
    urgentCount,
    sellCandidateCount,
    watchCount,
    holdCount,
    coreCount,
    squadIsHealthyToRoll: urgentCount === 0 && sellCandidateCount === 0,
    topSellIds,
  };
}
