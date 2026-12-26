import {
  FPL_MAX_PER_CLUB,
  FPL_SQUAD_QUOTA,
  FPL_SQUAD_SIZE,
  FPL_STARTING_BOUNDS,
  FPL_STARTING_SIZE,
} from "./fpl-rules";
import { mergeMilpIntoDoctorReport } from "./milp-client-bridge";
import {
  computeDoctorSuggest,
  computeIncomingSchedulePenalty,
  DEFAULT_DOCTOR_HORIZON_GWS,
  evaluateSquadGwProjection,
  extractPlayerGwOddsMetrics,
  FPL_FINAL_GW,
  FPL_HIT_COST,
  FPL_MAX_FREE_TRANSFERS,
  getOpponentLeakiness,
  getPlayerGwHaulProb,
  getPlayerGwXpts,
  getRemainingFreeTransfers,
  getTrueMatchupDifficulty,
  hasUpcomingSpecialGw,
  isEligibleIncomingTransferTarget,
  isIncomingScheduleTrap,
  isPlayerOutInGw,
  isPlayerRotationVulnerable,
  resolveDoctorTransferWindow,
  sumWindowXpts,
} from "./planner-engine";
import {
  analyzeSquadXray,
  isHeadToHeadHomeToAwaySwap,
} from "./squad-xray";
import type {
  DoctorMilpGwMove,
  DoctorMilpGwStep,
  DoctorMilpSummary,
  DoctorStrategyStyle,
  DoctorSuggestReport,
  DoctorUserConstraints,
  PlannerDataset,
  PlannerPlayer,
  PlannerRecentTransfer,
  ResolvedPlannerGwState,
  SquadXrayPlayerReport,
} from "./planner-types";
import type { FplChipCode } from "./profile";

/**
 * DoctorFPL Constrained Tactical Multi-Gameweek MILP Optimizer (`src/lib/milp-solver.ts`).
 *
 * Powered by HiGHS WebAssembly (`highs` — University of Edinburgh C++ MILP solver)
 * and supervised by the 15-Player Squad X-Ray Intelligence Layer (`src/lib/squad-xray.ts`):
 * - Monotonic buy-once/sell-once 5-GW formulation (zero whipsaw round-trips)
 * - Unified X-Ray sellability protection (`core_lock`, `hold_now`, `bench_fodder`, `reliable_gk`)
 * - Exact linear Head-to-Head Home->Away same-match prevention
 * - Multi-GW Buy-Window schedule trap blocking (`isIncomingScheduleTrap`) & entry timing
 * - Non-DGW same-club defensive double-up caps
 * - Realistic bench weighting (no phantom 15th-man fodder upgrades)
 * - Piecewise concave tiered Free-Transfer option value + frozen-horizon dampening
 *   (eliminating GW+2 end-of-window panic dumps and noisy sideways churn).
 */

type HighsColumnResult = {
  Primal: number;
};

type HighsSolveResult = {
  Status: string;
  ObjectiveValue: number;
  Columns: Record<string, HighsColumnResult>;
};

type HighsInstance = {
  solve: (
    problem: string,
    options?: Record<string, string | number | boolean>
  ) => HighsSolveResult;
};

let cachedHighsPromise: Promise<HighsInstance> | null = null;

async function getHighsInstance(): Promise<HighsInstance> {
  if (!cachedHighsPromise) {
    cachedHighsPromise = (async () => {
      const mod = (await import("highs")) as unknown as {
        default: () => Promise<HighsInstance>;
      };
      return mod.default();
    })();
  }
  return cachedHighsPromise;
}

function round1(val: number): number {
  return Number.isFinite(val) ? Math.round(val * 10) / 10 : 0;
}

function fmtCoef(val: number): string {
  const rounded = Math.round(val * 10000) / 10000;
  return rounded.toFixed(4);
}

/**
 * Computes style-aware effective expected points for player `p` in `gw`:
 * - `balanced`: risk-neutral expected points (pure EV).
 * - `safe`: rewards high-ownership template stability + `P(>=8)` floor; penalizes rotation risk.
 * - `differential`: rewards explosive `P(>=10)` / `P(>=15)` ceiling & low-ownership (`<=18%`) upside
 *   WITHOUT penalizing high-ownership stars (never sabotages `Gabriel` / `Haaland`).
 */
export function computeStyleAdjustedGwScore(
  player: PlannerPlayer,
  gw: number,
  style: DoctorStrategyStyle
): number {
  const baseXp = getPlayerGwXpts(player, gw);
  if (baseXp <= 0) return 0;
  if (style === "balanced") return baseXp;

  const own = player.selectedByPercent ?? 0;
  const haul = getPlayerGwHaulProb(player, gw);
  const tails = player.tailsByGw?.[gw];
  const p8 = tails?.[0] ?? Math.min(0.6, haul * 1.9);
  const p15 = tails?.[1] ?? haul * 0.28;
  const rot = player.rotationRiskByGw?.[gw];

  if (style === "safe") {
    const ownShield = Math.min(0.32, (own / 100) * 0.45);
    const floorBonus = p8 * 0.22;
    const rotPenalty = rot === "high" ? -0.58 : rot === "medium" ? -0.28 : 0;
    const tierBonus =
      player.tacticalProfile?.participationTier === "ironman" ? 0.12 : 0;
    return Math.max(0, baseXp + ownShield + floorBonus + tierBonus + rotPenalty);
  }

  // `differential` (Disciplined Rank Chaser — meaningful upside without sacrificing >2 xP!)
  const lowOwnLift =
    baseXp >= 3.8
      ? own <= 10
        ? 0.28
        : own <= 18
          ? 0.17
          : own <= 24
            ? 0.08
            : 0
      : 0;
  const ceilingLift = haul * 0.95 + p15 * 1.25;
  return Math.max(0, baseXp + lowOwnLift + ceilingLift);
}

function selectMilpCandidatePool({
  gwState,
  dataset,
  evalGws,
  isFreeHit,
  isWildcard,
  plannedChipsByGw,
  excludedSet,
  style,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  evalGws: ReadonlyArray<number>;
  isFreeHit: boolean;
  isWildcard: boolean;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  excludedSet: ReadonlySet<number>;
  style: DoctorStrategyStyle;
}): PlannerPlayer[] {
  const gw0 = evalGws[0]!;
  const ownedIds = new Set(gwState.squad.map((s) => s.player.id));
  const byId = new Map<number, PlannerPlayer>();

  // 1. Always include all 15 currently owned players
  for (const s of gwState.squad) {
    byId.set(s.player.id, s.player);
  }

  // Identify top 8 easiest-schedule / highest-xG clubs across ALL 20 Premier League teams
  // so no club entering a green fixture run (Chelsea, Liverpool, Arsenal, etc.) is EVER blind-spotted!
  const topGreenClubIds = new Set<number>(
    dataset.teams
      .map((t) => {
        let fdrSum = 0;
        let fxCnt = 0;
        let gw0Xg = 0;
        let gw0Cs = 0;
        for (const g of evalGws) {
          for (const fx of dataset.teamFixtures[t.id]?.[g] ?? []) {
            fdrSum += fx.difficulty;
            fxCnt += 1;
            if (g === gw0) {
              if (typeof fx.teamExpectedGoals === "number") gw0Xg += fx.teamExpectedGoals;
              if (typeof fx.cleanSheetProb === "number") gw0Cs += fx.cleanSheetProb;
            }
          }
        }
        const avgFdr = fxCnt > 0 ? fdrSum / fxCnt : 4.5;
        return {
          id: t.id,
          score: isFreeHit
            ? gw0Xg * 1.8 + gw0Cs * 2.2 - avgFdr * 0.6
            : -avgFdr + gw0Xg * 0.25 + gw0Cs * 0.4,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.id)
  );

  // 2. Adaptive Candidate Pool:
  //    - Free Hit (1 GW): wide GW0 ceiling pool (`6/14/16/12`) + cheapest £3.8m-£4.2m bench enablers!
  //    - Wildcard (8 GWs): wide long-term pool (`5/14/16/12`) + cheap backup GK + playing bench!
  //    - Regular Transfers: balanced 5-GW pool (`4/13/15/11`) + guaranteed representation from top 8 green clubs!
  const horizonCapByPos: Record<number, number> = isFreeHit
    ? { 1: 4, 2: 10, 3: 12, 4: 8 }
    : isWildcard
      ? { 1: 5, 2: 14, 3: 16, 4: 12 }
      : { 1: 4, 2: 13, 3: 15, 4: 11 };
  const gw0CapByPos: Record<number, number> = isFreeHit
    ? { 1: 6, 2: 14, 3: 16, 4: 12 }
    : { 1: 2, 2: 4, 3: 4, 4: 4 };
  const cheapCapByPos: Record<number, number> = isFreeHit
    ? { 1: 3, 2: 3, 3: 3, 4: 2 }
    : isWildcard
      ? { 1: 3, 2: 3, 3: 3, 4: 2 }
      : { 1: 1, 2: 2, 3: 2, 4: 2 };

  for (const pos of [1, 2, 3, 4]) {
    // Allow cheapest £3.8m-£4.2m bench fodder on Free Hit (all positions) and Wildcard backup GK!
    if (isFreeHit || (isWildcard && pos === 1)) {
      const cheapFodder = dataset.players
        .filter(
          (p) =>
            p.position.id === pos &&
            !ownedIds.has(p.id) &&
            !excludedSet.has(p.id) &&
            p.status !== "u" &&
            p.nowCost <= (pos === 1 ? 41 : pos === 2 ? 41 : 45)
        )
        .sort(
          (a, b) =>
            a.nowCost - b.nowCost ||
            getPlayerGwXpts(b, gw0) - getPlayerGwXpts(a, gw0)
        )
        .slice(0, isFreeHit ? 3 : 2);
      for (const f of cheapFodder) {
        byId.set(f.id, f);
      }
    }

    const marketPos = dataset.players.filter((p) => {
      if (p.position.id !== pos) return false;
      if (ownedIds.has(p.id)) return false;
      if (excludedSet.has(p.id)) return false;
      if (p.status === "u" || p.status === "i" || p.status === "s") return false;
      if (p.status === "d" && (p.chanceOfPlaying ?? 0) < 75) return false;
      if (p.chanceOfPlaying !== null && p.chanceOfPlaying < 75) return false;
      if (sumWindowXpts(p, evalGws) < 3.0 && getPlayerGwXpts(p, gw0) < 1.2) {
        return false;
      }
      const isReturning = p.tacticalProfile?.trajectory === "returning_star";
      if (
        !isReturning &&
        (p.tacticalProfile?.trajectory === "dropped_risk" ||
          p.tacticalProfile?.participationTier === "fringe" ||
          p.tacticalProfile?.participationTier === "impact_sub")
      ) {
        return false;
      }
      // On Wildcard (8-GW rebuild), allow any fit starter with strong horizon xP even if GW0 is tough
      if (isWildcard) {
        return sumWindowXpts(p, evalGws) >= evalGws.length * 2.0;
      }
      // Require player to be eligible in AT LEAST one active GW (`gw0`, `gw1`, or `gw2`)
      const activeSample = evalGws.slice(0, isFreeHit ? 1 : 3);
      const anyActiveEligible = activeSample.some((g) =>
        isEligibleIncomingTransferTarget({
          player: p,
          gw: g,
          isFreeHit,
          teamFixtures: dataset.teamFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
          plannedChipsByGw,
        })
      );
      return anyActiveEligible;
    });

    const scored = marketPos.map((p) => {
      let hScore = 0;
      for (const g of evalGws) {
        hScore += computeStyleAdjustedGwScore(p, g, style);
      }
      let g0Score = computeStyleAdjustedGwScore(p, gw0, style);
      if (isFreeHit) {
        const odds = extractPlayerGwOddsMetrics(p, gw0, dataset);
        g0Score += getPlayerGwHaulProb(p, gw0) * 1.4;
        if (p.position.id <= 2 && odds.cleanSheetPct !== null) {
          g0Score += ((odds.cleanSheetPct - 28) / 100) * 1.1;
        } else if (p.position.id >= 3 && odds.anytimeGoalPct !== null) {
          g0Score += ((odds.anytimeGoalPct - 25) / 100) * 1.2;
        }
      }
      return { p, hScore, g0Score };
    });

    for (const row of [...scored]
      .sort((a, b) => b.hScore - a.hScore || a.p.nowCost - b.p.nowCost)
      .slice(0, horizonCapByPos[pos] ?? 16)) {
      byId.set(row.p.id, row.p);
    }
    for (const row of [...scored]
      .filter((r) =>
        isWildcard ||
        isEligibleIncomingTransferTarget({
          player: r.p,
          gw: gw0,
          isFreeHit,
          teamFixtures: dataset.teamFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
          plannedChipsByGw,
        })
      )
      .sort((a, b) => b.g0Score - a.g0Score || b.hScore - a.hScore)
      .slice(0, gw0CapByPos[pos] ?? 5)) {
      byId.set(row.p.id, row.p);
    }
    for (const row of [...scored]
      .filter((r) => r.p.status === "a" && (isFreeHit || r.g0Score >= 1.8))
      .sort((a, b) => a.p.nowCost - b.p.nowCost || b.hScore - a.hScore)
      .slice(0, cheapCapByPos[pos] ?? 4)) {
      byId.set(row.p.id, row.p);
    }

    // League-Wide 20-Club Green-Run Visibility Guarantee:
    // Ensures top attackers/defenders from the top 8 green-fixture / high-xG clubs ALWAYS enter the pool!
    if (pos >= 2) {
      const clubPicked = new Map<number, number>();
      const capPerGreenClub = pos === 2 ? 1 : 2;
      for (const row of [...scored]
        .filter((r) => topGreenClubIds.has(r.p.team.id))
        .sort((a, b) =>
          isFreeHit
            ? b.g0Score - a.g0Score
            : b.hScore - a.hScore || b.g0Score - a.g0Score
        )) {
        const curCnt = clubPicked.get(row.p.team.id) ?? 0;
        if (curCnt >= capPerGreenClub) continue;
        byId.set(row.p.id, row.p);
        clubPicked.set(row.p.team.id, curCnt + 1);
      }
    }
  }

  return Array.from(byId.values());
}

/**
 * Computes consistent future-GW (`w >= 1`) sell friction aligned with Squad X-Ray
 * so future roadmap steps never casually dump `bench_fodder`, `reliable_gk`, or
 * fit players entering plum fixtures (`IPS H`, `CRY A`, `FUL H`, `SUN H`, etc.).
 */
function computeFutureGwSellFriction({
  player,
  g,
  xray0Report,
  lockedProfit,
  dataset,
  isOverBudget,
  hasBbInHorizon,
  healthyPlayingGkCount,
  plannedChipsByGw,
}: {
  player: PlannerPlayer;
  g: number;
  xray0Report: SquadXrayPlayerReport | undefined;
  lockedProfit: number;
  dataset: PlannerDataset;
  isOverBudget: boolean;
  hasBbInHorizon: boolean;
  healthyPlayingGkCount: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
}): number {
  if (isOverBudget) return 0.35;
  if (isPlayerOutInGw(player, g)) return 0;

  if (xray0Report?.slotRole === "bench_fodder" && !hasBbInHorizon) {
    return 1.25;
  }
  if (
    player.position.id === 1 &&
    !hasBbInHorizon &&
    healthyPlayingGkCount >= 1
  ) {
    return 2.4;
  }

  const tp = player.tacticalProfile;
  const isRotVuln = isPlayerRotationVulnerable(player, g);
  const isCold = tp?.formState === "cold" || tp?.trajectory === "cooling";
  const rawXp = getPlayerGwXpts(player, g);
  const gFxs = dataset.teamFixtures[player.team.id]?.[g] ?? [];

  if (isRotVuln) {
    return 0.18 + lockedProfit * 0.06;
  }

  // Keep future-GW sell friction on the EXACT same calibrated `0.15..1.45` scale as GW0
  // so MILP never rolls GW0 purely to exploit an artificial friction cliff in GW1!
  let fric = 0.35;
  if (gFxs.length >= 2) {
    fric = 2.0;
  } else if (gFxs.length === 1) {
    const fx = gFxs[0]!;
    const clubHealth = dataset.clubHealthByTeamId;
    const td = getTrueMatchupDifficulty(player, fx, clubHealth);
    const oppLeak = getOpponentLeakiness(fx.opponentId, fx.difficulty, clubHealth);
    const oppAtt = clubHealth?.[fx.opponentId]?.attackStrengthRatio ?? 1.0;

    const isEasyNow =
      fx.difficulty <= 2 ||
      td <= 2.68 ||
      (player.position.id >= 3 && oppLeak >= 1.22) ||
      (player.position.id === 2 && (rawXp >= 4.6 || oppAtt <= 0.85));

    let futureEasy = 0;
    for (let off = 1; off <= 2 && g + off <= FPL_FINAL_GW; off += 1) {
      if (plannedChipsByGw?.[g + off] === "wildcard") break;
      const nFxs = dataset.teamFixtures[player.team.id]?.[g + off] ?? [];
      if (nFxs.length >= 2) futureEasy += 1;
      else if (nFxs.length === 1) {
        const nTd = getTrueMatchupDifficulty(player, nFxs[0]!, clubHealth);
        if (nFxs[0]!.difficulty <= 2 || nTd <= 2.72) futureEasy += 1;
      }
    }

    if (isEasyNow && !isCold && rawXp >= 4.2) {
      fric = rawXp >= 4.8 || fx.difficulty <= 2 || oppLeak >= 1.28 ? 1.2 : 0.95;
    } else if (futureEasy >= 2 && !isCold && rawXp >= 4.1) {
      fric = 1.0;
    } else if (!isCold && (tp?.formState === "surging" || (player.form ?? 0) >= 5.6)) {
      fric = 1.15;
    } else if (!isCold && rawXp >= 4.5) {
      fric = 0.85;
    } else if (isCold && isEasyNow && (td <= 2.48 || rawXp >= 4.7)) {
      fric = 0.45;
    } else if (isCold && fx.isHome && rawXp >= 4.5) {
      fric = 0.35;
    } else if (isCold) {
      fric = 0.15;
    }
  }

  return fric + lockedProfit * (isCold ? 0.06 : 0.14);
}

/**
 * Wraps LP linear expression terms cleanly so HiGHS parses fast with short lines.
 */
function formatWrappedTerms(terms: ReadonlyArray<string>, perLine = 10): string {
  const lines: string[] = [];
  for (let i = 0; i < terms.length; i += perLine) {
    lines.push(terms.slice(i, i + perLine).join(" "));
  }
  return lines.join("\n  ");
}

/**
 * Solves the exact Multi-Gameweek Fantasy Premier League optimization problem via HiGHS MILP,
 * guided by the 15-player Squad X-Ray engine.
 */
export async function solveMultiGwMilp({
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws = DEFAULT_DOCTOR_HORIZON_GWS,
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
}): Promise<DoctorMilpSummary | null> {
  const firstTry = await solveMultiGwMilpInternal({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
    maxActiveTransferGws: 3,
    timeLimitSec: 0.95,
  });
  if (firstTry) return firstTry;

  // Guaranteed fast fallback: exact 2-active-GW MILP + full 5-GW XI & Captaincy
  return solveMultiGwMilpInternal({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
    maxActiveTransferGws: 2,
    timeLimitSec: 0.95,
  });
}

async function solveMultiGwMilpInternal({
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws = DEFAULT_DOCTOR_HORIZON_GWS,
  plannedChipsByGw,
  recentTransfers,
  userConstraints,
  maxActiveTransferGws = 3,
  timeLimitSec = 0.95,
}: {
  gwState: ResolvedPlannerGwState;
  dataset: PlannerDataset;
  isFreeSetupGw?: boolean;
  horizonGws?: number;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  recentTransfers?: ReadonlyArray<PlannerRecentTransfer>;
  userConstraints?: DoctorUserConstraints;
  maxActiveTransferGws?: number;
  timeLimitSec?: number;
}): Promise<DoctorMilpSummary | null> {
  if (!gwState.isCompleteSquad) return null;

  const t0 = Date.now();
  const gw0 = gwState.gameweekId;
  // Unified single-mind Doctor Suggest brain (one authoritative optimal decision for every manager)
  const style: DoctorStrategyStyle = "balanced";
  const nearSpecialGw = hasUpcomingSpecialGw(dataset, gw0, 3);
  const isFreeHit = gwState.activeChip === "freehit";
  const isWildcard = gwState.activeChip === "wildcard";
  const isChipUnlimited = isFreeSetupGw || isFreeHit || isWildcard;
  const isOverBudget = gwState.bankTenths < 0;

  // Wildcard solves an exact 8-GW long-term structural optimum (`activeTransferGws = 1`)
  // while Free Hit solves a pure 1-GW ceiling optimum (`[gw0]`).
  const effectiveHorizonReq = isWildcard ? 8 : horizonGws;
  const { evalGwList } = resolveDoctorTransferWindow({
    gw: gw0,
    isFreeHit,
    horizonGws: effectiveHorizonReq,
    plannedChipsByGw,
  });
  const maxEvalGws = isWildcard ? 8 : 5;
  const evalGws = evalGwList.slice(0, Math.max(1, Math.min(maxEvalGws, evalGwList.length)));
  const H = evalGws.length;

  // Run fast (<0.5ms) 15-player Squad X-Ray to govern sell protections, locks & Roll bias
  const xray0 = analyzeSquadXray({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
    includeReplacements: false,
  });
  const xrayById = new Map(xray0.players.map((r) => [r.node.player.id, r]));

  const lockedSet = new Set<number>(userConstraints?.lockedPlayerIds ?? []);
  const excludedSet = new Set<number>(userConstraints?.excludedPlayerIds ?? []);

  // Protect manually transferred-in players + Franchise Core Anchors from automated liquidation
  for (const s of gwState.squad) {
    if (s.isTransferredInThisGw) {
      lockedSet.add(s.player.id);
    }
    const xr = xrayById.get(s.player.id);
    if (
      !isChipUnlimited &&
      !isOverBudget &&
      xr?.slotRole === "franchise_core"
    ) {
      lockedSet.add(s.player.id);
    }
  }

  const pool = selectMilpCandidatePool({
    gwState,
    dataset,
    evalGws,
    isFreeHit,
    isWildcard,
    plannedChipsByGw,
    excludedSet,
    style,
  });
  const P = pool.length;
  if (P < FPL_SQUAD_SIZE) return null;

  const ownedNodeById = new Map(gwState.squad.map((s) => [s.player.id, s]));

  const healthyPlayingGkCount = gwState.squad.filter(
    (s) =>
      s.player.position.id === 1 &&
      !s.isFlaggedOut &&
      s.gwFixtures.length > 0 &&
      s.gwXpts >= 2.8
  ).length;
  const healthyOutfieldCount = gwState.squad.filter(
    (s) =>
      s.player.position.id >= 2 &&
      !s.isFlaggedOut &&
      !(s.isDoubtful && (s.player.chanceOfPlaying ?? 75) <= 50) &&
      s.gwFixtures.length > 0 &&
      s.gwXpts >= 2.0
  ).length;

  const hasBbInHorizon = evalGws.some(
    (g) => (g === gw0 ? gwState.activeChip : plannedChipsByGw?.[g]) === "bboost"
  );
  const initialFt = isChipUnlimited ? 1 : getRemainingFreeTransfers(gwState);
  const maxHitsPerGw =
    isOverBudget
      ? 2
      : Math.max(0, Math.min(2, userConstraints?.maxHitsPerGw ?? 1));

  // Pre-compute per-player sell/buy prices & initial defensive counts per club
  const sellPriceByIdx: number[] = new Array(P);
  const buyPriceByIdx: number[] = new Array(P);
  const lockedProfitByIdx: number[] = new Array(P);
  const isInitialOwned: boolean[] = new Array(P);
  const preDefByClub = new Map<number, number>();

  let totalInitialOwnedSell = 0;
  for (let i = 0; i < P; i += 1) {
    const p = pool[i]!;
    const owned = ownedNodeById.get(p.id);
    isInitialOwned[i] = Boolean(owned);
    buyPriceByIdx[i] = p.nowCost;
    sellPriceByIdx[i] = owned ? owned.sellingPrice : p.nowCost;
    lockedProfitByIdx[i] = owned ? Math.max(0, owned.nowCost - owned.sellingPrice) : 0;
    if (owned) {
      totalInitialOwnedSell += owned.sellingPrice;
      if (p.position.id <= 2) {
        preDefByClub.set(p.team.id, (preDefByClub.get(p.team.id) ?? 0) + 1);
      }
    }
  }
  const totalInitialWealth = gwState.bankTenths + totalInitialOwnedSell;

  // Build tightened CPLEX LP model cleanly
  const objCoef = new Map<string, number>();
  const constraints: string[] = [];
  const bounds: string[] = [];
  const generals: string[] = [];
  const binaries: string[] = [];

  const addObj = (coef: number, varName: string) => {
    if (!Number.isFinite(coef) || Math.abs(coef) < 1e-6) return;
    objCoef.set(varName, (objCoef.get(varName) ?? 0) + coef);
  };

  const GAMMA = isWildcard ? 0.96 : 0.945;
  // On Wildcard & Free Hit, lock `activeTransferGws = 1` so the solver builds ONE optimal
  // long-term (8-GW) or single-GW (1-GW) 15-man squad without gaming GW+1 punt flips!
  const activeTransferGws =
    isFreeHit || isWildcard ? 1 : Math.min(H, maxActiveTransferGws);
  const lastActW = activeTransferGws - 1;

  for (let w = 0; w < H; w += 1) {
    const g = evalGws[w]!;
    const isActiveTransferW = w < activeTransferGws;
    const squadWIdx = isActiveTransferW ? w : lastActW;
    const chipW = g === gw0 ? gwState.activeChip : (plannedChipsByGw?.[g] ?? null);
    const isUnlimitedW =
      isActiveTransferW &&
      ((w === 0 && isChipUnlimited) || chipW === "wildcard" || chipW === "freehit");
    const isBbW = chipW === "bboost";
    const isTcW = chipW === "3xc";

    // Smooth 5-GW discount curve for regular transfers (`[1.0, 0.94, 0.87, 0.76, 0.64]`) so
    // strong 4-5 GW fixture runs (Chelsea, Arsenal, Liverpool, etc.) aren't chopped in half on GW+3/+4!
    const REGULAR_HORIZON_DISC = [1.0, 0.94, 0.87, 0.76, 0.64] as const;
    const disc = isWildcard
      ? Math.pow(GAMMA, w)
      : (REGULAR_HORIZON_DISC[w] ?? Math.pow(GAMMA, w));

    // Calibrated bench weights:
    // - Free Hit: ultra-lean bench (`0.006` outfield / `0.001` GK) so max ££ goes into the 11 starters!
    // - Wildcard: strong playing outfield bench (`0.048`) + cheap backup GK (`0.003` outside BB)!
    const outfieldBenchWeight = isBbW
      ? 0
      : isFreeHit
        ? 0.006
        : isWildcard
          ? 0.048
          : healthyOutfieldCount >= 12
            ? 0.025
            : 0.065;
    const gkBenchWeight = isBbW
      ? 0
      : isFreeHit
        ? 0.001
        : isWildcard
          ? 0.003
          : 0.015;
    const capMult = isTcW ? 2.0 : 1.0;

    for (let i = 0; i < P; i += 1) {
      const p = pool[i]!;
      const sVar = `s_${i}_${squadWIdx}`;
      const xVar = `x_${i}_${w}`;
      const cVar = `c_${i}_${w}`;
      const benchWeight = p.position.id === 1 ? gkBenchWeight : outfieldBenchWeight;

      bounds.push(`0 <= ${xVar} <= 1`, `0 <= ${cVar} <= 1`);

      const baseEffXp = computeStyleAdjustedGwScore(p, g, style);
      const rawXp = getPlayerGwXpts(p, g);
      // Direct Cached Odds API precision edge on GW0 (amplified on Free Hit & Bench Boost)
      let oddsAdj = 0;
      if (w === 0 && rawXp > 0) {
        const odds = extractPlayerGwOddsMetrics(p, g, dataset);
        if (p.position.id <= 2 && odds.cleanSheetPct !== null) {
          const csWeight = isFreeHit ? 1.35 : isBbW ? 0.85 : 0.42;
          oddsAdj = Math.max(-0.35, Math.min(0.6, ((odds.cleanSheetPct - 28) / 100) * csWeight));
        } else if (p.position.id >= 3) {
          const attWeight = isFreeHit ? 1.45 : isBbW ? 0.75 : 0.45;
          if (odds.anytimeGoalPct !== null) {
            oddsAdj += Math.max(-0.35, Math.min(0.65, ((odds.anytimeGoalPct - 25) / 100) * attWeight));
          }
          if (odds.teamXg !== null) {
            oddsAdj += Math.max(-0.2, Math.min(0.35, (odds.teamXg - 1.45) * 0.18 * attWeight));
          }
        }
        if (isFreeHit) {
          oddsAdj += getPlayerGwHaulProb(p, g) * 0.45;
        }
      }
      const effXp = Math.max(0, baseEffXp + oddsAdj);

      // Objective: Starting XI points + calibrated bench cover EV + Captain multiplier
      addObj(disc * (effXp - benchWeight * rawXp), xVar);
      addObj(disc * benchWeight * rawXp, sVar);

      // Captaincy score (boosted cleanly by live Odds API goalscorer edge on GW0)
      let capScore = effXp;
      if (w === 0 && rawXp > 0) {
        const capOdds = extractPlayerGwOddsMetrics(p, g, dataset);
        if (capOdds.anytimeGoalPct !== null) {
          capScore += (capOdds.anytimeGoalPct / 100) * 0.45;
        }
      }
      addObj(disc * capMult * capScore, cVar);

      // Must own to start; must start to captain
      constraints.push(`xs_${i}_${w}: ${xVar} - ${sVar} <= 0`);
      constraints.push(`cx_${i}_${w}: ${cVar} - ${xVar} <= 0`);

      if (!isActiveTransferW) continue;

      binaries.push(sVar);

      // 1. Outgoing Sell Friction governed directly by 15-player Squad X-Ray
      let sellFric = 0;
      if (!isUnlimitedW && isInitialOwned[i]) {
        const xr0 = xrayById.get(p.id);
        if (w === 0) {
          const baseFric = xr0?.recommendedMilpSellFriction ?? 1.0;
          if (isOverBudget) {
            sellFric =
              xr0?.slotRole === "bench_fodder"
                ? 1.25
                : Math.min(1.6, baseFric * 0.55);
          } else if (
            initialFt >= FPL_MAX_FREE_TRANSFERS &&
            xr0?.verdict !== "core_lock" &&
            xr0?.slotRole !== "bench_fodder"
          ) {
            // At 5 FT (burn ceiling): soften non-core friction so clean free upgrades unlock
            sellFric = baseFric * 0.52;
          } else if (
            initialFt === 4 &&
            !nearSpecialGw &&
            xr0?.verdict !== "core_lock" &&
            xr0?.slotRole !== "bench_fodder"
          ) {
            // At 4 FT (normal GW): soften mild friction so we don't roll blindly into 5-FT wall
            sellFric = baseFric * 0.72;
          } else {
            sellFric = baseFric;
          }
        } else {
          sellFric = computeFutureGwSellFriction({
            player: p,
            g,
            xray0Report: xr0,
            lockedProfit: lockedProfitByIdx[i] ?? 0,
            dataset,
            isOverBudget,
            hasBbInHorizon,
            healthyPlayingGkCount,
            plannedChipsByGw,
          });
        }
      }

      // 2. Incoming Buy-Window Schedule Quality & Hard Trap Gate
      let buySchedAdj = 0;
      let isBuyBlockedW = false;
      if (!isInitialOwned[i]) {
        if (excludedSet.has(p.id) || isPlayerOutInGw(p, g)) {
          isBuyBlockedW = true;
        } else if (!isUnlimitedW) {
          const isTrapW = isIncomingScheduleTrap({
            player: p,
            gw: g,
            isFreeHit,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw,
          });
          if (isTrapW) {
            isBuyBlockedW = true;
          } else {
            const rawSchedPen = computeIncomingSchedulePenalty({
              player: p,
              gw: g,
              isFreeHit,
              teamFixtures: dataset.teamFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
              plannedChipsByGw,
            });
            // At GW0 (`w === 0`), reward clean 5-GW green runs & penalize tough entry;
            // at future GWs (`w >= 1`), NEVER grant positive delay bonuses (eliminates artificial GW0->GW1 roll arbitrage!).
            buySchedAdj =
              w === 0
                ? rawSchedPen * 0.4
                : Math.min(0, rawSchedPen * 0.35);
          }
        }
      }

      if (w === 0) {
        if (isInitialOwned[i]) {
          if (sellFric > 0) {
            addObj(disc * sellFric, sVar);
          }
          if (lockedSet.has(p.id)) {
            bounds.push(`${sVar} = 1`);
          }
        } else {
          if (isBuyBlockedW) {
            bounds.push(`${sVar} = 0`);
          } else if (Math.abs(buySchedAdj) > 1e-4) {
            addObj(disc * buySchedAdj, sVar);
          }
        }
      } else {
        if (isInitialOwned[i]) {
          constraints.push(`mo_${i}_${w}: ${sVar} - s_${i}_${w - 1} <= 0`);
          if (sellFric > 0) {
            addObj(-disc * sellFric, `s_${i}_${w - 1}`);
            addObj(disc * sellFric, sVar);
          }
          if (lockedSet.has(p.id)) {
            bounds.push(`${sVar} = 1`);
          }
        } else {
          constraints.push(`mo_${i}_${w}: ${sVar} - s_${i}_${w - 1} >= 0`);
          if (excludedSet.has(p.id)) {
            bounds.push(`${sVar} = 0`);
          } else if (isBuyBlockedW) {
            // Cannot initiate a buy of `p` during a schedule-trap GW `w` (may still keep if bought earlier)
            constraints.push(`nt_${i}_${w}: ${sVar} - s_${i}_${w - 1} <= 0`);
          } else if (Math.abs(buySchedAdj) > 1e-4) {
            addObj(disc * buySchedAdj, sVar);
            addObj(-disc * buySchedAdj, `s_${i}_${w - 1}`);
          }
        }
      }
    }

    // 1. Exact Starting XI formation bounds (ALL 5 GWs!)
    const allX = Array.from({ length: P }, (_, i) => `x_${i}_${w}`);
    constraints.push(
      `xi_tot_${w}: ${formatWrappedTerms(allX.map((v) => `+ ${v}`))} = ${isBbW ? FPL_SQUAD_SIZE : FPL_STARTING_SIZE}`
    );
    if (!isBbW) {
      for (const pos of [1, 2, 3, 4] as const) {
        const posX = [];
        for (let i = 0; i < P; i += 1) {
          if (pool[i]!.position.id === pos) posX.push(`+ x_${i}_${w}`);
        }
        const bnd = FPL_STARTING_BOUNDS[pos];
        if (bnd.min === bnd.max) {
          constraints.push(`xi_p${pos}_${w}: ${formatWrappedTerms(posX)} = ${bnd.min}`);
        } else {
          constraints.push(`xi_p${pos}l_${w}: ${formatWrappedTerms(posX)} >= ${bnd.min}`);
          constraints.push(`xi_p${pos}u_${w}: ${formatWrappedTerms(posX)} <= ${bnd.max}`);
        }
      }
    }

    // 2. Exactly 1 Captain (ALL 5 GWs!)
    const allC = Array.from({ length: P }, (_, i) => `+ c_${i}_${w}`);
    constraints.push(`cap_${w}: ${formatWrappedTerms(allC)} = 1`);

    if (!isActiveTransferW) continue;

    // 3. Exact 15-man positional quotas (2 GK, 5 DEF, 5 MID, 3 FWD)
    for (const pos of [1, 2, 3, 4] as const) {
      const posVars = [];
      for (let i = 0; i < P; i += 1) {
        if (pool[i]!.position.id === pos) posVars.push(`+ s_${i}_${w}`);
      }
      constraints.push(
        `sq_p${pos}_${w}: ${formatWrappedTerms(posVars)} = ${FPL_SQUAD_QUOTA[pos]}`
      );
    }

    // 4. Exact <= 3 players per club + Non-DGW Defensive Double-Up Guard
    const byClub = new Map<number, string[]>();
    const defByClub = new Map<number, string[]>();
    for (let i = 0; i < P; i += 1) {
      const tid = pool[i]!.team.id;
      const arr = byClub.get(tid) ?? [];
      arr.push(`+ s_${i}_${w}`);
      byClub.set(tid, arr);
      if (pool[i]!.position.id <= 2) {
        const dArr = defByClub.get(tid) ?? [];
        dArr.push(`+ s_${i}_${w}`);
        defByClub.set(tid, dArr);
      }
    }
    for (const [tid, vars] of byClub.entries()) {
      if (vars.length > FPL_MAX_PER_CLUB) {
        constraints.push(`cl_${tid}_${w}: ${formatWrappedTerms(vars)} <= ${FPL_MAX_PER_CLUB}`);
      }
    }
    if (!isUnlimitedW && !isOverBudget) {
      for (const [tid, dVars] of defByClub.entries()) {
        if (dVars.length <= 1) continue;
        const hasDgw =
          (dataset.teamFixtures[tid]?.[g]?.length ?? 0) >= 2 ||
          (g < FPL_FINAL_GW && (dataset.teamFixtures[tid]?.[g + 1]?.length ?? 0) >= 2);
        const clubH = dataset.clubHealthByTeamId?.[tid];
        const leak = clubH?.defenceLeakinessRatio ?? 1.0;
        const leagueRank = clubH?.leagueRank ?? 10;
        if (!hasDgw && (leagueRank > 2 || leak > 0.74)) {
          const cap = Math.max(1, preDefByClub.get(tid) ?? 0);
          if (dVars.length > cap) {
            constraints.push(`dd_${tid}_${w}: ${formatWrappedTerms(dVars)} <= ${cap}`);
          }
        }
      }
    }

    // 4B. Exact Linear Head-to-Head Same-Match Home->Away Prevention
    // Mathematically forbids selling a fit HOME player and buying their AWAY opponent in the exact same match!
    if (!isUnlimitedW && !isOverBudget) {
      for (let outIdx = 0; outIdx < P; outIdx += 1) {
        if (!isInitialOwned[outIdx]) continue;
        const outP = pool[outIdx]!;
        if (isPlayerOutInGw(outP, g) || isPlayerRotationVulnerable(outP, g)) continue;
        const outFxs = dataset.teamFixtures[outP.team.id]?.[g] ?? [];
        if (outFxs.length !== 1 || !outFxs[0]!.isHome) continue;
        const oppTid = outFxs[0]!.opponentId;
        for (let inIdx = 0; inIdx < P; inIdx += 1) {
          if (isInitialOwned[inIdx]) continue;
          const inP = pool[inIdx]!;
          if (inP.team.id !== oppTid) continue;
          if (
            isHeadToHeadHomeToAwaySwap({
              outPlayer: outP,
              inPlayer: inP,
              gw: g,
              teamFixtures: dataset.teamFixtures,
            })
          ) {
            if (w === 0) {
              constraints.push(`h2h_${outIdx}_${inIdx}_0: s_${inIdx}_0 - s_${outIdx}_0 <= 0`);
            } else {
              constraints.push(
                `h2h_${outIdx}_${inIdx}_${w}: s_${inIdx}_${w} - s_${inIdx}_${w - 1} + s_${outIdx}_${w - 1} - s_${outIdx}_${w} <= 1`
              );
            }
          }
        }
      }
    }

    // 5. Exact Bank Conservation
    {
      const cashTerms: string[] = [`B_${w}`];
      for (let i = 0; i < P; i += 1) {
        const effPrice = isInitialOwned[i] ? sellPriceByIdx[i] : buyPriceByIdx[i];
        cashTerms.push(`+ ${effPrice} s_${i}_${w}`);
      }
      constraints.push(`bk_${w}: ${formatWrappedTerms(cashTerms)} = ${totalInitialWealth}`);
    }
    bounds.push(`0 <= B_${w} <= 2500`);

    // 6. Exact Transfer Counting, 1..5 FT Rollover & Paid `-4` Hits
    if (w === 0) {
      const unownedTerms: string[] = [];
      for (let i = 0; i < P; i += 1) {
        if (!isInitialOwned[i]) unownedTerms.push(`- s_${i}_0`);
      }
      constraints.push(`tr_0: T_0 ${formatWrappedTerms(unownedTerms)} = 0`);
    } else {
      const deltaTerms: string[] = [];
      for (let i = 0; i < P; i += 1) {
        if (!isInitialOwned[i]) {
          deltaTerms.push(`- s_${i}_${w}`, `+ s_${i}_${w - 1}`);
        }
      }
      constraints.push(`tr_${w}: T_${w} ${formatWrappedTerms(deltaTerms)} = 0`);
    }
    generals.push(`T_${w}`, `F_${w}`, `H_${w}`);

    if (w === 0) {
      bounds.push(
        `F_0 = ${Math.max(0, Math.min(FPL_MAX_FREE_TRANSFERS, initialFt))}` // i18n-exempt: HiGHS LP bound
      );
    } else {
      bounds.push(`1 <= F_${w} <= ${FPL_MAX_FREE_TRANSFERS}`);
      addObj(0.001, `F_${w}`);
    }

    if (isUnlimitedW) {
      bounds.push(`0 <= T_${w} <= 15`);
      bounds.push(`H_${w} = 0`); // i18n-exempt: HiGHS LP bound
      if (w + 1 < activeTransferGws) {
        constraints.push(`ft_nxt_${w}: F_${w + 1} - F_${w} = 0`);
      }
    } else {
      const maxTrW = Math.min(
        FPL_MAX_FREE_TRANSFERS + maxHitsPerGw,
        Math.max(4, (w === 0 ? initialFt : FPL_MAX_FREE_TRANSFERS) + maxHitsPerGw)
      );
      bounds.push(`0 <= T_${w} <= ${maxTrW}`);
      bounds.push(`0 <= H_${w} <= ${maxHitsPerGw}`);

      constraints.push(`ft_cap_${w}: T_${w} - H_${w} - F_${w} <= 0`);
      constraints.push(`hit_le_t_${w}: H_${w} - T_${w} <= 0`);

      const hitCostObj = isOverBudget
        ? FPL_HIT_COST + 1.35
        : FPL_HIT_COST + 0.35;
      addObj(-disc * hitCostObj, `H_${w}`);

      // Calibrated anti-churn transfer cost: prevents sideways noise without blocking real upgrades
      const churnCost = isOverBudget
        ? 0.25
        : w === 0
          ? initialFt >= FPL_MAX_FREE_TRANSFERS
            ? 0.08
            : initialFt === 4 && !nearSpecialGw
              ? 0.12
              : initialFt === 3 && !nearSpecialGw
                ? 0.16
                : initialFt === 2
                  ? 0.2
                  : 0.26
          : 0.34;
      addObj(-disc * churnCost, `T_${w}`);

      if (w + 1 < activeTransferGws) {
        constraints.push(`ft_nxt_${w}: F_${w + 1} - F_${w} + T_${w} - H_${w} <= 1`);
      }
    }
  }

  // Piecewise Concave Terminal Free-Transfer Option Value (`F_{activeTransferGws} = 1 + f_2 + f_3 + f_4 + f_5`)
  // Because `w2 > w3 > w4 > w5` is strictly concave under maximization, continuous `[0,1]` step
  // variables fill in exact order (`1->2` highest value, `4->5` lowest) with ZERO MIP overhead!
  if (!isFreeHit && evalGws[lastActW]! < FPL_FINAL_GW) {
    generals.push(`F_${activeTransferGws}`);
    bounds.push(`1 <= F_${activeTransferGws} <= ${FPL_MAX_FREE_TRANSFERS}`);
    const lastG = evalGws[lastActW]!;
    const lastChip = lastG === gw0 ? gwState.activeChip : (plannedChipsByGw?.[lastG] ?? null);
    const lastUnlim =
      (lastActW === 0 && isChipUnlimited) || lastChip === "wildcard" || lastChip === "freehit";
    if (lastUnlim) {
      constraints.push(`ft_end: F_${activeTransferGws} - F_${lastActW} = 0`);
    } else {
      constraints.push(
        `ft_end: F_${activeTransferGws} - F_${lastActW} + T_${lastActW} - H_${lastActW} <= 1`
      );
    }

    bounds.push("0 <= f_2 <= 1", "0 <= f_3 <= 1", "0 <= f_4 <= 1", "0 <= f_5 <= 1");
    constraints.push(`ft_pw: F_${activeTransferGws} - f_2 - f_3 - f_4 - f_5 = 1`);

    // Strictly concave decreasing marginal FT values calibrated to real FPL dynamic-programming EV:
    // - 1->2 FT (`~1.25 xP`) preserves flexibility without over-rolling genuine +3..+7 xP upgrades!
    // - 2->3 FT (`~0.55 xP`) lets 2-FT squads act decisively instead of hoarding endlessly!
    // - 4->5 FT (`-0.75 xP`) strictly discourages hitting the 5-FT burn wall outside imminent DGW/BGW!
    const baseTierVals: [number, number, number, number] = nearSpecialGw
      ? [1.75, 1.05, 0.45, -0.15]
      : [1.25, 0.55, 0.05, -0.75];
    const healthyBoost =
      xray0.squadIsHealthyToRoll && !isOverBudget && initialFt === 1 ? 0.25 : 0;
    const endDisc = Math.pow(GAMMA, activeTransferGws);

    addObj(endDisc * (baseTierVals[0] + healthyBoost), "f_2");
    addObj(endDisc * baseTierVals[1], "f_3");
    addObj(endDisc * baseTierVals[2], "f_4");
    addObj(endDisc * baseTierVals[3], "f_5");
  }

  // Tiny bank tie-breaker (`0.002` per £0.1m remaining)
  addObj(0.002, `B_${lastActW}`);

  const objTerms: string[] = [];
  for (const [varName, coef] of objCoef.entries()) {
    if (Math.abs(coef) < 1e-5) continue;
    objTerms.push(`${coef >= 0 ? "+" : "-"} ${fmtCoef(Math.abs(coef))} ${varName}`);
  }

  const lpString = [
    "Maximize",
    ` obj: ${formatWrappedTerms(objTerms)}`,
    "Subject To", // i18n-exempt: CPLEX LP section header
    ...constraints.map((c) => ` ${c}`),
    "Bounds",
    ...bounds.map((b) => ` ${b}`),
    "General",
    ` ${formatWrappedTerms(generals, 16)}`,
    "Binary",
    ` ${formatWrappedTerms(binaries, 16)}`,
    "End",
  ].join("\n");

  let result: HighsSolveResult;
  try {
    const highs = await getHighsInstance();
    result = highs.solve(lpString, {
      time_limit: timeLimitSec,
      mip_rel_gap: 0.0008,
      mip_abs_gap: 0.22,
      output_flag: false,
    });
  } catch {
    return null;
  }

  if (
    !result ||
    (result.Status !== "Optimal" &&
      result.Status !== "Time limit reached") || // i18n-exempt: HiGHS solver status string
    !result.Columns
  ) {
    return null;
  }

  const colVal = (name: string): number => result.Columns[name]?.Primal ?? 0;

  // Decode full horizon roadmap and evaluate exact Auto-Sub EV net gains against zero-transfer baseline
  const basePlayers = gwState.squad.map((s) => s.player);
  let baseHorizonXi = 0;
  let baseGw0Xi = 0;
  for (let w = 0; w < H; w += 1) {
    const g = evalGws[w]!;
    const chipW = g === gw0 ? gwState.activeChip : (plannedChipsByGw?.[g] ?? null);
    const ev = evaluateSquadGwProjection(basePlayers, dataset.teamFixtures, g, chipW, gw0);
    if (w === 0) baseGw0Xi = ev.xiXpts;
    baseHorizonXi += ev.xiXpts;
  }

  const roadmap: DoctorMilpGwStep[] = [];
  let totalMilpHorizonXi = 0;
  let totalMilpHitsPts = 0;
  let milpGw0Xi = 0;
  let milpGw0HitPts = 0;

  for (let w = 0; w < H; w += 1) {
    const g = evalGws[w]!;
    const isActW = w < activeTransferGws;
    const sqIdx = isActW ? w : lastActW;
    const chipW = g === gw0 ? gwState.activeChip : (plannedChipsByGw?.[g] ?? null);
    const isUnlimW =
      isActW && ((w === 0 && isChipUnlimited) || chipW === "wildcard" || chipW === "freehit");
    const squadW: PlannerPlayer[] = [];
    const outsW: PlannerPlayer[] = [];
    const insW: PlannerPlayer[] = [];
    let capId: number | null = null;

    for (let i = 0; i < P; i += 1) {
      const ownedW = colVal(`s_${i}_${sqIdx}`) > 0.5;
      if (ownedW) squadW.push(pool[i]!);
      if (isActW) {
        const prevOwned =
          w === 0 ? isInitialOwned[i] : colVal(`s_${i}_${w - 1}`) > 0.5;
        if (prevOwned && !ownedW) outsW.push(pool[i]!);
        if (!prevOwned && ownedW) insW.push(pool[i]!);
      }
      if (colVal(`c_${i}_${w}`) > 0.5) capId = pool[i]!.id;
    }

    if (squadW.length !== FPL_SQUAD_SIZE) return null;

    const moves: DoctorMilpGwMove[] = [];
    const unusedIns = [...insW];
    for (const outP of outsW) {
      const idx = unusedIns.findIndex((inp) => inp.position.id === outP.position.id);
      if (idx === -1) continue;
      const inP = unusedIns.splice(idx, 1)[0]!;
      const remGws = evalGws.slice(w);
      const outSell =
        w === 0 ? (ownedNodeById.get(outP.id)?.sellingPrice ?? outP.nowCost) : outP.nowCost;
      moves.push({
        outPlayer: outP,
        inPlayer: inP,
        outSellingPrice: outSell,
        inCost: inP.nowCost,
        gwXptsGain: round1(getPlayerGwXpts(inP, g) - getPlayerGwXpts(outP, g)),
        horizonXptsGain: round1(sumWindowXpts(inP, remGws) - sumWindowXpts(outP, remGws)),
      });
    }

    const evW = evaluateSquadGwProjection(squadW, dataset.teamFixtures, g, chipW, gw0);

    const ftBefore =
      w === 0
        ? Math.max(0, Math.min(FPL_MAX_FREE_TRANSFERS, initialFt))
        : (roadmap[w - 1]?.freeTransfersAfter ?? 1);
    const hitsW = isUnlimW ? 0 : Math.max(0, moves.length - ftBefore);
    const ftAfter = isUnlimW
      ? ftBefore
      : Math.min(FPL_MAX_FREE_TRANSFERS, Math.max(0, ftBefore - moves.length) + 1);

    const hitPtsW = hitsW * FPL_HIT_COST;
    if (w === 0) {
      milpGw0Xi = evW.xiXpts;
      milpGw0HitPts = hitPtsW;
    }
    totalMilpHorizonXi += evW.xiXpts;
    totalMilpHitsPts += hitPtsW;

    const capPlayer = squadW.find((p) => p.id === (capId ?? evW.captainId)) ?? null;

    roadmap.push({
      gameweekId: g,
      freeTransfersBefore: ftBefore,
      freeTransfersAfter: ftAfter,
      hitsTaken: hitsW,
      bankAfterTenths: Math.max(0, Math.round(colVal(`B_${sqIdx}`))),
      projectedXiXpts: round1(evW.xiXpts),
      captainId: capPlayer?.id ?? null,
      captainName: capPlayer?.webName ?? null,
      moves,
    });
  }

  const totalNet = round1(totalMilpHorizonXi - totalMilpHitsPts - baseHorizonXi);
  if (!isOverBudget && result.Status !== "Optimal" && totalNet < 0) {
    return null;
  }

  return {
    solver: "highs_milp",
    status: result.Status === "Optimal" ? "Optimal" : "Feasible",
    solveMs: Math.max(1, Date.now() - t0),
    horizonGws: evalGws,
    style,
    totalHorizonXiNetGain: totalNet,
    immediateGwNetGain: round1(milpGw0Xi - milpGw0HitPts - baseGw0Xi),
    roadmap,
  };
}

/**
 * Full World-Class Server-Side Doctor Suggest (`computeDoctorSuggestWithMilp`):
 * Runs the baseline report + 15-player Squad X-Ray and upgrades transfer advice,
 * Roll Lookahead, and 5-GW Roadmap via Constrained Tactical HiGHS MILP + Post-MILP Sanity Gate.
 */
export async function computeDoctorSuggestWithMilp({
  gwState,
  dataset,
  isFreeSetupGw = false,
  horizonGws = DEFAULT_DOCTOR_HORIZON_GWS,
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
}): Promise<DoctorSuggestReport> {
  const baseReport = computeDoctorSuggest({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
  });

  if (!gwState.isCompleteSquad) return baseReport;

  const squadXray = analyzeSquadXray({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
    includeReplacements: true,
  });

  const milp = await solveMultiGwMilp({
    gwState,
    dataset,
    isFreeSetupGw,
    horizonGws,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
  });

  return mergeMilpIntoDoctorReport({
    baseReport: { ...baseReport, squadXray },
    milp,
    gwState,
    dataset,
    isFreeSetupGw,
    plannedChipsByGw,
    recentTransfers,
    userConstraints,
  });
}
