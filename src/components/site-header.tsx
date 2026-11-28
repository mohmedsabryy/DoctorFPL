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
 * - Mobile (`< lg`, `56px`): Clean uncluttered bar with Hex-Shield Lion +
 *   `DOCTOR FPL` on start, and 1-tap `LanguageSwitcher` + Account/Auth on end
 *   (primary section links live in the thumb-zone `MobileBottomNav`).
 * - Desktop (`lg+`, `64px`): 3-zone centered grid (`1fr auto 1fr`) keeping the
 *   Recessed Nav Capsule (`Home · Fixtures · Players`) mathematically centered
 *   between the Brand Lockup and the unified Control Cluster.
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
      <Container className="flex h-[var(--header-mobile-height)] items-center justify-between gap-2.5 lg:grid lg:h-[var(--header-height)] lg:grid-cols-[1fr_auto_1fr] lg:gap-4">
        {/* Zone 1: Brand Lockup */}
        <div className="flex min-w-0 items-center lg:justify-self-start">
          <Link
            href={localePath(locale, "/")}
            aria-label={dictionary.common.siteName}
            className="group inline-flex items-center gap-2 rounded-lg py-1 text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none sm:gap-2.5"
          >
            <DoctorFplLogoMark
              tone="light"
              className="size-8 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100 lg:size-9"
            />
            <DoctorFplWordmark tone="light" size="sm" />
          </Link>
        </div>

        {/* Zone 2: Centered Broadcast Nav Capsule (Desktop lg+) */}
        {minimal ? (
          <div className="hidden lg:block" />
        ) : (
          <NavLinks variant="header" className="hidden lg:block lg:justify-self-center" />
        )}

        {/* Zone 3: Unified Language + Account/Auth Cluster (Mobile & Desktop) */}
        <div
          data-slot="header-actions"
          className="flex shrink-0 items-center gap-1.5 sm:gap-2.5 lg:justify-self-end"
        >
          <LanguageSwitcher locale={locale} label={dictionary.common.language} />

          {minimal ? null : (
            <>
              <div
                aria-hidden="true"
                className="hidden h-4 w-px bg-white/15 sm:block"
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
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <Link
                    href={localePath(locale, "/signin")}
                    className="hidden rounded-lg px-3 py-1.5 text-xs font-semibold text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none lg:inline-flex xl:text-sm"
                  >
                    {dictionary.nav.signIn}
                  </Link>
                  <Button
                    asChild
                    variant="pitch"
                    size="sm"
                    className="h-9 px-3 text-xs font-bold focus-visible:ring-white/80 focus-visible:ring-offset-navy sm:px-3.5 lg:hidden"
                  >
                    <Link href={localePath(locale, "/signin")}>
                      {dictionary.nav.signIn}
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="pitch"
                    size="sm"
                    className="hidden h-9 px-3.5 text-xs font-bold focus-visible:ring-white/80 focus-visible:ring-offset-navy lg:inline-flex"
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
