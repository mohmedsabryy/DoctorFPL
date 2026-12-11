# DoctorFPL — Golden Path Live Rank Engine & CDN Architecture (`docs/06-live-engine-plan.md`)

> **Status:** Phase 1 & Phase 2 Code Implemented (Ready for Cloudflare R2 + Hetzner CX22 Deployment)  
> **Architecture Goal:** Support `100,000 – 250,000+` concurrent users on `/live` with `100.0%` exact `Top 10k` parity vs LiveFPL, `±0.2%–0.4%` global rank accuracy, `< 2ms` browser recomputation, and automatic zero-downtime failover at `~$4.50–$10/mo` above Vercel Pro.

## 1. Architecture Summary

1. **Static vs. Dynamic Split (`src/lib/live-tick-types.ts`):**
   - `ManagerStaticBundleV1` (`/api/live/manager-static`, cached `7d` for locked picks in Redis + Cloudflare R2 + browser `sessionStorage`) is loaded **once** per manager per Gameweek.
   - `LiveTickSnapshotV1` (`https://cdn.doctorfpl.com/live/gw{gw}/tick.json` with automatic fallback to `/api/live/tick?gw={gw}`) is **one shared globally CDN-cached JSON (~30–35 KB gzipped)** with `Cache-Control: public, max-age=15, s-maxage=15, stale-while-revalidate=30` and `ETag` (`304 Not Modified`).
2. **Browser Live Compute Engine (`src/lib/live-client-engine.ts`):**
   - Recomputes the full `/live` dashboard (points, provisional BPS, DGW auto-subs, VC failover, Pre/Post-Subs live rank, exact Safety Score, GW Rank, Milestones, What-If Curve, Match Impact, Club Impact, Spotlights, Threats) locally in **`< 2ms`**.
   - Recomputes single-page Mini-Leagues (`<= 50` members) locally in **`< 5ms`** with **0** server or FPL API calls (eliminating the legacy `forceFresh: true` polling storm).
3. **Standalone High-Speed Engine (`engine/` for Hetzner CX22 `€3.79/mo`):**
   - `engine/src/binary-cohort.ts`: Structure-of-Arrays (`SoA`, `DFC1` format, `43 bytes/squad` -> `10.5 MB` RAM / `~2.8 MB` gzipped for `250,000` squads).
   - `engine/src/ingestor.ts`: Adaptive polite ingestor fetching `10,000/10,000` Exact Top 10k first (~2–3 mins), then Neyman-stratified global strata up to `ENGINE_TARGET_SQUADS`.
   - `engine/src/fast-evaluator.ts`: Zero-allocation `O(N)` Counting Histogram + `O(1)` Bitmask Formation Auto-Subs evaluating `250,000` squads in `~40–90ms`.
   - `engine/src/live-loop.ts`: 24/7 daemon with automatic FPL overnight batch detection, Cloudflare R2 upload via zero-dependency SigV4 (`src/lib/r2-storage.ts`), `/health` endpoint, and Telegram admin alerts.
4. **Hardened Fallbacks & Bug Fixes:**
   - Fixed Saturday-night → Sunday-morning `Safety Score` double-counting (`exactPreGwPageRow` batch-state consistency guard).
   - Unified `QStash` `syncLive` cron directly with `live:bundle:v1:{gw}`.
   - Deferred cold `Near-Rank` bucket builds (`392` FPL calls) to non-blocking `after()`.
   - Added `maxDuration = 60`, `±4s` polling jitter, and `10s` `visibilitychange` throttle.

## 2. Cloudflare R2 + CDN + WAF Quick Checklist

1. Create bucket `doctorfpl-live` in **Cloudflare R2** (`WEUR` region).
2. Connect Custom Domain **`cdn.doctorfpl.com`** under `R2 -> doctorfpl-live -> Settings -> Custom Domains`.
3. Add CORS policy allowing `GET, HEAD` from `https://doctorfpl.com`, `https://www.doctorfpl.com`, `https://doctorfpl.vercel.app`, `http://localhost:3000` with `AllowedHeaders: ["If-None-Match", "Accept", "Content-Type"]` and `ExposeHeaders: ["ETag", "Last-Modified", "Cache-Control", "Age"]`.
4. Add Cache Rule for `Hostname equals cdn.doctorfpl.com` -> `Eligible for cache` -> `Use cache-control header if present`.
5. Add WAF Rate Limit rule on `/api/live/` (`300 req / 10s`, CGNAT-safe).
6. Create bucket-scoped R2 API Token (`Object Read & Write` on `doctorfpl-live`) and configure `NEXT_PUBLIC_LIVE_CDN_URL`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` in Vercel and `/opt/doctorfpl/.env.engine` on Hetzner CX22 (see `engine/README.md`).
