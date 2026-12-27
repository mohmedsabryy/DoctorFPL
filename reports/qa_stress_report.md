# Doctor Suggest QA & 100-Real-Team Live Stress Test Report

- **Generated (UTC):** `2026-12-27 19:07:49 UTC`
- **Active Live `player_xpts` Snapshot:** `v20261227_190553_f394` (`689` players, `GW18..GW23` weights `[1.0, 0.88, 0.76, 0.65, 0.54, 0.44]`)
- **Post-Fix Active Elite Buy-Eligible Pool:** **24 / 689** players (**GKP: 2, DEF: 6, MID: 12, FWD: 4** — up from starved 29 with top template stars unblocked & Top-1K bench/dumped players removed)
- **100-Real-Team Tier Distribution:** `Top 10k`: 25, `10k-100k`: 25, `100k-1M`: 25, `>1M Casual`: 25
- **Verdict Mix Across 100 Squads:** `use_free_transfers`: 47, `roll_for_flexibility`: 33, `hold_no_hit`: 11, `burn_guard_use_ft`: 9
- **Overall QA Gate:** **100% PASS** (`32/32` assertions passed)

## 1. Regression & Edge-Case Assertions

| Category | Assertion | Result | Live Evidence |
| --- | --- | :---: | --- |
| Regression (Unblocked Stars) | Palmer (CHE) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=19.76, t1k_eo=14.0%, ln=-2338 |
| Regression (Unblocked Stars) | Wirtz (LIV) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=22.75, t1k_eo=76.7%, ln=-53869 |
| Regression (Unblocked Stars) | Groß (BHA) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=21.93, t1k_eo=87.7%, ln=-2496 |
| Regression (Unblocked Stars) | Szoboszlai (LIV) eligible & in normal + WC buy pools | **PASS** | el=True, in_normal=True, in_wc=True, hXP=22.02, t1k_eo=14.9%, ln=+1316 |
| Regression (Yellow Flag & Return Reset) | João Pedro (65m hat-trick in GW17, st='d' cop=75) xMins reset >= 50m, blocked from buying & held for presser | **PASS** | GW18 xM=56.7m (was 31.6m), hXP=21.92 (was 11.82), in_normal=False, in_wc=False |
| Regression (Rising Differentials) | Havertz (ARS, +6k live net, 1147m, 19.6+ xP) recognized as Rising Differential & unblocked in normal + WC pools | **PASS** | rising=True, ln=+6074, xM0=73.3m, hXP=20.07, in_normal=True, in_wc=True |
| Regression (Live Team Strength & DEF) | De Cuyper (BHA attacking wingback, #1 defense 11 CS) outscores teammate Gómez in GW18 xP | **PASS** | De Cuyper GW18=4.14 (CS=0.291) vs Gómez GW18=4.00 |
| Regression (Anti-Inflation) | Nketiah (1m L4, 0/8 starts) xMins & hXP crushed (no stale GW17 ramp) | **PASS** | GW18 xM=0.0m (was 62.7m), hXP=0.00 (was 15.30), in_wc=False |
| Regression (Availability) | Saka (st='i', cop=0) gets exact 0.0 GW18 xMins & blocked from normal + WC | **PASS** | GW18 xM=0.0m (was 3.8m), in_normal=False, in_wc=False |
| Regression (Availability) | Coyle (st='i', cop=0, Expected back 29 Dec) gets exact 0.0 GW18 xMins & blocked | **PASS** | GW18 xM=0.0m (was 31.1m), in_normal=False, in_wc=False |
| Regression (Loans / status='n') | Grealish (st='n', loan vs MCI) gets exact 0.0 GW18 xMins & blocked from buying | **PASS** | GW18 xM=0.0m, st=n, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Muharemović (LEE) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=True, dump=False, sp=0.17, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Silva (BOU) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=True, dump=True, sp=0.59, in_normal=False, in_wc=False |
| Regression (Anti-Bench/Dump) | Isak (LIV) excluded from elite eligibility & normal + WC buy pools | **PASS** | el=False, btk=False, dump=True, sp=1.36, in_normal=False, in_wc=False |
| Regression (World #1 Wildcard) | World #1 Wildcard contains ZERO dumped/benched/small-sample/injured bad buys | **PASS** | leaks=[], 6GW_xP=259.89, bank=£0.2m, solve=28.17ms |
| Edge Case (Max 3/Club) | Illegal 4-Brighton squad forced back to <=3 BHA via Hard Rule Validator | **PASS** | input_BHA=4 -> final_BHA=3, moves=1 |
| Edge Case (Selling Price) | selling_price > now_cost rejected loudly with ValueError | **PASS** | assert selling_price <= now_cost enforced |
| Edge Case (Selling Price) | £0.5m selling-price haircut with £0.0m bank maintains exact remaining_bank >= 0 | **PASS** | verdict=use_free_transfers, rem_bank=£0.0m, moves=2 |
| Edge Case (Forced Formation & Hit) | 4 injured starters (1 FT) -> legal XI & Hard Rule Validator PASS | **PASS** | verdict=use_free_transfers, moves=1, hits=0 (-0), form=3-4-3 |
| Edge Case (BGW/DGW) | 6-player GW18 BGW feasible & valid XI + GW19 BGW releases Protected Core hold bias | **PASS** | BGW verdict=emergency_hit, moves=2, GW19_BGW_hold_bias=0.0 |
| Edge Case (BGW/DGW) | Simulated ARS/CHE DGW solves cleanly with valid 2-5-5-3 & Hard Rule Validator PASS | **PASS** | DGW verdict=use_free_transfers, moves=['Silva->Gabriel', 'Gibbs-White->Ødegaard'] |
| Edge Case (-4/-8 Hits & 25% Doubt) | 0 FT healthy World #1 holds (`hold_no_hit`, 0 hits) & Virgil (st='d', cop=25) recognized as broken starter | **PASS** | 0FT verdict=hold_no_hit, hits=0, Virgil_broken=True (st=d, cop=25, xM=15.5) |
| 100-Team Stress Test | Zero hard FPL rule violations across 100 real squads + 20 WC/FH rebuilds | **PASS** | stress_violations=0, edge_violations=0, total_solves=120 |
| 100-Team Stress Test | Zero buys of Joao Pedro / Nketiah / Saka / Coyle / Muharemovic / Silva / Isak / Grealish across 100 squads | **PASS** | bad_bought=[], benched_t1k_buys=0, dumped_buys=0 |
| Performance & Concurrency | Tuned HiGHS (mip_rel_gap=0.005, time_limit=0.45s) Avg & P95 < 200ms | **PASS** | all_120: avg=58.3ms, p95=137.1ms, max=185.7ms | normal_100: avg=61.3ms, p95=142.6ms |
| Performance & Concurrency | Repeat `/suggest` cache hits return in < 10ms (Avg & P95) via FastAPI | **PASS** | 30/30 HITs: http_avg=2.95ms, http_p95=3.17ms, http_max=3.25ms (server_solve_ms=0.33ms) |
| Performance & Concurrency | Asyncio vCPU semaphore handles 12-request deadline burst with 0 errors & non-starved /health | **PASS** | 12/12 HTTP 200 in 332.4ms total, max_concurrent=4, /health during burst=70.28ms |
| FPL Realism (GW0 Hold & Yellow Flag) | GW0 Easy-Fixture Hold protects Tavernier/Evanilson before Crystal Palace (1-2 FT) & Yellow-Flag Patience holds João Pedro with WAIT_FOR_PRESSER | **PASS** | Tavernier(1-2FT) sold=0/21, Evanilson(1-2FT) sold=0/9, João Pedro sold=0/16 (WAIT_FOR_PRESSER=16/16) |
| FPL Realism (Captaincy & Zero Crazy Sells) | 0 DEF/GKP Differential Captains, 0 catastrophic sells across 100 squads & close_alternatives populated | **PASS** | def_diff_captains=0, catastrophic_sells=0, legs_with_close_alts=26/90 |
| GW19 Calibration (Captaincy, Leeds & Low-EO Guard) | GW19 Safe Captain = Haaland (> Groß), Wirtz & N.Jackson >= Calvert-Lewin, & 0 Elvedi leaks (incl. excl Ajer) | **PASS** | GW19: Haaland=6.56 > Groß=6.41 (SafeCap=Haaland=True) | h19: Wirtz=23.06, N.Jackson=21.08 > DCL=20.86 | Elvedi leaks=0/25 |
| Operational Telemetry | GET /internal/telemetry reports rolling BUYS/SELLS/Captains with 0 errors & 0 rule violations | **PASS** | reqs=85, hit_rate=0.3647, errors=0, violations=0 |
| Admin Overrides Smoke Test | Hot-reload `blacklist` (Gomez), `whitelist` (Kostoulas), `xmins_override=0` (Szoboszlai) & `xp_boost` (+1.5 Havertz) via POST /internal/reload without restart, then revert | **PASS** | Gomez buys: 8 -> 0 (reverted -> 8) | Szoboszlai buys: 8 -> 0 (xM=0.0, xP=0.0) | whitelist+xp_boost verified | cache_flushed=True | reload=5323.8ms |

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
| Cold Average Solve Time (All 120 / 100 Normal) | **58.3 ms** / **61.3 ms** |
| Cold Median (P50) Solve Time | **44.9 ms** |
| Cold P95 Solve Time (All 120 / 100 Normal) | **137.1 ms** / **142.6 ms** |
| Cold Max Solve Time | **185.7 ms** |
| Repeat `/suggest` Cache HIT (30 squads via FastAPI HTTP) | Avg **2.95 ms** · P95 **3.17 ms** · Max **3.25 ms** (`solve_ms` avg **0.33 ms**) |
| 12-Request Concurrent Deadline Burst (`asyncio.Semaphore(4)`) | **12/12 HTTP 200** in `332.4 ms` · `/health` during burst: **70.28 ms** |
| Admin Override Hot-Reload (`POST /internal/reload`, no restart) | Gomez buys `8 -> 0 -> 8` · Szoboszlai buys `8 -> 0` (`0.0m / 0.0 xP`) · whitelist+xp_boost PASS · reload `5323.8 ms` |
| Peak Traced Python RAM (`tracemalloc`, 10-squad sample) | **0.12 MB** |
| End-to-End Script Wall Time | `41.6 s` |

## 4. Top 20 Most Recommended BUYS (Across 100 Real Squads)

| player | team | price | times_bought | xMins | horizon_xP | t1k_eo |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Szoboszlai | LIV | £6.9m | 16 | 79.8 | 22.02 | 14.9% |
| Gabriel | ARS | £8.4m | 12 | 83.9 | 18.99 | 31.3% |
| Ødegaard | ARS | £6.8m | 12 | 75.4 | 20.45 | 18.6% |
| Gomez | BHA | £5.1m | 9 | 79.7 | 18.94 | 7.6% |
| Calvert-Lewin | LEE | £6.5m | 8 | 85.3 | 20.97 | 50.3% |
| N.Jackson | AVL | £7.0m | 7 | 75.4 | 20.87 | 30.1% |
| De Cuyper | BHA | £5.8m | 5 | 79.7 | 19.40 | 92.3% |
| Thiago | BRE | £7.9m | 5 | 77.6 | 21.34 | 50.5% |
| Wirtz | LIV | £8.1m | 4 | 77.2 | 22.75 | 76.7% |
| Jacquet | LIV | £5.3m | 3 | 83.9 | 15.21 | 41.2% |
| Barnes | NEW | £6.6m | 3 | 80.5 | 19.65 | 35.0% |
| Ajer | BRE | £4.7m | 3 | 78.5 | 13.85 | 15.8% |
| Groß | BHA | £6.4m | 2 | 85.3 | 21.93 | 87.7% |
| Tzolakis | HUL | £4.7m | 1 | 86.9 | 15.78 | 0.3% |

## 5. Top 20 Most Recommended SELLS (Across 100 Real Squads)

| player | times_sold | main_reason |
| --- | ---: | --- |
| Gibbs-White (NFO) | 17 | `starter_upgrade` (9/17) (dumped sp=0.27) |
| Barry (EVE) | 12 | `fixture_swing` (7/12) (dumped sp=0.00) |
| Manzambi (AVL) | 7 | `fixture_swing` (7/7) |
| Vuskovic (BHA) | 5 | `elite_consensus_buy` (4/5) (sp=0.14) |
| Tavernier (BOU) | 5 | `funding_enabler` (2/5) (dumped sp=1.80) |
| Hill (BOU) | 4 | `clean_sheet_odds` (4/4) (sp=0.20) |
| O.Dango (BRE) | 4 | `fixture_swing` (3/4) |
| Virgil (LIV) | 3 | `funding_enabler` (2/3) (status=d, cop=25, dumped sp=0.37) |
| N.Jackson (AVL) | 3 | `elite_consensus_buy` (2/3) |
| Van Hecke (TOT) | 3 | `funding_enabler` (2/3) (dumped sp=1.02) |
| Rudoni (COV) | 2 | `fixture_swing` (2/2) (sp=0.14) |
| Isak (LIV) | 2 | `funding_enabler` (2/2) (dumped sp=1.36) |
| Dewsbury-Hall (EVE) | 2 | `fixture_swing` (2/2) (sp=0.24) |
| Calafiori (ARS) | 2 | `fixture_swing` (2/2) (dumped sp=1.49) |
| Jacquet (LIV) | 2 | `clean_sheet_odds` (2/2) |
| Evanilson (BOU) | 1 | `goal_threat_odds` (1/1) (dumped sp=1.80) |
| Silva (BOU) | 1 | `clean_sheet_odds` (1/1) (dumped sp=0.59) |
| Crooks (HUL) | 1 | `starter_upgrade` (1/1) |
| Iwobi (FUL) | 1 | `fixture_swing` (1/1) |
| Slater (HUL) | 1 | `starter_upgrade` (1/1) |

## 6. World #1 Wildcard 15-Man Squad (Before vs After)

**After Fixes (`v20261227_190553_f394`):** Formation `3-4-3` | Captain: `Haaland` | Vice: `Thiago` | 6-GW Weighted xP: `259.89` | GW18 XI+C: `59.86` | Bank Left: `£0.2m` | Solve: `28.17 ms`

### After Fixes — New 15-Man Wildcard Squad

| Role | Player | Pos | Team | Price | GW18 xMins | GW18 xP | 6-GW xP | Top-1K EO | Status / Notes |
| :---: | --- | :---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| XI | **Raya** | GKP | ARS | £6.2m | 86.9 | 3.87 | **15.53** | 30.1% | Protected Core, Elite Eligible, bp=0.44 |
| XI | **Gabriel** | DEF | ARS | £8.4m | 83.9 | 4.78 | **18.99** | 31.3% | Protected Core, Elite Eligible, bp=0.85 |
| XI | **De Cuyper** | DEF | BHA | £5.8m | 79.7 | 4.14 | **19.40** | 92.3% | Protected Core, Elite Eligible, bp=1.21 |
| XI | **Vuskovic** | DEF | BHA | £5.6m | 84.8 | 3.56 | **15.98** | 29.3% | Elite Eligible |
| XI | **Ødegaard** | MID | ARS | £6.8m | 75.4 | 4.97 | **20.45** | 18.6% | Protected Core, Elite Eligible, bp=0.81 |
| XI | **Barnes** | MID | NEW | £6.6m | 80.5 | 4.95 | **19.65** | 35.0% | Protected Core, Elite Eligible, bp=0.93 |
| XI | **Wirtz** | MID | LIV | £8.1m | 77.2 | 4.52 | **22.75** | 76.7% | Protected Core, Elite Eligible, bp=0.79 |
| XI | **Szoboszlai** | MID | LIV | £6.9m | 79.8 | 4.45 | **22.02** | 14.9% | Elite Eligible |
| XI (C) | **Haaland** | FWD | MCI | £15.9m | 85.3 | 7.16 | **27.65** | 188.6% | Protected Core, Elite Eligible, bp=0.93 |
| XI (VC) | **Thiago** | FWD | BRE | £7.9m | 77.6 | 5.24 | **21.34** | 50.5% | Protected Core, Elite Eligible, bp=1.75 |
| XI | **Calvert-Lewin** | FWD | LEE | £6.5m | 85.3 | 5.06 | **20.97** | 50.3% | Protected Core, Elite Eligible, bp=0.34 |
| BENCH | **Dubravka** | GKP | TOT | £3.8m | 0.0 | 0.00 | **0.00** | 0.0% | £3.8m Backup GK Fodder |
| BENCH | **Groß** | MID | BHA | £6.4m | 85.3 | 4.25 | **21.93** | 87.7% | Protected Core, Elite Eligible, bp=0.61 |
| BENCH | **Ajer** | DEF | BRE | £4.7m | 78.5 | 3.56 | **13.85** | 15.8% | Protected Core, Elite Eligible, bp=0.91 |
| BENCH | **Jacquet** | DEF | LIV | £5.3m | 83.9 | 2.77 | **15.21** | 41.2% | Protected Core, Elite Eligible, bp=0.78 |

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

- `Tzolakis` (HUL, £4.7m) bought ×1 with low Top-1K EO `0.3%` (el=False, sMins=1530, xM0=86.9m)
