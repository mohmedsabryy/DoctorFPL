"""Calibrated Per-Fixture xP Model (65/35 Regression + Bayesian Shrinkage + Fixed DEFCON & CS Bonus).

Computes every player's expected FPL points per individual fixture, then aggregates
per `(player_id, gameweek_id)` so Blank GWs (`fixtures_count = 0`), Single GWs (`1`),
and Double/Triple GWs (`2+`) are handled with exact mathematical fidelity.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from .elite_consensus import PlayerConsensusSignal
from .team_ratings import FixtureProjection, TeamRating, clamp, poisson_pmf
from .xmins_engine import FixtureXminsResult

GOAL_POINTS: dict[int, float] = {1: 10.0, 2: 6.0, 3: 5.0, 4: 4.0}
POS_XG_CONVERSION: dict[int, float] = {1: 1.0, 2: 0.78, 3: 0.95, 4: 1.00}
POS_XA_TO_FPL_ASSIST: dict[int, float] = {1: 1.0, 2: 1.12, 3: 1.18, 4: 1.45}

# Overdispersed Negative Binomial dispersion `r` for DEFCON (matches real PL variance;
# stops naive Poisson tail from over-projecting busy CBs every week!)
DEFCON_NB_R = 3.4


@dataclass(frozen=True)
class PlayerRateProfile:
    """Regressed per-90 underlying rates (65% season + 35% last 6 GWs, Bayesian shrunk)."""

    player_id: int
    position_id: int
    npxg_90: float
    pen_xg_90: float
    xa_90: float
    defcon_90: float
    emp_defcon_hit_rate: float
    saves_90: float
    bonus_90: float
    yellow_90: float
    season_nineties: float
    recent6_nineties: float


@dataclass(frozen=True)
class FixtureXpBreakdown:
    fixture_id: int
    opponent_id: int
    opponent_short: str
    is_home: bool
    fdr: float
    is_green: bool
    is_red: bool
    cs_prob: float
    team_xg: float
    expected_mins: float
    rotation_risk: str
    congestion_flag: bool
    xpts: float
    appearance_pts: float
    attack_pts: float
    cs_pts: float
    defcon_or_saves_pts: float
    bonus_net_pts: float
    expected_goals: float
    expected_assists: float
    goal_prob: float


@dataclass(frozen=True)
class PlayerGwProjection:
    player_id: int
    gameweek_id: int
    fixtures_count: int
    xpts: float
    expected_minutes: float
    avg_mins_per_fixture: float
    rotation_risk: str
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
    opponents_json: list[dict[str, Any]]


def negbin_tail_at_least(mean: float, threshold: int, r: float = DEFCON_NB_R) -> float:
    """Overdispersed Negative Binomial tail `P(X >= threshold)` with mean `mu`, shape `r`."""
    if mean <= 0.05:
        return 0.0
    p = r / (r + mean)
    log_p = math.log(p)
    log_q = math.log(1.0 - p)
    cdf = 0.0
    for k in range(threshold):
        log_pmf = (
            math.lgamma(k + r)
            - math.lgamma(r)
            - math.lgamma(k + 1)
            + r * log_p
            + k * log_q
        )
        cdf += math.exp(log_pmf)
    return clamp(1.0 - cdf, 0.0, 0.72)


def expected_step_floor(lam: float, step: int, max_k: int = 12) -> float:
    if lam <= 0.0:
        return 0.0
    return sum((k // step) * poisson_pmf(lam, k) for k in range(step, max_k + 1))


def _price_anchored_attack_priors(pos_id: int, now_cost: int, club_att_ratio: float) -> tuple[float, float]:
    """Price-scaled Bayesian priors so low-minute cheap outliers never outscore elite stars."""
    price_m = max(3.8, now_cost / 10.0)
    club_damp = 0.50 + 0.50 * clamp(club_att_ratio, 0.65, 1.45)

    if pos_id == 1:
        return 0.0, 0.005
    if pos_id == 2:
        exc = clamp(price_m - 4.0, 0.0, 4.0)
        return (0.038 + 0.014 * exc) * club_damp, (0.045 + 0.018 * exc) * club_damp
    if pos_id == 3:
        exc = clamp(price_m - 4.5, 0.0, 8.5)
        return (
            clamp(0.10 + 0.062 * (exc ** 0.78), 0.10, 0.44) * club_damp,
            clamp(0.09 + 0.042 * (exc ** 0.76), 0.09, 0.30) * club_damp,
        )
    exc = clamp(price_m - 4.5, 0.0, 11.5)
    return (
        clamp(0.24 + 0.056 * (exc ** 0.72), 0.24, 0.60) * club_damp,
        clamp(0.075 + 0.016 * (exc ** 0.68), 0.075, 0.17) * club_damp,
    )


def build_player_rate_profile(
    player: dict[str, Any],
    player_stats: list[dict[str, Any]],
    latest_finished_gw: int,
    team_rating: TeamRating | None,
) -> PlayerRateProfile:
    """Computes time-decayed Empirical Bayes per-90 rates with ZERO double-counting.

    Splits season totals into DISJOINT buckets:
      - `early` (GWs < latest_finished_gw - 5, weight 0.80)
      - `recent6` (last 6 GWs, weight 1.35 — genuinely responsive without double-counting!)
    Strengthens Bayesian shrinkage for low-minute players (`< 8.0` nineties) so small-sample
    hot streaks (500–650 mins) cannot out-rate nailed 1,300+ minute stars, and gently decays
    cold attackers with 0 goals & 0 assists over >= 3.5 recent nineties.
    """
    pid = int(player["id"])
    pos_id = int(player["positionId"])
    now_cost = int(player["nowCost"])
    club_att = team_rating.attack if team_rating else 1.0

    raw = player.get("raw") if isinstance(player.get("raw"), dict) else {}
    pen_order = raw.get("penalties_order") if raw else None
    try:
        pen_order_int = int(pen_order) if pen_order is not None else None
    except (TypeError, ValueError):
        pen_order_int = None

    season_mins = float(player.get("minutes") or 0)
    season_90 = season_mins / 90.0
    season_xg_raw = max(0.0, float(player.get("expectedGoals") or 0.0))
    season_xa_raw = max(0.0, float(player.get("expectedAssists") or 0.0))
    season_goals = max(0.0, float(player.get("goalsScored") or 0.0))
    season_assists = max(0.0, float(player.get("assists") or 0.0))
    season_bonus = max(0.0, float(player.get("bonus") or 0.0))
    season_saves = max(0.0, float(player.get("saves") or 0.0))
    season_yellows = max(0.0, float(player.get("yellowCards") or 0.0))
    season_defcon_raw = float((raw or {}).get("defensive_contribution") or 0.0)

    # FPL `expectedGoals` ALREADY includes penalty xG (0.79/pen); apply only a gentle
    # early-season / low-sample prior that tapers smoothly once season_90 >= 10!
    pen_edge_90 = (
        0.042 * (4.0 / (season_90 + 4.0)) * clamp(club_att, 0.85, 1.22)
        if pen_order_int == 1
        else 0.0
    )

    prior_xg, prior_xa = _price_anchored_attack_priors(pos_id, now_cost, club_att)
    prior_defcon = {1: 0.0, 2: 5.8, 3: 4.5, 4: 2.0}.get(pos_id, 3.8)
    prior_def_hit = {1: 0.0, 2: 0.14, 3: 0.045, 4: 0.01}.get(pos_id, 0.04)
    prior_bonus = {1: 0.28, 2: 0.24, 3: 0.28, 4: 0.36}.get(pos_id, 0.26)
    prior_yellow = {1: 0.04, 2: 0.16, 3: 0.15, 4: 0.12}.get(pos_id, 0.15)
    prior_saves = 3.05 if pos_id == 1 else 0.0

    # Aggregate empirical DEFCON hit rate + DISJOINT last-6-GW stats
    r6_cutoff = max(1, latest_finished_gw - 5)
    r6_mins = 0.0
    r6_xg_raw = 0.0
    r6_xa_raw = 0.0
    r6_goals_raw = 0.0
    r6_assists_raw = 0.0
    r6_xg = 0.0
    r6_xa = 0.0
    r6_goals = 0.0
    r6_assists = 0.0
    r6_bonus = 0.0
    r6_defcon = 0.0
    r6_defcon_mins = 0.0

    stat_defcon_sum = 0.0
    stat_defcon_mins = 0.0
    def_thresh = 10 if pos_id == 2 else 12
    emp_starts60 = 0
    emp_hits = 0

    for st in player_stats:
        m = int(st.get("minutes") or 0)
        if m <= 0:
            continue
        gw = int(st["gameweekId"])
        st_xg = max(0.0, float(st.get("expectedGoals") or 0.0))
        st_xa = max(0.0, float(st.get("expectedAssists") or 0.0))
        st_g = max(0.0, float(st.get("goals") or 0.0))
        st_a = max(0.0, float(st.get("assists") or 0.0))
        st_bon = max(0.0, float(st.get("bonus") or 0.0))
        dc = st.get("defcon")

        if dc is not None:
            stat_defcon_sum += max(0.0, float(dc))
            stat_defcon_mins += m
            if m >= 60:
                emp_starts60 += 1
                if int(dc) >= def_thresh:
                    emp_hits += 1

        if gw >= r6_cutoff:
            r6_mins += m
            r6_xg_raw += st_xg
            r6_xa_raw += st_xa
            r6_goals_raw += st_g
            r6_assists_raw += st_a
            # Winsorize single-match xG blowout outliers (e.g. 2-penalty 2.56 xG haul) in recent-6
            # recency bucket so one freak penalty game cannot inflate the next 6 GWs!
            r6_xg += min(st_xg, 1.35)
            r6_xa += min(st_xa, 1.10)
            r6_goals += min(st_g, 2.5)
            r6_assists += min(st_a, 2.0)
            r6_bonus += st_bon
            if dc is not None:
                r6_defcon += max(0.0, float(dc))
                r6_defcon_mins += m

    # Disjoint earlier-season bucket (`early = season - recent6_raw`, clamped >= 0) -> ZERO double-counting!
    r6_90 = r6_mins / 90.0
    early_90 = max(0.0, season_90 - r6_90)
    early_xg_raw = max(0.0, season_xg_raw - r6_xg_raw)
    early_xa_raw = max(0.0, season_xa_raw - r6_xa_raw)
    early_goals = max(0.0, season_goals - r6_goals_raw)
    early_assists = max(0.0, season_assists - r6_assists_raw)
    early_bonus = max(0.0, season_bonus - r6_bonus)

    # Blend Opta xG/xA with actual output (78/22) so genuine season-long clinical finishers
    # (e.g. Haaland 16G/13.4xG, N.Jackson 10G/7.2xG) are rewarded over penalty-inflated xG!
    early_xg_eff = 0.78 * early_xg_raw + 0.22 * early_goals
    early_xa_eff = 0.82 * early_xa_raw + 0.18 * early_assists
    r6_xg_eff = 0.76 * r6_xg + 0.24 * r6_goals
    r6_xa_eff = 0.78 * r6_xa + 0.22 * r6_assists

    # Single unified time-decayed Bayesian posterior (disjoint buckets!)
    w_early = 0.80
    w_rec = 1.35
    # Low-minute reliability damper: players with < 8.0 season nineties shrink significantly harder
    # toward their price-anchored talent prior so 500–650m hot streaks cannot beat nailed stars!
    low_sample_extra_prior = max(0.0, 8.0 - season_90) * 0.65
    att_prior_n = 7.5 + low_sample_extra_prior
    bon_prior_n = 7.5 + low_sample_extra_prior
    def_prior_n = 8.0

    eff_n_att = w_early * early_90 + w_rec * r6_90
    blend_npxg_90 = (w_early * early_xg_eff + w_rec * r6_xg_eff + prior_xg * att_prior_n) / (
        eff_n_att + att_prior_n
    )
    blend_xa_90 = (w_early * early_xa_eff + w_rec * r6_xa_eff + prior_xa * att_prior_n) / (
        eff_n_att + att_prior_n
    )
    blend_bonus_90 = (w_early * early_bonus + w_rec * r6_bonus + prior_bonus * bon_prior_n) / (
        eff_n_att + bon_prior_n
    )

    # Cold-streak attacker damper: if a MID/FWD played >= 3.5 nineties in the last 6 GWs with
    # ZERO goals AND ZERO assists (e.g. Isak 488 mins, 0G/0A), regress attacking rate 14% downward.
    if pos_id >= 3 and r6_90 >= 3.5 and (r6_goals + r6_assists) == 0.0:
        blend_npxg_90 *= 0.86
        blend_xa_90 *= 0.90

    s_yellow_90 = (season_yellows + prior_yellow * 6.0) / (season_90 + 6.0)
    s_saves_90 = (season_saves + prior_saves * 5.0) / (season_90 + 5.0) if pos_id == 1 else 0.0

    # Disjoint DEFCON Bayesian posterior
    eff_season_dc = max(season_defcon_raw, stat_defcon_sum)
    eff_season_dc_90 = (
        season_90 if season_defcon_raw >= stat_defcon_sum and season_90 > 0 else stat_defcon_mins / 90.0
    )
    r6_dc_90_sample = r6_defcon_mins / 90.0
    early_dc_90_sample = max(0.0, eff_season_dc_90 - r6_dc_90_sample)
    early_dc = max(0.0, eff_season_dc - r6_defcon)
    blend_defcon_90 = (
        w_early * early_dc + w_rec * r6_defcon + prior_defcon * def_prior_n
    ) / (w_early * early_dc_90_sample + w_rec * r6_dc_90_sample + def_prior_n)

    # Strongly shrunk empirical DEFCON hit rate (16 prior starts prevents busy-CB inflation)
    emp_hit_rate = (emp_hits + prior_def_hit * 16.0) / (emp_starts60 + 16.0)

    return PlayerRateProfile(
        player_id=pid,
        position_id=pos_id,
        npxg_90=round(blend_npxg_90, 4),
        pen_xg_90=round(pen_edge_90, 4),
        xa_90=round(blend_xa_90, 4),
        defcon_90=round(blend_defcon_90, 3),
        emp_defcon_hit_rate=round(emp_hit_rate, 4),
        saves_90=round(s_saves_90, 3),
        bonus_90=round(blend_bonus_90, 3),
        yellow_90=round(s_yellow_90, 3),
        season_nineties=round(season_90, 2),
        recent6_nineties=round(r6_90, 2),
    )


def compute_fixture_xp(
    *,
    rates: PlayerRateProfile,
    xmins: FixtureXminsResult,
    fixture: FixtureProjection,
    team_rating: TeamRating | None,
    market_player_prop: dict[str, Any] | None,
    consensus: PlayerConsensusSignal | None = None,
) -> FixtureXpBreakdown:
    """Computes calibrated FPL expected points for ONE player in ONE fixture."""
    pos_id = rates.position_id
    pos_fdr = fixture.att_fdr if pos_id >= 3 else fixture.def_fdr
    pos_green = fixture.is_green_att if pos_id >= 3 else fixture.is_green_def
    pos_red = fixture.is_red_att if pos_id >= 3 else fixture.is_red_def

    if xmins.expected_mins <= 0.1 or (xmins.p_60plus + xmins.p_short) <= 0.005:
        return FixtureXpBreakdown(
            fixture_id=fixture.fixture_id,
            opponent_id=fixture.opponent_id,
            opponent_short=fixture.opponent_short,
            is_home=fixture.is_home,
            fdr=pos_fdr,
            is_green=pos_green,
            is_red=pos_red,
            cs_prob=fixture.cs_prob,
            team_xg=fixture.lambda_for,
            expected_mins=0.0,
            rotation_risk=xmins.rotation_risk,
            congestion_flag=xmins.congestion_flag,
            xpts=0.0,
            appearance_pts=0.0,
            attack_pts=0.0,
            cs_pts=0.0,
            defcon_or_saves_pts=0.0,
            bonus_net_pts=0.0,
            expected_goals=0.0,
            expected_assists=0.0,
            goal_prob=0.0,
        )

    mins_share = xmins.expected_mins / 90.0
    p60 = xmins.p_60plus
    p_short = xmins.p_short

    # 1. Appearance points
    app_pts = 2.0 * p60 + 1.0 * p_short

    # 2. Attack points (top-down goal conservation + club scoring power + sharp Odds API player props)
    baseline_gf = team_rating.baseline_gf if team_rating else 1.38
    # Blend team baseline with league average (74%/26%) so elite clubs aren't over-penalized
    # by their high baseline while mid-table clubs don't get inflated att_mult on hard games!
    eff_baseline_gf = 0.74 * baseline_gf + 0.26 * 1.42
    att_cap = 1.60 if fixture.has_market_odds else 1.44
    att_mult = clamp((fixture.lambda_for / max(0.80, eff_baseline_gf)) ** 0.88, 0.54, att_cap)
    # Top-down club scoring lift rewards high-xG attacks (e.g., LIV, AVL, MCI, ARS) vs bottom defenses
    club_scoring_lift = clamp((fixture.lambda_for / 1.42) ** 0.26, 0.86, 1.16) if pos_id >= 3 else 1.0
    # Territorial squeeze for non-elite attacks facing red/hard fixtures (e.g., LEE vs MCI H / TOT A)
    red_squeeze = (
        0.85
        if (
            pos_id >= 3
            and team_rating is not None
            and team_rating.attack < 1.10
            and (fixture.is_red_att or fixture.att_fdr >= 3.35)
        )
        else 1.0
    )
    pen_mult = clamp(att_mult ** 0.45, 0.80, 1.20)

    raw_xg = (
        rates.npxg_90 * att_mult * club_scoring_lift * red_squeeze
        + rates.pen_xg_90 * pen_mult
    ) * mins_share
    model_xg = min(raw_xg, fixture.lambda_for * 0.56 * mins_share)
    model_xa = min(
        rates.xa_90 * att_mult * club_scoring_lift * red_squeeze * mins_share,
        fixture.lambda_for * 0.48 * mins_share,
    )

    match_xg = model_xg
    match_xa = model_xa
    if market_player_prop and int(market_player_prop.get("bookmakersCount") or 0) >= 2:
        books = int(market_player_prop["bookmakersCount"])
        imp_xg = market_player_prop.get("impliedXgGivenStart")
        imp_xa = market_player_prop.get("impliedXaGivenStart")
        if imp_xg is not None and float(imp_xg) >= 0.0:
            mkt_xg = float(imp_xg) * mins_share
            prop_w = (0.52 if books >= 4 else 0.42 if books >= 3 else 0.32) if pos_id >= 3 else 0.24
            match_xg = clamp(
                prop_w * mkt_xg + (1.0 - prop_w) * model_xg,
                0.0,
                fixture.lambda_for * 0.58 * mins_share,
            )
        if imp_xa is not None and float(imp_xa) >= 0.0 and pos_id >= 2:
            mkt_xa = float(imp_xa) * mins_share
            match_xa = clamp(
                0.40 * mkt_xa + 0.60 * model_xa,
                0.0,
                fixture.lambda_for * 0.50 * mins_share,
            )

    eff_goals = match_xg * POS_XG_CONVERSION[pos_id]
    eff_assists = match_xa * POS_XA_TO_FPL_ASSIST[pos_id]
    att_pts = eff_goals * GOAL_POINTS[pos_id] + eff_assists * 3.0
    goal_prob = clamp(1.0 - math.exp(-eff_goals), 0.0, 0.92)

    # 3. Clean Sheet points (+4 GKP/DEF, +1 MID)
    cs_exposure = 1.0 if pos_id == 1 else clamp(0.88 + 0.12 * mins_share, 0.88, 1.0)
    cs_prob_60 = clamp(fixture.cs_prob ** cs_exposure, 0.01, 0.82)
    if pos_id in (1, 2):
        cs_pts = 4.0 * p60 * cs_prob_60
    elif pos_id == 3:
        cs_pts = 1.0 * p60 * cs_prob_60
    else:
        cs_pts = 0.0

    # 4. Goals Conceded deduction (-1 per 2 goals conceded for GKP/DEF)
    if pos_id in (1, 2):
        ga_deduction = -(
            p60 * fixture.expected_ga_penalty * cs_exposure
            + p_short * expected_step_floor(fixture.lambda_against * 0.30, 2, 6)
        )
    else:
        ga_deduction = 0.0

    # 5. Calibrated 2026/27 DEFCON (+2 at >=10 DEF / >=12 MID,FWD) & GK Saves
    defcon_hit_prob = 0.0
    cond_save_pts = 0.0
    if pos_id == 1:
        save_scale = clamp(fixture.lambda_against / 1.38, 0.72, 1.42)
        cond_save_pts = expected_step_floor(rates.saves_90 * save_scale, 3, 12)
        short_save_pts = expected_step_floor(rates.saves_90 * save_scale * 0.30, 3, 8)
        defcon_or_saves_pts = p60 * cond_save_pts + p_short * short_save_pts
    else:
        def_thresh = 10 if pos_id == 2 else 12
        # Mild match-state workload adjustment (capped tightly so leaky teams don't explode!)
        workload = clamp(0.96 + 0.03 * fixture.lambda_against + (0.015 if not fixture.is_home else -0.01), 0.94, 1.04)
        cond_mu_dc = rates.defcon_90 * clamp(mins_share / max(0.35, p60 + 0.35 * p_short), 0.72, 1.0) * workload
        nb_tail = negbin_tail_at_least(cond_mu_dc, def_thresh, r=DEFCON_NB_R)
        # Blend 45% overdispersed NB + 55% Beta-shrunk empirical hit rate; cap strictly at 0.17 DEF / 0.12 MID
        # so flat DEFCON never systematically overrides easier fixtures, Clean Sheet odds, or attacking wingbacks!
        defcon_hit_prob = clamp(
            0.45 * nb_tail + 0.55 * rates.emp_defcon_hit_rate,
            0.0,
            0.17 if pos_id == 2 else (0.12 if pos_id == 3 else 0.05),
        )
        # Penalize DEFCON for porous teams getting thrashed (`lambda_against >= 1.50`)
        if pos_id == 2 and fixture.lambda_against >= 1.50:
            defcon_hit_prob *= clamp(1.0 - (fixture.lambda_against - 1.50) * 0.22, 0.72, 1.0)
        defcon_or_saves_pts = 2.0 * p60 * defcon_hit_prob

    # 6. Calibrated Expected Bonus (BPS) — Elite CS defenders & match winners earn real bonus!
    cond_denom = max(0.32, p60)
    cond_xg = clamp(eff_goals / cond_denom, 0.0, 2.2)
    cond_xa = clamp(eff_assists / cond_denom, 0.0, 1.8)
    win_bps_lift = 0.88 + 0.28 * fixture.win_prob
    cs_quality = clamp(
        (fixture.clean_win_prob + 0.75 * fixture.nil_nil_prob) / max(0.05, fixture.cs_prob),
        0.55,
        1.0,
    )

    if pos_id == 4:
        event_bonus = p60 * (1.72 * cond_xg + 0.65 * cond_xa) * win_bps_lift
    elif pos_id == 3:
        event_bonus = p60 * ((1.10 * cond_xg + 0.66 * cond_xa) * win_bps_lift + 0.18 * cs_prob_60 + 0.10 * defcon_hit_prob)
    elif pos_id == 2:
        # Proper CS bonus scaling: an Arsenal defender on 41% CS + 65% win earns ~0.35-0.55 bonus!
        event_bonus = p60 * (
            0.90 * cond_xg
            + 0.52 * cond_xa
            + 0.86 * cs_prob_60 * (0.55 + 0.45 * fixture.win_prob) * cs_quality
            + 0.18 * defcon_hit_prob * cs_prob_60
        )
    else:
        event_bonus = p60 * (
            0.64 * cs_prob_60 * cs_quality
            + 0.28 * cond_save_pts * (0.45 + 0.55 * cs_prob_60)
        )

    # Match-context scaled historical bonus
    hist_scale = (
        clamp(0.45 + 1.45 * cs_prob_60, 0.45, 1.35)
        if pos_id in (1, 2)
        else clamp((fixture.lambda_for / 1.38) ** 0.35, 0.65, 1.35)
    )
    hist_bonus = rates.bonus_90 * mins_share * hist_scale
    expected_bonus = clamp(0.78 * event_bonus + 0.22 * hist_bonus, 0.0, 2.15)

    # 7. Yellow card deduction (defenders facing heavy attacking pressure take more tactical fouls)
    card_load = clamp(0.90 + 0.16 * max(0.0, fixture.lambda_against - 1.0), 0.90, 1.28) if pos_id == 2 else 1.0
    card_deduction = -1.0 * rates.yellow_90 * mins_share * card_load

    bonus_net = expected_bonus + ga_deduction + card_deduction
    total = max(0.0, app_pts + att_pts + cs_pts + defcon_or_saves_pts + bonus_net)
    # Layer 1 stays 100% pure mathematical football xP (zero consensus distortion);
    # Layer 2 Elite Consensus (Buy Priority / Sell Priority / Protected Core) operates cleanly in MILP!
    _ = consensus

    return FixtureXpBreakdown(
        fixture_id=fixture.fixture_id,
        opponent_id=fixture.opponent_id,
        opponent_short=fixture.opponent_short,
        is_home=fixture.is_home,
        fdr=pos_fdr,
        is_green=pos_green,
        is_red=pos_red,
        cs_prob=round(cs_prob_60, 3),
        team_xg=fixture.lambda_for,
        expected_mins=xmins.expected_mins,
        rotation_risk=xmins.rotation_risk,
        congestion_flag=xmins.congestion_flag,
        xpts=round(total, 2),
        appearance_pts=round(app_pts, 2),
        attack_pts=round(att_pts, 2),
        cs_pts=round(cs_pts, 2),
        defcon_or_saves_pts=round(defcon_or_saves_pts, 2),
        bonus_net_pts=round(bonus_net, 2),
        expected_goals=round(eff_goals, 3),
        expected_assists=round(eff_assists, 3),
        goal_prob=round(goal_prob, 3),
    )


_RISK_ORDER = {"low": 0, "medium": 1, "high": 2}


def aggregate_gw_projection(
    player_id: int,
    gameweek_id: int,
    fixture_breakdowns: list[FixtureXpBreakdown],
) -> PlayerGwProjection:
    """Aggregates 0 (BGW), 1 (SGW), or 2+ (DGW) per-fixture projections into one GW row."""
    count = len(fixture_breakdowns)
    if count == 0:
        return PlayerGwProjection(
            player_id=player_id,
            gameweek_id=gameweek_id,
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
            is_red_fixture=True,  # Blank GW counts as a problem/red slot for WC/FH checks
            congestion_flag=False,
            opponents_json=[],
        )

    tot_xpts = sum(f.xpts for f in fixture_breakdowns)
    tot_mins = sum(f.expected_mins for f in fixture_breakdowns)
    tot_cs = sum(f.cs_prob for f in fixture_breakdowns)
    tot_xg = sum(f.expected_goals for f in fixture_breakdowns)
    tot_xa = sum(f.expected_assists for f in fixture_breakdowns)
    tot_dc = sum(f.defcon_or_saves_pts for f in fixture_breakdowns)
    tot_bon = sum(f.bonus_net_pts for f in fixture_breakdowns)

    # Exact probability of scoring >= 1 goal across all fixtures in the GW
    no_goal_prob = 1.0
    for f in fixture_breakdowns:
        no_goal_prob *= max(0.0, 1.0 - f.goal_prob)
    gw_goal_prob = clamp(1.0 - no_goal_prob, 0.0, 0.98)

    avg_fdr = round(sum(f.fdr for f in fixture_breakdowns) / count, 2)
    worst_risk = max((f.rotation_risk for f in fixture_breakdowns), key=lambda r: _RISK_ORDER.get(r, 0))
    any_congestion = any(f.congestion_flag for f in fixture_breakdowns)

    # Position-specific Green/Red fixture flags (attackers judged on opp defence/xG; defenders on CS!)
    is_green = count >= 2 or any(f.is_green for f in fixture_breakdowns)
    is_red = count == 1 and fixture_breakdowns[0].is_red

    opps = [
        {
            "fixtureId": f.fixture_id,
            "oppId": f.opponent_id,
            "oppShort": f.opponent_short,
            "isHome": f.is_home,
            "fdr": f.fdr,
            "csProb": f.cs_prob,
            "teamXg": f.team_xg,
            "xMins": f.expected_mins,
            "xP": f.xpts,
            "rotationRisk": f.rotation_risk,
            "congestion": f.congestion_flag,
        }
        for f in fixture_breakdowns
    ]

    return PlayerGwProjection(
        player_id=player_id,
        gameweek_id=gameweek_id,
        fixtures_count=count,
        xpts=round(tot_xpts, 2),
        expected_minutes=round(tot_mins, 1),
        avg_mins_per_fixture=round(tot_mins / count, 1),
        rotation_risk=worst_risk,
        cs_prob=round(tot_cs, 3),
        goal_prob=round(gw_goal_prob, 3),
        expected_goals=round(tot_xg, 3),
        expected_assists=round(tot_xa, 3),
        defcon_pts=round(tot_dc, 2),
        bonus_pts=round(tot_bon, 2),
        avg_fdr=avg_fdr,
        is_green_fixture=is_green,
        is_red_fixture=is_red,
        congestion_flag=any_congestion,
        opponents_json=opps,
    )
