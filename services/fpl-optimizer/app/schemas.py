"""Pydantic v2 API schemas & reason-code contracts for DoctorFPL Optimizer Service."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

ChipCode = Literal["wildcard", "free_hit", "bench_boost", "triple_captain"]
ChipMode = Literal["none", "wildcard", "free_hit", "bench_boost", "triple_captain"]
RotationRisk = Literal["low", "medium", "high"]

TransferReasonCode = Literal[
    "funding_enabler",
    "injury_replacement",
    "blank_gw_cover",
    "double_gw_target",
    "captaincy_upgrade",
    "clean_sheet_odds",
    "goal_threat_odds",
    "fixture_swing",
    "elite_consensus_buy",
    "starter_upgrade",
]

PlanVerdictCode = Literal[
    "roll_for_flexibility",
    "hold_no_hit",
    "use_free_transfers",
    "burn_guard_use_ft",
    "worth_the_hit",
    "emergency_hit",
    "wildcard_rebuild",
    "free_hit_rebuild",
    "bench_boost_plan",
    "triple_captain_plan",
    "balance_budget",
]


class SquadSlotIn(BaseModel):
    player_id: int = Field(..., gt=0)
    selling_price: int = Field(..., ge=30, le=200, description="Exact FPL selling price in tenths (£0.1m)")


class OptimizeXiRequest(BaseModel):
    squad_player_ids: list[int] = Field(..., min_length=15, max_length=15)
    gw: int | None = Field(default=None, ge=1, le=38)
    chip_mode: Literal["none", "bench_boost", "triple_captain"] = "none"

    @field_validator("squad_player_ids")
    @classmethod
    def _unique_ids(cls, v: list[int]) -> list[int]:
        if len(set(v)) != 15:
            raise ValueError("squad_player_ids must contain 15 distinct player IDs")
        return v


class PlayerProjectionOut(BaseModel):
    player_id: int
    web_name: str
    web_name_ar: str | None = None
    team_id: int
    team_short: str
    position_id: int
    now_cost: int
    gw_xp: float
    weighted_5gw_xp: float
    expected_minutes: float
    fixtures_count: int
    rotation_risk: RotationRisk
    is_green_fixture: bool
    congestion_flag: bool
    doctor_note: str | None = None


class RotationAlertOut(BaseModel):
    player_id: int
    web_name: str
    web_name_ar: str | None = None
    team_short: str
    role: Literal["incoming", "kept_starter"]
    rotation_risk: RotationRisk
    expected_minutes: float
    congestion_flag: bool
    doctor_note: str | None = None


class OptimizeXiResponse(BaseModel):
    gw: int
    data_version: str
    formation: str
    solve_ms: float
    starting_xi: list[PlayerProjectionOut]
    bench_order: list[PlayerProjectionOut]
    captain_id: int
    vice_captain_id: int
    projected_xi_xp: float
    projected_total_with_captain_xp: float
    projected_bench_xp: float
    rotation_alerts: list[RotationAlertOut]


class SuggestTransfersRequest(BaseModel):
    squad: list[SquadSlotIn] = Field(..., min_length=15, max_length=15)
    bank: int = Field(..., ge=-200, le=500, description="Remaining bank in tenths (£0.1m)")
    free_transfers: int = Field(..., ge=0, le=5)
    available_chips: list[ChipCode] = Field(default_factory=list)
    gw: int | None = Field(default=None, ge=1, le=38)
    chip_mode: ChipMode = "none"
    locked_player_ids: list[int] = Field(default_factory=list, max_length=15)
    excluded_player_ids: list[int] = Field(default_factory=list, max_length=30)

    @field_validator("squad")
    @classmethod
    def _unique_squad(cls, v: list[SquadSlotIn]) -> list[SquadSlotIn]:
        if len({s.player_id for s in v}) != 15:
            raise ValueError("squad must contain 15 distinct players")
        return v


class CloseAlternativeOut(BaseModel):
    player_id: int
    web_name: str
    web_name_ar: str | None = None
    team_short: str
    position_id: int
    now_cost: int
    gw_xp: float
    weighted_5gw_xp: float
    xp_gap_vs_pick: float
    expected_minutes: float
    top1k_eo: float = 0.0
    is_rising_differential: bool = False


class TransferLegOut(BaseModel):
    out_player: PlayerProjectionOut
    in_player: PlayerProjectionOut
    out_selling_price: int
    in_cost: int
    gw1_xp_delta: float
    weighted_5gw_xp_delta: float
    reason_code: TransferReasonCode
    reason_meta: dict[str, str | int | float | bool | None] = Field(default_factory=dict)
    close_alternatives: list[CloseAlternativeOut] = Field(default_factory=list)


class PresserWatchAlertOut(BaseModel):
    player_id: int
    web_name: str
    web_name_ar: str | None = None
    team_short: str
    chance_of_playing: int | None = None
    news: str | None = None
    expected_minutes: float
    reason_code: Literal["WAIT_FOR_PRESSER"] = "WAIT_FOR_PRESSER"


class CaptainPickOut(BaseModel):
    player_id: int
    web_name: str
    web_name_ar: str | None = None
    team_short: str
    position_id: int
    gw_xp: float
    attacking_ceiling: float
    goal_prob: float
    expected_minutes: float
    top1k_eo: float = 0.0
    selected_by_percent: float = 0.0
    is_true_differential: bool = False
    from_suggested_transfer: bool = False
    reason_code: str = "safe_captain"


class CaptaincyScopeOut(BaseModel):
    safe_captain: CaptainPickOut
    differential_captain: CaptainPickOut | None = None


class ScenarioSummaryOut(BaseModel):
    transfers_count: int
    hits_taken: int
    hit_cost: int
    remaining_bank: int
    next_gw_free_transfers: int
    roll_ft_value: float
    raw_weighted_5gw_xp: float
    net_weighted_5gw_gain: float
    gw1_xi_xp_with_captain: float
    gw1_net_gain: float
    selected: bool


class SuggestTransfersResponse(BaseModel):
    gw: int
    horizon_gws: list[int]
    weights: list[float]
    data_version: str
    chip_mode: ChipMode
    solve_ms: float
    verdict_code: PlanVerdictCode
    transfers: list[TransferLegOut]
    transfers_count: int
    hits_taken: int
    hit_cost: int
    remaining_bank: int
    free_transfers_before: int
    free_transfers_after: int
    gw1_xi_xp_before: float
    gw1_xi_xp_after: float
    gw1_net_gain: float
    weighted_5gw_xp_before: float
    weighted_5gw_xp_after: float
    weighted_5gw_net_gain: float
    starting_xi_ids: list[int]
    bench_order_ids: list[int]
    captain_id: int
    vice_captain_id: int
    formation: str
    rotation_alerts: list[RotationAlertOut]
    presser_watch_alerts: list[PresserWatchAlertOut] = Field(default_factory=list)
    current_squad_captain: CaptaincyScopeOut | None = None
    post_transfer_captain: CaptaincyScopeOut | None = None
    held_green_starters: list[int] = Field(default_factory=list)
    scenarios_evaluated: list[ScenarioSummaryOut] = Field(default_factory=list)


class EvaluateChipsRequest(BaseModel):
    squad: list[SquadSlotIn] = Field(..., min_length=15, max_length=15)
    bank: int = Field(..., ge=-200, le=500)
    free_transfers: int = Field(..., ge=0, le=5)
    available_chips: list[ChipCode] = Field(default_factory=list)
    gw: int | None = Field(default=None, ge=1, le=38)

    @field_validator("squad")
    @classmethod
    def _unique_squad(cls, v: list[SquadSlotIn]) -> list[SquadSlotIn]:
        if len({s.player_id for s in v}) != 15:
            raise ValueError("squad must contain 15 distinct players")
        return v


class ChipEvaluationDetailOut(BaseModel):
    chip: ChipCode
    available: bool
    triggered: bool
    score_value: float
    threshold: float
    reason_code: str
    meta: dict[str, str | int | float | bool | None] = Field(default_factory=dict)


class EvaluateChipsResponse(BaseModel):
    gw: int
    data_version: str
    solve_ms: float
    recommended_chip: Literal["save", "wildcard", "free_hit", "bench_boost", "triple_captain"]
    reason_code: str
    evaluations: list[ChipEvaluationDetailOut]


class ReloadRequest(BaseModel):
    data_version: str | None = None


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    data_version: str | None
    base_gw: int | None
    horizon_gws: list[int]
    players_loaded: int
    local_redis_connected: bool
    max_concurrent_solves: int = 2
    blacklisted_count: int = 0
    whitelisted_count: int = 0
    xmins_overrides_count: int = 0
    xp_boosts_count: int = 0
    cache_entries: int = 0
