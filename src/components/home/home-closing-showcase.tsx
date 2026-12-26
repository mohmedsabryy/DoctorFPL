"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { ExclusiveTeamsArtwork } from "@/components/exclusive/exclusive-nav-cards";
import { useActiveLocale } from "@/components/locale-provider";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { ExclusiveCategoryKey } from "@/lib/exclusive-teams-types";
import type {
  HomeClosingShowcasePayload,
  HomeExclusiveStarItem,
  HomeHeroStarCutout,
} from "@/lib/homepage-config";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { cn } from "@/lib/utils";

type ExclusiveFilterKey = "FEATURED" | ExclusiveCategoryKey;

const ATHLETIC_EASE = [0.16, 1, 0.3, 1] as const;

const STUDIO_FORM_BARS = [
  { gw: "14", pts: 9, heightClass: "h-7", toneClass: "bg-sky-bright" },
  { gw: "15", pts: 15, heightClass: "h-12", toneClass: "bg-pitch" },
  { gw: "16", pts: 11, heightClass: "h-9", toneClass: "bg-pitch" },
  { gw: "17", pts: null, heightClass: "h-6", toneClass: "home-studio-q-bar" },
] as const;

function StudioPreviewCutout({
  code,
  className,
}: {
  code: number;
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
    // eslint-disable-next-line @next/next/no-img-element -- Official 500px PL studio cutout with CDN size fallback
    <img
      src={src}
      alt=""
      width={220}
      height={220}
      loading="lazy"
      decoding="async"
      onError={() => setState({ code, step: state.step + 1 })}
      className={cn("pointer-events-none select-none", className)}
    />
  );
}

/** Crisp miniature 11-player tactical pitch SVG for the 3rd Doctor Studio card. */
function StudioMiniSquadPitchSvg({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 112"
      fill="none"
      className={className}
    >
      {/* Outer pitch lines */}
      <rect
        x="6"
        y="4"
        width="108"
        height="104"
        rx="6"
        stroke="var(--color-white)"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
      <rect
        x="34"
        y="4"
        width="52"
        height="18"
        stroke="var(--color-white)"
        strokeOpacity="0.25"
        strokeWidth="1"
      />
      <line
        x1="6"
        y1="56"
        x2="114"
        y2="56"
        stroke="var(--color-white)"
        strokeOpacity="0.2"
        strokeWidth="1"
      />
      <circle
        cx="60"
        cy="56"
        r="12"
        stroke="var(--color-white)"
        strokeOpacity="0.22"
        strokeWidth="1"
      />
      {/* 1-3-4-3 Glowing Formation Nodes (GK -> DEF -> MID -> FWD) */}
      <circle cx="60" cy="15" r="4" fill="var(--color-sky-bright)" />
      {/* 3 DEF */}
      <circle cx="28" cy="36" r="3.8" fill="var(--color-pitch)" />
      <circle cx="60" cy="36" r="3.8" fill="var(--color-pitch)" />
      <circle cx="92" cy="36" r="3.8" fill="var(--color-pitch)" />
      {/* 4 MID */}
      <circle cx="20" cy="64" r="3.8" fill="var(--color-white)" />
      <circle cx="46" cy="64" r="3.8" fill="var(--color-white)" />
      <circle cx="74" cy="64" r="3.8" fill="var(--color-white)" />
      <circle cx="100" cy="64" r="3.8" fill="var(--color-white)" />
      {/* 3 FWD (center striker highlighted in gold as Captain) */}
      <circle cx="30" cy="92" r="3.9" fill="var(--color-pitch)" />
      <circle
        cx="60"
        cy="92"
        r="5"
        fill="var(--color-gold)"
        stroke="var(--color-white)"
        strokeWidth="1.2"
      />
      <circle cx="90" cy="92" r="3.9" fill="var(--color-pitch)" />
    </svg>
  );
}

function categoryLabelFor(
  category: ExclusiveCategoryKey,
  v5: ReturnType<typeof getDictionary>["home"]["v5"]
): string {
  switch (category) {
    case "ARAB_CREATORS":
      return v5.exclCatArab;
    case "ALL_TIME":
      return v5.exclCatAllTime;
    case "FOOTBALLERS":
      return v5.exclCatFootballers;
    case "FPL_CREATORS":
      return v5.exclCatCreators;
  }
}

function categoryHrefFor(filter: ExclusiveFilterKey): string {
  switch (filter) {
    case "ARAB_CREATORS":
      return "/exclusive-teams/arab-creators";
    case "ALL_TIME":
      return "/exclusive-teams/all-time";
    case "FOOTBALLERS":
      return "/exclusive-teams/footballers";
    case "FPL_CREATORS":
      return "/exclusive-teams/fpl-creators";
    default:
      return "/exclusive-teams";
  }
}

function ExclusiveStarTeaserCard({
  locale,
  star,
  gwId,
}: {
  locale: Locale;
  star: HomeExclusiveStarItem;
  gwId: number | null;
}) {
  const v5 = getDictionary(locale).home.v5;
  const displayName =
    locale === "ar" ? star.nameAr || star.nameEn : star.nameEn || star.nameAr;
  const catLabel = categoryLabelFor(star.category, v5);

  return (
    <Link
      href={localePath(
        locale,
        `/exclusive-teams/${star.categorySlug}/${star.slug}`
      )}
      className="home-excl-star-card-light group flex flex-col items-center rounded-2xl p-3.5 text-center sm:p-4 lg:items-stretch lg:justify-between lg:text-start focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
    >
      {/* Mobile: Centered Vertical Stack | Desktop: Crisp Horizontal Broadcast Identity */}
      <div className="flex w-full flex-col items-center lg:flex-row lg:items-center lg:gap-3.5">
        {/* Vivid Portrait Avatar with Emerald-Gold Halo Ring + Club Crest */}
        <div className="relative shrink-0">
          <div className="home-excl-avatar-ring rounded-full p-0.5 shadow-sm">
            <ExclusiveStarAvatar
              photoUrl={star.photoUrl}
              avatarKey={star.avatarKey}
              alt={displayName}
              shape="circle"
              className="size-15 ring-2 ring-white sm:size-17 lg:size-14"
            />
          </div>

          {star.clubCode ? (
            <span className="absolute -end-1 bottom-0 flex size-6 items-center justify-center rounded-full bg-white p-0.5 shadow-sm ring-1 ring-slate-200 lg:size-5.5">
              <TeamBadge
                code={star.clubCode}
                shortName=""
                className="size-4.5 lg:size-4"
              />
            </span>
          ) : null}
        </div>

        <div className="flex min-w-0 w-full flex-col items-center lg:flex-1 lg:items-start">
          {/* Category Pill */}
          <span className="mt-2.5 inline-flex max-w-full items-center truncate rounded-full bg-slate-200/75 px-2.5 py-0.5 text-chart-axis font-semibold text-slate-600 lg:mt-0">
            {catLabel}
          </span>

          {/* Star Name */}
          <h3 className="mt-1.5 line-clamp-1 w-full text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm lg:mt-1">
            {displayName}
          </h3>

          {/* Latest GW Points Highlight (Live-Updating During Active Matchday) */}
          <div className="mt-2 flex items-center justify-center lg:mt-1.5 lg:justify-start">
            {star.gwPoints !== null ? (
              <span className="home-price-badge-rise inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-micro font-extrabold tabular-nums">
                {star.isLivePoints ? (
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 animate-live-pulse rounded-full bg-pitch-strong motion-reduce:hidden"
                  />
                ) : null}
                <span>{format(v5.exclGwPtsPill, { pts: star.gwPoints })}</span>
              </span>
            ) : (
              <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600">
                {v5.exclLiveSquadTag}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Zero-Truncation Curiosity CTA */}
      <span className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-navy px-2.5 py-2 text-micro font-bold whitespace-nowrap text-white transition-colors group-hover:bg-pitch group-hover:text-navy-deep lg:mt-3.5">
        <span>
          {gwId !== null
            ? format(v5.exclCardCtaGw, { gw: gwId })
            : v5.exclCardCtaGeneric}
        </span>
        <ArrowRight
          aria-hidden="true"
          className="size-3 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
        />
      </span>
    </Link>
  );
}

function DoctorStudioClosingBanner({
  locale,
  studioStars,
}: {
  locale: Locale;
  studioStars: HomeHeroStarCutout[];
}) {
  const v5 = getDictionary(locale).home.v5;
  const primaryStar = studioStars[0] ?? null;

  return (
    <div className="home-studio-closing-banner relative mt-6 overflow-hidden rounded-2xl sm:mt-7">
      {/* Iconic Premier League Sawtooth Zigzag Backdrop (Bookends Top Hero) */}
      <StudioBackgroundSvg
        backgroundId="pl_blue_violet"
        className="pointer-events-none absolute inset-0 size-full"
      />
      <div
        aria-hidden="true"
        className="home-studio-banner-scrim pointer-events-none absolute inset-0"
      />

      <div className="relative z-10 grid grid-cols-1 items-center gap-6 p-5 sm:p-7 lg:grid-cols-12 lg:gap-8">
        {/* Start Copy & Action CTAs (7 cols) */}
        <div className="min-w-0 lg:col-span-7">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/14 px-3 py-1 text-micro font-bold text-pitch backdrop-blur-xs">
            <Sparkles aria-hidden="true" className="size-3.5" />
            <span>{v5.studioKicker}</span>
          </span>

          <h3 className="home-display-title mt-3 text-xl text-white sm:text-2xl lg:text-3xl">
            {v5.studioTitle}
          </h3>

          <p className="mt-2 max-w-xl text-xs leading-relaxed text-slate-200 sm:text-sm">
            {v5.studioSubtitle}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <Link
              href={localePath(locale, "/studio")}
              className="home-v5-cta group inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-5 text-xs font-bold whitespace-nowrap sm:text-sm focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <span>{v5.studioPrimaryCta}</span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>

            <Link
              href={localePath(locale, "/studio?tool=form")}
              className="home-studio-secondary-cta inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap text-white sm:text-sm focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <span>{v5.studioSecondaryCta}</span>
            </Link>
          </div>
        </div>

        {/* End Visual Showcase: 3 Scroll-Animated Fanned Doctor Studio Cards (5 cols) */}
        <div
          aria-hidden="true"
          dir="ltr"
          className="relative mx-auto flex h-48 w-full max-w-sm items-center justify-center sm:h-52 lg:col-span-5 lg:max-w-none"
        >
          {/* CARD 1 (Left Fan): Player Form Bar Chart Tool */}
          <motion.div
            initial={{ opacity: 0, x: 36, y: 14, rotate: -2 }}
            whileInView={{ opacity: 1, x: 0, y: 0, rotate: -10 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.55, delay: 0.08, ease: ATHLETIC_EASE }}
            className="home-studio-preview-back absolute start-1 top-5 z-10 flex h-38 w-36 flex-col justify-between overflow-hidden rounded-xl p-2.5 sm:start-2 sm:w-40"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="rounded bg-pitch/20 px-1.5 py-0.5 text-chip-gw font-extrabold tracking-wide text-pitch">
                {v5.studioMockFormTag}
              </span>
              <DoctorFplLogoMark tone="light" className="size-3.5 shrink-0" />
            </div>

            <div className="flex items-end justify-between gap-1 px-0.5 pt-1">
              {STUDIO_FORM_BARS.map((bar) => (
                <div
                  key={bar.gw}
                  className="flex flex-1 flex-col items-center gap-1"
                >
                  <span className="text-chip-gw leading-none font-extrabold tabular-nums text-white">
                    {bar.pts !== null ? bar.pts : v5.studioMockUnknown}
                  </span>
                  <div
                    className={cn(
                      "w-full rounded-t-md",
                      bar.heightClass,
                      bar.toneClass
                    )}
                  />
                  <span className="text-chip-gw leading-none font-semibold tabular-nums text-slate-300">
                    {format(v5.studioMockGwShort, { gw: bar.gw })}
                  </span>
                </div>
              ))}
            </div>
          </motion.div>

          {/* CARD 3 (Right Fan): Squad Pitch Graphic Tool */}
          <motion.div
            initial={{ opacity: 0, x: -36, y: 14, rotate: 2 }}
            whileInView={{ opacity: 1, x: 0, y: 0, rotate: 10 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.55, delay: 0.14, ease: ATHLETIC_EASE }}
            className="home-studio-preview-pitch absolute end-1 top-5 z-10 flex h-38 w-36 flex-col justify-between overflow-hidden rounded-xl p-2 sm:end-2 sm:w-40"
          >
            <div className="flex items-center justify-between gap-1 px-0.5">
              <DoctorFplLogoMark tone="light" className="size-3.5 shrink-0" />
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-chip-gw font-extrabold tracking-wide text-white">
                {v5.studioMockSquadTag}
              </span>
            </div>

            <StudioMiniSquadPitchSvg className="mx-auto h-27 w-auto" />
          </motion.div>

          {/* CARD 2 (Center Front Hero): HD Player Broadcast Card (Badge Cleared Above Head) */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.35 }}
            transition={{ duration: 0.5, ease: ATHLETIC_EASE }}
            className="home-studio-preview-front relative z-20 flex h-46 w-39 flex-col justify-between overflow-hidden rounded-xl sm:h-48 sm:w-42"
          >
            {/* Dedicated Top Header Strip so HD PNG Badge Never Collides with Cutout */}
            <div className="relative z-20 flex items-center justify-between px-2.5 pt-2">
              <DoctorFplLogoMark tone="light" className="size-3.5 shrink-0" />
              <span className="rounded-full bg-navy-deep/85 px-2 py-0.5 text-chip-gw leading-none font-black tracking-wide text-pitch ring-1 ring-white/15">
                {v5.studioMockHdTag}
              </span>
            </div>

            <div className="relative z-10 flex flex-1 items-end justify-center overflow-hidden">
              {primaryStar ? (
                <StudioPreviewCutout
                  code={primaryStar.code}
                  className="h-28 w-auto object-contain object-bottom drop-shadow-md sm:h-30"
                />
              ) : null}
            </div>

            <div className="relative z-20 border-t-2 border-pitch bg-navy-deep px-2.5 py-2 text-center">
              <p className="truncate text-xs leading-tight font-extrabold text-white">
                {primaryStar?.webName ?? v5.studioMockBrand}
              </p>
              <p className="mt-0.5 text-chip-gw font-bold tracking-wide text-pitch">
                {v5.studioMockExportReady}
              </p>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

/**
 * Chapter 4 — Crisp Pure White Exclusives & Doctor Studio Finale:
 * Alternates cleanly after Chapter 3's cool slate-100 band and creates sharp
 * visual contrast right above the Deep Stadium Navy Footer:
 * 1. Curated High-Contrast Exclusive Teams (+146) showcase with gold-plum header
 * 2. Vibrant PL Zigzag Doctor Studio banner with 3 scroll-animated fanned cards
 */
export function HomeClosingShowcaseSection({
  initialLocale,
  data,
}: {
  initialLocale: Locale;
  data: HomeClosingShowcasePayload;
}) {
  const locale = useActiveLocale(initialLocale);
  const v5 = getDictionary(locale).home.v5;
  const [activeFilter, setActiveFilter] =
    useState<ExclusiveFilterKey>("FEATURED");

  const filterTabs: Array<{
    key: ExclusiveFilterKey;
    label: string;
    count: number | null;
  }> = [
    { key: "FEATURED", label: v5.exclTabFeatured, count: null },
    {
      key: "ARAB_CREATORS",
      label: v5.exclCatArab,
      count: data.exclusiveCounts.ARAB_CREATORS,
    },
    {
      key: "ALL_TIME",
      label: v5.exclCatAllTime,
      count: data.exclusiveCounts.ALL_TIME,
    },
    {
      key: "FOOTBALLERS",
      label: v5.exclCatFootballers,
      count: data.exclusiveCounts.FOOTBALLERS,
    },
    {
      key: "FPL_CREATORS",
      label: v5.exclCatCreators,
      count: data.exclusiveCounts.FPL_CREATORS,
    },
  ];

  const activeStars: HomeExclusiveStarItem[] =
    activeFilter === "FEATURED"
      ? data.featuredStars
      : data.starsByCategory[activeFilter];

  const activeTotal =
    activeFilter === "FEATURED"
      ? data.exclusiveTotal
      : data.exclusiveCounts[activeFilter];
  const remainingCount = Math.max(0, activeTotal - activeStars.length);
  const activeHref = categoryHrefFor(activeFilter);
  const displayTotal = Math.max(data.exclusiveTotal, 140);

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-label={v5.closingSectionAria}
        className="border-t border-slate-200/80 bg-white py-8 sm:py-10"
      >
        <Container>
          {/* Crisp Chapter Divider Header */}
          <div className="mb-4 sm:mb-5">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-5 w-1 shrink-0 rounded-full bg-gold-strong"
              />
              <h2 className="home-display-title text-base text-slate-900 sm:text-xl">
                {v5.closingChapterTitle}
              </h2>
            </div>
            <p className="mt-1 ps-3.5 text-xs text-slate-500 sm:text-sm">
              {format(v5.closingChapterSub, { count: displayTotal })}
            </p>
          </div>

          {/* PART A: High-Contrast Light Exclusive Teams (+146) Card */}
          {data.featuredStars.length > 0 ? (
            <div className="home-v5-surface overflow-hidden rounded-2xl shadow-xs">
              {/* Championship Gold-Plum-Navy Header Bar */}
              <div className="home-card-hdr-exclusive flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-gold/45">
                    <ExclusiveTeamsArtwork className="size-7" />
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 className="home-display-title text-sm leading-tight text-white sm:text-base">
                      {v5.exclTitle}
                    </h3>
                    <span
                      dir="ltr"
                      className="shrink-0 rounded-full bg-gold/22 px-2 py-0.5 text-chart-axis font-extrabold tabular-nums text-gold"
                    >
                      {format(v5.exclTotalBadge, { count: displayTotal })}
                    </span>
                  </div>
                </div>

                <Link
                  href={localePath(locale, activeHref)}
                  className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-gold transition-colors hover:text-white"
                >
                  <span>{v5.exclViewAll}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
              </div>

              <div className="p-4 sm:p-5">
                {/* Crisp Light Category Filter Pills */}
                <div
                  role="tablist"
                  aria-label={v5.exclTitle}
                  className="home-no-scrollbar mb-4 flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {filterTabs.map((tab) => {
                    const active = activeFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveFilter(tab.key)}
                        className={cn(
                          "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900"
                        )}
                      >
                        <span>{tab.label}</span>
                        {tab.count !== null && tab.count > 0 ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                              active
                                ? "bg-white/18 text-white"
                                : "bg-white text-slate-700"
                            )}
                          >
                            {tab.count}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Curated 4-Star High-Contrast Grid (2x2 on Mobile, 4-Up on Desktop) */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                  {activeStars.slice(0, 4).map((star) => (
                    <ExclusiveStarTeaserCard
                      key={star.slug}
                      locale={locale}
                      star={star}
                      gwId={star.latestGwId ?? data.upcomingGwId}
                    />
                  ))}
                </div>

                {/* Remaining Squads Curiosity Portal Strip (Single Line on Mobile & Desktop) */}
                <Link
                  href={localePath(locale, activeHref)}
                  className="home-teaser-strip group mt-4 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
                >
                  <span className="min-w-0 truncate text-micro font-bold whitespace-nowrap text-slate-700 transition-colors group-hover:text-navy sm:text-xs">
                    {remainingCount > 0
                      ? format(v5.exclMoreSquadsStrip, {
                          count: remainingCount,
                        })
                      : v5.exclExploreAllStrip}
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-sky-strong transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
              </div>
            </div>
          ) : null}

          {/* PART B: Vibrant PL Zigzag Doctor Studio Banner (3 Scroll-Animated Cards) */}
          <DoctorStudioClosingBanner
            locale={locale}
            studioStars={data.studioStars}
          />
        </Container>
      </section>
    </MotionConfig>
  );
}

/** Zero-CLS Suspense Skeleton mirroring the Chapter 4 crisp white finale band. */
export function HomeClosingShowcaseSkeleton() {
  return (
    <section
      aria-hidden="true"
      className="border-t border-slate-200/80 bg-white py-8 sm:py-10"
    >
      <Container>
        <div className="mb-5">
          <div className="h-6 w-48 animate-pulse rounded-md bg-slate-200" />
          <div className="mt-1.5 h-4 w-72 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="home-v5-surface overflow-hidden rounded-2xl">
          <div className="h-14 animate-pulse bg-slate-200" />
          <div className="grid grid-cols-2 gap-3 p-4 sm:p-5 lg:grid-cols-4 lg:gap-4">
            {[0, 1, 2, 3].map((card) => (
              <div
                key={card}
                className="h-48 animate-pulse rounded-2xl bg-slate-100"
              />
            ))}
          </div>
        </div>
        <div className="mt-6 h-52 animate-pulse rounded-2xl bg-slate-200/75" />
      </Container>
    </section>
  );
}
