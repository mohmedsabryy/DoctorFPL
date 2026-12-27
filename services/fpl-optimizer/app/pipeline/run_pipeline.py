"""Atomic xP / xMins Pipeline Runner with Redis Lock, Sanity Gate & Multi-Worker Reload.

Usage:
  python -m app.pipeline.run_pipeline              # Compute, sanity-check, atomically commit to DB
  python -m app.pipeline.run_pipeline --dry-run    # Compute & sanity-check without writing DB
  python -m app.pipeline.run_pipeline --audit      # Print detailed GW+1..GW+5 rankings audit
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import secrets
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
import psycopg

from ..config import Settings, get_settings
from ..db import get_db_conn
from ..redis_client import RedisCoordinator, XPTS_PIPELINE_LOCK_KEY
from ..team_mapping import TeamMapper, load_pl_loans
from .congestion import build_congestion_map, load_or_fetch_cup_fixtures
from .elite_consensus import build_elite_consensus
from .team_ratings import (
    compute_team_ratings,
    load_or_fetch_club_elo,
    project_upcoming_fixtures,
)
from .xmins_engine import compute_fixture_xmins, summarize_player_minutes_history
from .xp_model import (
    PlayerGwProjection,
    aggregate_gw_projection,
    build_player_rate_profile,
    compute_fixture_xp,
)

logger = logging.getLogger(__name__)

XPTS_ACTIVE_VERSION_SETTING = "xpts_active_version_v1"
MARKET_ODDS_SETTING = "market_odds_snapshot_v1"
SANITY_MIN_PLAYERS = 600
SANITY_MAX_SGW_XP = 14.5
SANITY_MAX_DGW_XP = 26.0


@dataclass(frozen=True)
class SanityResult:
    ok: bool
    players_count: int
    rows_count: int
    max_sgw_xp: float
    max_dgw_xp: float
    top5_def_avg_xp5: float
    top1_gw0_xp: float
    errors: list[str]


def run_sanity_gate(
    projections: list[PlayerGwProjection],
    players_by_id: dict[int, dict[str, Any]],
    base_gw: int,
    horizon_gws: list[int],
) -> SanityResult:
    """Automatic hard sanity gate BEFORE activating any new `data_version`."""
    errors: list[str] = []
    unique_players = {p.player_id for p in projections}
    max_sgw = 0.0
    max_dgw = 0.0
    gw0_xps: list[float] = []
    def_xp5_by_pid: dict[int, float] = {}
    gw_set = set(horizon_gws[:6])

    for row in projections:
        if (
            not math.isfinite(row.xpts)
            or not math.isfinite(row.expected_minutes)
            or not math.isfinite(row.cs_prob)
            or row.xpts < 0.0
            or row.expected_minutes < 0.0
        ):
            errors.append(f"Invalid NaN/negative value for player={row.player_id} gw={row.gameweek_id}")
            if len(errors) >= 10:
                break

        if row.fixtures_count == 1 and row.xpts > max_sgw:
            max_sgw = row.xpts
        elif row.fixtures_count >= 2 and row.xpts > max_dgw:
            max_dgw = row.xpts

        if row.gameweek_id == base_gw:
            gw0_xps.append(row.xpts)

        pl = players_by_id.get(row.player_id)
        if pl and int(pl["positionId"]) == 2 and row.gameweek_id in gw_set:
            def_xp5_by_pid[row.player_id] = def_xp5_by_pid.get(row.player_id, 0.0) + row.xpts

    if len(unique_players) < SANITY_MIN_PLAYERS:
        errors.append(f"Too few players scored: {len(unique_players)} < {SANITY_MIN_PLAYERS}")
    if max_sgw > SANITY_MAX_SGW_XP:
        errors.append(f"Explosive SGW xP outlier detected: {max_sgw:.2f} > {SANITY_MAX_SGW_XP}")
    if max_dgw > SANITY_MAX_DGW_XP:
        errors.append(f"Explosive DGW xP outlier detected: {max_dgw:.2f} > {SANITY_MAX_DGW_XP}")

    top1_gw0 = max(gw0_xps) if gw0_xps else 0.0
    if top1_gw0 < 4.5:
        errors.append(f"Top GW+1 xP abnormally low: {top1_gw0:.2f}")

    top5_defs = sorted(def_xp5_by_pid.values(), reverse=True)[:5]
    top5_def_avg = sum(top5_defs) / len(top5_defs) if top5_defs else 0.0
    if top5_def_avg < 12.0:
        errors.append(f"Top 5 DEF 5-GW xP average abnormally low: {top5_def_avg:.2f}")

    return SanityResult(
        ok=len(errors) == 0,
        players_count=len(unique_players),
        rows_count=len(projections),
        max_sgw_xp=round(max_sgw, 2),
        max_dgw_xp=round(max_dgw, 2),
        top5_def_avg_xp5=round(top5_def_avg, 2),
        top1_gw0_xp=round(top1_gw0, 2),
        errors=errors,
    )


def _resolve_base_gw(gameweeks: list[dict[str, Any]], now_utc: datetime) -> int:
    """Finds the next open transfer Gameweek (`isNext` or first future deadline)."""
    for gw in gameweeks:
        if gw.get("isNext"):
            return int(gw["id"])
    for gw in gameweeks:
        dl = gw.get("deadlineTime")
        if isinstance(dl, datetime):
            dl_utc = dl if dl.tzinfo else dl.replace(tzinfo=timezone.utc)
            if dl_utc > now_utc:
                return int(gw["id"])
    for gw in gameweeks:
        if not gw.get("finished"):
            return int(gw["id"])
    return int(gameweeks[-1]["id"])


def _load_db_inputs(conn: psycopg.Connection) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, code, name, "shortName", strength,
                   "strengthAttackHome", "strengthAttackAway",
                   "strengthDefHome", "strengthDefAway"
            FROM teams ORDER BY id ASC
            """
        )
        teams = list(cur.fetchall())

        cur.execute(
            """
            SELECT id, name, "deadlineTime", finished, "dataChecked", "isCurrent", "isNext"
            FROM gameweeks ORDER BY id ASC
            """
        )
        gameweeks = list(cur.fetchall())

        cur.execute(
            """
            SELECT id, code, "webName", "webNameAr", "teamId", "positionId",
                   "nowCost", status, "chanceOfPlaying", news,
                   minutes, "goalsScored", assists, "cleanSheets", "goalsConceded",
                   bonus, bps, "yellowCards", "redCards", saves,
                   form, "selectedByPercent",
                   "expectedGoals", "expectedAssists", "expectedGoalInvolvements", raw
            FROM players ORDER BY id ASC
            """
        )
        players = list(cur.fetchall())

        cur.execute(
            """
            SELECT id, "gameweekId", "homeTeamId", "awayTeamId", "kickoffTime",
                   "teamHDifficulty", "teamADifficulty",
                   "homeScore", "awayScore", finished, started
            FROM fixtures
            ORDER BY "gameweekId" ASC NULLS LAST, "kickoffTime" ASC NULLS LAST, id ASC
            """
        )
        fixtures = list(cur.fetchall())

        cur.execute(
            """
            SELECT "playerId", "gameweekId", "fixtureId", minutes, points,
                   goals, assists, "cleanSheet", "goalsConceded", defcon,
                   "expectedGoals", "expectedAssists", bps, bonus
            FROM player_gameweek_stats
            ORDER BY "gameweekId" ASC, "fixtureId" ASC
            """
        )
        stats = list(cur.fetchall())

        cur.execute(
            """
            SELECT pl."gameweekId", pl."teamId", plp."playerId"
            FROM predicted_lineups pl
            JOIN predicted_lineup_players plp ON plp."lineupId" = pl.id
            WHERE pl.status = 'PUBLISHED' AND plp."isStarting" = true
            """
        )
        lineup_rows = list(cur.fetchall())

        cur.execute(
            """
            SELECT player_id, gameweek_id, override_xmins, rotation_flag, doctor_note
            FROM player_xmins_overrides
            """
        )
        overrides = list(cur.fetchall())

        cur.execute(
            "SELECT value FROM site_settings WHERE key = %s",
            (MARKET_ODDS_SETTING,),
        )
        odds_row = cur.fetchone()

        cur.execute(
            "SELECT value FROM site_settings WHERE key = %s",
            (XPTS_ACTIVE_VERSION_SETTING,),
        )
        ver_row = cur.fetchone()

    return {
        "teams": teams,
        "gameweeks": gameweeks,
        "players": players,
        "fixtures": fixtures,
        "stats": stats,
        "lineup_rows": lineup_rows,
        "overrides": overrides,
        "market_odds_raw": odds_row["value"] if odds_row else None,
        "prev_version_meta": ver_row["value"] if ver_row else None,
    }


def compute_all_projections(
    *,
    conn: psycopg.Connection,
    redis_coord: RedisCoordinator,
    settings: Settings,
    allow_network: bool = True,
    persist_auxiliary: bool = True,
) -> dict[str, Any]:
    """Runs the complete Stage 1 computation in memory and returns structured artifacts."""
    t0 = time.perf_counter()
    now_utc = datetime.now(timezone.utc)
    raw = _load_db_inputs(conn)

    mapper = TeamMapper(raw["teams"])
    loans_map = load_pl_loans(mapper)
    gameweeks = raw["gameweeks"]
    base_gw = _resolve_base_gw(gameweeks, now_utc)
    horizon_gws = [g for g in range(base_gw, min(38, base_gw + settings.horizon_gws - 1) + 1)]

    players = raw["players"]
    players_by_id = {int(p["id"]): p for p in players}
    player_team_by_id = {int(p["id"]): int(p["teamId"]) for p in players}

    # Index finished & upcoming fixtures
    all_fixtures = raw["fixtures"]
    finished_fixtures = [f for f in all_fixtures if f.get("finished") and f.get("gameweekId") is not None]
    upcoming_fixtures = [
        f for f in all_fixtures
        if not f.get("finished") and f.get("gameweekId") is not None and int(f["gameweekId"]) in horizon_gws
    ]
    latest_finished_gw = max((int(f["gameweekId"]) for f in finished_fixtures), default=1)

    club_finished_fids: dict[int, list[int]] = {}
    fixture_teams: dict[int, tuple[int, int]] = {}
    for fx in finished_fixtures:
        fid = int(fx["id"])
        hid = int(fx["homeTeamId"])
        aid = int(fx["awayTeamId"])
        fixture_teams[fid] = (hid, aid)

    # Index player stats & identify fixtures whose `player_gameweek_stats` actually synced
    # (`>= 20` players with minutes > 0). Prevents an in-progress GW whose fixture just ended
    # from falsely making nailed stars look like they played 0 minutes!
    stats_by_player: dict[int, list[dict[str, Any]]] = {}
    played_count_by_fx: dict[int, int] = {}
    for st in raw["stats"]:
        pid = int(st["playerId"])
        fid = int(st["fixtureId"])
        stats_by_player.setdefault(pid, []).append(st)
        if int(st.get("minutes") or 0) > 0:
            played_count_by_fx[fid] = played_count_by_fx.get(fid, 0) + 1

    synced_fx_ids = {fid for fid, cnt in played_count_by_fx.items() if cnt >= 20}

    # Reconcile unsynced finished fixtures (e.g. a GW17 match like COV 1-3 CHE that already updated
    # `players.minutes`/`goalsScored` before `player_gameweek_stats` finished syncing):
    # Synthesizes exact player deltas so returning stars (like Joao Pedro 65m + hat-trick!) are never missed!
    unsynced_finished_by_team: dict[int, list[dict[str, Any]]] = {}
    for fx in finished_fixtures:
        fid = int(fx["id"])
        if fid not in synced_fx_ids:
            unsynced_finished_by_team.setdefault(int(fx["homeTeamId"]), []).append(fx)
            unsynced_finished_by_team.setdefault(int(fx["awayTeamId"]), []).append(fx)

    if unsynced_finished_by_team:
        reconciled_fx_counts: dict[int, int] = {}
        for p in players:
            pid = int(p["id"])
            tid = int(p["teamId"])
            team_unsynced = unsynced_finished_by_team.get(tid)
            if not team_unsynced or len(team_unsynced) != 1:
                continue
            fx = team_unsynced[0]
            fid = int(fx["id"])
            gwid = int(fx["gameweekId"])
            p_stats = stats_by_player.get(pid, [])
            if any(int(s["fixtureId"]) == fid for s in p_stats):
                continue
            sum_m = sum(int(s.get("minutes") or 0) for s in p_stats)
            delta_m = int(p.get("minutes") or 0) - sum_m
            if delta_m <= 0:
                continue
            delta_m = min(90, delta_m)
            sum_g = sum(int(s.get("goals") or 0) for s in p_stats)
            sum_a = sum(int(s.get("assists") or 0) for s in p_stats)
            sum_xg = sum(float(s.get("expectedGoals") or 0.0) for s in p_stats)
            sum_xa = sum(float(s.get("expectedAssists") or 0.0) for s in p_stats)
            raw_p = p.get("raw") if isinstance(p.get("raw"), dict) else {}
            ev_pts = int(raw_p.get("event_points") or 0) if raw_p else 0
            synth_row = {
                "playerId": pid,
                "gameweekId": gwid,
                "fixtureId": fid,
                "minutes": delta_m,
                "points": ev_pts,
                "goals": max(0, int(p.get("goalsScored") or 0) - sum_g),
                "assists": max(0, int(p.get("assists") or 0) - sum_a),
                "cleanSheet": False,
                "goalsConceded": 0,
                "defcon": 0,
                "expectedGoals": round(max(0.0, float(p.get("expectedGoals") or 0.0) - sum_xg), 3),
                "expectedAssists": round(max(0.0, float(p.get("expectedAssists") or 0.0) - sum_xa), 3),
                "bps": 0,
                "bonus": 0,
            }
            stats_by_player.setdefault(pid, []).append(synth_row)
            raw["stats"].append(synth_row)
            reconciled_fx_counts[fid] = reconciled_fx_counts.get(fid, 0) + 1
        for fid, cnt in reconciled_fx_counts.items():
            if cnt >= 10:
                synced_fx_ids.add(fid)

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
            hid, aid = fixture_teams[fid]
            if tid in (hid, aid):
                fixture_team_xg[(fid, tid)] = fixture_team_xg.get((fid, tid), 0.0) + xg

    # Index Market Odds snapshot (fixture odds + player props)
    market_odds_by_fx: dict[int, dict[str, Any]] = {}
    market_props_by_key: dict[tuple[int, int], dict[str, Any]] = {}
    odds_blob = raw["market_odds_raw"]
    if isinstance(odds_blob, dict):
        for fid_str, fx_odds in (odds_blob.get("fixturesById") or {}).items():
            try:
                fid = int(fx_odds.get("fixtureId") or fid_str)
            except (TypeError, ValueError):
                continue
            market_odds_by_fx[fid] = fx_odds
            for pid_str, prop in (fx_odds.get("playerProps") or {}).items():
                try:
                    market_props_by_key[(int(pid_str), fid)] = prop
                except (TypeError, ValueError):
                    continue

    # Index Published Predicted Lineups `(team_id, gw_id) -> set(starter_player_ids)`
    published_lineups: dict[tuple[int, int], set[int]] = {}
    for lr in raw["lineup_rows"]:
        key = (int(lr["teamId"]), int(lr["gameweekId"]))
        published_lineups.setdefault(key, set()).add(int(lr["playerId"]))

    # Index Admin Overrides `player_id -> row`
    overrides_by_pid = {int(ov["player_id"]): ov for ov in raw["overrides"]}

    # External & Live Current-Season Anchors (Live PL standings strength + Cup congestion + Elite Consensus)
    club_elo = load_or_fetch_club_elo(
        conn,
        mapper,
        allow_network=allow_network,
        finished_fixtures=finished_fixtures,
        persist_live=persist_auxiliary,
    )
    cup_fixtures = (
        load_or_fetch_cup_fixtures(conn, mapper, redis_coord, settings=settings, now_utc=now_utc)
        if allow_network
        else []
    )
    congestion_map = build_congestion_map(all_fixtures, cup_fixtures)
    consensus_by_pid = build_elite_consensus(
        conn,
        players,
        latest_finished_gw,
        persist=persist_auxiliary,
    )

    # Team ratings & per-fixture Dixon-Coles + Odds projections
    team_ratings, lg_home, lg_away = compute_team_ratings(
        mapper=mapper,
        finished_fixtures=finished_fixtures,
        fixture_team_xg=fixture_team_xg,
        market_odds_by_fx=market_odds_by_fx,
        upcoming_fixtures=upcoming_fixtures,
        club_elo_by_team=club_elo,
    )
    fixture_projs = project_upcoming_fixtures(
        upcoming_fixtures=upcoming_fixtures,
        ratings=team_ratings,
        lg_home=lg_home,
        lg_away=lg_away,
        market_odds_by_fx=market_odds_by_fx,
        mapper=mapper,
    )

    # Compute per-player rates -> per-fixture xMins & xP -> per-GW aggregation
    projections: list[PlayerGwProjection] = []
    for player in players:
        pid = int(player["id"])
        tid = int(player["teamId"])
        p_stats = stats_by_player.get(pid, [])
        club_fids = club_finished_fids.get(tid, [])

        hist = summarize_player_minutes_history(player, p_stats, club_fids)
        rates = build_player_rate_profile(
            player=player,
            player_stats=p_stats,
            latest_finished_gw=latest_finished_gw,
            team_rating=team_ratings.get(tid),
        )
        override = overrides_by_pid.get(pid)
        loan_parent = loans_map.get(pid)
        consensus = consensus_by_pid.get(pid)

        for gw_id in horizon_gws:
            gw_fxs = fixture_projs.get((tid, gw_id), [])
            fx_breakdowns = []
            for fx_idx, fx_proj in enumerate(gw_fxs):
                cong = congestion_map.get((tid, fx_proj.fixture_id))
                xmins_res = compute_fixture_xmins(
                    player=player,
                    hist=hist,
                    fixture=fx_proj,
                    base_gw=base_gw,
                    fixture_index_in_gw=fx_idx,
                    congestion=cong,
                    published_lineup_starters_by_gw=published_lineups,
                    override=override,
                    loan_parent_team_id=loan_parent,
                    ref_utc=now_utc,
                    consensus=consensus,
                )
                prop = market_props_by_key.get((pid, fx_proj.fixture_id))
                fx_xp = compute_fixture_xp(
                    rates=rates,
                    xmins=xmins_res,
                    fixture=fx_proj,
                    team_rating=team_ratings.get(tid),
                    market_player_prop=prop,
                    consensus=consensus,
                )
                fx_breakdowns.append(fx_xp)

            projections.append(aggregate_gw_projection(pid, gw_id, fx_breakdowns))

    sanity = run_sanity_gate(projections, players_by_id, base_gw, horizon_gws)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    return {
        "base_gw": base_gw,
        "horizon_gws": horizon_gws,
        "projections": projections,
        "players_by_id": players_by_id,
        "team_ratings": team_ratings,
        "mapper": mapper,
        "sanity": sanity,
        "elapsed_ms": elapsed_ms,
        "club_elo_count": len(club_elo),
        "cup_fixtures_count": len(cup_fixtures),
        "prev_version_meta": raw["prev_version_meta"],
    }


def commit_atomic_version(
    conn: psycopg.Connection,
    redis_coord: RedisCoordinator,
    settings: Settings,
    result: dict[str, Any],
) -> str:
    """Atomically writes staged `data_version`, activates pointer, prunes old versions, notifies workers."""
    sanity: SanityResult = result["sanity"]
    if not sanity.ok:
        raise RuntimeError(f"Sanity gate failed — aborting commit: {sanity.errors}")

    now_utc = datetime.now(timezone.utc)
    data_version = f"v{now_utc.strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(2)}"
    projections: list[PlayerGwProjection] = result["projections"]

    prev_meta = result.get("prev_version_meta") if isinstance(result.get("prev_version_meta"), dict) else {}
    previous_version = prev_meta.get("activeVersion")

    rows_params = [
        (
            f"xp_{data_version}_{p.player_id}_{p.gameweek_id}",
            data_version,
            p.player_id,
            p.gameweek_id,
            p.fixtures_count,
            p.xpts,
            p.expected_minutes,
            p.avg_mins_per_fixture,
            p.rotation_risk,
            p.cs_prob,
            p.goal_prob,
            p.expected_goals,
            p.expected_assists,
            p.defcon_pts,
            p.bonus_pts,
            p.avg_fdr,
            p.is_green_fixture,
            p.is_red_fixture,
            p.congestion_flag,
            json.dumps(p.opponents_json, separators=(",", ":")),
            now_utc,
        )
        for p in projections
    ]

    meta_blob = {
        "activeVersion": data_version,
        "previousVersion": previous_version,
        "baseGw": result["base_gw"],
        "horizonGws": result["horizon_gws"],
        "playersCount": sanity.players_count,
        "rowsCount": sanity.rows_count,
        "maxSgwXp": sanity.max_sgw_xp,
        "top5DefAvgXp5": sanity.top5_def_avg_xp5,
        "clubEloMatched": result["club_elo_count"],
        "cupFixturesLoaded": result["cup_fixtures_count"],
        "updatedAt": now_utc.isoformat(),
    }

    keep_versions = [v for v in (data_version, previous_version) if isinstance(v, str) and v]

    # End any implicit read transaction from SELECT phase so `conn.transaction()`
    # opens a true top-level PostgreSQL ACID transaction (not a nested savepoint!)
    # and guarantees a real `COMMIT` on clean exit.
    conn.rollback()

    # Single ACID transaction: insert new version -> activate pointer -> prune older than last 2
    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO player_xpts (
                    id, data_version, "playerId", "gameweekId",
                    fixtures_count, xpts, expected_minutes, avg_mins_per_fixture,
                    rotation_risk, cs_prob, goal_prob, expected_goals, expected_assists,
                    defcon_pts, bonus_pts, avg_fdr, is_green_fixture, is_red_fixture,
                    congestion_flag, opponents_json, "computedAt"
                ) VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s::jsonb, %s
                )
                """,
                rows_params,
            )

            cur.execute(
                """
                INSERT INTO site_settings (key, value, "updatedAt")
                VALUES (%s, %s::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE
                SET value = EXCLUDED.value, "updatedAt" = NOW()
                """,
                (XPTS_ACTIVE_VERSION_SETTING, json.dumps(meta_blob)),
            )

            if keep_versions:
                cur.execute(
                    "DELETE FROM player_xpts WHERE NOT (data_version = ANY(%s))",
                    (keep_versions,),
                )

    # Notify Redis (all uvicorn workers via Pub/Sub + active pointer)
    redis_coord.publish_active_version(data_version, meta_blob)

    # Optional direct HTTP internal reload hook (if configured)
    if settings.optimizer_reload_url:
        try:
            httpx.post(
                settings.optimizer_reload_url,
                headers={"X-Internal-Secret": settings.optimizer_internal_secret},
                json={"data_version": data_version},
                timeout=3.0,
            )
        except Exception as exc:
            logger.warning("Optional HTTP reload trigger skipped (%s)", exc)

    return data_version


def run_pipeline(*, dry_run: bool = False, allow_network: bool = True) -> dict[str, Any]:
    """Full guarded pipeline execution (Redis Lock -> Compute -> Sanity -> Atomic Commit)."""
    settings = get_settings()
    redis_coord = RedisCoordinator(settings)

    lock_token = redis_coord.acquire_lock(XPTS_PIPELINE_LOCK_KEY, ttl_sec=settings.pipeline_lock_ttl_sec)
    if lock_token is None:
        raise RuntimeError("Pipeline lock already held by another Cron/Admin run.")

    try:
        with get_db_conn(direct=True) as conn:
            result = compute_all_projections(
                conn=conn,
                redis_coord=redis_coord,
                settings=settings,
                allow_network=allow_network,
                persist_auxiliary=not dry_run,
            )
            data_version: str | None = None
            if not dry_run:
                data_version = commit_atomic_version(conn, redis_coord, settings, result)
            result["data_version"] = data_version
            return result
    finally:
        redis_coord.release_lock(XPTS_PIPELINE_LOCK_KEY, lock_token)


def print_audit_report(result: dict[str, Any]) -> None:
    """Prints a crisp executive audit table of Team Ratings, Defenders, Arsenal, Mids & Fwds."""
    base_gw = result["base_gw"]
    horizon_gws = result["horizon_gws"]
    players_by_id = result["players_by_id"]
    mapper: TeamMapper = result["mapper"]
    sanity: SanityResult = result["sanity"]

    print(
        f"\n=== DoctorFPL Phase 1 xP/xMins Audit | Base GW{base_gw} ({horizon_gws}) | "
        f"{result['elapsed_ms']}ms | Version={result.get('data_version') or 'DRY-RUN'} ==="
    )
    print(
        f"Sanity Gate: {'PASS' if sanity.ok else 'FAIL'} | players={sanity.players_count} "
        f"rows={sanity.rows_count} maxSGW={sanity.max_sgw_xp} top5Def5GW={sanity.top5_def_avg_xp5} "
        f"clubElo={result['club_elo_count']} cups={result['cup_fixtures_count']}"
    )
    if sanity.errors:
        print("ERRORS:", sanity.errors)

    # Team Ratings sorted by defensive strength (lowest defense_weakness = best defence)
    print("\n--- TOP 10 DEFENCES & BOTTOM 5 DEFENCES (ClubElo + Dixon-Coles + Odds) ---")
    sorted_teams = sorted(result["team_ratings"].values(), key=lambda r: r.defense_weakness)
    for r in sorted_teams[:10] + sorted_teams[-5:]:
        print(
            f"  {r.short_name:<4} att={r.attack:.2f} defWeak={r.defense_weakness:.2f} "
            f"baseGF={r.baseline_gf:.2f} baseGA={r.baseline_ga:.2f} elo={r.elo or '-'}"
        )

    # Group projections by player
    by_pid: dict[int, dict[int, PlayerGwProjection]] = {}
    for p in result["projections"]:
        by_pid.setdefault(p.player_id, {})[p.gameweek_id] = p

    def _summarize(pos_id: int) -> list[dict[str, Any]]:
        rows = []
        for pid, gw_map in by_pid.items():
            pl = players_by_id[pid]
            if int(pl["positionId"]) != pos_id:
                continue
            p0 = gw_map[base_gw]
            xp5 = round(sum(gw_map[g].xpts for g in horizon_gws), 2)
            rows.append(
                {
                    "id": pid,
                    "name": pl["webName"],
                    "club": mapper.by_fpl_id[int(pl["teamId"])].short_name,
                    "price": round(int(pl["nowCost"]) / 10.0, 1),
                    "mins": int(pl["minutes"]),
                    "xMins0": p0.expected_minutes,
                    "rot0": p0.rotation_risk,
                    "cong0": p0.congestion_flag,
                    "xp0": p0.xpts,
                    "xp5": xp5,
                    "cs0": p0.cs_prob,
                    "dc0": p0.defcon_pts,
                    "bon0": p0.bonus_pts,
                    "status": pl["status"],
                }
            )
        return rows

    defs = _summarize(2)
    print("\n--- TOP 18 DEFENDERS (5-GW xP) ---")
    for r in sorted(defs, key=lambda x: x["xp5"], reverse=True)[:18]:
        print(
            f"  {r['name']:<16} {r['club']:<4} £{r['price']:<4} xp0={r['xp0']:<4} xp5={r['xp5']:<5} "
            f"xM={r['xMins0']:<4} cs={r['cs0']:<5} dc={r['dc0']:<4} bon={r['bon0']:<5} rot={r['rot0']}"
        )

    print("\n--- ARSENAL DEFENDERS vs CHEAP RELEGATION DEFENDERS (COV/SUN/IPS/CRY) ---")
    ars = sorted([r for r in defs if r["club"] == "ARS"], key=lambda x: x["xp5"], reverse=True)
    rel = sorted(
        [r for r in defs if r["club"] in ("COV", "SUN", "IPS", "CRY", "HUL") and r["price"] <= 4.5],
        key=lambda x: x["xp5"],
        reverse=True,
    )[:6]
    for label, grp in (("ARS", ars[:6]), ("CHEAP_BOTTOM", rel)):
        print(f"  [{label}]")
        for r in grp:
            print(
                f"    {r['name']:<16} {r['club']:<4} £{r['price']:<4} xp0={r['xp0']:<4} xp5={r['xp5']:<5} "
                f"xM={r['xMins0']:<4} cs={r['cs0']:<5} dc={r['dc0']:<4} bon={r['bon0']:<5} rot={r['rot0']}"
            )

    print("\n--- TOP 10 MIDFIELDERS (5-GW xP) ---")
    for r in sorted(_summarize(3), key=lambda x: x["xp5"], reverse=True)[:10]:
        print(
            f"  {r['name']:<16} {r['club']:<4} £{r['price']:<4} xp0={r['xp0']:<4} xp5={r['xp5']:<5} "
            f"xM={r['xMins0']:<4} rot={r['rot0']}"
        )

    print("\n--- TOP 10 FORWARDS (5-GW xP) ---")
    for r in sorted(_summarize(4), key=lambda x: x["xp5"], reverse=True)[:10]:
        print(
            f"  {r['name']:<16} {r['club']:<4} £{r['price']:<4} xp0={r['xp0']:<4} xp5={r['xp5']:<5} "
            f"xM={r['xMins0']:<4} rot={r['rot0']}"
        )

    print("\n--- SUSPENDED PLAYERS CHECK (status == 's') ---")
    for pid, gw_map in by_pid.items():
        pl = players_by_id[pid]
        if str(pl["status"]).lower() == "s":
            gws_str = " | ".join(f"GW{g}:{gw_map[g].expected_minutes}m({gw_map[g].xpts}xP)" for g in horizon_gws)
            print(f"  {pl['webName']:<14} ({pl.get('news')}) -> {gws_str}")


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="DoctorFPL xP/xMins Precomputation Pipeline")
    parser.add_argument("--dry-run", action="store_true", help="Compute without committing to Postgres")
    parser.add_argument("--audit", action="store_true", help="Print detailed rankings & sanity audit")
    parser.add_argument("--offline", action="store_true", help="Skip external ClubElo/API-Football network calls")
    args = parser.parse_args()

    res = run_pipeline(dry_run=args.dry_run, allow_network=not args.offline)
    if args.audit or args.dry_run:
        print_audit_report(res)
    else:
        s: SanityResult = res["sanity"]
        print(
            json.dumps(
                {
                    "ok": s.ok,
                    "data_version": res["data_version"],
                    "base_gw": res["base_gw"],
                    "players_count": s.players_count,
                    "rows_count": s.rows_count,
                    "elapsed_ms": res["elapsed_ms"],
                }
            )
        )
    return 0 if res["sanity"].ok else 1


if __name__ == "__main__":
    sys.exit(main())
