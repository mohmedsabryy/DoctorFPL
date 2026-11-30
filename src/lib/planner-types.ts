import type { FixtureDifficulty } from "@/components/fdr/palette";
import type { FplPositionId } from "./fpl-rules";
import type { PlayerBoardItem, PlayerTeamRef } from "./player-types";
import type { FplChipCode } from "./profile";

/**
 * Serializable domain contracts for the Multi-Gameweek Team Planner (`/planner`).
 *
 * Designed so cached server reads hydrate instant O(1) client simulation across
 * all upcoming Gameweeks (`baseGw..38`), unlimited `SavedSquad` database rows,
 * and `localStorage` guest persistence.
 */

export type PlannerGwFixtureTile = {
  fixtureId: number;
  gameweekId: number;
  opponentId: number;
  opponentCode: number;
  opponentShort: string;
  isHome: boolean;
  difficulty: FixtureDifficulty;
  kickoffTime: string | null;
};

export type PlannerPlayer = PlayerBoardItem & {
  costChangeStart: number;
  /** Pre-computed expected FPL points (`DoctorFPL xPts`) keyed by Gameweek ID. */
  xptsByGw: Record<number, number>;
};

export type PlannerGameweekDto = {
  id: number;
  name: string;
  deadlineTime: string;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
  isNext: boolean;
};

export type PlannerDataset = {
  players: PlannerPlayer[];
  teams: PlayerTeamRef[];
  gameweeks: PlannerGameweekDto[];
  /** Club schedule map: `teamFixtures[teamId][gwId]` -> array of 0, 1, or 2+ fixtures. */
  teamFixtures: Record<number, Record<number, PlannerGwFixtureTile[]>>;
  /** Optimal single-GW Starting XI xPts benchmark per Gameweek (`0..100` Squad Rating). */
  optimalXiXptsByGw: Record<number, number>;
};

export type PlannerSquadMember = {
  id: number;
  /** Price in tenths (£0.1m) at which the manager acquired this player. */
  purchasePrice: number;
};

export type PlannerLineupPlan = {
  /** Up to 11 starter player IDs. */
  starterIds: number[];
  /** Up to 4 bench player IDs: `[benchGk, sub1, sub2, sub3]`. */
  benchIds: number[];
  captainId: number | null;
  viceCaptainId: number | null;
};

export type PlannerTransferMove = {
  outId: number;
  inId: number;
};

export type PlannerGwDecision = {
  /** Explicit squad overrides / transfers executed in this Gameweek. */
  transfers: PlannerTransferMove[];
  /** Active chip in this Gameweek (`wildcard`, `freehit`, `bboost`, `3xc`, or `null`). */
  chip: FplChipCode | null;
  /** Optional explicit lineup override for this Gameweek. */
  lineup: PlannerLineupPlan | null;
};

export type PlannerHistoricalChip = {
  code: FplChipCode;
  event: number;
};

export type PlannerDraftOrigin = "linked" | "imported" | "scratch";

export type PlannerDraftPayload = {
  version: 1;
  origin: PlannerDraftOrigin;
  sourceManagerId: number | null;
  sourceTeamName: string | null;
  baseGw: number;
  /** Starting bank balance entering `baseGw` in tenths (£0.1m). */
  initialBank: number;
  /** Reconstructed Free Transfers entering `baseGw` (`1..5`). */
  initialFreeTransfers: number;
  /** Optional user override when early unrevealed transfers were made on FPL.com. */
  bankOverride: number | null;
  ftOverride: number | null;
  /** 15 squad members (or `0..15` while building from scratch in `baseGw`). */
  initialSquad: PlannerSquadMember[];
  /** Starting XI, bench order, captain, and vice-captain entering `baseGw`. */
  initialLineup: PlannerLineupPlan;
  /** Chips already consumed in official FPL Gameweeks prior to `baseGw`. */
  historicalChips: PlannerHistoricalChip[];
  /** Per-Gameweek decisions keyed by Gameweek number string (`"13"`, `"14"`, ...). */
  decisions: Record<string, PlannerGwDecision>;
};

export type SavedPlannerDraftDto = {
  id: string;
  name: string;
  formation: string;
  isActive: boolean;
  updatedAt: string;
  payload: PlannerDraftPayload;
};

export type PlannerManagerSeed = {
  managerId: number;
  managerName: string;
  teamName: string;
  overallRank: number | null;
  overallPoints: number | null;
  baseGw: number;
  sourceGw: number;
  initialBank: number;
  initialFreeTransfers: number;
  initialSquad: PlannerSquadMember[];
  initialLineup: PlannerLineupPlan;
  historicalChips: PlannerHistoricalChip[];
};

export type PlannerChipHalf = 1 | 2;

export type PlannerChipAvailability = {
  code: FplChipCode;
  half: PlannerChipHalf;
  status:
    | "active"
    | "available"
    | "used_official"
    | "used_plan"
    | "blocked_consecutive_fh"
    | "blocked_other_chip"
    | "blocked_incomplete_squad";
  usedInGw: number | null;
  expiresAfterGw: number | null;
};

export type ResolvedSquadPlayer = {
  player: PlannerPlayer;
  purchasePrice: number;
  sellingPrice: number;
  nowCost: number;
  gwXpts: number;
  next3Xpts: number;
  gwFixtures: PlannerGwFixtureTile[];
  next3Fixtures: PlannerGwFixtureTile[];
  isTransferredInThisGw: boolean;
  isFlaggedOut: boolean;
  isDoubtful: boolean;
};

export type ResolvedGwTransferPair = {
  outPlayer: PlannerPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  priceDelta: number;
  gwXptsDelta: number;
  horizon3XptsDelta: number;
};

export type ResolvedPitchSlot =
  | { kind: "player"; node: ResolvedSquadPlayer }
  | { kind: "empty"; token: number; posId: FplPositionId };

export type ResolvedPlannerGwState = {
  gameweekId: number;
  half: PlannerChipHalf;
  isCompleteSquad: boolean;
  squad: ResolvedSquadPlayer[];
  starters: ResolvedSquadPlayer[];
  bench: ResolvedSquadPlayer[];
  /** Exact 11 starting XI slots preserving empty `+ POS` placeholders in-place. */
  starterSlots: ResolvedPitchSlot[];
  /** Exact 4 bench slots preserving empty `+ POS` placeholders in-place. */
  benchSlots: ResolvedPitchSlot[];
  emptySlotsByPos: Record<FplPositionId, number>;
  captainId: number | null;
  viceCaptainId: number | null;
  formationLabel: string;
  activeChip: FplChipCode | null;
  chips: Record<FplChipCode, PlannerChipAvailability>;
  freeTransfersAvailable: number;
  freeTransfersNextGw: number;
  transfersCount: number;
  freeTransfersUsed: number;
  extraTransfersCount: number;
  hitCost: number;
  transferPairs: ResolvedGwTransferPair[];
  /** Bank balance remaining after this Gameweek's transfers (can be `< 0` while drafting). */
  bankTenths: number;
  /** Sum of 15-player selling values in tenths. */
  squadSellingValueTenths: number;
  /** Sum of 15-player current market prices in tenths. */
  squadNowValueTenths: number;
  /** Raw projected Gameweek xPts (including Captain 2x / TC 3x / Bench Boost). */
  rawGwXpts: number;
  /** Net projected Gameweek xPts (`rawGwXpts - hitCost`). */
  netGwXpts: number;
  /** Bench 4-player combined xPts for this Gameweek. */
  benchXpts: number;
  /** Net 3-GW horizon gain from this Gameweek's transfers after subtracting `hitCost`. */
  horizonTransferNetXpts: number;
  /** `0..100` Squad Rating comparing Starting XI xPts to the GW optimal XI. */
  squadRating: number;
  /** Validation flags for starting XI / budget / club limits. */
  warnings: {
    overBudget: boolean;
    incompleteSquad: boolean;
    flaggedStartersCount: number;
    blankStartersCount: number;
    flaggedCaptain: boolean;
  };
};

export type SmartTransferSuggestion = {
  outPlayer: ResolvedSquadPlayer;
  inPlayer: PlannerPlayer;
  outSellingPrice: number;
  inCost: number;
  bankAfterTenths: number;
  outNext3Xpts: number;
  inNext3Xpts: number;
  gwXptsGain: number;
  horizon3XptsGain: number;
  net3GwGainAfterHit: number;
  inGwFixtures: PlannerGwFixtureTile[];
  inNext3Fixtures: PlannerGwFixtureTile[];
};

export type ChipTipItem = {
  code: FplChipCode;
  half: PlannerChipHalf;
  gameweekId: number;
  gainPts: number;
  /** Context metadata used to render a concise visual reason without verbose prose. */
  playerWebName?: string;
  fixtureLabel?: string;
  playingBenchCount?: number;
  hardOrBlankCount?: number;
  horizonEndGw?: number;
};

export type ChipRadarRecommendation = {
  tips: ChipTipItem[];
  bestBenchBoostGw: { gameweekId: number; benchXpts: number } | null;
  bestTripleCaptainGw: {
    gameweekId: number;
    player: PlannerPlayer;
    playerXpts: number;
    extraTcGain: number;
  } | null;
  expiringHalf1Chips: FplChipCode[];
  gwsLeftInHalf1: number;
};
