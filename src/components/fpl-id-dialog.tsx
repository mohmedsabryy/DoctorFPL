"use client";

import { usePathname } from "next/navigation";
import { HelpCircle } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Interactive visual guide explaining how to locate and copy the official FPL
 * Team ID from the FPL website URL. Uses a crisp vector browser address-bar
 * blueprint instead of a static raster screenshot.
 */
export function FplIdDialog({ className }: { className?: string }) {
  // Triggered from both the profile passport and onboarding flows, always inside
  // a locale segment, so copy is resolved from the pathname.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).settings.fplId;

  return (
    <Dialog>
      <DialogTrigger
        className={cn(
          "-mx-1.5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs font-semibold text-sky-strong underline underline-offset-4 transition-colors hover:text-navy hover:no-underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:mx-0 md:min-h-0 md:px-0 md:text-sm",
          className
        )}
      >
        <HelpCircle aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{copy.howToFind}</span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.helpTitle}</DialogTitle>
          <DialogDescription>{copy.helpIntro}</DialogDescription>
        </DialogHeader>

        {/* Vector Browser Address-Bar Blueprint */}
        <div className="overflow-hidden rounded-xl border border-border bg-slate-50">
          <div className="flex items-center gap-1.5 border-b border-border bg-slate-100 px-3 py-2">
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
            <span aria-hidden="true" className="size-2 rounded-full bg-slate-300" />
          </div>

          <div className="p-3.5 sm:p-4">
            <div
              dir="ltr"
              className="text-chip-name flex flex-wrap items-center gap-0.5 rounded-lg border border-border bg-card px-3 py-2 font-mono break-all text-muted-foreground shadow-2xs"
            >
              <span>
                {/* i18n-exempt: official FPL URL prefix */}
                fantasy.premierleague.com/entry/
              </span>
              <span className="rounded-sm border border-pitch-strong/35 bg-pitch-soft px-1.5 py-0.5 font-bold text-pitch-strong">
                {/* i18n-exempt: sample numeric FPL ID */}
                1234567
              </span>
              <span>
                {/* i18n-exempt: official FPL URL suffix */}
                /event/11
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-center gap-2 text-center">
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

        {/* Full sentences, one per step, so Arabic word order stays natural. */}
        <ol className="flex flex-col gap-2.5 text-sm text-navy">
          <li>
            <span className="font-semibold">1.</span> {copy.helpStep1}
          </li>
          <li>
            <span className="font-semibold">2.</span> {copy.helpStep2}
          </li>
          <li>
            <span className="font-semibold">3.</span> {copy.helpStep3}
          </li>
          <li>
            <span className="font-semibold">4.</span> {copy.helpStep4}
          </li>
        </ol>

        <div className="rounded-xl border border-pitch-strong/20 bg-pitch-soft/60 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-navy">
          {copy.pasteTip}
        </div>
      </DialogContent>
    </Dialog>
  );
}
