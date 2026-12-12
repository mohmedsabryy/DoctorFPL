"use client";

import { Check, RefreshCw } from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

function BroadcastUpdatePitchGraphic() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 112 76"
      fill="none"
      className="h-16 w-24 shrink-0 sm:h-18 sm:w-28"
    >
      {/* Stadium Pitch Frame */}
      <rect
        x="4"
        y="6"
        width="104"
        height="64"
        rx="12"
        className="fill-navy-deep/80 stroke-white/20"
        strokeWidth="1.5"
      />
      {/* Halfway line & center circle */}
      <line
        x1="56"
        y1="6"
        x2="56"
        y2="70"
        className="stroke-white/15"
        strokeWidth="1.25"
      />
      <circle
        cx="56"
        cy="38"
        r="13"
        className="stroke-pitch/35"
        strokeWidth="1.5"
      />
      {/* Penalty boxes */}
      <rect
        x="4"
        y="22"
        width="14"
        height="32"
        className="stroke-white/15"
        strokeWidth="1.25"
      />
      <rect
        x="94"
        y="22"
        width="14"
        height="32"
        className="stroke-white/15"
        strokeWidth="1.25"
      />
      {/* Broadcast Live Rank Signal Crest */}
      <polygon
        points="56,19 72,28.5 72,47.5 56,57 40,47.5 40,28.5"
        className="fill-navy stroke-pitch"
        strokeWidth="2"
      />
      <path
        d="M 48 41 L 56 32 L 64 41"
        className="stroke-pitch"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="56" cy="46" r="2.2" className="fill-sky-bright" />
    </svg>
  );
}

/**
 * Official-FPL-grade post-deadline maintenance pedestal shown during the
 * ~20–45 minute window while FPL processes transfers and locks the new GW's
 * squads. Never leaks old GW squads; auto-transitions to the new GW the second
 * official picks open.
 */
export function LiveUpdatingCard({
  gameweekId,
  locale: propLocale,
  checking,
  onCheckNow,
}: {
  gameweekId: number;
  locale: Locale;
  checking: boolean;
  onCheckNow: () => void;
}) {
  const locale = useActiveLocale(propLocale);
  const copy = getDictionary(locale).live;

  return (
    <Container className="py-7 sm:py-12">
      <div className="mx-auto max-w-xl overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-lg">
        {/* Royal Broadcast Navy Stadium Stage */}
        <div className="bg-hero-arena relative px-6 py-7 text-center text-white sm:px-8 sm:py-9">
          <div className="flex flex-col items-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-pitch/35 bg-pitch/15 px-3 py-1 text-xs font-extrabold text-pitch tabular-nums">
              <span className="size-2 rounded-full bg-pitch animate-live-pulse" />
              {format(copy.gwUpdatingBadge, { gw: gameweekId })}
            </span>

            <div className="mt-5">
              <BroadcastUpdatePitchGraphic />
            </div>

            <h2 className="mt-4 font-heading text-xl font-black tracking-tight text-white sm:text-2xl">
              {copy.gwUpdatingTitle}
            </h2>

            <p className="mt-2.5 max-w-md text-xs leading-relaxed text-white/80 sm:text-sm">
              {format(copy.gwUpdatingSubtitle, { gw: gameweekId })}
            </p>
          </div>
        </div>

        {/* Clean 3-Step Matchday Progress Strip & Auto-Check Footer */}
        <div className="px-5 py-6 sm:px-8 sm:py-7">
          <ol className="grid grid-cols-3 gap-2 sm:gap-3">
            {/* Step 1: Completed */}
            <li className="flex flex-col items-center rounded-2xl border border-pitch/30 bg-pitch/8 px-2 py-3 text-center">
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-pitch-strong text-white">
                <Check aria-hidden="true" className="size-4" strokeWidth={2.75} />
              </span>
              <span className="mt-2 text-xs font-extrabold text-navy">
                {copy.gwUpdatingStepDeadline}
              </span>
            </li>

            {/* Step 2: Active Processing */}
            <li className="flex flex-col items-center rounded-2xl border border-sky-bright/45 bg-sky-soft/70 px-2 py-3 text-center">
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-navy text-pitch">
                <span className="size-2.5 rounded-full bg-pitch animate-live-pulse" />
              </span>
              <span className="mt-2 text-xs font-extrabold text-navy">
                {copy.gwUpdatingStepProcessing}
              </span>
            </li>

            {/* Step 3: Upcoming */}
            <li className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 px-2 py-3 text-center">
              <span className="inline-flex size-7 items-center justify-center rounded-full border-2 border-slate-300 bg-white">
                <span className="size-2 rounded-full bg-slate-300" />
              </span>
              <span className="mt-2 text-xs font-bold text-slate-500">
                {copy.gwUpdatingStepLive}
              </span>
            </li>
          </ol>

          <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
            <p className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
              <span className="size-2 rounded-full bg-pitch-strong animate-live-pulse" />
              {copy.gwUpdatingAutoCheck}
            </p>

            <button
              type="button"
              disabled={checking}
              onClick={onCheckNow}
              className="btn-tactile-pitch inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-extrabold disabled:opacity-60 sm:w-auto"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("size-3.5", checking && "animate-spin")}
              />
              <span>
                {checking ? copy.gwUpdatingCheckingNow : copy.gwUpdatingCheckNow}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Container>
  );
}
