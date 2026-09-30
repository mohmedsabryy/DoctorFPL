# 02e - Responsive Patterns

Written before Phase 1 so every page that follows has one set of sizes to answer
to. The rule behind the whole document: **a page is verified at all four widths
before it is committed**, not fixed after a complaint.

## 1. Breakpoints

| Range | Width | Tailwind |
|---|---|---|
| Mobile | < 768px | below `md` |
| Tablet | 768 – 1023px | `md:` |
| Desktop | ≥ 1024px | `lg:` |

`md` and `lg` are Tailwind's defaults (768 and 1024) - do not redefine them.
**Page layout changes happen at `md` and `lg` only.** `sm:` (640px) is not a
page breakpoint; if it appears, it is component-internal polish inside a surface
that is already desktop-sized (for example a dialog's inner alignment), never
how a page reorganises.

## 2. Header behaviour

- **Mobile and tablet (<1024):** hamburger opens the drawer; then the wordmark;
  the bar keeps the avatar when signed in and nothing else - the language
  switcher lives in the drawer. The drawer-less auth header is the one
  exception (it keeps the icon-only switcher, or a phone could not change
  language there). Account actions and the Phase 2 section links live in the
  drawer; they are not squeezed into the bar (Arabic's "تسجيل الدخول" wrapped
  and the Create account button clipped at 375px; four Arabic section links do
  the same at 768px - that is what this pattern removes). **Phase 2 moved this
  boundary from `md` to `lg`.**
- **Desktop (≥1024):** the section nav (Fixtures, Players, FDR, Injuries) after
  the wordmark, then the full action row: the language switcher, then the
  account menu (avatar + chevron, holding Profile and Sign out) when signed in.
- **Drawer:** slides in from the inline **start** (left in LTR, right in RTL —
  the same edge as its hamburger), closes on tap-outside and Escape (Radix
  behaviours, not re-implemented), carries the section links, the account
  actions, the sign-out confirmation and the language list with full labels.
  Enter and exit share one duration and easing in both directions, so the
  motion is the same gesture mirrored. Auth pages (`minimal` header) have no
  drawer - there is nothing in it that would not point at the page you are
  already on.

## 3. Page container padding

`Container` is the only gutter: **`px-4` mobile, `px-6` tablet (`md`), `px-8`
desktop (`lg`)**. Content max width stays `--content-max` (72rem).

## 4. Text sizes on mobile

- The reading scale does **not** drop on mobile. The `xs`/`sm`/`base` bumps
  (13/15/17) are the floor, chosen so a phone needs no special case.
- Headings shrink only through `--text-display`'s clamp - never with a
  breakpoint-step.
- The one allowed exception: **dense data tables** (FDR grids, stat tables) may
  drop one step below `md` (`text-sm` → `text-xs`) because a column that cannot
  fit is worse than a smaller number. `xs` (13px) is the floor.

## 5. Touch targets

Minimum **44×44px** for anything tappable on mobile: header buttons (`size-11`),
drawer rows (`min-h-11`), the password toggle (`h-full w-11`), the remember-me
label (`py-2`). Keyboard focus is unchanged - the ring must be visible on every
one of these.

## 6. Cards on mobile

Cards go **full width minus the container gutter** (edge to edge on a phone),
keeping their border and radius; from `md` they sit in the centred, measured
  column (auth cards `--auth-card-width`, profile sections the reading measure).
No card gets a fixed pixel width that could overflow a 375px viewport.

## 7. Test checklist

Before committing a page-facing change:

1. Both locales at **375 / 768 / 1024 / 1440** - `/en` and `/ar`.
2. Header at 375: hamburger, wordmark, globe and avatar all fit; drawer opens,
   closes on tap-outside, and mirrors correctly on `/ar`.
3. Every tappable control ≥44px at 375.
4. No horizontal overflow at 375 (the one failure mode screenshots catch).
5. Primary buttons keep their fill in every state, including empty forms.
6. The battery: `check:strings`, `check:tokens`, `check:direction`, `typecheck`,
   `lint`, `build`.
