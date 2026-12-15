import type { TeamRevealFormation } from "@/lib/studio-team-types";

export type DreamTeamMode = "gw" | "overall";

export type DreamTeamViewMode = "pitch" | "list";

export type DreamTeamVisualMode = "kit" | "photo";

export type DreamTeamMetricLens =
  | "points"
  | "price"
  | "ownership"
  | "bps"
  | "dreamteam_count";

export type DreamTeamTeamRef = {
  id: number;
  code: number;
  name: string;
  shortName: string;
};

export type DreamTeamPlayerStats = {
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  goalsConceded: number;
  saves: number;
  bonus: number;
  bps: number;
  defcon: number;
  yellowCards: number;
  redCards: number;
  ownGoals: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  expectedGoals: number;
  expectedAssists: number;
};

export type DreamTeamPlayerItem = {
  id: number;
  code: number;
  webName: string;
  firstName: string;
  secondName: string;
  positionId: 1 | 2 | 3 | 4;
  team: DreamTeamTeamRef;
  /** Official points in the active scope (GW points in `gw` mode; season total in `overall` mode). */
  points: number;
  /** Official 1..11 slot order returned by FPL `/api/dream-team/`. */
  slotPosition: number;
  /** True for the single official `top_player` (Player of the Week / Season). */
  isTopPlayer: boolean;
  /** Current price in tenths of a million (e.g. `71` = 7.1m). */
  nowCost: number;
  /** Global ownership percentage (`0..100`). */
  selectedByPercent: number;
  /** Cumulative season points. */
  totalSeasonPoints: number;
  /** Number of official Gameweek Dream Team appearances this season. */
  dreamteamCount: number;
  /** Match stats for the selected GW, or season cumulative stats in `overall` mode. */
  stats: DreamTeamPlayerStats;
};

export type DreamTeamGameweekOption = {
  id: number;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
  averageScore: number | null;
  highestScore: number | null;
};

export type DreamTeamBoardData = {
  mode: DreamTeamMode;
  /** Active Gameweek ID (`1..38`), or `null` when `mode === "overall"`. */
  gameweekId: number | null;
  /** Latest played or currently active Gameweek available in the official API. */
  latestAvailableGwId: number;
  /** All played/current Gameweeks selectable by the user. */
  availableGameweeks: DreamTeamGameweekOption[];
  /** Official legal FPL formation (`3-4-3`, `4-5-1`, etc.). */
  formation: TeamRevealFormation;
  /** Sum of all 11 Dream Team players' points (no captain multiplier). */
  totalPoints: number;
  /** Official global GW average score (GW mode only). */
  averageGwScore: number | null;
  /** Official highest individual manager score for this GW (GW mode only). */
  highestGwScore: number | null;
  /** True when the GW is still in progress or provisionally computed before final bonus. */
  isProvisional: boolean;
  /** Official `top_player` (Player of the Week in `gw` mode; Player of the Season in `overall` mode). */
  topPlayer: DreamTeamPlayerItem;
  /** Exactly 11 Dream Team starters ordered GKP -> DEF -> MID -> FWD. */
  players: DreamTeamPlayerItem[];
  /** ISO timestamp of when this snapshot was fetched from FPL. */
  fetchedAt: string;
};
