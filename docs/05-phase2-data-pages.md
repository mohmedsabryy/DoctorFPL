# DoctorFPL — Phase 2: Data Pages — Implementation Plan

> **For execution:** this plan is executed gate by gate. Each gate ends with `npm run typecheck`, `npm run lint`, the token/string/direction battery and its own check script, then a short summary for review. Do not start the next gate until the current one is approved. Commits happen only on the user's explicit word.

| Field | Value |
|---|---|
| **Document** | `docs/05-phase2-data-pages.md` |
| **Version** | 1.0 |
| **Status** | **Draft — for review** (2026-09-29) |
| **Session** | Phase 2 — Data Pages |
| **Depends on** | `docs/01-prd.md` v1.3 · `02a` v1.2 · `02b` v1.2 · `02d` · `02e` · `03` · `04` (Phase 1 implemented, commit `984d163`) |
| **Deliverables** | `/fixtures` · `/players` · `/injuries` · `/fdr` · `/teams/[id]` · `/players/[id]` · element-summary nightly sync · sitemap/robots · cache revalidation hooks |

**Goal:** turn the Phase 1 pipeline into the six public data pages that carry the site's SEO traffic and pre-deadline utility — bilingual, RTL-correct, mobile-first, every value wrapped in the `Fresh<T>` envelope with an honest "last updated" surface.

**Architecture:** pages are React Server Components calling new read services over the Postgres mirror (`bootstrap`/`fixtures` freshness from `SyncRun`); reads are wrapped in tagged `unstable_cache`. The only client data path is the live panel, which polls the new `/api/fixtures/live` route (Redis-backed live payload + live-window fixture scores). A nightly element-summary job (Gate 4) populates per-player history for the 667 player pages (Gate 5). No FPL API call ever happens on a page request.

Traceability: `/fixtures` → F1 (live BPS/DEFCON) · `/players` + `/players/[id]` + `/teams/[id]` → F2 · `/fdr` → F3 · `/injuries` → F4. `/` stays the Phase 0 placeholder (decision 1).

---

## 1. Scope decisions (approved 2026-09-29)

| # | Decision |
|---|---|
| 1 | **Home page deferred to Phase 3.** The real home needs articles, leaks, a carousel and the Team Planner — none of which exist before Phases 3–6. Building it now means building half and rebuilding later. `/{locale}` keeps the current placeholder until Phase 3. |
| 2 | **Player detail pages are Phase 2's SEO core**: 667 players × 2 locales ≈ 1,334 indexable landing pages ("{player} FPL" is the highest-intent long tail). `/players/[id]` ships in Gate 5. |
| 3 | **The element-summary nightly sync ships in Gate 4**, one gate before the pages that consume it, so the data is warm before Gate 5 starts. (Rejected alternative: job + page together in Gate 5 — Gate 5 already carries two composite pages plus hardening, and the job needs lead time to populate 667 players.) |
| 4 | **No request-driven FPL fetch, ever.** The nightly job is the ONLY writer of `element:{id}` cache entries and per-player snapshots. This supersedes the Phase 1 cache table's "read-through (Phase 2)" annotation for `element:{id}` — under crawler traffic a read-through would hammer the unofficial API. A player page whose history is not yet populated renders without it. |
| 5 | **Live score support:** during match windows the live job additionally refreshes the `fixtures` payload (~30s TTL, cache-only, no snapshot write) so F1's "live score" is real. Outside windows, scores follow the 30-minute fixtures sync. |
| 6 | **Caching lives in the read services** (`unstable_cache` with tags). `searchParams` makes filtered routes dynamic, so route-level `revalidate` alone cannot protect them. Gate 5 adds `revalidateTag` hooks after successful syncs. |
| 7 | **Names stay English** (Phase 1 decision 1 — the Arabic mapping dataset was superseded). UI, headers, dates and statuses are fully Arabic; digits stay Western (`docs/03 §2`); player/team names and FPL news render in `dir="auto"` islands. |
| 8 | **No schema change, no new dependencies.** `@upstash/ratelimit` is unnecessary — the existing `consumeRateLimit` (Lua INCR/EXPIRE in `src/lib/rate-limit.ts`) covers the public read limit. |
| 9 | **Small defaults:** badges derive from `Team.code` at render (initials chip fallback); kickoff times render in UK time server-side and upgrade to the viewer's timezone client-side; injuries "expected return" is the FPL news text verbatim (no fragile parsing); ads and the `/teams` index are deferred; the dead `fixture-difficulty-preview` + sample are deleted in Gate 4 where their replacement lands. |
| 10 | **Verification style:** per-gate check script (Phase 1 pattern) + the `02e` battery + the 375/768/1024/1440 × EN/AR review. HTML assertions follow the established conventions — strip RSC comment markers, import dictionaries for strings, count rendered elements. |

---

## 2. Architecture

```
RSC page ──► src/server/services/*   (DTOs, Fresh<T>, tagged unstable_cache)
                 │                   bootstrap 30m · fixtures 60m · player-pages 6h
                 ├─► Prisma (mirror: Player/Team/Gameweek/Fixture/Position)
                 └─► getLiveEvent / getElementSummary (Redis → snapshot → null)

Client live panel ──► GET /api/fixtures/live?gw=   (rate-limited)
                          └─ live elements + live-window fixture scores + player index

GET /api/cron/element-summary (nightly) ──► FPL element-summary × players
                          └─ Redis element:{id} @6h + snapshot (pruned > 3 days)
```

### 2.1 Read services

New files under `src/server/services/`, each exporting plain DTOs (Decimal → number/string, Date → ISO) wrapped in `Fresh<T>`:

| File | Readers |
|---|---|
| `cache.ts` | `TAGS` + `cachedRead(fn, keyParts, { revalidate, tags })` — the one wrapper around `unstable_cache` |
| `fixtures.ts` | `getGameweekContext()`, `listGameweeks()`, `listGameweekFixtures(gw)`; Gate 5 adds `listTeamFixtures(teamId, { from, count })` |
| `fdr.ts` | `fdrGrid(from, count)` (Gate 4) |
| `players.ts` | `playerIndexForTeams(teamIds)` (live panel); Gate 2 adds `listPlayers(query)`; Gate 5 adds `getPlayerPage(id)` |
| `injuries.ts` | `listInjuries(query)` (Gate 3) |
| `teams.ts` | `getTeamPage(id)` (Gate 5) |

Freshness sources: normalized reads use `freshnessMeta("bootstrap" | "fixtures")`; the element history uses the `Fresh` envelope from the existing `getElementSummary(id)`.

### 2.2 Caching matrix

| Reads | `unstable_cache` revalidate | Tag | Invalidated by |
|---|---|---|---|
| players, injuries, team/profile sections | 1800s | `bootstrap` | `revalidateTag("bootstrap")` after a successful bootstrap sync (Gate 5) |
| gameweeks (context, list) | 1800s | `bootstrap` | same as above — the bootstrap job is the writer of `Gameweek` rows |
| fixtures, FDR, fixture sections | 3600s | `fixtures` | `revalidateTag("fixtures")` after a successful fixtures sync (Gate 5) |
| player pages (composite) | 21600s | `player-pages` | `revalidateTag("player-pages")` after a successful element-summary run (Gate 5) |

### 2.3 Freshness display

- `DataFreshness` chip renders `meta.updatedAt` as an absolute time (locale month names, Western digits) plus a quiet "stale" variant — stale is informational, never red.
- `meta.source === "none"` (no Redis, no snapshot) renders `EmptyState`, distinct from "nothing scheduled" (a blank GW is not an error).
- Pages whose sections have different resources show one chip per section (team page: squad vs fixtures; player page: profile vs match history).

### 2.4 Live window (client)

- Poll `/api/fixtures/live?gw=` every 30s only while `now ∈ [first kickoff − 10m, last kickoff + 150m]` — computed from kickoffs already on the page, no extra endpoint.
- Pause on `document.visibilitychange` (hidden), resume on visible; stop entirely outside the window.
- On error: one degraded line ("Live updates paused"), polling stops until the panel is reopened; the page itself never breaks.

### 2.5 i18n & RTL

- A dictionary section per page (EN + AR, register per `docs/03`); `check:strings` enforces zero literals; `npm run docs:i18n` regenerates `docs/03` each gate.
- Position labels come from the dictionary keyed by position short name (GK/DEF/MID/FWD) — NOT `Position.nameAr`, which carries English.
- `dir="auto"` on every Latin data island (names, news, admin notes); scores and times in `dir="ltr"` spans; the FDR grid mirrors so GW1 sits on the right in `/ar` and the mobile scroll starts at the right edge.
- One `formatNumber` helper pinned to latn — never `toLocaleString(ar)` (Arabic-Indic digits break column scanning).

### 2.6 SEO

- Per-page `generateMetadata` with dictionary templates + `alternatesFor(path, locale)`.
- Canonical rules:

| Route | Canonical |
|---|---|
| `/fixtures` | keeps `?gw` (unique per-GW content) |
| `/players`, `/injuries` | base route — filters, sort and page canonicalise away |
| `/fdr` | base route — `from`/`count` canonicalise away |
| `/players/[id]`, `/teams/[id]` | per id |

- JSON-LD: `SportsEvent` ItemList on `/fixtures`; `Person` on `/players/[id]`; `SportsTeam` on `/teams/[id]`.
- `sitemap.ts` + `robots.ts` in Gate 5.

---

## 3. Constraints

- RSC pages call the service layer directly — never our own HTTP API (02b §1.1). Route handlers exist only for the live widget.
- Every read goes through the `Fresh<T>` envelope; no page renders data without a freshness surface.
- The FPL API is never called from a request path or the browser. The nightly job is the sole `element:*` writer.
- No schema changes, no migrations, no new npm dependencies.
- `docs/02e` rules bind: `md`/`lg` page breakpoints only, 44px touch minimum, `Container` gutters, dense tables may drop to `text-xs` below `md`, and the battery (`check:tokens`, `check:strings`, `check:direction`, `typecheck`, `lint`, `build`) passes before any review.
- No new environment variables this phase; the element cron reuses the existing `CRON_SECRET` (env-at-feature-start rule holds — nothing is populated ahead of its gate).
- Never re-run a side-effect command to capture more output; the element check uses its `limit` option and is idempotent by design.
- `.next` hygiene: confirm nothing listens on port 3000 before `next build`; verify production builds on `next start -p 3100`.

---

## 4. Gate 1 — Read layer + page furniture + `/fixtures`

**Deliverables:** the fixtures/players-domain read services with DTOs; the tagged cache helper; `/api/fixtures/live` with a per-IP public-read limit; **live-window fixtures refresh for F1 live scores** (decision 5 — without it a score lags the 30-minute sync); shared furniture (`PageHeader`, `DataFreshness`, `EmptyState`, `LocalTime`); primary nav links; the `/fixtures` page with its client live panel; the `fixtures` dictionary section.

**Files:**
- Create `src/server/services/cache.ts` — `TAGS`, `cachedRead()`.
- Create `src/server/services/fixtures.ts` — `getGameweekContext()`, `listGameweeks()`, `listGameweekFixtures(gw)`.
- Create `src/server/services/players.ts` — `playerIndexForTeams(teamIds)`.
- Modify `src/server/sync/live.ts` — during an active window, also `fetchFixtures()` and warm `fixtures:gw:{gw}` (cache-only, no snapshot write).
- Modify `src/lib/fpl-cache.ts` — add `CACHE_TTL_SECONDS.fixturesLive = 30`.
- Create `src/app/api/fixtures/live/route.ts` — `GET`, `?gw=` integer validation (invalid → 400 error envelope), returns `{ data: { live, fixtures, players }, meta }`.
- Modify `src/lib/rate-limit.ts` — add `allowPublicRead(key)` (60 req / 60s) + constants.
- Create components: `src/components/page-header.tsx`, `data-freshness.tsx`, `empty-state.tsx`, `local-time.tsx` (client), `src/components/fixtures/gameweek-switcher.tsx`, `fixtures-board.tsx` (client), `fixture-row.tsx`, `live-panel.tsx` (client).
- Create `src/app/[locale]/(site)/fixtures/page.tsx` + `loading.tsx`.
- Modify `src/components/site-header.tsx` — a primary `nav` (Fixtures · Players · FDR · Injuries, using `nav.*` dictionary keys) visible from `lg`, and the same list as a section in `src/components/mobile-nav.tsx`'s drawer.
- Modify `src/i18n/dictionaries/en.ts` + `ar.ts` — `nav.*` additions, `fixtures.*`, shared `common.updated*` / `common.stale`; run `npm run docs:i18n`.
- Create `scripts/fixtures-check.ts` + `"fixtures:check"` in `package.json`.

**Interfaces later gates rely on:**

```ts
type TeamRef = { id: number; code: number; name: string; shortName: string };

type PlayerRef = { id: number; code: number; webName: string; teamId: number; positionId: number };

type GameweekRef = { id: number; name: string; deadlineTime: string; finished: boolean; isCurrent: boolean; isNext: boolean };

type FixtureListItem = {
  id: number; gameweekId: number | null; kickoffTime: string | null;
  home: TeamRef; away: TeamRef;
  homeDifficulty: number | null; awayDifficulty: number | null;
  homeScore: number | null; awayScore: number | null;
  finished: boolean; started: boolean | null;
};

getGameweekContext(): Promise<Fresh<{ current: GameweekRef | null; next: GameweekRef | null }>>
listGameweeks(): Promise<Fresh<GameweekRef[]>>
listGameweekFixtures(gameweekId: number): Promise<Fresh<FixtureListItem[]>>
playerIndexForTeams(teamIds: number[]): Promise<Fresh<PlayerRef[]>>

// GET /api/fixtures/live?gw={n}
{ data: { live: FplEventLive | null; fixtures: FixtureListItem[]; players: PlayerRef[] },
  meta: FreshMeta }
```

**Page behaviour:** header with title + GW switcher (prev/next links, default current GW, `?gw=`); for current/next GW a deadline line; fixtures grouped by UK date; each row shows kickoff `<time>` (UK server render, `LocalTime` upgrade), home/away team short names, score or "vs", one FDR chip per side, state chip (LIVE / FT / TBC where kickoff is null). A row opens the live panel (dialog): both teams' players with MIN/PTS/BPS/DEFCON/BONUS, live chip, polling per §2.4; in-window row scores take the polled values. Empty/stale/loading per §2.3, `loading.tsx` skeleton rows, metadata + `SportsEvent` ItemList.

**Steps:** services + cache helper → live-window refresh + TTL → rate-limit helper → route handler → furniture + dictionaries → nav → page + panel → check script → battery.

**Verification (`npm run fixtures:check`):**
- `/fixtures` (both locales): one rendered row per DB fixture for the current GW, `<time datetime>` elements present, FDR chips present, freshness chip text matches the dictionary, canonical + hreflang correct; assertions strip RSC comments and import the dictionaries.
- `/api/fixtures/live`: returns the envelope with `players.length > 0` for a played/historic GW; `gw=abc` → 400; the limit helper denies the 61st call in a window for a test key.
- Forced live run in a window writes `fixtures:gw:{gw}` with ~30s TTL (extends `npm run live:check`); outside a window nothing is written.
- `npm run serve:check` still passes (client bundles contain no FPL API host).
- Battery + `npm run build` (port 3000 clear) + `next start -p 3100` + 4-width × EN/AR review.

**Execution notes (implemented 2026-09-29, pending user review):** services export raw `query*` twins alongside their cached wrappers because `unstable_cache` throws outside a Next request context (verified: "Invariant: incrementalCache missing") — check scripts call the raw ones, the HTTP assertions cover the wired path. Gameweek reads tag `bootstrap` (its writer). Team badges and `/teams/[id]` links are deferred to Gate 5 with those pages — Gate 1 rows show short names only, no dead links. The panel is a dialog (Radix, mobile-friendly) rather than an inline expansion. `check:strings` gained `i18n-exempt` markers on three pre-existing non-UI strings it had been failing on since Phase 1 (HTTP `Bearer` scheme, `SELECT 1` probe, the stored `Gameweek.name` fallback) plus the API error-envelope message.

**Gate 1 review pass (2026-09-29):** the match dialog was redesigned after visual review — header with team badges (`team-badge.ts` pulled forward from Gate 5) and centred score, `Match details` / `Player stats` tabs, event sections with bonus as stars (BPS / DEFCON top 5), 32px player photos, and a shareable `?match={id}` deep link (validated against the rendered gameweek; `history.replaceState` on open/close). Two bugs surfaced during screenshot verification: the section builder must narrow the payload to the fixture's two teams (the live route serves the whole gameweek, since any match may open), and Radix `Tabs.Root` stamps `dir="ltr"` on the DOM — the panel now passes `dirFor(locale)` explicitly. `TableContainer` gained `min-w-0` so a wide table scrolls inside the dialog instead of overflowing it, and DEFCON hides below `md` in the stats table (all columns then fit 375 exactly; its top 5 stays in Match details).

**Second review pass (2026-09-30):** the tab structure is now five focused tabs with Lucide icons — `Match details` (Goal; goals · assists · yellow/red cards · BPS top 5), `DEFCON` (Shield; the full list), `Bonus` (Star; stars), `GK saves` (Hand; the full list), `Player stats` (ChartColumn) — with a horizontally scrollable tab bar below `lg` (five labels cannot fit 375 comfortably; 02e). Icons are 16px, Lucide stroke-2, `aria-hidden`; the active tab is navy text + sky-strong underline. `PlayerImage`'s 40px avatar is now a fixed square `overflow-hidden` box with `object-cover object-top`: the CDN assets were inspected (40×40 and 500×500) and are already head-and-torso studio portraits — no asset shows a full body — so the box is a guarantee against future framing drift rather than a zoom; the head touches the top edge, so any zoom would clip it. This supersedes the earlier two-tab structure; the earlier note stays as the record of what was reviewed first.

**Third review pass (2026-09-30, FPL fixtures-page reference):** the match centre expands INLINE under its fixture row (the dialog is gone) — every row carries a rotating chevron, `aria-expanded`, and one open panel is shareable via `?match=` (landing below the sticky header via `scroll-mt`); one polled payload feeds every open panel. Fixture rows gained club crests (`TeamBadge` at `size-5`). The 40px avatar is now genuinely face-zoomed: `scale-150` anchored to the TOP (a centre zoom would decapitate these assets), so the head's top edge stays in frame and the clip lands below the chest. The stats tab gained FPL's All / home / away segmented filter and a "team · position" subline in the Player cell (`PlayerRef` now carries `positionShort`); DEFCON/Bonus/GK-saves lists render two columns from `sm` up. The Gameweek header shows the date range and the local-times note. Broadcast logos (beIN/TOD) from the reference images are deliberately absent — user decision. Gate 2's player lists reuse these patterns (crests, face-zoomed avatars, team · position cells, segmented filters).

**Fourth review pass (2026-09-30, sketch-approved):** the fixtures page adopts the approved refinements. The header is centred — display-size `Fixtures`, the gameweek line flanked by the step buttons (`GameweekStepButton`), deadline, local-times note and the freshness chip; the description copy is gone. Match cards: crests in navy circles (badges outward), a centre pill carrying the current state (kickoff time / score / TBC) and the status word (`FT`, `● LIVE`) on its own line at the start edge; **FDR badges left the list** — difficulty lives on `/fdr`. Sections are now a centred title over home | away columns (`TeamSection`), rows as `Name (value)`, the grid mirroring in RTL like the rest of the site; Bonus is numeric and the star glyphs are gone (stats table included). Day headers carry the single approved tint (`--color-day-header` #EFF8FF; navy text >11:1). The gameweek subline shows the full date range with year via `formatGameweekRange`.

**Fifth review pass (2026-09-30, direct instructions):** the tab bar wraps and centres (icons hidden below `sm`, tight padding) so all five tabs fit 375px with no horizontal scrollbar; the navy circles are gone — crests render bare at `size-6`; the player placeholder stands whole (`object-contain`, never zoomed — the face crop applies to photographs only); the status word (`FT` / `● LIVE`) moved beneath the score pill, centred, in the card and its expanded header alike; day headers are solid `--color-sky` with white text — a 2.77:1 pairing, the same class of documented brand deviation as `--action`; `--color-day-header` was removed with it (docs/02d's audit note covers the family).

**Sixth review pass (2026-09-30, direct instructions):** Player stats is md-only — the trigger hides below md and the shot set follows; the tab row never wraps (four labels fit 375px in both locales at the tightened padding; icons stay hidden below `sm`); the active tab is a navy pill with white text (the sky-strong underline is gone); the `Fixtures` title sits centred on a full-width sky bar; the local-times note and the page-level freshness chip were removed from the header entirely (per-match freshness remains inside the expanded panel); the gameweek arrows carry a 1px sky border and a sky icon; a 1px `border-sky/20` divider separates the header block from the first day section.

**Seventh review pass (2026-09-30):** the title bar is navy with a `border-white/20` hairline and a `CalendarRange` icon before the H1 (sky stays on the day headers only). Timezone: FPL payload times are ISO UTC (`"...Z"`, verified against a raw snapshot); `LocalTime` gained `variant="datetime"` and the deadline line now uses it, so the deadline — like kickoff pills since Gate 1 — renders Europe/London on the server and upgrades to the viewer's zone after hydration (JS-off keeps the correct UK time). The `fixtures:check` time counts now account for the deadline `<time>` in the header.

**Performance pass (2026-09-30, approved):** the panel payload is prefetched once when the board mounts (concurrent calls collapsed by a ref) and the panel shows skeleton cards until the first payload lands — measured **39 ms from expand to rendered content** on a warm page (previously 3-16 s per expand, because every open fetched `/api/fixtures/live` cold). That route now projects each live element down to the ten stats the panel renders and each fixture to nine fields — **562 KB → 174 KB** (asserted in `fixtures:check`). `readThrough` **re-warms Redis on snapshot hits**, and `getCachedFixtures` falls back to the normalized mirror (indexed rows) before the whole-season snapshot, so repeat reads are cache-speed instead of Neon-payload-speed. The gameweek step arrows are client buttons now: `router.push` inside `useTransition`, the arrow disables and swaps its chevron for a spinner (`aria-busy`) while the next gameweek loads — the list stays visible; `loading.tsx` still covers cold loads. Unplayed fixtures skip the panel fetch entirely and show the not-started state (message + viewer-zone kick-off); BPS moved to the Bonus tab as the top 5 across the fixture.

**Historical-gameweeks + header pass (2026-09-30, approved):** finished gameweeks whose live payload was pruned everywhere now lazy-fetch once — only on a full miss, only when `Gameweek.finished` — cache for 12 h and persist a snapshot, so GW1–GW4 panels render full data again (measured: first hit 13.9 s including the upstream fetch and both writes, repeat 1.1 s from Redis). Snapshot retention is now **per endpoint**: live rows keep their last 2 per gameweek instead of sharing one global pool of 12, so every finished gameweek keeps its fallback (one row ≈ 0.6 MB; a season lands in the tens of MB — deliberate). The header drops the date range — `Gameweek 5` stands alone, the deadline sits muted beneath — and the step buttons carry visible labels (`Previous GW` / `Next GW`; Arabic unchanged) on their own row. `formatGameweekRange` was removed.

---

## 5. Gate 2 — `/players`

**Deliverables:** the filterable, sortable, paginated player list — the SEO backbone's entry point.

**Files:**
- Modify `src/server/services/players.ts` — `listPlayers(query)` + `PlayerListItem` DTO + sort whitelist.
- Create `src/app/[locale]/(site)/players/page.tsx` + `loading.tsx`.
- Create `src/components/players/filter-bar.tsx` (server-rendered GET form: search, team, position, price range), `player-table.tsx`, `player-cards.tsx` (mobile rows), `pagination.tsx`.
- Modify dictionaries (`players.*`); `docs:i18n`.
- Create `scripts/players-check.ts` + `"players:check"`.

```ts
type PlayerSortKey = "price" | "points" | "form" | "ownership" | "minutes" | "ppg" | "xgi";

type PlayerListQuery = {
  team?: number; position?: number; search?: string;
  priceMin?: number; priceMax?: number;          // tenths, inclusive
  sort: PlayerSortKey; page: number; pageSize: number; // pageSize ≤ 100
};

type PlayerListItem = {
  id: number; code: number; webName: string;
  team: TeamRef; positionId: number; positionShort: string;
  nowCost: number; selectedByPercent: number | null;
  form: number | null; pointsPerGame: number | null; totalPoints: number;
  minutes: number; expectedGoalInvolvements: number | null;
  status: string; chanceOfPlaying: number | null;
};

listPlayers(query): Promise<Fresh<{ rows: PlayerListItem[]; total: number; page: number; pageSize: number }>>
```

**Behaviour:** URL params are the state (shareable, works without JS); unknown sort keys fall back to `points`; out-of-range pages clamp; unknown team/position ids are ignored; the table exposes sortable headers as links that preserve filters; mobile renders stacked identity + stat rows; team names link to `/teams/[id]`. Player names are plain text this gate — Gate 5 turns them into links when the detail pages exist (no dead links shipped).

**Verification (`npm run players:check`):**
- Matrix: invalid sort → default; `page=9999` → last page; case-insensitive search; price bounds inclusive; `total` matches direct DB counts for several filter tuples; `rows.length ≤ pageSize`.
- HTML: default view shows 50 rows and the result count; both locales; canonical drops params; 4-width review.

---

## 6. Gate 3 — `/injuries`

**Deliverables:** the flagged-players page — the highest-intent pre-deadline surface.

**Files:**
- Create `src/server/services/injuries.ts` — `listInjuries(query)` + `InjuryItem` DTO.
- Create `src/app/[locale]/(site)/injuries/page.tsx` + `loading.tsx`.
- Create `src/components/injuries/status-badge.tsx` (shared with the player page in Gate 5).
- Modify dictionaries (`injuries.*`); `docs:i18n`.
- Create `scripts/injuries-check.ts` + `"injuries:check"`.

```ts
type InjuryQuery = { status?: "injured" | "doubtful" | "suspended" | "unavailable"; team?: number; search?: string };

type InjuryItem = {
  id: number; code: number; webName: string;
  team: TeamRef; positionShort: string;
  status: string; chanceOfPlaying: number | null;
  news: string | null;
  note: string | null;          // locale-preferred admin note, other-locale fallback
  noteUpdatedAt: string | null;
};

listInjuries(query): Promise<Fresh<InjuryItem[]>>
```

**Behaviour:** filter chips (status, team) + search; default sort = severity (`i` → `d` → `s` → `u`), then ascending chance; rows show player, team, position, status badge (FPL-aligned status colors from `02d`), chance %, the FPL news verbatim, and a DoctorFPL admin note when present (Phase 3 adds the editor; this page already renders the data). "Expected return" is only shown through the news text. Admin-note editing revalidation is Phase 3's concern. Badge color is never the sole indicator (label always present). Cross-links to Planner/Leaks are omitted until those pages exist — no dead links.

**Verification (`npm run injuries:check`):**
- Counts match `Player where status != "a"` for several filters; status filter buckets match each letter; sort order asserted; notes pick the locale with fallback.
- HTML: both locales, `dir="auto"` present on news/note containers, badge labels rendered, 4-width review.

---

## 7. Gate 4 — `/fdr` + element-summary nightly sync

**Deliverables:** the signature FDR grid, the shared FDR cell module, and the nightly player-history sync that Gate 5's player pages depend on (decision 3).

**Files:**
- Create `src/server/services/fdr.ts` — `fdrGrid(from, count)` + DTO.
- Create `src/components/fdr/fdr-cell.tsx` + `fdr-legend.tsx` — the palette maps (`FDR_CELL`, `FDR_SWATCH`) migrate here from the dead preview, with a light-surface legend.
- Create `src/app/[locale]/(site)/fdr/page.tsx` + `loading.tsx`.
- Delete `src/components/fixture-difficulty-preview.tsx` + `src/lib/fixture-difficulty-sample.ts` (dead code; the real grid replaces it).
- Modify `src/lib/fpl-types.ts` — type the consumed `FplElementSummary.history` fields (round, total_points, minutes, goals_scored, assists, clean_sheets, goals_conceded, bonus, bps, value, selected, opponent_team, was_home, kickoff_time, team_h_score, team_a_score).
- Create `src/server/sync/element-summary.ts` — `syncElementSummaries({ limit? })` + `runElementSummaryJob()`.
- Create `src/app/api/cron/element-summary/route.ts` — secret-guarded; `maxDuration = 300`.
- Modify `vercel.json` — add `{ "path": "/api/cron/element-summary", "schedule": "0 2 * * *" }` (daily — Hobby-compatible schedule; duration caveat in §10).
- Modify `src/app/api/health/route.ts` if it enumerates jobs — it must report four jobs.
- Modify dictionaries (`fdr.*`); `docs:i18n`.
- Create `scripts/fdr-check.ts` + `scripts/element-check.ts` + package scripts.

```ts
type FdrCell = { gameweekId: number; opponent: TeamRef; home: boolean; difficulty: number };
type FdrRow = { team: TeamRef; cells: Array<{ gameweekId: number; fixtures: FdrCell[] }> };
fdrGrid(from: number, count: number): Promise<Fresh<{ gameweeks: number[]; rows: FdrRow[] }>>
```

**Job behaviour:** fetch all `Player.id`s from the mirror; process in waves of ~10 concurrent `fetchElementSummary(id)` with a short inter-wave delay (spread the burst; target < 3 minutes); **no in-run retry** — the nightly cadence is the retry (same rationale as the live job); each success writes Redis `element:{id}` (6h TTL) and a snapshot row (waves of 100); failures are counted, and the job is marked `FAILED` when the failure share exceeds 10%; one `deleteMany` prunes element-summary snapshots older than 3 days (keeps ≥ 3 nights of fallback); `SyncRun` job name `element-summary`; `limit` exists solely for verification. Between Redis expiry and the next nightly run, reads fall to the snapshot (element freshness window is 24h, so last night's snapshot reads as fresh).

**Grid behaviour:** rows alphabetical by team (default) — no sorting extras; columns = `from` GW + count (default current → +5; control sets 4/6/8/10 and prev/next windows via `?from`/`?count`); each cell = opponent short name + H/A + side-specific difficulty color; double GWs stack two chips; blank GWs are a muted "—"; legend uses the official palette; mobile is horizontal scroll with a sticky team column, starting at the right edge in RTL. `from`/`count` clamp to the season's gameweek range; canonical drops both params.

**Verification (`npm run fdr:check` + `npm run element:check`):**
- fdr: cell count per team equals DB fixtures in range; a double GW renders two chips; a blank GW renders the muted cell; RTL scroll-start asserted; canonical drops params; both locales; 4-width.
- element: limited run of 15 players → Redis envelope + TTL bounds per player, snapshot rows written, `SyncRun` SUCCESS, second limited run idempotent; deleting one player's Redis key makes the read fall back with `source: "snapshot"`; `/api/health` lists four jobs; the route rejects a missing/wrong secret with 401 (nothing on port 3000; verify on 3100).
- Battery.

---

## 8. Gate 5 — `/teams/[id]` + `/players/[id]` + SEO + cache hooks + CWV

**Deliverables:** the two composite pages (1,334 player pages + 20 team pages across locales), the link retrofit, sitemap/robots, `revalidateTag` hooks, and the performance pass.

**Files:**
- Create `src/server/services/teams.ts` — `getTeamPage(id)` (composes `listTeamFixtures` from `fixtures.ts`).
- Modify `src/server/services/fixtures.ts` — add `listTeamFixtures(teamId, { from, count })`.
- Modify `src/server/services/players.ts` — `getPlayerPage(id)` (composite).
- `src/lib/team-badge.ts` + `src/components/team-badge.tsx` — **created in the Gate 1 review pass** (70px shield by `Team.code`, verified 200; initials-chip fallback). Team pages reuse them.
- Create `src/components/teams/team-header.tsx`, `squad-table.tsx`; `src/components/players/player-header.tsx`, `player-history-table.tsx`, `price-history.tsx`.
- Create `src/app/[locale]/(site)/teams/[id]/page.tsx` + `loading.tsx`; `src/app/[locale]/(site)/players/[id]/page.tsx` + `loading.tsx`.
- Link retrofit: player links in `players` list rows, `injuries` rows, and the team squad table (first time `/players/[id]` exists).
- Create `src/app/sitemap.ts` (home + the four list routes + 20 team pages + all player pages, ×2 locales, with alternates; `revalidate = 86400`) + `src/app/robots.ts`.
- Modify the four cron routes — `revalidateTag("bootstrap" | "fixtures" | "player-pages")` after success.
- Modify dictionaries (`teams.*`, `player.*`); `docs:i18n`.
- Create `scripts/pages-check.ts` + `"pages:check"`.

```ts
getPlayerPage(id): Promise<{
  player: Fresh<PlayerDetail>;        // header stats + identity
  history: Fresh<PlayerHistoryEntry[]>; // element-summary history, may be null pre-population
  fixtures: Fresh<FixtureListItem[]>;   // next 5 team fixtures with FDR
}>
getTeamPage(id): Promise<{
  team: Fresh<TeamDetail>; squad: Fresh<PlayerListItem[]>;
  fixtures: Fresh<FixtureListItem[]>; results: Fresh<FixtureListItem[]>;
}>
```

**Player page sections:** header (500/110 photo, name, team badge + link, position, status badge when flagged); price + ownership + form + total points strip; secondary stats (minutes, PPG, goals, assists, xG, xA, xGI, bonus, BPS, ICT); upcoming fixtures with FDR chips; per-GW history table (GW, opponent + H/A, result, MIN, PTS, BPS, BONUS, price at GW); price history summary derived from `history[].value` (season start from `nowCost − costChangeStart`, last ≤10 changes with deltas, up/down arrows). When `history` is null: the page renders fully with "match history will appear after the next nightly refresh". Unknown/non-numeric id → 404. ISR 3600, `dynamicParams`, `Person` JSON-LD, per-id canonical + metadata via dictionary templates with `{player}`/`{team}`/price placeholders.

**Team page sections:** header (badge, name, compact strength strip for attack/defence home/away); squad grouped GK/DEF/MID/FWD (photo, name, price, ownership, form, points, status flag) with player links; next 5 fixtures with FDR; last 3 results with scores; per-section freshness chips (squad = bootstrap, fixtures = fixtures). `SportsTeam` JSON-LD; 404 for unknown ids.

**Verification (`npm run pages:check`):**
- Team squad row count equals DB `Player` count for the team; player history rows equal the element payload's history length for a populated player; both 404 paths return the not-found page; player page renders without history when the summary is absent.
- Sitemap contains home + the four list routes, all 20 teams and all players × 2 locales with alternates; robots references it; sitemap is not locale-redirected (extension in the middleware matcher).
- `revalidateTag` observable: touch a mirrored row + call the tag path → the rendered value updates before the time window expires.
- Internal-link crawl: no 404s across the six pages in both locales.
- Lighthouse mobile on the six pages: LCP < 2.5s, INP < 200ms, CLS < 0.1; fix findings in-gate.
- Battery + build (port 3000 clear) + final 4-width × EN/AR pass across all pages.

---

## 9. Out of scope (deferred)

- **Home page** — Phase 3, with the articles/leaks/carousel/Planner content it needs (decision 1).
- `/teams` index — teams are reachable from fixtures, players and FDR rows; add later if crawl data asks for it.
- Player detail extras: past-season table (`history_past`), comparison tools, per-fixture DEFCON breakdown.
- Element read-through fetch on request (rejected permanently — decision 4).
- Admin note editing UI and its revalidation (Phase 3).
- Ad placements on data pages (Phase 8 placement map; `AdSlot` renders nothing until enabled).
- Arabic player/team names (Phase 1 decision 1).
- xPts, Top Transfers, captaincy — later phases.

---

## 10. Environment & rollout checklist

1. No new environment variables. `CRON_SECRET` already covers the new cron route.
2. After deploying Gate 4, trigger `/api/cron/element-summary` once manually (secret header) and confirm Redis + snapshots populate and `/api/health` shows all four jobs; the nightly schedule then maintains it.
3. Duration: the element job targets < 3 minutes and needs a function limit above the Hobby ceiling (same caveat as bootstrap in `docs/04 §9`); on Hobby, either accept the limitation on the first deploy or move the trigger to QStash with the existing pattern.
4. Gate 5 deploy: confirm `revalidateTag` hooks fire from cron routes and the sitemap resolves (no locale redirect on `/sitemap.xml`).
5. Watch the first matchday: live-window polls are 2 calls/min per open panel (rate limit 60/min/IP); adjust the window constants if QStash/FPL volume needs it.
6. Re-run `npm run docs:i18n` after any dictionary change so `docs/03` stays generated.

---

*End of Phase 2 implementation plan — v1.0, draft for review, 2026-09-29.*
