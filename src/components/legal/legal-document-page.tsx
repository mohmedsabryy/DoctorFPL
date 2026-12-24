"use client";

import Link from "next/link";
import { ShieldCheck, Trash2, Mail, ArrowRight, FileText } from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

type LegalPageKind = "privacy" | "terms";

export function LegalDocumentPage({
  locale: initialLocale,
  kind,
}: {
  locale: Locale;
  kind: LegalPageKind;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const legal = dict.legal;
  const email = legal.contactEmail;
  const isPrivacy = kind === "privacy";

  const title = isPrivacy ? legal.privacy.title : legal.terms.title;
  const subtitle = isPrivacy ? legal.privacy.subtitle : legal.terms.subtitle;
  const summaryTitle = isPrivacy
    ? legal.privacy.summaryTitle
    : legal.terms.summaryTitle;
  const summaryBody = isPrivacy
    ? legal.privacy.summaryBody
    : legal.terms.summaryBody;

  const updatedText = format(legal.lastUpdatedLabel, {
    date: legal.lastUpdatedDate,
  });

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
            {isPrivacy ? (
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <FileText className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{legal.badge}</span>
          </div>

          <h1 className="font-heading mt-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 md:text-base">
            {subtitle}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3 text-xs text-white/65">
            <span className="rounded-lg border border-white/14 bg-white/6 px-3 py-1.5 font-semibold text-white/85">
              {updatedText}
            </span>
            <Link
              href={localePath(locale, isPrivacy ? "/terms" : "/privacy")}
              className="group inline-flex items-center gap-1.5 rounded-lg border border-white/18 bg-white/8 px-3 py-1.5 font-bold text-pitch transition-colors hover:border-pitch/50 hover:bg-pitch/15 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <span>
                {isPrivacy ? legal.switchToTerms : legal.switchToPrivacy}
              </span>
              <ArrowRight
                className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>
        </Container>
      </section>

      <Container className="mt-8 max-w-4xl space-y-6">
        <div className="rounded-2xl border border-pitch/30 bg-card p-5 shadow-xs md:p-6">
          <h2 className="font-heading text-base font-extrabold text-navy md:text-lg">
            {summaryTitle}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {summaryBody}
          </p>
        </div>

        {isPrivacy ? (
          <div className="space-y-5">
            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.privacy.s1Title}
              </h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
                <li>{legal.privacy.s1P1}</li>
                <li>{legal.privacy.s1P2}</li>
                <li>{legal.privacy.s1P3}</li>
                <li>{legal.privacy.s1P4}</li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.privacy.s2Title}
              </h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
                <li>{legal.privacy.s2P1}</li>
                <li>{legal.privacy.s2P2}</li>
                <li>{legal.privacy.s2P3}</li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.privacy.s3Title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {legal.privacy.s3P1}
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.privacy.s4Title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {legal.privacy.s4P1}
              </p>
            </article>

            <article
              id="data-deletion"
              className="scroll-mt-24 rounded-2xl border border-danger/30 bg-card p-5 shadow-xs md:p-6"
            >
              <div className="flex items-center gap-2.5">
                <Trash2
                  className="size-5 shrink-0 text-danger"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-lg font-extrabold text-navy">
                  {legal.privacy.s5Title}
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {legal.privacy.s5Intro}
              </p>
              <ol className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
                <li className="rounded-xl border border-border bg-canvas/70 p-3.5">
                  {legal.privacy.s5Step1}
                </li>
                <li className="rounded-xl border border-border bg-canvas/70 p-3.5">
                  {legal.privacy.s5Step2}
                </li>
                <li className="rounded-xl border border-border bg-canvas/70 p-3.5">
                  {format(legal.privacy.s5Step3, { email })}
                </li>
              </ol>

              <div className="mt-4">
                <Link
                  href={localePath(locale, "/profile")}
                  className="btn-tactile-pitch group inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold"
                >
                  <span>{legal.openProfileCta}</span>
                  <ArrowRight
                    className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <div className="flex items-center gap-2.5">
                <Mail
                  className="size-5 shrink-0 text-action"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-lg font-extrabold text-navy">
                  {legal.privacy.s6Title}
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {format(legal.privacy.s6Body, { email })}
              </p>
            </article>
          </div>
        ) : (
          <div className="space-y-5">
            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.terms.s1Title}
              </h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
                <li>{legal.terms.s1P1}</li>
                <li>{legal.terms.s1P2}</li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.terms.s2Title}
              </h2>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
                <li>{legal.terms.s2P1}</li>
                <li>{legal.terms.s2P2}</li>
              </ul>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.terms.s3Title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {legal.terms.s3P1}
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {legal.terms.s4Title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {legal.terms.s4P1}
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <div className="flex items-center gap-2.5">
                <Mail
                  className="size-5 shrink-0 text-action"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-lg font-extrabold text-navy">
                  {legal.terms.s5Title}
                </h2>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {format(legal.terms.s5P1, { email })}
              </p>
            </article>
          </div>
        )}
      </Container>
    </div>
  );
}
