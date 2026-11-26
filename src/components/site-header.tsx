import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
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
 * Broadcast Stadium SiteHeader (`64px` height + electric bottom light strip).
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
    <header className="sticky top-0 z-40 bg-navy shadow-md">
      <Container className="flex h-[var(--header-height)] items-center justify-between gap-3">
        <div className="flex items-center gap-2">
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
            aria-label={dictionary.common.siteName}
            className="group flex items-center gap-2.5 rounded-md py-1 text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
          >
            <DoctorFplLogoMark className="size-9 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100" />
            <DoctorFplWordmark tone="light" />
          </Link>
        </div>

        {minimal ? null : <NavLinks variant="header" className="hidden lg:flex" />}

        <div className="flex items-center gap-1.5 lg:hidden">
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
              className="flex size-11 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
            >
              <UserAvatar
                image={session.user.image ?? null}
                name={session.user.name}
                email={session.user.email}
                className="border border-pitch/50 bg-navy-light"
              />
            </Link>
          ) : (
            <Button
              asChild
              variant="pitch"
              size="sm"
              className="px-3 text-xs"
            >
              <Link href={localePath(locale, "/signin")}>
                {dictionary.nav.signIn}
              </Link>
            </Button>
          )}
        </div>

        <nav
          data-slot="header-actions"
          className="hidden items-center gap-2.5 text-sm lg:flex lg:gap-3"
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
                className="rounded-lg px-3 py-2 font-semibold text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                {dictionary.nav.signIn}
              </Link>
              <Button
                asChild
                variant="pitch"
                size="sm"
                className="focus-visible:ring-white/80 focus-visible:ring-offset-navy"
              >
                <Link href={localePath(locale, "/signup")}>
                  {dictionary.nav.signUp}
                </Link>
              </Button>
            </>
          )}
        </nav>
      </Container>
      <div aria-hidden="true" className="bg-header-strip h-0.5 w-full" />
    </header>
  );
}
