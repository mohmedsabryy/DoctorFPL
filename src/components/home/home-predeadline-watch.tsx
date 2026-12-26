"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/container";
import { HomePressWidget } from "@/components/home/home-press-widget";
import {
  DualRefereeCardsIcon,
  YellowCardIcon,
  YellowCardMeter,
} from "@/components/injuries/referee-card-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  HomeLineupClubPreview,
  HomeLineupStarterSlot,
  HomePreDeadlineCardRiskItem,
  HomePreDeadlineInjuryItem,
  HomePreDeadlinePayload,
  HomePressPreviewItem,
} from "@/lib/homepage-config";
import { getRealFormationSpec } from "@/lib/lineups-formations";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { availabilityKind } from "@/lib/player-badges";
import { formatPlayerDisplayName } from "@/lib/player-names";
import { parsePlayerInjury } from "@/lib/player-news";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

type InjuriesTabKey = "flags" | "cards";

/** Bespoke compact football tactical pitch icon for the Lineups header badge. */
function LineupsPitchIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <rect
        x="2.5"
        y="3.5"
        width="15"
        height="13"
        rx="2"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.25"
      />
      <line
        x1="10"
        y1="3.5"
        x2="10"
        y2="16.5"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      <circle
        cx="5.5"
        cy="10"
        r="1.35"
        fill="currentColor"
        className="text-sky-bright"
      />
      <circle
        cx="9.2"
        cy="6.8"
        r="1.25"
        fill="currentColor"
        className="text-pitch"
      />
      <circle
        cx="9.2"
        cy="13.2"
        r="1.25"
        fill="currentColor"
        className="text-pitch"
      />
      <circle
        cx="14.2"
        cy="10"
        r="1.45"
        fill="currentColor"
        className="text-gold"
      />
    </svg>
  );
}

/** Subtle half-pitch markings framing GK at top & attackers toward center circle. */
function MiniPitchLinesSvg() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 320"
      preserveAspectRatio="none"
      fill="none"
      className="pointer-events-none absolute inset-0 size-full opacity-22"
    >
      <rect
        x="4"
        y="2"
        width="392"
        height="316"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      <rect
        x="96"
        y="2"
        width="208"
        height="64"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      <rect
        x="148"
        y="2"
        width="104"
        height="26"
        stroke="currentColor"
        strokeWidth="1.35"
        className="text-white"
      />
      <path
        d="M 162 66 A 38 38 0 0 0 238 66"
        stroke="currentColor"
        strokeWidth="1.35"
        className="text-white"
      />
      <path
        d="M 136 318 A 64 64 0 0 1 264 318"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      <circle
        cx="200"
        cy="314"
        r="2.5"
        fill="currentColor"
        className="text-pitch"
      />
    </svg>
  );
}

function resolveStarterFlag(starter: HomeLineupStarterSlot): {
  tone: "doubt" | "out";
  label: string;
} | null {
  const kind = availabilityKind(starter.status);
  if (kind === "injured" || kind === "suspended" || kind === "unavailable") {
    return { tone: "out", label: "!" };
  }
  if (
    kind === "doubtful" ||
    (starter.chanceOfPlaying !== null &&
      starter.chanceOfPlaying > 0 &&
      starter.chanceOfPlaying < 100)
  ) {
    const pct =
      starter.chanceOfPlaying !== null &&
      starter.chanceOfPlaying > 0 &&
      starter.chanceOfPlaying < 100
        ? `${starter.chanceOfPlaying}%`
        : "!";
    return { tone: "doubt", label: pct };
  }
  return null;
}

function resolvePitchRowGridClass(count: number): string {
  switch (count) {
    case 1:
      return "grid-cols-1 max-w-28 mx-auto";
    case 2:
      return "grid-cols-2 max-w-60 mx-auto";
    case 3:
      return "grid-cols-3 max-w-sm mx-auto";
    case 5:
      return "grid-cols-5";
    default:
      return "grid-cols-4";
  }
}

function HomeLineupsCard({
  locale,
  lineups,
}: {
  locale: Locale;
  lineups: HomePreDeadlinePayload["lineups"];
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  // Curate top 3 marquee clubs on Homepage + "+17 Clubs →" portal pill into /lineups
  const featuredClubs = lineups.clubPreviews.slice(0, 3);
  const remainingClubs = Math.max(
    1,
    (lineups.totalClubs || 20) - featuredClubs.length
  );
  const [selectedIndex, setSelectedIndex] = useState(0);

  const active: HomeLineupClubPreview | null =
    featuredClubs[selectedIndex] ?? featuredClubs[0] ?? null;

  const activeFormation = useMemo(
    () => (active ? getRealFormationSpec(active.formation) : null),
    [active]
  );

  const starterBySlot = useMemo(() => {
    const map = new Map<number, HomeLineupStarterSlot>();
    if (!active) return map;
    for (const s of active.starters) {
      map.set(s.slot, s);
    }
    return map;
  }, [active]);

  const activeVisual = active ? getClubManagerVisual(active.shortName) : null;
  const activeClubName = active
    ? clubDisplayName(
        {
          name: active.nameEn,
          shortName: active.shortName,
          nameAr: active.nameAr,
        },
        locale,
        dict
      )
    : "";

  return (
    <div className="home-v5-surface overflow-hidden rounded-2xl lg:flex lg:h-full lg:flex-col">
      {/* Branded Pitch-Navy Section Header */}
      <div className="home-card-hdr-lineups flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 ring-1 ring-white/15">
            <LineupsPitchIcon className="size-4.5" />
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="home-display-title text-sm leading-tight text-white sm:text-base">
              {v5.lineupsTitle}
            </h2>
            {lineups.gameweekId !== null ? (
              <span className="shrink-0 rounded-full bg-pitch/18 px-2 py-0.5 text-chart-axis font-bold tabular-nums text-pitch">
                {format(v5.pressGwPill, { gw: lineups.gameweekId })}
              </span>
            ) : null}
          </div>
        </div>

        <Link
          href={localePath(locale, "/lineups")}
          className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-pitch transition-colors hover:text-white"
        >
          <span>{v5.lineupsViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-5 lg:flex lg:flex-1 lg:flex-col">
        {active && activeFormation ? (
          <>
            {/* 3 Curated Marquee Clubs + "+17 Clubs →" Portal Pill */}
            <div
              role="tablist"
              aria-label={v5.lineupsTitle}
              className="flex flex-wrap items-center gap-1.5"
            >
              {featuredClubs.map((club, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={club.teamId}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedIndex(idx)}
                    className={cn(
                      "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-micro font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                      isSelected
                        ? "bg-navy text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900"
                    )}
                  >
                    <TeamBadge
                      code={club.teamCode}
                      shortName={club.shortName}
                      className="size-4 shrink-0"
                    />
                    <span dir="ltr">{club.shortName}</span>
                  </button>
                );
              })}

              <Link
                href={localePath(locale, "/lineups")}
                className="home-more-club-pill group inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-micro font-extrabold focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
              >
                <span>
                  {format(v5.lineupsMoreClubsPill, { count: remainingClubs })}
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                />
              </Link>
            </div>

            {/* Club-Colored Header + Live 11-Starter Tactical Pitch */}
            <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200/90 shadow-xs lg:flex lg:flex-1 lg:flex-col">
              <div
                className={cn(
                  "flex items-center justify-between gap-2 px-3.5 py-2 text-white sm:px-4",
                  activeVisual?.gradientClass ?? "bg-navy"
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <TeamBadge
                    code={active.teamCode}
                    shortName={active.shortName}
                    className="size-5.5 shrink-0"
                  />
                  <span className="truncate text-xs font-bold text-white sm:text-sm">
                    {activeClubName}
                  </span>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-md bg-white/15 px-1.5 py-0.5 text-chart-axis font-extrabold tabular-nums text-white"
                  >
                    {active.formation}
                  </span>
                </div>

                {active.nextOpponentShort ? (
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-lg bg-white px-2 py-0.5 text-micro font-extrabold tabular-nums text-navy shadow-xs"
                  >
                    {`${active.nextOpponentShort} (${active.nextIsHome ? v5.venueHome : v5.venueAway})`}
                  </span>
                ) : null}
              </div>

              {/* 11-Man Tactical Pitch Surface */}
              <div
                dir="ltr"
                className="lineup-pitch-stage home-lineup-mini-pitch relative flex flex-col justify-between gap-2.5 px-2 py-3 sm:gap-3 sm:px-4 sm:py-3.5 lg:flex-1 lg:justify-around lg:px-3 lg:py-4"
              >
                <MiniPitchLinesSvg />

                {activeFormation.rows.map((row) => {
                  const isWideRow = row.slots.length >= 5;
                  return (
                    <div
                      key={row.rowIndex}
                      className={cn(
                        "relative z-10 grid w-full items-start gap-1 sm:gap-2",
                        resolvePitchRowGridClass(row.slots.length)
                      )}
                    >
                      {row.slots.map((slotSpec) => {
                        const starter = starterBySlot.get(slotSpec.slot);
                        if (!starter) {
                          return (
                            <div
                              key={slotSpec.slot}
                              className="flex flex-col items-center opacity-40"
                            >
                              <div className="size-8 rounded-full border border-dashed border-white/40 sm:size-9.5" />
                            </div>
                          );
                        }

                        const flag = resolveStarterFlag(starter);
                        const shortName = formatPitchDisplayName(
                          starter.webName,
                          "en"
                        ).label;

                        return (
                          <div
                            key={slotSpec.slot}
                            className="relative flex min-w-0 flex-col items-center"
                          >
                            <div className="relative">
                              <PlayerImage
                                code={starter.code}
                                alt={starter.webName}
                                size={40}
                                className={cn(
                                  "rounded-full ring-2 ring-white/55 shadow-sm",
                                  isWideRow
                                    ? "size-7.5 sm:size-9.5"
                                    : "size-8.5 sm:size-10"
                                )}
                              />
                              {flag ? (
                                <span
                                  className={cn(
                                    "pointer-events-none absolute -top-1 -end-1.5 z-20 inline-flex min-w-4 items-center justify-center rounded-full px-1 py-0.5 text-chip-gw leading-none font-black tabular-nums",
                                    flag.tone === "doubt"
                                      ? "lineup-flag-doubt"
                                      : "lineup-flag-out"
                                  )}
                                >
                                  {flag.label}
                                </span>
                              ) : null}
                            </div>

                            <span className="home-lineup-nameplate mt-1 max-w-full truncate rounded-md px-1.5 py-0.5 text-center text-chip-gw leading-none font-bold text-white sm:text-chart-axis">
                              {shortName}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Teaser Strip (Single Line on Mobile & Desktop) */}
            <Link
              href={localePath(
                locale,
                `/lineups?club=${encodeURIComponent(active.shortName)}`
              )}
              className="home-teaser-strip group mt-3 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
            >
              <span className="min-w-0 truncate text-micro font-bold whitespace-nowrap text-slate-700 transition-colors group-hover:text-navy sm:text-xs">
                {v5.lineupsOpenClubCta}
              </span>
              <ArrowRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              />
            </Link>
          </>
        ) : (
          <div className="rounded-xl bg-slate-50 p-8 text-center">
            <p className="text-xs font-medium text-slate-600">
              {v5.lineupsEmpty}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function resolveInjuryStatusPill(
  player: HomePreDeadlineInjuryItem,
  injCopy: Dictionary["injuries"]
): { label: string; className: string } {
  if (player.category === "suspended") {
    return { label: injCopy.statusSuspended, className: "inj-pill-suspended" };
  }
  if (player.category === "injured") {
    return { label: injCopy.statusInjured, className: "inj-pill-injured" };
  }
  if (
    player.chanceOfPlaying !== null &&
    player.chanceOfPlaying > 0 &&
    player.chanceOfPlaying < 100
  ) {
    return {
      label: format(injCopy.chancePill, { pct: player.chanceOfPlaying }),
      className: "inj-pill-doubtful",
    };
  }
  return { label: injCopy.statusDoubtful, className: "inj-pill-doubtful" };
}

function resolveCardRiskBadge(
  player: HomePreDeadlineCardRiskItem,
  injCopy: Dictionary["injuries"]
): { label: string; className: string } {
  if (player.riskTier === "suspended") {
    return { label: injCopy.riskSuspended, className: "inj-pill-suspended" };
  }
  if (player.riskTier === "one_away") {
    return { label: injCopy.riskOneAway, className: "inj-pill-one-away" };
  }
  return { label: injCopy.riskTwoAway, className: "inj-pill-two-away" };
}

function FlaggedPlayerRow({
  locale,
  player,
}: {
  locale: Locale;
  player: HomePreDeadlineInjuryItem;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const displayName = formatPlayerDisplayName(player, locale);
  const pill = resolveInjuryStatusPill(player, dict.injuries);
  const parsed = parsePlayerInjury({
    news: player.news,
    newsAr: player.newsAr,
    availability: availabilityKind(player.status),
    chanceOfPlaying: player.chanceOfPlaying,
    locale,
    dictionary: dict,
  });
  const parsedDetail = parsed
    ? [parsed.reasonText, parsed.returnText].filter(Boolean).join(" · ")
    : "";
  const detailLine =
    parsedDetail ||
    (locale === "ar" ? player.newsAr || player.news : player.news || player.newsAr) ||
    v5.injFallbackDetail;

  return (
    <Link
      href={localePath(locale, "/injuries")}
      className="group -mx-1.5 flex items-center gap-2.5 rounded-xl px-1.5 py-2.5 transition-colors hover:bg-slate-50/90 lg:py-2 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
    >
      <PlayerImage
        code={player.code}
        alt=""
        size={40}
        className="size-9 shrink-0 rounded-full ring-1 ring-slate-200 sm:size-10"
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
            {displayName}
          </span>
          <TeamBadge
            code={player.teamCode}
            shortName={player.teamShort}
            className="size-3.5 shrink-0"
          />
          <span
            dir="ltr"
            className="shrink-0 text-chart-axis font-semibold text-slate-500"
          >
            {player.teamShort}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            {"·" /* i18n-exempt: typographic metadata separator */}
          </span>
          <span
            dir="ltr"
            className="shrink-0 text-chart-axis font-semibold tabular-nums text-slate-500"
          >
            {format(v5.expPctValue, {
              pct: player.selectedByPercent.toFixed(1),
            })}
          </span>
        </div>

        <p className="mt-0.5 line-clamp-1 text-micro text-slate-500">
          {detailLine}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1">
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-md px-2 py-0.5 text-chart-axis leading-none font-extrabold whitespace-nowrap tabular-nums",
            pill.className
          )}
        >
          {pill.label}
        </span>

        {player.expectedReturnGw !== null ? (
          <span className="text-chart-axis leading-none font-semibold tabular-nums text-slate-500">
            {format(v5.injReturnGwShort, { gw: player.expectedReturnGw })}
          </span>
        ) : null}
      </div>
    </Link>
  );
}

function CardRiskPlayerRow({
  locale,
  player,
}: {
  locale: Locale;
  player: HomePreDeadlineCardRiskItem;
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;
  const displayName = formatPlayerDisplayName(player, locale);
  const badge = resolveCardRiskBadge(player, dict.injuries);
  const isOneAway = player.riskTier === "one_away";

  return (
    <Link
      href={localePath(locale, "/injuries")}
      className="group -mx-1.5 flex items-center gap-2.5 rounded-xl px-1.5 py-2.5 transition-colors hover:bg-slate-50/90 lg:py-2 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
    >
      <PlayerImage
        code={player.code}
        alt=""
        size={40}
        className="size-9 shrink-0 rounded-full ring-1 ring-slate-200 sm:size-10"
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
            {displayName}
          </span>
          <TeamBadge
            code={player.teamCode}
            shortName={player.teamShort}
            className="size-3.5 shrink-0"
          />
          <span
            dir="ltr"
            className="shrink-0 text-chart-axis font-semibold text-slate-500"
          >
            {player.teamShort}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            {"·" /* i18n-exempt: typographic metadata separator */}
          </span>
          <span
            dir="ltr"
            className="shrink-0 text-chart-axis font-semibold tabular-nums text-slate-500"
          >
            {format(v5.expPctValue, {
              pct: player.selectedByPercent.toFixed(1),
            })}
          </span>
        </div>

        <div className="mt-1 flex items-center gap-2">
          <YellowCardMeter
            yellowCards={player.yellowCards}
            activeThreshold={player.activeThreshold}
            isOneAway={isOneAway}
            compact
          />
          <span
            dir="ltr"
            className="text-chart-axis font-bold tabular-nums text-slate-500"
          >
            {format(v5.injYellowRatio, {
              count: player.yellowCards,
              limit: player.activeThreshold,
            })}
          </span>
        </div>
      </div>

      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md px-2 py-1 text-chart-axis leading-none font-extrabold whitespace-nowrap",
          badge.className
        )}
      >
        {badge.label}
      </span>
    </Link>
  );
}

function HomeInjuriesWatchCard({
  locale,
  injuries,
  expandOnDesktop = false,
}: {
  locale: Locale;
  injuries: HomePreDeadlinePayload["injuries"];
  expandOnDesktop?: boolean;
}) {
  const v5 = getDictionary(locale).home.v5;
  const defaultTab: InjuriesTabKey =
    injuries.flaggedPlayers.length === 0 && injuries.cardRiskPlayers.length > 0
      ? "cards"
      : "flags";
  const [activeTab, setActiveTab] = useState<InjuriesTabKey>(defaultTab);
  const isFlagsTab = activeTab === "flags";

  // Curated Top 4 rows (or 6 on desktop only when Press Conferences are absent)
  const visibleFlags = injuries.flaggedPlayers.slice(0, expandOnDesktop ? 6 : 4);
  const visibleCards = injuries.cardRiskPlayers.slice(0, expandOnDesktop ? 6 : 4);
  const remainingFlags = Math.max(0, injuries.flaggedCount - 4);
  const remainingCards = Math.max(0, injuries.oneAwayCount - 4);

  return (
    <div className="home-v5-surface overflow-hidden rounded-2xl lg:flex lg:h-full lg:flex-col">
      {/* Branded Crimson-Navy Section Header */}
      <div className="home-card-hdr-injuries flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 ring-1 ring-white/15">
            <DualRefereeCardsIcon className="size-4.5" />
          </span>
          <h2 className="home-display-title text-sm leading-tight text-white sm:text-base">
            {v5.injTitle}
          </h2>
        </div>

        <Link
          href={localePath(locale, "/injuries")}
          className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-gold transition-colors hover:text-white"
        >
          <span>{v5.injViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-5 lg:flex lg:flex-1 lg:flex-col">
        {/* Zero-Overflow 2-Tab Switcher (Never Clips Even on 340px Mobile) */}
        <div
          role="tablist"
          aria-label={v5.injTitle}
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isFlagsTab}
            onClick={() => setActiveTab("flags")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
              isFlagsTab
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <span>{v5.injTabFlags}</span>
            {injuries.flaggedCount > 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                  isFlagsTab
                    ? "bg-white/15 text-white"
                    : "bg-white text-slate-700"
                )}
              >
                {injuries.flaggedCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isFlagsTab}
            onClick={() => setActiveTab("cards")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
              !isFlagsTab
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <YellowCardIcon className="size-3 shrink-0" />
            <span>{v5.injTabCards}</span>
            {injuries.oneAwayCount > 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                  !isFlagsTab
                    ? "bg-gold/25 text-gold"
                    : "bg-white text-slate-700"
                )}
              >
                {injuries.oneAwayCount}
              </span>
            ) : null}
          </button>
        </div>

        {/* Curated Top 4 Rows (Rows 5-6 desktop-only when Press Conferences absent) */}
        {isFlagsTab ? (
          visibleFlags.length > 0 ? (
            <div className="mt-2 divide-y divide-slate-100">
              {visibleFlags.map((player, idx) => (
                <div
                  key={player.id}
                  className={cn(idx >= 4 && "hidden lg:block")}
                >
                  <FlaggedPlayerRow locale={locale} player={player} />
                </div>
              ))}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              {v5.injEmptyFlags}
            </p>
          )
        ) : visibleCards.length > 0 ? (
          <div className="mt-2 divide-y divide-slate-100">
            {visibleCards.map((player, idx) => (
              <div
                key={player.id}
                className={cn(idx >= 4 && "hidden lg:block")}
              >
                <CardRiskPlayerRow locale={locale} player={player} />
              </div>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-xs text-slate-500">
            {v5.injEmptyCards}
          </p>
        )}

        {/* Dynamic Remaining Count Teaser + Personal Squad Scan Hook */}
        <div className="lg:mt-auto">
          {isFlagsTab && remainingFlags > 0 ? (
            <Link
              href={localePath(locale, "/injuries")}
              className="mt-2.5 block text-center text-micro font-semibold text-sky-strong transition-colors hover:text-navy"
            >
              {format(v5.injTeaserMoreFlags, { count: remainingFlags })}
            </Link>
          ) : null}

          {!isFlagsTab && remainingCards > 0 ? (
            <Link
              href={localePath(locale, "/injuries")}
              className="mt-2.5 block text-center text-micro font-semibold text-sky-strong transition-colors hover:text-navy"
            >
              {format(v5.injTeaserMoreCards, { count: remainingCards })}
            </Link>
          ) : null}

          <Link
            href={localePath(locale, "/injuries")}
            className="home-teaser-strip group mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
          >
            <span className="min-w-0 truncate text-micro font-bold whitespace-nowrap text-slate-700 transition-colors group-hover:text-navy sm:text-xs">
              {v5.injFooterCta}
            </span>
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-danger transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Chapter 3 — Pre-Deadline Matchday Watch (`bg-slate-100/80` distinct band):
 * - Mobile (`< lg`): 100% preserved vertical stack (Predicted Lineups -> Injuries & Cards)
 * - Desktop (`>= lg`): Balanced 5 + 7 Pre-Deadline Trio (`lg:items-stretch lg:gap-6`):
 *   - Start (`5 cols`): Tight, properly proportioned Predicted Lineups tactical pitch
 *   - End (`7 cols`): Compact horizontal Press Conferences + Injuries & Cards stacked
 *     to match the pitch height cleanly with zero dead whitespace.
 */
export function HomePreDeadlineWatchSection({
  initialLocale,
  data,
  pressItems = [],
  displayGw,
}: {
  initialLocale: Locale;
  data: HomePreDeadlinePayload;
  pressItems?: HomePressPreviewItem[];
  displayGw?: number;
}) {
  const locale = useActiveLocale(initialLocale);
  const v5 = getDictionary(locale).home.v5;

  const hasLineups = data.lineups.clubPreviews.length > 0;
  const hasInjuries =
    data.injuries.flaggedPlayers.length > 0 ||
    data.injuries.cardRiskPlayers.length > 0;
  const hasPress = pressItems.length > 0;
  const resolvedGw = displayGw ?? data.lineups.gameweekId ?? 1;

  if (!hasLineups && !hasInjuries) return null;

  return (
    <section
      aria-label={v5.preDeadlineAria}
      className="bg-slate-100/80 py-7 sm:py-9 lg:py-10"
    >
      <Container>
        {/* Crisp Chapter Divider Header */}
        <div className="mb-4 sm:mb-5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-5 w-1 shrink-0 rounded-full bg-sky-strong"
            />
            <h2 className="home-display-title text-base text-slate-900 sm:text-xl">
              {v5.preDeadlineChapterTitle}
            </h2>
          </div>
          <p className="mt-1 ps-3.5 text-xs text-slate-500 sm:text-sm">
            {v5.preDeadlineChapterSub}
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-6">
          <div className="min-w-0 lg:col-span-5">
            <HomeLineupsCard locale={locale} lineups={data.lineups} />
          </div>

          <div className="flex min-w-0 flex-col gap-5 lg:col-span-7">
            {hasPress ? (
              <div className="hidden lg:block">
                <HomePressWidget
                  locale={locale}
                  pressItems={pressItems}
                  displayGw={resolvedGw}
                  desktopSplit
                />
              </div>
            ) : null}

            <div className="min-w-0 lg:flex-1">
              <HomeInjuriesWatchCard
                locale={locale}
                injuries={data.injuries}
                expandOnDesktop={!hasPress}
              />
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

/** Zero-CLS Suspense Skeleton mirroring the Chapter 3 `bg-slate-100/80` band. */
export function HomePreDeadlineWatchSkeleton() {
  return (
    <section
      aria-hidden="true"
      className="bg-slate-100/80 py-7 sm:py-9 lg:py-10"
    >
      <Container>
        <div className="mb-4 sm:mb-5">
          <div className="h-6 w-44 animate-pulse rounded-md bg-slate-200" />
          <div className="mt-1.5 h-4 w-68 animate-pulse rounded bg-slate-200/70" />
        </div>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-6">
          <div className="home-v5-surface overflow-hidden rounded-2xl lg:col-span-5">
            <div className="h-14 animate-pulse bg-slate-200" />
            <div className="p-4 sm:p-5">
              <div className="h-72 animate-pulse rounded-2xl bg-slate-200/75 lg:h-96" />
            </div>
          </div>

          <div className="flex flex-col gap-5 lg:col-span-7">
            <div className="home-v5-surface hidden overflow-hidden rounded-2xl lg:block">
              <div className="h-12 animate-pulse bg-slate-200" />
              <div className="h-36 animate-pulse bg-slate-100/70 p-4" />
            </div>

            <div className="home-v5-surface overflow-hidden rounded-2xl lg:flex-1">
              <div className="h-14 animate-pulse bg-slate-200" />
              <div className="space-y-3 p-4 sm:p-5">
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-12 animate-pulse rounded-xl bg-slate-100/80"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
