"use client";

import { memo, useMemo, useState, useTransition } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { ClubRankImpactRow } from "@/lib/live-scoring";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol } from "./live-format";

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

function csStatusPriority(status: ClubRankImpactRow["csStatus"]): number {
  switch (status) {
    case "live_intact":
      return 0;
    case "upcoming":
      return 1;
    case "locked":
      return 2;
    case "wiped":
      return 3;
    default:
      return 4;
  }
}

export const LiveClubImpactCard = memo(function LiveClubImpactCard({
  locale,
  clubs,
  initialMode = "impact",
  defaultVisibleCount = 8,
  desktopFillHeight = false,
}: {
  locale: Locale;
  clubs: ClubRankImpactRow[];
  initialMode?: "impact" | "clean_sheets";
  defaultVisibleCount?: number;
  desktopFillHeight?: boolean;
}) {
  const copy = getDictionary(locale).live;
  const [mode, setMode] = useState<"impact" | "clean_sheets">(initialMode);
  const [, startTransition] = useTransition();
  const [showAllImpact, setShowAllImpact] = useState(defaultVisibleCount >= 20);
  const [showAllCs, setShowAllCs] = useState(defaultVisibleCount >= 20);

  const allImpactClubs = useMemo(() => {
    const active = clubs.filter(
      (c) =>
        c.yourPoints > 0 ||
        c.nearAvgPoints >= 0.4 ||
        Math.abs(c.netPointsNear) >= 0.3
    );
    return active.length > 0 ? active : clubs;
  }, [clubs]);

  const visibleImpactClubs = useMemo(() => {
    return showAllImpact
      ? allImpactClubs
      : allImpactClubs.slice(0, defaultVisibleCount);
  }, [allImpactClubs, showAllImpact, defaultVisibleCount]);

  const allCsClubs = useMemo(() => {
    return clubs
      .filter(
        (c) =>
          c.csStatus !== "blank" &&
          (c.yourCsCoverage > 0 || c.nearCsEoPercent >= 15) &&
          Math.abs(c.csRankSwing) >= 100
      )
      .sort(
        (a, b) =>
          csStatusPriority(a.csStatus) - csStatusPriority(b.csStatus) ||
          Math.abs(b.csRankSwing) - Math.abs(a.csRankSwing)
      );
  }, [clubs]);

  const visibleCsClubs = useMemo(() => {
    return showAllCs ? allCsClubs : allCsClubs.slice(0, defaultVisibleCount);
  }, [allCsClubs, showAllCs, defaultVisibleCount]);

  if (clubs.length === 0) return null;

  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs",
        desktopFillHeight && "lg:flex lg:h-full lg:min-h-0 lg:flex-col"
      )}
    >
      {/* Clean Broadcast Header with Signature Vertical Section Marker */}
      <div className="flex shrink-0 flex-col gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
            />
            <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
              {copy.clubSectionTitle}
            </h3>
          </div>
          <p className="mt-1 ps-3 text-xs leading-relaxed text-slate-500">
            {mode === "impact" ? copy.clubSectionSubtitle : copy.clubCsSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:shrink-0">
          <button
            type="button"
            onClick={() => startTransition(() => setMode("impact"))}
            className={cn(
              "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
              mode === "impact"
                ? "bg-navy text-pitch shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.clubTabImpact}
          </button>
          <button
            type="button"
            onClick={() => startTransition(() => setMode("clean_sheets"))}
            className={cn(
              "h-8 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
              mode === "clean_sheets"
                ? "bg-navy text-pitch shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.clubTabCleanSheets}
          </button>
        </div>
      </div>

      {mode === "impact" ? (
        <div
          className={cn(
            desktopFillHeight && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
          )}
        >
          {/* Clean 4-Column Scoreboard Header */}
          <div className="grid shrink-0 grid-cols-12 items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500 sm:px-4">
            <span className="col-span-4">{copy.colClub}</span>
            <span className="col-span-2 text-center">{copy.colYourPts}</span>
            <span className="col-span-2 text-center">{copy.colNearAvg}</span>
            <span className="col-span-4 text-end">{copy.colClubNet}</span>
          </div>

          <div
            className={cn(
              desktopFillHeight && "lg:relative lg:min-h-0 lg:flex-1"
            )}
          >
            <div
              className={cn(
                "divide-y divide-slate-100/90",
                desktopFillHeight &&
                  "live-thin-scroll lg:absolute lg:inset-0 lg:overflow-y-auto"
              )}
            >
              {(desktopFillHeight ? allImpactClubs : visibleImpactClubs).map(
                (club, idx) => {
                  const hiddenOnMobileOnly =
                    desktopFillHeight &&
                    !showAllImpact &&
                    idx >= defaultVisibleCount;
                  const hasSwing = Math.abs(club.ranksSwungNear) >= 10;
                  const isPos = club.ranksSwungNear > 0;
                  const isNeg = club.ranksSwungNear < 0;
                  const compactRank = hasSwing
                    ? formatCompactRankSymbol(club.ranksSwungNear)
                    : null;
                  const netPtsLabel =
                    club.netPointsNear > 0
                      ? `+${club.netPointsNear.toFixed(1)}`
                      : club.netPointsNear.toFixed(1);

                  return (
                    <div
                      key={club.teamId}
                      className={cn(
                        "live-row-cv grid grid-cols-12 items-center gap-2 px-3.5 py-2.5 transition-colors hover:bg-slate-50/60 sm:px-4",
                        hiddenOnMobileOnly && "hidden lg:grid"
                      )}
                    >
                      <div className="col-span-4 flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-6 w-0.5 shrink-0 rounded-full",
                            hasSwing && isPos
                              ? "bg-pitch-strong"
                              : hasSwing && isNeg
                                ? "bg-danger"
                                : "bg-slate-200"
                          )}
                        />
                        <TeamBadge
                          code={club.teamCode}
                          shortName={club.teamShort}
                          className="size-6 shrink-0"
                        />
                        <span
                          dir="ltr"
                          className="truncate font-heading text-sm font-extrabold tracking-wide text-navy"
                        >
                          {club.teamShort}
                        </span>
                      </div>

                      <div className="col-span-2 text-center">
                        <span
                          dir="ltr"
                          className={cn(
                            "inline-block font-heading text-sm font-black tabular-nums",
                            club.yourPoints > 0 ? "text-navy" : "text-slate-400"
                          )}
                        >
                          {club.yourPoints}
                        </span>
                      </div>

                      <div className="col-span-2 text-center">
                        <span
                          dir="ltr"
                          className="inline-block font-heading text-sm font-bold tabular-nums text-slate-500"
                        >
                          {club.nearAvgPoints.toFixed(1)}
                        </span>
                      </div>

                      <div className="col-span-4 flex flex-col items-end justify-center gap-0.5">
                        {compactRank ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "inline-flex items-center rounded-lg px-2 py-0.5 font-heading text-xs font-extrabold whitespace-nowrap tabular-nums",
                              isPos
                                ? "live-arrow-up-light"
                                : "live-arrow-down-light"
                            )}
                          >
                            {isPos ? `▲ +${compactRank}` : `▼ -${compactRank}`}
                          </span>
                        ) : (
                          <span
                            dir="ltr"
                            className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 font-heading text-xs font-extrabold tabular-nums text-slate-400"
                          >
                            0
                          </span>
                        )}
                        <span
                          dir="ltr"
                          className="font-heading text-[length:var(--text-live-micro)] font-bold tabular-nums text-slate-400"
                        >
                          {netPtsLabel}
                        </span>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          </div>

          {allImpactClubs.length > defaultVisibleCount ? (
            <div
              className={cn(
                "border-t border-slate-100 p-3",
                desktopFillHeight && "lg:hidden"
              )}
            >
              <button
                type="button"
                onClick={() => setShowAllImpact((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 py-2 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
              >
                {showAllImpact ? (
                  <>
                    {copy.clubShowLess}
                    <ChevronUp className="size-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {format(copy.clubShowAll, { count: allImpactClubs.length })}
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          ) : null}
        </div>
      ) : allCsClubs.length === 0 ? (
        <p
          className={cn(
            "px-4 py-8 text-center text-xs font-semibold text-slate-500",
            desktopFillHeight &&
              "lg:flex lg:flex-1 lg:items-center lg:justify-center"
          )}
        >
          {copy.csEmptyState}
        </p>
      ) : (
        <div
          className={cn(
            desktopFillHeight && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
          )}
        >
          {/* Clean 4-Column Clean Sheet Table (zero truncation, zero overlapping pills) */}
          <div className="grid shrink-0 grid-cols-12 items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500 sm:px-4">
            <span className="col-span-4">{copy.colClub}</span>
            <span className="col-span-2 text-center">{copy.colCsYourDef}</span>
            <span className="col-span-2 text-center">{copy.colCsRivalDef}</span>
            <span className="col-span-4 text-end">{copy.colClubNet}</span>
          </div>

          <div
            className={cn(
              desktopFillHeight && "lg:relative lg:min-h-0 lg:flex-1"
            )}
          >
            <div
              className={cn(
                "divide-y divide-slate-100/90",
                desktopFillHeight &&
                  "live-thin-scroll lg:absolute lg:inset-0 lg:overflow-y-auto"
              )}
            >
              {(desktopFillHeight ? allCsClubs : visibleCsClubs).map(
                (club, idx) => {
                  const hiddenOnMobileOnly =
                    desktopFillHeight &&
                    !showAllCs &&
                    idx >= defaultVisibleCount;
                  const isPositiveStake = club.csRankSwing > 0;
                  const compactRank = formatCompactRankSymbol(club.csRankSwing);
                  const isKept =
                    club.csStatus === "locked" ||
                    club.csStatus === "live_intact";
                  const isWiped = club.csStatus === "wiped";
                  const isUpcoming = club.csStatus === "upcoming";
                  const rivalDefAvg = (club.nearCsEoPercent / 100).toFixed(1);

                  return (
                    <div
                      key={`cs-${club.teamId}`}
                      className={cn(
                        "live-row-cv grid grid-cols-12 items-center gap-2 px-3.5 py-2.5 transition-colors hover:bg-slate-50/60 sm:px-4",
                        isWiped && "bg-slate-50/35",
                        hiddenOnMobileOnly && "hidden lg:grid"
                      )}
                    >
                  <div className="col-span-4 flex min-w-0 items-center gap-2.5">
                    <TeamBadge
                      code={club.teamCode}
                      shortName={club.teamShort}
                      className={cn("size-6 shrink-0", isWiped && "opacity-75")}
                    />
                    <div className="min-w-0">
                      <span
                        dir="ltr"
                        className="block truncate font-heading text-sm leading-tight font-extrabold tracking-wide text-navy"
                      >
                        {club.teamShort}
                      </span>
                      <span className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap text-[length:var(--text-live-micro)] leading-none font-bold">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            club.csStatus === "live_intact"
                              ? "bg-pitch animate-live-pulse"
                              : club.csStatus === "locked"
                                ? "bg-pitch-strong"
                                : isUpcoming
                                  ? "bg-slate-400"
                                  : "bg-slate-300"
                          )}
                        />
                        <span
                          className={cn(
                            isKept
                              ? "text-pitch-strong"
                              : isUpcoming
                                ? "text-slate-500"
                                : "text-slate-400"
                          )}
                        >
                          {csStatusLabel(club.csStatus, copy)}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="col-span-2 text-center">
                    <span
                      dir="ltr"
                      className={cn(
                        "inline-block font-heading text-sm font-black tabular-nums",
                        club.yourCsCoverage > 0
                          ? "text-navy"
                          : "text-slate-400"
                      )}
                    >
                      {club.yourCsCoverage}
                    </span>
                  </div>

                  <div className="col-span-2 text-center">
                    <span
                      dir="ltr"
                      className="inline-block font-heading text-sm font-bold tabular-nums text-slate-500"
                    >
                      {rivalDefAvg}
                    </span>
                  </div>

                  <div className="col-span-4 flex flex-col items-end justify-center gap-0.5">
                    {isWiped ? (
                      <>
                        <span
                          dir="ltr"
                          className="inline-flex items-center rounded-lg bg-slate-100 px-2 py-0.5 font-heading text-xs font-extrabold whitespace-nowrap tabular-nums text-slate-400 line-through"
                        >
                          {isPositiveStake
                            ? `▲ +${compactRank}`
                            : `▼ -${compactRank}`}
                        </span>
                        <span
                          className={cn(
                            "text-[length:var(--text-live-micro)] font-bold",
                            isPositiveStake
                              ? "text-danger/80"
                              : "text-pitch-strong"
                          )}
                        >
                          {isPositiveStake
                            ? copy.csOutcomeMissed
                            : copy.csOutcomeDodged}
                        </span>
                      </>
                    ) : (
                      <>
                        <span
                          dir="ltr"
                          className={cn(
                            "inline-flex items-center rounded-lg px-2 py-0.5 font-heading text-xs font-extrabold whitespace-nowrap tabular-nums",
                            isPositiveStake
                              ? "live-arrow-up-light"
                              : "live-arrow-down-light"
                          )}
                        >
                          {isPositiveStake
                            ? `▲ +${compactRank}`
                            : `▼ -${compactRank}`}
                        </span>
                        {isUpcoming ? (
                          <span className="text-[length:var(--text-live-micro)] font-bold text-slate-400">
                            {copy.csOutcomeIfKept}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          </div>

          {allCsClubs.length > defaultVisibleCount ? (
            <div
              className={cn(
                "border-t border-slate-100 p-3",
                desktopFillHeight && "lg:hidden"
              )}
            >
              <button
                type="button"
                onClick={() => setShowAllCs((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 py-2 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
              >
                {showAllCs ? (
                  <>
                    {copy.clubShowLess}
                    <ChevronUp className="size-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    {format(copy.clubShowAll, { count: allCsClubs.length })}
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
});
