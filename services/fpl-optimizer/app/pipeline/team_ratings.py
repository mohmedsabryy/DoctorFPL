"""Team Attack/Defense Ratings & Per-Fixture Dixon-Coles + Odds API Calibration.

Single Source of Truth for fixture-level expected goals (`lambda_for`, `lambda_against`),
clean sheet probabilities (`cs_prob`), win probabilities, and conceded-goal penalties.
Combines:
1. Iterative opponent-adjusted Poisson ratings on finished PL fixtures (65% Opta xG + 35% capped goals)
2. Free multi-season ClubElo anchor (fetched daily from `api.clubelo.com`, $0)
3. Direct sharp Bookmaker Market Odds (`market_odds_snapshot_v1` from The Odds API)
"""

from __future__ import annotations

import json
import logging
import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
import psycopg

from ..team_mapping import TeamMapper

logger = logging.getLogger(__name__)

CLUB_ELO_SETTING_KEY = "club_elo_snapshot_v1"
CLUB_ELO_REFRESH_SEC = 20 * 3600
HOME_ADV_DEFAULT = 1.18
BASE_HOME_GOALS = 1.50
BASE_AWAY_GOALS = 1.24


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def poisson_pmf(lam: float, k: int) -> float:
    if lam <= 0.0:
        return 1.0 if k == 0 else 0.0
    return math.exp(-lam + k * math.log(lam) - math.lgamma(k + 1))


@dataclass(frozen=True)
class TeamRating:
    team_id: int
    short_name: str
    attack: float  # multiplicative (>1 strong attack, <1 weak)
    defense_weakness: float  # multiplicative (<1 fortress defense, >1 leaky)
    baseline_gf: float  # expected goals scored vs avg PL team (neutral venue)
    baseline_ga: float  # expected goals conceded vs avg PL team (neutral venue)
    elo: float | None
    played: int


@dataclass(frozen=True)
class FixtureProjection:
    fixture_id: int
    gameweek_id: int
    team_id: int
    opponent_id: int
    opponent_short: str
    is_home: bool
    kickoff_time: datetime | None
    lambda_for: float
    lambda_against: float
    cs_prob: float
    win_prob: float
    draw_prob: float
    clean_win_prob: float
    nil_nil_prob: float
    expected_ga_penalty: float  # E[floor(GA / 2)] for full 90m
    fdr: float  # general matchup difficulty 1.0..5.0
    att_fdr: float  # attacker-specific difficulty 1.0..5.0 (depends on lambda_for & opp defence!)
    def_fdr: float  # defender-specific difficulty 1.0..5.0 (depends on cs_prob & opp attack!)
    is_green: bool
    is_red: bool
    is_green_att: bool
    is_red_att: bool
    is_green_def: bool
    is_red_def: bool
    has_market_odds: bool


def dixon_coles_outcomes(lam_for: float, lam_against: float) -> tuple[float, float, float, float, float, float]:
    """Exact 0..6 x 0..6 bivariate Dixon-Coles matrix (`rho = -0.075`).

    Returns `(cs_prob, win_prob, draw_prob, clean_win_prob, nil_nil_prob, expected_ga_penalty)`.
    """
    max_g = 6
    px = [poisson_pmf(lam_for, k) for k in range(max_g)]
    px.append(max(0.0, 1.0 - sum(px)))
    py = [poisson_pmf(lam_against, k) for k in range(max_g)]
    py.append(max(0.0, 1.0 - sum(py)))

    rho = -min(0.075, 0.85 / max(1.0, lam_for), 0.85 / max(1.0, lam_against))

    total = 0.0
    cs = 0.0
    win = 0.0
    draw = 0.0
    clean_win = 0.0
    nil_nil = 0.0
    ga_pen = 0.0

    for x in range(max_g + 1):
        p_x = px[x]
        for y in range(max_g + 1):
            tau = 1.0
            if x == 0 and y == 0:
                tau = 1.0 - lam_for * lam_against * rho
            elif x == 1 and y == 0:
                tau = 1.0 + lam_against * rho
            elif x == 0 and y == 1:
                tau = 1.0 + lam_for * rho
            elif x == 1 and y == 1:
                tau = 1.0 - rho

            cell = max(0.0, p_x * py[y] * tau)
            total += cell
            if y == 0:
                cs += cell
                if x == 0:
                    nil_nil += cell
                else:
                    clean_win += cell
            if x > y:
                win += cell
            elif x == y:
                draw += cell
            if y >= 2:
                ga_pen += (y // 2) * cell

    inv = 1.0 / total if total > 0.0 else 1.0
    return (
        clamp(cs * inv, 0.01, 0.82),
        clamp(win * inv, 0.01, 0.96),
        clamp(draw * inv, 0.01, 0.60),
        clamp(clean_win * inv, 0.0, 0.80),
        clamp(nil_nil * inv, 0.0, 0.45),
        max(0.0, ga_pen * inv),
    )


def compute_live_standings_elo(
    mapper: TeamMapper,
    finished_fixtures: list[dict[str, Any]],
    fallback_elo: dict[int, float] | None = None,
) -> tuple[dict[int, float], dict[int, dict[str, float]]]:
    """Derives live current-season 2026/27 team strength directly from PL standings & goals.

    Eliminates stale static `baseline_elo` distortion once the season is underway:
    - Recognizes Brighton's elite 2026/27 title-chasing attack & #1 defense (11 CS, 11 GA)
    - Recognizes Crystal Palace (38 GA), Coventry (37 GA), Ipswich (35 GA), Man Utd (35 GA, 0 CS)
      as genuinely weak defenses rather than hiding them behind 2024/25 reputation.
    """
    team_ids = sorted(mapper.by_fpl_id.keys())
    tbl: dict[int, dict[str, Any]] = {
        tid: {"P": 0, "Pts": 0, "GF": 0, "GA": 0, "CS": 0, "recent": []}
        for tid in team_ids
    }
    ordered_fxs = sorted(
        finished_fixtures,
        key=lambda f: (int(f.get("gameweekId") or 0), int(f.get("id") or 0)),
    )
    for fx in ordered_fxs:
        hs = fx.get("homeScore")
        as_ = fx.get("awayScore")
        if hs is None or as_ is None:
            continue
        hid = int(fx["homeTeamId"])
        aid = int(fx["awayTeamId"])
        if hid not in tbl or aid not in tbl:
            continue
        h_pts = 3 if hs > as_ else (1 if hs == as_ else 0)
        a_pts = 3 if as_ > hs else (1 if hs == as_ else 0)
        tbl[hid]["P"] += 1
        tbl[aid]["P"] += 1
        tbl[hid]["Pts"] += h_pts
        tbl[aid]["Pts"] += a_pts
        tbl[hid]["GF"] += int(hs)
        tbl[hid]["GA"] += int(as_)
        tbl[aid]["GF"] += int(as_)
        tbl[aid]["GA"] += int(hs)
        if int(as_) == 0:
            tbl[hid]["CS"] += 1
        if int(hs) == 0:
            tbl[aid]["CS"] += 1
        tbl[hid]["recent"].append((h_pts, int(hs) - int(as_)))
        tbl[aid]["recent"].append((a_pts, int(as_) - int(hs)))

    avg_played = sum(v["P"] for v in tbl.values()) / max(1, len(team_ids))
    # By GW12+, live current-season standings carry 88% weight over static preseason Elo!
    live_w = clamp(avg_played / 12.0, 0.0, 0.88)

    live_elo_map: dict[int, float] = {}
    standings_stats: dict[int, dict[str, float]] = {}
    for tid in team_ids:
        st = tbl[tid]
        p = max(1, st["P"])
        ppg = st["Pts"] / p
        gf_pg = st["GF"] / p
        ga_pg = st["GA"] / p
        gd_pg = (st["GF"] - st["GA"]) / p
        cs_rate = st["CS"] / p
        rec6 = st["recent"][-6:]
        rec6_gd = sum(gd for _, gd in rec6) / max(1, len(rec6))
        rec6_ppg = sum(pt for pt, _ in rec6) / max(1, len(rec6))

        season_elo = clamp(
            1750.0
            + (ppg - 1.38) * 145.0
            + gd_pg * 105.0
            + (rec6_gd - gd_pg) * 24.0
            + (rec6_ppg - ppg) * 20.0,
            1510.0,
            2030.0,
        )
        base = (
            fallback_elo.get(tid, mapper.by_fpl_id[tid].baseline_elo)
            if fallback_elo
            else mapper.by_fpl_id[tid].baseline_elo
        )
        blended = round(live_w * season_elo + (1.0 - live_w) * base, 1) if st["P"] >= 3 else base
        live_elo_map[tid] = blended
        standings_stats[tid] = {
            "played": float(st["P"]),
            "ppg": round(ppg, 3),
            "gf_pg": round(gf_pg, 3),
            "ga_pg": round(ga_pg, 3),
            "gd_pg": round(gd_pg, 3),
            "cs_rate": round(cs_rate, 3),
            "live_elo": blended,
        }
    return live_elo_map, standings_stats


def load_or_fetch_club_elo(
    conn: psycopg.Connection,
    mapper: TeamMapper,
    *,
    allow_network: bool = True,
    finished_fixtures: list[dict[str, Any]] | None = None,
    persist_live: bool = False,
) -> dict[int, float]:
    """Loads ClubElo / Live Current-Season Team Strength (`team_id -> elo`).

    When live finished fixtures are provided, ALWAYS anchors on current-season 2026/27 PL
    standings so missing `club_elo_snapshot_v1` NEVER falls back to stale 2024/25 static priors!
    """
    now = datetime.now(timezone.utc)
    existing_map: dict[int, float] = {}

    with conn.cursor() as cur:
        cur.execute("SELECT value FROM site_settings WHERE key = %s", (CLUB_ELO_SETTING_KEY,))
        row = cur.fetchone()

    if row and isinstance(row.get("value"), dict):
        val = row["value"]
        raw_elo = val.get("eloByTeamId") or {}
        for k, entry in raw_elo.items():
            try:
                tid = int(k)
                elo_num = float(entry["elo"] if isinstance(entry, dict) else entry)
                if 1200.0 <= elo_num <= 2300.0:
                    existing_map[tid] = elo_num
            except Exception:
                continue
        upd_str = val.get("updatedAt")
        src_tag = val.get("source")
        if isinstance(upd_str, str) and existing_map and src_tag == "live_standings_v2":
            try:
                upd_dt = datetime.fromisoformat(upd_str.replace("Z", "+00:00"))
                if (now - upd_dt).total_seconds() < CLUB_ELO_REFRESH_SEC:
                    return existing_map
            except Exception:
                pass

    # If live finished fixtures are available, compute true current-season PL standings strength!
    if finished_fixtures:
        live_elo, standings_stats = compute_live_standings_elo(
            mapper, finished_fixtures, fallback_elo=existing_map or None
        )
        if persist_live:
            blob = {
                "version": 2,
                "source": "live_standings_v2",
                "asOfDate": now.strftime("%Y-%m-%d"),
                "updatedAt": now.isoformat(),
                "eloByTeamId": {
                    str(tid): {
                        "elo": elo,
                        "club": mapper.by_fpl_id[tid].name,
                        **standings_stats.get(tid, {}),
                    }
                    for tid, elo in live_elo.items()
                    if tid in mapper.by_fpl_id
                },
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
                        (CLUB_ELO_SETTING_KEY, json.dumps(blob)),
                    )
                conn.commit()
            except Exception as exc:
                logger.warning("Failed persisting live team strength snapshot: %s", exc)
                conn.rollback()
        return live_elo

    if not allow_network:
        merged = dict(existing_map)
        for tid, entry in mapper.by_fpl_id.items():
            if tid not in merged:
                merged[tid] = entry.baseline_elo
        return merged

    # Fetch live ClubElo CSV (`http://api.clubelo.com/YYYY-MM-DD`) — completely free, $0
    date_str = now.strftime("%Y-%m-%d")
    fetched: dict[int, float] = {}
    try:
        resp = httpx.get(f"http://api.clubelo.com/{date_str}", timeout=3.5, follow_redirects=True)
        if resp.status_code == 200 and "Club,Country" in resp.text:
            for line in resp.text.splitlines()[1:]:
                parts = line.split(",")
                if len(parts) < 5:
                    continue
                club_name, country, _, elo_str = parts[1], parts[2], parts[3], parts[4]
                if country.strip().upper() != "ENG":
                    continue
                tid = mapper.resolve_by_name(club_name)
                if tid is not None:
                    try:
                        fetched[tid] = round(float(elo_str), 1)
                    except ValueError:
                        continue
    except Exception as exc:
        logger.warning("ClubElo fetch skipped (%s); using stored ratings.", exc)

    if len(fetched) >= 12:
        blob = {
            "version": 1,
            "asOfDate": date_str,
            "updatedAt": now.isoformat(),
            "eloByTeamId": {
                str(tid): {"elo": elo, "club": mapper.by_fpl_id[tid].name}
                for tid, elo in fetched.items()
                if tid in mapper.by_fpl_id
            },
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
                    (CLUB_ELO_SETTING_KEY, json.dumps(blob)),
                )
            conn.commit()
        except Exception as exc:
            logger.warning("Failed saving ClubElo snapshot: %s", exc)
            conn.rollback()
        return fetched

    # Always fill missing clubs with verified `baseline_elo` from `team_mapping.json`
    # so Big-6 vs promoted-club hierarchy is NEVER lost if api.clubelo.com times out!
    merged = dict(existing_map)
    for tid, entry in mapper.by_fpl_id.items():
        if tid not in merged:
            merged[tid] = entry.baseline_elo
    return merged


def compute_team_ratings(
    mapper: TeamMapper,
    finished_fixtures: list[dict[str, Any]],
    fixture_team_xg: dict[tuple[int, int], float],
    market_odds_by_fx: dict[int, dict[str, Any]],
    upcoming_fixtures: list[dict[str, Any]],
    club_elo_by_team: dict[int, float],
) -> tuple[dict[int, TeamRating], float, float]:
    """Iterative opponent-adjusted Poisson attack & defense solver anchored on ClubElo & Odds."""
    team_ids = sorted(mapper.by_fpl_id.keys())
    if not team_ids:
        return {}, BASE_HOME_GOALS, BASE_AWAY_GOALS

    # Calibrate player-summed Opta xG onto actual league goal scale
    synced_goals = 0.0
    synced_xg = 0.0
    max_gw = 1
    for fx in finished_fixtures:
        gw = fx.get("gameweekId") or 1
        if gw > max_gw:
            max_gw = gw
        fid = int(fx["id"])
        hid = int(fx["homeTeamId"])
        aid = int(fx["awayTeamId"])
        h_xg = fixture_team_xg.get((fid, hid))
        a_xg = fixture_team_xg.get((fid, aid))
        if h_xg is not None and a_xg is not None and (h_xg + a_xg) > 0.15:
            synced_goals += max(0, fx.get("homeScore") or 0) + max(0, fx.get("awayScore") or 0)
            synced_xg += h_xg + a_xg

    xg_scale = clamp(synced_goals / synced_xg, 0.82, 1.15) if synced_xg > 10.0 else 1.0

    # Prepare time-decayed weighted matches (gentle decay so full-season 16-17 match xGA/xGF
    # dominates over noisy 4-match defensive streaks like LEE's recent GA luck!)
    decay = clamp(0.032 + max(0, max_gw - 6) * 0.0018, 0.032, 0.052)
    samples: list[tuple[int, int, float, float, float]] = []
    played_by_team: dict[int, int] = {tid: 0 for tid in team_ids}
    xgf_sum_by_team: dict[int, float] = {tid: 0.0 for tid in team_ids}
    xga_sum_by_team: dict[int, float] = {tid: 0.0 for tid in team_ids}
    xg_cnt_by_team: dict[int, int] = {tid: 0 for tid in team_ids}
    w_sum = 0.0
    w_home_g = 0.0
    w_away_g = 0.0

    for fx in finished_fixtures:
        hs = fx.get("homeScore")
        as_ = fx.get("awayScore")
        if hs is None or as_ is None:
            continue
        hid = int(fx["homeTeamId"])
        aid = int(fx["awayTeamId"])
        if hid not in mapper.by_fpl_id or aid not in mapper.by_fpl_id:
            continue
        played_by_team[hid] += 1
        played_by_team[aid] += 1

        gw = fx.get("gameweekId") or max_gw
        w = math.exp(-decay * max(0, max_gw - gw))

        cap_h = min(4.0, float(hs))
        cap_a = min(4.0, float(as_))
        h_xg = fixture_team_xg.get((int(fx["id"]), hid))
        a_xg = fixture_team_xg.get((int(fx["id"]), aid))

        if h_xg is not None and a_xg is not None and (h_xg + a_xg) > 0.15:
            # 68% Opta xG + 32% capped actual goals captures genuine underlying attack/defense
            # quality without over-extrapolating lucky GA overperformance (e.g. LEE/BHA) or
            # finishing cold streaks (e.g. LIV)!
            sc_h_xg = clamp(h_xg * xg_scale, 0.1, 4.4)
            sc_a_xg = clamp(a_xg * xg_scale, 0.1, 4.4)
            eff_h = 0.68 * sc_h_xg + 0.32 * cap_h
            eff_a = 0.68 * sc_a_xg + 0.32 * cap_a
            xgf_sum_by_team[hid] += sc_h_xg
            xga_sum_by_team[hid] += sc_a_xg
            xg_cnt_by_team[hid] += 1
            xgf_sum_by_team[aid] += sc_a_xg
            xga_sum_by_team[aid] += sc_h_xg
            xg_cnt_by_team[aid] += 1
        else:
            eff_h = cap_h
            eff_a = cap_a

        samples.append((hid, aid, eff_h, eff_a, w))
        w_sum += w
        w_home_g += w * eff_h
        w_away_g += w * eff_a

    lg_home = clamp(w_home_g / w_sum, 1.25, 1.78) if w_sum > 8.0 else BASE_HOME_GOALS
    lg_away = clamp(w_away_g / w_sum, 1.00, 1.52) if w_sum > 8.0 else BASE_AWAY_GOALS
    lg_neutral = 0.5 * (lg_home + lg_away)

    # Anchor priors directly on live current-season standings + Elo (NEVER outdated preseason Elo!)
    live_elo_computed, standings_stats = compute_live_standings_elo(
        mapper, finished_fixtures, fallback_elo=club_elo_by_team
    )
    effective_elo = live_elo_computed if len(samples) >= 30 else club_elo_by_team
    elo_vals = [v for v in effective_elo.values() if v > 1200.0]
    mean_elo = sum(elo_vals) / len(elo_vals) if elo_vals else 1750.0

    elo_att_prior: dict[int, float] = {}
    elo_def_prior: dict[int, float] = {}
    for tid in team_ids:
        elo = effective_elo.get(tid)
        st_info = standings_stats.get(tid)
        if elo is not None and len(elo_vals) >= 10:
            z = clamp((elo - mean_elo) / 125.0, -2.2, 2.2)
            base_att = clamp(math.exp(0.22 * z), 0.65, 1.48)
            base_def = clamp(math.exp(-0.24 * z), 0.60, 1.52)
            if st_info and st_info["played"] >= 8.0:
                gf_ratio = clamp(st_info["gf_pg"] / max(0.8, lg_neutral), 0.58, 1.55)
                ga_ratio = clamp(st_info["ga_pg"] / max(0.8, lg_neutral), 0.52, 1.60)
                if xg_cnt_by_team[tid] >= 6:
                    xgf_ratio = clamp(
                        (xgf_sum_by_team[tid] / xg_cnt_by_team[tid]) / max(0.8, lg_neutral),
                        0.60,
                        1.52,
                    )
                    xga_ratio = clamp(
                        (xga_sum_by_team[tid] / xg_cnt_by_team[tid]) / max(0.8, lg_neutral),
                        0.56,
                        1.55,
                    )
                    perf_att = 0.65 * xgf_ratio + 0.35 * gf_ratio
                    perf_def = 0.65 * xga_ratio + 0.35 * ga_ratio
                else:
                    perf_att = gf_ratio
                    perf_def = ga_ratio
                elo_att_prior[tid] = clamp(0.42 * perf_att + 0.58 * base_att, 0.60, 1.52)
                elo_def_prior[tid] = clamp(0.42 * perf_def + 0.58 * base_def, 0.58, 1.55)
            else:
                elo_att_prior[tid] = base_att
                elo_def_prior[tid] = base_def
        else:
            elo_att_prior[tid] = 1.0
            elo_def_prior[tid] = 1.0

    # Iterative Poisson multiplicative solver (28 iterations converges to < 1e-4)
    att = {tid: elo_att_prior[tid] for tid in team_ids}
    def_w = {tid: elo_def_prior[tid] for tid in team_ids}
    # Empirical Bayes shrinkage anchored on live xG + standings (~3.2 matches mid-season)
    avg_played = sum(played_by_team.values()) / max(1, len(team_ids))
    prior_matches = 5.5 if avg_played < 6.0 else (3.8 if avg_played < 11.0 else 3.2)

    if len(samples) >= 20:
        for _ in range(28):
            num_a = {tid: prior_matches * lg_neutral * elo_att_prior[tid] for tid in team_ids}
            den_a = {tid: prior_matches * lg_neutral for tid in team_ids}
            num_d = {tid: prior_matches * lg_neutral * elo_def_prior[tid] for tid in team_ids}
            den_d = {tid: prior_matches * lg_neutral for tid in team_ids}

            for hid, aid, eff_h, eff_a, w in samples:
                num_a[hid] += w * eff_h
                den_a[hid] += w * lg_home * def_w[aid]
                num_d[aid] += w * eff_h
                den_d[aid] += w * lg_home * att[hid]

                num_a[aid] += w * eff_a
                den_a[aid] += w * lg_away * def_w[hid]
                num_d[hid] += w * eff_a
                den_d[hid] += w * lg_away * att[aid]

            for tid in team_ids:
                att[tid] = clamp(num_a[tid] / max(0.1, den_a[tid]), 0.55, 1.65)
                def_w[tid] = clamp(num_d[tid] / max(0.1, den_d[tid]), 0.50, 1.72)

            # Re-normalize geometric means to 1.0 so attack & defense remain identifiable
            mean_log_a = sum(math.log(att[t]) for t in team_ids) / len(team_ids)
            mean_log_d = sum(math.log(def_w[t]) for t in team_ids) / len(team_ids)
            for tid in team_ids:
                att[tid] = math.exp(math.log(att[tid]) - mean_log_a)
                def_w[tid] = math.exp(math.log(def_w[tid]) - mean_log_d)

    # Gentle market-odds calibration (shrunk so 1 single fixture cannot over-extrapolate GW+2..GW+5)
    if market_odds_by_fx:
        att_res: dict[int, float] = {tid: 0.0 for tid in team_ids}
        def_res: dict[int, float] = {tid: 0.0 for tid in team_ids}
        cnt_a: dict[int, float] = {tid: 0.0 for tid in team_ids}
        cnt_d: dict[int, float] = {tid: 0.0 for tid in team_ids}

        for fx in upcoming_fixtures:
            fid = int(fx["id"])
            mkt = market_odds_by_fx.get(fid)
            if not mkt:
                continue
            hid = int(fx["homeTeamId"])
            aid = int(fx["awayTeamId"])
            if hid not in att or aid not in att:
                continue
            mod_h = lg_home * att[hid] * def_w[aid]
            mod_a = lg_away * att[aid] * def_w[hid]
            mkt_h = float(mkt.get("homeExpectedGoals") or 0.0)
            mkt_a = float(mkt.get("awayExpectedGoals") or 0.0)
            if mkt_h <= 0.2 or mkt_a <= 0.2:
                continue
            w_m = 1.0 if mkt.get("hasPinnacle") else 0.65
            r_h = math.log(clamp(mkt_h / max(0.35, mod_h), 0.65, 1.55))
            r_a = math.log(clamp(mkt_a / max(0.35, mod_a), 0.65, 1.55))

            att_res[hid] += 0.5 * r_h * w_m
            cnt_a[hid] += w_m
            def_res[aid] += 0.5 * r_h * w_m
            cnt_d[aid] += w_m

            att_res[aid] += 0.5 * r_a * w_m
            cnt_a[aid] += w_m
            def_res[hid] += 0.5 * r_a * w_m
            cnt_d[hid] += w_m

        mkt_prior = 2.2
        for tid in team_ids:
            if cnt_a[tid] > 0:
                att[tid] *= clamp(math.exp((att_res[tid] / (cnt_a[tid] + mkt_prior)) * 0.65), 0.91, 1.10)
            if cnt_d[tid] > 0:
                def_w[tid] *= clamp(math.exp((def_res[tid] / (cnt_d[tid] + mkt_prior)) * 0.65), 0.90, 1.11)

    ratings: dict[int, TeamRating] = {}
    for tid in team_ids:
        entry = mapper.by_fpl_id[tid]
        ratings[tid] = TeamRating(
            team_id=tid,
            short_name=entry.short_name,
            attack=round(att[tid], 4),
            defense_weakness=round(def_w[tid], 4),
            baseline_gf=round(clamp(lg_neutral * att[tid], 0.78, 2.45), 3),
            baseline_ga=round(clamp(lg_neutral * def_w[tid], 0.68, 2.45), 3),
            elo=effective_elo.get(tid),
            played=played_by_team[tid],
        )

    return ratings, lg_home, lg_away


def project_upcoming_fixtures(
    upcoming_fixtures: list[dict[str, Any]],
    ratings: dict[int, TeamRating],
    lg_home: float,
    lg_away: float,
    market_odds_by_fx: dict[int, dict[str, Any]],
    mapper: TeamMapper,
) -> dict[tuple[int, int], list[FixtureProjection]]:
    """Projects every individual fixture for both clubs; returns `(team_id, gw_id) -> [FixtureProjection]`."""
    out: dict[tuple[int, int], list[FixtureProjection]] = {}

    for fx in upcoming_fixtures:
        gw = fx.get("gameweekId")
        if gw is None:
            continue
        gw_id = int(gw)
        fid = int(fx["id"])
        hid = int(fx["homeTeamId"])
        aid = int(fx["awayTeamId"])
        if hid not in ratings or aid not in ratings:
            continue

        h_rat = ratings[hid]
        a_rat = ratings[aid]
        mod_h_gf = clamp(lg_home * h_rat.attack * a_rat.defense_weakness, 0.40, 3.35)
        mod_a_gf = clamp(lg_away * a_rat.attack * h_rat.defense_weakness, 0.40, 3.35)

        mkt = market_odds_by_fx.get(fid)
        has_mkt = bool(mkt and mkt.get("homeExpectedGoals") and mkt.get("awayExpectedGoals"))
        mkt_h_cs: float | None = None
        mkt_a_cs: float | None = None
        mkt_h_win: float | None = None
        mkt_a_win: float | None = None

        if has_mkt and mkt is not None:
            # Blend sharp bookmaker odds with live 2026/27 PL model (45% market / 55% live model
            # once >=10 matches played, so bookmaker priors never erase Brighton's 11-CS defense
            # or Crystal Palace/Coventry/Man Utd's 35-38 GA leakiness!)
            played_min = min(h_rat.played, a_rat.played)
            w = (0.45 if played_min >= 10 else 0.65) if mkt.get("hasPinnacle") else (0.40 if played_min >= 10 else 0.58)
            lam_h = clamp(w * float(mkt["homeExpectedGoals"]) + (1.0 - w) * mod_h_gf, 0.38, 3.55)
            lam_a = clamp(w * float(mkt["awayExpectedGoals"]) + (1.0 - w) * mod_a_gf, 0.38, 3.55)
            mkt_h_cs = float(mkt["homeCleanSheetProb"])
            mkt_a_cs = float(mkt["awayCleanSheetProb"])
            mkt_h_win = float(mkt["homeWinProb"])
            mkt_a_win = float(mkt["awayWinProb"])
        else:
            # Non-odds future GWs (GW19+, where bookmaker odds/props are absent):
            # Gently dampen extreme live_elo multipliers toward 1.0 so unanchored mismatches
            # (e.g. BHA 1978 vs MUN -> 2.88 xG or LEE 50% CS vs EVE / 30% CS vs MCI) stay
            # realistic while preserving real Top-4 vs Bottom-4 fixture swings (LIV/AVL/ARS)!
            def _damp_att(v: float) -> float:
                return (1.0 + (v - 1.0) * 0.84) if v >= 1.0 else (v ** 0.88)

            def _damp_def(v: float) -> float:
                return (1.0 + (v - 1.0) * 0.84) if v >= 1.0 else (1.0 - (1.0 - v) * 0.80)

            lam_h = clamp(
                lg_home * _damp_att(h_rat.attack) * _damp_def(a_rat.defense_weakness),
                0.48,
                2.65,
            )
            lam_a = clamp(
                lg_away * _damp_att(a_rat.attack) * _damp_def(h_rat.defense_weakness),
                0.45,
                2.45,
            )

        ko_raw = fx.get("kickoffTime")
        ko_dt = ko_raw if isinstance(ko_raw, datetime) else None
        if ko_dt is not None and ko_dt.tzinfo is None:
            ko_dt = ko_dt.replace(tzinfo=timezone.utc)

        h_fpl_fdr = float(fx.get("teamHDifficulty") or 3)
        a_fpl_fdr = float(fx.get("teamADifficulty") or 3)

        for is_home, tid, oid, l_for, l_ag, m_cs, m_win, official_fdr in (
            (True, hid, aid, lam_h, lam_a, mkt_h_cs, mkt_h_win, h_fpl_fdr),
            (False, aid, hid, lam_a, lam_h, mkt_a_cs, mkt_a_win, a_fpl_fdr),
        ):
            dc_cs, dc_win, dc_draw, dc_cwin, dc_00, dc_gapen = dixon_coles_outcomes(l_for, l_ag)
            played_t = ratings[tid].played
            cs_mkt_w = 0.42 if played_t >= 10 else 0.62
            cs_prob = clamp(cs_mkt_w * m_cs + (1.0 - cs_mkt_w) * dc_cs, 0.02, 0.78) if m_cs is not None else dc_cs
            win_prob = clamp(cs_mkt_w * m_win + (1.0 - cs_mkt_w) * dc_win, 0.02, 0.94) if m_win is not None else dc_win

            opp_rat = ratings[oid]
            opp_elo = opp_rat.elo or 1740.0
            # Position-specific Fixture Difficulty driven primarily by LIVE 2026/27 xG/CS (74%)
            # + Official FPL FDR (26%) so live relegation defenses (CRY/COV/IPS/MUN) stay truly green!
            raw_att_fdr = clamp(3.0 - (l_for - 1.38) * 1.55 + (1.0 - opp_rat.defense_weakness) * 1.20, 1.0, 5.0)
            raw_def_fdr = clamp(3.0 - (1.35 - l_ag) * 1.75 - (cs_prob - 0.27) * 2.20, 1.0, 5.0)
            att_fdr = round(clamp(0.74 * raw_att_fdr + 0.26 * official_fdr, 1.0, 5.0), 2)
            def_fdr = round(clamp(0.72 * raw_def_fdr + 0.28 * official_fdr, 1.0, 5.0), 2)
            goal_diff = l_for - l_ag
            fdr = round(clamp(0.72 * clamp(3.0 - goal_diff * 0.95, 1.0, 5.0) + 0.28 * official_fdr, 1.0, 5.0), 2)

            # Hard Football Reality Guards:
            # - Facing an official FDR 4-5 opponent (MCI, ARS, LIV, CHE away, etc.) is NEVER a Green defender fixture!
            # - Facing an official FDR 2 opponent with strong expected goals IS a Green attacker fixture!
            is_green_att = (
                official_fdr <= 3.0
                and (
                    att_fdr <= 2.58
                    or (official_fdr <= 2.0 and l_for >= 1.42)
                    or (l_for >= 1.80 and opp_rat.defense_weakness >= 1.02)
                )
            )
            is_red_att = (
                att_fdr >= 3.55
                or (official_fdr >= 4.0 and l_for <= 1.50)
                or (opp_rat.defense_weakness <= 0.84 and l_for <= 1.35)
            )

            is_green_def = (
                official_fdr <= 3.0
                and opp_elo < 1855.0
                and l_ag <= 1.32
                and (def_fdr <= 2.52 or cs_prob >= 0.36)
            )
            is_red_def = (
                def_fdr >= 3.50
                or official_fdr >= 4.0
                or cs_prob <= 0.21
                or l_ag >= 1.62
                or (opp_elo >= 1860.0 and not is_home)
            )

            is_green = is_green_att or is_green_def
            is_red = is_red_att and is_red_def

            proj = FixtureProjection(
                fixture_id=fid,
                gameweek_id=gw_id,
                team_id=tid,
                opponent_id=oid,
                opponent_short=mapper.by_fpl_id[oid].short_name,
                is_home=is_home,
                kickoff_time=ko_dt,
                lambda_for=round(l_for, 3),
                lambda_against=round(l_ag, 3),
                cs_prob=round(cs_prob, 4),
                win_prob=round(win_prob, 4),
                draw_prob=round(dc_draw, 4),
                clean_win_prob=round(dc_cwin, 4),
                nil_nil_prob=round(dc_00, 4),
                expected_ga_penalty=round(dc_gapen, 4),
                fdr=fdr,
                att_fdr=att_fdr,
                def_fdr=def_fdr,
                is_green=is_green,
                is_red=is_red,
                is_green_att=is_green_att,
                is_red_att=is_red_att,
                is_green_def=is_green_def,
                is_red_def=is_red_def,
                has_market_odds=has_mkt,
            )
            out.setdefault((tid, gw_id), []).append(proj)

    return out
