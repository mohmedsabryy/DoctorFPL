import type { NextFixture } from "./player-types";

/**
 * Serializable DTOs for `/injuries` (`الإصابات والإيقافات`).
 *
 * Strictly JSON-safe (no Date, Decimal, or class instances) so L1 memory cache,
 * Upstash Redis SWR, and Next.js RSC flight payloads serialize cleanly.
 */

export type DisciplinaryPhase =
  | "phase_5"
  | "phase_10"
  | "phase_15"
  | "phase_20";

export type CardRiskTier =
  | "suspended"
  | "one_away"
  | "two_away"
  | "past_threshold"
  | "watch"
  | "clear";

export type InjuryStatusCategory =
  | "injured"
  | "doubtful"
  | "suspended"
  | "unavailable"
  | "available";

export type NewsReturnKind =
  | "suspended_until"
  | "expected_back"
  | "indefinite"
  | "none";

export type InjuryPlayerItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  firstName: string;
  secondName: string;
  teamId: number;
  teamCode: number;
  teamShort: string;
  teamName: string;
  teamNameAr: string | null;
  positionId: number;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  totalPoints: number;
  minutes: number;
  starts: number;
  form: number;
  gwXpts: number;
  next3AvgFdr: number;
  next3Fixtures: NextFixture[];

  // Availability & official news
  status: string;
  category: InjuryStatusCategory;
  chanceOfPlaying: number | null;
  news: string | null;
  newsAr: string | null;
  newsAddedIso: string | null;
  isRecentNews: boolean;
  returnKind: NewsReturnKind;
  returnUtcMs: number | null;
  expectedReturnGw: number | null;
  missedMatchesEstimate: number | null;
  isDepartedOrLoaned: boolean;

  // Premier League disciplinary rules (per-club matchday thresholds)
  yellowCards: number;
  redCards: number;
  yellowsPer90: number;
  teamFinishedFixtures: number;
  activeThreshold: 5 | 10 | 15 | 20;
  activeCutoffMatch: 19 | 32 | 38;
  matchesUntilReset: number;
  cardsRemainingToBan: number;
  nextBanLength: 1 | 2 | 3;
  riskTier: CardRiskTier;
  alreadyServed5YellowBan: boolean;
};

export type InjuryTeamSummary = {
  id: number;
  code: number;
  shortName: string;
  name: string;
  nameAr: string | null;
  finishedFixtures: number;
  matchesUntil5Reset: number;
  matchesUntil10Reset: number;
  nextFixture: NextFixture | null;
  injuredCount: number;
  doubtfulCount: number;
  suspendedCount: number;
  unavailableCount: number;
  oneAwayCount: number;
  twoAwayCount: number;
  totalYellows: number;
  totalReds: number;
};

export type InjuriesBoardCounts = {
  injured: number;
  doubtful: number;
  suspended: number;
  unavailable: number;
  flaggedCore: number;
  oneAway: number;
  twoAway: number;
  pastThreshold: number;
  withCards: number;
  withReds: number;
  recentNews: number;
};

export type InjuriesBoardData = {
  activeGw: number;
  nextGw: number;
  nextDeadlineIso: string | null;
  fetchedAtIso: string;
  source: "live_fpl" | "db_fallback";
  leaguePhase: DisciplinaryPhase;
  leagueThreshold: 5 | 10 | 15;
  leagueCutoffMatch: 19 | 32 | 38;
  leagueMatchesUntilCutoff: number;
  teams: InjuryTeamSummary[];
  players: InjuryPlayerItem[];
  counts: InjuriesBoardCounts;
};

export type ManagerSquadInjuryLink = {
  managerId: number;
  teamName: string | null;
  gw: number;
  bankTenths: number;
  playerIds: number[];
  sellPriceById: Record<string, number>;
};
