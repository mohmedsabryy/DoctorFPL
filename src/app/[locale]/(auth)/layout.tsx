import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { SiteFooter } from "@/components/site-footer";
import { isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Dedicated distraction-free Auth Shell:
 * - Sleek dark stadium top bar with Brand Mark + concise "Explore Hub" + Language Switcher
 *   (eliminates duplicate logos between the header and the AuthArena panel).
 * - Focused centered stage + quiet minimal legal footer.
 */
export default async function AuthLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const dictionary = getDictionary(locale);

  return (
    <>
      <header className="sticky top-0 z-40 bg-navy shadow-sm">
        <Container className="flex h-14 items-center justify-between gap-3">
          <Link
            href={localePath(locale, "/")}
            aria-label={dictionary.common.siteName}
            className="group flex items-center gap-2 rounded-lg py-1 text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none sm:gap-2.5"
          >
            <DoctorFplLogoMark
              tone="light"
              className="size-8 shrink-0 transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100"
            />
            <DoctorFplWordmark tone="light" size="sm" />
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href={localePath(locale, "/")}
              className="group inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none sm:text-sm"
            >
              <span>{dictionary.auth.arena.exploreHub}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>
            <LanguageSwitcher
              locale={locale}
              label={dictionary.common.language}
            />
          </div>
        </Container>
        <div aria-hidden="true" className="bg-header-strip h-0.5 w-full" />
      </header>

      <main className="bg-auth-blueprint relative isolate flex flex-1 flex-col overflow-hidden">
        {/* Quiet Architectural Grid + Subtle Technical Pitch Blueprint Lines */}
        <div
          aria-hidden="true"
          className="bg-auth-grid pointer-events-none absolute inset-0"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 720"
          fill="none"
          className="pointer-events-none absolute inset-0 m-auto h-full w-full max-w-6xl opacity-75"
        >
          <rect
            x="80"
            y="50"
            width="1040"
            height="620"
            rx="24"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <line
            x1="600"
            y1="50"
            x2="600"
            y2="670"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <circle
            cx="600"
            cy="360"
            r="118"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <circle cx="600" cy="360" r="3" className="fill-navy/10" />
          <rect
            x="80"
            y="200"
            width="135"
            height="320"
            className="stroke-navy/5"
            strokeWidth="1"
          />
          <rect
            x="985"
            y="200"
            width="135"
            height="320"
            className="stroke-navy/5"
            strokeWidth="1"
          />
          {/* Vercel-style precision crosshairs */}
          <path
            d="M72 50 H88 M80 42 V58 M1112 50 H1128 M1120 42 V58 M72 670 H88 M80 662 V678 M1112 670 H1128 M1120 662 V678"
            className="stroke-navy/15"
            strokeWidth="1"
          />
        </svg>

        <div className="relative z-10 flex flex-1 flex-col">{children}</div>
      </main>

      <SiteFooter locale={locale} variant="minimal" />
    </>
  );
}
