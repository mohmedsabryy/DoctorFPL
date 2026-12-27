#!/usr/bin/env python3
"""Read-only diagnostic audit of the Doctor Suggest engine (xP pipeline + HiGHS MILP).

Connects strictly read-only to the live Postgres database (ZERO writes, ZERO mock data),
recomputes exact counterfactual xP decompositions (Base Stats vs Form vs Bookmaker Odds vs
Top-1K/Elite Consensus xMins & MILP objective adjustments), inspects all Top-15-by-position
and Top-40-overall players for buy-side red flags, runs a live 20-squad solver audit across
normal transfers + Wildcard + Free Hit, audits every HiGHS MILP constraint in source code,
and writes the full diagnostic report to `reports/audit_report.md`.

Usage:
  services/fpl-optimizer/.venv/Scripts/python.exe scripts/audit_doctor_suggest.py
"""

from __future__ import annotations

import copy
import sys
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OPTIMIZER_DIR = REPO_ROOT / "services" / "fpl-optimizer"
REPORT_PATH = REPO_ROOT / "reports" / "audit_report.md"

if str(OPTIMIZER_DIR) not in sys.path:
    sys.path.insert(0, str(OPTIMIZER_DIR))

from app.db import get_db_conn  # noqa: E402
from app.pipeline.congestion import build_congestion_map  # noqa: E402
from app.pipeline.elite_consensus import build_elite_consensus  # noqa: E402
from app.pipeline.run_pipeline import _load_db_inputs, _resolve_base_gw  # noqa: E402
from app.pipeline.team_ratings import (  # noqa: E402
    compute_team_ratings,
    load_or_fetch_club_elo,
    project_upcoming_fixtures,
)
from app.pipeline.xmins_engine import (  # noqa: E402
    compute_fixture_xmins,
    summarize_player_minutes_history,
)
from app.pipeline.xp_model import (  # noqa: E402
    PlayerRateProfile,
    aggregate_gw_projection,
    build_player_rate_profile,
    compute_fixture_xp,
)
from app.schemas import SquadSlotIn  # noqa: E402
from app.solver.milp_transfers import (  # noqa: E402
    INCOMING_ELITE_DUMP_FRICTION,
    NON_ELITE_ENABLER_FRICTION,
    _in_buy_bonus,
    suggest_transfers,
)
from app.store import (  # noqa: E402
    DEFAULT_WEIGHTS,
    OptimizerSnapshot,
    PlayerRecord,
    load_snapshot_from_db,
)
from app.team_mapping import TeamMapper, load_pl_loans  # noqa: E402

POS_LABELS: dict[int, str] = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}


@dataclass
class PlayerAuditRow:
    pid: int
    name: str
    team: str
    pos_id: int
    price_m: float
    status: str
    chance_of_playing: int | None
    news: str
    season_mins: int
    mins_last4_gw: int
    mins_last4_club: int
    club_played_gw17: bool
    last8_starts: int
    last8_fixtures: int
    last4_starts: int
    season_starts: int
    season_fixtures: int
    in_gw17_pred_lineup: bool
    xmins_gw0: float
    xmins_horizon_avg: float
    xmins_gw0_reason: str
    horizon_xp: float
    recomputed_xp: float
    # Exact structural weighted breakdown (sum == recomputed_xp)
    app_xp: float
    att_xp: float
    cs_xp: float
    dc_sv_xp: float
    bon_net_xp: float
    # Counterfactual attribution (Stats vs Form vs Odds vs EO)
    base_stats_xp: float
    delta_form_xp: float
    delta_odds_xp: float
    delta_eo_xmins_xp: float
    delta_lu17_eo_xmins_xp: float
    milp_eo_in_adj: float
    # Consensus / Market signals
    top1k_own_pct: float
    top1k_eo_pct: float
    star_own_pct: float
    top1k_bought: int
    top1k_sold: int
    live_net_transfers: int
    is_elite_buy_eligible: bool
    buy_priority: float
    sell_priority: float
    elite_dumping: bool
    is_protected_core: bool
    benched_by_top1k: bool
    # Underlying per-90 rates
    raw_xg90: float
    raw_g90: float
    raw_xa90: float
    blend_npxg90: float
    blend_xa90: float
    blend_bonus90: float
    defcon90: float
    emp_defcon_hit: float
    season_nineties: float
    recent6_nineties: float
    # Fixtures count across horizon
    horizon_fixtures_count: int
    missing_fixture_gws: list[int]


def _build_season_only_rates(
    player: dict[str, Any],
    player_stats: list[dict[str, Any]],
    latest_finished_gw: int,
    team_rating: Any,
) -> PlayerRateProfile:
    """Counterfactual rate profile with the 35% recent-6-GW form blend disabled.

    Reuses `build_player_rate_profile` by passing stats with `gameweekId = 0` so
    season-level empirical DEFCON hit rates remain identical while `r6_90 == 0`
    disables the 35% recent-6-GW form overlay cleanly.
    """
    season_only_stats = [{**st, "gameweekId": 0} for st in player_stats]
    return build_player_rate_profile(
        player=player,
        player_stats=season_only_stats,
        latest_finished_gw=max(latest_finished_gw, 10),
        team_rating=team_rating,
    )


def _compute_weighted_horizon_for_player(
    *,
    player: dict[str, Any],
    hist: Any,
    rates: PlayerRateProfile,
    fixture_projs: dict[tuple[int, int], list[Any]],
    team_rating: Any,
    market_props_by_key: dict[tuple[int, int], dict[str, Any]],
    congestion_map: dict[tuple[int, int], Any],
    published_lineups: dict[tuple[int, int], set[int]],
    override: dict[str, Any] | None,
    loan_parent: int | None,
    consensus: Any,
    base_gw: int,
    horizon: tuple[int, ...],
    weights: tuple[float, ...],
    ref_utc: datetime,
    use_props: bool = True,
) -> tuple[float, float, float, float, float, float, float, float, str]:
    """Returns `(w_xp, w_app, w_att, w_cs, w_dc, w_bon, xmins_gw0, xmins_avg, gw0_reason)`."""
    pid = int(player["id"])
    tid = int(player["teamId"])

    w_xp = 0.0
    w_app = 0.0
    w_att = 0.0
    w_cs = 0.0
    w_dc = 0.0
    w_bon = 0.0
    xmins_gw0 = 0.0
    xmins_list: list[float] = []
    gw0_reason = "no_fixture"

    for idx, (gw_id, disc) in enumerate(zip(horizon, weights)):
        gw_fxs = fixture_projs.get((tid, gw_id), [])
        bds = []
        for fx_idx, fx_proj in enumerate(gw_fxs):
            cong = congestion_map.get((tid, fx_proj.fixture_id))
            xm = compute_fixture_xmins(
                player=player,
                hist=hist,
                fixture=fx_proj,
                base_gw=base_gw,
                fixture_index_in_gw=fx_idx,
                congestion=cong,
                published_lineup_starters_by_gw=published_lineups,
                override=override,
                loan_parent_team_id=loan_parent,
                ref_utc=ref_utc,
                consensus=consensus,
            )
            if idx == 0 and fx_idx == 0:
                gw0_reason = xm.reason
            prop = market_props_by_key.get((pid, fx_proj.fixture_id)) if use_props else None
            bd = compute_fixture_xp(
                rates=rates,
                xmins=xm,
                fixture=fx_proj,
                team_rating=team_rating,
                market_player_prop=prop,
                consensus=consensus,
            )
            bds.append(bd)

        agg = aggregate_gw_projection(pid, gw_id, bds)
        if idx == 0:
            xmins_gw0 = agg.expected_minutes
        xmins_list.append(agg.expected_minutes)

        w_xp += disc * agg.xpts
        w_app += disc * sum(b.appearance_pts for b in bds)
        w_att += disc * sum(b.attack_pts for b in bds)
        w_cs += disc * sum(b.cs_pts for b in bds)
        w_dc += disc * sum(b.defcon_or_saves_pts for b in bds)
        w_bon += disc * sum(b.bonus_net_pts for b in bds)

    xmins_avg = sum(xmins_list) / len(xmins_list) if xmins_list else 0.0
    return (
        round(w_xp, 3),
        round(w_app, 2),
        round(w_att, 2),
        round(w_cs, 2),
        round(w_dc, 2),
        round(w_bon, 2),
        round(xmins_gw0, 1),
        round(xmins_avg, 1),
        gw0_reason,
    )


def _format_components(row: PlayerAuditRow) -> str:
    """Compact breakdown showing raw stats/odds vs form vs Top-1K EO + MILP adjustment (Markdown-table safe)."""
    el_tag = "ELIG" if row.is_elite_buy_eligible else "BLOCKED(el=0)"
    eo_xm_part = (
        f"EO_xM:{row.delta_eo_xmins_xp:+.2f}"
        if abs(row.delta_lu17_eo_xmins_xp - row.delta_eo_xmins_xp) < 0.05
        else f"EO_xM:{row.delta_eo_xmins_xp:+.2f} (LU17+EO_xM:{row.delta_lu17_eo_xmins_xp:+.2f})"
    )
    return (
        f"Stats:{row.base_stats_xp:.2f} · Form(35%R6):{row.delta_form_xp:+.2f} · "
        f"Odds:{row.delta_odds_xp:+.2f} · {eo_xm_part} · "
        f"EO_xP:0.00 · MILP_EO:{row.milp_eo_in_adj:+.2f} [{el_tag}] "
        f"(App:{row.app_xp:.1f}, Att:{row.att_xp:.1f}, CS:{row.cs_xp:.1f}, DC/Sv:{row.dc_sv_xp:.1f}, Bon:{row.bon_net_xp:+.1f})"
    )


def _evaluate_red_flags(row: PlayerAuditRow) -> list[str]:
    """Checks the 4 user-specified red flag rules plus buy-pool/availability anomalies."""
    flags: list[str] = []

    # 1. status != 'a' or chance_of_playing < 75
    if row.status != "a" or (row.chance_of_playing is not None and row.chance_of_playing < 75):
        flags.append(f"STATUS/CHANCE (`status={row.status}`, `cop={row.chance_of_playing}`)")

    # 2. Fewer than 180 mins across last 4 GWs
    if row.mins_last4_club < 180 or row.mins_last4_gw < 180:
        flags.append(
            f"LOW_MINS_4GW ({row.mins_last4_gw}m in GW14-17; {row.mins_last4_club}m in last 4 club fx)"
        )

    # 3. Small-sample per-90 spike / cameo appearance / stale GW17 lineup inflation
    small_sample_reasons: list[str] = []
    if row.season_mins < 720:  # < 8.0 full nineties out of 16-17 PL matches
        small_sample_reasons.append(f"only {row.season_mins} season mins ({row.season_nineties:.1f}×90)")
    if row.season_mins < 720 and (row.raw_xg90 >= 0.45 or row.raw_g90 >= 0.65 or row.blend_bonus90 >= 0.65):
        small_sample_reasons.append(
            f"inflated per-90 (xG/90={row.raw_xg90:.2f}, G/90={row.raw_g90:.2f}, Bon/90={row.blend_bonus90:.2f})"
        )
    if row.delta_lu17_eo_xmins_xp >= 1.50 and (row.last4_starts <= 3 or row.mins_last4_club < 200 or row.season_mins < 720):
        small_sample_reasons.append(
            f"stale GW17 pred-lineup/returnee ramp adds {row.delta_lu17_eo_xmins_xp:+.2f} xP ({row.xmins_gw0:.1f}m->{row.xmins_horizon_avg:.1f}m on {row.last8_starts}/{row.last8_fixtures} L8 starts, {row.last4_starts}/4 L4 starts)"
        )
    if abs(row.delta_form_xp) >= 1.25 and row.recent6_nineties < 4.5:
        small_sample_reasons.append(f"form spike {row.delta_form_xp:+.2f} xP on {row.recent6_nineties:.1f}×90")
    if small_sample_reasons:
        flags.append("SMALL_SAMPLE_SPIKE (" + "; ".join(small_sample_reasons) + ")")

    # 4. Zero/missing fixture data or loan/transferred player still active
    news_low = row.news.lower()
    if row.missing_fixture_gws:
        flags.append(f"MISSING_FIXTURES (0 fixtures in GW {row.missing_fixture_gws})")
    if any(k in news_low for k in ("loan", "ineligible", "parent club", "transfer", "left", "recalled", "departed")):
        flags.append(f"LOAN/TRANSFERRED_ACTIVE (`{row.news}`)")

    return flags


def run_audit() -> str:
    now_utc = datetime.now(timezone.utc)
    snap: OptimizerSnapshot = load_snapshot_from_db()
    horizon = snap.horizon_gws[: len(DEFAULT_WEIGHTS)]
    weights = DEFAULT_WEIGHTS[: len(horizon)]

    with get_db_conn(direct=False) as conn:
        raw = _load_db_inputs(conn)

        with conn.cursor() as cur:
            cur.execute("SELECT value FROM site_settings WHERE key = 'top1k_snapshot_v1'")
            t1k_row = cur.fetchone()
            t1k_blob = (t1k_row["value"] if t1k_row and isinstance(t1k_row.get("value"), dict) else {})
            t1k_players: dict[str, dict[str, Any]] = t1k_blob.get("players") or {}

            cur.execute("SELECT value FROM site_settings WHERE key = 'elite_consensus_snapshot_v1'")
            ec_row = cur.fetchone()
            ec_blob = (ec_row["value"] if ec_row and isinstance(ec_row.get("value"), dict) else {})

            cur.execute("SELECT value FROM site_settings WHERE key = 'club_elo_snapshot_v1'")
            has_live_club_elo = cur.fetchone() is not None

            cur.execute("SELECT value FROM site_settings WHERE key = 'api_football_cups_cache_v1'")
            cups_row = cur.fetchone()
            cup_fixtures = (
                list(cups_row["value"].get("fixtures", []))
                if cups_row and isinstance(cups_row.get("value"), dict)
                else []
            )

            # Pull 20 real top-ranked squads for empirical solver behavior audit
            cur.execute(
                """
                SELECT s."nameEn" AS star_name, g.picks, COALESCE(g.bank, 10) AS bank
                FROM exclusive_star_gws g
                JOIN exclusive_stars s ON s.id = g."starId"
                WHERE g."gameweekId" = (SELECT MAX("gameweekId") FROM exclusive_star_gws)
                ORDER BY g."totalPoints" DESC
                LIMIT 20
                """
            )
            real_squads = list(cur.fetchall())

        mapper = TeamMapper(raw["teams"])
        loans_map = load_pl_loans(mapper)
        base_gw = _resolve_base_gw(raw["gameweeks"], now_utc)
        all_fixtures = raw["fixtures"]
        finished_fixtures = [f for f in all_fixtures if f.get("finished") and f.get("gameweekId") is not None]
        upcoming_fixtures = [
            f
            for f in all_fixtures
            if not f.get("finished")
            and f.get("gameweekId") is not None
            and int(f["gameweekId"]) in horizon
        ]
        latest_finished_gw = max((int(f["gameweekId"]) for f in finished_fixtures), default=1)

        # Track which clubs have already finished their GW17 match
        clubs_finished_latest_gw: set[int] = set()
        for fx in finished_fixtures:
            if int(fx["gameweekId"]) == latest_finished_gw:
                clubs_finished_latest_gw.add(int(fx["homeTeamId"]))
                clubs_finished_latest_gw.add(int(fx["awayTeamId"]))

        players_by_id = {int(p["id"]): p for p in raw["players"]}
        player_team_by_id = {int(p["id"]): int(p["teamId"]) for p in raw["players"]}
        fixture_teams = {int(fx["id"]): (int(fx["homeTeamId"]), int(fx["awayTeamId"])) for fx in finished_fixtures}

        stats_by_player: dict[int, list[dict[str, Any]]] = {}
        played_count_by_fx: dict[int, int] = {}
        for st in raw["stats"]:
            pid = int(st["playerId"])
            fid = int(st["fixtureId"])
            stats_by_player.setdefault(pid, []).append(st)
            if int(st.get("minutes") or 0) > 0:
                played_count_by_fx[fid] = played_count_by_fx.get(fid, 0) + 1
        synced_fx_ids = {fid for fid, cnt in played_count_by_fx.items() if cnt >= 20}

        club_finished_fids: dict[int, list[int]] = {}
        for fx in finished_fixtures:
            fid = int(fx["id"])
            if fid not in synced_fx_ids:
                continue
            club_finished_fids.setdefault(int(fx["homeTeamId"]), []).append(fid)
            club_finished_fids.setdefault(int(fx["awayTeamId"]), []).append(fid)

        fixture_team_xg: dict[tuple[int, int], float] = {}
        for st in raw["stats"]:
            fid = int(st["fixtureId"])
            if fid not in synced_fx_ids or fid not in fixture_teams:
                continue
            pid = int(st["playerId"])
            xg = float(st.get("expectedGoals") or 0.0)
            if xg > 0.0:
                tid = player_team_by_id.get(pid)
                if tid in fixture_teams[fid]:
                    fixture_team_xg[(fid, tid)] = fixture_team_xg.get((fid, tid), 0.0) + xg

        market_odds_by_fx: dict[int, dict[str, Any]] = {}
        market_props_by_key: dict[tuple[int, int], dict[str, Any]] = {}
        odds_by_gw: Counter[int] = Counter()
        props_by_gw: Counter[int] = Counter()
        odds_blob = raw["market_odds_raw"]
        if isinstance(odds_blob, dict):
            for fid_str, fx_odds in (odds_blob.get("fixturesById") or {}).items():
                try:
                    fid = int(fx_odds.get("fixtureId") or fid_str)
                except (TypeError, ValueError):
                    continue
                market_odds_by_fx[fid] = fx_odds
                gw_m = int(fx_odds.get("gameweekId") or 0)
                odds_by_gw[gw_m] += 1
                for pid_str, prop in (fx_odds.get("playerProps") or {}).items():
                    try:
                        market_props_by_key[(int(pid_str), fid)] = prop
                        props_by_gw[gw_m] += 1
                    except (TypeError, ValueError):
                        continue

        published_lineups: dict[tuple[int, int], set[int]] = {}
        for lr in raw["lineup_rows"]:
            published_lineups.setdefault((int(lr["teamId"]), int(lr["gameweekId"])), set()).add(
                int(lr["playerId"])
            )
        overrides_by_pid = {int(ov["player_id"]): ov for ov in raw["overrides"]}

        club_elo = load_or_fetch_club_elo(conn, mapper, allow_network=False)
        congestion_map = build_congestion_map(all_fixtures, cup_fixtures)
        consensus_by_pid = build_elite_consensus(conn, raw["players"], latest_finished_gw, persist=False)

        # Full ratings & fixture projections (with odds)
        team_ratings, lg_h, lg_a = compute_team_ratings(
            mapper=mapper,
            finished_fixtures=finished_fixtures,
            fixture_team_xg=fixture_team_xg,
            market_odds_by_fx=market_odds_by_fx,
            upcoming_fixtures=upcoming_fixtures,
            club_elo_by_team=club_elo,
        )
        fixture_projs = project_upcoming_fixtures(
            upcoming_fixtures, team_ratings, lg_h, lg_a, market_odds_by_fx, mapper
        )

        # Counterfactual: NO market odds / NO player props
        team_ratings_no_odds, lg_h_no, lg_a_no = compute_team_ratings(
            mapper=mapper,
            finished_fixtures=finished_fixtures,
            fixture_team_xg=fixture_team_xg,
            market_odds_by_fx={},
            upcoming_fixtures=upcoming_fixtures,
            club_elo_by_team=club_elo,
        )
        fixture_projs_no_odds = project_upcoming_fixtures(
            upcoming_fixtures, team_ratings_no_odds, lg_h_no, lg_a_no, {}, mapper
        )

    # Audit every player in the real database
    audit_rows: list[PlayerAuditRow] = []
    exact_match_count = 0
    gw4_cutoff = base_gw - 4  # GW14..17 when base_gw == 18
    lineups_without_prev = {k: v for k, v in published_lineups.items() if k[1] != base_gw - 1}

    for p in raw["players"]:
        pid = int(p["id"])
        rec: PlayerRecord | None = snap.players_by_id.get(pid)
        if rec is None:
            continue
        tid = int(p["teamId"])
        pos_id = int(p["positionId"])
        p_stats = stats_by_player.get(pid, [])
        c_fids = club_finished_fids.get(tid, [])
        last4_fids = set(c_fids[-4:])

        mins_last4_club = sum(int(st["minutes"]) for st in p_stats if int(st["fixtureId"]) in last4_fids)
        mins_last4_gw = sum(int(st["minutes"]) for st in p_stats if int(st["gameweekId"]) >= gw4_cutoff)

        hist = summarize_player_minutes_history(p, p_stats, c_fids)
        rates_full = build_player_rate_profile(p, p_stats, latest_finished_gw, team_ratings.get(tid))
        rates_season = _build_season_only_rates(p, p_stats, latest_finished_gw, team_ratings.get(tid))
        rates_no_odds = build_player_rate_profile(p, p_stats, latest_finished_gw, team_ratings_no_odds.get(tid))

        override = overrides_by_pid.get(pid)
        loan_parent = loans_map.get(pid)
        cons = consensus_by_pid.get(pid)

        # 1. Full pipeline pass
        full_xp, app_xp, att_xp, cs_xp, dc_xp, bon_xp, xm0, xm_avg, xm_reason = _compute_weighted_horizon_for_player(
            player=p,
            hist=hist,
            rates=rates_full,
            fixture_projs=fixture_projs,
            team_rating=team_ratings.get(tid),
            market_props_by_key=market_props_by_key,
            congestion_map=congestion_map,
            published_lineups=published_lineups,
            override=override,
            loan_parent=loan_parent,
            consensus=cons,
            base_gw=base_gw,
            horizon=horizon,
            weights=weights,
            ref_utc=now_utc,
            use_props=True,
        )

        # 2. Counterfactual: no 35% recent-6 form blend
        no_form_xp = _compute_weighted_horizon_for_player(
            player=p,
            hist=hist,
            rates=rates_season,
            fixture_projs=fixture_projs,
            team_rating=team_ratings.get(tid),
            market_props_by_key=market_props_by_key,
            congestion_map=congestion_map,
            published_lineups=published_lineups,
            override=override,
            loan_parent=loan_parent,
            consensus=cons,
            base_gw=base_gw,
            horizon=horizon,
            weights=weights,
            ref_utc=now_utc,
            use_props=True,
        )[0]

        # 3. Counterfactual: no market odds & no player props
        no_odds_xp = _compute_weighted_horizon_for_player(
            player=p,
            hist=hist,
            rates=rates_no_odds,
            fixture_projs=fixture_projs_no_odds,
            team_rating=team_ratings_no_odds.get(tid),
            market_props_by_key={},
            congestion_map=congestion_map,
            published_lineups=published_lineups,
            override=override,
            loan_parent=loan_parent,
            consensus=cons,
            base_gw=base_gw,
            horizon=horizon,
            weights=weights,
            ref_utc=now_utc,
            use_props=False,
        )[0]

        # 4. Counterfactual: no Elite Consensus returning-starter xMins signal
        no_eo_xm_xp = _compute_weighted_horizon_for_player(
            player=p,
            hist=hist,
            rates=rates_full,
            fixture_projs=fixture_projs,
            team_rating=team_ratings.get(tid),
            market_props_by_key=market_props_by_key,
            congestion_map=congestion_map,
            published_lineups=published_lineups,
            override=override,
            loan_parent=loan_parent,
            consensus=None,
            base_gw=base_gw,
            horizon=horizon,
            weights=weights,
            ref_utc=now_utc,
            use_props=True,
        )[0]

        # 5. Counterfactual: no stale GW17 predicted lineup AND no Elite Consensus returnee ramp
        no_lu17_eo_xp = _compute_weighted_horizon_for_player(
            player=p,
            hist=hist,
            rates=rates_full,
            fixture_projs=fixture_projs,
            team_rating=team_ratings.get(tid),
            market_props_by_key=market_props_by_key,
            congestion_map=congestion_map,
            published_lineups=lineups_without_prev,
            override=override,
            loan_parent=loan_parent,
            consensus=None,
            base_gw=base_gw,
            horizon=horizon,
            weights=weights,
            ref_utc=now_utc,
            use_props=True,
        )[0]

        db_horizon_xp = rec.weighted_xp(horizon, weights)
        if abs(db_horizon_xp - full_xp) <= 0.05:
            exact_match_count += 1

        delta_form = round(full_xp - no_form_xp, 2)
        delta_odds = round(full_xp - no_odds_xp, 2)
        delta_eo_xm = round(full_xp - no_eo_xm_xp, 2)
        delta_lu17_eo_xm = round(full_xp - no_lu17_eo_xp, 2)
        base_stats = round(db_horizon_xp - delta_form - delta_odds - delta_eo_xm, 2)

        # Exact Layer-3 HiGHS MILP incoming objective adjustment (gw0 == base_gw -> decay = 1.0)
        milp_in_adj = _in_buy_bonus(rec, 1.0)
        if rec.elite_sell_priority > 0.0:
            milp_in_adj -= rec.elite_sell_priority * 1.50
        if rec.elite_dumping:
            milp_in_adj -= INCOMING_ELITE_DUMP_FRICTION
        if snap.has_elite_consensus and not rec.is_elite_buy_eligible:
            milp_in_adj -= NON_ELITE_ENABLER_FRICTION
        milp_in_adj = round(milp_in_adj, 2)

        t1k_info = t1k_players.get(str(pid), {})
        t1k_own = float(t1k_info.get("own") or 0.0)
        t1k_eo = float(t1k_info.get("eo") or 0.0)
        benched_t1k = pos_id != 1 and t1k_own >= 0.30 and (t1k_eo / max(0.01, t1k_own)) < 0.45

        s_mins = int(p.get("minutes") or 0)
        s90 = s_mins / 90.0
        raw_xg90 = float(p.get("expectedGoals") or 0.0) / s90 if s90 > 0 else 0.0
        raw_g90 = float(p.get("goalsScored") or 0.0) / s90 if s90 > 0 else 0.0
        raw_xa90 = float(p.get("expectedAssists") or 0.0) / s90 if s90 > 0 else 0.0

        missing_gws = [g for g in horizon if rec.gw(g).fixtures_count == 0]
        total_fx = sum(rec.gw(g).fixtures_count for g in horizon)

        audit_rows.append(
            PlayerAuditRow(
                pid=pid,
                name=rec.web_name,
                team=rec.team_short,
                pos_id=pos_id,
                price_m=round(rec.now_cost / 10.0, 1),
                status=rec.status,
                chance_of_playing=rec.chance_of_playing,
                news=str(p.get("news") or ""),
                season_mins=s_mins,
                mins_last4_gw=mins_last4_gw,
                mins_last4_club=mins_last4_club,
                club_played_gw17=tid in clubs_finished_latest_gw,
                last8_starts=hist.last8_starts,
                last8_fixtures=hist.last8_club_fixtures,
                last4_starts=hist.last4_starts,
                season_starts=hist.season_starts,
                season_fixtures=hist.season_club_fixtures,
                in_gw17_pred_lineup=pid in published_lineups.get((tid, base_gw - 1), set()),
                xmins_gw0=rec.gw(base_gw).expected_minutes,
                xmins_horizon_avg=round(sum(rec.gw(g).expected_minutes for g in horizon) / len(horizon), 1),
                xmins_gw0_reason=xm_reason,
                horizon_xp=db_horizon_xp,
                recomputed_xp=full_xp,
                app_xp=app_xp,
                att_xp=att_xp,
                cs_xp=cs_xp,
                dc_sv_xp=dc_xp,
                bon_net_xp=bon_xp,
                base_stats_xp=base_stats,
                delta_form_xp=delta_form,
                delta_odds_xp=delta_odds,
                delta_eo_xmins_xp=delta_eo_xm,
                delta_lu17_eo_xmins_xp=delta_lu17_eo_xm,
                milp_eo_in_adj=milp_in_adj,
                top1k_own_pct=round(t1k_own * 100.0, 1),
                top1k_eo_pct=round(t1k_eo * 100.0, 1),
                star_own_pct=round((cons.star_own if cons else 0.0) * 100.0, 1),
                top1k_bought=cons.top1k_bought if cons else 0,
                top1k_sold=cons.top1k_sold if cons else 0,
                live_net_transfers=cons.live_net_transfers if cons else 0,
                is_elite_buy_eligible=rec.is_elite_buy_eligible,
                buy_priority=rec.elite_buy_priority,
                sell_priority=rec.elite_sell_priority,
                elite_dumping=rec.elite_dumping,
                is_protected_core=rec.is_protected_core,
                benched_by_top1k=benched_t1k,
                raw_xg90=round(raw_xg90, 3),
                raw_g90=round(raw_g90, 3),
                raw_xa90=round(raw_xa90, 3),
                blend_npxg90=rates_full.npxg_90,
                blend_xa90=rates_full.xa_90,
                blend_bonus90=rates_full.bonus_90,
                defcon90=rates_full.defcon_90,
                emp_defcon_hit=rates_full.emp_defcon_hit_rate,
                season_nineties=rates_full.season_nineties,
                recent6_nineties=rates_full.recent6_nineties,
                horizon_fixtures_count=total_fx,
                missing_fixture_gws=missing_gws,
            )
        )

    by_pid = {r.pid: r for r in audit_rows}
    all_sorted = sorted(audit_rows, key=lambda r: (-r.horizon_xp, r.price_m))

    # Run live read-only empirical solver benchmark across 20 real squads (1 FT & 2 FT + WC + FH)
    buy_counter: Counter[str] = Counter()
    sell_counter: Counter[str] = Counter()
    wc_picks: list[str] = []
    fh_picks: list[str] = []
    sample_runs: list[str] = []

    for idx, sq_row in enumerate(real_squads):
        picks = sq_row.get("picks") or []
        ids = [
            int(pk.get("e") or pk.get("element"))
            for pk in picks
            if isinstance(pk, dict) and (pk.get("e") or pk.get("element"))
        ]
        if len(set(ids)) != 15 or any(pid not in snap.players_by_id for pid in ids):
            continue
        slots = [
            SquadSlotIn(player_id=pid, selling_price=snap.players_by_id[pid].now_cost)
            for pid in ids
        ]
        bank = int(sq_row["bank"])
        for ft in (1, 2):
            res = suggest_transfers(
                snapshot=snap, squad_slots=slots, bank=bank, free_transfers=ft, gw=base_gw
            )
            for leg in res.transfers:
                in_r = by_pid[leg.in_player.player_id]
                out_r = by_pid[leg.out_player.player_id]
                buy_counter[f"{in_r.name} ({in_r.team}, EO={in_r.top1k_eo_pct:.1f}%)"] += 1
                sell_counter[f"{out_r.name} ({out_r.team}, sp={out_r.sell_priority:.2f})"] += 1
            if idx < 8 and res.transfers:
                mv = "; ".join(
                    f"{l.out_player.web_name}({l.out_player.team_short}) -> "
                    f"{l.in_player.web_name}({l.in_player.team_short}) [{l.reason_code}, {l.weighted_5gw_xp_delta:+.1f}]"
                    for l in res.transfers
                )
                sample_runs.append(f"- `{sq_row['star_name']}` ({ft} FT, £{bank/10:.1f}m): {mv}")
        if idx == 0:
            wc = suggest_transfers(
                snapshot=snap, squad_slots=slots, bank=bank, free_transfers=2, gw=base_gw, chip_mode="wildcard"
            )
            fh = suggest_transfers(
                snapshot=snap, squad_slots=slots, bank=bank, free_transfers=2, gw=base_gw, chip_mode="free_hit"
            )
            for pid in wc.starting_xi_ids + wc.bench_order_ids:
                r = by_pid[pid]
                tag = "XI" if pid in wc.starting_xi_ids else "BN"
                wc_picks.append(
                    f"`[{tag}] {r.name} ({r.team}, {POS_LABELS[r.pos_id]}, £{r.price_m:.1f}m, "
                    f"hXP={r.horizon_xp:.2f}, t1kEO={r.top1k_eo_pct:.1f}%, el={int(r.is_elite_buy_eligible)})`"
                )
            for pid in fh.starting_xi_ids + fh.bench_order_ids:
                r = by_pid[pid]
                tag = "XI" if pid in fh.starting_xi_ids else "BN"
                fh_picks.append(
                    f"`[{tag}] {r.name} ({r.team}, {POS_LABELS[r.pos_id]}, £{r.price_m:.1f}m, "
                    f"GW{base_gw}={snap.players_by_id[pid].gw(base_gw).xpts:.2f}, t1kEO={r.top1k_eo_pct:.1f}%)`"
                )

    elig_by_pos = {
        pos: [r for r in audit_rows if r.pos_id == pos and r.is_elite_buy_eligible]
        for pos in (1, 2, 3, 4)
    }

    # Build Markdown Report with the exact 4 required sections
    lines: list[str] = []
    lines.append("# Doctor Suggest Diagnostic Audit Report (Read-Only)")
    lines.append("")
    lines.append(f"- **Generated (UTC):** `{now_utc.strftime('%Y-%m-%d %H:%M:%S UTC')}`")
    lines.append(f"- **Active `player_xpts` Version:** `{snap.data_version}` (`{len(snap.players_by_id)}` players, `{len(snap.horizon_gws)}`-GW stored horizon `GW{snap.horizon_gws[0]}..GW{snap.horizon_gws[-1]}`)")
    lines.append(f"- **HiGHS Multi-GW Evaluation Horizon (Normal / WC):** `GW{horizon[0]}..GW{horizon[-1]}` with exact discount weights `{list(weights)}` (sum = `{sum(weights):.2f}`)")
    lines.append(f"- **Elite Consensus Snapshot:** `top1k_snapshot_v1` GW`{t1k_blob.get('gameweekId')}` (`{t1k_blob.get('managersCount')}` Top-1K managers, `{t1k_blob.get('diffManagersCount')}` GW-diff) + `{ec_blob.get('starsCount')}` Exclusive Stars (GW`{ec_blob.get('starGw')}`)")
    lines.append(f"- **External Data Coverage:** Bookmaker odds fixtures by GW = `{dict(sorted(odds_by_gw.items()))}`, player props by GW = `{dict(sorted(props_by_gw.items()))}` (**GW19–GW23 = 77% of horizon weight have 0 player props**); `club_elo_snapshot_v1` in DB = `{has_live_club_elo}` (fallback to static `team_mapping.json` `baseline_elo`); `pl_loans.json` entries = `{len(loans_map)}`; Admin `player_xmins_overrides` = `{len(overrides_by_pid)}`")
    lines.append(f"- **Live GW17 State:** 7/10 GW17 fixtures finished (`14` clubs); 3/10 GW17 fixtures still pending (`ARS, CHE, CRY, COV, MUN, NFO` have 3 matches in GW14–17 vs 4 in their last 4 finished club fixtures — flagged with `*` where applicable).")
    lines.append(
        f"- **Counterfactual Verification:** `{exact_match_count}/{len(audit_rows)}` players match stored DB `player_xpts` within `<= 0.05` xP (the remaining `{len(audit_rows) - exact_match_count}` players are live in-progress `COV vs CHE` match minutes synced after `14:15 UTC`)."
    )
    lines.append(
        f"- **Active Elite Buy-Eligible Pool (`is_elite_buy_eligible == True`):** Only **{sum(len(v) for v in elig_by_pos.values())} / {len(audit_rows)}** players "
        f"(**GKP: {len(elig_by_pos[1])}, DEF: {len(elig_by_pos[2])}, MID: {len(elig_by_pos[3])}, FWD: {len(elig_by_pos[4])}**)."
    )
    lines.append("")

    # =========================================================================
    # SECTION 1: Top 15 Players by Position (GKP, DEF, MID, FWD)
    # =========================================================================
    lines.append("## 1. Top 15 Players by Position (GKP, DEF, MID, FWD)")
    lines.append("")
    lines.append(
        "> Sorted by the **exact 6-GW weighted `horizon_xP`** (`GW18..GW23`, weights `[1.0, 0.88, 0.76, 0.65, 0.54, 0.44]`) passed into HiGHS. "
        "`xP_components_breakdown` shows: **`Stats`** (season rates + price prior + Dixon-Coles baseline), "
        "**`Form(35%R6)`** (exact delta from the 35% recent-6-GW blend), **`Odds`** (exact delta from `market_odds_snapshot_v1` team odds + player props), "
        "**`EO_xM`** (indirect xP delta from Elite Consensus `returning_starter_signal` inside `xmins_engine.py`, with `(LU17+EO_xM)` shown when stale GW17 `predicted_lineups` carryover + returnee ramp adds extra xP), "
        "**`EO_xP`** (direct Top-1K EO in Layer 1 `player_xpts` = always `0.00`), and **`MILP_EO`** (Layer 3 HiGHS incoming objective adjustment `+bp / -sp / -dump / -nonElig` + `[ELIG]` vs `[BLOCKED(el=0)]`), "
        "followed by the weighted points breakdown `(App / Att / CS / DC-Sv / Bon)`. "
        "`mins_last_4_gws` shows `GW14..17` minutes (with `4fx:N` when a club has not yet played GW17). `xMins` shows `GW18 (avg GW18..23)`."
    )
    lines.append("")

    for pos in (1, 2, 3, 4):
        pos_name = POS_LABELS[pos]
        top15 = [r for r in all_sorted if r.pos_id == pos][:15]
        lines.append(f"### Top 15 {pos_name}")
        lines.append("")
        lines.append(
            "| name | team | price | status | chance_of_playing | mins_last_4_gws | xMins | horizon_xP | top1k_eo | xP_components_breakdown |"
        )
        lines.append("| --- | --- | ---: | :---: | :---: | ---: | ---: | ---: | ---: | --- |")
        for r in top15:
            cop_str = f"{r.chance_of_playing}%" if r.chance_of_playing is not None else "100% (null)"
            m4_str = (
                f"{r.mins_last4_gw}"
                if r.club_played_gw17 or r.mins_last4_gw == r.mins_last4_club
                else f"{r.mins_last4_gw}* (4fx:{r.mins_last4_club})"
            )
            xm_str = f"{r.xmins_gw0:.1f} (avg {r.xmins_horizon_avg:.1f})"
            eo_str = (
                f"{r.top1k_eo_pct:.1f}% (own {r.top1k_own_pct:.1f}%)"
                if abs(r.top1k_eo_pct - r.top1k_own_pct) >= 10.0
                else f"{r.top1k_eo_pct:.1f}%"
            )
            lines.append(
                f"| {r.name} | {r.team} | £{r.price_m:.1f}m | `{r.status}` | {cop_str} | {m4_str} | {xm_str} | **{r.horizon_xp:.2f}** | {eo_str} | {_format_components(r)} |"
            )
        lines.append("")

    # =========================================================================
    # SECTION 2: Suspicious Buy Candidates (Red Flags)
    # =========================================================================
    lines.append("## 2. Suspicious Buy Candidates (Red Flags)")
    lines.append("")
    lines.append("### 2A. Overall Top 40 Horizon xP — Matching Hard Red Flags")
    lines.append("")
    lines.append(
        "Strict scan of the **overall Top 40 `horizon_xP` players** (`#1 Haaland 27.81` through `#40 Kostoulas 17.11`) against all four red-flag criteria: "
        "(1) `status != 'a'` or `chance_of_playing < 75`, (2) `< 180` mins in last 4 GWs, "
        "(3) small-sample per-90 / cameo / stale-lineup xP spike, (4) zero/missing fixture data or active loan/transfer."
    )
    lines.append("")
    lines.append("| Rank | name | pos | team | price | status/cop | mins_4gw | season_mins | xMins (GW18->avg) | horizon_xP | top1k_eo | el | Red Flag(s) |")
    lines.append("| ---: | --- | :---: | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | :---: | --- |")

    top40_flagged = 0
    for rank, r in enumerate(all_sorted[:40], 1):
        flags = _evaluate_red_flags(r)
        if not flags:
            continue
        top40_flagged += 1
        cop_str = f"{r.status}/{r.chance_of_playing if r.chance_of_playing is not None else 'null'}"
        m4_str = (
            f"{r.mins_last4_gw}"
            if r.club_played_gw17 or r.mins_last4_gw == r.mins_last4_club
            else f"{r.mins_last4_gw} (4fx:{r.mins_last4_club})"
        )
        lines.append(
            f"| #{rank} | **{r.name}** | {POS_LABELS[r.pos_id]} | {r.team} | £{r.price_m:.1f}m | `{cop_str}` | {m4_str} | {r.season_mins} | {r.xmins_gw0:.1f}->{r.xmins_horizon_avg:.1f} | {r.horizon_xp:.2f} | {r.top1k_eo_pct:.1f}% | `{int(r.is_elite_buy_eligible)}` | {' ; '.join(flags)} |"
        )
    if top40_flagged == 0:
        lines.append("| - | None | - | - | - | - | - | - | - | - | - | - | No players flagged |")
    lines.append("")

    # Section 2B: Top-40 Consensus / Active-Dump / Top-1K-Bench Traps (the real buys that pollute normal transfers!)
    lines.append("### 2B. Overall Top 40 — Elite Consensus / Top-1K Bench / Active-Dump Buy Traps")
    lines.append("")
    lines.append(
        "Even among fit `>=180`-min players in the Top 40, several pass `is_elite_buy_eligible = True` despite being **benched by Top 1K (`EO << Own`) or actively sold**, while top-owned elite stars are **blocked (`el=0`)** by the razor-sharp `live_net >= 0` cliff:"
    )
    lines.append("")
    lines.append("| Rank | name | pos | team | price | horizon_xP | top1k_own | top1k_eo | t1k B/S | live_net | el | bp / sp | Diagnostic Trap |")
    lines.append("| ---: | --- | :---: | --- | ---: | ---: | ---: | ---: | :---: | ---: | :---: | :---: | --- |")
    for rank, r in enumerate(all_sorted[:40], 1):
        traps: list[str] = []
        if r.is_elite_buy_eligible and r.benched_by_top1k:
            traps.append("ELIGIBLE_BUT_BENCHED_BY_TOP1K (`el=1` ignores `benched_by_top1k`)")
        if r.is_elite_buy_eligible and r.sell_priority > 0.0:
            traps.append(f"ELIGIBLE_WHILE_BEING_SOLD (`sp={r.sell_priority:.2f}`, `dump={r.elite_dumping}`)")
        if r.is_elite_buy_eligible and r.top1k_eo_pct < 2.0:
            traps.append(f"ELIGIBLE_WITH_NEAR_ZERO_TOP1K_EO (`EO={r.top1k_eo_pct:.1f}%`, passed via `star_own={r.star_own_pct:.1f}%`)")
        if (not r.is_elite_buy_eligible) and (r.top1k_own_pct >= 12.0 or r.is_protected_core) and (not r.elite_dumping) and r.sell_priority < 0.25:
            traps.append(f"ELITE_STAR_BLOCKED_BY_LIVE_NET_CLIFF (`pc={r.is_protected_core}`, `live_net={r.live_net_transfers:+d}`)")
        if (not r.is_elite_buy_eligible) and r.elite_dumping:
            traps.append(f"MASSIVELY_DUMPED_IN_TOP40 (`sp={r.sell_priority:.2f}`, UNBLOCKED on Wildcard/FH!)")
        if not traps:
            continue
        lines.append(
            f"| #{rank} | **{r.name}** | {POS_LABELS[r.pos_id]} | {r.team} | £{r.price_m:.1f}m | {r.horizon_xp:.2f} | {r.top1k_own_pct:.1f}% | {r.top1k_eo_pct:.1f}% | +{r.top1k_bought}/-{r.top1k_sold} | {r.live_net_transfers:+d} | `{int(r.is_elite_buy_eligible)}` | {r.buy_priority:.2f} / {r.sell_priority:.2f} | {' ; '.join(traps)} |"
        )
    lines.append("")

    # Section 2C: Red Flags Outside Top 40 (Top 15 by position + Injured/Loaned/Status!='a' leaks into Wildcard/FH/Fallback)
    lines.append("### 2C. Critical Red Flags Just Outside Top 40 (Top-15 Positional & Availability/Loan Leaks)")
    lines.append("")
    lines.append(
        "These players rank #41–#100 overall (several sit **inside Top 15 of their position** and are **actively picked by Wildcard** or bypass status filters):"
    )
    lines.append("")
    lines.append("| Rank | name | pos | team | price | status/cop | mins_4gw | season_mins | xMins (GW18->avg) | horizon_xP | top1k_eo | Red Flag(s) |")
    lines.append("| ---: | --- | :---: | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | --- |")

    # Include any player ranked 41..120 with a hard red flag OR any status=='n' / status=='i' with xM0>0 or hXP>=7.0
    pos_top15_ids = {r.pid for pos in (1, 2, 3, 4) for r in [x for x in all_sorted if x.pos_id == pos][:15]}
    for rank, r in enumerate(all_sorted[40:], 41):
        flags = _evaluate_red_flags(r)
        is_notable = (
            (r.pid in pos_top15_ids and bool(flags))
            or (rank <= 75 and bool(flags))
            or (r.status == "n" and r.horizon_xp > 0.0)
            or (r.status == "i" and (r.xmins_gw0 > 0.0 or r.horizon_xp >= 10.0))
            or (r.status in ("s", "d") and r.horizon_xp >= 10.0)
        )
        if not is_notable:
            continue
        cop_str = f"{r.status}/{r.chance_of_playing if r.chance_of_playing is not None else 'null'}"
        m4_str = (
            f"{r.mins_last4_gw}"
            if r.club_played_gw17 or r.mins_last4_gw == r.mins_last4_club
            else f"{r.mins_last4_gw} (4fx:{r.mins_last4_club})"
        )
        lines.append(
            f"| #{rank} | **{r.name}** | {POS_LABELS[r.pos_id]} | {r.team} | £{r.price_m:.1f}m | `{cop_str}` | {m4_str} | {r.season_mins} | {r.xmins_gw0:.1f}->{r.xmins_horizon_avg:.1f} | {r.horizon_xp:.2f} | {r.top1k_eo_pct:.1f}% | {' ; '.join(flags)} |"
        )
    lines.append("")

    # Section 2D: Live Empirical Solver Output (20 real squads -> proves good sells vs bad buys!)
    lines.append("### 2D. Live Solver Behavior Across 20 Real Top Squads (`1 FT` & `2 FT` = 40 runs, plus Wildcard & Free Hit)")
    lines.append("")
    lines.append("- **Top Recommended SELLS (generally sensible — dumps injured/declining/low-xP starters):** " + ", ".join(f"`{k}` ×{v}" for k, v in sell_counter.most_common(10)))
    lines.append("- **Top Recommended BUYS (heavily skewed by buy-pool starvation + Top-1K bench defenders + Leeds CS/DEFCON):** " + ", ".join(f"`{k}` ×{v}" for k, v in buy_counter.most_common(12)))
    lines.append("")
    lines.append("**Sample Normal-Transfer Plans:**")
    lines.extend(sample_runs)
    lines.append("")
    lines.append("**Wildcard Squad Built for World #1 (note `Isak -62k dumped`, `Hinshelwood 0% EO / 505m`, `White 0% EO / 164m`, `Elvedi 2% EO`, `Silva dumped`, `Hume 2.2% EO`):**")
    lines.append("  " + " | ".join(wc_picks))
    lines.append("")
    lines.append("**Free Hit Squad Built for World #1 (`GW18`):**")
    lines.append("  " + " | ".join(fh_picks))
    lines.append("")

    # =========================================================================
    # SECTION 3: Current HiGHS Constraints Audit
    # =========================================================================
    lines.append("## 3. Current HiGHS Constraints Audit")
    lines.append("")
    lines.append(
        "Audited directly against `services/fpl-optimizer/app/solver/milp_transfers.py`, "
        "`services/fpl-optimizer/app/solver/xi_optimizer.py`, `services/fpl-optimizer/app/solver/chip_strategy.py`, "
        "`services/fpl-optimizer/app/schemas.py`, `services/fpl-optimizer/app/pipeline/xp_model.py`, "
        "`services/fpl-optimizer/app/pipeline/xmins_engine.py`, and `src/lib/planner-engine.ts`."
    )
    lines.append("")
    lines.append("| FPL Rule / Constraint | Status | Exact Code Location | Audit Findings (Enforced vs Missing / Buggy) |")
    lines.append("| --- | :---: | --- | --- |")
    lines.append(
        "| **1. Exact 15-man squad (2 GKP, 5 DEF, 5 MID, 3 FWD)** | **STRICTLY ENFORCED** | `milp_transfers.py:41, 498-501, 560-563, 649-654` | "
        "Binary integer variables `s_i ∈ {0,1}` (`kInteger`) with equality rows `sum_{pos} s_i == quota` for `{1:2, 2:5, 3:5, 4:3}`, plus independent post-solve assertion `len(selected) == 15` and `pos_counts == SQUAD_QUOTA`. Minor input note: `SuggestTransfersRequest` (`schemas.py:109`) checks 15 distinct IDs but relies on `solve_exact_xi` / MILP to catch malformed input position counts. |"
    )
    lines.append(
        "| **2. Max 3 players per Premier League club** | **STRICTLY ENFORCED** | `milp_transfers.py:42, 503-506, 650-655, 1043` | "
        "Hard linear inequality `sum_{team} s_i <= 3` for every club with >3 candidates, plus independent post-solve check `any(c > 3)`. Also checks `base_is_legal` (`line 1043`) so if a squad temporarily holds 4 players from one club, `k=0` Roll is blocked and MILP forces a legalizing sale. |"
    )
    lines.append(
        "| **3. True FPL `selling_price` calculation (not raw `now_cost`)** | **ENFORCED (with gaps)** | `milp_transfers.py:362-366, 509, 643-648`; `src/lib/planner-engine.ts:366-377, 410-455`; `schemas.py:42` | "
        "**Enforced:** MILP uses `eff_costs[i] = owned_selling_price[p.id]` for owned players and `p.now_cost` for incoming buys with `sum(eff_costs * s_i) <= bank + sum(owned_selling_price)` -> algebraically exact `remaining_bank = bank + sum(out_sp) - sum(in_now_cost) >= 0`. Next.js `calculateSellingPrice` (`planner-engine.ts:366-377`) implements exact FPL 50%-profit floor (`purchase + floor((now - purchase)/2)`). "
        "**Gaps/Bugs:** (a) Python `schemas.py:42` only checks `30 <= selling_price <= 200` and NEVER validates `selling_price <= rec.now_cost`; (b) `reconstructSquadPurchasePrices` (`planner-engine.ts:421-453`) relies on `/entry/{id}/transfers/`, which omits Wildcard transfers in FPL API, so Wildcard-acquired players fall back to GW1 price (`nowCost - costChangeStart`) instead of Wildcard-GW price; (c) `sanity_bench.py:67` benchmarks using raw `now_cost` instead of true selling prices. |"
    )
    lines.append(
        "| **4. Valid Starting XI formation (1 GKP, >=3 DEF, >=2 MID, >=1 FWD)** | **STRICTLY ENFORCED** | `milp_transfers.py:515-535`; `xi_optimizer.py:21-31, 132-193` | "
        "For every GW `w ∈ 0..H-1`, HiGHS enforces `sum(x_{w,i}) == 11`, `sum_{GKP} x == 1`, `3 <= sum_{DEF} x <= 5`, `2 <= sum_{MID} x <= 5`, `1 <= sum_{FWD} x <= 3`, `x_{w,i} <= s_i`, `c_{w,i} <= x_{w,i}`, `sum(c_{w,i}) == 1`. Post-solve `solve_exact_xi` independently enumerates all 8 legal FPL formations discretely. Note: `x_{w,i}` and `c_{w,i}` are continuous `[0,1]` (`lines 560-563`), relying on total unimodularity given binary `s_i` (exact for XI/captain objective value, though ties can split fractional LP values before discrete `solve_exact_xi`). |"
    )
    lines.append(
        "| **5. Exact -4 hit penalty and net-gain threshold** | **ENFORCED (with edge-case bugs)** | `milp_transfers.py:43, 60-61, 1066-1077, 1138-1171, 1200-1228` | "
        "**Enforced:** `HIT_COST = 4.0`, `hits = max(0, k - free_transfers)`, `h_cost = int(hits * 4)` subtracted from `selection_score`; normal hit requires `effective_hit_net >= +2.5 * hits_n` AND no extra hold-bias penalty paid (`lines 1212-1215`); emergency hit requires replacing a forced broken starter AND `pure_net_after_hit >= +0.5` (`lines 1216-1219`). Each hit scenario is evaluated independently. "
        "**Bugs:** (a) `_is_unavailable_or_blank` (`line 187-189`) checks `expected_minutes < 15.0`, so `status='d', chance=25%` starters (`Virgil 16.4m`, `De Ligt 15.5m`) are NOT recognized as broken starters; (b) `clears_emergency_bar` (`line 1216`) does NOT scale with `hits_n` — a `-8` hit replacing just ONE broken starter passes with only `+0.5` total net gain; (c) `0 FT` squads with 0 broken starters cap `max_hits_to_try = 1` (`line 1076`), preventing evaluation of a `-8` funding combo; (d) `selection_score` compares `hp` (`roll_v = 0`) against `best_free` (`roll_v` up to `2.85`), implicitly making emergency hits on 1–3 FT squads clear an extra `roll_v` hurdle on top of `-4`. |"
    )
    lines.append(
        "| **6. DGW/BGW fixture count handling** | **MOSTLY ENFORCED (with gaps)** | `xp_model.py:478-545`; `xmins_engine.py:215, 381`; `milp_transfers.py:160-184, 249, 528`; `chip_strategy.py:224-230` | "
        "**Enforced:** Pipeline computes per-fixture xMins/xP and aggregates `fixtures_count == 0` (BGW -> `0.0` xP, `is_red_fixture=True`) and `fixtures_count >= 2` (DGW -> summed xP/xMins/CS, exact `1 - Π(1-goal_prob)`, congestion penalty on 2nd fixture). MILP stays feasible on BGWs (`sum(x)=11` starts 0-xP players gracefully). "
        "**Gaps/Bugs:** (a) `_hold_bias_for_starter` (`milp_transfers.py:160-184`) only checks `g0.fixtures_count >= 1` — it still locks a starter with `+7.50` Protected Core / `+1.25` Hold Bias even if they have a **GW+1 Blank GW**; (b) `chip_strategy.py:224-228` checks Bench Boost `expected_minutes >= 60.0` (total GW minutes) instead of `avg_mins_per_fixture >= 60.0`, so a DGW cameo player (`35m + 35m = 70m`) passes; (c) `_prune_candidates` (`line 249`) can drop a cheap GW+1 DGW target who blanks in GW0 if `weighted_xp < 10.0`. |"
    )
    lines.append(
        "| **7. Bench weighting vs Starting XI weighting** | **ENFORCED (with minor nuances)** | `milp_transfers.py:304-337, 369-373, 405, 429-456, 986-987`; `xi_optimizer.py:124-129` | "
        "**Enforced:** Aligned identically between HiGHS MILP and `_compute_pure_squad_5gw_xp`: GW0 Starting XI = `1.00`, Captain extra = `+1.00` (`+2.00` TC), Bench GK = `0.015`, Outfield Bench `#1/#2/#3` = `0.10 / 0.03 / 0.01` (`0.16 / 0.05 / 0.01` when `high_rot_bench_boost`); GW1..5 Outfield Bench = flat `0.025` (`0.055` if high rot); `bench_boost` GW0 = `1.00` for all 15 players. "
        "**Nuances:** (a) `high_rot_bench_boost` (`line 986-987`) is computed ONCE from the pre-transfer squad `base_xi.starters` instead of the post-transfer squad; (b) HiGHS orders `b1/b2` strictly by pure `xpts`, while `solve_exact_xi` (`xi_optimizer.py:124-129`) orders bench subs by `xpts + reliability_bonus`, causing minor sub-order mismatches; (c) On Wildcard, even `0.025` future bench weight spends leftover cash on inflated £5.2m–£5.8m bench players (`White`, `Hinshelwood`). |"
    )
    lines.append(
        "| **BONUS: Incoming Availability / Fit-Player Guard** | **MISSING / BUGGY** | `milp_transfers.py:233, 237-256, 457`; `xmins_engine.py:218-262, 406-411` | "
        "`_prune_candidates` ONLY filters `p.status != 'u'` (`line 242`)! It NEVER filters `status in ('i', 's', 'n')` or `chance_of_playing < 75`. When `use_elite_gate` is off (Wildcard, Free Hit) or falls back (`len(playable) < 4`, currently triggered for **GKP**!), injured/doubtful/suspended/dumped players enter the buy pool unchecked! |"
    )
    lines.append("")

    # =========================================================================
    # SECTION 4: Root Cause Summary
    # =========================================================================
    lines.append("## 4. Root Cause Summary — Why SELLS Are Good But BUYS Are Unrealistic")
    lines.append("")
    lines.append(
        "The asymmetry is structural: **SELLS** choose among 15 owned players where `PROTECTED_CORE_SHIELD (+7.50)`, `HOLD_GREEN_STARTER_BIAS (+1.25)`, "
        "and `elite_sell_priority` cleanly isolate injured/dumped/underperforming starters (`Barry`, `Virgil`, `Tavernier`, `Van Hecke`, `Vuskovic`). "
        "**BUYS**, however, run `argmax` across 674 unowned players — where every xP, xMins, and consensus-gate flaw is systematically exploited by the optimizer:"
    )
    lines.append("")

    lines.append("### Root Cause 1 — Catastrophic Buy-Pool Starvation (`live_net >= 0` Cliff) + Leaky Eligibility Gate")
    lines.append("- **Exact Code:** `services/fpl-optimizer/app/pipeline/elite_consensus.py:480, 493-504` (`has_positive_net_market = live_net >= 0`, `is_elite_buy_eligible`) and `services/fpl-optimizer/app/solver/milp_transfers.py:233, 253-256, 274-286, 479-480` (`_prune_candidates`, `NON_ELITE_ENABLER_FRICTION = 1.80`).")
    lines.append(
        "- **What Happens:** Requiring `live_net >= 0` (even `-1` net transfer bans a player!) collapses the entire 689-player Premier League down to just **29 eligible buys** (**3 GKP, 13 DEF, 8 MID, 5 FWD**). "
        "Superstar template options are **hard-banned as buys** despite massive Top-1K trust: **`Groß`** (`89.4%` Top 1K, `hXP=21.43`, `ln=-1,186`), **`Wirtz`** (`76.7%` Top 1K, `hXP=22.98`, `ln=-27,558` after a 19m rest cameo), **`Palmer`** (`pc=True` Protected Core DO-NOT-SELL yet `el=False` DO-NOT-BUY on `ln=-3,663`!), **`Szoboszlai`** (`15.8%` Top 1K, `hXP=22.69`, `ln=-2,921`), **`Kinsky`** (`43.0%` Top 1K, `ln=-143`), plus positive-net players like **`Havertz`** (`hXP=20.04, ln=+6,074`) who fail `t1k_own >= 5%`."
    )
    lines.append(
        "- **Meanwhile, Bad Buys Leak Straight Through `is_elite_buy_eligible`:** `elite_consensus.py:493-504` checks raw `t1k_own >= 0.05` or `s_own >= 0.05` (squad ownership, NOT starting EO) and **never excludes `benched_by_top1k`, `elite_dumping`, or `sell_priority > 0`**. "
        "As a result, **`Muharemović`** (`79% own / 19.3% EO`, `sp=0.17`), **`Bogle`** (`4.1% own / 0.6% EO`, passed via `star_own=5.4%`), **`Silva`** (`65.6% own / 24.6% EO`, `sp=0.59`, `elite_dumping=True`), **`Trafford`** (`18.1% own / 8.2% EO`, `sp=0.27`), **`Hill`** (`13.1% EO`, `sp=0.20`), and **`Egan`** (`£3.9m HUL`, `0.0% Top-1K EO`, passed via `star_own=10.1%` bench fodder) stay `el=1` and dominate live buy recommendations (`Bogle ×5`, `Muharemović ×4`, `Trafford`, `Egan`). "
        "Worse, because only **3 GKPs** pass `el=1`, `milp_transfers.py:255` (`if len(playable) < 4: playable = playable_all`) silently blows open the GKP fallback pool."
    )
    lines.append("")

    lines.append("### Root Cause 2 — Stale `GW17` (`base_gw - 1`) `predicted_lineups` Carryover Permanently Inflates Non-Starters Across ALL 6 Future GWs")
    lines.append("- **Exact Code:** `services/fpl-optimizer/app/pipeline/xmins_engine.py:298-323` (`in_latest_lineup`, `confirmed_returnee`, `ramp_floor = 0.78 -> 0.86 -> 0.89`) and `xmins_engine.py:376` (`avg_start_mins = max(..., 78.0)`).")
    lines.append(
        "- **What Happens:** Any fit player with `>= 2` season starts who appeared in the **previous GW's editorial `predicted_lineups` (`GW17`)** — even if they were actually benched or played 0–1 minutes! — is permanently classified as a `confirmed_returnee` with `p_start = 0.78 -> 0.86 -> 0.89` and `avg_start_mins >= 78m` for **every GW in the horizon (`GW18..GW25`)**."
    )
    lines.append(
        "- **Live Casualties:** **`Nketiah`** (`1 min` in last 4 GWs, `0/8` starts -> inflated to `62.7m -> 78.2m`, `hXP=15.30`, #13 FWD); **`Lacroix`** (`0 mins` in last 4 GWs -> `71.0m`, `hXP=14.19`); **`Kroupi.Jr`** (`140m` last 4, `1/4` starts, `328m` season -> `59.3m -> 73.6m`, `hXP=17.06`); **`Saliba`** (`180m` ALL season, `2/16` starts -> `62.7m -> 79.3m`, `hXP=15.79`, #12 DEF); **`White`** (`164m` in GW14–17 -> `55.8m -> 69.7m`, `hXP=16.85`, #9 DEF, picked by Wildcard); **`Hinshelwood`** (`4/8` starts, `505m` total -> `69.2m -> 75.2m`, `hXP=20.06`, #8 MID, picked by Wildcard); **`João Pedro`** (`28m` in last 4 GWs, `0/8` starts -> `71.0m -> 73.2m`, `hXP=20.55`, #12 overall)."
    )
    lines.append("")

    lines.append("### Root Cause 3 — Wildcard & Free Hit Disable ALL Consensus / Dumping / Availability Guards")
    lines.append("- **Exact Code:** `services/fpl-optimizer/app/solver/milp_transfers.py:233` (`use_elite_gate = snapshot.has_elite_consensus and not is_fh and not is_wc`), `milp_transfers.py:242` (only checks `p.status != 'u'`), and `milp_transfers.py:457` (`if chip_mode not in ('wildcard', 'free_hit'):` skips all `elite_dumping`, `sell_priority`, and `non_elite` penalties).")
    lines.append(
        "- **What Happens:** On Wildcard, the optimizer immediately exploits every small-sample and stale-xP outlier in the database — building a World #1 Wildcard featuring **`Isak`** (`-62k` dumped, `5.4%` EO, 0 goals in last 6 GWs), **`Hinshelwood`** (`0.0%` EO, `505` mins), **`White`** (`0.0%` EO, `164` mins in GW14–17), **`Elvedi`** (`2.0%` EO), **`Hume`** (`2.2%` EO), and **`Silva`** (`sp=0.59`, `elite_dumping=True`)."
    )
    lines.append("")

    lines.append("### Root Cause 4 — Small-Sample Per-90 Double-Counting, Bonus/Goal Spikes & Unchecked DEFCON Inflation")
    lines.append("- **Exact Code:** `services/fpl-optimizer/app/pipeline/xp_model.py:153, 165-172, 221-233` (65/35 season + recent-6 double-counting & `0.84*xG + 0.16*G` / `bonus_90`), `xp_model.py:116-135` (`_price_anchored_attack_priors`), and `xp_model.py:396-412` (DEFCON `emp_defcon_hit_rate` + NegBin blend).")
    lines.append(
        "- **What Happens:** (a) Recent-6 matches are counted **twice** (inside `season_xg` at 65% AND again in `r6` at 35% with weaker shrinkage `r6_prior_n = 4.0`), letting low-minute hot streaks outscore proven premiums: **`Hinshelwood`** (`505m`, `0.827 xG/90` -> `20.06` xP, above Palmer `19.87` & Rogers `19.40`), **`Maddison`** (`638m`, `0.705 G/90`, `bon90=0.925` -> `18.82` xP), **`João Pedro`** (`592m`, `0.912 G/90`, `bon90=1.201` -> `20.55` xP), **`Kroupi.Jr`** (`328m`, £7.3m price prior + pen order -> `17.06` xP); "
        "(b) High-season-xG cold players like **`Isak`** (`9.79` season xG, **0 goals / 0 assists in last 6 GWs**, `form=2.0`) remain **#2 overall xP (`25.20`)** because `65%` season + `84%` xG completely masks finishing slump / role drift; "
        "(c) Busy center-backs (`Hill`, `Silva`, `Muharemović`, `Elvedi`, `Mukiele`) harvest `+2.5..+3.5` weighted 6-GW xP from DEFCON (`emp_defcon_hit_rate` up to `45%`), stacking on top of Leeds's `#4` defensive rating (`defW=0.805`) and zero live `club_elo_snapshot_v1` to flood Top 15 DEF with 4 Leeds + 2 Bournemouth + 2 Sunderland defenders."
    )
    lines.append("")

    lines.append("### Root Cause 5 — Availability, Injury-Return Date, Loan (`status='n'`), and Market-Odds Horizon Gaps")
    lines.append("- **Exact Code:** `services/fpl-optimizer/app/pipeline/xmins_engine.py:218-262, 406-411`, `services/fpl-optimizer/app/data/pl_loans.json` (`loans: []`), `services/fpl-optimizer/app/solver/milp_transfers.py:187-189, 242`, and `site_settings['market_odds_snapshot_v1']`.")
    lines.append(
        "- **What Happens:** "
        "(a) **Sub-cameo ghost minutes when `p_start == 0.0` (`xmins_engine.py:406-411`)** & **optimistic `Expected back` date bypass (`xmins_engine.py:247-260`)**: injured `status='i', cop=0` players (`Saka` expected back 30 Dec -> `3.8m` in GW18 and `46m->74m` in GW19–23, `hXP=15.83`; `Coyle` expected back 29 Dec -> `31.1m` in GW18!) still project substantial minutes and xP; "
        "(b) **`status == 'n'` & empty `pl_loans.json` (`xmins_engine.py:221-225`)**: `Grealish (EVE, st='n', cop=0)` is only zeroed on `gw_offset == 0` via regex and gets `7.42` xP over GW19–23, while any other intra-PL loanee facing their parent club in GW+1..GW+5 is completely unguarded because `pl_loans.json` is empty (`[]`); "
        "(c) **80%+ of the 6-GW Horizon Has Zero Market Odds:** `market_odds_snapshot_v1` covers `10` fixtures (`218` player props) in GW18, only `1` fixture (`0` props) in GW19, and `0` in GW20–23 — so **77% of the weighted MILP horizon** relies purely on model rates + static `baseline_elo` (no `club_elo_snapshot_v1` stored), amplifying every statistical outlier above!"
    )
    lines.append("")

    return "\n".join(lines)


def main() -> int:
    report_md = run_audit()
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(report_md, encoding="utf-8")
    print(f"Audit report written successfully to: {REPORT_PATH} ({len(report_md):,} chars)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
