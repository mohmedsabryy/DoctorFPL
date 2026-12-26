"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { resolveProbabilityTier } from "@/lib/expected-data-engine";
import type { ExpectedProbTier } from "@/lib/expected-data-types";
import type {
  HomeDataPulsePayload,
  HomeExpectedPlayerItem,
  HomePriceMoverPulseItem,
} from "@/lib/homepage-config";
import { formatPlayerDisplayName } from "@/lib/player-names";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { cn } from "@/lib/utils";

type ExpectedTabKey = "cleanSheet" | "goalThreat" | "differentials";
type PriceTabKey = "risers" | "fallers";

function softFdrClass(difficulty: number | null): string {
  switch (difficulty) {
    case 1:
      return "home-fdr-soft-1";
    case 2:
      return "home-fdr-soft-2";
    case 4:
      return "home-fdr-soft-4";
    case 5:
      return "home-fdr-soft-5";
    default:
      return "home-fdr-soft-3";
  }
}

function cleanSheetTier(pct: number): ExpectedProbTier {
  return resolveProbabilityTier(pct / 100, "cleanSheet");
}

function goalProbTier(pct: number): ExpectedProbTier {
  return resolveProbabilityTier(pct / 100, "goalProb");
}

function tierBarClass(tier: ExpectedProbTier): string {
  switch (tier) {
    case "elite":
      return "exp-bar-elite";
    case "strong":
      return "exp-bar-strong";
    case "mid":
      return "exp-bar-mid";
    default:
      return "exp-bar-low";
  }
}

function tierValueClass(tier: ExpectedProbTier): string {
  switch (tier) {
    case "elite":
      return "text-pitch-strong";
    case "strong":
      return "text-sky-strong";
    case "mid":
      return "text-gold-strong";
    default:
      return "text-slate-700";
  }
}

/** Bespoke crisp 3-bar probability chart icon (zero medical symbols). */
function ExpectedBarsIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <rect
        x="3"
        y="4.25"
        width="14"
        height="2.6"
        rx="1.3"
        fill="currentColor"
        className="text-pitch"
      />
      <rect
        x="3"
        y="8.7"
        width="10.5"
        height="2.6"
        rx="1.3"
        fill="currentColor"
        className="text-sky-bright"
      />
      <rect
        x="3"
        y="13.15"
        width="7"
        height="2.6"
        rx="1.3"
        fill="currentColor"
        className="text-white"
      />
    </svg>
  );
}

/** Bespoke crisp rising/falling market tick icon for Price Changes. */
function PriceRadarIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={className}
    >
      <path
        d="M6.75 4.25L10.5 9.25H3L6.75 4.25Z"
        fill="currentColor"
        className="text-pitch"
      />
      <path
        d="M13.25 15.75L9.5 10.75H17L13.25 15.75Z"
        fill="currentColor"
        className="text-danger-soft"
      />
    </svg>
  );
}

function ExpectedPlayerRow({
  locale,
  index,
  player,
  scaleMax,
  showOwnership,
}: {
  locale: Locale;
  index: number;
  player: HomeExpectedPlayerItem;
  scaleMax: number;
  showOwnership: boolean;
}) {
  const v5 = getDictionary(locale).home.v5;
  const tier = goalProbTier(player.goalPct);
  const fillWidth = Math.min(
    100,
    Math.max(12, Math.round((player.goalPct / Math.max(scaleMax, 35)) * 100))
  );
  const displayName = formatPlayerDisplayName(player, locale);

  return (
    <Link
      href={localePath(locale, "/expected-data?tab=players")}
      className="group -mx-1.5 block rounded-xl px-1.5 py-2.5 transition-colors hover:bg-slate-50/90 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
    >
      <div className="flex items-center gap-2.5 sm:gap-3">
        <span className="w-4 shrink-0 text-center text-micro font-bold tabular-nums text-slate-400">
          {index + 1}
        </span>

        <PlayerImage
          code={player.code}
          alt=""
          size={40}
          className="size-9 shrink-0 rounded-full ring-1 ring-slate-200 sm:size-10"
        />

        <div className="min-w-0 flex-1">
          <span className="block truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
            {displayName}
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-micro text-slate-500">
            <span className="inline-flex items-center gap-1">
              <TeamBadge
                code={player.teamCode}
                shortName={player.teamShort}
                className="size-3.5 shrink-0"
              />
              <span dir="ltr" className="font-semibold">
                {player.teamShort}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-400">
              {"·" /* i18n-exempt: typographic metadata separator */}
            </span>
            <span dir="ltr" className="font-medium tabular-nums">
              {formatTenthsPrice(player.nowCost)}
            </span>
            {showOwnership ? (
              <>
                <span aria-hidden="true" className="text-slate-400">
                  {"·" /* i18n-exempt: typographic metadata separator */}
                </span>
                <span className="font-bold tabular-nums text-sky-strong">
                  {format(v5.expOwnShort, {
                    own: player.selectedByPercent.toFixed(1),
                  })}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {player.opponentShort ? (
          <span
            dir="ltr"
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-md px-2 py-0.5 text-micro font-bold tabular-nums",
              softFdrClass(player.difficulty)
            )}
          >
            {`${player.opponentShort} (${player.isHome ? v5.venueHome : v5.venueAway})`}
          </span>
        ) : null}

        <div className="hidden w-24 shrink-0 sm:block md:w-28">
          <div className="exp-bar-track home-pulse-bar-track">
            <div
              className={cn("exp-bar-fill", tierBarClass(tier))}
              style={{ width: `${fillWidth}%` }}
            />
          </div>
        </div>

        <div className="w-12 shrink-0 text-end sm:w-14">
          <span
            dir="ltr"
            className={cn(
              "block text-xs leading-tight font-extrabold tabular-nums sm:text-sm",
              tierValueClass(tier)
            )}
          >
            {format(v5.expPctValue, { pct: player.goalPct })}
          </span>
          {player.xPts !== null ? (
            <span
              dir="ltr"
              className="mt-0.5 block text-chart-axis leading-none font-semibold tabular-nums text-slate-500"
            >
              {format(v5.expXptsShort, { xpts: player.xPts.toFixed(1) })}
            </span>
          ) : null}
        </div>
      </div>

      {/* Sleek Mobile Probability Bar */}
      <div className="mt-2 ps-6.5 sm:hidden">
        <div className="exp-bar-track home-pulse-bar-track">
          <div
            className={cn("exp-bar-fill", tierBarClass(tier))}
            style={{ width: `${fillWidth}%` }}
          />
        </div>
      </div>
    </Link>
  );
}

function HomeExpectedDataCard({
  locale,
  expectedData,
}: {
  locale: Locale;
  expectedData: HomeDataPulsePayload["expectedData"];
}) {
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;

  const [activeTab, setActiveTab] = useState<ExpectedTabKey>("cleanSheet");
  const isCleanSheetTab = activeTab === "cleanSheet";
  const isGoalThreatTab = activeTab === "goalThreat";
  const isDifferentialsTab = activeTab === "differentials";

  const activeGw = isCleanSheetTab
    ? expectedData.gameweekId
    : (expectedData.playerPropsGameweekId ?? expectedData.gameweekId);

  const expectedHref = isCleanSheetTab
    ? "/expected-data?tab=teams"
    : "/expected-data?tab=players";

  // Curated Top 3 previews keep mobile crisp and naturally drive taps into /expected-data
  const topCleanSheets = expectedData.cleanSheets.slice(0, 3);
  const topScorers = expectedData.topScorers.slice(0, 3);
  const topDifferentials = expectedData.differentials.slice(0, 3);

  const cleanSheetScaleMax = useMemo(() => {
    const top = topCleanSheets[0]?.cleanSheetPct ?? 50;
    return Math.max(52, Math.round(top * 1.12));
  }, [topCleanSheets]);

  const goalScaleMax = useMemo(() => {
    const top = topScorers[0]?.goalPct ?? 55;
    return Math.max(50, Math.round(top * 1.12));
  }, [topScorers]);

  const diffScaleMax = useMemo(() => {
    const top = topDifferentials[0]?.goalPct ?? 45;
    return Math.max(40, Math.round(top * 1.15));
  }, [topDifferentials]);

  const tabs: Array<{ key: ExpectedTabKey; label: string }> = [
    { key: "cleanSheet", label: v5.expTabCleanSheet },
    { key: "goalThreat", label: v5.expTabGoalThreat },
    { key: "differentials", label: v5.expTabDifferentials },
  ];

  const activeTeaserText = isCleanSheetTab
    ? v5.expTeaserCleanSheet
    : isGoalThreatTab
      ? v5.expTeaserGoalThreat
      : v5.expTeaserDifferentials;

  return (
    <div className="home-v5-surface overflow-hidden rounded-2xl lg:flex lg:h-full lg:flex-col">
      {/* Branded Deep Teal-Navy Section Header */}
      <div className="home-card-hdr-expected flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 ring-1 ring-white/15">
            <ExpectedBarsIcon className="size-4.5" />
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="home-display-title text-sm leading-tight text-white sm:text-base">
              {v5.expTitle}
            </h2>
            {activeGw !== null ? (
              <span className="shrink-0 rounded-full bg-pitch/18 px-2 py-0.5 text-chart-axis font-bold tabular-nums text-pitch">
                {format(v5.pressGwPill, { gw: activeGw })}
              </span>
            ) : null}
          </div>
        </div>

        <Link
          href={localePath(locale, expectedHref)}
          className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-pitch transition-colors hover:text-white"
        >
          <span>{v5.expViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-5 lg:flex lg:flex-1 lg:flex-col">
        {/* Zero-Overflow 3-Pill Filter Row (Fits Cleanly on 360px Mobile) */}
        <div
          role="tablist"
          aria-label={v5.expTitle}
          className="mb-2.5 flex flex-wrap items-center gap-1.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "shrink-0 cursor-pointer rounded-full px-2.5 py-1.5 text-micro font-semibold transition-colors sm:px-3.5 sm:text-xs focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: Clean Sheet % (Top 3 Curated Clubs) */}
        {isCleanSheetTab ? (
          topCleanSheets.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {topCleanSheets.map((club, idx) => {
                const clubName = clubDisplayName(
                  {
                    name: club.nameEn,
                    shortName: club.shortName,
                    nameAr: club.nameAr,
                  },
                  locale,
                  dict
                );
                const tier = cleanSheetTier(club.cleanSheetPct);
                const fillWidth = Math.min(
                  100,
                  Math.max(
                    14,
                    Math.round((club.cleanSheetPct / cleanSheetScaleMax) * 100)
                  )
                );

                return (
                  <Link
                    key={club.teamId}
                    href={localePath(locale, "/expected-data?tab=teams")}
                    className="group -mx-1.5 block rounded-xl px-1.5 py-2.5 transition-colors hover:bg-slate-50/90 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <span className="w-4 shrink-0 text-center text-micro font-bold tabular-nums text-slate-400">
                        {idx + 1}
                      </span>

                      <TeamBadge
                        code={club.code}
                        shortName={club.shortName}
                        className="size-7 shrink-0 sm:size-8"
                      />

                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
                          {clubName}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 hidden text-chart-axis font-medium tabular-nums text-slate-500 sm:inline-block"
                        >
                          {format(v5.expTeamXgMeta, {
                            xg: club.expectedGoals.toFixed(2),
                          })}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {club.isDouble ? (
                          <span className="rounded bg-navy px-1.5 py-0.5 text-chart-axis font-extrabold text-pitch">
                            {v5.expDgwTag}
                          </span>
                        ) : null}
                        {club.opponentShort ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "inline-flex items-center justify-center rounded-md px-2 py-0.5 text-micro font-bold tabular-nums",
                              softFdrClass(club.difficulty)
                            )}
                          >
                            {`${club.opponentShort} (${club.isHome ? v5.venueHome : v5.venueAway})`}
                          </span>
                        ) : null}
                      </div>

                      <div className="hidden w-28 shrink-0 sm:block md:w-32">
                        <div className="exp-bar-track home-pulse-bar-track">
                          <div
                            className={cn("exp-bar-fill", tierBarClass(tier))}
                            style={{ width: `${fillWidth}%` }}
                          />
                        </div>
                      </div>

                      <span
                        dir="ltr"
                        className={cn(
                          "w-11 shrink-0 text-end text-xs font-extrabold tabular-nums sm:w-12 sm:text-sm",
                          tierValueClass(tier)
                        )}
                      >
                        {format(v5.expPctValue, { pct: club.cleanSheetPct })}
                      </span>
                    </div>

                    {/* Sleek Mobile Probability Bar */}
                    <div className="mt-2 ps-6.5 sm:hidden">
                      <div className="exp-bar-track home-pulse-bar-track">
                        <div
                          className={cn("exp-bar-fill", tierBarClass(tier))}
                          style={{ width: `${fillWidth}%` }}
                        />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              {v5.expEmptyOdds}
            </p>
          )
        ) : null}

        {/* TAB 2: Goal Threat (Top 3 Curated Likely Starters) */}
        {isGoalThreatTab ? (
          topScorers.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {topScorers.map((player, idx) => (
                <ExpectedPlayerRow
                  key={player.playerId}
                  locale={locale}
                  index={idx}
                  player={player}
                  scaleMax={goalScaleMax}
                  showOwnership={false}
                />
              ))}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              {v5.expEmptyProps}
            </p>
          )
        ) : null}

        {/* TAB 3: Differentials (Top 3 Curated Low-Ownership Picks) */}
        {isDifferentialsTab ? (
          topDifferentials.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {topDifferentials.map((player, idx) => (
                <ExpectedPlayerRow
                  key={player.playerId}
                  locale={locale}
                  index={idx}
                  player={player}
                  scaleMax={diffScaleMax}
                  showOwnership
                />
              ))}
            </div>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              {v5.expEmptyProps}
            </p>
          )
        ) : null}

        {/* Curiosity Continuation Strip (Single Line on Mobile & Desktop) */}
        <Link
          href={localePath(locale, expectedHref)}
          className="home-teaser-strip group mt-3 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 lg:mt-auto focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
        >
          <span className="min-w-0 truncate text-micro font-bold whitespace-nowrap text-slate-700 transition-colors group-hover:text-navy sm:text-xs">
            {activeTeaserText}
          </span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-sky-strong transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>
    </div>
  );
}

function PriceMoverRow({
  locale,
  player,
  direction,
}: {
  locale: Locale;
  player: HomePriceMoverPulseItem;
  direction: PriceTabKey;
}) {
  const v5 = getDictionary(locale).home.v5;
  const isRiser = direction === "risers";
  const absPct = Math.abs(player.priceChangePercent);
  const fillWidth = Math.min(100, Math.max(10, absPct));
  const isImminent =
    absPct >= 95 ||
    Math.abs(player.tonightLikelihood) >= 4 ||
    player.timingBucket === "tonight";
  const displayName = formatPlayerDisplayName(player, locale);

  return (
    <Link
      href={localePath(locale, "/price-changes")}
      className="group -mx-1.5 flex items-center gap-2.5 rounded-xl px-1.5 py-2.5 transition-colors hover:bg-slate-50/90 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
    >
      <PlayerImage
        code={player.code}
        alt=""
        size={40}
        className="size-9 shrink-0 rounded-full ring-1 ring-slate-200 sm:size-10"
      />

      <div className="min-w-0 flex-1">
        <span className="block truncate text-xs font-bold text-slate-900 transition-colors group-hover:text-navy sm:text-sm">
          {displayName}
        </span>
        <div className="mt-0.5 flex items-center gap-1.5 text-micro text-slate-500">
          <TeamBadge
            code={player.teamCode}
            shortName={player.teamShort}
            className="size-3.5 shrink-0"
          />
          <span dir="ltr" className="font-semibold">
            {player.teamShort}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            {"·" /* i18n-exempt: typographic metadata separator */}
          </span>
          <span dir="ltr" className="font-medium tabular-nums">
            {formatTenthsPrice(player.nowCost)}
          </span>
          <span aria-hidden="true" className="text-slate-400">
            {"·" /* i18n-exempt: typographic metadata separator */}
          </span>
          <span dir="ltr" className="tabular-nums">
            {format(v5.expPctValue, {
              pct: player.selectedByPercent.toFixed(1),
            })}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <div className="flex items-center gap-1.5">
          {isImminent ? (
            <span
              dir="ltr"
              className={cn(
                "rounded-md px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                isRiser ? "home-price-badge-rise" : "home-price-badge-fall"
              )}
            >
              {isRiser ? v5.priceDeltaUp : v5.priceDeltaDown}
            </span>
          ) : null}
          <span
            dir="ltr"
            className={cn(
              "text-xs leading-none font-extrabold tabular-nums sm:text-sm",
              isRiser ? "text-pitch-strong" : "text-danger"
            )}
          >
            {isRiser
              ? format(v5.priceRisePct, { pct: absPct })
              : format(v5.priceFallPct, { pct: absPct })}
          </span>
        </div>

        <div className="pc-progress-track home-pulse-price-track w-22 sm:w-25">
          <div
            className={isRiser ? "pc-progress-fill-rise" : "pc-progress-fill-fall"}
            style={{ width: `${fillWidth}%` }}
          />
        </div>
      </div>
    </Link>
  );
}

function HomePriceChangesCard({
  locale,
  priceChanges,
}: {
  locale: Locale;
  priceChanges: HomeDataPulsePayload["priceChanges"];
}) {
  const v5 = getDictionary(locale).home.v5;
  const defaultTab: PriceTabKey =
    priceChanges.risers.length === 0 && priceChanges.fallers.length > 0
      ? "fallers"
      : "risers";
  const [activeTab, setActiveTab] = useState<PriceTabKey>(defaultTab);
  const isRisersTab = activeTab === "risers";

  const visiblePlayers = (
    isRisersTab ? priceChanges.risers : priceChanges.fallers
  ).slice(0, 3);

  return (
    <div className="home-v5-surface overflow-hidden rounded-2xl lg:flex lg:h-full lg:flex-col">
      {/* Branded Emerald-Navy Section Header */}
      <div className="home-card-hdr-prices flex items-center justify-between gap-2 px-4 py-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-white/12 ring-1 ring-white/15">
            <PriceRadarIcon className="size-4.5" />
          </span>
          <h2 className="home-display-title text-sm leading-tight text-white sm:text-base">
            {v5.priceTitle}
          </h2>
        </div>

        <Link
          href={localePath(locale, "/price-changes")}
          className="group inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap text-pitch transition-colors hover:text-white"
        >
          <span>{v5.priceViewAll}</span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>

      {/* Card Body */}
      <div className="p-4 sm:p-5 lg:flex lg:flex-1 lg:flex-col">
        {/* Crisp Zero-Overflow 2-Tab Switcher */}
        <div
          role="tablist"
          aria-label={v5.priceTitle}
          className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isRisersTab}
            onClick={() => setActiveTab("risers")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
              isRisersTab
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 10 10"
              className={cn(
                "size-2 shrink-0 fill-current",
                isRisersTab ? "text-pitch" : "text-pitch-strong"
              )}
            >
              <path d="M5 1.5L9 8H1L5 1.5Z" />
            </svg>
            <span>{v5.priceTabRisers}</span>
            {priceChanges.likelyRisersCount > 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                  isRisersTab
                    ? "bg-pitch/20 text-pitch"
                    : "bg-white text-slate-700"
                )}
              >
                {priceChanges.likelyRisersCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isRisersTab}
            onClick={() => setActiveTab("fallers")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none",
              !isRisersTab
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 10 10"
              className={cn(
                "size-2 shrink-0 fill-current",
                !isRisersTab ? "text-danger-soft" : "text-danger"
              )}
            >
              <path d="M5 8.5L1 2H9L5 8.5Z" />
            </svg>
            <span>{v5.priceTabFallers}</span>
            {priceChanges.likelyFallersCount > 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-chart-axis leading-none font-extrabold tabular-nums",
                  !isRisersTab
                    ? "bg-danger/25 text-danger-soft"
                    : "bg-white text-slate-700"
                )}
              >
                {priceChanges.likelyFallersCount}
              </span>
            ) : null}
          </button>
        </div>

        {/* Top 3 Curated Price Movers */}
        {visiblePlayers.length > 0 ? (
          <div className="mt-2 divide-y divide-slate-100">
            {visiblePlayers.map((player) => (
              <PriceMoverRow
                key={player.id}
                locale={locale}
                player={player}
                direction={activeTab}
              />
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-xs text-slate-500">
            {v5.priceEmpty}
          </p>
        )}

        {/* Personal Squad Curiosity Hook (Single Line on Mobile & Desktop) */}
        <Link
          href={localePath(locale, "/price-changes")}
          className="home-teaser-strip group mt-3 flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 lg:mt-auto focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
        >
          <span className="min-w-0 truncate text-micro font-bold whitespace-nowrap text-slate-700 transition-colors group-hover:text-navy sm:text-xs">
            {v5.priceFooterCta}
          </span>
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-pitch-strong transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          />
        </Link>
      </div>
    </div>
  );
}

/**
 * Chapter 2 — Live FPL Data & Market Pulse (`bg-white` full-width contrast band):
 * Visually separated from the slate-50 Editorial Desk above and slate-100
 * Pre-Deadline Radar below via alternating full-width surface, chapter heading,
 * and branded section card headers.
 */
export function HomeDataPulseSection({
  initialLocale,
  data,
}: {
  initialLocale: Locale;
  data: HomeDataPulsePayload;
}) {
  const locale = useActiveLocale(initialLocale);
  const v5 = getDictionary(locale).home.v5;

  const hasExpected =
    data.expectedData.cleanSheets.length > 0 ||
    data.expectedData.topScorers.length > 0 ||
    data.expectedData.differentials.length > 0;
  const hasPrices =
    data.priceChanges.risers.length > 0 ||
    data.priceChanges.fallers.length > 0;

  if (!hasExpected && !hasPrices) return null;

  return (
    <section
      aria-label={v5.pulseSectionAria}
      className="border-y border-slate-200/80 bg-white py-7 sm:py-9 lg:py-10"
    >
      <Container>
        {/* Crisp Chapter Divider Header */}
        <div className="mb-4 sm:mb-5">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-5 w-1 shrink-0 rounded-full bg-pitch-strong"
            />
            <h2 className="home-display-title text-base text-slate-900 sm:text-xl">
              {v5.pulseChapterTitle}
            </h2>
          </div>
          <p className="mt-1 ps-3.5 text-xs text-slate-500 sm:text-sm">
            {v5.pulseChapterSub}
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-6">
          <div className="min-w-0 lg:col-span-6">
            <HomeExpectedDataCard
              locale={locale}
              expectedData={data.expectedData}
            />
          </div>

          <div className="min-w-0 lg:col-span-6">
            <HomePriceChangesCard
              locale={locale}
              priceChanges={data.priceChanges}
            />
          </div>
        </div>
      </Container>
    </section>
  );
}

/** Zero-CLS Suspense Skeleton mirroring the Chapter 2 `bg-white` band. */
export function HomeDataPulseSkeleton() {
  return (
    <section
      aria-hidden="true"
      className="border-y border-slate-200/80 bg-white py-7 sm:py-9 lg:py-10"
    >
      <Container>
        <div className="mb-4 sm:mb-5">
          <div className="h-6 w-48 animate-pulse rounded-md bg-slate-200" />
          <div className="mt-1.5 h-4 w-72 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-6">
          <div className="home-v5-surface overflow-hidden rounded-2xl lg:col-span-6">
            <div className="h-14 animate-pulse bg-slate-200" />
            <div className="space-y-3 p-4 sm:p-5">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-11 animate-pulse rounded-xl bg-slate-100/90"
                />
              ))}
            </div>
          </div>

          <div className="home-v5-surface overflow-hidden rounded-2xl lg:col-span-6">
            <div className="h-14 animate-pulse bg-slate-200" />
            <div className="space-y-3 p-4 sm:p-5">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-11 animate-pulse rounded-xl bg-slate-100/90"
                />
              ))}
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
