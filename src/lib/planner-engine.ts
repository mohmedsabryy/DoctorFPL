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
  ChipRadarRecommendation,
  ChipTipItem,
  ExpertRatingBreakdown,
  ExpertRatingInsight,
  PlannerChipAvailability,
  PlannerChipHalf,
  PlannerDataset,
  PlannerDraftOrigin,
  PlannerDraftPayload,
  PlannerGwDecision,
  PlannerGwFixtureTile,
  PlannerHistoricalChip,
  PlannerLineupPlan,
  PlannerNextGwSlot,
  PlannerPlayer,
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

export const ALL_FPL_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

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
  return safePurchase + Math.floor(profit / 2);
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

  const permanentTransfers = transfers.filter(
    (tr) => !freeHitEvents.has(tr.event)
  );

  return squadIds.map((playerId) => {
    for (let i = permanentTransfers.length - 1; i >= 0; i -= 1) {
      const tr = permanentTransfers[i]!;
      if (tr.elementIn === playerId && tr.elementInCost > 0) {
        return { id: playerId, purchasePrice: tr.elementInCost };
      }
    }

    if (firstEvent > 1 && firstEventValueMap?.has(playerId)) {
      const historicalVal = firstEventValueMap.get(playerId)!;
      if (historicalVal > 0) {
        return { id: playerId, purchasePrice: historicalVal };
      }
    }

    const meta = playerPriceMap.get(playerId);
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

export function getPlayerGwXpts(
  player: PlannerPlayer,
  gameweekId: number
): number {
  const val = player.xptsByGw[gameweekId];
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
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
  teamFixtures?: PlannerDataset["teamFixtures"]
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
    const outPenalty = isPlayerOut(p) || xpts <= 0 ? -100 : 0;
    const fxs = getFixturesForPlayer(p);
    const hasHome = fxs.some((f) => f.isHome);
    const isDgw = fxs.length >= 2;
    const startsRatio =
      p.teamFinishedFixtures > 0
        ? (p.starts ?? 0) / p.teamFinishedFixtures
        : 0.75;
    const fullyFit =
      !isPlayerOut(p) && (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100);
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

  // Realistic Captaincy & Vice-Captaincy Selection (strictly grounded in xPts + fitness)
  const captainCandidateScore = (p: PlannerPlayer): number => {
    const xpts = getPlayerGwXpts(p, gameweekId);
    if (isPlayerOut(p) || xpts <= 0) return -100;

    const fxs = getFixturesForPlayer(p);
    const isDgw = fxs.length >= 2;
    const hasHome = fxs.some((f) => f.isHome);
    const pos = toPosId(p.position.id);

    // Protect against 1-pt injury cameo traps when another elite starter is close
    const knockRiskPenalty =
      p.chanceOfPlaying !== null && p.chanceOfPlaying < 75
        ? -0.85
        : p.chanceOfPlaying !== null && p.chanceOfPlaying < 100
          ? -0.28
          : 0;

    // Tie-breakers (< 0.09) favor explosive attackers & penalty takers on equal xPts
    const ceilingTieBreak =
      (pos >= 3 ? 0.045 : pos === 2 ? 0 : -0.06) +
      (p.penaltiesOrder === 1 ? 0.022 : 0) +
      (isDgw ? 0.02 : hasHome ? 0.012 : 0);

    return xpts + knockRiskPenalty + ceilingTieBreak;
  };

  const startersByCaptainScore = [...starters].sort(
    (a, b) => captainCandidateScore(b) - captainCandidateScore(a)
  );
  const captainPlayer = startersByCaptainScore[0] ?? starters[0] ?? null;
  const captainId = captainPlayer?.id ?? null;

  const captainOpponentIds = new Set(
    captainPlayer
      ? getFixturesForPlayer(captainPlayer).map((f) => f.opponentId)
      : []
  );

  // Vice-Captain prefers a 100% fit starter (and breaks close ties toward a different match)
  const viceCandidates = starters
    .filter((p) => p.id !== captainId)
    .sort((a, b) => {
      const sameMatchA =
        captainPlayer &&
        (a.team.id === captainPlayer.team.id ||
          captainOpponentIds.has(a.team.id));
      const sameMatchB =
        captainPlayer &&
        (b.team.id === captainPlayer.team.id ||
          captainOpponentIds.has(b.team.id));
      const scoreA = captainCandidateScore(a) + (sameMatchA ? 0 : 0.06);
      const scoreB = captainCandidateScore(b) + (sameMatchB ? 0 : 0.06);
      return scoreB - scoreA;
    });

  const viceCaptainId = viceCandidates[0]?.id ?? starters[1]?.id ?? null;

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
 * while strictly respecting budget (`bank >= 0`), positional quotas, and `<= 3` per club.
 */
export function autoCompleteSquadWithinBudget({
  currentSquad,
  availableBankTenths,
  players,
  baseGw,
}: {
  currentSquad: ReadonlyArray<PlannerSquadMember>;
  availableBankTenths: number;
  players: ReadonlyArray<PlannerPlayer>;
  baseGw: number;
}): { squad: PlannerSquadMember[]; remainingBankTenths: number } {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const workingSquad: PlannerSquadMember[] = [];
  const usedIds = new Set<number>();
  const clubCounts = new Map<number, number>();
  const posCounts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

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

  const minFloorByPos: Record<FplPositionId, number> = {
    1: 40,
    2: 40,
    3: 45,
    4: 45,
  };
  for (const p of players) {
    const pos = toPosId(p.position.id);
    if (p.nowCost > 0 && p.nowCost < minFloorByPos[pos]) {
      minFloorByPos[pos] = p.nowCost;
    }
  }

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

  // Order missing slots so the 11 Core Starters (including #1 Starting GKP!) pick first,
  // followed by the 4 value-optimized Bench Enablers.
  const targetOrder: Array<{ pos: FplPositionId; benchRole: boolean }> = [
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
      const gw1 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 1));
      const gw2 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 2));
      const gw3 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 3));
      const gw4 = getPlayerGwXpts(p, Math.min(FPL_FINAL_GW, baseGw + 4));
      const frontWeighted =
        gw0 * 1.7 + gw1 * 1.32 + gw2 * 1.05 + gw3 * 0.82 + gw4 * 0.68;

      const immediateFixtures = p.nextFixtures.filter(
        (fx) => fx.gameweekId === baseGw
      );
      const nextGwFixtures = p.nextFixtures.filter(
        (fx) => fx.gameweekId === baseGw + 1
      );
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
        if (pos === 1 && !isBenchBudgetSlot && p.nowCost > 56) return false;
        if (isPlayerOut(p)) return false;

        if (strictFixtures && !isBenchBudgetSlot) {
          if (isPlayerDoubtful(p)) return false;
          const gwFx = p.nextFixtures.filter((fx) => fx.gameweekId === baseGw);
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
      gw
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

    for (const move of decision.transfers) {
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
        if (clubCountAfterOut >= FPL_MAX_PER_CLUB) continue;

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

    const mappedLineup = mapLineupThroughMoves(
      decision.lineup ?? preGwLineup,
      appliedMoves,
      playerMap
    );
    const resolvedLineup = reconcileLineupForSquad(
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
        isFlaggedOut: isPlayerOut(p),
        isDoubtful: isPlayerDoubtful(p),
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

  const topPoolByPos = new Map<number, PlannerPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const list = dataset.players
      .filter((p) => {
        if (p.position.id !== pos || currentIds.has(p.id) || isPlayerOut(p)) {
          return false;
        }
        if (isPlayerDoubtful(p)) return false;
        const curGwFx = dataset.teamFixtures[p.team.id]?.[gw] ?? [];
        // Never suggest buying into an immediate Blank GW
        if (curGwFx.length === 0) return false;
        // Avoid buying into a single brutal Away FDR 5 fixture
        if (
          curGwFx.length === 1 &&
          !curGwFx[0]!.isHome &&
          curGwFx[0]!.difficulty >= 5
        ) {
          return false;
        }
        // Require real minutes track record or active form
        const fin = Math.max(1, p.teamFinishedFixtures || 1);
        const startRatio = (p.starts ?? 0) / fin;
        if (p.teamFinishedFixtures >= 4 && startRatio < 0.58 && (p.form ?? 0) < 4.0) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          getPlayerGwXpts(b, gw) * 1.35 +
          getPlayerHorizonXpts(b, gw, 4) -
          (getPlayerGwXpts(a, gw) * 1.35 + getPlayerHorizonXpts(a, gw, 4))
      )
      .slice(0, 32);
    topPoolByPos.set(pos, list);
  }

  const scoredSuggestions: Array<{
    priorityScore: number;
    item: SmartTransferSuggestion;
  }> = [];
  const usedInIds = new Set<number>();

  for (const outNode of outCandidates) {
    const isStarter = starterIdsSet.has(outNode.player.id);
    const maxBudget = outNode.sellingPrice + Math.max(0, gwState.bankTenths);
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
    const bbAvailableInHalf = gwState.chips.bboost.status === "available";

    let urgencyBonus = 0;
    let reasonKind: SmartUpgradeReasonKind = "starter_upgrade";
    if (outNode.isFlaggedOut || outNode.isDoubtful) {
      urgencyBonus = isStarter ? 5.8 : 1.8;
      reasonKind = "fix_injury";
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

      if (h3Gain <= 0.6) continue;
      // Never suggest selling a fit starter who has an easy Home (FDR 1-2) match this GW for a GW downgrade
      if (
        isStarter &&
        !outNode.isFlaggedOut &&
        !outNode.isDoubtful &&
        !isNonPlaying &&
        outHasEasyHomeThisGw &&
        outNode.gwXpts >= 4.2 &&
        gwGain < 0.25
      ) {
        continue;
      }
      if (extraHitForOneMoreMove > 0 && net3GwAfterHit < 0.4 && urgencyBonus < 4) {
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
        reasonKind === "starter_upgrade" && inAvgFdr3 <= 2.4
          ? "fixture_swing"
          : reasonKind;

      const fin = Math.max(1, cand.teamFinishedFixtures || 1);
      const nailedBonus = ((cand.starts ?? 0) / fin) >= 0.88 ? 0.85 : 0;
      const fixtureEaseBonus = Math.max(0, (3.3 - inAvgFdr3) * 1.15);

      const priorityScore =
        (net3GwAfterHit * 1.15 + gwGain * 0.9 + urgencyBonus + nailedBonus + fixtureEaseBonus) *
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

type ScoredChipCandidate = ChipTipItem & {
  score: number;
  playerObj?: PlannerPlayer;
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

const TC_FDR_MULTIPLIER: Record<number, number> = {
  1: 1.38,
  2: 1.24,
  3: 0.92,
  4: 0.64,
  5: 0.46,
};

/**
 * Evaluates a starter's true explosive Haul Ceiling for Triple Captain:
 * - Strictly rejects tough Away single matches (`!isHome && difficulty >= 4`, e.g., `NEW (A)`, `ARS (A)`)
 *   and single `FDR 5` matches unless `allowEmergencyFallback` is set.
 * - Intelligently compares an Easy Home Single GW (`FDR 1-2` Home) against a Tough Double GW
 *   by weighting each fixture's Home/Away venue and opponent defensive leakiness!
 */
function scoreTcStarterCandidate(
  node: ResolvedSquadPlayer,
  allowEmergencyFallback: boolean
): number | null {
  if (node.isFlaggedOut || node.isDoubtful || node.gwXpts <= 0) return null;
  const fxList = node.gwFixtures;
  if (fxList.length === 0) return null;

  // Attackers (MID/FWD) are vastly superior TC targets over GKP/DEF
  if (!allowEmergencyFallback && node.player.position.id <= 2) return null;

  if (fxList.length === 1) {
    const fx = fxList[0]!;
    if (!allowEmergencyFallback) {
      // NEVER suggest Triple Captain in a tough Away match (`FDR >= 4`) or any single `FDR 5`!
      if (!fx.isHome && fx.difficulty >= 4) return null;
      if (fx.difficulty >= 5) return null;
      // Even Away `FDR 3` is discouraged unless very high projection
      if (!fx.isHome && fx.difficulty === 3 && node.gwXpts < 6.4) return null;
    }

    const venueMult = fx.isHome ? 1.24 : 0.82;
    const fdrMult = TC_FDR_MULTIPLIER[fx.difficulty] ?? 0.92;
    const penEdge = node.player.penaltiesOrder === 1 ? 1.07 : 1;
    const easyHomeSurge =
      fx.isHome && fx.difficulty === 1
        ? 4.2
        : fx.isHome && fx.difficulty === 2
          ? 3.1
          : !fx.isHome && fx.difficulty <= 2
            ? 1.1
            : -1.4;

    return node.gwXpts * venueMult * fdrMult * penEdge + easyHomeSurge;
  }

  // Double / Triple Gameweek (`fxList.length >= 2`): evaluate combined match quality vs easy single Home
  let weightedQualitySum = 0;
  let hasEasyHomeLeg = false;
  let allToughAway = true;

  for (const fx of fxList) {
    const vMult = fx.isHome ? 1.2 : 0.85;
    const dMult = TC_FDR_MULTIPLIER[fx.difficulty] ?? 0.9;
    weightedQualitySum += vMult * dMult;
    if (fx.isHome && fx.difficulty <= 2) hasEasyHomeLeg = true;
    if (fx.isHome || fx.difficulty <= 3) allToughAway = false;
  }

  const avgQuality = weightedQualitySum / fxList.length;
  const penEdge = node.player.penaltiesOrder === 1 ? 1.07 : 1;
  const dgwContextAdj = hasEasyHomeLeg
    ? 3.8
    : allToughAway
      ? -4.8
      : 1.6;

  return node.gwXpts * avgQuality * penEdge + dgwContextAdj;
}

/**
 * Smart Non-Overlapping 4-Chip Strategy Engine 2.0:
 * - Triple Captain: Enforces Home / Easy-FDR (`1-2`) or high-ceiling DGW; blocks tough Away traps (`NEW (A)`);
 *   compares Easy Single Home vs Tough DGW by true Haul Ceiling, and prioritizes TC's prime fixture.
 * - Wildcard: Detects urgent Squad Crisis (3+ injuries/non-starters/tough walls) AND plans pre-DGW setup
 *   (`WC` in `GW D-1/D-2` -> `BB` in `DGW D`).
 * - Bench Boost: Targets Double GWs and 4/4 playing green-fixture benches, synergized right after Wildcard.
 * - Free Hit: Targets Blank GWs and isolated 1-week fixture bottlenecks where the squad rebounds in `GW + 1`.
 */
export function computeChipWindowRadar(
  horizonMap: ReadonlyMap<number, ResolvedPlannerGwState>,
  activeGw: number,
  optimalXiXptsByGw?: Record<number, number>,
  teamFixtures?: PlannerDataset["teamFixtures"]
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
  const blockedAdvisoryTips: ChipTipItem[] = [];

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
    if (sampleWindowState?.chips[code].status === "used_official") {
      continue;
    }

    const list: ScoredChipCandidate[] = [];

    const collectTcForWindow = (emergencyFallback: boolean) => {
      for (let gw = wStart; gw <= wEnd; gw += 1) {
        const state = horizonMap.get(gw);
        if (!state || !state.isCompleteSquad) continue;
        if (state.activeChip !== null && state.activeChip !== "3xc") continue;

        let bestNode: ResolvedSquadPlayer | null = null;
        let bestHaulScore = -Infinity;

        for (const s of state.starters) {
          const haulScore = scoreTcStarterCandidate(s, emergencyFallback);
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
          // A bench player only counts as genuinely playing if fit AND projected >= 1.4 xP
          const playingBench = state.bench.filter(
            (b) =>
              !b.isFlaggedOut &&
              !b.isDoubtful &&
              b.gwFixtures.length > 0 &&
              b.gwXpts >= 1.4
          );
          const playingBenchCount = playingBench.length;
          const deadBenchCount = 4 - playingBenchCount;
          const isDgwWeek =
            playingBench.filter((b) => b.gwFixtures.length >= 2).length >= 2 ||
            leagueDgwCount >= 4;

          // Never recommend playing Bench Boost when 2+ bench players don't play!
          if (
            playingBenchCount < 3 ||
            (state.benchXpts < 7.2 && !isDgwWeek)
          ) {
            continue;
          }

          const homeEasyBenchCount = playingBench.filter((b) =>
            b.gwFixtures.some((f) => f.difficulty <= 2 || (f.isHome && f.difficulty <= 3))
          ).length;
          const dgwBenchCount = playingBench.filter(
            (b) => b.gwFixtures.length >= 2
          ).length;

          const bbScore =
            state.benchXpts * 1.45 +
            playingBenchCount * 1.5 -
            deadBenchCount * 6.0 +
            homeEasyBenchCount * 0.85 +
            dgwBenchCount * 2.4 +
            (leagueDgwCount >= 4 ? 5.5 : 0);

          list.push({
            code: "bboost",
            half,
            gameweekId: gw,
            gainPts: round1(
              Math.max(state.benchXpts, leagueDgwCount >= 4 ? state.benchXpts + 4.5 : state.benchXpts)
            ),
            playingBenchCount,
            isDgwChip: isDgwWeek,
            score: bbScore,
          });
        } else if (code === "freehit") {
          const prevChip = horizonMap.get(gw - 1)?.activeChip;
          const nextChip = horizonMap.get(gw + 1)?.activeChip;
          if (prevChip === "freehit" || nextChip === "freehit") continue;

          const pureXi = computePureStateXi2x(state);
          const optXi = optimalXiXptsByGw?.[gw] ?? Math.max(pureXi + 6, 66);
          const nextState = horizonMap.get(gw + 1);
          const nextPureXi = nextState ? computePureStateXi2x(nextState) : pureXi;

          const hardOrBlankCount = state.starters.filter(
            (s) =>
              s.gwFixtures.length === 0 ||
              s.gwFixtures.every((f) => f.difficulty >= 4)
          ).length;

          // Rebound bonus: FH shines when THIS week is awful/blank, and NEXT week your normal squad bounces back!
          const reboundEdge = Math.max(0, nextPureXi - pureXi);
          const ceilingGap = Math.max(0, optXi - pureXi);
          const rawScore =
            ceilingGap * 1.15 +
            state.warnings.blankStartersCount * 4.8 +
            (leagueBlankCount >= 4 ? 6.5 : 0) +
            hardOrBlankCount * 1.15 +
            reboundEdge * 0.75;

          list.push({
            code: "freehit",
            half,
            gameweekId: gw,
            gainPts: round1(Math.max(4.0, Math.min(25, rawScore * 0.52))),
            hardOrBlankCount,
            score: rawScore,
          });
        } else if (code === "wildcard") {
          const hEnd = Math.min(wEnd, gw + 3);
          const span = hEnd - gw + 1;
          if (span < 2 && wEnd - wStart >= 2) continue;

          let gapSum = 0;
          for (let g = gw; g <= hEnd; g += 1) {
            const st = horizonMap.get(g);
            if (!st) continue;
            const pure = computePureStateXi2x(st);
            const opt = optimalXiXptsByGw?.[g] ?? Math.max(pure + 5, 65);
            gapSum += Math.max(0, opt - pure);
          }

          // 1. Check Urgent Squad Crisis in `gw === activeGw` (injuries, deadwood, tough wall, low FTs)
          const flaggedOrDeadSquadCount = state.squad.filter((s) => {
            if (s.isFlaggedOut || s.isDoubtful) return true;
            const fin = Math.max(1, s.player.teamFinishedFixtures || 1);
            return (
              s.player.teamFinishedFixtures >= 4 &&
              (s.player.starts ?? 0) / fin < 0.35 &&
              s.nowCost >= 48
            );
          }).length;
          const toughStartersCount = state.starters.filter(
            (s) =>
              s.gwFixtures.length === 0 ||
              s.gwFixtures.every((f) => f.difficulty >= 4)
          ).length;
          const crisisIssues =
            flaggedOrDeadSquadCount + Math.floor(toughStartersCount / 2);
          const isCrisisWc =
            gw === activeGw &&
            (flaggedOrDeadSquadCount >= 3 ||
              (crisisIssues >= 4 && state.freeTransfersAvailable <= 2));

          // 2. Check Pre-Double GW Setup (`WC` in `gw`, followed by a League DGW in `gw + 1` or `gw + 2`)
          const dgwNext1 =
            gw + 1 <= wEnd ? (leagueDgwClubsByGw.get(gw + 1) ?? 0) : 0;
          const dgwNext2 =
            gw + 2 <= wEnd ? (leagueDgwClubsByGw.get(gw + 2) ?? 0) : 0;
          const targetDgw =
            dgwNext1 >= 4 ? gw + 1 : dgwNext2 >= 4 ? gw + 2 : undefined;

          const avgGap = gapSum / Math.max(1, span);
          const longevityWeight = span >= 4 ? 1.1 : span === 3 ? 1 : 0.8;
          let rawScore = avgGap * 1.95 * longevityWeight;
          let wcReason: "crisis" | "dgw_setup" | "swing" = "swing";

          if (isCrisisWc) {
            rawScore += crisisIssues * 3.4;
            wcReason = "crisis";
          } else if (targetDgw !== undefined) {
            rawScore += 7.5;
            wcReason = "dgw_setup";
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
    } else if (code === "bboost" && sampleWindowState?.isCompleteSquad) {
      const activePlayingBench = sampleWindowState.bench.filter(
        (b) =>
          !b.isFlaggedOut &&
          !b.isDoubtful &&
          b.gwFixtures.length > 0 &&
          b.gwXpts >= 1.4
      ).length;
      const nonPlayingBenchCount = Math.max(1, 4 - activePlayingBench);
      blockedAdvisoryTips.push({
        code: "bboost",
        half,
        gameweekId: 0,
        gainPts: 0,
        playingBenchCount: activePlayingBench,
        nonPlayingBenchCount,
        blockedReason: "bench_not_ready",
      });
    }
  }

  // Combinatorial joint solver across all <= 4 chips with `WC -> BB` synergy & zero GW collisions!
  const chipKeys = Array.from(candidatesByChip.keys());
  let bestCombo: ScoredChipCandidate[] = [];
  let bestTotalScore = -Infinity;

  const computeComboSynergy = (combo: ReadonlyArray<ScoredChipCandidate>): number => {
    let bonus = 0;
    const wc = combo.find((c) => c.code === "wildcard");
    const bb = combo.find((c) => c.code === "bboost");
    if (wc && bb && wc.half === bb.half) {
      const diff = bb.gameweekId - wc.gameweekId;
      if (diff === 1 || diff === 2) {
        // Classic elite FPL chain: Wildcard into Bench Boost 1-2 weeks later!
        bonus += bb.isDgwChip ? 10.5 : 4.5;
      } else if (diff < 0) {
        // Playing Bench Boost before Wildcard with an unoptimized bench is usually weaker
        bonus -= 2.5;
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
    let placedAny = false;

    for (const opt of options) {
      if (usedGws.has(opt.gameweekId)) continue;
      usedGws.add(opt.gameweekId);
      acc.push(opt);
      placedAny = true;
      search(idx + 1, usedGws, acc, sumScore + opt.score);
      acc.pop();
      usedGws.delete(opt.gameweekId);
    }

    if (!placedAny) {
      search(idx + 1, usedGws, acc, sumScore);
    }
  };

  search(0, new Set<number>(), [], 0);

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
    }));

  // Place H1 advisories at the top so expiring H1 warnings are immediately visible, H2 advisories at the end
  const orderedTips: ChipTipItem[] = [
    ...blockedAdvisoryTips.filter((t) => t.half === 1),
    ...playableTips,
    ...blockedAdvisoryTips.filter((t) => t.half === 2),
  ];

  const bbWinner = bestCombo.find((c) => c.code === "bboost") ?? null;
  const tcWinner = bestCombo.find((c) => c.code === "3xc") ?? null;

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
