"""Smart xMins & Rotation Risk Engine (Per-Fixture).

Combines in strict priority order:
1. Hard availability rules: departed/unavailable (`status == 'u'`), suspensions
   (`status == 's'` with return-date parsing), loans vs parent club (`ineligible` news
   or `pl_loans.json`), and confirmed injuries (`status == 'i'` / `chance == 0`).
2. Admin Manual Overrides (`player_xmins_overrides`: `override_xmins`, `rotation_flag`).
3. Historical nailedness over the club's last 8 finished PL fixtures (starts %, avg mins,
   early-sub rate) WITH injury-return vs tactical-drop separation so returning starters
   (Saliba, White, Timber, Calafiori, Joao Pedro) are never crushed to 15 mins!
4. Editorial `predicted_lineups` (strong signal on exact GW, gentle 28% carryover from GW-1).
5. Doubtful flags (`status == 'd'`) and `<72h` fixture congestion (PL + UCL/UEL/UECL/FA/EFL).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from .congestion import CongestionSignal
from .elite_consensus import PlayerConsensusSignal
from .team_ratings import FixtureProjection, clamp

_MONTH_MAP: dict[str, int] = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}

_SUSP_UNTIL_RE = re.compile(r"suspended until\s+(\d{1,2})\s+([a-z]{3})", re.IGNORECASE)
_EXP_BACK_RE = re.compile(r"expected back\s+(\d{1,2})\s+([a-z]{3})", re.IGNORECASE)
_INELIGIBLE_RE = re.compile(r"ineligible to face|parent club|unable to face", re.IGNORECASE)


@dataclass(frozen=True)
class PlayerHistorySummary:
    """Nailedness & minutes reliability extracted from recent club fixtures."""

    last8_club_fixtures: int
    last8_starts: int
    last8_apps: int
    last8_avg_start_mins: float
    last8_early_sub_rate: float  # fraction of starts subbed off < 60m
    last4_starts: int
    last4_apps: int
    last4_avg_start_mins: float
    last_match_mins: int
    season_club_fixtures: int
    season_starts: int
    season_apps: int
    season_avg_start_mins: float
    zero_min_tail_streak: int  # consecutive recent club fixtures with 0 mins
    last_match_returns: int = 0  # goals + assists in most recent club fixture


@dataclass(frozen=True)
class FixtureXminsResult:
    expected_mins: float
    p_start: float
    p_60plus: float
    p_short: float
    early_sub_rate: float
    rotation_risk: str  # "low" | "medium" | "high"
    congestion_flag: bool
    reason: str


def _parse_fpl_return_date(news: str | None, ref_utc: datetime) -> tuple[str, datetime | None]:
    """Parses FPL return dates (`Suspended until 2 Jan`, `Expected back 15 Jan`)."""
    if not news:
        return "none", None
    low = news.lower()
    if "unknown return date" in low or "suspended indefinitely" in low or "season" in low:
        return "indefinite", None

    m = _SUSP_UNTIL_RE.search(news)
    kind = "suspended"
    if not m:
        m = _EXP_BACK_RE.search(news)
        kind = "expected_back"
    if not m:
        return "none", None

    day = int(m.group(1))
    mon = _MONTH_MAP.get(m.group(2).lower())
    if not mon:
        return "none", None

    # Infer correct Aug..May season year
    year = ref_utc.year
    if ref_utc.month >= 8 and mon <= 6:
        year += 1
    elif ref_utc.month <= 6 and mon >= 8:
        year -= 1

    try:
        dt = datetime(year, mon, day, 0, 0, tzinfo=timezone.utc)
        return kind, dt
    except ValueError:
        return "none", None


def summarize_player_minutes_history(
    player_row: dict[str, Any],
    player_stats: list[dict[str, Any]],
    club_recent_fixture_ids: list[int],
) -> PlayerHistorySummary:
    """Computes last-8-GW and season nailedness stats per player."""
    mins_by_fx: dict[int, int] = {int(s["fixtureId"]): int(s["minutes"]) for s in player_stats}
    returns_by_fx: dict[int, int] = {
        int(s["fixtureId"]): int(s.get("goals") or 0) + int(s.get("assists") or 0)
        for s in player_stats
    }
    last8_ids = club_recent_fixture_ids[-8:]
    last4_ids = club_recent_fixture_ids[-4:]

    # In FPL, >=60 mins or starting appearance is the cleanest start proxy when official
    # `started` flag isn't stored per fixture; >=45m counts as start (early sub if 45..59m).
    l8_starts = 0
    l8_apps = 0
    l8_start_mins: list[int] = []
    l8_early_subs = 0

    for fid in last8_ids:
        m = mins_by_fx.get(fid, 0)
        if m > 0:
            l8_apps += 1
            if m >= 45:
                l8_starts += 1
                l8_start_mins.append(m)
                if m < 60:
                    l8_early_subs += 1

    l4_starts = 0
    l4_apps = 0
    l4_start_mins: list[int] = []
    for fid in last4_ids:
        m = mins_by_fx.get(fid, 0)
        if m > 0:
            l4_apps += 1
            if m >= 45:
                l4_starts += 1
                l4_start_mins.append(m)

    last_match_mins = mins_by_fx.get(last8_ids[-1], 0) if last8_ids else 0
    last_match_returns = returns_by_fx.get(last8_ids[-1], 0) if last8_ids else 0

    # Consecutive trailing 0-minute club fixtures
    streak = 0
    for fid in reversed(last8_ids):
        if mins_by_fx.get(fid, 0) == 0:
            streak += 1
        else:
            break

    raw = player_row.get("raw") if isinstance(player_row.get("raw"), dict) else {}
    raw_starts = int(raw.get("starts") or 0) if raw else 0
    stat_starts = sum(1 for s in player_stats if int(s["minutes"]) >= 45)
    season_starts = max(raw_starts, stat_starts)
    season_apps = sum(1 for s in player_stats if int(s["minutes"]) > 0)
    season_mins = int(player_row.get("minutes") or 0)
    season_avg = (
        clamp(season_mins / max(1, season_starts), 55.0, 90.0)
        if season_starts > 0
        else 75.0
    )

    l8_avg = (
        clamp(sum(l8_start_mins) / len(l8_start_mins), 52.0, 90.0)
        if l8_start_mins
        else season_avg
    )
    l4_avg = (
        clamp(sum(l4_start_mins) / len(l4_start_mins), 52.0, 90.0)
        if l4_start_mins
        else l8_avg
    )
    early_sub_rate = (
        clamp((l8_early_subs + 0.15) / (l8_starts + 2.5), 0.01, 0.35)
        if l8_starts > 0
        else 0.08
    )

    return PlayerHistorySummary(
        last8_club_fixtures=len(last8_ids),
        last8_starts=l8_starts,
        last8_apps=l8_apps,
        last8_avg_start_mins=round(l8_avg, 1),
        last8_early_sub_rate=round(early_sub_rate, 3),
        last4_starts=l4_starts,
        last4_apps=l4_apps,
        last4_avg_start_mins=round(l4_avg, 1),
        last_match_mins=last_match_mins,
        last_match_returns=last_match_returns,
        season_club_fixtures=max(len(club_recent_fixture_ids), len(last8_ids)),
        season_starts=season_starts,
        season_apps=season_apps,
        season_avg_start_mins=round(season_avg, 1),
        zero_min_tail_streak=streak,
    )


def _bump_risk(risk: str) -> str:
    if risk == "low":
        return "medium"
    return "high"


def compute_fixture_xmins(
    *,
    player: dict[str, Any],
    hist: PlayerHistorySummary,
    fixture: FixtureProjection,
    base_gw: int,
    fixture_index_in_gw: int,
    congestion: CongestionSignal | None,
    published_lineup_starters_by_gw: dict[tuple[int, int], set[int]],
    override: dict[str, Any] | None,
    loan_parent_team_id: int | None,
    ref_utc: datetime,
    consensus: PlayerConsensusSignal | None = None,
) -> FixtureXminsResult:
    """Computes expected minutes & rotation_risk for ONE player in ONE specific fixture."""
    pid = int(player["id"])
    pos_id = int(player["positionId"])
    tid = int(player["teamId"])
    now_cost = int(player["nowCost"])
    status = str(player.get("status") or "a").lower()
    chance = player.get("chanceOfPlaying")
    news = player.get("news") or ""
    gw_id = fixture.gameweek_id
    gw_offset = max(0, gw_id - base_gw)
    is_congested = bool(congestion and congestion.congestion_flag) or fixture_index_in_gw >= 1

    # ── 1. HARD ZERO RULES (Unavailable / Not Available / Loan vs Parent / Suspension / Injury) ──
    if status == "u":
        return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "unavailable")

    # Loan ineligibility against parent club (explicit registry across ALL GWs OR news string)
    if loan_parent_team_id is not None and fixture.opponent_id == loan_parent_team_id:
        return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "loan_vs_parent")

    # Check Admin Override early so Admin can explicitly mark a flagged player fit or ruled out!
    active_override: dict[str, Any] | None = None
    if override is not None:
        ov_gw = override.get("gameweek_id")
        if (ov_gw is None and gw_offset == 0) or (ov_gw is not None and int(ov_gw) == gw_id):
            active_override = override
    has_positive_override = bool(active_override and (active_override.get("override_xmins") or 0) > 0)

    # Not available / loan-ineligible (`status == 'n'` or ineligible news)
    if (status == "n" or (gw_offset == 0 and _INELIGIBLE_RE.search(news))) and not has_positive_override:
        ret_kind, ret_dt = _parse_fpl_return_date(news, ref_utc)
        if gw_offset == 0 or ret_kind == "indefinite" or ret_dt is None:
            return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "ineligible_or_not_available")
        if fixture.kickoff_time is not None and fixture.kickoff_time.date() <= ret_dt.date():
            return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "ineligible_or_not_available")

    # Explicit Suspension (`status == 's'`) — ALWAYS zero GW+1 (gw_offset == 0) because
    # FPL only keeps status='s' while banned for the next match, plus any future GW on or
    # before the inclusive `"Suspended until DD Mon"` date!
    if status == "s" and not has_positive_override:
        ret_kind, ret_dt = _parse_fpl_return_date(news, ref_utc)
        if ret_kind == "indefinite" or gw_offset == 0:
            return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "suspended")
        if ret_dt is not None and fixture.kickoff_time is not None:
            if fixture.kickoff_time.date() <= ret_dt.date():
                return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "suspended")

    # Confirmed Injury (`status == 'i'` or `chance == 0` when not simply suspended/not-available):
    # ALWAYS zero on `gw_offset == 0` (fixes Saka 3.8m ghost cameo & Coyle 31.1m kickoff-date bypass!),
    # zero on any future GW before/on return date, and conservative fitness ramp afterward.
    injury_return_ramp = 1.0
    if status not in ("s", "n") and (status == "i" or chance == 0) and not has_positive_override:
        if gw_offset == 0:
            return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "injured_gw0")
        ret_kind, ret_dt = _parse_fpl_return_date(news, ref_utc)
        if ret_kind == "indefinite" or ret_dt is None:
            return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "injured_unknown")
        if fixture.kickoff_time is not None:
            if fixture.kickoff_time.date() <= ret_dt.date():
                return FixtureXminsResult(0.0, 0.0, 0.0, 0.0, 0.0, "high", is_congested, "injured")
            days_after = (fixture.kickoff_time - ret_dt).total_seconds() / 86400.0
            if days_after <= 7.0:
                injury_return_ramp = 0.55
            elif days_after <= 14.0:
                injury_return_ramp = 0.78
            else:
                injury_return_ramp = 0.90

    # ── 2. ADMIN OVERRIDE DIRECT MINUTES ──
    if active_override and active_override.get("override_xmins") is not None:
        ov_mins = clamp(float(active_override["override_xmins"]), 0.0, 90.0)
        ov_flag = active_override.get("rotation_flag")
        if ov_mins <= 1.0:
            return FixtureXminsResult(
                0.0, 0.0, 0.0, 0.0, 0.0, ov_flag or "high", is_congested, "admin_override_zero"
            )
        p_start = clamp(ov_mins / 85.0, 0.05, 0.98)
        early_sub = 0.02 if pos_id == 1 else (0.28 if ov_mins < 65.0 else 0.06)
        p_60 = clamp(p_start * (1.0 - early_sub), 0.0, 0.96) if ov_mins >= 55.0 else clamp(ov_mins / 75.0 * 0.45, 0.0, 0.45)
        p_short = clamp((1.0 - p_start) * 0.35 + p_start * early_sub, 0.0, 1.0 - p_60)
        risk = ov_flag if ov_flag in ("low", "medium", "high") else (
            "low" if ov_mins >= 75.0 else "medium" if ov_mins >= 58.0 else "high"
        )
        return FixtureXminsResult(
            round(ov_mins, 1), round(p_start, 3), round(p_60, 3), round(p_short, 3),
            round(early_sub, 3), risk, is_congested, "admin_override"
        )

    # ── 3. HISTORICAL NAILEDNESS (LAST 8 GWs) + INJURY-RETURN SEPARATION ──
    denom8 = max(1, hist.last8_club_fixtures)
    raw_start_rate8 = hist.last8_starts / denom8
    start_given_app8 = (hist.last8_starts / hist.last8_apps) if hist.last8_apps > 0 else 0.0
    season_start_given_app = (
        hist.season_starts / hist.season_apps if hist.season_apps > 0 else 0.0
    )

    # Detect established starters returning fit (`status == 'a'`, high price / start-when-fit rate)
    # Example: Saliba (£5.9m, started 2/2 when fit for 90m), White (£5.2m, started 3/3 recent apps),
    # Calafiori (£5.5m, 1032m), Joao Pedro (£7.5m). They were injured — NOT tactical fringe subs!
    is_fit_now = status == "a" and (chance is None or chance >= 100)
    price_m = now_cost / 10.0
    is_premium_or_established = (
        (pos_id == 2 and price_m >= 5.0)
        or (pos_id >= 3 and price_m >= 6.5)
        or (pos_id == 1 and price_m >= 4.8)
    )

    # Base start probability from last 8 GWs + last 4 GWs recency
    rec4_denom = min(4, denom8)
    rec4_rate = hist.last4_starts / max(1, rec4_denom)
    season_start_rate = hist.season_starts / max(1, hist.season_club_fixtures)
    if (
        is_fit_now
        and hist.season_starts >= 10
        and season_start_rate >= 0.72
        and hist.last8_starts >= 5
        and hist.zero_min_tail_streak <= 1
    ):
        # Established regular starter (e.g. Calafiori 13/16 starts, 6/8 L8) who rotated 1 match:
        # blend season baseline so 1 rest doesn't plunge projected minutes to 40m!
        base_p_start = 0.45 * raw_start_rate8 + 0.35 * rec4_rate + 0.20 * season_start_rate
    else:
        base_p_start = 0.55 * raw_start_rate8 + 0.45 * rec4_rate

    # ── FOOTBALL INTELLIGENCE FIXES ──
    # A) Recent 4/4 Nailed Starter (e.g. Thiago: 90, 90, 80, 90 after recovering from old GW11-13 injury!)
    #    NEVER punish a fully fit 4/4 starter today because of an injury 5 weeks ago!
    is_recent_locked_starter = (
        is_fit_now
        and rec4_denom >= 4
        and hist.last4_starts == 4
        and hist.last4_avg_start_mins >= 72.0
    )
    # B) Established Ironman Taking 1 Single Festive/Tactical Rest Cameo (e.g. Wirtz 16/17 starts
    #    with a 19m Boxing Day cameo; Palmer 15/16 starts with a 28m cameo!)
    #    Resting in the prior match makes them FRESH & MORE likely to start the next match!
    is_single_rest_ironman = (
        is_fit_now
        and season_start_rate >= 0.80
        and hist.last8_starts >= max(1, denom8 - 2)
        and hist.last4_starts >= 3
        and hist.last8_avg_start_mins >= 78.0
        and (1 <= hist.last_match_mins < 45 or hist.zero_min_tail_streak <= 1)
    )

    if is_recent_locked_starter:
        base_p_start = max(base_p_start, 0.93)
    elif is_single_rest_ironman:
        base_p_start = max(base_p_start, 0.91)

    # C) Return-from-Injury Reset & Conservative Returning Starter Protection:
    #    1) RETURN-FROM-INJURY RESET: When an established player returning from injury starts and
    #       plays >= 55 mins in their most recent PL fixture (especially with goals/assists, e.g.
    #       Joao Pedro 65m + hat-trick vs Coventry!), STOP letting old 0-minute injury GWs drag
    #       their expected minutes down to ~30m! Reset their healthy start baseline cleanly.
    #    2) Predicted lineups ONLY apply to the EXACT `gw_id` they belong to (`exact_lineup`),
    #       NEVER carrying over `base_gw - 1` into future GWs or overriding 0/8 actual starts!
    exact_lineup = published_lineup_starters_by_gw.get((tid, gw_id))
    has_consensus_return = bool(consensus is not None and consensus.returning_starter_signal)
    is_fit_or_yellow75 = is_fit_now or (status == "d" and (chance is None or chance >= 75))

    returning_starter = False
    confirmed_returnee = False
    is_returned_with_start = (
        not is_recent_locked_starter
        and not is_single_rest_ironman
        and is_fit_or_yellow75
        and hist.last_match_mins >= 55
        and hist.season_starts >= 4
        and (season_start_given_app >= 0.70 or is_premium_or_established)
    )
    if is_returned_with_start:
        returning_starter = True
        confirmed_returnee = True
        # Strong post-injury reset: >=55m start (+ attacking returns!) proves they are back in the XI!
        reset_floor = 0.86 if hist.last_match_returns >= 1 else 0.78
        if gw_offset >= 1:
            reset_floor = max(reset_floor, 0.88 if hist.last_match_returns >= 1 else 0.82)
        base_p_start = max(base_p_start, reset_floor)
    elif (
        not is_recent_locked_starter
        and not is_single_rest_ironman
        and is_fit_now
        and has_consensus_return
        and hist.season_starts >= 5
        and season_start_given_app >= 0.70
    ):
        returning_starter = True
        if hist.last4_starts >= 2:
            confirmed_returnee = True
            ramp_floor = 0.76 if gw_offset == 0 else (0.82 if gw_offset == 1 else 0.85)
        elif hist.last4_starts == 1:
            ramp_floor = 0.58 if gw_offset == 0 else (0.68 if gw_offset == 1 else 0.75)
        else:
            # 0 starts in last 4 GWs: stay conservative until they actually start a match!
            ramp_floor = 0.36 if gw_offset == 0 else (0.48 if gw_offset == 1 else 0.58)
        base_p_start = max(base_p_start, ramp_floor)
    elif (
        not is_recent_locked_starter
        and not is_single_rest_ironman
        and is_fit_now
        and hist.season_starts >= 6
        and season_start_given_app >= 0.80
        and hist.last4_starts >= 3
        and hist.last8_avg_start_mins >= 70.0
    ):
        returning_starter = True
        base_p_start = max(base_p_start, 0.74)
    elif (
        status == "i"
        and injury_return_ramp > 0.0
        and gw_offset >= 1
        and hist.season_starts >= 5
        and season_start_given_app >= 0.75
    ):
        # Currently injured established starter (e.g. Saka) returning on GW+2..GW+6
        returning_starter = True
        base_p_start = max(base_p_start, min(0.82, season_start_given_app))

    # True deep fringe / zero-minute / 0-start players stay strictly near zero unless
    # backed by an explicit proven consensus return (`returning_starter`)
    if hist.season_starts == 0 and hist.last8_apps == 0 and not confirmed_returnee:
        base_p_start = 0.0
    elif hist.last8_starts == 0 and hist.last8_apps <= 2 and not returning_starter:
        base_p_start = min(base_p_start, 0.08)

    # ── 4. EXACT-GW EDITORIAL PREDICTED LINEUPS SIGNAL (ONLY for `gw_id` itself — ZERO carryover!) ──
    lineup_boosted = False
    if exact_lineup is not None:
        if pid in exact_lineup:
            if hist.season_starts >= 4 or hist.last4_starts >= 2 or is_premium_or_established:
                base_p_start = clamp(max(0.55 * base_p_start + 0.45 * 0.88, 0.72), base_p_start, 0.90)
            else:
                base_p_start = clamp(0.65 * base_p_start + 0.35 * 0.75, base_p_start, 0.72)
            lineup_boosted = True
        else:
            # Published XI for this exact GW excludes this player -> strong drop on this GW only
            base_p_start = min(base_p_start * 0.30, 0.18)

    # ── 5. DOUBTFUL & INJURY-RETURN RAMP ──
    if status == "d" and chance is not None:
        if gw_offset == 0:
            base_p_start *= clamp(float(chance) / 100.0, 0.15, 0.90)
        elif gw_offset == 1 and chance <= 50:
            base_p_start *= 0.85

    base_p_start *= injury_return_ramp

    # ── 6. CONGESTION (<72h MIDWEEK CUP/EUROPE vs FESTIVE PL TURNAROUND) ──
    is_ironman = (
        is_recent_locked_starter
        or is_single_rest_ironman
        or (
            hist.last8_starts >= max(1, denom8 - 1)
            and hist.last8_avg_start_mins >= 80.0
            and not returning_starter
        )
    )
    is_nailed_regular = (
        is_ironman
        or (
            hist.last8_starts >= max(1, denom8 - 2)
            and hist.last4_starts >= 3
            and hist.last8_avg_start_mins >= 72.0
        )
    )
    avg_start_mins = hist.last4_avg_start_mins if is_recent_locked_starter else hist.last8_avg_start_mins
    if confirmed_returnee:
        avg_start_mins = max(avg_start_mins, hist.season_avg_start_mins, 78.0)
    if pos_id == 1:
        avg_start_mins = 90.0
    elif is_ironman:
        avg_start_mins = clamp(avg_start_mins, 84.0, 90.0)

    is_cup_or_dgw_congestion = bool(
        (congestion and congestion.congestion_flag and congestion.midweek_comp is not None)
        or fixture_index_in_gw >= 1
    )
    congestion_applied = False
    if pos_id != 1 and is_congested:
        congestion_applied = True
        if is_ironman:
            # Ironmen start ~95-97% even in festive/midweek congestion
            base_p_start *= 0.95 if is_cup_or_dgw_congestion else 0.97
            avg_start_mins = max(76.0, avg_start_mins - (3.0 if is_cup_or_dgw_congestion else 1.5))
        elif is_nailed_regular:
            base_p_start *= 0.91 if is_cup_or_dgw_congestion else 0.94
            avg_start_mins = max(68.0, avg_start_mins - (4.0 if is_cup_or_dgw_congestion else 2.5))
        else:
            # Rotation-prone / returning players bear the brunt of <72h turnarounds
            base_p_start *= 0.85 if is_cup_or_dgw_congestion else 0.90
            avg_start_mins = max(60.0, avg_start_mins - (5.0 if is_cup_or_dgw_congestion else 3.5))

    p_start = clamp(base_p_start, 0.0, 0.97 if pos_id == 1 else 0.95)
    early_sub = 0.01 if pos_id == 1 else clamp(hist.last8_early_sub_rate, 0.01, 0.35)
    if congestion_applied and not is_ironman and pos_id != 1:
        early_sub = clamp(early_sub + (0.04 if is_cup_or_dgw_congestion else 0.02), 0.01, 0.40)

    # Sub cameo probability if not starting (ZERO ghost sub cameos when p_start <= 0.01 or 0 recent apps!)
    if p_start <= 0.01 or (hist.last8_apps == 0 and not returning_starter):
        p_sub = 0.0
        cameo_mins = 0.0
    elif pos_id == 1:
        p_sub = 0.005 * (1.0 - p_start)
        cameo_mins = 15.0
    else:
        sub_propensity = 0.42 if hist.last8_apps >= 3 else 0.18
        p_sub = clamp((1.0 - p_start) * sub_propensity, 0.0, 0.50)
        cameo_mins = 18.0

    p_early = p_start * early_sub
    p_60 = max(0.0, p_start - p_early)
    p_short = p_early + p_sub
    early_mins = 50.0
    exp_mins = clamp(
        p_60 * avg_start_mins + p_early * early_mins + p_sub * cameo_mins,
        0.0,
        90.0,
    )

    # ── 7. HONEST ROTATION RISK CLASSIFICATION ──
    if p_start >= 0.80 and exp_mins >= 72.0 and not (status == "d" and gw_offset == 0):
        risk = "low"
    elif p_start >= 0.48 and exp_mins >= 44.0:
        risk = "medium"
    else:
        risk = "high"

    # Elevate risk when doubtful, midweek-cup-congested non-ironman, or recently returning
    if status == "d" and gw_offset == 0:
        risk = "high" if (chance is not None and chance <= 50) else _bump_risk(risk)
    elif is_cup_or_dgw_congestion and not is_ironman and pos_id != 1:
        if risk == "low" and (hist.last8_starts < 6 or avg_start_mins < 78.0):
            risk = "medium"
        elif returning_starter:
            risk = "high"
    elif returning_starter and not lineup_boosted and hist.last4_starts < 3:
        risk = "medium" if risk == "low" else risk

    # Apply Admin `rotation_flag` override if set (even when `override_xmins` was null)
    if active_override and active_override.get("rotation_flag") in ("low", "medium", "high"):
        risk = str(active_override["rotation_flag"])

    reason = (
        "lineup_starter" if lineup_boosted else
        "returning_starter" if returning_starter else
        "ironman" if is_ironman else
        "historical_8gw"
    )
    return FixtureXminsResult(
        expected_mins=round(exp_mins, 1),
        p_start=round(p_start, 3),
        p_60plus=round(p_60, 3),
        p_short=round(p_short, 3),
        early_sub_rate=round(early_sub, 3),
        rotation_risk=risk,
        congestion_flag=is_congested,
        reason=reason,
    )
