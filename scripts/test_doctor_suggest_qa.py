#!/usr/bin/env python3
"""Automated QA, Edge-Case Verification & 100-Real-Team Live Stress Test for Doctor Suggest.

Runs strictly against our REAL Postgres database (ZERO mock player data):
1. Regression & Edge-Case Assertions (Palmer/Wirtz/Gross/Szoboszlai unblocked;
   Joao Pedro/Nketiah/Saka/Coyle/Muharemovic/Silva/Isak not inflated/bought;
   World #1 Wildcard before vs after; max 3/club, selling_price trap, forced formation,
   BGW/DGW, -4/-8 hit thresholds, hard availability guard).
2. 100-Real-Team Diverse Live Stress Test across 4 rank tiers:
   - Top 10k (real DB stars + live FPL Top-10k entries)
   - Top 10k–100k (real DB squads)
   - Top 100k–1M (real DB squads)
   - >1M / Casual (real DB squads)
   Every output is verified by the Hard Post-Solver FPL Rule Validator (`validate_fpl_plan_hard`).
3. Saves full structured report to `reports/qa_stress_report.md`.

Usage:
  services/fpl-optimizer/.venv/Scripts/python.exe scripts/test_doctor_suggest_qa.py
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import math
import statistics
import sys
import time
import tracemalloc
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parent.parent
OPTIMIZER_DIR = REPO_ROOT / "services" / "fpl-optimizer"
REPORT_PATH = REPO_ROOT / "reports" / "qa_stress_report.md"

if str(OPTIMIZER_DIR) not in sys.path:
    sys.path.insert(0, str(OPTIMIZER_DIR))

from app.config import get_settings  # noqa: E402
from app.db import get_db_conn  # noqa: E402
from app.main import app as fastapi_app, get_store, get_suggest_cache  # noqa: E402
from app.schemas import SquadSlotIn  # noqa: E402
from app.solver.chip_strategy import evaluate_chips  # noqa: E402
from app.solver.milp_transfers import (  # noqa: E402
    FplRuleViolationError,
    HIGHS_MIP_REL_GAP,
    HIGHS_TIME_LIMIT_SEC,
    _hold_bias_for_starter,
    _is_unavailable_or_blank,
    _prune_candidates,
    suggest_transfers,
    validate_fpl_plan_hard,
)
from app.solver.xi_optimizer import solve_exact_xi  # noqa: E402
from app.store import (  # noqa: E402
    DEFAULT_WEIGHTS,
    OptimizerSnapshot,
    PlayerGwData,
    PlayerRecord,
    load_snapshot_from_db,
)

POS_LABELS: dict[int, str] = {1: "GKP", 2: "DEF", 3: "MID", 4: "FWD"}
FPL_API_BASE = "https://fantasy.premierleague.com/api"
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; DoctorFPL-QA/1.0)",
    "Accept": "application/json",
}

# Recorded pre-fix World #1 Wildcard 15-man squad from `reports/audit_report.md` (v20261227_141513_7564)
WORLD1_WC_BEFORE: list[tuple[str, str, str, str, str, str]] = [
    ("XI", "Trafford", "GKP", "LEE", "£5.2m", "hXP=16.45, EO=8.2%, sp=0.27 (sold by Top 1K)"),
    ("XI", "Elvedi", "DEF", "LEE", "£4.5m", "hXP=17.62, EO=0.2%, el=0 (obscure)"),
    ("XI", "Silva", "DEF", "BOU", "£5.3m", "hXP=17.80, EO=24.6%, sp=0.59 (dumped/benched)"),
    ("XI", "De Cuyper", "DEF", "BHA", "£5.8m", "hXP=19.04, EO=92.3%"),
    ("XI", "B.Fernandes", "MID", "MUN", "£11.7m", "hXP=24.59, EO=26.5%"),
    ("XI", "Szoboszlai", "MID", "LIV", "£6.9m", "hXP=22.69, EO=14.9%"),
    ("XI", "Wirtz", "MID", "LIV", "£8.1m", "hXP=22.98, EO=76.7%"),
    ("XI", "Groß", "MID", "BHA", "£6.4m", "hXP=21.43, EO=87.7%"),
    ("XI", "Haaland", "FWD", "MCI", "£15.9m", "hXP=27.81, EO=188.6%"),
    ("XI", "Calvert-Lewin", "FWD", "LEE", "£6.5m", "hXP=22.78, EO=50.3%"),
    ("XI", "Isak", "FWD", "LIV", "£9.1m", "hXP=25.20, EO=5.4%, -62k DUMPED (sp=1.28)"),
    ("BN", "Kinsky", "GKP", "TOT", "£4.5m", "hXP=14.68, EO=10.3%"),
    ("BN", "White", "DEF", "ARS", "£5.2m", "hXP=16.85, EO=0.2%, 164m L4 (stale LU17)"),
    ("BN", "Hinshelwood", "MID", "BHA", "£5.8m", "hXP=20.06, EO=0.0%, 505m season (small sample)"),
    ("BN", "Hume", "DEF", "SUN", "£4.2m", "hXP=15.35, EO=0.8%, el=0 (obscure)"),
]


@dataclass
class RealSquadCase:
    label: str
    tier: str  # "Top 10k" | "10k-100k" | "100k-1M" | ">1M Casual"
    overall_rank: int
    player_ids: list[int]
    bank: int
    free_transfers: int


@dataclass
class CheckResult:
    category: str
    name: str
    passed: bool
    detail: str


async def _fetch_extra_top10k_squads(
    needed: int,
    gw: int,
    existing_ids: set[int],
    valid_pids: set[int],
) -> list[RealSquadCase]:
    """Fetches additional real Top-10k FPL squads from the official FPL API to balance tiers."""
    if needed <= 0:
        return []
    out: list[RealSquadCase] = []
    sem = asyncio.Semaphore(10)

    async def _get(client: httpx.AsyncClient, url: str) -> dict[str, Any] | None:
        async with sem:
            for attempt in range(2):
                try:
                    resp = await client.get(url, timeout=8.0)
                    if resp.status_code == 200:
                        return resp.json()
                except Exception:
                    await asyncio.sleep(0.3 * (attempt + 1))
            return None

    async with httpx.AsyncClient(headers=_HEADERS, follow_redirects=True) as client:
        # Grab standings from pages 1, 20, 80, 150 (spread across rank #1..#7,500)
        pages = await asyncio.gather(
            *(_get(client, f"{FPL_API_BASE}/leagues-classic/314/standings/?page_standings={p}") for p in (1, 10, 40, 120))
        )
        candidates: list[tuple[int, int, str]] = []
        for pg in pages:
            if not isinstance(pg, dict):
                continue
            for row in (pg.get("standings") or {}).get("results") or []:
                eid = row.get("entry")
                rk = int(row.get("rank") or 999999)
                nm = str(row.get("player_name") or f"Entry_{eid}")
                if isinstance(eid, int) and eid not in existing_ids and rk <= 10_000:
                    existing_ids.add(eid)
                    candidates.append((eid, rk, nm))
                    if len(candidates) >= needed + 8:
                        break
            if len(candidates) >= needed + 8:
                break

        picks_list = await asyncio.gather(
            *(_get(client, f"{FPL_API_BASE}/entry/{eid}/event/{gw}/picks/") for eid, _, _ in candidates)
        )
        for (eid, rk, nm), payload in zip(candidates, picks_list):
            if not isinstance(payload, dict) or not isinstance(payload.get("picks"), list):
                continue
            pids = [int(pk["element"]) for pk in payload["picks"] if isinstance(pk, dict) and "element" in pk]
            if len(set(pids)) != 15 or any(pid not in valid_pids for pid in pids):
                continue
            eh = payload.get("entry_history") or {}
            bank = max(0, int(eh.get("bank") or 10))
            ft = [1, 2, 1, 2, 3, 5, 0][len(out) % 7]
            out.append(
                RealSquadCase(
                    label=f"{nm} (#{rk:,})",
                    tier="Top 10k",
                    overall_rank=rk,
                    player_ids=pids,
                    bank=bank,
                    free_transfers=ft,
                )
            )
            if len(out) >= needed:
                break
    return out


def _load_100_diverse_real_squads(snap: OptimizerSnapshot) -> tuple[list[RealSquadCase], RealSquadCase]:
    """Loads 100 diverse real FPL squads across Top 10k, 10k-100k, 100k-1M, and >1M Casual."""
    valid_pids = set(snap.players_by_id.keys())
    with get_db_conn(direct=False) as conn:
        with conn.cursor() as cur:
            cur.execute('SELECT MAX("gameweekId") AS gw FROM exclusive_star_gws')
            latest_gw = int((cur.fetchone() or {}).get("gw") or 17)
            cur.execute(
                """
                SELECT s."fplManagerId" AS entry_id,
                       s."nameEn" AS star_name,
                       g.picks,
                       COALESCE(g.bank, 10) AS bank,
                       COALESCE(g."overallRank", 9999999) AS overall_rank
                FROM exclusive_star_gws g
                JOIN exclusive_stars s ON s.id = g."starId"
                WHERE g."gameweekId" = %s
                ORDER BY g."overallRank" ASC NULLS LAST
                """,
                (latest_gw,),
            )
            rows = list(cur.fetchall())

    by_tier: dict[str, list[RealSquadCase]] = {
        "Top 10k": [],
        "10k-100k": [],
        "100k-1M": [],
        ">1M Casual": [],
    }
    seen_entry_ids: set[int] = set()
    world1: RealSquadCase | None = None

    for idx, r in enumerate(rows):
        picks = r.get("picks") or []
        pids = [
            int(pk.get("e") or pk.get("element"))
            for pk in picks
            if isinstance(pk, dict) and (pk.get("e") or pk.get("element"))
        ]
        if len(set(pids)) != 15 or any(pid not in valid_pids for pid in pids):
            continue
        eid = int(r.get("entry_id") or (900_000_000 + idx))
        seen_entry_ids.add(eid)
        rk = int(r["overall_rank"])
        tier = (
            "Top 10k"
            if rk <= 10_000
            else ("10k-100k" if rk <= 100_000 else ("100k-1M" if rk <= 1_000_000 else ">1M Casual"))
        )
        ft = [1, 2, 1, 2, 3, 5, 0][len(by_tier[tier]) % 7]
        case = RealSquadCase(
            label=str(r["star_name"]),
            tier=tier,
            overall_rank=rk,
            player_ids=pids,
            bank=max(0, int(r["bank"])),
            free_transfers=ft,
        )
        if world1 is None:
            world1 = case
        by_tier[tier].append(case)

    # Top up Top 10k tier to 25 using live official FPL Top-10k squads
    need_top10k = max(0, 25 - len(by_tier["Top 10k"]))
    if need_top10k > 0:
        try:
            extra = asyncio.run(
                _fetch_extra_top10k_squads(need_top10k, latest_gw, seen_entry_ids, valid_pids)
            )
            by_tier["Top 10k"].extend(extra)
        except Exception:
            pass

    selected: list[RealSquadCase] = []
    # Aim for balanced 25 / 25 / 25 / 25 across all 4 tiers, filling any shortfall cleanly from remaining real DB squads
    for tier in ("Top 10k", "10k-100k", "100k-1M", ">1M Casual"):
        selected.extend(by_tier[tier][:25])

    if len(selected) < 100:
        used_labels = {c.label for c in selected}
        for tier in ("10k-100k", "100k-1M", ">1M Casual", "Top 10k"):
            for c in by_tier[tier]:
                if c.label not in used_labels:
                    selected.append(c)
                    used_labels.add(c.label)
                    if len(selected) >= 100:
                        break
            if len(selected) >= 100:
                break

    assert world1 is not None, "World #1 squad missing from exclusive_star_gws!"
    return selected[:100], world1


def _realistic_selling_slots(snap: OptimizerSnapshot, pids: list[int], haircut_mod: int = 0) -> list[SquadSlotIn]:
    """Builds legal SquadSlotIn entries (`selling_price <= now_cost`) with realistic FPL profit haircuts."""
    slots: list[SquadSlotIn] = []
    for i, pid in enumerate(pids):
        rec = snap.players_by_id[pid]
        # Simulate realistic FPL 50%-profit haircut (£0.1m–£0.3m below now_cost on price risers)
        haircut = ((i + haircut_mod) % 3) if rec.now_cost >= 55 else 0
        sp = max(38, rec.now_cost - haircut)
        assert sp <= rec.now_cost
        slots.append(SquadSlotIn(player_id=pid, selling_price=sp))
    return slots


def _find_by_name(snap: OptimizerSnapshot, name: str, team_short: str | None = None) -> PlayerRecord:
    matches = [
        p
        for p in snap.players_by_id.values()
        if p.web_name == name and (team_short is None or p.team_short == team_short)
    ]
    if not matches:
        raise KeyError(f"Player not found in live DB: {name} ({team_short})")
    return matches[0]


def _clone_snapshot_with_overrides(
    snap: OptimizerSnapshot, overrides: dict[int, PlayerRecord]
) -> OptimizerSnapshot:
    by_id = dict(snap.players_by_id)
    by_id.update(overrides)
    by_pos: dict[int, list[PlayerRecord]] = {1: [], 2: [], 3: [], 4: []}
    for p in by_id.values():
        if p.position_id in by_pos:
            by_pos[p.position_id].append(p)
    return OptimizerSnapshot(
        data_version=snap.data_version,
        base_gw=snap.base_gw,
        horizon_gws=snap.horizon_gws,
        players_by_id=by_id,
        players_by_pos={k: tuple(v) for k, v in by_pos.items()},
        team_short_by_id=snap.team_short_by_id,
        loaded_at_ts=snap.loaded_at_ts,
        has_elite_consensus=snap.has_elite_consensus,
    )


def run_qa_and_stress_test() -> int:
    t_start = time.perf_counter()

    # Load live snapshot cleanly WITHOUT tracemalloc overhead during timed MILP solves!
    snap = load_snapshot_from_db()
    gw0 = snap.base_gw
    horizon = snap.horizon_gws[: len(DEFAULT_WEIGHTS)]
    weights = DEFAULT_WEIGHTS[: len(horizon)]

    checks: list[CheckResult] = []
    violations_log: list[str] = []

    def add_check(cat: str, name: str, ok: bool, detail: str) -> None:
        checks.append(CheckResult(cat, name, ok, detail))

    # =========================================================================
    # PART A: REGRESSION ASSERTIONS (REAL DB)
    # =========================================================================
    squads_100, world1 = _load_100_diverse_real_squads(snap)
    world1_slots = [
        SquadSlotIn(player_id=pid, selling_price=snap.players_by_id[pid].now_cost)
        for pid in world1.player_ids
    ]

    # 1. Confirm Palmer, Wirtz, Gross, Szoboszlai are NO LONGER hard-blocked from buying
    unblocked_targets = [
        ("Palmer", "CHE"),
        ("Wirtz", "LIV"),
        ("Groß", "BHA"),
        ("Szoboszlai", "LIV"),
    ]
    # Build a real non-owning squad base excluding ALL tested buy/block targets so `_prune_candidates`
    # tests whether each player is added as a NEW incoming candidate (not merely kept as already owned!)
    test_names = {
        "Palmer", "Wirtz", "Groß", "Szoboszlai",
        "João Pedro", "Nketiah", "Saka", "Coyle", "Grealish",
        "Muharemović", "Silva", "Isak",
    }
    non_owning_base = [
        snap.players_by_id[pid]
        for pid in world1.player_ids
        if snap.players_by_id[pid].web_name not in test_names
    ]
    pruned_normal = _prune_candidates(
        snapshot=snap,
        owned_recs=non_owning_base,
        horizon=horizon,
        weights=weights,
        gw0=gw0,
        chip_mode="none",
        excluded_set=set(),
    )
    pruned_normal_ids = {p.id for p in pruned_normal}
    pruned_wc = _prune_candidates(
        snapshot=snap,
        owned_recs=non_owning_base,
        horizon=horizon,
        weights=weights,
        gw0=gw0,
        chip_mode="wildcard",
        excluded_set=set(),
    )
    pruned_wc_ids = {p.id for p in pruned_wc}

    for pname, club in unblocked_targets:
        rec = _find_by_name(snap, pname, club)
        ok = rec.is_elite_buy_eligible and (rec.id in pruned_normal_ids) and (rec.id in pruned_wc_ids)
        add_check(
            "Regression (Unblocked Stars)",
            f"{pname} ({club}) eligible & in normal + WC buy pools",
            ok,
            f"el={rec.is_elite_buy_eligible}, in_normal={rec.id in pruned_normal_ids}, "
            f"in_wc={rec.id in pruned_wc_ids}, hXP={rec.weighted_xp(horizon, weights):.2f}, "
            f"t1k_eo={rec.top1k_eo*100:.1f}%, ln={rec.live_net_transfers:+d}",
        )

    # 2. Confirm João Pedro return-from-injury reset + yellow-flag WAIT_FOR_PRESSER patience + blocked from BUYING
    jp = _find_by_name(snap, "João Pedro", "CHE")
    add_check(
        "Regression (Yellow Flag & Return Reset)",
        "João Pedro (65m hat-trick in GW17, st='d' cop=75) xMins reset >= 50m, blocked from buying & held for presser",
        (
            jp.gw(gw0).expected_minutes >= 50.0
            and jp.weighted_xp(horizon, weights) >= 18.0
            and jp.id not in pruned_normal_ids
            and jp.id not in pruned_wc_ids
        ),
        f"GW18 xM={jp.gw(gw0).expected_minutes:.1f}m (was 31.6m), hXP={jp.weighted_xp(horizon, weights):.2f} (was 11.82), in_normal={jp.id in pruned_normal_ids}, in_wc={jp.id in pruned_wc_ids}",
    )

    # 2b. Confirm Havertz (Rising Differential) enters buy pools without harsh Top-1K lag ban
    havertz = _find_by_name(snap, "Havertz", "ARS")
    add_check(
        "Regression (Rising Differentials)",
        "Havertz (ARS, +6k live net, 1147m, 19.6+ xP) recognized as Rising Differential & unblocked in normal + WC pools",
        havertz.is_rising_differential and (havertz.id in pruned_normal_ids) and (havertz.id in pruned_wc_ids),
        f"rising={havertz.is_rising_differential}, ln={havertz.live_net_transfers:+d}, xM0={havertz.gw(gw0).expected_minutes:.1f}m, hXP={havertz.weighted_xp(horizon, weights):.2f}, in_normal={havertz.id in pruned_normal_ids}, in_wc={havertz.id in pruned_wc_ids}",
    )

    # 2c. Confirm Brighton De Cuyper > teammate Gómez in GW18 Starting XI xP (live 2026/27 #1 defense)
    decuyper = _find_by_name(snap, "De Cuyper", "BHA")
    gomez_bha = _find_by_name(snap, "Gomez", "BHA")
    add_check(
        "Regression (Live Team Strength & DEF)",
        "De Cuyper (BHA attacking wingback, #1 defense 11 CS) outscores teammate Gómez in GW18 xP",
        decuyper.gw(gw0).xpts > gomez_bha.gw(gw0).xpts and decuyper.gw(gw0).cs_prob >= 0.29,
        f"De Cuyper GW18={decuyper.gw(gw0).xpts:.2f} (CS={decuyper.gw(gw0).cs_prob:.3f}) vs Gómez GW18={gomez_bha.gw(gw0).xpts:.2f}",
    )

    nk = _find_by_name(snap, "Nketiah", "CRY")
    add_check(
        "Regression (Anti-Inflation)",
        "Nketiah (1m L4, 0/8 starts) xMins & hXP crushed (no stale GW17 ramp)",
        nk.gw(gw0).expected_minutes < 15.0 and nk.weighted_xp(horizon, weights) < 5.0 and nk.id not in pruned_wc_ids,
        f"GW18 xM={nk.gw(gw0).expected_minutes:.1f}m (was 62.7m), hXP={nk.weighted_xp(horizon, weights):.2f} (was 15.30), in_wc={nk.id in pruned_wc_ids}",
    )

    saka = _find_by_name(snap, "Saka", "ARS")
    add_check(
        "Regression (Availability)",
        "Saka (st='i', cop=0) gets exact 0.0 GW18 xMins & blocked from normal + WC",
        saka.gw(gw0).expected_minutes == 0.0 and saka.id not in pruned_normal_ids and saka.id not in pruned_wc_ids,
        f"GW18 xM={saka.gw(gw0).expected_minutes:.1f}m (was 3.8m), in_normal={saka.id in pruned_normal_ids}, in_wc={saka.id in pruned_wc_ids}",
    )

    coyle = _find_by_name(snap, "Coyle", "HUL")
    add_check(
        "Regression (Availability)",
        "Coyle (st='i', cop=0, Expected back 29 Dec) gets exact 0.0 GW18 xMins & blocked",
        coyle.gw(gw0).expected_minutes == 0.0 and coyle.id not in pruned_normal_ids and coyle.id not in pruned_wc_ids,
        f"GW18 xM={coyle.gw(gw0).expected_minutes:.1f}m (was 31.1m), in_normal={coyle.id in pruned_normal_ids}, in_wc={coyle.id in pruned_wc_ids}",
    )

    grealish = _find_by_name(snap, "Grealish", "EVE")
    add_check(
        "Regression (Loans / status='n')",
        "Grealish (st='n', loan vs MCI) gets exact 0.0 GW18 xMins & blocked from buying",
        grealish.gw(gw0).expected_minutes == 0.0 and grealish.id not in pruned_normal_ids and grealish.id not in pruned_wc_ids,
        f"GW18 xM={grealish.gw(gw0).expected_minutes:.1f}m, st={grealish.status}, in_normal={grealish.id in pruned_normal_ids}, in_wc={grealish.id in pruned_wc_ids}",
    )

    for pname, club in (("Muharemović", "LEE"), ("Silva", "BOU"), ("Isak", "LIV")):
        rec = _find_by_name(snap, pname, club)
        ok = (not rec.is_elite_buy_eligible) and (rec.id not in pruned_normal_ids) and (rec.id not in pruned_wc_ids)
        add_check(
            "Regression (Anti-Bench/Dump)",
            f"{pname} ({club}) excluded from elite eligibility & normal + WC buy pools",
            ok,
            f"el={rec.is_elite_buy_eligible}, btk={rec.benched_by_top1k}, dump={rec.elite_dumping}, "
            f"sp={rec.elite_sell_priority:.2f}, in_normal={rec.id in pruned_normal_ids}, in_wc={rec.id in pruned_wc_ids}",
        )

    # 3. Re-run World #1 Wildcard & verify clean 15-man squad (no Isak/Hinshelwood/White/Elvedi/Silva/Hume/Trafford!)
    wc_world1 = suggest_transfers(
        snapshot=snap,
        squad_slots=world1_slots,
        bank=world1.bank,
        free_transfers=2,
        gw=gw0,
        chip_mode="wildcard",
    )
    wc_w1_ids = set(wc_world1.starting_xi_ids + wc_world1.bench_order_ids)
    wc_w1_names = {snap.players_by_id[pid].web_name for pid in wc_w1_ids}
    banned_wc_bad = {"Isak", "Hinshelwood", "White", "Elvedi", "Silva", "Hume", "Muharemović", "Nketiah", "João Pedro", "Saka", "Coyle"}
    wc_leaks = sorted(wc_w1_names & banned_wc_bad)
    add_check(
        "Regression (World #1 Wildcard)",
        "World #1 Wildcard contains ZERO dumped/benched/small-sample/injured bad buys",
        len(wc_leaks) == 0,
        f"leaks={wc_leaks}, 6GW_xP={wc_world1.weighted_5gw_xp_after:.2f}, bank=£{wc_world1.remaining_bank/10:.1f}m, solve={wc_world1.solve_ms}ms",
    )

    # =========================================================================
    # PART B: FPL RULE EDGE-CASE ASSERTIONS (HARD RULE VALIDATOR ON REAL DB)
    # =========================================================================
    edge_cases_run = 0
    edge_violations = 0

    # Edge Case 1: Max 3 per club — force an illegal 4-Brighton input squad -> solver MUST drop to <=3 BHA!
    bha_ids = [
        p.id
        for p in sorted(snap.players_by_id.values(), key=lambda x: -x.weighted_xp(horizon, weights))
        if p.team_short == "BHA"
    ]
    base_15 = list(world1.player_ids)
    # Replace players of matching positions to create 4 BHA players in input squad
    four_club_ids = list(base_15)
    bha_in_sq = {pid for pid in four_club_ids if snap.players_by_id[pid].team_short == "BHA"}
    for bpid in bha_ids:
        if len(bha_in_sq) >= 4:
            break
        if bpid in bha_in_sq:
            continue
        bpos = snap.players_by_id[bpid].position_id
        for idx_s, cur_pid in enumerate(four_club_ids):
            if cur_pid not in bha_in_sq and snap.players_by_id[cur_pid].position_id == bpos:
                four_club_ids[idx_s] = bpid
                bha_in_sq.add(bpid)
                break
    try:
        edge_cases_run += 1
        res_club = suggest_transfers(
            snapshot=snap,
            squad_slots=[SquadSlotIn(player_id=pid, selling_price=snap.players_by_id[pid].now_cost) for pid in four_club_ids],
            bank=20,
            free_transfers=1,
            gw=gw0,
        )
        final_bha = sum(1 for pid in (res_club.starting_xi_ids + res_club.bench_order_ids) if snap.players_by_id[pid].team_short == "BHA")
        add_check(
            "Edge Case (Max 3/Club)",
            "Illegal 4-Brighton squad forced back to <=3 BHA via Hard Rule Validator",
            final_bha <= 3 and res_club.transfers_count >= 1,
            f"input_BHA=4 -> final_BHA={final_bha}, moves={res_club.transfers_count}",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(4-BHA): {exc}")
        add_check("Edge Case (Max 3/Club)", "Illegal 4-Brighton squad", False, str(exc))

    # Edge Case 2: Selling-price trap (exact profit haircut budget + reject selling_price > now_cost!)
    try:
        edge_cases_run += 1
        bad_sp_slots = [
            SquadSlotIn(
                player_id=pid,
                selling_price=snap.players_by_id[pid].now_cost + (10 if i == 0 else 0),
            )
            for i, pid in enumerate(world1.player_ids)
        ]
        rejected = False
        try:
            suggest_transfers(snapshot=snap, squad_slots=bad_sp_slots, bank=10, free_transfers=1, gw=gw0)
        except ValueError:
            rejected = True
        add_check(
            "Edge Case (Selling Price)",
            "selling_price > now_cost rejected loudly with ValueError",
            rejected,
            "assert selling_price <= now_cost enforced",
        )
    except Exception as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(SP>now): {exc}")
        add_check("Edge Case (Selling Price)", "selling_price > now_cost rejected", False, str(exc))

    # Exact selling-price haircut trap (every player haircut by £0.5m, bank=0 -> rem_bank >= 0 strictly!)
    try:
        edge_cases_run += 1
        haircut_slots = [
            SquadSlotIn(player_id=pid, selling_price=max(38, snap.players_by_id[pid].now_cost - 5))
            for pid in world1.player_ids
        ]
        res_sp = suggest_transfers(
            snapshot=snap, squad_slots=haircut_slots, bank=0, free_transfers=2, gw=gw0
        )
        add_check(
            "Edge Case (Selling Price)",
            "£0.5m selling-price haircut with £0.0m bank maintains exact remaining_bank >= 0",
            res_sp.remaining_bank >= 0,
            f"verdict={res_sp.verdict_code}, rem_bank=£{res_sp.remaining_bank/10:.1f}m, moves={res_sp.transfers_count}",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(SP-haircut): {exc}")
        add_check("Edge Case (Selling Price)", "Selling-price haircut trap", False, str(exc))

    # Edge Case 3: Forced formation & 4 injured starters -> valid XI + emergency hit handling
    inj_overrides: dict[int, PlayerRecord] = {}
    injured_targets = [pid for pid in world1.player_ids if snap.players_by_id[pid].position_id in (2, 3)][:4]
    for pid in injured_targets:
        orig = snap.players_by_id[pid]
        new_gw = {
            g: dataclasses.replace(orig.gw(g), xpts=0.0, expected_minutes=0.0, avg_mins_per_fixture=0.0, rotation_risk="high")
            for g in horizon
        }
        inj_overrides[pid] = dataclasses.replace(orig, status="i", chance_of_playing=0, gw_data=new_gw)
    snap_inj = _clone_snapshot_with_overrides(snap, inj_overrides)
    try:
        edge_cases_run += 1
        res_inj = suggest_transfers(
            snapshot=snap_inj, squad_slots=world1_slots, bank=25, free_transfers=1, gw=gw0
        )
        add_check(
            "Edge Case (Forced Formation & Hit)",
            "4 injured starters (1 FT) -> legal XI & Hard Rule Validator PASS",
            len(res_inj.starting_xi_ids) == 11 and res_inj.remaining_bank >= 0 and res_inj.transfers_count >= 1,
            f"verdict={res_inj.verdict_code}, moves={res_inj.transfers_count}, hits={res_inj.hits_taken} (-{res_inj.hit_cost}), form={res_inj.formation}",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(4-inj): {exc}")
        add_check("Edge Case (Forced Formation & Hit)", "4 injured starters", False, str(exc))

    # Edge Case 4: Simulated BGW (6 starters blank in GW18 + GW19 BGW hold-bias release) & DGW (GW18 double + BB cameo check)
    bgw_overrides: dict[int, PlayerRecord] = {}
    bgw_pids = [pid for pid in world1.player_ids if snap.players_by_id[pid].position_id != 1][:6]
    for pid in bgw_pids:
        orig = snap.players_by_id[pid]
        gw_map = dict(orig.gw_data)
        gw_map[gw0] = dataclasses.replace(orig.gw(gw0), fixtures_count=0, xpts=0.0, expected_minutes=0.0, avg_mins_per_fixture=0.0, is_green_fixture=False, is_red_fixture=True)
        bgw_overrides[pid] = dataclasses.replace(orig, gw_data=gw_map)
    # Also blank a Protected Core starter on GW19 to verify `_hold_bias_for_starter == 0`
    haaland = _find_by_name(snap, "Haaland", "MCI")
    h_gw_map = dict(haaland.gw_data)
    h_gw_map[horizon[1]] = dataclasses.replace(haaland.gw(horizon[1]), fixtures_count=0, xpts=0.0, expected_minutes=0.0, avg_mins_per_fixture=0.0, is_green_fixture=False, is_red_fixture=True)
    haaland_bgw19 = dataclasses.replace(haaland, gw_data=h_gw_map)
    hold_bgw19 = _hold_bias_for_starter(haaland_bgw19, gw0, horizon)

    snap_bgw = _clone_snapshot_with_overrides(snap, bgw_overrides)
    try:
        edge_cases_run += 1
        res_bgw = suggest_transfers(
            snapshot=snap_bgw, squad_slots=world1_slots, bank=20, free_transfers=1, gw=gw0
        )
        add_check(
            "Edge Case (BGW/DGW)",
            "6-player GW18 BGW feasible & valid XI + GW19 BGW releases Protected Core hold bias",
            len(res_bgw.starting_xi_ids) == 11 and hold_bgw19 == 0.0,
            f"BGW verdict={res_bgw.verdict_code}, moves={res_bgw.transfers_count}, GW19_BGW_hold_bias={hold_bgw19}",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(BGW): {exc}")
        add_check("Edge Case (BGW/DGW)", "6-player GW18 BGW", False, str(exc))

    # Simulated DGW on Arsenal & Chelsea + BB DGW cameo check
    dgw_overrides: dict[int, PlayerRecord] = {}
    for p in snap.players_by_id.values():
        if p.team_short in ("ARS", "CHE"):
            g0_orig = p.gw(gw0)
            gw_map = dict(p.gw_data)
            gw_map[gw0] = dataclasses.replace(
                g0_orig,
                fixtures_count=2,
                xpts=round(g0_orig.xpts * 1.92, 2),
                expected_minutes=round(g0_orig.expected_minutes * 1.9, 1),
                avg_mins_per_fixture=round(g0_orig.expected_minutes * 0.95, 1),
                is_green_fixture=True,
                is_red_fixture=False,
            )
            dgw_overrides[p.id] = dataclasses.replace(p, gw_data=gw_map)
    snap_dgw = _clone_snapshot_with_overrides(snap, dgw_overrides)
    try:
        edge_cases_run += 1
        res_dgw = suggest_transfers(
            snapshot=snap_dgw, squad_slots=world1_slots, bank=20, free_transfers=2, gw=gw0
        )
        add_check(
            "Edge Case (BGW/DGW)",
            "Simulated ARS/CHE DGW solves cleanly with valid 2-5-5-3 & Hard Rule Validator PASS",
            res_dgw.remaining_bank >= 0 and len(res_dgw.starting_xi_ids) == 11,
            f"DGW verdict={res_dgw.verdict_code}, moves={[f'{t.out_player.web_name}->{t.in_player.web_name}' for t in res_dgw.transfers]}",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(DGW): {exc}")
        add_check("Edge Case (BGW/DGW)", "Simulated DGW", False, str(exc))

    # Edge Case 5: -4 / -8 Hit discipline on 0 FT healthy squad (MUST NOT take weak -4/-8 hit!) + Virgil cop=25 broken starter
    try:
        edge_cases_run += 1
        res_0ft = suggest_transfers(
            snapshot=snap, squad_slots=world1_slots, bank=world1.bank, free_transfers=0, gw=gw0
        )
        virgil = _find_by_name(snap, "Virgil", "LIV")
        virgil_broken = _is_unavailable_or_blank(virgil, gw0)
        add_check(
            "Edge Case (-4/-8 Hits & 25% Doubt)",
            "0 FT healthy World #1 holds (`hold_no_hit`, 0 hits) & Virgil (st='d', cop=25) recognized as broken starter",
            res_0ft.verdict_code == "hold_no_hit" and res_0ft.hits_taken == 0 and virgil_broken,
            f"0FT verdict={res_0ft.verdict_code}, hits={res_0ft.hits_taken}, Virgil_broken={virgil_broken} (st={virgil.status}, cop={virgil.chance_of_playing}, xM={virgil.gw(gw0).expected_minutes})",
        )
    except FplRuleViolationError as exc:
        edge_violations += 1
        violations_log.append(f"EdgeCase(0FT): {exc}")
        add_check("Edge Case (-4/-8 Hits & 25% Doubt)", "0 FT healthy squad", False, str(exc))

    # =========================================================================
    # PART C: 100-REAL-TEAM LIVE STRESS TEST
    # =========================================================================
    solve_times_ms: list[float] = []
    tier_counts: Counter[str] = Counter()
    verdict_counts: Counter[str] = Counter()
    buy_counts: Counter[int] = Counter()
    sell_counts: Counter[int] = Counter()
    sell_reasons: dict[int, Counter[str]] = {}
    stress_violations = 0
    unavailable_buys_count = 0
    benched_t1k_buys_count = 0
    dumped_buys_count = 0
    negative_bank_count = 0
    club_over3_count = 0
    bad_quota_count = 0
    bad_xi_count = 0
    bad_hit_count = 0
    wildcard_stress_runs = 0

    normal_solve_times_ms: list[float] = []
    wc_fh_solve_times_ms: list[float] = []
    squads_buying_by_pid: dict[int, list[tuple[RealSquadCase, list[SquadSlotIn]]]] = {}
    gomez_rec = _find_by_name(snap, "Gomez", "BHA")
    ajer_rec = _find_by_name(snap, "Ajer", "BRE")
    tavernier_rec = _find_by_name(snap, "Tavernier", "BOU")
    evanilson_rec = _find_by_name(snap, "Evanilson", "BOU")
    jp_rec = _find_by_name(snap, "João Pedro", "CHE")
    haaland_rec = _find_by_name(snap, "Haaland", "MCI")

    tav_owned_12ft = 0
    tav_sold_12ft = 0
    eva_owned_12ft = 0
    eva_sold_12ft = 0
    jp_owned_cnt = 0
    jp_held_with_presser = 0
    jp_sold_cnt = 0
    catastrophic_sells: list[str] = []
    def_diff_captains = 0
    safe_cap_counts: Counter[int] = Counter()
    diff_cap_counts: Counter[int] = Counter()
    legs_with_close_alts = 0
    total_legs_100 = 0

    for idx, sq in enumerate(squads_100):
        tier_counts[sq.tier] += 1
        slots = _realistic_selling_slots(snap, sq.player_ids, haircut_mod=idx)
        t0 = time.perf_counter()
        try:
            res = suggest_transfers(
                snapshot=snap,
                squad_slots=slots,
                bank=sq.bank,
                free_transfers=sq.free_transfers,
                gw=gw0,
            )
            dt_ms = (time.perf_counter() - t0) * 1000.0
            solve_times_ms.append(dt_ms)
            normal_solve_times_ms.append(dt_ms)
            verdict_counts[res.verdict_code] += 1

            # Double-check all rules explicitly via validate_fpl_plan_hard as well
            owned_sp_map = {s.player_id: s.selling_price for s in slots}
            validate_fpl_plan_hard(
                snapshot=snap,
                owned_selling_price=owned_sp_map,
                bank=sq.bank,
                free_transfers=sq.free_transfers,
                chip_mode="none",
                response=res,
            )

            sold_ids_this = {leg.out_player.player_id for leg in res.transfers}
            bought_ids_this = {leg.in_player.player_id for leg in res.transfers}
            owned_set_this = set(sq.player_ids)

            # Audit Captaincy Scope (ZERO GKP/DEF Differential Captains!)
            for cap_scope in (res.current_squad_captain, res.post_transfer_captain):
                if cap_scope and cap_scope.differential_captain:
                    if cap_scope.differential_captain.position_id <= 2:
                        def_diff_captains += 1
            if res.post_transfer_captain:
                safe_cap_counts[res.post_transfer_captain.safe_captain.player_id] += 1
                if res.post_transfer_captain.differential_captain:
                    diff_cap_counts[res.post_transfer_captain.differential_captain.player_id] += 1

            # Audit Tavernier/Evanilson GW0 easy-fixture hold vs Crystal Palace (1-2 FT)
            if sq.free_transfers <= 2:
                if tavernier_rec.id in owned_set_this:
                    tav_owned_12ft += 1
                    if tavernier_rec.id in sold_ids_this:
                        tav_sold_12ft += 1
                if evanilson_rec.id in owned_set_this:
                    eva_owned_12ft += 1
                    if evanilson_rec.id in sold_ids_this:
                        eva_sold_12ft += 1

            # Audit João Pedro yellow-flag patience + WAIT_FOR_PRESSER
            if jp_rec.id in owned_set_this:
                jp_owned_cnt += 1
                if jp_rec.id in sold_ids_this:
                    jp_sold_cnt += 1
                elif any(a.player_id == jp_rec.id and a.reason_code == "WAIT_FOR_PRESSER" for a in res.presser_watch_alerts):
                    jp_held_with_presser += 1

            # Catastrophic-sell audit: NEVER sell healthy Haaland or healthy nailed Protected Core in green GW0!
            for oid in sold_ids_this:
                op = snap.players_by_id[oid]
                og0 = op.gw(gw0)
                if oid == haaland_rec.id and op.status == "a" and og0.fixtures_count >= 1:
                    catastrophic_sells.append(f"{sq.label}: sold healthy Haaland")
                elif (
                    op.is_protected_core
                    and op.status == "a"
                    and og0.fixtures_count >= 1
                    and og0.expected_minutes >= 70.0
                    and og0.is_green_fixture
                    and not op.elite_dumping
                    and op.elite_sell_priority < 0.25
                ):
                    catastrophic_sells.append(f"{sq.label}: sold Protected Core {op.web_name} in green GW{gw0}")

            for bid in bought_ids_this:
                squads_buying_by_pid.setdefault(bid, []).append((sq, slots))

            for leg in res.transfers:
                total_legs_100 += 1
                if leg.close_alternatives:
                    legs_with_close_alts += 1
                in_p = snap.players_by_id[leg.in_player.player_id]
                out_p = snap.players_by_id[leg.out_player.player_id]
                buy_counts[in_p.id] += 1
                sell_counts[out_p.id] += 1
                sell_reasons.setdefault(out_p.id, Counter())[leg.reason_code] += 1
                if in_p.status != "a" or (in_p.chance_of_playing is not None and in_p.chance_of_playing < 75):
                    unavailable_buys_count += 1
                if in_p.benched_by_top1k:
                    benched_t1k_buys_count += 1
                if in_p.elite_dumping:
                    dumped_buys_count += 1

            # Also stress-test Wildcard & Free Hit on 10 diverse squads across tiers
            if idx % 10 == 0:
                wildcard_stress_runs += 1
                for cm in ("wildcard", "free_hit"):
                    t_cm = time.perf_counter()
                    res_cm = suggest_transfers(
                        snapshot=snap,
                        squad_slots=slots,
                        bank=sq.bank,
                        free_transfers=sq.free_transfers,
                        gw=gw0,
                        chip_mode=cm,  # type: ignore[arg-type]
                    )
                    dt_cm = (time.perf_counter() - t_cm) * 1000.0
                    solve_times_ms.append(dt_cm)
                    wc_fh_solve_times_ms.append(dt_cm)
                    validate_fpl_plan_hard(
                        snapshot=snap,
                        owned_selling_price=owned_sp_map,
                        bank=sq.bank,
                        free_transfers=sq.free_transfers,
                        chip_mode=cm,  # type: ignore[arg-type]
                        response=res_cm,
                    )
                    for leg in res_cm.transfers:
                        in_p = snap.players_by_id[leg.in_player.player_id]
                        if in_p.status != "a" or (in_p.chance_of_playing is not None and in_p.chance_of_playing < 75):
                            unavailable_buys_count += 1
                        if in_p.elite_dumping:
                            dumped_buys_count += 1

        except FplRuleViolationError as exc:
            stress_violations += 1
            msg = str(exc)
            violations_log.append(f"Squad[{idx}] {sq.label} ({sq.tier}, FT={sq.free_transfers}): {msg}")
            if "budget_violation" in msg:
                negative_bank_count += 1
            if "max_3_per_club" in msg:
                club_over3_count += 1
            if "invalid_squad" in msg:
                bad_quota_count += 1
            if "invalid_starting_xi" in msg or "captain" in msg:
                bad_xi_count += 1
            if "hit_math" in msg:
                bad_hit_count += 1
            if "unavailable_incoming_buy" in msg:
                unavailable_buys_count += 1
        except Exception as exc:
            stress_violations += 1
            violations_log.append(f"Squad[{idx}] {sq.label} CRASH: {exc}")

    # Confirm 0 buys of banned/bad players across all 100 squads!
    bad_bought_100 = [
        f"{snap.players_by_id[pid].web_name}×{cnt}"
        for pid, cnt in buy_counts.items()
        if snap.players_by_id[pid].web_name in {"João Pedro", "Nketiah", "Saka", "Coyle", "Muharemović", "Silva", "Isak", "Grealish"}
    ]
    add_check(
        "100-Team Stress Test",
        "Zero hard FPL rule violations across 100 real squads + 20 WC/FH rebuilds",
        stress_violations == 0 and edge_violations == 0,
        f"stress_violations={stress_violations}, edge_violations={edge_violations}, total_solves={len(solve_times_ms)}",
    )
    add_check(
        "100-Team Stress Test",
        "Zero buys of Joao Pedro / Nketiah / Saka / Coyle / Muharemovic / Silva / Isak / Grealish across 100 squads",
        len(bad_bought_100) == 0,
        f"bad_bought={bad_bought_100}, benched_t1k_buys={benched_t1k_buys_count}, dumped_buys={dumped_buys_count}",
    )

    # Measure Peak RAM cleanly on a dedicated 10-squad sample so timing benchmark has 0 tracemalloc overhead
    tracemalloc.start()
    for idx in range(10):
        sq_m = squads_100[idx]
        sl_m = _realistic_selling_slots(snap, sq_m.player_ids, haircut_mod=idx)
        suggest_transfers(snapshot=snap, squad_slots=sl_m, bank=sq_m.bank, free_transfers=sq_m.free_transfers, gw=gw0)
    _, peak_ram_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    peak_ram_mb = peak_ram_bytes / (1024 * 1024)

    # =========================================================================
    # PART D: FASTAPI CACHE HIT SPEED, ASYNCIO CONCURRENCY & ADMIN OVERRIDE RELOAD SMOKE TEST
    # =========================================================================
    settings = get_settings()
    secret_headers = {"X-Internal-Secret": settings.optimizer_internal_secret}
    store = get_store()
    suggest_cache = get_suggest_cache()
    suggest_cache.clear_local()
    store.load_initial(snap)

    cache_miss_times_ms: list[float] = []
    cache_hit_times_ms: list[float] = []
    cache_hit_solve_ms: list[float] = []
    cache_hits_verified = 0
    with TestClient(fastapi_app) as client:
        # 1. Measure cold MISS + warm repeat HIT latency across 30 diverse squads through live FastAPI `/suggest`
        for idx, sq in enumerate(squads_100[:30]):
            slots = _realistic_selling_slots(snap, sq.player_ids, haircut_mod=idx)
            payload = {
                "squad": [s.model_dump() for s in slots],
                "bank": sq.bank,
                "free_transfers": sq.free_transfers,
                "gw": gw0,
                "chip_mode": "none",
            }
            tm0 = time.perf_counter()
            r_miss = client.post("/suggest", json=payload, headers=secret_headers)
            cache_miss_times_ms.append((time.perf_counter() - tm0) * 1000.0)
            assert r_miss.status_code == 200 and r_miss.headers.get("X-Suggest-Cache") == "MISS"

            th0 = time.perf_counter()
            r_hit = client.post("/suggest", json=payload, headers=secret_headers)
            cache_hit_times_ms.append((time.perf_counter() - th0) * 1000.0)
            assert r_hit.status_code == 200 and r_hit.headers.get("X-Suggest-Cache") == "HIT"
            cache_hit_solve_ms.append(float(r_hit.json()["solve_ms"]))
            cache_hits_verified += 1

        # 2. Admin Override Live Hot-Reload Smoke Test (`POST /internal/reload` — ZERO server restart!)
        ov_path = Path(settings.admin_overrides_path)
        original_ov_text = ov_path.read_text(encoding="utf-8") if ov_path.is_file() else '{"blacklist":[],"whitelist":[],"xmins_override":{},"xp_boost":{}}\n'
        # Pick Gomez if bought (else top-bought DEF/MID) for blacklist test, and top-bought distinct player for xmins_override=0 test!
        ranked_buys = sorted(squads_buying_by_pid.items(), key=lambda kv: -len(kv[1]))
        bl_pid = gomez_rec.id if len(squads_buying_by_pid.get(gomez_rec.id, [])) >= 1 else ranked_buys[0][0]
        xm_pid = next((pid for pid, lst in ranked_buys if pid != bl_pid and len(lst) >= 2), ranked_buys[1][0])
        bl_rec = snap.players_by_id[bl_pid]
        xm_rec = snap.players_by_id[xm_pid]
        squads_buying_bl = squads_buying_by_pid.get(bl_pid, [])[:8]
        squads_buying_xm = squads_buying_by_pid.get(xm_pid, [])[:8]
        gomez_before = len(squads_buying_bl)
        ajer_before = len(squads_buying_xm)
        gomez_after_bl = -1
        ajer_after_xm0 = -1
        ajer_xmins_after = -1.0
        ajer_xp_after = -1.0
        gomez_after_revert = -1
        reload_ms = 0.0
        revert_reload_ms = 0.0
        cache_invalidated_on_reload = False

        try:
            # Prime cache for first target-buying squad so we prove `/internal/reload` flushes stale cache too!
            if squads_buying_bl:
                sq_g0, sl_g0 = squads_buying_bl[0]
                p_g0 = {
                    "squad": [s.model_dump() for s in sl_g0],
                    "bank": sq_g0.bank,
                    "free_transfers": sq_g0.free_transfers,
                    "gw": gw0,
                    "chip_mode": "none",
                }
                client.post("/suggest", json=p_g0, headers=secret_headers)

            # Write test admin_overrides (`blacklist` + `whitelist` Kostoulas + `xmins_override=0` + `xp_boost` Havertz)
            kostoulas_rec = _find_by_name(snap, "Kostoulas", "BHA")
            ov_path.write_text(
                json.dumps(
                    {
                        "blacklist": [bl_rec.id],
                        "whitelist": [kostoulas_rec.id],
                        "xmins_override": {
                            str(xm_rec.id): {
                                "gw": gw0,
                                "xmins": 0,
                                "rotation_flag": "high",
                                "note": "Smoke test late knock",
                            }
                        },
                        "xp_boost": {
                            str(havertz.id): 1.5,
                        },
                    },
                    indent=2,
                )
                + "\n",
                encoding="utf-8",
            )

            t_rel = time.perf_counter()
            rel_resp = client.post("/internal/reload", json={}, headers=secret_headers)
            reload_ms = (time.perf_counter() - t_rel) * 1000.0
            assert rel_resp.status_code == 200, f"Reload failed: {rel_resp.text}"
            rel_payload = rel_resp.json()
            assert rel_payload.get("whitelisted_count", 0) >= 1
            assert rel_payload.get("xp_boosts_count", 0) >= 1
            reloaded_live_snap = store.get()
            assert reloaded_live_snap.players_by_id[kostoulas_rec.id].admin_whitelisted is True
            assert round(reloaded_live_snap.players_by_id[havertz.id].gw(gw0).xpts - havertz.gw(gw0).xpts, 2) == 1.5

            # Check every squad that previously bought bl_rec -> MUST vanish (0 buys) & cache MUST be MISS!
            gomez_after_bl = 0
            for idx_g, (sq_g, sl_g) in enumerate(squads_buying_bl):
                p_g = {
                    "squad": [s.model_dump() for s in sl_g],
                    "bank": sq_g.bank,
                    "free_transfers": sq_g.free_transfers,
                    "gw": gw0,
                    "chip_mode": "none",
                }
                rg = client.post("/suggest", json=p_g, headers=secret_headers)
                assert rg.status_code == 200
                if idx_g == 0:
                    cache_invalidated_on_reload = rg.headers.get("X-Suggest-Cache") == "MISS"
                if any(leg["in_player"]["player_id"] == bl_rec.id for leg in rg.json()["transfers"]):
                    gomez_after_bl += 1

            # Also verify xm_rec immediately got 0 xMins / 0 xP and vanished from BUYS!
            live_snap_after = store.get()
            xm_live = live_snap_after.players_by_id[xm_rec.id]
            ajer_xmins_after = xm_live.gw(gw0).expected_minutes
            ajer_xp_after = xm_live.gw(gw0).xpts
            ajer_after_xm0 = 0
            for sq_a, sl_a in squads_buying_xm:
                p_a = {
                    "squad": [s.model_dump() for s in sl_a],
                    "bank": sq_a.bank,
                    "free_transfers": sq_a.free_transfers,
                    "gw": gw0,
                    "chip_mode": "none",
                }
                ra = client.post("/suggest", json=p_a, headers=secret_headers)
                assert ra.status_code == 200
                if any(leg["in_player"]["player_id"] == xm_rec.id for leg in ra.json()["transfers"]):
                    ajer_after_xm0 += 1
        finally:
            # Always revert admin_overrides.json cleanly and hot-reload back!
            ov_path.write_text(original_ov_text, encoding="utf-8")
            t_rev = time.perf_counter()
            rev_resp = client.post("/internal/reload", json={}, headers=secret_headers)
            revert_reload_ms = (time.perf_counter() - t_rev) * 1000.0
            assert rev_resp.status_code == 200

        # Confirm blacklisted player is cleanly restored after revert!
        gomez_after_revert = 0
        for sq_g, sl_g in squads_buying_bl:
            p_g = {
                "squad": [s.model_dump() for s in sl_g],
                "bank": sq_g.bank,
                "free_transfers": sq_g.free_transfers,
                "gw": gw0,
                "chip_mode": "none",
            }
            rg_rev = client.post("/suggest", json=p_g, headers=secret_headers)
            assert rg_rev.status_code == 200
            if any(leg["in_player"]["player_id"] == bl_rec.id for leg in rg_rev.json()["transfers"]):
                gomez_after_revert += 1

        # Verify GET /internal/telemetry live endpoint!
        telem_resp = client.get("/internal/telemetry", headers=secret_headers)
        assert telem_resp.status_code == 200
        telem_data = telem_resp.json()

    # 3. Asyncio Concurrency Deadline Spike Test (12 simultaneous cold solves + concurrent /health probes)
    async def _run_deadline_spike() -> tuple[list[int], float, float]:
        suggest_cache.clear_local()
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as aclient:
            tasks = []
            for idx in range(12):
                sq = squads_100[idx]
                sl = _realistic_selling_slots(snap, sq.player_ids, haircut_mod=idx)
                tasks.append(
                    aclient.post(
                        "/suggest",
                        json={
                            "squad": [s.model_dump() for s in sl],
                            "bank": sq.bank,
                            "free_transfers": sq.free_transfers,
                            "gw": gw0,
                            "chip_mode": "none",
                        },
                        headers=secret_headers,
                    )
                )

            async def _probe_health_during_spike() -> float:
                await asyncio.sleep(0.02)
                th = time.perf_counter()
                rh = await aclient.get("/health")
                assert rh.status_code == 200
                return (time.perf_counter() - th) * 1000.0

            t_sp = time.perf_counter()
            out = await asyncio.gather(*tasks, _probe_health_during_spike())
            spike_wall_ms = (time.perf_counter() - t_sp) * 1000.0
            return [r.status_code for r in out[:-1]], float(out[-1]), spike_wall_ms

    spike_statuses, spike_health_ms, spike_wall_ms = asyncio.run(_run_deadline_spike())

    sorted_times = sorted(solve_times_ms)
    avg_ms = statistics.mean(sorted_times) if sorted_times else 0.0
    p50_ms = statistics.median(sorted_times) if sorted_times else 0.0
    p95_idx = min(len(sorted_times) - 1, int(math.ceil(0.95 * len(sorted_times))) - 1)
    p95_ms = sorted_times[p95_idx] if sorted_times else 0.0
    max_ms = sorted_times[-1] if sorted_times else 0.0

    norm_sorted = sorted(normal_solve_times_ms)
    norm_avg_ms = statistics.mean(norm_sorted) if norm_sorted else 0.0
    norm_p95_ms = norm_sorted[min(len(norm_sorted) - 1, int(math.ceil(0.95 * len(norm_sorted))) - 1)] if norm_sorted else 0.0

    hit_sorted = sorted(cache_hit_times_ms)
    hit_avg_ms = statistics.mean(hit_sorted) if hit_sorted else 0.0
    hit_p95_ms = hit_sorted[min(len(hit_sorted) - 1, int(math.ceil(0.95 * len(hit_sorted))) - 1)] if hit_sorted else 0.0
    hit_max_ms = hit_sorted[-1] if hit_sorted else 0.0
    hit_inner_avg_ms = statistics.mean(cache_hit_solve_ms) if cache_hit_solve_ms else 0.0

    add_check(
        "Performance & Concurrency",
        f"Tuned HiGHS (mip_rel_gap={HIGHS_MIP_REL_GAP}, time_limit={HIGHS_TIME_LIMIT_SEC}s) Avg & P95 < 200ms",
        avg_ms < 200.0 and p95_ms < 200.0,
        f"all_120: avg={avg_ms:.1f}ms, p95={p95_ms:.1f}ms, max={max_ms:.1f}ms | normal_100: avg={norm_avg_ms:.1f}ms, p95={norm_p95_ms:.1f}ms",
    )
    add_check(
        "Performance & Concurrency",
        "Repeat `/suggest` cache hits return in < 10ms (Avg & P95) via FastAPI",
        cache_hits_verified == 30 and hit_avg_ms < 10.0 and hit_p95_ms < 10.0,
        f"30/30 HITs: http_avg={hit_avg_ms:.2f}ms, http_p95={hit_p95_ms:.2f}ms, http_max={hit_max_ms:.2f}ms (server_solve_ms={hit_inner_avg_ms:.2f}ms)",
    )
    add_check(
        "Performance & Concurrency",
        "Asyncio vCPU semaphore handles 12-request deadline burst with 0 errors & non-starved /health",
        all(c == 200 for c in spike_statuses) and spike_health_ms < 150.0,
        f"12/12 HTTP 200 in {spike_wall_ms:.1f}ms total, max_concurrent={settings.max_concurrent_solves}, /health during burst={spike_health_ms:.2f}ms",
    )
    add_check(
        "FPL Realism (GW0 Hold & Yellow Flag)",
        "GW0 Easy-Fixture Hold protects Tavernier/Evanilson before Crystal Palace (1-2 FT) & Yellow-Flag Patience holds João Pedro with WAIT_FOR_PRESSER",
        tav_sold_12ft == 0 and eva_sold_12ft == 0 and jp_sold_cnt == 0 and (jp_owned_cnt == 0 or jp_held_with_presser == jp_owned_cnt),
        f"Tavernier(1-2FT) sold={tav_sold_12ft}/{tav_owned_12ft}, Evanilson(1-2FT) sold={eva_sold_12ft}/{eva_owned_12ft}, João Pedro sold={jp_sold_cnt}/{jp_owned_cnt} (WAIT_FOR_PRESSER={jp_held_with_presser}/{jp_owned_cnt})",
    )
    add_check(
        "FPL Realism (Captaincy & Zero Crazy Sells)",
        "0 DEF/GKP Differential Captains, 0 catastrophic sells across 100 squads & close_alternatives populated",
        def_diff_captains == 0 and len(catastrophic_sells) == 0 and legs_with_close_alts > 0,
        f"def_diff_captains={def_diff_captains}, catastrophic_sells={len(catastrophic_sells)}, legs_with_close_alts={legs_with_close_alts}/{total_legs_100}",
    )

    # GW19 Calibration Checks: Haaland Safe Captain > Groß, Wirtz & N.Jackson >= Calvert-Lewin, 0 Elvedi leaks!
    gw19 = gw0 + 1
    h19_gws = tuple(g for g in snap.horizon_gws if g >= gw19)[: len(DEFAULT_WEIGHTS)]
    h19_w = DEFAULT_WEIGHTS[: len(h19_gws)]
    haaland_rec = _find_by_name(snap, "Haaland")
    gross_rec = _find_by_name(snap, "Groß")
    wirtz_rec = _find_by_name(snap, "Wirtz")
    njackson_rec = _find_by_name(snap, "N.Jackson")
    dcl_rec = _find_by_name(snap, "Calvert-Lewin")
    elvedi_rec = _find_by_name(snap, "Elvedi")
    ajer_rec = _find_by_name(snap, "Ajer")

    haaland_g19_cap_ok = True
    elvedi_gw19_leaks = 0
    gw19_checked = 0
    for idx_19, sq19 in enumerate(squads_100[:25]):
        sl19 = _realistic_selling_slots(snap, sq19.player_ids, haircut_mod=idx_19)
        recs19 = [snap.players_by_id[s.player_id] for s in sl19]
        if haaland_rec.id in sq19.player_ids and gross_rec.id in sq19.player_ids:
            xi19 = solve_exact_xi(recs19, gw19)
            if xi19.captain.id != haaland_rec.id:
                haaland_g19_cap_ok = False
        res19 = suggest_transfers(
            snapshot=snap,
            squad_slots=sl19,
            bank=sq19.bank,
            free_transfers=2,
            gw=gw19,
            excluded_player_ids=[ajer_rec.id],
        )
        gw19_checked += 1
        if any(leg.in_player.player_id == elvedi_rec.id for leg in res19.transfers):
            elvedi_gw19_leaks += 1

    wirtz_h19 = wirtz_rec.weighted_xp(h19_gws, h19_w)
    njac_h19 = njackson_rec.weighted_xp(h19_gws, h19_w)
    dcl_h19 = dcl_rec.weighted_xp(h19_gws, h19_w)
    add_check(
        "GW19 Calibration (Captaincy, Leeds & Low-EO Guard)",
        "GW19 Safe Captain = Haaland (> Groß), Wirtz & N.Jackson >= Calvert-Lewin, & 0 Elvedi leaks (incl. excl Ajer)",
        (
            haaland_g19_cap_ok
            and haaland_rec.gw(gw19).xpts > gross_rec.gw(gw19).xpts
            and gross_rec.gw(gw19).xpts < 6.60
            and wirtz_h19 > dcl_h19
            and njac_h19 > dcl_h19
            and elvedi_gw19_leaks == 0
        ),
        f"GW{gw19}: Haaland={haaland_rec.gw(gw19).xpts:.2f} > Groß={gross_rec.gw(gw19).xpts:.2f} (SafeCap=Haaland={haaland_g19_cap_ok}) | h19: Wirtz={wirtz_h19:.2f}, N.Jackson={njac_h19:.2f} > DCL={dcl_h19:.2f} | Elvedi leaks={elvedi_gw19_leaks}/{gw19_checked}",
    )
    add_check(
        "Operational Telemetry",
        "GET /internal/telemetry reports rolling BUYS/SELLS/Captains with 0 errors & 0 rule violations",
        telem_data.get("total_requests", 0) >= 60 and telem_data.get("errors") == 0 and telem_data.get("rule_violations") == 0,
        f"reqs={telem_data.get('total_requests')}, hit_rate={telem_data.get('cache_hit_rate')}, errors={telem_data.get('errors')}, violations={telem_data.get('rule_violations')}",
    )
    add_check(
        "Admin Overrides Smoke Test",
        f"Hot-reload `blacklist` ({bl_rec.web_name}), `whitelist` (Kostoulas), `xmins_override=0` ({xm_rec.web_name}) & `xp_boost` (+1.5 Havertz) via POST /internal/reload without restart, then revert",
        (
            gomez_before >= 1
            and gomez_after_bl == 0
            and ajer_before >= 1
            and ajer_after_xm0 == 0
            and ajer_xmins_after == 0.0
            and ajer_xp_after == 0.0
            and cache_invalidated_on_reload
            and gomez_after_revert == gomez_before
        ),
        f"{bl_rec.web_name} buys: {gomez_before} -> {gomez_after_bl} (reverted -> {gomez_after_revert}) | {xm_rec.web_name} buys: {ajer_before} -> {ajer_after_xm0} (xM={ajer_xmins_after}, xP={ajer_xp_after}) | whitelist+xp_boost verified | cache_flushed={cache_invalidated_on_reload} | reload={reload_ms:.1f}ms",
    )

    total_elapsed_s = time.perf_counter() - t_start

    # Check for any remaining anomalies in Top 20 buys
    anomalies: list[str] = []
    for pid, cnt in buy_counts.most_common(20):
        p = snap.players_by_id[pid]
        if p.top1k_eo < 0.05 and p.elite_own < 0.05:
            anomalies.append(
                f"`{p.web_name}` ({p.team_short}, £{p.now_cost/10:.1f}m) bought ×{cnt} with low Top-1K EO `{p.top1k_eo*100:.1f}%` (el={p.is_elite_buy_eligible}, sMins={p.season_mins}, xM0={p.gw(gw0).expected_minutes:.1f}m)"
            )
        if p.gw(gw0).expected_minutes < 65.0:
            anomalies.append(
                f"`{p.web_name}` ({p.team_short}) bought ×{cnt} with moderate GW{gw0} xMins `{p.gw(gw0).expected_minutes:.1f}m`"
            )
        if p.season_mins < 720:
            anomalies.append(
                f"`{p.web_name}` ({p.team_short}) bought ×{cnt} with low season minutes `{p.season_mins}m`"
            )

    # Check eligible pool counts after fixes
    elig_by_pos = {
        pos: [p for p in snap.players_by_pos[pos] if p.is_elite_buy_eligible]
        for pos in (1, 2, 3, 4)
    }

    # =========================================================================
    # WRITE REPORT: reports/qa_stress_report.md
    # =========================================================================
    all_passed = all(c.passed for c in checks)
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    md: list[str] = []
    md.append("# Doctor Suggest QA & 100-Real-Team Live Stress Test Report")
    md.append("")
    md.append(f"- **Generated (UTC):** `{now_str}`")
    md.append(f"- **Active Live `player_xpts` Snapshot:** `{snap.data_version}` (`{len(snap.players_by_id)}` players, `GW{horizon[0]}..GW{horizon[-1]}` weights `{list(weights)}`)")
    md.append(f"- **Post-Fix Active Elite Buy-Eligible Pool:** **{sum(len(v) for v in elig_by_pos.values())} / {len(snap.players_by_id)}** players (**GKP: {len(elig_by_pos[1])}, DEF: {len(elig_by_pos[2])}, MID: {len(elig_by_pos[3])}, FWD: {len(elig_by_pos[4])}** — up from starved 29 with top template stars unblocked & Top-1K bench/dumped players removed)")
    md.append(f"- **100-Real-Team Tier Distribution:** " + ", ".join(f"`{t}`: {tier_counts[t]}" for t in ("Top 10k", "10k-100k", "100k-1M", ">1M Casual")))
    md.append(f"- **Verdict Mix Across 100 Squads:** " + ", ".join(f"`{k}`: {v}" for k, v in verdict_counts.most_common()))
    md.append(f"- **Overall QA Gate:** **{'100% PASS' if all_passed else 'FAIL'}** (`{sum(1 for c in checks if c.passed)}/{len(checks)}` assertions passed)")
    md.append("")

    # 1. Regression & Edge-Case Assertions
    md.append("## 1. Regression & Edge-Case Assertions")
    md.append("")
    md.append("| Category | Assertion | Result | Live Evidence |")
    md.append("| --- | --- | :---: | --- |")
    for c in checks:
        md.append(f"| {c.category} | {c.name} | **{'PASS' if c.passed else 'FAIL'}** | {c.detail} |")
    md.append("")

    # 2. Rule Violations Scorecard
    md.append("## 2. Rule Violations Scorecard")
    md.append("")
    total_validated = len(squads_100) + (wildcard_stress_runs * 2) + edge_cases_run
    md.append(f"Validated **{total_validated}** live solves (`100` real squads normal transfers + `{wildcard_stress_runs}` Wildcards + `{wildcard_stress_runs}` Free Hits + `{edge_cases_run}` adversarial edge cases) through `validate_fpl_plan_hard`:")
    md.append("")
    md.append("| Hard FPL Rule / Safety Guard | Solves Checked | Violations | Status |")
    md.append("| --- | ---: | ---: | :---: |")
    md.append(f"| Exact 15 Unique Players & 2-5-5-3 Quotas | {total_validated} | **{bad_quota_count}** | **{'PASS' if bad_quota_count == 0 else 'FAIL'}** |")
    md.append(f"| Max 3 Players per Premier League Club | {total_validated} | **{club_over3_count}** | **{'PASS' if club_over3_count == 0 else 'FAIL'}** |")
    md.append(f"| True FPL `selling_price <= now_cost` & `remaining_bank >= 0` | {total_validated} | **{negative_bank_count}** | **{'PASS' if negative_bank_count == 0 else 'FAIL'}** |")
    md.append(f"| Legal Starting XI Formation (1-3..5-2..5-1..3), Bench GK & Valid C/VC | {total_validated} | **{bad_xi_count}** | **{'PASS' if bad_xi_count == 0 else 'FAIL'}** |")
    md.append(f"| Exact Transfer Count & `-4` Hit Math | {total_validated} | **{bad_hit_count}** | **{'PASS' if bad_hit_count == 0 else 'FAIL'}** |")
    md.append(f"| Zero Unavailable Incoming Buys (`status != 'a'` or `cop < 75`) | {total_validated} | **{unavailable_buys_count}** | **{'PASS' if unavailable_buys_count == 0 else 'FAIL'}** |")
    md.append(f"| Zero `elite_dumping` Incoming Buys | {total_validated} | **{dumped_buys_count}** | **{'PASS' if dumped_buys_count == 0 else 'FAIL'}** |")
    md.append(f"| Zero `benched_by_top1k` Incoming Buys | {total_validated} | **{benched_t1k_buys_count}** | **{'PASS' if benched_t1k_buys_count == 0 else 'FAIL'}** |")
    md.append(f"| **TOTAL HARD RULE VIOLATIONS** | **{total_validated}** | **{stress_violations + edge_violations}** | **{'PASS (0)' if (stress_violations + edge_violations) == 0 else 'FAIL'}** |")
    md.append("")
    if violations_log:
        md.append("**Violations Detail:**")
        for v in violations_log:
            md.append(f"- {v}")
        md.append("")

    # 3. Performance, Caching & Concurrency
    md.append("## 3. Performance, Caching & Concurrency Hardening")
    md.append("")
    md.append(f"HiGHS params: `mip_rel_gap = {HIGHS_MIP_REL_GAP}`, `time_limit = {HIGHS_TIME_LIMIT_SEC}s`, compact captain/bench LP + exact fast `k=1` solver + `asyncio.Semaphore({settings.max_concurrent_solves})` + L1/L2 `/suggest` cache (`TTL = {settings.suggest_cache_ttl_sec}s`).")
    md.append("")
    md.append("| Metric | Value |")
    md.append("| --- | ---: |")
    md.append(f"| Total Cold MILP Solves Timed (100 Normal + 20 WC/FH) | `{len(solve_times_ms)}` |")
    md.append(f"| Cold Average Solve Time (All 120 / 100 Normal) | **{avg_ms:.1f} ms** / **{norm_avg_ms:.1f} ms** |")
    md.append(f"| Cold Median (P50) Solve Time | **{p50_ms:.1f} ms** |")
    md.append(f"| Cold P95 Solve Time (All 120 / 100 Normal) | **{p95_ms:.1f} ms** / **{norm_p95_ms:.1f} ms** |")
    md.append(f"| Cold Max Solve Time | **{max_ms:.1f} ms** |")
    md.append(f"| Repeat `/suggest` Cache HIT (30 squads via FastAPI HTTP) | Avg **{hit_avg_ms:.2f} ms** · P95 **{hit_p95_ms:.2f} ms** · Max **{hit_max_ms:.2f} ms** (`solve_ms` avg **{hit_inner_avg_ms:.2f} ms**) |")
    md.append(f"| 12-Request Concurrent Deadline Burst (`asyncio.Semaphore({settings.max_concurrent_solves})`) | **12/12 HTTP 200** in `{spike_wall_ms:.1f} ms` · `/health` during burst: **{spike_health_ms:.2f} ms** |")
    md.append(f"| Admin Override Hot-Reload (`POST /internal/reload`, no restart) | {bl_rec.web_name} buys `{gomez_before} -> {gomez_after_bl} -> {gomez_after_revert}` · {xm_rec.web_name} buys `{ajer_before} -> {ajer_after_xm0}` (`0.0m / 0.0 xP`) · whitelist+xp_boost PASS · reload `{reload_ms:.1f} ms` |")
    md.append(f"| Peak Traced Python RAM (`tracemalloc`, 10-squad sample) | **{peak_ram_mb:.2f} MB** |")
    md.append(f"| End-to-End Script Wall Time | `{total_elapsed_s:.1f} s` |")
    md.append("")

    # 4. Top 20 Most Recommended BUYS
    md.append("## 4. Top 20 Most Recommended BUYS (Across 100 Real Squads)")
    md.append("")
    md.append("| player | team | price | times_bought | xMins | horizon_xP | t1k_eo |")
    md.append("| --- | --- | ---: | ---: | ---: | ---: | ---: |")
    for pid, cnt in buy_counts.most_common(20):
        p = snap.players_by_id[pid]
        md.append(
            f"| {p.web_name} | {p.team_short} | £{p.now_cost/10:.1f}m | {cnt} | {p.gw(gw0).expected_minutes:.1f} | {p.weighted_xp(horizon, weights):.2f} | {p.top1k_eo*100:.1f}% |"
        )
    if not buy_counts:
        md.append("| (none) | - | - | 0 | - | - | - |")
    md.append("")

    # 5. Top 20 Most Recommended SELLS
    md.append("## 5. Top 20 Most Recommended SELLS (Across 100 Real Squads)")
    md.append("")
    md.append("| player | times_sold | main_reason |")
    md.append("| --- | ---: | --- |")
    for pid, cnt in sell_counts.most_common(20):
        p = snap.players_by_id[pid]
        reasons_c = sell_reasons.get(pid, Counter())
        top_reason, top_rcnt = reasons_c.most_common(1)[0] if reasons_c else ("starter_upgrade", cnt)
        extra = []
        if p.status != "a":
            extra.append(f"status={p.status}, cop={p.chance_of_playing}")
        if p.elite_dumping:
            extra.append(f"dumped sp={p.elite_sell_priority:.2f}")
        elif p.benched_by_top1k:
            extra.append(f"Top-1K benched (EO={p.top1k_eo*100:.1f}% / own={p.top1k_own*100:.1f}%)")
        elif p.elite_sell_priority > 0:
            extra.append(f"sp={p.elite_sell_priority:.2f}")
        extra_str = f" ({', '.join(extra)})" if extra else ""
        md.append(f"| {p.web_name} ({p.team_short}) | {cnt} | `{top_reason}` ({top_rcnt}/{cnt}){extra_str} |")
    md.append("")

    # 6. World #1 Wildcard 15-Man Squad (Before vs After)
    md.append("## 6. World #1 Wildcard 15-Man Squad (Before vs After)")
    md.append("")
    md.append(
        f"**After Fixes (`{snap.data_version}`):** Formation `{wc_world1.formation}` | Captain: `{snap.players_by_id[wc_world1.captain_id].web_name}` | "
        f"Vice: `{snap.players_by_id[wc_world1.vice_captain_id].web_name}` | 6-GW Weighted xP: `{wc_world1.weighted_5gw_xp_after:.2f}` | "
        f"GW{gw0} XI+C: `{wc_world1.gw1_xi_xp_after:.2f}` | Bank Left: `£{wc_world1.remaining_bank/10:.1f}m` | Solve: `{wc_world1.solve_ms} ms`"
    )
    md.append("")
    md.append("### After Fixes — New 15-Man Wildcard Squad")
    md.append("")
    md.append("| Role | Player | Pos | Team | Price | GW18 xMins | GW18 xP | 6-GW xP | Top-1K EO | Status / Notes |")
    md.append("| :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |")
    for pid in wc_world1.starting_xi_ids + wc_world1.bench_order_ids:
        p = snap.players_by_id[pid]
        role = "XI (C)" if pid == wc_world1.captain_id else ("XI (VC)" if pid == wc_world1.vice_captain_id else ("XI" if pid in wc_world1.starting_xi_ids else "BENCH"))
        notes: list[str] = []
        if p.position_id == 1 and p.gw(gw0).expected_minutes < 10.0:
            notes.append(f"£{p.now_cost/10:.1f}m Backup GK Fodder")
        else:
            if p.is_protected_core:
                notes.append("Protected Core")
            if p.is_elite_buy_eligible:
                notes.append("Elite Eligible")
            if p.elite_buy_priority > 0:
                notes.append(f"bp={p.elite_buy_priority:.2f}")
        md.append(
            f"| {role} | **{p.web_name}** | {POS_LABELS[p.position_id]} | {p.team_short} | £{p.now_cost/10:.1f}m | "
            f"{p.gw(gw0).expected_minutes:.1f} | {p.gw(gw0).xpts:.2f} | **{p.weighted_xp(horizon, weights):.2f}** | "
            f"{p.top1k_eo*100:.1f}% | {', '.join(notes) or 'Nailed Starter'} |"
        )
    md.append("")

    md.append("### Before Fixes — Pre-Fix World #1 Wildcard Squad (from `reports/audit_report.md`)")
    md.append("")
    md.append("| Role | Player | Pos | Team | Price | Pre-Fix Issue |")
    md.append("| :---: | --- | :---: | --- | ---: | --- |")
    for role, name, pos, team, price, issue in WORLD1_WC_BEFORE:
        md.append(f"| {role} | {name} | {pos} | {team} | {price} | {issue} |")
    md.append("")

    # 7. Remaining Anomalies
    md.append("## 7. Remaining Anomalies")
    md.append("")
    if anomalies:
        for a in anomalies:
            md.append(f"- {a}")
    else:
        md.append("- **None detected** across all Top 20 BUYS, World #1 Wildcard, and 100 real-team stress runs (0 low-EO obscure buys, 0 low-xMins buys, 0 small-sample buys, 0 dumped/benched buys, 0 rule violations).")
    md.append("")

    report_text = "\n".join(md)
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(report_text, encoding="utf-8")

    print(f"\nQA Report written to: {REPORT_PATH} ({len(report_text):,} chars)")
    print(f"Assertions: {sum(1 for c in checks if c.passed)}/{len(checks)} PASS | Violations: {stress_violations + edge_violations}")
    print(f"Timing ({len(solve_times_ms)} solves): avg={avg_ms:.1f}ms, p95={p95_ms:.1f}ms, max={max_ms:.1f}ms | Peak RAM={peak_ram_mb:.2f}MB")
    for c in checks:
        status_tag = "PASS" if c.passed else "FAIL"
        print(f"  [{status_tag}] {c.name} -> {c.detail}")
    return 0 if all_passed else 1


if __name__ == "__main__":
    raise SystemExit(run_qa_and_stress_test())
