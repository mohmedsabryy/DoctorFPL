import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NavLinks } from "@/components/nav-links";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";

/**
 * Broadcast Stadium SiteHeader:
 * - Mobile (`< lg`): Clean uncluttered bar with Hex-Shield Lion + `DOCTOR FPL`
 *   on start, and 1-tap `LanguageSwitcher` + Account/Auth on end (primary
 *   section links live in the thumb-zone `MobileBottomNav`).
 * - Desktop (`lg+`): Balanced flex bar with optical dead-center capsule on
 *   `xl+` (`xl:absolute xl:inset-x-0 xl:mx-auto`), ensuring the wider action
 *   cluster (`LanguageSwitcher` + `Sign in` + `Join free`) never wraps.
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

  const userSummary = session
    ? {
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
      }
    : null;

  return (
    <header className="bg-site-header sticky top-0 z-40">
      <Container className="relative flex h-[var(--header-mobile-height)] items-center justify-between gap-2.5 lg:h-[var(--header-height)] lg:gap-6">
        {/* Zone 1: Brand Lockup */}
        <div className="flex shrink-0 items-center">
          <Link
            href={localePath(locale, "/")}
            aria-label={dictionary.common.siteName}
            className="group inline-flex shrink-0 items-center gap-2 rounded-lg py-1 whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none sm:gap-2.5"
          >
            <DoctorFplLogoMark
              tone="light"
              className="size-8 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100 lg:size-9"
            />
            <DoctorFplWordmark tone="light" size="md" />
          </Link>
        </div>

        {/* Zone 2: Centered Broadcast Nav Capsule (Desktop lg+, dead-centered on xl+) */}
        {minimal ? null : (
          <NavLinks
            variant="header"
            className="hidden shrink-0 lg:block xl:absolute xl:inset-x-0 xl:mx-auto xl:w-fit"
          />
        )}

        {/* Zone 3: Unified Single-Row Control Cluster (Mobile & Desktop) */}
        <div
          data-slot="header-actions"
          className="flex shrink-0 items-center gap-2"
        >
          <LanguageSwitcher locale={locale} label={dictionary.common.language} />

          {minimal ? null : (
            <>
              <div
                aria-hidden="true"
                className="hidden h-4 w-px shrink-0 bg-white/15 sm:block"
              />

              {userSummary ? (
                <AccountMenu
                  locale={locale}
                  user={userSummary}
                  labels={{
                    accountMenu: dictionary.nav.accountMenu,
                    profile: dictionary.nav.profile,
                    signOut: dictionary.nav.signOut,
                    signOutConfirmTitle: dictionary.nav.signOutConfirmTitle,
                    cancel: dictionary.common.cancel,
                  }}
                />
              ) : (
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={localePath(locale, "/signin")}
                    className="btn-lang-toggle hidden h-9 shrink-0 items-center justify-center rounded-xl px-3.5 text-xs font-bold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none lg:inline-flex"
                  >
                    {dictionary.nav.signIn}
                  </Link>
                  <Button
                    asChild
                    variant="pitch"
                    size="sm"
                    className="h-9 shrink-0 rounded-xl px-2.5 text-xs font-extrabold whitespace-nowrap focus-visible:ring-white/80 focus-visible:ring-offset-navy sm:px-3.5 lg:hidden"
                  >
                    <Link href={localePath(locale, "/signin")}>
                      <span className="sm:hidden">
                        {dictionary.nav.signInShort}
                      </span>
                      <span className="hidden sm:inline">
                        {dictionary.nav.signIn}
                      </span>
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="pitch"
                    size="sm"
                    className="hidden h-9 shrink-0 rounded-xl px-4 text-xs font-extrabold whitespace-nowrap focus-visible:ring-white/80 focus-visible:ring-offset-navy lg:inline-flex"
                  >
                    <Link href={localePath(locale, "/signup")}>
                      {dictionary.nav.signUp}
                    </Link>
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </Container>
      <div aria-hidden="true" className="bg-header-strip h-0.5 w-full" />
    </header>
  );
}
