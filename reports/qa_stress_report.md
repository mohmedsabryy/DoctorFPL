# Doctor Suggest QA & 100-Real-Team Live Stress Test Report

- **Generated (UTC):** `2026-12-27 16:03:28 UTC`
- **Active Live `player_xpts` Snapshot:** `v20261227_152001_b3c9` (`689` players, `GW18..GW23` weights `[1.0, 0.88, 0.76, 0.65, 0.54, 0.44]`)
- **Post-Fix Active Elite Buy-Eligible Pool:** **26 / 689** players (**GKP: 2, DEF: 6, MID: 13, FWD: 5** — up from starved 29 with top template stars unblocked & Top-1K bench/dumped players removed)
- **100-Real-Team Tier Distribution:** `Top 10k`: 25, `10k-100k`: 25, `100k-1M`: 25, `>1M Casual`: 25
- **Verdict Mix Across 100 Squads:** `use_free_transfers`: 57, `roll_for_flexibility`: 23, `hold_no_hit`: 9, `burn_guard_use_ft`: 8, `worth_the_hit`: 3
- **Overall QA Gate:** **100% PASS** (`26/26` assertions passed)

## 1. Regression & Edge-Case Assertions

| Category | Assertion | Result | Live Evidence |
| --- | --- | :---: | --- |
| Regression (Unblocked Stars) | Palmer (CHE) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=19.65, t1k_eo=14.0%, ln=-3806 |
| Regression (Unblocked Stars) | Wirtz (LIV) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=22.73, t1k_eo=76.7%, ln=-27558 |
| Regression (Unblocked Stars) | Groß (BHA) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=21.20, t1k_eo=87.7%, ln=-1186 |
| Regression (Unblocked Stars) | Szoboszlai (LIV) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=22.53, t1k_eo=14.9%, ln=-2921 |
| Regression (Anti-Inflation) | João Pedro (28m L4, 0/8 starts) xMins & hXP de-inflated (no stale GW17 ramp) | **PASS** | GW18 xM=31.6m (was 71.0m), hXP=11.82 (was 20.55) |
| Regression (Anti-Inflation) | Nketiah (1m L4, 0/8 starts) xMins & hXP crushed (no stale GW17 ramp) | **PASS** | GW18 xM=0.0m (was 62.7m), hXP=0.00 (was 15.30), in_wc=False |
| Regression (Availability) | Saka (st='i', cop=0) gets exact 0.0 GW18 xMins & blocked from normal + WC | **PASS** | GW18 xM=0.0m (was 3.8m), in_normal=False, in_wc=False |
| Regression (Availability) | Coyle (st='i', cop=0, Expected back 29 Dec) gets exact 0.0 GW18 xMins & blocked | **PASS** | GW18 xM=0.0m (was 31.1m), in_normal=False, in_wc=False |
| Regression (Loans / status='n') | Grealish (st='n', loan vs MCI) gets exact 0.0 GW18 xMins & blocked from buying | **PASS** | GW18 xM=0.0m, st=n, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Muharemović (LEE) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=True, dump=False, sp=0.17, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Silva (BOU) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=True, dump=True, sp=0.59, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Isak (LIV) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=False, dump=True, sp=1.36, in_normal=False, in_wc=False |
| Regression (World #1 Wildcard) | World #1 Wildcard contains ZERO dumped/benched/small-sample/injured bad buys | **PASS** | leaks=[], 6GW_xP=263.27, bank=£0.0m, solve=56.34ms |
| Edge Case (Max 3/Club) | Illegal 4-Brighton squad forced back to <=3 BHA via Hard Rule Validator | **PASS** | input_BHA=4 -> final_BHA=3, moves=1 |
| Edge Case (Selling Price) | selling_price > now_cost rejected loudly with ValueError | **PASS** | assert selling_price <= now_cost enforced |
| Edge Case (Selling Price) | £0.5m selling-price haircut with £0.0m bank maintains exact remaining_bank >= 0 | **PASS** | verdict=roll_for_flexibility, rem_bank=£0.0m, moves=0 |
| Edge Case (Forced Formation & Hit) | 4 injured starters (1 FT) -> legal XI & Hard Rule Validator PASS | **PASS** | verdict=use_free_transfers, moves=1, hits=0 (-0), form=3-4-3 |
| Edge Case (BGW/DGW) | 6-player GW18 BGW feasible & valid XI + GW19 BGW releases Protected Core hold bias | **PASS** | BGW verdict=emergency_hit, moves=3, GW19_BGW_hold_bias=0.0 |
| Edge Case (BGW/DGW) | Simulated ARS/CHE DGW solves cleanly with valid 2-5-5-3 & Hard Rule Validator PASS | **PASS** | DGW verdict=use_free_transfers, moves=['Vuskovic->Gabriel', 'Gibbs-White->Ødegaard'] |
| Edge Case (-4/-8 Hits & 25% Doubt) | 0 FT healthy World #1 holds (`hold_no_hit`, 0 hits) & Virgil (st='d', cop=25) recognized as broken starter | **PASS** | 0FT verdict=hold_no_hit, hits=0, Virgil_broken=True (st=d, cop=25, xM=15.5) |
| 100-Team Stress Test | Zero hard FPL rule violations across 100 real squads + 20 WC/FH rebuilds | **PASS** | stress_violations=0, edge_violations=0, total_solves=120 |
| 100-Team Stress Test | Zero buys of Joao Pedro / Nketiah / Saka / Coyle / Muharemovic / Silva / Isak / Grealish across 100 squads | **PASS** | bad_bought=[], benched_t1k_buys=0, dumped_buys=0 |
| Performance & Concurrency | Tuned HiGHS (mip_rel_gap=0.005, time_limit=0.45s) Avg & P95 < 200ms | **PASS** | all_120: avg=71.9ms, p95=156.9ms, max=206.8ms | normal_100: avg=74.3ms, p95=156.9ms |
| Performance & Concurrency | Repeat `/suggest` cache hits return in < 10ms (Avg & P95) via FastAPI | **PASS** | 30/30 HITs: http_avg=3.05ms, http_p95=4.00ms, http_max=4.05ms (server_solve_ms=0.31ms) |
| Performance & Concurrency | Asyncio vCPU semaphore handles 12-request deadline burst with 0 errors & non-starved /health | **PASS** | 12/12 HTTP 200 in 370.3ms total, max_concurrent=4, /health during burst=13.86ms |
| Admin Overrides Smoke Test | Hot-reload `blacklist` (Gomez) & `xmins_override=0` (Ajer) via POST /internal/reload without restart, then revert | **PASS** | Gomez buys: 5 -> 0 (reverted -> 5) | Ajer buys: 5 -> 0 (xM=0.0, xP=0.0) | cache_flushed=True | reload=4130.4ms, revert=2728.9ms |

## 2. Rule Violations Scorecard

Validated **127** live solves (`100` real squads normal transfers + `10` Wildcards + `10` Free Hits + `7` adversarial edge cases) through `validate_fpl_plan_hard`:

| Hard FPL Rule / Safety Guard | Solves Checked | Violations | Status |
| --- | ---: | ---: | :---: |
| Exact 15 Unique Players & 2-5-5-3 Quotas | 127 | **0** | **PASS** |
| Max 3 Players per Premier League Club | 127 | **0** | **PASS** |
| True FPL `selling_price <= now_cost` & `remaining_bank >= 0` | 127 | **0** | **PASS** |
| Legal Starting XI Formation (1-3..5-2..5-1..3), Bench GK & Valid C/VC | 127 | **0** | **PASS** |
| Exact Transfer Count & `-4` Hit Math | 127 | **0** | **PASS** |
| Zero Unavailable Incoming Buys (`status != 'a'` or `cop < 75`) | 127 | **0** | **PASS** |
| Zero `elite_dumping` Incoming Buys | 127 | **0** | **PASS** |
| Zero `benched_by_top1k` Incoming Buys | 127 | **0** | **PASS** |
| **TOTAL HARD RULE VIOLATIONS** | **127** | **0** | **PASS (0)** |

## 3. Performance, Caching & Concurrency Hardening

HiGHS params: `mip_rel_gap = 0.005`, `time_limit = 0.45s`, compact captain/bench LP + exact fast `k=1` solver + `asyncio.Semaphore(4)` + L1/L2 `/suggest` cache (`TTL = 1800s`).

| Metric | Value |
| --- | ---: |
| Total Cold MILP Solves Timed (100 Normal + 20 WC/FH) | `120` |
| Cold Average Solve Time (All 120 / 100 Normal) | **71.9 ms** / **74.3 ms** |
| Cold Median (P50) Solve Time | **66.2 ms** |
| Cold P95 Solve Time (All 120 / 100 Normal) | **156.9 ms** / **156.9 ms** |
| Cold Max Solve Time | **206.8 ms** |
| Repeat `/suggest` Cache HIT (30 squads via FastAPI HTTP) | Avg **3.05 ms** · P95 **4.00 ms** · Max **4.05 ms** (`solve_ms` avg **0.31 ms**) |
| 12-Request Concurrent Deadline Burst (`asyncio.Semaphore(4)`) | **12/12 HTTP 200** in `370.3 ms` · `/health` during burst: **13.86 ms** |
| Admin Override Hot-Reload (`POST /internal/reload`, no restart) | Gomez buys `5 -> 0 -> 5` · Ajer buys `5 -> 0` (`0.0m / 0.0 xP`) · reload `4130.4 ms` |
| Peak Traced Python RAM (`tracemalloc`, 10-squad sample) | **0.12 MB** |
| End-to-End Script Wall Time | `52.3 s` |

## 4. Top 20 Most Recommended BUYS (Across 100 Real Squads)

| player | team | price | times_bought | xMins | horizon_xP | t1k_eo |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Calvert-Lewin | LEE | £6.5m | 21 | 85.3 | 22.46 | 50.3% |
| Szoboszlai | LIV | £6.9m | 17 | 80.9 | 22.53 | 14.9% |
| N.Jackson | AVL | £7.0m | 16 | 75.4 | 21.53 | 30.1% |
| Ødegaard | ARS | £6.8m | 11 | 75.4 | 20.31 | 18.6% |
| Gabriel | ARS | £8.4m | 8 | 83.9 | 19.99 | 31.3% |
| Ajer | BRE | £4.7m | 5 | 78.5 | 13.90 | 15.8% |
| Gomez | BHA | £5.1m | 5 | 79.7 | 18.48 | 7.6% |
| Barnes | NEW | £6.6m | 4 | 80.5 | 20.27 | 35.0% |
| Wirtz | LIV | £8.1m | 4 | 77.2 | 22.73 | 76.7% |
| Jacquet | LIV | £5.3m | 3 | 83.9 | 16.21 | 41.2% |
| Raya | ARS | £6.2m | 3 | 86.9 | 15.90 | 30.1% |
| De Cuyper | BHA | £5.8m | 2 | 79.7 | 18.83 | 92.3% |
| Neto | CHE | £6.6m | 1 | 81.9 | 18.72 | 3.6% |
| Elvedi | LEE | £4.5m | 1 | 85.3 | 16.81 | 0.2% |
| Tzolakis | HUL | £4.7m | 1 | 86.9 | 15.54 | 0.3% |
| Groß | BHA | £6.4m | 1 | 85.3 | 21.20 | 87.7% |
| B.Fernandes | MUN | £11.7m | 1 | 83.9 | 24.40 | 26.5% |

## 5. Top 20 Most Recommended SELLS (Across 100 Real Squads)

| player | times_sold | main_reason |
| --- | ---: | --- |
| João Pedro (CHE) | 16 | `goal_threat_odds` (16/16) (status=d, cop=75) |
| Tavernier (BOU) | 15 | `starter_upgrade` (8/15) (dumped sp=1.80) |
| Barry (EVE) | 10 | `goal_threat_odds` (5/10) (dumped sp=0.00) |
| Gibbs-White (NFO) | 8 | `funding_enabler` (6/8) |
| Manzambi (AVL) | 7 | `fixture_swing` (6/7) |
| Evanilson (BOU) | 7 | `goal_threat_odds` (5/7) (dumped sp=1.80) |
| Vuskovic (BHA) | 6 | `funding_enabler` (3/6) (sp=0.14) |
| Verbruggen (BHA) | 4 | `clean_sheet_odds` (3/4) |
| Virgil (LIV) | 3 | `funding_enabler` (2/3) (status=d, cop=25, sp=0.20) |
| Hill (BOU) | 2 | `clean_sheet_odds` (1/2) (sp=0.20) |
| Dewsbury-Hall (EVE) | 2 | `fixture_swing` (2/2) |
| Van Hecke (TOT) | 2 | `clean_sheet_odds` (1/2) (dumped sp=1.02) |
| Calafiori (ARS) | 2 | `fixture_swing` (2/2) (dumped sp=1.40) |
| O.Dango (BRE) | 2 | `starter_upgrade` (1/2) |
| Konsa (ARS) | 2 | `elite_consensus_buy` (1/2) (sp=0.28) |
| Anderson (MCI) | 1 | `fixture_swing` (1/1) |
| Silva (BOU) | 1 | `clean_sheet_odds` (1/1) (dumped sp=0.59) |
| Iwobi (FUL) | 1 | `fixture_swing` (1/1) |
| Isak (LIV) | 1 | `funding_enabler` (1/1) (dumped sp=1.36) |
| Slater (HUL) | 1 | `starter_upgrade` (1/1) |

## 6. World #1 Wildcard 15-Man Squad (Before vs After)

**After Fixes (`v20261227_152001_b3c9`):** Formation `3-4-3` | Captain: `Haaland` | Vice: `Calvert-Lewin` | 6-GW Weighted xP: `263.27` | GW18 XI+C: `59.13` | Bank Left: `£0.0m` | Solve: `56.34 ms`

### After Fixes — New 15-Man Wildcard Squad

| Role | Player | Pos | Team | Price | GW18 xMins | GW18 xP | 6-GW xP | Top-1K EO | Status / Notes |
| :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| XI | **Raya** | GKP | ARS | £6.2m | 86.9 | 3.87 | **15.90** | 30.1% | Protected Core, Elite Eligible, bp=0.44 |
| XI | **Gabriel** | DEF | ARS | £8.4m | 83.9 | 4.86 | **19.99** | 31.3% | Protected Core, Elite Eligible, bp=0.90 |
| XI | **De Cuyper** | DEF | BHA | £5.8m | 79.7 | 3.94 | **18.83** | 92.3% | Protected Core, Elite Eligible, bp=1.21 |
| XI | **Ajer** | DEF | BRE | £4.7m | 78.5 | 3.63 | **13.90** | 15.8% | Protected Core, Elite Eligible, bp=0.72 |
| XI | **Barnes** | MID | NEW | £6.6m | 80.5 | 5.11 | **20.27** | 35.0% | Protected Core, Elite Eligible, bp=0.93 |
| XI | **Szoboszlai** | MID | LIV | £6.9m | 80.9 | 4.52 | **22.53** | 14.9% | Elite Eligible |
| XI | **Gibbs-White** | MID | NFO | £8.0m | 83.9 | 4.46 | **21.75** | 38.5% | Protected Core, Elite Eligible, bp=0.23 |
| XI | **Wirtz** | MID | LIV | £8.1m | 77.2 | 4.44 | **22.73** | 76.7% | Protected Core, Elite Eligible, bp=0.79 |
| XI (C) | **Haaland** | FWD | MCI | £15.9m | 85.3 | 7.06 | **27.72** | 188.6% | Protected Core, Elite Eligible, bp=0.93 |
| XI (VC) | **Calvert-Lewin** | FWD | LEE | £6.5m | 85.3 | 5.43 | **22.46** | 50.3% | Protected Core, Elite Eligible, bp=0.74 |
| XI | **N.Jackson** | FWD | AVL | £7.0m | 75.4 | 4.75 | **21.53** | 30.1% | Elite Eligible, bp=0.75 |
| BENCH | **Dubravka** | GKP | TOT | £3.8m | 0.0 | 0.00 | **0.00** | 0.0% | £3.8m Backup GK Fodder |
| BENCH | **Groß** | MID | BHA | £6.4m | 85.3 | 4.22 | **21.20** | 87.7% | Protected Core, Elite Eligible, bp=0.61 |
| BENCH | **Jacquet** | DEF | LIV | £5.3m | 83.9 | 2.86 | **16.21** | 41.2% | Protected Core, Elite Eligible, bp=0.78 |
| BENCH | **Branthwaite** | DEF | EVE | £5.5m | 83.9 | 2.55 | **12.63** | 1.2% | Elite Eligible, bp=0.09 |

### Before Fixes — Pre-Fix World #1 Wildcard Squad (from `reports/audit_report.md`)

| Role | Player | Pos | Team | Price | Pre-Fix Issue |
| :---: | --- | :---: | --- | ---: | --- |
| XI | Trafford | GKP | LEE | £5.2m | hXP=16.45, EO=8.2%, sp=0.27 (sold by Top 1K) |
| XI | Elvedi | DEF | LEE | £4.5m | hXP=17.62, EO=0.2%, el=0 (obscure) |
| XI | Silva | DEF | BOU | £5.3m | hXP=17.80, EO=24.6%, sp=0.59 (dumped/benched) |
| XI | De Cuyper | DEF | BHA | £5.8m | hXP=19.04, EO=92.3% |
| XI | B.Fernandes | MID | MUN | £11.7m | hXP=24.59, EO=26.5% |
| XI | Szoboszlai | MID | LIV | £6.9m | hXP=22.69, EO=14.9% |
| XI | Wirtz | MID | LIV | £8.1m | hXP=22.98, EO=76.7% |
| XI | Groß | MID | BHA | £6.4m | hXP=21.43, EO=87.7% |
| XI | Haaland | FWD | MCI | £15.9m | hXP=27.81, EO=188.6% |
| XI | Calvert-Lewin | FWD | LEE | £6.5m | hXP=22.78, EO=50.3% |
| XI | Isak | FWD | LIV | £9.1m | hXP=25.20, EO=5.4%, -62k DUMPED (sp=1.28) |
| BN | Kinsky | GKP | TOT | £4.5m | hXP=14.68, EO=10.3% |
| BN | White | DEF | ARS | £5.2m | hXP=16.85, EO=0.2%, 164m L4 (stale LU17) |
| BN | Hinshelwood | MID | BHA | £5.8m | hXP=20.06, EO=0.0%, 505m season (small sample) |
| BN | Hume | DEF | SUN | £4.2m | hXP=15.35, EO=0.8%, el=0 (obscure) |

## 7. Remaining Anomalies

- `Neto` (CHE, £6.6m) bought ×1 with low Top-1K EO `3.6%` (el=True, sMins=1296, xM0=81.9m)
- `Elvedi` (LEE, £4.5m) bought ×1 with low Top-1K EO `0.2%` (el=False, sMins=1298, xM0=85.3m)
- `Tzolakis` (HUL, £4.7m) bought ×1 with low Top-1K EO `0.3%` (el=False, sMins=1530, xM0=86.9m)
