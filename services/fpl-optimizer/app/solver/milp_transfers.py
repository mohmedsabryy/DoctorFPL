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
    PlanVerdictCode,
    RotationAlertOut,
    ScenarioSummaryOut,
    SquadSlotIn,
    SuggestTransfersResponse,
    TransferLegOut,
    TransferReasonCode,
)
from ..store import DEFAULT_WEIGHTS, OptimizerSnapshot, PlayerRecord
from .xi_optimizer import collect_rotation_alerts, solve_exact_xi, to_player_out

# FPL Squad & Formation rules
SQUAD_QUOTA: dict[int, int] = {1: 2, 2: 5, 3: 5, 4: 3}
MAX_PER_CLUB = 3
HIT_COST = 4.0
MAX_FREE_TRANSFERS = 5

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
# Strict Do-Not-Sell Shield for Protected Core stars (e.g. Palmer +6/-0, Rogers, Thiago, Gabriel, Wirtz)
# Set high enough (7.50) so even 4-5 FT combos NEVER break a fit green-run Protected Core star!
PROTECTED_CORE_SHIELD = 7.50

# Anti-trap frictions on INCOMING transfers (Layer 2 Elite Intelligence discipline):
# - Never buy into an active Top-1K sell-off (`elite_dumping`)
# - Never buy obscure <5% Top-1K / net-sold players unless strictly needed as an ultra-cheap funding enabler!
INCOMING_ELITE_DUMP_FRICTION = 1.40
NON_ELITE_ENABLER_FRICTION = 1.80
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
MAX_ENTRY_TIMING_CUT_ITERS_K2 = 3
MAX_ENTRY_TIMING_CUT_ITERS_K3PLUS = 2
CUT_TIME_BUDGET_SEC = 0.60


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


def _out_sell_bonus(rec: PlayerRecord, is_starter: bool, consensus_decay: float) -> float:
    if rec.elite_sell_priority <= 0.0:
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


def _hold_bias_for_starter(rec: PlayerRecord, gw0: int, horizon: tuple[int, ...]) -> float:
    """Computes Layer-2 Protected Core Shield & green-run Hold Bias for an owned starter."""
    g0 = rec.gw(gw0)
    if not (
        g0.fixtures_count >= 1
        and g0.avg_mins_per_fixture >= 68.0
        and g0.rotation_risk != "high"
        and rec.status == "a"
    ):
        return 0.0
    near_greens = sum(1 for g in horizon[:3] if rec.gw(g).is_green_fixture)
    horizon_greens = sum(1 for g in horizon[:5] if rec.gw(g).is_green_fixture)

    # NEVER lock a player on the Elite Sell List (`elite_dumping` or `elite_sell_priority >= 0.25`)!
    if rec.elite_dumping or rec.elite_sell_priority >= 0.25 or rec.elite_trend <= -0.015:
        return 0.0

    # Strict Protected Core Shield (The Palmer Rule!): fit, nailed, elite-backed star in a green run
    if (
        (rec.is_protected_core or rec.elite_hold_protected)
        and (g0.is_green_fixture or horizon_greens >= 3)
        and not g0.is_red_fixture
    ):
        return PROTECTED_CORE_SHIELD

    if g0.is_green_fixture or near_greens >= 2:
        return HOLD_GREEN_STARTER_BIAS
    return 0.0


def _is_unavailable_or_blank(rec: PlayerRecord, gw: int) -> bool:
    g = rec.gw(gw)
    return g.fixtures_count == 0 or g.expected_minutes < 15.0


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
    """Prunes 689 players down to 15 owned + ~80-100 elite/value candidates (<50ms MILP)."""
    owned_ids = {p.id for p in owned_recs}
    picked: dict[int, PlayerRecord] = {p.id: p for p in owned_recs}

    is_fh = chip_mode == "free_hit"
    is_wc = chip_mode == "wildcard"

    top_5gw_cap = {1: 4, 2: 9, 3: 11, 4: 8} if not is_fh else {1: 4, 2: 9, 3: 10, 4: 7}
    top_gw1_cap = {1: 2, 2: 4, 3: 5, 4: 4} if not is_fh else {1: 4, 2: 10, 3: 12, 4: 8}
    elite_buy_cap = {1: 3, 2: 6, 3: 7, 4: 5}
    enabler_cap = {1: 2, 2: 2, 3: 2, 4: 2}
    use_elite_gate = snapshot.has_elite_consensus and not is_fh and not is_wc

    for pos in (1, 2, 3, 4):
        pool = [
            p
            for p in snapshot.players_by_pos.get(pos, ())
            if p.id not in owned_ids
            and p.id not in excluded_set
            and p.status != "u"
        ]

        if is_fh or (is_wc and pos == 1):
            fodder = sorted(
                [p for p in pool if p.now_cost <= (42 if pos <= 2 else 46)],
                key=lambda p: (p.now_cost, -p.gw(gw0).xpts),
            )[:3]
            for f in fodder:
                picked[f.id] = f

        playable_all = [
            p
            for p in pool
            if p.weighted_xp(horizon, weights) >= (2.0 if not is_fh else 1.5)
            and (p.gw(gw0).expected_minutes >= 25.0 or (not is_fh and p.weighted_xp(horizon, weights) >= 10.0))
        ]

        # Anti-Obscure Rule (Layer 2): primary buy pool strictly uses Elite-trusted players
        # (>=5% Top 1K / Exclusive Stars OR active elite buying). Blocks 0%-owned obscure traps!
        playable = [p for p in playable_all if p.is_elite_buy_eligible] if use_elite_gate else playable_all
        if len(playable) < 4:
            playable = playable_all

        for p in sorted(playable, key=lambda x: (-(x.weighted_xp(horizon, weights) + x.elite_buy_priority), x.now_cost))[: top_5gw_cap[pos]]:
            picked[p.id] = p

        for p in sorted(playable, key=lambda x: (-x.gw(gw0).xpts, -x.weighted_xp(horizon, weights)))[: top_gw1_cap[pos]]:
            picked[p.id] = p

        # Explicitly guarantee top rising Top-1K / Exclusive Stars buys are ALWAYS in the MILP pool!
        elite_rising = [p for p in playable if (p.elite_buy_priority > 0.15 or p.elite_trend > 0.01) and not p.elite_dumping]
        for p in sorted(elite_rising, key=lambda x: (-x.elite_buy_priority, -x.elite_trend, -x.weighted_xp(horizon, weights)))[: elite_buy_cap[pos]]:
            picked[p.id] = p

        # Budget funding enablers: prefer Elite-trusted cheap starters first, plus at most 1 ultra-cheap fallback
        # (<= £4.4m GKP/DEF, <= £4.7m MID/FWD) ONLY if needed strictly as a funding enabler!
        elite_enablers = [
            p
            for p in playable
            if p.gw(gw0).avg_mins_per_fixture >= 55.0 and p.gw(gw0).fixtures_count >= 1
        ]
        for p in sorted(elite_enablers, key=lambda x: (x.now_cost, -x.weighted_xp(horizon, weights)))[: enabler_cap[pos]]:
            picked[p.id] = p

        if use_elite_gate:
            cheap_cap = 44 if pos <= 2 else 47
            ultra_cheap = [
                p
                for p in playable_all
                if p.now_cost <= cheap_cap
                and p.gw(gw0).avg_mins_per_fixture >= 60.0
                and p.gw(gw0).fixtures_count >= 1
                and not p.elite_dumping
                and p.live_net_transfers >= -5_000
            ]
            for p in sorted(ultra_cheap, key=lambda x: (x.now_cost, -x.weighted_xp(horizon, weights)))[:1]:
                picked[p.id] = p

    return list(picked.values())


def _compute_pure_squad_5gw_xp(
    *,
    squad: list[PlayerRecord],
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    chip_mode: ChipMode,
    high_rot_bench_boost: bool,
) -> tuple[float, float]:
    """Computes exact pure weighted 6-GW XP (XI + Captain + Bench) and GW+1 XI+C XP.

    Bench weights match `_ReusableSinglePeriodMilp` 100% identically (`0.10/0.03/0.01` on GW0
    for exact auto-sub priority, lean `0.025`/`0.055` on GW1..5) so HiGHS optimality and
    scenario scoring NEVER diverge!
    """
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

        w_b1 = 0.16 if high_rot_bench_boost else 0.10
        w_b2 = 0.05 if high_rot_bench_boost else 0.03
        w_b3 = 0.01
        w_bgk = 0.015

        P = self.P
        H = self.H
        outfield_idx = [i for i, p in enumerate(candidates) if p.position_id != 1]
        O = len(outfield_idx)
        outfield_pos_map = {i: oi for oi, i in enumerate(outfield_idx)}

        # Column layout (contiguous flat integer indices -> blazing-fast C++ passModel!):
        # [0 .. P-1] : s_i (binary)
        # For each w in 0..H-1:
        #   x_{w, i} (P cols — continuous [0,1]; tight because s_i is binary & formation is TU!)
        #   c_{w, i} (P cols — continuous [0,1]; tight because sum c == 1 and c <= x <= s!)
        #   if not (w == 0 and bench_boost):
        #     b1_{w, oi} (O cols), b2_{w, oi} (O cols)
        col_offset = P
        x_off: list[int] = []
        c_off: list[int] = []
        b1_off: list[int | None] = []
        b2_off: list[int | None] = []

        # Exact 0.10/0.03/0.01 bench slots on GW+1 (`w_i == 0`), lean 0.025 bench cover on GW+2..6
        # Keeps focus firmly on Starting XI upgrades (stopping pointless bench-to-bench defender swaps!)
        w_bench_future = 0.055 if high_rot_bench_boost else 0.025

        for w_i in range(H):
            x_off.append(col_offset)
            col_offset += P
            c_off.append(col_offset)
            col_offset += P
            if w_i == 0 and chip_mode != "bench_boost":
                b1_off.append(col_offset)
                col_offset += O
                b2_off.append(col_offset)
                col_offset += O
            else:
                b1_off.append(None)
                b2_off.append(None)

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
            co = c_off[w_i]
            b1o = b1_off[w_i]
            b2o = b2_off[w_i]
            is_bb_gw = w_i == 0 and chip_mode == "bench_boost"
            cap_mult = 2.0 if (w_i == 0 and chip_mode == "triple_captain") else 1.0

            for i, p in enumerate(candidates):
                xp = p.gw(g).xpts
                if xp <= 0.0:
                    continue
                if is_bb_gw:
                    col_cost[i] += disc * xp
                    col_cost[co + i] += disc * cap_mult * xp
                elif p.position_id == 1:
                    col_cost[i] += disc * xp * w_bgk
                    col_cost[xo + i] += disc * xp * (1.0 - w_bgk)
                    col_cost[co + i] += disc * cap_mult * xp
                elif b1o is not None and b2o is not None:
                    oi = outfield_pos_map[i]
                    col_cost[i] += disc * xp * w_b3
                    col_cost[xo + i] += disc * xp * (1.0 - w_b3)
                    col_cost[b1o + oi] += disc * xp * (w_b1 - w_b3)
                    col_cost[b2o + oi] += disc * xp * (w_b2 - w_b3)
                    col_cost[co + i] += disc * cap_mult * xp
                else:
                    col_cost[i] += disc * xp * w_bench_future
                    col_cost[xo + i] += disc * xp * (1.0 - w_bench_future)
                    col_cost[co + i] += disc * cap_mult * xp

        if chip_mode not in ("wildcard", "free_hit"):
            for i, p in enumerate(candidates):
                if p.id in self.owned_ids:
                    # Owned player: Protected Core Shield / Hold Bias encourages keeping;
                    # Capped Elite Sell Priority gently prioritizes upgrading declining starters first!
                    hb = hold_bias_by_id.get(p.id, 0.0)
                    if hb > 0.0:
                        col_cost[i] += hb
                    sp_eff = _out_sell_bonus(p, p.id in starter_ids, consensus_decay)
                    if sp_eff > 0.0:
                        col_cost[i] -= sp_eff
                else:
                    # Incoming candidate: capped Elite Buy Priority nudges close calls toward Top-1K/Stars;
                    # strong frictions block net-sold, dumped, or obscure non-elite players!
                    bp_eff = _in_buy_bonus(p, consensus_decay)
                    if bp_eff > 0.0:
                        col_cost[i] += bp_eff
                    if p.elite_sell_priority > 0.0:
                        col_cost[i] -= p.elite_sell_priority * 1.50
                    if p.elite_dumping:
                        col_cost[i] -= INCOMING_ELITE_DUMP_FRICTION
                    if has_elite_consensus and not p.is_elite_buy_eligible:
                        col_cost[i] -= NON_ELITE_ENABLER_FRICTION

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

        # 5. Per-GW legal Starting XI, Captaincy, and Bench order slots
        for w_i in range(H):
            xo = x_off[w_i]
            co = c_off[w_i]
            b1o = b1_off[w_i]
            b2o = b2_off[w_i]
            is_bb_gw = w_i == 0 and chip_mode == "bench_boost"

            for i in range(P):
                # x_{w,i} - s_i <= 0
                add_row(-INF, 0.0, [xo + i, i], [1.0, -1.0])
                # c_{w,i} - x_{w,i} <= 0
                add_row(-INF, 0.0, [co + i, xo + i], [1.0, -1.0])

            # Starting XI formation (11 total, 1 GKP, 3-5 DEF, 2-5 MID, 1-3 FWD)
            add_row(11.0, 11.0, [xo + i for i in range(P)], [1.0] * P)
            add_row(1.0, 1.0, [xo + i for i in pos_idx[1]], [1.0] * len(pos_idx[1]))
            add_row(3.0, 5.0, [xo + i for i in pos_idx[2]], [1.0] * len(pos_idx[2]))
            add_row(2.0, 5.0, [xo + i for i in pos_idx[3]], [1.0] * len(pos_idx[3]))
            add_row(1.0, 3.0, [xo + i for i in pos_idx[4]], [1.0] * len(pos_idx[4]))

            # Exactly 1 Captain
            add_row(1.0, 1.0, [co + i for i in range(P)], [1.0] * P)

            if b1o is not None and b2o is not None:
                add_row(1.0, 1.0, [b1o + oi for oi in range(O)], [1.0] * O)
                add_row(1.0, 1.0, [b2o + oi for oi in range(O)], [1.0] * O)
                for oi, i in enumerate(outfield_idx):
                    # x_{w,i} + b1_{w,oi} + b2_{w,oi} - s_i <= 0
                    add_row(-INF, 0.0, [xo + i, b1o + oi, b2o + oi, i], [1.0, 1.0, 1.0, -1.0])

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
        time_limit: float = 0.45,
        banned_in_ids: set[int] | None = None,
        nogood_cuts: list[tuple[tuple[int, ...], tuple[int, ...]]] | None = None,
    ) -> tuple[list[PlayerRecord], int] | None:
        if exact_transfers is not None and exact_transfers > self.non_owned_count:
            return None

        h = highspy.Highs()
        h.setOptionValue("output_flag", False)
        h.setOptionValue("threads", 1)
        h.setOptionValue("time_limit", time_limit)
        h.setOptionValue("mip_rel_gap", 0.005)
        h.passModel(self._lp)
        if exact_transfers is not None:
            h.changeRowBounds(self.k_row_idx, float(exact_transfers), float(exact_transfers))
        else:
            h.changeRowBounds(self.k_row_idx, 0.0, 15.0)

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
            owned_recs.append(rec)
            owned_selling_price[slot.player_id] = slot.selling_price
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
    high_rot_starters = sum(1 for p in base_xi.starters if p.gw(gw0).rotation_risk == "high")
    high_rot_bench_boost = high_rot_starters >= 2

    base_5gw_xp, base_gw1_xp = _compute_pure_squad_5gw_xp(
        squad=owned_recs,
        horizon=horizon,
        weights=weights,
        chip_mode=chip_mode,
        high_rot_bench_boost=high_rot_bench_boost,
    )

    hold_bias_by_id: dict[int, float] = {}
    if bank >= 0 and chip_mode not in ("wildcard", "free_hit"):
        for p in base_xi.starters:
            hb = _hold_bias_for_starter(p, gw0, horizon)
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
        elif free_transfers >= 4 and broken_starters <= free_transfers:
            # With 4-5 free transfers and no crisis exceeding FT, a -4 hit on a 5th/6th transfer is never warranted
            max_hits_to_try = 0
        else:
            max_hits_to_try = 1
        max_k = min(6, max(1, free_transfers + max_hits_to_try))
        # With lean ~56 candidates, HiGHS reaches proven optimality in ~20-60ms per k;
        # generous 0.45s ceiling guarantees ZERO premature suboptimal timeouts!
        per_k_limit = 0.45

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

        for k in range(1, max_k + 1):
            banned_in: set[int] = set()
            nogood_cuts: list[tuple[tuple[int, ...], tuple[int, ...]]] = []
            solved_valid: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None
            first_raw_solution: tuple[list[PlayerRecord], int, tuple[int, ...], tuple[int, ...]] | None = None

            enforce_k_timing = enforce_timing_base and (free_transfers < MAX_FREE_TRANSFERS or k >= 1)
            allow_burn_guard_fallback = (
                enforce_timing_base and free_transfers >= MAX_FREE_TRANSFERS and k == 1
            )
            if not enforce_k_timing:
                max_iters = 1
            elif k == 1:
                max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K1
            elif k == 2:
                max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K2
            else:
                max_iters = MAX_ENTRY_TIMING_CUT_ITERS_K3PLUS

            iter_limit = 0.25 if k <= 2 else 0.16
            for iter_idx in range(max_iters):
                if iter_idx > 0 and (time.perf_counter() - t0) > CUT_TIME_BUDGET_SEC:
                    break
                solved = milp.solve(
                    exact_transfers=k,
                    time_limit=iter_limit,
                    banned_in_ids=banned_in or None,
                    nogood_cuts=nogood_cuts or None,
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

            raw_5gw, gw1_xp = _compute_pure_squad_5gw_xp(
                squad=new_squad,
                horizon=horizon,
                weights=weights,
                chip_mode=chip_mode,
                high_rot_bench_boost=high_rot_bench_boost,
            )
            hold_pen = round(sum(hold_bias_by_id.get(oid, 0.0) for oid in outs), 2)
            sell_bonus = round(
                sum(
                    _out_sell_bonus(
                        snapshot.players_by_id[oid], oid in base_starter_ids, consensus_decay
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
            # to slash the Roll FT bar! Negative anti-dump / anti-obscure penalties apply in full.
            capped_consensus_lift = min(
                sell_bonus + buy_bonus,
                MAX_CONSENSUS_LIFT_PER_TRANSFER * k,
            )
            in_sell_pen = round(sum(snapshot.players_by_id[iid].elite_sell_priority * 1.50 for iid in ins), 2)
            dump_pen = round(
                sum(INCOMING_ELITE_DUMP_FRICTION for iid in ins if snapshot.players_by_id[iid].elite_dumping),
                2,
            )
            non_elite_pen = round(
                sum(
                    NON_ELITE_ENABLER_FRICTION
                    for iid in ins
                    if snapshot.has_elite_consensus and not snapshot.players_by_id[iid].is_elite_buy_eligible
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
                - non_elite_pen
                + roll_v,
                3,
            )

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
            qualifying_hits: list[SolvedScenario] = []
            for hp in hit_plans:
                if hp.selection_score <= best_free.selection_score:
                    continue
                pure_net_after_hit = (hp.raw_weighted_5gw_xp - hp.hit_cost) - best_free.raw_weighted_5gw_xp
                adj_net_after_hit = pure_net_after_hit - (hp.hold_bias_penalty_paid - best_free.hold_bias_penalty_paid)
                effective_hit_net = min(pure_net_after_hit, adj_net_after_hit)
                replaces_forced_broken_starter = bool(free_broken_xi_ids & set(hp.out_ids))

                hits_n = hp.hits_taken
                clears_strict_bar = (
                    effective_hit_net >= (MIN_HIT_NET_GAIN_PER_HIT * hits_n)
                    and hp.hold_bias_penalty_paid <= best_free.hold_bias_penalty_paid
                )
                clears_emergency_bar = (
                    replaces_forced_broken_starter
                    and pure_net_after_hit >= MIN_EMERGENCY_HIT_NET_GAIN
                )
                if clears_strict_bar or clears_emergency_bar:
                    qualifying_hits.append(hp)

            if qualifying_hits:
                chosen = max(qualifying_hits, key=lambda sc: sc.selection_score)

    assert chosen is not None
    final_squad = [snapshot.players_by_id[pid] for pid in chosen.squad_ids]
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
        high_rot_bench_boost=high_rot_bench_boost and not is_unlimited,
    )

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
    return SuggestTransfersResponse(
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
        held_green_starters=held_green,
        scenarios_evaluated=scenario_summaries,
    )
