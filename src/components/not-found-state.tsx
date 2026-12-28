"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Activity, CalendarRange, TrendingUp } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_LOCALE,
  dirFor,
  htmlLang,
  isLocale,
  localePath,
} from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

function OffsidePitchIllustration() {
  return (
    <svg
      viewBox="0 0 240 96"
      fill="none"
      aria-hidden="true"
      className="mx-auto h-20 w-52 text-pitch"
    >
      {/* Subtle tactical pitch box lines */}
      <rect
        x="8"
        y="12"
        width="224"
        height="72"
        rx="12"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      <line
        x1="120"
        y1="12"
        x2="120"
        y2="84"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      <circle
        cx="120"
        cy="48"
        r="18"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      {/* Tactical offside line */}
      <line
        x1="162"
        y1="12"
        x2="162"
        y2="84"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="2"
        strokeDasharray="5 3"
      />
      {/* Assistant referee offside flag */}
      <line
        x1="162"
        y1="26"
        x2="162"
        y2="68"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M162 26 L190 34 L162 44 Z"
        fill="currentColor"
        fillOpacity="0.85"
      />
      {/* Ball marker on pitch */}
      <circle
        cx="84"
        cy="48"
        r="7"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function NotFoundState() {
  const pathname = usePathname() ?? "";
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).errors.notFound;

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = htmlLang(locale);
    document.documentElement.dir = dirFor(locale);
  }, [locale]);

  const quickLinks = [
    {
      href: localePath(locale, "/live"),
      label: copy.quickLive,
      icon: Activity,
    },
    {
      href: localePath(locale, "/planner"),
      label: copy.quickPlanner,
      icon: CalendarRange,
    },
    {
      href: localePath(locale, "/price-changes"),
      label: copy.quickPrices,
      icon: TrendingUp,
    },
  ];

  return (
    <section className="flex flex-1 items-center justify-center bg-slate-50 px-4 py-12 md:px-6 md:py-16">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-navy/10 bg-white shadow-sm">
        {/* Broadcast stadium top header */}
        <div className="bg-hero-arena relative overflow-hidden px-6 pt-7 pb-6 text-center text-white">
          <div className="flex items-center justify-center gap-2.5">
            <DoctorFplLogoMark tone="light" className="size-7" />
            <span className="inline-flex items-center rounded-full border border-pitch/35 bg-pitch/15 px-3 py-1 text-xs font-bold tracking-wide text-pitch">
              {copy.badge}
            </span>
          </div>

          <div className="mt-4">
            <OffsidePitchIllustration />
          </div>

          <p className="font-heading mt-2 text-5xl font-black tracking-tight text-white tabular-nums sm:text-6xl">
            {copy.code}
          </p>
        </div>

        {/* Crisp body & tactile navigation */}
        <div className="px-6 py-7 text-center sm:px-8">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-navy sm:text-3xl">
            {copy.heading}
          </h1>
          <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-muted-foreground">
            {copy.body}
          </p>

          <div className="mt-6">
            <Button
              asChild
              variant="pitch"
              size="lg"
              className="group h-12 w-full rounded-xl font-bold"
            >
              <Link href={localePath(locale, "/")}>
                <span>{copy.home}</span>
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
              </Link>
            </Button>
          </div>

          <div className="mt-6 border-t border-border pt-5">
            <p className="text-xs font-semibold text-muted-foreground">
              {copy.quickLabel}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {quickLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-slate-50 px-3 py-2 text-xs font-bold text-navy transition-all hover:-translate-y-0.5 hover:border-navy/25 hover:bg-white hover:shadow-xs active:translate-y-0"
                  >
                    <Icon className="size-3.5 shrink-0 text-pitch-strong" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
