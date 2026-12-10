"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useActiveLocale } from "@/components/locale-provider";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export function AuthHeader({ initialLocale }: { initialLocale: Locale }) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);

  return (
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
  );
}
