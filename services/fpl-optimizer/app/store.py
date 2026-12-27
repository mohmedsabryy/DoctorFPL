"""Thread-Safe In-Memory Projection Store (<2MB RAM) with Multi-Worker Redis Sync.

Loads active `player_xpts` + `players` + `teams` + `player_xmins_overrides` ONCE per
`data_version` so user optimization requests execute with ZERO Neon Postgres queries!
Subscribes to Redis Pub/Sub channel `xpts:reload` in a lightweight daemon thread so
ALL `uvicorn` workers refresh simultaneously within <50ms when a new version activates.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import redis

from .config import Settings, get_settings
from .db import get_db_conn
from .redis_client import (
    RedisCoordinator,
    XPTS_ACTIVE_VERSION_KEY,
    XPTS_RELOAD_CHANNEL,
)

logger = logging.getLogger(__name__)

XPTS_ACTIVE_VERSION_SETTING = "xpts_active_version_v1"
ELITE_CONSENSUS_SETTING = "elite_consensus_snapshot_v1"
ADMIN_OVERRIDES_SETTING = "admin_overrides_v1"
DEFAULT_WEIGHTS: tuple[float, ...] = (1.0, 0.88, 0.76, 0.65, 0.54, 0.44)
DOCTOR_SUGGEST_WINDOW_GWS = 3


def max_suggest_gw(snapshot: "OptimizerSnapshot") -> int:
    return min(38, snapshot.base_gw + DOCTOR_SUGGEST_WINDOW_GWS - 1)


def is_gw_within_suggest_window(snapshot: "OptimizerSnapshot", gw: int) -> bool:
    return snapshot.base_gw <= gw <= max_suggest_gw(snapshot)


@dataclass(frozen=True)
class PlayerGwData:
    gameweek_id: int
    fixtures_count: int
    xpts: float
    expected_minutes: float
    avg_mins_per_fixture: float
    rotation_risk: str  # "low" | "medium" | "high"
    cs_prob: float
    goal_prob: float
    expected_goals: float
    expected_assists: float
    defcon_pts: float
    bonus_pts: float
    avg_fdr: float | None
    is_green_fixture: bool
    is_red_fixture: bool
    congestion_flag: bool


@dataclass(frozen=True)
class PlayerRecord:
    id: int
    web_name: str
    web_name_ar: str | None
    team_id: int
    team_short: str
    position_id: int  # 1=GKP, 2=DEF, 3=MID, 4=FWD
    now_cost: int  # tenths (£0.1m)
    status: str
    chance_of_playing: int | None
    selected_by_percent: float
    doctor_note: str | None
    gw_data: dict[int, PlayerGwData] = field(default_factory=dict)
    season_mins: int = 0
    mins_last_4_gws: int = 0
    top1k_own: float = 0.0
    top1k_eo: float = 0.0
    star_own: float = 0.0
    elite_own: float = 0.0
    elite_active_own: float = 0.0
    elite_trend: float = 0.0
    elite_buy_priority: float = 0.0
    elite_sell_priority: float = 0.0
    live_net_transfers: int = 0
    is_protected_core: bool = False
    is_elite_buy_eligible: bool = True
    is_rising_differential: bool = False
    benched_by_top1k: bool = False
    elite_hold_protected: bool = False
    elite_dumping: bool = False
    admin_blacklisted: bool = False
    admin_whitelisted: bool = False
    admin_ruled_out_gw0: bool = False
    live_buy_sell_ratio: float = 1.0
    news: str | None = None
    penalties_order: int | None = None

    def gw(self, gw_id: int) -> PlayerGwData:
        hit = self.gw_data.get(gw_id)
        if hit is not None:
            return hit
        return PlayerGwData(
            gameweek_id=gw_id,
            fixtures_count=0,
            xpts=0.0,
            expected_minutes=0.0,
            avg_mins_per_fixture=0.0,
            rotation_risk="high",
            cs_prob=0.0,
            goal_prob=0.0,
            expected_goals=0.0,
            expected_assists=0.0,
            defcon_pts=0.0,
            bonus_pts=0.0,
            avg_fdr=None,
            is_green_fixture=False,
            is_red_fixture=True,
            congestion_flag=False,
        )

    def weighted_xp(self, gws: tuple[int, ...], weights: tuple[float, ...]) -> float:
        total = 0.0
        for g, w in zip(gws, weights):
            if w > 0.0:
                total += w * self.gw(g).xpts
        return round(total, 3)


@dataclass(frozen=True)
class OptimizerSnapshot:
    data_version: str
    base_gw: int
    horizon_gws: tuple[int, ...]
    players_by_id: dict[int, PlayerRecord]
    players_by_pos: dict[int, tuple[PlayerRecord, ...]]
    team_short_by_id: dict[int, str]
    loaded_at_ts: float
    has_elite_consensus: bool = False
    blacklisted_player_ids: frozenset[int] = field(default_factory=frozenset)
    whitelisted_player_ids: frozenset[int] = field(default_factory=frozenset)
    xmins_overrides_count: int = 0
    xp_boosts_count: int = 0


def _load_admin_overrides_file(
    path_str: str,
) -> tuple[set[int], set[int], dict[int, dict[str, Any]], dict[int, dict[str, Any]]]:
    """Reads hot-reloadable `admin_overrides.json` (`blacklist`, `whitelist`, `xmins_override`, `xp_boost`)."""
    blacklist: set[int] = set()
    whitelist: set[int] = set()
    xmins_ov: dict[int, dict[str, Any]] = {}
    xp_boost: dict[int, dict[str, Any]] = {}
    try:
        path = Path(path_str)
        if not path.is_file():
            return blacklist, whitelist, xmins_ov, xp_boost
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return blacklist, whitelist, xmins_ov, xp_boost
        for raw_list, target_set in (
            (raw.get("blacklist") or [], blacklist),
            (raw.get("whitelist") or [], whitelist),
        ):
            if isinstance(raw_list, list):
                for item in raw_list:
                    try:
                        pid = int(item)
                        if pid > 0:
                            target_set.add(pid)
                    except (TypeError, ValueError):
                        continue
        raw_xm = raw.get("xmins_override") or {}
        if isinstance(raw_xm, dict):
            for k, v in raw_xm.items():
                try:
                    pid = int(k)
                except (TypeError, ValueError):
                    continue
                if isinstance(v, (int, float)):
                    xmins_ov[pid] = {
                        "gameweek_id": None,
                        "override_xmins": max(0.0, min(90.0, float(v))),
                        "rotation_flag": "high" if float(v) <= 0.0 else None,
                        "doctor_note": None,
                    }
                elif isinstance(v, dict):
                    raw_m = v.get("xmins", v.get("override_xmins"))
                    raw_gw = v.get("gw", v.get("gameweek_id"))
                    xmins_ov[pid] = {
                        "gameweek_id": int(raw_gw) if raw_gw is not None else None,
                        "override_xmins": (
                            max(0.0, min(90.0, float(raw_m)))
                            if raw_m is not None
                            else None
                        ),
                        "rotation_flag": v.get("rotation_flag"),
                        "doctor_note": v.get("note", v.get("doctor_note")),
                    }
        raw_xb = raw.get("xp_boost") or {}
        if isinstance(raw_xb, dict):
            for k, v in raw_xb.items():
                try:
                    pid = int(k)
                except (TypeError, ValueError):
                    continue
                if isinstance(v, (int, float)):
                    xp_boost[pid] = {
                        "gameweek_id": None,
                        "delta": max(-2.0, min(2.0, float(v))),
                    }
                elif isinstance(v, dict):
                    raw_d = v.get("delta", v.get("boost", v.get("xp_boost")))
                    raw_gw = v.get("gw", v.get("gameweek_id"))
                    if raw_d is not None:
                        xp_boost[pid] = {
                            "gameweek_id": int(raw_gw) if raw_gw is not None else None,
                            "delta": max(-2.0, min(2.0, float(raw_d))),
                        }
    except Exception as exc:
        logger.warning("Failed reading admin_overrides file (%s): %s", path_str, exc)
    return blacklist, whitelist, xmins_ov, xp_boost


def _apply_live_xp_boost(gd: PlayerGwData, delta: float) -> PlayerGwData:
    """Applies a capped Admin `xp_boost` (`[-2.0, +2.0]`) instantaneously on reload."""
    if gd.fixtures_count <= 0 or abs(delta) < 1e-6:
        return gd
    clamped_delta = max(-2.0, min(2.0, float(delta)))
    new_xpts = round(max(0.0, gd.xpts + clamped_delta), 2)
    return PlayerGwData(
        gameweek_id=gd.gameweek_id,
        fixtures_count=gd.fixtures_count,
        xpts=new_xpts,
        expected_minutes=gd.expected_minutes,
        avg_mins_per_fixture=gd.avg_mins_per_fixture,
        rotation_risk=gd.rotation_risk,
        cs_prob=gd.cs_prob,
        goal_prob=gd.goal_prob,
        expected_goals=gd.expected_goals,
        expected_assists=gd.expected_assists,
        defcon_pts=gd.defcon_pts,
        bonus_pts=gd.bonus_pts,
        avg_fdr=gd.avg_fdr,
        is_green_fixture=gd.is_green_fixture,
        is_red_fixture=gd.is_red_fixture,
        congestion_flag=gd.congestion_flag,
    )


def _apply_live_xmins_override(
    gd: PlayerGwData,
    *,
    override_xmins: float | None,
    rotation_flag: str | None,
) -> PlayerGwData:
    """Applies an admin `xmins_override` instantaneously onto a precomputed `PlayerGwData` row."""
    new_risk = (
        str(rotation_flag)
        if rotation_flag in ("low", "medium", "high")
        else gd.rotation_risk
    )
    if override_xmins is None:
        if new_risk == gd.rotation_risk:
            return gd
        return PlayerGwData(
            gameweek_id=gd.gameweek_id,
            fixtures_count=gd.fixtures_count,
            xpts=gd.xpts,
            expected_minutes=gd.expected_minutes,
            avg_mins_per_fixture=gd.avg_mins_per_fixture,
            rotation_risk=new_risk,
            cs_prob=gd.cs_prob,
            goal_prob=gd.goal_prob,
            expected_goals=gd.expected_goals,
            expected_assists=gd.expected_assists,
            defcon_pts=gd.defcon_pts,
            bonus_pts=gd.bonus_pts,
            avg_fdr=gd.avg_fdr,
            is_green_fixture=gd.is_green_fixture,
            is_red_fixture=gd.is_red_fixture,
            congestion_flag=gd.congestion_flag,
        )

    ov_m = max(0.0, min(90.0, float(override_xmins)))
    if ov_m <= 0.0 or gd.fixtures_count <= 0:
        return PlayerGwData(
            gameweek_id=gd.gameweek_id,
            fixtures_count=gd.fixtures_count,
            xpts=0.0,
            expected_minutes=0.0,
            avg_mins_per_fixture=0.0,
            rotation_risk=str(rotation_flag) if rotation_flag in ("low", "medium", "high") else "high",
            cs_prob=0.0,
            goal_prob=0.0,
            expected_goals=0.0,
            expected_assists=0.0,
            defcon_pts=0.0,
            bonus_pts=0.0,
            avg_fdr=gd.avg_fdr,
            is_green_fixture=gd.is_green_fixture,
            is_red_fixture=gd.is_red_fixture,
            congestion_flag=gd.congestion_flag,
        )

    target_tot_mins = round(ov_m * gd.fixtures_count, 1)
    # Idempotent if pipeline already precomputed with this exact override
    if abs(gd.avg_mins_per_fixture - ov_m) <= 3.5 and gd.xpts > 0.0:
        if new_risk == gd.rotation_risk:
            return gd
        return PlayerGwData(
            gameweek_id=gd.gameweek_id,
            fixtures_count=gd.fixtures_count,
            xpts=gd.xpts,
            expected_minutes=gd.expected_minutes,
            avg_mins_per_fixture=gd.avg_mins_per_fixture,
            rotation_risk=new_risk,
            cs_prob=gd.cs_prob,
            goal_prob=gd.goal_prob,
            expected_goals=gd.expected_goals,
            expected_assists=gd.expected_assists,
            defcon_pts=gd.defcon_pts,
            bonus_pts=gd.bonus_pts,
            avg_fdr=gd.avg_fdr,
            is_green_fixture=gd.is_green_fixture,
            is_red_fixture=gd.is_red_fixture,
            congestion_flag=gd.congestion_flag,
        )

    if gd.avg_mins_per_fixture >= 10.0 and gd.xpts > 0.0:
        ratio = max(0.10, min(1.60, ov_m / gd.avg_mins_per_fixture))
        new_xpts = round(gd.xpts * ratio, 2)
        new_cs = round(min(0.65, gd.cs_prob * (1.0 if ov_m >= 60.0 else ratio * 0.65)), 3)
        new_gp = round(min(0.85, gd.goal_prob * ratio), 3)
    else:
        # Player previously had ~0 xMins/xP and Admin marked them fit/starting
        new_xpts = round(max(1.5, (ov_m / 90.0) * 3.8 * gd.fixtures_count), 2)
        new_cs = round(0.22 if ov_m >= 60.0 else 0.0, 3)
        new_gp = round(0.15 * (ov_m / 90.0), 3)

    if rotation_flag not in ("low", "medium", "high"):
        new_risk = "low" if ov_m >= 72.0 else ("medium" if ov_m >= 50.0 else "high")
    return PlayerGwData(
        gameweek_id=gd.gameweek_id,
        fixtures_count=gd.fixtures_count,
        xpts=new_xpts,
        expected_minutes=target_tot_mins,
        avg_mins_per_fixture=round(ov_m, 1),
        rotation_risk=new_risk,
        cs_prob=new_cs,
        goal_prob=new_gp,
        expected_goals=round(gd.expected_goals * (ov_m / max(15.0, gd.avg_mins_per_fixture)), 3),
        expected_assists=round(gd.expected_assists * (ov_m / max(15.0, gd.avg_mins_per_fixture)), 3),
        defcon_pts=gd.defcon_pts,
        bonus_pts=gd.bonus_pts,
        avg_fdr=gd.avg_fdr,
        is_green_fixture=gd.is_green_fixture,
        is_red_fixture=gd.is_red_fixture,
        congestion_flag=gd.congestion_flag,
    )


def load_snapshot_from_db(
    requested_version: str | None = None,
    *,
    settings: Settings | None = None,
) -> OptimizerSnapshot:
    """Fetches active precomputed `player_xpts` + `players` + hot-reloadable admin overrides."""
    t0 = time.perf_counter()
    cfg = settings or get_settings()
    file_blacklist, file_whitelist, file_xmins_ov, file_xp_boost = _load_admin_overrides_file(
        cfg.admin_overrides_path
    )
    with get_db_conn(direct=False) as conn:
        with conn.cursor() as cur:
            data_version = requested_version
            base_gw: int | None = None
            horizon_gws_list: list[int] = []

            if not data_version:
                cur.execute(
                    "SELECT value FROM site_settings WHERE key = %s",
                    (XPTS_ACTIVE_VERSION_SETTING,),
                )
                row = cur.fetchone()
                if row and isinstance(row.get("value"), dict):
                    val = row["value"]
                    data_version = val.get("activeVersion")
                    if isinstance(val.get("baseGw"), int):
                        base_gw = val["baseGw"]
                    if isinstance(val.get("horizonGws"), list):
                        horizon_gws_list = [int(x) for x in val["horizonGws"]]

            if not data_version:
                cur.execute(
                    'SELECT data_version FROM player_xpts ORDER BY "computedAt" DESC LIMIT 1'
                )
                fallback = cur.fetchone()
                if not fallback:
                    raise RuntimeError("No precomputed rows found in `player_xpts`. Run Phase 1 pipeline first.")
                data_version = str(fallback["data_version"])

            cur.execute('SELECT id, "shortName" FROM teams')
            team_short_by_id = {int(r["id"]): str(r["shortName"]) for r in cur.fetchall()}

            cur.execute(
                """
                SELECT id, "webName", "webNameAr", "teamId", "positionId",
                       "nowCost", status, "chanceOfPlaying", "selectedByPercent", minutes, news, raw
                FROM players
                """
            )
            player_rows = list(cur.fetchall())

            # Recent 4-GW minutes per player for anti-cameo guards
            cur.execute(
                """
                SELECT s."playerId", SUM(s.minutes) AS mins_l4
                FROM player_gameweek_stats s
                WHERE s."gameweekId" >= GREATEST(
                    1,
                    COALESCE(
                        %s,
                        (SELECT COALESCE(MAX("gameweekId"), 17) + 1 FROM player_gameweek_stats)
                    ) - 4
                )
                GROUP BY s."playerId"
                """,
                (base_gw,),
            )
            mins_l4_by_pid = {int(r["playerId"]): int(r["mins_l4"] or 0) for r in cur.fetchall()}

            cur.execute(
                """
                SELECT player_id, gameweek_id, override_xmins, rotation_flag, doctor_note
                FROM player_xmins_overrides
                """
            )
            db_xmins_ov: dict[int, dict[str, Any]] = {}
            notes_by_pid: dict[int, str] = {}
            for ov in cur.fetchall():
                ov_pid = int(ov["player_id"])
                note = ov.get("doctor_note")
                ov_gw = ov.get("gameweek_id")
                if note and (ov_gw is None or base_gw is None or int(ov_gw) >= base_gw):
                    notes_by_pid[ov_pid] = str(note)
                db_xmins_ov[ov_pid] = {
                    "gameweek_id": int(ov_gw) if ov_gw is not None else None,
                    "override_xmins": (
                        float(ov["override_xmins"])
                        if ov.get("override_xmins") is not None
                        else None
                    ),
                    "rotation_flag": ov.get("rotation_flag"),
                    "doctor_note": str(note) if note else None,
                }

            # Optional DB-backed `admin_overrides_v1` JSON setting (merged with admin_overrides.json)
            db_blacklist: set[int] = set()
            db_whitelist: set[int] = set()
            db_xp_boost: dict[int, dict[str, Any]] = {}
            cur.execute(
                "SELECT value FROM site_settings WHERE key = %s",
                (ADMIN_OVERRIDES_SETTING,),
            )
            admin_ov_row = cur.fetchone()
            if admin_ov_row and isinstance(admin_ov_row.get("value"), dict):
                val = admin_ov_row["value"]
                for raw_list, target_set in (
                    (val.get("blacklist") or [], db_blacklist),
                    (val.get("whitelist") or [], db_whitelist),
                ):
                    for item in raw_list:
                        try:
                            pid_item = int(item)
                            if pid_item > 0:
                                target_set.add(pid_item)
                        except (TypeError, ValueError):
                            continue
                raw_db_xm = val.get("xmins_override") or {}
                if isinstance(raw_db_xm, dict):
                    for k, v in raw_db_xm.items():
                        try:
                            pid_xm = int(k)
                        except (TypeError, ValueError):
                            continue
                        if isinstance(v, (int, float)):
                            db_xmins_ov[pid_xm] = {
                                "gameweek_id": None,
                                "override_xmins": max(0.0, min(90.0, float(v))),
                                "rotation_flag": "high" if float(v) <= 0.0 else None,
                                "doctor_note": None,
                            }
                        elif isinstance(v, dict):
                            raw_m = v.get("xmins", v.get("override_xmins"))
                            raw_gw = v.get("gw", v.get("gameweek_id"))
                            db_xmins_ov[pid_xm] = {
                                "gameweek_id": int(raw_gw) if raw_gw is not None else None,
                                "override_xmins": (
                                    max(0.0, min(90.0, float(raw_m)))
                                    if raw_m is not None
                                    else None
                                ),
                                "rotation_flag": v.get("rotation_flag"),
                                "doctor_note": v.get("note", v.get("doctor_note")),
                            }
                raw_db_xb = val.get("xp_boost") or {}
                if isinstance(raw_db_xb, dict):
                    for k, v in raw_db_xb.items():
                        try:
                            pid_xb = int(k)
                        except (TypeError, ValueError):
                            continue
                        if isinstance(v, (int, float)):
                            db_xp_boost[pid_xb] = {
                                "gameweek_id": None,
                                "delta": max(-2.0, min(2.0, float(v))),
                            }
                        elif isinstance(v, dict):
                            raw_d = v.get("delta", v.get("boost", v.get("xp_boost")))
                            raw_gw = v.get("gw", v.get("gameweek_id"))
                            if raw_d is not None:
                                db_xp_boost[pid_xb] = {
                                    "gameweek_id": int(raw_gw) if raw_gw is not None else None,
                                    "delta": max(-2.0, min(2.0, float(raw_d))),
                                }

            cur.execute(
                "SELECT value FROM site_settings WHERE key = %s",
                (ELITE_CONSENSUS_SETTING,),
            )
            cons_row = cur.fetchone()
            cons_by_pid: dict[int, dict[str, Any]] = {}
            has_elite_consensus = False
            if cons_row and isinstance(cons_row.get("value"), dict):
                raw_players = cons_row["value"].get("players") or {}
                if raw_players:
                    has_elite_consensus = True
                for k, v in raw_players.items():
                    try:
                        cons_by_pid[int(k)] = v
                    except (TypeError, ValueError):
                        continue

            cur.execute(
                """
                SELECT "playerId", "gameweekId", fixtures_count, xpts,
                       expected_minutes, avg_mins_per_fixture, rotation_risk,
                       cs_prob, goal_prob, expected_goals, expected_assists,
                       defcon_pts, bonus_pts, avg_fdr,
                       is_green_fixture, is_red_fixture, congestion_flag
                FROM player_xpts
                WHERE data_version = %s
                """,
                (data_version,),
            )
            xp_rows = list(cur.fetchall())

    if not xp_rows:
        raise RuntimeError(f"No `player_xpts` rows found for data_version={data_version}")

    gw_by_pid: dict[int, dict[int, PlayerGwData]] = {}
    all_gws: set[int] = set()
    for r in xp_rows:
        pid = int(r["playerId"])
        gwid = int(r["gameweekId"])
        all_gws.add(gwid)
        gw_by_pid.setdefault(pid, {})[gwid] = PlayerGwData(
            gameweek_id=gwid,
            fixtures_count=int(r["fixtures_count"]),
            xpts=float(r["xpts"]),
            expected_minutes=float(r["expected_minutes"]),
            avg_mins_per_fixture=float(r["avg_mins_per_fixture"]),
            rotation_risk=str(r["rotation_risk"] or "low"),
            cs_prob=float(r["cs_prob"]),
            goal_prob=float(r["goal_prob"]),
            expected_goals=float(r["expected_goals"]),
            expected_assists=float(r["expected_assists"]),
            defcon_pts=float(r["defcon_pts"]),
            bonus_pts=float(r["bonus_pts"]),
            avg_fdr=float(r["avg_fdr"]) if r["avg_fdr"] is not None else None,
            is_green_fixture=bool(r["is_green_fixture"]),
            is_red_fixture=bool(r["is_red_fixture"]),
            congestion_flag=bool(r["congestion_flag"]),
        )

    sorted_gws = tuple(sorted(horizon_gws_list or all_gws))
    resolved_base_gw = base_gw if base_gw is not None else sorted_gws[0]

    # Merge admin overrides: file (`admin_overrides.json`) overrides DB defaults so local hot-edits win cleanly
    blacklisted_ids: frozenset[int] = frozenset(db_blacklist | file_blacklist)
    whitelisted_ids: frozenset[int] = frozenset((db_whitelist | file_whitelist) - blacklisted_ids)
    merged_xmins_ov: dict[int, dict[str, Any]] = {**db_xmins_ov, **file_xmins_ov}
    merged_xp_boost: dict[int, dict[str, Any]] = {**db_xp_boost, **file_xp_boost}
    ruled_out_gw0_pids: set[int] = set()
    for ov_pid, ov_spec in merged_xmins_ov.items():
        if ov_spec.get("doctor_note"):
            notes_by_pid[ov_pid] = str(ov_spec["doctor_note"])
        ov_gw = ov_spec.get("gameweek_id")
        ov_mins = ov_spec.get("override_xmins")
        ov_flag = ov_spec.get("rotation_flag")
        player_gws = gw_by_pid.get(ov_pid)
        if not player_gws:
            continue
        target_gws = [int(ov_gw)] if ov_gw is not None else list(player_gws.keys())
        for g_target in target_gws:
            if g_target in player_gws:
                player_gws[g_target] = _apply_live_xmins_override(
                    player_gws[g_target],
                    override_xmins=ov_mins,
                    rotation_flag=ov_flag,
                )
                if g_target == resolved_base_gw and ov_mins is not None and float(ov_mins) <= 0.0:
                    ruled_out_gw0_pids.add(ov_pid)

    # Apply capped Admin `xp_boost` (`[-2.0, +2.0]`) onto target GW (defaults to GW0 / base_gw)
    for xb_pid, xb_spec in merged_xp_boost.items():
        player_gws = gw_by_pid.get(xb_pid)
        if not player_gws:
            continue
        xb_gw = xb_spec.get("gameweek_id")
        xb_delta = float(xb_spec.get("delta") or 0.0)
        target_gws = [int(xb_gw)] if xb_gw is not None else [resolved_base_gw]
        for g_target in target_gws:
            if g_target in player_gws:
                player_gws[g_target] = _apply_live_xp_boost(player_gws[g_target], xb_delta)

    horizon_6 = sorted_gws[: len(DEFAULT_WEIGHTS)]
    weights_6 = DEFAULT_WEIGHTS[: len(horizon_6)]

    players_by_id: dict[int, PlayerRecord] = {}
    by_pos_lists: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in player_rows:
        pid = int(p["id"])
        tid = int(p["teamId"])
        pos = int(p["positionId"])
        cons = cons_by_pid.get(pid, {})
        raw_p = p.get("raw") if isinstance(p.get("raw"), dict) else {}
        tin_ev = int(raw_p.get("transfers_in_event") or 0) if raw_p else 0
        tout_ev = int(raw_p.get("transfers_out_event") or 0) if raw_p else 0
        live_net = (tin_ev - tout_ev) if raw_p else int(cons.get("ln") or 0)
        buy_sell_ratio = round(tin_ev / max(1, tout_ev), 3) if tin_ev > 0 else (1.0 if tout_ev == 0 else 0.0)
        raw_pen = raw_p.get("penalties_order") if raw_p else None
        pen_ord = int(raw_pen) if raw_pen is not None else None
        status_str = str(p.get("status") or "a").lower()
        cop_val = int(p["chanceOfPlaying"]) if p.get("chanceOfPlaying") is not None else None
        s_mins = int(p.get("minutes") or 0)
        m_l4 = mins_l4_by_pid.get(pid, 0)
        p_gws = gw_by_pid.get(pid, {})
        g0_data = p_gws.get(resolved_base_gw)
        g0_xm = g0_data.expected_minutes if g0_data is not None else 0.0
        g0_rot = g0_data.rotation_risk if g0_data is not None else "high"
        h6_xp = sum(w * p_gws[g].xpts for g, w in zip(horizon_6, weights_6) if g in p_gws)

        # If consensus snapshot exists, players absent from compact_store have 0% elite signal
        # EXCEPT whitelisted players and genuinely nailed high-xP Rising Differentials (e.g. Havertz)!
        is_elig = bool(cons.get("el", False)) if has_elite_consensus else True
        is_pc = bool(cons.get("pc", cons.get("hp", False)))
        is_btk = bool(cons.get("btk", False))
        is_dump = bool(cons.get("dm", False))
        sp_val = float(cons.get("sp") or 0.0)
        is_whitelisted = pid in whitelisted_ids
        is_rising_diff = (
            status_str == "a"
            and (cop_val is None or cop_val >= 75)
            and pid not in blacklisted_ids
            and pid not in ruled_out_gw0_pids
            and not is_btk
            and not is_dump
            and sp_val < 0.20
            and g0_xm >= 68.0
            and g0_rot != "high"
            and s_mins >= 900
            and m_l4 >= 180
            and live_net >= 5_000
            and buy_sell_ratio >= 1.40
            and int(p["nowCost"]) >= (55 if pos >= 3 else 50)
            and h6_xp >= (18.5 if pos >= 3 else 17.5)
        )

        rec = PlayerRecord(
            id=pid,
            web_name=str(p["webName"]),
            web_name_ar=str(p["webNameAr"]) if p.get("webNameAr") else None,
            team_id=tid,
            team_short=team_short_by_id.get(tid, "UNK"),
            position_id=pos,
            now_cost=int(p["nowCost"]),
            status=status_str,
            chance_of_playing=cop_val,
            selected_by_percent=float(p["selectedByPercent"] or 0.0),
            doctor_note=notes_by_pid.get(pid),
            gw_data=p_gws,
            season_mins=s_mins,
            mins_last_4_gws=m_l4,
            top1k_own=float(cons.get("t1k") if cons.get("t1k") is not None else (cons.get("eo") or 0.0)),
            top1k_eo=float(cons.get("teo") if cons.get("teo") is not None else (cons.get("ao") or cons.get("t1k") or 0.0)),
            star_own=float(cons.get("so") or 0.0),
            elite_own=float(cons.get("eo") or 0.0),
            elite_active_own=float(cons.get("ao") or cons.get("eo") or 0.0),
            elite_trend=float(cons.get("et") or 0.0),
            elite_buy_priority=float(cons.get("bp") or 0.0),
            elite_sell_priority=sp_val,
            live_net_transfers=live_net,
            is_protected_core=is_pc,
            is_elite_buy_eligible=(is_elig or is_whitelisted) and (pid not in blacklisted_ids),
            is_rising_differential=is_rising_diff,
            benched_by_top1k=is_btk,
            elite_hold_protected=is_pc,
            elite_dumping=is_dump,
            admin_blacklisted=(pid in blacklisted_ids),
            admin_whitelisted=is_whitelisted,
            admin_ruled_out_gw0=(pid in ruled_out_gw0_pids),
            live_buy_sell_ratio=buy_sell_ratio,
            news=str(p["news"]) if p.get("news") else None,
            penalties_order=pen_ord,
        )
        players_by_id[pid] = rec
        if pos in by_pos_lists:
            by_pos_lists[pos].append(rec)

    players_by_pos = {pos: tuple(lst) for pos, lst in by_pos_lists.items()}
    elapsed = round((time.perf_counter() - t0) * 1000.0, 1)
    logger.info(
        "Loaded In-Memory Snapshot version=%s base_gw=%s players=%s blacklisted=%s whitelisted=%s xmins_ov=%s xp_boost=%s in %sms",
        data_version,
        resolved_base_gw,
        len(players_by_id),
        len(blacklisted_ids),
        len(whitelisted_ids),
        len(merged_xmins_ov),
        len(merged_xp_boost),
        elapsed,
    )
    return OptimizerSnapshot(
        data_version=data_version,
        base_gw=resolved_base_gw,
        horizon_gws=sorted_gws,
        players_by_id=players_by_id,
        players_by_pos=players_by_pos,
        team_short_by_id=team_short_by_id,
        loaded_at_ts=time.time(),
        has_elite_consensus=has_elite_consensus,
        blacklisted_player_ids=blacklisted_ids,
        whitelisted_player_ids=whitelisted_ids,
        xmins_overrides_count=len(merged_xmins_ov),
        xp_boosts_count=len(merged_xp_boost),
    )


class SnapshotStore:
    """Holds the worker's atomic In-Memory Snapshot with Redis Pub/Sub multi-worker sync."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.redis_coord = RedisCoordinator(self.settings)
        self._lock = threading.Lock()
        self._snapshot: OptimizerSnapshot | None = None
        self._loaded_reload_token: str | None = None
        self._last_version_check_ts: float = 0.0
        self._test_mode: bool = False
        self._stop_event = threading.Event()
        self._sub_thread: threading.Thread | None = None
        self._reload_callbacks: list[Callable[[OptimizerSnapshot], None]] = []

    @property
    def reload_token(self) -> str | None:
        return self._loaded_reload_token

    def register_on_reload(self, fn: Callable[[OptimizerSnapshot], None]) -> None:
        self._reload_callbacks.append(fn)

    def _notify_reload_callbacks(self, snap: OptimizerSnapshot) -> None:
        for cb in self._reload_callbacks:
            try:
                cb(snap)
            except Exception as exc:
                logger.debug("Reload callback ignored error: %s", exc)

    def load_initial(self, snapshot: OptimizerSnapshot | None = None) -> OptimizerSnapshot:
        snap = snapshot if snapshot is not None else load_snapshot_from_db(settings=self.settings)
        with self._lock:
            self._snapshot = snap
            self._loaded_reload_token = snap.data_version
            self._test_mode = False
        self._notify_reload_callbacks(snap)
        self._start_pubsub_listener()
        return snap

    def set_snapshot_for_test(self, snapshot: OptimizerSnapshot) -> None:
        with self._lock:
            self._snapshot = snapshot
            self._loaded_reload_token = f"{snapshot.data_version}:{int(time.time() * 1000)}"
            self._test_mode = True
        self._notify_reload_callbacks(snapshot)

    def reload(self, requested_version: str | None = None, *, broadcast: bool = False) -> OptimizerSnapshot:
        snap = load_snapshot_from_db(requested_version, settings=self.settings)
        reload_token = f"{snap.data_version}:{int(time.time() * 1000)}"
        with self._lock:
            self._snapshot = snap
            self._loaded_reload_token = reload_token
        self._notify_reload_callbacks(snap)
        if broadcast:
            self.redis_coord.publish_active_version(
                snap.data_version,
                {
                    "baseGw": snap.base_gw,
                    "horizonGws": list(snap.horizon_gws),
                    "reloadToken": reload_token,
                },
            )
        return snap

    def get(self) -> OptimizerSnapshot:
        """Returns current In-Memory Snapshot with throttled multi-worker version sync.

        Works reliably with Local Redis (15s poll + instant Pub/Sub), Upstash REST (30s poll),
        AND direct DB fallback (60s poll) so `--workers 2` NEVER drifts stale!
        """
        now = time.time()
        snap = self._snapshot
        if snap is None:
            return self.load_initial()
        if self._test_mode:
            return snap

        poll_interval = (
            15.0
            if self.redis_coord.has_local_redis
            else (30.0 if self.redis_coord.has_upstash else 60.0)
        )
        if (now - self._last_version_check_ts) > poll_interval:
            self._last_version_check_ts = now
            remote_ver: str | None = None
            remote_token: str | None = None

            if self.redis_coord.has_local_redis or self.redis_coord.has_upstash:
                active = self.redis_coord.get_json(XPTS_ACTIVE_VERSION_KEY)
                if isinstance(active, dict):
                    rv = active.get("data_version")
                    rt = active.get("reloadToken") or rv
                    remote_ver = rv if isinstance(rv, str) else None
                    remote_token = rt if isinstance(rt, str) else None
            else:
                try:
                    with get_db_conn(direct=False) as conn:
                        with conn.cursor() as cur:
                            cur.execute(
                                'SELECT value, "updatedAt" FROM site_settings WHERE key = %s',
                                (XPTS_ACTIVE_VERSION_SETTING,),
                            )
                            row = cur.fetchone()
                            if row and isinstance(row.get("value"), dict):
                                rv = row["value"].get("activeVersion")
                                if isinstance(rv, str):
                                    remote_ver = rv
                                    remote_token = f"{rv}:{row.get('updatedAt')}"
                except Exception as exc:
                    logger.debug("DB version check skipped (%s)", exc)

            if remote_ver and (
                remote_ver != snap.data_version
                or (remote_token and remote_token != self._loaded_reload_token)
            ):
                try:
                    reloaded = self.reload(remote_ver, broadcast=False)
                    if remote_token:
                        with self._lock:
                            self._loaded_reload_token = remote_token
                    return reloaded
                except Exception as exc:
                    logger.warning(
                        "Background version reload failed (%s); keeping current snapshot",
                        exc,
                    )
        return snap

    def _start_pubsub_listener(self) -> None:
        if not self.settings.local_redis_url or self._sub_thread is not None:
            return

        def _worker() -> None:
            while not self._stop_event.is_set():
                try:
                    client = redis.from_url(self.settings.local_redis_url, decode_responses=True)  # type: ignore[arg-type]
                    pubsub = client.pubsub(ignore_subscribe_messages=True)
                    pubsub.subscribe(XPTS_RELOAD_CHANNEL)
                    for msg in pubsub.listen():
                        if self._stop_event.is_set():
                            break
                        if msg.get("type") == "message":
                            raw_msg = str(msg.get("data") or "").strip()
                            new_ver = raw_msg.split("|", 1)[0].strip() or None
                            new_token = raw_msg or new_ver
                            cur = self._snapshot
                            if cur is None or (new_token and new_token != self._loaded_reload_token):
                                logger.info("Pub/Sub reload received: version=%s", new_ver)
                                try:
                                    self.reload(new_ver, broadcast=False)
                                    with self._lock:
                                        self._loaded_reload_token = new_token
                                except Exception as exc:
                                    logger.warning("Pub/Sub reload failed: %s", exc)
                except Exception as exc:
                    logger.debug("Redis Pub/Sub listener reconnecting (%s)", exc)
                    self._stop_event.wait(5.0)

        self._sub_thread = threading.Thread(target=_worker, name="xpts-pubsub-sync", daemon=True)
        self._sub_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
