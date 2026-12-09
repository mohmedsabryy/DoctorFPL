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
 * DoctorFPL Electric Pitch Neon Mint Broadcast Countdown (`02 : 33 : 27`)
 * set inside a crisp Royal Navy stadium capsule with zero SSR hydration mismatch.
 */
export function PriceChangeCountdown({
  nextDeadlineIso,
  fetchedAtIso,
  locale,
}: {
  nextDeadlineIso: string;
  fetchedAtIso: string;
  locale: Locale;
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
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <div className="pc-neon-countdown inline-flex items-center gap-2 rounded-xl px-3 py-1.5">
          <Clock aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
          <span className="text-chip-gw font-bold text-white/85">
            {copy.nextWindowLabel}
          </span>
          <span
            dir="ltr"
            className="pc-neon-digit font-heading text-lg font-extrabold leading-none tracking-wider tabular-nums sm:text-xl"
          >
            {remaining.hours}:{remaining.minutes}:{remaining.seconds}
          </span>
        </div>

        <span className="text-chip-gw font-bold text-slate-500">
          ({format(copy.dailyAtLabel, { time: localTimeText })})
        </span>
      </div>

      <p className="text-chip-gw font-medium text-slate-500">
        {format(copy.lastUpdatedLabel, { time: updatedTimeText })}
      </p>
    </div>
  );
}
