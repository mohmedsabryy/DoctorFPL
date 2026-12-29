"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageDown,
  RefreshCw,
  Trophy,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Container } from "@/components/container";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { ExclusiveSparkline } from "@/components/exclusive/exclusive-sparkline";
import { ExclusiveStarPitch } from "@/components/exclusive/exclusive-star-pitch";
import { SaveExclusiveTeamDialog } from "@/components/exclusive/save-exclusive-team-dialog";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import {
  FacebookSocialIcon,
  InstagramSocialIcon,
  TikTokSocialIcon,
} from "@/components/social-icons";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatExclusiveCompactDelta,
  formatExclusiveCompactRank,
  getExclusiveStarSocialLinks,
  type ExclusiveCategoryKey,
  type ExclusiveChipCode,
  type ExclusivePitchPlayer,
  type ExclusiveSparkPoint,
  type ExclusiveStarDetailData,
  type ExclusiveStarGwView,
  type ExclusiveStarSocialPlatform,
} from "@/lib/exclusive-teams-types";
import { getChipImageSrc, type FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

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

function renderHeroSocialIcon(
  platform: ExclusiveStarSocialPlatform,
  className: string
) {
  switch (platform) {
    case "facebook":
      return <FacebookSocialIcon className={className} />;
    case "instagram":
      return <InstagramSocialIcon className={className} />;
    case "tiktok":
      return <TikTokSocialIcon className={className} />;
  }
}

function heroSocialHoverClass(platform: ExclusiveStarSocialPlatform): string {
  switch (platform) {
    case "facebook":
      return "star-social-hero-fb";
    case "instagram":
      return "star-social-hero-ig";
    case "tiktok":
      return "star-social-hero-tt";
  }
}

function heroSocialLabel(
  platform: ExclusiveStarSocialPlatform,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (platform) {
    case "facebook":
      return copy.socialFacebook;
    case "instagram":
      return copy.socialInstagram;
    case "tiktok":
      return copy.socialTiktok;
  }
}

function chipFullLabel(
  chip: ExclusiveChipCode,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (chip) {
    case "WC":
      return copy.chips.wc;
    case "FH":
      return copy.chips.fh;
    case "BB":
      return copy.chips.bb;
    case "TC":
      return copy.chips.tc;
  }
}

function chipImageCode(chip: ExclusiveChipCode): FplChipCode {
  switch (chip) {
    case "WC":
      return "wildcard";
    case "FH":
      return "freehit";
    case "BB":
      return "bboost";
    case "TC":
      return "3xc";
  }
}

function positionLabel(
  posId: number,
  dict: ReturnType<typeof getDictionary>
): string {
  switch (posId) {
    case 1:
      return dict.players.positions[1];
    case 2:
      return dict.players.positions[2];
    case 3:
      return dict.players.positions[3];
    case 4:
      return dict.players.positions[4];
    default:
      return "";
  }
}

function formatInt(n: number): string {
  return n.toLocaleString("en-US");
}

function formatMoneyTenths(tenths: number): string {
  return `£${(tenths / 10).toFixed(1)}m`;
}

function syncUrlGw(gwId: number) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("gw", String(gwId));
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/**
 * Interactive Exclusive Star Team Page (`/exclusive-teams/[category]/[slug]`):
 * - Unified 3-Zone Royal Navy Hero (Identity | Live Scoreboard + Season Sparkline | Season Chips)
 * - Clean `< الجولة {gw} ▾ >` GW switcher
 * - Elevated Tactical Bar: Captain (`C`) + Vice-Captain (`V`) with portraits & points,
 *   plus Visual GW Transfers with BOTH players' cutout portraits (or clean `بدون انتقالات`)
 * - Shared 15-player DoctorFPL 3D Stadium Pitch + Season GW Strip + Collapsible Career History
 *
 * SECURITY: Strictly zero secret manager IDs; Privacy Shield automatically omits
 * rank, rank delta, country flag, and past career finishes when enabled.
 */
export function ExclusiveStarDetail({
  initialLocale,
  detail,
}: {
  initialLocale: Locale;
  detail: ExclusiveStarDetailData;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const copy = dict.exclusiveTeams;

  const [activeGw, setActiveGw] = useState<ExclusiveStarGwView | null>(
    detail.activeGw
  );
  const [loadingGw, setLoadingGw] = useState(false);
  const [gwError, setGwError] = useState(false);
  const [gwPickerOpen, setGwPickerOpen] = useState(false);
  const [careerOpen, setCareerOpen] = useState(false);
  const [selectedPlayer, setSelectedPlayer] =
    useState<ExclusivePitchPlayer | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);

  const gwCacheRef = useRef<Map<number, ExclusiveStarGwView>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (detail.activeGw) {
      gwCacheRef.current.set(detail.activeGw.gameweekId, detail.activeGw);
    }
  }, [detail.activeGw]);

  const star = detail.star;
  const displayName = locale === "ar" ? star.nameAr : star.nameEn;
  const displayBio = locale === "ar" ? star.bioAr : star.bioEn;
  const displayClubLabel =
    locale === "ar" ? star.clubLabelAr : star.clubLabelEn;
  const categoryName = categoryLabelFor(star.category, copy);
  const categoryHref = localePath(
    locale,
    `/exclusive-teams/${star.categorySlug}`
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = `${displayName} — ${copy.title} | ${dict.common.siteName}`;
  }, [displayName, copy.title, dict.common.siteName]);

  const loadGameweek = useCallback(
    async (gwId: number) => {
      if (activeGw && activeGw.gameweekId === gwId) return;

      const cached = gwCacheRef.current.get(gwId);
      if (cached) {
        setActiveGw(cached);
        setGwError(false);
        syncUrlGw(gwId);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingGw(true);
      setGwError(false);

      try {
        const res = await fetch(
          `/api/exclusive-teams/${encodeURIComponent(star.slug)}?gw=${gwId}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error("gw_fetch_failed");
        const json = (await res.json()) as {
          ok: boolean;
          data?: ExclusiveStarGwView;
        };
        if (!json.ok || !json.data) throw new Error("empty_gw");

        gwCacheRef.current.set(gwId, json.data);
        setActiveGw(json.data);
        syncUrlGw(gwId);
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setGwError(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoadingGw(false);
        }
      }
    },
    [activeGw, star.slug]
  );

  const gwIds = useMemo(
    () => detail.history.map((h) => h.gameweekId),
    [detail.history]
  );

  const sparkPoints = useMemo<ExclusiveSparkPoint[]>(
    () =>
      detail.history.map((h) => ({
        gw: h.gameweekId,
        points: h.gwPoints,
        rank: h.overallRank,
      })),
    [detail.history]
  );

  const currentIdx = useMemo(() => {
    if (!activeGw) return -1;
    return gwIds.indexOf(activeGw.gameweekId);
  }, [activeGw, gwIds]);

  const prevGwId = currentIdx > 0 ? gwIds[currentIdx - 1]! : null;
  const nextGwId =
    currentIdx >= 0 && currentIdx < gwIds.length - 1
      ? gwIds[currentIdx + 1]!
      : null;

  const isTripleCapActive = activeGw?.activeChip === "TC";
  const isWildcardActive = activeGw?.activeChip === "WC";
  const isFreeHitActive = activeGw?.activeChip === "FH";
  const isTopThree = star.allTimeRank !== null && star.allTimeRank <= 3;

  const formattedTotalPoints = activeGw
    ? activeGw.totalPoints.toLocaleString("en-US")
    : "";
  const formattedOverallRank =
    activeGw && activeGw.overallRank !== null
      ? formatExclusiveCompactRank(activeGw.overallRank)
      : null;
  const rankDelta = activeGw?.rankDelta ?? null;
  const isGreenArrow = rankDelta !== null && rankDelta > 0;
  const isRedArrow = rankDelta !== null && rankDelta < 0;
  const formattedDelta =
    rankDelta !== null && rankDelta !== 0
      ? formatExclusiveCompactDelta(rankDelta)
      : null;

  const formattedTeamValue =
    activeGw && activeGw.teamValueTenths !== null
      ? formatMoneyTenths(activeGw.teamValueTenths)
      : null;
  const formattedBank =
    activeGw && activeGw.bankTenths !== null
      ? formatMoneyTenths(activeGw.bankTenths)
      : null;

  const firstGwId = detail.history[0]?.gameweekId ?? null;
  const lastGwId = detail.history[detail.history.length - 1]?.gameweekId ?? null;

  return (
    <div className="pb-12">
      {/* Unified 3-Zone Broadcast Star Hero (Zero Dead Space) */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-5">
          {/* Top Utility Row: Back Pill + Save Image */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href={categoryHref}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-bold text-white/90 transition-colors hover:border-pitch/50 hover:bg-white/15 hover:text-white"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
              <span>{categoryName}</span>
            </Link>

            {activeGw ? (
              <button
                type="button"
                onClick={() => setSaveOpen(true)}
                className="btn-save-image inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white"
              >
                <ImageDown aria-hidden="true" className="size-3.5 text-pitch" />
                <span>{copy.saveImageBtn}</span>
              </button>
            ) : null}
          </div>

          {/* Balanced 3-Zone Main Hero Content */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
            {/* Zone 1 (Start): Circular Avatar + Name + Bio + Season Quick Facts */}
            <div className="flex items-center gap-3.5 lg:col-span-4">
              <div className="relative shrink-0">
                <ExclusiveStarAvatar
                  photoUrl={star.photoUrl}
                  avatarKey={star.avatarKey}
                  alt={displayName}
                  shape="circle"
                  className="size-17 shadow-lg ring-2 ring-white/25 sm:size-20"
                />
                {star.allTimeRank !== null ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "absolute -end-1 -bottom-0.5 inline-flex h-6 min-w-7 items-center justify-center rounded-full border-2 border-navy-deep px-1.5 font-heading text-chip-gw font-black tabular-nums shadow-md",
                      isTopThree
                        ? "bg-gold text-navy-deep"
                        : "bg-pitch text-navy-deep"
                    )}
                  >
                    {`#${star.allTimeRank}`}
                  </span>
                ) : star.clubCode ? (
                  <span className="absolute -end-1 -bottom-0.5 flex size-7 items-center justify-center rounded-full border-2 border-navy-deep bg-white p-0.5 shadow-md">
                    <TeamBadge
                      code={star.clubCode}
                      shortName=""
                      className="size-5"
                    />
                  </span>
                ) : null}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {star.countryIso ? (
                    /* eslint-disable-next-line @next/next/no-img-element -- Official flagcdn country badge */
                    <img
                      src={`https://flagcdn.com/w40/${star.countryIso}.png`}
                      alt=""
                      width={20}
                      height={14}
                      decoding="async"
                      className="h-3.5 w-5 shrink-0 rounded-xs object-cover ring-1 ring-white/25"
                    />
                  ) : null}
                  <h1 className="truncate font-heading text-xl font-black text-white sm:text-2xl">
                    {displayName}
                  </h1>
                </div>

                {displayBio ? (
                  <p className="mt-1 line-clamp-2 text-xs font-medium text-white/75 sm:text-sm">
                    {displayBio}
                  </p>
                ) : !star.clubCode && displayClubLabel ? (
                  <p className="mt-1 truncate text-xs font-semibold text-white/75">
                    {displayClubLabel}
                  </p>
                ) : null}

                {(() => {
                  const socialLinks = getExclusiveStarSocialLinks(star.slug);
                  if (!socialLinks) return null;
                  return (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {socialLinks.map((item) => {
                        const label = heroSocialLabel(item.platform, copy);
                        return (
                          <a
                            key={item.platform}
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${displayName} — ${label}`}
                            className={cn(
                              "inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/18 bg-white/10 px-2.5 text-chip-gw font-bold text-white/95 transition-all duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
                              heroSocialHoverClass(item.platform)
                            )}
                          >
                            {renderHeroSocialIcon(
                              item.platform,
                              "size-3.5 shrink-0"
                            )}
                            <span>{label}</span>
                          </a>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Zone 2 (Center): Live GW & Season Scoreboard + Season Trend Sparkline */}
            {activeGw ? (
              <div className="rounded-2xl border border-white/12 bg-navy-deep/55 p-2.5 shadow-inner sm:p-3 lg:col-span-5">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  {/* Electric Mint-Cyan GW Points Tile */}
                  <div className="exclusive-pts-tile flex min-w-19 shrink-0 flex-col items-center justify-center rounded-xl px-2.5 py-2 text-center text-navy-deep shadow-sm sm:min-w-21 sm:px-3">
                    <div
                      dir="ltr"
                      className="flex items-baseline gap-0.5 font-heading text-2xl leading-none font-black tabular-nums"
                    >
                      <span>{activeGw.gwPoints}</span>
                      {activeGw.transferCost > 0 ? (
                        <span className="text-chip-gw font-black text-danger">
                          {`(-${activeGw.transferCost})`}
                        </span>
                      ) : null}
                    </div>
                    <span className="mt-1 whitespace-nowrap text-chip-gw leading-none font-extrabold">
                      {activeGw.isLive
                        ? copy.livePointsLabel
                        : format(copy.gameweekLabel, { gw: activeGw.gameweekId })}
                    </span>
                  </div>

                  {/* Clean Structured Hero KPIs (wider center cell so Overall Rank never truncates on mobile) */}
                  <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,0.82fr)_minmax(0,1.26fr)_minmax(0,0.92fr)] gap-1.5 text-center sm:grid-cols-3 sm:gap-2">
                    <div className="rounded-xl border border-white/10 bg-white/6 px-1.5 py-1.5 sm:px-2">
                      <span className="block whitespace-nowrap text-chip-gw font-bold tracking-tight text-white/60">
                        {copy.totalPointsShort}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-0.5 block font-heading text-sm font-black text-white tabular-nums sm:text-base"
                      >
                        {formattedTotalPoints}
                      </span>
                    </div>

                    {formattedOverallRank !== null ? (
                      <div className="min-w-0 rounded-xl border border-white/10 bg-white/6 px-1.5 py-1.5 sm:px-2">
                        <span className="block whitespace-nowrap text-chip-gw font-bold tracking-tight text-white/60">
                          {copy.overallRankShort}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 block font-heading text-sm font-black text-pitch tabular-nums sm:text-base"
                        >
                          {formattedOverallRank}
                        </span>
                        {formattedDelta ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "mt-0.5 inline-flex items-center justify-center gap-0.5 text-chip-gw leading-none font-extrabold tabular-nums",
                              isGreenArrow
                                ? "text-pitch"
                                : isRedArrow
                                  ? "text-danger"
                                  : "text-white/60"
                            )}
                          >
                            {isGreenArrow ? (
                              <ArrowUp className="size-2.5" />
                            ) : (
                              <ArrowDown className="size-2.5" />
                            )}
                            <span>{formattedDelta}</span>
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-white/10 bg-white/6 px-1.5 py-1.5 sm:px-2">
                        <span className="block whitespace-nowrap text-chip-gw font-bold tracking-tight text-white/60">
                          {copy.bestGwLabel}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 block font-heading text-sm font-black text-pitch tabular-nums sm:text-base"
                        >
                          {star.bestGwPoints ?? activeGw.gwPoints}
                        </span>
                      </div>
                    )}

                    <div className="rounded-xl border border-white/10 bg-white/6 px-1.5 py-1.5 sm:px-2">
                      <span className="block whitespace-nowrap text-chip-gw font-bold tracking-tight text-white/60">
                        {copy.valueShort}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-0.5 block font-heading text-xs font-black text-white tabular-nums sm:text-sm"
                      >
                        {formattedTeamValue ?? "—"}
                      </span>
                      {formattedBank ? (
                        <span
                          dir="ltr"
                          className="block text-chip-gw leading-none font-bold text-sky-bright tabular-nums"
                        >
                          {`+${formattedBank}`}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Interactive Season Momentum Sparkline Chart (Hover/Tap + Click GW) */}
                {sparkPoints.length >= 2 ? (
                  <div className="mt-2.5 border-t border-white/10 pt-2">
                    <div className="mb-1 flex items-center justify-between text-chip-gw font-bold text-white/55">
                      <span>
                        {firstGwId
                          ? format(copy.gameweekLabel, { gw: firstGwId })
                          : ""}
                      </span>
                      <span>{copy.seasonMomentumLabel}</span>
                      <span>
                        {lastGwId
                          ? format(copy.gameweekLabel, { gw: lastGwId })
                          : ""}
                      </span>
                    </div>
                    <ExclusiveSparkline
                      points={sparkPoints}
                      variant="hero"
                      activeGwId={activeGw.gameweekId}
                      interactive
                      gameweekTemplate={copy.gameweekLabel}
                      pointsShort={copy.pointsShort}
                      onSelectGw={(gwId) => void loadGameweek(gwId)}
                      className="h-12.5"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Zone 3 (End): Compact Season Chips Rack (Red=Used, Soft Green=Available, WC/FH/BB/TC) */}
            {star.chipsHistory.length > 0 ? (
              <div className="rounded-2xl border border-white/12 bg-white/6 p-3 lg:col-span-3">
                <span className="mb-2 block text-chip-gw font-extrabold text-white/75">
                  {copy.seasonChipsTitle}
                </span>
                <div className="grid grid-cols-4 gap-1.5 lg:grid-cols-2 lg:gap-2">
                  {star.chipsHistory.map((chip) => {
                    const used = chip.events.length > 0;
                    const lastUsedGw = used
                      ? chip.events[chip.events.length - 1]!
                      : null;
                    const isActiveThisGw = activeGw?.activeChip === chip.code;
                    const chipTitle = chipFullLabel(chip.code, copy);

                    return (
                      <div
                        key={chip.code}
                        title={chipTitle}
                        className={cn(
                          "flex flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center transition-colors lg:flex-row lg:justify-start lg:gap-2 lg:px-2.5 lg:py-2 lg:text-start",
                          isActiveThisGw
                            ? "exclusive-chip-current"
                            : used
                              ? "exclusive-chip-used"
                              : "exclusive-chip-available"
                        )}
                      >
                        <div className="flex items-center gap-1">
                          {/* eslint-disable-next-line @next/next/no-img-element -- Official bundled FPL chip badge */}
                          <img
                            src={getChipImageSrc(chipImageCode(chip.code))}
                            alt={chipTitle}
                            width={22}
                            height={22}
                            className="size-5.5 shrink-0 rounded-md object-contain"
                          />
                          <span
                            dir="ltr"
                            className="font-heading text-xs font-black tracking-wide text-white lg:hidden"
                          >
                            {chip.code}
                          </span>
                        </div>

                        <div className="min-w-0 leading-tight">
                          <span
                            dir="ltr"
                            className="hidden font-heading text-xs font-black tracking-wide text-white lg:block"
                          >
                            {chip.code}
                          </span>
                          <span
                            className={cn(
                              "block truncate text-chip-gw font-bold tabular-nums",
                              used
                                ? "exclusive-chip-used-text"
                                : "text-pitch"
                            )}
                          >
                            {lastUsedGw
                              ? format(copy.chipGwShort, { gw: lastUsedGw })
                              : copy.chipAvailable}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="mt-5 max-w-4xl space-y-4">
        {!activeGw ? (
          <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
            <p className="font-heading text-base font-extrabold text-navy-deep">
              {copy.noSyncedGwsTitle}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {copy.noSyncedGwsDesc}
            </p>
          </div>
        ) : (
          <>
            {/* Fixtures-Style Royal Navy Gameweek Switcher Bar (`< Gameweek 15 ▾ >`) */}
            <div className="exclusive-gw-bar rounded-2xl p-1.5">
              <div className="gw-switcher-shell flex w-full items-center justify-between gap-1.5 rounded-2xl p-1">
                <button
                  type="button"
                  disabled={prevGwId === null || loadingGw}
                  onClick={() => prevGwId !== null && void loadGameweek(prevGwId)}
                  aria-label={copy.prevGwAria}
                  className="group inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-bold text-white transition-colors hover:border-white/30 hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-35 sm:px-3.5 sm:text-sm"
                >
                  <ChevronLeft
                    aria-hidden="true"
                    className="size-4 transition-transform group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5"
                  />
                  <span className="hidden sm:inline">{copy.prevGwShort}</span>
                </button>

                <PopoverPrimitive.Root
                  open={gwPickerOpen}
                  onOpenChange={setGwPickerOpen}
                >
                  <PopoverPrimitive.Trigger asChild>
                    <button
                      type="button"
                      className="gw-switcher-pill flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/80 sm:max-w-xs"
                    >
                      {activeGw.isLive ? (
                        <span
                          aria-hidden="true"
                          className="size-2 animate-pulse rounded-full bg-pitch"
                        />
                      ) : null}
                      <span className="font-heading text-sm font-extrabold tracking-tight text-white tabular-nums sm:text-base">
                        {format(copy.gameweekLabel, { gw: activeGw.gameweekId })}
                      </span>
                      {loadingGw ? (
                        <Spinner className="size-4 shrink-0 text-pitch" />
                      ) : (
                        <ChevronDown
                          aria-hidden="true"
                          className={cn(
                            "size-4 shrink-0 text-pitch transition-transform duration-150",
                            gwPickerOpen && "rotate-180"
                          )}
                        />
                      )}
                    </button>
                  </PopoverPrimitive.Trigger>

                  <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                      align="center"
                      side="bottom"
                      sideOffset={10}
                      collisionPadding={16}
                      dir={dirFor(locale)}
                      className="exclusive-gw-popover z-50 max-h-80 w-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl focus:outline-none"
                    >
                      <div className="grid grid-cols-2 gap-1.5">
                        {[...detail.history].reverse().map((item) => {
                          const selected = item.gameweekId === activeGw.gameweekId;
                          return (
                            <button
                              key={item.gameweekId}
                              type="button"
                              onClick={() => {
                                setGwPickerOpen(false);
                                void loadGameweek(item.gameweekId);
                              }}
                              className={cn(
                                "flex cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors",
                                selected
                                  ? "bg-navy text-white shadow-xs"
                                  : "bg-slate-50 text-navy-deep hover:bg-slate-100"
                              )}
                            >
                              <span className="truncate whitespace-nowrap">
                                {format(copy.gameweekLabel, {
                                  gw: item.gameweekId,
                                })}
                              </span>
                              <span
                                dir="ltr"
                                className={cn(
                                  "shrink-0 font-heading text-micro font-black tabular-nums",
                                  selected ? "text-pitch" : "text-slate-600"
                                )}
                              >
                                {item.gwPoints}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </PopoverPrimitive.Content>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>

                <button
                  type="button"
                  disabled={nextGwId === null || loadingGw}
                  onClick={() => nextGwId !== null && void loadGameweek(nextGwId)}
                  aria-label={copy.nextGwAria}
                  className="group inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-bold text-white transition-colors hover:border-white/30 hover:bg-white/16 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-35 sm:px-3.5 sm:text-sm"
                >
                  <span className="hidden sm:inline">{copy.nextGwShort}</span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </button>
              </div>
            </div>

            {gwError ? (
              <div className="flex items-center justify-between rounded-2xl border border-danger/25 bg-danger/6 px-4 py-3 text-xs font-bold text-danger">
                <span>{copy.gwLoadError}</span>
                <button
                  type="button"
                  onClick={() => void loadGameweek(activeGw.gameweekId)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-navy shadow-2xs"
                >
                  <RefreshCw className="size-3.5" />
                  <span>{copy.retryBtn}</span>
                </button>
              </div>
            ) : null}

            {/* Elevated Tactical Strip Above Pitch: Captain (C) + Vice (V) + Photo Transfers */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              {/* Captain & Vice-Captain Elevated Card (Subtle Neon-Mint Border) */}
              <div className="exclusive-tactical-card rounded-2xl bg-white p-3.5 md:col-span-5">
                <span className="mb-2.5 block text-micro font-extrabold text-slate-500">
                  {copy.captaincySectionTitle}
                </span>

                <div className="grid grid-cols-2 gap-2">
                  {/* Captain Tile (`C` / `TC`) */}
                  {activeGw.captain ? (
                    <button
                      type="button"
                      onClick={() => setSelectedPlayer(activeGw.captain)}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-pitch-strong/25 bg-pitch/8 p-2 text-start transition-colors hover:border-pitch-strong/50 hover:bg-pitch/14"
                    >
                      <div className="relative shrink-0">
                        <PlayerImage
                          code={activeGw.captain.code}
                          alt={activeGw.captain.webName}
                          size={110}
                          className="size-10 rounded-xl bg-navy/8 object-cover object-top"
                        />
                        <span
                          className={cn(
                            "absolute -end-1 -top-1 flex size-4.5 items-center justify-center rounded-full font-heading text-chip-gw font-black shadow-xs ring-1 ring-white",
                            isTripleCapActive
                              ? "bg-gold text-navy-deep"
                              : "bg-navy-deep text-pitch"
                          )}
                        >
                          {isTripleCapActive
                            ? ("TC" /* i18n-exempt: FPL Triple Captain badge */)
                            : ("C" /* i18n-exempt: FPL Captain badge */)}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block text-chip-gw font-bold text-slate-500">
                          {copy.captainLabel}
                        </span>
                        <p
                          dir="ltr"
                          className="truncate text-start font-heading text-xs font-black text-navy-deep"
                        >
                          {activeGw.captain.webName}
                        </p>
                        <span
                          dir="ltr"
                          className="mt-0.5 inline-block rounded-md bg-pitch-strong/15 px-1.5 py-0.5 font-heading text-chip-gw font-black text-pitch-strong tabular-nums"
                        >
                          {`${activeGw.captain.displayPoints} ${copy.pointsShort}`}
                        </span>
                      </div>
                    </button>
                  ) : null}

                  {/* Vice-Captain Tile (`V`) */}
                  {activeGw.vice ? (
                    <button
                      type="button"
                      onClick={() => setSelectedPlayer(activeGw.vice)}
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50/90 p-2 text-start transition-colors hover:border-navy/30 hover:bg-slate-100/80"
                    >
                      <div className="relative shrink-0">
                        <PlayerImage
                          code={activeGw.vice.code}
                          alt={activeGw.vice.webName}
                          size={110}
                          className="size-10 rounded-xl bg-navy/8 object-cover object-top"
                        />
                        <span className="absolute -end-1 -top-1 flex size-4.5 items-center justify-center rounded-full bg-navy-deep font-heading text-chip-gw font-black text-white shadow-xs ring-1 ring-white">
                          {"V" /* i18n-exempt: FPL Vice-Captain badge */}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block text-chip-gw font-bold text-slate-500">
                          {copy.viceCaptainLabel}
                        </span>
                        <p
                          dir="ltr"
                          className="truncate text-start font-heading text-xs font-black text-navy-deep"
                        >
                          {activeGw.vice.webName}
                        </p>
                        <span
                          dir="ltr"
                          className="mt-0.5 inline-block rounded-md bg-navy/8 px-1.5 py-0.5 font-heading text-chip-gw font-black text-navy tabular-nums"
                        >
                          {`${activeGw.vice.rawPoints} ${copy.pointsShort}`}
                        </span>
                      </div>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Visual GW Transfers Card (With Player Portraits & Subtle Neon-Mint Border) */}
              <div className="exclusive-tactical-card flex flex-col justify-between rounded-2xl bg-white p-3.5 md:col-span-7">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-micro font-extrabold text-slate-500">
                    {format(copy.gwTransfersTitle, {
                      gw: activeGw.gameweekId,
                    })}
                  </span>
                  {activeGw.transferCost > 0 ? (
                    <span
                      dir="ltr"
                      className="rounded-md bg-danger/12 px-2 py-0.5 font-heading text-chip-gw font-black text-danger tabular-nums"
                    >
                      {`-${activeGw.transferCost} ${copy.hitShort}`}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-1 items-center">
                  {isWildcardActive ? (
                    <div className="flex w-full items-center gap-2.5 rounded-xl border border-gold/45 bg-gold/12 px-3.5 py-2.5 text-xs font-extrabold text-navy-deep">
                      {/* eslint-disable-next-line @next/next/no-img-element -- Official Wildcard badge */}
                      <img
                        src={getChipImageSrc("wildcard")}
                        alt={copy.chips.wc}
                        width={24}
                        height={24}
                        className="size-6 shrink-0"
                      />
                      <span>
                        {format(copy.wildcardTransfersNote, {
                          gw: activeGw.gameweekId,
                        })}
                      </span>
                    </div>
                  ) : isFreeHitActive ? (
                    <div className="flex w-full items-center gap-2.5 rounded-xl border border-sky-bright/40 bg-sky-bright/12 px-3.5 py-2.5 text-xs font-extrabold text-navy-deep">
                      {/* eslint-disable-next-line @next/next/no-img-element -- Official Free Hit badge */}
                      <img
                        src={getChipImageSrc("freehit")}
                        alt={copy.chips.fh}
                        width={24}
                        height={24}
                        className="size-6 shrink-0"
                      />
                      <span>
                        {format(copy.freeHitTransfersNote, {
                          gw: activeGw.gameweekId,
                        })}
                      </span>
                    </div>
                  ) : activeGw.transfers.length === 0 ? (
                    <div className="flex w-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/75 px-4 py-3 text-xs font-bold text-slate-500">
                      {copy.noTransfersLabel}
                    </div>
                  ) : (
                    <div className="flex w-full flex-wrap items-center gap-2">
                      {activeGw.transfers.map((tr, idx) => (
                        <div
                          key={`${tr.outPlayer.id}-${tr.inPlayer.id}-${idx}`}
                          className="flex flex-1 basis-56 items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/85 px-2.5 py-2"
                        >
                          {/* Outgoing Player (With Photo!) */}
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <div className="relative shrink-0">
                              <PlayerImage
                                code={tr.outPlayer.code}
                                alt={tr.outPlayer.webName}
                                size={110}
                                className="size-9 rounded-lg bg-danger/8 object-cover object-top ring-1 ring-danger/25"
                              />
                              <span
                                aria-hidden="true"
                                className="absolute -end-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-danger font-heading text-chip-gw font-black text-white ring-1 ring-white"
                              >
                                {"-" /* i18n-exempt: outgoing transfer sign */}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <span className="block text-chip-gw font-bold text-danger">
                                {copy.transferOutLabel}
                              </span>
                              <span
                                dir="ltr"
                                className="block truncate text-start text-xs font-extrabold text-navy-deep"
                              >
                                {tr.outPlayer.webName}
                              </span>
                            </div>
                          </div>

                          <ArrowRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-slate-400 rtl:rotate-180"
                          />

                          {/* Incoming Player (With Photo!) */}
                          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                            <div className="min-w-0 text-end">
                              <span className="block text-chip-gw font-bold text-pitch-strong">
                                {copy.transferInLabel}
                              </span>
                              <span
                                dir="ltr"
                                className="block truncate text-end text-xs font-extrabold text-navy-deep"
                              >
                                {tr.inPlayer.webName}
                              </span>
                            </div>
                            <div className="relative shrink-0">
                              <PlayerImage
                                code={tr.inPlayer.code}
                                alt={tr.inPlayer.webName}
                                size={110}
                                className="size-9 rounded-lg bg-pitch/12 object-cover object-top ring-1 ring-pitch-strong/30"
                              />
                              <span
                                aria-hidden="true"
                                className="absolute -end-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-pitch-strong font-heading text-chip-gw font-black text-white ring-1 ring-white"
                              >
                                {"+" /* i18n-exempt: incoming transfer sign */}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Signature DoctorFPL 3D Stadium Pitch (11 Starters + 4 Bench Dugout) */}
            <div className={cn("transition-opacity duration-150", loadingGw && "opacity-65")}>
              <ExclusiveStarPitch
                locale={locale}
                formation={activeGw.formation}
                activeChip={activeGw.activeChip}
                starters={activeGw.starters}
                bench={activeGw.bench}
                onSelectPlayer={setSelectedPlayer}
              />
            </div>

            {/* Compact Horizontal Season GW History Strip */}
            {detail.history.length > 1 ? (
              <div className="rounded-2xl border border-slate-200/95 bg-white p-3.5 shadow-sm">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-navy-deep">
                    {copy.seasonStripTitle}
                  </span>
                  <span className="text-micro font-bold text-slate-400 tabular-nums">
                    {format(copy.seasonStripCount, {
                      count: detail.history.length,
                    })}
                  </span>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {detail.history.map((item) => {
                    const selected = item.gameweekId === activeGw.gameweekId;
                    return (
                      <button
                        key={item.gameweekId}
                        type="button"
                        onClick={() => void loadGameweek(item.gameweekId)}
                        className={cn(
                          "flex min-w-19 shrink-0 cursor-pointer flex-col items-center justify-center rounded-xl border px-2.5 py-2 text-center transition-all",
                          selected
                            ? "border-navy bg-navy text-white shadow-xs"
                            : "border-slate-200 bg-slate-50/75 text-navy-deep hover:border-navy/35 hover:bg-white"
                        )}
                      >
                        <span
                          className={cn(
                            "text-chip-gw font-bold whitespace-nowrap",
                            selected ? "text-white/80" : "text-slate-500"
                          )}
                        >
                          {format(copy.gameweekLabel, { gw: item.gameweekId })}
                        </span>
                        <span
                          dir="ltr"
                          className={cn(
                            "mt-0.5 font-heading text-sm font-black tabular-nums",
                            selected ? "text-pitch" : "text-navy-deep"
                          )}
                        >
                          {item.gwPoints}
                        </span>
                        {item.activeChip ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "mt-0.5 rounded px-1 font-heading text-chip-gw font-black",
                              selected
                                ? "bg-gold text-navy-deep"
                                : "bg-gold/25 text-navy-deep"
                            )}
                          >
                            {item.activeChip}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Collapsible Career History Card (Strictly hidden when Privacy Shield is ON!) */}
            {star.career ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200/95 bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => setCareerOpen((v) => !v)}
                  aria-expanded={careerOpen}
                  className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-start transition-colors hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gold/18 text-navy-deep">
                      <Trophy aria-hidden="true" className="size-4.5 text-gold-strong" />
                    </span>
                    <div>
                      <span className="block text-sm font-extrabold text-navy-deep">
                        {copy.careerTitle}
                      </span>
                      <span className="text-micro font-semibold text-slate-500">
                        {format(copy.careerSummaryLine, {
                          seasons: star.career.seasonsCount,
                          best: formatInt(star.career.bestRank),
                        })}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {star.career.top10kCount > 0 ? (
                      <span className="rounded-lg bg-pitch/15 px-2.5 py-1 text-micro font-extrabold text-pitch-strong tabular-nums">
                        {format(copy.careerTop10kPill, {
                          count: star.career.top10kCount,
                        })}
                      </span>
                    ) : null}
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-4 text-slate-500 transition-transform duration-200",
                        careerOpen && "rotate-180"
                      )}
                    />
                  </div>
                </button>

                {careerOpen ? (
                  <div className="border-t border-slate-100 px-4 py-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {star.career.seasons.map((season) => {
                        const isBest =
                          season.rank === star.career!.bestRank;
                        return (
                          <div
                            key={season.seasonName}
                            className={cn(
                              "flex items-center justify-between rounded-xl border px-3 py-2 text-xs",
                              isBest
                                ? "border-gold/50 bg-gold/12"
                                : "border-slate-200/80 bg-slate-50/70"
                            )}
                          >
                            <span
                              dir="ltr"
                              className="font-heading font-extrabold text-navy-deep tabular-nums"
                            >
                              {season.seasonName}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <span
                                dir="ltr"
                                className="font-heading font-bold text-slate-500 tabular-nums"
                              >
                                {`${formatInt(season.totalPoints)} ${copy.pointsShort}`}
                              </span>
                              <span
                                dir="ltr"
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 font-heading text-micro font-black tabular-nums",
                                  isBest
                                    ? "bg-gold text-navy-deep"
                                    : season.rank <= 10_000
                                      ? "bg-pitch/20 text-pitch-strong"
                                      : "bg-navy/8 text-navy"
                                )}
                              >
                                {`#${formatInt(season.rank)}`}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </Container>

      {/* Lightweight Player Quick-Inspect Modal */}
      <Dialog
        open={Boolean(selectedPlayer)}
        onOpenChange={(open) => {
          if (!open) setSelectedPlayer(null);
        }}
      >
        <DialogContent
          dir={dirFor(locale)}
          className="grid-cols-1 gap-4 overflow-x-hidden p-5 sm:max-w-sm"
        >
          {selectedPlayer ? (
            <>
              <DialogHeader>
                <DialogTitle className="sr-only">
                  {selectedPlayer.webName}
                </DialogTitle>
                <DialogDescription className="sr-only">
                  {selectedPlayer.teamShortName}
                </DialogDescription>
              </DialogHeader>

              <div className="flex items-center gap-3.5">
                <PlayerImage
                  code={selectedPlayer.code}
                  alt={selectedPlayer.webName}
                  size={110}
                  className="size-16 shrink-0 rounded-2xl bg-navy/8 object-cover object-top"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {selectedPlayer.teamCode ? (
                      <TeamBadge
                        code={selectedPlayer.teamCode}
                        shortName={selectedPlayer.teamShortName}
                        className="size-4.5"
                      />
                    ) : null}
                    <span dir="ltr" className="text-xs font-extrabold text-slate-500">
                      {selectedPlayer.teamShortName}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-navy">
                      {positionLabel(selectedPlayer.positionId, dict)}
                    </span>
                  </div>
                  <h3
                    dir="ltr"
                    className="mt-1 truncate text-start font-heading text-lg font-black text-navy-deep"
                  >
                    {selectedPlayer.webName}
                  </h3>
                  <p className="text-micro font-bold text-slate-500">
                    {selectedPlayer.isCaptain
                      ? isTripleCapActive
                        ? copy.roleTripleCaptain
                        : copy.roleCaptain
                      : selectedPlayer.isVice
                        ? copy.roleVice
                        : selectedPlayer.slotPosition <= 11
                          ? copy.roleStarter
                          : copy.roleBench}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-slate-50 p-3">
                <div className="text-center">
                  <span className="block text-chip-gw font-bold text-slate-500">
                    {copy.playerRawPoints}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading text-xl font-black text-navy-deep tabular-nums"
                  >
                    {selectedPlayer.rawPoints}
                  </span>
                </div>
                <div className="text-center">
                  <span className="block text-chip-gw font-bold text-slate-500">
                    {copy.playerCountedPoints}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading text-xl font-black text-pitch-strong tabular-nums"
                  >
                    {selectedPlayer.displayPoints}
                  </span>
                </div>
              </div>

              <Link
                href={localePath(
                  locale,
                  `/players?q=${encodeURIComponent(selectedPlayer.webName)}`
                )}
                className="btn-tactile-navy inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold text-white"
              >
                <span>{copy.openPlayerProfileBtn}</span>
                <ExternalLink aria-hidden="true" className="size-3.5 text-pitch" />
              </Link>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 2x Retina Team PNG Save & Share Modal */}
      {activeGw ? (
        <SaveExclusiveTeamDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          star={star}
          gw={activeGw}
          locale={locale}
        />
      ) : null}
    </div>
  );
}
