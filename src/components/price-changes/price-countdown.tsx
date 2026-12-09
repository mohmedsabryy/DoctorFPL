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
 * Compact, single-line Broadcast Countdown (`03 : 22 : 33`) matching Official FPL's
 * instant readability with zero SSR hydration drift and clean RTL/LTR BiDi isolation.
 */
export function PriceChangeCountdown({
  nextDeadlineIso,
  fetchedAtIso,
  locale,
  variant = "card",
}: {
  nextDeadlineIso: string;
  fetchedAtIso: string;
  locale: Locale;
  variant?: "hero" | "card";
}) {
  const copy = getDictionary(locale).priceChanges;

  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState<number>(
    () => Date.parse(nextDeadlineIso) - 3_600_000
  );

  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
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
    : "00:00";

  const updatedTimeText = mounted
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(fetchedAtIso))
    : "--:--";

  if (variant === "hero") {
    return (
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-bold text-white/85">
        <span className="inline-flex items-center gap-1.5">
          <Clock aria-hidden="true" className="size-3.5 text-pitch" />
          <span>{copy.nextWindowLabel}</span>
        </span>
        <span
          dir="ltr"
          className="inline-flex items-center rounded-lg border border-white/15 bg-navy-deep/75 px-2.5 py-1 font-heading text-base font-extrabold tracking-wide text-pitch tabular-nums"
        >
          {remaining.hours} : {remaining.minutes} : {remaining.seconds}
        </span>
        <span className="text-chip-gw font-semibold text-sky-bright">
          ({format(copy.dailyAtLabel, { time: localTimeText })})
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-xs font-bold text-navy sm:text-sm">
          {copy.nextWindowLabel}
        </span>
        <span
          dir="ltr"
          className="font-heading text-base font-extrabold tracking-wide text-navy tabular-nums sm:text-lg"
        >
          {remaining.hours} : {remaining.minutes} : {remaining.seconds}
        </span>
        <span className="text-chip-gw font-semibold text-slate-500">
          ({format(copy.dailyAtLabel, { time: localTimeText })})
        </span>
      </div>
      <p className="text-chip-gw font-medium text-slate-500">
        {format(copy.lastUpdatedLabel, { time: updatedTimeText })}
      </p>
    </div>
  );
}
