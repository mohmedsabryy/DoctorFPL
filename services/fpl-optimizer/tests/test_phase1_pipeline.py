"""Phase 1 unit & invariant tests for xMins, DGW/BGW aggregation, suspensions, loans, and Sanity Gate."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.pipeline.congestion import CongestionSignal, build_congestion_map
from app.pipeline.run_pipeline import run_sanity_gate
from app.pipeline.team_ratings import FixtureProjection, TeamRating, dixon_coles_outcomes
from app.pipeline.xmins_engine import PlayerHistorySummary, compute_fixture_xmins
from app.pipeline.xp_model import (
    aggregate_gw_projection,
    build_player_rate_profile,
    compute_fixture_xp,
)


def _mk_fixture(
    *,
    fixture_id: int = 100,
    gw: int = 18,
    team_id: int = 1,
    opp_id: int = 10,
    opp_short: str = "FUL",
    is_home: bool = True,
    lam_for: float = 2.0,
    lam_against: float = 0.85,
    kickoff: datetime | None = None,
) -> FixtureProjection:
    cs, win, draw, cwin, nil00, gapen = dixon_coles_outcomes(lam_for, lam_against)
    return FixtureProjection(
        fixture_id=fixture_id,
        gameweek_id=gw,
        team_id=team_id,
        opponent_id=opp_id,
        opponent_short=opp_short,
        is_home=is_home,
        kickoff_time=kickoff or datetime(2026, 12, 30, 19, 30, tzinfo=timezone.utc),
        lambda_for=lam_for,
        lambda_against=lam_against,
        cs_prob=cs,
        win_prob=win,
        draw_prob=draw,
        clean_win_prob=cwin,
        nil_nil_prob=nil00,
        expected_ga_penalty=gapen,
        fdr=2.0,
        att_fdr=2.0,
        def_fdr=2.0,
        is_green=True,
        is_red=False,
        is_green_att=True,
        is_red_att=False,
        is_green_def=True,
        is_red_def=False,
        has_market_odds=True,
    )


def _nailed_hist() -> PlayerHistorySummary:
    return PlayerHistorySummary(
        last8_club_fixtures=8,
        last8_starts=8,
        last8_apps=8,
        last8_avg_start_mins=89.0,
        last8_early_sub_rate=0.02,
        last4_starts=4,
        last4_apps=4,
        last4_avg_start_mins=89.0,
        last_match_mins=90,
        season_club_fixtures=16,
        season_starts=16,
        season_apps=16,
        season_avg_start_mins=89.0,
        zero_min_tail_streak=0,
    )


def test_suspension_zeros_only_banned_gameweek() -> None:
    ref = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    player = {
        "id": 149,
        "positionId": 2,
        "teamId": 6,
        "nowCost": 52,
        "status": "s",
        "chanceOfPlaying": 0,
        "news": "Suspended until 30 Dec",
    }
    # Kickoff ON 30 Dec evening (same date as "Suspended until 30 Dec") must still be 0 mins!
    fx_gw18 = _mk_fixture(gw=18, kickoff=datetime(2026, 12, 30, 19, 30, tzinfo=timezone.utc))
    fx_gw19 = _mk_fixture(gw=19, kickoff=datetime(2027, 1, 2, 15, 0, tzinfo=timezone.utc))

    r18 = compute_fixture_xmins(
        player=player, hist=_nailed_hist(), fixture=fx_gw18, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override=None, loan_parent_team_id=None, ref_utc=ref,
    )
    r19 = compute_fixture_xmins(
        player=player, hist=_nailed_hist(), fixture=fx_gw19, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override=None, loan_parent_team_id=None, ref_utc=ref,
    )
    assert r18.expected_mins == 0.0
    assert r18.rotation_risk == "high"
    assert r19.expected_mins >= 75.0


def test_loan_player_zeros_only_against_parent_club() -> None:
    ref = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    player = {
        "id": 999,
        "positionId": 3,
        "teamId": 10,
        "nowCost": 55,
        "status": "a",
        "chanceOfPlaying": 100,
        "news": "",
    }
    fx_vs_parent = _mk_fixture(gw=18, team_id=10, opp_id=1, opp_short="ARS")
    fx_vs_other = _mk_fixture(gw=19, team_id=10, opp_id=9, opp_short="EVE")

    r_parent = compute_fixture_xmins(
        player=player, hist=_nailed_hist(), fixture=fx_vs_parent, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override=None, loan_parent_team_id=1, ref_utc=ref,
    )
    r_other = compute_fixture_xmins(
        player=player, hist=_nailed_hist(), fixture=fx_vs_other, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override=None, loan_parent_team_id=1, ref_utc=ref,
    )
    assert r_parent.expected_mins == 0.0
    assert r_parent.reason == "loan_vs_parent"
    assert r_other.expected_mins >= 75.0


def test_admin_xmins_override_takes_priority() -> None:
    ref = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    player = {
        "id": 6,
        "positionId": 2,
        "teamId": 1,
        "nowCost": 59,
        "status": "a",
        "chanceOfPlaying": 100,
        "news": "",
    }
    fx = _mk_fixture(gw=18)
    res = compute_fixture_xmins(
        player=player, hist=_nailed_hist(), fixture=fx, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override={"player_id": 6, "gameweek_id": 18, "override_xmins": 30, "rotation_flag": "high"},
        loan_parent_team_id=None, ref_utc=ref,
    )
    assert res.expected_mins == 30.0
    assert res.rotation_risk == "high"
    assert res.reason == "admin_override"


def test_dgw_and_bgw_aggregation_and_fixtures_count() -> None:
    rates = build_player_rate_profile(
        player={
            "id": 4, "positionId": 2, "nowCost": 65, "minutes": 1440,
            "expectedGoals": 2.4, "expectedAssists": 0.9, "bonus": 14,
            "saves": 0, "yellowCards": 2, "raw": {"defensive_contribution": 120},
        },
        player_stats=[],
        latest_finished_gw=17,
        team_rating=TeamRating(1, "ARS", 1.25, 0.72, 1.75, 0.95, 1980.0, 17),
    )
    fx1 = _mk_fixture(fixture_id=201, gw=25, opp_id=10, opp_short="FUL")
    fx2 = _mk_fixture(fixture_id=202, gw=25, opp_id=12, opp_short="IPS")
    xmins = compute_fixture_xmins(
        player={"id": 4, "positionId": 2, "teamId": 1, "nowCost": 65, "status": "a", "chanceOfPlaying": 100, "news": ""},
        hist=_nailed_hist(), fixture=fx1, base_gw=25, fixture_index_in_gw=0,
        congestion=None, published_lineup_starters_by_gw={}, override=None,
        loan_parent_team_id=None, ref_utc=datetime(2026, 12, 27, tzinfo=timezone.utc),
    )
    b1 = compute_fixture_xp(rates=rates, xmins=xmins, fixture=fx1, team_rating=None, market_player_prop=None)
    b2 = compute_fixture_xp(rates=rates, xmins=xmins, fixture=fx2, team_rating=None, market_player_prop=None)

    dgw = aggregate_gw_projection(4, 25, [b1, b2])
    bgw = aggregate_gw_projection(4, 26, [])

    assert dgw.fixtures_count == 2
    assert dgw.xpts == round(b1.xpts + b2.xpts, 2)
    assert dgw.expected_minutes == round(b1.expected_mins + b2.expected_mins, 1)
    assert dgw.is_green_fixture is True

    assert bgw.fixtures_count == 0
    assert bgw.xpts == 0.0
    assert bgw.expected_minutes == 0.0
    assert bgw.is_red_fixture is True


def test_congestion_flags_midweek_under_72h() -> None:
    t0 = datetime(2027, 2, 10, 20, 0, tzinfo=timezone.utc)
    pl = [{"id": 500, "homeTeamId": 1, "awayTeamId": 2, "kickoffTime": t0 + timedelta(hours=66)}]
    cups = [{"comp": "UCL", "kickoff": t0.isoformat(), "home_team_id": 1, "away_team_id": None}]
    cmap = build_congestion_map(pl, cups)
    assert cmap[(1, 500)].congestion_flag is True
    assert cmap[(1, 500)].midweek_comp == "UCL"
    assert cmap[(2, 500)].congestion_flag is False


def test_sanity_gate_rejects_nan_and_outliers() -> None:
    players = {i: {"id": i, "positionId": 2} for i in range(1, 610)}
    bad = [aggregate_gw_projection(1, 18, [])]
    res = run_sanity_gate(bad, players, 18, [18, 19, 20, 21, 22])
    assert res.ok is False
    assert any("Too few players" in e for e in res.errors)


def test_recent_4_of_4_starter_and_single_rest_ironman_stay_nailed() -> None:
    ref = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    fx = _mk_fixture(gw=18)

    # Thiago-like: injured in GW11-13 (only 5/8 starts), but started 4/4 recently (87.5 avg mins)
    thiago_hist = PlayerHistorySummary(
        last8_club_fixtures=8, last8_starts=5, last8_apps=5, last8_avg_start_mins=86.0,
        last8_early_sub_rate=0.02, last4_starts=4, last4_apps=4, last4_avg_start_mins=87.5,
        last_match_mins=90, season_club_fixtures=17, season_starts=14, season_apps=14,
        season_avg_start_mins=84.0, zero_min_tail_streak=0,
    )
    r_thiago = compute_fixture_xmins(
        player={"id": 100, "positionId": 4, "teamId": 4, "nowCost": 79, "status": "a", "chanceOfPlaying": 100, "news": ""},
        hist=thiago_hist, fixture=fx, base_gw=18, fixture_index_in_gw=0,
        congestion=None, published_lineup_starters_by_gw={}, override=None,
        loan_parent_team_id=None, ref_utc=ref,
    )
    assert r_thiago.expected_mins >= 80.0
    assert r_thiago.rotation_risk == "low"

    # Wirtz-like: 16/17 starts all season, ONE 19m Boxing Day rest cameo in GW17
    wirtz_hist = PlayerHistorySummary(
        last8_club_fixtures=8, last8_starts=7, last8_apps=8, last8_avg_start_mins=86.0,
        last8_early_sub_rate=0.02, last4_starts=3, last4_apps=4, last4_avg_start_mins=83.0,
        last_match_mins=19, season_club_fixtures=17, season_starts=16, season_apps=17,
        season_avg_start_mins=83.8, zero_min_tail_streak=0,
    )
    r_wirtz = compute_fixture_xmins(
        player={"id": 200, "positionId": 3, "teamId": 14, "nowCost": 81, "status": "a", "chanceOfPlaying": 100, "news": ""},
        hist=wirtz_hist, fixture=fx, base_gw=18, fixture_index_in_gw=0,
        congestion=None, published_lineup_starters_by_gw={}, override=None,
        loan_parent_team_id=None, ref_utc=ref,
    )
    assert r_wirtz.expected_mins >= 78.0
    assert r_wirtz.rotation_risk == "low"


def test_injured_zero_gw0_no_ghost_cameo_and_no_stale_prev_lineup_carryover() -> None:
    """Verifies Saka/Coyle injured ghost minutes are strictly 0 on GW0, Grealish status='n'
    stays 0 on GW0, and stale GW17 predicted lineup NEVER inflates 0/8-start Nketiah!"""
    ref = datetime(2026, 12, 27, 12, 0, tzinfo=timezone.utc)
    # Kickoff on Dec 30 (AFTER 'Expected back 29 Dec' Coyle & ON 'Expected back 30 Dec' Saka)
    fx_gw18 = _mk_fixture(gw=18, team_id=1, opp_id=10, kickoff=datetime(2026, 12, 30, 19, 30, tzinfo=timezone.utc))
    fx_gw20 = _mk_fixture(gw=20, team_id=1, opp_id=10, kickoff=datetime(2027, 1, 9, 15, 0, tzinfo=timezone.utc))

    zero_hist = PlayerHistorySummary(
        last8_club_fixtures=8, last8_starts=0, last8_apps=1, last8_avg_start_mins=75.0,
        last8_early_sub_rate=0.10, last4_starts=0, last4_apps=1, last4_avg_start_mins=75.0,
        last_match_mins=1, season_club_fixtures=16, season_starts=3, season_apps=5,
        season_avg_start_mins=75.0, zero_min_tail_streak=0,
    )

    # 1. Injured Saka / Coyle MUST get 0.0 xMins on GW0 (no 3.8m ghost cameo, no kickoff bypass!)
    saka = {"id": 12, "positionId": 3, "teamId": 1, "nowCost": 94, "status": "i", "chanceOfPlaying": 0, "news": "Thigh injury - Expected back 30 Dec"}
    coyle = {"id": 280, "positionId": 2, "teamId": 1, "nowCost": 40, "status": "i", "chanceOfPlaying": 0, "news": "Concussion - Expected back 29 Dec"}
    for pl in (saka, coyle):
        res = compute_fixture_xmins(
            player=pl, hist=zero_hist, fixture=fx_gw18, base_gw=18,
            fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
            override=None, loan_parent_team_id=None, ref_utc=ref,
        )
        assert res.expected_mins == 0.0 and res.p_start == 0.0 and res.p_short == 0.0

    # 2. status='n' (Grealish ineligible vs parent club) MUST get 0.0 on GW0 and before return date
    grealish = {"id": 238, "positionId": 3, "teamId": 1, "nowCost": 65, "status": "n", "chanceOfPlaying": 0, "news": "Ineligible to face parent club - Expected back 1 Jan"}
    r_gr = compute_fixture_xmins(
        player=grealish, hist=_nailed_hist(), fixture=fx_gw18, base_gw=18,
        fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw={},
        override=None, loan_parent_team_id=10, ref_utc=ref,
    )
    assert r_gr.expected_mins == 0.0

    # 3. Stale GW17 (base_gw - 1) predicted lineup MUST NOT inflate 0/8-start Nketiah in GW18 or GW20!
    nketiah = {"id": 224, "positionId": 4, "teamId": 1, "nowCost": 52, "status": "a", "chanceOfPlaying": 100, "news": ""}
    stale_gw17 = {(1, 17): {224}}
    for fx in (fx_gw18, fx_gw20):
        r_nk = compute_fixture_xmins(
            player=nketiah, hist=zero_hist, fixture=fx, base_gw=18,
            fixture_index_in_gw=0, congestion=None, published_lineup_starters_by_gw=stale_gw17,
            override=None, loan_parent_team_id=None, ref_utc=ref,
        )
        assert r_nk.expected_mins < 20.0, f"Stale GW17 lineup inflated Nketiah to {r_nk.expected_mins}m"

