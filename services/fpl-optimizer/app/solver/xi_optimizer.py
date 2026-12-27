"""Exact Starting XI, Captain, Vice-Captain & Bench Order Optimizer (`POST /optimize-xi`).

Enumerates all 8 legal FPL formations in `< 0.3ms`, maximizing GW+1 `xP` with clean
reliability tie-breakers and ordering the 3 outfield bench substitutes strictly by
expected return & playing reliability.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

from ..schemas import (
    OptimizeXiResponse,
    PlayerProjectionOut,
    RotationAlertOut,
    RotationRisk,
)
from ..store import DEFAULT_WEIGHTS, OptimizerSnapshot, PlayerRecord

# All 8 official FPL outfield formations: (DEF, MID, FWD) + 1 GKP = 11 starters
LEGAL_FORMATIONS: tuple[tuple[int, int, int], ...] = (
    (3, 4, 3),
    (3, 5, 2),
    (4, 3, 3),
    (4, 4, 2),
    (4, 5, 1),
    (5, 2, 3),
    (5, 3, 2),
    (5, 4, 1),
)

_RISK_PENALTY: dict[str, float] = {"low": 0.0, "medium": 0.02, "high": 0.06}


@dataclass(frozen=True)
class ExactXiResult:
    formation: str
    starters: tuple[PlayerRecord, ...]  # ordered by position (GKP, DEF, MID, FWD)
    bench: tuple[PlayerRecord, ...]  # [bench_gk, sub1, sub2, sub3]
    captain: PlayerRecord
    vice_captain: PlayerRecord
    xi_xp: float
    total_with_captain_xp: float
    bench_xp: float
    playing_starters_count: int


def to_player_out(
    rec: PlayerRecord,
    gw: int,
    horizon_gws: tuple[int, ...],
    weights: tuple[float, ...] = DEFAULT_WEIGHTS,
) -> PlayerProjectionOut:
    g = rec.gw(gw)
    risk: RotationRisk = g.rotation_risk if g.rotation_risk in ("low", "medium", "high") else "low"  # type: ignore[assignment]
    return PlayerProjectionOut(
        player_id=rec.id,
        web_name=rec.web_name,
        web_name_ar=rec.web_name_ar,
        team_id=rec.team_id,
        team_short=rec.team_short,
        position_id=rec.position_id,
        now_cost=rec.now_cost,
        gw_xp=round(g.xpts, 2),
        weighted_5gw_xp=round(rec.weighted_xp(horizon_gws, weights), 2),
        expected_minutes=round(g.expected_minutes, 1),
        fixtures_count=g.fixtures_count,
        rotation_risk=risk,
        is_green_fixture=g.is_green_fixture,
        congestion_flag=g.congestion_flag,
        doctor_note=rec.doctor_note,
    )


def collect_rotation_alerts(
    *,
    starters: tuple[PlayerRecord, ...] | list[PlayerRecord],
    incoming_ids: set[int],
    gw: int,
) -> list[RotationAlertOut]:
    """Flags every incoming transfer or kept starter with `rotation_risk == 'high'`."""
    alerts: list[RotationAlertOut] = []
    seen: set[int] = set()

    for rec in starters:
        g = rec.gw(gw)
        if g.rotation_risk == "high" and rec.id not in seen:
            seen.add(rec.id)
            alerts.append(
                RotationAlertOut(
                    player_id=rec.id,
                    web_name=rec.web_name,
                    web_name_ar=rec.web_name_ar,
                    team_short=rec.team_short,
                    role="incoming" if rec.id in incoming_ids else "kept_starter",
                    rotation_risk="high",
                    expected_minutes=round(g.expected_minutes, 1),
                    congestion_flag=g.congestion_flag,
                    doctor_note=rec.doctor_note,
                )
            )
    return alerts


def _starter_sort_key(rec: PlayerRecord, gw: int) -> tuple[float, float, float]:
    """Primary: exact GW+1 xP. Tiny tie-breakers: reliability & minutes."""
    g = rec.gw(gw)
    reliability = g.expected_minutes * 0.0005 - _RISK_PENALTY.get(g.rotation_risk, 0.0) * 0.05
    return (g.xpts, reliability, g.goal_prob)


def _captain_sort_key(rec: PlayerRecord, gw: int) -> tuple[float, float, float]:
    g = rec.gw(gw)
    # Primary: GW+1 xP; tie-break favors nailed low-risk attackers with high goal threat
    safety = (0.04 if g.rotation_risk == "low" else -0.05 if g.rotation_risk == "high" else 0.0)
    return (g.xpts + safety * 0.15, g.expected_minutes, g.goal_prob)


def _bench_outfield_sort_key(rec: PlayerRecord, gw: int) -> tuple[float, float]:
    """Orders outfield bench subs by expected return + minutes reliability."""
    g = rec.gw(gw)
    rel_bonus = (g.expected_minutes / 90.0) * 0.35 - _RISK_PENALTY.get(g.rotation_risk, 0.0) * 2.0
    if g.fixtures_count == 0 or g.expected_minutes <= 1.0:
        return (-10.0, g.xpts)
    return (g.xpts + rel_bonus, g.expected_minutes)


def solve_exact_xi(
    squad: list[PlayerRecord],
    gw: int,
    *,
    chip_mode: str = "none",
) -> ExactXiResult:
    """Finds the mathematically optimal Starting XI, Captain, Vice-Captain & Bench Order."""
    gkps = sorted([p for p in squad if p.position_id == 1], key=lambda p: _starter_sort_key(p, gw), reverse=True)
    defs = sorted([p for p in squad if p.position_id == 2], key=lambda p: _starter_sort_key(p, gw), reverse=True)
    mids = sorted([p for p in squad if p.position_id == 3], key=lambda p: _starter_sort_key(p, gw), reverse=True)
    fwds = sorted([p for p in squad if p.position_id == 4], key=lambda p: _starter_sort_key(p, gw), reverse=True)

    if len(gkps) < 1 or len(defs) < 3 or len(mids) < 2 or len(fwds) < 1:
        raise ValueError(
            f"Illegal squad positional counts: GKP={len(gkps)}, DEF={len(defs)}, MID={len(mids)}, FWD={len(fwds)}"
        )

    start_gk = gkps[0]
    bench_gks = gkps[1:]

    best_score = -1e9
    best_formation = "3-4-3"
    best_outfield: list[PlayerRecord] = []

    for d_n, m_n, f_n in LEGAL_FORMATIONS:
        if len(defs) < d_n or len(mids) < m_n or len(fwds) < f_n:
            continue
        cand = defs[:d_n] + mids[:m_n] + fwds[:f_n]
        xp_sum = sum(p.gw(gw).xpts for p in cand)
        # Tiny tie-break favors higher expected minutes & lower rotation risk
        tie = sum(
            p.gw(gw).expected_minutes * 0.0002 - _RISK_PENALTY.get(p.gw(gw).rotation_risk, 0.0) * 0.05
            for p in cand
        )
        score = xp_sum + tie
        if score > best_score:
            best_score = score
            best_formation = f"{d_n}-{m_n}-{f_n}"
            best_outfield = cand

    starters = (start_gk, *best_outfield)
    starter_ids = {p.id for p in starters}
    bench_outfield = sorted(
        [p for p in squad if p.position_id != 1 and p.id not in starter_ids],
        key=lambda p: _bench_outfield_sort_key(p, gw),
        reverse=True,
    )
    bench = tuple(bench_gks + bench_outfield)

    ranked_caps = sorted(starters, key=lambda p: _captain_sort_key(p, gw), reverse=True)
    captain = ranked_caps[0]
    vice_captain = ranked_caps[1]

    xi_xp = sum(p.gw(gw).xpts for p in starters)
    bench_xp = sum(p.gw(gw).xpts for p in bench)
    cap_mult = 2.0 if chip_mode == "triple_captain" else 1.0
    total_xp = xi_xp + cap_mult * captain.gw(gw).xpts + (bench_xp if chip_mode == "bench_boost" else 0.0)
    playing_starters = sum(
        1 for p in starters if p.gw(gw).fixtures_count >= 1 and p.gw(gw).expected_minutes >= 20.0
    )

    return ExactXiResult(
        formation=best_formation,
        starters=starters,
        bench=bench,
        captain=captain,
        vice_captain=vice_captain,
        xi_xp=round(xi_xp, 2),
        total_with_captain_xp=round(total_xp, 2),
        bench_xp=round(bench_xp, 2),
        playing_starters_count=playing_starters,
    )


def optimize_xi_response(
    *,
    snapshot: OptimizerSnapshot,
    squad_player_ids: list[int],
    gw: int | None = None,
    chip_mode: str = "none",
) -> OptimizeXiResponse:
    """Builds the full API response for `POST /optimize-xi`."""
    t0 = time.perf_counter()
    target_gw = gw if gw is not None else snapshot.base_gw
    squad: list[PlayerRecord] = []
    missing: list[int] = []
    for pid in squad_player_ids:
        rec = snapshot.players_by_id.get(pid)
        if rec is None:
            missing.append(pid)
        else:
            squad.append(rec)
    if missing:
        raise ValueError(f"Unknown player_ids in squad: {missing}")

    res = solve_exact_xi(squad, target_gw, chip_mode=chip_mode)
    horizon = tuple(g for g in snapshot.horizon_gws if g >= target_gw)[:5] or (target_gw,)
    weights = DEFAULT_WEIGHTS[: len(horizon)]

    alerts = collect_rotation_alerts(starters=res.starters, incoming_ids=set(), gw=target_gw)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return OptimizeXiResponse(
        gw=target_gw,
        data_version=snapshot.data_version,
        formation=res.formation,
        solve_ms=elapsed_ms,
        starting_xi=[to_player_out(p, target_gw, horizon, weights) for p in res.starters],
        bench_order=[to_player_out(p, target_gw, horizon, weights) for p in res.bench],
        captain_id=res.captain.id,
        vice_captain_id=res.vice_captain.id,
        projected_xi_xp=res.xi_xp,
        projected_total_with_captain_xp=res.total_with_captain_xp,
        projected_bench_xp=res.bench_xp,
        rotation_alerts=alerts,
    )
