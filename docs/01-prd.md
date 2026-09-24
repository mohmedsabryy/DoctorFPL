# DoctorFPL — Product Requirements Document (PRD)

| Field | Value |
|---|---|
| **Document** | `docs/01-prd.md` |
| **Version** | 1.3 — captaincy scope change |
| **Status** | **Approved** — v1.3 signed off 2026-09-22 |
| **Date** | 2026-09-22 |
| **Owner** | Founder (solo developer) |
| **Session** | Session 1 — PRD + Roadmap |
| **Next session** | Session 2 — Architecture, DB Schema, API Contract |

---

## Contents

1. [Overview & Vision](#1-overview--vision)
2. [Audience & Personas](#2-audience--personas)
3. [Goals & Success Metrics](#3-goals--success-metrics)
4. [Non-Goals](#4-non-goals)
5. [Feature Requirements](#5-feature-requirements)
6. [Data Sources & Integration Risks](#6-data-sources--integration-risks)
7. [Monetization & Ad Strategy](#7-monetization--ad-strategy)
8. [SEO & Performance Requirements](#8-seo--performance-requirements)
9. [Localization (EN / AR / RTL)](#9-localization-en--ar--rtl)
10. [Content & Admin Operations](#10-content--admin-operations)
11. [Legal & Compliance](#11-legal--compliance)
12. [Roadmap & Build Order](#12-roadmap--build-order)
13. [Resolved Decisions](#13-resolved-decisions)
14. [Risks & Mitigations](#14-risks--mitigations)

---

## 1. Overview & Vision

**DoctorFPL** is a Fantasy Premier League (FPL) content and tools website serving Arabic- and English-speaking FPL managers. It combines automatically synced data from the unofficial FPL API with manually curated editorial content, and pairs them with community tools that no competitor links together.

**Revenue model:** display advertising (Google AdSense first, swappable later). Traffic, engagement, SEO, and page speed are therefore first-class product concerns — not afterthoughts.

**Distribution advantage:** an existing Facebook page of roughly 200,000 FPL/Premier League followers provides day-one traffic and an audience to seed feedback and signups.

**Launch model:** *big-bang.* All 15 features ship together. The public does not see the site until it is complete, preceded by a one-week invite-only soft launch.

**Vision statement:**
> The fastest, most complete pre-deadline destination for FPL managers — where official data, expert thinking, breaking leaks, and a real planning tool live on one page, in the language you think in.

### 1.1 The product's stated moats

Three things deliberately differentiate DoctorFPL from existing FPL sites:

1. **Structured expert aggregation.** Expert picks are stored as structured data, not just embedded tweets, enabling aggregation ("7 of 12 experts captain Salah") and search.
2. **A Planner wired into content.** The Team Planner surfaces each player's live leak/injury status and expert ownership, warning the user when they pick a flagged player. No competitor does this.
3. **Arabic parity.** Full Arabic UI and content with RTL support, where most competitors treat Arabic as an afterthought.

---

## 2. Audience & Personas

### 2.1 End users

**Persona A — "The Deadline Scrambler" (primary, largest volume)**
Casual-to-mid FPL manager. Visits 1–3 times per gameweek, almost always in the 24 hours before the deadline. Wants: fixture difficulty, injury news, leaks, expert consensus, a quick captain decision. Device: mobile, on mobile data, impatient. Success = they find the answer in under 60 seconds.

**Persona B — "The Grinder" (high engagement, small volume)**
Obsessive manager. Visits daily, reads stats, tracks price changes, plans transfers weeks ahead, uses the Planner repeatedly. Device: mix of desktop and mobile. Success = they return every day and spend 10+ minutes per session. This persona drives return-visitor % and ad impressions.

**Persona C — "The Arabic-first Manager" (large, underserved)**
Prefers Arabic-language analysis and RTL reading. Currently forced into English-only tools. Success = the site feels native in Arabic, not translated.

### 2.2 Internal users (admin CMS)

**Admin** — full control: publish, delete, manage users and roles, configure gameweek settings.
**Editor** — create and edit drafts; cannot publish or delete.

---

## 3. Goals & Success Metrics

The business is ad-funded, so the true revenue driver is **RPM × pageviews**, and RPM itself rises with engagement quality. Metrics are tracked as a set, with monthly sessions as the headline.

| # | Metric | Why it matters | Month 1 | Month 3 | Month 6 | Year 1 |
|---|---|---|---|---|---|---|
| 1 | **Monthly sessions** *(primary)* | Opens premium ad networks; headline growth number | 15–25k | 40k | 100k | 250k |
| 2 | **Pages per session** | Directly multiplies ad impressions | 3+ | 3.5+ | 4+ | 4+ |
| 3 | **Return visitor %** | Retention = compounding traffic; reduces reliance on Facebook | 15% | 20% | 25% | 30% |
| 4 | **Organic traffic %** | SEO is the durable channel | — | 20% | 40% | 55% |
| 5 | **Average session duration** | Signals Planner/content quality; lifts RPM | Tracked | Tracked | Tracked | Tracked |
| 6 | **AdSense RPM** | The actual money metric | Benchmark after 30 days live | | | |

**Rationale:** Facebook's organic reach has declined to roughly 2–5% of followers, so Month 1 cannot be assumed at the previous 50k estimate despite the 200k page size. These targets are deliberately realistic-but-ambitious. Metrics 5 and 6 are tracked from launch but carry no fixed target yet — RPM is benchmarked after 30 days live.

**Measurement:** all KPI metrics are measured through the product analytics service (Section 6.5), independent of AdSense's internal reporting.

**Secondary goals:** reach soft-launch stability with zero critical bugs; keep Core Web Vitals "Good" on mobile; achieve majority of content published in both languages.

---

## 4. Non-Goals

Explicitly **out of scope** for launch, to protect the schedule:

- Live in-play commentary or minute-by-minute match text.
- Native iOS/Android apps (responsive web only).
- Paid subscriptions, paywalls, or premium membership.
- User-generated content beyond captaincy voting (no forums, no user articles, no comments at launch).
- Fantasy mini-leagues, head-to-head, or draft games.
- No Twitter/X embeds or API calls — expert picks are stored as structured data; an expert's Twitter handle may be stored and shown as plain text for attribution.
- Betting odds or gambling integrations.
- A public REST API for third parties.
- Multiple languages beyond English and Arabic.
- User reactions on content (❤️ / 🔥) — deferred to v2.
- Live FPL Team Mirror (viewing your actual squad live during matches) — not in scope.

---

## 5. Feature Requirements

Features are grouped: **A) FPL API-driven**, **B) admin-curated**, **C) community & tools**, **D) notifications**. Each entry states its purpose, the data source, the admin/user workflow, and localization notes.

### Account model (applies across A–D)

Accounts are **optional for browsing** — anonymous visitors see all content with no barrier. Signing in is required only for actions that need a persistent identity: **captaincy voting**, **cross-device squad saving**, and **Telegram linking**.

Authentication options: **email + password (primary)**, plus **Google OAuth** and **Facebook OAuth**. The sign-in UI must always state what an account unlocks. This keeps the pre-deadline spike barrier-free while preserving clean, user-linked data for votes and saved squads.

**FPL Manager ID** is an optional field on the user account (`fplManagerId`), set **from settings only** — never during signup. Signup is account creation and nothing else; keeping configuration out of it reduces friction and leaves exactly one place to manage the ID. Before an ID is saved it is **verified against the FPL API** (`entry/{id}/`) in a confirmation dialog showing the manager name, team, country and rank, so a stored ID is always a real one. This is the only early use of the FPL API: the full caching/queueing pipeline still arrives in Phase 1, behind the same seam. Users can unlink or replace the ID at any time.

### A. FPL API-driven features

#### F1 — Fixtures of the Gameweek (LIVE, with BPS & DEFCON)
- **Purpose:** The default landing view on matchdays: every fixture in the current GW, updated live.
- **Requirements:** Fixture list grouped by GW; live score; kickoff time (localized); per-fixture player detail showing **BPS** (bonus points system) and **DEFCON** (defensive contribution) as they update during matches.
- **Data source:** `fixtures`, `event/{gw}/live` (FPL API) — polled server-side, cached in Redis with a short TTL and mirrored to Postgres.
- **Live behaviour:** Near-real-time updates during matches (target 30–60s TTL); no browser-side calls to the FPL API.
- **Localization:** Team names localized (English + Arabic mapping). Date/time in local locale.

#### F2 — Players & Teams Statistics
- **Purpose:** Searchable/browsable stats for every player and club — the SEO backbone.
- **Requirements:** Player list with filters (team, position, price, form, ownership, points, minutes); player detail page (fixtures, form, per-90 stats, price history); team pages with squad and stats.
- **Data source:** `bootstrap-static`, `element-summary/{player_id}`, `fixtures`.
- **SEO:** Each player and team is an indexable SSR page with unique metadata and structured data.
- **Localization:** Arabic player/team names via the maintained mapping dataset.

#### F3 — FDR Table (Fixture Difficulty Rating)
- **Purpose:** The classic fixture-difficulty grid used for planning transfers.
- **Requirements:** Teams × next N gameweeks, colour-coded by difficulty using the **exact official FPL palette** so users recognize it instantly (see tokens below). Toggle between the official overall FDR and community attack/defence splits if available.
- **Data source:** `fixtures`.
- **Localization:** RTL-safe grid (must read correctly right-to-left in Arabic).

**FDR palette (fixed, matches FPL official):**

| Rating | Background | Text |
|---|---|---|
| 1 | `#375523` | white |
| 2 | `#01FC7A` | dark navy |
| 3 | `#E7E7E7` | dark navy |
| 4 | `#FF1751` | white |
| 5 | `#80072D` | white |

#### F4 — Suspensions & Injuries
- **Purpose:** Central injury/suspension status — among the highest-intent pre-deadline searches.
- **Requirements:** List of flagged players with status (injured / doubtful / suspended / unavailable), expected return, and news snippet. Sortable by team and severity. Cross-links to Planner and Leaks.
- **Data source:** `bootstrap-static` (player status fields), supplemented by admin notes.
- **Localization:** News text may be admin-authored in both languages.

### B. Admin-curated features

All B-features are created through the admin CMS (Section 10) and support **draft → published** states, scheduling, and bilingual fields.

#### F5 — Top Transfers & Popular Transfers (two separate features)
- **Purpose:** Guide transfer decisions — both raw market activity and curated "best swap" recommendations.
- **Top Transfers (fully automatic, no admin input):** Derived directly from the FPL API's `transfers_in_event` / `transfers_out_event` fields on `bootstrap-static`, ranked by volume per GW.
- **Popular Transfers (admin-curated sell/buy pairs):** The admin selects a player **sold** and a player **bought**. The system renders a SELL/BUY visual (player cards + mini price-trend chart + net profit/loss) with each player's stats side by side. Price-trend data comes from `element-summary/{player_id}`.
- **Net profit/loss definition:** the **price difference between the sold and bought player** — e.g. sold at £5.7m, bought at £6.1m = **£0.4m loss to the bank**. This is a plain price delta only; no combined or invented metric.
- **Deliberately not auto-generated from expert data** — kept simple by design.
- **Data source:** Top Transfers = FPL API; Popular Transfers = admin curation + FPL API (stats/price trends).

#### F6 — Articles
- **Purpose:** News and analysis; primary SEO content engine.
- **Requirements:** Title, slug, cover image, category/tags, rich-text body, author, publish/schedule, bilingual versions, related-articles. Auto-link player names in body text to player pages.
- **SEO:** `NewsArticle` structured data, sitemap entries, OG/Twitter cards (per language).

#### F7 — Leaks
- **Purpose:** Fast-published insider tips ("Player X will start", "Player Y not travelling") — the highest-urgency content type.
- **Requirements:** Short-form, timestamped, credibility field, source optional, expected-return/confidence indicator. Must be publishable in seconds from admin (mobile-friendly admin UI). Linked to relevant player(s) so it surfaces in the Planner and player pages.
- **SEO:** Indexable but time-sensitive; may use `NewsArticle`.

#### F8 — Press Conferences
- **Purpose:** Pre-gameweek manager updates in one place.
- **Requirements:** Per-club, per-GW entry with manager quotes, key takeaways, and impact on FPL assets. Bilingual.

#### F9 — Predicted Lineups
- **Purpose:** Our predicted starting XI for each real PL club.
- **Requirements:** Per club per GW; a pitch-style visual (using the shared pitch-rendering component) with confidence notes and last-updated timestamp. Bilingual.

#### F10 — Team of the Week (TOTW)
- **Purpose:** Editorial "best XI of the gameweek" showcase.
- **Requirements:** Admin-selected XI from the completed GW, rendered on the shared pitch component, with rationale. Archive of past TOTWs; SEO landing page per GW.

### C. Community & tools

#### F11 — Captaincy Hub: candidate list (admin-curated)
- **Purpose:** Curate the captaincy shortlist for the poll.
- **Requirements:** Admin selects candidate players per GW with optional notes/rationale and a "featured" flag. Published as the poll's option set.

#### F12 — Captaincy Hub: voting (LOGIN-ONLY)
- **Purpose:** Community consensus on captaincy — a strong engagement and return-visit driver.
- **Requirements:**
  - **Voting requires a logged-in user. No anonymous tier, no cookie/IP tracking, no device fingerprinting.**
  - One vote per user per gameweek; **a user may change their vote until the deadline** (last vote counts).
  - Every vote row stores `user_id` (and `gameweek_id`), enabling clean per-user constraints at the database level.
  - **Results are revealed in real time to all users** — no preference toggle.
  - **Voting closes automatically at the deadline**, enforced server-side with a **5-minute safety margin** so a lagging sync can never allow a late vote. After close: a **"Voting Closed"** badge appears, cast buttons are disabled by a client-side timer that flips at the exact deadline moment without a reload, and the page transitions to a **Final Results** view (winner highlighted, final percentages, total voters, `finalizedAt`, "Final" badge). The poll is archived per GW at `/captaincy/gw-{n}`, matching the experts archive pattern.
  - **Share Results as image:** after close, a "Share Results" button generates a PNG result card (via `@vercel/og`) for download or Facebook sharing. The same URL doubles as the page's `og:image`, so social shares render the result card automatically — a deliberate free-traffic growth lever.
- **Sign-in:** **email + password (primary) + Google OAuth + Facebook OAuth**. The sign-in UI must state clearly what an account unlocks: *save squads across devices, Telegram notifications, and voting.*
- **Data source:** Candidate list (admin) + votes (users) + event deadline (FPL API).
- **Localization:** Full bilingual UI; poll labels and candidate notes translatable.

#### F13 — Expert Formations (pre-deadline) + Influencer Picks (post-deadline) — **flagship feature**
- **Purpose:** Aggregate FPL experts' picks in one place. This is the #1 pre-deadline traffic driver.
- **Pure structured data, rendered on the shared pitch component — no embeds or external dependencies** (an expert's handle is stored as plain text for attribution only). Full workflow:

  **1. Experts are pre-loaded (once), not created per entry.** The `experts` table holds: name, photo, bio, **FPL manager ID**, **Twitter handle** (plain text for attribution — never embedded), tier (Legend / Pro / Rising), status (active/inactive). Admins pick an expert from a dropdown when creating an entry.

  **2. Entry creation is auto-populated from the FPL API.** On selecting an expert + gameweek, the system fetches:
  - Current event from `bootstrap-static` (admin may override the GW).
  - The expert's last-GW squad via `entry/{manager_id}/event/{last_gw}/picks/` → starting XI, bench, captain, vice-captain, chip used.
  - Actual per-player points via `event/{last_gw}/live/`.
  - `entry/{manager_id}/` → Overall Rank, GW Points, Live Rank, Last GW Rank, bank, team value.
  - Points and ranks are **never** entered manually.

  **3. "Clone from Last GW."** Admin copies the previous squad as a starting point and then freely edits: remove/add players, change captain/vice, reorder bench, adjust formation. The system detects transfers by diffing cloned vs. edited squads.

  **4. Auto-generated transfer cards.** For every detected transfer, the system builds a visual card — SELL side and BUY side with player photo, name, position, price, price-trend arrow, and a mini line chart, plus side-by-side comparison metrics (xPts / Form / Ownership). Sources: `element-summary/{player_id}` + `bootstrap-static`. Admin only selects which players were sold/bought.

  **5. Stats strip above the squad** (for the Last-GW review): GW number + chip badge, GW points, captain points, Live Rank (with ↑↓ arrow), Overall Rank, Last GW Rank, and rank change (green pill if positive, red if negative) — all auto-populated.

  **6. Entry body is a full article:** title, rich-text editor (bold/italic/links, image upload, markdown shortcuts, auto-linking player names to player pages), and draft / publish / scheduled-publish.

  **7. Archive per expert:** profile page and per-entry pages, filterable by season and GW, paginated.
  - `/experts/{slug}/` → profile
  - `/experts/{slug}/gw-{number}/` → individual entry

  **8. Expert profile page:** bio + FPL ID + Twitter handle (shown as `@handle`, plain text, not embedded), career stats (Overall Rank, Best Rank, Total Points), all past entries, follow button (for notifications).

  **9. "Download as Image"** on every entry: generates a PNG with the squad on a pitch, expert name + photo, stats strip, and DoctorFPL logo + URL.

- **Influencer Picks (post-deadline) — deliberately lighter than experts.** Each influencer has an FPL ID. **After the deadline**, the system fetches their **actual** squad from the FPL API (not a prediction) and renders it with the same shared pitch component; the admin may optionally add a short comment. There is no manual squad or stat entry, and the influencer's archive builds itself automatically from the API over time. *Experts predict before the deadline; influencers show what they actually played after it.*
- **Localization:** UI and article bodies bilingual; expert names/tiers localized where sensible.

#### F14 — Team Planner (largest single build)
- **Purpose:** Interactive squad planning that keeps users on-site for long sessions (retention + ad impressions).
- **Requirements:**
  - **Full FPL rules engine:** valid 15-man squad (2 GK / 5 DEF / 5 MID / 3 FWD), £100m budget, max 3 players per club, select starting XI + captain/vice, bench order, chip awareness (Wildcard / Free Hit / Bench Boost / Triple Captain).
  - **No auto-substitution logic.** Auto-subs belong to a live team mirror (out of scope, Section 4); the Planner is strictly forward-looking.
  - **Drag & drop** squad building with real-time validation and budget tracking.
  - **Import my FPL team by ID:** user enters their FPL team ID and the system loads their real current squad to edit (reuses the same `entry/{manager_id}` endpoints as F13).
  - **Unlimited saved squads:** logged-in users can save as many squads as they like — no cap (a deliberate v1 differentiator vs. competitors who limit drafts). Anonymous users get local persistence.
  - **Content overlays (the moat):** each player shows live leak/injury status and expert ownership; the Planner warns when the user selects a flagged player.
  - **Next 3 Fixtures widget:** positioned above the pitch, near the budget/formation stats — shows the user's next 3 gameweeks of fixtures per player, colour-coded with the FDR palette (data source: `fixtures`).
  - **xPts column:** an expected-points value shown next to each player's name, from DoctorFPL's own statistical model (below).
  - **Squad Rating (0–100):** shown in the control panel, comparing the user's squad to the optimal squad (below).
- **xPts model (v1) — statistical, no ML:** `xPts = (Form × 0.30) + (Minutes_Prob × 0.25) + (FDR_Factor × 0.20) + (xG_xA_per90 × 0.15) + (Team_Strength × 0.10)`. All inputs come from the FPL API. The model is our own; weights are refined over time against actual data.
- **Squad Rating:** `Squad Rating = (sum of the user's squad xPts / sum of the optimal squad xPts) × 100`, where the **optimal squad** is the highest-xPts valid 15-man squad respecting FPL rules (2/5/5/3, £100m, max 3 per club) — computed by simple selection/sort, no ML.
- **Scope guard (v1):** xPts and Squad Rating are a **pure statistical model**, **not** linked to DoctorFPL's own content (Leaks, Experts, Injuries). That integration is deferred to v2. The content overlays above remain content-driven.
- **Data source:** `bootstrap-static`, `fixtures`, `entry/{manager_id}`, plus Leaks/Injuries/Expert data (overlays only).
- **Localization:** fully bilingual; pitch layout must mirror correctly in RTL.

### D. Notifications

#### F15 — Telegram Bot notifications
- **Purpose:** Real-time push to subscribers — pull users back to the site at high-intent moments.
- **Triggers:**
  - **Deadline approaching — multi-tier and user-customizable: T-24h, T-6h, T-2h, T-1h, T-30m, T-10m.** Default selection: **T-24h + T-2h + T-10m**, adjustable from user notification settings.
  - New article published.
  - New expert formation published.
  - New leak published.
  - New press conference published.
  - Captaincy voting opened.
- **Requirements:** users connect their Telegram account from the website (via a one-time linking code after login); manage preferences; unsubscribe. Queued through Redis; delivered via the Telegram Bot API.
- **Localization:** message text respects the user's language preference.
- **Note:** built at Phase 7 because its triggers depend on Phases 3–4 content.

---

## 6. Data Sources & Integration Risks

### 6.1 FPL API (unofficial)

| Endpoint | Used for |
|---|---|
| `bootstrap-static` | Players, teams, gameweeks, prices, statuses, ownership, transfers in/out, `current_event` |
| `fixtures` | Schedule and fixture difficulty |
| `event/{gw}/live` | Live points, BPS, DEFCON during matches |
| `element-summary/{player_id}` | Per-player history, form, price history |
| `entry/{manager_id}` | Expert/user overall rank, GW points, bank, team value |
| `entry/{manager_id}/event/{gw}/picks/` | Expert/user squad, captain, vice, chip |

**Risks & mandatory handling:**
- **Unofficial / can change or go down.** Never call it from the browser. All access is server-side.
- **Aggressive caching required.** Redis short-TTL for live data (30–60s), Postgres mirror for everything else.
- **Fallback logic required.** If the API fails, serve last-known-good data with a visible "last updated" timestamp.
- **Rate-limit discipline.** Polling and sync jobs must be scheduled and batched, never triggered per user request. Expert entries multiply the number of `entry/*` calls — cache them.
- **Season rollover.** Endpoints and IDs reset between seasons; the pipeline must handle a new season cleanly.

### 6.2 Arabic name-mapping dataset
The FPL API returns player/team/position names in **English only**. A maintained mapping table (player ID → Arabic name, team ID → Arabic name, position → Arabic label) is required for Arabic parity. This is a **standalone workstream** and a **Phase-1 deliverable**.

### 6.3 Telegram Bot API
Standard Bot API. Redis used as the notification queue. Must handle blocked/deleted chats gracefully.

### 6.4 Hosting, infrastructure & platform services

| Concern | Service |
|---|---|
| App hosting | **Vercel** (SSR/ISR, edge/CDN, scheduled jobs) |
| Database | **Neon** PostgreSQL |
| Cache + job queue | **Upstash** Redis (short-TTL live cache + Telegram queue) |
| Transactional email | **Resend** (password reset, email verification) |
| Product analytics | **Plausible** or **Umami** (privacy-friendly, GDPR-compliant) — required for the KPI tracking in Section 3, independent of AdSense's internal numbers |
| Error tracking | **Sentry** (free tier) |
| Abuse protection | **Cloudflare** in front of Vercel (DDoS protection + WAF), plus Vercel's built-in DDoS baseline |

### 6.5 Rate limiting & abuse protection
- **Upstash Rate Limit** on all public API routes (e.g. **60 requests/min per IP**).
- **Cloudflare** in front of Vercel for DDoS protection and a Web Application Firewall (WAF).
- **Trusted client IP:** auth rate-limit buckets key on Cloudflare's `cf-connecting-ip` header. That header is only trustworthy while **Cloudflare is the sole ingress path** to the Vercel origin — if the `*.vercel.app` URL stays directly reachable, a client can set the header itself and mint a fresh bucket per request. The origin must be reachable only through Cloudflare. (Deliberately **no** fallback to `x-forwarded-for`: the leftmost token of a forwarded chain is client-controlled unless every hop is trusted.)
- **Vercel's built-in DDoS protection** as the baseline layer.
- **Telegram bot command rate limit** to prevent bot spam/abuse.

---

## 7. Monetization & Ad Strategy

- **Network:** Google AdSense first (easiest approval, no traffic minimum), integrated through the project's own **`<AdSlot>` component** so the network can be swapped (Ezoic / Mediavine) later without touching page code.
- **No layout shift:** every slot has a **fixed, reserved size**, so ads cause no CLS.
- **Lazy-load below the fold;** never block above-the-fold content rendering.
- **No intrusive interstitials** (protects SEO and UX).
- **Desktop + mobile slot strategy:** distinct placement maps per breakpoint (to be detailed in the architecture/design sessions).
- **Ad containers stay brand-neutral** — they must not fight the brand palette.
- `ads.txt`, consent integration (see Section 11), and an **ad kill-switch** (used during soft launch and available in emergencies).

### 7.1 Brand palette & design tokens

**Brand palette (light theme, white background):**

| Role | Color | Hex | Use |
|---|---|---|---|
| Primary | **Navy** | `#0B1E42` | Header, headings, primary text, structure |
| Accent | **Sky** | `#0EA5E9` | CTAs, links, active states |
| Detail | **Pink** | `#F472B6` | Subtle highlights and badges only |
| Danger | **Red** | `#E63946` | Errors, injuries, destructive states |
| Background | **White** | `#FFFFFF` | Page background |

> **Burnt Orange `#F25C05` is retired as a brand color.** It survives only as `#FF9E2C` inside the player-status palette below.

**Player status colors (FPL-aligned — used only on player cards and the pitch):**

| Status | Hex |
|---|---|
| Available | `#00FF87` |
| 75% chance | `#FFE65A` |
| 50% chance | `#FF9E2C` |
| 25% chance | `#FF1751` |
| Injured / Suspended | `#E63946` |

**FDR palette:** fixed official FPL values — see F3 above.

**Not brand tokens:** the share-card greens (`#1A9A56` / `#21B366`) are scoped to the share image only (see `docs/02c-player-card.md`).

**Deferred:** shadcn/ui semantic tokens (`--background`, `--primary`, `--foreground`, …) arrive when shadcn/ui is installed; semantic success/warning/info tokens and dark mode are out of scope.

---

## 8. SEO & Performance Requirements

- **Rendering:** SSR/ISR for all public pages — no client-side-only rendering of indexable content.
- **Metadata:** unique title/description per page and per language; canonical URLs.
- **Structured data:** `NewsArticle` (articles/leaks), `SportsEvent` (fixtures), player/team pages, and `FAQPage` where relevant.
- **International SEO:** `hreflang` for EN/AR, language-specific sitemaps.
- **Core Web Vitals:** target "Good" on mobile (LCP, INP, CLS). Ad slots must not regress CLS.
- **Performance:** image optimization, font strategy (self-host/subset where possible), and a **load test simulating pre-deadline spike traffic (10–50× normal)** before launch.

---

## 9. Localization (EN / AR / RTL)

The policy is a strict split between **UI strings**, **content items**, and **data names**:

- **UI strings — 100% bilingual at launch (non-negotiable).** Every button, label, date, table header, form, and error message exists in English and Arabic. No untranslated UI ships.
- **Content items — authored in both languages by the admin, never auto-translated.** Articles, leaks, press conferences, predicted lineups, TOTW entries, expert bios, etc. are written in EN and AR by a human. Per-item language completeness is tracked in the CMS and surfaced as a badge (e.g. **"AR missing"**) so gaps are always visible.
- **Player/team/position names — 100% bilingual via the Arabic mapping dataset (Section 6.2).** A Phase-1 deliverable, not a later phase-in.
- **Routing:** language-prefixed routes (e.g. `/en/...`, `/ar/...`) with a persistent language switcher.
- **RTL:** Arabic uses a mirrored layout; all components (tables, FDR grid, pitch/formation visuals, Planner) must render correctly right-to-left.
- **Typography:** body **Inter**, headings **Barlow Condensed**, Arabic **IBM Plex Sans Arabic**.

---

## 10. Content & Admin Operations

- **Roles:** **Admin** (full control, publish, delete, manage users/roles, GW settings) and **Editor** (create/edit drafts; cannot publish or delete).
- **Workflow:** draft → published, with scheduled publishing and **per-item bilingual completeness tracked as a badge** (e.g. "AR missing").
- **Editor capabilities:** rich-text editing (bold/italic/links, image upload, markdown shortcuts), auto-linking of player names, cover images, categories/tags.
- **Media:** image upload + storage and optimization for web.
- **Cadence (typical GW):** press conferences → leaks → predicted lineups → expert formations (pre-deadline) → captaincy poll → live fixtures → TOTW (post-GW) → influencer picks.
- **Mobile-friendly admin:** leaks must be publishable in seconds from a phone.

---

## 11. Legal & Compliance

- **Cookie consent:** **Google's Certified CMP** (Consent Management Platform), presented as a **bilingual (AR/EN) consent banner**, consent-gating all advertising/tracking technology.
- **Privacy Policy** (separate page) and **Terms of Service**, both in EN and AR.
- **`ads.txt`** configured for AdSense.
- **Trademark disclaimer:** DoctorFPL is **not affiliated with the Premier League or the official Fantasy Premier League game**; all club/player/competition names are property of their owners, used descriptively.
- **Unofficial API disclaimer:** FPL data is unofficial and may be delayed or inaccurate; a "data may be inaccurate" notice.
- **Telegram consent:** explicit opt-in and easy unsubscribe.
- **Data retention:** minimal PII (principally auth identity + vote records + Telegram link).

---

## 12. Roadmap & Build Order

Because the launch is big-bang, this is a **construction order** (dependency- and risk-ordered), not a release plan. Every phase deploys to Vercel for private testing as it completes.

| Phase | Deliverable | Notes |
|---|---|---|
| **0. Foundation** | Next.js 15 scaffold, **shadcn/ui** + **Lucide icons**, design tokens (brand + FDR palettes), i18n routing + RTL, layout shell (header/footer), `<AdSlot>`, **shared pitch-rendering component**, Prisma + Neon Postgres, Auth.js (email/password + Google + Facebook), Upstash Redis, Resend, analytics, Sentry | Pitch component reused by F9/F10/F13/F14 |
| **1. FPL Data Pipeline** | API client, sync jobs, Postgres mirror, Redis TTL cache, fallback, scheduler, **Arabic name-mapping dataset** | Never call API from browser |
| **2. Data Pages** | F1 Fixtures (live BPS/DEFCON), F2 Players/Teams stats, F3 FDR table, F4 Injuries/Suspensions | SEO backbone |
| **3. CMS + Content** | Admin dashboard, roles, rich-text editor, media; F5 Top & Popular Transfers, F6 Articles, F7 Leaks, F8 Press Conferences, F9 Predicted Lineups, F10 TOTW | |
| **4. Experts System** | F13 entry tracker, clone-from-GW, transfer cards, stats strip, profiles/archive, PNG export, influencer picks | Structured data only; reuses `entry/*` + pitch component |
| **5. Captaincy Hub** | F11 candidate list (admin) + F12 login-only voting + real-time results + auto-close at deadline + final results archive + share card | Needs the account system |
| **6. Team Planner** | F14 rules engine, drag-drop, import-by-ID, content overlays, next-3-fixtures widget, xPts + Squad Rating | Largest build |
| **7. Telegram** | F15 bot, account linking, preference management, multi-tier deadline reminders | Depends on Phases 3–4 events |
| **8. Launch Hardening** | SEO, live ads, Core Web Vitals, **spike load test**, compliance, **monitoring/alerting**; **1-week soft launch to 20–50 trusted testers**; public launch distribution | See below |

### Phase 0 — Foundation, in detail

- Next.js 15 App Router scaffold with TypeScript + Tailwind.
- **shadcn/ui** component setup and **Lucide** icon set.
- Design tokens: brand palette + official FDR palette, typography (Barlow Condensed / Inter / IBM Plex Sans Arabic).
- i18n routing + RTL foundation; layout shell (header/footer) with swappable text-wordmark logo.
- `<AdSlot>` component (fixed sizes, lazy-load, kill-switch).
- **Shared pitch-rendering component** — built once, reused by F9 (Predicted Lineups), F10 (TOTW), F13 (Expert Formations), and F14 (Team Planner).
- Prisma + Neon PostgreSQL; Auth.js (email/password + Google + Facebook); Upstash Redis; Resend (email); analytics; Sentry.

### Phase 8 — Soft launch detail

One week before public launch, invite **20–50 trusted testers** (friends, admins, close followers):

- **Test checklist** covering every feature across EN/AR and mobile/desktop.
- **Feedback form** for structured bug reports and impressions.
- **Ad kill-switch** to disable ads instantly if they misbehave during the test.
- Purpose: catch critical bugs before 200,000 people arrive; validate the deadline-spike behaviour under a small, safe load.

### Phase 8 — Monitoring & alerting

- **Sentry alerts** on errors.
- **Upstash alerts** on Redis usage.
- **Vercel alerts** on function failures.

### Phase 8 — Public launch distribution (organic, no paid ads)

No budget for boosted/paid posts, so distribution is fully organic:

- **Live video on launch day** — live reach runs roughly 3–5× a regular post's reach.
- **Daily Reels** built from site content (expert formations, leaks, TOTW).
- **Multiple posts per day**, not one.
- **Daily Stories.**
- **Expert/influencer amplification:** invite every expert and influencer to share their own entry page on their personal accounts — free distribution through their audiences, and a strong reason for them to engage.

---

## 13. Resolved Decisions

All questions raised in review are now answered:

| # | Decision |
|---|---|
| Q1 | **KPI targets** set per Section 3 (M1 15–25k sessions → Y1 250k). |
| Q2 | **Hosting:** PostgreSQL on **Neon**; Redis on **Upstash**. |
| Q3 | **Consent:** **Google Certified CMP**, bilingual (AR/EN) consent banner, separate Privacy Policy page. |
| Q4 | **Launch drive:** organic only (live video, Reels, multiple daily posts, Stories) plus expert/influencer self-sharing. No paid ads. |
| Q5 | **Top Transfers** fully automatic from the FPL API; **Popular Transfers** (sell/buy pairs) admin-curated. Two separate features. |
| Q6 | **Poll results** shown in real time to all users — no toggle. Voting closes automatically at the deadline (5-minute safety margin), then the page becomes a per-GW **Final Results** archive with a **Share Results** PNG card (`@vercel/og`) that also serves as the page's `og:image`. |
| Q7 | **Auth:** email + password (primary) + Google OAuth + Facebook OAuth. |
| Q8 | **Influencers:** FPL ID, actual post-deadline squad fetched from the API, optional admin comment, auto-built archive. |
| Q9 | **Telegram deadline reminders:** tiers T-24h / 6h / 2h / 1h / 30m / 10m; default T-24h + T-2h + T-10m; user-adjustable. |

### Still to be decided in Session 2 (Architecture)

- Exact ad-slot placement maps (desktop + mobile).
- Prisma schema and relations.
- API contract (routes, data shapes, caching strategy).
- Background-job / scheduler design and the Planner rules-engine interface.
- Average-session-duration target (tracked, no fixed number yet).

---

## 14. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| FPL API goes down or changes shape | Site-wide data loss | Server-side only, aggressive caching, Postgres mirror, last-known-good fallback with timestamps |
| Deadline traffic spike (10–50×) | Downtime at the worst moment | ISR, Redis, CDN, load test in Phase 8; cache everything |
| Solo build across 15 features | Schedule overrun | Strict build order, vertical slices, no scope creep (Section 4) |
| Bilingual content workload is heavy | Arabic content slips | Per-item EN/AR completeness tracked in the CMS with an "AR missing" badge; admin authors both languages manually (no auto-translation) |
| Arabic name mapping is a hidden workstream | Arabic UX feels broken | Treated as an explicit Phase-1 deliverable |
| Expert `entry/*` API calls multiply | Rate limits | Cache expert entries; batch/schedule syncs |
| Drag-and-drop Planner complexity | Largest build risk | Built late (Phase 6) so earlier value exists; isolate the rules engine as pure, testable logic |
| Ad CLS / Core Web Vitals damage | SEO + RPM harm | Fixed-size `<AdSlot>`, lazy-load, kill-switch, CWV budget monitored |
| API abuse / scraping / DDoS | Outage, scraped data, cost overrun | Cloudflare + Upstash-backed rate limit (custom storage, counters never leave Redis) + Vercel DDoS protections. Requires Cloudflare to be the **sole ingress** to the origin, or `cf-connecting-ip` is spoofable |
| Neon suspends idle compute | First request after a quiet period 500s for a real user (`PrismaClientInitializationError`) | Observed repeatedly during development, including on a live signup. Phase 8: tune Prisma `connect_timeout`, add a connection warm-up, or enable Neon's always-warm option. The verification scripts already retry; the app does not |
| Facebook organic reach (~2–5%) limits launch traffic | Slower M1 growth than hoped | Targets set realistically; organic distribution plan + expert amplification; SEO and retention as durable channels |

---

*End of PRD v1.3 — approved.*
