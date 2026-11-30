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

/**
 * 1-Tap Optimizer (`Auto-Pick Best XI & Captain`):
 * Chooses the highest-`xPts` legal formation from the 15 squad players for
 * `gameweekId`, sets `#1` as Captain `(C)`, `#2` as Vice `(V)`, and orders the
 * 3 outfield bench substitutes strictly by descending `xPts`.
 */
export function optimizeLineupForSquad(
  squadMembers: ReadonlyArray<PlannerSquadMember>,
  playerMap: ReadonlyMap<number, PlannerPlayer>,
  gameweekId: number
): PlannerLineupPlan {
  const valid = squadMembers
    .map((m) => playerMap.get(m.id))
    .filter((p): p is PlannerPlayer => p !== undefined);

  if (valid.length < FPL_SQUAD_SIZE) {
    return reconcileLineupForSquad(squadMembers, null, playerMap, gameweekId);
  }

  const score = (p: PlannerPlayer) =>
    getPlayerGwXpts(p, gameweekId) * 100 +
    (isPlayerOut(p) ? -500 : 0) +
    (p.form ?? 0);

  const gkps = valid
    .filter((p) => toPosId(p.position.id) === 1)
    .sort((a, b) => score(b) - score(a));
  const defs = valid
    .filter((p) => toPosId(p.position.id) === 2)
    .sort((a, b) => score(b) - score(a));
  const mids = valid
    .filter((p) => toPosId(p.position.id) === 3)
    .sort((a, b) => score(b) - score(a));
  const fwds = valid
    .filter((p) => toPosId(p.position.id) === 4)
    .sort((a, b) => score(b) - score(a));

  const starterSet = new Set<number>();
  if (gkps[0]) starterSet.add(gkps[0].id);
  defs.slice(0, 3).forEach((p) => starterSet.add(p.id));
  mids.slice(0, 2).forEach((p) => starterSet.add(p.id));
  fwds.slice(0, 1).forEach((p) => starterSet.add(p.id));

  const remainingOutfield = valid
    .filter((p) => toPosId(p.position.id) !== 1 && !starterSet.has(p.id))
    .sort((a, b) => score(b) - score(a));

  for (const cand of remainingOutfield) {
    if (starterSet.size >= FPL_STARTING_SIZE) break;
    starterSet.add(cand.id);
  }

  const starters = valid
    .filter((p) => starterSet.has(p.id))
    .sort((a, b) => a.position.id - b.position.id || score(b) - score(a));

  const benchGk = gkps.find((p) => !starterSet.has(p.id)) ?? gkps[1];
  const benchOutfield = valid
    .filter((p) => !starterSet.has(p.id) && p.id !== benchGk?.id)
    .sort((a, b) => score(b) - score(a));

  const startersByXpts = [...starters].sort((a, b) => score(b) - score(a));
  const captainId = startersByXpts[0]?.id ?? starters[0]?.id ?? null;
  const viceCaptainId =
    startersByXpts.find((p) => p.id !== captainId)?.id ??
    starters[1]?.id ??
    null;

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

    const candidates = players
      .filter((p) => {
        if (toPosId(p.position.id) !== pos) return false;
        if (usedIds.has(p.id)) return false;
        if ((clubCounts.get(p.team.id) ?? 0) >= FPL_MAX_PER_CLUB) return false;
        if (p.nowCost > maxAffordable) return false;
        // Cap starting GKP at £5.6m when building from scratch so outfield stars have full room
        if (pos === 1 && !isBenchBudgetSlot && p.nowCost > 56) return false;
        return true;
      })
      .sort((a, b) => {
        const horizonA = getPlayerHorizonXpts(a, baseGw, 5);
        const horizonB = getPlayerHorizonXpts(b, baseGw, 5);
        if (isBenchBudgetSlot) {
          const valA = horizonA / Math.max(4, a.nowCost / 10);
          const valB = horizonB / Math.max(4, b.nowCost / 10);
          return valB - valA || horizonB - horizonA;
        }
        return horizonB - horizonA || b.totalPoints - a.totalPoints;
      });

    const pick =
      candidates[0] ??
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
  // Free Hit squads are judged against single-GW perfection; permanent squads against multi-GW sustainable ceiling
  const targetXiBenchmark =
    validatedChip === "freehit"
      ? gwBench.realisticXi2x * 0.985
      : gwBench.realisticXi2x * 0.935;

  // ── Pillar 1: Starting XI Strength, Bench Optimization & Club Matchup Fit (48%) ──
  const xiRatio = pureXi2x / Math.max(18, targetXiBenchmark);
  let lineupScore = Math.pow(Math.min(1.06, Math.max(0, xiRatio)), 0.84) * 95.5;

  // Check if user left higher-xP healthy players on the bench (when Bench Boost is not active)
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
    if (benchLeftDelta >= 0.8) {
      lineupScore -= Math.min(14, benchLeftDelta * 2.6);
      insights.push({
        priority: 78,
        item: { kind: "bench_points_left", deltaPts: benchLeftDelta },
      });
    }
  }

  // Club defensive correlation check: starting >=2 GKP/DEF from a club facing FDR 4-5 or Blank
  const defStartersByClub = new Map<
    number,
    { count: number; clubShort: string; fixtures: PlannerGwFixtureTile[] }
  >();
  let homeFavorableStarters = 0;
  for (const s of startersResolved) {
    if (s.gwFixtures.some((f) => f.isHome && f.difficulty <= 3)) {
      homeFavorableStarters += 1;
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

  for (const entry of defStartersByClub.values()) {
    if (entry.count >= 2) {
      const isToughOrBlank =
        entry.fixtures.length === 0 ||
        entry.fixtures.every((fx) => fx.difficulty >= 4);
      const isCleanSheetFriendly =
        entry.fixtures.length > 0 &&
        entry.fixtures.some((fx) => fx.difficulty <= 2);
      if (isToughOrBlank) {
        lineupScore -= 3.8;
        insights.push({
          priority: 62,
          item: { kind: "defensive_double_tough", clubShort: entry.clubShort },
        });
      } else if (isCleanSheetFriendly) {
        lineupScore += 1.4;
      }
    }
  }
  if (homeFavorableStarters >= 6) {
    lineupScore += 1.2;
  }
  lineupScore = clampInt(Math.round(lineupScore), 15, 99);

  // ── Pillar 2: Captaincy & Vice-Captaincy Ceiling Intelligence (16%) ──
  const capNode = startersResolved.find((s) => s.player.id === captainId);
  const viceNode = startersResolved.find((s) => s.player.id === viceCaptainId);
  const bestOwnStarter = [...startersResolved]
    .filter((s) => !s.isFlaggedOut && s.gwFixtures.length > 0)
    .sort((a, b) => b.gwXpts - a.gwXpts)[0];

  let captaincyScore = 85;
  if (!capNode || capNode.isFlaggedOut || capNode.gwFixtures.length === 0) {
    captaincyScore = 32;
    insights.push({ priority: 92, item: { kind: "captain_flagged" } });
  } else {
    const ownCapRatio =
      bestOwnStarter && bestOwnStarter.gwXpts > 0
        ? capNode.gwXpts / bestOwnStarter.gwXpts
        : 1;
    const leagueCapRatio =
      gwBench.topCaptainXpts > 0 ? capNode.gwXpts / gwBench.topCaptainXpts : 1;

    captaincyScore =
      (Math.pow(Math.min(1, Math.max(0, ownCapRatio)), 1.25) * 0.62 +
        Math.pow(Math.min(1.04, Math.max(0, leagueCapRatio)), 0.78) * 0.38) *
      98;

    if (
      bestOwnStarter &&
      bestOwnStarter.player.id !== capNode.player.id &&
      bestOwnStarter.gwXpts - capNode.gwXpts >= 0.6
    ) {
      const capGain = round1(bestOwnStarter.gwXpts - capNode.gwXpts);
      captaincyScore -= Math.min(22, capGain * 5.2);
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
      captaincyScore -= 5;
    }
  }
  void activeArmbandId;
  captaincyScore = clampInt(Math.round(captaincyScore), 20, 99);

  // ── Pillar 3: 3-GW Club Schedule Horizon & Triple-Up Trap Check (16%) ──
  const horizonEndGw = Math.min(FPL_FINAL_GW, gw + 2);
  let bench3GwTarget = 0;
  for (let g = gw; g <= horizonEndGw; g += 1) {
    bench3GwTarget += (benchmarksByGw.get(g)?.realisticXi2x ?? 60) * 0.93;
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
      Math.min(1.05, Math.max(0, user3GwCore / Math.max(25, bench3GwTarget))),
      0.85
    ) * 95.5;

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
        if (blankCount > 0 || avgDiff >= 4.0) {
          fixtureHorizonScore -= 6.5;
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
    fixtureHorizonScore += Math.min(5, dgwStarters * 1.4);
  }
  fixtureHorizonScore = clampInt(Math.round(fixtureHorizonScore), 20, 99);

  // ── Pillar 4: Player Availability, Minutes Security & Bench Cover (12%) ──
  let availabilityBenchScore = 97;
  let unavailableOrDoubtfulStarters = 0;

  for (const s of startersResolved) {
    if (s.isFlaggedOut || s.gwFixtures.length === 0) {
      availabilityBenchScore -= 20;
      unavailableOrDoubtfulStarters += 1;
    } else if (s.isDoubtful) {
      availabilityBenchScore -= 8;
      unavailableOrDoubtfulStarters += 1;
    } else if (
      s.player.minutes > 0 &&
      s.player.minutes < 450 &&
      (s.player.pointsPerGame ?? 0) < 3.2
    ) {
      availabilityBenchScore -= 3;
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
    (b) => !b.isFlaggedOut && !b.isDoubtful && b.gwFixtures.length > 0 && b.gwXpts >= 2.0
  ).length;

  if (validatedChip === "bboost") {
    const deadBench = benchResolved.filter(
      (b) => b.isFlaggedOut || b.gwFixtures.length === 0
    ).length;
    availabilityBenchScore -= deadBench * 15;
  } else if (isComplete) {
    if (viableOutfieldSubs >= 2) {
      availabilityBenchScore += 2;
    } else if (viableOutfieldSubs === 0) {
      availabilityBenchScore -= 13;
      insights.push({ priority: 52, item: { kind: "thin_bench" } });
    } else {
      availabilityBenchScore -= 4;
    }
  }
  availabilityBenchScore = clampInt(Math.round(availabilityBenchScore), 15, 99);

  // ── Pillar 5: Budget Deployment & 3-GW Transfer Hit Discipline (8%) ──
  let efficiencyScore = 96;
  if (currentBank < 0) {
    efficiencyScore = 20;
    insights.push({
      priority: 96,
      item: {
        kind: "over_budget",
        deficit: (Math.abs(currentBank) / 10).toFixed(1),
      },
    });
  } else if (isComplete && currentBank >= 32 && xiRatio < 0.96) {
    efficiencyScore -= Math.min(35, ((currentBank - 20) / 10) * 6.2);
    insights.push({
      priority: 55,
      item: { kind: "idle_bank", bank: (currentBank / 10).toFixed(1) },
    });
  }

  if (hitCost > 0 && horizonTransferNetXpts < -0.5) {
    efficiencyScore -= Math.min(30, Math.abs(horizonTransferNetXpts) * 4.5);
    insights.push({
      priority: 68,
      item: { kind: "negative_hit", cost: hitCost },
    });
  }
  efficiencyScore = clampInt(Math.round(efficiencyScore), 15, 99);

  const rawWeighted =
    lineupScore * 0.48 +
    captaincyScore * 0.16 +
    fixtureHorizonScore * 0.16 +
    availabilityBenchScore * 0.12 +
    efficiencyScore * 0.08;

  const completenessFactor = isComplete
    ? 1
    : (squadResolved.length / FPL_SQUAD_SIZE) * 0.85;
  const overallPct = Math.min(
    99.4,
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
 * Ranks the top legal 1-for-1 player upgrades for `gwState` within budget
 * (`sellingPrice + bankTenths`) and club limits (`<= 3` per club), sorted by
 * 3-Gameweek net `DoctorFPL xPts` gain.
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

  const topPoolByPos = new Map<number, PlannerPlayer[]>();
  for (const pos of [1, 2, 3, 4]) {
    const list = dataset.players
      .filter((p) => p.position.id === pos && !currentIds.has(p.id) && !isPlayerOut(p))
      .sort(
        (a, b) =>
          getPlayerHorizonXpts(b, gw, 3) - getPlayerHorizonXpts(a, gw, 3)
      )
      .slice(0, 28);
    topPoolByPos.set(pos, list);
  }

  const suggestions: SmartTransferSuggestion[] = [];
  const usedInIds = new Set<number>();

  for (const outNode of outCandidates) {
    const maxBudget = outNode.sellingPrice + Math.max(0, gwState.bankTenths);
    const pool = topPoolByPos.get(outNode.player.position.id) ?? [];

    for (const cand of pool) {
      if (cand.nowCost > maxBudget) continue;
      const clubCountAfterOut =
        (clubCounts.get(cand.team.id) ?? 0) -
        (cand.team.id === outNode.player.team.id ? 1 : 0);
      if (clubCountAfterOut >= FPL_MAX_PER_CLUB) continue;

      const gwGain = round1(getPlayerGwXpts(cand, gw) - outNode.gwXpts);
      const candNext3Xpts = getPlayerHorizonXpts(cand, gw, 3);
      const h3Gain = round1(candNext3Xpts - outNode.next3Xpts);
      if (h3Gain <= 0.4) continue;

      if (!focusPlayerId && usedInIds.has(cand.id)) continue;

      suggestions.push({
        outPlayer: outNode,
        inPlayer: cand,
        outSellingPrice: outNode.sellingPrice,
        inCost: cand.nowCost,
        bankAfterTenths: gwState.bankTenths + outNode.sellingPrice - cand.nowCost,
        outNext3Xpts: outNode.next3Xpts,
        inNext3Xpts: candNext3Xpts,
        gwXptsGain: gwGain,
        horizon3XptsGain: h3Gain,
        net3GwGainAfterHit: round1(h3Gain - extraHitForOneMoreMove),
        inGwFixtures: dataset.teamFixtures[cand.team.id]?.[gw] ?? [],
        inNext3Fixtures: getNext3ClubFixtures(
          dataset.teamFixtures,
          cand.team.id,
          gw
        ),
      });

      if (!focusPlayerId) {
        usedInIds.add(cand.id);
        break;
      }
    }
  }

  suggestions.sort(
    (a, b) =>
      b.horizon3XptsGain - a.horizon3XptsGain || b.gwXptsGain - a.gwXptsGain
  );

  return suggestions.slice(0, limit);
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

/**
 * Smart Non-Overlapping 4-Chip Roadmap Solver:
 * - Inspects each chip's true remaining half-season window (`activeGw..19` if still
 *   live in Half 1, or `max(20, activeGw)..38` if already used officially in Half 1).
 * - Scores Triple Captain, Bench Boost, Free Hit, and Wildcard using live `DoctorFPL xPts`,
 *   fixture difficulty, Blank/Double GWs, and league optimal XI benchmarks.
 * - Solves jointly across all available chips so TWO CHIPS NEVER COLLIDE ON THE SAME GW
 *   and consecutive Free Hits are never suggested.
 */
export function computeChipWindowRadar(
  horizonMap: ReadonlyMap<number, ResolvedPlannerGwState>,
  activeGw: number,
  optimalXiXptsByGw?: Record<number, number>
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

  const candidatesByChip = new Map<FplChipCode, ScoredChipCandidate[]>();

  for (const code of ALL_FPL_CHIPS) {
    // Determine the exact half-season window where this chip's next usable copy lives
    let wStart = activeGw;
    let wEnd = FPL_FINAL_GW;
    let half: PlannerChipHalf = chipHalfForGw(activeGw);

    if (activeGw <= FPL_HALF_SEASON_SPLIT_GW) {
      const h1Status = activeState?.chips[code].status;
      if (h1Status === "used_official") {
        // Half-1 chip already spent officially -> evaluate full Half-2 window (GW 20..38)!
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

    for (let gw = wStart; gw <= wEnd; gw += 1) {
      const state = horizonMap.get(gw);
      if (!state || !state.isCompleteSquad) continue;

      // Respect any OTHER chip the user already manually activated on `gw`
      if (state.activeChip !== null && state.activeChip !== code) continue;

      if (code === "3xc") {
        let bestStarter: ResolvedSquadPlayer | null = null;
        for (const s of state.starters) {
          if (s.isFlaggedOut) continue;
          if (!bestStarter || s.gwXpts > bestStarter.gwXpts) {
            bestStarter = s;
          }
        }
        if (!bestStarter || bestStarter.gwXpts <= 0) continue;

        const fxList = bestStarter.gwFixtures;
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

        const dgwBonus = fxList.length >= 2 ? 1.2 : 0;
        const easyHomeBonus =
          fxList[0]?.isHome && fxList[0].difficulty <= 2 ? 0.35 : 0;

        list.push({
          code: "3xc",
          half,
          gameweekId: gw,
          gainPts: round1(bestStarter.gwXpts),
          playerWebName: bestStarter.player.webName,
          fixtureLabel,
          playerObj: bestStarter.player,
          score: bestStarter.gwXpts + dgwBonus + easyHomeBonus,
        });
      } else if (code === "bboost") {
        const playingBenchCount = state.bench.filter(
          (b) => !b.isFlaggedOut && b.gwFixtures.length > 0
        ).length;
        const greenBenchCount = state.bench.filter((b) =>
          b.gwFixtures.some((f) => f.difficulty <= 2)
        ).length;
        const dgwBenchCount = state.bench.filter(
          (b) => b.gwFixtures.length >= 2
        ).length;

        list.push({
          code: "bboost",
          half,
          gameweekId: gw,
          gainPts: round1(state.benchXpts),
          playingBenchCount,
          score:
            state.benchXpts +
            playingBenchCount * 0.45 +
            greenBenchCount * 0.25 +
            dgwBenchCount * 0.8,
        });
      } else if (code === "freehit") {
        const prevChip = horizonMap.get(gw - 1)?.activeChip;
        const nextChip = horizonMap.get(gw + 1)?.activeChip;
        if (prevChip === "freehit" || nextChip === "freehit") continue;

        const pureXi = computePureStateXi2x(state);
        const optXi = optimalXiXptsByGw?.[gw] ?? Math.max(pureXi + 6, 66);
        const hardOrBlankCount = state.starters.filter(
          (s) =>
            s.gwFixtures.length === 0 ||
            s.gwFixtures.every((f) => f.difficulty >= 4)
        ).length;

        const ceilingGap = Math.max(0, optXi - pureXi);
        const rawScore =
          ceilingGap +
          state.warnings.blankStartersCount * 3.5 +
          hardOrBlankCount * 0.75;

        list.push({
          code: "freehit",
          half,
          gameweekId: gw,
          gainPts: round1(Math.max(3.5, Math.min(24, rawScore * 0.55))),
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

        const avgGap = gapSum / Math.max(1, span);
        const longevityWeight = span >= 4 ? 1.08 : span === 3 ? 1 : 0.82;
        const rawScore = avgGap * 2.2 * longevityWeight;

        list.push({
          code: "wildcard",
          half,
          gameweekId: gw,
          gainPts: round1(Math.max(4.5, Math.min(26, gapSum * 0.42))),
          horizonEndGw: hEnd,
          score: rawScore,
        });
      }
    }

    list.sort((a, b) => b.score - a.score || a.gameweekId - b.gameweekId);
    if (list.length > 0) {
      candidatesByChip.set(code, list.slice(0, 6));
    }
  }

  // Exact combinatorial search across the <= 4 chips guaranteeing DISTINCT Gameweeks!
  const chipKeys = Array.from(candidatesByChip.keys());
  let bestCombo: ScoredChipCandidate[] = [];
  let bestTotalScore = -Infinity;

  const search = (
    idx: number,
    usedGws: Set<number>,
    acc: ScoredChipCandidate[],
    sumScore: number
  ) => {
    if (idx >= chipKeys.length) {
      if (
        acc.length > bestCombo.length ||
        (acc.length === bestCombo.length && sumScore > bestTotalScore)
      ) {
        bestCombo = [...acc];
        bestTotalScore = sumScore;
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

  const orderedTips: ChipTipItem[] = bestCombo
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
    }));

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
