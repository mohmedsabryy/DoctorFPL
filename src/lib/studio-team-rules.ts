import {
  buildEmptyFormationSlots,
  TEAM_REVEAL_FORMATION_COUNTS,
  type TeamRevealFormation,
  type TeamRevealPosId,
  type TeamRevealSlot,
} from "@/lib/studio-team-types";
import type { StudioCaptainBadge, StudioPlayerItem } from "@/lib/studio-types";

/** Official FPL 15-player squad positional caps. */
export const TEAM_REVEAL_SQUAD_QUOTA: Record<TeamRevealPosId, number> = {
  1: 2,
  2: 5,
  3: 5,
  4: 3,
};

/** Official FPL maximum players allowed from a single Premier League club. */
export const TEAM_REVEAL_MAX_PER_CLUB = 3;

export type TeamRevealRuleViolation =
  | { code: "already_in_squad" }
  | { code: "wrong_position"; expectedPos: TeamRevealPosId; actualPos: TeamRevealPosId }
  | { code: "gk_bench_only" }
  | { code: "outfield_bench_only" }
  | { code: "position_quota_full"; posId: TeamRevealPosId; max: number }
  | { code: "bench_position_quota_full"; posId: TeamRevealPosId; max: number }
  | { code: "club_limit"; clubShort: string; teamId: number; max: number }
  | { code: "no_empty_slot_for_position"; posId: TeamRevealPosId }
  | { code: "invalid_swap_gk" }
  | { code: "invalid_swap_starter_positions" }
  | { code: "illegal_formation_min_def" }
  | { code: "illegal_formation_max_def" }
  | { code: "illegal_formation_min_mid" }
  | { code: "illegal_formation_max_mid" }
  | { code: "illegal_formation_min_fwd" }
  | { code: "illegal_formation_max_fwd" };

export type TeamRevealValidationResult =
  | { ok: true }
  | { ok: false; violation: TeamRevealRuleViolation };

/**
 * Exact outfield bench quota required for a formation so starters + bench
 * ALWAYS sum to the official FPL 15-man quota (`2 GKP, 5 DEF, 5 MID, 3 FWD`).
 */
export function getBenchQuotaForFormation(
  formation: TeamRevealFormation
): Record<TeamRevealPosId, number> {
  const c = TEAM_REVEAL_FORMATION_COUNTS[formation];
  return {
    1: 1,
    2: Math.max(0, TEAM_REVEAL_SQUAD_QUOTA[2] - c.def),
    3: Math.max(0, TEAM_REVEAL_SQUAD_QUOTA[3] - c.mid),
    4: Math.max(0, TEAM_REVEAL_SQUAD_QUOTA[4] - c.fwd),
  };
}

/**
 * Computes active squad counts (per club and per position) across visible slots,
 * optionally excluding one slot UID (e.g. when replacing an existing player).
 */
export function computeSquadCounts(params: {
  slots: readonly TeamRevealSlot[];
  showBench: boolean;
  playerMap: Map<number, StudioPlayerItem>;
  excludeUid?: string | null;
}): {
  clubCounts: Map<number, number>;
  totalPosCounts: Record<TeamRevealPosId, number>;
  starterPosCounts: Record<TeamRevealPosId, number>;
  benchPosCounts: Record<TeamRevealPosId, number>;
  placedPlayerIds: Set<number>;
} {
  const { slots, showBench, playerMap, excludeUid } = params;
  const clubCounts = new Map<number, number>();
  const totalPosCounts: Record<TeamRevealPosId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const starterPosCounts: Record<TeamRevealPosId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const benchPosCounts: Record<TeamRevealPosId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const placedPlayerIds = new Set<number>();

  for (const slot of slots) {
    if (!showBench && slot.zone === "bench") continue;
    if (excludeUid && slot.uid === excludeUid) continue;
    if (slot.playerId === null) continue;
    const player = playerMap.get(slot.playerId);
    if (!player) continue;

    placedPlayerIds.add(player.id);
    clubCounts.set(player.team.id, (clubCounts.get(player.team.id) ?? 0) + 1);

    const pos = player.positionId as TeamRevealPosId;
    if (pos >= 1 && pos <= 4) {
      totalPosCounts[pos] += 1;
      if (slot.zone === "starter") {
        starterPosCounts[pos] += 1;
      } else {
        benchPosCounts[pos] += 1;
      }
    }
  }

  return {
    clubCounts,
    totalPosCounts,
    starterPosCounts,
    benchPosCounts,
    placedPlayerIds,
  };
}

/**
 * Returns the exact list of FPL position IDs (`1..4`) legally permitted to be
 * placed inside a specific slot (`targetUid`), respecting formation and quotas.
 */
export function getAllowedPositionsForSlot(params: {
  slots: readonly TeamRevealSlot[];
  targetUid: string;
  formation: TeamRevealFormation;
  showBench: boolean;
  playerMap: Map<number, StudioPlayerItem>;
}): TeamRevealPosId[] {
  const { slots, targetUid, formation, showBench, playerMap } = params;
  const slot = slots.find((s) => s.uid === targetUid);
  if (!slot) return [1, 2, 3, 4];

  // Every starter line and the bench GK slot (`bench_0`) are strictly locked to 1 position
  if (slot.zone === "starter" || slot.uid === "bench_0") {
    return [slot.expectedPos];
  }

  // Outfield bench slots (`bench_1..3`) accept any outfield position with remaining bench quota
  const benchQuota = getBenchQuotaForFormation(formation);
  const { benchPosCounts } = computeSquadCounts({
    slots,
    showBench,
    playerMap,
    excludeUid: targetUid,
  });

  const allowed: TeamRevealPosId[] = [];
  for (const pos of [2, 3, 4] as const) {
    if (benchPosCounts[pos] < benchQuota[pos]) {
      allowed.push(pos);
    }
  }
  return allowed.length > 0 ? allowed : [slot.expectedPos];
}

/**
 * Strictly validates placing `player` into a specific `targetUid` slot under
 * official FPL rules:
 * - Position must match starter line or legal bench slot quota
 * - Max 3 players per club (accounting for any replaced player leaving the slot)
 * - Max official 15-man positional quota (`2 GKP, 5 DEF, 5 MID, 3 FWD`)
 */
export function validatePlacementIntoSlot(params: {
  slots: readonly TeamRevealSlot[];
  targetUid: string;
  player: StudioPlayerItem;
  formation: TeamRevealFormation;
  showBench: boolean;
  playerMap: Map<number, StudioPlayerItem>;
}): TeamRevealValidationResult {
  const { slots, targetUid, player, formation, showBench, playerMap } = params;
  const slot = slots.find((s) => s.uid === targetUid);
  if (!slot) return { ok: false, violation: { code: "no_empty_slot_for_position", posId: player.positionId as TeamRevealPosId } };

  const posId = player.positionId as TeamRevealPosId;

  // Check if player is already in another visible slot
  const existingSlot = slots.find(
    (s) =>
      (showBench || s.zone === "starter") &&
      s.playerId === player.id &&
      s.uid !== targetUid
  );
  if (existingSlot) {
    // Allow re-positioning only if it's a valid swap with the existing slot
    return validateSlotSwap({
      slots,
      sourceUid: existingSlot.uid,
      targetUid,
      formation,
      showBench,
      playerMap,
    }).ok
      ? { ok: true }
      : { ok: false, violation: { code: "already_in_squad" } };
  }

  // 1. Positional slot check
  if (slot.zone === "starter") {
    if (posId !== slot.expectedPos) {
      return {
        ok: false,
        violation: {
          code: "wrong_position",
          expectedPos: slot.expectedPos,
          actualPos: posId,
        },
      };
    }
  } else if (slot.uid === "bench_0") {
    if (posId !== 1) {
      return { ok: false, violation: { code: "gk_bench_only" } };
    }
  } else {
    // Outfield bench slot (`bench_1`, `bench_2`, `bench_3`)
    if (posId === 1) {
      return { ok: false, violation: { code: "outfield_bench_only" } };
    }
    const benchQuota = getBenchQuotaForFormation(formation);
    const { benchPosCounts } = computeSquadCounts({
      slots,
      showBench,
      playerMap,
      excludeUid: targetUid,
    });
    if (benchPosCounts[posId] >= benchQuota[posId]) {
      return {
        ok: false,
        violation: {
          code: "bench_position_quota_full",
          posId,
          max: benchQuota[posId],
        },
      };
    }
  }

  // 2. Squad-wide positional quota + Max 3 per club (excluding any outgoing player in targetUid)
  const { clubCounts, totalPosCounts } = computeSquadCounts({
    slots,
    showBench,
    playerMap,
    excludeUid: targetUid,
  });

  const maxForPos = showBench
    ? TEAM_REVEAL_SQUAD_QUOTA[posId]
    : posId === 1
      ? 1
      : posId === 2
        ? TEAM_REVEAL_FORMATION_COUNTS[formation].def
        : posId === 3
          ? TEAM_REVEAL_FORMATION_COUNTS[formation].mid
          : TEAM_REVEAL_FORMATION_COUNTS[formation].fwd;

  if (totalPosCounts[posId] >= maxForPos) {
    return {
      ok: false,
      violation: { code: "position_quota_full", posId, max: maxForPos },
    };
  }

  const currentClubCount = clubCounts.get(player.team.id) ?? 0;
  if (currentClubCount >= TEAM_REVEAL_MAX_PER_CLUB) {
    return {
      ok: false,
      violation: {
        code: "club_limit",
        clubShort: player.team.shortName,
        teamId: player.team.id,
        max: TEAM_REVEAL_MAX_PER_CLUB,
      },
    };
  }

  return { ok: true };
}

/**
 * Finds the first legally valid empty slot for auto-placing `player` when the
 * user clicks a player in the sidebar without targeting a specific slot.
 */
export function findLegalAutoSlotForPlayer(params: {
  slots: readonly TeamRevealSlot[];
  player: StudioPlayerItem;
  formation: TeamRevealFormation;
  showBench: boolean;
  playerMap: Map<number, StudioPlayerItem>;
}): { ok: true; targetUid: string } | { ok: false; violation: TeamRevealRuleViolation } {
  const { slots, player, formation, showBench, playerMap } = params;
  const posId = player.positionId as TeamRevealPosId;

  const { clubCounts, totalPosCounts, benchPosCounts } = computeSquadCounts({
    slots,
    showBench,
    playerMap,
  });

  // 1. Check max 3 per club first
  if ((clubCounts.get(player.team.id) ?? 0) >= TEAM_REVEAL_MAX_PER_CLUB) {
    return {
      ok: false,
      violation: {
        code: "club_limit",
        clubShort: player.team.shortName,
        teamId: player.team.id,
        max: TEAM_REVEAL_MAX_PER_CLUB,
      },
    };
  }

  // 2. Check positional quota
  const maxForPos = showBench
    ? TEAM_REVEAL_SQUAD_QUOTA[posId]
    : posId === 1
      ? 1
      : posId === 2
        ? TEAM_REVEAL_FORMATION_COUNTS[formation].def
        : posId === 3
          ? TEAM_REVEAL_FORMATION_COUNTS[formation].mid
          : TEAM_REVEAL_FORMATION_COUNTS[formation].fwd;

  if (totalPosCounts[posId] >= maxForPos) {
    return {
      ok: false,
      violation: { code: "position_quota_full", posId, max: maxForPos },
    };
  }

  // 3. First try matching empty starter slot
  const emptyStarter = slots.find(
    (s) =>
      s.zone === "starter" &&
      s.playerId === null &&
      s.expectedPos === posId
  );
  if (emptyStarter) {
    return { ok: true, targetUid: emptyStarter.uid };
  }

  // 4. Otherwise try legal bench slot (only when bench is visible)
  if (showBench) {
    if (posId === 1) {
      const benchGk = slots.find(
        (s) => s.uid === "bench_0" && s.playerId === null
      );
      if (benchGk) return { ok: true, targetUid: benchGk.uid };
    } else {
      const benchQuota = getBenchQuotaForFormation(formation);
      if (benchPosCounts[posId] < benchQuota[posId]) {
        const preferredBench =
          slots.find(
            (s) =>
              s.zone === "bench" &&
              s.uid !== "bench_0" &&
              s.playerId === null &&
              s.expectedPos === posId
          ) ??
          slots.find(
            (s) =>
              s.zone === "bench" &&
              s.uid !== "bench_0" &&
              s.playerId === null
          );
        if (preferredBench) return { ok: true, targetUid: preferredBench.uid };
      }
    }
  }

  return {
    ok: false,
    violation: { code: "no_empty_slot_for_position", posId },
  };
}

export type TeamRevealSwapResolution =
  | {
      ok: true;
      nextFormation: TeamRevealFormation;
      nextSlots: TeamRevealSlot[];
    }
  | { ok: false; violation: TeamRevealRuleViolation };

function resolveLegalFormation(
  def: number,
  mid: number,
  fwd: number
): TeamRevealFormation | null {
  const key = `${def}-${mid}-${fwd}` as TeamRevealFormation;
  return key in TEAM_REVEAL_FORMATION_COUNTS ? key : null;
}

/**
 * Strictly validates and executes a 1-tap swap between `sourceUid` and
 * `targetUid` under official FPL rules:
 * - GK can ONLY swap with GK (`gkp_0` <-> `bench_0`).
 * - Two starters can ONLY swap within the same positional line (`DEF<->DEF`, `MID<->MID`, `FWD<->FWD`).
 * - Two outfield bench players (`bench_1..3`) can ALWAYS reorder freely.
 * - Cross-position Starter <-> Bench swaps automatically validate official
 *   formation limits (`3-5 DEF`, `2-5 MID`, `1-3 FWD`) and transition the
 *   formation cleanly when legal!
 */
export function validateSlotSwap(params: {
  slots: readonly TeamRevealSlot[];
  sourceUid: string;
  targetUid: string;
  formation: TeamRevealFormation;
  showBench: boolean;
  playerMap: Map<number, StudioPlayerItem>;
}): TeamRevealSwapResolution {
  const { slots, sourceUid, targetUid, formation, playerMap } = params;
  const a = slots.find((s) => s.uid === sourceUid);
  const b = slots.find((s) => s.uid === targetUid);
  if (!a || !b || sourceUid === targetUid) {
    return { ok: false, violation: { code: "invalid_swap_starter_positions" } };
  }

  const playerA = a.playerId !== null ? playerMap.get(a.playerId) : undefined;
  const playerB = b.playerId !== null ? playerMap.get(b.playerId) : undefined;
  const posA = (playerA?.positionId ?? a.expectedPos) as TeamRevealPosId;
  const posB = (playerB?.positionId ?? b.expectedPos) as TeamRevealPosId;

  const isGkSlotA = a.uid === "gkp_0" || a.uid === "bench_0";
  const isGkSlotB = b.uid === "gkp_0" || b.uid === "bench_0";

  // 1. Goalkeeper isolation rule
  if (isGkSlotA || isGkSlotB || posA === 1 || posB === 1) {
    if (isGkSlotA && isGkSlotB) {
      const nextSlots = swapSlotPayloadsDirect(slots, sourceUid, targetUid);
      return { ok: true, nextFormation: formation, nextSlots };
    }
    return { ok: false, violation: { code: "invalid_swap_gk" } };
  }

  // 2. Outfield bench <-> Outfield bench reordering (always legal!)
  if (a.zone === "bench" && b.zone === "bench") {
    const nextSlots = swapSlotPayloadsDirect(slots, sourceUid, targetUid);
    return { ok: true, nextFormation: formation, nextSlots };
  }

  // 3. Starter <-> Starter (only allowed within the same positional line!)
  if (a.zone === "starter" && b.zone === "starter") {
    if (a.expectedPos !== b.expectedPos) {
      return {
        ok: false,
        violation: { code: "invalid_swap_starter_positions" },
      };
    }
    const nextSlots = swapSlotPayloadsDirect(slots, sourceUid, targetUid);
    return { ok: true, nextFormation: formation, nextSlots };
  }

  // 4. Starter <-> Outfield Bench substitution
  const starterSlot = a.zone === "starter" ? a : b;
  const benchSlot = a.zone === "bench" ? a : b;
  const starterPlayer =
    starterSlot.playerId !== null ? playerMap.get(starterSlot.playerId) : undefined;
  const benchPlayer =
    benchSlot.playerId !== null ? playerMap.get(benchSlot.playerId) : undefined;

  const outgoingPos = (starterPlayer?.positionId ?? starterSlot.expectedPos) as TeamRevealPosId;
  const incomingPos = (benchPlayer?.positionId ?? benchSlot.expectedPos) as TeamRevealPosId;

  // Same-position Starter <-> Bench (e.g. DEF <-> DEF) keeps formation identical
  if (outgoingPos === incomingPos) {
    const nextSlots = swapSlotPayloadsDirect(slots, sourceUid, targetUid);
    return { ok: true, nextFormation: formation, nextSlots };
  }

  // Cross-position Starter <-> Bench: compute new formation counts & verify FPL legality!
  const curr = TEAM_REVEAL_FORMATION_COUNTS[formation];
  let nextDef = curr.def;
  let nextMid = curr.mid;
  let nextFwd = curr.fwd;

  if (outgoingPos === 2) nextDef -= 1;
  else if (outgoingPos === 3) nextMid -= 1;
  else if (outgoingPos === 4) nextFwd -= 1;

  if (incomingPos === 2) nextDef += 1;
  else if (incomingPos === 3) nextMid += 1;
  else if (incomingPos === 4) nextFwd += 1;

  if (nextDef < 3) return { ok: false, violation: { code: "illegal_formation_min_def" } };
  if (nextDef > 5) return { ok: false, violation: { code: "illegal_formation_max_def" } };
  if (nextMid < 2) return { ok: false, violation: { code: "illegal_formation_min_mid" } };
  if (nextMid > 5) return { ok: false, violation: { code: "illegal_formation_max_mid" } };
  if (nextFwd < 1) return { ok: false, violation: { code: "illegal_formation_min_fwd" } };
  if (nextFwd > 3) return { ok: false, violation: { code: "illegal_formation_max_fwd" } };

  const nextFormation = resolveLegalFormation(nextDef, nextMid, nextFwd);
  if (!nextFormation) {
    return { ok: false, violation: { code: "invalid_swap_starter_positions" } };
  }

  // Build clean target formation slots preserving every player in their true positional line
  const nextSlots = buildEmptyFormationSlots(nextFormation);

  type Carried = Pick<
    TeamRevealSlot,
    | "playerId"
    | "captainBadge"
    | "availabilityFlag"
    | "visualModeOverride"
    | "customName"
    | "customSubtext"
    | "customPhotoUrl"
  > & {
    posId: TeamRevealPosId;
    targetZone: "starter" | "bench";
    benchOrder: number;
  };

  const carried: Carried[] = [];
  for (const s of slots) {
    if (s.playerId === null) continue;
    const p = playerMap.get(s.playerId);
    if (!p) continue;
    const pos = p.positionId as TeamRevealPosId;

    let targetZone: "starter" | "bench" = s.zone;
    let benchOrder = s.zone === "bench" ? s.rowIndex : 99;
    let captainBadge = s.captainBadge;

    if (s.uid === starterSlot.uid) {
      targetZone = "bench";
      benchOrder = benchSlot.rowIndex;
      captainBadge = "none";
    } else if (s.uid === benchSlot.uid) {
      targetZone = "starter";
      benchOrder = 99;
      // Incoming bench sub inherits outgoing starter's Captain / Vice / TC badge
      captainBadge = starterSlot.captainBadge;
    }

    carried.push({
      playerId: s.playerId,
      captainBadge,
      availabilityFlag: s.availabilityFlag,
      visualModeOverride: s.visualModeOverride,
      customName: s.customName,
      customSubtext: s.customSubtext,
      customPhotoUrl: s.customPhotoUrl,
      posId: pos,
      targetZone,
      benchOrder,
    });
  }

  const assign = (slot: TeamRevealSlot, item: Carried) => {
    slot.playerId = item.playerId;
    slot.captainBadge = slot.zone === "bench" ? "none" : item.captainBadge;
    slot.availabilityFlag = item.availabilityFlag;
    slot.visualModeOverride = item.visualModeOverride;
    slot.customName = item.customName;
    slot.customSubtext = item.customSubtext;
    slot.customPhotoUrl = item.customPhotoUrl;
  };

  // Fill matching starter slots strictly by official position
  for (const item of carried.filter((c) => c.targetZone === "starter")) {
    const dest = nextSlots.find(
      (s) =>
        s.zone === "starter" &&
        s.playerId === null &&
        s.expectedPos === item.posId
    );
    if (dest) assign(dest, item);
  }

  // Fill bench GK (`bench_0`) and preserve outfield bench order (`bench_1..3`)
  const benchItems = carried
    .filter((c) => c.targetZone === "bench")
    .sort((x, y) => x.benchOrder - y.benchOrder);

  for (const item of benchItems) {
    if (item.posId === 1) {
      const benchGk = nextSlots.find(
        (s) => s.uid === "bench_0" && s.playerId === null
      );
      if (benchGk) assign(benchGk, item);
    } else {
      const exactOrder = nextSlots.find(
        (s) =>
          s.zone === "bench" &&
          s.uid !== "bench_0" &&
          s.rowIndex === item.benchOrder &&
          s.playerId === null
      );
      const fallbackBench = nextSlots.find(
        (s) => s.zone === "bench" && s.uid !== "bench_0" && s.playerId === null
      );
      const dest = exactOrder ?? fallbackBench;
      if (dest) assign(dest, item);
    }
  }

  return { ok: true, nextFormation, nextSlots };
}

function swapSlotPayloadsDirect(
  slots: readonly TeamRevealSlot[],
  sourceUid: string,
  targetUid: string
): TeamRevealSlot[] {
  const next = slots.map((s) => ({ ...s }));
  const a = next.find((s) => s.uid === sourceUid);
  const b = next.find((s) => s.uid === targetUid);
  if (!a || !b) return next;

  const isStarterBenchSwap = a.zone !== b.zone;
  const starterZoneBadge =
    a.zone === "starter" ? a.captainBadge : b.captainBadge;

  const payloadA = {
    playerId: a.playerId,
    captainBadge: a.captainBadge,
    availabilityFlag: a.availabilityFlag,
    visualModeOverride: a.visualModeOverride,
    customName: a.customName,
    customSubtext: a.customSubtext,
    customPhotoUrl: a.customPhotoUrl,
  };
  const payloadB = {
    playerId: b.playerId,
    captainBadge: b.captainBadge,
    availabilityFlag: b.availabilityFlag,
    visualModeOverride: b.visualModeOverride,
    customName: b.customName,
    customSubtext: b.customSubtext,
    customPhotoUrl: b.customPhotoUrl,
  };

  Object.assign(a, payloadB);
  Object.assign(b, payloadA);

  if (isStarterBenchSwap) {
    // Official FPL rule: incoming bench player inherits the outgoing starter's
    // Captain / Vice-Captain / Triple Captain badge; outgoing bench player gets none.
    if (a.zone === "starter") {
      a.captainBadge = starterZoneBadge;
      b.captainBadge = "none";
    } else {
      b.captainBadge = starterZoneBadge;
      a.captainBadge = "none";
    }
  } else {
    if (a.zone === "bench") a.captainBadge = "none";
    if (b.zone === "bench") b.captainBadge = "none";
  }

  return next;
}

/**
 * Applies a Captain (`C`), Triple Captain (`TC`), Vice-Captain (`V`), or
 * removal (`none`) badge to `targetUid` with authentic official FPL swap logic:
 * - Assigning `C` or `TC` to the current Vice-Captain automatically hands `V`
 *   to the previous Captain/TC (so Vice-Captain never disappears).
 * - Assigning `V` to the current Captain or Triple Captain automatically hands
 *   their previous `C`/`TC` badge to the previous Vice-Captain (so Captain
 *   never disappears).
 */
export function applyTeamCaptainBadge(
  slots: readonly TeamRevealSlot[],
  targetUid: string,
  nextBadge: StudioCaptainBadge
): TeamRevealSlot[] {
  const target = slots.find((s) => s.uid === targetUid);
  if (!target) return [...slots];

  const oldTargetBadge = target.captainBadge;

  // Explicit toggle-off (`none`): only clear this slot
  if (nextBadge === "none") {
    return slots.map((s) =>
      s.uid === targetUid ? { ...s, captainBadge: "none" } : s
    );
  }

  // Assigning Captain (`C`) or Triple Captain (`TC`)
  if (nextBadge === "C" || nextBadge === "TC") {
    const swapViceToPrevCap = oldTargetBadge === "V";
    return slots.map((s) => {
      if (s.uid === targetUid) {
        return { ...s, captainBadge: nextBadge };
      }
      if (s.captainBadge === "C" || s.captainBadge === "TC") {
        return { ...s, captainBadge: swapViceToPrevCap ? "V" : "none" };
      }
      return s;
    });
  }

  // Assigning Vice-Captain (`V`)
  const swapCapToPrevVice = oldTargetBadge === "C" || oldTargetBadge === "TC";
  return slots.map((s) => {
    if (s.uid === targetUid) {
      return { ...s, captainBadge: "V" };
    }
    if (s.captainBadge === "V") {
      return {
        ...s,
        captainBadge: swapCapToPrevVice ? oldTargetBadge : "none",
      };
    }
    return s;
  });
}
