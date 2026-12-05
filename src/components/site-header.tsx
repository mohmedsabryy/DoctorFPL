import Link from "next/link";
import { LogIn } from "lucide-react";
import { AccountMenu } from "@/components/account-menu";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NavLinks } from "@/components/nav-links";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";
import { cn } from "@/lib/utils";

/**
 * Clean Single-Row SiteHeader (`PremierLeague.com` / `The Athletic` pattern):
 * - Zero secondary sub-bars, zero decorative nav icons, zero clutter.
 * - Mobile (`< lg`): Brand Lockup on start + compact `EN`/`عربي` pill + circular Avatar on end.
 * - Desktop (`lg+`): Brand Lockup + pure typographic links + compact Language & Account.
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

  const sessionRole =
    session && "role" in session.user
      ? String((session.user as { role?: unknown }).role ?? "")
      : "";
  const isStaff = sessionRole === "ADMIN" || sessionRole === "EDITOR";

  const userSummary = session
    ? {
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
        isStaff,
      }
    : null;

  return (
    <header className="bg-site-header sticky top-0 z-40">
      <Container
        className={cn(
          "flex h-[var(--header-mobile-height)] items-center justify-between gap-3 lg:h-[var(--header-height)]",
          !minimal &&
            "lg:grid lg:grid-cols-[auto_1fr_auto] lg:items-center lg:gap-6"
        )}
      >
        {/* Zone 1: Brand Lockup */}
        <div className="flex shrink-0 items-center">
          <Link
            href={localePath(locale, "/")}
            aria-label={dictionary.common.siteName}
            className="group inline-flex shrink-0 items-center gap-2 rounded-lg py-1 whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
          >
            <DoctorFplLogoMark
              tone="light"
              className="size-7.5 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100 lg:size-8.5"
            />
            <span className="inline-flex lg:hidden">
              <DoctorFplWordmark tone="light" size="sm" />
            </span>
            <span className="hidden lg:inline-flex">
              <DoctorFplWordmark tone="light" size="md" />
            </span>
          </Link>
        </div>

        {/* Zone 2: Centered Pure Typographic Nav (Desktop lg+) */}
        {minimal ? null : (
          <NavLinks
            variant="header"
            className="hidden shrink-0 lg:flex lg:justify-center"
          />
        )}

        {/* Zone 3: Minimal Language Pill + Clean Account Trigger */}
        <div
          data-slot="header-actions"
          className="flex shrink-0 items-center gap-2"
        >
          <LanguageSwitcher
            locale={locale}
            label={dictionary.common.language}
            compact
          />

          {minimal ? null : userSummary ? (
            <AccountMenu
              locale={locale}
              user={userSummary}
              labels={{
                accountMenu: dictionary.nav.accountMenu,
                profile: dictionary.nav.profile,
                admin: dictionary.nav.admin,
                signOut: dictionary.nav.signOut,
                signOutConfirmTitle: dictionary.nav.signOutConfirmTitle,
                cancel: dictionary.common.cancel,
              }}
            />
          ) : (
            <Link
              href={localePath(locale, "/signin")}
              aria-label={dictionary.nav.signIn}
              className="btn-lang-toggle inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
            >
              <LogIn
                aria-hidden="true"
                className="size-3.5 shrink-0 rtl:-scale-x-100"
              />
              <span className="hidden sm:inline">{dictionary.nav.signInShort}</span>
            </Link>
          )}
        </div>
      </Container>
      <div aria-hidden="true" className="bg-header-strip h-0.5 w-full" />
    </header>
  );
}
