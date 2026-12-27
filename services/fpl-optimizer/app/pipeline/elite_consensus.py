"""Layer 2: Elite Consensus & Smart-Money Intelligence Engine.

Transforms three live FPL signals into THREE clean, explicit decision classifications
stored in `site_settings['elite_consensus_snapshot_v1']`:
1. **Elite Buy Priority (`buy_priority`, `is_elite_buy_eligible`)**: players actively bought
   or heavily started by the World's Top 1,000 + DoctorFPL's 148 Exclusive Stars + live GW+1
   smart-money momentum. Blocks obscure `0%` Top-1K players from primary buy recommendations.
2. **Elite Sell Priority (`sell_priority`)**: players being actively sold or mass-benched by
   the Top 1,000 & Exclusive Stars or heavily dumped before the upcoming deadline.
3. **Protected Core (`is_protected_core`)**: fit players with active elite buying / strong
   starting trust and zero sell-off (e.g., Palmer +6/-0, Rogers +33/-1, Thiago +96/-0,
   Gabriel +17/-1, Wirtz +5/-2) — protected from sideways sales when entering green fixtures.

Usage (weekly post-deadline cron on Hetzner, ~15s, <25MB RAM):
  python -m app.pipeline.elite_consensus --sample 1000 --prev-sample 500
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
import psycopg

from ..db import get_db_conn

logger = logging.getLogger(__name__)

FPL_API_BASE = "https://fantasy.premierleague.com/api"
FPL_OVERALL_LEAGUE_ID = 314
TOP1K_SETTING_KEY = "top1k_snapshot_v1"
ELITE_CONSENSUS_SETTING_KEY = "elite_consensus_snapshot_v1"

_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; DoctorFPL-Optimizer/1.0)",
    "Accept": "application/json",
}


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


@dataclass(frozen=True)
class PlayerConsensusSignal:
    """Explicit 3-list Elite Intelligence signal for one player."""

    player_id: int
    top1k_own: float  # 0.0..1.0
    top1k_eo: float  # 0.0..2.5 (includes captaincy; separates starters from benched!)
    top1k_net_trend: float  # -1.0..+1.0 (latest GW buys - sells fraction across Top 500)
    top1k_bought: int
    top1k_sold: int
    star_own: float  # 0.0..1.0 (148 Exclusive Stars)
    star_net_trend: float  # -1.0..+1.0
    star_net_buys: int
    live_net_transfers: int  # upcoming GW transfers_in_event - transfers_out_event
    elite_own: float  # blended Top 1K + Exclusive Stars ownership
    elite_active_own: float  # blended Top 1K active starting EO + Stars
    elite_trend: float  # blended net buy/sell trend (-1..+1)
    # ── THE 3 EXPLICIT LAYER-2 OUTPUTS ──
    buy_priority: float  # 0.0..2.2 (priority bonus for INCOMING purchases)
    sell_priority: float  # 0.0..1.8 (priority bonus for SELLING owned players)
    is_protected_core: bool  # True -> Do-Not-Sell Shield when fit & green schedule!
    is_elite_buy_eligible: bool  # True -> Active Top 1K / Expert starter trust (anti-obscure + anti-bench/dump gate!)
    benched_by_top1k: bool  # True -> Owned by Top 1K mostly as bench fodder (EO / own < 0.50)
    returning_starter_signal: bool  # True -> Returning fit starter (e.g. Joao Pedro)
    elite_dumping: bool  # True -> Active elite exit


async def _fetch_json_with_retry(
    client: httpx.AsyncClient,
    url: str,
    sem: asyncio.Semaphore,
    retries: int = 3,
) -> dict[str, Any] | None:
    async with sem:
        for attempt in range(retries):
            try:
                resp = await client.get(url, timeout=10.0)
                if resp.status_code == 200:
                    return resp.json()
                if resp.status_code in (429, 500, 502, 503, 504):
                    await asyncio.sleep(0.45 * (attempt + 1))
                    continue
                return None
            except Exception:
                await asyncio.sleep(0.35 * (attempt + 1))
        return None


async def fetch_top_managers_snapshot_async(
    *,
    target_gw: int,
    sample_size: int = 1000,
    prev_gw_sample: int = 500,
    concurrency: int = 16,
) -> dict[str, Any]:
    """Fetches Top `sample_size` Overall FPL managers' picks for `target_gw` (+ Top `prev_gw_sample` GW-1 diff)."""
    t0 = time.perf_counter()
    pages_needed = max(1, math.ceil(sample_size / 50))
    sem = asyncio.Semaphore(concurrency)

    limits = httpx.Limits(max_connections=concurrency + 4, max_keepalive_connections=concurrency)
    async with httpx.AsyncClient(headers=_HEADERS, limits=limits, follow_redirects=True) as client:
        page_urls = [
            f"{FPL_API_BASE}/leagues-classic/{FPL_OVERALL_LEAGUE_ID}/standings/?page_standings={p}"
            for p in range(1, pages_needed + 1)
        ]
        page_results = await asyncio.gather(
            *(_fetch_json_with_retry(client, u, sem) for u in page_urls)
        )

        entry_ids: list[int] = []
        seen: set[int] = set()
        for page in page_results:
            if not isinstance(page, dict):
                continue
            rows = (page.get("standings") or {}).get("results") or []
            for row in rows:
                eid = row.get("entry")
                if isinstance(eid, int) and eid not in seen:
                    seen.add(eid)
                    entry_ids.append(eid)
                    if len(entry_ids) >= sample_size:
                        break
            if len(entry_ids) >= sample_size:
                break

        if len(entry_ids) < 50:
            raise RuntimeError(
                f"Failed to fetch Top {sample_size} standings from FPL API (got {len(entry_ids)} entries)."
            )

        cur_urls = [f"{FPL_API_BASE}/entry/{eid}/event/{target_gw}/picks/" for eid in entry_ids]
        cur_picks_list = await asyncio.gather(
            *(_fetch_json_with_retry(client, u, sem) for u in cur_urls)
        )

        prev_gw = target_gw - 1
        prev_picks_by_eid: dict[int, tuple[set[int], str | None]] = {}
        if prev_gw >= 1 and prev_gw_sample > 0:
            sub_ids = entry_ids[: min(prev_gw_sample, len(entry_ids))]
            prev_urls = [f"{FPL_API_BASE}/entry/{eid}/event/{prev_gw}/picks/" for eid in sub_ids]
            prev_list = await asyncio.gather(
                *(_fetch_json_with_retry(client, u, sem) for u in prev_urls)
            )
            for eid, payload in zip(sub_ids, prev_list):
                if isinstance(payload, dict) and isinstance(payload.get("picks"), list):
                    prev_picks_by_eid[eid] = (
                        {int(pk["element"]) for pk in payload["picks"] if "element" in pk},
                        payload.get("active_chip"),
                    )

    own_counts: dict[int, int] = {}
    eo_units: dict[int, float] = {}
    cap_counts: dict[int, int] = {}
    bought_counts: dict[int, int] = {}
    sold_counts: dict[int, int] = {}
    valid_managers = 0
    valid_diff_managers = 0

    for eid, payload in zip(entry_ids, cur_picks_list):
        if not isinstance(payload, dict) or not isinstance(payload.get("picks"), list):
            continue
        picks = payload["picks"]
        if len(picks) < 11:
            continue
        cur_chip = payload.get("active_chip")
        valid_managers += 1
        cur_set: set[int] = set()
        for pk in picks:
            pid = pk.get("element")
            if not isinstance(pid, int):
                continue
            cur_set.add(pid)
            own_counts[pid] = own_counts.get(pid, 0) + 1
            mult = int(pk.get("multiplier") or 0)
            if mult > 0:
                eo_units[pid] = eo_units.get(pid, 0.0) + float(mult)
            if pk.get("is_captain"):
                cap_counts[pid] = cap_counts.get(pid, 0) + 1

        # Exclude Free Hit squads from GW-over-GW buy/sell diff so temporary 1-GW FH teams
        # (especially in Blank GWs) never inject 10+ fake buys/sells!
        prev_entry = prev_picks_by_eid.get(eid)
        if prev_entry and cur_chip != "freehit":
            prev_set, prev_chip = prev_entry
            if prev_set and prev_chip != "freehit":
                valid_diff_managers += 1
                for pid in cur_set - prev_set:
                    bought_counts[pid] = bought_counts.get(pid, 0) + 1
                for pid in prev_set - cur_set:
                    sold_counts[pid] = sold_counts.get(pid, 0) + 1

    if valid_managers < 50:
        raise RuntimeError(f"Too few valid Top manager squads fetched ({valid_managers}).")

    players_map: dict[str, dict[str, Any]] = {}
    all_pids = set(own_counts.keys()) | set(bought_counts.keys()) | set(sold_counts.keys())
    for pid in all_pids:
        own = round(own_counts.get(pid, 0) / valid_managers, 4)
        eo = round(eo_units.get(pid, 0.0) / valid_managers, 4)
        cap = round(cap_counts.get(pid, 0) / valid_managers, 4)
        b = bought_counts.get(pid, 0)
        s = sold_counts.get(pid, 0)
        net_trend = round((b - s) / valid_diff_managers, 4) if valid_diff_managers >= 20 else 0.0
        players_map[str(pid)] = {
            "own": own,
            "eo": eo,
            "cap": cap,
            "bought": b,
            "sold": s,
            "netTrend": net_trend,
        }

    elapsed_sec = round(time.perf_counter() - t0, 1)
    return {
        "version": 1,
        "gameweekId": target_gw,
        "sampleRequested": sample_size,
        "managersCount": valid_managers,
        "diffManagersCount": valid_diff_managers,
        "elapsedSec": elapsed_sec,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "players": players_map,
    }


def save_top1k_snapshot(conn: psycopg.Connection, snapshot: dict[str, Any]) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO site_settings (key, value, "updatedAt")
            VALUES (%s, %s::jsonb, NOW())
            ON CONFLICT (key) DO UPDATE
            SET value = EXCLUDED.value, "updatedAt" = NOW()
            """,
            (TOP1K_SETTING_KEY, json.dumps(snapshot)),
        )
    conn.commit()


def build_elite_consensus(
    conn: psycopg.Connection,
    players: list[dict[str, Any]],
    latest_finished_gw: int,
    *,
    persist: bool = False,
) -> dict[int, PlayerConsensusSignal]:
    """Combines stored Top 1K (500 diff) + 148 Exclusive Stars + Live GW velocity into 3 explicit lists."""
    with conn.cursor() as cur:
        cur.execute("SELECT value FROM site_settings WHERE key = %s", (TOP1K_SETTING_KEY,))
        top1k_row = cur.fetchone()

        # Use the latest GW that has at least 50 synced active stars (prevents partial mid-sync distortion!)
        cur.execute(
            """
            SELECT g."gameweekId" AS gw_id, COUNT(*) AS cnt
            FROM exclusive_star_gws g
            JOIN exclusive_stars es ON es.id = g."starId"
            WHERE es.active = true
            GROUP BY g."gameweekId"
            HAVING COUNT(*) >= 50
            ORDER BY g."gameweekId" DESC
            LIMIT 1
            """
        )
        max_star_row = cur.fetchone()
        if max_star_row and max_star_row.get("gw_id"):
            star_gw = int(max_star_row["gw_id"])
        else:
            cur.execute('SELECT MAX("gameweekId") as max_gw FROM exclusive_star_gws')
            fb_row = cur.fetchone()
            star_gw = (
                int(fb_row["max_gw"])
                if fb_row and fb_row.get("max_gw")
                else latest_finished_gw
            )

        star_rows: list[dict[str, Any]] = []
        if star_gw >= 1:
            cur.execute(
                """
                SELECT g."starId", g."gameweekId", g.picks, g."activeChip"
                FROM exclusive_star_gws g
                JOIN exclusive_stars es ON es.id = g."starId"
                WHERE es.active = true AND g."gameweekId" IN (%s, %s)
                """,
                (star_gw, max(1, star_gw - 1)),
            )
            star_rows = list(cur.fetchall())

    # 1. Parse Top 1K snapshot (only when within 2 GWs of latest GW)
    top1k_players: dict[int, dict[str, Any]] = {}
    has_top1k = False
    has_top1k_trend = False
    top1k_managers_cnt = 0
    top1k_diff_cnt = 0
    if top1k_row and isinstance(top1k_row.get("value"), dict):
        blob = top1k_row["value"]
        snap_gw = int(blob.get("gameweekId") or 0)
        top1k_managers_cnt = int(blob.get("managersCount") or 0)
        top1k_diff_cnt = int(blob.get("diffManagersCount") or 0)
        if abs(snap_gw - max(star_gw, latest_finished_gw)) <= 2 and top1k_managers_cnt >= 50:
            has_top1k = True
            has_top1k_trend = top1k_diff_cnt >= 20
            for k, v in (blob.get("players") or {}).items():
                try:
                    top1k_players[int(k)] = v
                except (TypeError, ValueError):
                    continue

    # 2. Aggregate Exclusive Stars (148+ active FPL experts & creators; exclude Free Hit from diffs)
    by_star: dict[str, dict[int, tuple[set[int], str | None]]] = {}
    for r in star_rows:
        sid = str(r["starId"])
        gwid = int(r["gameweekId"])
        picks = r.get("picks") or []
        chip = str(r["activeChip"]) if r.get("activeChip") else None
        by_star.setdefault(sid, {})[gwid] = (
            {
                int(pk["e"])
                for pk in picks
                if isinstance(pk, dict) and isinstance(pk.get("e"), int)
            },
            chip,
        )

    star_own_cnt: dict[int, int] = {}
    star_bought: dict[int, int] = {}
    star_sold: dict[int, int] = {}
    n_stars_cur = 0
    n_stars_both = 0
    prev_star_gw = star_gw - 1

    for gws in by_star.values():
        if star_gw in gws:
            cur_pids, cur_chip = gws[star_gw]
            n_stars_cur += 1
            for pid in cur_pids:
                star_own_cnt[pid] = star_own_cnt.get(pid, 0) + 1
            if prev_star_gw >= 1 and prev_star_gw in gws and cur_chip != "FH":
                prev_pids, prev_chip = gws[prev_star_gw]
                if prev_chip != "FH":
                    n_stars_both += 1
                    for pid in cur_pids - prev_pids:
                        star_bought[pid] = star_bought.get(pid, 0) + 1
                    for pid in prev_pids - cur_pids:
                        star_sold[pid] = star_sold.get(pid, 0) + 1

    # 3. Compute the 3 explicit Layer-2 outputs per player
    result: dict[int, PlayerConsensusSignal] = {}
    compact_store: dict[str, dict[str, Any]] = {}

    for p in players:
        pid = int(p["id"])
        status = str(p.get("status") or "a").lower()
        chance = p.get("chanceOfPlaying")
        now_cost = int(p.get("nowCost") or 45)
        pos_id = int(p.get("positionId") or 3)
        sel_pct = float(p.get("selectedByPercent") or 0.0)
        raw = p.get("raw") if isinstance(p.get("raw"), dict) else {}
        tin = int((raw or {}).get("transfers_in_event") or 0)
        tout = int((raw or {}).get("transfers_out_event") or 0)
        live_net = tin - tout

        t1k = top1k_players.get(pid, {})
        t1k_own = float(t1k.get("own") or 0.0)
        t1k_eo = float(t1k.get("eo") or 0.0)
        t1k_trend = float(t1k.get("netTrend") or 0.0)
        t1k_b = int(t1k.get("bought") or 0)
        t1k_s = int(t1k.get("sold") or 0)

        s_own = (star_own_cnt.get(pid, 0) / n_stars_cur) if n_stars_cur > 0 else 0.0
        s_net_raw = star_bought.get(pid, 0) - star_sold.get(pid, 0)
        s_trend = (s_net_raw / n_stars_both) if n_stars_both >= 10 else 0.0

        t1k_active_trust = min(1.0, t1k_eo) if has_top1k else 0.0
        if has_top1k and n_stars_cur > 0:
            elite_own = 0.65 * t1k_own + 0.35 * s_own
            elite_active_own = 0.65 * t1k_active_trust + 0.35 * s_own
        elif has_top1k:
            elite_own = t1k_own
            elite_active_own = t1k_active_trust
        else:
            elite_own = s_own
            elite_active_own = s_own

        if has_top1k_trend and n_stars_both >= 10:
            elite_trend = 0.60 * t1k_trend + 0.40 * s_trend
        elif has_top1k_trend:
            elite_trend = t1k_trend
        else:
            elite_trend = s_trend

        is_fit = status == "a" and (chance is None or chance >= 75)
        is_established_price = (
            (pos_id == 2 and now_cost >= 48)
            or (pos_id >= 3 and now_cost >= 60)
            or (pos_id == 1 and now_cost >= 45)
        )

        # Outfielders benched by Top 1K (e.g. Muharemovic 79% owned / 19% EO, Silva 66% / 25% EO).
        # Never mark backup GKs as sell-priority benched_by_top1k (handled separately on incoming GK gate).
        benched_by_top1k = (
            pos_id != 1
            and has_top1k
            and t1k_own >= 0.20
            and (t1k_eo / max(0.01, t1k_own)) < 0.50
        )

        # ── GW+1 LIVE NET TRANSFERS & BREAKOUT TREND RADAR ──
        # Net transfers are a SOFT momentum/dump signal — NEVER a hard cliff banning quality starters
        # (like Wirtz, Palmer, Gross, Szoboszlai) just because `live_net < 0`!
        buy_sell_ratio = (tin / max(1, tout)) if tin > 0 else 0.0
        # Gate live breakouts on ACTIVE Top-1K starting EO (`t1k_eo >= 0.03`), NOT bench
        # ownership (`t1k_own` / `s_own`), so £4.2m bench fodder like Hume (0.8% EO) cannot
        # hijack `is_elite_buy_eligible` when casuals buy them for bench funding!
        has_elite_foothold = (t1k_eo >= 0.03) or (not has_top1k and s_own >= 0.05)
        is_strong_live_comeback = (
            is_fit and live_net >= 35_000 and buy_sell_ratio >= 2.5 and is_established_price
        )
        is_live_breakout = is_fit and (
            (has_elite_foothold and live_net >= 10_000 and buy_sell_ratio >= 2.0)
            or is_strong_live_comeback
        )

        # ── OUTPUT D (computed early): PROTECTED CORE (The Haaland / Palmer / Wirtz Shield!) ──
        # 1) Mega-Template Shield: >=70% Top-1K fit starters (Haaland, Wirtz, De Cuyper, Gross)
        #    keep protection even during brief casual panic waves after a single rest cameo!
        # 2) Active Elite Core: requires >=10% elite ownership so obscure 1%-3% players never lock.
        mega_template_core = (
            t1k_own >= 0.70
            and t1k_trend >= -0.05
            and not benched_by_top1k
            and live_net >= -35_000
        )
        actively_bought_by_elites = elite_own >= 0.10 and not benched_by_top1k and (
            (elite_trend >= 0.018 and t1k_s <= max(3, t1k_b // 3))
            or (t1k_b >= max(10, int(0.02 * top1k_diff_cnt)) and t1k_s <= max(2, t1k_b // 5))
            or (s_net_raw >= 6 and elite_trend >= 0.008)
        )
        trusted_elite_core = (
            elite_active_own >= 0.32
            and elite_trend >= -0.015
            and live_net >= -25_000
            and not benched_by_top1k
        )
        is_protected_core = is_fit and (
            mega_template_core or actively_bought_by_elites or trusted_elite_core
        )

        # ── OUTPUT C: ELITE SELL PRIORITY (0.0 .. 1.8) — tells MILP who to upgrade FIRST ──
        is_mega_template_held = (
            t1k_own >= 0.70
            and t1k_trend >= -0.02
            and not benched_by_top1k
            and live_net >= -35_000
        )
        sell_priority = 0.0
        if not is_strong_live_comeback and not is_mega_template_held:
            if elite_trend < -0.010:
                sell_priority += _clamp(abs(elite_trend) / 0.075, 0.0, 1.25)
            # Only penalize benched_by_top1k if the market isn't actively buying them for GW+1!
            if benched_by_top1k and elite_trend <= 0.0 and live_net < 3_000:
                sell_priority += 0.45
            if live_net <= -15_000 and elite_trend <= 0.0 and not is_protected_core:
                live_sell = math.log1p((abs(live_net) - 10_000) / 15_000.0) / math.log1p(5.0)
                sell_priority += _clamp(live_sell * 0.55, 0.0, 0.55)
            if s_net_raw <= -4 and elite_trend < 0.0:
                sell_priority += 0.30
        sell_priority = round(_clamp(sell_priority, 0.0, 1.80), 3)

        is_severe_live_dump = (
            live_net <= -35_000 and buy_sell_ratio < 0.45 and not is_protected_core
        )
        elite_dumping = (
            sell_priority >= 0.55
            or is_severe_live_dump
            or (live_net <= -20_000 and elite_trend < -0.005 and not is_protected_core)
        )

        # ── OUTPUT A: ELITE BUY ELIGIBILITY (Active Top-1K EO Gate + Anti-Bench / Anti-Dump) ──
        # 1) NO hard `live_net >= 0` cliff! High-EO / Protected Core template stars (Palmer, Wirtz,
        #    Gross, Szoboszlai) remain eligible even on modest negative net transfers.
        # 2) Gate on ACTIVE starting EO (`t1k_eo`), NOT raw bench ownership (`t1k_own` / `star_own`)
        #    so bench-only players (Bogle 0.6% EO, Egan 0.0% EO) do not masquerade as elite starters.
        # 3) Explicitly EXCLUDE `benched_by_top1k` (Muharemovic, Silva), `elite_dumping` (Isak,
        #    Tavernier, Evanilson), and players actively sold by Top 1K (`sell_priority >= 0.25` or
        #    heavy one-way Top-1K exit like Hill +1/-11 or Trafford +0/-12).
        is_one_way_top1k_exit = (
            t1k_s >= 8 and t1k_s >= 3 * max(1, t1k_b) and not is_strong_live_comeback and not is_protected_core
        )
        has_active_elite_starting_trust = (
            (t1k_eo >= 0.05)
            or is_protected_core
            or (elite_trend >= 0.015 and (t1k_eo >= 0.02 or (not has_top1k and s_own >= 0.05)))
            or (s_net_raw >= 4 and (t1k_eo >= 0.02 or not has_top1k))
            or (t1k_b >= max(6, int(0.015 * top1k_diff_cnt)) and t1k_b > t1k_s)
            or is_live_breakout
        )
        is_excluded_sell_or_bench = (
            benched_by_top1k
            or elite_dumping
            or sell_priority >= 0.25
            or is_one_way_top1k_exit
        )
        has_zero_season_mins = "minutes" in p and int(p.get("minutes") or 0) == 0 and t1k_eo < 0.02
        is_elite_buy_eligible = (
            is_fit
            and not has_zero_season_mins
            and has_active_elite_starting_trust
            and not is_excluded_sell_or_bench
        )

        # ── OUTPUT B: ELITE BUY PRIORITY (0.0 .. 2.2) — Soft Tie-Breaker (Top 1K + Stars + Live Net) ──
        buy_priority = 0.0
        if is_fit and is_elite_buy_eligible and not benched_by_top1k:
            is_mega_template = t1k_own >= 0.70 and t1k_trend >= -0.02
            # 1) Strongest signal: Top 1K + Exclusive Stars net buying in latest GW (+0.0 .. +1.45)
            if elite_trend > 0.005:
                buy_priority += _clamp(elite_trend / 0.09, 0.0, 1.45)
            # 2) Active Top-1K starting trust (including mega-templates like Haaland, Wirtz, Gross!)
            if (elite_trend >= -0.005 or is_mega_template or is_protected_core) and elite_active_own >= 0.15:
                buy_priority += _clamp((elite_active_own - 0.12) * 0.85, 0.0, 0.65)
            # 3) Soft GW+1 Live Net Transfer Momentum tie-breaker (+0.0 .. +0.75 when positive; gentle cool-down if negative)
            if live_net >= 5_000 and (elite_trend >= -0.005 or is_strong_live_comeback or is_mega_template):
                live_boost = math.log1p((live_net - 4_000) / 10_000.0) / math.log1p(7.0)
                ratio_mult = 1.15 if buy_sell_ratio >= 3.0 else (1.0 if buy_sell_ratio >= 1.8 else 0.70)
                buy_priority += _clamp(live_boost * 0.72 * ratio_mult, 0.0, 0.75)
            elif live_net <= -15_000 and not is_protected_core:
                buy_priority *= 0.65
            # Cool down if elites are net selling AND there is NO strong comeback / protected-core status
            if elite_trend < -0.005 and not is_strong_live_comeback and not is_mega_template and not is_protected_core:
                buy_priority = 0.0
        buy_priority = round(_clamp(buy_priority, 0.0, 2.20), 3)

        # Returning fit starter detector for Layer-1 xMins (strict: requires verified active surge)
        returning_starter_signal = is_fit and not benched_by_top1k and (
            (elite_trend >= 0.04)
            or (s_net_raw >= 6 and s_own >= 0.10)
            or (t1k_active_trust >= 0.15 and t1k_trend >= 0.0)
            or (live_net >= 25_000 and buy_sell_ratio >= 2.5 and is_established_price and sel_pct >= 8.0)
        )

        sig = PlayerConsensusSignal(
            player_id=pid,
            top1k_own=round(t1k_own, 4),
            top1k_eo=round(t1k_eo, 4),
            top1k_net_trend=round(t1k_trend, 4),
            top1k_bought=t1k_b,
            top1k_sold=t1k_s,
            star_own=round(s_own, 4),
            star_net_trend=round(s_trend, 4),
            star_net_buys=s_net_raw,
            live_net_transfers=live_net,
            elite_own=round(elite_own, 4),
            elite_active_own=round(elite_active_own, 4),
            elite_trend=round(elite_trend, 4),
            buy_priority=buy_priority,
            sell_priority=sell_priority,
            is_protected_core=is_protected_core,
            is_elite_buy_eligible=is_elite_buy_eligible,
            benched_by_top1k=benched_by_top1k,
            returning_starter_signal=returning_starter_signal,
            elite_dumping=elite_dumping,
        )
        result[pid] = sig

        if (
            is_elite_buy_eligible
            or buy_priority > 0.0
            or sell_priority > 0.0
            or is_protected_core
            or benched_by_top1k
            or elite_dumping
            or elite_own >= 0.02
            or t1k_own >= 0.02
        ):
            compact_store[str(pid)] = {
                "t1k": round(t1k_own, 3),
                "teo": round(t1k_eo, 3),
                "so": round(s_own, 3),
                "eo": round(elite_own, 3),
                "ao": round(elite_active_own, 3),
                "et": round(elite_trend, 3),
                "bp": buy_priority,
                "sp": sell_priority,
                "pc": is_protected_core,
                "el": is_elite_buy_eligible,
                "btk": benched_by_top1k,
                "dm": elite_dumping,
                "ln": live_net,
            }

    if persist:
        blob = {
            "version": 2,
            "starGw": star_gw,
            "starsCount": n_stars_cur,
            "hasTop1k": has_top1k,
            "top1kManagers": top1k_managers_cnt,
            "top1kDiffManagers": top1k_diff_cnt,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "players": compact_store,
        }
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO site_settings (key, value, "updatedAt")
                    VALUES (%s, %s::jsonb, NOW())
                    ON CONFLICT (key) DO UPDATE
                    SET value = EXCLUDED.value, "updatedAt" = NOW()
                    """,
                    (ELITE_CONSENSUS_SETTING_KEY, json.dumps(blob)),
                )
            conn.commit()
        except Exception as exc:
            logger.warning("Failed persisting elite_consensus_snapshot_v1: %s", exc)
            conn.rollback()

    return result


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    parser = argparse.ArgumentParser(description="Fetch Official FPL Top 1,000 Consensus Snapshot")
    parser.add_argument("--sample", type=int, default=1000, help="Number of Top Overall managers (default 1000)")
    parser.add_argument("--prev-sample", type=int, default=500, help="Top N managers to diff vs GW-1 (default 500)")
    parser.add_argument("--gw", type=int, default=0, help="Override target GW (default: current active GW from DB)")
    parser.add_argument("--force", action="store_true", help="Force re-fetch even if target GW snapshot already exists")
    args = parser.parse_args()

    with get_db_conn() as conn:
        target_gw = args.gw
        if target_gw <= 0:
            with conn.cursor() as cur:
                cur.execute('SELECT id FROM gameweeks WHERE "isCurrent" = true LIMIT 1')
                row = cur.fetchone()
                if not row:
                    cur.execute("SELECT MAX(id) as id FROM gameweeks WHERE finished = true")
                    row = cur.fetchone()
                target_gw = int(row["id"])

        if not args.force:
            with conn.cursor() as cur:
                cur.execute("SELECT value FROM site_settings WHERE key = %s", (TOP1K_SETTING_KEY,))
                existing = cur.fetchone()
                if existing and isinstance(existing.get("value"), dict):
                    ex_val = existing["value"]
                    if (
                        int(ex_val.get("gameweekId") or 0) == target_gw
                        and int(ex_val.get("managersCount") or 0) >= 850
                    ):
                        logger.info(
                            "Top 1K snapshot for GW%d already exists (%d managers) — skipping (use --force to refresh).",
                            target_gw,
                            int(ex_val.get("managersCount") or 0),
                        )
                        return

        logger.info(
            "Fetching Top %d Overall managers for GW%d (+ Top %d GW%d diff)...",
            args.sample,
            target_gw,
            args.prev_sample,
            max(1, target_gw - 1),
        )
        snap = asyncio.run(
            fetch_top_managers_snapshot_async(
                target_gw=target_gw,
                sample_size=args.sample,
                prev_gw_sample=args.prev_sample,
            )
        )
        save_top1k_snapshot(conn, snap)
        logger.info(
            "Saved Top 1K snapshot: gw=%d managers=%d diff=%d players=%d elapsed=%.1fs",
            snap["gameweekId"],
            snap["managersCount"],
            snap["diffManagersCount"],
            len(snap["players"]),
            snap["elapsedSec"],
        )


if __name__ == "__main__":
    main()
