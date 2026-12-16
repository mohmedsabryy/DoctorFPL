import type { EditorialClubBadge, EditorialStatus } from "@/lib/content-types";
import type { FixtureDifficulty } from "@/components/fdr/palette";

export type RealFormationId =
  | "4-2-3-1"
  | "4-3-3"
  | "3-4-2-1"
  | "3-5-2"
  | "3-4-3"
  | "4-3-2-1"
  | "4-4-2"
  | "4-1-4-1"
  | "4-4-1-1"
  | "5-3-2"
  | "5-4-1"
  | "4-1-2-1-2";

export type TacticalLineKind = "gk" | "def" | "dm" | "mid" | "am" | "fwd";

export type TacticalRoleCode =
  | "GK"
  | "LB"
  | "LCB"
  | "CB"
  | "RCB"
  | "RB"
  | "LWB"
  | "RWB"
  | "LDM"
  | "CDM"
  | "RDM"
  | "LM"
  | "LCM"
  | "CM"
  | "RCM"
  | "RM"
  | "LAM"
  | "CAM"
  | "RAM"
  | "LW"
  | "RW"
  | "LST"
  | "ST"
  | "RST";

export type FormationSlotSpec = {
  /** 0..10 deterministic slot index (0 is always GK). */
  slot: number;
  role: TacticalRoleCode;
  lineKind: TacticalLineKind;
  /** Row index from top (0 = GK, increasing toward strikers). */
  rowIndex: number;
  /** Normalized pitch horizontal coordinate (0..1, left to right). */
  x: number;
  /** Normalized pitch vertical coordinate (0..1, top GK to bottom FWD). */
  y: number;
};

export type FormationRowSpec = {
  rowIndex: number;
  lineKind: TacticalLineKind;
  slots: FormationSlotSpec[];
};

export type RealFormationSpec = {
  id: RealFormationId;
  /** Row sizes excluding GK (e.g. [4, 2, 3, 1] for 4-2-3-1). */
  shape: readonly number[];
  /** Total horizontal rows including GK (4, 5, or 6). */
  rowCount: number;
  rows: FormationRowSpec[];
  slots: FormationSlotSpec[];
};

export type LineupFixtureChip = {
  fixtureId: number;
  opponentCode: number;
  opponentShort: string;
  opponentNameEn: string;
  opponentNameAr: string | null;
  isHome: boolean;
  difficulty: FixtureDifficulty;
  kickoffTime: string | null;
};

export type LineupPlayerData = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  firstName: string;
  secondName: string;
  positionId: number;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  nowCost: number;
  status: string;
  chanceOfPlaying: number | null;
  news: string | null;
  newsAr: string | null;
  selectedByPercent: number | null;
  yellowCards: number;
  minutes: number;
};

export type LineupSlotAssignment = {
  slot: number;
  player: LineupPlayerData;
  /** Minutes played in the club's last Premier League match prior to this GW. */
  lastMatchMinutes?: number;
  /** Deterministic starting likelihood percentage (5..95). */
  startProbability?: number;
};

export type PotentialStarterItem = {
  player: LineupPlayerData;
  lastMatchMinutes: number;
  startProbability: number;
};

export type PublicClubLineupItem = {
  team: EditorialClubBadge;
  fixtures: LineupFixtureChip[];
  lineup: PublicPredictedLineup;
  lastPlayedGwId: number | null;
  potentialStarters: PotentialStarterItem[];
};

export type PublicPredictedLineup = {
  id: string;
  gameweekId: number;
  teamId: number;
  team: EditorialClubBadge;
  formation: RealFormationId;
  status: EditorialStatus;
  notesAr: string | null;
  notesEn: string | null;
  updatedAt: string;
  players: LineupSlotAssignment[];
};

export type PublicLineupMatchItem = {
  fixtureId: number;
  gameweekId: number;
  kickoffTime: string | null;
  finished: boolean;
  started: boolean;
  homeScore: number | null;
  awayScore: number | null;
  homeDifficulty: FixtureDifficulty;
  awayDifficulty: FixtureDifficulty;
  homeTeam: EditorialClubBadge;
  awayTeam: EditorialClubBadge;
  homeLineup: PublicPredictedLineup | null;
  awayLineup: PublicPredictedLineup | null;
};

export type LineupGameweekOption = {
  id: number;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
  deadlineTime: string;
  publishedCount: number;
};

export type PublicLineupsHubData = {
  gameweekId: number;
  defaultGameweekId: number;
  lastPlayedGwId: number | null;
  latestWithContentGwId: number | null;
  gameweeks: LineupGameweekOption[];
  clubs: EditorialClubBadge[];
  matches: PublicLineupMatchItem[];
  clubLineups: PublicClubLineupItem[];
  publishedTeamCount: number;
  totalTeamCount: number;
};

export type AdminLineupClubRow = {
  team: EditorialClubBadge;
  fixtures: LineupFixtureChip[];
  lineup: {
    id: string;
    formation: RealFormationId;
    status: EditorialStatus;
    playerCount: number;
    flaggedCount: number;
    unavailableCount: number;
    hasNotes: boolean;
    updatedAt: string;
  } | null;
};

export type AdminLineupsBoardData = {
  gameweekId: number;
  defaultGameweekId: number;
  gameweeks: LineupGameweekOption[];
  clubs: AdminLineupClubRow[];
  kpis: {
    published: number;
    drafts: number;
    remaining: number;
  };
};

export type AdminSquadCandidate = LineupPlayerData & {
  lastMatchMinutes: number;
  /** Gameweek ID of the club's latest finished fixture reflected in `lastMatchMinutes`. */
  lastMatchGwId?: number | null;
  startedLastMatch: boolean;
  recent3Minutes: number;
  recent3Starts: number;
  avgDefconPer90: number;
  xgiPer90: number;
  xgPer90: number;
  xaPer90: number;
};

export type AutoFillSwapNote = {
  slot: number;
  replacedPlayerName: string;
  replacedStatus: string;
  newPlayerName: string;
};

export type AutoFillLineupResult = {
  formation: RealFormationId;
  /** Map of slot (0..10) -> playerId. */
  slots: Record<number, number>;
  source: "previous_gw" | "last_match";
  previousGwId: number | null;
  swaps: AutoFillSwapNote[];
  doubtfulCount: number;
};

export type AdminLineupEditorData = {
  gameweekId: number;
  team: EditorialClubBadge;
  allTeams: EditorialClubBadge[];
  fixtures: LineupFixtureChip[];
  squad: AdminSquadCandidate[];
  existing: {
    id: string;
    formation: RealFormationId;
    status: EditorialStatus;
    notesAr: string | null;
    notesEn: string | null;
    updatedAt: string;
    slots: Record<number, number>;
  } | null;
  previousLineup: {
    gameweekId: number;
    formation: RealFormationId;
    slots: Record<number, number>;
  } | null;
  suggestedAutoFill: AutoFillLineupResult;
  lastMatchAutoFill: AutoFillLineupResult;
};
