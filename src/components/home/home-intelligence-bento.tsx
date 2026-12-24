"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Flame,
  Shield,
  Star,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeIntelligenceConfig,
  HomepageDataPayload,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

export function HomeIntelligenceBento({
  locale,
  config,
  expectedData,
  priceChanges,
  playersRadar,
}: {
  locale: Locale;
  config: HomeIntelligenceConfig;
  expectedData: HomepageDataPayload["expectedData"];
  priceChanges: HomepageDataPayload["priceChanges"];
  playersRadar: HomepageDataPayload["playersRadar"];
}) {
  const dict = getDictionary(locale);
  const copy = dict.home.v2;
  const playersCopy = dict.players;

  const [expTab, setExpTab] = useState<
    "cleanSheet" | "goalProb" | "differentials"
  >(config.defaultExpectedTab);
  const [priceTab, setPriceTab] = useState<"risers" | "fallers">(
    config.defaultPriceTab
  );
  const [playersTab, setPlayersTab] = useState<"form" | "dreamTeam">(
    config.defaultPlayersTab === "dreamTeam" &&
      playersRadar.dreamTeam.length > 0
      ? "dreamTeam"
      : "form"
  );

  const difficultyLabel = (level: number) =>
    format(playersCopy.fixtures.difficulty, { level });

  const hasExpected =
    expectedData.cleanSheets.length > 0 ||
    expectedData.topScorers.length > 0 ||
    expectedData.differentials.length > 0;
  const hasPrices =
    priceChanges.risers.length > 0 || priceChanges.fallers.length > 0;
  const hasPlayers =
    playersRadar.hotForm.length > 0 || playersRadar.dreamTeam.length > 0;

  if (!hasExpected && !hasPrices && !hasPlayers) return null;

  const activePriceList =
    priceTab === "risers" ? priceChanges.risers : priceChanges.fallers;
  const isDreamTeamTab =
    playersTab === "dreamTeam" && playersRadar.dreamTeam.length > 0;
  const activePlayerList = isDreamTeamTab
    ? playersRadar.dreamTeam
    : playersRadar.hotForm;
  const isCleanSheetTab = expTab === "cleanSheet";
  const activeExpectedPlayers =
    expTab === "goalProb" ? expectedData.topScorers : expectedData.differentials;
  const expTabs = [
    { key: "cleanSheet" as const, label: copy.expTabCs },
    { key: "goalProb" as const, label: copy.expTabGoals },
    { key: "differentials" as const, label: copy.expTabDiffs },
  ];
  const playersHref = localePath(
    locale,
    isDreamTeamTab ? "/dream-team" : "/players"
  );
  const selectDreamTeamTab = () => setPlayersTab("dreamTeam");
  const selectFormTab = () => setPlayersTab("form");

  return (
    <section
      aria-labelledby="home-intelligence-heading"
      className="home-section-enter"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-heading text-xs font-extrabold tracking-wider text-pitch-strong uppercase">
            {copy.intelBadge}
          </p>
          <h2
            id="home-intelligence-heading"
            className="mt-1 font-heading text-2xl font-extrabold tracking-tight text-navy sm:text-3xl"
          >
            {copy.intelTitle}
          </h2>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Card 1: Expected Data Hub */}
        {hasExpected ? (
          <div className="home-bento-card flex flex-col justify-between rounded-2xl p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex size-9 items-center justify-center rounded-xl bg-navy text-pitch">
                    <BarChart3 aria-hidden="true" className="size-4.5" />
                  </span>
                  <div>
                    <h3 className="font-heading text-base font-extrabold text-navy">
                      {copy.expCardTitle}
                    </h3>
                    {expectedData.gameweekId ? (
                      <p className="text-micro font-bold text-muted-foreground">
                        {format(copy.gwBadgeShort, {
                          gw: expectedData.gameweekId,
                        })}
                      </p>
                    ) : null}
                  </div>
                </div>

                <Link
                  href={localePath(locale, "/expected-data")}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-strong hover:text-navy"
                >
                  <span>{copy.viewAllShort}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </Link>
              </div>

              {/* Mini Segmented Switcher */}
              <div className="mt-3.5 grid grid-cols-3 gap-1 rounded-xl bg-muted/70 p-1">
                {expTabs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setExpTab(item.key)}
                    className={cn(
                      "cursor-pointer truncate rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all",
                      expTab === item.key
                        ? "bg-navy text-white shadow-xs"
                        : "text-muted-foreground hover:text-navy"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Clean Sheet % Bars */}
              {isCleanSheetTab ? (
                <ul className="mt-4 space-y-2.5">
                  {expectedData.cleanSheets.map((club) => {
                    const name =
                      locale === "ar"
                        ? (club.nameAr ?? club.nameEn)
                        : club.nameEn;
                    return (
                      <li key={club.teamId}>
                        <Link
                          href={localePath(locale, "/expected-data")}
                          className="group block rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <TeamBadge
                                code={club.code}
                                shortName={club.shortName}
                                className="size-6 shrink-0"
                              />
                              <span className="truncate text-sm font-bold text-navy group-hover:text-sky-strong">
                                {name}
                              </span>
                              {club.opponentShort ? (
                                <FdrChip
                                  opponent={club.opponentShort}
                                  suffix={club.isHome ? "H" : "A"} // i18n-exempt: FPL venue code
                                  difficulty={club.difficulty}
                                  label={difficultyLabel(club.difficulty ?? 3)}
                                  className="px-1.5 py-0 text-micro"
                                />
                              ) : null}
                            </div>
                            <span
                              dir="ltr"
                              className="inline-flex items-center gap-1 font-heading text-sm font-extrabold tabular-nums text-pitch-strong"
                            >
                              <Shield aria-hidden="true" className="size-3.5" />
                              {club.cleanSheetPct}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              style={{
                                width: `${Math.min(100, Math.max(8, club.cleanSheetPct))}%`,
                              }}
                              className="h-full rounded-full bg-pitch-strong transition-all duration-300"
                            />
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                /* Goal Prob % or Differentials Players */
                <ul className="mt-4 space-y-1.5">
                  {activeExpectedPlayers.map((row) => {
                    const name =
                      locale === "ar"
                        ? (row.webNameAr ?? row.webName)
                        : row.webName;
                    return (
                      <li key={row.playerId}>
                        <Link
                          href={localePath(locale, "/expected-data")}
                          className="group flex items-center justify-between gap-2 rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/40"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerImage
                              code={row.code}
                              alt=""
                              size={110}
                              className="size-9 shrink-0 rounded-lg ring-1 ring-border"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-navy group-hover:text-sky-strong">
                                {name}
                              </p>
                              <div className="flex items-center gap-1.5 text-micro text-muted-foreground">
                                <TeamBadge
                                  code={row.teamCode}
                                  shortName={row.teamShort}
                                  className="size-3.5"
                                />
                                <span dir="ltr" className="font-semibold">
                                  {row.selectedByPercent}%
                                </span>
                                {row.opponentShort ? (
                                  <FdrChip
                                    opponent={row.opponentShort}
                                    suffix={row.isHome ? "H" : "A"} // i18n-exempt: FPL venue code
                                    difficulty={row.difficulty}
                                    label={difficultyLabel(row.difficulty ?? 3)}
                                    className="px-1 py-0 text-micro"
                                  />
                                ) : null}
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-end">
                            <span
                              dir="ltr"
                              className="block font-heading text-base font-extrabold tabular-nums text-navy"
                            >
                              {row.goalPct}%
                            </span>
                            {row.xPts !== null ? (
                              <span
                                dir="ltr"
                                className="block text-micro font-bold tabular-nums text-pitch-strong"
                              >
                                {format(copy.xptsValueUnit, {
                                  xpts: row.xPts.toFixed(1),
                                })}
                              </span>
                            ) : null}
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Link
              href={localePath(locale, "/expected-data")}
              className="mt-4 flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/45 text-xs font-extrabold text-navy transition-colors hover:border-sky-strong/40 hover:bg-muted"
            >
              <span>{copy.expCardCta}</span>
              <ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
            </Link>
          </div>
        ) : null}

        {/* Card 2: Price Changes Radar */}
        {hasPrices ? (
          <div className="home-bento-card flex flex-col justify-between rounded-2xl p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "inline-flex size-9 items-center justify-center rounded-xl",
                      priceTab === "risers"
                        ? "bg-pitch-soft text-pitch-strong"
                        : "bg-danger/10 text-danger"
                    )}
                  >
                    {priceTab === "risers" ? (
                      <TrendingUp aria-hidden="true" className="size-4.5" />
                    ) : (
                      <TrendingDown aria-hidden="true" className="size-4.5" />
                    )}
                  </span>
                  <div>
                    <h3 className="font-heading text-base font-extrabold text-navy">
                      {copy.priceCardTitle}
                    </h3>
                    <p className="text-micro font-bold text-muted-foreground">
                      {format(copy.priceTonightSummary, {
                        risers: priceChanges.likelyRisersCount,
                        fallers: priceChanges.likelyFallersCount,
                      })}
                    </p>
                  </div>
                </div>

                <Link
                  href={localePath(locale, "/price-changes")}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-strong hover:text-navy"
                >
                  <span>{copy.viewAllShort}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </Link>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1">
                <button
                  type="button"
                  onClick={() => setPriceTab("risers")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all",
                    priceTab === "risers"
                      ? "bg-pitch-strong text-white shadow-xs"
                      : "text-muted-foreground hover:text-navy"
                  )}
                >
                  {copy.priceTabRisers}
                </button>
                <button
                  type="button"
                  onClick={() => setPriceTab("fallers")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all",
                    priceTab === "fallers"
                      ? "bg-danger text-white shadow-xs"
                      : "text-muted-foreground hover:text-navy"
                  )}
                >
                  {copy.priceTabFallers}
                </button>
              </div>

              <ul className="mt-4 space-y-2.5">
                {activePriceList.map((row) => {
                  const name =
                    locale === "ar"
                      ? (row.webNameAr ?? row.webName)
                      : row.webName;
                  const absPct = Math.min(100, Math.abs(row.priceChangePercent));
                  const isRise = row.priceChangePercent >= 0;

                  return (
                    <li key={row.id}>
                      <Link
                        href={localePath(locale, "/price-changes")}
                        className="group block rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerImage
                              code={row.code}
                              alt=""
                              size={110}
                              className="size-9 shrink-0 rounded-lg ring-1 ring-border"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-navy group-hover:text-sky-strong">
                                {name}
                              </p>
                              <div className="flex items-center gap-1.5 text-micro text-muted-foreground">
                                <TeamBadge
                                  code={row.teamCode}
                                  shortName={row.teamShort}
                                  className="size-3.5"
                                />
                                <PriceValue
                                  cost={row.nowCost}
                                  change={0}
                                  locale={locale}
                                  className="text-micro font-bold text-muted-foreground"
                                />
                              </div>
                            </div>
                          </div>

                          <span
                            dir="ltr"
                            className={cn(
                              "font-heading text-sm font-extrabold tabular-nums",
                              isRise ? "text-pitch-strong" : "text-danger"
                            )}
                          >
                            {isRise ? "+" : ""}
                            {row.priceChangePercent}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            style={{ width: `${Math.max(10, absPct)}%` }}
                            className={cn(
                              "h-full rounded-full transition-all duration-300",
                              isRise ? "bg-pitch-strong" : "bg-danger"
                            )}
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            <Link
              href={localePath(locale, "/price-changes")}
              className="mt-4 flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/45 text-xs font-extrabold text-navy transition-colors hover:border-sky-strong/40 hover:bg-muted"
            >
              <span>{copy.priceCardCta}</span>
              <ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
            </Link>
          </div>
        ) : null}

        {/* Card 3: Players Hot Form & Dream Team */}
        {hasPlayers ? (
          <div className="home-bento-card flex flex-col justify-between rounded-2xl p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "inline-flex size-9 items-center justify-center rounded-xl",
                      isDreamTeamTab
                        ? "bg-gold/15 text-gold-strong"
                        : "bg-danger/10 text-danger"
                    )}
                  >
                    {isDreamTeamTab ? (
                      <Star aria-hidden="true" className="size-4.5" />
                    ) : (
                      <Flame aria-hidden="true" className="size-4.5" />
                    )}
                  </span>
                  <div>
                    <h3 className="font-heading text-base font-extrabold text-navy">
                      {copy.playersCardTitle}
                    </h3>
                    <p className="text-micro font-bold text-muted-foreground">
                      {isDreamTeamTab && playersRadar.dreamTeamGwId
                        ? format(copy.dreamTeamGwSub, {
                            gw: playersRadar.dreamTeamGwId,
                          })
                        : copy.playersFormSub}
                    </p>
                  </div>
                </div>

                <Link
                  href={playersHref}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-strong hover:text-navy"
                >
                  <span>{copy.viewAllShort}</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 rtl:rotate-180"
                  />
                </Link>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1">
                <button
                  type="button"
                  onClick={selectFormTab}
                  className={cn(
                    "cursor-pointer rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all",
                    !isDreamTeamTab
                      ? "bg-navy text-white shadow-xs"
                      : "text-muted-foreground hover:text-navy"
                  )}
                >
                  {copy.playersTabForm}
                </button>
                <button
                  type="button"
                  onClick={selectDreamTeamTab}
                  disabled={playersRadar.dreamTeam.length === 0}
                  className={cn(
                    "cursor-pointer rounded-lg px-2 py-1.5 text-micro font-extrabold transition-all disabled:cursor-not-allowed disabled:opacity-45",
                    isDreamTeamTab
                      ? "bg-navy text-white shadow-xs"
                      : "text-muted-foreground hover:text-navy"
                  )}
                >
                  {copy.playersTabDreamTeam}
                </button>
              </div>

              <ul className="mt-4 space-y-1.5">
                {activePlayerList.map((row) => {
                  const name =
                    locale === "ar"
                      ? (row.webNameAr ?? row.webName)
                      : row.webName;
                  return (
                    <li key={row.id}>
                      <Link
                        href={localePath(
                          locale,
                          isDreamTeamTab
                            ? "/dream-team"
                            : `/players?sort=form&player=${row.id}`
                        )}
                        className="group flex items-center justify-between gap-2 rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-muted/40"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <PlayerImage
                            code={row.code}
                            alt=""
                            size={110}
                            className="size-9 shrink-0 rounded-lg ring-1 ring-border"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-navy group-hover:text-sky-strong">
                              {name}
                            </p>
                            <div className="flex items-center gap-1.5 text-micro text-muted-foreground">
                              <TeamBadge
                                code={row.teamCode}
                                shortName={row.teamShort}
                                className="size-3.5"
                              />
                              <PositionBadge
                                positionId={row.positionId}
                                label={row.positionShort}
                                className="px-1.5 py-0"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-end">
                          {isDreamTeamTab ? (
                            <>
                              <span
                                dir="ltr"
                                className="block font-heading text-base font-extrabold tabular-nums text-navy"
                              >
                                {format(dict.home.pointsShort, {
                                  pts: row.gwPoints,
                                })}
                              </span>
                              <span
                                dir="ltr"
                                className="block text-micro font-bold tabular-nums text-muted-foreground"
                              >
                                {format(copy.seasonPtsShort, {
                                  pts: row.totalPoints,
                                })}
                              </span>
                            </>
                          ) : (
                            <>
                              <span
                                dir="ltr"
                                className="block font-heading text-base font-extrabold tabular-nums text-navy"
                              >
                                {row.form.toFixed(1)}
                              </span>
                              <span
                                dir="ltr"
                                className="block text-micro font-bold tabular-nums text-pitch-strong"
                              >
                                {format(copy.xptsValueUnit, {
                                  xpts: row.gwXpts.toFixed(1),
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>

            <Link
              href={playersHref}
              className="mt-4 flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/45 text-xs font-extrabold text-navy transition-colors hover:border-sky-strong/40 hover:bg-muted"
            >
              <span>
                {isDreamTeamTab
                  ? copy.dreamTeamCardCta
                  : copy.playersCardCta}
              </span>
              <ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
