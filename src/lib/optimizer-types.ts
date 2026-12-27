/**
 * Shared TypeScript contracts mirroring the Python FastAPI + HiGHS MILP Microservice
 * (`services/fpl-optimizer/app/schemas.py`).
 *
 * Single Source of Truth across:
 * - Next.js server optimizer client (`src/server/services/optimizer-client.ts`)
 * - API routes (`/api/planner/optimize-xi`, `/api/planner/suggest-transfers`)
 * - Planner UI (`planner-hub.tsx`, `doctor-suggest-panel.tsx`)
 */

export type OptimizerChipCode =
  | "wildcard"
  | "free_hit"
  | "bench_boost"
  | "triple_captain";

export type OptimizerChipMode = "none" | OptimizerChipCode;

export type OptimizerRotationRisk = "low" | "medium" | "high";

export type OptimizerTransferReasonCode =
  | "funding_enabler"
  | "injury_replacement"
  | "blank_gw_cover"
  | "double_gw_target"
  | "captaincy_upgrade"
  | "clean_sheet_odds"
  | "goal_threat_odds"
  | "fixture_swing"
  | "elite_consensus_buy"
  | "starter_upgrade";

export type OptimizerPlanVerdictCode =
  | "roll_for_flexibility"
  | "hold_no_hit"
  | "use_free_transfers"
  | "burn_guard_use_ft"
  | "worth_the_hit"
  | "emergency_hit"
  | "wildcard_rebuild"
  | "free_hit_rebuild"
  | "bench_boost_plan"
  | "triple_captain_plan"
  | "balance_budget";

export type OptimizerSquadSlotIn = {
  player_id: number;
  /** Exact FPL selling price in tenths (£0.1m). */
  selling_price: number;
};

export type OptimizerPlayerOut = {
  player_id: number;
  web_name: string;
  web_name_ar: string | null;
  team_id: number;
  team_short: string;
  position_id: 1 | 2 | 3 | 4;
  now_cost: number;
  gw_xp: number;
  weighted_5gw_xp: number;
  expected_minutes: number;
  rotation_risk: OptimizerRotationRisk;
  fixtures_count: number;
  is_green_fixture: boolean;
  is_red_fixture: boolean;
  congestion_flag: boolean;
  doctor_note: string | null;
};

export type OptimizerRotationAlertOut = {
  player_id: number;
  web_name: string;
  web_name_ar: string | null;
  team_short: string;
  role: "kept_starter" | "incoming";
  rotation_risk: OptimizerRotationRisk;
  expected_minutes: number;
  congestion_flag: boolean;
  doctor_note: string | null;
};

export type OptimizeXiApiResponse = {
  gw: number;
  data_version: string;
  solve_ms: number;
  formation: string;
  starting_xi: OptimizerPlayerOut[];
  bench_order: OptimizerPlayerOut[];
  captain_id: number;
  vice_captain_id: number;
  projected_xi_xp: number;
  projected_total_with_captain_xp: number;
  projected_bench_xp: number;
  playing_starters_count: number;
  rotation_alerts: OptimizerRotationAlertOut[];
  /** Added by Next.js server wrapper */
  cached?: boolean;
  source?: "python_highs" | "fallback";
};

export type OptimizerCloseAlternativeOut = {
  player_id: number;
  web_name: string;
  web_name_ar: string | null;
  team_short: string;
  position_id: 1 | 2 | 3 | 4;
  now_cost: number;
  gw_xp: number;
  weighted_5gw_xp: number;
  xp_gap_vs_pick: number;
  expected_minutes: number;
  top1k_eo: number;
  is_rising_differential: boolean;
};

export type OptimizerTransferLegOut = {
  out_player: OptimizerPlayerOut;
  in_player: OptimizerPlayerOut;
  out_selling_price: number;
  in_cost: number;
  gw1_xp_delta: number;
  weighted_5gw_xp_delta: number;
  reason_code: OptimizerTransferReasonCode;
  reason_meta: Record<string, string | number | boolean | null>;
  close_alternatives?: OptimizerCloseAlternativeOut[];
};

export type OptimizerPresserWatchAlertOut = {
  player_id: number;
  web_name: string;
  web_name_ar: string | null;
  team_short: string;
  chance_of_playing: number | null;
  news: string | null;
  expected_minutes: number;
  reason_code: "WAIT_FOR_PRESSER";
};

export type OptimizerCaptainPickOut = {
  player_id: number;
  web_name: string;
  web_name_ar: string | null;
  team_short: string;
  position_id: 1 | 2 | 3 | 4;
  gw_xp: number;
  attacking_ceiling: number;
  goal_prob: number;
  expected_minutes: number;
  top1k_eo: number;
  selected_by_percent: number;
  is_true_differential: boolean;
  from_suggested_transfer: boolean;
  reason_code: string;
};

export type OptimizerCaptaincyScopeOut = {
  safe_captain: OptimizerCaptainPickOut;
  differential_captain: OptimizerCaptainPickOut | null;
};

export type OptimizerScenarioSummaryOut = {
  transfers_count: number;
  hits_taken: number;
  hit_cost: number;
  remaining_bank: number;
  next_gw_free_transfers: number;
  roll_ft_value: number;
  raw_weighted_5gw_xp: number;
  net_weighted_5gw_gain: number;
  gw1_xi_xp_with_captain: number;
  gw1_net_gain: number;
  selected: boolean;
};

export type SuggestTransfersApiResponse = {
  gw: number;
  horizon_gws: number[];
  weights: number[];
  data_version: string;
  chip_mode: OptimizerChipMode;
  solve_ms: number;
  verdict_code: OptimizerPlanVerdictCode;
  transfers: OptimizerTransferLegOut[];
  transfers_count: number;
  hits_taken: number;
  hit_cost: number;
  remaining_bank: number;
  free_transfers_before: number;
  free_transfers_after: number;
  gw1_xi_xp_before: number;
  gw1_xi_xp_after: number;
  gw1_net_gain: number;
  weighted_5gw_xp_before: number;
  weighted_5gw_xp_after: number;
  weighted_5gw_net_gain: number;
  starting_xi_ids: number[];
  bench_order_ids: number[];
  captain_id: number;
  vice_captain_id: number;
  formation: string;
  rotation_alerts: OptimizerRotationAlertOut[];
  presser_watch_alerts?: OptimizerPresserWatchAlertOut[];
  current_squad_captain?: OptimizerCaptaincyScopeOut | null;
  post_transfer_captain?: OptimizerCaptaincyScopeOut | null;
  held_green_starters: number[];
  scenarios_evaluated: OptimizerScenarioSummaryOut[];
};

export type ChipEvaluationDetailOut = {
  chip: OptimizerChipCode;
  available: boolean;
  triggered: boolean;
  score_value: number;
  threshold: number;
  reason_code: string;
  meta: Record<string, string | number | boolean | null>;
};

export type EvaluateChipsApiResponse = {
  gw: number;
  data_version: string;
  solve_ms: number;
  recommended_chip: "save" | OptimizerChipCode;
  reason_code: string;
  evaluations: ChipEvaluationDetailOut[];
};

export type DoctorSuggestBundleResponse = {
  ok: true;
  cached: boolean;
  source: "python_highs";
  data_version: string;
  suggest: SuggestTransfersApiResponse;
  chips: EvaluateChipsApiResponse;
};

export type OptimizerHealthResponse = {
  status: "ok" | "degraded" | string;
  data_version: string | null;
  base_gw: number | null;
  horizon_gws: number[];
  players_loaded: number;
  local_redis_connected: boolean;
};
