# DoctorFPL — PlayerCard Component (Session 2C)

| Field | Value |
|---|---|
| **Document** | `docs/02c-player-card.md` |
| **Version** | 1.1 — image provider + Satori constraints |
| **Status** | **Approved** — signed off 2026-09-22 (mockup still pending before layout code) |
| **Depends on** | `docs/01-prd.md` v1.3 · `docs/02a-data-model.md` v1.2 · `docs/02b-api-contract.md` v1.2 |
| **Governs** | The single shared player-card visual used on the site **and** in social share images |

> **No layout code is written from this document until the mockup is reviewed.** This captures the spec so it isn't lost; proportions are confirmed against the mockup first.

---

## 1. One component, two renderers

| Renderer | Where | Tech |
|---|---|---|
| **React component** | Captaincy Hub, Players list, Expert entries, TOTW, Predicted Lineups | DOM + Tailwind |
| **Satori image** | `GET /api/captaincy/{gw}/results-image` (and future share cards) | `@vercel/og` |

Both must look visually identical so site and social shares read as one brand.

---

## 2. Satori constraints (hard rules)

Satori supports only a **subset of CSS**. The card is authored to the intersection of what both renderers support, so there is exactly one structure to maintain:

- **Flexbox only.** Never CSS grid, never floats, never multi-column.
- **Explicit values only.** Colors, sizes, weights and letter-spacing are hard-coded from the tokens in Section 4 — no computed colors, no `color-mix`, no alpha ramps.
- **No filters, blurs, blend modes, or gradients** (except the background stripe bands, which are plain solid rectangles).
- **No `box-shadow`.** Satori does not render it, so the "subtle shadow" on the site card must be simulated in the share image with a plain border/offset layer. The site card may keep a real shadow — visually the two must still read the same.
- **No transforms or animations.**
- **Fixed internal proportions**, scaled by a single `size` prop. No responsive breakpoints inside the card.
- **Absolute positioning is allowed only where structurally necessary** (the badge), and must be verified in both renderers.
- **Images are fetched at render time** by Satori, so the resolver must return a publicly reachable absolute URL (Section 6). If fetch reliability becomes a problem, the fallback is inlining as a data URI — decided during implementation, not now.

---

## 3. Card anatomy (top → bottom)

| # | Element | Spec |
|---|---|---|
| 1 | **Photo area** | Player photo (Section 6), light background, rounded **top** corners |
| 2 | **Badge** | Top-right corner — black circle, white letter. **Site card:** `badge` prop with `"C" \| "V" \| null`. **Share image:** `"C"` on the winner only, no `V`. |
| 3 | **Name bar** | Full-width, navy background, **white bold** text. Player's `webName` (English). |
| 4 | **Fixture bar** | Full-width, light-gray background, navy bold text. Format: `OPP (H)` or `OPP (A)` — opponent short code + venue. |
| 5 | **Percentage bar** | Full-width, navy background, white bold text. **Share image only** — not shown on site cards. |

---

## 4. Color tokens

| Token | Value | Scope | Used for |
|---|---|---|---|
| `--card-body` | `#E8EEE8` | shared | Card body background |
| `--card-border` | white + subtle shadow *(site only)* | shared | Card edge |
| `--card-name-bg` | `#0B1E42` | shared | Name bar background (brand navy) |
| `--card-name-text` | `#FFFFFF` | shared | Name bar text |
| `--card-fixture-bg` | `#F2F2F5` | shared | Fixture bar background |
| `--card-fixture-text` | `#0B1E42` | shared | Fixture bar text |
| `--card-pct-bg` | `#0B1E42` | share image | Percentage bar background |
| `--card-pct-text` | `#FFFFFF` | share image | Percentage bar text |
| `--share-stripe-a` | `#1A9A56` | **share-card only** | Background stripe A |
| `--share-stripe-b` | `#21B366` | **share-card only** | Background stripe B |

> **The two greens are share-card-only tokens. They are NOT part of the DoctorFPL brand palette** and must not be used anywhere else on the site. The brand palette is Navy `#0B1E42` / Sky `#0EA5E9` / Pink `#F472B6` / Red `#E63946` / White (see `docs/01-prd.md` §7.1).

---

## 5. Typography

- **Barlow Condensed for everything on the card** — names, fixtures, percentages, headings. No Inter.
- Keeps the Satori font payload to a single family and gives the card a distinct, sporty voice versus page body copy.

---

## 6. Player image provider

Player images load **directly from the FPL CDN** — no mirroring, no blob storage, no sync job. `Player.code` (the FPL `code`, not `id`) is the only input required.

**URL pattern (verified):**

```
https://resources.premierleague.com/premierleague25/photos/players/{SIZE}/{PLAYER_CODE}.png
```

| Size | Status |
|---|---|
| `40x40` | ✅ verified |
| `110x140` | ✅ verified |
| `500x500` | ✅ verified |
| `250x250` | ❌ **invalid — do not use** |

**Resolver module:** `src/lib/player-image.ts`

- Exports `getPlayerImage(playerCode: number, size: 40 \| 110 \| 500)` — TypeScript only allows the three verified sizes.
- **Fallback chain:** requested size → next smaller verified size → `/public/images/player-placeholder.png`.
- **Never throws** — a card must always render.
- **Isolated on purpose:** every component and the Satori image import this one module, so swapping image providers later touches a single file.

**Season caveat:** the path segment `premierleague25` is **season-specific** and will change (e.g. `premierleague26`). It is stored as a single config constant so a season rollover is a one-line change, and it belongs on the season-rollover checklist alongside the FPL id resets.

---

## 7. Share image layout — `1080 × 1080`

```
┌──────────────────────────────────────────────┐
│  green stripes (#1A9A56 / #21B366)           │
│                                              │
│            ┌──────────────┐                  │
│            │  WINNER CARD │  ← large, centered
│            │   (with C)   │                  │
│            └──────────────┘                  │
│            ┌──────────────┐                  │
│            │   ██ 41%  ██ │  ← winner % bar  │
│            └──────────────┘                  │
│                                              │
│   ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐        │
│   │ 2nd  │ │ 3rd  │ │ 4th  │ │ 5th  │        │
│   └──────┘ └──────┘ └──────┘ └──────┘        │
│   ██ 24% ██ ██ 18% ██ ██ 9% ██ ██ 5% ██      │
│                                              │
│ ┌──────────────────────────────────────────┐ │
│ │ GW{n} Captaincy Poll — Final Results     │ │
│ │ Total voters: X         DoctorFPL  .com  │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```

- **Winner card:** large, centered at top, percentage bar underneath, `C` badge.
- **Runners-up:** four smaller cards in a row, each with its percentage underneath, no badges.
- **Bottom bar:** left — `GW{n} Captaincy Poll — Final Results` + `Total voters: X`. Right — DoctorFPL logo + `doctorfpl.com`.

---

## 8. Font loading for Satori (`@vercel/og`)

- **Subsetting is mandatory:** Satori enforces roughly a **500KB per-font limit**. Barlow Condensed is subset to the characters actually used on cards; target **~50–150KB**.
- **Store fonts locally:** subset files live in `/public/fonts/` and are read as an `ArrayBuffer` inside the edge function. **Never fetched from Google Fonts at runtime.**
- **One family only:** Barlow Condensed covers all card text.
- **English only:** player names, team codes, and all card text are English. No Arabic variant and no `?locale` parameter — one image per GW.

---

## 9. Where the card is used (site surfaces)

| Surface | Notes |
|---|---|
| Captaincy Hub | Candidate cards; `badge` prop drives `C` / `V` |
| Players list | Standard player cards in list/grid |
| Expert entries | Cards on the shared pitch component |
| TOTW | XI rendered with the shared pitch (`docs/01-prd.md` Phase 0) |
| Predicted Lineups | Same pitch component |
| Share images | Satori render of the same structure (`C` on winner only) |

---

## 10. Open items

- **Mockup review** — proportions and spacing confirmed before any layout code (owner: founder).
- Decide the shadow simulation for the share image (Satori has no `box-shadow`): border-only, or a second offset layer.
- Confirm the season path constant's home (site config module) during Session 3.

---

*End of Session 2C PlayerCard spec — v1.1, approved. Mockup pending before layout code.*
