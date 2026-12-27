"""Strict Threshold Chip Strategy Engine (`POST /evaluate-chips`).

Defaults strictly to **SAVE** unless hard production thresholds are met:
- **Wildcard (`wildcard`):** Fresh optimal 5-GW WC squad beats best normal-transfer plan by
  `>= +22.0` weighted xP OR squad has `>= 4` injured/suspended/non-playing/blank/red-fixture problems.
- **Free Hit (`free_hit`):** Blank GW (`< 9` playing starters) OR 1-GW optimal FH squad beats
  current optimal GW+1 XI by `>= +18.0` xP.
- **Bench Boost (`bench_boost`):** ALL 4 bench players have `avg_mins_per_fixture >= 60` (or
  `expected_minutes >= 60`) AND total bench GW+1 `xP >= 16.5` (prioritizing Double GWs).
- **Triple Captain (`triple_captain`):** Double GW Captain (`fixtures_count >= 2`) has `>= 12.0` xP,
  OR late-season (`gw >= 34`) single-GW Captain has `>= 10.0` xP.
"""

from __future__ import annotations

import time
from typing import Literal

from ..schemas import (
    ChipCode,
    ChipEvaluationDetailOut,
    EvaluateChipsResponse,
    SquadSlotIn,
)
from ..store import OptimizerSnapshot, PlayerRecord
from .milp_transfers import suggest_transfers
from .xi_optimizer import solve_exact_xi

# Exact production thresholds
WC_XP_DELTA_THRESHOLD = 22.0
WC_PROBLEMS_THRESHOLD = 4

FH_MIN_PLAYING_STARTERS = 9
FH_XP_DELTA_THRESHOLD = 18.0

BB_MIN_BENCH_XMINS = 60.0
BB_XP_THRESHOLD = 16.5

TC_DGW_XP_THRESHOLD = 12.0
TC_LATE_SGW_GW = 34
TC_LATE_SGW_XP_THRESHOLD = 10.0


def _count_squad_problems(squad: list[PlayerRecord], gw: int, xi_starter_ids: set[int]) -> tuple[int, int, int]:
    """Counts serious squad problems across starters + top 2 outfield bench slots.

    Returns `(total_problems, broken_count, red_starter_count)`.
    A player is a problem if:
    - Starter or 1st/2nd sub is injured/suspended/non-playing (`expected_minutes < 20`) or blanking (`fixtures_count == 0`), OR
    - Starting XI member faces a Red fixture (`is_red_fixture == True`).
    """
    broken_count = 0
    red_starter_count = 0
    for rec in squad:
        g = rec.gw(gw)
        is_starter = rec.id in xi_starter_ids
        is_broken = g.fixtures_count == 0 or g.expected_minutes < 20.0
        if is_starter:
            if is_broken:
                broken_count += 1
            elif g.is_red_fixture:
                red_starter_count += 1
        else:
            # Count injured/suspended non-playing outfield bench only if it's a real issue (not cheap £4.0m 2nd GK)
            if rec.position_id != 1 and is_broken and rec.now_cost >= 45:
                broken_count += 1
    return broken_count + red_starter_count, broken_count, red_starter_count


def evaluate_chips(
    *,
    snapshot: OptimizerSnapshot,
    squad_slots: list[SquadSlotIn],
    bank: int,
    free_transfers: int,
    available_chips: list[ChipCode],
    gw: int | None = None,
) -> EvaluateChipsResponse:
    """Evaluates all 4 chips cleanly and defaults to `save` unless strict thresholds fire."""
    t0 = time.perf_counter()
    target_gw = gw if gw is not None else snapshot.base_gw
    avail_set = set(available_chips)

    squad: list[PlayerRecord] = []
    missing: list[int] = []
    for slot in squad_slots:
        rec = snapshot.players_by_id.get(slot.player_id)
        if rec is None:
            missing.append(slot.player_id)
        else:
            squad.append(rec)
    if missing:
        raise ValueError(f"Unknown player_ids in squad: {missing}")

    base_xi = solve_exact_xi(squad, target_gw)
    starter_ids = {p.id for p in base_xi.starters}
    problems_count, broken_count, red_starters = _count_squad_problems(squad, target_gw, starter_ids)

    evaluations: list[ChipEvaluationDetailOut] = []
    triggered_candidates: list[tuple[int, float, ChipCode, str]] = []

    # Only run normal transfer baseline if Wildcard is available (saves ~30ms when WC already used!)
    normal_plan_xp: float | None = None

    # ── 1. Wildcard (`wildcard`) ──
    wc_avail = "wildcard" in avail_set
    if wc_avail:
        wc_plan = suggest_transfers(
            snapshot=snapshot,
            squad_slots=squad_slots,
            bank=bank,
            free_transfers=free_transfers,
            gw=target_gw,
            chip_mode="wildcard",
        )
        # Scale Wildcard delta threshold proportionally when evaluating a 6-GW horizon vs 5-GW baseline
        weight_sum = sum(wc_plan.weights) if wc_plan.weights else 3.67
        wc_threshold = round(WC_XP_DELTA_THRESHOLD * (weight_sum / 3.67), 1) if len(wc_plan.weights) > 5 else WC_XP_DELTA_THRESHOLD
        wc_vs_base = round(wc_plan.weighted_5gw_xp_after - wc_plan.weighted_5gw_xp_before, 2)
        if wc_vs_base >= wc_threshold:
            normal_plan = suggest_transfers(
                snapshot=snapshot,
                squad_slots=squad_slots,
                bank=bank,
                free_transfers=free_transfers,
                gw=target_gw,
                chip_mode="none",
            )
            normal_plan_xp = normal_plan.weighted_5gw_xp_after - normal_plan.hit_cost
            wc_delta = round(wc_plan.weighted_5gw_xp_after - normal_plan_xp, 2)
        else:
            wc_delta = wc_vs_base
        wc_by_xp = wc_delta >= wc_threshold
        wc_by_crisis = problems_count >= WC_PROBLEMS_THRESHOLD
        wc_triggered = wc_by_xp or wc_by_crisis
        wc_reason = (
            "wc_xp_surge" if wc_by_xp else
            "wc_squad_crisis" if wc_by_crisis else
            "save_wc_below_threshold"
        )
        evaluations.append(
            ChipEvaluationDetailOut(
                chip="wildcard",
                available=True,
                triggered=wc_triggered,
                score_value=wc_delta,
                threshold=wc_threshold,
                reason_code=wc_reason,
                meta={
                    "wc_5gw_delta": wc_delta,
                    "problems_count": problems_count,
                    "broken_players": broken_count,
                    "red_starters": red_starters,
                    "wc_moves_count": wc_plan.transfers_count,
                },
            )
        )
        if wc_triggered:
            margin = max(wc_delta - wc_threshold, (problems_count - WC_PROBLEMS_THRESHOLD) * 4.0)
            triggered_candidates.append((2, margin, "wildcard", wc_reason))
    else:
        evaluations.append(
            ChipEvaluationDetailOut(
                chip="wildcard",
                available=False,
                triggered=False,
                score_value=0.0,
                threshold=WC_XP_DELTA_THRESHOLD,
                reason_code="chip_unavailable",
            )
        )

    # ── 2. Free Hit (`free_hit`) ──
    fh_avail = "free_hit" in avail_set
    if fh_avail:
        fh_plan = suggest_transfers(
            snapshot=snapshot,
            squad_slots=squad_slots,
            bank=bank,
            free_transfers=free_transfers,
            gw=target_gw,
            chip_mode="free_hit",
        )
        fh_delta = round(fh_plan.gw1_xi_xp_after - base_xi.total_with_captain_xp, 2)
        fh_by_bgw = base_xi.playing_starters_count < FH_MIN_PLAYING_STARTERS
        fh_by_xp = fh_delta >= FH_XP_DELTA_THRESHOLD
        fh_triggered = fh_by_bgw or fh_by_xp
        fh_reason = (
            "fh_blank_gw_crisis" if fh_by_bgw else
            "fh_ceiling_surge" if fh_by_xp else
            "save_fh_below_threshold"
        )
        evaluations.append(
            ChipEvaluationDetailOut(
                chip="free_hit",
                available=True,
                triggered=fh_triggered,
                score_value=fh_delta,
                threshold=FH_XP_DELTA_THRESHOLD,
                reason_code=fh_reason,
                meta={
                    "fh_gw1_delta": fh_delta,
                    "playing_starters": base_xi.playing_starters_count,
                    "min_playing_threshold": FH_MIN_PLAYING_STARTERS,
                    "fh_xi_xp": fh_plan.gw1_xi_xp_after,
                    "current_xi_xp": base_xi.total_with_captain_xp,
                },
            )
        )
        if fh_triggered:
            # Blank GW Free Hit gets top priority (priority=4) over Wildcard/BB/TC
            prio = 4 if fh_by_bgw else 2
            margin = max(fh_delta - FH_XP_DELTA_THRESHOLD, (FH_MIN_PLAYING_STARTERS - base_xi.playing_starters_count) * 6.0)
            triggered_candidates.append((prio, margin, "free_hit", fh_reason))
    else:
        evaluations.append(
            ChipEvaluationDetailOut(
                chip="free_hit",
                available=False,
                triggered=False,
                score_value=0.0,
                threshold=FH_XP_DELTA_THRESHOLD,
                reason_code="chip_unavailable",
            )
        )

    # ── 3. Bench Boost (`bench_boost`) ──
    bb_avail = "bench_boost" in avail_set
    bench_players = list(base_xi.bench)
    bench_min_xmins = (
        min(p.gw(target_gw).avg_mins_per_fixture for p in bench_players)
        if len(bench_players) == 4
        else 0.0
    )
    bench_dgw_count = sum(1 for p in bench_players if p.gw(target_gw).fixtures_count >= 2)
    bb_all_60 = len(bench_players) == 4 and all(
        p.gw(target_gw).avg_mins_per_fixture >= BB_MIN_BENCH_XMINS
        and p.gw(target_gw).fixtures_count >= 1
        for p in bench_players
    )
    bb_triggered = bb_avail and bb_all_60 and base_xi.bench_xp >= BB_XP_THRESHOLD
    bb_reason = (
        "chip_unavailable" if not bb_avail else
        ("bb_dgw_trigger" if bench_dgw_count >= 2 else "bb_high_bench_xp") if bb_triggered else
        "save_bb_bench_xmins_low" if not bb_all_60 else
        "save_bb_below_threshold"
    )
    evaluations.append(
        ChipEvaluationDetailOut(
            chip="bench_boost",
            available=bb_avail,
            triggered=bb_triggered,
            score_value=base_xi.bench_xp,
            threshold=BB_XP_THRESHOLD,
            reason_code=bb_reason,
            meta={
                "bench_gw1_xp": base_xi.bench_xp,
                "min_bench_xmins": round(bench_min_xmins, 1),
                "all_4_over_60_xmins": bb_all_60,
                "bench_dgw_players": bench_dgw_count,
            },
        )
    )
    if bb_triggered:
        prio = 3 if bench_dgw_count >= 2 else 2
        triggered_candidates.append((prio, base_xi.bench_xp - BB_XP_THRESHOLD, "bench_boost", bb_reason))

    # ── 4. Triple Captain (`triple_captain`) ──
    tc_avail = "triple_captain" in avail_set
    cap = base_xi.captain
    cap_g = cap.gw(target_gw)
    cap_is_dgw = cap_g.fixtures_count >= 2
    tc_dgw_ok = cap_is_dgw and cap_g.xpts >= TC_DGW_XP_THRESHOLD
    tc_late_sgw_ok = (not cap_is_dgw) and target_gw >= TC_LATE_SGW_GW and cap_g.xpts >= TC_LATE_SGW_XP_THRESHOLD
    tc_triggered = tc_avail and (tc_dgw_ok or tc_late_sgw_ok)
    tc_thresh = TC_DGW_XP_THRESHOLD if (cap_is_dgw or target_gw < TC_LATE_SGW_GW) else TC_LATE_SGW_XP_THRESHOLD
    tc_reason = (
        "chip_unavailable" if not tc_avail else
        "tc_dgw_captain_monster" if tc_dgw_ok else
        "tc_late_season_sgw_haul" if tc_late_sgw_ok else
        "save_tc_wait_for_dgw" if not cap_is_dgw else
        "save_tc_below_threshold"
    )
    evaluations.append(
        ChipEvaluationDetailOut(
            chip="triple_captain",
            available=tc_avail,
            triggered=tc_triggered,
            score_value=round(cap_g.xpts, 2),
            threshold=tc_thresh,
            reason_code=tc_reason,
            meta={
                "captain_id": cap.id,
                "captain_name": cap.web_name,
                "captain_xp": round(cap_g.xpts, 2),
                "captain_fixtures_count": cap_g.fixtures_count,
                "is_dgw": cap_is_dgw,
            },
        )
    )
    if tc_triggered:
        prio = 3 if cap_is_dgw else 1
        triggered_candidates.append((prio, cap_g.xpts - tc_thresh, "triple_captain", tc_reason))

    recommended: Literal["save", "wildcard", "free_hit", "bench_boost", "triple_captain"] = "save"
    final_reason = "save_chips_normal_gw"
    if triggered_candidates:
        triggered_candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)
        _, _, recommended, final_reason = triggered_candidates[0]

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return EvaluateChipsResponse(
        gw=target_gw,
        data_version=snapshot.data_version,
        solve_ms=elapsed_ms,
        recommended_chip=recommended,
        reason_code=final_reason,
        evaluations=evaluations,
    )
