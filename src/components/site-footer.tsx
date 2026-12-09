import Link from "next/link";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Sports Media Footer.
 *
 * Full stadium-dark footer on main site routes, and a focused non-distracting
 * legal bar when `minimal` is requested on auth screens (if ever needed;
 * SiteShell passes variant down).
 */
export function SiteFooter({
  locale,
  variant = "full",
}: {
  locale: Locale;
  variant?: "full" | "minimal";
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.footer;
  const nav = dictionary.nav;
  const year = new Date().getFullYear();

  if (variant === "minimal") {
    return (
      <footer className="border-t border-border bg-card">
        <Container className="flex flex-col items-center gap-2 py-5 text-center text-xs text-muted-foreground md:flex-row md:flex-wrap md:justify-between">
          <p>{copy.disclaimer}</p>
          <p>{copy.copyright.replace("{year}", String(year))}</p>
        </Container>
      </footer>
    );
  }

  return (
    <footer className="mt-auto border-t border-white/10 bg-navy-deep pb-[var(--mobile-nav-height)] text-white lg:pb-0">
      <div aria-hidden="true" className="bg-header-strip h-0.5 w-full opacity-80" />
      <Container className="py-10 md:py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-6">
            <Link
              href={localePath(locale, "/")}
              aria-label={dictionary.common.siteName}
              className="inline-flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
            >
              <DoctorFplLogoMark className="size-9 shrink-0" />
              <DoctorFplWordmark tone="light" />
            </Link>
            <p className="mt-3.5 max-w-md text-sm leading-relaxed text-white/70">
              {copy.tagline}
            </p>
            <div className="mt-5">
              <LanguageSwitcher
                locale={locale}
                label={dictionary.common.language}
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <h2 className="font-heading text-sm font-extrabold tracking-wider text-pitch uppercase">
              {copy.exploreHeading}
            </h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm text-white/80">
              <li>
                <Link
                  href={localePath(locale, "/")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.homeLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/live")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.liveFull}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/planner")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.plannerLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/news")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.doctorContent}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/press-conferences")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.pressConferences}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/fixtures")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.fixtures}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/players")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.players}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/fdr")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.fdrLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/price-changes")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.priceChangesFull}
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h2 className="font-heading text-sm font-extrabold tracking-wider text-sky-bright uppercase">
              {copy.accountHeading}
            </h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm text-white/80">
              <li>
                <Link
                  href={localePath(locale, "/profile")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.profile}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/signin")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.signIn}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/signup")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.signUp}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 pb-8 text-center text-xs text-white/60 md:flex-row md:pb-0 md:text-start">
          <p>{copy.disclaimer}</p>
          <p className="shrink-0 font-medium text-white/75">
            {copy.copyright.replace("{year}", String(year))}
          </p>
        </div>
      </Container>
    </footer>
  );
}
