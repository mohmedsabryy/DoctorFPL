"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Grid3X3 } from "lucide-react";
import { FdrMatrix } from "@/components/fdr/fdr-matrix";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { dayKeyInSiteZone, formatDayHeading } from "@/lib/datetime";
import {
  buildFdrMatrixRows,
  computeClubVenueProfiles,
  type FdrFixtureDto,
  type FdrSort,
} from "@/lib/fdr-model";
import type { PlannerDataset } from "@/lib/planner-types";
import { cn } from "@/lib/utils";

type BelowPitchTab = "fixtures" | "fdr";

type FixtureDayGroup = {
  key: string;
  label: string;
  fixtures: FdrFixtureDto[];
};

/**
 * Below-Pitch 2-Tab Schedule Companion (`/planner`):
 * - Default tab (`fixtures`): Vertical day-grouped match cards matching `/fixtures`
 *   with date headers, match count badges, local kick-off times (or live/FT scores),
 *   club crests, and 3-letter uppercase English club codes.
 * - Second tab (`fdr`): Full 20-club calibrated FDR Matrix matching `/fdr`
 *   styling & interactive match popovers, synced to `activeGw..38` with zero
 *   filter bar clutter.
 */
export function PlannerScheduleTabs({
  locale,
  activeGw,
  dataset,
}: {
  locale: Locale;
  activeGw: number;
  dataset: PlannerDataset;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.belowTabs;
  const fixturesCopy = dictionary.fixtures;

  const [activeTab, setActiveTab] = useState<BelowPitchTab>("fixtures");
  const [fdrSort, setFdrSort] = useState<FdrSort>("easiest");

  const fdrDataset = dataset.fdrDataset;

  const teamById = useMemo(() => {
    const map = new Map(dataset.teams.map((t) => [t.id, t]));
    if (fdrDataset) {
      for (const t of fdrDataset.teams) {
        if (!map.has(t.id)) {
          map.set(t.id, {
            id: t.id,
            code: t.code,
            name: t.name,
            nameAr: t.nameAr,
            shortName: t.shortName,
            shortNameAr: t.shortNameAr,
          });
        }
      }
    }
    return map;
  }, [dataset.teams, fdrDataset]);

  const gwFixtures = useMemo(() => {
    if (!fdrDataset) return [];
    return fdrDataset.fixtures
      .filter((fx) => fx.gameweekId === activeGw)
      .sort((a, b) => {
        if (a.kickoffTime && b.kickoffTime) {
          const cmp = a.kickoffTime.localeCompare(b.kickoffTime);
          if (cmp !== 0) return cmp;
        } else if (a.kickoffTime && !b.kickoffTime) {
          return -1;
        } else if (!a.kickoffTime && b.kickoffTime) {
          return 1;
        }
        return a.id - b.id;
      });
  }, [fdrDataset, activeGw]);

  const dayGroups = useMemo<FixtureDayGroup[]>(() => {
    const groupsByKey = new Map<string, FixtureDayGroup>();
    for (const fx of gwFixtures) {
      const key = fx.kickoffTime ? dayKeyInSiteZone(fx.kickoffTime) : "tbc";
      const existing = groupsByKey.get(key);
      if (existing) {
        existing.fixtures.push(fx);
      } else {
        const label = fx.kickoffTime
          ? formatDayHeading(fx.kickoffTime, locale)
          : fixturesCopy.tbc;
        groupsByKey.set(key, { key, label, fixtures: [fx] });
      }
    }
    return Array.from(groupsByKey.values());
  }, [gwFixtures, locale, fixturesCopy.tbc]);

  const fdrProfiles = useMemo(
    () =>
      activeTab === "fdr" && fdrDataset
        ? computeClubVenueProfiles(fdrDataset.teams, fdrDataset.fixtures)
        : null,
    [activeTab, fdrDataset]
  );

  const windowGameweeks = useMemo(
    () =>
      activeTab === "fdr" && fdrDataset
        ? fdrDataset.gameweeks.filter((gw) => gw.id >= activeGw)
        : [],
    [activeTab, fdrDataset, activeGw]
  );

  const fdrRows = useMemo(() => {
    if (
      activeTab !== "fdr" ||
      !fdrDataset ||
      !fdrProfiles ||
      windowGameweeks.length === 0
    ) {
      return [];
    }
    return buildFdrMatrixRows({
      dataset: fdrDataset,
      windowGameweeks,
      mode: "overall",
      sort: fdrSort,
      profiles: fdrProfiles,
    });
  }, [activeTab, fdrDataset, fdrProfiles, windowGameweeks, fdrSort]);

  if (!fdrDataset) {
    return null;
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      {/* Clean 2-Tab Segmented Header */}
      <div className="border-b border-border/80 bg-navy p-1.5">
        <div role="tablist" className="grid grid-cols-2 gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "fixtures"}
            onClick={() => setActiveTab("fixtures")}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 font-sans text-xs font-extrabold transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              activeTab === "fixtures"
                ? "bg-pitch text-navy-deep shadow-xs"
                : "text-white/80 hover:bg-white/10 hover:text-white"
            )}
          >
            <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">
              {format(copy.tabFixtures, { gw: activeGw })}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "fdr"}
            onClick={() => setActiveTab("fdr")}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 font-sans text-xs font-extrabold transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              activeTab === "fdr"
                ? "bg-pitch text-navy-deep shadow-xs"
                : "text-white/80 hover:bg-white/10 hover:text-white"
            )}
          >
            <Grid3X3 aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{copy.tabFdr}</span>
          </button>
        </div>
      </div>

      {/* Tab Body */}
      {activeTab === "fixtures" ? (
        <div className="space-y-3 p-2.5 sm:space-y-4 sm:p-3.5">
          {dayGroups.length === 0 ? (
            <p className="py-6 text-center text-xs font-semibold text-muted-foreground">
              {copy.emptyFixtures}
            </p>
          ) : (
            dayGroups.map((group) => (
              <div
                key={group.key}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xs"
              >
                <div className="bg-pitch-card flex items-center justify-between gap-3 border-s-4 border-pitch px-3.5 py-2 text-white sm:px-5 sm:py-2.5">
                  <h3 className="font-heading text-sm font-extrabold tracking-wide text-white sm:text-base">
                    {group.label}
                  </h3>
                  <span
                    dir="ltr"
                    className="text-chart-axis rounded-full border border-pitch/35 bg-pitch/15 px-2 py-0.5 font-heading font-extrabold tabular-nums text-pitch sm:text-xs"
                  >
                    {group.fixtures.length}
                  </span>
                </div>

                <ul className="divide-y divide-border">
                  {group.fixtures.map((fx) => {
                    const homeTeam = teamById.get(fx.homeTeamId);
                    const awayTeam = teamById.get(fx.awayTeamId);
                    if (!homeTeam || !awayTeam) return null;

                    const isFinished = fx.finished;
                    const isLive = !fx.finished && fx.started;
                    const hasResult = isFinished || isLive;
                    const homeWon =
                      isFinished &&
                      fx.homeScore !== null &&
                      fx.awayScore !== null &&
                      fx.homeScore > fx.awayScore;
                    const awayWon =
                      isFinished &&
                      fx.homeScore !== null &&
                      fx.awayScore !== null &&
                      fx.awayScore > fx.homeScore;

                    return (
                      <li
                        key={fx.id}
                        dir="ltr"
                        className="grid min-h-12 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2.5 transition-colors hover:bg-muted/30 sm:min-h-13 sm:gap-4 sm:px-5"
                      >
                        <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-2.5">
                          <span
                            className={cn(
                              "font-heading text-sm tracking-tight text-navy uppercase sm:text-base",
                              homeWon ? "font-extrabold" : "font-bold"
                            )}
                          >
                            {homeTeam.shortName.toUpperCase()}
                          </span>
                          <TeamBadge
                            code={homeTeam.code}
                            shortName={homeTeam.shortName}
                            className="size-6 shrink-0 sm:size-7"
                          />
                        </div>

                        <div className="flex shrink-0 flex-col items-center gap-0.5">
                          {hasResult ? (
                            <span
                              dir="ltr"
                              className={cn(
                                "inline-flex min-w-14 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1 font-heading text-sm font-extrabold tabular-nums shadow-2xs sm:min-w-18 sm:px-3 sm:text-base",
                                isLive
                                  ? "border border-danger/35 bg-danger/12 text-danger"
                                  : "bg-navy text-white"
                              )}
                            >
                              <span
                                className={cn(
                                  "min-w-3 text-center",
                                  homeWon && "text-pitch"
                                )}
                              >
                                {fx.homeScore ?? dictionary.common.notAvailable}
                              </span>
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "h-3.5 w-px",
                                  isLive ? "bg-danger/35" : "bg-white/25"
                                )}
                              />
                              <span
                                className={cn(
                                  "min-w-3 text-center",
                                  awayWon && "text-pitch"
                                )}
                              >
                                {fx.awayScore ?? dictionary.common.notAvailable}
                              </span>
                            </span>
                          ) : fx.kickoffTime ? (
                            <LocalTime
                              iso={fx.kickoffTime}
                              locale={locale}
                              className="inline-flex min-w-14 items-center justify-center rounded-xl border border-border bg-muted/70 px-2.5 py-1 font-heading text-sm font-extrabold tabular-nums text-navy shadow-2xs sm:min-w-18 sm:px-3 sm:text-base"
                            />
                          ) : (
                            <span className="text-chip-name inline-flex min-w-14 items-center justify-center rounded-xl border border-border bg-muted/60 px-2 py-1 font-heading font-bold text-muted-foreground sm:min-w-18 sm:text-xs">
                              {fixturesCopy.tbc}
                            </span>
                          )}

                          {isLive ? (
                            <span className="text-chart-axis inline-flex items-center gap-1 rounded-full bg-danger/10 px-1.5 py-0.5 font-extrabold whitespace-nowrap text-danger sm:text-xs">
                              <span className="relative flex size-1.5 shrink-0">
                                <span
                                  aria-hidden="true"
                                  className="absolute inline-flex size-full animate-live-pulse rounded-full bg-danger motion-reduce:hidden"
                                />
                                <span
                                  aria-hidden="true"
                                  className="relative inline-flex size-1.5 rounded-full bg-danger"
                                />
                              </span>
                              {fixturesCopy.live}
                            </span>
                          ) : isFinished ? (
                            <span className="text-chart-axis font-bold tracking-wide text-muted-foreground uppercase sm:text-xs">
                              {fixturesCopy.fullTime}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex min-w-0 items-center justify-start gap-2 sm:gap-2.5">
                          <TeamBadge
                            code={awayTeam.code}
                            shortName={awayTeam.shortName}
                            className="size-6 shrink-0 sm:size-7"
                          />
                          <span
                            className={cn(
                              "font-heading text-sm tracking-tight text-navy uppercase sm:text-base",
                              awayWon ? "font-extrabold" : "font-bold"
                            )}
                          >
                            {awayTeam.shortName.toUpperCase()}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="p-2 sm:p-2.5">
          <FdrMatrix
            rows={fdrRows}
            windowGameweeks={windowGameweeks}
            defaultOpenGwId={activeGw}
            mode="overall"
            sort={fdrSort}
            locale={locale}
            onSortChange={setFdrSort}
            maxUnscrolledDesktopGws={6}
          />
        </div>
      )}
    </section>
  );
}
