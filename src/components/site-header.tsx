import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { MobileNav } from "@/components/mobile-nav";
import { NavLinks } from "@/components/nav-links";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";

/**
 * `minimal` renders the wordmark alone — used on the auth routes, where the
 * account actions would only ever point at the page you are already on.
 *
 * The header is navy on purpose: it is the one piece of chrome on every page,
 * and a white bar over white content made the site read as unbranded. Navy is
 * the structural colour, so the chrome carries it and the content stays light.
 * Both variants share it, so the auth pages do not look like a different site.
 * A 2px sky line runs along its bottom edge — the one accent on the chrome,
 * quiet enough to read as an edge rather than a banner.
 *
 * Below `lg` — phone AND tablet — the bar keeps only what must stay one tap
 * away: hamburger, wordmark and, when signed in, the avatar. Everything else
 * moves into the drawer (see MobileNav), including the language switcher and
 * the Phase 2 section links. The auth pages are the exception: their minimal
 * header has no drawer, so their phone bar keeps the icon-only switcher — the
 * one place a phone has no other way to change language.
 *
 * From `lg` up the full header returns: the section nav (NavLinks) after the
 * wordmark, then the switcher and, when signed in, the account menu — the
 * avatar with a chevron, holding Profile and Sign out (see AccountMenu). The
 * breakpoint moved from md to lg in Phase 2: four section links plus the
 * account actions do not fit 768px in Arabic, and squeezing is exactly what
 * this header pattern exists to prevent. The pattern is written down in
 * docs/02e-responsive-patterns.md.
 *
 * Focus rings are overridden to white on this surface: the default sky ring
 * does not clear 3:1 against navy (see docs/02d-design-tokens.md §2), and the
 * header is the one place every keyboard user passes through.
 *
 * Every internal link goes through `localePath`, so the header can never emit a
 * locale-less URL. Those still work — the middleware localises them — but each
 * one costs an extra redirect hop.
 */
export async function SiteHeader({
  locale,
  variant = "full",
}: {
  locale: Locale;
  variant?: "full" | "minimal";
}) {
  const minimal = variant === "minimal";
  const session = minimal ? null : await getSession();
  const dictionary = getDictionary(locale);

  return (
    <header className="sticky top-0 z-40 border-b-2 border-sky bg-navy">
      <Container className="flex h-[var(--header-height)] items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {minimal ? null : (
            <MobileNav
              user={
                session
                  ? {
                      name: session.user.name,
                      email: session.user.email,
                      image: session.user.image ?? null,
                    }
                  : null
              }
            />
          )}
          <Link
            href={localePath(locale, "/")}
            className="flex items-center gap-2 rounded-sm text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
          >
            {/* The mark slot — text-only until the hand-off SVG lands. Drop it at
                public/logo-icon.svg and render it in this link before the
                wordmark; see "Brand mark — hand-off slot" in docs/02d-design-tokens.md. */}
            <span className="font-heading text-xl font-extrabold tracking-tight">
              {dictionary.common.siteName}
            </span>
          </Link>
        </div>

        <NavLinks variant="header" className="hidden lg:flex" />

        {/* Compact end of the bar (below lg): the avatar when signed in. The
            full header keeps the language switcher in the drawer; only the
            drawer-less auth header still shows the compact one. */}
        <div className="flex items-center gap-1 lg:hidden">
          {minimal ? (
            <LanguageSwitcher
              locale={locale}
              label={dictionary.common.language}
              compact
            />
          ) : session ? (
            <Link
              href={localePath(locale, "/profile")}
              aria-label={dictionary.nav.profile}
              className="flex size-11 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
            >
              <UserAvatar
                image={session.user.image ?? null}
                name={session.user.name}
                email={session.user.email}
                className="bg-white/15"
              />
            </Link>
          ) : null}
        </div>

        {/* Desktop and up: the full action row. */}
        <nav
          data-slot="header-actions"
          className="hidden items-center gap-2 text-sm lg:flex lg:gap-3"
        >
          <LanguageSwitcher locale={locale} label={dictionary.common.language} />

          {minimal ? null : session ? (
            <AccountMenu
              locale={locale}
              user={{
                name: session.user.name,
                email: session.user.email,
                image: session.user.image ?? null,
              }}
              labels={{
                accountMenu: dictionary.nav.accountMenu,
                profile: dictionary.nav.profile,
                signOut: dictionary.nav.signOut,
                signOutConfirmTitle: dictionary.nav.signOutConfirmTitle,
                cancel: dictionary.common.cancel,
              }}
            />
          ) : (
            <>
              <Link
                href={localePath(locale, "/signin")}
                className="rounded-sm text-white underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                {dictionary.nav.signIn}
              </Link>
              <Button
                asChild
                size="sm"
                className="focus-visible:ring-white/70 focus-visible:ring-offset-navy"
              >
                <Link href={localePath(locale, "/signup")}>
                  {dictionary.nav.signUp}
                </Link>
              </Button>
            </>
          )}
        </nav>
      </Container>
    </header>
  );
}
