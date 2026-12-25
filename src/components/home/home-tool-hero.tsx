"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { Container } from "@/components/container";
import { FacebookSocialIcon } from "@/components/social-icons";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { HomeHeroStarCutout } from "@/lib/homepage-config";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { cn } from "@/lib/utils";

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
 * High-resolution 500px official Premier League player cutout with graceful
 * CDN fallback (`500 -> 110 -> 40`) for the 3-star broadcast banner stage.
 */
function HeroStarCutoutImg({
  code,
  priority = false,
  className,
}: {
  code: number;
  priority?: boolean;
  className: string;
}) {
  const chain = playerImageChain(500);
  const [state, setState] = useState({ code, step: 0 });
  if (state.code !== code) {
    setState({ code, step: 0 });
  }
  const activeSize = chain[state.step];
  const src = activeSize ? getPlayerImage(code, activeSize) : null;
  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Official 500px Premier League studio cutout with CDN size fallback
    <img
      src={src}
      alt=""
      width={360}
      height={360}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      onError={() => setState({ code, step: state.step + 1 })}
      className={cn("pointer-events-none select-none", className)}
    />
  );
}

/**
 * Premier League / beIN Sports style 3-Star Broadcast Banner:
 * Renders 3 fresh random distinct-club 2026/27 PL stars in a pyramidal depth
 * composition over DoctorFPL's stadium broadcast graphics and bright emerald
 * #1 ribbon.
 */
function HeroStarBroadcastBanner({
  stars,
  ribbonLabel,
  ariaLabel,
}: {
  stars: HomeHeroStarCutout[];
  ribbonLabel: string;
  ariaLabel: string;
}) {
  const centerStar = stars[0] ?? null;
  const startFlankStar = stars[1] ?? null;
  const endFlankStar = stars[2] ?? null;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="home-v9-star-banner relative h-38 w-full overflow-hidden rounded-2xl sm:h-44 lg:h-52"
    >
      {/* Sharp Geometric Stadium Broadcast Beams & Arcs (Zero Blurry Blobs) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 560 220"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full opacity-25"
      >
        <path
          d="M-30 210 L135 -10 L175 -10 L10 210 Z"
          fill="currentColor"
          className="text-pitch"
        />
        <path
          d="M590 210 L425 -10 L385 -10 L550 210 Z"
          fill="currentColor"
          className="text-sky-bright"
        />
        <circle
          cx="280"
          cy="185"
          r="118"
          stroke="currentColor"
          strokeWidth="1.25"
          className="text-white"
        />
        <circle
          cx="280"
          cy="185"
          r="76"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="4 4"
          className="text-pitch"
        />
      </svg>

      {/* Corner Brand Lion Emblem (Broadcast Watermark) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-2.5 z-20 inline-flex items-center gap-1.5 opacity-85"
      >
        <DoctorFplLogoMark tone="light" className="size-5.5 sm:size-6" />
      </div>

      {/* 3-Star Pyramidal Cutout Composition (Real 2026/27 PL 500px Cutouts) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {startFlankStar ? (
          <HeroStarCutoutImg
            code={startFlankStar.code}
            className="home-v9-star-flank absolute bottom-5 start-2 z-10 h-[84%] w-auto max-w-[44%] object-contain object-bottom sm:start-6 lg:start-1"
          />
        ) : null}

        {endFlankStar ? (
          <HeroStarCutoutImg
            code={endFlankStar.code}
            className="home-v9-star-flank absolute bottom-5 end-2 z-10 h-[84%] w-auto max-w-[44%] object-contain object-bottom sm:end-6 lg:end-1"
          />
        ) : null}

        {centerStar ? (
          <HeroStarCutoutImg
            code={centerStar.code}
            priority
            className="home-v9-star-cutout absolute inset-x-0 bottom-4 z-20 mx-auto h-[94%] w-auto max-w-[48%] object-contain object-bottom"
          />
        ) : null}
      </div>

      {/* Bottom Stadium Scrim Melting Cutouts Smoothly Into the Ribbon */}
      <div
        aria-hidden="true"
        className="home-v9-star-scrim pointer-events-none absolute inset-x-0 bottom-0 z-20 h-22"
      />

      {/* Signature Bright Emerald #1 Broadcast Ribbon */}
      <div className="home-v9-rank1-ribbon absolute inset-x-2.5 bottom-2.5 z-30 flex items-center justify-center gap-2 rounded-xl px-2.5 py-1.5 sm:px-3.5 sm:py-2">
        <span
          aria-hidden="true"
          className="home-v9-medal-badge inline-flex size-5.5 shrink-0 items-center justify-center rounded-full text-chart-axis font-black sm:size-6"
        >
          <svg viewBox="0 0 20 20" fill="none" className="size-3.5">
            <path
              d="M6.5 2.5h7l-1.3 4.2h-4.4L6.5 2.5Z"
              fill="currentColor"
              opacity="0.72"
            />
            <circle
              cx="10"
              cy="12.2"
              r="5.3"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="M10.1 9.6v5.2m0-5.2-1.4 1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <span className="text-center text-micro leading-tight font-extrabold tracking-tight sm:text-xs">
          {ribbonLabel}
        </span>
      </div>
    </div>
  );
}

/**
 * Clean 70% Deep-Navy Split Hero:
 * - Slimmer top Deadline strip paired inline with the Facebook 214K+ badge
 * - 3-Star Premier League Broadcast Banner (top on mobile under deadline,
 *   side centerpiece beside the headline on desktop)
 * - Zero-CLS Enlarged Partial Typewriter headline with soft emerald highlight
 * - Bottom padding cleanly accommodates the overlapping White FPL ID Card
 */
export function HomeToolHero({
  locale,
  deadlineGw,
  exclusiveTotal,
  heroStars,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  exclusiveTotal: number;
  heroStars: HomeHeroStarCutout[];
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

        if (base.charCount < charsLen) {
          return { ...base, charCount: base.charCount + 1 };
        }
        return { ...base, phase: "holding" };
      });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [
    activeState.phraseIdx,
    activeState.charCount,
    activeState.phase,
    locale,
    phrases,
  ]);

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
      {/* HERO STAGE: 3-Star Broadcast Banner + Highlighted Typewriter Copy */}
      {/* Mobile: 3-Star Banner directly under Deadline -> Typewriter Copy  */}
      {/* Desktop: 7-Col Typewriter Copy + 5-Col 3-Star Broadcast Stage     */}
      {/* ================================================================= */}
      <Container className="relative z-10 pt-4 pb-12 sm:pt-6 sm:pb-14 lg:pt-7 lg:pb-15">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12 lg:gap-8">
          {/* 3-Star Premier League Broadcast Banner (First on Mobile, End on Desktop) */}
          {heroStars.length > 0 ? (
            <div className="order-first min-w-0 lg:order-last lg:col-span-5">
              <HeroStarBroadcastBanner
                stars={heroStars}
                ribbonLabel={v5.heroRankOneRibbon}
                ariaLabel={v5.heroStarBannerAria}
              />
            </div>
          ) : null}

          {/* Highlighted Partial Typewriter Copy Column */}
          <div className="min-w-0 lg:col-span-7">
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
        </div>
      </Container>
    </section>
  );
}
