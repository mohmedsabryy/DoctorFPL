import type { AvailabilityKind, PlayerBadgeKind } from "./player-badges";

/**
 * Serializable player DTOs shared by the read layer and the page.
 *
 * Everything here is plain data: no Prisma Decimal, no Date, no class. The
 * board is cached and travels from a server component into client components,
 * so a value that cannot be serialized does not belong here.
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
 * Exactly five gameweeks, oldest first. A null slot means the player has no
 * row for that gameweek yet; it is not the same as a zero-point gameweek.
 */
export type FormSpark = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

export type PlayerBoardItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  team: PlayerTeamRef;
  position: PlayerPositionRef;
  nowCost: number;
  /** Tenths, from the current gameweek's price movement. */
  costChangeEvent: number;
  totalPoints: number;
  form: number | null;
  selectedByPercent: number | null;
  minutes: number;
  status: string;
  chanceOfPlaying: number | null;
  teamFinishedFixtures: number;
  /** Up to five; the list renders the first three. */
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
  webName: string;
  webNameAr: string | null;
  team: PlayerTeamRef;
  position: PlayerPositionRef;
  nowCost: number;
  costChangeEvent: number;
  totalPoints: number;
  eventPoints: number;
  minutes: number;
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
  minutes: number;
  points: number;
  goals: number;
  assists: number;
  bonus: number;
  bps: number;
  expectedGoals: number | null;
  expectedAssists: number | null;
};
