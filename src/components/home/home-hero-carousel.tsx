"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Flame,
  Newspaper,
  Sparkles,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeAccentTone,
  HomeCarouselSlide,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

function resolveSlideBadge(
  slide: HomeCarouselSlide,
  locale: Locale,
  copy: ReturnType<typeof getDictionary>["home"]["v2"]
): string {
  if (slide.source === "custom") {
    const custom = locale === "ar" ? slide.badgeAr : slide.badgeEn;
    return custom || copy.carouselCustomBadge;
  }
  switch (slide.kind) {
    case "LEAK":
      return copy.carouselKindLeak;
    case "PRESS_CONFERENCE":
      return copy.carouselKindPress;
    case "TIP":
      return copy.carouselKindTip;
    case "QUICK_POST":
      return copy.carouselKindQuick;
    default:
      return copy.carouselKindArticle;
  }
}

function accentBadgeClasses(accent: HomeAccentTone): string {
  switch (accent) {
    case "danger":
      return "border-danger/45 bg-danger/90 text-white";
    case "gold":
      return "border-gold/45 bg-gold text-navy-deep";
    case "sky":
      return "border-sky/45 bg-sky text-navy-deep";
    default:
      return "border-pitch/45 bg-pitch text-navy-deep";
  }
}

function accentBarClasses(accent: HomeAccentTone): string {
  switch (accent) {
    case "danger":
      return "bg-danger";
    case "gold":
      return "bg-gold";
    case "sky":
      return "bg-sky";
    default:
      return "bg-pitch";
  }
}

export function HomeHeroCarousel({
  locale,
  slides,
  autoPlaySeconds,
}: {
  locale: Locale;
  slides: HomeCarouselSlide[];
  autoPlaySeconds: number;
}) {
  const dict = getDictionary(locale);
  const copy = dict.home.v2;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  const total = slides.length;
  const safeIndex = total > 0 ? activeIndex % total : 0;

  const goNext = useCallback(() => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  useEffect(() => {
    if (total <= 1 || autoPlaySeconds <= 0 || isPaused) return;
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % total);
    }, autoPlaySeconds * 1000);
    return () => window.clearInterval(id);
  }, [total, autoPlaySeconds, isPaused]);

  // Empty editorial fallback — crisp DoctorFPL Hero Promo Card
  if (total === 0) {
    return (
      <div className="home-carousel-shell flex min-h-80 flex-col justify-between rounded-3xl p-6 text-white sm:min-h-96 sm:p-8">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/15 px-3 py-1 text-xs font-extrabold tracking-wider text-pitch uppercase">
            <Sparkles aria-hidden="true" className="size-3.5" />
            {dict.home.badge}
          </span>
          <h1 className="mt-4 font-heading text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">
            {dict.home.heroTitle}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">
            {dict.home.tagline}
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href={localePath(locale, "/planner")}
            className="btn-tactile-pitch inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold"
          >
            <span>{copy.plannerPrimaryCta}</span>
            <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
          <Link
            href={localePath(locale, "/news")}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/18"
          >
            <Newspaper aria-hidden="true" className="size-4" />
            <span>{copy.carouselAllNews}</span>
          </Link>
        </div>
      </div>
    );
  }

  const active = slides[safeIndex];
  const title =
    locale === "ar"
      ? active.titleAr || active.titleEn
      : active.titleEn || active.titleAr;
  const subtitle =
    locale === "ar"
      ? active.subtitleAr || active.subtitleEn
      : active.subtitleEn || active.subtitleAr;
  const ctaLabel =
    (locale === "ar" ? active.ctaLabelAr : active.ctaLabelEn) ||
    copy.carouselReadMore;
  const badgeText = resolveSlideBadge(active, locale, copy);
  const isLeakSlide = active.kind === "LEAK";
  const showImage = Boolean(active.imageUrl) && !failedImages[active.id];
  const isExternal = /^https:\/\//i.test(active.href);
  const resolvedHref = isExternal
    ? active.href
    : localePath(locale, active.href);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || total <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 42) return;
    const isRtl = locale === "ar";
    if ((delta < 0 && !isRtl) || (delta > 0 && isRtl)) {
      goNext();
    } else {
      goPrev();
    }
  };

  return (
    <div
      className="home-carousel-shell group relative flex min-h-88 flex-col justify-between rounded-3xl text-white sm:min-h-104"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      role="region"
      aria-roledescription="carousel"
      aria-label={copy.carouselAriaLabel}
    >
      {/* Visual Backdrop Layer */}
      <div
        key={active.id}
        className="home-slide-enter pointer-events-none absolute inset-0"
      >
        {showImage && active.imageUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- Editorial/R2 cover image with onError fallback. */}
            <img
              src={active.imageUrl}
              alt=""
              className="size-full object-cover object-center transition-transform duration-700 group-hover:scale-[1.03]"
              onError={() =>
                setFailedImages((prev) => ({ ...prev, [active.id]: true }))
              }
            />
            <div className="home-carousel-scrim absolute inset-0" />
          </>
        ) : (
          <div className="relative size-full overflow-hidden">
            {/* Subtle Engineered Football Pitch Vector Geometry */}
            <svg
              aria-hidden="true"
              viewBox="0 0 640 360"
              className="absolute inset-0 size-full opacity-15"
              fill="none"
            >
              <rect
                x="24"
                y="24"
                width="592"
                height="312"
                rx="18"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <line
                x1="320"
                y1="24"
                x2="320"
                y2="336"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle
                cx="320"
                cy="180"
                r="58"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <rect
                x="24"
                y="108"
                width="76"
                height="144"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <rect
                x="540"
                y="108"
                width="76"
                height="144"
                stroke="currentColor"
                strokeWidth="1.5"
              />
            </svg>

            {/* Featured Player Cutout or Club Crest Visual Anchor */}
            {active.featuredPlayer ? (
              <div className="absolute end-4 bottom-10 opacity-90 sm:end-8">
                <PlayerImage
                  code={active.featuredPlayer.code}
                  alt=""
                  size={500}
                  className="size-36 object-contain drop-shadow-2xl sm:size-48"
                />
              </div>
            ) : active.team ? (
              <div className="absolute end-6 top-12 opacity-20 sm:end-10">
                <TeamBadge
                  code={active.team.code}
                  shortName={active.team.shortName}
                  className="size-36 sm:size-44"
                />
              </div>
            ) : null}

            <div className="home-carousel-scrim absolute inset-0" />
          </div>
        )}
      </div>

      {/* Top Row: Slide Counter + All News Link + Prev/Next Tactile Arrows */}
      <div className="relative z-10 flex items-center justify-between gap-2 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold shadow-xs",
              accentBadgeClasses(active.accent)
            )}
          >
            {isLeakSlide ? (
              <Flame aria-hidden="true" className="size-3.5" />
            ) : (
              <Sparkles aria-hidden="true" className="size-3.5" />
            )}
            <span>{badgeText}</span>
          </span>

          {active.gameweekId ? (
            <span className="rounded-full border border-white/20 bg-navy-deep/75 px-2.5 py-1 text-xs font-extrabold text-white/90 backdrop-blur-xs">
              {format(copy.gwBadgeShort, { gw: active.gameweekId })}
            </span>
          ) : null}

          {active.team ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-navy-deep/75 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-xs">
              <TeamBadge
                code={active.team.code}
                shortName={active.team.shortName}
                className="size-4"
              />
              <span>
                {locale === "ar"
                  ? (active.team.nameAr ?? active.team.shortName)
                  : active.team.shortName}
              </span>
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href={localePath(locale, "/news")}
            className="hidden items-center gap-1 rounded-full border border-white/20 bg-navy-deep/65 px-3 py-1.5 text-xs font-bold text-white/90 backdrop-blur-xs transition-colors hover:bg-navy-deep/90 sm:inline-flex"
          >
            <Newspaper aria-hidden="true" className="size-3.5 text-pitch" />
            <span>{copy.carouselAllNews}</span>
          </Link>

          {total > 1 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={goPrev}
                aria-label={copy.carouselPrevAria}
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-navy-deep/70 text-white backdrop-blur-xs transition-all hover:border-pitch/50 hover:bg-navy-deep active:scale-95"
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label={copy.carouselNextAria}
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-navy-deep/70 text-white backdrop-blur-xs transition-all hover:border-pitch/50 hover:bg-navy-deep active:scale-95"
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Bottom Content Overlay */}
      <div className="relative z-10 mt-auto flex flex-col gap-4 p-5 pt-16 sm:p-7 sm:pt-24">
        <div className="max-w-2xl">
          <h1 className="font-heading text-xl font-extrabold leading-snug tracking-tight text-white drop-shadow-xs sm:text-3xl">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-white/80 sm:text-sm">
              {subtitle}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {isExternal ? (
              <a
                href={resolvedHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile-pitch inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold"
              >
                <span>{ctaLabel}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </a>
            ) : (
              <Link
                href={resolvedHref}
                className="btn-tactile-pitch inline-flex min-h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold"
              >
                <span>{ctaLabel}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                />
              </Link>
            )}

            {active.reactionsTotal > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold tabular-nums text-white/90">
                <Flame aria-hidden="true" className="size-3.5 text-gold" />
                <span>{active.reactionsTotal}</span>
              </span>
            ) : null}
          </div>

          {/* Slide Progress Indicators */}
          {total > 1 ? (
            <div className="flex items-center gap-1.5">
              {slides.map((slide, idx) => {
                const isActive = idx === safeIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={format(copy.carouselSlideAria, {
                      index: idx + 1,
                    })}
                    aria-current={isActive ? "true" : undefined}
                    className={cn(
                      "relative h-2 cursor-pointer overflow-hidden rounded-full transition-all duration-300",
                      isActive
                        ? "w-10 bg-white/25"
                        : "w-2.5 bg-white/30 hover:bg-white/55"
                    )}
                  >
                    {isActive ? (
                      autoPlaySeconds > 0 && !isPaused ? (
                        <span
                          key={`${slide.id}-${safeIndex}`}
                          style={{
                            animationDuration: `${autoPlaySeconds}s`,
                          }}
                          className={cn(
                            "home-carousel-progress absolute inset-0 rounded-full",
                            accentBarClasses(active.accent)
                          )}
                        />
                      ) : (
                        <span
                          className={cn(
                            "absolute inset-0 rounded-full",
                            accentBarClasses(active.accent)
                          )}
                        />
                      )
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
