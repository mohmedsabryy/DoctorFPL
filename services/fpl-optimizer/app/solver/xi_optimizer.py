"""Exact Starting XI, Captain, Vice-Captain & Bench Order Optimizer (`POST /optimize-xi`).

Enumerates all 8 legal FPL formations in `< 0.3ms`, maximizing GW+1 `xP` with clean
reliability tie-breakers and ordering the 3 outfield bench substitutes strictly by
expected return & playing reliability.
"""

from __future__ import annotations

import time
from dataclasses import dataclass

from ..schemas import (
    CaptainPickOut,
    CaptaincyScopeOut,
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


def _has_dgw_captain_contender(players: tuple[PlayerRecord, ...] | list[PlayerRecord], gw: int) -> bool:
    """True if squad contains a fit, nailed attacker with a Double Gameweek (`fixtures_count >= 2`)."""
    return any(
        p.position_id >= 3
        and p.status == "a"
        and (p.chance_of_playing is None or p.chance_of_playing >= 75)
        and not p.admin_blacklisted
        and not p.admin_ruled_out_gw0
        and p.gw(gw).fixtures_count >= 2
        and p.gw(gw).expected_minutes >= 110.0
        for p in players
    )


def _safe_captain_eo_shield(
    rec: PlayerRecord,
    gw: int,
    *,
    has_dgw_contender: bool = False,
) -> float:
    """Real-world FPL Captaincy Safety / EO Shield for Safe Captain selection.

    Prevents a narrow +0.5 xP edge (e.g. Gross vs Haaland in GW19) from dethroning an
    ultra-high-EO template captain (`top1k_eo > 1.00`, e.g. Haaland at 188.6% EO) while
    allowing another player to take Safe Captain when winning by a decisive margin
    (`>= +1.5 xP`) OR holding a Double Gameweek against a Single Gameweek!
    """
    g = rec.gw(gw)
    if (
        rec.top1k_eo <= 0.0
        or rec.status != "a"
        or (rec.chance_of_playing is not None and rec.chance_of_playing < 75)
        or rec.admin_blacklisted
        or rec.admin_ruled_out_gw0
        or g.fixtures_count < 1
        or g.expected_minutes < 70.0
        or g.xpts < 4.0
    ):
        return 0.0
    # Defenders never receive template captaincy shield unless genuinely heavily captained (`eo >= 1.10`)
    if rec.position_id < 3 and rec.top1k_eo < 1.10:
        return 0.0

    # Tier 1: Active template ownership safety (+0.0 .. +0.35)
    own_shield = min(0.35, max(0.0, rec.top1k_eo - 0.35) * 0.55)
    # Tier 2: Pure Top-1K captaincy EO shield (`eo - 1.00` = captaincy rate; +0.0 .. +1.45)
    # Gives Haaland (188.6% EO) a ~+1.51 xP net safety margin over an 88%-owned non-captain (Gross)!
    cap_excess = max(0.0, rec.top1k_eo - 1.00)
    if has_dgw_contender and g.fixtures_count == 1:
        # DGW vs SGW cleanly overrides SGW template captaincy inertia
        cap_shield = min(0.25, cap_excess * 0.35)
    else:
        cap_shield = min(1.45, cap_excess * 1.75)
    return round(own_shield + cap_shield, 3)


def _captain_sort_key(
    rec: PlayerRecord,
    gw: int,
    *,
    has_dgw_contender: bool = False,
) -> tuple[float, float, float]:
    g = rec.gw(gw)
    # Primary: GW+1 xP + real FPL Safe Captaincy EO Shield; tie-break favors nailed attackers with goal threat
    safety = 0.04 if g.rotation_risk == "low" else (-0.05 if g.rotation_risk == "high" else 0.0)
    eo_shield = _safe_captain_eo_shield(rec, gw, has_dgw_contender=has_dgw_contender)
    return (g.xpts + eo_shield + safety * 0.15, g.expected_minutes, g.goal_prob)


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

    has_dgw_cap = _has_dgw_captain_contender(starters, gw)
    ranked_caps = sorted(
        starters,
        key=lambda p: _captain_sort_key(p, gw, has_dgw_contender=has_dgw_cap),
        reverse=True,
    )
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


def _attacking_ceiling_score(rec: PlayerRecord, gw: int) -> float:
    """Ranks Differential Captain candidates by GW0 attacking ceiling (NOT floor/DEFCON)."""
    g = rec.gw(gw)
    if g.fixtures_count <= 0 or g.expected_minutes <= 0.0:
        return 0.0
    goal_pts = 5.0 if rec.position_id == 3 else (4.0 if rec.position_id == 4 else 0.0)
    attack_pts = g.expected_goals * goal_pts + g.expected_assists * 3.0
    fdr = g.avg_fdr if g.avg_fdr is not None else 3.0
    fdr_lift = 0.45 if g.is_green_fixture else (0.12 if fdr <= 3.0 else -0.35)
    bonus_up = 0.50 * max(0.0, g.bonus_pts)
    return round(attack_pts + 1.35 * g.goal_prob + bonus_up + fdr_lift, 3)


def _to_captain_pick(
    rec: PlayerRecord,
    gw: int,
    *,
    is_true_differential: bool,
    from_suggested_transfer: bool,
    reason_code: str,
) -> CaptainPickOut:
    g = rec.gw(gw)
    return CaptainPickOut(
        player_id=rec.id,
        web_name=rec.web_name,
        web_name_ar=rec.web_name_ar,
        team_short=rec.team_short,
        position_id=rec.position_id,
        gw_xp=round(g.xpts, 2),
        attacking_ceiling=_attacking_ceiling_score(rec, gw),
        goal_prob=round(g.goal_prob, 3),
        expected_minutes=round(g.expected_minutes, 1),
        top1k_eo=round(rec.top1k_eo, 4),
        selected_by_percent=round(rec.selected_by_percent, 1),
        is_true_differential=is_true_differential,
        from_suggested_transfer=from_suggested_transfer,
        reason_code=reason_code,
    )


def build_captaincy_scope(
    squad: list[PlayerRecord],
    gw: int,
    *,
    incoming_ids: set[int] | None = None,
    chip_mode: str = "none",
) -> CaptaincyScopeOut:
    """Computes authoritative Safe Captain & Differential Captain strictly from `squad`.

    Differential Captain Hard Guards:
    - Strictly MID (3) or FWD (4) ONLY — GKP (1) and DEF (2) are HARD-BANNED!
    - Strictly `status == 'a'`, `cop >= 75`, nailed (`gw0_xmins >= 75`), NOT dumped/benched/blacklisted.
    - Ranked by attacking ceiling (goal/assist/anytime-scorer upside + favorable fixture), NEVER floor/DEFCON.
    - Explicitly tags `from_suggested_transfer = True` when selected from incoming buys.
    """
    inc = incoming_ids or set()
    xi = solve_exact_xi(
        squad,
        gw,
        chip_mode=chip_mode if chip_mode in ("bench_boost", "triple_captain") else "none",
    )

    # Safe Captain: prefer fit, nailed starter with highest GW0 xP + FPL Captaincy EO Shield
    fit_safe = [
        p
        for p in xi.starters
        if p.status == "a"
        and (p.chance_of_playing is None or p.chance_of_playing >= 75)
        and p.gw(gw).fixtures_count >= 1
        and p.gw(gw).expected_minutes >= 70.0
    ]
    has_dgw_cap = _has_dgw_captain_contender(fit_safe or xi.starters, gw)
    safe_rec = (
        max(fit_safe, key=lambda p: _captain_sort_key(p, gw, has_dgw_contender=has_dgw_cap))
        if fit_safe
        else xi.captain
    )

    # Differential Captain: STRICTLY MID or FWD ONLY (position_id in (3, 4))!
    diff_pool = [
        p
        for p in squad
        if p.id != safe_rec.id
        and p.position_id in (3, 4)
        and p.status == "a"
        and (p.chance_of_playing is None or p.chance_of_playing >= 75)
        and not p.admin_blacklisted
        and not p.admin_ruled_out_gw0
        and not p.elite_dumping
        and not p.benched_by_top1k
        and p.gw(gw).fixtures_count >= 1
        and p.gw(gw).expected_minutes >= 75.0
    ]

    def _diff_sort_key(p: PlayerRecord) -> tuple[float, float, float]:
        g = p.gw(gw)
        return (_attacking_ceiling_score(p, gw), g.xpts, g.goal_prob)

    true_diffs = [
        p
        for p in diff_pool
        if p.top1k_eo < 0.35 or p.selected_by_percent < 20.0
    ]
    diff_pick: CaptainPickOut | None = None
    if true_diffs:
        best_diff = max(true_diffs, key=_diff_sort_key)
        diff_pick = _to_captain_pick(
            best_diff,
            gw,
            is_true_differential=True,
            from_suggested_transfer=(best_diff.id in inc),
            reason_code="attacking_differential_ceiling",
        )
    elif diff_pool:
        best_alt = max(diff_pool, key=_diff_sort_key)
        diff_pick = _to_captain_pick(
            best_alt,
            gw,
            is_true_differential=False,
            from_suggested_transfer=(best_alt.id in inc),
            reason_code="attacking_alt_captain",
        )
    else:
        # Emergency fallback if squad has <2 nailed 75m+ attackers: STILL strictly MID/FWD only!
        any_att = [
            p
            for p in squad
            if p.id != safe_rec.id
            and p.position_id in (3, 4)
            and p.status == "a"
            and p.gw(gw).fixtures_count >= 1
            and p.gw(gw).expected_minutes >= 55.0
        ]
        if any_att:
            best_alt = max(any_att, key=_diff_sort_key)
            diff_pick = _to_captain_pick(
                best_alt,
                gw,
                is_true_differential=(best_alt.top1k_eo < 0.35 or best_alt.selected_by_percent < 20.0),
                from_suggested_transfer=(best_alt.id in inc),
                reason_code="attacking_alt_captain",
            )

    safe_pick = _to_captain_pick(
        safe_rec,
        gw,
        is_true_differential=False,
        from_suggested_transfer=(safe_rec.id in inc),
        reason_code="safe_captain",
    )
    return CaptaincyScopeOut(safe_captain=safe_pick, differential_captain=diff_pick)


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
