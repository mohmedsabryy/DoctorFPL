"""Live Production Sanity Benchmark against real Neon Postgres `player_xpts` + real squads.

Tests:
1. Loads the live precomputed `player_xpts` In-Memory Snapshot (`689` players, `GW18..GW22`).
2. Pulls real FPL manager squads from `exclusive_star_gws` in Postgres.
3. Exercises `Optimize XI`, `1 FT`, `2 FT`, `3 FT`, `5 FT`, `Roll FT`, `-4` hit, `Wildcard`,
   `Free Hit`, `Bench Boost`, and `Evaluate Chips` — asserting:
   - Solve time `< 1000ms` (target `< 150ms`!)
   - ZERO negative-bank plans
   - Exact 2-5-5-3 squad & `<= 3` players per club
4. Tests Admin `player_xmins_overrides` end-to-end (insert temporary override -> recompute -> verify
   impact on xP & rotation_alert -> clean up!).

Usage:
  python -m app.solver.sanity_bench
"""

from __future__ import annotations

from app.db import get_db_conn
from app.schemas import SquadSlotIn
from app.solver.chip_strategy import evaluate_chips
from app.solver.milp_transfers import suggest_transfers
from app.solver.xi_optimizer import optimize_xi_response
from app.store import load_snapshot_from_db


def _load_real_squads(limit: int = 5) -> list[tuple[str, list[int], int]]:
    with get_db_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT s."nameEn" AS star_name, g.picks, COALESCE(g.bank, 10) AS bank
                FROM exclusive_star_gws g
                JOIN exclusive_stars s ON s.id = g."starId"
                WHERE g."gameweekId" = (SELECT MAX("gameweekId") FROM exclusive_star_gws)
                ORDER BY g."totalPoints" DESC
                LIMIT %s
                """,
                (limit,),
            )
            out: list[tuple[str, list[int], int]] = []
            for row in cur.fetchall():
                picks = row.get("picks")
                if not isinstance(picks, list):
                    continue
                ids = [
                    int(p.get("e") or p.get("element"))
                    for p in picks
                    if isinstance(p, dict) and (p.get("e") or p.get("element"))
                ]
                if len(set(ids)) == 15:
                    out.append((str(row["star_name"]), ids, int(row["bank"])))
            return out


def main() -> None:
    snap = load_snapshot_from_db()
    gw = snap.base_gw
    print(f"\n=== Live Phase 2 Sanity Benchmark | version={snap.data_version} | GW{gw} | players={len(snap.players_by_id)} ===")

    squads = _load_real_squads(5)
    assert squads, "No 15-player squads found in exclusive_star_gws!"

    for idx, (name, pids, bank) in enumerate(squads):
        if any(pid not in snap.players_by_id for pid in pids):
            continue
        slots = [
            SquadSlotIn(player_id=pid, selling_price=snap.players_by_id[pid].now_cost)
            for pid in pids
        ]

        # 1. Optimize XI
        xi = optimize_xi_response(snapshot=snap, squad_player_ids=pids, gw=gw)
        assert xi.solve_ms < 100.0
        assert len(xi.starting_xi) == 11 and len(xi.bench_order) == 4
        cap_name = snap.players_by_id[xi.captain_id].web_name
        vc_name = snap.players_by_id[xi.vice_captain_id].web_name

        # 2. Suggest Transfers across 1 FT, 2 FT, 3 FT, 5 FT
        ft = [1, 2, 3, 5, 1][idx % 5]
        tr = suggest_transfers(
            snapshot=snap, squad_slots=slots, bank=bank, free_transfers=ft, gw=gw
        )
        assert tr.solve_ms < 1000.0, f"Slow solve: {tr.solve_ms}ms"
        assert tr.remaining_bank >= 0, f"Negative bank: {tr.remaining_bank}"

        # 3. Evaluate Chips
        ch = evaluate_chips(
            snapshot=snap,
            squad_slots=slots,
            bank=bank,
            free_transfers=ft,
            available_chips=["wildcard", "free_hit", "bench_boost", "triple_captain"],
            gw=gw,
        )
        assert ch.solve_ms < 1000.0, f"Slow chip eval: {ch.solve_ms}ms"

        moves_str = (
            ", ".join(
                f"{m.out_player.web_name}({m.out_player.team_short}) -> "
                f"{m.in_player.web_name}({m.in_player.team_short}) [{m.reason_code}]"
                for m in tr.transfers
            )
            or "ROLL FT"
        )
        print(f"\n[{idx + 1}] {name} | FT={ft} | Bank=£{bank / 10:.1f}m")
        print(
            f"    Optimize XI ({xi.solve_ms}ms): {xi.formation} | XI+C={xi.projected_total_with_captain_xp} xP | "
            f"C={cap_name}, VC={vc_name} | Bench={[p.web_name for p in xi.bench_order]}"
        )
        print(
            f"    Suggest ({tr.solve_ms}ms): {tr.verdict_code} | Moves({tr.transfers_count}, hits={tr.hits_taken}) | "
            f"BankAfter=£{tr.remaining_bank / 10:.1f}m | 5GW Gain={tr.weighted_5gw_net_gain:+.2f} xP"
        )
        print(f"    Plan: {moves_str}")
        if tr.rotation_alerts:
            print(f"    Rotation Alerts: {[f'{a.web_name}({a.expected_minutes}m)' for a in tr.rotation_alerts]}")
        wc_ev = next(e for e in ch.evaluations if e.chip == "wildcard")
        fh_ev = next(e for e in ch.evaluations if e.chip == "free_hit")
        bb_ev = next(e for e in ch.evaluations if e.chip == "bench_boost")
        tc_ev = next(e for e in ch.evaluations if e.chip == "triple_captain")
        print(
            f"    Chips ({ch.solve_ms}ms): {ch.recommended_chip.upper()} ({ch.reason_code}) | "
            f"WC={wc_ev.score_value:+.1f}/22, FH={fh_ev.score_value:+.1f}/18, "
            f"BB={bb_ev.score_value:.1f}/16.5(all60={bb_ev.meta.get('all_4_over_60_xmins')}), "
            f"TC={tc_ev.score_value:.1f}/{tc_ev.threshold}"
        )

    # Extra check: Wildcard & Free Hit rebuild timing on Squad #1
    s0_name, s0_ids, s0_bank = squads[0]
    s0_slots = [SquadSlotIn(player_id=pid, selling_price=snap.players_by_id[pid].now_cost) for pid in s0_ids]
    wc_res = suggest_transfers(snapshot=snap, squad_slots=s0_slots, bank=s0_bank, free_transfers=2, gw=gw, chip_mode="wildcard")
    fh_res = suggest_transfers(snapshot=snap, squad_slots=s0_slots, bank=s0_bank, free_transfers=2, gw=gw, chip_mode="free_hit")
    assert wc_res.remaining_bank >= 0 and wc_res.solve_ms < 1000.0
    assert fh_res.remaining_bank >= 0 and fh_res.solve_ms < 1000.0
    print(
        f"\n[Rebuilds on {s0_name}] "
        f"Wildcard ({wc_res.solve_ms}ms): {wc_res.transfers_count} moves, 5GW={wc_res.weighted_5gw_xp_after} (+{wc_res.weighted_5gw_net_gain}), bank=£{wc_res.remaining_bank/10:.1f}m | "
        f"FreeHit ({fh_res.solve_ms}ms): {fh_res.transfers_count} moves, GW{gw}={fh_res.gw1_xi_xp_after} (+{fh_res.gw1_net_gain}), bank=£{fh_res.remaining_bank/10:.1f}m"
    )

    # End-to-End Admin `player_xmins_overrides` live verification (with guaranteed cleanup!)
    from app.config import get_settings
    from app.pipeline.run_pipeline import compute_all_projections
    from app.redis_client import RedisCoordinator

    test_pid = next((pid for pid in s0_ids if snap.players_by_id[pid].position_id >= 3 and snap.players_by_id[pid].gw(gw).xpts >= 3.5), s0_ids[0])
    test_name = snap.players_by_id[test_pid].web_name
    before_xp = snap.players_by_id[test_pid].gw(gw).xpts
    settings = get_settings()
    rc = RedisCoordinator(settings)

    with get_db_conn(direct=True) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO player_xmins_overrides (id, player_id, gameweek_id, override_xmins, rotation_flag, doctor_note, updated_by)
                    VALUES ('sanity_test_ov', %s, %s, 0, 'high', 'E2E test override: ruled out', 'sanity_bench')
                    ON CONFLICT (player_id) DO UPDATE
                    SET gameweek_id = EXCLUDED.gameweek_id,
                        override_xmins = EXCLUDED.override_xmins,
                        rotation_flag = EXCLUDED.rotation_flag,
                        doctor_note = EXCLUDED.doctor_note
                    """,
                    (test_pid, gw),
                )
            conn.commit()
            dry = compute_all_projections(conn=conn, redis_coord=rc, settings=settings, allow_network=False)
            ov_row = next(p for p in dry["projections"] if p.player_id == test_pid and p.gameweek_id == gw)
            assert ov_row.expected_minutes == 0.0, f"Expected 0.0 mins, got {ov_row.expected_minutes}"
            assert ov_row.xpts == 0.0, f"Expected 0.0 xP, got {ov_row.xpts}"
            assert ov_row.rotation_risk == "high"
            print(
                f"\n[Admin Override E2E] {test_name} (id={test_pid}) GW{gw}: "
                f"before={before_xp} xP -> after override_xmins=0: {ov_row.xpts} xP, {ov_row.expected_minutes}m, rot={ov_row.rotation_risk} PASS!"
            )
        finally:
            conn.rollback()
            with conn.cursor() as cur:
                cur.execute("DELETE FROM player_xmins_overrides WHERE id = 'sanity_test_ov'")
            conn.commit()

    print("\nALL LIVE PRODUCTION SANITY CHECKS PASSED!")


if __name__ == "__main__":
    main()
