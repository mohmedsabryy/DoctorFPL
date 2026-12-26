"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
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
      className="home-excl-star-card group flex flex-col items-center rounded-2xl p-3.5 text-center sm:p-4 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
    >
      {/* Avatar with Emerald/Gold Ring + Optional Club Crest */}
      <div className="relative">
        <div className="home-excl-avatar-ring rounded-full p-0.5">
          <ExclusiveStarAvatar
            photoUrl={star.photoUrl}
            avatarKey={star.avatarKey}
            alt={displayName}
            shape="circle"
            className="size-15 sm:size-17"
          />
        </div>

        {star.clubCode ? (
          <span className="absolute -end-1 bottom-0 flex size-6 items-center justify-center rounded-full bg-navy-deep p-0.5 shadow-sm ring-1 ring-white/25">
            <TeamBadge code={star.clubCode} shortName="" className="size-4.5" />
          </span>
        ) : null}
      </div>

      {/* Category Pill */}
      <span className="mt-2.5 inline-flex max-w-full items-center truncate rounded-full bg-white/8 px-2 py-0.5 text-chart-axis font-semibold text-slate-300">
        {catLabel}
      </span>

      {/* Star Name */}
      <h3 className="mt-1.5 line-clamp-1 w-full text-xs font-bold text-white transition-colors group-hover:text-pitch sm:text-sm">
        {displayName}
      </h3>

      {/* Latest GW Points Highlight (Zero Manager-ID Exposure) */}
      <div className="mt-2 flex items-center justify-center gap-1.5">
        {star.gwPoints !== null ? (
          <span className="inline-flex items-center rounded-md bg-pitch/16 px-2 py-0.5 text-micro font-extrabold tabular-nums text-pitch">
            {format(v5.exclGwPtsPill, { pts: star.gwPoints })}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-md bg-white/8 px-2 py-0.5 text-micro font-bold text-slate-300">
            {v5.exclLiveSquadTag}
          </span>
        )}
      </div>

      {/* Curiosity Hook CTA */}
      <span className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-white/7 px-2 py-2 text-chart-axis font-bold text-white transition-colors group-hover:bg-pitch group-hover:text-navy-deep sm:text-micro">
        <span className="truncate">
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
  const secondaryStar = studioStars[1] ?? primaryStar;

  return (
    <div className="home-studio-closing-banner relative mt-6 overflow-hidden rounded-2xl sm:mt-7">
      {/* Iconic Premier League Sawtooth Zigzag Backdrop (Bookends the Top Hero) */}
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

        {/* End Visual Showcase: Layered Live Doctor Studio Graphic Cards (5 cols) */}
        <div
          aria-hidden="true"
          dir="ltr"
          className="relative mx-auto flex h-44 w-full max-w-sm items-center justify-center sm:h-48 lg:col-span-5 lg:max-w-none"
        >
          {/* Back Tilted Card: Player Form Bar Chart Preview */}
          <div className="home-studio-preview-back absolute start-2 top-3 flex h-38 w-44 -rotate-6 flex-col justify-between overflow-hidden rounded-xl p-2.5 sm:start-4 sm:w-48">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                <DoctorFplLogoMark tone="light" className="size-3.5" />
                <span className="text-chip-gw font-extrabold tracking-wide text-white/90">
                  {v5.studioMockBrand}
                </span>
              </div>
              {secondaryStar ? (
                <span className="rounded bg-white/15 px-1.5 py-0.5 text-chip-gw font-bold text-pitch">
                  {secondaryStar.teamShort}
                </span>
              ) : null}
            </div>

            {/* Miniature Proportional GW Points Bars */}
            <div className="flex items-end justify-between gap-1.5 px-1 pt-2">
              {STUDIO_FORM_BARS.map((bar) => (
                <div
                  key={bar.gw}
                  className="flex flex-1 flex-col items-center gap-1"
                >
                  <span className="text-chip-gw leading-none font-extrabold tabular-nums text-white">
                    {bar.pts !== null ? bar.pts : v5.studioMockUnknown}
                  </span>
                  <div
                    className={cn("w-full rounded-t-md", bar.heightClass, bar.toneClass)}
                  />
                  <span className="text-chip-gw leading-none font-semibold tabular-nums text-slate-300">
                    {format(v5.studioMockGwShort, { gw: bar.gw })}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Front Hero Card: HD Player Broadcast Card with Real 2026/27 PL Star */}
          <div className="home-studio-preview-front relative z-10 ms-22 flex h-42 w-40 rotate-4 flex-col justify-between overflow-hidden rounded-xl sm:ms-28 sm:h-45 sm:w-44">
            <div className="relative flex flex-1 items-end justify-center overflow-hidden pt-2">
              <div className="absolute start-2 top-2 flex items-center gap-1 rounded-full bg-navy-deep/75 px-1.5 py-0.5">
                <DoctorFplLogoMark tone="light" className="size-3" />
                <span className="text-chip-gw font-black text-pitch">
                  {v5.studioMockHdTag}
                </span>
              </div>

              {primaryStar ? (
                <StudioPreviewCutout
                  code={primaryStar.code}
                  className="h-29 w-auto object-contain object-bottom drop-shadow-md sm:h-32"
                />
              ) : null}
            </div>

            <div className="border-t-2 border-pitch bg-navy-deep px-2.5 py-2 text-center">
              <p className="truncate text-xs leading-tight font-extrabold text-white">
                {primaryStar?.webName ?? v5.studioMockBrand}
              </p>
              <p className="mt-0.5 text-chip-gw font-bold tracking-wide text-pitch">
                {v5.studioMockExportReady}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Chapter 4 — Signature Deep Stadium Navy Closing Band:
 * Visually breaks the light rhythm before the footer with:
 * 1. Interactive Category-Filterable Exclusive Teams (+146) curiosity showcase
 * 2. Premier League Zigzag Doctor Studio visual showcase banner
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
    <section
      aria-label={v5.closingSectionAria}
      className="home-closing-band relative overflow-hidden py-8 text-white sm:py-10"
    >
      <Container className="relative z-10">
        {/* Crisp Dark Chapter Divider Header */}
        <div className="mb-5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-5 w-1 shrink-0 rounded-full bg-pitch"
            />
            <h2 className="home-display-title text-base text-white sm:text-xl">
              {v5.closingChapterTitle}
            </h2>
          </div>
          <p className="mt-1 ps-3.5 text-xs text-slate-300 sm:text-sm">
            {format(v5.closingChapterSub, { count: displayTotal })}
          </p>
        </div>

        {/* PART A: Exclusive Teams (+146) Curiosity Showcase */}
        {data.featuredStars.length > 0 ? (
          <div className="home-closing-card overflow-hidden rounded-2xl">
            {/* Gold-Accented Broadcast Header */}
            <div className="home-card-hdr-exclusive flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/10 ring-1 ring-gold/40">
                  <ExclusiveTeamsArtwork className="size-7" />
                </span>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h3 className="home-display-title text-sm leading-tight text-white sm:text-base">
                    {v5.exclTitle}
                  </h3>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-full bg-gold/20 px-2 py-0.5 text-chart-axis font-extrabold tabular-nums text-gold"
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
              {/* Interactive Category Filter Pills */}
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
                        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
                        active
                          ? "bg-pitch text-navy-deep shadow-xs"
                          : "bg-white/8 text-slate-200 hover:bg-white/14 hover:text-white"
                      )}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== null && tab.count > 0 ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                            active
                              ? "bg-navy-deep/15 text-navy-deep"
                              : "bg-white/12 text-slate-300"
                          )}
                        >
                          {tab.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* 4-Star Curiosity Grid (2x2 on Mobile, 4-Up on Desktop) */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                {activeStars.slice(0, 4).map((star) => (
                  <ExclusiveStarTeaserCard
                    key={star.slug}
                    locale={locale}
                    star={star}
                    gwId={data.upcomingGwId}
                  />
                ))}
              </div>

              {/* Remaining Squads Curiosity Portal Strip */}
              <Link
                href={localePath(locale, activeHref)}
                className="home-closing-teaser-strip group mt-4 flex w-full items-center justify-between gap-2 rounded-xl px-4 py-3 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
              >
                <span className="min-w-0 text-xs font-bold text-slate-200 transition-colors group-hover:text-white sm:text-sm">
                  {remainingCount > 0
                    ? format(v5.exclMoreSquadsStrip, { count: remainingCount })
                    : v5.exclExploreAllStrip}
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-pitch transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            </div>
          </div>
        ) : null}

        {/* PART B: Doctor Studio Visual Showcase Banner */}
        <DoctorStudioClosingBanner
          locale={locale}
          studioStars={data.studioStars}
        />
      </Container>
    </section>
  );
}

/** Zero-CLS Suspense Skeleton mirroring the Chapter 4 dark closing band. */
export function HomeClosingShowcaseSkeleton() {
  return (
    <section
      aria-hidden="true"
      className="home-closing-band relative overflow-hidden py-8 sm:py-10"
    >
      <Container>
        <div className="mb-5">
          <div className="h-6 w-48 animate-pulse rounded-md bg-white/12" />
          <div className="mt-1.5 h-4 w-72 animate-pulse rounded bg-white/8" />
        </div>
        <div className="home-closing-card overflow-hidden rounded-2xl p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {[0, 1, 2, 3].map((card) => (
              <div
                key={card}
                className="h-48 animate-pulse rounded-2xl bg-white/8"
              />
            ))}
          </div>
        </div>
        <div className="mt-6 h-52 animate-pulse rounded-2xl bg-white/8" />
      </Container>
    </section>
  );
}
