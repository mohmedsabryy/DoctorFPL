import {
  getDefaultClubFormation,
  getRealFormationSpec,
} from "@/lib/lineups-formations";
import type {
  AdminSquadCandidate,
  AutoFillLineupResult,
  AutoFillSwapNote,
  FormationSlotSpec,
  PotentialStarterItem,
  RealFormationId,
  TacticalLineKind,
  TacticalRoleCode,
} from "@/lib/lineups-types";

export function isPlayerHardUnavailable(
  player: Pick<AdminSquadCandidate, "status" | "chanceOfPlaying">
): boolean {
  if (player.status === "i" || player.status === "s" || player.status === "u") {
    return true;
  }
  return player.chanceOfPlaying === 0;
}

export function isPlayerDoubtful(
  player: Pick<AdminSquadCandidate, "status" | "chanceOfPlaying">
): boolean {
  if (player.status === "d") return true;
  return (
    player.status === "a" &&
    player.chanceOfPlaying !== null &&
    player.chanceOfPlaying > 0 &&
    player.chanceOfPlaying < 100
  );
}

/**
 * Ranks a teammate's likelihood of starting the next Premier League match.
 * Heavily weights the club's most recent PL fixture, 3-match starts, and
 * season minutes, while strictly suppressing injured/suspended/unavailable
 * players so the Auto-Fill XI starts clean.
 */
export function computeStarterScore(player: AdminSquadCandidate): number {
  const unavailable = isPlayerHardUnavailable(player);
  const availabilityFactor = unavailable
    ? 0.02
    : player.status === "d"
      ? Math.max(0.28, (player.chanceOfPlaying ?? 50) / 100)
      : 1;

  const lastMatchBonus = player.startedLastMatch
    ? 145
    : player.lastMatchMinutes >= 25
      ? 55
      : player.lastMatchMinutes > 0
        ? 22
        : 0;

  const recentBonus =
    player.recent3Starts * 38 + Math.min(270, player.recent3Minutes) * 0.25;

  const seasonBonus = Math.min(1800, player.minutes) * 0.065;
  const ownershipBonus = Math.min(40, player.selectedByPercent ?? 0) * 0.45;
  const costBonus = Math.min(140, player.nowCost) * 0.08;

  const raw =
    lastMatchBonus + recentBonus + seasonBonus + ownershipBonus + costBonus;

  return raw * availabilityFactor;
}

function isWingRole(role: TacticalRoleCode): boolean {
  return (
    role === "LB" ||
    role === "RB" ||
    role === "LWB" ||
    role === "RWB" ||
    role === "LM" ||
    role === "RM" ||
    role === "LW" ||
    role === "RW"
  );
}

function isCentralBackRole(role: TacticalRoleCode): boolean {
  return role === "LCB" || role === "CB" || role === "RCB";
}

function isCenterStrikerRole(role: TacticalRoleCode): boolean {
  return role === "ST" || role === "LST" || role === "RST";
}

/**
 * Tactical affinity score for placing a candidate into a specific real-football
 * slot (`GK`, `LB`, `CB`, `CDM`, `CAM`, `LW`, `RW`, `ST`, etc.).
 *
 * Notice we intentionally DO NOT hard-lock FPL positions: in real PL football,
 * FPL `MID`s play LW/RW/AM/False-9 and FPL `DEF`s play LB/RB/LWB/RWB/CDM.
 */
function slotAffinityScore(
  player: AdminSquadCandidate,
  slot: FormationSlotSpec
): number {
  const pos = player.positionId; // 1=GKP, 2=DEF, 3=MID, 4=FWD
  const attackBias = player.xgiPer90 * 26 + player.xgPer90 * 14 + player.xaPer90 * 18;
  const defenceBias = player.avgDefconPer90 * 5.2;

  switch (slot.lineKind) {
    case "gk":
      return pos === 1 ? 500 : -400;

    case "def": {
      if (pos === 1) return -500;
      let base = pos === 2 ? 220 : pos === 3 ? 35 : -120;
      if (isWingRole(slot.role)) {
        // Fullbacks / Wingbacks skew higher in assists/creativity than pure CBs
        base += player.xaPer90 * 42 + player.xgiPer90 * 18 - defenceBias * 0.15;
      } else if (isCentralBackRole(slot.role)) {
        // Center-backs skew higher in DEFCON & lower in wide creativity
        base += defenceBias * 1.15 - player.xaPer90 * 24;
      }
      return base;
    }

    case "dm": {
      if (pos === 1) return -500;
      const base = pos === 3 ? 200 : pos === 2 ? 120 : -90;
      return base + defenceBias * 1.5 - player.xgPer90 * 30;
    }

    case "mid": {
      if (pos === 1) return -500;
      if (slot.role === "LWB" || slot.role === "RWB") {
        // Wingbacks in 3-4-2-1 / 3-5-2 / 3-4-3 can be attacking DEFs or wide MIDs
        const base = pos === 2 ? 185 : pos === 3 ? 165 : -40;
        return base + player.xaPer90 * 35 + player.xgiPer90 * 15;
      }
      if (slot.role === "CDM") {
        const base = pos === 3 ? 195 : pos === 2 ? 110 : -80;
        return base + defenceBias * 1.4 - player.xgPer90 * 24;
      }
      if (slot.role === "LM" || slot.role === "RM") {
        const base = pos === 3 ? 195 : pos === 4 ? 105 : pos === 2 ? 80 : -500;
        return base + attackBias * 0.9;
      }
      const base = pos === 3 ? 190 : pos === 2 ? 75 : pos === 4 ? 55 : -500;
      return base + defenceBias * 0.45 + player.xaPer90 * 14;
    }

    case "am": {
      if (pos === 1) return -500;
      const base = pos === 3 ? 205 : pos === 4 ? 155 : pos === 2 ? -35 : -500;
      return base + attackBias * 1.35 - defenceBias * 0.5;
    }

    case "fwd": {
      if (pos === 1) return -500;
      if (isCenterStrikerRole(slot.role)) {
        const base = pos === 4 ? 240 : pos === 3 ? 120 : -110;
        return base + player.xgPer90 * 52 + player.xgiPer90 * 20;
      }
      // LW / RW in 4-3-3 or 3-4-3 — most PL wingers are classified as MID in FPL!
      const base = pos === 3 ? 210 : pos === 4 ? 190 : -70;
      return base + attackBias * 1.25 - defenceBias * 0.55;
    }
  }
}

/**
 * Orders a club's outfield players into a target formation's 11 slots using
 * tactical affinity (GK -> DEF -> ST -> AM/Wingers -> DM/MID), guaranteeing
 * every slot 0..10 receives a unique player when 11 candidates exist.
 */
function assignPlayersToFormationSlots(
  selectedEleven: readonly AdminSquadCandidate[],
  formation: RealFormationId
): Record<number, number> {
  const spec = getRealFormationSpec(formation);
  const remaining = new Map<number, AdminSquadCandidate>(
    selectedEleven.map((p) => [p.id, p])
  );
  const slots: Record<number, number> = {};

  // Assign the most position-specific roles first so specialists always land
  // in their natural line before general central midfield slots fill in.
  const priorityOrder = (slot: FormationSlotSpec): number => {
    if (slot.lineKind === "gk") return 0;
    if (isCenterStrikerRole(slot.role)) return 1;
    if (slot.lineKind === "def" && isCentralBackRole(slot.role)) return 2;
    if (slot.lineKind === "def") return 3;
    if (slot.lineKind === "dm") return 4;
    if (slot.lineKind === "fwd") return 5;
    if (slot.lineKind === "am") return 6;
    return 7;
  };

  const orderedSlots = [...spec.slots].sort(
    (a, b) => priorityOrder(a) - priorityOrder(b) || a.slot - b.slot
  );

  for (const slotSpec of orderedSlots) {
    let best: AdminSquadCandidate | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const candidate of remaining.values()) {
      const score = slotAffinityScore(candidate, slotSpec);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) {
      slots[slotSpec.slot] = best.id;
      remaining.delete(best.id);
    }
  }

  return slots;
}

/**
 * Picks the 11 most likely starters from a club's live squad for a given real
 * football formation (never hard-locking FPL positions, but ensuring at least
 * 1 GK, enough defenders for the back line, and enough attackers/mids).
 */
export function buildLastMatchAutoFill(params: {
  clubShortName: string;
  squad: readonly AdminSquadCandidate[];
  formation?: RealFormationId;
}): AutoFillLineupResult {
  const formation =
    params.formation ?? getDefaultClubFormation(params.clubShortName);
  const spec = getRealFormationSpec(formation);

  const scored = [...params.squad]
    .map((player) => ({
      player,
      starterScore: computeStarterScore(player),
    }))
    .sort(
      (a, b) =>
        b.starterScore - a.starterScore ||
        b.player.minutes - a.player.minutes ||
        a.player.id - b.player.id
    );

  const picked: AdminSquadCandidate[] = [];
  const pickedIds = new Set<number>();

  const takeBest = (
    predicate: (p: AdminSquadCandidate) => boolean,
    count: number
  ) => {
    let taken = 0;
    for (const item of scored) {
      if (taken >= count) break;
      if (pickedIds.has(item.player.id)) continue;
      if (!predicate(item.player)) continue;
      picked.push(item.player);
      pickedIds.add(item.player.id);
      taken += 1;
    }
  };

  // 1. Always start with top fit GK
  takeBest((p) => p.positionId === 1 && !isPlayerHardUnavailable(p), 1);
  if (picked.length === 0) {
    takeBest((p) => p.positionId === 1, 1);
  }

  // 2. Ensure realistic back-line core (e.g. at least 3 DEFs for a 3-back, 4 for a 4-back, 4-5 for a 5-back)
  const defLineCount = spec.slots.filter((s) => s.lineKind === "def").length;
  const targetMinDef = Math.min(defLineCount, 4);
  takeBest((p) => p.positionId === 2 && !isPlayerHardUnavailable(p), targetMinDef);

  // 3. Ensure at least 1 striker if the club has a fit FWD who gets regular minutes
  const strikerSlots = spec.slots.filter((s) => isCenterStrikerRole(s.role)).length;
  if (strikerSlots > 0) {
    takeBest(
      (p) =>
        p.positionId === 4 &&
        !isPlayerHardUnavailable(p) &&
        (p.startedLastMatch || p.recent3Minutes >= 45 || p.minutes >= 180),
      1
    );
  }

  // 4. Fill remaining outfield spots with the club's highest-likelihood fit starters
  takeBest((p) => p.positionId !== 1 && !isPlayerHardUnavailable(p), 11 - picked.length);

  // 5. Ultimate fallback if a squad has fewer than 10 fit outfield players
  if (picked.length < 11) {
    takeBest((p) => p.positionId !== 1, 11 - picked.length);
  }
  if (picked.length < 11) {
    takeBest(() => true, 11 - picked.length);
  }

  const slots = assignPlayersToFormationSlots(picked.slice(0, 11), formation);
  const byId = new Map(params.squad.map((p) => [p.id, p]));
  let doubtfulCount = 0;
  for (const playerId of Object.values(slots)) {
    const p = byId.get(playerId);
    if (p && isPlayerDoubtful(p)) doubtfulCount += 1;
  }

  return {
    formation,
    slots,
    source: "last_match",
    previousGwId: null,
    swaps: [],
    doubtfulCount,
  };
}

/**
 * Smart Carry-Over Auto-Fill:
 * - Preserves the exact formation & left-to-right slot layout from the Admin's
 *   most recent saved lineup for this club.
 * - Automatically detects newly injured (`i`), suspended (`s`), or unavailable
 *   (`u` / 0% chance) starters and replaces them with the best available fit
 *   teammate for that tactical role, returning exact swap notes for review.
 */
export function buildCarryOverAutoFill(params: {
  clubShortName: string;
  squad: readonly AdminSquadCandidate[];
  previousLineup: {
    gameweekId: number;
    formation: RealFormationId;
    slots: Record<number, number>;
  } | null;
}): AutoFillLineupResult {
  if (!params.previousLineup) {
    return buildLastMatchAutoFill({
      clubShortName: params.clubShortName,
      squad: params.squad,
    });
  }

  const spec = getRealFormationSpec(params.previousLineup.formation);
  const squadById = new Map(params.squad.map((p) => [p.id, p]));

  const nextSlots: Record<number, number> = {};
  const usedIds = new Set<number>();
  const slotsNeedingReplacement: Array<{
    slotSpec: FormationSlotSpec;
    replacedPlayer: AdminSquadCandidate | null;
  }> = [];

  for (const slotSpec of spec.slots) {
    const prevId = params.previousLineup.slots[slotSpec.slot];
    const prevPlayer = prevId !== undefined ? squadById.get(prevId) : undefined;

    if (!prevPlayer) {
      slotsNeedingReplacement.push({ slotSpec, replacedPlayer: null });
      continue;
    }

    if (isPlayerHardUnavailable(prevPlayer) || usedIds.has(prevPlayer.id)) {
      slotsNeedingReplacement.push({ slotSpec, replacedPlayer: prevPlayer });
      continue;
    }

    nextSlots[slotSpec.slot] = prevPlayer.id;
    usedIds.add(prevPlayer.id);
  }

  const swaps: AutoFillSwapNote[] = [];

  for (const item of slotsNeedingReplacement) {
    const candidates = params.squad.filter((p) => !usedIds.has(p.id));
    if (candidates.length === 0) continue;

    let best: AdminSquadCandidate | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const candidate of candidates) {
      const fitBonus = isPlayerHardUnavailable(candidate) ? -1000 : 0;
      const starter = computeStarterScore(candidate);
      const affinity = slotAffinityScore(candidate, item.slotSpec);
      const total = fitBonus + starter * 1.15 + affinity;
      if (total > bestScore) {
        bestScore = total;
        best = candidate;
      }
    }

    if (best) {
      nextSlots[item.slotSpec.slot] = best.id;
      usedIds.add(best.id);
      if (item.replacedPlayer) {
        swaps.push({
          slot: item.slotSpec.slot,
          replacedPlayerName: item.replacedPlayer.webName,
          replacedStatus: item.replacedPlayer.status,
          newPlayerName: best.webName,
        });
      }
    }
  }

  let doubtfulCount = 0;
  for (const playerId of Object.values(nextSlots)) {
    const p = squadById.get(playerId);
    if (p && isPlayerDoubtful(p)) doubtfulCount += 1;
  }

  return {
    formation: params.previousLineup.formation,
    slots: nextSlots,
    source: "previous_gw",
    previousGwId: params.previousLineup.gameweekId,
    swaps,
    doubtfulCount,
  };
}

/**
 * Remaps the current pitch players seamlessly onto a newly chosen formation
 * without losing any player already placed by the Admin.
 */
export function remapSlotsToFormation(params: {
  currentSlots: Record<number, number>;
  nextFormation: RealFormationId;
  squad: readonly AdminSquadCandidate[];
}): Record<number, number> {
  const squadById = new Map(params.squad.map((p) => [p.id, p]));
  const placedPlayers: AdminSquadCandidate[] = [];
  const seen = new Set<number>();

  // Preserve slot 0..10 order
  for (let slot = 0; slot <= 10; slot += 1) {
    const pid = params.currentSlots[slot];
    if (pid === undefined || seen.has(pid)) continue;
    const player = squadById.get(pid);
    if (player) {
      placedPlayers.push(player);
      seen.add(player.id);
    }
  }

  if (placedPlayers.length === 0) return {};

  const spec = getRealFormationSpec(params.nextFormation);

  // If all 11 are present, run the clean tactical role assignment so GK/DEF/DM/AM/FWD
  // land naturally on the new formation's lines.
  if (placedPlayers.length === 11) {
    return assignPlayersToFormationSlots(placedPlayers, params.nextFormation);
  }

  // Partial squad: match each placed player to its highest-affinity available slot.
  const nextSlots: Record<number, number> = {};
  const availableSlots = [...spec.slots];

  // Prioritize GK first so keeper always stays at slot 0
  const orderedPlayers = [...placedPlayers].sort(
    (a, b) => Number(b.positionId === 1) - Number(a.positionId === 1)
  );

  for (const player of orderedPlayers) {
    let bestIdx = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < availableSlots.length; i += 1) {
      const score = slotAffinityScore(player, availableSlots[i]);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const chosen = availableSlots.splice(bestIdx, 1)[0];
    if (chosen) {
      nextSlots[chosen.slot] = player.id;
    }
  }

  return nextSlots;
}

export function lineKindLabelRank(lineKind: TacticalLineKind): number {
  switch (lineKind) {
    case "gk":
      return 0;
    case "def":
      return 1;
    case "dm":
      return 2;
    case "mid":
      return 3;
    case "am":
      return 4;
    case "fwd":
      return 5;
  }
}

function roundToStep5(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round(clamped / 5) * 5;
}

/**
 * Computes a clean, deterministic 5%-stepped Start Probability (`10..95`)
 * combining whether the Admin placed the player in the Predicted Starting XI,
 * their last-match & recent 3-match starts/minutes, season workload, and live
 * official FPL availability/doubt flags.
 */
export function computePlayerStartProbability(
  player: AdminSquadCandidate,
  isInPredictedXi: boolean
): number {
  if (isPlayerHardUnavailable(player)) {
    return isInPredictedXi ? 10 : 0;
  }

  let base: number;

  if (isInPredictedXi) {
    if (player.positionId === 1) {
      if (player.startedLastMatch && player.recent3Starts >= 2) base = 95;
      else if (player.startedLastMatch) base = 90;
      else if (player.recent3Starts >= 1 || player.minutes >= 450) base = 85;
      else base = 80;
    } else if (player.startedLastMatch) {
      if (player.recent3Starts >= 3 && player.recent3Minutes >= 230) base = 95;
      else if (
        player.recent3Starts >= 3 ||
        (player.recent3Starts >= 2 && player.lastMatchMinutes >= 75)
      ) {
        base = 90;
      } else if (player.recent3Starts >= 2) {
        base = 85;
      } else if (player.lastMatchMinutes >= 65) {
        base = 80;
      } else {
        base = 75;
      }
    } else if (player.recent3Starts >= 2 || player.minutes >= 900) {
      base = 75;
    } else if (player.recent3Starts >= 1 || player.minutes >= 450) {
      base = 70;
    } else if (player.lastMatchMinutes >= 20 || player.recent3Minutes >= 60) {
      base = 65;
    } else {
      base = 60;
    }

    if (
      isPlayerDoubtful(player) &&
      player.chanceOfPlaying !== null &&
      player.chanceOfPlaying > 0 &&
      player.chanceOfPlaying < 100
    ) {
      const doubtCap = roundToStep5(player.chanceOfPlaying, 25, 75);
      base = Math.min(base, doubtCap);
    }

    return roundToStep5(base, 25, 95);
  }

  // Non-starting rotation / potential starter candidate
  if (player.startedLastMatch && player.recent3Starts >= 2) base = 50;
  else if (player.startedLastMatch) base = 45;
  else if (player.lastMatchMinutes >= 30 || player.recent3Starts >= 2) base = 40;
  else if (player.lastMatchMinutes >= 15 || player.recent3Starts >= 1) base = 30;
  else if (player.lastMatchMinutes > 0 || player.recent3Minutes >= 35) base = 25;
  else if (player.minutes >= 270) base = 20;
  else if (player.minutes >= 90) base = 15;
  else base = 10;

  if (
    isPlayerDoubtful(player) &&
    player.chanceOfPlaying !== null &&
    player.chanceOfPlaying > 0 &&
    player.chanceOfPlaying < 100
  ) {
    base = Math.round((base * player.chanceOfPlaying) / 100);
  }

  return roundToStep5(base, 10, 50);
}

/**
 * Selects the top non-starting rotation & bench contenders for a club's
 * Predicted Lineup card, ordered by starting likelihood & recent minutes.
 */
export function buildPotentialStarters(
  squad: readonly AdminSquadCandidate[],
  startingPlayerIds: ReadonlySet<number>,
  limit = 5
): PotentialStarterItem[] {
  const candidates: PotentialStarterItem[] = [];

  for (const p of squad) {
    if (startingPlayerIds.has(p.id)) continue;
    if (isPlayerHardUnavailable(p)) continue;
    // Skip inactive reserve goalkeepers unless they recently played
    if (p.positionId === 1 && p.lastMatchMinutes === 0 && p.recent3Minutes === 0) {
      continue;
    }

    const startProbability = computePlayerStartProbability(p, false);
    if (startProbability <= 0) continue;

    candidates.push({
      player: {
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
        firstName: p.firstName,
        secondName: p.secondName,
        positionId: p.positionId,
        positionShort: p.positionShort,
        nowCost: p.nowCost,
        status: p.status,
        chanceOfPlaying: p.chanceOfPlaying,
        news: p.news,
        newsAr: p.newsAr,
        selectedByPercent: p.selectedByPercent,
        yellowCards: p.yellowCards,
        minutes: p.minutes,
      },
      lastMatchMinutes: p.lastMatchMinutes,
      startProbability,
    });
  }

  candidates.sort(
    (a, b) =>
      b.startProbability - a.startProbability ||
      b.lastMatchMinutes - a.lastMatchMinutes ||
      b.player.minutes - a.player.minutes ||
      a.player.webName.localeCompare(b.player.webName)
  );

  return candidates.slice(0, limit);
}
