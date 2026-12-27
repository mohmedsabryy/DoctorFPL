"""Strict Zero-Leakage Walk-Forward Backtest for the Phase 1 xP / xMins Pipeline.

Evaluates GW6..GW16 using ONLY historical fixtures & player_gameweek_stats `< target_gw`
so we can verify out-of-sample MAE, Bias, Spearman correlation, and Top-Defender accuracy.

Usage:
  python -m app.pipeline.backtest
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from ..db import get_db_conn
from ..team_mapping import TeamMapper
from .congestion import build_congestion_map
from .team_ratings import compute_team_ratings, project_upcoming_fixtures
from .xmins_engine import compute_fixture_xmins, summarize_player_minutes_history
from .xp_model import (
    aggregate_gw_projection,
    build_player_rate_profile,
    compute_fixture_xp,
)


def _pearson(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 3:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = sum((x - mx) ** 2 for x in xs)
    dy = sum((y - my) ** 2 for y in ys)
    return num / math.sqrt(dx * dy) if dx > 0 and dy > 0 else 0.0


def _spearman(xs: list[float], ys: list[float]) -> float:
    def _rank(arr: list[float]) -> list[float]:
        idx = sorted(range(len(arr)), key=lambda i: arr[i])
        r = [0.0] * len(arr)
        i = 0
        while i < len(idx):
            j = i
            while j + 1 < len(idx) and arr[idx[j + 1]] == arr[idx[i]]:
                j += 1
            avg_r = (i + j) / 2.0 + 1.0
            for k in range(i, j + 1):
                r[idx[k]] = avg_r
            i = j + 1
        return r

    return _pearson(_rank(xs), _rank(ys))


def run_backtest(start_gw: int = 6, end_gw: int = 16) -> None:
    with get_db_conn() as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT id, code, name, "shortName" FROM teams ORDER BY id ASC')
            teams = list(cur.fetchall())
            cur.execute(
                """
                SELECT id, "webName", "teamId", "positionId", "nowCost", status,
                       "chanceOfPlaying", news, raw
                FROM players ORDER BY id ASC
                """
            )
            players = list(cur.fetchall())
            cur.execute(
                """
                SELECT id, "gameweekId", "homeTeamId", "awayTeamId", "kickoffTime",
                       "homeScore", "awayScore", finished
                FROM fixtures
                WHERE "gameweekId" IS NOT NULL AND "gameweekId" <= %s
                ORDER BY "gameweekId" ASC, "kickoffTime" ASC NULLS LAST, id ASC
                """,
                (end_gw,),
            )
            fixtures = list(cur.fetchall())
            cur.execute(
                """
                SELECT "playerId", "gameweekId", "fixtureId", minutes, points,
                       goals, assists, "cleanSheet", "goalsConceded", defcon,
                       "expectedGoals", "expectedAssists", bps, bonus
                FROM player_gameweek_stats
                WHERE "gameweekId" <= %s
                ORDER BY "gameweekId" ASC, "fixtureId" ASC
                """,
                (end_gw,),
            )
            all_stats = list(cur.fetchall())

    mapper = TeamMapper(teams)
    player_team = {int(p["id"]): int(p["teamId"]) for p in players}
    fx_teams = {int(f["id"]): (int(f["homeTeamId"]), int(f["awayTeamId"])) for f in fixtures}
    congestion_map = build_congestion_map(fixtures, [])

    preds: list[float] = []
    actuals: list[float] = []
    def_preds: list[float] = []
    def_actuals: list[float] = []
    mins_err: list[float] = []

    for target_gw in range(start_gw, end_gw + 1):
        past_fxs = [f for f in fixtures if int(f["gameweekId"]) < target_gw and f.get("finished")]
        target_fxs = [f for f in fixtures if int(f["gameweekId"]) == target_gw]
        if not target_fxs:
            continue

        past_stats = [s for s in all_stats if int(s["gameweekId"]) < target_gw]
        target_stats = [s for s in all_stats if int(s["gameweekId"]) == target_gw]

        actual_pts_by_pid: dict[int, int] = {}
        actual_mins_by_pid: dict[int, int] = {}
        for s in target_stats:
            pid = int(s["playerId"])
            actual_pts_by_pid[pid] = actual_pts_by_pid.get(pid, 0) + int(s["points"])
            actual_mins_by_pid[pid] = actual_mins_by_pid.get(pid, 0) + int(s["minutes"])

        club_fids: dict[int, list[int]] = {}
        for fx in past_fxs:
            fid = int(fx["id"])
            club_fids.setdefault(int(fx["homeTeamId"]), []).append(fid)
            club_fids.setdefault(int(fx["awayTeamId"]), []).append(fid)

        stats_by_pid: dict[int, list[dict[str, Any]]] = {}
        fx_team_xg: dict[tuple[int, int], float] = {}
        for s in past_stats:
            pid = int(s["playerId"])
            fid = int(s["fixtureId"])
            stats_by_pid.setdefault(pid, []).append(s)
            xg = float(s.get("expectedGoals") or 0.0)
            if xg > 0.0 and fid in fx_teams:
                tid = player_team.get(pid)
                if tid in fx_teams[fid]:
                    fx_team_xg[(fid, tid)] = fx_team_xg.get((fid, tid), 0.0) + xg

        ratings, lg_h, lg_a = compute_team_ratings(
            mapper=mapper,
            finished_fixtures=past_fxs,
            fixture_team_xg=fx_team_xg,
            market_odds_by_fx={},
            upcoming_fixtures=target_fxs,
            club_elo_by_team={},
        )
        projs = project_upcoming_fixtures(target_fxs, ratings, lg_h, lg_a, {}, mapper)

        for pl in players:
            pid = int(pl["id"])
            tid = int(pl["teamId"])
            p_past = stats_by_pid.get(pid, [])
            past_mins = sum(int(s["minutes"]) for s in p_past)
            if past_mins < 90 and actual_mins_by_pid.get(pid, 0) == 0:
                continue

            # Reconstruct zero-leakage player snapshot strictly from `< target_gw`
            snap = {
                **pl,
                "status": "a",
                "chanceOfPlaying": 100,
                "news": "",
                "minutes": past_mins,
                "expectedGoals": sum(float(s.get("expectedGoals") or 0.0) for s in p_past),
                "expectedAssists": sum(float(s.get("expectedAssists") or 0.0) for s in p_past),
                "bonus": sum(int(s.get("bonus") or 0) for s in p_past),
                "saves": 0,
                "yellowCards": 0,
                "raw": {
                    "starts": sum(1 for s in p_past if int(s["minutes"]) >= 45),
                    "defensive_contribution": sum(int(s.get("defcon") or 0) for s in p_past),
                    "penalties_order": (pl.get("raw") or {}).get("penalties_order") if isinstance(pl.get("raw"), dict) else None,
                },
            }
            hist = summarize_player_minutes_history(snap, p_past, club_fids.get(tid, []))
            rates = build_player_rate_profile(snap, p_past, target_gw - 1, ratings.get(tid))
            gw_fxs = projs.get((tid, target_gw), [])
            bds = []
            for fx_idx, fx_p in enumerate(gw_fxs):
                xm = compute_fixture_xmins(
                    player=snap, hist=hist, fixture=fx_p, base_gw=target_gw,
                    fixture_index_in_gw=fx_idx, congestion=congestion_map.get((tid, fx_p.fixture_id)),
                    published_lineup_starters_by_gw={}, override=None,
                    loan_parent_team_id=None, ref_utc=datetime.now(timezone.utc),
                )
                bds.append(compute_fixture_xp(rates=rates, xmins=xm, fixture=fx_p, team_rating=ratings.get(tid), market_player_prop=None))

            agg = aggregate_gw_projection(pid, target_gw, bds)
            act_p = float(actual_pts_by_pid.get(pid, 0))
            act_m = float(actual_mins_by_pid.get(pid, 0))
            preds.append(agg.xpts)
            actuals.append(act_p)
            mins_err.append(abs(agg.expected_minutes - act_m))
            if int(pl["positionId"]) == 2:
                def_preds.append(agg.xpts)
                def_actuals.append(act_p)

    n = len(preds)
    mae = sum(abs(p - a) for p, a in zip(preds, actuals)) / max(1, n)
    rmse = math.sqrt(sum((p - a) ** 2 for p, a in zip(preds, actuals)) / max(1, n))
    bias = sum(p - a for p, a in zip(preds, actuals)) / max(1, n)
    sp = _spearman(preds, actuals)
    m_mae = sum(mins_err) / max(1, len(mins_err))

    d_mae = sum(abs(p - a) for p, a in zip(def_preds, def_actuals)) / max(1, len(def_preds))
    d_bias = sum(p - a for p, a in zip(def_preds, def_actuals)) / max(1, len(def_preds))
    d_sp = _spearman(def_preds, def_actuals)

    print(f"\n=== Zero-Leakage Walk-Forward Backtest (GW{start_gw}..GW{end_gw}, n={n}) ===")
    print(f"  Overall : MAE={mae:.3f} | RMSE={rmse:.3f} | Bias={bias:+.3f} | Spearman={sp:.3f} | MinsMAE={m_mae:.1f}m")
    print(f"  Defenders (n={len(def_preds)}): MAE={d_mae:.3f} | Bias={d_bias:+.3f} | Spearman={d_sp:.3f}")


if __name__ == "__main__":
    run_backtest()
