"""Thread-Safe In-Memory Projection Store (<2MB RAM) with Multi-Worker Redis Sync.

Loads active `player_xpts` + `players` + `teams` + `player_xmins_overrides` ONCE per
`data_version` so user optimization requests execute with ZERO Neon Postgres queries!
Subscribes to Redis Pub/Sub channel `xpts:reload` in a lightweight daemon thread so
ALL `uvicorn` workers refresh simultaneously within <50ms when a new version activates.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Any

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
    top1k_own: float = 0.0
    star_own: float = 0.0
    elite_own: float = 0.0
    elite_active_own: float = 0.0
    elite_trend: float = 0.0
    elite_buy_priority: float = 0.0
    elite_sell_priority: float = 0.0
    live_net_transfers: int = 0
    is_protected_core: bool = False
    is_elite_buy_eligible: bool = True
    elite_hold_protected: bool = False
    elite_dumping: bool = False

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


def load_snapshot_from_db(requested_version: str | None = None) -> OptimizerSnapshot:
    """Fetches active precomputed `player_xpts` + `players` + `overrides` from Postgres once."""
    t0 = time.perf_counter()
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
                       "nowCost", status, "chanceOfPlaying", "selectedByPercent"
                FROM players
                """
            )
            player_rows = list(cur.fetchall())

            cur.execute(
                """
                SELECT player_id, gameweek_id, doctor_note
                FROM player_xmins_overrides
                """
            )
            notes_by_pid: dict[int, str] = {}
            for ov in cur.fetchall():
                note = ov.get("doctor_note")
                ov_gw = ov.get("gameweek_id")
                if note and (ov_gw is None or base_gw is None or int(ov_gw) >= base_gw):
                    notes_by_pid[int(ov["player_id"])] = str(note)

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

    players_by_id: dict[int, PlayerRecord] = {}
    by_pos_lists: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in player_rows:
        pid = int(p["id"])
        tid = int(p["teamId"])
        pos = int(p["positionId"])
        cons = cons_by_pid.get(pid, {})
        # If consensus snapshot exists, players absent from compact_store have 0% elite signal (not eligible!)
        is_elig = bool(cons.get("el", False)) if has_elite_consensus else True
        is_pc = bool(cons.get("pc", cons.get("hp", False)))
        rec = PlayerRecord(
            id=pid,
            web_name=str(p["webName"]),
            web_name_ar=str(p["webNameAr"]) if p.get("webNameAr") else None,
            team_id=tid,
            team_short=team_short_by_id.get(tid, "UNK"),
            position_id=pos,
            now_cost=int(p["nowCost"]),
            status=str(p.get("status") or "a").lower(),
            chance_of_playing=int(p["chanceOfPlaying"]) if p.get("chanceOfPlaying") is not None else None,
            selected_by_percent=float(p["selectedByPercent"] or 0.0),
            doctor_note=notes_by_pid.get(pid),
            gw_data=gw_by_pid.get(pid, {}),
            top1k_own=float(cons.get("t1k") if cons.get("t1k") is not None else (cons.get("eo") or 0.0)),
            star_own=float(cons.get("so") or 0.0),
            elite_own=float(cons.get("eo") or 0.0),
            elite_active_own=float(cons.get("ao") or cons.get("eo") or 0.0),
            elite_trend=float(cons.get("et") or 0.0),
            elite_buy_priority=float(cons.get("bp") or 0.0),
            elite_sell_priority=float(cons.get("sp") or 0.0),
            live_net_transfers=int(cons.get("ln") or 0),
            is_protected_core=is_pc,
            is_elite_buy_eligible=is_elig,
            elite_hold_protected=is_pc,
            elite_dumping=bool(cons.get("dm", False)),
        )
        players_by_id[pid] = rec
        if pos in by_pos_lists:
            by_pos_lists[pos].append(rec)

    players_by_pos = {pos: tuple(lst) for pos, lst in by_pos_lists.items()}
    elapsed = round((time.perf_counter() - t0) * 1000.0, 1)
    logger.info(
        "Loaded In-Memory Snapshot version=%s base_gw=%s players=%s in %sms",
        data_version,
        resolved_base_gw,
        len(players_by_id),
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

    def load_initial(self, snapshot: OptimizerSnapshot | None = None) -> OptimizerSnapshot:
        snap = snapshot if snapshot is not None else load_snapshot_from_db()
        with self._lock:
            self._snapshot = snap
            self._loaded_reload_token = snap.data_version
            self._test_mode = False
        self._start_pubsub_listener()
        return snap

    def set_snapshot_for_test(self, snapshot: OptimizerSnapshot) -> None:
        with self._lock:
            self._snapshot = snapshot
            self._loaded_reload_token = snapshot.data_version
            self._test_mode = True

    def reload(self, requested_version: str | None = None, *, broadcast: bool = False) -> OptimizerSnapshot:
        snap = load_snapshot_from_db(requested_version)
        reload_token = f"{snap.data_version}:{int(time.time() * 1000)}"
        with self._lock:
            self._snapshot = snap
            self._loaded_reload_token = reload_token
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
