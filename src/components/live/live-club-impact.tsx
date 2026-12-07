"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  ShieldOff,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { ClubRankImpactRow } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";
import { formatCompactRankPlaces } from "./live-format";

function csStatusLabel(
  status: ClubRankImpactRow["csStatus"],
  copy: Dictionary["live"]
): string {
  switch (status) {
    case "locked":
      return copy.csStatusLocked;
    case "live_intact":
      return copy.csStatusLive;
    case "wiped":
      return copy.csStatusWiped;
    case "upcoming":
      return copy.csStatusUpcoming;
    default:
      return copy.csStatusBlank;
  }
}

export function LiveClubImpactCard({
  locale,
  clubs,
  initialMode = "impact",
  defaultVisibleCount = 8,
}: {
  locale: Locale;
  clubs: ClubRankImpactRow[];
  initialMode?: "impact" | "clean_sheets";
  defaultVisibleCount?: number;
}) {
  const copy = getDictionary(locale).live;
  const [mode, setMode] = useState<"impact" | "clean_sheets">(initialMode);
  const [showAll, setShowAll] = useState(defaultVisibleCount >= 20);

  const visibleImpactClubs = useMemo(() => {
    const active = clubs.filter(
      (c) =>
        c.yourPoints > 0 ||
        c.nearAvgPoints >= 0.4 ||
        Math.abs(c.netPointsNear) >= 0.3
    );
    const list = active.length > 0 ? active : clubs;
    return showAll ? list : list.slice(0, defaultVisibleCount);
  }, [clubs, showAll, defaultVisibleCount]);

  const maxAbsNet = useMemo(() => {
    return Math.max(
      2,
      ...clubs.map((c) => Math.abs(c.netPointsNear))
    );
  }, [clubs]);

  const { csKeepList, csBreakList } = useMemo(() => {
    const keep = clubs
      .filter((c) => c.csRankSwing >= 1500 && c.csStatus !== "blank")
      .sort((a, b) => b.csRankSwing - a.csRankSwing)
      .slice(0, 6);
    const brk = clubs
      .filter((c) => c.csRankSwing <= -1500 && c.csStatus !== "blank")
      .sort((a, b) => a.csRankSwing - b.csRankSwing)
      .slice(0, 6);
    return { csKeepList: keep, csBreakList: brk };
  }, [clubs]);

  if (clubs.length === 0) return null;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-navy text-pitch">
            <Building2 className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-navy">
              {copy.clubSectionTitle}
            </h3>
            <p className="text-xs text-slate-500">{copy.clubSectionSubtitle}</p>
          </div>
        </div>

        <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMode("impact")}
            className={cn(
              "rounded-full px-3 py-1 transition",
              mode === "impact"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.clubTabImpact}
          </button>
          <button
            type="button"
            onClick={() => setMode("clean_sheets")}
            className={cn(
              "rounded-full px-3 py-1 transition",
              mode === "clean_sheets"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.clubTabCleanSheets}
          </button>
        </div>
      </div>

      {mode === "impact" ? (
        <div className="p-3 sm:p-4">
          <div className="mb-2 grid grid-cols-12 items-center gap-2 border-b border-slate-100 pb-2 text-xs font-bold text-slate-500">
            <span className="col-span-4">{copy.colClub}</span>
            <span className="col-span-2 text-center">{copy.colYourPts}</span>
            <span className="col-span-2 text-center">{copy.colNearAvg}</span>
            <span className="col-span-4 text-end">{copy.colClubNet}</span>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleImpactClubs.map((club) => {
              const isPos = club.netPointsNear > 0.1;
              const isNeg = club.netPointsNear < -0.1;
              const widthPct = Math.min(
                100,
                Math.round((Math.abs(club.netPointsNear) / maxAbsNet) * 100)
              );

              return (
                <div
                  key={club.teamId}
                  className="grid grid-cols-12 items-center gap-2 py-2.5 text-xs"
                >
                  <div className="col-span-4 flex min-w-0 items-center gap-2">
                    <TeamBadge
                      code={club.teamCode}
                      shortName={club.teamShort}
                      className="size-5 shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="block truncate font-extrabold text-navy">
                        {club.teamShort}
                      </span>
                      <div className="mt-1 h-1 w-14 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            isPos
                              ? "bg-pitch-strong"
                              : isNeg
                                ? "bg-danger"
                                : "bg-slate-300"
                          )}
                          style={{ width: `${Math.max(8, widthPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="col-span-2 text-center">
                    <span
                      dir="ltr"
                      className={cn(
                        "inline-block rounded-md px-2 py-0.5 font-black tabular-nums",
                        club.yourPoints > 0
                          ? "bg-navy/5 text-navy"
                          : "text-slate-400"
                      )}
                    >
                      {club.yourPoints}
                    </span>
                  </div>

                  <div className="col-span-2 text-center">
                    <span
                      dir="ltr"
                      className="font-bold tabular-nums text-slate-600"
                    >
                      {club.nearAvgPoints.toFixed(1)}
                    </span>
                  </div>

                  <div className="col-span-4 flex flex-col items-end gap-0.5">
                    <span
                      dir="ltr"
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums",
                        isPos
                          ? "live-arrow-up-light"
                          : isNeg
                            ? "live-arrow-down-light"
                            : "bg-slate-100 text-slate-500"
                      )}
                    >
                      {isPos ? (
                        <TrendingUp className="size-3" aria-hidden />
                      ) : isNeg ? (
                        <TrendingDown className="size-3" aria-hidden />
                      ) : null}
                      {club.netPointsNear > 0
                        ? `+${club.netPointsNear.toFixed(1)}`
                        : club.netPointsNear.toFixed(1)}
                    </span>
                    {Math.abs(club.ranksSwungNear) >= 1_000 && (
                      <span
                        className={cn(
                          "text-xs font-bold tabular-nums",
                          isPos ? "text-pitch-strong" : "text-danger"
                        )}
                      >
                        {isPos
                          ? format(copy.ranksUpCompact, {
                              ranks: formatCompactRankPlaces(
                                club.ranksSwungNear,
                                copy
                              ),
                            })
                          : format(copy.ranksDownCompact, {
                              ranks: formatCompactRankPlaces(
                                club.ranksSwungNear,
                                copy
                              ),
                            })}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {clubs.length > defaultVisibleCount && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 py-2 text-xs font-bold text-navy transition hover:bg-slate-100"
            >
              {showAll ? (
                <>
                  {copy.clubShowLess}
                  <ChevronUp className="size-3.5" aria-hidden />
                </>
              ) : (
                <>
                  {format(copy.clubShowAll, { count: clubs.length })}
                  <ChevronDown className="size-3.5" aria-hidden />
                </>
              )}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-3 sm:grid-cols-2 sm:p-4">
          <div className="rounded-xl border border-pitch-strong/20 bg-pitch-soft/30 p-3">
            <div className="mb-2.5 flex items-center gap-2">
              <ShieldCheck
                className="size-4 shrink-0 text-pitch-strong"
                aria-hidden
              />
              <h4 className="text-xs font-extrabold text-navy">
                {copy.csHelpKeepHeading}
              </h4>
            </div>
            {csKeepList.length === 0 ? (
              <p className="text-xs text-slate-500">{copy.csEmptyState}</p>
            ) : (
              <div className="space-y-2">
                {csKeepList.map((club) => (
                  <div
                    key={`keep-${club.teamId}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/80 bg-white px-2.5 py-2 shadow-2xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge
                        code={club.teamCode}
                        shortName={club.teamShort}
                        className="size-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-navy">
                            {club.teamShort}
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-xs font-bold",
                              club.csStatus === "locked" ||
                                club.csStatus === "live_intact"
                                ? "bg-pitch-soft text-pitch-strong"
                                : club.csStatus === "wiped"
                                  ? "bg-danger/10 text-danger"
                                  : "bg-slate-100 text-slate-600"
                            )}
                          >
                            {csStatusLabel(club.csStatus, copy)}
                          </span>
                        </div>
                        <span className="block truncate text-xs text-slate-500">
                          {format(copy.csCoverageLine, {
                            yours: club.yourCsCoverage,
                            rivals: club.nearCsEoPercent,
                          })}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-pitch-soft px-2 py-0.5 text-xs font-extrabold tabular-nums text-pitch-strong">
                      +{formatCompactRankPlaces(club.csRankSwing, copy)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-danger/20 bg-danger/5 p-3">
            <div className="mb-2.5 flex items-center gap-2">
              <ShieldOff className="size-4 shrink-0 text-danger" aria-hidden />
              <h4 className="text-xs font-extrabold text-navy">
                {copy.csHelpBreakHeading}
              </h4>
            </div>
            {csBreakList.length === 0 ? (
              <p className="text-xs text-slate-500">{copy.csEmptyState}</p>
            ) : (
              <div className="space-y-2">
                {csBreakList.map((club) => (
                  <div
                    key={`break-${club.teamId}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/80 bg-white px-2.5 py-2 shadow-2xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <TeamBadge
                        code={club.teamCode}
                        shortName={club.teamShort}
                        className="size-5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-navy">
                            {club.teamShort}
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-xs font-bold",
                              club.csStatus === "wiped"
                                ? "bg-pitch-soft text-pitch-strong"
                                : club.csStatus === "locked" ||
                                    club.csStatus === "live_intact"
                                  ? "bg-danger/10 text-danger"
                                  : "bg-slate-100 text-slate-600"
                            )}
                          >
                            {csStatusLabel(club.csStatus, copy)}
                          </span>
                        </div>
                        <span className="block truncate text-xs text-slate-500">
                          {format(copy.csCoverageLine, {
                            yours: club.yourCsCoverage,
                            rivals: club.nearCsEoPercent,
                          })}
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-danger/10 px-2 py-0.5 text-xs font-extrabold tabular-nums text-danger">
                      {copy.csBreakAction}: +
                      {formatCompactRankPlaces(Math.abs(club.csRankSwing), copy)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
