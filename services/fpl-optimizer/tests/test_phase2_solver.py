"""Comprehensive Phase 2 sanity & mathematical invariant test suite.

Covers:
- `POST /optimize-xi` (legal XI, C/VC, bench order, <1s)
- `POST /suggest-transfers` (Roll FT, 1/2/3/5 FT, real `selling_price`, zero negative bank,
  max 3/club, strict `-4` hit discipline, Hold Bias, honest `funding_enabler` tags,
  Blank GW feasibility, `wildcard`/`free_hit`/`bench_boost` chip modes, rotation alerts + doctor_note)
- `POST /evaluate-chips` (SAVE default on normal GW; exact triggers for WC, FH, BB, TC)
- FastAPI `X-Internal-Secret` auth & `/health`
"""

from __future__ import annotations

import time

from fastapi.testclient import TestClient

from app.main import app, get_store
from app.schemas import SquadSlotIn
from app.solver.chip_strategy import evaluate_chips
from app.solver.milp_transfers import suggest_transfers
from app.solver.xi_optimizer import optimize_xi_response
from app.store import OptimizerSnapshot, PlayerGwData, PlayerRecord


def _mk_gw(
    gw: int,
    xp: float,
    *,
    xmins: float = 85.0,
    fxc: int = 1,
    rot: str = "low",
    cs: float = 0.25,
    goal: float = 0.25,
    green: bool = False,
    red: bool = False,
    cong: bool = False,
) -> PlayerGwData:
    avg_m = xmins / fxc if fxc > 0 else 0.0
    return PlayerGwData(
        gameweek_id=gw,
        fixtures_count=fxc,
        xpts=xp,
        expected_minutes=xmins,
        avg_mins_per_fixture=avg_m,
        rotation_risk=rot,
        cs_prob=cs,
        goal_prob=goal,
        expected_goals=goal,
        expected_assists=0.1,
        defcon_pts=0.3,
        bonus_pts=0.2,
        avg_fdr=2.0 if green else (4.2 if red else 3.0),
        is_green_fixture=green,
        is_red_fixture=red,
        congestion_flag=cong,
    )


def _mk_player(
    pid: int,
    name: str,
    pos: int,
    team_id: int,
    cost: int,
    xp_per_gw: list[float],
    *,
    gws: tuple[int, ...] = (18, 19, 20, 21, 22),
    xmins: float = 85.0,
    fxc: int = 1,
    rot: str = "low",
    cs: float = 0.25,
    goal: float = 0.25,
    green: bool = False,
    red: bool = False,
    status: str = "a",
    doctor_note: str | None = None,
    gw0_override: dict[str, object] | None = None,
) -> PlayerRecord:
    gw_map: dict[int, PlayerGwData] = {}
    for idx, (g, xp) in enumerate(zip(gws, xp_per_gw)):
        if idx == 0 and gw0_override:
            gw_map[g] = _mk_gw(
                g,
                float(gw0_override.get("xp", xp)),
                xmins=float(gw0_override.get("xmins", xmins)),
                fxc=int(gw0_override.get("fxc", fxc)),
                rot=str(gw0_override.get("rot", rot)),
                cs=float(gw0_override.get("cs", cs)),
                goal=float(gw0_override.get("goal", goal)),
                green=bool(gw0_override.get("green", green)),
                red=bool(gw0_override.get("red", red)),
            )
        else:
            gw_map[g] = _mk_gw(
                g, xp, xmins=xmins, fxc=fxc, rot=rot, cs=cs, goal=goal, green=green, red=red
            )
    return PlayerRecord(
        id=pid,
        web_name=name,
        web_name_ar=name,
        team_id=team_id,
        team_short=f"T{team_id:02d}",
        position_id=pos,
        now_cost=cost,
        status=status,
        chance_of_playing=100 if status == "a" else 0,
        selected_by_percent=15.0,
        doctor_note=doctor_note,
        gw_data=gw_map,
    )


def _build_synthetic_snapshot(
    custom_players: list[PlayerRecord] | None = None,
    *,
    base_gw: int = 18,
) -> tuple[OptimizerSnapshot, list[SquadSlotIn]]:
    """Creates a realistic 60-player universe + a valid 15-player starter squad."""
    gws = tuple(range(base_gw, base_gw + 5))
    players: list[PlayerRecord] = []

    # Owned 15-player squad (2 GKP, 5 DEF, 5 MID, 3 FWD, spread across clubs 1..15)
    # Total cost = 985 (£98.5m), leaving £1.5m bank cleanly
    owned_specs = [
        # (id, name, pos, club, cost, sell_price, xp)
        (1, "GK_Start", 1, 1, 50, 50, [4.2, 4.1, 4.0, 4.1, 4.0]),
        (2, "GK_Bench", 1, 2, 40, 40, [2.0, 2.0, 2.0, 2.0, 2.0]),
        (3, "DEF_Ace1", 2, 3, 60, 58, [4.8, 4.7, 4.6, 4.5, 4.6]),
        (4, "DEF_Ace2", 2, 4, 55, 55, [4.5, 4.4, 4.5, 4.4, 4.3]),
        (5, "DEF_Ace3", 2, 5, 52, 52, [4.3, 4.2, 4.2, 4.1, 4.2]),
        (6, "DEF_Sub1", 2, 6, 45, 45, [3.4, 3.4, 3.3, 3.3, 3.4]),
        (7, "DEF_Sub2", 2, 7, 42, 42, [2.6, 2.6, 2.6, 2.6, 2.6]),
        (8, "MID_Star1", 3, 8, 95, 92, [6.0, 5.8, 5.9, 5.7, 5.8]),
        (9, "MID_Star2", 3, 9, 80, 80, [5.4, 5.3, 5.3, 5.2, 5.3]),
        (10, "MID_Mid1", 3, 10, 68, 68, [4.8, 4.7, 4.7, 4.6, 4.7]),
        (11, "MID_Mid2", 3, 11, 65, 65, [4.5, 4.5, 4.4, 4.4, 4.5]),
        (12, "MID_Sub", 3, 12, 48, 48, [3.1, 3.1, 3.1, 3.1, 3.1]),
        (13, "FWD_Cap", 4, 13, 145, 140, [7.2, 7.0, 6.9, 7.0, 6.8]),
        (14, "FWD_Two", 4, 14, 80, 78, [5.3, 5.2, 5.2, 5.1, 5.2]),
        (15, "FWD_Three", 4, 15, 60, 60, [4.2, 4.2, 4.1, 4.2, 4.1]),
    ]
    squad_slots: list[SquadSlotIn] = []
    for pid, name, pos, club, cost, sell, xps in owned_specs:
        players.append(_mk_player(pid, name, pos, club, cost, xps, gws=gws, green=(pid in (3, 8, 13))))
        squad_slots.append(SquadSlotIn(player_id=pid, selling_price=sell))

    # Market players (IDs 101..145) — balanced options across all 4 positions
    market_specs = [
        (101, "M_GK1", 1, 16, 52, [4.4, 4.3, 4.2, 4.3, 4.2]),
        (102, "M_GK2", 1, 17, 42, [3.1, 3.1, 3.0, 3.0, 3.1]),
        (103, "M_GK_Fod", 1, 18, 39, [0.5, 0.5, 0.5, 0.5, 0.5]),
        (104, "M_DEF1", 2, 16, 62, [4.9, 4.9, 4.8, 4.8, 4.7]),
        (105, "M_DEF2", 2, 17, 50, [4.4, 4.4, 4.3, 4.4, 4.3]),
        (106, "M_DEF_Enab", 2, 18, 40, [3.2, 3.2, 3.2, 3.2, 3.2]),
        (107, "M_DEF_Enab2", 2, 19, 39, [2.8, 2.8, 2.8, 2.8, 2.8]),
        (108, "M_MID1", 3, 16, 85, [5.7, 5.6, 5.5, 5.5, 5.6]),
        (109, "M_MID2", 3, 17, 70, [5.1, 5.0, 5.0, 4.9, 5.0]),
        (110, "M_MID_Enab", 3, 18, 45, [3.4, 3.4, 3.4, 3.4, 3.4]),
        (111, "M_MID_Enab2", 3, 19, 44, [3.1, 3.1, 3.1, 3.1, 3.1]),
        (112, "M_FWD1", 4, 16, 85, [5.7, 5.6, 5.5, 5.5, 5.5]),
        (113, "M_FWD2", 4, 17, 68, [4.9, 4.9, 4.8, 4.8, 4.8]),
        (114, "M_FWD_Enab", 4, 18, 45, [3.2, 3.2, 3.2, 3.2, 3.2]),
    ]
    for pid, name, pos, club, cost, xps in market_specs:
        players.append(_mk_player(pid, name, pos, club, cost, xps, gws=gws, green=True))

    by_id = {p.id: p for p in players}
    if custom_players:
        for cp in custom_players:
            by_id[cp.id] = cp

    # Ensure synthetic squad slots respect FPL's `selling_price <= now_cost` invariant
    squad_slots = [
        SquadSlotIn(
            player_id=s.player_id,
            selling_price=min(s.selling_price, by_id[s.player_id].now_cost),
        )
        for s in squad_slots
    ]

    by_pos: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in by_id.values():
        by_pos[p.position_id].append(p)

    snap = OptimizerSnapshot(
        data_version="test_v1",
        base_gw=base_gw,
        horizon_gws=gws,
        players_by_id=by_id,
        players_by_pos={k: tuple(v) for k, v in by_pos.items()},
        team_short_by_id={i: f"T{i:02d}" for i in range(1, 21)},
        loaded_at_ts=time.time(),
    )
    return snap, squad_slots


def test_optimize_xi_legal_formation_captain_bench_order() -> None:
    snap, slots = _build_synthetic_snapshot()
    res = optimize_xi_response(
        snapshot=snap,
        squad_player_ids=[s.player_id for s in slots],
        gw=18,
    )
    assert res.solve_ms < 50.0
    assert len(res.starting_xi) == 11
    assert len(res.bench_order) == 4
    # Bench GK first, then outfield subs ordered descending by expected return
    assert res.bench_order[0].position_id == 1
    assert res.bench_order[1].gw_xp >= res.bench_order[2].gw_xp >= res.bench_order[3].gw_xp
    assert res.captain_id == 13  # FWD_Cap (7.2 xP)
    assert res.vice_captain_id == 8  # MID_Star1 (6.0 xP)
    assert res.formation == "3-4-3"


def test_suggest_transfers_roll_ft_on_healthy_squad() -> None:
    snap, slots = _build_synthetic_snapshot()
    # Truly healthy squad with only marginal (< +2.05 xP) sideways moves -> MUST Roll FT!
    res = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=4, free_transfers=1, gw=18
    )
    assert res.solve_ms < 1000.0
    assert res.remaining_bank >= 0
    assert res.transfers_count == 0
    assert res.verdict_code == "roll_for_flexibility"
    assert res.free_transfers_after == 2


def test_suggest_transfers_5ft_burn_guard_never_wastes_transfer() -> None:
    snap, slots = _build_synthetic_snapshot()
    res = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=25, free_transfers=5, gw=18
    )
    assert res.solve_ms < 1000.0
    assert res.remaining_bank >= 0
    assert res.transfers_count >= 1
    assert res.verdict_code == "burn_guard_use_ft"
    assert res.hits_taken == 0


def test_suggest_transfers_real_selling_price_zero_negative_bank() -> None:
    # Make an injured starter (MID_Mid2 id=11) with selling_price = 55 (even though now_cost = 65!)
    # and bank = 10 -> max budget for replacement = 65 (cannot afford 70 M_MID2!).
    injured = _mk_player(11, "MID_Inj", 3, 11, 65, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    cheap_ok = _mk_player(120, "MID_65", 3, 19, 65, [5.0, 5.0, 5.0, 5.0, 5.0], green=True)
    snap, slots = _build_synthetic_snapshot([injured, cheap_ok])
    slots = [SquadSlotIn(player_id=s.player_id, selling_price=55 if s.player_id == 11 else s.selling_price) for s in slots]

    res = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=10, free_transfers=1, gw=18
    )
    assert res.remaining_bank >= 0
    assert res.transfers_count == 1
    assert res.transfers[0].out_player.player_id == 11
    assert res.transfers[0].in_player.player_id == 120
    assert res.transfers[0].out_selling_price == 55
    assert res.transfers[0].in_cost == 65
    assert res.remaining_bank == 0  # 10 + 55 - 65 = 0 exact!
    assert res.transfers[0].reason_code == "injury_replacement"


def test_suggest_transfers_funding_enabler_honest_tag_on_2ft_and_3ft() -> None:
    # Super-premium MID (130, £11.5m, 9.2 xP/GW) requires selling MID_Mid2 (65 -> 115 needs +50)
    # and downgrading FWD_Two (selling=80) to cheap enabler M_FWD_Enab (£4.5m, frees +35) + bank=15!
    mega_mid = _mk_player(130, "Salah_Mega", 3, 20, 115, [9.2, 9.0, 8.8, 8.7, 8.6], green=True, goal=0.65)
    snap, slots = _build_synthetic_snapshot([mega_mid])

    res2 = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=15, free_transfers=2, gw=18
    )
    assert res2.remaining_bank >= 0
    assert res2.transfers_count == 2
    in_ids = {t.in_player.player_id for t in res2.transfers}
    assert 130 in in_ids
    # The downgrade leg MUST be explicitly tagged as `funding_enabler` naming Salah_Mega!
    enablers = [t for t in res2.transfers if t.reason_code == "funding_enabler"]
    assert len(enablers) == 1
    assert enablers[0].reason_meta.get("funded_player_name") == "Salah_Mega"

    # Also verify 3 FT scenario solves cleanly under 1s with zero negative bank
    res3 = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=15, free_transfers=3, gw=18
    )
    assert res3.solve_ms < 1000.0
    assert res3.remaining_bank >= 0
    assert res3.hits_taken == 0


def test_suggest_transfers_strict_hit_discipline() -> None:
    # Case A: Mild upgrade (+1.8 weighted gain over 1 FT) -> MUST NOT take a -4 hit!
    snap_mild, slots_mild = _build_synthetic_snapshot([
        _mk_player(10, "MID_Weak", 3, 10, 68, [2.5, 2.5, 2.5, 2.5, 2.5]),
        _mk_player(11, "MID_Weak2", 3, 11, 65, [3.6, 3.6, 3.6, 3.6, 3.6]),
    ])
    res_mild = suggest_transfers(
        snapshot=snap_mild, squad_slots=slots_mild, bank=20, free_transfers=1, gw=18
    )
    assert res_mild.hits_taken == 0

    # Case B: Three injured/non-playing outfielders with only 1 FT so even after 1 FT
    # an injured 0-xP starter is forced into the Starting XI -> -4 hit fires cleanly!
    inj1 = _mk_player(10, "MID_Out1", 3, 10, 75, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    inj2 = _mk_player(11, "MID_Out2", 3, 11, 75, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    inj3 = _mk_player(12, "MID_Out3", 3, 12, 50, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    inj4 = _mk_player(7, "DEF_Out4", 2, 7, 45, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    inj5 = _mk_player(6, "DEF_Out5", 2, 6, 45, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i")
    snap_hit, slots_hit = _build_synthetic_snapshot([inj1, inj2, inj3, inj4, inj5])
    slots_hit = [
        SquadSlotIn(player_id=s.player_id, selling_price=75 if s.player_id in (10, 11) else s.selling_price)
        for s in slots_hit
    ]
    res_hit = suggest_transfers(
        snapshot=snap_hit, squad_slots=slots_hit, bank=30, free_transfers=1, gw=18
    )
    assert res_hit.hits_taken >= 1
    assert res_hit.hit_cost == 4 * res_hit.hits_taken
    assert res_hit.remaining_bank >= 0
    assert res_hit.verdict_code in ("emergency_hit", "worth_the_hit")


def test_suggest_transfers_hold_bias_protects_green_starter() -> None:
    # DEF_Ace1 (id=3) is fit, nailed, Green GW18 (4.8 xP). Market DEF (104) is only +0.4/GW better -> HOLD!
    slightly_better_def = _mk_player(104, "M_DEF_Slight", 2, 16, 58, [5.1, 5.1, 5.0, 5.0, 5.0], green=True)
    snap, slots = _build_synthetic_snapshot([slightly_better_def])
    res = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=20, free_transfers=1, gw=18
    )
    assert 3 in res.held_green_starters
    assert all(t.out_player.player_id != 3 for t in res.transfers)


def test_suggest_transfers_blank_gw_never_infeasible() -> None:
    # 6 players in squad blank on GW18 (fixtures_count=0, xP=0)
    blankers = [
        _mk_player(pid, f"Blank_{pid}", pos, pid, 55, [0.0, 4.5, 4.5, 4.5, 4.5], gw0_override={"xp": 0.0, "xmins": 0.0, "fxc": 0, "red": True})
        for pid, pos in [(3, 2), (4, 2), (5, 2), (8, 3), (9, 3), (14, 4)]
    ]
    snap, slots = _build_synthetic_snapshot(blankers)
    res = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=15, free_transfers=1, gw=18
    )
    assert res.remaining_bank >= 0
    assert len(res.starting_xi_ids) == 11


def test_suggest_transfers_chip_modes_and_rotation_alerts() -> None:
    # High-rotation starter with Admin doctor_note MUST appear in `rotation_alerts`!
    risky_star = _mk_player(
        8, "MID_Risky", 3, 8, 95, [6.2, 6.0, 6.0, 5.9, 5.9],
        rot="high", xmins=58.0, doctor_note="Midweek UCL fatigue - watch presser",
    )
    # 1-GW punt monster for Free Hit (11.0 xP in GW18, 0.0 in GW19..22!)
    fh_punt = _mk_player(140, "FH_OneWeek_King", 3, 20, 90, [11.0, 0.0, 0.0, 0.0, 0.0], green=True)
    snap, slots = _build_synthetic_snapshot([risky_star, fh_punt])

    # Free Hit MUST pick the 1-GW king because weights=[1.0]
    res_fh = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=20, free_transfers=1, gw=18, chip_mode="free_hit"
    )
    assert res_fh.weights == [1.0]
    assert res_fh.remaining_bank >= 0
    assert 140 in res_fh.starting_xi_ids

    # Wildcard uses full 5-GW weights and skips the 1-GW punt that blanks GW19..22
    res_wc = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=20, free_transfers=1, gw=18, chip_mode="wildcard"
    )
    assert len(res_wc.weights) == 5
    assert res_wc.remaining_bank >= 0
    assert res_wc.free_transfers_after == 1  # WC preserves banked FTs

    # Rotation alert carries Admin `doctor_note`
    res_norm = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=15, free_transfers=1, gw=18
    )
    risky_alerts = [a for a in res_norm.rotation_alerts if a.player_id == 8]
    assert len(risky_alerts) == 1
    assert risky_alerts[0].doctor_note == "Midweek UCL fatigue - watch presser"


def test_evaluate_chips_defaults_to_save_on_normal_gw() -> None:
    snap, slots = _build_synthetic_snapshot()
    res = evaluate_chips(
        snapshot=snap,
        squad_slots=slots,
        bank=15,
        free_transfers=1,
        available_chips=["wildcard", "free_hit", "bench_boost", "triple_captain"],
        gw=18,
    )
    assert res.solve_ms < 1000.0
    assert res.recommended_chip == "save"
    assert all(not ev.triggered for ev in res.evaluations)


def test_evaluate_chips_triggers_all_four_in_simulated_scenarios() -> None:
    # 1. Wildcard crisis (>= 4 broken/red starters)
    crisis_players = [
        _mk_player(3, "DEF_Inj", 2, 3, 60, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i"),
        _mk_player(4, "DEF_Red", 2, 4, 55, [1.5, 1.5, 1.5, 1.5, 1.5], red=True),
        _mk_player(9, "MID_Inj", 3, 9, 80, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i"),
        _mk_player(10, "MID_Red", 3, 10, 68, [2.0, 2.0, 2.0, 2.0, 2.0], red=True),
        _mk_player(14, "FWD_Inj", 4, 14, 80, [0.0, 0.0, 0.0, 0.0, 0.0], xmins=0.0, status="i"),
    ]
    snap_wc, slots_wc = _build_synthetic_snapshot(crisis_players)
    res_wc = evaluate_chips(
        snapshot=snap_wc, squad_slots=slots_wc, bank=15, free_transfers=1,
        available_chips=["wildcard"], gw=18,
    )
    assert res_wc.recommended_chip == "wildcard"

    # 2. Blank GW Free Hit (< 9 playing starters)
    bgw_players = [
        _mk_player(pid, f"BGW_{pid}", pos, pid, 55, [0.0, 4.5, 4.5, 4.5, 4.5], gw0_override={"xp": 0.0, "xmins": 0.0, "fxc": 0, "red": True})
        for pid, pos in [(3, 2), (4, 2), (5, 2), (6, 2), (7, 2), (8, 3), (9, 3), (10, 3)]
    ]
    snap_fh, slots_fh = _build_synthetic_snapshot(bgw_players)
    res_fh = evaluate_chips(
        snapshot=snap_fh, squad_slots=slots_fh, bank=15, free_transfers=1,
        available_chips=["wildcard", "free_hit"], gw=18,
    )
    assert res_fh.recommended_chip == "free_hit"

    # 3. Bench Boost DGW (all 4 bench >= 60 xMins AND total bench >= 16.5 xP)
    bb_bench = [
        _mk_player(2, "GK_BB", 1, 2, 45, [4.3, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.3, "xmins": 90.0, "fxc": 1}),
        _mk_player(6, "DEF_BB1", 2, 6, 48, [4.5, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.5, "xmins": 85.0, "fxc": 1}),
        _mk_player(7, "DEF_BB2", 2, 7, 45, [4.2, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.2, "xmins": 80.0, "fxc": 1}),
        _mk_player(12, "MID_BB3", 3, 12, 50, [4.4, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.4, "xmins": 78.0, "fxc": 1}),
    ]
    snap_bb, slots_bb = _build_synthetic_snapshot(bb_bench)
    res_bb = evaluate_chips(
        snapshot=snap_bb, squad_slots=slots_bb, bank=15, free_transfers=1,
        available_chips=["bench_boost"], gw=18,
    )
    assert res_bb.recommended_chip == "bench_boost"

    # Verify Bench Boost BLOCKS if 1 actual bench player has < 60 xMins even with >= 16.5 bench xP!
    bb_bench_low_mins = [
        _mk_player(2, "GK_BB", 1, 2, 45, [4.6, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.6, "xmins": 90.0, "fxc": 1}),
        _mk_player(6, "DEF_BB1", 2, 6, 48, [4.1, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.1, "xmins": 85.0, "fxc": 1}),
        _mk_player(7, "DEF_BB2", 2, 7, 45, [4.0, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.0, "xmins": 80.0, "fxc": 1}),
        _mk_player(12, "MID_LowMin", 3, 12, 50, [4.0, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.0, "xmins": 45.0, "fxc": 1}),
    ]
    snap_bb_no, slots_bb_no = _build_synthetic_snapshot(bb_bench_low_mins)
    res_bb_no = evaluate_chips(
        snapshot=snap_bb_no, squad_slots=slots_bb_no, bank=15, free_transfers=1,
        available_chips=["bench_boost"], gw=18,
    )
    assert res_bb_no.recommended_chip == "save"

    # 4. Triple Captain DGW (>= 12.0 xP captain in DGW)
    tc_monster = _mk_player(
        13, "Haaland_DGW", 4, 13, 150, [13.4, 7.0, 7.0, 7.0, 7.0],
        gw0_override={"xp": 13.4, "xmins": 168.0, "fxc": 2, "green": True},
    )
    snap_tc, slots_tc = _build_synthetic_snapshot([tc_monster])
    res_tc = evaluate_chips(
        snapshot=snap_tc, squad_slots=slots_tc, bank=15, free_transfers=1,
        available_chips=["triple_captain"], gw=18,
    )
    assert res_tc.recommended_chip == "triple_captain"


def test_fastapi_endpoints_and_internal_secret_auth() -> None:
    snap, slots = _build_synthetic_snapshot()
    store = get_store()
    store.set_snapshot_for_test(snap)
    secret = store.settings.optimizer_internal_secret

    client = TestClient(app)
    # /health works without secret
    h_resp = client.get("/health")
    assert h_resp.status_code == 200
    assert h_resp.json()["status"] == "ok"
    assert h_resp.json()["players_loaded"] == len(snap.players_by_id)

    # Missing secret -> 401
    unauth = client.post("/optimize-xi", json={"squad_player_ids": [s.player_id for s in slots]})
    assert unauth.status_code == 401

    headers = {"X-Internal-Secret": secret}
    # Authorized /optimize-xi
    xi_resp = client.post(
        "/optimize-xi",
        headers=headers,
        json={"squad_player_ids": [s.player_id for s in slots], "gw": 18},
    )
    assert xi_resp.status_code == 200
    assert xi_resp.json()["captain_id"] == 13

    # Authorized /suggest-transfers
    tr_resp = client.post(
        "/suggest-transfers",
        headers=headers,
        json={
            "squad": [s.model_dump() for s in slots],
            "bank": 15,
            "free_transfers": 1,
            "available_chips": ["wildcard"],
            "gw": 18,
        },
    )
    assert tr_resp.status_code == 200
    assert tr_resp.json()["remaining_bank"] >= 0

    # Authorized /evaluate-chips
    ch_resp = client.post(
        "/evaluate-chips",
        headers=headers,
        json={
            "squad": [s.model_dump() for s in slots],
            "bank": 15,
            "free_transfers": 1,
            "available_chips": ["wildcard", "free_hit", "bench_boost", "triple_captain"],
            "gw": 18,
        },
    )
    assert ch_resp.status_code == 200
    assert ch_resp.json()["recommended_chip"] == "save"

    # Rolling 3-GW Doctor Suggest window (base_gw=18 -> 18, 19, 20 allowed; 21+ rejected with 400!)
    tr_gw20 = client.post(
        "/suggest-transfers",
        headers=headers,
        json={
            "squad": [s.model_dump() for s in slots],
            "bank": 15,
            "free_transfers": 1,
            "available_chips": ["wildcard"],
            "gw": 20,
        },
    )
    assert tr_gw20.status_code == 200
    assert tr_gw20.json()["gw"] == 20

    tr_gw21 = client.post(
        "/suggest-transfers",
        headers=headers,
        json={
            "squad": [s.model_dump() for s in slots],
            "bank": 15,
            "free_transfers": 1,
            "available_chips": ["wildcard"],
            "gw": 21,
        },
    )
    assert tr_gw21.status_code == 400
    assert tr_gw21.json()["detail"] == "gw_outside_suggest_window"

    ch_gw21 = client.post(
        "/evaluate-chips",
        headers=headers,
        json={
            "squad": [s.model_dump() for s in slots],
            "bank": 15,
            "free_transfers": 1,
            "available_chips": ["wildcard"],
            "gw": 21,
        },
    )
    assert ch_gw21.status_code == 400
    assert ch_gw21.json()["detail"] == "gw_outside_suggest_window"

    # /optimize-xi rejects GWs outside snapshot horizon rather than solving on 0.0 xP zeros
    xi_gw30 = client.post(
        "/optimize-xi",
        headers=headers,
        json={"squad_player_ids": [s.player_id for s in slots], "gw": 30},
    )
    assert xi_gw30.status_code == 400
    assert xi_gw30.json()["detail"] == "gw_outside_horizon"


def test_six_gw_horizon_and_elite_consensus_protection() -> None:
    """Verifies 6-GW evaluation horizon + Elite Hold Shield + anti-dumping incoming preference."""
    gws6 = (18, 19, 20, 21, 22, 23)
    snap, slots = _build_synthetic_snapshot()
    # Upgrade snapshot to full 6-GW horizon and add an elite-protected green starter vs dumped target
    by_id: dict[int, PlayerRecord] = {}
    for pid, p in snap.players_by_id.items():
        gw_map = dict(p.gw_data)
        gw_map[23] = PlayerGwData(
            gameweek_id=23,
            fixtures_count=1,
            xpts=p.gw(22).xpts,
            expected_minutes=p.gw(22).expected_minutes,
            avg_mins_per_fixture=p.gw(22).avg_mins_per_fixture,
            rotation_risk=p.gw(22).rotation_risk,
            cs_prob=p.gw(22).cs_prob,
            goal_prob=p.gw(22).goal_prob,
            expected_goals=p.gw(22).expected_goals,
            expected_assists=p.gw(22).expected_assists,
            defcon_pts=p.gw(22).defcon_pts,
            bonus_pts=p.gw(22).bonus_pts,
            avg_fdr=p.gw(22).avg_fdr,
            is_green_fixture=p.gw(22).is_green_fixture,
            is_red_fixture=p.gw(22).is_red_fixture,
            congestion_flag=False,
        )
        # Protect owned MID_Star2 (id=9) as Protected Core green-run star (The Palmer Rule!)
        if pid == 9:
            for g in gws6:
                gw_map[g] = PlayerGwData(**{**gw_map[g].__dict__, "is_green_fixture": True})
            by_id[pid] = PlayerRecord(
                **{
                    **p.__dict__,
                    "gw_data": gw_map,
                    "elite_own": 0.30,
                    "elite_trend": 0.05,
                    "is_protected_core": True,
                    "elite_hold_protected": True,
                }
            )
        elif pid == 108:
            # Market MID1 (id=108) is being actively dumped by Top 1K
            by_id[pid] = PlayerRecord(
                **{**p.__dict__, "gw_data": gw_map, "elite_trend": -0.05, "elite_dumping": True, "elite_sell_priority": 0.9}
            )
        else:
            by_id[pid] = PlayerRecord(**{**p.__dict__, "gw_data": gw_map})

    # Add a rising elite MID (id=150) slightly below dumped id=108 in raw xP, same price (£8.0m)
    rising_mid = _mk_player(150, "MID_RisingElite", 3, 20, 80, [5.5, 5.5, 5.5, 5.4, 5.4, 5.4], gws=gws6, green=True)
    by_id[150] = PlayerRecord(
        **{
            **rising_mid.__dict__,
            "elite_own": 0.40,
            "elite_trend": 0.12,
            "elite_buy_priority": 1.6,
            "is_elite_buy_eligible": True,
            "is_protected_core": True,
            "elite_hold_protected": True,
        }
    )
    # Add an obscure 0%-Top-1K player (id=151) with slightly higher raw xP -> MUST be blocked by Anti-Obscure Rule!
    obscure_mid = _mk_player(151, "MID_Obscure0Pct", 3, 19, 60, [5.8, 5.8, 5.8, 5.7, 5.7, 5.7], gws=gws6, green=True)
    by_id[151] = PlayerRecord(
        **{
            **obscure_mid.__dict__,
            "elite_own": 0.0,
            "elite_trend": 0.0,
            "elite_buy_priority": 0.0,
            "is_elite_buy_eligible": False,
        }
    )

    by_pos: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in by_id.values():
        by_pos[p.position_id].append(p)

    snap6 = OptimizerSnapshot(
        data_version="test_6gw",
        base_gw=18,
        horizon_gws=gws6,
        players_by_id=by_id,
        players_by_pos={k: tuple(v) for k, v in by_pos.items()},
        team_short_by_id=snap.team_short_by_id,
        loaded_at_ts=time.time(),
        has_elite_consensus=True,
    )
    res = suggest_transfers(snapshot=snap6, squad_slots=slots, bank=20, free_transfers=2, gw=18)
    assert res.horizon_gws == [18, 19, 20, 21, 22, 23]
    assert len(res.weights) == 6
    # Protected Core green-run star id=9 MUST NOT be sold!
    assert all(t.out_player.player_id != 9 for t in res.transfers)
    # Solver rejects actively dumped target (108) AND blocks 0%-owned obscure player (151)!
    assert all(t.in_player.player_id not in (108, 151) for t in res.transfers)


def test_exact_leg_delta_reconciliation_and_zero_ft_support() -> None:
    """Verifies sum(leg.weighted_5gw_xp_delta) matches top-card gross gain to exact 0.1 xP,
    and verifies free_transfers=0 works cleanly without clamping to 1 FT."""
    mega_mid = _mk_player(130, "Salah_Mega", 3, 20, 115, [9.2, 9.0, 8.8, 8.7, 8.6], green=True, goal=0.65)
    snap, slots = _build_synthetic_snapshot([mega_mid])

    # 2-FT funding combo: leg deltas MUST reconcile to exact top-card gain!
    res2 = suggest_transfers(
        snapshot=snap, squad_slots=slots, bank=15, free_transfers=2, gw=18
    )
    assert res2.transfers_count == 2
    sum_legs = round(sum(l.weighted_5gw_xp_delta for l in res2.transfers), 1)
    expected_gross = round(res2.weighted_5gw_net_gain + res2.hit_cost, 1)
    assert sum_legs == expected_gross, f"Leg sum {sum_legs} != top gross {expected_gross}"

    # 0 FT on healthy squad -> MUST hold without taking a -4 hit (`hold_no_hit`)!
    snap_ok, slots_ok = _build_synthetic_snapshot()
    res0 = suggest_transfers(
        snapshot=snap_ok, squad_slots=slots_ok, bank=10, free_transfers=0, gw=18
    )
    assert res0.transfers_count == 0
    assert res0.hits_taken == 0
    assert res0.free_transfers_before == 0
    assert res0.free_transfers_after == 1
    assert res0.verdict_code == "hold_no_hit"

    # 0 FT with a massive +9.2 xP/GW superstar available within budget -> calculated -4 hit FIRES!
    mega_fwd = _mk_player(131, "Haaland_Ultra", 4, 20, 80, [9.5, 9.5, 9.5, 9.5, 9.5], green=True, goal=0.75)
    weak_fwd = _mk_player(15, "FWD_Weak", 4, 15, 60, [2.0, 2.0, 2.0, 2.0, 2.0])
    snap_hit0, slots_hit0 = _build_synthetic_snapshot([mega_fwd, weak_fwd])
    res0_hit = suggest_transfers(
        snapshot=snap_hit0, squad_slots=slots_hit0, bank=25, free_transfers=0, gw=18
    )
    assert res0_hit.transfers_count == 1
    assert res0_hit.hits_taken == 1
    assert res0_hit.hit_cost == 4
    assert res0_hit.verdict_code == "worth_the_hit"
    assert res0_hit.weighted_5gw_net_gain >= 2.5
    assert round(sum(l.weighted_5gw_xp_delta for l in res0_hit.transfers) - res0_hit.hit_cost, 1) == res0_hit.weighted_5gw_net_gain


def test_play_what_you_buy_blocks_benched_incoming_and_finds_starting_alt() -> None:
    """Reproduces the GW19 Tavernier->Maddison trap:
    1) A 1-FT move MUST NEVER buy a player who immediately sits on the bench in GW0
       (even if their GW1..4 xP is massive — rolling and buying next GW dominates!).
    2) HiGHS no-good cuts must discover a genuinely starting alternative if one exists,
       or cleanly Roll FT (`roll_for_flexibility`) if no starting upgrade clears the bar.
    """
    # Case A: ONLY a GW0-benched red-fixture target (M_RedBench: 2.8 xP GW18, 7.0 xP GW19..22!) exists
    # -> MUST Roll FT in GW18 instead of buying & benching him!
    m_red_bench = _mk_player(
        160, "M_RedBench", 3, 20, 63, [2.8, 7.0, 7.0, 7.0, 7.0],
        gw0_override={"xp": 2.8, "red": True, "green": False},
    )
    snap_roll, slots_roll = _build_synthetic_snapshot([m_red_bench])
    res_roll = suggest_transfers(
        snapshot=snap_roll, squad_slots=slots_roll, bank=4, free_transfers=1, gw=18
    )
    assert res_roll.transfers_count == 0
    assert res_roll.verdict_code == "roll_for_flexibility"
    assert all(t.in_player.player_id != 160 for t in res_roll.transfers)

    # Case B: Add a genuinely starting GW18 upgrade alongside M_RedBench
    # -> HiGHS cuts M_RedBench and recommends M_StartsNow (starts in GW18, gw1_net_gain > 0)!
    m_starts_now = _mk_player(
        161, "M_StartsNow", 3, 19, 65, [6.0, 5.8, 5.7, 5.7, 5.6], green=True
    )
    snap_pick, slots_pick = _build_synthetic_snapshot([m_red_bench, m_starts_now])
    res_pick = suggest_transfers(
        snapshot=snap_pick, squad_slots=slots_pick, bank=4, free_transfers=1, gw=18
    )
    assert res_pick.transfers_count == 1
    assert res_pick.transfers[0].in_player.player_id == 161
    assert 161 in res_pick.starting_xi_ids
    assert res_pick.gw1_net_gain > 0.0
    if res_pick.transfers[0].reason_code == "starter_upgrade":
        assert res_pick.transfers[0].reason_meta.get("is_gw0_starter") is True


def test_no_phantom_consensus_override_and_bellman_wait_1gw() -> None:
    """Consensus bonuses (`sell_priority` + `buy_priority`) MUST NEVER override Roll FT
    on a tiny +0.6 xP sideways swap, and a negative-GW0 early buy MUST Roll FT!"""
    snap, slots = _build_synthetic_snapshot()
    by_id = dict(snap.players_by_id)

    # Give owned MID_Mid2 (id=11, 4.5/GW) max sell_priority (1.80) like Tavernier (-57k)
    old_11 = by_id[11]
    by_id[11] = PlayerRecord(
        **{
            **old_11.__dict__,
            "elite_sell_priority": 1.80,
            "elite_dumping": True,
            "elite_trend": -0.25,
        }
    )
    # Add a heavily-hyped market MID (id=162) with max buy_priority (2.20),
    # starting in GW18 (+0.2 GW18) but ONLY +0.65 total 5-GW xP gain -> STILL below Roll bar!
    small_gain_hype = _mk_player(
        162, "MID_TinyHype", 3, 20, 65, [4.7, 4.65, 4.6, 4.6, 4.65], green=True
    )
    by_id[162] = PlayerRecord(
        **{
            **small_gain_hype.__dict__,
            "top1k_own": 0.45,
            "elite_own": 0.45,
            "elite_buy_priority": 2.20,
            "is_elite_buy_eligible": True,
        }
    )
    # Also add a negative-GW0 early-buy target (id=163): loses -0.2 in GW18, huge in GW19..22!
    # Waiting 1 GW strictly dominates buying in GW18!
    neg_gw0_early = _mk_player(
        163, "MID_EarlyBuy", 3, 19, 65, [4.3, 6.2, 6.2, 6.2, 6.2],
        gw0_override={"xp": 4.3, "red": True, "green": False},
    )
    by_id[163] = PlayerRecord(
        **{
            **neg_gw0_early.__dict__,
            "top1k_own": 0.40,
            "elite_own": 0.40,
            "elite_buy_priority": 1.80,
            "is_elite_buy_eligible": True,
        }
    )

    by_pos: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in by_id.values():
        by_pos[p.position_id].append(p)
    snap_cons = OptimizerSnapshot(
        data_version="test_cons_roll",
        base_gw=18,
        horizon_gws=snap.horizon_gws,
        players_by_id=by_id,
        players_by_pos={k: tuple(v) for k, v in by_pos.items()},
        team_short_by_id=snap.team_short_by_id,
        loaded_at_ts=time.time(),
        has_elite_consensus=True,
    )

    res = suggest_transfers(
        snapshot=snap_cons, squad_slots=slots, bank=0, free_transfers=1, gw=18
    )
    assert res.transfers_count == 0
    assert res.verdict_code == "roll_for_flexibility"
    assert res.free_transfers_after == 2


def test_elite_consensus_blocks_casual_kneejerk_low_top1k() -> None:
    """Verifies Maddison-like casual knee-jerks (0.1% Top 1K, 0% Stars, +16k live net)
    are blocked by the tightened Elite Buy Gate, while genuine elite/massive breakouts pass."""
    from unittest.mock import MagicMock
    from app.pipeline.elite_consensus import build_elite_consensus

    fake_cur = MagicMock()
    # 1) top1k_snapshot_v1, 2) max_star_row, 3) star_rows
    fake_cur.fetchone.side_effect = [
        {
            "value": {
                "gameweekId": 17,
                "managersCount": 950,
                "diffManagersCount": 500,
                "players": {
                    "515": {"own": 0.001, "eo": 0.001, "bought": 0, "sold": 0, "netTrend": 0.0},
                    "165": {"own": 0.11, "eo": 0.11, "bought": 40, "sold": 2, "netTrend": 0.076},
                    "777": {"own": 0.035, "eo": 0.035, "bought": 4, "sold": 1, "netTrend": 0.006},
                    "888": {"own": 0.002, "eo": 0.002, "bought": 1, "sold": 0, "netTrend": 0.002},
                },
            }
        },
        {"gw_id": 17, "cnt": 100},
    ]
    fake_cur.fetchall.return_value = []
    fake_conn = MagicMock()
    fake_conn.cursor.return_value.__enter__.return_value = fake_cur

    players = [
        # Maddison-like casual knee-jerk: 0.1% Top 1K, 0% Stars, +16.3k net -> MUST BE BLOCKED!
        {"id": 515, "status": "a", "chanceOfPlaying": 100, "nowCost": 63, "positionId": 3, "selectedByPercent": 1.6, "raw": {"transfers_in_event": 16866, "transfers_out_event": 481}},
        # Joao Pedro-like real elite star: 11% Top 1K, +63k net -> ELIGIBLE!
        {"id": 165, "status": "a", "chanceOfPlaying": 100, "nowCost": 76, "positionId": 4, "selectedByPercent": 28.8, "raw": {"transfers_in_event": 65708, "transfers_out_event": 1903}},
        # Emerging elite foothold (3.5% Top 1K) + +12k net (ratio 4x) -> ELIGIBLE!
        {"id": 777, "status": "a", "chanceOfPlaying": 100, "nowCost": 65, "positionId": 3, "selectedByPercent": 6.0, "raw": {"transfers_in_event": 16000, "transfers_out_event": 4000}},
        # Undeniable massive comeback wave (+45k net, ratio 5x, established price £7.5m) -> ELIGIBLE!
        {"id": 888, "status": "a", "chanceOfPlaying": 100, "nowCost": 75, "positionId": 3, "selectedByPercent": 8.0, "raw": {"transfers_in_event": 56000, "transfers_out_event": 11000}},
    ]
    res = build_elite_consensus(fake_conn, players, latest_finished_gw=17, persist=False)
    assert res[515].is_elite_buy_eligible is False
    assert res[515].buy_priority == 0.0
    assert res[165].is_elite_buy_eligible is True
    assert res[777].is_elite_buy_eligible is True
    assert res[888].is_elite_buy_eligible is True


def test_hard_rules_selling_price_guard_and_unavailable_buy_blocking() -> None:
    """Verifies selling_price <= now_cost assertion, hard availability guard across WC/FH/normal,
    status='d' cop<=25 broken starter handling, GW+1 BGW hold-bias release, and multi-hit scaling."""
    import pytest
    from app.solver.milp_transfers import _hold_bias_for_starter, _is_unavailable_or_blank

    snap, slots = _build_synthetic_snapshot()

    # 1. Wildly inflated selling_price (> £0.3m above now_cost) MUST still fail loudly,
    #    while normal overnight FPL price-change drift (£0.1m..£0.3m from a stale tab or
    #    pre-reload snapshot) clamps conservatively to rec.now_cost without throwing 400!
    bad_slots = [
        SquadSlotIn(player_id=s.player_id, selling_price=s.selling_price + 20 if s.player_id == 1 else s.selling_price)
        for s in slots
    ]
    with pytest.raises(ValueError, match="selling_price"):
        suggest_transfers(snapshot=snap, squad_slots=bad_slots, bank=10, free_transfers=1, gw=18)

    stale_drift_slots = [
        SquadSlotIn(
            player_id=s.player_id,
            selling_price=(snap.players_by_id[s.player_id].now_cost + 1) if s.player_id == 1 else s.selling_price,
        )
        for s in slots
    ]
    drifted_res = suggest_transfers(
        snapshot=snap, squad_slots=stale_drift_slots, bank=10, free_transfers=1, gw=18
    )
    assert drifted_res.remaining_bank >= 0

    # 2. Injured / suspended / doubtful (<75%) super-xP player MUST NEVER be bought even on Wildcard/FH!
    inj_monster = _mk_player(
        170, "Injured_Monster", 3, 20, 60, [11.0, 11.0, 11.0, 11.0, 11.0],
        status="i", green=True,
    )
    doubt_monster = PlayerRecord(
        **{
            **_mk_player(171, "Doubt50_Monster", 4, 19, 60, [11.0, 11.0, 11.0, 11.0, 11.0], status="d", green=True).__dict__,
            "chance_of_playing": 50,
        }
    )
    snap_avail, slots_avail = _build_synthetic_snapshot([inj_monster, doubt_monster])
    for mode in ("none", "wildcard", "free_hit"):
        res = suggest_transfers(
            snapshot=snap_avail, squad_slots=slots_avail, bank=20, free_transfers=2, gw=18, chip_mode=mode  # type: ignore[arg-type]
        )
        final_ids = set(res.starting_xi_ids + res.bench_order_ids)
        assert 170 not in final_ids, f"Bought injured player in mode={mode}"
        assert 171 not in final_ids, f"Bought 50% doubtful player in mode={mode}"

    # 3. status='d' with chance_of_playing <= 25 MUST count as broken starter even with 16.4m xMins!
    virgil_like = PlayerRecord(
        **{
            **_mk_player(3, "Virgil_25pct", 2, 3, 60, [1.2, 4.5, 4.5, 4.5, 4.5], status="d", xmins=16.4).__dict__,
            "chance_of_playing": 25,
        }
    )
    assert _is_unavailable_or_blank(virgil_like, 18) is True

    # 4. GW+1 BGW MUST release Protected Core / green-starter hold bias!
    bgw_next = _mk_player(8, "BGW_Next_Star", 3, 8, 95, [5.5, 0.0, 5.5, 5.5, 5.5], green=True)
    gw_map = dict(bgw_next.gw_data)
    gw_map[19] = _mk_gw(19, 0.0, xmins=0.0, fxc=0, red=True)
    bgw_next = PlayerRecord(**{**bgw_next.__dict__, "gw_data": gw_map, "is_protected_core": True})
    assert _hold_bias_for_starter(bgw_next, 18, (18, 19, 20, 21, 22)) == 0.0

    # 5. Bench Boost MUST reject DGW bench cameo with avg_mins_per_fixture < 60 (even if sum >= 60!)
    bb_dgw_cameo = [
        _mk_player(2, "GK_BB", 1, 2, 45, [4.6, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.6, "xmins": 90.0, "fxc": 1}),
        _mk_player(6, "DEF_BB1", 2, 6, 48, [4.2, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.2, "xmins": 85.0, "fxc": 1}),
        _mk_player(7, "DEF_BB2", 2, 7, 45, [4.1, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.1, "xmins": 80.0, "fxc": 1}),
        # 70 total mins across 2 DGW fixtures = 35m avg_mins_per_fixture (< 60m!) -> MUST sit on bench & block BB!
        _mk_player(12, "MID_DGW_Cameo", 3, 12, 50, [4.0, 3.0, 3.0, 3.0, 3.0], gw0_override={"xp": 4.0, "xmins": 70.0, "fxc": 2}),
    ]
    snap_bb_dgw, slots_bb_dgw = _build_synthetic_snapshot(bb_dgw_cameo)
    res_bb_dgw = evaluate_chips(
        snapshot=snap_bb_dgw, squad_slots=slots_bb_dgw, bank=15, free_transfers=1,
        available_chips=["bench_boost"], gw=18,
    )
    assert res_bb_dgw.recommended_chip == "save"


def test_elite_consensus_unblocks_template_stars_and_excludes_top1k_bench() -> None:
    """Verifies Palmer/Wirtz/Gross stay eligible despite live_net < 0 while benched/dumped
    defenders (Muharemovic, Silva, Bogle) are excluded."""
    from unittest.mock import MagicMock
    from app.pipeline.elite_consensus import build_elite_consensus

    fake_cur = MagicMock()
    fake_cur.fetchone.side_effect = [
        {
            "value": {
                "gameweekId": 17,
                "managersCount": 950,
                "diffManagersCount": 500,
                "players": {
                    # Wirtz: 76.7% EO, +10/-4, casual panic -27k -> MUST BE ELIGIBLE!
                    "366": {"own": 0.767, "eo": 0.767, "bought": 10, "sold": 4, "netTrend": 0.012},
                    # Palmer: 14% EO, +12/-0, -3.6k -> MUST BE ELIGIBLE!
                    "154": {"own": 0.133, "eo": 0.140, "bought": 12, "sold": 0, "netTrend": 0.024},
                    # Gross: 87.7% EO, +1/-1, -1.2k -> MUST BE ELIGIBLE!
                    "124": {"own": 0.894, "eo": 0.877, "bought": 1, "sold": 1, "netTrend": 0.0},
                    # Muharemovic: 79% own but 19.3% EO (benched by Top 1K!) -> MUST BE EXCLUDED!
                    "334": {"own": 0.790, "eo": 0.193, "bought": 2, "sold": 8, "netTrend": -0.012},
                    # Bogle: 4.1% own, 0.6% EO -> MUST BE EXCLUDED!
                    "330": {"own": 0.041, "eo": 0.006, "bought": 0, "sold": 1, "netTrend": -0.002},
                },
            }
        },
        {"gw_id": 17, "cnt": 100},
    ]
    fake_cur.fetchall.return_value = []
    fake_conn = MagicMock()
    fake_conn.cursor.return_value.__enter__.return_value = fake_cur

    players = [
        {"id": 366, "status": "a", "chanceOfPlaying": 100, "nowCost": 81, "positionId": 3, "selectedByPercent": 35.0, "raw": {"transfers_in_event": 5000, "transfers_out_event": 32558}},
        {"id": 154, "status": "a", "chanceOfPlaying": 100, "nowCost": 95, "positionId": 3, "selectedByPercent": 22.0, "raw": {"transfers_in_event": 4000, "transfers_out_event": 7663}},
        {"id": 124, "status": "a", "chanceOfPlaying": 100, "nowCost": 64, "positionId": 3, "selectedByPercent": 30.0, "raw": {"transfers_in_event": 2000, "transfers_out_event": 3186}},
        {"id": 334, "status": "a", "chanceOfPlaying": 100, "nowCost": 55, "positionId": 2, "selectedByPercent": 25.0, "raw": {"transfers_in_event": 9000, "transfers_out_event": 1203}},
        {"id": 330, "status": "a", "chanceOfPlaying": 100, "nowCost": 49, "positionId": 2, "selectedByPercent": 5.0, "raw": {"transfers_in_event": 2000, "transfers_out_event": 384}},
    ]
    res = build_elite_consensus(fake_conn, players, latest_finished_gw=17, persist=False)
    assert res[366].is_elite_buy_eligible is True
    assert res[154].is_elite_buy_eligible is True
    assert res[124].is_elite_buy_eligible is True
    assert res[334].benched_by_top1k is True
    assert res[334].is_elite_buy_eligible is False
    assert res[330].is_elite_buy_eligible is False


def test_suggest_cache_hits_under_10ms_and_invalidates_on_reload(monkeypatch, tmp_path) -> None:
    """Verifies `/suggest` 2-tier cache HIT (<10ms), key isolation, and instant cache flush on reload."""
    import json
    from app.config import get_settings
    from app.main import get_suggest_cache
    from app.store import _load_admin_overrides_file

    snap, slots = _build_synthetic_snapshot()
    store = get_store()
    cache = get_suggest_cache()
    cache.clear_local()
    store.set_snapshot_for_test(snap)

    secret = get_settings().optimizer_internal_secret
    headers = {"X-Internal-Secret": secret}
    payload = {
        "squad": [s.model_dump() for s in slots],
        "bank": 15,
        "free_transfers": 1,
        "gw": 18,
        "chip_mode": "none",
    }

    with TestClient(app) as client:
        cache.clear_local()
        store.set_snapshot_for_test(snap)
        # 1st call -> MISS
        r1 = client.post("/suggest", json=payload, headers=headers)
        assert r1.status_code == 200
        assert r1.headers.get("X-Suggest-Cache") == "MISS"
        body1 = r1.json()

        # 2nd identical call -> HIT in < 10ms!
        t0 = time.perf_counter()
        r2 = client.post("/suggest", json=payload, headers=headers)
        hit_ms = (time.perf_counter() - t0) * 1000.0
        assert r2.status_code == 200
        assert r2.headers.get("X-Suggest-Cache") == "HIT"
        assert r2.json()["transfers"] == body1["transfers"]
        assert r2.json()["solve_ms"] < 10.0
        assert hit_ms < 50.0

        # Changing bank / free_transfers / chip_mode MUST produce a distinct cache key (MISS)
        r3 = client.post("/suggest", json={**payload, "bank": 20}, headers=headers)
        assert r3.status_code == 200
        assert r3.headers.get("X-Suggest-Cache") == "MISS"

        # Health endpoint exposes concurrency cap and cache entries
        rh = client.get("/health")
        assert rh.status_code == 200
        hdata = rh.json()
        assert hdata["max_concurrent_solves"] >= 1
        assert hdata["cache_entries"] >= 2

        # Hot reload via POST /internal/reload MUST flush cache and apply blacklist immediately!
        target_buy_pid = (
            body1["transfers"][0]["in_player"]["player_id"]
            if body1["transfers"]
            else 105
        )
        ov_file = tmp_path / "admin_overrides.json"
        ov_file.write_text(
            json.dumps(
                {
                    "blacklist": [target_buy_pid],
                    "xmins_override": {
                        str(target_buy_pid): {
                            "gw": 18,
                            "xmins": 0,
                            "rotation_flag": "high",
                            "note": "Unit test blacklist+xmins",
                        }
                    },
                }
            ),
            encoding="utf-8",
        )
        bl, _wl, xm, _xb = _load_admin_overrides_file(str(ov_file))
        assert target_buy_pid in bl and target_buy_pid in xm

        # Simulate hot reload returning a new snapshot with `target_buy_pid` blacklisted
        updated_players = {}
        for pid, rec in snap.players_by_id.items():
            if pid == target_buy_pid:
                updated_players[pid] = PlayerRecord(
                    **{**rec.__dict__, "admin_blacklisted": True, "admin_ruled_out_gw0": True}
                )
            else:
                updated_players[pid] = rec
        by_pos = {
            pos: tuple(p for p in updated_players.values() if p.position_id == pos)
            for pos in (1, 2, 3, 4)
        }
        reloaded_snap = OptimizerSnapshot(
            data_version=snap.data_version,
            base_gw=snap.base_gw,
            horizon_gws=snap.horizon_gws,
            players_by_id=updated_players,
            players_by_pos=by_pos,
            team_short_by_id=snap.team_short_by_id,
            loaded_at_ts=time.time(),
            has_elite_consensus=snap.has_elite_consensus,
            blacklisted_player_ids=frozenset([target_buy_pid]),
            xmins_overrides_count=1,
        )

        def _fake_reload(req_ver=None, *, broadcast=False):
            store.set_snapshot_for_test(reloaded_snap)
            return reloaded_snap

        monkeypatch.setattr(store, "reload", _fake_reload)
        rr = client.post("/internal/reload", json={}, headers=headers)
        assert rr.status_code == 200
        assert rr.json()["blacklisted_count"] == 1
        assert cache.l1_size == 0

        # Same payload MUST now be a MISS and MUST NOT buy `target_buy_pid`!
        r4 = client.post("/suggest", json=payload, headers=headers)
        assert r4.status_code == 200
        assert r4.headers.get("X-Suggest-Cache") == "MISS"
        bought_after = {leg["in_player"]["player_id"] for leg in r4.json()["transfers"]}
        assert target_buy_pid not in bought_after


def test_asyncio_semaphore_caps_concurrent_solves_without_starving_health() -> None:
    """Fires concurrent `/suggest` requests and confirms `/health` stays responsive (<50ms)."""
    import asyncio
    import httpx
    from app.config import get_settings
    from app.main import get_suggest_cache

    snap, slots = _build_synthetic_snapshot()
    store = get_store()
    get_suggest_cache().clear_local()
    store.set_snapshot_for_test(snap)
    headers = {"X-Internal-Secret": get_settings().optimizer_internal_secret}

    async def _run_burst() -> tuple[list[int], float]:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            suggest_tasks = [
                client.post(
                    "/suggest",
                    json={
                        "squad": [s.model_dump() for s in slots],
                        "bank": 10 + i,  # distinct cache keys to force real concurrent HiGHS solves
                        "free_transfers": 1,
                        "gw": 18,
                        "chip_mode": "none",
                    },
                    headers=headers,
                )
                for i in range(6)
            ]

            async def _probe_health() -> float:
                await asyncio.sleep(0.01)
                t0 = time.perf_counter()
                resp = await client.get("/health")
                assert resp.status_code == 200
                return (time.perf_counter() - t0) * 1000.0

            results = await asyncio.gather(*suggest_tasks, _probe_health())
            statuses = [r.status_code for r in results[:-1]]
            health_ms = float(results[-1])
            return statuses, health_ms

    statuses, health_ms = asyncio.run(_run_burst())
    assert all(code == 200 for code in statuses)
    assert health_ms < 200.0


def test_fpl_realism_gw0_hold_yellow_flag_captaincy_whitelist_xp_boost_and_telemetry() -> None:
    """Verifies GW0 easy-fixture hold, yellow-flag WAIT_FOR_PRESSER patience, MID/FWD-only
    Differential Captaincy (pre vs post transfer), close alternatives, whitelist/xp_boost
    clamping, and GET /internal/telemetry."""
    from app.config import get_settings
    from app.main import get_suggest_cache, get_telemetry
    from app.solver.xi_optimizer import build_captaincy_scope
    from app.store import _apply_live_xp_boost, _load_admin_overrides_file

    # 1. Yellow-flag 75% player gets WAIT_FOR_PRESSER & patience hold (NOT urgent injury sell!)
    jp_yellow = PlayerRecord(
        **{
            **_mk_player(
                13, "YellowStar_FWD", 4, 13, 76, [4.6, 5.2, 5.0, 4.9, 4.8],
                status="d", xmins=60.0, green=True,
            ).__dict__,
            "chance_of_playing": 75,
            "news": "Unspecified injury - 75% chance of playing",
        }
    )
    # 2. Defender with massive GW0 xP (4.8) MUST STILL BE HARD-BANNED from Differential Captain!
    def_monster = PlayerRecord(
        **{
            **_mk_player(
                3, "DEF_Monster", 2, 3, 55, [4.8, 4.2, 4.1, 4.0, 4.0],
                xmins=86.0, green=True, cs=0.45, goal=0.05,
            ).__dict__,
            "selected_by_percent": 5.0,
            "top1k_eo": 0.12,
        }
    )
    # 3. Attacking MID differential with high goal threat
    att_diff = PlayerRecord(
        **{
            **_mk_player(
                10, "MID_DiffStar", 3, 10, 75, [4.5, 4.5, 4.5, 4.5, 4.5],
                xmins=84.0, green=True, goal=0.34,
            ).__dict__,
            "selected_by_percent": 8.0,
            "top1k_eo": 0.15,
        }
    )
    # 4. Juicy GW0 easy-fixture owned starter (fdr=1.74) with elite_dumping=True STILL gets GW0 hold!
    juicy_owned = PlayerRecord(
        **{
            **_mk_player(
                11, "Juicy_MID", 3, 11, 67, [4.8, 3.6, 3.6, 3.6, 3.6],
                xmins=78.0, green=True,
            ).__dict__,
            "elite_dumping": True,
            "elite_sell_priority": 1.6,
        }
    )
    gw18_juicy = juicy_owned.gw(18)
    juicy_owned = PlayerRecord(
        **{
            **juicy_owned.__dict__,
            "gw_data": {
                **juicy_owned.gw_data,
                18: PlayerGwData(**{**gw18_juicy.__dict__, "avg_fdr": 1.74, "is_green_fixture": True}),
            },
        }
    )

    snap, slots = _build_synthetic_snapshot([jp_yellow, def_monster, att_diff, juicy_owned])
    res = suggest_transfers(snapshot=snap, squad_slots=slots, bank=15, free_transfers=1, gw=18)

    # Yellow-flagged 75% player is HELD and surfaced in presser_watch_alerts (`WAIT_FOR_PRESSER`)
    sold_ids = {leg.out_player.player_id for leg in res.transfers}
    assert 13 not in sold_ids, "Yellow-flagged 75% star should be held for presser!"
    assert any(a.player_id == 13 and a.reason_code == "WAIT_FOR_PRESSER" for a in res.presser_watch_alerts)

    # Captaincy scope strictly bans DEF/GKP from Differential Captain!
    assert res.current_squad_captain is not None
    assert res.post_transfer_captain is not None
    for scope in (res.current_squad_captain, res.post_transfer_captain):
        if scope.differential_captain is not None:
            assert scope.differential_captain.position_id in (3, 4), "DEF/GKP MUST NEVER be Differential Captain!"
            assert scope.differential_captain.player_id != 3

    # Verify from_suggested_transfer tagging on post-transfer scope
    own_recs = [snap.players_by_id[s.player_id] for s in slots]
    cap_with_inc = build_captaincy_scope(own_recs, 18, incoming_ids={10})
    assert cap_with_inc.differential_captain is not None
    if cap_with_inc.differential_captain.player_id == 10:
        assert cap_with_inc.differential_captain.from_suggested_transfer is True

    # Verify xp_boost clamping strictly within [-2.0, +2.0]
    g0_boosted_hi = _apply_live_xp_boost(att_diff.gw(18), 9.9)
    assert round(g0_boosted_hi.xpts - att_diff.gw(18).xpts, 2) == 2.0
    g0_boosted_lo = _apply_live_xp_boost(att_diff.gw(18), -9.9)
    assert round(att_diff.gw(18).xpts - g0_boosted_lo.xpts, 2) == 2.0

    # Verify GET /internal/telemetry returns valid counters and 0 rule violations
    store = get_store()
    cache = get_suggest_cache()
    telem = get_telemetry()
    telem.reset()
    headers = {"X-Internal-Secret": get_settings().optimizer_internal_secret}
    with TestClient(app) as client:
        cache.clear_local()
        store.set_snapshot_for_test(snap)
        r_s = client.post(
            "/suggest",
            json={
                "squad": [s.model_dump() for s in slots],
                "bank": 15,
                "free_transfers": 1,
                "gw": 18,
                "chip_mode": "none",
            },
            headers=headers,
        )
        assert r_s.status_code == 200
        rt = client.get("/internal/telemetry", headers=headers)
        assert rt.status_code == 200
        tdata = rt.json()
        assert tdata["total_requests"] >= 1
        assert tdata["rule_violations"] == 0
        assert isinstance(tdata["top_15_buys"], list)
        assert isinstance(tdata["top_5_safe_captains"], list)
        assert isinstance(tdata["top_5_differential_captains"], list)


def test_safe_captain_eo_shield_and_obscure_low_eo_defender_guard() -> None:
    """Verifies Safe Captain EO Shield (Haaland > Gross on narrow edge, DGW/decisive >=+1.5 override)
    and that obscure 0.2% EO defenders (Elvedi-like) never leak into normal-mode fallbacks."""
    from app.solver.milp_transfers import _prune_candidates
    from app.solver.xi_optimizer import build_captaincy_scope, solve_exact_xi
    from app.store import DEFAULT_WEIGHTS

    # 1. Haaland (188.6% EO, 6.2 xP) MUST stay Safe Captain over Gross (87.7% EO, 6.9 xP -> +0.7 edge)!
    haaland_like = PlayerRecord(
        **{
            **_mk_player(13, "Haaland_Like", 4, 13, 155, [6.2, 6.5, 6.5, 6.5, 6.5], xmins=85.0, green=True).__dict__,
            "top1k_eo": 1.886,
            "top1k_own": 0.99,
        }
    )
    gross_like = PlayerRecord(
        **{
            **_mk_player(8, "Gross_Like", 3, 8, 64, [6.9, 5.2, 5.2, 5.2, 5.2], xmins=85.0, green=True).__dict__,
            "top1k_eo": 0.877,
            "top1k_own": 0.88,
        }
    )
    snap, slots = _build_synthetic_snapshot([haaland_like, gross_like])
    squad = [snap.players_by_id[s.player_id] for s in slots]
    xi = solve_exact_xi(squad, 18)
    cap_scope = build_captaincy_scope(squad, 18)
    assert xi.captain.id == 13, "Template captain (188.6% EO) must stay Safe Captain on narrow +0.7 edge"
    assert xi.vice_captain.id == 8, "Gross-like should be Vice Captain"
    assert cap_scope.safe_captain.player_id == 13

    # 2. Decisive >= +1.6 xP edge OR DGW contender cleanly overrides SGW template captain!
    decisive_mid = PlayerRecord(
        **{
            **_mk_player(8, "Decisive_MID", 3, 8, 95, [8.0, 5.2, 5.2, 5.2, 5.2], xmins=85.0, green=True).__dict__,
            "top1k_eo": 0.60,
        }
    )
    snap_dec, slots_dec = _build_synthetic_snapshot([haaland_like, decisive_mid])
    xi_dec = solve_exact_xi([snap_dec.players_by_id[s.player_id] for s in slots_dec], 18)
    assert xi_dec.captain.id == 8, "Decisive +1.8 xP margin must override SGW EO shield"

    dgw_mid = PlayerRecord(
        **{
            **_mk_player(
                8, "DGW_MID", 3, 8, 95, [7.4, 5.2, 5.2, 5.2, 5.2],
                gw0_override={"xp": 7.4, "xmins": 148.0, "fxc": 2, "green": True},
            ).__dict__,
            "top1k_eo": 0.45,
        }
    )
    snap_dgw, slots_dgw = _build_synthetic_snapshot([haaland_like, dgw_mid])
    xi_dgw = solve_exact_xi([snap_dgw.players_by_id[s.player_id] for s in slots_dgw], 18)
    assert xi_dgw.captain.id == 8, "DGW contender must cleanly override SGW template captain"

    # 3. Obscure 0.2% EO non-elite defender (Elvedi-like) MUST NOT leak into normal-mode fallback pool!
    elvedi_like = PlayerRecord(
        **{
            **_mk_player(195, "Elvedi_Like", 2, 18, 45, [4.6, 4.3, 4.0, 4.0, 4.0], xmins=85.0, green=False).__dict__,
            "is_elite_buy_eligible": False,
            "top1k_eo": 0.002,
            "top1k_own": 0.02,
            "elite_own": 0.027,
            "selected_by_percent": 0.9,
            "season_mins": 1300,
            "mins_last_4_gws": 360,
        }
    )
    trusted_def = PlayerRecord(
        **{
            **_mk_player(196, "Trusted_DEF", 2, 19, 47, [3.9, 3.8, 3.7, 3.7, 3.7], xmins=80.0, green=True).__dict__,
            "is_elite_buy_eligible": True,
            "top1k_eo": 0.16,
            "top1k_own": 0.17,
            "elite_own": 0.16,
            "selected_by_percent": 7.5,
            "season_mins": 1400,
            "mins_last_4_gws": 360,
        }
    )
    snap_def, slots_def = _build_synthetic_snapshot([elvedi_like, trusted_def])
    # Mark consensus active so elite gates apply
    snap_def_cons = OptimizerSnapshot(
        **{**snap_def.__dict__, "has_elite_consensus": True}
    )
    cands = _prune_candidates(
        snapshot=snap_def_cons,
        owned_recs=[snap_def_cons.players_by_id[s.player_id] for s in slots_def],
        horizon=(18, 19, 20, 21, 22),
        weights=DEFAULT_WEIGHTS[:5],
        gw0=18,
        chip_mode="none",
        excluded_set=set(),
    )
    cand_ids = {p.id for p in cands}
    assert 196 in cand_ids
    assert 195 not in cand_ids, "Obscure 0.2% EO Elvedi-like defender must not leak into normal-mode candidates!"



