/**
 * Pure serializable DTOs for the `/expected-data` page.
 *
 * Every field is plain JSON-safe data built from cached Market Odds
 * (`market_odds_snapshot_v1`) + Dixon-Coles match math + unified `xPts`
 * player projections so visitors trigger `0` external API calls.
 */

export type ExpectedDataTab = "teams" | "matches" | "players";

export type ExpectedTeamMetric = "cleanSheet" | "expectedGoals" | "score2Plus";

export type ExpectedPlayerSort =
  | "goalProb"
  | "returnProb"
  | "assistProb"
  | "xPts"
  | "ownership"
  | "price";

export type ExpectedProbTier = "elite" | "strong" | "mid" | "low";

export type ExpectedTeamRef = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
  shortNameAr: string | null;
};

export type ExpectedOpponentChip = {
  fixtureId: number;
  opponent: ExpectedTeamRef;
  isHome: boolean;
  difficulty: number | null;
  kickoffTime: string | null;
};

export type ExpectedGameweekOption = {
  id: number;
  name: string;
  deadlineTime: string;
  isCurrent: boolean;
  isNext: boolean;
  fixtureCount: number;
  /** Number of scheduled fixtures in this GW that have not finished yet (`0` once all GW matches end). */
  unfinishedFixtureCount: number;
  /** Total official FPL fixtures scheduled in this GW (e.g. `10` in a normal GW). */
  totalScheduledFixtures: number;
  hasPlayerProps: boolean;
  playerPropsCount: number;
};

export type ExpectedClubRow = {
  team: ExpectedTeamRef;
  gameweekId: number;
  fixtures: ExpectedOpponentChip[];
  isDouble: boolean;
  /** Probability (`0..1`) of keeping `>= 1` clean sheet in this Gameweek. */
  cleanSheetProb: number;
  /** Total market-implied expected goals (`λ`) across this Gameweek's fixtures. */
  expectedGoals: number;
  /** Total market-implied expected goals conceded (`λ_against`). */
  expectedGoalsAgainst: number;
  /** Probability (`0..1`) of scoring `2+` goals in at least one GW fixture. */
  score2PlusProb: number;
  /** Probability (`0..1`) of conceding `2+` goals in at least one GW fixture. */
  concede2PlusProb: number;
  /** Win probability (`0..1`) in single GW, or `>= 1` win probability in DGW. */
  winProb: number;
  hasPinnacle: boolean;
  bookmakersCount: number;
};

export type ExpectedMatchScorerPreview = {
  playerId: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  positionShort: string;
  anytimeGoalProb: number;
  nowCost: number;
  selectedByPercent: number;
};

export type ExpectedMatchCard = {
  fixtureId: number;
  gameweekId: number;
  kickoffTime: string | null;
  homeTeam: ExpectedTeamRef;
  awayTeam: ExpectedTeamRef;
  /** Exact probabilities (`0..1`) summing to `1`. */
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  /** Integer percentages (`0..100`) guaranteed to sum to `100`. */
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  over25Prob: number;
  bttsProb: number;
  bttsSource: "market" | "model";
  homeScore2PlusProb: number;
  awayScore2PlusProb: number;
  mostLikelyScore: {
    home: number;
    away: number;
    prob: number;
  };
  bookmakersCount: number;
  hasPinnacle: boolean;
  topHomeScorers: ExpectedMatchScorerPreview[];
  topAwayScorers: ExpectedMatchScorerPreview[];
};

export type ExpectedPlayerRow = {
  playerId: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  team: ExpectedTeamRef;
  positionId: number;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  status: string;
  chanceOfPlaying: number | null;
  penaltiesOrder: number | null;
  gameweekId: number;
  fixtures: ExpectedOpponentChip[];
  isDouble: boolean;
  /** Market vig-removed anytime goalscorer probability (`0..1`, DGW-aggregated). */
  anytimeGoalProb: number;
  /** Anytime assist probability (`0..1`, market-priced when available, else model-derived). */
  anytimeAssistProb: number | null;
  assistSource: "market" | "model";
  /** Combined `P(Goal OR Assist)` (`1 - (1 - pG)(1 - pA)`). */
  goalOrAssistProb: number;
  /** Market-implied expected goals (`-ln(1 - pGoal)`). */
  impliedXg: number;
  /** Unified DoctorFPL projected points for the active Gameweek (matches `/players` & `/planner`). */
  xPts: number | null;
  /** Expected minutes from `xMins 2.0` for the active GW (`null` for future GWs). */
  expectedMins: number | null;
  /** Total Premier League minutes played so far this season. */
  seasonMinutes: number;
  bookmakersCount: number;
  isDifferential: boolean;
  isAvailableForDifferential: boolean;
  /** True when the player is fit AND projected to play meaningful minutes (filters out 0-min reserves). */
  isLikelyStarter: boolean;
};

export type ExpectedDataRawFixture = {
  fixtureId: number;
  gameweekId: number;
  kickoffTime: string | null;
  homeTeamId: number;
  awayTeamId: number;
  homeDifficulty: number | null;
  awayDifficulty: number | null;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  over25Prob: number | null;
  bttsProb: number | null;
  homeExpectedGoals: number;
  awayExpectedGoals: number;
  homeCleanSheetProb: number;
  awayCleanSheetProb: number;
  bookmakersCount: number;
  hasPinnacle: boolean;
  playerProps: Record<
    number,
    {
      anytimeGoalProb: number;
      anytimeAssistProb: number | null;
      impliedXgGivenStart: number;
      impliedXaGivenStart: number | null;
      bookmakersCount: number;
    }
  >;
};

export type ExpectedRecapPlayerHighlight = {
  playerId: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  team: ExpectedTeamRef;
  /** Primary numeric value (points, xG, xA, delta, transfers-in count, or captain count). */
  value: number | null;
  /** Optional secondary percentage (e.g. overall captaincy % `0..100`). */
  pct?: number | null;
};

export type ExpectedRecapClubHighlight = {
  team: ExpectedTeamRef;
  value: number;
};

export type ExpectedRecapClubRow = {
  team: ExpectedTeamRef;
  fixtures: Array<{
    fixtureId: number;
    opponent: ExpectedTeamRef;
    isHome: boolean;
    difficulty: number | null;
    goalsFor: number;
    goalsAgainst: number;
  }>;
  xg: number;
  xgc: number;
  goalsFor: number;
  goalsAgainst: number;
};

export type ExpectedGwRecap = {
  gameweekId: number;
  averageScore: number | null;
  highestScore: number | null;
  mostCaptained: ExpectedRecapPlayerHighlight | null;
  mostBought: ExpectedRecapPlayerHighlight | null;
  mostPoints: ExpectedRecapPlayerHighlight | null;
  mostXg: ExpectedRecapPlayerHighlight | null;
  mostXa: ExpectedRecapPlayerHighlight | null;
  xgOverperformer: ExpectedRecapPlayerHighlight | null;
  xgUnderperformer: ExpectedRecapPlayerHighlight | null;
  bestAttack: ExpectedRecapClubHighlight | null;
  bestDefence: ExpectedRecapClubHighlight | null;
  clubs: ExpectedRecapClubRow[];
};

export type ExpectedDataDataset = {
  defaultGameweekId: number;
  playerPropsGameweekId: number | null;
  matchUpdatedAt: string | null;
  propsUpdatedAt: string | null;
  totalBookmakersMax: number;
  hasPinnacleCoverage: boolean;
  gameweeks: ExpectedGameweekOption[];
  clubsByGw: Record<number, ExpectedClubRow[]>;
  matchesByGw: Record<number, ExpectedMatchCard[]>;
  playersByGw: Record<number, ExpectedPlayerRow[]>;
  differentialsByGw: Record<number, ExpectedPlayerRow[]>;
  latestRecap: ExpectedGwRecap | null;
};
