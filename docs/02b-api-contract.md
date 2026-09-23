# DoctorFPL — API Contract (Session 2B)

| Field | Value |
|---|---|
| **Document** | `docs/02b-api-contract.md` |
| **Version** | 1.2 — review additions applied |
| **Status** | **Approved** — signed off 2026-09-22 |
| **Session** | Session 2B — API Contract |
| **Depends on** | `docs/01-prd.md` v1.2 · `docs/02a-data-model.md` v1.1 |
| **Next** | Session 3 — Scaffold |

---

## 1. Architecture principles

1. **Server components call the service layer directly — never our own HTTP API.**
   Every page is a React Server Component (RSC) rendered with data fetched straight from `src/server/services/*`. HTTP self-calls would add a network hop, break ISR caching, and duplicate serialization. Route Handlers exist for the **browser** to call, not for the server.
2. **Route Handlers = reads. Server Actions = writes.**
   `/api/*` serves JSON reads consumed by client widgets. All mutations (vote, save squad, upload, admin CRUD) are Server Actions — no hand-written fetch/loading state in forms.
3. **Three cache layers, in order:**
   | Layer | Scope | TTL |
   |---|---|---|
   | Next.js Data Cache / ISR | Fully rendered pages | per-route `revalidate` (Section 3) |
   | Redis (Upstash) | Live + hot API payloads | 10s – 6h (Section 3) |
   | PostgreSQL (Neon) | Mirror of record + fallback | permanent |
4. **Validation everywhere with Zod.** One schema per entity, shared by Server Actions, forms, and Route Handler query parsing.
5. **Every response carries freshness metadata.** `meta.updatedAt` and `meta.stale` satisfy the PRD's "last updated" requirement when the FPL API is degraded.

---

## 2. Response & error conventions

**Success**

```json
{
  "data": { },
  "meta": { "updatedAt": "2026-09-22T18:04:11Z", "stale": false, "source": "redis" }
}
```

**Error**

```json
{
  "error": { "code": "RATE_LIMITED", "message": "Too many requests", "details": null },
  "meta": { "updatedAt": "2026-09-22T18:04:11Z" }
}
```

| Code | HTTP | Meaning |
|---|---|---|
| `BAD_REQUEST` | 400 | Malformed query/body |
| `VALIDATION_ERROR` | 422 | Zod failure (`details` = field errors) |
| `UNAUTHORIZED` | 401 | Not signed in |
| `FORBIDDEN` | 403 | Signed in, insufficient role |
| `NOT_FOUND` | 404 | Missing resource |
| `CONFLICT` | 409 | Duplicate (e.g. already voted in this GW) |
| `RATE_LIMITED` | 429 | Upstash rate limit hit |
| `UPSTREAM_UNAVAILABLE` | 503 | FPL API down and no fallback snapshot for this resource |
| `INTERNAL` | 500 | Unexpected |

**Localization:** every read endpoint accepts `?locale=en|ar` (default `en`). Bilingual entities are returned **localized** — the field is already resolved, e.g. `{ "title": "...", "body": "..." }`, not `{ titleEn, titleAr }`. Server components pass the route's locale directly.

---

## 3. Caching strategy

### 3.1 Page-level ISR (`revalidate`, seconds)

| Route | revalidate | Notes |
|---|---|---|
| `/` home | 60 | Live widget hydrates client-side |
| `/fixtures` | 60 (30 on matchdays) | Live widget hydrates client-side; tighter window on matchdays |
| `/players`, `/players/[id]` | 3600 | On-demand revalidate after bootstrap sync |
| `/teams/[id]` | 3600 | |
| `/fdr` | 3600 | |
| `/injuries` | 900 | Admin notes change intraday |
| `/transfers` | 900 | Top Transfers are auto; Popular are curated |
| `/articles`, `/articles/[slug]` | 300 / 3600 | On-demand revalidate on publish |
| `/leaks` | 60 | Highest-urgency content |
| `/press-conferences` | 300 | |
| `/predicted-lineups` | 300 | |
| `/totw` | 3600 | |
| `/captaincy` | 60 | Results widget polls client-side; client timer flips to "Voting Closed" at deadline |
| `/captaincy/gw-[n]` | 3600 | Closed polls are immutable archives |
| `/experts`, `/experts/[slug]` | 300 | |
| `/experts/[slug]/gw-[n]` | 60 pre-deadline → 3600 after | On-demand revalidate on publish |
| `/influencers/[slug]` | 3600 | Post-deadline content is stable |
| `/planner` | static shell | All data client-fetched |
| `/admin/*` | `no-store` | Always fresh |
| `/sitemap*.xml` | 86400 | Regenerated after publish/sync |

### 3.2 Redis TTLs

| Key pattern | TTL | Purpose |
|---|---|---|
| `live:event:{gw}` | **30s** (60s outside matches) | F1 live points/BPS/DEFCON |
| `bootstrap:current` | 15m | Player/team prices, statuses |
| `fixtures:gw:{gw}` | 10m | Fixture list + difficulty |
| `element:{playerId}` | 6h | `element-summary` history |
| `entry:{managerId}` | 10m | Expert/user rank, bank, value |
| `entry:{managerId}:picks:{gw}` | 10m | Expert/user squad |
| `captaincy:{gw}:results` | **10s** while open · **1h** after close | Live aggregates; frozen once the poll closes |
| `captaincy:{gw}:results-image` | 1h after close | Deterministic PNG result card (also the `og:image`) |
| `planner:bootstrap` | 15m | Planner payload (all players + next fixtures) |
| `xpts:gw:{gw}` | 6h | Computed xPts table |
| `ratelimit:*` | Upstash-managed | Rate limiting |
| `tg:linkcode:{code}` | 10m | One-time Telegram link codes |
| `tg:queue` | list | Telegram notification queue |

**Read-through rule:** `Redis → miss → Postgres → miss → live FPL fetch (server-side) → write snapshot`.

---

## 4. Public read endpoints (Route Handlers)

All are `GET`, rate-limited to **60 req/min/IP** unless noted, and return the Section 2 envelope.

### 4.1 FPL data — `F1`, `F2`, `F3`, `F4`

| Endpoint | Query | Returns |
|---|---|---|
| `/api/gameweeks/current` | — | Current + next GW, `deadlineTime`, `isCurrent`, `isNext` |
| `/api/fixtures` | `gw` | Fixtures with both teams, kickoff, difficulty, score, finished flag |
| `/api/fixtures/live` | `gw` | Per-fixture player rows: points, BPS, DEFCON, bonus, minutes |
| `/api/players` | `team`, `position`, `search`, `sort`, `dir`, `page`, `pageSize` | Paginated player list with price, form, ownership, points |
| `/api/players/{id}` | — | Player detail + per-fixture history (`element-summary`) |
| `/api/teams` | — | All teams with strength + Arabic/English names |
| `/api/teams/{id}` | — | Team detail + squad + fixtures |
| `/api/fdr` | `from`, `count` | FDR grid: teams × next N GWs |
| `/api/injuries` | `team`, `status` | Flagged players: status, news, admin notes, expected return |
| `/api/transfers/top` | `gw`, `direction`, `limit` | Auto top transfers from `bootstrap-static` |
| `/api/transfers/popular` | `gw` | Curated sell/buy pairs with stats + price trends + net P/L |

### 4.2 Content — `F5`–`F10`

| Endpoint | Query | Returns |
|---|---|---|
| `/api/articles` | `category`, `tag`, `page`, `pageSize` | Paginated article cards |
| `/api/articles/{slug}` | — | Full article, localized, with related + auto-linked player refs |
| `/api/leaks` | `gw`, `playerId`, `limit` | Leaks with credibility, confidence, linked players |
| `/api/press-conferences` | `gw`, `teamId` | Manager quotes + takeaways |
| `/api/predicted-lineups` | `gw`, `teamId` | Formation + starting XI with pitch slots |
| `/api/totw` | `gw` | TOTW XI with rationale |

### 4.3 Experts & influencers — `F13`

| Endpoint | Query | Returns |
|---|---|---|
| `/api/experts` | `tier`, `status` | Expert list (name, photo, tier, handle) |
| `/api/experts/{slug}` | — | Profile: bio, FPL ID, handle, career stats |
| `/api/experts/{slug}/stats` | — | Career stats for the profile: `{ overallRank, bestRank, totalPoints, seasons[] }` |
| `/api/experts/{slug}/entries` | `season`, `page` | Archive of entries |
| `/api/experts/entries/{id}` | — | Full entry: stats strip, squad by slot, transfers, article body |
| `/api/influencers` | — | Influencer list |
| `/api/influencers/{slug}` | — | Profile + auto-built archive |
| `/api/influencers/{slug}/entries` | `page` | Paginated influencer archive (mirror of the experts archive endpoint) |

### 4.4 Captaincy — `F11`, `F12`

| Endpoint | Query | Returns |
|---|---|---|
| `/api/captaincy/{gw}` | — | Candidates + poll metadata: `{ candidates: [...], isClosed, deadlineTime, finalizedAt? }` |
| `/api/captaincy/{gw}/results` | — | Public aggregate: `{ totalVotes, perCandidate: [{ playerId, votes, percentage }], isClosed, deadlineTime }`. `@10s` while open, `@1h` after close |
| `/api/captaincy/{gw}/results-image` | — | PNG result card rendered with `@vercel/og` (Satori) at the edge. `@1h` after close. Doubles as the page's `og:image`. |

**Close rule:** `isClosed = now ≥ Gameweek.deadlineTime − 5 minutes`; `finalizedAt` = `Gameweek.deadlineTime`. The safety margin guarantees a lagging sync can never accept a late vote. While open, results are public and real-time to **everyone** — there is no per-user reveal toggle, and the endpoint never exposes who voted for whom.

**Result card contents:** DoctorFPL logo + URL · "GW{n} Captaincy Poll — Final Results" · the winner with their final percentage (large, prominent) · the next four candidates with percentages · total voters · finalized date.

**Card rendering:** generated with `@vercel/og` (Satori) at the edge using the shared **PlayerCard** spec (see `docs/02c-player-card.md`). Barlow Condensed is **subset** (~50–150KB, under Satori's ~500KB per-font limit), stored locally in `/public/fonts/` and read as an `ArrayBuffer` — never loaded from Google Fonts at runtime. The card is **English-only** (no `?locale` variant): one image per GW. All card/scene colors come from the shared tokens (`#1A9A56` / `#21B366` stripes, `#E8EEE8` body, `#0B1E42` navy bars, `#F2F2F5` fixture bar).

**Client flow:** once the poll closes, a "Share Results" button appears → fetches the PNG → offers **Download** (saves the file) or **Share to Facebook** (opens the FB share dialog with the card URL, so the OG preview renders the card correctly). The button is hidden while the poll is open.

### 4.5 Planner & search — `F14`

| Endpoint | Query | Returns |
|---|---|---|
| `/api/planner/bootstrap` | — | All players (price, position, team, status, xPts) + next 3 fixtures per team + team strengths. One payload, `@15m`. |
| `/api/fpl-entry/{managerId}` | `gw` | Import a real FPL team: picks, captain, vice, chip, rank, bank. Cached `@10m`. |
| `/api/search` | `q` | Cross-entity search: players, teams, articles, experts. `30 req/min/IP`. |

> **Squad validation is not an endpoint.** The rules engine is a pure TypeScript module (`src/lib/planner/rules.ts`) imported by **both** the client (instant feedback, no round-trip) and the server (authoritative re-validation on save). One implementation, two call sites.

### 4.6 System

| Endpoint | Method | Notes |
|---|---|---|
| `/api/telegram/webhook` | `POST` | Telegram bot webhook. Verified by secret header. Handles `/start <code>`, `/stop`. Excess commands rate-limited. |
| `/api/health` | `GET` | Postgres + Redis + last-sync timestamps. No auth, no cache. |

### 4.7 Authenticated reads (session required)

| Endpoint | Auth | Returns |
|---|---|---|
| `/api/saved-squads` | USER | The user's saved squads: `id`, `name`, `formation`, `isActive`, `updatedAt`, plus a small player preview (first 3–5 players + captain) |
| `/api/preferences` | USER | Locale, deadline tiers, notification toggles |
| `/api/telegram/status` | USER | `{ linked: boolean, username?, linkedAt? }` for the settings page |

All three are `no-store` and return `401 UNAUTHORIZED` without a session.

---

## 5. Server Actions (writes)

All actions: Zod-validated, return `{ ok: true, data }` or `{ ok: false, error }`, and revalidate affected paths.

### 5.1 Auth & account

| Action | Auth | Notes |
|---|---|---|
| `register` | public | Email + password. Argon2id hash. Sends verification email via Resend. Rate limit **10/min/IP**. |
| `login` / `logout` | public / user | Credentials sign-in |
| `requestPasswordReset` | public | Always returns success (no account enumeration) |
| `resetPassword` | public + token | Token single-use, 1h expiry |
| `verifyEmail` | public + token | |
| `updateLocale` | user | Persists to `UserPreferences` |
| `updateNotificationPrefs` | user | Deadline tiers, content triggers |

### 5.2 Community

| Action | Auth | Notes |
|---|---|---|
| `castCaptaincyVote` | **user (login-required)** | `(gameweekId, candidateId)` — `candidateId` is the id of the `CaptaincyCandidate` row for that GW. Upsert on `@@unique([userId, gameweekId])` — changing a vote overwrites until close. **Rejects once `now ≥ deadlineTime − 5 min`.** `deadlineTime` is read from **`Gameweek.deadlineTime` in the database** (never from the client, and never from a cached FPL payload), and the safety margin is applied server-side only. |
| `toggleExpertFollow` | user | Drives new-formation notifications |

### 5.3 Planner

| Action | Auth | Notes |
|---|---|---|
| `saveSquad` | user | **No cap on saved squads.** Server re-validates with the shared rules engine; stores `playerIds[]` alongside the JSON. |
| `renameSquad` / `duplicateSquad` / `deleteSquad` / `setActiveSquad` | user | Ownership checked server-side |

### 5.4 Telegram

| Action | Auth | Notes |
|---|---|---|
| `createTelegramLinkCode` | user | Writes `tg:linkcode:{code}` (10m TTL) → returns `https://t.me/<bot>?start=<code>` |
| `unlinkTelegram` | user | Deletes link, marks inactive |

### 5.5 Admin (role-gated)

`Editor` may create/edit drafts. `Admin` may additionally publish, delete, and manage users.

| Domain | Actions |
|---|---|
| Articles | `upsertArticle`, `scheduleArticle`, `publishArticle`, `unpublishArticle`, `deleteArticle` (admin) |
| Leaks | `upsertLeak`, `publishLeak`, `deleteLeak` (admin) |
| Press conferences | `upsertPressConference`, `publishPressConference` |
| Predicted lineups | `upsertPredictedLineup`, `publishPredictedLineup` |
| TOTW | `upsertTotw`, `publishTotw` |
| Popular transfers | `upsertPopularTransfer`, `deletePopularTransfer` |
| Experts | `upsertExpert`, `setExpertStatus`, `upsertExpertEntry`, **`cloneExpertEntryFromLastGw`**, `generateEntryTransfers`, `publishExpertEntry` |
| Influencers | `upsertInfluencer`, `syncInfluencerEntry`, `addInfluencerComment` |
| Captaincy | `upsertCaptaincyCandidate`, `setCandidateActive`, `reorderCandidates` |
| Gameweek | `updateGameweekSettings` (override current GW) |
| System | `toggleAdKillSwitch`, `toggleFeatureFlag`, `triggerManualSync` |
| Users | `setUserRole`, `suspendUser` (admin only) |

### 5.6 Automatic notification triggers

Publishing enqueues Telegram notifications **automatically after the write succeeds** — there is no manual "notify" step:

| Trigger action | Notification | Recipients |
|---|---|---|
| `publishArticle` | New article | Users with `notifyArticle` |
| `publishLeak` | New leak | Users with `notifyLeak` |
| `publishPressConference` | New press conference | Users with `notifyPressConf` |
| `publishExpertEntry` | New expert formation | Users with `notifyExpert` + followers of that expert |
| Captaincy candidates published | Voting opened | Users with `notifyCaptaincy` |

**Mechanism:** the action pushes a job `{ type, entityId, gameweekId, createdAt }` onto the Redis list `tg:queue`. The notification worker dequeues it, resolves recipients from `UserPreferences`, renders the message in each user's locale, sends via the Telegram Bot API, and writes a `NotificationLog` row (`QUEUED → SENT | FAILED`). Deadline reminders are enqueued by a scheduled job (Section 6), not by a publish action.

---

## 6. Sync jobs & scheduler

Run as **Vercel Cron** Route Handlers under `/api/cron/*`, protected by a shared secret header. All writes are idempotent upserts keyed on FPL ids.

| Job | Schedule | Scope |
|---|---|---|
| `bootstrap` | every 15 min (every 5 min on deadline day/matchday) | Players, teams, prices, statuses, `current_event`, ownership, transfer counts → Postgres + `RawFplSnapshot` + Redis warm |
| `fixtures` | every 30 min | Fixtures, difficulty, scores |
| `live` | every 30s **while matches are in progress**, otherwise off | `event/{gw}/live` → Redis, snapshot to Postgres every 5 min |
| `element-summary` | nightly, staggered | Refresh per-player history for all players, spread across the window |
| `expert-entries` | every 10 min on deadline day, hourly otherwise | `entry/*` for all **active** experts (batched, cached) |
| `influencer-entries` | **2h after each deadline** | `entry/{managerId}/event/{gw}/picks/` for every **active** influencer — fetches their *actual* post-deadline squad and auto-builds the archive (F13). No manual entry. |
| `top-transfers` | derived inside `bootstrap` | No separate job |
| `xpts` | after each `bootstrap` | Recompute the xPts table (Section 7) |
| `notifications` | continuously (queue worker) | Drain `tg:queue` → Telegram |

**Guardrails:** jobs never call the FPL API from a user request path; on failure they leave the previous mirror intact and flag `meta.stale = true` on reads.

---

## 7. xPts pipeline & optimal squad

### 7.1 xPts (v1, statistical)

```
xPts = (Form × 0.30) + (Minutes_Prob × 0.25) + (FDR_Factor × 0.20)
     + (xG_xA_per90 × 0.15) + (Team_Strength × 0.10)
```

| Component | Source | Normalisation |
|---|---|---|
| `Form` | `bootstrap-static.form` | percentile across same-position players → 0–10 |
| `Minutes_Prob` | `chance_of_playing_next_round`, minutes trend | 0–10 |
| `FDR_Factor` | next opponent difficulty (`fixtures`) | inverted 1–5 → 10–0 |
| `xG_xA_per90` | `expected_goals + expected_assists` per 90 | percentile → 0–10 |
| `Team_Strength` | team strength fields | 0–10 |

Each component is stored in `PlayerXpts` alongside the total, so the model is auditable and re-weightable without recomputing history. Weights live in `SiteSetting`, not in code.

### 7.2 Optimal squad

Deterministic, no ML: sort by xPts, greedy-fill under FPL constraints (2/5/5/3, £100m, max 3 per club), then a bounded local-improvement pass (single swaps that raise total xPts without breaking constraints). Cached per GW in `PlayerXpts`; result is not stored as a row, only its sums are used.

### 7.3 Squad Rating

```
Squad Rating = (sum(user squad xPts) / sum(optimal squad xPts)) × 100
```

Computed **client-side** for instant feedback and re-computed server-side on save.

---

## 8. Auth flows

- **Session strategy:** database sessions via the Auth.js Prisma adapter (revocable; required for Telegram linking).
- **Credentials:** email + password, Argon2id. Email verification via Resend. Password reset via single-use token.
- **OAuth:** Google + Facebook. Account linking by verified email.
- **Roles:** `USER` default; `EDITOR`/`ADMIN` assigned by an admin only.
- **Route protection:** `/admin/*` requires EDITOR+; `/saved-squads`, `/settings/*` require USER. Public pages never require auth.

**Telegram linking handshake**

1. Signed-in user runs `createTelegramLinkCode` → code in Redis (10m TTL).
2. UI shows `t.me/<bot>?start=<code>`.
3. User opens Telegram, presses Start → Telegram POSTs to `/api/telegram/webhook`.
4. Webhook validates code → creates `TelegramLink(chatId, userId)` → deletes code → replies with a localized confirmation.
5. Future notifications enqueue to `tg:queue`; the worker sends and logs to `NotificationLog`.

---

## 9. Rate limiting (Upstash)

| Route class | Limit |
|---|---|
| Public reads (`/api/*`) | 60 req/min/IP |
| `/api/search` | 30 req/min/IP |
| Auth actions | 10 req/min/IP |
| Voting | 20/min/user |
| Telegram webhook commands | 10/min/chat |
| Cron endpoints | shared secret only |

Plus **Cloudflare** (DDoS + WAF) and Vercel's built-in DDoS baseline in front of everything.

**Where it runs:** the 60 req/min/IP public-read limit is enforced in **`middleware.ts`** (Edge runtime) — one early, fast, consistent gate for all `/api/*` reads, before any route logic or database access. Auth actions and voting add a second, tighter limit inside their Server Actions (per-IP and per-user respectively), since Server Actions don't pass through middleware the same way.

---

## 10. Page → data source map

| Public route | Renders from |
|---|---|
| `/{locale}` | ISR shell + `gameweeks/current` + `fixtures/live` (client) |
| `/{locale}/fixtures` | `fixtures` + `fixtures/live` (client poll @30s during matches) |
| `/{locale}/players`, `/players/[id]` | `players` / `element-summary` mirror |
| `/{locale}/teams/[id]` | `teams` + `fixtures` |
| `/{locale}/fdr` | `fdr` |
| `/{locale}/injuries` | `injuries` (+ admin notes) |
| `/{locale}/transfers` | `transfers/top` + `transfers/popular` |
| `/{locale}/articles`, `/articles/[slug]` | `articles` + related |
| `/{locale}/leaks` | `leaks` |
| `/{locale}/press-conferences` | `press-conferences` |
| `/{locale}/predicted-lineups` | `predicted-lineups` |
| `/{locale}/totw` | `totw` |
| `/{locale}/captaincy` | `captaincy/{gw}` + `results` (client poll @15s; client timer flips the UI to "Voting Closed" at the deadline with no reload) |
| `/{locale}/captaincy/gw-[n]` | Closed-poll archive — final results, `og:image` = `results-image` |
| `/{locale}/experts`, `/experts/[slug]`, `/gw-[n]` | `experts/*` |
| `/{locale}/influencers/[slug]` | `influencers/*` |
| `/{locale}/planner` | `planner/bootstrap` (client) + `fpl-entry/{id}` on import |
| `/{locale}/saved-squads` | user's `SavedSquad` rows (auth) |
| `/{locale}/settings/notifications` | `UserPreferences` + `TelegramLink` (auth) |
| `/{locale}/admin/*` | `no-store`, role-gated |

---

## 11. Open items for Session 3 (Scaffold)

- Confirm Argon2id vs bcrypt (Argon2id recommended; verify Vercel runtime support).
- Confirm Vercel Cron granularity limits against the 30s live poll (may need an external scheduler or GitHub Action for sub-minute cadence).
- Decide ISR on-demand revalidation triggers (publish webhooks vs direct `revalidatePath` in Server Actions).
- Confirm Cloudflare plan and proxy mode in front of Vercel.
- Confirm `@vercel/og` edge-runtime compatibility for the share card, and that Barlow Condensed + Inter can be embedded/subset for Satori within the size limit.

---

*End of Session 2B API contract — v1.2, approved.*
