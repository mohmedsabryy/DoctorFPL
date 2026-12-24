"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarRange, Grid3x3, Radio } from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeFdrSwingClub,
  HomeFixtureCardItem,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";

export function HomeMatchdayStrip({
  locale,
  activeGwId,
  fixtures,
  fdrClubs,
  defaultTab,
  fdrHorizon,
}: {
  locale: Locale;
  activeGwId: number | null;
  fixtures: HomeFixtureCardItem[];
  fdrClubs: HomeFdrSwingClub[];
  defaultTab: "fixtures" | "fdr";
  fdrHorizon: 3 | 5;
}) {
  const dict = getDictionary(locale);
  const copy = dict.home.v2;
  const homeCopy = dict.home;
  const fixturesCopy = dict.fixtures;
  const playersCopy = dict.players;

  const hasFixtures = activeGwId !== null && fixtures.length > 0;
  const hasFdr = fdrClubs.length > 0;
  const [tab, setTab] = useState<"fixtures" | "fdr">(
    defaultTab === "fdr" && hasFdr ? "fdr" : hasFixtures ? "fixtures" : "fdr"
  );

  if (!hasFixtures && !hasFdr) return null;

  const difficultyLabel = (level: number) =>
    format(playersCopy.fixtures.difficulty, { level });

  return (
    <section
      aria-labelledby="home-matchday-heading"
      className="home-section-enter"
    >
      {/* Header + Tactile Segmented Toggle */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-navy text-pitch shadow-xs">
            {tab === "fixtures" ? (
              <CalendarRange aria-hidden="true" className="size-4.5" />
            ) : (
              <Grid3x3 aria-hidden="true" className="size-4.5" />
            )}
          </span>
          <div>
            <h2
              id="home-matchday-heading"
              className="font-heading text-lg font-extrabold tracking-tight text-navy sm:text-xl"
            >
              {tab === "fixtures" && activeGwId !== null
                ? format(homeCopy.matchdayTitle, { gw: activeGwId })
                : format(copy.fdrStripTitle, { n: fdrHorizon })}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasFixtures && hasFdr ? (
            <div className="inline-flex rounded-xl border border-border bg-muted/70 p-1">
              <button
                type="button"
                onClick={() => setTab("fixtures")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                  tab === "fixtures"
                    ? "bg-navy text-white shadow-xs"
                    : "text-muted-foreground hover:text-navy"
                )}
              >
                {copy.matchdayTabFixtures}
              </button>
              <button
                type="button"
                onClick={() => setTab("fdr")}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold transition-all",
                  tab === "fdr"
                    ? "bg-navy text-white shadow-xs"
                    : "text-muted-foreground hover:text-navy"
                )}
              >
                {copy.matchdayTabFdr}
              </button>
            </div>
          ) : null}

          <Link
            href={
              tab === "fixtures" && activeGwId !== null
                ? localePath(locale, `/fixtures?gw=${activeGwId}`)
                : localePath(locale, "/fdr")
            }
            className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-strong hover:text-navy sm:text-sm"
          >
            <span>
              {tab === "fixtures"
                ? homeCopy.viewAllFixtures
                : copy.fdrViewFullMatrix}
            </span>
            <ArrowRight
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </Link>
        </div>
      </div>

      {/* Tab 1: Matchday Fixtures Horizontal/Grid Strip */}
      {tab === "fixtures" && hasFixtures && activeGwId !== null ? (
        <div className="home-no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3 xl:grid-cols-6">
          {fixtures.map((fixture) => {
            const isLive = fixture.started && !fixture.finished;
            const hasResult = fixture.finished || fixture.started;
            const homeName =
              locale === "ar"
                ? (fixture.home.shortNameAr ?? fixture.home.shortName)
                : fixture.home.shortName;
            const awayName =
              locale === "ar"
                ? (fixture.away.shortNameAr ?? fixture.away.shortName)
                : fixture.away.shortName;

            return (
              <Link
                key={fixture.id}
                href={localePath(
                  locale,
                  `/fixtures?gw=${activeGwId}&match=${fixture.id}`
                )}
                className="home-bento-card group flex min-w-52 shrink-0 snap-start flex-col justify-between gap-2.5 rounded-2xl p-3.5 sm:min-w-0"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge
                        code={fixture.home.code}
                        shortName={fixture.home.shortName}
                        className="size-6 shrink-0"
                      />
                      <span className="truncate font-heading text-sm font-extrabold text-navy">
                        {homeName}
                      </span>
                    </div>
                    {hasResult ? (
                      <span
                        dir="ltr"
                        className="font-heading text-base font-extrabold tabular-nums text-navy"
                      >
                        {fixture.homeScore ?? 0}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge
                        code={fixture.away.code}
                        shortName={fixture.away.shortName}
                        className="size-6 shrink-0"
                      />
                      <span className="truncate font-heading text-sm font-extrabold text-navy">
                        {awayName}
                      </span>
                    </div>
                    {hasResult ? (
                      <span
                        dir="ltr"
                        className="font-heading text-base font-extrabold tabular-nums text-navy"
                      >
                        {fixture.awayScore ?? 0}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                  {fixture.finished ? (
                    <span className="font-bold text-muted-foreground">
                      {fixturesCopy.fullTime}
                    </span>
                  ) : isLive ? (
                    <span className="inline-flex items-center gap-1 font-extrabold text-danger">
                      <Radio aria-hidden="true" className="size-3" />
                      <span>{fixturesCopy.live}</span>
                    </span>
                  ) : fixture.kickoffTime ? (
                    <LocalTime
                      iso={fixture.kickoffTime}
                      locale={locale}
                      variant="datetime"
                      className="font-semibold text-muted-foreground"
                    />
                  ) : (
                    <span className="text-muted-foreground">
                      {fixturesCopy.tbc}
                    </span>
                  )}

                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      ) : null}

      {/* Tab 2: Top 4 Easiest Upcoming FDR Runs */}
      {tab === "fdr" && hasFdr ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {fdrClubs.map((club) => {
            const clubTitle =
              locale === "ar" ? (club.nameAr ?? club.nameEn) : club.nameEn;
            return (
              <Link
                key={club.teamId}
                href={localePath(locale, `/fdr?teams=${club.teamId}`)}
                className="home-bento-card group flex flex-col justify-between gap-3 rounded-2xl p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <TeamBadge
                      code={club.code}
                      shortName={club.shortName}
                      className="size-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-heading text-sm font-extrabold text-navy group-hover:text-sky-strong">
                        {clubTitle}
                      </p>
                      <p className="text-micro font-bold text-pitch-strong">
                        {format(copy.fdrRankBadge, { rank: club.scheduleRank })}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-strong rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </div>

                <div
                  dir="ltr"
                  className="grid grid-cols-5 gap-1"
                >
                  {club.fixtures.slice(0, 5).map((fx) => (
                    <div
                      key={`${club.teamId}-${fx.gw}`}
                      className="flex flex-col items-center gap-0.5"
                    >
                      <span className="text-micro font-bold text-muted-foreground">
                        {format(copy.gwMiniShort, { gw: fx.gw })}
                      </span>
                      <FdrChip
                        opponent={fx.isBlank ? copy.bgwShort : fx.opponentShort}
                        suffix={fx.isBlank ? "" : fx.isHome ? "H" : "A"} // i18n-exempt: FPL venue code
                        difficulty={fx.isBlank ? 5 : fx.difficulty}
                        label={difficultyLabel(fx.difficulty)}
                        className="w-full justify-center px-1 py-0.5 text-micro"
                      />
                    </div>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
