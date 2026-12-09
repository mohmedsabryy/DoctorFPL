"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

type RemainingParts = {
  hours: string;
  minutes: string;
  seconds: string;
};

function computeRemaining(targetMs: number, nowMs: number): RemainingParts {
  let diff = targetMs - nowMs;
  // If we crossed the deadline while the tab was open, roll forward 24h cleanly
  while (diff <= 0) {
    diff += 24 * 60 * 60 * 1000;
  }
  const totalSecs = Math.floor(diff / 1000);
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  return {
    hours: String(h).padStart(2, "0"),
    minutes: String(m).padStart(2, "0"),
    seconds: String(s).padStart(2, "0"),
  };
}

/**
 * Live Broadcast Countdown to official FPL nightly price change (`00:00:00Z` UTC),
 * displaying the exact local time on the viewer's device without SSR mismatch.
 */
export function PriceChangeCountdown({
  nextDeadlineIso,
  locale,
}: {
  nextDeadlineIso: string;
  locale: Locale;
}) {
  const copy = getDictionary(locale).priceChanges;
  const homeCopy = getDictionary(locale).home;

  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.parse(nextDeadlineIso) - 3_600_000);

  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const targetMs = Number.isFinite(Date.parse(nextDeadlineIso))
    ? Date.parse(nextDeadlineIso)
    : Date.now() + 3_600_000;

  const remaining = mounted
    ? computeRemaining(targetMs, nowMs)
    : { hours: "--", minutes: "--", seconds: "--" };

  const localTimeText = mounted
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(targetMs))
    : "00:00 UTC";

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <div className="flex items-center gap-1.5 text-chip-gw font-bold text-white/75">
        <Clock aria-hidden="true" className="size-3.5 text-pitch" />
        <span>{copy.nextWindowLabel}</span>
        <span aria-hidden="true" className="text-white/35">
          ·
        </span>
        <span className="text-sky-bright">
          {format(copy.dailyAtLabel, { time: localTimeText })}
        </span>
      </div>

      <div
        dir="ltr"
        className="flex items-center gap-1.5 tabular-nums"
      >
        <div className="pc-countdown-tile flex flex-col items-center rounded-xl px-2 py-1.5 text-center">
          <span className="font-heading text-xl font-extrabold leading-none text-white sm:text-2xl">
            {remaining.hours}
          </span>
          <span className="mt-0.5 text-chip-gw font-semibold text-white/60">
            {homeCopy.hours}
          </span>
        </div>

        <span className="font-heading text-lg font-extrabold text-pitch">
          :
        </span>

        <div className="pc-countdown-tile flex flex-col items-center rounded-xl px-2 py-1.5 text-center">
          <span className="font-heading text-xl font-extrabold leading-none text-white sm:text-2xl">
            {remaining.minutes}
          </span>
          <span className="mt-0.5 text-chip-gw font-semibold text-white/60">
            {homeCopy.minutes}
          </span>
        </div>

        <span className="font-heading text-lg font-extrabold text-pitch">
          :
        </span>

        <div className="pc-countdown-tile flex flex-col items-center rounded-xl px-2 py-1.5 text-center">
          <span className="font-heading text-xl font-extrabold leading-none text-pitch sm:text-2xl">
            {remaining.seconds}
          </span>
          <span className="mt-0.5 text-chip-gw font-semibold text-white/60">
            {homeCopy.seconds}
          </span>
        </div>
      </div>
    </div>
  );
}
