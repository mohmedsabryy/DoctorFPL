# DoctorFPL — Project Progress & Continuity Log

> **Last Updated:** 2026-11-29
> **Purpose:** Single source of truth for cross-conversation continuity. Any new session must read this file first before continuing work, and update it whenever a page or milestone is completed and approved.

---

## 1. Platform Overview & Stack
- **Product:** **DoctorFPL (دكتور فانتازي)** — bilingual (`ar` RTL / `en` LTR) Fantasy Premier League platform.
- **Stack:** Next.js 15 App Router, React 19, Tailwind CSS v4, Prisma + Neon PostgreSQL (`ep-proud-darkness-bdzl764d`, synced with live **2026/27 Premier League** season data), Upstash Redis, Better Auth (`Google`, `Facebook`, `Email + Password`).
- **Installed Design Skills:** `premier-football-ui`, `ui-ux-pro-max`, `ui-styling`, `logo-design`, `svg-logo-designer`, `design` (under `.agents/skills/`), plus always-on rule `.agents/rules/ui-craft-standards.md`.

---

## 2. Completed & Approved Work

### A. Infrastructure & Live 2026/27 FPL Sync
- Migrated database to Neon (`ep-proud-darkness-bdzl764d`) in `.env`, ran all Prisma migrations, and synced 2026/27 PL teams, positions, gameweeks, players, and fixtures.
- Fixed official FPL CDN portrait segment in `src/lib/player-image.ts` (`110` -> `110x140`, resolving prior HTTP `403` errors so high-res player cutouts load cleanly).

### B. Design System v2.0 (`Electric Pitch Broadcast`) & Typography
- Defined tokens & surfaces in `src/app/globals.css`:
  - Royal Broadcast Navy (`--color-navy-deep: #081634`, `--color-navy: #0C1E44`, `--color-navy-light: #142E63`, `--color-navy-surface: #1C3D80`) + subtle FPL Violet accent (`--color-fpl-violet: #6D5DFB`)
  - Premier League-inspired gradient-faded stepped-zigzag ribbons across `.bg-hero-arena`, `.bg-passport-header`, `.bg-gw-spotlight`, and `.bg-pitch-card`
  - Electric Pitch Mint (`--color-pitch: #00E676`, `--color-pitch-hover: #00C864`, `--color-pitch-strong: #047857`)
  - Broadcast Cyan (`--color-sky-bright: #00C8FF`, `--color-action: #0077B6`), Championship Gold (`--color-gold: #FBBF24`), Daylight Canvas (`--color-canvas: #F4F7FB`)
  - Official solid FDR ramp (`--color-fdr-1` through `--color-fdr-5`) in `src/components/fdr/fdr-chip.tsx`
  - Position identity tokens (`GKP / DEF / MID / FWD`)
  - Tactile button classes (`.btn-tactile-navy`, `.btn-tactile-pitch`, `.btn-social`)
- **Arabic Sports Typography:** `Cairo` (headings) + `Readex Pro` (body/forms) via `[dir="rtl"]` in `src/app/globals.css`, with `letter-spacing: 0` enforced across `[dir="rtl"] :is(h1..h6, [class*="tracking-"])` so Arabic glyphs never pinch.
- **Bilingual Copy:** `src/i18n/dictionaries/en.ts` (standard FPL English) and `src/i18n/dictionaries/ar.ts` (warm, calm, professional Pan-Arab FPL voice — zero literal stiffness, zero narrow local slang, zero AI hype). Currently `1372` synced keys documented in `docs/03-i18n-strings.md`.
- **Brand Identity & Broadcast Navigation Chrome (`brand-icons.tsx`, `icon.svg`, `public/logo.svg`, `public/logo-icon.svg`, `site-header.tsx`, `nav-links.tsx`, `mobile-nav.tsx`, `account-menu.tsx`, `site-shell.tsx`):**
  - **Hex-Shield Arrow-Crown Lion + `DOCTOR FPL` Wordmark:** Custom freestanding `60°` Football-Hexagon Shield Lion topped with an Electric Pitch Mint Royal Crown carrying a negative-space FPL Rank-Up Chevron (`▲`), paired with a matched full-height `DOCTOR FPL` condensed athletic wordmark (100% original IP, zero circles/boxes, zero medical symbols).
  - **Desktop Broadcast Header (`lg+`):** Collision-proof 3-track grid (`lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-4`), pairing the Brand Lockup with the centered `.nav-track-desktop` capsule (`Home · Planner · Fixtures · Players · FDR`) and a compact `h-9` Control Cluster (`LanguageSwitcher` + `size-9` tactile `LogIn` / `UserPlus` icon actions for guests, or `AccountMenu` for signed-in managers) with zero overlap across RTL and LTR viewports.
  - **FotMob-Grade Mobile Navigation (`< lg`):** Clean uncluttered `56px` top bar (Brand Lockup + 1-tap `LanguageSwitcher` + compact `LogIn` icon or Account) paired with a thumb-zone 5-tab `MobileBottomNav` (`Home · Planner · Fixtures · Players · FDR`), with automatic `.compare-dock-offset` clearance on `/players` and footer bottom clearance.
- **Zero-Refresh 1-Tap Language Switcher (`src/components/language-switcher.tsx`, `src/app/api/locale/route.ts`, `src/i18n/config.ts`, `src/lib/session.ts`):**
  - Replaced the 2-step dropdown + blocking `switchLocaleAction` (`cookies().set` cache wipe + sequential DB round-trips) with a **1-tap native-script stadium button** (`English` on `/ar`, `العربية` on `/en`, plus a 2-segment tactile switcher inside `MobileNav`).
  - Proactively prefetches the opposite locale (`router.prefetch`), swaps client-side via `router.replace(destination, { scroll: false })` wrapped in `document.startViewTransition` (`165ms` crossfade, respecting `prefers-reduced-motion`), preserves 100% of live query strings (`?gw=`, `?match=`, `/players` `replaceState` filters, `?token=`, and localized `?next=`), and persists `LOCALE_COOKIE` + signed-in `User.locale` asynchronously via `POST /api/locale` (`after()`).

### C. Page #1 Approved — Authentication Suite (`/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/auth-error`)
- **Visual Craft (Vercel / Clerk-inspired):**
  - Quiet Pitch-Blueprint backdrop (`.bg-auth-blueprint` + radial-masked `.bg-auth-grid` + subtle `1px` technical pitch SVG + corner `+` crosshairs in `src/app/[locale]/(auth)/layout.tsx`).
  - Pure centered **Double-Bezel Pedestal Card** (`.auth-pedestal` + `.auth-surface`, `--auth-card-width: 26rem`) in `src/components/auth-arena.tsx` with centered Brand Mark (`DoctorFplLogoMark`), calm `font-sans` heading, and recessed pedestal footer switcher (`Sign in <-> Sign up`).
  - Clean executive inputs (`h-10 rounded-lg`, no cartoon leading icons on auth forms) in `src/components/ui/input.tsx`, `src/components/ui/password-input.tsx`, `src/components/social-buttons.tsx`, `signin-form.tsx`, `signup-form.tsx`, `forgot-password-form.tsx`, `reset-password-form.tsx`.
- **Security & Redirect Logic:** Safe redirect sanitization via `src/lib/safe-next.ts` (`sanitizeNextPath`) + `requireUser(locale, returnTo?)` in `src/lib/session.ts`.

### D. Reusable 3D Interactive FPL Pitch & Rules Engine (Ready for `/planner` & `/experts`)
- `src/lib/fpl-rules.ts`: Strict official FPL squad & starting XI validation engine:
  - `15` squad quota (`2 GKP, 5 DEF, 5 MID, 3 FWD`), max `3` players per club.
  - All `8` legal starting formations (`1 GKP`, `3-5 DEF`, `2-5 MID`, `1-3 FWD`).
  - `checkSubstitution`, `applySubstitution`, `findAutoSubReplacement` (skips illegal order), `swapCaptaincy`, `swapViceCaptaincy`, and `calculateTeamGwPoints` (captain `2x` with vice fallback).
- `src/lib/pitch-squad.ts`: Live synced 2026/27 PL squad builder (`buildShowcaseSquad`), Arabic transliteration fallbacks, and 3-tier `formatPitchDisplayName` (full names without `...` clipping).
- `src/components/pitch/fpl-pitch.tsx`: 3D perspective trapezoid pitch SVG with localized `Doctor FPL` / `دكتور فانتازي` goal-line LED boards, honeycomb goal net, framed zoomed player cards, overlapping frosted bench tray with positional labels (`GKP`, `1. MID`, etc.), `(C)`/`(V)` selection, rule-enforced manual swaps, `Points`/`FDR` toggle, and mobile-responsive fluid sizing.
  - *Note:* Currently showcased in `HomePage` (`src/app/[locale]/(site)/page.tsx`) temporarily until Home Page's dedicated pass; primary permanent home will be `/planner` & `/experts`.

### E. Page #2 Approved — Manager Profile (`/profile`)
- **Full-Width Broadcast Workspace (`7 + 5` Grid inside `<Container>`):**
  - Clean typographic `.bg-hero-arena` header banner (`حسابي وفريقي` / `Manager Profile`) with zero clutter or AI subtitles, aligned flush with `SiteHeader` and `SiteFooter` (no ads on login-gated account pages per `docs/02a-data-model.md` §6).
- **Official FPL Manager Passport (`fpl-id-field.tsx`, `fpl-manager-hub.tsx`):**
  - Smart URL-or-ID linking (`parseFplManagerInput` supporting full `/entry/ID/` links, `#` prefixes, Eastern Arabic digits, and `/my-team` mistake guidance) + Pop-up Change Team ID modal (`edit_input -> confirm`) without hiding the active Passport, with `grid-cols-1 overflow-x-hidden` protection on all `DialogContent`.
  - Live refresh (`refreshFplManagerAction`), Favourite Premier League Club crest & localized name (`src/lib/favourite-club.ts`), Top `%` badge, Overall Rank delta pill, pure 15-man Squad Value (`teamValue - bank`, never double-counting Bank balance), and compact mobile horizontal FPL chip tiles (`public/images/{wildcard,freehit,bboost,3xc}-480.png`) with `extendTailwindMerge` font-size preservation and non-breaking unit spacing (`\u00A0`).
  - **Shareable `1080×1350` Split Broadcast FPL Season Card (`share-team-card-dialog.tsx`):** Two-tone Royal Navy header (featuring the new Hex-Shield Arrow-Crown Lion + full-height `DOCTOR FPL` wordmark lockup) + crisp white scoreboard `<canvas>` export with native mobile Web Share sheet (`navigator.share`), `PNG` download, and clipboard image copy.
- **Interactive 38-GW Season Analytics & Career Finishes (`season-journey-card.tsx`):**
  - Scrollable chronological 38-GW Points vs Global Average bar chart and 1:1 aligned Rank Curve SVG, live GW Spotlight inspector, responsive highlights strip (`grid-cols-1 md:grid-cols-3`), Best Past Season gold banner, and collapsible Past Seasons accordion (`collapsed` by default for veteran accounts).
- **Notifications & Telegram Bot Hub (`notifications-card.tsx`, `src/lib/telegram.ts`, `/api/telegram/webhook/route.ts`):**
  - Promoted to `#1` at top of side column on desktop (`lg:+`) and `#2` right below Manager Passport on mobile (`< lg`) via zero-duplication `display: contents` + flex order.
  - Live `@doctorfantasy_bot` linking handshake (`mintTelegramLinkCode` + production webhook + automatic local-dev `getUpdates` verification when no webhook URL is active), test-alert sender, pause/resume toggle, and unlink flow.
  - Pop-up customizer for `UserPreferences`: 6 FPL deadline reminder tiers (`T24H`, `T6H`, `T2H`, `T1H`, `T30M`, `T10M`), 5 instant content alert topics (`Leaks`, `Experts`, `Captaincy`, `Press Conferences`, `Articles`), and notification language (`AR` / `EN`) synced with `User.locale`.
- **Complete Account & Security Controls (`profile-card.tsx`, `linked-accounts.tsx`, `security-controls.tsx`, `src/lib/auth.ts`):**
  - Pop-up Change Password (`changePassword`) / Set Password (`setPassword` for social-only users) + 1-tap inline reset email sender (using relative `redirectTo` path).
  - Safe Google & Facebook linking (`trustedProviders` + `allowDifferentEmails` while preserving `disableImplicitLinking: true`), lockout-safe unlinking (`unlinkSocialAccountAction`), and centered `ActionFeedbackDialog` pop-ups (`src/components/action-feedback-dialog.tsx` + `src/lib/toast.ts`) across all profile actions including OAuth return success (`?linked=google|facebook`) and failure (`?linkError=...`).
  - Active sessions counter + password-verified Sign out other devices modal (`revokeOtherSessionsAction`) + protected Delete Account modal (`deleteAccountAction`).

### F. Page #3 Approved — Fixtures & Results (`/fixtures`)
- **Self-Healing FotMob-Grade Real-Time Matchday Engine (`live-matchday.ts`, `fpl-cache.ts`, `/api/fixtures/live/route.ts`, `fpl-data.ts`, `fixtures.ts`):**
  - Pre-projected `LiveGwBundle` (`~15 KB`) cached in Upstash Redis with dynamic freshness (`25s` during active/due matches, `60s` while awaiting confirmed bonus, `10m` once finished) + **Stale-While-Revalidate (`after()`)** + **Single-Flight Redis Lock (`SET NX EX`)** so thousands of concurrent refreshes trigger at most ONE background FPL fetch and ZERO Postgres queries.
  - Eager kick-off rollover detection (refreshes immediately when a match crosses `kickoff_time` while cached as `started: false` so users never see stuck "not started" rows), plus throttled background DB mirror sync (`max 1` write per 3 mins only on score/status change + `revalidateTag`).
  - Zero-DB `?lite=1` `25s` silent background polling & tab-focus/reconnect wakeup (skipping redundant `auth.api.getSession` & player index reads on ticks), clean `LIVE` / `مباشر` indicator without noisy top banners or lagging upstream minute counters, and goal `.animate-score-pop` choreography.
- **Clean Broadcast Header & Full-Label Gameweek Popover (`fixtures/page.tsx`, `gameweek-switcher.tsx`, `datetime.ts`, `local-time.tsx`):**
  - Clean `.bg-hero-arena` header (`المباريات والنتائج` / `Fixtures & Results`) matching `/profile` density (`py-4 md:py-6`) with explicit weekday deadline formatting (`الديدلاين: يوم الجمعة...` / `Deadline: Friday...`).
  - Replaced native `<select>` with a 2-column Radix Popover picker displaying full localized gameweek names (`الجولة 1`..`الجولة 38` / `Gameweek 1`..`Gameweek 38`) and auto-centering on the active week, plus smart `resolveDefaultGameweekId` lifecycle so `/fixtures` defaults to the active current GW throughout live play and provisional full-time, advancing to the upcoming GW (`next`) ONLY once the last match finishes AND official FPL points/bonus are finalized (`finished && dataChecked`), with throttled background `syncGameweekFlagsInBackground` keeping flags fresh without cron dependency.
- **Pure Matchday Scoreboard Rows & Smooth Inline Accordion (`fixture-row.tsx`, `fixtures-board.tsx`, `club-name.ts`):**
  - Full-width accessible `<button aria-expanded>` rows engineered for zero club-name truncation on narrow mobile viewports, bare club crests, winner score highlight (`text-pitch`), localized 20-club full & compact names (`settings.clubs` + `settings.clubsShort`), and smooth CSS-grid `0fr <-> 1fr` inline expansion (`.fixture-accordion` with delayed exit unmount).
- **Spaced 2-Tab Match Center + Personalized "My Players" (`match-panel.tsx`, `link-fpl-team-dialog.tsx`, `fpl-bonus.ts`, `/api/fixtures/live/route.ts`, `fpl-api.ts`, `fpl-manager.ts`):**
  - **Tab 1 (`ملخص المباراة` / `Match Summary`):** Ordered independent floating cards (`Goals -> Assists -> Bonus Points -> DEFCON -> GK Saves -> Cards`) with player portraits visible on every row across both mobile and desktop, smooth bottom collapse menus for BPS Standings and full DEFCON list, official `+1` per 3 GK Saves logic matching DEFCON, fixed RTL Latin player-name alignment, and `<span dir="ltr">+N</span>` plus-sign isolation.
  - **Tab 2 (`نقاط لاعبيك` / `My Players`):** Automatic live badge count on tab trigger + personalized match tracker powered by Redis-cached `fetchManagerPicks` (`/entry/{id}/event/{gw}/picks/`, falling back to current locked squad for upcoming GWs), in-place pop-up `LinkFplTeamDialog` for unlinked users without leaving `/fixtures`, balanced 2-line mobile typography, and an optional `"Show all players from both clubs"` disclosure (2-team switcher on mobile, side-by-side tables on desktop).

### G. Page #4 Approved — Players Reference Hub (`/players`)
- **Zero-Clutter Broadcast Architecture (`players/page.tsx`, `players-hub.tsx`, `player-badges.tsx`, `player-names.ts`):**
  - Compact `.bg-hero-arena` header (`اللاعبون` / `Players`) matching `/profile` & `/fixtures` with live player count pill, instant normalized Arabic/English search (`/` shortcut, matching full names & Arabic club names like `ارسنال`), and 1-tap **Find Replacement** + **Compare Players** CTAs.
  - **Official English Player & Club Names Across Both Locales (`player-names.ts`):** All player names (`Haaland`, `De Cuyper`, `Groß`) and club names (`BHA`, `MCI`, `Arsenal`) render in crisp English (`dir="ltr"`) across `/ar/players` and `/en/players` to prevent mixed scripts and mobile club truncation, while preserving full bilingual Arabic + English search.
  - Eliminated KPI boxes, preset tab bars (`My Squad`, `Top Transfers`, `Set Pieces`, `Best Fixtures`, `Injuries`), lens tabs above the table, subjective stickers, and medical icons (`HeartPulse`), keeping only official FPL injury/doubt flags when present.
- **Focused Filter Bar & Interactive Price Slider (`player-filters.tsx`, `replacement-finder-dialog.tsx`, `/api/players/viewer/route.ts`):**
  - Single unified toolbar: Position segmented pills (`All · GKP · DEF · MID · FWD` / `الكل · حراس · مدافعون · وسط · مهاجمون`, strictly single-line `flex-nowrap` on mobile so the 5th pill never drops to a second row), and a single-row `flex-nowrap` mobile filter bar keeping **Club Picker + Price Slider + Reset (`إعادة ضبط`)** inline on the exact same row without text overflow (`sm:contents` on desktop).
  - **Find Replacement (`البحث عن بديل` / `Find Replacement`):** Professional Pan-Arab FPL & standard English naming with compact mobile button sizing (`h-10 px-2.5 text-chip-name`) alongside `Compare Players` (`مقارنة لاعبين`) so neither header CTA truncates on narrow phones; lists the user's 15 linked FPL squad players inside a `.bg-pitch-card` stadium modal -> filters fit replacements in the same position within `soldPrice + bank`, with a clean 1-row `ReplacementActiveBanner` featuring an enlarged mobile portrait (`--players-banner-photo-w` × `--players-banner-photo-h`) + `✕` exit button.
- **Unified Sortable Pro Stats Table Across Mobile & Desktop (`player-table.tsx`, `fdr-chip.tsx`, `fixture-strip.tsx`):**
  - Removed card-grid view so both mobile and desktop share one fast, authoritative **Stats Table** (`Positions + Clubs + Price Slider + Reset`).
  - **Responsive Typography & Cascade Layer Fix (`globals.css`, `utils.ts`):** Moved `--text-chart-axis` and `--text-table-cell` into `@theme static` (removing unlayered `.text-chart-axis` / `.text-chip-gw` overrides that beat Tailwind `@layer utilities`), keeping mobile compact while stepping up Desktop (`lg+`) player names & stat cells to `text-table-cell`, `Pts` pills to `text-lg`, and `Next 3` tiles to `text-chip-name` with zero horizontal scroll (`lg:table-fixed`).
  - **Pinned Inline Compare Toggle (`⇄` / `✓`):** Placed directly inside the pinned `Player` column right beside the face-zoomed `110x140` Retina portrait (`.player-avatar-face-zoom`) so mobile managers can compare players in 1 tap without scrolling to the end of the table, and freeing desktop horizontal space for zero-scroll `table-fixed` layout.
  - **Fixed Mobile `.sr-only` Containing-Block Overflow:** Added `relative` containment on `FdrChip`, `PriceValue`, and `PlayerTable` + `overflow-x: clip; max-width: 100%` on `html, body` so off-screen screen-reader labels never stretch the mobile viewport.
  - **Official FPL `Next 3` Tiles:** Centered equal-width rectangular `ARS (H)` solid FDR blocks (`--fdr-chip-min-w`, `--fdr-chip-height`) across all rows.
- **Dual-Slot Searchable Hexagon Head-to-Head Comparison & Live Player Profile (`player-compare-dialog.tsx`, `player-dialog.tsx`, `/api/players/[id]/history/route.ts`):**
  - Header **Compare Players (`مقارنة لاعبين`)** CTA (`.btn-tactile-compare` with bespoke mini Hexagon Radar SVG icon `CompareRadarIcon`) opens two searchable player slots (`First Player` & `Second Player`) featuring full-height `500×500` kit cutouts, a `2×2` KPI snapshot (`Points · Price · Form · Own %`), and `Next 3` fixtures when picking the 2nd player so there is zero empty card space.
  - **Symmetrical Desktop & Mobile Duel Cards + Dedicated Set-Pieces Bar (`player-compare-dialog.tsx`):** Both Desktop and Mobile duel cards use full-height portraits on `inline-start` and top-aligned (`justify-start`) data stacks (`Club/Pos -> Name -> Points -> Price`, with any `Doubt/Injured` badge placed below so core rows never shift out of alignment), while **Set-Piece Duties** live in a dedicated `SetPiecesComparisonBar` directly beneath the player cards and above `Radar / Statistics / Fixtures`.
  - **Zero-Scroll Mobile Duel UX (`< lg`):** Side-by-side VS player header (`grid-cols-2`, never stacked vertically) + instant 3-tab switcher (`Radar | Statistics | Next 5` with 2 side-by-side vertical fixture columns), plus a smart 1-player `CompareDock` showing `[Player 1] ⇄ [+]` and full unclipped prompt (`Select a 2nd player` / `اختر لاعباً ثانياً للمقارنة`) until 2 players are chosen.
  - **Broadcast Player Dossier & Proprietary `DoctorFPL xPts` Engine (`player-dialog.tsx`, `player-news.ts`, `xpts.ts`):**
    - Responsive studio header featuring `[Portrait | Identity + 4 KPIs (Points · Price · GW xPts with (i) breakdown · Own %)]` — replacing vague `Form` in the header with `توقع الجولة {gw}` (`GW {gw} xPts`) — plus a full-width `col-span-2 grid-cols-2` action bar (`Find replacement` + `Compare`) on mobile (`< sm`).
    - Always-visible bilingual **Availability & Injury Banner** directly beneath the header when flagged, powered by deterministic official FPL news translation (`parsePlayerInjury` in `src/lib/player-news.ts`) into clear Pan-Arab FPL Arabic & standard English (zero medical symbols).
    - **Proprietary `DoctorFPL xPts` Probabilistic Model (`src/lib/xpts.ts`, `src/server/services/players.ts`):** Synthesizes calibrated club Home/Away Attack & Defence ratings from `strength_overall_home/away` + Empirical Bayes actual 2026/27 goals scored/conceded whenever upstream FPL `strength_attack_*` / `strength_defence_*` are zeroed (`0`), with strict `Number.isFinite` guards (`0` `NaN` across all 674 players), Empirical Bayes 4-match player shrinkage, exact 2026/27 FPL scoring rules (`DEFCON` 10/12 thresholds, `CS` $e^{-\lambda}$, `Saves/3`, `chanceOfPlaying`, Blank/Double GWs), and a collision-padded `(i)` component breakdown popover.
    - Zero-scroll 3-tab grid (`Statistics | Fixtures | Match Log` / `الإحصائيات | المباريات | سجل الجولات`):
      - `Statistics`: Top 2 decision cards (`Points / Match` / `معدل النقاط لكل مباراة`, plus dynamic `GW {gw} Transfers` / `انتقالات الجولة {gw}` displaying post-deadline transfers for the next open GW with large signed Net Transfers alongside `In` & `Out` counts), per-club `xPts` rollover (advancing automatically to the next GW as soon as a club's current-GW match kicks off/finishes so played clubs never show false `0.0` blanks), `11/11` starts ratio, exact match-derived **DEFCON FPL points earned** (`+2 / +4 / +6...` Pitch Green badge alongside total `DEFCON`), and balanced `2×2` (`GKP`: `xGC`, `xGC/90`, `Goals Prevented`, `Penalties Saved`) / `3×2` (`DEF`: `xGC/90`; `MID/FWD`: `xG/90`) Opta underlying grids with `ICT Index` removed.
      - `Fixtures`: Strictly upcoming fixtures (`kickoffTime > now` & unstarted, tagged with `TAGS.fixtures` + self-healing `after()` `players-sync.ts`) with weekday/date/kickoff time + `FdrChip` + expandable `+N more fixtures` collapse menu.
      - `GW Match Log`: Clean heading directly above smooth collapsible `.fixture-accordion` rows (summary clutter pills removed; latest GW open by default; 3-letter club codes on mobile) revealing the full **Official FPL Points Receipt** separated from non-scoring Opta match metrics.

### H. Page #5 Approved — Fixture Difficulty Matrix (`/fdr`)
- **Calibrated 3-Mode FDR Engine & Read Service (`src/lib/fdr-model.ts`, `src/server/services/fdr.ts`, `scripts/fdr-check.ts`):**
  - **Automatic Open-GW Start (`resolveUpcomingOpenGameweekId`) & Custom Range (`horizon: "custom"`):** Automatically skips any active Gameweek whose transfer deadline has already locked (`GW 12`) and starts presets (`3 · 5 · 8 · 10 · الكل`) from the upcoming open Gameweek (`GW 13`), plus an interactive 2-column **`مخصص` (`Custom`)** Popover (`من الجولة X إلى الجولة Y`, with `"البدء من الجولة (13)"` quick reset and automatic `to >= from` clamping).
  - **Hierarchical Empirical Bayes `Overall / For Attack / For Defence` Calibration (`computeClubVenueProfiles`):** Combines official FPL home/away strength priors with actual 2026/27 Premier League goals scored and conceded (blending full-season rate + venue split against league means) so `للهجوم` (`For Attack`) highlights leaky opponent defences for `MID/FWD` targets while `للدفاع` (`For Defence`) highlights low-scoring opponent attacks for `GKP/DEF` clean sheets.
  - **Blank & Double Gameweek Dominance Math (`computeGwCellEffectiveDifficulty`):** Penalizes Blank GWs (`5.5` > single `FDR 5`) and rewards Double/Triple GWs (`d_best - 0.32 * (6 - d_extra)`, strictly dominating single matches) to rank clubs `1..20` from easiest to hardest without cluttering the table with a numeric difficulty column.
- **Broadcast UI, Single-Row Desktop Toolbar, Multi-Club Filter & Branded Image Export (`fdr-hub.tsx`, `fdr-toolbar.tsx`, `fdr-club-filter.tsx`, `save-fdr-image-dialog.tsx`, `fdr-matrix.tsx`, `fdr-cell.tsx`, `fdr-icons.tsx`):**
  - Clean single-line `.bg-hero-arena` header (`مصفوفة صعوبة الجدول` / `Fixture Difficulty Matrix` + active GW range pill, with redundant deadline subtitle removed) paired with a compact executive frosted-navy **`Save as Image` (`حفظ كصورة`)** CTA (`.btn-save-image`).
  - Streamlined `2x` Retina `<canvas>` PNG exporter (`SaveFdrImageDialog`) featuring ONLY the top dark Royal Navy brand bar (`Hex-Shield Lion + DOCTOR FPL` lockup + `doctorfpl.com` domain pill) directly above the centered matrix (zero 2nd filter/title header row, zero bottom footer/scale clutter), inside a zero-text modal showing ONLY the rendered image preview plus **Download (`تحميل`)** and **Share (`مشاركة`)** actions.
  - **Unified 3-Letter Club Codes & Centered Club Column:** Official 3-letter club codes (`ARS`, `MCI`, `LIV`, `BHA`...) displayed consistently across Arabic & English on both mobile and desktop inside the **Club Filter** (preserving bilingual Arabic + English search), the **FDR Matrix**, the **Match Popover**, and the **Saved Image**, with the `sticky start-0` `النادي` / `Club` column (`6.5rem` mobile -> `9.5rem` desktop) centered in both header and rows (`[Rank · Crest · Code]`).
  - Single-row desktop `.fdr-toolbar-card` housing `[Mode Switcher: عام · للهجوم · للدفاع]` (with quiet `--text-micro` explanation underneath) + **`[Multi-Select Club Filter: fdr-club-filter.tsx]`** (positioned directly between Mode and Range on desktop, synced via `?teams=...`) + `[Range: 3 · 5 · 8 · 10 · الكل · مخصص]` + `[Sort: الأسهل · الأصعب · أبجدي]`.

### I. Page #6 Built — Unlimited Multi-Gameweek Team Planner (`/planner`)
- **Official 2026/27 FPL Multi-GW Rules Engine (`src/lib/planner-engine.ts`, `src/lib/planner-types.ts`, `scripts/planner-check.ts`):**
  - **1-Tap & Automatic Linked Squad Import (`src/server/services/planner.ts`, `src/actions/planner.ts`, `src/lib/fpl-api.ts`):** Added `fetchManagerTransfers` (`/entry/{id}/transfers/`, cached in Upstash Redis) to reconstruct exact player **Purchase Prices** (`element_in_cost`, ignoring temporary Free Hit GWs and deriving GW1 prices via `nowCost - costChangeStart`), exact **50% Profit Selling Prices** (`purchasePrice + floor((nowCost - purchasePrice) / 2)`), **Banked Free Transfers (`1..5 FT`)**, and automatic pre-Free-Hit squad reversion if the manager activated Free Hit in the latest locked GW, plus instant public ID import (`import-team-dialog.tsx`) and `£100.0m` Build-from-Scratch mode (`Auto-Fill Squad`).
  - **Exact Multi-GW Horizon Simulation (`GW baseGw..38`):** Preserves stored player profit on same-GW sell + re-buy, collapses chain moves (`A -> B -> C` = 1 net transfer), rolls up to `5` Free Transfers, charges `-4` hits per extra move, preserves banked Free Transfers across `Wildcard` & `Free Hit` per official modern FPL rules, reverts `Free Hit` squads automatically in `GW + 1`, blocks consecutive `Free Hit` activations (even across `GW 19 -> GW 20`), expires Half-1 chips after `GW 19` and renews Half-2 chips automatically at `GW 20`, and includes a 1-click **FT / Bank Balance Override** popover for managers who made early unrevealed transfers on FPL.com.
- **Competitor-Beating Intelligence & Broadcast UI (`planner-hub.tsx`, `planner-pitch.tsx`, `planner-timeline-hud.tsx`, `planner-market-dock.tsx`, `planner-transfers-receipt.tsx`, `compare-drafts-dialog.tsx`, `save-planner-image-dialog.tsx`):**
  - **3D Interactive Planner Pitch (`planner-pitch.tsx`):** Half-season Chip Tiles (`WC · FH · BB · TC`), **Smart Chip Window Radar** (`Best Bench Boost GW` + `Best Triple Captain GW` + `GW 19` expiry countdown), 1-tap **`Auto-Pick XI`**, 3 instant card lenses (`xPts & FDR` · `Next 3 GWs` · `Buy / Sell`), empty `+` position slots for scratch building, bench slot reordering (`◄ / ►`), and direct integration with `PlayerDialog`.
  - **3-Tab Market Dock & Horizon Hit Verdict:** Searchable `Market` (supporting both Pitch-first `Out -> In` and Market-first `In -> Who leaves?`), **`Smart Upgrades`** (top legal 1-move replacements ranked by net 3-GW `xPts`), **`5-GW Squad Matrix`**, and **`Hit Worth-It Verdict`** (`3-GW Net xPts` after subtracting hits).
  - **Unlimited Saved Drafts & Retina PNG Export:** Unlimited cloud `SavedSquad` drafts for signed-in users (with debounced auto-save + automatic guest `localStorage` draft migration), **Side-by-Side Draft Comparison** (`Plan A vs Plan B` over 5 GWs), and a `2x` Retina `<canvas>` **Save Squad Image** PNG exporter (`doctorfpl.com`) with native share, download, and clipboard copy.

---

## 3. Product Differentiators Agreed with User
When designing Home (`/`), Profile, and upcoming tools, highlight DoctorFPL's 5 core advantages cleanly:
1. **Unlimited Multi-Gameweek Team Planner** (`/planner` — unlimited saved drafts/chips for free).
2. **Exclusive Pre-Deadline Leaks & Team News** (late exclusions before lock).
3. **World-Class Elite FPL Experts' Lineups** (`/experts` — pre-deadline Top-1k/expert teams & captaincy consensus).
4. **Predicted Premier League Club Lineups** (starting XI probabilities & rotation risk across all 20 clubs).
5. **Deep Underlying Stats, FDR Matrix & Differential Scout**.

---

## 4. Ordered Work Queue (Strict One-Page-at-a-Time Rule)

1. **[APPROVED & DEPLOYED] Brand Identity & Navigation Chrome (`02bf8a7`, `ad1bb19`)**
   - Hex-Shield Arrow-Crown Lion + matched `DOCTOR FPL` wordmark across `SiteHeader`, `SiteFooter`, `AuthArena`, app icons, and `/profile` Share Card (`share-team-card-dialog.tsx`), paired with balanced single-line desktop header controls (`h-9 rounded-xl whitespace-nowrap`) and FotMob-grade 5-tab `MobileBottomNav`.
2. **[APPROVED & DEPLOYED] Page #1: Auth Suite (`/signin`, `/signup`, `/forgot-password`, `/reset-password`, `/auth-error`)**
3. **[APPROVED & DEPLOYED] Page #2: `/profile` (`src/app/[locale]/(site)/profile/`)**
4. **[APPROVED & DEPLOYED] Page #3: `/fixtures` (`src/app/[locale]/(site)/fixtures/`)**
   - Upgraded in `48b31a4` & `8b33ee0` with self-healing Upstash Redis SWR (`live-matchday.ts`), single-flight locks, zero-DB `?lite=1` `25s` background polling, clean `LIVE` / `مباشر` badges, and smart `resolveDefaultGameweekId` rollover (`current -> next` only after `finished && dataChecked`).
5. **[APPROVED & DEPLOYED] Page #4: `/players` (`src/app/[locale]/(site)/players/`)**
   - Header, Filter Bar, Unified Stats Table, Replacement Finder, Head-to-Head Compare, Broadcast `PlayerDialog` (header `GW xPts`, `Points / Match`, `GW {gw} Transfers` with `In`/`Out`, match-derived `DEFCON` points earned, balanced `xGC` Opta grids), bilingual injury parser (`player-news.ts`), `DoctorFPL xPts` engine (`xpts.ts`), and diff-only post-deadline self-healing sync (`players-sync.ts`) completed and deployed (`5ee7d02`, `0fb30ca`).
6. **[APPROVED & DEPLOYED] Page #5: `/fdr` — Fixture Difficulty Matrix (`src/app/[locale]/(site)/fdr/`)**
   - Interactive 20-club multi-GW Fixture Difficulty Ticker starting automatically from the upcoming open GW, with multi-select Club Filter (`?teams=...`), range presets (`3 · 5 · 8 · 10 · Full`) + custom range picker (`Custom: from..to`), calibrated **Overall / For Attack / For Defence** difficulty modes, **Easiest -> Hardest** default sorting, Blank/Double GW dominance math, branded high-res **Save as Image** PNG exporter (`doctorfpl.com`), interactive Match Breakdown Popovers, live header/bottom-nav/footer links, and full `npm run fdr:check` suite.
7. **[BUILT — READY FOR USER APPROVAL] Page #6: `/planner` — Unlimited Multi-Gameweek Team Planner (`src/app/[locale]/(site)/planner/`)**
   - Automatic 1-tap linked FPL squad import (exact selling prices, 5-FT rollover, bank, and Half-1/Half-2 `GW 19/20` chips), public ID preview & `£100.0m` scratch builder, 3D `PlannerPitch` + `DoctorFPL xPts`, `Hit Worth-It` 3-GW calculator, `Smart Upgrades`, `Chip Window Radar`, unlimited `SavedSquad` drafts + `Compare Plans`, Retina `Save Image` exporter, header/mobile-nav/footer links, and full `npm run planner:check` suite.
8. **[IMMEDIATE NEXT TARGET] Phase 3–5 Content & Community Suite:**
   - Admin CMS (`/admin`) + Pre-Deadline Leaks + Elite Experts' Lineups (`/experts`) + Predicted PL Club Lineups + Captaincy Poll + Articles.
   - **Final Unified Showcase: `/` Home Page (`src/app/[locale]/(site)/page.tsx`)** — Deferred intentionally per user decision until tools and editorial content modules are live, so `/` launches once as a complete command center showcasing real live features rather than "Coming Soon" placeholders.
   - *(Note: Standalone `/injuries` page intentionally removed from current scope per user decision — `/players` and `PlayerDialog` already surface official injury/suspension flags, bilingual `parsePlayerInjury` details, and `Find Replacement`; can be revisited later only if needed.)*

---

## 5. Mandatory Guardrails & Non-Negotiable Rules
1. **One Page at a Time:** Complete logic + UX + tactile UI + RTL/LTR + verification gates and get user confirmation before moving to the next page.
2. **Zero Medical Symbols:** Never use stethoscopes, medical crosses, pills, or ECG lines anywhere in DoctorFPL.
3. **Anti-AI Craft:** Never use blurry `blur-3xl` blobs, generic 3-col colored-icon boxes, emojis as UI icons, or exaggerated AI copy.
4. **Static Verification Gates (All must exit `0` after edits):**
   - `npm run check:tokens` — scans comments too; NEVER put `#hex`, `rgb()`, or `px`/`rem` literals in `.ts`/`.tsx` files (even comments!). All literals stay in `src/app/globals.css`.
   - `npm run check:direction` — NEVER use physical `left-`, `right-`, `ml-`, `mr-`, `pl-`, `pr-`, `text-left`, `text-right`, `rounded-l`, `rounded-r`, `border-l`, `border-r`.
   - `npm run check:strings` — ALL user-visible strings & `aria-label`/`title`/`alt`/`placeholder` must come from `src/i18n/dictionaries/{en,ar}.ts` (+ run `npm run docs:i18n` when dictionaries change).
   - `npm run typecheck`, `npm run lint`, and `npm run build` (chain in PowerShell via `cmd /c "..."`).
5. **2026/27 Season Accuracy:** Always check live synced players from Prisma (`getPlayerBoard()`), never hardcode retired/transferred players (e.g., Salah is no longer in the PL).
6. **Radix `DialogContent` Positioning:** `DialogContent` (`src/components/ui/dialog.tsx`) sets `fixed inset-0 z-50 m-auto`; NEVER pass `relative` in `DialogContent` `className` (or `tailwind-merge` will strip `fixed` and push the modal off-screen).
