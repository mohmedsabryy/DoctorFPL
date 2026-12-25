"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, ExternalLink } from "lucide-react";
import { Container } from "@/components/container";
import { FacebookSocialIcon } from "@/components/social-icons";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

const FACEBOOK_PAGE_URL = "https://www.facebook.com/share/14y9pcTTbNN/";

type CountdownState = {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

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
 * - Top Branded Deadline Strip (full readable unit words + Get Notified CTA)
 * - Subtle geometric football pitch backdrop (zero AI blobs)
 * - Sleek Facebook 214K+ social proof pill, crisp Headline, and light Subtitle
 * - Extra bottom room so the White FPL Team ID Card floats smoothly across
 *   the dark/light transition directly below.
 */
export function HomeToolHero({
  locale,
  deadlineGw,
  telegramBotUrl,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  telegramBotUrl: string | null;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;

  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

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

  const notifyHref = telegramBotUrl ?? localePath(locale, "/profile");
  const isExternalNotify = Boolean(telegramBotUrl);

  return (
    <section
      aria-label={v5.toolsAriaLabel}
      className="home-v5-hero relative overflow-hidden text-white"
    >
      {/* Subtle Geometric Football Pitch Lines Backdrop */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 360"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full opacity-10"
      >
        <line
          x1="600"
          y1="0"
          x2="600"
          y2="360"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <circle
          cx="600"
          cy="185"
          r="86"
          stroke="currentColor"
          strokeWidth="1"
          className="text-pitch"
        />
        <circle
          cx="600"
          cy="185"
          r="3.5"
          fill="currentColor"
          className="text-pitch"
        />
        <rect
          x="24"
          y="64"
          width="145"
          height="232"
          rx="2"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <rect
          x="1031"
          y="64"
          width="145"
          height="232"
          rx="2"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
      </svg>

      {/* ================================================================= */}
      {/* TOP BRANDED DEADLINE STRIP (Full Unit Words + Get Notified CTA)   */}
      {/* ================================================================= */}
      {deadlineGw ? (
        <div className="home-v6-deadline-strip relative z-10">
          <Container className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-3 sm:justify-start">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="relative flex size-2.5 shrink-0"
                >
                  <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-pitch motion-reduce:hidden" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-pitch" />
                </span>
                <span className="text-xs font-bold text-white sm:text-sm">
                  {countdown?.expired
                    ? format(v5.deadlineClosed, { gw: deadlineGw.id })
                    : format(v5.deadlinePrefix, { gw: deadlineGw.id })}
                </span>
              </div>

              {isExternalNotify ? (
                <a
                  href={notifyHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="home-v6-notify-btn inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-micro font-bold whitespace-nowrap sm:hidden focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  <BellRing aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{v5.deadlineNotifyCta}</span>
                </a>
              ) : (
                <Link
                  href={notifyHref}
                  className="home-v6-notify-btn inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-micro font-bold whitespace-nowrap sm:hidden focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  <BellRing aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{v5.deadlineNotifyCta}</span>
                </Link>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              {!countdown?.expired ? (
                <div className="grid w-full grid-cols-4 gap-1.5 sm:flex sm:w-auto sm:items-center sm:gap-2">
                  {countdownUnits.map((unit) => (
                    <div
                      key={unit.key}
                      className="home-v6-countdown-box flex flex-col items-center justify-center rounded-xl px-2 py-1.5 sm:min-w-14 sm:px-2.5"
                    >
                      <span
                        dir="ltr"
                        className="text-sm leading-none font-extrabold tabular-nums text-white sm:text-base"
                      >
                        {unit.val}
                      </span>
                      <span className="mt-1 text-chart-axis leading-none font-semibold text-slate-400">
                        {unit.label}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {isExternalNotify ? (
                <a
                  href={notifyHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="home-v6-notify-btn hidden h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold whitespace-nowrap sm:inline-flex focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  <BellRing aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{v5.deadlineNotifyCta}</span>
                </a>
              ) : (
                <Link
                  href={notifyHref}
                  className="home-v6-notify-btn hidden h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold whitespace-nowrap sm:inline-flex focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  <BellRing aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{v5.deadlineNotifyCta}</span>
                </Link>
              )}
            </div>
          </Container>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* CALM HERO COPY + FACEBOOK 214K+ SOCIAL PROOF (Zero Clutter)       */}
      {/* ================================================================= */}
      <Container className="relative z-10 pt-6 pb-14 sm:pt-8 sm:pb-16 lg:pt-9 lg:pb-18">
        <div className="max-w-2xl">
          {/* Sleek Facebook Community Badge */}
          <a
            href={FACEBOOK_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="home-v7-fb-pill inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-xs focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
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

          {/* Primary Headline */}
          <h1 className="home-display-title mt-4 text-xl text-white sm:text-2xl lg:text-3xl">
            {v5.heroTitle}
          </h1>

          {/* Calm Subtitle */}
          <p className="mt-2.5 max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            {v5.heroSubtitle}
          </p>
        </div>
      </Container>
    </section>
  );
}
