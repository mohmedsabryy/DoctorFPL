# DoctorFPL — Phase 1: FPL Data Pipeline — Implementation Plan

> **For execution:** this plan is executed gate by gate. Each gate ends with `npm run typecheck`, `npm run lint`, and its own check script, then a short summary for review. Do not start the next gate until the current one is approved. Commits happen only on the user's explicit word.

| Field | Value |
|---|---|
| **Document** | `docs/04-phase1-data-pipeline.md` |
| **Version** | 1.0 |
| **Status** | **Approved** — 2026-09-29 · **Implemented** — all four gates verified |
| **Session** | Phase 1 — FPL Data Pipeline |
| **Depends on** | `docs/01-prd.md` v1.2 · `docs/02a-data-model.md` v1.2 · `docs/02b-api-contract.md` v1.2 |
| **Deliverables** | FPL API client · sync jobs · Postgres mirror · Redis cache · fallback · scheduler |

**Goal:** build the data layer that fetches from the unofficial FPL API on schedules, mirrors it into Postgres, caches live/reference payloads in Redis with documented keys, and serves reads through a service layer that degrades to last-known-good data with `meta.stale` / `meta.updatedAt` — never calling the FPL API from a browser or from a bulk read path.

**Architecture:** scheduled jobs (`/api/cron/*`, secret-guarded; triggered by Vercel Cron or Upstash QStash) are the only writers — they fetch the FPL API, upsert reference rows (`Position`, `Team`, `Player`, `Gameweek`, `Fixture`), write `RawFplSnapshot` (last-known-good), and warm Redis. Reads resolve Redis → Postgres/snapshot → null, always wrapped in a freshness envelope; `SyncRun` is the freshness source for normalized-table reads. The live gameweek is polled at 30s freshness only inside match windows, via dual polling within each 1-minute QStash trigger.

**Tech stack:** Next.js 15 route handlers + tsx check scripts, Prisma 6.15 (schema already migrated — no changes this phase), Upstash Redis (`@upstash/redis`), Upstash QStash via REST (no new dependency).

---

## 1. Scope decisions (approved 2026-09-29)

| # | Decision |
|---|---|
| 1 | **English-only data layer.** No Arabic name-mapping dataset (supersedes PRD §6.2). `Position.nameAr` (NOT NULL) receives the English label; every other `*Ar` column stays null. |
| 2 | **"Serving" = the service layer** (`src/server/services/*`) returning the `{ data, meta }` envelope of 02b §2. Phase 2 pages/endpoints become thin wrappers. Phase 1's only HTTP surface is `/api/cron/*` and `/api/health`. |
| 3 | **No FPL call from a request path** for bulk data: reads resolve Redis → Postgres/`RawFplSnapshot` → `data: null`. The one request-driven fetch is the existing manager-entry lookup, now Redis-cached (`entry:{id}` @10m); a cache hit does **not** consume the user's `allowFplLookup` allowance. |
| 4 | **`element-summary`**: client method + `element:{id}` cache service only. The nightly refresh job is deferred to Phase 2, when a page consumes it. |
| 5 | **Deferred out of Phase 1:** xPts job, top-transfers, expert/influencer entries, notifications/Telegram, live → `PlayerGameweekStat` rows. |
| 6 | **QStash** (max schedule resolution is 1 minute) achieves the 30s live freshness as **dual polling inside each 1-minute trigger**. Schedules are dry-run verified now; created for real at first deploy. |
| 7 | Outside match windows a live trigger is a sub-second **no-op that writes no SyncRun row** — only real runs are logged (else ~1,440 noise rows/day). |

---

## 2. Architecture

```
      Vercel Cron (bootstrap, fixtures)        QStash schedule @1min (live)
                   │                                     │
                   └────────────► /api/cron/* ◄──────────┘   (Authorization: Bearer CRON_SECRET)
                                      │
                              src/server/sync/*
                                      │
            ┌─────────────────────────┼──────────────────────────┐
            ▼                         ▼                          ▼
     FPL API (unofficial)      Postgres mirror             Redis (warm)
     server-side only          + RawFplSnapshot            30s / 10m / 15m / 6h TTLs
                                      │
                          src/server/services/*  (read path)
                          Redis → Postgres/snapshot → null
                          every value: { data, meta: { updatedAt, stale, source } }
```

### 2.1 Cache keys (02b §3.2, implemented in `src/lib/fpl-cache.ts`)

| Key | TTL | Written by | Read by |
|---|---|---|---|
| `bootstrap:current` | 15m | bootstrap job | `getCachedBootstrap` |
| `fixtures:gw:{gw}` | 10m | fixtures job | `getCachedFixtures` |
| `live:event:{gw}` | 30s | live job | `getLiveEvent` |
| `element:{playerId}` | 6h | read-through (Phase 2) | `getElementSummary` |
| `entry:{managerId}` | 10m | manager lookup | manager-entry service |
| `sync:lock:{job}` | 120s | job runner | single-flight guard |

Every cached value is wrapped: `{ value, fetchedAt }` (`fetchedAt` = ISO string).

### 2.2 Freshness thresholds (`meta.stale = now − updatedAt > threshold`)

| Resource | `updatedAt` source | stale after |
|---|---|---|
| bootstrap (normalized reads: players, teams) | last SUCCESS `bootstrap` SyncRun | 30m |
| fixtures (normalized reads) | last SUCCESS `fixtures` SyncRun | 60m |
| live | cached / snapshot `fetchedAt` | 2m |
| element summary | cached / snapshot `fetchedAt` | 24h |
| manager entry | cached `fetchedAt` (no snapshot fallback — a lookup must be live-validated) | 10m |

`meta.source` ∈ `redis | postgres | snapshot | fpl | none`.

### 2.3 SyncRun

Job names: `bootstrap` · `fixtures` · `live`. One row per **real** run, `RUNNING → SUCCESS | FAILED`, `error` truncated to 2000 chars. Skipped triggers (outside match window, lock held) write nothing.

### 2.4 RawFplSnapshot retention

Keep the last **2** rows per `bootstrap-static` and `fixtures` endpoint; last **12** for `event/{gw}/live` (~1h at the 5-minute snapshot cadence). Pruned by the job immediately after each write.

### 2.5 Postgres mirror

FPL ids as primary keys; idempotent upserts. `Position` is seeded from `element_types` (required FK for players). `Team.badgeUrl` stays null (derivable from `code` later). Raw payloads are preserved in the `raw` / `stats` JSON columns. Decimal strings from FPL (`form`, `expected_goals`, …) are converted with `null` on empty.

---

## 3. Constraints

- The FPL API is unofficial: only scheduled, batched polling. Never from the browser; never per-user (the existing rate-limited manager lookup is the sole request-driven call).
- Aggressive caching: jobs warm Redis on every run; the live job writes a PG snapshot at most once per 5 minutes.
- No new npm dependencies; QStash access is REST via `fetch`.
- No Prisma migration: every table this phase touches already exists (`Team`, `Position`, `Player`, `Gameweek`, `Fixture`, `RawFplSnapshot`, `SyncRun`).
- Environment variables are set at the start of the gate that needs them: `CRON_SECRET` at Gate 2 start; `QSTASH_TOKEN` only when schedules are created (deploy).
- Vercel plan caveat: sub-daily Vercel Cron requires Pro; on Hobby the bootstrap/fixtures schedules move to QStash at deploy.
- Never re-run a side-effect command to capture more output — log to stdout on the first run.

---

## 4. Gate 1 — FPL client + Redis cache foundation

**Deliverables:** typed fetchers for the four endpoints over a shared timeout-safe transport; the documented cache module; a check script proving both against the live API and real Redis.

**Files:**
- Create `scripts/load-env.ts` — shared `.env` loader (same logic as `scripts/auth-check.ts`).
- Create `src/lib/fpl-types.ts` — consumed-field types for bootstrap, fixtures, event live, element summary.
- Modify `src/lib/fpl-api.ts` — add `fplGet<T>()` (8s timeout, `no-store`, typed failures) and `fetchBootstrap`, `fetchFixtures`, `fetchEventLive(gw)`, `fetchElementSummary(id)`; refactor `fetchManagerEntry` onto `fplGet` with identical external behaviour; update the seam comment.
- Create `src/lib/fpl-cache.ts` — `CACHE_KEYS`, `CACHE_TTL_SECONDS`, `CachedValue<T>`, `cacheGet`, `cacheSet`, `cacheDel`; degrades to null/no-op without Redis.
- Create `scripts/fpl-check.ts`; add `"fpl:check": "tsx scripts/fpl-check.ts"` to `package.json`.

**Interfaces later gates rely on:**

```ts
type FplFetchReason = "invalid_id" | "not_found" | "unavailable";
type FplFetchResult<T> = { ok: true; data: T } | { ok: false; reason: FplFetchReason };

fetchBootstrap(): Promise<FplFetchResult<FplBootstrap>>
fetchFixtures(): Promise<FplFetchResult<FplFixtures>>
fetchEventLive(gameweekId: number): Promise<FplFetchResult<FplEventLive>>
fetchElementSummary(playerId: number): Promise<FplFetchResult<FplElementSummary>>

type CachedValue<T> = { value: T; fetchedAt: string };
cacheGet<T>(key: string): Promise<CachedValue<T> | null>
cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<void>
cacheDel(key: string): Promise<void>

CACHE_KEYS = { bootstrap(), fixtures(gw), liveEvent(gw), element(id), entry(id) }
CACHE_TTL_SECONDS = { bootstrap: 900, fixtures: 600, liveEvent: 30, element: 21600, entry: 600 }
```

**Steps:**
1. `scripts/load-env.ts`.
2. `src/lib/fpl-types.ts`.
3. Extend `src/lib/fpl-api.ts`.
4. `src/lib/fpl-cache.ts`.
5. `scripts/fpl-check.ts` + `package.json` script.
6. Verify: `npm run typecheck` · `npm run lint` · `npm run fpl:check`.

**Verification (`npm run fpl:check`):**
- One live call per endpoint; asserts bootstrap (20 teams, 4 positions, ≥38 events, ≥400 players), fixtures ≥380 rows, live elements > 0, element-summary history arrays present; prints the current/next GW deadline.
- `fetchManagerEntry(1)` still resolves manager 1; `fetchManagerEntry(0)` → `invalid_id` and `fetchEventLive(0)` → `invalid_id`, both without a network call.
- Redis: round-trips every key builder with a marker envelope, verifies each stored TTL is within bounds, deletes the keys and confirms misses; prints "Redis unconfigured — skipped" without failing when creds are absent.

---

## 5. Gate 2 — bootstrap + fixtures sync → Postgres mirror + SyncRun

**Deliverables:** job runner with SyncRun lifecycle and single-flight lock; bootstrap job (Position, Team, Player, Gameweek; snapshot; Redis warm); fixtures job (Fixture; snapshot; Redis warm for current + next GW); secret-guarded cron routes; `vercel.json`; idempotency check script.

**Files:**
- Create `src/server/sync/runner.ts` — `runSyncJob(job, work)` (SyncRun lifecycle + truncation), `withSyncLock(job, work)` (Redis `SET NX` single-flight; no Redis ⇒ no lock), `pruneSnapshots(endpoint, keep)`.
- Create `src/server/sync/snapshot.ts` — `writeSnapshot(endpoint, payload)` (insert + prune).
- Create `src/server/sync/mappers.ts` — defensive field coercion (`num()`, `dec()`, `text()`); element/team/event/fixture → row mappers.
- Create `src/server/sync/waves.ts` — `runInWaves(items, size, write)`: concurrent upsert waves (sequential transactions measured 3.8 min over Neon).
- Create `src/server/sync/retry.ts` — `fetchWithRetry(fetcher)`: one 2s-delayed retry on transient `unavailable` only.
- Create `src/server/sync/bootstrap.ts` — `syncBootstrap(): Promise<SyncSummary>`.
- Create `src/server/sync/fixtures.ts` — `syncFixtures(): Promise<SyncSummary>`.
- Create `src/app/api/cron/bootstrap/route.ts`, `src/app/api/cron/fixtures/route.ts` — `GET`, `Authorization: Bearer ${CRON_SECRET}`, `export const dynamic = "force-dynamic"`, JSON summary, 500 on failure.
- Create `vercel.json` — crons `*/15 * * * *` (bootstrap) and `*/30 * * * *` (fixtures).
- Create `scripts/sync-check.ts` + `"sync:check"` in `package.json`.
- `.env` (local, gitignored): set `CRON_SECRET` at this gate's start.

**Behaviour notes:**
- Upserts go out in waves of 100 concurrent writes, no per-wave transaction; `updatedAt` is Prisma-managed. A mid-run failure leaves a partial mirror that the next run heals — the FAILED SyncRun row is the signal.
- FPL fetches get one retry on `unavailable` only; the next scheduled run remains the retry of last resort.
- `Gameweek.isCurrent` / `isNext` come from the event flags; `averageScore` ← `average_entry_score`, `highestScore` ← `highest_score`.
- `Fixture.gameweekId` ← `event` (nullable), `stats` ← the fixture's `stats` array as JSON, `started` nullable.
- `Player.raw` / `Team.raw` keep the full FPL objects.

**Verification (`npm run sync:check`):**
- Runs bootstrap then fixtures twice in one script; asserts second-run row counts are identical and equal to payload sizes; asserts 0 players with a missing team/position FK; prints all counts and the two SUCCESS SyncRun rows per job.
- Asserts `bootstrap:current` and `fixtures:gw:{current}` exist in Redis with expected TTL bounds.
- HTTP: with nothing on port 3000, `npm run build` then `npx next start -p 3100`; `Invoke-WebRequest` to `/api/cron/bootstrap` → 401 without the header, 200 with it.

---

## 6. Gate 3 — live sync + match-window gating + QStash setup

**Deliverables:** live job with match-window detection and throttled PG snapshots; dual-polling cron route; idempotent QStash schedule setup script (dry-run default).

**Files:**
- Create `src/server/sync/live.ts`:
  - `detectWindow()` — current gameweek = `Gameweek` where `isCurrent`; active when any current-GW fixture is `(started && !finished)` or kicks off within `[-10m, +150m]`;
  - `syncLive(gw)` — fetch `event/{gw}/live` → Redis `live:event:{gw}` (30s) → PG snapshot at most every 5 minutes;
  - `runLiveJob({ force })` — the gate + `runSyncJob` composition; outside a window returns `{ status: "SKIPPED", reason: "no_window" }` with **no** SyncRun row; `force` (verification only) falls back to the latest finished gameweek.
- Create `src/app/api/cron/live/route.ts` — secret guard; `export const maxDuration = 60`; when in window: poll → `setTimeout` 30s → poll; otherwise just the window check.
- Create `scripts/setup-qstash.ts` + `"qstash:setup"` — dry-run prints the exact schedule payloads; `--apply` creates/overwrites the three schedules (`doctorfpl-bootstrap`, `doctorfpl-fixtures`, `doctorfpl-live`) at `${NEXT_PUBLIC_APP_URL}/api/cron/*`, header `Upstash-Forward-Authorization: Bearer ${CRON_SECRET}`; requires `QSTASH_TOKEN` only with `--apply`.
- Create `scripts/live-check.ts` + `"live:check"` — forced-window run (`syncLive({ force: true })`), asserts Redis value + TTL, snapshot cadence, and the no-window skip path.

**Verification:** `npm run live:check` (forced + skipped paths) · `npm run qstash:setup` prints the payloads in dry-run · manual note: create schedules at first deploy (QStash free tier is 1,000 msgs/day; the three schedules total ~984/day — inside the cap — and the live schedule sets `Upstash-Retries: 0`).

---

## 7. Gate 4 — read services + fallback + seam + health

**Deliverables:** service layer with the freshness envelope; Redis → snapshot fallback for payload reads; SyncRun-derived freshness for normalized reads; manager-entry cache seam (callers untouched); health endpoint.

**Files:**
- Create `src/server/services/freshness.ts` — `freshnessMeta(job)` from the last SUCCESS SyncRun; thresholds from §2.2.
- Create `src/server/services/fpl-data.ts` — `getLiveEvent(gw)`, `getElementSummary(id)`, `getCachedBootstrap()`, `getCachedFixtures(gw)` returning `Fresh<T>`; Redis → `RawFplSnapshot` → `data: null`.
- Modify `src/lib/fpl-manager.ts` — `entry:{id}` cache in front of `fetchManagerEntry`: cache hit returns without consuming `allowFplLookup`; only successful lookups are cached; no snapshot fallback.
- Create `src/app/api/health/route.ts` — Postgres + Redis + last run per job (`{ status, lastRunAt, lastSuccessAt }`); no auth, no cache.
- Create `scripts/serve-check.ts` + `"serve:check"` — warm/cold source assertions, forced fetch failure → `stale: true`, `serve-check` deletes the Redis key to exercise the snapshot path, and a client-bundle scan asserting no FPL API host in `.next/static` (recursive).

**Verification:** `npm run serve:check` · `curl /api/health` shows all three jobs · profile FPL-ID dialog still works (second lookup served from cache).

---

## 8. Out of scope (deferred)

- Arabic name-mapping dataset — superseded (decision 1).
- xPts pipeline and optimal squad (Phase 6).
- Top transfers, expert/influencer entry sync (Phases 3–4).
- Telegram notifications and the queue worker (Phase 7).
- `element-summary` nightly refresh job (Phase 2, when player pages exist).
- Public read endpoints and pages (`/api/players`, `/api/fixtures`, …) — Phase 2 thin wrappers over the service layer.
- Live → `PlayerGameweekStat` rows (revisit when a page needs per-player history).

---

## 9. Environment & rollout checklist (deploy-time)

1. Set `CRON_SECRET` on Vercel; the `/api/cron/*` routes are the only writers and are secret-guarded.
2. **QStash is the scheduler — not Vercel Cron.** Hobby caps Vercel cron at daily schedules, and bootstrap (`*/15`) and fixtures (`*/30`) are sub-daily, so `vercel.json` was removed (30 Sep; the file held nothing else, and Vercel parses it as strict JSON — no comment can replace it). Create bootstrap/fixtures/live as QStash schedules at deploy time with the existing setup-script pattern; until then the routes stay callable manually with the secret header.
3. Set `QSTASH_TOKEN` and `NEXT_PUBLIC_APP_URL` (local `.env`; the origin is `https://doctorfpl.vercel.app` — no hyphen), then run `npm run qstash:setup -- --apply` once to create all three schedules (bootstrap, fixtures, live).
4. Verify `/api/health` shows all three jobs and fresh timestamps after the first runs.
5. Watch QStash message volume on the first matchday; adjust the cron window if needed.
6. Function duration: a bootstrap run measures ~65-90s (Neon round-trip bound), which exceeds Vercel Hobby's 60s function ceiling — run these routes where the limit allows 90s+ (Pro), or optimize first (bulk multi-row upserts are the known fast path).

---

*End of Phase 1 implementation plan — v1.0, approved 2026-09-29.*
