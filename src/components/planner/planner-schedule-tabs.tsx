"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Grid3X3 } from "lucide-react";
import { FdrMatrix } from "@/components/fdr/fdr-matrix";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  buildFdrMatrixRows,
  computeClubVenueProfiles,
  type FdrSort,
} from "@/lib/fdr-model";
import type { PlannerDataset } from "@/lib/planner-types";
import { cn } from "@/lib/utils";

type BelowPitchTab = "fixtures" | "fdr";

/**
 * Below-Pitch 2-Tab Schedule Companion (`/planner`):
 * - Default tab (`fixtures`): Minimal 2-column broadcast grid for the active
 *   planner Gameweek using club crests + 3-letter uppercase English club codes.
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
        }
        return a.id - b.id;
      });
  }, [fdrDataset, activeGw]);

  const fdrProfiles = useMemo(
    () =>
      fdrDataset
        ? computeClubVenueProfiles(fdrDataset.teams, fdrDataset.fixtures)
        : null,
    [fdrDataset]
  );

  const windowGameweeks = useMemo(
    () =>
      fdrDataset
        ? fdrDataset.gameweeks.filter((gw) => gw.id >= activeGw)
        : [],
    [fdrDataset, activeGw]
  );

  const fdrRows = useMemo(() => {
    if (!fdrDataset || !fdrProfiles || windowGameweeks.length === 0) return [];
    return buildFdrMatrixRows({
      dataset: fdrDataset,
      windowGameweeks,
      mode: "overall",
      sort: fdrSort,
      profiles: fdrProfiles,
    });
  }, [fdrDataset, fdrProfiles, windowGameweeks, fdrSort]);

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
        <div className="p-2.5 sm:p-3.5">
          {gwFixtures.length === 0 ? (
            <p className="py-6 text-center text-xs font-semibold text-muted-foreground">
              {copy.emptyFixtures}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5">
              {gwFixtures.map((fx) => {
                const homeTeam = teamById.get(fx.homeTeamId);
                const awayTeam = teamById.get(fx.awayTeamId);
                if (!homeTeam || !awayTeam) return null;

                const hasScore =
                  (fx.finished || fx.started) &&
                  fx.homeScore !== null &&
                  fx.awayScore !== null;

                return (
                  <div
                    key={fx.id}
                    dir="ltr"
                    className="flex items-center justify-between gap-1 rounded-xl border border-border/80 bg-slate-50/85 px-2 py-2 transition-colors hover:border-navy/20 hover:bg-white sm:gap-2 sm:px-3 sm:py-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-1.5">
                      <span className="font-heading text-xs font-extrabold tracking-tight text-navy uppercase sm:text-sm">
                        {homeTeam.shortName.toUpperCase()}
                      </span>
                      <TeamBadge
                        code={homeTeam.code}
                        shortName={homeTeam.shortName}
                        className="size-4.5 shrink-0 sm:size-5"
                      />
                    </div>

                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 font-heading text-chip-gw font-extrabold leading-none tabular-nums",
                        hasScore
                          ? "bg-navy text-pitch"
                          : "bg-navy/10 text-navy/75"
                      )}
                    >
                      {hasScore
                        ? `${fx.homeScore}–${fx.awayScore}`
                        : copy.vsLabel}
                    </span>

                    <div className="flex min-w-0 flex-1 items-center justify-start gap-1 sm:gap-1.5">
                      <TeamBadge
                        code={awayTeam.code}
                        shortName={awayTeam.shortName}
                        className="size-4.5 shrink-0 sm:size-5"
                      />
                      <span className="font-heading text-xs font-extrabold tracking-tight text-navy uppercase sm:text-sm">
                        {awayTeam.shortName.toUpperCase()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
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
