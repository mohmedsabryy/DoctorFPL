import Link from "next/link";
import { LogIn, UserPlus } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { getSession } from "@/lib/session";

/**
 * Broadcast Stadium SiteHeader:
 * - Mobile (`< lg`): Clean uncluttered bar with Hex-Shield Lion + `DOCTOR FPL`
 *   on start, and 1-tap `LanguageSwitcher` + compact icon Auth / Account on end.
 * - Desktop (`lg+`): True 3-track grid (`1fr auto 1fr`) so the centered Nav
 *   Capsule (`Home · Fixtures · Players · FDR`) can never collide with either
 *   the Brand Lockup or the Language/Auth cluster in RTL or LTR.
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
      <Container
        className={cn(
          "flex h-[var(--header-mobile-height)] items-center justify-between gap-2.5 lg:h-[var(--header-height)]",
          !minimal && "lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-4"
        )}
      >
        {/* Zone 1: Brand Lockup */}
        <div className="flex shrink-0 items-center lg:justify-self-start">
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

        {/* Zone 2: Collision-Proof Centered Broadcast Nav Capsule (Desktop lg+) */}
        {minimal ? null : (
          <NavLinks
            variant="header"
            className="hidden shrink-0 lg:block lg:justify-self-center"
          />
        )}

        {/* Zone 3: Unified Single-Row Control Cluster (Mobile & Desktop) */}
        <div
          data-slot="header-actions"
          className="flex shrink-0 items-center gap-2 lg:justify-self-end"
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
                <div className="flex shrink-0 items-center gap-1.5">
                  <Link
                    href={localePath(locale, "/signin")}
                    aria-label={dictionary.nav.signIn}
                    title={dictionary.nav.signIn}
                    className="btn-lang-toggle inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
                  >
                    <LogIn
                      aria-hidden="true"
                      className="size-4 shrink-0 rtl:-scale-x-100"
                    />
                  </Link>

                  <Button
                    asChild
                    variant="pitch"
                    size="icon"
                    className="hidden size-9 shrink-0 rounded-xl focus-visible:ring-white/80 focus-visible:ring-offset-navy sm:inline-flex"
                  >
                    <Link
                      href={localePath(locale, "/signup")}
                      aria-label={dictionary.nav.signUp}
                      title={dictionary.nav.signUp}
                    >
                      <UserPlus aria-hidden="true" className="size-4 shrink-0" />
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
