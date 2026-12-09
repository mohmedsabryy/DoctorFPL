"use client";

import { useEffect, useState, type ReactNode } from "react";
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
 * Balanced Broadcast Countdown & Action Header:
 * - Mobile: Row 1 full-width Royal Navy Neon Mint countdown capsule with local
 *   deadline pill at end; Row 2 last-updated timestamp at start + action button at end.
 * - Desktop (`md+`): Single balanced horizontal control strip with zero void.
 */
export function PriceChangeCountdown({
  nextDeadlineIso,
  fetchedAtIso,
  locale,
  action,
}: {
  nextDeadlineIso: string;
  fetchedAtIso: string;
  locale: Locale;
  action?: ReactNode;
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

  return (
    <div className="flex w-full flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
        <div className="pc-neon-countdown flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 sm:px-3 md:w-auto md:justify-start md:gap-2.5">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Clock aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
            <span className="truncate text-chip-gw font-bold text-white/85">
              {copy.nextWindowLabel}
            </span>
            <span
              dir="ltr"
              className="pc-neon-digit font-heading text-lg font-extrabold leading-none tracking-wider tabular-nums sm:text-xl"
            >
              {remaining.hours}:{remaining.minutes}:{remaining.seconds}
            </span>
          </div>

          <span className="shrink-0 rounded-lg bg-white/10 px-2 py-0.5 text-chip-gw font-bold whitespace-nowrap text-white/80">
            {format(copy.dailyAtLabel, { time: localTimeText })}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 md:justify-start">
          <p className="text-chip-gw font-medium text-slate-500">
            {format(copy.lastUpdatedLabel, { time: updatedTimeText })}
          </p>
          {action ? <div className="shrink-0 md:hidden">{action}</div> : null}
        </div>
      </div>

      {action ? <div className="hidden shrink-0 md:block">{action}</div> : null}
    </div>
  );
}
