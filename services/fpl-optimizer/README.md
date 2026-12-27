# DoctorFPL Python Optimizer & xP/xMins Microservice (`services/fpl-optimizer`)

Dedicated Python 3.12+ / FastAPI + native C++ `highspy` (HiGHS MILP) microservice designed to run on a 4GB RAM Hetzner VPS alongside Next.js and local Redis (`127.0.0.1:6379`).

## Architecture
- **Layer 1 (`app/pipeline/`)**: Precomputed **6-GW** `xP` & smart `xMins` / `rotation_risk` pipeline:
  - Per-fixture Dixon-Coles + The Odds API (`market_odds_snapshot_v1`) + ClubElo + Official FPL FDR
  - 65% Full-Season / 35% Last-6-GW per-90 regression with price-anchored Bayesian shrinkage
  - Calibrated 2026/27 DEFCON (overdispersed Negative Binomial + Beta-shrunk empirical hit rate) & elite CS bonus
  - Smart `xMins` priority: Hard zeroes (`u`, `s` with inclusive return date, loans vs parent club, `i`) → `player_xmins_overrides` → Published `predicted_lineups` → Last-8-GW nailedness with returning-star separation → `<72h` congestion (PL + daily tournament-cached API-Football UCL/UEL/UECL/FA/EFL)
  - Per-fixture calculation summed per GW with `fixtures_count` (`0` BGW, `1` SGW, `2+` DGW)
  - Distributed Redis lock + Sanity Gate + single top-level ACID Atomic Swap (retains last 2 `data_version`s for instant rollback) + Redis Pub/Sub reload broadcast

- **Layer 2 (`app/pipeline/elite_consensus.py`)**: Top 1,000 World Managers + 500-Manager GW Diff + DoctorFPL 148 Exclusive Stars + GW+1 Live Breakout Trend Radar:
  - Produces 3 explicit decision lists: **Elite Buy Priority**, **Elite Sell Priority**, **Protected Core Shield**, plus the **Anti-Obscure Gate** blocking `<5%` Top-1K non-trending players from primary buys.

- **Layer 3 (`app/store.py`, `app/solver/`, `app/main.py`)**: FastAPI + native C++ sparse-matrix `highspy` Single-Period MILP service:
  - `< 2 MB` In-Memory Snapshot (zero Neon Postgres queries per user request) + multi-worker Redis Pub/Sub sync (`xpts:reload`)
  - `GET  /health` — liveness & active snapshot metadata
  - `POST /internal/reload` (`X-Internal-Secret`) — hot reload + multi-worker broadcast
  - `POST /optimize-xi` (`X-Internal-Secret`) — exact 8-formation Starting XI + Captain/VC + optimal Bench Order (`< 1ms`)
  - `POST /suggest-transfers` (`X-Internal-Secret`) — 6-GW Single-Period HiGHS MILP (`threads=1`, candidate pruning, exact `selling_price` budget `>= 0`, `<= 3/club`, `2x` Captain, bench weights, concave Roll FT option value capped at 5 FT, strict `-4` hit discipline, Protected Core Shield, `chip_mode` [`none|wildcard|free_hit|bench_boost|triple_captain`], honest `reason_codes` including `funding_enabler` & `elite_consensus_buy`, and `rotation_alerts` with `doctor_note`)
  - `POST /evaluate-chips` (`X-Internal-Secret`) — strict SAVE-by-default Chip Strategy engine (`WC / FH / BB / TC`)

See [HETZNER_DEPLOY.md](./HETZNER_DEPLOY.md) for 4GB RAM Hetzner VPS `systemd` + local Redis setup.

## CLI Commands
```bash
# Run FastAPI microservice locally (2 workers on 127.0.0.1:8001)
uvicorn app.main:app --host 127.0.0.1 --port 8001 --workers 2

# Dry-run + full audit report (no DB writes)
python -m app.pipeline.run_pipeline --dry-run --audit

# Production Cron commit (Redis lock -> compute -> sanity gate -> atomic commit)
python -m app.pipeline.run_pipeline

# Zero-leakage walk-forward backtest (GW6..GW16)
python -m app.pipeline.backtest

# Full Phase 1 + Phase 2 unit & invariant tests
python -m pytest -v

# Live real-squad benchmark + Admin Override E2E test
python -m app.solver.sanity_bench
```

## Environment Variables
- `DATABASE_URL` / `DIRECT_URL`: PostgreSQL connection string (Neon or local Postgres)
- `LOCAL_REDIS_URL`: Local Redis on Hetzner (`redis://127.0.0.1:6379`); gracefully falls back to `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` during local dev
- `API_FOOTBALL_KEY`: Optional free API-Football key (100 req/day; pipeline uses <= 5 req/day via tournament-level 20h caching)
- `OPTIMIZER_INTERNAL_SECRET`: Shared secret header (`X-Internal-Secret`) for internal Next.js <-> FastAPI calls
