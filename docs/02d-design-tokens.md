# 02d — Design Tokens & Visual System

> **Status:** Session 8A. Owns the visual contract for the whole site. The palette
> previously lived in PRD §7.1; that section now points here, so there is one
> source of truth for colour, type and spacing.

---

## 1. The governing rule

> **Quiet chrome, loud data.**

The FDR ramp, the five player-status colours and the pink detail colour put
**eleven saturated values** on screen in normal use. If the interface chrome is
also colourful, the data stops reading — every difficulty cell competes with the
header. So:

- **Chrome uses only navy, white, the neutral ramp and sky.** Nothing else.
- **Every other colour on screen is data.** Status and FDR colours are reserved
  for player and fixture facts, never for decoration, branding or emphasis.
- Sky is **the single accent** — links, focus, active. If two things on a page
  are both "the accent", neither is.

A search of the design database recommended a *"Vibrant & Block-based"* style
(bold, playful, duotone, aimed at gaming and entertainment). It was rejected for
exactly the reason above: it treats colour as decoration, and on this product
colour is information. The database's own second-tier results (*Data-Dense
Dashboard*, *Swiss Modernism 2.0*) both agree with the rule above, including the
"single accent colour" constraint.

## 2. Where the tokens live

| Layer | File | Contains | Rule |
|---|---|---|---|
| 1 · Primitives | `src/app/globals.css` → `@theme static` | the raw palette, neutral ramp, status/FDR scales, font bindings | **The only place in the codebase where a colour literal is allowed.** |
| 2 · Semantic | `src/app/globals.css` → `:root` (+ `@theme inline`) | `--background`, `--foreground`, `--muted`, `--border`, `--ring`… | Every value is `var(--primitive)`. No literals. |
| 3 · Component | `src/app/globals.css` → `:root` | `--header-height`, `--content-max`, `--dialog-inset`, `--auth-card-width` | **Added on demand only.** Four exist; do not pre-invent a component token. |

`@theme static` is deliberate: Tailwind v4 tree-shakes unused `@theme` variables
out of the compiled CSS, which would silently drop tokens that are only read from
raw CSS, inline styles, or the Satori/OG image renderer.

## 3. Primitives

**Brand**

| Token | Value | Role |
|---|---|---|
| `--color-navy` | `#0B1E42` | Header surface, primary text, primary buttons |
| `--color-sky` | `#0EA5E9` | Accent **fills, borders, and text on navy** |
| `--color-sky-strong` | `#0369A1` | Accent **text on light surfaces**, and focus rings |
| `--color-action` | `#009DE5` | **Action fill** — primary buttons, accent badges. White label; AA deviation recorded below |
| `--color-pink` | `#F472B6` | Detail only — subtle highlights and badges |
| `--color-danger` | `#E63946` | Errors, destructive actions, injuries |
| `--color-white` | `#FFFFFF` | Raised surfaces — cards, popovers, dialogs |

> **Two stops, one hue — and the reason is measured, not aesthetic.** Plain sky on
> white is **2.77:1**, far below the 4.5:1 body-text floor; it also misses the 3:1
> minimum for a focus indicator. It is correct as a fill and as text on navy
> (5.93:1). So: **`sky` for fills, borders and dark surfaces; `sky-strong` for
> text and focus rings on light surfaces.** See §7 for the full audit.

> **The action fill is a recorded AA deviation.** `--color-action` is the exact
> brand blue, chosen for brand reasons rather than by measurement: white on it
> measures **3.02:1**, below the 4.5:1 floor. It is the fill only — the label is
> white, the decision is deliberate, and it is written down here rather than left
> implicit. If readability is ever flagged, the fallback is **`#007DB7`**
> (4.55:1 with white), a one-token change. Links, icons and focus rings keep
> `sky-strong`, which passes on light surfaces.

**Neutral ramp** — chrome only, never data: `slate-50 #F8FAFC`, `slate-100
#F1F5F9`, `slate-200 #E2E8F0`, `slate-300 #CBD5E1`, `slate-500 #64748B`,
`slate-700 #334155`, `slate-900 #0F172A`.

**Player status** (FPL-aligned — player cards and the pitch only): available
`#00FF87`, 75% `#FFE65A`, 50% `#FF9E2C`, 25% `#FF1751`, injured/suspended `#E63946`.

**FDR** (official FPL values — fixtures and difficulty cells only): 1 `#375523`,
2 `#01FC7A`, 3 `#E7E7E7`, 4 `#FF1751`, 5 `#80072D`.

**Text on FDR cells** — chosen by measurement, not by eye. The foreground is
white on 1/4/5 and navy on 2/3, because those are each cell's best available
pairing:

| Cell | white | navy | shipped |
|---|---|---|---|
| FDR-1 `#375523` | 8.45:1 | 1.94:1 | **white** |
| FDR-2 `#01FC7A` | 1.38:1 | 11.89:1 | **navy** |
| FDR-3 `#E7E7E7` | 1.24:1 | 13.28:1 | **navy** |
| FDR-4 `#FF1751` | 3.82:1 | 4.30:1 | **white** ⚠️ |
| FDR-5 `#80072D` | 10.57:1 | 1.55:1 | **white** |

> ⚠️ **FDR-4 is the one value in the palette that cannot reach 4.5:1 with any
> in-palette foreground** — its best pairing (white) measures 3.82:1. The colours
> are mandated official FPL values, so the palette cannot change to suit us. The
> mitigation is that **the opponent code always carries the cell's meaning**, so
> difficulty is never communicated by colour alone; the colour is a secondary
> cue. Revisit if FDR-4 ever needs to carry text on its own.

> **Burnt orange `#F25C05` is retired as a brand colour.** It survives only as
> `#FF9E2C` inside the player-status scale.
>
> **Share-card greens `#1A9A56` / `#21B366` are not brand tokens** — they are
> scoped to the share image (`docs/02c-player-card.md`).

## 4. Typography

| Role | Family | Weights | Notes |
|---|---|---|---|
| Display & headings | **Barlow Condensed** | 400–800 | Condensed fits long player and team names, and carries large numerals. |
| Body & UI | **Inter** | 400–700 | Self-hosted via `next/font/google`. Zero runtime font requests. |

Two families, no third. IBM Plex Sans Arabic joins with the `[locale]` work.

The reading sizes carry a **+1px bump over Tailwind's defaults** — `xs` 13,
`sm` 15, `base` 17 — and `body` is bound to `--text-base` so the token drives
inherited text; `lg` and above, and the `display` clamp, are unchanged.

**`tabular-nums` is mandatory in every numeric context** — stat columns, prices,
ranks, points, FDR tables. Proportional digits make a column of numbers
unscannable; this is not a preference. Use the Tailwind `tabular-nums` utility.

Headings use tight tracking (`tracking-tight`) and are set in `.font-heading`.
Body text is capped at roughly **70–75 characters** per line via the reading
container, never full-bleed prose at desktop widths.

## 5. Spacing, radius, geometry

Spacing follows Tailwind's 4px-based scale; there is no custom scale. Structure is
**CSS Grid** for layout and **Flexbox** for component alignment. The desktop grid
is 12 columns inside `--content-max: 72rem`. Auth and settings screens use a
narrower reading measure rather than the full grid.

## 6. Motion

- UI feedback transitions: **150–300ms**, `ease-out` on entry.
- Hover on interactive elements must not shift layout (`color`/`border`/`opacity`,
  not `scale`).
- `prefers-reduced-motion: reduce` is honoured globally in `globals.css` — every
  transition and animation is neutralised for users who ask for that.

## 7. Accessibility requirements

| Requirement | Standard |
|---|---|
| Body text contrast | **≥ 4.5:1** — measured, not eyeballed |
| Large text (≥ 24px) | ≥ 3:1 |
| Non-text UI (focus rings, icons) | ≥ 3:1 |
| Focus visibility | 2px ring with a 2px offset, on every interactive element |
| Colour as sole indicator | Never — status and FDR always carry a label or a value alongside the colour |
| Interactive elements | Reachable and operable by keyboard |
| Images | Meaningful `alt`; decorative images use `alt=""` |

**Measured audit of the pairs we actually ship** (WCAG AA):

| Pair | Ratio | Verdict |
|---|---|---|
| navy on white | 16.42:1 | pass |
| white on navy | 16.42:1 | pass |
| navy on slate-50 (page canvas) | 15.70:1 | pass |
| slate-500 (muted) on white | 4.76:1 | pass |
| slate-500 (muted) on slate-50 | 4.55:1 | pass |
| **sky on white** | **2.77:1** | **fail — never use for text** |
| sky-strong on white | 5.93:1 | pass |
| sky-strong on slate-50 | 5.67:1 | pass |
| **white on action `#009DE5` (button fill)** | **3.02:1** | **fail — accepted brand deviation, see §3** |
| **sky-strong on navy** | **2.88:1** | **fail — never use on navy** |
| sky on navy (icon / accent) | 5.93:1 | pass |
| white/70 on navy | 8.60:1 | pass |
| white/60 on navy | 6.62:1 | pass |

Two consequences worth stating plainly:

1. **Links on white use `sky-strong`**, not sky. This was caught by measuring, not
   by eye: the palette predates the token work and had never been checked.
2. The same correction was applied to the **transactional emails**, where the CTA
   button was a sky fill carrying white text (2.77:1) and the fallback link was
   sky on white. Email is exempt from the *token* rule, not from accessibility.

Neutral `#64748B` on white measures 4.76:1, which is why muted text uses
`slate-500` and not a lighter grey — it is only 0.26 above the floor, so do not
reach for `slate-400` for anything that carries meaning. On the slate-50 page
canvas the same pair measures 4.55:1 — still above the floor, which is what
lets one muted token work on both surfaces.

## 8. RTL provision

The site ships bilingual EN/AR. RTL itself arrives with the `[locale]` session,
but **layout is written RTL-safe from now on** using CSS logical properties —
`ms-*`/`me-*`, `ps-*`/`pe-*`, `text-start`/`text-end`, `start-*`/`end-*` — so
switching direction is a flip, not a redesign. Physical directions (`ml-*`,
`text-left`) are avoided in new code.

## 9. Enforcement

`npm run check:tokens` scans `src/` for hardcoded colour and size values and
**exits non-zero on any violation**. It runs as part of every gate.

Two exemptions, both deliberate and both documented in the script itself:

1. **`src/app/globals.css`** — it is the primitive layer; literals belong there.
2. **`src/lib/email-templates.ts`** — HTML email cannot rely on CSS custom
   properties. Many clients strip `<style>` and most do not support `var()`, so
   transactional email must carry literal values and pixel padding. The reason
   the token rule exists — one source of truth for a live stylesheet — does not
   apply where the stylesheet may not exist.

The script is **our own copy in `scripts/`**, not the design-tooling version in
`.agents/`, because `.agents/` is gitignored: a verification step that only works
on one machine is not a verification step.

## 10. Feedback policy

**Field-level problems stay inline. Action outcomes become toasts.**

A validation error belongs next to the field that caused it, because the user
has to fix that field. "Your name was saved" and "we couldn't connect Google"
belong in a toast, because neither is tied to a field and neither asks the user
to do anything.

Applied to every existing action:

| Action | Feedback |
|---|---|
| Save display name | success toast · validation errors inline |
| Update FPL ID | success toast · validation errors inline |
| Unlink FPL ID | success toast |
| Connect Google / Facebook | error toast only — success navigates away, so there is no moment to toast |
| `?linkError=` return flow | inline banner, unchanged — a redirect return is not an action outcome |
| Sign in / sign up / password reset | inline, unchanged — every failure is field-level |

Rules:

- **One toast per action.** Each call passes a stable `id`, so repeating an
  action replaces its toast rather than stacking duplicates.
- **Durations:** 4s for success, 6s for error. Errors run longer because they
  carry information the user has to act on.
- **Inline wins wherever the field is already on screen.** A toast for something
  the user is looking at is noise.
- **Loading uses `Button`'s `loading` prop**, never a swapped label. Replacing
  "Save" with "Saving…" resizes the button and shifts everything beside it, and
  it changes the accessible name underneath the user.
- **Disabled is not a visual state.** A primary button never renders grey or
  muted: an invalid or empty form surfaces as field errors on submit (the
  browser's per-field messages plus our inline ones), not as a disabled
  button. The only blocked state is an in-flight submission, which keeps the
  fill and shows the spinner. See docs/02e-responsive-patterns.md §7.
- **Announcement:** toasts go through the toast library's live region, and a
  loading button keeps its label while gaining `aria-busy`.

## 11. Out of scope here

Dark mode (the PRD specifies a white background) · the `[locale]` segment and
Arabic typeface · the share image's Satori constraints (see
`docs/02c-player-card.md`) · FDR/status *semantics*, which are defined per
feature in the PRD.

**Brand mark — hand-off slot.** The wordmark ships as plain text until the mark
is handed off; when it arrives, save `public/logo-icon.svg` (mark only, ≤32×32
viewBox, flat, `currentColor` so one file works white-on-navy and
navy-on-white — plus `-dark`/`-light` variants only if it cannot use
`currentColor`) and the full lockup as `public/logo.svg`, then render it inside
the wordmark link in `src/components/site-header.tsx`; no other component draws
it.
