"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Container } from "@/components/container";
import { FacebookSocialIcon } from "@/components/social-icons";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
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
 * Compact Vibrant Premier League Zigzag 3-Star Broadcast Banner:
 * - Uses Doctor Studio's signature Premier League cyan-to-violet sawtooth
 *   zigzag pattern (`pl_blue_violet`) so it stands out vibrantly from the dark
 *   navy Hero.
 * - Distinct heavy poster typography (`Cairo 900` AR / `Barlow Condensed 800` EN)
 *   on the Start side (Right in AR, Left in EN) + 3 live 2026/27 superstars on
 *   the End side with smooth bottom depth shadow.
 */
function HeroStarBroadcastBanner({
  stars,
  kickerLabel,
  titleLabel,
  ariaLabel,
}: {
  stars: HomeHeroStarCutout[];
  kickerLabel: string;
  titleLabel: string;
  ariaLabel: string;
}) {
  const centerStar = stars[0] ?? null;
  const startFlankStar = stars[1] ?? null;
  const endFlankStar = stars[2] ?? null;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="home-v9-star-banner relative flex h-28 w-full items-center overflow-hidden rounded-2xl sm:h-32 lg:h-40"
    >
      {/* Official Premier League Zigzag Cyan-to-Violet Backdrop */}
      <StudioBackgroundSvg
        backgroundId="pl_blue_violet"
        className="pointer-events-none absolute inset-0 size-full"
      />

      {/* Directional Readability Gradient on Text Side (Keeps Zigzag Vibrant) */}
      <div
        aria-hidden="true"
        className="home-v9-banner-readability pointer-events-none absolute inset-0 z-10"
      />

      {/* Start Side: Distinct Heavy Poster Typography Directly Over Canvas */}
      <div className="relative z-30 flex w-[56%] flex-col justify-center ps-3.5 pe-1 text-start sm:w-[55%] sm:ps-5">
        <span className="home-v9-banner-kicker text-xs leading-snug text-pitch sm:text-sm lg:text-base">
          {kickerLabel}
        </span>
        <span className="home-v9-banner-display mt-0.5 text-base text-white sm:text-xl lg:text-2xl">
          {titleLabel}
        </span>
      </div>

      {/* End Side: Tight 3-Star Pyramidal 2026/27 PL Superstars */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 end-0 z-10 w-[50%] sm:w-[48%]"
      >
        {startFlankStar ? (
          <HeroStarCutoutImg
            code={startFlankStar.code}
            className="home-v9-star-flank absolute bottom-0 start-0 z-10 h-[86%] w-auto max-w-[54%] object-contain object-bottom"
          />
        ) : null}

        {endFlankStar ? (
          <HeroStarCutoutImg
            code={endFlankStar.code}
            className="home-v9-star-flank absolute bottom-0 end-0 z-10 h-[86%] w-auto max-w-[54%] object-contain object-bottom"
          />
        ) : null}

        {centerStar ? (
          <HeroStarCutoutImg
            code={centerStar.code}
            priority
            className="home-v9-star-cutout absolute inset-x-0 bottom-0 z-20 mx-auto h-[96%] w-auto max-w-[58%] object-contain object-bottom"
          />
        ) : null}
      </div>

      {/* Smooth Bottom Shadow Blending Players & Banner Bottom Edge */}
      <div
        aria-hidden="true"
        className="home-v9-star-scrim pointer-events-none absolute inset-x-0 bottom-0 z-20 h-11 sm:h-13"
      />
    </div>
  );
}

/**
 * Desktop-Only Frameless 3-Star Broadcast Stage (`>= 1024px`):
 * Replaces the boxed mobile promo card with an unframed, full-height 3-star
 * stadium showcase dissolving smoothly into the hero floor — eliminating the
 * competing second headline and letting the 3 live 2026/27 PL superstars breathe.
 */
function HeroDesktopStarStage({
  stars,
  ariaLabel,
}: {
  stars: HomeHeroStarCutout[];
  ariaLabel: string;
}) {
  const centerStar = stars[0] ?? null;
  const startFlankStar = stars[1] ?? null;
  const endFlankStar = stars[2] ?? null;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="relative -mb-6 flex h-56 w-full items-end justify-center overflow-hidden select-none"
    >
      {/* Soft-Masked Premier League Cyan-Violet Broadcast Light Sweep */}
      <div
        aria-hidden="true"
        className="home-desktop-stage-glow pointer-events-none absolute inset-0 z-0 opacity-85"
      >
        <StudioBackgroundSvg
          backgroundId="pl_blue_violet"
          className="size-full"
        />
      </div>

      {/* Geometric Broadcast Stadium Halo Arcs */}
      <svg
        aria-hidden="true"
        viewBox="0 0 460 224"
        fill="none"
        className="pointer-events-none absolute inset-0 z-10 size-full"
      >
        <circle
          cx="230"
          cy="148"
          r="116"
          stroke="currentColor"
          strokeWidth="1"
          className="text-white/14"
        />
        <circle
          cx="230"
          cy="148"
          r="84"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="4 6"
          className="text-pitch/35"
        />
        <line
          x1="36"
          y1="214"
          x2="424"
          y2="214"
          stroke="currentColor"
          strokeWidth="1"
          className="text-pitch/25"
        />
      </svg>

      {/* Uncramped Pyramidal 3-Star 2026/27 PL Superstars */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative z-20 flex h-full w-full items-end justify-center"
      >
        {startFlankStar ? (
          <HeroStarCutoutImg
            code={startFlankStar.code}
            className="home-desktop-star-flank absolute bottom-0 start-4 z-10 h-[85%] w-auto max-w-[44%] object-contain object-bottom"
          />
        ) : null}

        {endFlankStar ? (
          <HeroStarCutoutImg
            code={endFlankStar.code}
            className="home-desktop-star-flank absolute bottom-0 end-4 z-10 h-[85%] w-auto max-w-[44%] object-contain object-bottom"
          />
        ) : null}

        {centerStar ? (
          <HeroStarCutoutImg
            code={centerStar.code}
            priority
            className="home-desktop-star-center absolute inset-x-0 bottom-0 z-20 mx-auto h-[97%] w-auto max-w-[52%] object-contain object-bottom"
          />
        ) : null}
      </div>

      {/* Seamless Bottom Floor Fade into Stadium Navy Hero */}
      <div
        aria-hidden="true"
        className="home-desktop-stage-floor pointer-events-none absolute inset-x-0 bottom-0 z-30 h-14"
      />
    </div>
  );
}

/**
 * Clean 70% Deep-Navy Split Hero:
 * - Desktop Deadline Bar keeps GW title + countdown tiles right beside each
 *   other on the start side, with the Facebook 214K+ pill cleanly on the end.
 * - Vibrant FPL Zigzag 3-Star Broadcast Banner (top on mobile under deadline,
 *   5-col centerpiece on desktop).
 * - Balanced Partial Typewriter headline (compact on mobile, crisp on desktop).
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
      {/* DEADLINE STRIP: Title + Countdown Grouped Together | Facebook End */}
      {/* ================================================================= */}
      <div className="home-v6-deadline-strip relative z-10">
        <Container className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between sm:py-2.5">
          {/* Start Group: GW Deadline Title + Countdown Boxes Right Beside It */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3.5">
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
                  <span className="text-xs font-bold whitespace-nowrap text-white sm:text-sm">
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
          </div>

          {/* End Group: Desktop Full Facebook 214K+ Pill */}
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
        </Container>
      </div>

      {/* ================================================================= */}
      {/* HERO STAGE: Mobile 3-Star Card | Desktop Frameless Stadium Stage  */}
      {/* ================================================================= */}
      <Container className="relative z-10 pt-3.5 pb-12 sm:pt-5 sm:pb-14 lg:pt-5 lg:pb-14">
        <div className="grid grid-cols-1 items-center gap-3.5 lg:grid-cols-12 lg:gap-6">
          {/* Mobile-Only Compact 3-Star Broadcast Banner (100% Untouched Below lg) */}
          {heroStars.length > 0 ? (
            <div className="order-first min-w-0 lg:hidden">
              <HeroStarBroadcastBanner
                stars={heroStars}
                kickerLabel={v5.heroRankOneKicker}
                titleLabel={v5.heroRankOneTitle}
                ariaLabel={v5.heroStarBannerAria}
              />
            </div>
          ) : null}

          {/* Main Hero Headline & Authority Kicker (7 cols on Desktop) */}
          <div className="min-w-0 lg:col-span-7">
            {/* Desktop-Only Unified Authority Kicker (Single Focal Message, Zero Competing Headline) */}
            <div className="home-desktop-kicker-pill hidden w-fit max-w-full items-center gap-2 rounded-full px-3.5 py-1.5 text-xs lg:inline-flex">
              <span className="shrink-0 font-extrabold text-pitch">
                {v5.heroRankOneKicker}
              </span>
              <span aria-hidden="true" className="h-3 w-px shrink-0 bg-white/20" />
              <span className="truncate font-semibold text-white/95">
                {v5.heroRankOneTitle}
              </span>
            </div>

            <h1 className="home-display-title text-lg text-white sm:text-2xl lg:mt-3.5 lg:text-3xl">
              <span className="block">{v5.heroLeadLine}</span>
              <span
                aria-live="polite"
                className="mt-1.5 block min-h-13 text-pitch sm:min-h-11 lg:mt-2 lg:min-h-12"
              >
                <span className="home-v8-type-highlight">
                  {displayedPhrase}
                  <span aria-hidden="true" className="home-v8-caret" />
                </span>
              </span>
            </h1>

            <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm lg:mt-3 lg:text-base">
              {v5.heroSubtitle}
            </p>
          </div>

          {/* Desktop-Only Frameless 3-Star Stadium Stage (5 cols) */}
          {heroStars.length > 0 ? (
            <div className="hidden min-w-0 lg:col-span-5 lg:block">
              <HeroDesktopStarStage
                stars={heroStars}
                ariaLabel={v5.heroStarBannerAria}
              />
            </div>
          ) : null}
        </div>
      </Container>
    </section>
  );
}
