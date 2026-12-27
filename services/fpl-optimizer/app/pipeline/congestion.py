"""Midweek European/Cup & Festive PL Fixture Congestion Detector (<72h turnaround).

Uses tournament-level daily caching on API-Football v3 (at most 5 requests/day
across UCL, UEL, UECL, FA Cup, and EFL Carabao Cup — 5% of the 100/day free quota)
combined with official PL `fixtures` kickoff timestamps from Postgres.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import psycopg

from ..config import Settings, get_settings
from ..redis_client import RedisCoordinator
from ..team_mapping import TeamMapper

logger = logging.getLogger(__name__)

# API-Football v3 competition IDs for English PL clubs
CUP_COMPETITIONS: tuple[tuple[int, str], ...] = (
    (2, "UCL"),
    (3, "UEL"),
    (848, "UECL"),
    (45, "FA_CUP"),
    (48, "EFL_CUP"),
)

CUPS_CACHE_SETTING_KEY = "api_football_cups_cache_v1"
CUPS_CACHE_REDIS_KEY = "api_football:cups:v1"
CUPS_CACHE_TTL_SEC = 20 * 3600  # 20h daily tournament cache
CONGESTION_HOURS_THRESHOLD = 72.0


@dataclass(frozen=True)
class CongestionSignal:
    congestion_flag: bool
    hours_since_prev: float | None
    hours_to_next: float | None
    midweek_comp: str | None


def _parse_iso_utc(raw: Any) -> datetime | None:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo is not None else raw.replace(tzinfo=timezone.utc)
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        cleaned = raw.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def _resolve_pl_season_year(now_utc: datetime) -> int:
    """FPL/API-Football season year (Aug 2026..May 2027 -> 2026)."""
    return now_utc.year if now_utc.month >= 7 else now_utc.year - 1


def load_or_fetch_cup_fixtures(
    conn: psycopg.Connection,
    mapper: TeamMapper,
    redis_coord: RedisCoordinator,
    *,
    settings: Settings | None = None,
    now_utc: datetime | None = None,
) -> list[dict[str, Any]]:
    """Returns cached external cup/European fixtures involving PL clubs.

    Checks Redis -> Postgres `site_settings` -> API-Football (only if key present
    and cache older than 20h). Uses 1 call per competition (5 calls/day max).
    """
    cfg = settings or get_settings()
    now = now_utc or datetime.now(timezone.utc)

    # 1. Check Redis daily cache first
    cached = redis_coord.get_json(CUPS_CACHE_REDIS_KEY)
    if isinstance(cached, dict):
        fetched_at = _parse_iso_utc(cached.get("fetched_at"))
        if fetched_at and (now - fetched_at).total_seconds() < CUPS_CACHE_TTL_SEC:
            return list(cached.get("fixtures", []))

    # 2. Check Postgres `site_settings` fallback cache
    with conn.cursor() as cur:
        cur.execute(
            'SELECT value FROM site_settings WHERE key = %s',
            (CUPS_CACHE_SETTING_KEY,),
        )
        row = cur.fetchone()
    if row and isinstance(row.get("value"), dict):
        pg_val = row["value"]
        fetched_at = _parse_iso_utc(pg_val.get("fetched_at"))
        if fetched_at and (now - fetched_at).total_seconds() < CUPS_CACHE_TTL_SEC:
            redis_coord.set_json(CUPS_CACHE_REDIS_KEY, pg_val, ttl_sec=CUPS_CACHE_TTL_SEC)
            return list(pg_val.get("fixtures", []))

    # 3. If no API-Football key configured yet, gracefully return empty list
    if not cfg.api_football_key:
        return []

    season = _resolve_pl_season_year(now)
    date_from = (now - timedelta(days=4)).strftime("%Y-%m-%d")
    date_to = (now + timedelta(days=35)).strftime("%Y-%m-%d")

    headers = {"x-apisports-key": cfg.api_football_key}
    # Support RapidAPI host if user provides a RapidAPI endpoint
    if "rapidapi" in cfg.api_football_base_url.lower():
        headers = {
            "x-rapidapi-key": cfg.api_football_key,
            "x-rapidapi-host": "api-football-v1.p.rapidapi.com",
        }

    collected: list[dict[str, Any]] = []
    any_success = False
    with httpx.Client(timeout=10.0) as client:
        for league_id, comp_code in CUP_COMPETITIONS:
            try:
                resp = client.get(
                    f"{cfg.api_football_base_url}/fixtures",
                    headers=headers,
                    params={
                        "league": league_id,
                        "season": season,
                        "from": date_from,
                        "to": date_to,
                    },
                )
                if resp.status_code != 200:
                    logger.warning(
                        "API-Football %s returned HTTP %s", comp_code, resp.status_code
                    )
                    continue
                payload = resp.json()
                any_success = True
                for item in payload.get("response", []):
                    fx_info = item.get("fixture") or {}
                    teams_info = item.get("teams") or {}
                    ko = _parse_iso_utc(fx_info.get("date"))
                    if not ko:
                        continue
                    home_raw = teams_info.get("home") or {}
                    away_raw = teams_info.get("away") or {}
                    home_fpl = mapper.resolve_api_football_id(
                        home_raw.get("id"), str(home_raw.get("name") or "")
                    )
                    away_fpl = mapper.resolve_api_football_id(
                        away_raw.get("id"), str(away_raw.get("name") or "")
                    )
                    if home_fpl is None and away_fpl is None:
                        continue
                    collected.append(
                        {
                            "comp": comp_code,
                            "kickoff": ko.isoformat(),
                            "home_team_id": home_fpl,
                            "away_team_id": away_fpl,
                        }
                    )
            except Exception as exc:
                logger.warning("API-Football fetch failed for %s: %s", comp_code, exc)

    if any_success:
        blob = {
            "fetched_at": now.isoformat(),
            "season": season,
            "fixtures": collected,
        }
        redis_coord.set_json(CUPS_CACHE_REDIS_KEY, blob, ttl_sec=CUPS_CACHE_TTL_SEC)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO site_settings (key, value, "updatedAt")
                    VALUES (%s, %s::jsonb, NOW())
                    ON CONFLICT (key) DO UPDATE
                    SET value = EXCLUDED.value, "updatedAt" = NOW()
                    """,
                    (CUPS_CACHE_SETTING_KEY, json.dumps(blob)),
                )
            conn.commit()
        except Exception as exc:
            logger.warning("Could not persist cup cache to site_settings: %s", exc)
            conn.rollback()

    return collected


def build_congestion_map(
    pl_fixtures: list[dict[str, Any]],
    cup_fixtures: list[dict[str, Any]],
) -> dict[tuple[int, int], CongestionSignal]:
    """Computes `<72h` turnaround congestion for every `(team_id, pl_fixture_id)`.

    Merges all PL fixtures + external cup/European fixtures chronologically per club.
    Automatically catches BOTH midweek UCL/UEL/Cup ties AND congested PL schedules
    (such as Boxing Day / New Year's Day / Double Gameweek turnarounds).
    """
    # team_id -> list of (kickoff_dt, comp_label, pl_fixture_id_or_None)
    events_by_team: dict[int, list[tuple[datetime, str, int | None]]] = {}

    for fx in pl_fixtures:
        ko = _parse_iso_utc(fx.get("kickoffTime"))
        if ko is None:
            continue
        fid = int(fx["id"])
        for tid in (int(fx["homeTeamId"]), int(fx["awayTeamId"])):
            events_by_team.setdefault(tid, []).append((ko, "PL", fid))

    for cup in cup_fixtures:
        ko = _parse_iso_utc(cup.get("kickoff"))
        if ko is None:
            continue
        comp = str(cup.get("comp") or "CUP")
        for key in ("home_team_id", "away_team_id"):
            tid = cup.get(key)
            if isinstance(tid, int):
                events_by_team.setdefault(tid, []).append((ko, comp, None))

    out: dict[tuple[int, int], CongestionSignal] = {}
    for tid, evs in events_by_team.items():
        evs.sort(key=lambda x: x[0])
        for idx, (ko, comp, fid) in enumerate(evs):
            if fid is None:
                continue
            prev_hours: float | None = None
            next_hours: float | None = None
            midweek_comp: str | None = None

            if idx > 0:
                p_ko, p_comp, _ = evs[idx - 1]
                diff = (ko - p_ko).total_seconds() / 3600.0
                if diff > 1.0:
                    prev_hours = round(diff, 1)
                    if diff < CONGESTION_HOURS_THRESHOLD and p_comp != "PL":
                        midweek_comp = p_comp

            if idx + 1 < len(evs):
                n_ko, n_comp, _ = evs[idx + 1]
                diff = (n_ko - ko).total_seconds() / 3600.0
                if diff > 1.0:
                    next_hours = round(diff, 1)
                    if (
                        diff < CONGESTION_HOURS_THRESHOLD
                        and n_comp != "PL"
                        and midweek_comp is None
                    ):
                        midweek_comp = n_comp

            is_congested = (
                (prev_hours is not None and prev_hours < CONGESTION_HOURS_THRESHOLD)
                or (next_hours is not None and next_hours < CONGESTION_HOURS_THRESHOLD)
            )
            out[(tid, fid)] = CongestionSignal(
                congestion_flag=is_congested,
                hours_since_prev=prev_hours,
                hours_to_next=next_hours,
                midweek_comp=midweek_comp,
            )

    return out
