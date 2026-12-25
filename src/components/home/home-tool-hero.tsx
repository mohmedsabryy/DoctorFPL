"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BellRing,
  ClipboardList,
  TrendingUp,
  Users,
} from "lucide-react";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import type {
  HomeExclusiveStarItem,
  HomeHeroNumbers,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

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

export function HomeToolHero({
  locale,
  deadlineGw,
  upcomingGwId,
  exclusiveTotal,
  exclusiveStars,
  heroNumbers,
  telegramBotUrl,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  upcomingGwId: number | null;
  exclusiveTotal: number;
  exclusiveStars: HomeExclusiveStarItem[];
  heroNumbers: HomeHeroNumbers;
  telegramBotUrl: string | null;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const displayGw = deadlineGw?.id ?? heroNumbers.gwId ?? upcomingGwId ?? 1;
  const starCount = Math.max(exclusiveTotal, 140);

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

  const topCs = heroNumbers.topCleanSheet;
  const topScorer = heroNumbers.topGoalScorer;
  const topMover = heroNumbers.topPriceMover;
  const nextMatch = heroNumbers.nextFixture;

  const topCsClubLabel = topCs
    ? clubDisplayName(
        {
          name: topCs.nameEn,
          shortName: topCs.shortName,
          nameAr: topCs.nameAr,
          shortNameAr: topCs.shortNameAr,
        },
        locale,
        dict
      )
    : null;

  const topScorerName = topScorer
    ? locale === "ar"
      ? topScorer.webNameAr || topScorer.webName
      : topScorer.webName
    : null;

  const topMoverName = topMover
    ? locale === "ar"
      ? topMover.webNameAr || topMover.webName
      : topMover.webName
    : null;

  const nextHomeLabel = nextMatch
    ? clubCompactName(
        {
          name: nextMatch.homeNameEn,
          shortName: nextMatch.homeShort,
          nameAr: nextMatch.homeNameAr,
          shortNameAr: nextMatch.homeShortAr,
        },
        locale,
        dict
      )
    : null;

  const nextAwayLabel = nextMatch
    ? clubCompactName(
        {
          name: nextMatch.awayNameEn,
          shortName: nextMatch.awayShort,
          nameAr: nextMatch.awayNameAr,
          shortNameAr: nextMatch.awayShortAr,
        },
        locale,
        dict
      )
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

  const quickTools = [
    { href: "/price-changes", label: v5.quickMorePrices },
    { href: "/studio", label: v5.quickMoreStudio },
    { href: "/ask", label: v5.quickMoreAsk },
  ];

  return (
    <section
      aria-label={v5.toolsAriaLabel}
      className="home-v5-hero relative overflow-hidden text-white"
    >
      {/* Subtle Geometric Football Pitch Lines Backdrop (Zero AI Blobs) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 420"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full opacity-10"
      >
        <line
          x1="600"
          y1="0"
          x2="600"
          y2="420"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <circle
          cx="600"
          cy="210"
          r="92"
          stroke="currentColor"
          strokeWidth="1"
          className="text-pitch"
        />
        <circle
          cx="600"
          cy="210"
          r="4"
          fill="currentColor"
          className="text-pitch"
        />
        <rect
          x="24"
          y="78"
          width="150"
          height="264"
          rx="2"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white"
        />
        <rect
          x="1026"
          y="78"
          width="150"
          height="264"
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
            {/* Start: Live Indicator + GW Deadline Title */}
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

              {/* Mobile-Inline Get Notified CTA */}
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

            {/* Center/End: 4 Branded Countdown Boxes + Desktop Get Notified */}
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
      {/* HERO BODY: Crisp Headline + 4 Live Interactive Feature Widgets    */}
      {/* ================================================================= */}
      <Container className="relative z-10 py-6 sm:py-7 lg:py-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <h1 className="home-display-title text-xl text-white sm:text-2xl lg:text-3xl">
              {v5.heroTitle}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-300 sm:text-sm">
              {v5.heroSubtitle}
            </p>
          </div>

          {/* Quiet Secondary Tool Links */}
          <div className="flex flex-wrap items-center gap-1.5">
            {quickTools.map((tool) => (
              <Link
                key={tool.href}
                href={localePath(locale, tool.href)}
                className="home-v5-chip inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
              >
                {tool.label}
              </Link>
            ))}
          </div>
        </div>

        {/* 4 Eye-Catching Live Mini-Widgets Grid */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* WIDGET 1: Live Rank */}
          <Link
            href={localePath(locale, "/live")}
            className="home-v6-widget group flex flex-col justify-between rounded-2xl p-3.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp
                    aria-hidden="true"
                    className="size-4 shrink-0 text-pitch"
                  />
                  <h2 className="text-sm font-bold text-white">
                    {v5.widgetLiveTitle}
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-pitch/15 px-2 py-0.5 text-chart-axis font-bold text-pitch">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-pitch"
                  />
                  {v5.widgetLiveBadge}
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {v5.widgetLiveDesc}
              </p>
            </div>

            {/* Live Next-Match Broadcast Strip */}
            <div className="home-v6-widget-inner mt-3.5 rounded-xl px-3 py-2.5">
              <div className="flex items-center justify-between gap-2 text-chart-axis font-medium text-slate-400">
                <span>{format(v5.widgetLiveMetricLabel, { gw: displayGw })}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-pitch rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </div>
              {nextMatch && nextHomeLabel && nextAwayLabel ? (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <TeamBadge
                      code={nextMatch.homeCode}
                      shortName={nextMatch.homeShort}
                      className="size-4 shrink-0"
                    />
                    <span className="truncate text-xs font-bold text-white">
                      {nextHomeLabel}
                    </span>
                    <span className="text-micro text-slate-500">
                      {"×" /* i18n-exempt: match separator */}
                    </span>
                    <span className="truncate text-xs font-bold text-white">
                      {nextAwayLabel}
                    </span>
                    <TeamBadge
                      code={nextMatch.awayCode}
                      shortName={nextMatch.awayShort}
                      className="size-4 shrink-0"
                    />
                  </div>
                  {nextMatch.kickoffTime ? (
                    <LocalTime
                      iso={nextMatch.kickoffTime}
                      locale={locale}
                      variant="time"
                      className="shrink-0 text-micro font-bold tabular-nums text-pitch"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </Link>

          {/* WIDGET 2: Team Planner */}
          <Link
            href={localePath(locale, "/planner")}
            className="home-v6-widget group flex flex-col justify-between rounded-2xl p-3.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardList
                    aria-hidden="true"
                    className="size-4 shrink-0 text-pitch"
                  />
                  <h2 className="text-sm font-bold text-white">
                    {v5.widgetPlannerTitle}
                  </h2>
                </div>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-chart-axis font-semibold text-slate-200">
                  {v5.widgetPlannerBadge}
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {v5.widgetPlannerDesc}
              </p>
            </div>

            {/* Mini Pitch Captain Threat Preview */}
            <div className="home-v6-pitch-mini mt-3.5 rounded-xl px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-chart-axis font-medium text-slate-300">
                <span>
                  {format(v5.widgetPlannerCaptainLabel, { gw: displayGw })}
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-pitch rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </div>

              {topScorer && topScorerName ? (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="relative shrink-0">
                      <PlayerImage
                        code={topScorer.code}
                        alt=""
                        size={40}
                        className="size-8 rounded-full bg-navy-deep ring-1 ring-pitch/50"
                      />
                      <span className="absolute -end-1 -bottom-0.5 inline-flex size-4 items-center justify-center rounded-full bg-pitch text-chart-axis font-black text-navy-deep">
                        {"C" /* i18n-exempt: universal FPL captain marker */}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-white">
                        {topScorerName}
                      </p>
                      <p className="text-chart-axis text-slate-300">
                        {topScorer.teamShort}
                      </p>
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-md bg-pitch/20 px-2 py-0.5 text-xs font-extrabold tabular-nums text-pitch"
                  >
                    {topScorer.goalPct}%
                  </span>
                </div>
              ) : null}
            </div>
          </Link>

          {/* WIDGET 3: Expected Data & Price Changes */}
          <Link
            href={localePath(locale, "/expected-data")}
            className="home-v6-widget group flex flex-col justify-between rounded-2xl p-3.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3
                    aria-hidden="true"
                    className="size-4 shrink-0 text-sky-bright"
                  />
                  <h2 className="text-sm font-bold text-white">
                    {v5.widgetExpectedTitle}
                  </h2>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-pitch rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {v5.widgetExpectedDesc}
              </p>
            </div>

            {/* Live Clean Sheet + Price Mover Readout */}
            <div className="home-v6-widget-inner mt-3.5 divide-y divide-white/8 rounded-xl px-3">
              {topCs && topCsClubLabel ? (
                <div className="flex items-center justify-between gap-2 py-2">
                  <span className="text-chart-axis text-slate-400">
                    {v5.gwNumCleanSheet}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <TeamBadge
                      code={topCs.teamCode}
                      shortName={topCs.shortName}
                      className="size-4 shrink-0"
                    />
                    <span className="truncate text-xs font-bold text-white">
                      {topCsClubLabel}
                    </span>
                    <span
                      dir="ltr"
                      className="shrink-0 text-xs font-extrabold tabular-nums text-pitch"
                    >
                      {topCs.cleanSheetPct}%
                    </span>
                  </span>
                </div>
              ) : null}

              {topMover && topMoverName ? (
                <div className="flex items-center justify-between gap-2 py-2">
                  <span className="text-chart-axis text-slate-400">
                    {topMover.direction === "rise"
                      ? v5.gwNumPriceRise
                      : v5.gwNumPriceFall}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-white">
                      {topMoverName}
                    </span>
                    <span
                      dir="ltr"
                      className={cn(
                        "shrink-0 text-xs font-extrabold tabular-nums",
                        topMover.direction === "rise"
                          ? "text-pitch"
                          : "text-danger"
                      )}
                    >
                      {topMover.direction === "rise"
                        ? "+£0.1 ▲" /* i18n-exempt: universal FPL price tick */
                        : "-£0.1 ▼" /* i18n-exempt: universal FPL price tick */}
                    </span>
                  </span>
                </div>
              ) : null}
            </div>
          </Link>

          {/* WIDGET 4: Exclusive Teams */}
          <Link
            href={localePath(locale, "/exclusive-teams")}
            className="home-v6-widget group flex flex-col justify-between rounded-2xl p-3.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users
                    aria-hidden="true"
                    className="size-4 shrink-0 text-gold"
                  />
                  <h2 className="text-sm font-bold text-white">
                    {v5.widgetExclusiveTitle}
                  </h2>
                </div>
                <span
                  dir="ltr"
                  className="rounded-full bg-gold/15 px-2 py-0.5 text-chart-axis font-extrabold tabular-nums text-gold"
                >
                  {format(v5.widgetExclusiveBadge, { count: starCount })}
                </span>
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {v5.widgetExclusiveDesc}
              </p>
            </div>

            {/* Overlapping Real Exclusive Star Avatars */}
            <div className="home-v6-widget-inner mt-3.5 flex items-center justify-between gap-2 rounded-xl px-3 py-2">
              <div className="flex items-center">
                {exclusiveStars.slice(0, 4).map((star, idx) => (
                  <ExclusiveStarAvatar
                    key={star.slug}
                    photoUrl={star.photoUrl}
                    avatarKey={star.avatarKey}
                    alt={locale === "ar" ? star.nameAr : star.nameEn}
                    shape="circle"
                    className={cn(
                      "size-8 ring-2 ring-home-hero-surface",
                      idx > 0 && "-ms-2"
                    )}
                  />
                ))}
              </div>
              <ArrowRight
                aria-hidden="true"
                className="size-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-pitch rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </div>
          </Link>
        </div>
      </Container>
    </section>
  );
}
