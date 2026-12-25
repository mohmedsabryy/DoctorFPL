"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Container } from "@/components/container";
import { FacebookSocialIcon } from "@/components/social-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

const FACEBOOK_PAGE_URL = "https://www.facebook.com/share/14y9pcTTbNN/";

const TYPE_MS = 46;
const DELETE_MS = 22;
const HOLD_MS = 2400;
const PAUSE_BEFORE_TYPE_MS = 280;

type CountdownState = {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

type TypePhase = "holding" | "deleting" | "typing";

function computeRemaining(iso: string, nowMs: number): CountdownState {
  const diff = Date.parse(iso) - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  return {
    expired: false,
    days: Math.floor(totalSec / 86400),
    hours: Math.floor((totalSec % 86400) / 3600),
    minutes: Math.floor((totalSec % 3600) / 60),
    seconds: totalSec % 60,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Clean 70% Deep-Navy Split Hero:
 * - Slimmer top Deadline strip paired inline with the Facebook 214K+ badge
 * - Subtle geometric football pitch lines backdrop
 * - Zero-CLS Partial Typewriter headline: fixed brand lead line + smooth
 *   typing/deleting feature line cycling DoctorFPL's real flagship tools
 * - Bottom padding cleanly accommodates the overlapping White FPL ID Card
 */
export function HomeToolHero({
  locale,
  deadlineGw,
  exclusiveTotal,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  exclusiveTotal: number;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const starCount = Math.max(exclusiveTotal, 140);

  const phrases = useMemo<string[]>(
    () => [
      v5.heroTypePhrase1,
      v5.heroTypePhrase2,
      format(v5.heroTypePhrase3, { count: starCount }),
      v5.heroTypePhrase4,
      v5.heroTypePhrase5,
    ],
    [
      v5.heroTypePhrase1,
      v5.heroTypePhrase2,
      v5.heroTypePhrase3,
      v5.heroTypePhrase4,
      v5.heroTypePhrase5,
      starCount,
    ]
  );

  const [nowMs, setNowMs] = useState<number | null>(null);
  const [typeState, setTypeState] = useState<{
    localeKey: Locale;
    phraseIdx: number;
    charCount: number;
    phase: TypePhase;
  }>({
    localeKey: locale,
    phraseIdx: 0,
    charCount: Array.from(phrases[0] ?? "").length,
    phase: "holding",
  });

  // Reset cleanly on instant client locale switch
  const activeState =
    typeState.localeKey === locale
      ? typeState
      : {
          localeKey: locale,
          phraseIdx: 0,
          charCount: Array.from(phrases[0] ?? "").length,
          phase: "holding" as TypePhase,
        };

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const currentChars = Array.from(phrases[activeState.phraseIdx] ?? "");
    const totalChars = currentChars.length;

    let delay = HOLD_MS;
    if (activeState.phase === "holding") {
      delay = HOLD_MS;
    } else if (activeState.phase === "deleting") {
      delay = activeState.charCount > 0 ? DELETE_MS : PAUSE_BEFORE_TYPE_MS;
    } else {
      delay = activeState.charCount < totalChars ? TYPE_MS : HOLD_MS;
    }

    const timer = window.setTimeout(() => {
      setTypeState((prev) => {
        const base =
          prev.localeKey === locale
            ? prev
            : {
                localeKey: locale,
                phraseIdx: 0,
                charCount: Array.from(phrases[0] ?? "").length,
                phase: "holding" as TypePhase,
              };

        const charsLen = Array.from(phrases[base.phraseIdx] ?? "").length;

        if (base.phase === "holding") {
          return { ...base, phase: "deleting" };
        }

        if (base.phase === "deleting") {
          if (base.charCount > 0) {
            return { ...base, charCount: base.charCount - 1 };
          }
          return {
            ...base,
            phraseIdx: (base.phraseIdx + 1) % phrases.length,
            charCount: 0,
            phase: "typing",
          };
        }

        // phase === "typing"
        if (base.charCount < charsLen) {
          return { ...base, charCount: base.charCount + 1 };
        }
        return { ...base, phase: "holding" };
      });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [activeState.phraseIdx, activeState.charCount, activeState.phase, locale, phrases]);

  const displayedPhrase = Array.from(phrases[activeState.phraseIdx] ?? "")
    .slice(0, activeState.charCount)
    .join("");

  const countdown =
    deadlineGw && nowMs !== null
      ? computeRemaining(deadlineGw.deadlineTime, nowMs)
      : null;

  const countdownUnits = [
    {
      key: "days",
      val: countdown ? pad2(countdown.days) : "--",
      label: v5.deadlineDays,
    },
    {
      key: "hours",
      val: countdown ? pad2(countdown.hours) : "--",
      label: v5.deadlineHours,
    },
    {
      key: "mins",
      val: countdown ? pad2(countdown.minutes) : "--",
      label: v5.deadlineMins,
    },
    {
      key: "secs",
      val: countdown ? pad2(countdown.seconds) : "--",
      label: v5.deadlineSecs,
    },
  ];

  return (
    <section
      aria-label={v5.toolsAriaLabel}
      className="home-v5-hero relative overflow-hidden text-white"
    >
      {/* Subtle Geometric Football Pitch Lines Backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 340"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full opacity-10"
      >
        <line
          x1="600"
          y1="0"
          x2="600"
          y2="340"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <circle
          cx="600"
          cy="170"
          r="82"
          stroke="currentColor"
          strokeWidth="1"
          className="text-pitch"
        />
        <circle
          cx="600"
          cy="170"
          r="3.5"
          fill="currentColor"
          className="text-pitch"
        />
        <rect
          x="24"
          y="58"
          width="140"
          height="224"
          rx="2"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <rect
          x="1036"
          y="58"
          width="140"
          height="224"
          rx="2"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
      </svg>

      {/* ================================================================= */}
      {/* SLIMMER DEADLINE STRIP + INLINE FACEBOOK 214K+ BADGE              */}
      {/* ================================================================= */}
      <div className="home-v6-deadline-strip relative z-10">
        <Container className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between sm:py-2.5">
          {/* Row 1: GW Deadline Title + Mobile Inline Facebook 214K+ Pill */}
          <div className="flex items-center justify-between gap-2 sm:justify-start">
            {deadlineGw ? (
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="relative flex size-2 shrink-0"
                >
                  <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-pitch motion-reduce:hidden" />
                  <span className="relative inline-flex size-2 rounded-full bg-pitch" />
                </span>
                <span className="text-xs font-bold text-white sm:text-sm">
                  {countdown?.expired
                    ? format(v5.deadlineClosed, { gw: deadlineGw.id })
                    : format(v5.deadlinePrefix, { gw: deadlineGw.id })}
                </span>
              </div>
            ) : (
              <span />
            )}

            {/* Compact Facebook 214K+ Pill on Mobile */}
            <a
              href={FACEBOOK_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="home-v7-fb-pill inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-micro sm:hidden focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <FacebookSocialIcon className="size-3 shrink-0 text-sky-bright" />
              <span className="font-semibold text-white">
                {v5.facebookFollowShort}
              </span>
              <span className="font-bold tabular-nums text-pitch">
                {v5.facebookFollowersShort}
              </span>
              <ExternalLink
                aria-hidden="true"
                className="size-2.5 shrink-0 text-slate-400 rtl:-scale-x-100"
              />
            </a>
          </div>

          {/* Slimmer 4 Countdown Boxes + Desktop Facebook 214K+ Pill */}
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            {deadlineGw && !countdown?.expired ? (
              <div className="grid w-full grid-cols-4 gap-1.5 sm:flex sm:w-auto sm:items-center sm:gap-1.5">
                {countdownUnits.map((unit) => (
                  <div
                    key={unit.key}
                    className="home-v6-countdown-box flex flex-col items-center justify-center rounded-lg px-1.5 py-1 sm:min-w-12 sm:px-2"
                  >
                    <span
                      dir="ltr"
                      className="text-xs leading-none font-extrabold tabular-nums text-white sm:text-sm"
                    >
                      {unit.val}
                    </span>
                    <span className="mt-0.5 text-chart-axis leading-none font-semibold text-slate-400">
                      {unit.label}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Desktop Full Facebook 214K+ Pill */}
            <a
              href={FACEBOOK_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="home-v7-fb-pill hidden h-8.5 shrink-0 items-center gap-2 rounded-full px-3 text-xs sm:inline-flex focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <FacebookSocialIcon className="size-3.5 shrink-0 text-sky-bright" />
              <span className="font-semibold text-white">
                {v5.facebookFollowLabel}
              </span>
              <span aria-hidden="true" className="h-3 w-px bg-white/15" />
              <span className="font-bold tabular-nums text-pitch">
                {v5.facebookFollowersCount}
              </span>
              <ExternalLink
                aria-hidden="true"
                className="size-3 shrink-0 text-slate-400 rtl:-scale-x-100"
              />
            </a>
          </div>
        </Container>
      </div>

      {/* ================================================================= */}
      {/* CALM PARTIAL TYPEWRITER HERO (Zero Layout Shift)                  */}
      {/* ================================================================= */}
      <Container className="relative z-10 pt-5 pb-12 sm:pt-6 sm:pb-14 lg:pt-7 lg:pb-15">
        <div className="max-w-3xl">
          <h1 className="home-display-title text-2xl text-white sm:text-3xl lg:text-4xl">
            <span className="block">{v5.heroLeadLine}</span>
            <span
              aria-live="polite"
              className="mt-2 block min-h-18 text-pitch sm:min-h-12 lg:min-h-14"
            >
              <span className="home-v8-type-highlight">
                {displayedPhrase}
                <span aria-hidden="true" className="home-v8-caret" />
              </span>
            </span>
          </h1>

          <p className="mt-2 max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            {v5.heroSubtitle}
          </p>
        </div>
      </Container>
    </section>
  );
}
