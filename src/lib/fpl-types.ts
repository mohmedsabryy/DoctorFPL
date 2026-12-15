/**
 * Consumed-field types for the unofficial FPL API payloads.
 *
 * Only the fields DoctorFPL reads are typed; complete payloads are preserved
 * separately (Redis cache + RawFplSnapshot), so nothing is lost by keeping
 * this surface small. FPL returns decimal stats as strings ("7.5", "0.00") —
 * they stay strings here and are converted at the mirror boundary
 * (src/server/sync/mappers.ts) so the conversion rule lives in one place.
 */

export type FplPriceProjection = {
  offset: number;
  projected_percent: string | number;
  likelihood: number;
};

export type FplBootstrap = {
  elements: FplElement[];
  teams: FplTeam[];
  element_types: FplElementType[];
  events: FplEvent[];
  total_players?: number;
  game_config?: {
    settings?: {
      price_change_deadlines?: string[];
    };
  };
};

export type FplElement = {
  id: number;
  code: number;
  first_name: string;
  second_name: string;
  web_name: string;
  team: number;
  element_type: number;
  now_cost: number;
  cost_change_start: number;
  cost_change_event: number;
  status: string;
  chance_of_playing_next_round: number | null;
  news: string;
  news_added?: string | null;
  total_points: number;
  event_points: number;
  minutes: number;
  goals_scored: number;
  assists: number;
  clean_sheets: number;
  goals_conceded: number;
  bonus: number;
  bps: number;
  yellow_cards: number;
  red_cards: number;
  saves: number;
  own_goals?: number;
  penalties_saved?: number;
  penalties_missed?: number;
  defensive_contribution?: number;
  in_dreamteam?: boolean;
  dreamteam_count?: number;
  form: string;
  points_per_game: string;
  selected_by_percent: string;
  ict_index: string;
  expected_goals: string;
  expected_assists: string;
  expected_goal_involvements: string;
  transfers_in?: number;
  transfers_out?: number;
  transfers_in_event?: number;
  transfers_out_event?: number;
  price_change_percent?: string | number | null;
  price_change_hourly_rate?: number | null;
  price_change_projections?: FplPriceProjection[] | null;
  price_change_locked_until?: string | null;
  price_change_calibrating?: boolean | null;
};

export type FplTeam = {
  id: number;
  code: number;
  name: string;
  short_name: string;
  strength: number;
  strength_attack_home: number;
  strength_attack_away: number;
  strength_defence_home: number;
  strength_defence_away: number;
};

export type FplElementType = {
  id: number;
  singular_name: string;
  singular_name_short: string;
};

export type FplEventChipPlay = {
  chip_name: string;
  num_played: number;
};

export type FplEvent = {
  id: number;
  name: string;
  deadline_time: string;
  finished: boolean;
  data_checked: boolean;
  is_current: boolean;
  is_next: boolean;
  average_entry_score: number;
  highest_score: number | null;
  highest_scoring_entry?: number | null;
  ranked_count?: number | null;
  chip_plays?: FplEventChipPlay[] | null;
  most_captained?: number | null;
  most_transferred_in?: number | null;
  top_element?: number | null;
  top_element_info?: {
    id: number;
    points: number;
  } | null;
  transfers_made?: number | null;
};

export type FplFixtures = FplFixture[];

export type FplFixture = {
  id: number;
  event: number | null;
  team_h: number;
  team_a: number;
  kickoff_time: string | null;
  team_h_difficulty: number;
  team_a_difficulty: number;
  team_h_score: number | null;
  team_a_score: number | null;
  finished: boolean;
  /** True from the final whistle; `finished` flips much later (see below). */
  finished_provisional?: boolean;
  started: boolean | null;
  minutes?: number;
  stats: unknown[];
};

/**
 * FPL sets `finished_provisional` at the final whistle but flips `finished`
 * only after full data processing (bonus, confirms) — observed still false
 * 28h after a match ended (2026-10-11). "Played" for the UI means the
 * provisional flag; every boundary that carries fixture state derives it here.
 */
export function fixtureIsFinished(
  fixture: Pick<FplFixture, "finished" | "finished_provisional">
): boolean {
  return Boolean(fixture.finished || fixture.finished_provisional);
}

export type FplEventLive = {
  elements: FplLiveElement[];
};

export type FplLiveElement = {
  id: number;
  stats: FplLiveStats;
  explain?: unknown[];
  /** Per-fixture projected stats when a team plays multiple matches in one GW. */
  fixtureMap?: Record<string, Partial<FplLiveStats>>;
};

/** The live-stats fields the live pages and DEFCON work will read. */
export type FplLiveStats = {
  minutes: number;
  total_points: number;
  bps: number;
  bonus: number;
  goals_scored: number;
  assists: number;
  own_goals?: number;
  penalties_saved?: number;
  penalties_missed?: number;
  clean_sheets: number;
  goals_conceded: number;
  yellow_cards: number;
  red_cards: number;
  saves: number;
  defensive_contribution?: number;
  expected_goals?: string;
  expected_assists?: string;
};

/**
 * element-summary is consumed by the Phase 2 player page; for Phase 1 the
 * payload is typed only as far as the arrays that must exist.
 */
export type FplElementSummary = {
  fixtures: unknown[];
  history: unknown[];
  history_past: unknown[];
};

export type FplDreamTeamPlayer = {
  element: number;
  points: number;
  position: number;
};

export type FplDreamTeamPayload = {
  top_player: {
    id: number;
    points: number;
  } | null;
  team: FplDreamTeamPlayer[];
};
