"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { ExclusiveCategoryArtwork } from "@/components/exclusive/exclusive-nav-cards";
import { ExclusiveSparkline } from "@/components/exclusive/exclusive-sparkline";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  EXCLUSIVE_CATEGORIES,
  slugFromCategory,
  type ExclusiveCategoryBoard,
  type ExclusiveCategoryKey,
  type ExclusiveChipCode,
} from "@/lib/exclusive-teams-types";
import { cn } from "@/lib/utils";

type SortMode = "default" | "gw" | "total";

function categoryLabelFor(
  category: ExclusiveCategoryKey,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (category) {
    case "FOOTBALLERS":
      return copy.categories.footballers;
    case "ALL_TIME":
      return copy.categories.allTime;
    case "ARAB_CREATORS":
      return copy.categories.arabCreators;
    case "FPL_CREATORS":
      return copy.categories.fplCreators;
  }
}

function categorySubtitleFor(
  category: ExclusiveCategoryKey,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (category) {
    case "FOOTBALLERS":
      return copy.categorySubtitles.footballers;
    case "ALL_TIME":
      return copy.categorySubtitles.allTime;
    case "ARAB_CREATORS":
      return copy.categorySubtitles.arabCreators;
    case "FPL_CREATORS":
      return copy.categorySubtitles.fplCreators;
  }
}

function chipShortBadge(chip: ExclusiveChipCode): string {
  // i18n-exempt: universal FPL chip abbreviations
  return chip;
}

function formatCompactRank(rank: number): string {
  if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(2)}M`;
  if (rank >= 10_000) return `${Math.round(rank / 1_000)}K`;
  if (rank >= 1_000) return `${(rank / 1_000).toFixed(1)}K`;
  return String(rank);
}

function formatMoneyTenths(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

function accentBarClass(category: ExclusiveCategoryKey): string {
  switch (category) {
    case "FOOTBALLERS":
      return "exclusive-accent-footballers";
    case "ALL_TIME":
      return "exclusive-accent-all-time";
    case "ARAB_CREATORS":
      return "exclusive-accent-arab-creators";
    case "FPL_CREATORS":
      return "exclusive-accent-fpl-creators";
  }
}

/**
 * Clean, zero-clutter Broadcast Showcase Hub for the 4 Exclusive Teams categories:
 * - Focused Royal Navy Hero (no AI badges, no GW pills, no dead floating boxes)
 * - Clean 4-Category Tactile Switcher
 * - Auto-computed 1-row Category Pulse ticker (when >= 2 stars synced)
 * - Centered Circular-Avatar Collector Cards with structured metrics & sparkline chart
 */
export function ExclusiveCategoryHub({
  initialLocale,
  board,
}: {
  initialLocale: Locale;
  board: ExclusiveCategoryBoard;
}) {
  const locale = useActiveLocale(initialLocale);
  const copy = getDictionary(locale).exclusiveTeams;

  const [sortBy, setSortBy] = useState<SortMode>("default");

  const activeCategoryLabel = categoryLabelFor(board.category, copy);
  const activeCategorySubtitle = categorySubtitleFor(board.category, copy);

  const displayedStars = useMemo(() => {
    if (sortBy === "default") return board.stars;
    return [...board.stars].sort((a, b) => {
      if (sortBy === "gw") {
        return (b.latestGwPoints ?? -999) - (a.latestGwPoints ?? -999);
      }
      return (b.totalPoints ?? -999) - (a.totalPoints ?? -999);
    });
  }, [board.stars, sortBy]);

  return (
    <div className="pb-12">
      {/* Focused Broadcast Hero Arena */}
      <section className="bg-hero-arena relative overflow-hidden border-b border-white/10 text-white">
        <Container className="py-5 md:py-6">
          <div className="flex items-center gap-3.5">
            <div className="flex size-13 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-navy-deep/70 p-1.5 shadow-md sm:size-14">
              <ExclusiveCategoryArtwork
                category={board.category}
                className="size-full"
              />
            </div>

            <div className="min-w-0">
              <h1 className="font-heading text-xl font-black tracking-tight text-white sm:text-2xl md:text-3xl">
                {activeCategoryLabel}
              </h1>
              <p className="mt-1 max-w-2xl text-xs font-medium text-white/75 sm:text-sm">
                {activeCategorySubtitle}
              </p>
            </div>
          </div>

          {/* 4-Category Tactile Navigation Switcher */}
          <nav
            aria-label={copy.categoriesNavAria}
            className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {EXCLUSIVE_CATEGORIES.map((cat) => {
              const active = cat.key === board.category;
              const label = categoryLabelFor(cat.key, copy);
              const count = board.categoryCounts[cat.key] ?? 0;

              return (
                <Link
                  key={cat.key}
                  href={localePath(locale, `/exclusive-teams/${cat.slug}`)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10.5 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-center text-xs font-extrabold transition-all duration-150 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-[0.985]",
                    active
                      ? "border-pitch bg-pitch text-navy-deep shadow-sm"
                      : "border-white/15 bg-white/7 text-white/90 hover:border-white/30 hover:bg-white/14"
                  )}
                >
                  <span className="truncate">{label}</span>
                  {count > 0 ? (
                    <span
                      className={cn(
                        "shrink-0 rounded-md px-1.5 py-0.5 font-heading text-chip-gw font-black tabular-nums",
                        active
                          ? "bg-navy-deep/15 text-navy-deep"
                          : "bg-white/12 text-white/80"
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </Container>
      </section>

      <Container className="mt-5 space-y-5">
        {/* Auto-Computed 1-Row Category Pulse Strip (Only when >= 2 stars synced) */}
        {board.consensus ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/95 bg-white px-4 py-3 shadow-xs">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-5 w-1 rounded-full bg-pitch-strong"
              />
              <span className="text-xs font-extrabold text-navy-deep">
                {format(copy.consensusTitle, {
                  gw: board.consensus.gameweekId,
                })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
              {board.consensus.topCaptain ? (
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 ring-1 ring-slate-200/80">
                  <PlayerImage
                    code={board.consensus.topCaptain.code}
                    alt={board.consensus.topCaptain.webName}
                    size={40}
                    className="size-7 shrink-0 rounded-lg bg-navy/8 object-cover object-top"
                  />
                  <div className="leading-tight">
                    <span className="block text-chip-gw font-bold text-slate-500">
                      {copy.topCaptainLabel}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        dir="ltr"
                        className="text-xs font-extrabold text-navy-deep"
                      >
                        {board.consensus.topCaptain.webName}
                      </span>
                      <span
                        dir="ltr"
                        className="rounded-md bg-pitch/20 px-1.5 py-0.5 font-heading text-chip-gw font-black text-pitch-strong tabular-nums"
                      >
                        {`${board.consensus.topCaptain.percent}%`}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {board.consensus.topTransferIn ? (
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5 ring-1 ring-slate-200/80">
                  <PlayerImage
                    code={board.consensus.topTransferIn.code}
                    alt={board.consensus.topTransferIn.webName}
                    size={40}
                    className="size-7 shrink-0 rounded-lg bg-navy/8 object-cover object-top"
                  />
                  <div className="leading-tight">
                    <span className="block text-chip-gw font-bold text-slate-500">
                      {copy.topTransferInLabel}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        dir="ltr"
                        className="text-xs font-extrabold text-navy-deep"
                      >
                        {board.consensus.topTransferIn.webName}
                      </span>
                      <span
                        dir="ltr"
                        className="rounded-md bg-navy/8 px-1.5 py-0.5 font-heading text-chip-gw font-black text-navy tabular-nums"
                      >
                        {`+${board.consensus.topTransferIn.count}`}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {board.consensus.activeChips.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-chip-gw font-bold text-slate-500">
                    {copy.activeChipsLabel}
                  </span>
                  {board.consensus.activeChips.map((item) => (
                    <span
                      key={item.chip}
                      dir="ltr"
                      className="rounded-lg bg-gold/20 px-2 py-1 font-heading text-chip-gw font-black text-navy-deep tabular-nums ring-1 ring-gold/40"
                    >
                      {`${item.count} ${chipShortBadge(item.chip)}`}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Clean Sort Pills (Only when > 1 star to sort) */}
        {board.stars.length > 1 ? (
          <div className="flex items-center justify-end">
            <div className="inline-flex items-center rounded-xl border border-slate-200/90 bg-white p-1 shadow-2xs">
              {(
                [
                  { id: "default", label: copy.sortDefault },
                  { id: "gw", label: copy.sortGwPoints },
                  { id: "total", label: copy.sortTotalPoints },
                ] as const
              ).map((opt) => {
                const active = sortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSortBy(opt.id)}
                    className={cn(
                      "h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors",
                      active
                        ? "bg-navy text-white shadow-xs"
                        : "text-slate-600 hover:text-navy"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Centered Circular-Avatar Collector Cards Grid */}
        {displayedStars.length === 0 ? (
          <div className="rounded-3xl border border-slate-200/90 bg-white px-6 py-14 text-center shadow-xs">
            <div className="mx-auto mb-3 flex size-16 items-center justify-center rounded-2xl bg-navy-deep p-2.5 shadow-sm">
              <ExclusiveCategoryArtwork
                category={board.category}
                className="size-full"
              />
            </div>
            <h2 className="font-heading text-base font-extrabold text-navy-deep">
              {copy.emptyCategoryTitle}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              {copy.emptyCategoryDesc}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            {displayedStars.map((star) => {
              const displayName = locale === "ar" ? star.nameAr : star.nameEn;
              const displayBio = locale === "ar" ? star.bioAr : star.bioEn;
              const displayClubLabel =
                locale === "ar" ? star.clubLabelAr : star.clubLabelEn;
              const detailHref = localePath(
                locale,
                `/exclusive-teams/${slugFromCategory(star.category)}/${star.slug}`
              );
              const isTopThree =
                star.allTimeRank !== null && star.allTimeRank <= 3;

              const hasRank = star.overallRank !== null;
              const isGreenArrow =
                star.rankDelta !== null && star.rankDelta > 0;
              const isRedArrow =
                star.rankDelta !== null && star.rankDelta < 0;

              return (
                <Link
                  key={star.id}
                  href={detailHref}
                  className="exclusive-star-card group relative flex flex-col overflow-hidden rounded-2xl bg-white transition-all duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-[0.99]"
                >
                  {/* Top Category Accent Ribbon */}
                  <div
                    aria-hidden="true"
                    className={cn("h-1 w-full", accentBarClass(star.category))}
                  />

                  {/* Top Corner Active Chip Pill (if activated in latest GW) */}
                  {star.latestActiveChip ? (
                    <span
                      dir="ltr"
                      className="absolute end-2 top-2.5 z-10 inline-flex items-center rounded-md bg-pitch px-1.5 py-0.5 font-heading text-chip-gw font-black text-navy-deep shadow-xs sm:end-3 sm:top-3.5 sm:px-2"
                    >
                      {chipShortBadge(star.latestActiveChip)}
                    </span>
                  ) : null}

                  {/* Centered Circular Avatar + Identity */}
                  <div className="flex flex-col items-center px-2.5 pt-3.5 pb-3 text-center sm:px-4 sm:pt-5 sm:pb-4">
                    <div className="relative">
                      <ExclusiveStarAvatar
                        photoUrl={star.photoUrl}
                        avatarKey={star.avatarKey}
                        alt={displayName}
                        shape="circle"
                        className="size-14 shadow-md ring-2 ring-slate-200 transition-transform duration-200 group-hover:scale-[1.04] sm:size-20"
                      />

                      {star.allTimeRank !== null ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "absolute -end-1 -bottom-0.5 inline-flex h-5 min-w-6 items-center justify-center rounded-full border-2 border-white px-1 font-heading text-chip-gw font-black tabular-nums shadow-sm sm:h-6 sm:min-w-7 sm:px-1.5",
                            isTopThree
                              ? "bg-gold text-navy-deep"
                              : "bg-navy text-white"
                          )}
                        >
                          {`#${star.allTimeRank}`}
                        </span>
                      ) : star.clubCode ? (
                        <span className="absolute -end-1 -bottom-0.5 flex size-6 items-center justify-center rounded-full border-2 border-white bg-white p-0.5 shadow-sm sm:size-7">
                          <TeamBadge
                            code={star.clubCode}
                            shortName=""
                            className="size-4.5 sm:size-5"
                          />
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-2.5 flex max-w-full items-center justify-center gap-1 sm:mt-3 sm:gap-1.5">
                      {star.countryIso ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- Official flagcdn country badge */
                        <img
                          src={`https://flagcdn.com/w40/${star.countryIso}.png`}
                          alt=""
                          width={18}
                          height={12}
                          decoding="async"
                          className="h-2.5 w-3.5 shrink-0 rounded-xs object-cover ring-1 ring-slate-200 sm:h-3 sm:w-4.5"
                        />
                      ) : null}
                      <h2 className="truncate font-heading text-sm font-black text-navy-deep transition-colors group-hover:text-action sm:text-base">
                        {displayName}
                      </h2>
                    </div>

                    {displayBio ? (
                      <p className="mt-0.5 line-clamp-1 text-chip-gw font-medium text-slate-500 sm:text-xs">
                        {displayBio}
                      </p>
                    ) : !star.clubCode && displayClubLabel ? (
                      <p className="mt-0.5 line-clamp-1 text-chip-gw font-semibold text-slate-500 sm:text-xs">
                        {displayClubLabel}
                      </p>
                    ) : null}
                  </div>

                  {/* Structured Metrics Strip (2 crisp cells on 2-col mobile, 3 cells on sm+) */}
                  {star.latestGwId !== null && star.latestGwPoints !== null ? (
                    <div className="grid grid-cols-2 divide-x divide-slate-200/80 border-y border-slate-100 bg-slate-50/75 text-center sm:grid-cols-3 rtl:divide-x-reverse">
                      {/* Cell 1: Overall Rank (when visible) OR Squad Value (desktop sm+ only when shielded) */}
                      <div
                        className={cn(
                          "px-1.5 py-2 sm:px-2 sm:py-2.5",
                          !hasRank && "hidden sm:block"
                        )}
                      >
                        <span className="block truncate text-chip-gw font-bold text-slate-500">
                          {hasRank
                            ? copy.overallRankShort
                            : star.teamValueTenths !== null
                              ? copy.valueShort
                              : copy.totalPointsShort}
                        </span>
                        {hasRank ? (
                          <span
                            dir="ltr"
                            className="mt-0.5 flex items-center justify-center gap-0.5 font-heading text-xs font-black text-navy-deep tabular-nums sm:text-sm"
                          >
                            <span>{formatCompactRank(star.overallRank!)}</span>
                            {isGreenArrow ? (
                              <ArrowUp
                                aria-hidden="true"
                                className="size-3 shrink-0 text-pitch-strong"
                              />
                            ) : isRedArrow ? (
                              <ArrowDown
                                aria-hidden="true"
                                className="size-3 shrink-0 text-danger"
                              />
                            ) : null}
                          </span>
                        ) : star.teamValueTenths !== null ? (
                          <span
                            dir="ltr"
                            className="mt-0.5 block font-heading text-xs font-black text-navy-deep tabular-nums sm:text-sm"
                          >
                            {formatMoneyTenths(star.teamValueTenths)}
                          </span>
                        ) : (
                          <span
                            dir="ltr"
                            className="mt-0.5 block font-heading text-xs font-black text-navy-deep tabular-nums sm:text-sm"
                          >
                            {star.totalPoints ?? 0}
                          </span>
                        )}
                      </div>

                      {/* Cell 2: Latest Gameweek Points (Stacked cleanly vertically!) */}
                      <div className="px-1.5 py-2 sm:px-2 sm:py-2.5">
                        <span className="flex items-center justify-center gap-1 truncate text-chip-gw font-bold text-slate-500">
                          {star.isLiveGw ? (
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 animate-pulse rounded-full bg-pitch-strong"
                            />
                          ) : null}
                          <span className="truncate">
                            {format(copy.gameweekLabel, { gw: star.latestGwId })}
                          </span>
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 flex items-baseline justify-center gap-0.5 font-heading text-xs font-black text-pitch-strong tabular-nums sm:text-sm"
                        >
                          <span>{star.latestGwPoints}</span>
                          {star.latestTransferCost > 0 ? (
                            <span className="text-chip-gw font-extrabold text-danger">
                              {`(-${star.latestTransferCost})`}
                            </span>
                          ) : null}
                        </span>
                      </div>

                      {/* Cell 3: Total Season Points (Always shown on sm+; shown on mobile when Rank is shielded) */}
                      <div
                        className={cn(
                          "px-1.5 py-2 sm:px-2 sm:py-2.5",
                          hasRank && "hidden sm:block"
                        )}
                      >
                        <span className="block truncate text-chip-gw font-bold text-slate-500">
                          {copy.totalPointsShort}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 block font-heading text-xs font-black text-navy-deep tabular-nums sm:text-sm"
                        >
                          {star.totalPoints ?? 0}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="border-y border-slate-100 bg-slate-50/75 px-3 py-2 text-center text-chip-gw font-bold text-slate-400">
                      {copy.awaitingSyncLabel}
                    </div>
                  )}

                  {/* Bottom Momentum Sparkline + Captain Pill */}
                  <div className="mt-auto flex flex-col gap-1.5 px-2.5 pt-2.5 pb-3 sm:gap-2 sm:px-4 sm:pt-3 sm:pb-3.5">
                    {star.latestCaptain ? (
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex min-w-0 items-center gap-1 sm:gap-1.5">
                          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-navy-deep font-heading text-chip-gw font-black text-pitch sm:size-4.5">
                            {"C" /* i18n-exempt: universal FPL captain symbol */}
                          </span>
                          <PlayerImage
                            code={star.latestCaptain.code}
                            alt={star.latestCaptain.webName}
                            size={40}
                            className="hidden size-5.5 shrink-0 rounded-full bg-navy/8 object-cover object-top sm:block"
                          />
                          <span
                            dir="ltr"
                            className="truncate text-micro font-extrabold text-navy-deep sm:text-xs"
                          >
                            {star.latestCaptain.webName}
                          </span>
                        </span>
                        {star.latestCaptain.points !== null ? (
                          <span
                            dir="ltr"
                            className="shrink-0 rounded-md bg-pitch/15 px-1.5 py-0.5 font-heading text-chip-gw font-black text-pitch-strong tabular-nums"
                          >
                            {star.latestCaptain.points}
                            <span className="hidden sm:inline">{` ${copy.pointsShort}`}</span>
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {star.sparkline.length >= 2 ? (
                      <div className="pt-0.5">
                        <ExclusiveSparkline
                          points={star.sparkline}
                          variant="card"
                          className="h-7 sm:h-9"
                        />
                      </div>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Container>
    </div>
  );
}
