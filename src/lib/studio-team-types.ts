import type { Locale } from "@/i18n/config";
import type {
  StudioAvailabilityFlag,
  StudioBackgroundId,
  StudioCanvasFormat,
  StudioCaptainBadge,
  StudioCardTheme,
  StudioEffectiveAvailability,
  StudioPlayerItem,
  StudioVisualMode,
} from "@/lib/studio-types";

export type TeamRevealFormation =
  | "3-4-3"
  | "3-5-2"
  | "4-4-2"
  | "4-3-3"
  | "4-5-1"
  | "5-3-2"
  | "5-4-1"
  | "5-2-3";

export const TEAM_REVEAL_FORMATIONS: readonly TeamRevealFormation[] = [
  "3-4-3",
  "3-5-2",
  "4-4-2",
  "4-3-3",
  "4-5-1",
  "5-3-2",
  "5-4-1",
  "5-2-3",
] as const;

export const TEAM_REVEAL_FORMATION_COUNTS: Record<
  TeamRevealFormation,
  { def: number; mid: number; fwd: number }
> = {
  "3-4-3": { def: 3, mid: 4, fwd: 3 },
  "3-5-2": { def: 3, mid: 5, fwd: 2 },
  "4-4-2": { def: 4, mid: 4, fwd: 2 },
  "4-3-3": { def: 4, mid: 3, fwd: 3 },
  "4-5-1": { def: 4, mid: 5, fwd: 1 },
  "5-3-2": { def: 5, mid: 3, fwd: 2 },
  "5-4-1": { def: 5, mid: 4, fwd: 1 },
  "5-2-3": { def: 5, mid: 2, fwd: 3 },
};

export type TeamRevealFormat = Exclude<StudioCanvasFormat, "landscape">;

export const TEAM_REVEAL_FORMATS: readonly TeamRevealFormat[] = [
  "portrait",
  "square",
  "story",
] as const;

export type TeamRevealChip = "none" | "WC" | "FH" | "BB" | "TC";

export const TEAM_REVEAL_CHIPS: readonly TeamRevealChip[] = [
  "none",
  "WC",
  "FH",
  "BB",
  "TC",
] as const;

export type TeamRevealSublineMetric =
  | "next_fixture"
  | "price"
  | "ownership"
  | "price_ownership"
  | "event_points"
  | "total_points"
  | "xpts"
  | "none";

export const TEAM_REVEAL_SUBLINE_OPTIONS: readonly TeamRevealSublineMetric[] = [
  "next_fixture",
  "price",
  "ownership",
  "price_ownership",
  "event_points",
  "total_points",
  "xpts",
  "none",
] as const;

export type TeamRevealSlotZone = "starter" | "bench";
export type TeamRevealRowKey = "gkp" | "def" | "mid" | "fwd" | "bench";
export type TeamRevealPosId = 1 | 2 | 3 | 4;

export type TeamRevealSlot = {
  /** Stable slot identifier (`gkp_0`, `def_0`, ..., `bench_0`..`bench_3`). */
  uid: string;
  zone: TeamRevealSlotZone;
  rowKey: TeamRevealRowKey;
  /** Index within its line (`0..4`). */
  rowIndex: number;
  /** Suggested FPL position (`1=GKP, 2=DEF, 3=MID, 4=FWD`). */
  expectedPos: TeamRevealPosId;
  /** Placed player ID, or `null` for an empty `+ POS` pitch slot. */
  playerId: number | null;
  captainBadge: StudioCaptainBadge;
  availabilityFlag?: StudioAvailabilityFlag;
  visualModeOverride?: StudioVisualMode;
  customName?: string;
  customSubtext?: string;
  customPhotoUrl?: string | null;
};

export type StudioTeamRevealState = {
  formation: TeamRevealFormation;
  slots: TeamRevealSlot[];
  showBench: boolean;
  format: TeamRevealFormat;
  backgroundId: StudioBackgroundId;
  customBgUrl: string | null;
  cardTheme: StudioCardTheme;
  visualMode: StudioVisualMode;
  sublineMetric: TeamRevealSublineMetric;
  showAvailabilityFlags: boolean;
  showClubBadge: boolean;
  /** Top unified glass Broadcast HUD strip. */
  showHeader: boolean;
  /** Toggle visibility of the Gameweek pill (`GW 16`) inside the header strip. */
  showGwBadge: boolean;
  titleText: string;
  gameweekNumber: number;
  activeChip: TeamRevealChip;
  showTeamValue: boolean;
  showBank: boolean;
  /** Optional manual bank override in tenths (`12` = £1.2m). `null` auto-computes from £100.0m budget. */
  customBankTenths: number | null;
  graphicLocale: Locale;
};

export function resolveTeamSlotAvailability(
  slot: TeamRevealSlot,
  player: StudioPlayerItem | undefined,
  showAvailabilityFlags: boolean
): StudioEffectiveAvailability {
  if (slot.availabilityFlag === "doubtful") return "doubtful";
  if (slot.availabilityFlag === "injured") return "injured";
  if (slot.availabilityFlag === "none") return "none";

  if (!showAvailabilityFlags || !player) return "none";

  const st = (player.status || "a").toLowerCase();
  if (
    st === "i" ||
    st === "s" ||
    st === "u" ||
    st === "n" ||
    player.chanceOfPlaying === 0
  ) {
    return "injured";
  }
  if (
    st === "d" ||
    (player.chanceOfPlaying !== null && player.chanceOfPlaying < 100)
  ) {
    return "doubtful";
  }
  return "none";
}

export function hasTeamSlotCustomEdits(slot: TeamRevealSlot): boolean {
  if (slot.customName && slot.customName.trim().length > 0) return true;
  if (slot.customSubtext && slot.customSubtext.trim().length > 0) return true;
  if (slot.customPhotoUrl) return true;
  if (slot.availabilityFlag && slot.availabilityFlag !== "auto") return true;
  if (slot.visualModeOverride !== undefined) return true;
  return false;
}

/**
 * Builds the canonical 15 empty slots for any legal FPL formation
 * (1 GKP + def + mid + fwd starters + 4 bench slots: 1 GKP + 3 outfield).
 */
export function buildEmptyFormationSlots(
  formation: TeamRevealFormation
): TeamRevealSlot[] {
  const counts = TEAM_REVEAL_FORMATION_COUNTS[formation];
  const slots: TeamRevealSlot[] = [
    {
      uid: "gkp_0",
      zone: "starter",
      rowKey: "gkp",
      rowIndex: 0,
      expectedPos: 1,
      playerId: null,
      captainBadge: "none",
    },
  ];

  for (let i = 0; i < counts.def; i++) {
    slots.push({
      uid: `def_${i}`,
      zone: "starter",
      rowKey: "def",
      rowIndex: i,
      expectedPos: 2,
      playerId: null,
      captainBadge: "none",
    });
  }

  for (let i = 0; i < counts.mid; i++) {
    slots.push({
      uid: `mid_${i}`,
      zone: "starter",
      rowKey: "mid",
      rowIndex: i,
      expectedPos: 3,
      playerId: null,
      captainBadge: "none",
    });
  }

  for (let i = 0; i < counts.fwd; i++) {
    slots.push({
      uid: `fwd_${i}`,
      zone: "starter",
      rowKey: "fwd",
      rowIndex: i,
      expectedPos: 4,
      playerId: null,
      captainBadge: "none",
    });
  }

  // Remaining bench outfield expectations derived from official 15-man quota (5 DEF, 5 MID, 3 FWD)
  const benchPositions: TeamRevealPosId[] = [1];
  const remDef = Math.max(0, 5 - counts.def);
  const remMid = Math.max(0, 5 - counts.mid);
  const remFwd = Math.max(0, 3 - counts.fwd);
  for (let i = 0; i < remMid; i++) benchPositions.push(3);
  for (let i = 0; i < remDef; i++) benchPositions.push(2);
  for (let i = 0; i < remFwd; i++) benchPositions.push(4);
  while (benchPositions.length < 4) benchPositions.push(2);

  for (let i = 0; i < 4; i++) {
    slots.push({
      uid: `bench_${i}`,
      zone: "bench",
      rowKey: "bench",
      rowIndex: i,
      expectedPos: benchPositions[i] ?? 2,
      playerId: null,
      captainBadge: "none",
    });
  }

  return slots;
}

/**
 * Losslessly remaps all placed players, captaincy, custom edits, and photos
 * when switching between formations (e.g. `3-4-3` -> `4-4-2`).
 */
export function remapSlotsToFormation(
  currentSlots: TeamRevealSlot[],
  targetFormation: TeamRevealFormation,
  playerMap: Map<number, StudioPlayerItem>
): TeamRevealSlot[] {
  const nextSlots = buildEmptyFormationSlots(targetFormation);

  type CarriedPayload = Pick<
    TeamRevealSlot,
    | "playerId"
    | "captainBadge"
    | "availabilityFlag"
    | "visualModeOverride"
    | "customName"
    | "customSubtext"
    | "customPhotoUrl"
  > & {
    wasStarter: boolean;
    posId: number;
  };

  const carried: CarriedPayload[] = [];
  for (const s of currentSlots) {
    if (s.playerId === null) continue;
    const p = playerMap.get(s.playerId);
    carried.push({
      playerId: s.playerId,
      captainBadge: s.captainBadge,
      availabilityFlag: s.availabilityFlag,
      visualModeOverride: s.visualModeOverride,
      customName: s.customName,
      customSubtext: s.customSubtext,
      customPhotoUrl: s.customPhotoUrl,
      wasStarter: s.zone === "starter",
      posId: p?.positionId ?? s.expectedPos,
    });
  }

  const usedIdx = new Set<number>();

  const takeMatching = (
    pred: (item: CarriedPayload) => boolean
  ): CarriedPayload | undefined => {
    for (let i = 0; i < carried.length; i++) {
      if (usedIdx.has(i)) continue;
      if (pred(carried[i])) {
        usedIdx.add(i);
        return carried[i];
      }
    }
    return undefined;
  };

  const assign = (slot: TeamRevealSlot, item: CarriedPayload) => {
    slot.playerId = item.playerId;
    slot.captainBadge = slot.zone === "bench" ? "none" : item.captainBadge;
    slot.availabilityFlag = item.availabilityFlag;
    slot.visualModeOverride = item.visualModeOverride;
    slot.customName = item.customName;
    slot.customSubtext = item.customSubtext;
    slot.customPhotoUrl = item.customPhotoUrl;
  };

  // Pass 1: Keep starters in matching positional starter slots first
  // (prioritize Captain / TC / Vice-Captain so armbands stay on the pitch when a line shrinks)
  for (const slot of nextSlots) {
    if (slot.zone !== "starter") continue;
    const match =
      takeMatching(
        (c) =>
          c.wasStarter &&
          c.posId === slot.expectedPos &&
          (c.captainBadge === "C" || c.captainBadge === "TC")
      ) ??
      takeMatching(
        (c) =>
          c.wasStarter &&
          c.posId === slot.expectedPos &&
          c.captainBadge === "V"
      ) ??
      takeMatching((c) => c.wasStarter && c.posId === slot.expectedPos);
    if (match) assign(slot, match);
  }

  // Pass 2: Promote matching-position bench players into newly opened starter slots
  const promotedStarterSlots: TeamRevealSlot[] = [];
  for (const slot of nextSlots) {
    if (slot.zone !== "starter" || slot.playerId !== null) continue;
    const match = takeMatching((c) => c.posId === slot.expectedPos);
    if (match) {
      assign(slot, match);
      promotedStarterSlots.push(slot);
    }
  }

  // If a Captain or Vice-Captain starter was forced to the bench by a shrinking line,
  // hand their armband to a newly promoted starter (or open starter) so badges never vanish.
  const displacedBadges = carried
    .filter((_, idx) => !usedIdx.has(idx))
    .map((c) => c.captainBadge)
    .filter((b) => b !== "none");
  for (const badge of displacedBadges) {
    const recipient =
      promotedStarterSlots.find((s) => s.captainBadge === "none") ??
      nextSlots.find(
        (s) =>
          s.zone === "starter" &&
          s.playerId !== null &&
          s.captainBadge === "none"
      );
    if (recipient) recipient.captainBadge = badge;
  }

  // Pass 3: Place remaining bench GK strictly in bench_0
  const benchGk = nextSlots.find((s) => s.uid === "bench_0");
  if (benchGk && benchGk.playerId === null) {
    const gk = takeMatching((c) => c.posId === 1);
    if (gk) assign(benchGk, gk);
  }

  // Pass 4: Fill outfield bench slots (`bench_1..3`) strictly with remaining
  // outfield players honoring the formation's exact remaining positional quota
  const targetCounts = TEAM_REVEAL_FORMATION_COUNTS[targetFormation];
  const benchQuota: Record<number, number> = {
    2: Math.max(0, 5 - targetCounts.def),
    3: Math.max(0, 5 - targetCounts.mid),
    4: Math.max(0, 3 - targetCounts.fwd),
  };
  const placedBenchByPos: Record<number, number> = { 2: 0, 3: 0, 4: 0 };

  for (const slot of nextSlots) {
    if (slot.zone !== "bench" || slot.uid === "bench_0" || slot.playerId !== null) {
      continue;
    }
    const match =
      takeMatching(
        (c) =>
          c.posId === slot.expectedPos &&
          (placedBenchByPos[c.posId] ?? 0) < (benchQuota[c.posId] ?? 0)
      ) ??
      takeMatching(
        (c) =>
          c.posId !== 1 &&
          (placedBenchByPos[c.posId] ?? 0) < (benchQuota[c.posId] ?? 0)
      );
    if (match) {
      assign(slot, match);
      placedBenchByPos[match.posId] = (placedBenchByPos[match.posId] ?? 0) + 1;
    }
  }

  return nextSlots;
}

/**
 * Generates an exciting live 15-player Template Squad from synced 2026/27 PL
 * players, respecting FPL's max-3-per-club rule and auto-assigning (C) & (V).
 */
export function buildTemplateTeamSlots(
  formation: TeamRevealFormation,
  players: StudioPlayerItem[]
): TeamRevealSlot[] {
  const slots = buildEmptyFormationSlots(formation);
  const clubCount = new Map<number, number>();
  const usedIds = new Set<number>();

  // Rank fit top performers by blend of total points, ownership & xPts
  const rankedByPos = new Map<number, StudioPlayerItem[]>();
  for (const posId of [1, 2, 3, 4]) {
    const pool = players
      .filter(
        (p) =>
          p.positionId === posId &&
          (p.status === "a" || p.status === "d") &&
          (p.chanceOfPlaying === null || p.chanceOfPlaying >= 75)
      )
      .sort((a, b) => {
        const scoreA =
          a.totalPoints * 1.15 +
          (a.selectedByPercent ?? 0) * 1.4 +
          (a.xPtsNext ?? 0) * 8;
        const scoreB =
          b.totalPoints * 1.15 +
          (b.selectedByPercent ?? 0) * 1.4 +
          (b.xPtsNext ?? 0) * 8;
        return scoreB - scoreA;
      });
    rankedByPos.set(posId, pool);
  }

  const pickBest = (posId: number, preferBudget: boolean): StudioPlayerItem | null => {
    const pool = rankedByPos.get(posId) ?? [];
    const candidates = preferBudget
      ? [...pool].sort((a, b) => {
          const valA = a.totalPoints / Math.max(40, a.nowCost);
          const valB = b.totalPoints / Math.max(40, b.nowCost);
          return valB - valA;
        })
      : pool;

    for (const p of candidates) {
      if (usedIds.has(p.id)) continue;
      if ((clubCount.get(p.team.id) ?? 0) >= 3) continue;
      usedIds.add(p.id);
      clubCount.set(p.team.id, (clubCount.get(p.team.id) ?? 0) + 1);
      return p;
    }
    return null;
  };

  for (const slot of slots) {
    const picked = pickBest(slot.expectedPos, slot.zone === "bench");
    if (picked) {
      slot.playerId = picked.id;
    }
  }

  // Assign Captain (C) & Vice-Captain (V) to top two attacking starters
  const startersWithPlayer = slots
    .filter((s) => s.zone === "starter" && s.playerId !== null)
    .map((s) => ({
      slot: s,
      player: players.find((p) => p.id === s.playerId),
    }))
    .filter(
      (entry): entry is { slot: TeamRevealSlot; player: StudioPlayerItem } =>
        entry.player !== undefined && entry.player.positionId >= 3
    )
    .sort((a, b) => {
      const scoreA = (a.player.xPtsNext ?? 0) * 12 + a.player.totalPoints;
      const scoreB = (b.player.xPtsNext ?? 0) * 12 + b.player.totalPoints;
      return scoreB - scoreA;
    });

  if (startersWithPlayer[0]) {
    startersWithPlayer[0].slot.captainBadge = "C";
  }
  if (startersWithPlayer[1]) {
    startersWithPlayer[1].slot.captainBadge = "V";
  }

  return slots;
}

/**
 * Computes total squad cost (in tenths, e.g. `1005` = £100.5m), automatic
 * remaining bank (clamped at 0 if squad exceeds £100.0m unless overridden),
 * and filled slot count.
 */
export function computeTeamRevealSummary(
  state: StudioTeamRevealState,
  playerMap: Map<number, StudioPlayerItem>
): {
  filledCount: number;
  totalSlots: number;
  squadCostTenths: number;
  bankTenths: number;
} {
  const visibleSlots = state.showBench
    ? state.slots
    : state.slots.filter((s) => s.zone === "starter");

  let filledCount = 0;
  let squadCostTenths = 0;
  for (const slot of visibleSlots) {
    if (slot.playerId === null) continue;
    filledCount += 1;
    const p = playerMap.get(slot.playerId);
    if (p) squadCostTenths += p.nowCost;
  }

  const autoBank = Math.max(0, 1000 - squadCostTenths);
  const bankTenths =
    state.customBankTenths !== null ? state.customBankTenths : autoBank;

  return {
    filledCount,
    totalSlots: visibleSlots.length,
    squadCostTenths,
    bankTenths,
  };
}
