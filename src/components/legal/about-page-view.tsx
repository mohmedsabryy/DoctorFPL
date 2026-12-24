"use client";

import Link from "next/link";
import { ArrowRight, Compass, ShieldCheck } from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export function AboutPageView({ locale: initialLocale }: { locale: Locale }) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const copy = dict.legal.about;

  const pillars = [
    { num: "01", title: copy.pillar1Title, body: copy.pillar1Body },
    { num: "02", title: copy.pillar2Title, body: copy.pillar2Body },
    { num: "03", title: copy.pillar3Title, body: copy.pillar3Body },
    { num: "04", title: copy.pillar4Title, body: copy.pillar4Body },
  ];

  return (
    <div className="bg-canvas min-h-dvh pb-16">
      <section className="relative overflow-hidden border-b border-white/10 bg-navy-deep py-10 text-white md:py-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-15"
        >
          <svg
            viewBox="0 0 1200 320"
            preserveAspectRatio="xMidYMid slice"
            className="h-full w-full"
          >
            <line
              x1="600"
              y1="0"
              x2="600"
              y2="320"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <circle
              cx="600"
              cy="160"
              r="96"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <rect
              x="0"
              y="56"
              width="140"
              height="208"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <rect
              x="1060"
              y="56"
              width="140"
              height="208"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <Container className="relative max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-pitch/30 bg-pitch/12 px-3 py-1 text-xs font-extrabold tracking-wider text-pitch uppercase">
            <Compass className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{copy.badge}</span>
          </div>

          <h1 className="font-heading mt-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            {copy.title}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 md:text-base">
            {copy.subtitle}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href={localePath(locale, "/live")}
              className="btn-tactile-pitch group inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold"
            >
              <span>{copy.ctaExplore}</span>
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
            <Link
              href={localePath(locale, "/contact")}
              className="group inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:border-pitch/50 hover:bg-pitch/15 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <span>{copy.ctaContact}</span>
            </Link>
          </div>
        </Container>
      </section>

      <Container className="mt-8 max-w-4xl space-y-6">
        <article className="rounded-2xl border border-pitch/30 bg-card p-5 shadow-xs md:p-6">
          <h2 className="font-heading text-lg font-extrabold text-navy md:text-xl">
            {copy.missionTitle}
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground md:text-base">
            {copy.missionBody}
          </p>
        </article>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
          <h2 className="font-heading text-lg font-extrabold text-navy md:text-xl">
            {copy.whatWeBuildTitle}
          </h2>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {pillars.map((item) => (
              <div
                key={item.num}
                className="rounded-xl border border-border bg-canvas/70 p-4"
              >
                <div className="flex items-baseline gap-2.5">
                  <span className="font-heading text-sm font-extrabold text-pitch-strong tabular-nums">
                    {item.num}
                  </span>
                  <h3 className="font-heading text-base font-extrabold text-navy">
                    {item.title}
                  </h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              className="size-5 shrink-0 text-action"
              aria-hidden="true"
            />
            <h2 className="font-heading text-lg font-extrabold text-navy">
              {copy.independenceTitle}
            </h2>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            {copy.independenceBody}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-bold">
            <Link
              href={localePath(locale, "/privacy")}
              className="text-action transition-colors hover:underline"
            >
              {dict.legal.switchToPrivacy}
            </Link>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <Link
              href={localePath(locale, "/terms")}
              className="text-action transition-colors hover:underline"
            >
              {dict.legal.switchToTerms}
            </Link>
          </div>
        </article>
      </Container>
    </div>
  );
}
