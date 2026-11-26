"use client";

import { useEffect, useState } from "react";
import { Clock, Radio } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

type Remaining = {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

function computeRemaining(iso: string, now: number): Remaining {
  const diff = Date.parse(iso) - now;
  if (!Number.isFinite(diff) || diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { expired: false, days, hours, minutes, seconds };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function DeadlineCountdown({
  deadlineIso,
  gameweek,
  locale,
  variant = "card",
}: {
  deadlineIso: string;
  gameweek: number;
  locale: Locale;
  variant?: "card" | "compact";
}) {
  const copy = getDictionary(locale).home;
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const state: Remaining | null =
    now === null ? null : computeRemaining(deadlineIso, now);
  const lockParts = copy.lockTimeLabel.split("{time}");

  const units = [
    { label: copy.days, value: state ? pad2(state.days) : "--" },
    { label: copy.hours, value: state ? pad2(state.hours) : "--" },
    { label: copy.minutes, value: state ? pad2(state.minutes) : "--" },
    { label: copy.seconds, value: state ? pad2(state.seconds) : "--" },
  ];

  if (variant === "compact") {
    return (
      <div className="rounded-2xl border border-white/15 bg-navy-deep/80 p-3.5 text-white shadow-lg sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {state?.expired ? (
            <span className="inline-flex items-center gap-1.5 font-heading text-xs font-extrabold tracking-wider text-pitch uppercase">
              <Radio aria-hidden="true" className="size-3.5" />
              {format(copy.countdownClosed, { gw: gameweek })}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-heading text-xs font-extrabold tracking-wider text-pitch uppercase">
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-pitch motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-pitch" />
              </span>
              {format(copy.countdownBadge, { gw: gameweek })}
            </span>
          )}

          <span className="inline-flex items-center gap-1 text-xs text-white/75">
            <Clock aria-hidden="true" className="size-3 shrink-0 text-pitch" />
            <LocalTime
              iso={deadlineIso}
              locale={locale}
              variant="datetime"
              className="font-semibold text-white"
            />
          </span>
        </div>

        <div
          dir="ltr"
          className="mt-3 grid grid-cols-4 gap-2 text-center"
        >
          {units.map((unit) => (
            <div
              key={unit.label}
              className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-navy-light/65 px-1.5 py-2"
            >
              <span className="font-heading text-2xl font-extrabold leading-none tabular-nums text-white">
                {unit.value}
              </span>
              <span className="mt-1 font-sans text-xs font-medium text-sky-bright/90">
                {unit.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-white/15 bg-navy-deep/80 p-5 text-white shadow-xl backdrop-blur-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {state?.expired ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-pitch/40 bg-pitch/15 px-3 py-1 font-heading text-xs font-extrabold tracking-wider text-pitch uppercase">
            <Radio aria-hidden="true" className="size-3.5" />
            {format(copy.countdownClosed, { gw: gameweek })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-full border border-pitch/40 bg-pitch/15 px-3 py-1 font-heading text-xs font-extrabold tracking-wider text-pitch uppercase">
            <span aria-hidden="true" className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-pitch motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-pitch" />
            </span>
            {format(copy.countdownBadge, { gw: gameweek })}
          </span>
        )}
      </div>

      <div
        dir="ltr"
        className="mt-4 grid grid-cols-4 gap-2.5 text-center sm:gap-3"
      >
        {units.map((unit) => (
          <div
            key={unit.label}
            className="flex flex-col items-center justify-center rounded-2xl border border-white/12 bg-navy-light/65 px-2 py-3 shadow-inner"
          >
            <span className="font-heading text-3xl font-extrabold tracking-tight tabular-nums text-white sm:text-4xl">
              {unit.value}
            </span>
            <span className="mt-1 font-sans text-xs font-medium text-sky-bright/90">
              {unit.label}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-4 flex items-center justify-center gap-1.5 border-t border-white/10 pt-3.5 text-center text-xs text-white/75">
        <Clock aria-hidden="true" className="size-3.5 shrink-0 text-pitch" />
        <span>
          {lockParts[0]}
          <LocalTime
            iso={deadlineIso}
            locale={locale}
            variant="datetime"
            className="font-semibold text-white"
          />
          {lockParts[1] ?? ""}
        </span>
      </p>
    </div>
  );
}
