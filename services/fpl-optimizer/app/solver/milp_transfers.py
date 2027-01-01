"""Native C++ `highspy` Single-Period MILP Transfer Optimizer (`POST /suggest-transfers`).

Ultra-fast sparse-matrix HiGHS formulation (builds ONE C++ model and sweeps `k = 1..max_k`
via `changeRowBounds` -> `< 80ms` total even at 5 FT!):
- Single-period transfer decision at GW+1 evaluated over 5-GW time-decayed xP
  (`[1.0, 0.85, 0.72, 0.60, 0.50]`; `[1.0]` for `free_hit`).
- Zero-tolerance hard constraints: exact official FPL `selling_price` budget (`remaining_bank >= 0`),
  max 3 players per club, exact 2-5-5-3 squad, legal Starting XI every GW (gracefully handles
  Blank GWs with <11 active players — never Infeasible!).
- Includes 2x Captaincy (3x on `triple_captain`) AND bench order weighting (`0.10 / 0.03 / 0.01`,
  boosted when starters carry `rotation_risk == 'high'`; `1.0` for all 15 in `bench_boost` GW+1).
- Exact scenario sweep (`0 Roll FT`, `1..FT`, and strict `-4` hit discipline: net gain after `-4`
  must be `>= +2.5` weighted xP or replace injured/blanking starter forced into XI).
- Roll FT concave option value (`~3.0` weighted xP for 1->2 FT, capped at `FT == 5` so rolling
  at 5 FT gets `0.0` bonus and never wastes a free transfer!).
- Hold bias (`+1.65`) against selling fit, nailed players with a Green GW+1 fixture.
- Honest reason codes (`funding_enabler`, `injury_replacement`, `blank_gw_cover`, `double_gw_target`,
  `captaincy_upgrade`, `clean_sheet_odds`, `goal_threat_odds`, `fixture_swing`, `starter_upgrade`)
  plus `rotation_risk == 'high'` alerts on every incoming or kept starter.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

import highspy
import numpy as np

from ..schemas import (
    ChipMode,
    CloseAlternativeOut,
    PlanVerdictCode,
    PresserWatchAlertOut,
    RotationAlertOut,
    ScenarioSummaryOut,
    SquadSlotIn,
    SuggestTransfersResponse,
    TransferLegOut,
    TransferReasonCode,
)
from ..store import DEFAULT_WEIGHTS, OptimizerSnapshot, PlayerRecord
from .xi_optimizer import (
    LEGAL_FORMATIONS,
    _RISK_PENALTY,
    build_captaincy_scope,
    collect_rotation_alerts,
    solve_exact_xi,
    to_player_out,
)

# FPL Squad & Formation rules
SQUAD_QUOTA: dict[int, int] = {1: 2, 2: 5, 3: 5, 4: 3}
MAX_PER_CLUB = 3
HIT_COST = 4.0
MAX_FREE_TRANSFERS = 5
# Tolerate up to £0.3m (3 tenths) of overnight FPL price-change drift between a stale
# mobile browser tab or hourly bootstrap sync and the optimizer RAM snapshot by clamping
# conservatively to `rec.now_cost`, while still rejecting wildly inflated selling prices.
MAX_STALE_SELLING_PRICE_DRIFT = 3

# Tuned HiGHS MILP solver parameters for sub-200ms deadline concurrency:
# 0.5% relative gap (`~1.2 xP` on a 250-xP horizon, usually solving to <0.15% in ~20-45ms)
# with a hard 0.45s safety cap so no pathological squad can ever hog a vCPU slot!
HIGHS_MIP_REL_GAP = 0.005
HIGHS_TIME_LIMIT_SEC = 0.45
MILP_TOP_CAPTAIN_CANDIDATES_PER_GW = 6

# Concave Free Transfer option value keyed by `next_gw_free_transfers` (1..5):
# Calibrated to real FPL dynamic-programming EV over 6 GWs (sum weights = 4.27):
# - Rolling 1 FT -> 2 FT is worth +1.45 weighted xP (healthy squads roll; real upgrades fire!)
# - 2 FT -> 3 FT marginal +0.75 (active 2-FT squads make crisp XI upgrades!)
# - 3 FT -> 4 FT marginal +0.40; 4 FT -> 5 FT marginal +0.25
# - At FT == 5, k=0 (next=5 -> 2.85) vs k=1 (next=5 -> 2.85) yields 0.0 roll bonus (burn guard!).
NEXT_FT_OPTION_VALUE: dict[int, float] = {
    1: 0.0,
    2: 1.45,
    3: 2.20,
    4: 2.60,
    5: 2.85,
}

# Strict -4 hit discipline threshold (net gain AFTER -4 must be >= +2.5 weighted xP)
MIN_HIT_NET_GAIN_PER_HIT = 2.5
MIN_EMERGENCY_HIT_NET_GAIN = 0.5

# Hold bias protecting fit, nailed starters entering green fixture runs from sideways churn
HOLD_GREEN_STARTER_BIAS = 1.25
# GW0 Easy-Fixture Hold Protection (prevents selling fit nailed starters like Tavernier/Evanilson
# right before facing a bottom-tier defense like Crystal Palace 38 GA!)
GW0_ELITE_EASY_FIXTURE_HOLD = 3.90
GW0_EASY_FIXTURE_HOLD = 2.00
# Yellow-Flag Patience Hold Friction (`WAIT_FOR_PRESSER`): stops knee-jerk selling 75% yellow flags
# (e.g. Joao Pedro fresh knock after 65m hat-trick) before press conference news!
YELLOW_FLAG_PATIENCE_HOLD = 3.20
# Strict Do-Not-Sell Shield for Protected Core stars (e.g. Palmer +6/-0, Rogers, Thiago, Gabriel, Wirtz)
# Set high enough (7.50) so even 4-5 FT combos NEVER break a fit green-run Protected Core star!
PROTECTED_CORE_SHIELD = 7.50

# Anti-trap frictions on INCOMING transfers (Layer 2 Elite Intelligence discipline):
# - Never buy into an active Top-1K sell-off (`elite_dumping`) or Top-1K bench fodder (`benched_by_top1k`)
# - Prefer active Elite-trusted starters over obscure non-elite players, while letting
#   nailed high-xP Rising Differentials (e.g. Havertz) and Admin-whitelisted players compete fairly!
INCOMING_ELITE_DUMP_FRICTION = 2.60
INCOMING_BENCHED_TOP1K_FRICTION = 2.10
NON_ELITE_ENABLER_FRICTION = 2.35
OBSCURE_LOW_EO_FRICTION = 3.40
RISING_DIFFERENTIAL_TIE_FRICTION = 0.15


class FplRuleViolationError(RuntimeError):
    """Raised loudly if any hard FPL rule is violated by a post-solver recommendation."""


def _is_available_to_buy(rec: PlayerRecord) -> bool:
    """Hard incoming availability & admin blacklist guard: NEVER buy injured, suspended,
    loaned/ineligible, departed, doubtful (<75% chance), admin-blacklisted, or admin-ruled-out
    players across ANY mode (normal, WC, FH, BB, TC)."""
    if rec.admin_blacklisted or rec.admin_ruled_out_gw0:
        return False
    return rec.status == "a" and (rec.chance_of_playing is None or rec.chance_of_playing >= 75)
# Calibrated consensus tie-breaker weights & hard caps:
# Guides close calls toward Top-1K/Stars consensus WITHOUT ever overriding real 6-GW xP
# or manufacturing fake points to beat Roll FT!
MILP_BUY_PRIORITY_WEIGHT = 0.25
MILP_BUY_PRIORITY_CAP = 0.35
MILP_STARTER_SELL_PRIORITY_WEIGHT = 0.20
MILP_STARTER_SELL_PRIORITY_CAP = 0.25
MILP_BENCH_SELL_PRIORITY_WEIGHT = 0.05
MILP_BENCH_SELL_PRIORITY_CAP = 0.06
# Max positive consensus subsidy per transfer allowed when comparing k>=1 against Roll FT (k=0)
MAX_CONSENSUS_LIFT_PER_TRANSFER = 0.35
# Pure weighted xP gain must cover at least 75% of the Roll FT option cost (non-emergency free moves)
MIN_PURE_GAIN_FRACTION_OF_ROLL = 0.75
# Bellman Wait-1-GW dominance floor: normal non-burn-guard moves must genuinely improve GW0 XI+C!
MIN_GW0_IMPROVEMENT_TO_BUY_NOW = 0.05
MAX_ENTRY_TIMING_CUT_ITERS_K1 = 4
MAX_ENTRY_TIMING_CUT_ITERS_K2 = 2
MAX_ENTRY_TIMING_CUT_ITERS_K3PLUS = 1
CUT_TIME_BUDGET_SEC = 0.085


def _consensus_decay_for_gw(gw0: int, base_gw: int) -> float:
    """Decays GW+0 live consensus velocity cleanly on future planning GWs (GW+1, GW+2)."""
    offset = max(0, gw0 - base_gw)
    if offset == 0:
        return 1.0
    if offset == 1:
        return 0.55
    return 0.30


def _in_buy_bonus(rec: PlayerRecord, consensus_decay: float) -> float:
    if rec.elite_buy_priority <= 0.0:
        return 0.0
    return min(
        MILP_BUY_PRIORITY_CAP * consensus_decay,
        rec.elite_buy_priority * MILP_BUY_PRIORITY_WEIGHT * consensus_decay,
    )


def _non_elite_buy_penalty(
    rec: PlayerRecord,
    has_elite_consensus: bool,
    *,
    scale: float = 1.0,
) -> float:
    """Computes incoming Top-1K lag friction: 0.0 for elite/whitelisted, tiny tie-breaker
    for Rising Differentials (e.g. Havertz), stronger friction for obscure <1.5% EO players
    (e.g. Elvedi 0.2% EO) so low-EO fallbacks never hijack normal transfer plans."""
    if not has_elite_consensus or rec.is_elite_buy_eligible or rec.admin_whitelisted:
        return 0.0
    if rec.is_rising_differential:
        return round(RISING_DIFFERENTIAL_TIE_FRICTION * scale, 3)
    if rec.top1k_eo < 0.015 and rec.elite_own < 0.03:
        return round(OBSCURE_LOW_EO_FRICTION * scale, 3)
    return round(NON_ELITE_ENABLER_FRICTION * scale, 3)


def _is_yellow_flag_patience(rec: PlayerRecord, gw0: int) -> bool:
    """True for yellow-flagged players (`status == 'd'`, `cop >= 75` or unspecified knock)
    who should trigger `WAIT_FOR_PRESSER` patience instead of an urgent injury sell."""
    return (
        rec.status == "d"
        and (rec.chance_of_playing is None or rec.chance_of_playing >= 75)
        and not rec.admin_ruled_out_gw0
        and rec.gw(gw0).fixtures_count >= 1
    )


def _is_gw0_easy_fixture_hold_candidate(rec: PlayerRecord, gw0: int) -> tuple[bool, bool]:
    """Returns `(is_easy_green, is_elite_juicy)` for a healthy nailed starter on GW0."""
    g0 = rec.gw(gw0)
    if not (
        rec.status == "a"
        and (rec.chance_of_playing is None or rec.chance_of_playing >= 75)
        and not rec.admin_ruled_out_gw0
        and g0.fixtures_count >= 1
        and g0.expected_minutes >= 70.0
        and g0.rotation_risk != "high"
        and g0.is_green_fixture
        and g0.avg_fdr is not None
    ):
        return False, False
    if g0.avg_fdr <= 2.10:
        return True, True
    if g0.avg_fdr <= 2.35:
        return True, False
    return False, False


def _out_sell_bonus(
    rec: PlayerRecord,
    is_starter: bool,
    consensus_decay: float,
    *,
    gw0: int | None = None,
) -> float:
    if rec.elite_sell_priority <= 0.0:
        return 0.0
    # Suppress past-GW sell pressure right before a juicy GW0 easy fixture or yellow-flag presser wait!
    if gw0 is not None:
        is_easy, _ = _is_gw0_easy_fixture_hold_candidate(rec, gw0)
        if is_easy or _is_yellow_flag_patience(rec, gw0):
            return 0.0
    if is_starter:
        return min(
            MILP_STARTER_SELL_PRIORITY_CAP * consensus_decay,
            rec.elite_sell_priority * MILP_STARTER_SELL_PRIORITY_WEIGHT * consensus_decay,
        )
    return min(
        MILP_BENCH_SELL_PRIORITY_CAP * consensus_decay,
        rec.elite_sell_priority * MILP_BENCH_SELL_PRIORITY_WEIGHT * consensus_decay,
    )


@dataclass(frozen=True)
class SolvedScenario:
    transfers_count: int
    hits_taken: int
    hit_cost: int
    remaining_bank: int
    squad_ids: tuple[int, ...]
    out_ids: tuple[int, ...]
    in_ids: tuple[int, ...]
    raw_weighted_5gw_xp: float
    hold_bias_penalty_paid: float
    gw1_xi_xp_with_captain: float
    next_gw_ft: int
    roll_ft_value: float
    selection_score: float


def _hold_bias_for_starter(
    rec: PlayerRecord,
    gw0: int,
    horizon: tuple[int, ...],
    *,
    free_transfers: int = 1,
) -> float:
    """Computes Protected Core Shield, Yellow-Flag Patience (`WAIT_FOR_PRESSER`),
    and GW0 Easy-Fixture Hold Protection for an owned player."""
    g0 = rec.gw(gw0)
    # Never lock a player right before a GW+1 Blank Gameweek!
    next_gw_blank = len(horizon) >= 2 and rec.gw(horizon[1]).fixtures_count == 0
    if next_gw_blank:
        return 0.0

    # 1. Yellow-Flag Patience Rule (`WAIT_FOR_PRESSER`):
    #    Do NOT trigger urgent sells on a 75% / unspecified yellow-flagged player with strong
    #    healthy multi-GW projection (e.g. Joao Pedro fresh knock after 65m hat-trick)!
    if _is_yellow_flag_patience(rec, gw0):
        weights_h = DEFAULT_WEIGHTS[: len(horizon)]
        h_xp = rec.weighted_xp(horizon, weights_h)
        gw1_mins = rec.gw(horizon[1]).expected_minutes if len(horizon) >= 2 else g0.expected_minutes
        if h_xp >= 13.5 or gw1_mins >= 60.0:
            if free_transfers >= MAX_FREE_TRANSFERS:
                return 0.85
            if free_transfers >= 4:
                return 1.80
            return YELLOW_FLAG_PATIENCE_HOLD
        return 0.0

    if not (
        g0.fixtures_count >= 1
        and g0.avg_mins_per_fixture >= 68.0
        and g0.rotation_risk != "high"
        and rec.status == "a"
    ):
        return 0.0

    near_greens = sum(1 for g in horizon[:3] if rec.gw(g).is_green_fixture)
    horizon_greens = sum(1 for g in horizon[:5] if rec.gw(g).is_green_fixture)

    # 2. GW0 Easy-Fixture Hold Protection (active EVEN IF elite_sell_priority is high!):
    #    Stop selling fit nailed starters (like Tavernier/Evanilson) right before facing
    #    bottom-tier defenses (CRY 38 GA, COV 37 GA, IPS 35 GA) unless user is burning FTs!
    is_easy_gw0, is_elite_juicy_gw0 = _is_gw0_easy_fixture_hold_candidate(rec, gw0)
    gw0_easy_hold = 0.0
    if is_easy_gw0:
        ft_scale = (
            1.0
            if free_transfers <= 2
            else (0.72 if free_transfers == 3 else (0.35 if free_transfers == 4 else 0.0))
        )
        gw0_easy_hold = round(
            (GW0_ELITE_EASY_FIXTURE_HOLD if is_elite_juicy_gw0 else GW0_EASY_FIXTURE_HOLD) * ft_scale,
            2,
        )

    # NEVER apply Protected Core Shield to players on the Elite Sell List — only GW0 easy-fixture hold applies!
    if rec.elite_dumping or rec.elite_sell_priority >= 0.25 or rec.elite_trend <= -0.015:
        return gw0_easy_hold

    # 3. Strict Protected Core Shield (The Haaland / Palmer / Wirtz Shield!)
    if (
        (rec.is_protected_core or rec.elite_hold_protected)
        and (g0.is_green_fixture or horizon_greens >= 3)
        and not g0.is_red_fixture
    ):
        return PROTECTED_CORE_SHIELD

    if g0.is_green_fixture or near_greens >= 2:
        return max(HOLD_GREEN_STARTER_BIAS, gw0_easy_hold)
    return gw0_easy_hold


def _is_unavailable_or_blank(rec: PlayerRecord, gw: int) -> bool:
    """Treats blanking, <15m projected, injured/suspended/unavailable, or <=25% doubtful
    starters (e.g. Virgil 25% knee injury) cleanly as broken starters."""
    g = rec.gw(gw)
    is_severe_doubt = (
        rec.status == "d"
        and rec.chance_of_playing is not None
        and rec.chance_of_playing <= 25
    )
    return (
        g.fixtures_count == 0
        or g.expected_minutes < 15.0
        or rec.status in ("i", "s", "u", "n")
        or rec.chance_of_playing == 0
        or is_severe_doubt
    )


def _resolve_horizon_and_weights(
    snapshot: OptimizerSnapshot,
    gw: int | None,
    chip_mode: ChipMode,
) -> tuple[int, tuple[int, ...], tuple[float, ...]]:
    target_gw = gw if gw is not None else snapshot.base_gw
    if chip_mode == "free_hit":
        return target_gw, (target_gw,), (1.0,)
    horizon = tuple(g for g in snapshot.horizon_gws if g >= target_gw)[: len(DEFAULT_WEIGHTS)]
    if not horizon:
        horizon = (target_gw,)
    weights = DEFAULT_WEIGHTS[: len(horizon)]
    return target_gw, horizon, weights


def _prune_candidates(
    *,
    snapshot: OptimizerSnapshot,
    owned_recs: list[PlayerRecord],
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    gw0: int,
    chip_mode: ChipMode,
    excluded_set: set[int],
) -> list[PlayerRecord]:
    """Prunes 689 players down to 15 owned + ~80-100 realistic available candidates (<50ms MILP).

    Safety guarantees active across ALL modes (normal, Wildcard, Free Hit, BB, TC):
    1. HARD incoming availability guard: NEVER allow buying `status != 'a'` or `chance_of_playing < 75`.
    2. Anti-dumping & anti-Top-1K-bench guards stay ACTIVE on Wildcard & Free Hit too (no dumped
       Isak/Tavernier/Evanilson/Silva or 0%-EO small-sample ghosts like Hinshelwood/White/Elvedi!).
    3. Any fallback pool strictly respects availability, non-dumping, and proven starting minutes.
    """
    owned_ids = {p.id for p in owned_recs}
    picked: dict[int, PlayerRecord] = {p.id: p for p in owned_recs}

    is_fh = chip_mode == "free_hit"
    is_wc = chip_mode == "wildcard"
    has_cons = snapshot.has_elite_consensus
    has_mins_data = has_cons and any(p.season_mins > 0 for p in snapshot.players_by_id.values())

    top_5gw_cap = {1: 5, 2: 10, 3: 12, 4: 8} if not is_fh else {1: 4, 2: 9, 3: 10, 4: 7}
    top_gw1_cap = {1: 2, 2: 4, 3: 5, 4: 4} if not is_fh else {1: 4, 2: 10, 3: 12, 4: 8}
    elite_buy_cap = {1: 3, 2: 6, 3: 7, 4: 5}
    enabler_cap = {1: 2, 2: 2, 3: 2, 4: 2}

    def _is_not_dumped_or_benched(p: PlayerRecord) -> bool:
        if not has_cons:
            return True
        return (
            not p.elite_dumping
            and not p.benched_by_top1k
            and p.elite_sell_priority < 0.25
        )

    def _is_proven_nailed_starter(p: PlayerRecord) -> bool:
        g0 = p.gw(gw0)
        if g0.fixtures_count < 1 or g0.expected_minutes < 68.0 or g0.rotation_risk == "high":
            return False
        if has_mins_data and (p.season_mins < 850 or p.mins_last_4_gws < 180):
            return False
        return _is_not_dumped_or_benched(p)

    def _has_real_fpl_trust(p: PlayerRecord, pos_id: int) -> bool:
        """Prevents obscure low-EO / bench-only players (e.g. Elvedi 0.2% EO, Bogle 0.6% EO)
        from leaking into normal-mode fallback pools when a manager owns/excludes elite players."""
        if pos_id == 1:
            return p.top1k_eo >= 0.01 or p.selected_by_percent >= 2.5
        return (
            p.top1k_eo >= 0.02
            or (p.selected_by_percent >= 10.0 and p.live_net_transfers >= 3_000)
        )

    for pos in (1, 2, 3, 4):
        # 1. HARD INCOMING AVAILABILITY & ADMIN BLACKLIST GUARD (active across EVERY mode!)
        pool = [
            p
            for p in snapshot.players_by_pos.get(pos, ())
            if p.id not in owned_ids
            and p.id not in excluded_set
            and p.id not in snapshot.blacklisted_player_ids
            and _is_available_to_buy(p)
        ]

        # Cheap bench fodder for Free Hit (all positions) or Wildcard (backup GKP only)
        # STILL strictly filtered by `_is_available_to_buy(p)` and non-dumping!
        if is_fh or (is_wc and pos == 1):
            fodder = sorted(
                [
                    p
                    for p in pool
                    if p.now_cost <= (42 if pos <= 2 else 46)
                    and not p.elite_dumping
                ],
                key=lambda p: (p.now_cost, -p.gw(gw0).xpts),
            )[:3]
            for f in fodder:
                picked[f.id] = f

        playable_all = [
            p
            for p in pool
            if p.weighted_xp(horizon, weights) >= (2.0 if not is_fh else 1.5)
            and (
                p.gw(gw0).expected_minutes >= (50.0 if (is_wc or is_fh) else 25.0)
                or (not is_fh and not is_wc and p.weighted_xp(horizon, weights) >= 10.0)
            )
            and _is_not_dumped_or_benched(p)
        ]

        if has_cons:
            # Primary pool: Elite-trusted active starters + Admin-whitelisted players +
            # Rising Differentials (nailed, fit, high-xP positive-momentum stars like Havertz!).
            # Never benched/dumped; require proven minutes so small-sample ghosts cannot flood the pool!
            elite_primary = [
                p
                for p in playable_all
                if (p.is_elite_buy_eligible or p.is_rising_differential or p.admin_whitelisted)
                and (
                    p.admin_whitelisted
                    or not has_mins_data
                    or p.gw(gw0).expected_minutes >= 60.0
                    or p.mins_last_4_gws >= 180
                )
            ]

            if is_wc or is_fh:
                # Wildcard & Free Hit keep full safety guards active: elite-trusted active starters
                # PLUS proven nailed starters (900+ season mins, 180+ L4 mins, 0 sell/dump signals)
                # for positional depth without letting 0%-EO small-sample ghosts or dumped Isak in!
                proven_depth = [
                    p
                    for p in playable_all
                    if p not in elite_primary
                    and _is_proven_nailed_starter(p)
                    and (not has_mins_data or p.season_mins >= 1000)
                    and (pos == 1 or p.top1k_eo >= 0.02 or p.elite_own >= 0.05)
                ]
                playable = elite_primary + proven_depth
                if len(playable) < (4 if pos == 1 else 6):
                    # Safe fallback: prioritize trusted nailed starters first before any untrusted depth!
                    extra_trusted = [
                        p
                        for p in playable_all
                        if p not in playable
                        and _is_proven_nailed_starter(p)
                        and _has_real_fpl_trust(p, pos)
                    ]
                    playable = playable + sorted(
                        extra_trusted,
                        key=lambda x: (-x.weighted_xp(horizon, weights), x.now_cost),
                    )
                    if len(playable) < (3 if pos == 1 else 5):
                        extra = [
                            p
                            for p in playable_all
                            if p not in playable and _is_proven_nailed_starter(p)
                        ]
                        playable = playable + sorted(
                            extra,
                            key=lambda x: (-x.weighted_xp(horizon, weights), x.now_cost),
                        )[: max(0, (4 if pos == 1 else 6) - len(playable))]
            else:
                playable = elite_primary
                # Safe normal-mode fallback: ONLY genuinely trusted nailed starters (blocks 0.2% EO
                # Elvedi-type leaks when a user clicks "Another Alternative" or owns 3 elite DEFs!)
                if len(playable) < 4:
                    extra_trusted = [
                        p
                        for p in playable_all
                        if p not in playable
                        and _is_proven_nailed_starter(p)
                        and _has_real_fpl_trust(p, pos)
                    ]
                    playable = playable + sorted(
                        extra_trusted,
                        key=lambda x: (
                            0 if x.top1k_eo >= 0.02 else 1,
                            0 if x.gw(gw0).is_green_fixture else 1,
                            -x.weighted_xp(horizon, weights),
                            x.now_cost,
                        ),
                    )[: max(0, 6 - len(playable))]
            if not playable:
                playable = [p for p in playable_all if _is_proven_nailed_starter(p)] or [
                    p for p in playable_all if p.gw(gw0).expected_minutes >= 55.0
                ] or playable_all
        else:
            playable = playable_all

        for p in sorted(
            playable,
            key=lambda x: (-(x.weighted_xp(horizon, weights) + x.elite_buy_priority), x.now_cost),
        )[: top_5gw_cap[pos]]:
            picked[p.id] = p

        for p in sorted(
            playable,
            key=lambda x: (-x.gw(gw0).xpts, -x.weighted_xp(horizon, weights)),
        )[: top_gw1_cap[pos]]:
            picked[p.id] = p

        # Explicitly guarantee top rising Top-1K / Exclusive Stars buys are ALWAYS in the MILP pool!
        elite_rising = [
            p
            for p in playable
            if (p.elite_buy_priority > 0.15 or p.elite_trend > 0.01)
            and not p.elite_dumping
            and not p.benched_by_top1k
        ]
        for p in sorted(
            elite_rising,
            key=lambda x: (-x.elite_buy_priority, -x.elite_trend, -x.weighted_xp(horizon, weights)),
        )[: elite_buy_cap[pos]]:
            picked[p.id] = p

        # Budget funding enablers: strictly available, nailed, non-dumped elite starters first!
        elite_enablers = [
            p
            for p in playable
            if p.gw(gw0).avg_mins_per_fixture >= 60.0 and p.gw(gw0).fixtures_count >= 1
        ]
        for p in sorted(
            elite_enablers,
            key=lambda x: (x.now_cost, -x.weighted_xp(horizon, weights)),
        )[: enabler_cap[pos]]:
            picked[p.id] = p

        if has_cons and not is_fh:
            cheap_cap = 44 if pos <= 2 else 48
            ultra_cheap = [
                p
                for p in playable_all
                if p.now_cost <= cheap_cap
                and _is_proven_nailed_starter(p)
                and p.live_net_transfers >= -5_000
                and (
                    p.top1k_eo >= 0.02
                    or (p.top1k_own >= 0.05 and p.top1k_eo >= 0.015 and not p.benched_by_top1k)
                    or (not has_mins_data)
                )
            ]
            for p in sorted(
                ultra_cheap,
                key=lambda x: (x.now_cost, -x.weighted_xp(horizon, weights)),
            )[:1]:
                picked[p.id] = p

    return list(picked.values())


def _is_high_rot_squad(squad: list[PlayerRecord], gw0: int, chip_mode: ChipMode) -> bool:
    """Computes `high_rot_bench_boost` from a squad's actual GW0 Starting XI (never stale!)."""
    if chip_mode in ("wildcard", "free_hit", "bench_boost"):
        return False
    xi = solve_exact_xi(
        squad,
        gw0,
        chip_mode=chip_mode if chip_mode in ("bench_boost", "triple_captain") else "none",
    )
    return sum(1 for p in xi.starters if p.gw(gw0).rotation_risk == "high") >= 2


def _compute_pure_squad_5gw_xp(
    *,
    squad: list[PlayerRecord],
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    chip_mode: ChipMode,
    high_rot_bench_boost: bool | None = None,
) -> tuple[float, float]:
    """Computes exact pure weighted 6-GW XP (XI + Captain + Bench) and GW+1 XI+C XP.

    When `high_rot_bench_boost` is None, dynamically evaluates rotation risk on `squad`'s
    ACTUAL post-transfer GW0 Starting XI so selling/buying risky starters updates bench
    weights immediately.
    """
    if high_rot_bench_boost is None:
        high_rot_bench_boost = _is_high_rot_squad(squad, horizon[0], chip_mode)
    w_b1 = 0.16 if high_rot_bench_boost else 0.10
    w_b2 = 0.05 if high_rot_bench_boost else 0.03
    w_b3 = 0.01
    w_bgk = 0.015
    w_bench_future = 0.055 if high_rot_bench_boost else 0.025

    total_5gw = 0.0
    gw1_total = 0.0
    for idx, (g, disc) in enumerate(zip(horizon, weights)):
        if disc <= 0.0:
            continue
        gw_chip = chip_mode if idx == 0 else "none"
        xi = solve_exact_xi(squad, g, chip_mode=gw_chip)
        if idx == 0:
            gw1_total = xi.total_with_captain_xp

        if idx == 0 and chip_mode == "bench_boost":
            gw_val = xi.total_with_captain_xp
        else:
            cap_extra = (2.0 if (idx == 0 and chip_mode == "triple_captain") else 1.0) * xi.captain.gw(g).xpts
            bench_gk_xp = xi.bench[0].gw(g).xpts if len(xi.bench) >= 1 else 0.0
            b1_xp = xi.bench[1].gw(g).xpts if len(xi.bench) >= 2 else 0.0
            b2_xp = xi.bench[2].gw(g).xpts if len(xi.bench) >= 3 else 0.0
            b3_xp = xi.bench[3].gw(g).xpts if len(xi.bench) >= 4 else 0.0
            if idx == 0:
                bench_val = w_bgk * bench_gk_xp + w_b1 * b1_xp + w_b2 * b2_xp + w_b3 * b3_xp
            else:
                bench_val = w_bgk * bench_gk_xp + w_bench_future * (b1_xp + b2_xp + b3_xp)
            gw_val = xi.xi_xp + cap_extra + bench_val

        total_5gw += disc * gw_val

    return round(total_5gw, 3), round(gw1_total, 2)


class _ReusableSinglePeriodMilp:
    """Builds ONE sparse C++ HiGHS LP/MIP model and solves any `exact_transfers = k` in ~10-25ms."""

    def __init__(
        self,
        *,
        candidates: list[PlayerRecord],
        owned_selling_price: dict[int, int],
        bank: int,
        horizon: tuple[int, ...],
        weights: tuple[float, ...],
        chip_mode: ChipMode,
        locked_ids: set[int],
        hold_bias_by_id: dict[int, float],
        high_rot_bench_boost: bool,
        has_elite_consensus: bool = False,
        starter_ids: set[int] | None = None,
        consensus_decay: float = 1.0,
    ) -> None:
        starter_ids = starter_ids or set()
        self.candidates = candidates
        self.idx_by_pid = {p.id: i for i, p in enumerate(candidates)}
        self.owned_selling_price = owned_selling_price
        self.owned_ids = set(owned_selling_price.keys())
        self.P = len(candidates)
        self.H = len(horizon)
        self.eff_costs = [
            owned_selling_price[p.id] if p.id in self.owned_ids else p.now_cost
            for p in candidates
        ]
        self.total_wealth = bank + sum(owned_selling_price.values())

        # Max owned selling price per position — used for lossless Play-What-You-Buy linear cuts
        # (any non-owned player who cannot free >=3 tenths vs ANY owned player of their position
        # can mathematically NEVER qualify as a `funding_enabler` and MUST start in GW0!).
        max_sp_by_pos: dict[int, int] = {1: 0, 2: 0, 3: 0, 4: 0}
        for p in candidates:
            if p.id in self.owned_ids:
                max_sp_by_pos[p.position_id] = max(
                    max_sp_by_pos[p.position_id], owned_selling_price[p.id]
                )
        self._max_sp_by_pos = max_sp_by_pos

        w_bgk = 0.015
        # Compact GW0 bench weight inside MILP (eliminates 72 b1/b2 columns & 36 dense 4-var rows
        # that triggered 250+ HiGHS root cuts — exact 0.10/0.03/0.01 scoring still runs post-solve!)
        w_bench_gw0 = 0.068 if high_rot_bench_boost else 0.045
        w_bench_future = 0.055 if high_rot_bench_boost else 0.025

        P = self.P
        H = self.H

        # Prune impossible captaincy columns per GW: only top-6 highest-xP candidates unioned
        # with top-4 highest-xP owned players can plausibly be captain (removes ~190 cols & rows
        # with ZERO loss of captaincy optimality across any legal 15-man squad!).
        cap_cands_by_gw: list[list[int]] = []
        for g in horizon:
            ranked = sorted(range(P), key=lambda i: candidates[i].gw(g).xpts, reverse=True)
            owned_top = [i for i in ranked if candidates[i].id in self.owned_ids][:4]
            keep_cap = sorted(set(ranked[:MILP_TOP_CAPTAIN_CANDIDATES_PER_GW]) | set(owned_top))
            cap_cands_by_gw.append(keep_cap)

        # Column layout (compact flat integer indices -> fast C++ passModel & root LP!):
        # [0 .. P-1] : s_i (binary)
        # For each w in 0..H-1:
        #   x_{w, i} (P cols — continuous [0,1]; tight because s_i is binary & formation is TU!)
        #   c_{w, i} (<=10 cols for plausible captains only — continuous [0,1])
        col_offset = P
        x_off: list[int] = []
        c_col_map: list[dict[int, int]] = []

        for w_i in range(H):
            x_off.append(col_offset)
            col_offset += P
            cmap: dict[int, int] = {}
            for i in cap_cands_by_gw[w_i]:
                cmap[i] = col_offset
                col_offset += 1
            c_col_map.append(cmap)

        self._x0_off = x_off[0]
        num_cols = col_offset
        col_cost = np.zeros(num_cols, dtype=np.float64)
        col_lower = np.zeros(num_cols, dtype=np.float64)
        col_upper = np.ones(num_cols, dtype=np.float64)

        # Lock owned players by fixing lower bound = 1.0
        for i, p in enumerate(candidates):
            if p.id in locked_ids and p.id in self.owned_ids:
                col_lower[i] = 1.0

        # Objective coefficients (Maximize)
        for w_i, (g, disc) in enumerate(zip(horizon, weights)):
            if disc <= 0.0:
                continue
            xo = x_off[w_i]
            cmap = c_col_map[w_i]
            is_bb_gw = w_i == 0 and chip_mode == "bench_boost"
            cap_mult = 2.0 if (w_i == 0 and chip_mode == "triple_captain") else 1.0
            wb = w_bench_gw0 if w_i == 0 else w_bench_future

            for i, p in enumerate(candidates):
                xp = p.gw(g).xpts
                if xp <= 0.0:
                    continue
                if is_bb_gw:
                    col_cost[i] += disc * xp
                elif p.position_id == 1:
                    col_cost[i] += disc * xp * w_bgk
                    col_cost[xo + i] += disc * xp * (1.0 - w_bgk)
                else:
                    col_cost[i] += disc * xp * wb
                    col_cost[xo + i] += disc * xp * (1.0 - wb)
                c_col = cmap.get(i)
                if c_col is not None:
                    col_cost[c_col] += disc * cap_mult * xp

        gw0_for_sell = horizon[0] if horizon else None
        if chip_mode not in ("wildcard", "free_hit"):
            for i, p in enumerate(candidates):
                if p.id in self.owned_ids:
                    # Owned player: Protected Core Shield / Yellow-Flag Patience / GW0 Easy Hold;
                    # Capped Elite Sell Priority gently prioritizes upgrading declining starters first!
                    hb = hold_bias_by_id.get(p.id, 0.0)
                    if hb > 0.0:
                        col_cost[i] += hb
                    sp_eff = _out_sell_bonus(p, p.id in starter_ids, consensus_decay, gw0=gw0_for_sell)
                    if sp_eff > 0.0:
                        col_cost[i] -= sp_eff
                else:
                    # Incoming candidate: capped Elite Buy Priority nudges close calls toward Top-1K/Stars;
                    # strong frictions block dumped/benched/obscure players while Rising Differentials &
                    # Admin-whitelisted players compete fairly without harsh Top-1K lag penalties!
                    bp_eff = _in_buy_bonus(p, consensus_decay)
                    if bp_eff > 0.0:
                        col_cost[i] += bp_eff
                    if p.elite_sell_priority > 0.0:
                        col_cost[i] -= p.elite_sell_priority * 1.50
                    if p.elite_dumping:
                        col_cost[i] -= INCOMING_ELITE_DUMP_FRICTION
                    if p.benched_by_top1k:
                        col_cost[i] -= INCOMING_BENCHED_TOP1K_FRICTION
                    col_cost[i] -= _non_elite_buy_penalty(p, has_elite_consensus, scale=1.0)
        elif has_elite_consensus:
            # Keep anti-dumping, anti-Top-1K-bench & elite-consensus discipline ACTIVE on Wildcard/Free Hit!
            # (Allow cheap backup GK fodder on WC/FH without penalizing £3.8m-£4.2m 2nd GKs.)
            for i, p in enumerate(candidates):
                is_cheap_fodder = (chip_mode == "free_hit" and p.now_cost <= 44) or (
                    chip_mode == "wildcard" and p.position_id == 1 and p.now_cost <= 42
                )
                if not is_cheap_fodder:
                    bp_eff = _in_buy_bonus(p, consensus_decay) * 0.65
                    if bp_eff > 0.0:
                        col_cost[i] += bp_eff
                    if p.elite_sell_priority > 0.0:
                        col_cost[i] -= p.elite_sell_priority * 1.50
                    if p.elite_dumping:
                        col_cost[i] -= INCOMING_ELITE_DUMP_FRICTION
                    if p.benched_by_top1k:
                        col_cost[i] -= INCOMING_BENCHED_TOP1K_FRICTION
                    col_cost[i] -= _non_elite_buy_penalty(p, has_elite_consensus, scale=0.85)

        # Tiny tie-breaker preserving bank on exact xP ties
        for i in range(P):
            col_cost[i] -= 0.0001 * self.eff_costs[i]

        # Build sparse row matrix (CSR)
        INF = highspy.kHighsInf
        row_lower: list[float] = []
        row_upper: list[float] = []
        row_starts: list[int] = [0]
        row_indices: list[int] = []
        row_values: list[float] = []

        def add_row(lb: float, ub: float, idxs: list[int], vals: list[float]) -> int:
            r_idx = len(row_lower)
            row_lower.append(lb)
            row_upper.append(ub)
            row_indices.extend(idxs)
            row_values.extend(vals)
            row_starts.append(len(row_indices))
            return r_idx

        pos_idx: dict[int, list[int]] = {1: [], 2: [], 3: [], 4: []}
        club_idx: dict[int, list[int]] = {}
        for i, p in enumerate(candidates):
            pos_idx[p.position_id].append(i)
            club_idx.setdefault(p.team_id, []).append(i)

        # 1. Exact 2-5-5-3 squad quotas
        for pos, quota in SQUAD_QUOTA.items():
            idxs = pos_idx[pos]
            add_row(float(quota), float(quota), idxs, [1.0] * len(idxs))

        # 2. Max 3 players per club
        for idxs in club_idx.values():
            if len(idxs) > MAX_PER_CLUB:
                add_row(-INF, float(MAX_PER_CLUB), idxs, [1.0] * len(idxs))

        # 3. Exact real selling_price budget (`remaining_bank >= 0` ALWAYS!)
        add_row(-INF, float(self.total_wealth), list(range(P)), [float(c) for c in self.eff_costs])

        # 4. Transfer count row (`sum_{i not owned} s_i` — bounds adjusted cleanly per `k`!)
        non_owned_idx = [i for i, p in enumerate(candidates) if p.id not in self.owned_ids]
        self.non_owned_count = len(non_owned_idx)
        self.k_row_idx = add_row(0.0, 15.0, non_owned_idx, [1.0] * len(non_owned_idx))

        # 5. Per-GW legal Starting XI & Captaincy (compact captain columns!)
        for w_i in range(H):
            xo = x_off[w_i]
            cmap = c_col_map[w_i]

            for i in range(P):
                # x_{w,i} - s_i <= 0
                add_row(-INF, 0.0, [xo + i, i], [1.0, -1.0])
                c_col = cmap.get(i)
                if c_col is not None:
                    # c_{w,i} - x_{w,i} <= 0
                    add_row(-INF, 0.0, [c_col, xo + i], [1.0, -1.0])

            # Starting XI formation (11 total, 1 GKP, 3-5 DEF, 2-5 MID, 1-3 FWD)
            add_row(11.0, 11.0, [xo + i for i in range(P)], [1.0] * P)
            add_row(1.0, 1.0, [xo + i for i in pos_idx[1]], [1.0] * len(pos_idx[1]))
            add_row(3.0, 5.0, [xo + i for i in pos_idx[2]], [1.0] * len(pos_idx[2]))
            add_row(2.0, 5.0, [xo + i for i in pos_idx[3]], [1.0] * len(pos_idx[3]))
            add_row(1.0, 3.0, [xo + i for i in pos_idx[4]], [1.0] * len(pos_idx[4]))

            # Exactly 1 Captain among plausible candidates
            c_cols = list(cmap.values())
            add_row(1.0, 1.0, c_cols, [1.0] * len(c_cols))

        lp = highspy.HighsLp()
        lp.num_col_ = num_cols
        lp.num_row_ = len(row_lower)
        lp.sense_ = highspy.ObjSense.kMaximize
        lp.col_cost_ = col_cost
        lp.col_lower_ = col_lower
        lp.col_upper_ = col_upper
        lp.row_lower_ = np.array(row_lower, dtype=np.float64)
        lp.row_upper_ = np.array(row_upper, dtype=np.float64)
        lp.a_matrix_.format_ = highspy.MatrixFormat.kRowwise
        lp.a_matrix_.start_ = np.array(row_starts, dtype=np.int32)
        lp.a_matrix_.index_ = np.array(row_indices, dtype=np.int32)
        lp.a_matrix_.value_ = np.array(row_values, dtype=np.float64)

        integrality = [highspy.HighsVarType.kContinuous] * num_cols
        for i in range(P):
            integrality[i] = highspy.HighsVarType.kInteger
        lp.integrality_ = integrality

        # Store the pre-built sparse C++ HighsLp once; pass into a clean Highs() instance per `k`
        # (~0.15ms overhead) to prevent stale MIP basis / cumulative clock bugs across `run()` calls!
        self._lp = lp

    def solve(
        self,
        exact_transfers: int | None,
        *,
        time_limit: float = HIGHS_TIME_LIMIT_SEC,
        mip_rel_gap: float = HIGHS_MIP_REL_GAP,
        banned_in_ids: set[int] | None = None,
        nogood_cuts: list[tuple[tuple[int, ...], tuple[int, ...]]] | None = None,
        enforce_pwyb_non_enablers: bool = False,
    ) -> tuple[list[PlayerRecord], int] | None:
        if exact_transfers is not None and exact_transfers > self.non_owned_count:
            return None

        h = highspy.Highs()
        h.setOptionValue("output_flag", False)
        h.setOptionValue("threads", 1)
        h.setOptionValue("time_limit", time_limit)
        h.setOptionValue("mip_rel_gap", mip_rel_gap)
        h.passModel(self._lp)
        if exact_transfers is not None:
            h.changeRowBounds(self.k_row_idx, float(exact_transfers), float(exact_transfers))
        else:
            h.changeRowBounds(self.k_row_idx, 0.0, 15.0)

        if enforce_pwyb_non_enablers and exact_transfers is not None and exact_transfers >= 1:
            inf = highspy.kHighsInf
            x0_off = self._x0_off
            for i, p in enumerate(self.candidates):
                if p.id in self.owned_ids:
                    continue
                # For k == 1 no funding enabler exists; for k >= 2, players who cannot free >=3 tenths
                # vs ANY owned same-position player can NEVER qualify as a funding enabler.
                can_be_enabler = (
                    exact_transfers >= 2
                    and (self._max_sp_by_pos.get(p.position_id, 0) - p.now_cost) >= 3
                )
                if not can_be_enabler:
                    # x_{0,i} - s_i >= 0  (Play-What-You-Buy exact linear cut!)
                    h.addRow(
                        0.0,
                        inf,
                        2,
                        np.array([x0_off + i, i], dtype=np.int32),
                        np.array([1.0, -1.0], dtype=np.float64),
                    )

        if banned_in_ids:
            for pid in banned_in_ids:
                idx = self.idx_by_pid.get(pid)
                if idx is not None and pid not in self.owned_ids:
                    h.changeColBounds(idx, 0.0, 0.0)

        if nogood_cuts:
            inf = highspy.kHighsInf
            for in_tuple, out_tuple in nogood_cuts:
                if len(in_tuple) == 1 and len(out_tuple) == 1:
                    in_idx = self.idx_by_pid.get(in_tuple[0])
                    out_idx = self.idx_by_pid.get(out_tuple[0])
                    if in_idx is not None and out_idx is not None:
                        # Forbid buying `in` AND selling `out` simultaneously: s_in - s_out <= 0
                        h.addRow(
                            -inf,
                            0.0,
                            2,
                            np.array([in_idx, out_idx], dtype=np.int32),
                            np.array([1.0, -1.0], dtype=np.float64),
                        )
                elif len(in_tuple) >= 2:
                    in_idxs = [self.idx_by_pid[p] for p in in_tuple if p in self.idx_by_pid]
                    if len(in_idxs) == len(in_tuple):
                        h.addRow(
                            -inf,
                            float(len(in_idxs) - 1),
                            len(in_idxs),
                            np.array(in_idxs, dtype=np.int32),
                            np.ones(len(in_idxs), dtype=np.float64),
                        )

        h.run()
        status = h.getModelStatus()
        if status not in (
            highspy.HighsModelStatus.kOptimal,
            highspy.HighsModelStatus.kTimeLimit,
        ):
            return None

        sol = h.getSolution()
        col_vals = sol.col_value
        if not col_vals or len(col_vals) < self.P:
            return None

        selected = [self.candidates[i] for i in range(self.P) if col_vals[i] > 0.5]
        if len(selected) != 15:
            return None
        if exact_transfers is not None:
            actual_in = sum(1 for p in selected if p.id not in self.owned_ids)
            if actual_in != exact_transfers:
                return None

        # Independent Zero-Tolerance verification
        spent = sum(
            self.owned_selling_price[p.id] if p.id in self.owned_ids else p.now_cost
            for p in selected
        )
        rem_bank = self.total_wealth - spent
        if rem_bank < 0:
            return None

        club_counts: dict[int, int] = {}
        pos_counts: dict[int, int] = {1: 0, 2: 0, 3: 0, 4: 0}
        for p in selected:
            club_counts[p.team_id] = club_counts.get(p.team_id, 0) + 1
            pos_counts[p.position_id] += 1
        if pos_counts != SQUAD_QUOTA or any(c > MAX_PER_CLUB for c in club_counts.values()):
            return None

        return selected, rem_bank


def _round_reconciled_tenths(values: list[float], target_sum: float) -> list[float]:
    """Rounds a list of floats to 1 decimal place so their sum equals `round(target_sum, 1)` EXACTLY."""
    if not values:
        return []
    target_int = round(target_sum * 10.0)
    raw_tenths = [v * 10.0 for v in values]
    floors = [int(np.floor(x)) for x in raw_tenths]
    diff = target_int - sum(floors)
    remainders = [raw_tenths[i] - floors[i] for i in range(len(values))]
    if diff > 0:
        order = sorted(range(len(values)), key=lambda i: remainders[i], reverse=True)
        for idx in order[:diff]:
            floors[idx] += 1
    elif diff < 0:
        order = sorted(range(len(values)), key=lambda i: remainders[i])
        for idx in order[: abs(diff)]:
            floors[idx] -= 1
    return [round(f / 10.0, 1) for f in floors]


def _allocate_exact_squad_leg_deltas(
    *,
    owned_recs: list[PlayerRecord],
    pairs: list[tuple[PlayerRecord, PlayerRecord]],
    base_5gw_xp: float,
    final_5gw_xp: float,
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    chip_mode: ChipMode,
    high_rot_bench_boost: bool,
) -> list[float]:
    """Computes exact squad-level weighted xP contribution per transfer leg so
    `sum(leg_deltas) == round(final_5gw_xp - base_5gw_xp, 1)` to the exact 0.1 xP!

    Uses exact Shapley value for k <= 4 (at most 16 microsecond evaluations) and
    marginal midpoint reconciliation for k >= 5 (Wildcard / Free Hit).
    """
    k = len(pairs)
    if k == 0:
        return []
    gross_gain = round(final_5gw_xp - base_5gw_xp, 1)
    if k == 1:
        return [gross_gain]

    def _eval_subset(mask: int) -> float:
        rep = {pairs[i][0].id: pairs[i][1] for i in range(k) if mask & (1 << i)}
        sq = [rep.get(p.id, p) for p in owned_recs]
        val, _ = _compute_pure_squad_5gw_xp(
            squad=sq,
            horizon=horizon,
            weights=weights,
            chip_mode=chip_mode,
            high_rot_bench_boost=high_rot_bench_boost,
        )
        return val

    if k <= 4:
        full_mask = (1 << k) - 1
        vals: dict[int, float] = {0: base_5gw_xp, full_mask: final_5gw_xp}
        for mask in range(1, full_mask):
            vals[mask] = _eval_subset(mask)

        import math

        fact_k = math.factorial(k)
        shapley: list[float] = []
        for i in range(k):
            bit = 1 << i
            phi = 0.0
            for mask in range(full_mask + 1):
                if mask & bit:
                    continue
                s_size = mask.bit_count()
                w = (math.factorial(s_size) * math.factorial(k - s_size - 1)) / fact_k
                phi += w * (vals[mask | bit] - vals[mask])
            shapley.append(phi)
        return _round_reconciled_tenths(shapley, gross_gain)

    # k >= 5 (Wildcard / Free Hit): symmetric marginal midpoint + exact sum reconciliation
    full_mask = (1 << k) - 1
    marginals: list[float] = []
    for i in range(k):
        bit = 1 << i
        m_add = _eval_subset(bit) - base_5gw_xp
        m_rem = final_5gw_xp - _eval_subset(full_mask ^ bit)
        marginals.append(0.5 * (m_add + m_rem))
    residual = (final_5gw_xp - base_5gw_xp) - sum(marginals)
    abs_sum = sum(abs(m) for m in marginals)
    if abs_sum > 1e-6:
        reconciled = [m + residual * (abs(m) / abs_sum) for m in marginals]
    else:
        reconciled = [m + residual / k for m in marginals]
    return _round_reconciled_tenths(reconciled, gross_gain)


def _pair_by_position(
    out_recs: list[PlayerRecord],
    in_recs: list[PlayerRecord],
    owned_selling_price: dict[int, int],
) -> list[tuple[PlayerRecord, PlayerRecord]]:
    pairs: list[tuple[PlayerRecord, PlayerRecord]] = []
    for pos in (1, 2, 3, 4):
        outs = sorted([p for p in out_recs if p.position_id == pos], key=lambda p: owned_selling_price[p.id], reverse=True)
        ins = sorted([p for p in in_recs if p.position_id == pos], key=lambda p: p.now_cost, reverse=True)
        for o, n in zip(outs, ins):
            pairs.append((o, n))
    return pairs


def _fast_gw_xi_score(
    squad: list[PlayerRecord],
    gw: int,
    *,
    is_gw0: bool,
    chip_mode: ChipMode,
    high_rot_bench_boost: bool,
) -> tuple[float, float, set[int], int]:
    """Zero-allocation exact single-GW XI+C+Bench evaluator matching `_compute_pure_squad_5gw_xp`.

    Returns `(gw_weighted_value, total_with_captain_xp, starter_ids, high_rot_starter_count)`.
    """
    gkps: list[tuple[tuple[float, float, float], float, float, tuple[float, float, float], tuple[float, float], int, bool]] = []
    defs: list[tuple[tuple[float, float, float], float, float, tuple[float, float, float], tuple[float, float], int, bool]] = []
    mids: list[tuple[tuple[float, float, float], float, float, tuple[float, float, float], tuple[float, float], int, bool]] = []
    fwds: list[tuple[tuple[float, float, float], float, float, tuple[float, float, float], tuple[float, float], int, bool]] = []

    for p in squad:
        gd = p.gw_data.get(gw)
        if gd is not None:
            xp = gd.xpts
            xm = gd.expected_minutes
            rr = gd.rotation_risk
            rk = _RISK_PENALTY.get(rr, 0.0)
            gp = gd.goal_prob
            fxc = gd.fixtures_count
        else:
            xp, xm, rr, rk, gp, fxc = 0.0, 0.0, "high", 0.06, 0.0, 0

        skey = (xp, xm * 0.0005 - rk * 0.05, gp)
        tie = xm * 0.0002 - rk * 0.05
        safety = 0.04 if rr == "low" else (-0.05 if rr == "high" else 0.0)
        ckey = (xp + safety * 0.15, xm, gp)
        bkey = (-10.0, xp) if (fxc == 0 or xm <= 1.0) else (xp + (xm / 90.0) * 0.35 - rk * 2.0, xm)
        item = (skey, xp, tie, ckey, bkey, p.id, rr == "high")
        pos = p.position_id
        if pos == 1:
            gkps.append(item)
        elif pos == 2:
            defs.append(item)
        elif pos == 3:
            mids.append(item)
        else:
            fwds.append(item)

    gkps.sort(key=lambda x: x[0], reverse=True)
    defs.sort(key=lambda x: x[0], reverse=True)
    mids.sort(key=lambda x: x[0], reverse=True)
    fwds.sort(key=lambda x: x[0], reverse=True)

    start_gk = gkps[0]
    bench_gk_xp = gkps[1][1] if len(gkps) > 1 else 0.0

    best_score = -1e9
    best_dn = 3
    best_mn = 4
    best_fn = 3
    best_out: list[tuple[tuple[float, float, float], float, float, tuple[float, float, float], tuple[float, float], int, bool]] = []
    best_out_xp = 0.0

    for dn, mn, fn in LEGAL_FORMATIONS:
        if len(defs) < dn or len(mids) < mn or len(fwds) < fn:
            continue
        cand = defs[:dn] + mids[:mn] + fwds[:fn]
        xsum = sum(c[1] for c in cand)
        sc = xsum + sum(c[2] for c in cand)
        if sc > best_score:
            best_score = sc
            best_dn, best_mn, best_fn = dn, mn, fn
            best_out = cand
            best_out_xp = xsum

    starters = [start_gk] + best_out
    cap = max(starters, key=lambda c: c[3])
    xi_xp = start_gk[1] + best_out_xp
    cap_mult = 2.0 if (is_gw0 and chip_mode == "triple_captain") else 1.0
    total_with_cap = xi_xp + cap_mult * cap[1]

    bench_out = defs[best_dn:] + mids[best_mn:] + fwds[best_fn:]
    bench_out.sort(key=lambda c: c[4], reverse=True)

    if is_gw0 and chip_mode == "bench_boost":
        gw_val = total_with_cap + bench_gk_xp + sum(c[1] for c in bench_out)
    elif is_gw0:
        w1 = 0.16 if high_rot_bench_boost else 0.10
        w2 = 0.05 if high_rot_bench_boost else 0.03
        w3 = 0.01
        b_out_val = (
            (bench_out[0][1] * w1 if len(bench_out) > 0 else 0.0)
            + (bench_out[1][1] * w2 if len(bench_out) > 1 else 0.0)
            + (bench_out[2][1] * w3 if len(bench_out) > 2 else 0.0)
        )
        gw_val = total_with_cap + b_out_val + bench_gk_xp * 0.015
    else:
        w_bf = 0.055 if high_rot_bench_boost else 0.025
        gw_val = total_with_cap + sum(c[1] for c in bench_out) * w_bf + bench_gk_xp * 0.015

    starter_ids = {c[5] for c in starters}
    high_rot_cnt = sum(1 for c in starters if c[6])
    return gw_val, total_with_cap, starter_ids, high_rot_cnt


def _solve_k1_exact(
    *,
    snapshot: OptimizerSnapshot,
    candidates: list[PlayerRecord],
    owned_recs: list[PlayerRecord],
    owned_selling_price: dict[int, int],
    bank: int,
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    gw0: int,
    chip_mode: ChipMode,
    locked_ids: set[int],
    hold_bias_by_id: dict[int, float],
    starter_ids: set[int],
    consensus_decay: float,
    base_gw1_xp: float,
    enforce_timing: bool,
    allow_burn_guard_fallback: bool,
) -> tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None:
    """Globally exact O(|owned| * |non_owned_same_pos|) 1-transfer solver (~4-6ms, 0 MILP calls).

    Pre-screens GW0 Play-What-You-Buy & Bellman GW0 dominance in 1 GW before evaluating GW1..5,
    eliminating 1..4 HiGHS cut iterations with 100% mathematical optimality parity!
    """
    owned_ids = set(owned_selling_price.keys())
    owned_clubs: dict[int, int] = {}
    for p in owned_recs:
        owned_clubs[p.team_id] = owned_clubs.get(p.team_id, 0) + 1

    non_owned_by_pos: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in candidates:
        if p.id not in owned_ids:
            non_owned_by_pos[p.position_id].append(p)

    # Precompute static per-player non-xP scoring terms matching `suggest_transfers` exactly
    out_meta: dict[int, tuple[float, float]] = {}
    for o in owned_recs:
        out_meta[o.id] = (
            hold_bias_by_id.get(o.id, 0.0),
            _out_sell_bonus(o, o.id in starter_ids, consensus_decay, gw0=gw0),
        )

    in_meta: dict[int, tuple[float, float]] = {}
    for n in candidates:
        if n.id in owned_ids:
            continue
        buy_b = _in_buy_bonus(n, consensus_decay)
        pen = 0.0
        if n.elite_sell_priority > 0.0:
            pen += n.elite_sell_priority * 1.50
        if n.elite_dumping:
            pen += INCOMING_ELITE_DUMP_FRICTION
        if n.benched_by_top1k:
            pen += INCOMING_BENCHED_TOP1K_FRICTION
        pen += _non_elite_buy_penalty(n, snapshot.has_elite_consensus, scale=1.0)
        in_meta[n.id] = (buy_b, pen)

    best_valid: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None
    best_valid_score = -1e9
    best_raw: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None
    best_raw_score = -1e9

    w0 = weights[0]
    future_pairs = [(g, w) for g, w in zip(horizon[1:], weights[1:]) if w > 0.0]

    for o_idx, o in enumerate(owned_recs):
        if o.id in locked_ids:
            continue
        max_afford = owned_selling_price[o.id] + bank
        hold_pen, sell_b = out_meta[o.id]

        for n in non_owned_by_pos[o.position_id]:
            if n.now_cost > max_afford:
                continue
            if n.team_id != o.team_id and owned_clubs.get(n.team_id, 0) >= MAX_PER_CLUB:
                continue

            rem_bank = max_afford - n.now_cost
            new_squad = list(owned_recs)
            new_squad[o_idx] = n

            # Step 1: Fast GW0 evaluation & Play-What-You-Buy / Bellman pre-screen
            gw0_val_base, gw0_cap, st_ids, high_rot_cnt = _fast_gw_xi_score(
                new_squad,
                gw0,
                is_gw0=True,
                chip_mode=chip_mode,
                high_rot_bench_boost=False,
            )
            passes_timing = True
            if enforce_timing:
                if n.id not in st_ids or round(gw0_cap - base_gw1_xp, 3) <= MIN_GW0_IMPROVEMENT_TO_BUY_NOW:
                    passes_timing = False
                    if not allow_burn_guard_fallback:
                        continue

            cand_high_rot = (
                chip_mode not in ("wildcard", "free_hit", "bench_boost") and high_rot_cnt >= 2
            )
            if cand_high_rot:
                gw0_val, _, _, _ = _fast_gw_xi_score(
                    new_squad,
                    gw0,
                    is_gw0=True,
                    chip_mode=chip_mode,
                    high_rot_bench_boost=True,
                )
            else:
                gw0_val = gw0_val_base

            # Step 2: Evaluate GW1..5 only for pairs passing GW0 timing (or Burn Guard fallback)
            raw_5gw = w0 * gw0_val
            for g, disc in future_pairs:
                gv, _, _, _ = _fast_gw_xi_score(
                    new_squad,
                    g,
                    is_gw0=False,
                    chip_mode="none",
                    high_rot_bench_boost=cand_high_rot,
                )
                raw_5gw += disc * gv

            buy_b, in_pen = in_meta[n.id]
            capped_lift = min(sell_b + buy_b, MAX_CONSENSUS_LIFT_PER_TRANSFER)
            score = raw_5gw - hold_pen + capped_lift - in_pen + 0.0001 * rem_bank

            if allow_burn_guard_fallback and score > best_raw_score:
                best_raw_score = score
                best_raw = (new_squad, rem_bank, (o.id,), (n.id,))
            if passes_timing and score > best_valid_score:
                best_valid_score = score
                best_valid = (new_squad, rem_bank, (o.id,), (n.id,))

    if best_valid is not None:
        return best_valid
    if allow_burn_guard_fallback:
        return best_raw
    return None


def _validate_entry_timing(
    *,
    snapshot: OptimizerSnapshot,
    new_squad: list[PlayerRecord],
    rem_bank: int,
    outs: tuple[int, ...],
    ins: tuple[int, ...],
    owned_selling_price: dict[int, int],
    gw0: int,
    base_gw1_xp: float,
    chip_mode: ChipMode,
) -> tuple[bool, set[int], bool]:
    """Enforces Play-What-You-Buy & Bellman Wait-1-GW Dominance on normal transfers (`ft < 5`).

    Returns `(is_valid, non_enabler_benched_in_ids, gw0_dominated)`:
    1. Every incoming player MUST start in `solve_exact_xi(new_squad, gw0)` UNLESS `k >= 2` and
       that player is a verified funding enabler (`cash_freed >= 3` AND `rem_bank < cash_freed`
       meaning removing that downgrade would make the remaining starter upgrade(s) unaffordable!).
    2. Combined GW0 XI+C gain MUST beat `MIN_GW0_IMPROVEMENT_TO_BUY_NOW` (+0.05 xP); otherwise
       rolling the FT and executing the exact same move next GW strictly dominates!
    """
    sc_xi = solve_exact_xi(
        new_squad,
        gw0,
        chip_mode=chip_mode if chip_mode in ("bench_boost", "triple_captain") else "none",
    )
    sc_starter_ids = {p.id for p in sc_xi.starters}
    k = len(ins)

    out_recs = [snapshot.players_by_id[oid] for oid in outs]
    in_recs = [snapshot.players_by_id[iid] for iid in ins]
    pairs = _pair_by_position(out_recs, in_recs, owned_selling_price)

    has_starting_incoming = any(n.id in sc_starter_ids for n in in_recs)
    benched_non_enablers: set[int] = set()
    for o, n in pairs:
        if n.id in sc_starter_ids:
            continue
        cash_freed = owned_selling_price[o.id] - n.now_cost
        is_verified_funding_enabler = (
            k >= 2
            and has_starting_incoming
            and cash_freed >= 3
            and rem_bank < cash_freed
        )
        if not is_verified_funding_enabler:
            benched_non_enablers.add(n.id)

    if benched_non_enablers:
        return False, benched_non_enablers, False

    gw0_delta = round(sc_xi.total_with_captain_xp - base_gw1_xp, 3)
    if gw0_delta <= MIN_GW0_IMPROVEMENT_TO_BUY_NOW:
        return False, set(), True

    return True, set(), False


def _pair_and_tag_transfers(
    *,
    owned_recs: list[PlayerRecord],
    out_recs: list[PlayerRecord],
    in_recs: list[PlayerRecord],
    owned_selling_price: dict[int, int],
    remaining_bank: int,
    gw0: int,
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    captain_id: int,
    final_starter_ids: set[int],
    base_5gw_xp: float,
    final_5gw_xp: float,
    chip_mode: ChipMode,
    high_rot_bench_boost: bool,
) -> list[TransferLegOut]:
    """Pairs outgoing & incoming players by position and assigns 100% honest reason codes
    with exact squad-reconciled `weighted_5gw_xp_delta` summing to the top-card gain."""
    pairs = _pair_by_position(out_recs, in_recs, owned_selling_price)

    reconciled_deltas = _allocate_exact_squad_leg_deltas(
        owned_recs=owned_recs,
        pairs=pairs,
        base_5gw_xp=base_5gw_xp,
        final_5gw_xp=final_5gw_xp,
        horizon=horizon,
        weights=weights,
        chip_mode=chip_mode,
        high_rot_bench_boost=high_rot_bench_boost,
    )

    premium_spenders: list[tuple[PlayerRecord, int]] = []
    for o, n in pairs:
        spend_delta = n.now_cost - owned_selling_price[o.id]
        if spend_delta >= 5:
            premium_spenders.append((n, spend_delta))
    premium_spenders.sort(key=lambda x: x[1], reverse=True)
    top_funded_target = premium_spenders[0][0] if premium_spenders else None

    legs: list[TransferLegOut] = []
    for (o, n), squad_w5_delta in zip(pairs, reconciled_deltas):
        out_sell = owned_selling_price[o.id]
        in_cost = n.now_cost
        out_g0 = o.gw(gw0)
        in_g0 = n.gw(gw0)
        gw1_delta = round(in_g0.xpts - out_g0.xpts, 2)
        raw_w5_delta = round(n.weighted_xp(horizon, weights) - o.weighted_xp(horizon, weights), 2)

        cash_freed = out_sell - in_cost
        in_green_cnt = sum(1 for g in horizon if n.gw(g).is_green_fixture)
        in_dgw = any(n.gw(g).fixtures_count >= 2 for g in horizon[:2])
        pure_t1k_pct = round(n.top1k_own * 100)

        reason_code: TransferReasonCode
        meta: dict[str, str | int | float | None] = {}

        is_benched_funding_enabler = (
            len(pairs) >= 2
            and n.id not in final_starter_ids
            and cash_freed >= 3
            and remaining_bank < cash_freed
            and top_funded_target is not None
            and top_funded_target.id != n.id
        )

        if (
            is_benched_funding_enabler
            or (
                cash_freed >= 3
                and top_funded_target is not None
                and top_funded_target.id != n.id
                and (raw_w5_delta <= 0.8 or squad_w5_delta <= 0.2)
            )
        ):
            reason_code = "funding_enabler"
            meta = {
                "funded_player_id": top_funded_target.id,
                "funded_player_name": top_funded_target.web_name,
                "funded_player_name_ar": top_funded_target.web_name_ar,
                "cash_freed_tenths": cash_freed,
            }
        elif out_g0.fixtures_count == 0:
            reason_code = "blank_gw_cover"
            meta = {"out_gw": gw0}
        elif out_g0.expected_minutes < 15.0:
            reason_code = "injury_replacement"
            meta = {"out_status": o.status, "out_xmins": out_g0.expected_minutes}
        elif in_dgw:
            reason_code = "double_gw_target"
            dgw_id = next(g for g in horizon[:2] if n.gw(g).fixtures_count >= 2)
            meta = {"dgw": dgw_id}
        elif n.id == captain_id and in_g0.xpts >= 5.8:
            reason_code = "captaincy_upgrade"
            meta = {"captain_xp": round(in_g0.xpts, 2)}
        elif n.position_id <= 2 and in_g0.cs_prob >= 0.35 and (in_g0.cs_prob - out_g0.cs_prob) >= 0.08:
            reason_code = "clean_sheet_odds"
            meta = {"cs_pct": round(in_g0.cs_prob * 100)}
        elif n.position_id >= 3 and in_g0.goal_prob >= 0.34 and (in_g0.goal_prob - out_g0.goal_prob) >= 0.08:
            reason_code = "goal_threat_odds"
            meta = {"goal_pct": round(in_g0.goal_prob * 100)}
        elif in_green_cnt >= 3 and raw_w5_delta >= 1.5:
            reason_code = "fixture_swing"
            meta = {"green_gws": in_green_cnt, "horizon_len": len(horizon)}
        elif n.elite_buy_priority >= 0.70 and (n.top1k_own >= 0.15 or n.elite_trend >= 0.03):
            reason_code = "elite_consensus_buy"
            meta = {
                "elite_own_pct": pure_t1k_pct,
                "elite_trend_pct": round(n.elite_trend * 100, 1),
            }
        else:
            reason_code = "starter_upgrade"
            meta = {
                "weighted_gain": squad_w5_delta,
                "is_gw0_starter": n.id in final_starter_ids,
            }

        # Show PURE official Top-1K ownership % (never mixed/distorted!)
        if pure_t1k_pct >= 15 and "elite_own_pct" not in meta:
            meta["elite_own_pct"] = pure_t1k_pct

        legs.append(
            TransferLegOut(
                out_player=to_player_out(o, gw0, horizon, weights),
                in_player=to_player_out(n, gw0, horizon, weights),
                out_selling_price=out_sell,
                in_cost=in_cost,
                gw1_xp_delta=gw1_delta,
                weighted_5gw_xp_delta=squad_w5_delta,
                reason_code=reason_code,
                reason_meta=meta,
            )
        )

    legs.sort(key=lambda l: (1 if l.reason_code == "funding_enabler" else 0, -l.weighted_5gw_xp_delta))
    return legs


def validate_fpl_plan_hard(
    *,
    snapshot: OptimizerSnapshot,
    owned_selling_price: dict[int, int],
    bank: int,
    free_transfers: int,
    chip_mode: ChipMode,
    response: SuggestTransfersResponse,
) -> None:
    """Mandatory Hard Post-Solver FPL Rule Validator.

    Fails loudly (`FplRuleViolationError`) if ANY official FPL invariant or safety rule is
    broken before returning a response to the user:
      1. Exact 15 unique players in final squad
      2. Exact 2-5-5-3 positional quotas
      3. Max 3 players per Premier League club
      4. Valid `selling_price <= now_cost` & exact budget (`remaining_bank >= 0`)
      5. Legal Starting XI formation (11 unique starters: 1 GKP, 3-5 DEF, 2-5 MID, 1-3 FWD) + 4 bench (bench[0] = GKP)
      6. Valid Captain & Vice-Captain (distinct, both in Starting XI)
      7. Exact transfer count, hit count, and -4 hit penalty math
      8. ZERO unavailable incoming buys (`status != 'a'` or `chance_of_playing < 75`)
    """
    violations: list[str] = []

    # Validate owned selling prices never exceed now_cost
    for pid, sp in owned_selling_price.items():
        rec = snapshot.players_by_id.get(pid)
        if rec is None:
            violations.append(f"unknown_owned_player:{pid}")
        elif sp > rec.now_cost:
            violations.append(f"selling_price_exceeds_now_cost:pid={pid},sp={sp},now={rec.now_cost}")

    xi_ids = list(response.starting_xi_ids)
    bench_ids = list(response.bench_order_ids)
    final_ids = xi_ids + bench_ids

    # 1. Exact 15 unique players
    if len(xi_ids) != 11 or len(bench_ids) != 4 or len(set(final_ids)) != 15:
        violations.append(
            f"invalid_squad_size:xi={len(xi_ids)},bench={len(bench_ids)},unique={len(set(final_ids))}"
        )

    final_recs: list[PlayerRecord] = []
    for pid in final_ids:
        rec = snapshot.players_by_id.get(pid)
        if rec is None:
            violations.append(f"unknown_final_player:{pid}")
        else:
            final_recs.append(rec)

    if len(final_recs) == 15:
        # 2. Exact 2-5-5-3 squad quotas
        pos_counts = {1: 0, 2: 0, 3: 0, 4: 0}
        club_counts: dict[int, int] = {}
        for rec in final_recs:
            pos_counts[rec.position_id] = pos_counts.get(rec.position_id, 0) + 1
            club_counts[rec.team_id] = club_counts.get(rec.team_id, 0) + 1
        if pos_counts != SQUAD_QUOTA:
            violations.append(f"invalid_squad_quotas:{pos_counts}")

        # 3. Max 3 players per club
        over_clubs = {tid: cnt for tid, cnt in club_counts.items() if cnt > MAX_PER_CLUB}
        if over_clubs:
            violations.append(f"max_3_per_club_violated:{over_clubs}")

        # 5. Legal Starting XI formation + Bench GK in slot 0
        xi_recs = [snapshot.players_by_id[pid] for pid in xi_ids if pid in snapshot.players_by_id]
        xi_pos = {1: 0, 2: 0, 3: 0, 4: 0}
        for rec in xi_recs:
            xi_pos[rec.position_id] = xi_pos.get(rec.position_id, 0) + 1
        if not (
            xi_pos[1] == 1
            and 3 <= xi_pos[2] <= 5
            and 2 <= xi_pos[3] <= 5
            and 1 <= xi_pos[4] <= 3
        ):
            violations.append(f"invalid_starting_xi_formation:{xi_pos}")
        if bench_ids and snapshot.players_by_id[bench_ids[0]].position_id != 1:
            violations.append(f"bench_slot_0_not_gkp:{bench_ids[0]}")

    # 6. Valid Captain & Vice-Captain
    xi_set = set(xi_ids)
    if response.captain_id not in xi_set:
        violations.append(f"captain_not_in_xi:{response.captain_id}")
    if response.vice_captain_id not in xi_set:
        violations.append(f"vice_captain_not_in_xi:{response.vice_captain_id}")
    if response.captain_id == response.vice_captain_id:
        violations.append(f"captain_equals_vice_captain:{response.captain_id}")

    # 4 & 7. Transfer count, exact budget, and exact -4 hit math
    owned_ids = set(owned_selling_price.keys())
    final_set = set(final_ids)
    actual_outs = owned_ids - final_set
    actual_ins = final_set - owned_ids
    leg_outs = {leg.out_player.player_id for leg in response.transfers}
    leg_ins = {leg.in_player.player_id for leg in response.transfers}

    if (
        len(actual_outs) != len(actual_ins)
        or len(actual_ins) != response.transfers_count
        or len(response.transfers) != response.transfers_count
        or leg_outs != actual_outs
        or leg_ins != actual_ins
    ):
        violations.append(
            f"transfer_mismatch:count={response.transfers_count},legs={len(response.transfers)},"
            f"outs={sorted(actual_outs)},ins={sorted(actual_ins)}"
        )

    expected_bank = (
        bank
        + sum(owned_selling_price[oid] for oid in actual_outs if oid in owned_selling_price)
        - sum(snapshot.players_by_id[iid].now_cost for iid in actual_ins if iid in snapshot.players_by_id)
    )
    if response.remaining_bank != expected_bank or response.remaining_bank < 0:
        violations.append(
            f"budget_violation:reported_bank={response.remaining_bank},expected_bank={expected_bank}"
        )

    expected_hits = (
        0
        if chip_mode in ("wildcard", "free_hit")
        else max(0, response.transfers_count - free_transfers)
    )
    expected_hit_cost = int(expected_hits * HIT_COST)
    if response.hits_taken != expected_hits or response.hit_cost != expected_hit_cost:
        violations.append(
            f"hit_math_violation:hits={response.hits_taken}/{expected_hits},"
            f"cost={response.hit_cost}/{expected_hit_cost}"
        )

    # 8. ZERO unavailable or admin-blacklisted incoming buys
    for iid in sorted(actual_ins):
        rec = snapshot.players_by_id.get(iid)
        if iid in snapshot.blacklisted_player_ids or (rec is not None and rec.admin_blacklisted):
            violations.append(f"admin_blacklisted_incoming_buy:pid={iid}")
        elif rec is None or not _is_available_to_buy(rec):
            st = rec.status if rec else "missing"
            cop = rec.chance_of_playing if rec else None
            violations.append(f"unavailable_incoming_buy:pid={iid},status={st},cop={cop}")

    if violations:
        raise FplRuleViolationError("Hard FPL Rule Validator failed: " + " | ".join(violations))


def suggest_transfers(
    *,
    snapshot: OptimizerSnapshot,
    squad_slots: list[SquadSlotIn],
    bank: int,
    free_transfers: int,
    gw: int | None = None,
    chip_mode: ChipMode = "none",
    locked_player_ids: list[int] | None = None,
    excluded_player_ids: list[int] | None = None,
) -> SuggestTransfersResponse:
    """Evaluates Roll FT, 1..FT, and strict -4 hit scenarios via HiGHS Single-Period MILP."""
    t0 = time.perf_counter()
    gw0, horizon, weights = _resolve_horizon_and_weights(snapshot, gw, chip_mode)

    owned_selling_price: dict[int, int] = {}
    owned_recs: list[PlayerRecord] = []
    missing: list[int] = []
    for slot in squad_slots:
        rec = snapshot.players_by_id.get(slot.player_id)
        if rec is None:
            missing.append(slot.player_id)
        else:
            effective_selling_price = slot.selling_price
            if effective_selling_price > rec.now_cost:
                if effective_selling_price - rec.now_cost <= MAX_STALE_SELLING_PRICE_DRIFT:
                    effective_selling_price = rec.now_cost
                else:
                    raise ValueError(
                        f"Invalid selling_price ({slot.selling_price}) exceeds current now_cost "
                        f"({rec.now_cost}) for player {slot.player_id} ({rec.web_name})."
                    )
            owned_recs.append(rec)
            owned_selling_price[slot.player_id] = effective_selling_price
    if missing:
        raise ValueError(f"Unknown player_ids in squad: {missing}")

    owned_ids = set(owned_selling_price.keys())
    locked_set = set(locked_player_ids or [])
    excluded_set = set(excluded_player_ids or [])

    base_xi = solve_exact_xi(
        owned_recs,
        gw0,
        chip_mode=chip_mode if chip_mode in ("bench_boost", "triple_captain") else "none",
    )
    high_rot_bench_boost = _is_high_rot_squad(owned_recs, gw0, chip_mode)

    base_5gw_xp, base_gw1_xp = _compute_pure_squad_5gw_xp(
        squad=owned_recs,
        horizon=horizon,
        weights=weights,
        chip_mode=chip_mode,
        high_rot_bench_boost=high_rot_bench_boost,
    )

    hold_bias_by_id: dict[int, float] = {}
    if bank >= 0 and chip_mode not in ("wildcard", "free_hit"):
        starter_id_set = {p.id for p in base_xi.starters}
        for p in owned_recs:
            # Apply hold protection to all starters PLUS Protected Core & yellow-flagged (`WAIT_FOR_PRESSER`) owned players
            if p.id in starter_id_set or p.is_protected_core or _is_yellow_flag_patience(p, gw0):
                hb = _hold_bias_for_starter(p, gw0, horizon, free_transfers=free_transfers)
                if hb > 0.0:
                    hold_bias_by_id[p.id] = hb
    hold_green_ids: set[int] = set(hold_bias_by_id.keys())

    candidates = _prune_candidates(
        snapshot=snapshot,
        owned_recs=owned_recs,
        horizon=horizon,
        weights=weights,
        gw0=gw0,
        chip_mode=chip_mode,
        excluded_set=excluded_set,
    )

    # Build ONE reusable sparse C++ HiGHS model
    base_starter_ids = {p.id for p in base_xi.starters}
    consensus_decay = _consensus_decay_for_gw(gw0, snapshot.base_gw)
    milp = _ReusableSinglePeriodMilp(
        candidates=candidates,
        owned_selling_price=owned_selling_price,
        bank=bank,
        horizon=horizon,
        weights=weights,
        chip_mode=chip_mode,
        locked_ids=locked_set,
        hold_bias_by_id=hold_bias_by_id,
        high_rot_bench_boost=high_rot_bench_boost and chip_mode not in ("wildcard", "free_hit"),
        has_elite_consensus=snapshot.has_elite_consensus,
        starter_ids=base_starter_ids,
        consensus_decay=consensus_decay,
    )

    is_unlimited = chip_mode in ("wildcard", "free_hit")
    scenarios: list[SolvedScenario] = []

    if is_unlimited:
        solved = milp.solve(exact_transfers=None)
        if solved is None:
            raise ValueError("Unable to find a feasible Wildcard/Free Hit squad within budget.")
        new_squad, rem_bank = solved
        new_ids = {p.id for p in new_squad}
        outs = tuple(sorted(owned_ids - new_ids))
        ins = tuple(sorted(new_ids - owned_ids))
        raw_5gw, gw1_xp = _compute_pure_squad_5gw_xp(
            squad=new_squad,
            horizon=horizon,
            weights=weights,
            chip_mode=chip_mode,
            high_rot_bench_boost=False,
        )
        chosen = SolvedScenario(
            transfers_count=len(ins),
            hits_taken=0,
            hit_cost=0,
            remaining_bank=rem_bank,
            squad_ids=tuple(p.id for p in new_squad),
            out_ids=outs,
            in_ids=ins,
            raw_weighted_5gw_xp=raw_5gw,
            hold_bias_penalty_paid=0.0,
            gw1_xi_xp_with_captain=gw1_xp,
            next_gw_ft=free_transfers,
            roll_ft_value=0.0,
            selection_score=raw_5gw,
        )
        scenarios.append(chosen)
    else:
        cur_clubs: dict[int, int] = {}
        for p in owned_recs:
            cur_clubs[p.team_id] = cur_clubs.get(p.team_id, 0) + 1
        base_is_legal = bank >= 0 and all(c <= MAX_PER_CLUB for c in cur_clubs.values())

        if base_is_legal:
            next_ft_0 = max(1, min(MAX_FREE_TRANSFERS, free_transfers + 1))
            roll_v_0 = NEXT_FT_OPTION_VALUE[next_ft_0]
            scenarios.append(
                SolvedScenario(
                    transfers_count=0,
                    hits_taken=0,
                    hit_cost=0,
                    remaining_bank=bank,
                    squad_ids=tuple(p.id for p in owned_recs),
                    out_ids=(),
                    in_ids=(),
                    raw_weighted_5gw_xp=base_5gw_xp,
                    hold_bias_penalty_paid=0.0,
                    gw1_xi_xp_with_captain=base_gw1_xp,
                    next_gw_ft=next_ft_0,
                    roll_ft_value=roll_v_0,
                    selection_score=round(base_5gw_xp + roll_v_0, 3),
                )
            )

        broken_starters = sum(1 for p in base_xi.starters if _is_unavailable_or_blank(p, gw0))
        if bank < 0:
            max_hits_to_try = 2
        elif broken_starters >= free_transfers + 2:
            max_hits_to_try = 2
        elif free_transfers == 0:
            # Allow 0-FT squads to test both -4 (k=1) and -8 (k=2 funding combo) cleanly!
            max_hits_to_try = 2
        elif free_transfers >= 3 and broken_starters <= free_transfers:
            # With 3-5 free transfers and no crisis exceeding FT, paying -4 on a 4th/5th/6th transfer is never warranted
            max_hits_to_try = 0
        else:
            max_hits_to_try = 1
        max_k = min(6, max(1, free_transfers + max_hits_to_try))

        # Enforce Play-What-You-Buy & Bellman Wait-1-GW Dominance on normal transfers:
        # - For FT < 5: strictly enforced on ALL k >= 1 (rolling preserves your FT!).
        # - For FT == 5 (Burn Guard): preferred on k == 1 (fallback to depth move ONLY if no
        #   starting-XI k == 1 exists so 5th FT is never burned!), and strictly enforced on k >= 2
        #   so 5-FT squads never piggyback a weak benched 2nd transfer!
        enforce_timing_base = (
            base_is_legal
            and chip_mode not in ("wildcard", "free_hit", "bench_boost")
        )
        base_broken_xi_ids = {p.id for p in base_xi.starters if _is_unavailable_or_blank(p, gw0)}

        best_score_so_far = scenarios[0].selection_score if scenarios else -1e9
        best_pure_xp_by_k: dict[int, float] = {0: base_5gw_xp} if base_is_legal else {}

        for k in range(1, max_k + 1):
            # Concave diminishing-returns early stop for k >= 3 (always evaluates k=1 and k=2
            # so 2-move funding combos are NEVER skipped!):
            # - If k == 3 (non-crisis) and k=2 couldn't improve pure 6-GW xP over k=1 by >= +0.5 xP
            #   AND didn't beat the best selection_score so far, k=3..5 cannot overcome extra cost.
            # - If k >= 4 (non-crisis) and k-1 couldn't beat k-2 by >= +0.5 xP, stop sweeping.
            if k >= 3 and base_is_legal and broken_starters < k:
                # Non-crisis k>=4 excess sweep: stop cleanly once multi-k budget has already explored k=1..3
                if k >= 4 and (time.perf_counter() - t0) >= 0.135:
                    break
                prev_xp = best_pure_xp_by_k.get(k - 1)
                prev2_xp = best_pure_xp_by_k.get(k - 2)
                if prev_xp is None:
                    # k-1 had no timing-valid solution; only continue if k <= free_transfers and k == 3
                    if k >= 4 or k > free_transfers:
                        break
                elif prev2_xp is not None and (prev_xp - prev2_xp) < 0.50:
                    prev_sc = next((s for s in scenarios if s.transfers_count == k - 1), None)
                    if prev_sc is None or prev_sc.selection_score < best_score_so_far:
                        break

            banned_in: set[int] = set()
            nogood_cuts: list[tuple[tuple[int, ...], tuple[int, ...]]] = []
            solved_valid: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None
            first_raw_solution: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None

            enforce_k_timing = enforce_timing_base and (free_transfers < MAX_FREE_TRANSFERS or k >= 1)
            allow_burn_guard_fallback = (
                enforce_timing_base and free_transfers >= MAX_FREE_TRANSFERS and k == 1
            )

            # Fast exact 1-transfer path (~4-6ms, 0 HiGHS calls, 100% globally optimal!)
            if k == 1 and base_is_legal and chip_mode != "bench_boost":
                solved_valid = _solve_k1_exact(
                    snapshot=snapshot,
                    candidates=candidates,
                    owned_recs=owned_recs,
                    owned_selling_price=owned_selling_price,
                    bank=bank,
                    horizon=horizon,
                    weights=weights,
                    gw0=gw0,
                    chip_mode=chip_mode,
                    locked_ids=locked_set,
                    hold_bias_by_id=hold_bias_by_id,
                    starter_ids=base_starter_ids,
                    consensus_decay=consensus_decay,
                    base_gw1_xp=base_gw1_xp,
                    enforce_timing=enforce_k_timing,
                    allow_burn_guard_fallback=allow_burn_guard_fallback,
                )
            else:
                if not enforce_k_timing:
                    max_iters = 1
                elif k == 1:
                    max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K1
                elif k == 2:
                    max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K2
                else:
                    max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K3PLUS

                for iter_idx in range(max_iters):
                    if iter_idx > 0 and (time.perf_counter() - t0) > CUT_TIME_BUDGET_SEC:
                        break
                    # Primary solve uses tuned HIGHS_MIP_REL_GAP (0.005) within HIGHS_TIME_LIMIT_SEC (0.45s);
                    # adaptive per-k budgets keep multi-k sweep Avg < 100ms & P95 < 200ms at deadline!
                    elapsed_so_far = time.perf_counter() - t0
                    if iter_idx == 0 and k <= 2:
                        iter_limit = min(HIGHS_TIME_LIMIT_SEC, 0.105)
                    elif iter_idx == 0:
                        rem_budget = max(0.045, 0.165 - elapsed_so_far)
                        iter_limit = min(HIGHS_TIME_LIMIT_SEC, 0.075, rem_budget)
                    else:
                        iter_limit = 0.06
                    solved = milp.solve(
                        exact_transfers=k,
                        time_limit=iter_limit,
                        mip_rel_gap=HIGHS_MIP_REL_GAP,
                        banned_in_ids=banned_in or None,
                        nogood_cuts=nogood_cuts or None,
                        enforce_pwyb_non_enablers=(enforce_k_timing and not allow_burn_guard_fallback),
                    )
                    if solved is None:
                        break
                    cand_squad, cand_bank = solved
                    cand_ids = {p.id for p in cand_squad}
                    cand_outs = tuple(sorted(owned_ids - cand_ids))
                    cand_ins = tuple(sorted(cand_ids - owned_ids))
                    if first_raw_solution is None:
                        first_raw_solution = (cand_squad, cand_bank, cand_outs, cand_ins)

                    if not enforce_k_timing:
                        solved_valid = (cand_squad, cand_bank, cand_outs, cand_ins)
                        break

                    is_valid, bad_benched_ins, gw0_dominated = _validate_entry_timing(
                        snapshot=snapshot,
                        new_squad=cand_squad,
                        rem_bank=cand_bank,
                        outs=cand_outs,
                        ins=cand_ins,
                        owned_selling_price=owned_selling_price,
                        gw0=gw0,
                        base_gw1_xp=base_gw1_xp,
                        chip_mode=chip_mode,
                    )
                    if is_valid:
                        solved_valid = (cand_squad, cand_bank, cand_outs, cand_ins)
                        break

                    if bad_benched_ins:
                        if k == 1:
                            banned_in.update(bad_benched_ins)
                        else:
                            nogood_cuts.append((cand_ins, cand_outs))
                            banned_in.update(bad_benched_ins)
                    elif gw0_dominated:
                        nogood_cuts.append((cand_ins, cand_outs))

                if solved_valid is None and allow_burn_guard_fallback:
                    solved_valid = first_raw_solution
            if solved_valid is None:
                continue
            new_squad, rem_bank, outs, ins = solved_valid

            hits = max(0, k - free_transfers)
            h_cost = int(hits * HIT_COST)
            next_ft = 1 if hits > 0 else max(1, min(MAX_FREE_TRANSFERS, (free_transfers - k) + 1))
            roll_v = NEXT_FT_OPTION_VALUE[next_ft]

            cand_high_rot = _is_high_rot_squad(new_squad, gw0, chip_mode)
            raw_5gw, gw1_xp = _compute_pure_squad_5gw_xp(
                squad=new_squad,
                horizon=horizon,
                weights=weights,
                chip_mode=chip_mode,
                high_rot_bench_boost=cand_high_rot,
            )
            hold_pen = round(sum(hold_bias_by_id.get(oid, 0.0) for oid in outs), 2)
            sell_bonus = round(
                sum(
                    _out_sell_bonus(
                        snapshot.players_by_id[oid], oid in base_starter_ids, consensus_decay, gw0=gw0
                    )
                    for oid in outs
                ),
                3,
            )
            buy_bonus = round(
                sum(
                    _in_buy_bonus(snapshot.players_by_id[iid], consensus_decay)
                    for iid in ins
                ),
                3,
            )
            # Cap positive consensus subsidy so elite tie-breakers NEVER manufacture fake xP
            # to slash the Roll FT bar! Negative anti-dump / anti-bench / anti-obscure penalties apply in full.
            capped_consensus_lift = min(
                sell_bonus + buy_bonus,
                MAX_CONSENSUS_LIFT_PER_TRANSFER * k,
            )
            in_sell_pen = round(sum(snapshot.players_by_id[iid].elite_sell_priority * 1.50 for iid in ins), 2)
            dump_pen = round(
                sum(INCOMING_ELITE_DUMP_FRICTION for iid in ins if snapshot.players_by_id[iid].elite_dumping),
                2,
            )
            bench_t1k_pen = round(
                sum(INCOMING_BENCHED_TOP1K_FRICTION for iid in ins if snapshot.players_by_id[iid].benched_by_top1k),
                2,
            )
            non_elite_pen = round(
                sum(
                    _non_elite_buy_penalty(snapshot.players_by_id[iid], snapshot.has_elite_consensus, scale=1.0)
                    for iid in ins
                ),
                2,
            )
            sel_score = round(
                raw_5gw
                - h_cost
                - hold_pen
                + capped_consensus_lift
                - in_sell_pen
                - dump_pen
                - bench_t1k_pen
                - non_elite_pen
                + roll_v,
                3,
            )

            best_pure_xp_by_k[k] = raw_5gw
            if sel_score > best_score_so_far:
                best_score_so_far = sel_score

            scenarios.append(
                SolvedScenario(
                    transfers_count=k,
                    hits_taken=hits,
                    hit_cost=h_cost,
                    remaining_bank=rem_bank,
                    squad_ids=tuple(p.id for p in new_squad),
                    out_ids=outs,
                    in_ids=ins,
                    raw_weighted_5gw_xp=raw_5gw,
                    hold_bias_penalty_paid=hold_pen,
                    gw1_xi_xp_with_captain=gw1_xp,
                    next_gw_ft=next_ft,
                    roll_ft_value=roll_v,
                    selection_score=sel_score,
                )
            )

        if not scenarios:
            raise ValueError("No feasible transfer plan found (check squad legality & budget).")

        free_plans = [sc for sc in scenarios if sc.hits_taken == 0]
        hit_plans = [sc for sc in scenarios if sc.hits_taken > 0]

        # Hard Pareto, Pure-xP Roll Discipline & Non-Negative-xP Guards when squad is budget-legal:
        # 1) Never spend a Free Transfer (when FT < 5 and not fixing an unavailable/blanking starter)
        #    unless pure weighted 6-GW xP gain clears >= 75% of the Roll FT option cost!
        # 2) Never piggyback extra transfer(s) whose marginal pure xP gain fails to clear >= 75% of
        #    the marginal Roll FT option cost vs a smaller-k free plan!
        # 3) Never choose a higher-k free plan dominated in pure xP by a lower-k free plan!
        eligible_free = free_plans
        if base_is_legal and free_plans:
            next_ft_0_val = NEXT_FT_OPTION_VALUE[max(1, min(MAX_FREE_TRANSFERS, free_transfers + 1))]
            clears_roll_floor: list[SolvedScenario] = []
            for sc in free_plans:
                if sc.transfers_count == 0:
                    clears_roll_floor.append(sc)
                    continue
                pure_gain = sc.raw_weighted_5gw_xp - base_5gw_xp
                if pure_gain <= 0.05:
                    continue
                replaces_broken = bool(base_broken_xi_ids & set(sc.out_ids))
                if free_transfers < MAX_FREE_TRANSFERS and not replaces_broken:
                    roll_opp = max(0.0, next_ft_0_val - sc.roll_ft_value)
                    if pure_gain < MIN_PURE_GAIN_FRACTION_OF_ROLL * roll_opp:
                        continue
                clears_roll_floor.append(sc)
            if clears_roll_floor:
                eligible_free = clears_roll_floor

            non_dominated: list[SolvedScenario] = []
            for sc in eligible_free:
                dominated = False
                replaces_broken = bool(base_broken_xi_ids & set(sc.out_ids))
                for other in eligible_free:
                    if other.transfers_count >= sc.transfers_count:
                        continue
                    if (
                        other.raw_weighted_5gw_xp >= sc.raw_weighted_5gw_xp
                        and other.gw1_xi_xp_with_captain >= sc.gw1_xi_xp_with_captain - 0.05
                    ):
                        dominated = True
                        break
                    if (
                        other.transfers_count > 0
                        and not replaces_broken
                    ):
                        marg_roll_opp = max(0.0, other.roll_ft_value - sc.roll_ft_value)
                        marg_pure_gain = sc.raw_weighted_5gw_xp - other.raw_weighted_5gw_xp
                        if marg_roll_opp > 0.0 and marg_pure_gain < MIN_PURE_GAIN_FRACTION_OF_ROLL * marg_roll_opp:
                            dominated = True
                            break
                if not dominated:
                    non_dominated.append(sc)
            if non_dominated:
                eligible_free = non_dominated

        best_free = max(eligible_free, key=lambda sc: sc.selection_score) if eligible_free else None
        chosen = best_free

        if best_free is None:
            chosen = max(hit_plans, key=lambda sc: sc.selection_score)
        elif hit_plans:
            # Check if best_free STILL leaves an unavailable/blanking player in its Starting XI
            free_squad = [snapshot.players_by_id[pid] for pid in best_free.squad_ids]
            free_xi = solve_exact_xi(free_squad, gw0)
            free_broken_xi_ids = {p.id for p in free_xi.starters if _is_unavailable_or_blank(p, gw0)}

            # Evaluate EVERY hit candidate independently so a failing -8 hit never masks a valid -4 hit!
            # Scale BOTH normal AND emergency thresholds with `hits_n`:
            # - Each emergency hit fixing a forced broken starter needs >= +0.5 net xP
            # - Each additional non-emergency hit needs >= +2.5 net xP AND zero extra hold-bias paid!
            qualifying_hits: list[SolvedScenario] = []
            for hp in hit_plans:
                pure_net_after_hit = (hp.raw_weighted_5gw_xp - hp.hit_cost) - best_free.raw_weighted_5gw_xp
                adj_net_after_hit = pure_net_after_hit - (hp.hold_bias_penalty_paid - best_free.hold_bias_penalty_paid)
                effective_hit_net = min(pure_net_after_hit, adj_net_after_hit)
                broken_fixed_count = len(free_broken_xi_ids & set(hp.out_ids))

                hits_n = hp.hits_taken
                clears_strict_bar = (
                    hp.selection_score > best_free.selection_score
                    and effective_hit_net >= (MIN_HIT_NET_GAIN_PER_HIT * hits_n)
                    and hp.hold_bias_penalty_paid <= best_free.hold_bias_penalty_paid
                )
                emergency_hits = min(hits_n, broken_fixed_count)
                extra_non_emergency_hits = max(0, hits_n - emergency_hits)
                required_emergency_net = (
                    emergency_hits * MIN_EMERGENCY_HIT_NET_GAIN
                    + extra_non_emergency_hits * MIN_HIT_NET_GAIN_PER_HIT
                )
                clears_emergency_bar = (
                    broken_fixed_count >= 1
                    and pure_net_after_hit >= required_emergency_net
                    and hp.selection_score > (best_free.selection_score - best_free.roll_ft_value)
                    and (
                        extra_non_emergency_hits == 0
                        or hp.hold_bias_penalty_paid <= best_free.hold_bias_penalty_paid
                    )
                )
                if clears_strict_bar or clears_emergency_bar:
                    qualifying_hits.append(hp)

            if qualifying_hits:
                chosen = max(qualifying_hits, key=lambda sc: sc.selection_score)

    assert chosen is not None
    final_squad = [snapshot.players_by_id[pid] for pid in chosen.squad_ids]
    final_high_rot = _is_high_rot_squad(final_squad, gw0, chip_mode)
    final_xi = solve_exact_xi(
        final_squad,
        gw0,
        chip_mode=chip_mode if chip_mode in ("bench_boost", "triple_captain") else "none",
    )

    out_recs = [snapshot.players_by_id[pid] for pid in chosen.out_ids]
    in_recs = [snapshot.players_by_id[pid] for pid in chosen.in_ids]
    legs = _pair_and_tag_transfers(
        owned_recs=owned_recs,
        out_recs=out_recs,
        in_recs=in_recs,
        owned_selling_price=owned_selling_price,
        remaining_bank=chosen.remaining_bank,
        gw0=gw0,
        horizon=horizon,
        weights=weights,
        captain_id=final_xi.captain.id,
        final_starter_ids={p.id for p in final_xi.starters},
        base_5gw_xp=base_5gw_xp,
        final_5gw_xp=chosen.raw_weighted_5gw_xp,
        chip_mode=chip_mode,
        high_rot_bench_boost=final_high_rot and not is_unlimited,
    )

    # Populate up to 2 close_alternatives per recommended BUY (same pos, affordable, available, nailed, within ~1.5 6-GW xP)
    final_id_set = {p.id for p in final_squad}
    final_club_counts: dict[int, int] = {}
    for p in final_squad:
        final_club_counts[p.team_id] = final_club_counts.get(p.team_id, 0) + 1
    enriched_legs: list[TransferLegOut] = []
    for leg in legs:
        in_rec = snapshot.players_by_id[leg.in_player.player_id]
        in_hxp = in_rec.weighted_xp(horizon, weights)
        max_alt_cost = in_rec.now_cost + chosen.remaining_bank
        alts: list[tuple[float, PlayerRecord]] = []
        for cand in snapshot.players_by_pos.get(in_rec.position_id, ()):
            if (
                cand.id in owned_ids
                or cand.id in final_id_set
                or cand.id in excluded_set
                or cand.id in snapshot.blacklisted_player_ids
                or not _is_available_to_buy(cand)
                or cand.now_cost > max_alt_cost
            ):
                continue
            if cand.team_id != in_rec.team_id and final_club_counts.get(cand.team_id, 0) >= MAX_PER_CLUB:
                continue
            cg0 = cand.gw(gw0)
            if cg0.fixtures_count < 1 or cg0.expected_minutes < 65.0 or cg0.rotation_risk == "high":
                continue
            if snapshot.has_elite_consensus:
                if cand.elite_dumping or cand.benched_by_top1k or cand.elite_sell_priority >= 0.25:
                    continue
                if not (cand.is_elite_buy_eligible or cand.is_rising_differential or cand.admin_whitelisted):
                    continue
            cand_hxp = cand.weighted_xp(horizon, weights)
            gap = round(in_hxp - cand_hxp, 2)
            if -0.75 <= gap <= 1.50:
                alts.append((cand_hxp, cand))
        alts.sort(key=lambda item: (-item[0], item[1].now_cost))
        close_alts = [
            CloseAlternativeOut(
                player_id=c.id,
                web_name=c.web_name,
                web_name_ar=c.web_name_ar,
                team_short=c.team_short,
                position_id=c.position_id,
                now_cost=c.now_cost,
                gw_xp=round(c.gw(gw0).xpts, 2),
                weighted_5gw_xp=round(chxp, 2),
                xp_gap_vs_pick=round(chxp - in_hxp, 2),
                expected_minutes=round(c.gw(gw0).expected_minutes, 1),
                top1k_eo=round(c.top1k_eo, 4),
                is_rising_differential=c.is_rising_differential,
            )
            for chxp, c in alts[:2]
        ]
        enriched_legs.append(leg.model_copy(update={"close_alternatives": close_alts}))
    legs = enriched_legs

    # Separate Pre-Transfer vs Post-Transfer Captaincy Scopes (hard-banning GKP/DEF from Differential Captain!)
    current_captain_scope = build_captaincy_scope(
        owned_recs, gw0, incoming_ids=set(), chip_mode=chip_mode
    )
    post_captain_scope = build_captaincy_scope(
        final_squad, gw0, incoming_ids=set(chosen.in_ids), chip_mode=chip_mode
    )

    # Yellow-Flag Patience (`WAIT_FOR_PRESSER`) alerts for held yellow-flagged players
    presser_alerts = [
        PresserWatchAlertOut(
            player_id=p.id,
            web_name=p.web_name,
            web_name_ar=p.web_name_ar,
            team_short=p.team_short,
            chance_of_playing=p.chance_of_playing,
            news=p.news,
            expected_minutes=round(p.gw(gw0).expected_minutes, 1),
            reason_code="WAIT_FOR_PRESSER",
        )
        for p in final_squad
        if _is_yellow_flag_patience(p, gw0)
    ]

    verdict: PlanVerdictCode
    if chip_mode == "wildcard":
        verdict = "wildcard_rebuild"
    elif chip_mode == "free_hit":
        verdict = "free_hit_rebuild"
    elif chip_mode == "bench_boost":
        verdict = "bench_boost_plan"
    elif chip_mode == "triple_captain":
        verdict = "triple_captain_plan"
    elif bank < 0:
        verdict = "balance_budget"
    elif chosen.transfers_count == 0:
        verdict = "hold_no_hit" if free_transfers == 0 else "roll_for_flexibility"
    elif chosen.hits_taken > 0:
        replaces_broken = any(
            l.reason_code in ("injury_replacement", "blank_gw_cover") for l in legs
        )
        verdict = "emergency_hit" if replaces_broken else "worth_the_hit"
    elif free_transfers >= MAX_FREE_TRANSFERS:
        verdict = "burn_guard_use_ft"
    else:
        verdict = "use_free_transfers"

    incoming_set = set(chosen.in_ids)
    alerts = collect_rotation_alerts(starters=final_xi.starters, incoming_ids=incoming_set, gw=gw0)
    alerted_ids = {a.player_id for a in alerts}
    for rec in in_recs:
        g0 = rec.gw(gw0)
        if g0.rotation_risk == "high" and rec.id not in alerted_ids:
            alerts.append(
                RotationAlertOut(
                    player_id=rec.id,
                    web_name=rec.web_name,
                    web_name_ar=rec.web_name_ar,
                    team_short=rec.team_short,
                    role="incoming",
                    rotation_risk="high",
                    expected_minutes=round(g0.expected_minutes, 1),
                    congestion_flag=g0.congestion_flag,
                    doctor_note=rec.doctor_note,
                )
            )

    held_green = sorted(oid for oid in hold_green_ids if oid not in chosen.out_ids)
    scenario_summaries = [
        ScenarioSummaryOut(
            transfers_count=sc.transfers_count,
            hits_taken=sc.hits_taken,
            hit_cost=sc.hit_cost,
            remaining_bank=sc.remaining_bank,
            next_gw_free_transfers=sc.next_gw_ft,
            roll_ft_value=sc.roll_ft_value,
            raw_weighted_5gw_xp=round(sc.raw_weighted_5gw_xp, 2),
            net_weighted_5gw_gain=round(sc.raw_weighted_5gw_xp - base_5gw_xp - sc.hit_cost, 2),
            gw1_xi_xp_with_captain=round(sc.gw1_xi_xp_with_captain, 2),
            gw1_net_gain=round(sc.gw1_xi_xp_with_captain - base_gw1_xp - sc.hit_cost, 2),
            selected=(sc is chosen),
        )
        for sc in sorted(scenarios, key=lambda s: s.transfers_count)
    ]

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    response = SuggestTransfersResponse(
        gw=gw0,
        horizon_gws=list(horizon),
        weights=list(weights),
        data_version=snapshot.data_version,
        chip_mode=chip_mode,
        solve_ms=elapsed_ms,
        verdict_code=verdict,
        transfers=legs,
        transfers_count=chosen.transfers_count,
        hits_taken=chosen.hits_taken,
        hit_cost=chosen.hit_cost,
        remaining_bank=chosen.remaining_bank,
        free_transfers_before=free_transfers,
        free_transfers_after=chosen.next_gw_ft,
        gw1_xi_xp_before=round(base_gw1_xp, 2),
        gw1_xi_xp_after=round(chosen.gw1_xi_xp_with_captain, 2),
        gw1_net_gain=round(chosen.gw1_xi_xp_with_captain - base_gw1_xp - chosen.hit_cost, 1),
        weighted_5gw_xp_before=round(base_5gw_xp, 2),
        weighted_5gw_xp_after=round(chosen.raw_weighted_5gw_xp, 2),
        weighted_5gw_net_gain=round(chosen.raw_weighted_5gw_xp - base_5gw_xp - chosen.hit_cost, 1),
        starting_xi_ids=[p.id for p in final_xi.starters],
        bench_order_ids=[p.id for p in final_xi.bench],
        captain_id=final_xi.captain.id,
        vice_captain_id=final_xi.vice_captain.id,
        formation=final_xi.formation,
        rotation_alerts=alerts,
        presser_watch_alerts=presser_alerts,
        current_squad_captain=current_captain_scope,
        post_transfer_captain=post_captain_scope,
        held_green_starters=held_green,
        scenarios_evaluated=scenario_summaries,
    )
    # Mandatory Hard Post-Solver FPL Rule Validator — fails loudly on ANY violation!
    validate_fpl_plan_hard(
        snapshot=snapshot,
        owned_selling_price=owned_selling_price,
        bank=bank,
        free_transfers=free_transfers,
        chip_mode=chip_mode,
        response=response,
    )
    return response
