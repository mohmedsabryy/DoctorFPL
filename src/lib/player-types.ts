import type { AvailabilityKind, PlayerBadgeKind } from "./player-badges";

/**
 * Serializable player DTOs shared by the read layer and the `/players` hub.
 *
 * Everything here is plain JSON-safe data (no Prisma Decimal, Date, or class)
 * so cached server reads hydrate client lenses, comparison, and replacement
 * tools directly with zero serialization overhead.
 */

export type PlayerTeamRef = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
  shortNameAr: string | null;
};

export type PlayerPositionRef = {
  id: number;
  name: string;
  nameAr: string | null;
  shortName: string;
};

export type NextFixture = {
  fixtureId: number;
  gameweekId: number;
  kickoffTime: string | null;
  opponent: { id: number; code: number; shortName: string };
  isHome: boolean;
  difficulty: number | null;
};

/**
 * Five gameweeks, oldest first. A null slot means no row exists for that GW yet.
 */
export type FormSpark = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

/** Per-fixture probabilistic minutes forecast: `[start%, 60+%, 90%, sub%, expectedMins]`. */
export type FixtureMinutes = [
  startPct: number,
  sixtyPct: number,
  fullPct: number,
  subPct: number,
  expected: number,
];

export type PlayerXptsBreakdown = {
  gameweekId: number | null;
  opponents: string[];
  total: number;
  appearance: number;
  attack: number;
  cleanSheet: number;
  defconOrSaves: number;
  bonusNet: number;
  /** Probability (`0..1`) of an explosive `10+` FPL-point haul in this Gameweek. */
  haulProb?: number;
  /** Exact scoreline/distribution tail probabilities `[P(>=8 pts), P(>=15 pts)]`. */
  tails?: [number, number];
  /** Per-fixture probabilistic minutes breakdown for this Gameweek. */
  minutesForecast?: FixtureMinutes[];
};

export type PlayerBoardItem = {
  id: number;
  code: number;
  firstName?: string;
  secondName?: string;
  webName: string;
  webNameAr: string | null;
  team: PlayerTeamRef;
  position: PlayerPositionRef;
  nowCost: number;
  /** Tenths, from the current gameweek's price movement. */
  costChangeEvent: number;
  totalPoints: number;
  eventPoints?: number;
  form: number | null;
  pointsPerGame?: number | null;
  selectedByPercent: number | null;
  minutes: number;
  starts?: number;
  goalsScored?: number;
  assists?: number;
  cleanSheets?: number;
  goalsConceded?: number;
  saves?: number;
  bonus?: number;
  bps?: number;
  yellowCards?: number;
  redCards?: number;
  expectedGoals?: number | null;
  expectedAssists?: number | null;
  expectedGoalInvolvements?: number | null;
  expectedGoalsConceded?: number | null;
  ictIndex?: number | null;
  xgiPer90?: number;
  xgPer90?: number;
  xaPer90?: number;
  xgcPer90?: number;
  defcon?: number;
  defconPer90?: number;
  savesPer90?: number;
  penaltiesSaved?: number;
  valueSeason?: number;
  epNext?: number | null;
  xPtsBreakdown?: PlayerXptsBreakdown | null;
  transfersInEvent?: number;
  transfersOutEvent?: number;
  netTransfersEvent?: number;
  transfersGameweekId?: number | null;
  penaltiesOrder?: number | null;
  cornersOrder?: number | null;
  freekicksOrder?: number | null;
  news?: string | null;
  newsAr?: string | null;
  status: string;
  chanceOfPlaying: number | null;
  teamFinishedFixtures: number;
  /** Up to five; the table/cards render the first three and modals render five. */
  nextFixtures: NextFixture[];
  /** Average FDR of the first three, or null when no fixture has a value. */
  next3Average: number | null;
  formSpark: FormSpark;
  badgeKinds: PlayerBadgeKind[];
  availability: AvailabilityKind | null;
};

export type PlayerDetail = {
  id: number;
  code: number;
  firstName?: string;
  secondName?: string;
  webName: string;
  webNameAr: string | null;
  team: PlayerTeamRef;
  position: PlayerPositionRef;
  nowCost: number;
  costChangeEvent: number;
  totalPoints: number;
  eventPoints: number;
  minutes: number;
  starts?: number;
  goalsScored: number;
  assists: number;
  cleanSheets: number;
  goalsConceded: number;
  bonus: number;
  bps: number;
  yellowCards: number;
  redCards: number;
  saves: number;
  form: number | null;
  pointsPerGame: number | null;
  selectedByPercent: number | null;
  ictIndex: number | null;
  expectedGoals: number | null;
  expectedAssists: number | null;
  expectedGoalInvolvements: number | null;
  xgiPer90?: number;
  defcon?: number;
  defconPer90?: number;
  valueSeason?: number;
  netTransfersEvent?: number;
  penaltiesOrder?: number | null;
  cornersOrder?: number | null;
  freekicksOrder?: number | null;
  status: string;
  chanceOfPlaying: number | null;
  news: string | null;
  newsAr: string | null;
  badgeKinds: PlayerBadgeKind[];
  availability: AvailabilityKind | null;
};

export type PlayerHistoryItem = {
  gameweekId: number;
  fixtureId: number;
  opponent: { id: number; code: number; shortName: string };
  isHome: boolean;
  homeScore?: number | null;
  awayScore?: number | null;
  minutes: number;
  points: number;
  goals: number;
  assists: number;
  cleanSheets?: number;
  goalsConceded?: number;
  ownGoals?: number;
  penaltiesSaved?: number;
  penaltiesMissed?: number;
  yellowCards?: number;
  redCards?: number;
  saves?: number;
  defcon?: number;
  bonus: number;
  bps: number;
  expectedGoals: number | null;
  expectedAssists: number | null;
  value?: number;
};

export type ViewerPlayersSquad =
  | {
      state: "guest";
      managerId: null;
      teamName: null;
      bankTenths: 0;
      squadIds: number[];
      captainId: null;
    }
  | {
      state: "unlinked";
      managerId: null;
      teamName: null;
      bankTenths: 0;
      squadIds: number[];
      captainId: null;
    }
  | {
      state: "linked";
      managerId: number;
      teamName: string | null;
      bankTenths: number;
      squadIds: number[];
      captainId: number | null;
    };
