"use client";

import { usePathname } from "next/navigation";
import { ExternalLink, HelpCircle, ShieldCheck } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Interactive visual guide explaining what an FPL Team ID is and how to locate
 * and copy it from the official Fantasy Premier League website URL. Uses a
 * crisp vector browser address-bar blueprint instead of a raster screenshot.
 */
export function FplIdDialog({
  className,
  locale: localeProp,
  variant = "default",
  triggerLabel,
  triggerAriaLabel,
}: {
  className?: string;
  locale?: Locale;
  variant?: "default" | "micro";
  triggerLabel?: string;
  triggerAriaLabel?: string;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const activeLocale = useActiveLocale(localeProp ?? pathLocale);
  const locale = localeProp ?? activeLocale;
  const copy = getDictionary(locale).settings.fplId;

  const label = triggerLabel ?? copy.howToFind;
  const steps = [copy.helpStep1, copy.helpStep2, copy.helpStep3];

  return (
    <Dialog>
      <DialogTrigger
        aria-label={triggerAriaLabel}
        className={cn(
          variant === "micro"
            ? "-my-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1.5 text-micro font-medium whitespace-nowrap text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            : "-mx-1.5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs font-semibold text-sky-strong underline underline-offset-4 transition-colors hover:text-navy hover:no-underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:mx-0 md:min-h-0 md:px-0 md:text-sm",
          className
        )}
      >
        <HelpCircle
          aria-hidden="true"
          className={cn(
            "shrink-0",
            variant === "micro" ? "size-3 text-pitch-strong" : "size-3.5"
          )}
        />
        <span>{label}</span>
      </DialogTrigger>
      <DialogContent className="gap-4 rounded-2xl p-5 sm:max-w-md sm:p-6">
        <DialogHeader className="text-start max-sm:px-0 max-sm:pe-8">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
            />
            <DialogTitle className="text-base leading-snug font-bold text-slate-900 sm:text-lg">
              {copy.helpTitle}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs leading-relaxed text-slate-500 sm:text-sm">
            {copy.helpIntro}
          </DialogDescription>
        </DialogHeader>

        {/* 1. What is FPL ID? */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-navy">
            <ShieldCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-pitch-strong"
            />
            <span>{copy.whatIsHeading}</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            {copy.whatIsBody}
          </p>
        </div>

        {/* 2. Vector Browser Address-Bar Blueprint */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <div className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-100 px-3 py-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
          </div>

          <div className="p-3.5">
            <div
              dir="ltr"
              className="text-chip-name flex flex-wrap items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-card px-3 py-2 font-mono break-all text-slate-500 shadow-2xs"
            >
              <span>
                {/* i18n-exempt: official FPL URL prefix */}
                fantasy.premierleague.com/entry/
              </span>
              <span className="rounded-md border border-pitch-strong/35 bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                {/* i18n-exempt: sample numeric FPL ID */}
                1234567
              </span>
              <span>
                {/* i18n-exempt: official FPL URL suffix */}
                /event/18
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-center gap-1.5 text-center">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 18"
                fill="none"
                className="size-4 shrink-0 text-pitch-strong"
              >
                <path
                  d="M10 15V3M10 3L5 8M10 3L15 8"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="text-xs font-semibold text-navy">
                {copy.urlDiagramCaption}
              </span>
            </div>
          </div>
        </div>

        {/* 3. How to get it — 3 crisp steps */}
        <div className="flex flex-col gap-2.5">
          <p className="text-xs font-bold text-navy">{copy.howToGetHeading}</p>
          <ol className="flex flex-col gap-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
            {steps.map((step, index) => (
              <li key={index} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-navy text-micro font-bold tabular-nums text-white"
                >
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* App user helpful tip */}
        <div className="rounded-xl border border-pitch-strong/20 bg-pitch-soft/60 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-navy">
          {copy.appUserTip}
        </div>

        {/* Clean Tactile Footer Actions */}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
          <a
            href="https://fantasy.premierleague.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-navy transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
          >
            <span>{copy.openFplSite}</span>
            <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
          </a>

          <DialogClose className="home-v5-cta inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-5 text-xs font-bold focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none">
            {copy.gotItCta}
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
