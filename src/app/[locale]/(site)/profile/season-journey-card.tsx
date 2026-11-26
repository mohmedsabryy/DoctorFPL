"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronDown, TrendingDown, TrendingUp } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import {
  getChipImageSrc,
  type FplChipCode,
  type FplManagerHistory,
} from "@/lib/profile";
import { cn } from "@/lib/utils";

type ViewMode = "points" | "rank";

const numberFormat = new Intl.NumberFormat("en-US");
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function chipDisplayName(
  code: FplChipCode,
  chipsCopy: Dictionary["settings"]["fplId"]["chips"]
): string {
  switch (code) {
    case "wildcard":
      return chipsCopy.wildcard.name;
    case "freehit":
      return chipsCopy.freehit.name;
    case "bboost":
      return chipsCopy.bboost.name;
    case "3xc":
      return chipsCopy.tripleCaptain.name;
  }
}

export function SeasonJourneyCard({
  locale,
  linked,
  history,
  gwAverages,
  focusedGw,
  onSelectGw,
}: {
  locale: Locale;
  linked: boolean;
  history: FplManagerHistory | null;
  gwAverages: Record<number, number>;
  focusedGw: number | null;
  onSelectGw: (gw: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.journey;
  const fplCopy = dictionary.settings.fplId;

  const [viewMode, setViewMode] = useState<ViewMode>("points");
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialScrollDoneRef = useRef(false);

  const currentLength = history?.current.length ?? 0;

  // Keep the active gameweek horizontally centered inside the scrollable chart
  // without ever hijacking the page's vertical scroll position.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (!initialScrollDoneRef.current) {
      el.scrollLeft = el.scrollWidth;
      initialScrollDoneRef.current = true;
      return;
    }

    if (focusedGw === null) return;
    const target = el.querySelector<HTMLElement>(`[data-gw="${focusedGw}"]`);
    if (!target) {
      el.scrollLeft = el.scrollWidth;
      return;
    }

    const desiredLeft =
      target.offsetLeft - el.clientWidth / 2 + target.clientWidth / 2;
    el.scrollTo({
      left: Math.max(0, desiredLeft),
      behavior: "smooth",
    });
  }, [viewMode, currentLength, focusedGw]);

  if (!linked) {
    return null;
  }

  const currentPoints = history?.current ?? [];
  const pastSeasons = history?.past ?? [];

  if (currentPoints.length === 0) {
    return (
      <section
        id="season-journey-card"
        className="profile-surface scroll-mt-20 rounded-2xl p-4 md:p-6"
      >
        <h2 className="font-sans text-lg font-bold tracking-tight text-navy">
          {copy.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {copy.emptyHistory}
        </p>

        {pastSeasons.length > 0 ? (
          <CareerTrophySection pastSeasons={pastSeasons} copy={copy} />
        ) : null}
      </section>
    );
  }

  const latestPoint = currentPoints[currentPoints.length - 1]!;
  const activePoint =
    currentPoints.find((pt) => pt.event === focusedGw) ?? latestPoint;
  const activeIndex = currentPoints.findIndex(
    (pt) => pt.event === activePoint.event
  );
  const prevPoint = activeIndex > 0 ? currentPoints[activeIndex - 1]! : null;

  const activeAvg = gwAverages[activePoint.event] ?? null;
  const activeDiff =
    activeAvg !== null ? activePoint.points - activeAvg : null;
  const activeRankDelta =
    activePoint.overallRank && prevPoint?.overallRank
      ? prevPoint.overallRank - activePoint.overallRank
      : null;

  const bestGw = currentPoints.reduce(
    (best, pt) => (pt.points > best.points ? pt : best),
    currentPoints[0]!
  );

  const rankedPoints = currentPoints.filter((pt) => pt.overallRank !== null);
  const peakRankGw =
    rankedPoints.length > 0
      ? rankedPoints.reduce(
          (best, pt) =>
            (pt.overallRank ?? Infinity) < (best.overallRank ?? Infinity)
              ? pt
              : best,
          rankedPoints[0]!
        )
      : null;

  let totalUserScored = 0;
  let totalAvgScored = 0;
  let comparedCount = 0;
  for (const pt of currentPoints) {
    const avg = gwAverages[pt.event];
    if (typeof avg === "number") {
      totalUserScored += pt.points;
      totalAvgScored += avg;
      comparedCount += 1;
    }
  }
  const netVsAvg = comparedCount > 0 ? totalUserScored - totalAvgScored : null;

  const maxBarScale = Math.max(
    60,
    ...currentPoints.map((pt) => {
      const avg = gwAverages[pt.event] ?? 0;
      return Math.max(pt.points, avg);
    })
  );

  // Exact 1:1 coordinate step matching the w-12 axis buttons below the curve
  const colWidth = 48;
  const svgWidth = Math.max(rankedPoints.length * colWidth, colWidth);
  const ranks = rankedPoints.map((pt) => pt.overallRank!);
  const minRank = ranks.length > 0 ? Math.min(...ranks) : 1;
  const maxRank = ranks.length > 0 ? Math.max(...ranks) : 100;
  const rankSpan = Math.max(1, maxRank - minRank);

  const curveNodes = rankedPoints.map((pt, idx) => {
    const x = idx * colWidth + colWidth / 2;
    const norm =
      maxRank === minRank ? 0.5 : (pt.overallRank! - minRank) / rankSpan;
    const y = 20 + norm * 108;
    return { point: pt, x, y };
  });

  const linePoints = curveNodes
    .map((n) => `${n.x.toFixed(1)},${n.y.toFixed(1)}`)
    .join(" ");

  const areaPoints =
    curveNodes.length >= 2
      ? `${curveNodes[0]!.x.toFixed(1)},142 ${linePoints} ${curveNodes[curveNodes.length - 1]!.x.toFixed(1)},142`
      : "";

  return (
    <section
      id="season-journey-card"
      className="profile-surface scroll-mt-20 rounded-2xl p-4 md:p-6"
    >
      {/* Compact Header + Touch-Sized Segmented View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-sans text-lg font-bold tracking-tight text-navy">
          {copy.title}
        </h2>

        <div
          role="tablist"
          aria-label={copy.title}
          className="inline-flex rounded-xl border border-border bg-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "points"}
            onClick={() => setViewMode("points")}
            className={cn(
              "min-h-11 cursor-pointer rounded-lg px-3.5 text-xs font-bold transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9 md:px-3",
              viewMode === "points"
                ? "bg-navy text-white shadow-xs"
                : "text-muted-foreground hover:text-navy"
            )}
          >
            {copy.tabPoints}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "rank"}
            onClick={() => setViewMode("rank")}
            className={cn(
              "min-h-11 cursor-pointer rounded-lg px-3.5 text-xs font-bold transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9 md:px-3",
              viewMode === "rank"
                ? "bg-navy text-white shadow-xs"
                : "text-muted-foreground hover:text-navy"
            )}
          >
            {copy.tabRank}
          </button>
        </div>
      </div>

      {/* Interactive Live GW Spotlight Inspector */}
      <div className="bg-gw-spotlight mt-4 rounded-xl p-3.5 text-white shadow-sm md:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-white/15 px-2.5 py-0.5 font-heading text-xs font-extrabold tracking-wide text-sky-bright">
              {format(copy.gwBadge, { gw: activePoint.event })}
            </span>

            {activePoint.chipUsed ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-bright/35 bg-white/10 px-2.5 py-1 text-xs font-bold text-white">
                <Image
                  src={getChipImageSrc(activePoint.chipUsed)}
                  alt=""
                  width={48}
                  height={48}
                  unoptimized
                  className="size-5 shrink-0 object-contain md:size-6"
                />
                {chipDisplayName(activePoint.chipUsed, fplCopy.chips)}
              </span>
            ) : null}
          </div>

          {activePoint.overallRank !== null ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold tabular-nums text-white/90">
                {format(copy.rankAfterGw, {
                  rank: numberFormat.format(activePoint.overallRank),
                })}
              </span>
              {activeRankDelta !== null && activeRankDelta !== 0 ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-bold tabular-nums",
                    activeRankDelta > 0
                      ? "bg-pitch/20 text-pitch"
                      : "bg-danger/25 text-white"
                  )}
                >
                  {activeRankDelta > 0 ? (
                    <TrendingUp aria-hidden="true" className="size-3" />
                  ) : (
                    <TrendingDown aria-hidden="true" className="size-3" />
                  )}
                  <span dir="ltr">
                    {compactFormat.format(Math.abs(activeRankDelta))}
                  </span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
          <span className="font-heading text-2xl font-extrabold tabular-nums text-white md:text-3xl">
            {format(copy.yourPoints, { pts: activePoint.points })}
          </span>

          {activeAvg !== null ? (
            <span className="text-xs font-medium text-white/75">
              {format(copy.globalAvg, { avg: activeAvg })}
            </span>
          ) : null}

          {activeDiff !== null ? (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums",
                activeDiff > 0
                  ? "bg-pitch/20 text-pitch"
                  : activeDiff < 0
                    ? "bg-white/12 text-white/85"
                    : "bg-white/12 text-white"
              )}
            >
              {activeDiff > 0
                ? format(copy.aboveAvg, { diff: activeDiff })
                : activeDiff < 0
                  ? format(copy.belowAvg, { diff: activeDiff })
                  : copy.onAvg}
            </span>
          ) : null}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-white/10 pt-2.5 text-xs text-white/75 tabular-nums">
          <span>
            {format(copy.benchMetric, { pts: activePoint.pointsOnBench })}
          </span>
          <span>
            {format(copy.transfersMetric, { count: activePoint.transfers })}
          </span>
          {activePoint.transfersCost > 0 ? (
            <span className="font-semibold text-gold">
              {format(copy.hitMetric, { cost: activePoint.transfersCost })}
            </span>
          ) : null}
        </div>
      </div>

      {/* Scrollable 38-GW Chart Stage (Chronological LTR) */}
      <div className="mt-4">
        {viewMode === "points" ? (
          <div>
            <div
              ref={scrollRef}
              dir="ltr"
              className="touch-pan-x overflow-x-auto rounded-xl border border-border bg-slate-50/70 p-3"
            >
              <div
                className={cn(
                  "flex w-max min-w-full items-end gap-1 pt-8",
                  currentPoints.length <= 5
                    ? "justify-around"
                    : "justify-between"
                )}
              >
                {currentPoints.map((pt) => {
                  const avg = gwAverages[pt.event] ?? null;
                  const isAbove = avg === null || pt.points >= avg;
                  const isSelected = pt.event === activePoint.event;
                  const barPct = Math.max(
                    12,
                    Math.round((pt.points / maxBarScale) * 100)
                  );
                  const avgPct =
                    avg !== null
                      ? Math.min(
                          98,
                          Math.max(4, Math.round((avg / maxBarScale) * 100))
                        )
                      : null;

                  return (
                    <button
                      key={pt.event}
                      type="button"
                      data-gw={pt.event}
                      aria-label={format(copy.inspectGwAria, {
                        gw: pt.event,
                        pts: pt.points,
                      })}
                      aria-pressed={isSelected}
                      onMouseEnter={() => onSelectGw(pt.event)}
                      onFocus={() => onSelectGw(pt.event)}
                      onClick={() => onSelectGw(pt.event)}
                      className="group relative flex w-11 shrink-0 cursor-pointer flex-col items-center focus-visible:outline-none md:w-12"
                    >
                      <div className="relative flex h-36 w-full items-end justify-center md:h-40">
                        {avgPct !== null ? (
                          <span
                            aria-hidden="true"
                            style={{ bottom: `${avgPct}%` }}
                            className="pointer-events-none absolute inset-x-1 z-10 border-t border-dashed border-navy/30"
                          />
                        ) : null}

                        {pt.chipUsed ? (
                          <Image
                            src={getChipImageSrc(pt.chipUsed)}
                            alt=""
                            width={40}
                            height={40}
                            unoptimized
                            style={{ bottom: `${Math.min(85, barPct + 3)}%` }}
                            className="pointer-events-none absolute z-20 size-5 object-contain"
                          />
                        ) : null}

                        <span
                          style={{ height: `${barPct}%` }}
                          className={cn(
                            "w-7 rounded-t-md transition-all duration-200 md:w-8",
                            isAbove ? "chart-bar-above" : "chart-bar-below",
                            isSelected
                              ? "opacity-100 ring-2 ring-sky-bright ring-offset-1"
                              : "opacity-75 group-hover:opacity-100"
                          )}
                        />
                      </div>

                      <span
                        className={cn(
                          "mt-2 flex flex-col items-center rounded-md px-1.5 py-0.5 leading-tight transition-colors",
                          isSelected ? "bg-navy/8" : "group-hover:bg-navy/5"
                        )}
                      >
                        <span className="text-chart-axis font-semibold text-muted-foreground">
                          {copy.axisWord}
                        </span>
                        <span
                          className={cn(
                            "font-heading text-xs tabular-nums",
                            isSelected
                              ? "font-extrabold text-navy"
                              : "font-bold text-slate-700"
                          )}
                        >
                          {pt.event}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="chart-bar-above size-2.5 rounded-xs"
                />
                {copy.legendAbove}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="chart-bar-below size-2.5 rounded-xs"
                />
                {copy.legendBelow}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Image
                  src="/images/wildcard-480.png"
                  alt=""
                  width={28}
                  height={28}
                  unoptimized
                  className="size-4 shrink-0 object-contain"
                />
                {copy.legendChip}
              </span>
            </div>
          </div>
        ) : (
          <div
            ref={scrollRef}
            dir="ltr"
            className="touch-pan-x overflow-x-auto rounded-xl border border-border bg-slate-50/70 p-3"
          >
            <div className="mx-auto w-max">
              <svg
                width={svgWidth}
                height={148}
                viewBox={`0 0 ${svgWidth} 148`}
                className="block overflow-visible"
                role="img"
                aria-label={copy.tabRank}
              >
                {[24, 62, 100, 138].map((y) => (
                  <line
                    key={y}
                    x1="8"
                    y1={y}
                    x2={Math.max(svgWidth - 8, 8)}
                    y2={y}
                    className="stroke-slate-200"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                ))}

                {areaPoints ? (
                  <polygon points={areaPoints} className="fill-sky/12" />
                ) : null}

                {linePoints && curveNodes.length >= 2 ? (
                  <polyline
                    fill="none"
                    points={linePoints}
                    className="stroke-sky-strong"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : null}

                {curveNodes.map(({ point, x, y }) => {
                  const isSelected = point.event === activePoint.event;
                  return (
                    <g
                      key={point.event}
                      role="button"
                      tabIndex={0}
                      aria-label={format(copy.inspectGwAria, {
                        gw: point.event,
                        pts: point.points,
                      })}
                      onMouseEnter={() => onSelectGw(point.event)}
                      onFocus={() => onSelectGw(point.event)}
                      onClick={() => onSelectGw(point.event)}
                      className="cursor-pointer outline-none"
                    >
                      <circle cx={x} cy={y} r="20" className="fill-transparent" />
                      {isSelected ? (
                        <circle
                          cx={x}
                          cy={y}
                          r="8.5"
                          className="fill-pitch/25 stroke-pitch-strong"
                          strokeWidth="1.5"
                        />
                      ) : null}
                      <circle
                        cx={x}
                        cy={y}
                        r={isSelected ? "4.5" : "3.5"}
                        className={cn(
                          "transition-all",
                          isSelected
                            ? "fill-pitch-strong stroke-card"
                            : "fill-card stroke-sky-strong"
                        )}
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}
              </svg>

              <div className="mt-1 flex">
                {rankedPoints.map((pt) => {
                  const isSelected = pt.event === activePoint.event;
                  return (
                    <button
                      key={pt.event}
                      type="button"
                      data-gw={pt.event}
                      aria-label={format(copy.inspectGwAria, {
                        gw: pt.event,
                        pts: pt.points,
                      })}
                      aria-pressed={isSelected}
                      onMouseEnter={() => onSelectGw(pt.event)}
                      onFocus={() => onSelectGw(pt.event)}
                      onClick={() => onSelectGw(pt.event)}
                      className={cn(
                        "flex min-h-11 w-12 shrink-0 cursor-pointer flex-col items-center justify-center rounded-md py-1 leading-tight transition-colors focus-visible:outline-none",
                        isSelected ? "bg-navy/8" : "hover:bg-navy/5"
                      )}
                    >
                      <span className="text-chart-axis font-semibold text-muted-foreground">
                        {copy.axisWord}
                      </span>
                      <span
                        className={cn(
                          "font-heading text-xs tabular-nums",
                          isSelected
                            ? "font-extrabold text-navy"
                            : "font-bold text-slate-700"
                        )}
                      >
                        {pt.event}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Season Highlights Strip: Horizontal rows on mobile, 3 columns from md up */}
      <div className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
        <button
          type="button"
          onClick={() => onSelectGw(bestGw.event)}
          className={cn(
            "flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-start transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:flex-col md:items-start md:justify-start md:gap-1 md:p-3.5",
            activePoint.event === bestGw.event
              ? "bg-pitch-soft/45"
              : "bg-card hover:bg-slate-50"
          )}
        >
          <span className="text-xs font-medium text-muted-foreground">
            {copy.bestGwLabel}
          </span>
          <span className="font-heading text-xs font-extrabold tabular-nums text-navy md:text-sm">
            {format(copy.bestGwValue, { gw: bestGw.event, pts: bestGw.points })}
          </span>
        </button>

        {peakRankGw && peakRankGw.overallRank !== null ? (
          <button
            type="button"
            onClick={() => onSelectGw(peakRankGw.event)}
            className={cn(
              "flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-start transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:flex-col md:items-start md:justify-start md:gap-1 md:p-3.5",
              activePoint.event === peakRankGw.event
                ? "bg-sky/10"
                : "bg-card hover:bg-slate-50"
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">
              {copy.peakRankLabel}
            </span>
            <span className="font-heading text-xs font-extrabold tabular-nums text-navy md:text-sm">
              {format(copy.peakRankValue, {
                rank: numberFormat.format(peakRankGw.overallRank),
                gw: peakRankGw.event,
              })}
            </span>
          </button>
        ) : null}

        {netVsAvg !== null ? (
          <div className="flex min-h-11 items-center justify-between gap-3 bg-card px-3.5 py-2.5 text-start md:flex-col md:items-start md:justify-start md:gap-1 md:p-3.5">
            <span className="text-xs font-medium text-muted-foreground">
              {copy.netVsAvgLabel}
            </span>
            <span
              dir="ltr"
              className={cn(
                "font-heading text-xs font-extrabold tabular-nums md:text-sm",
                netVsAvg >= 0 ? "text-pitch-strong" : "text-navy"
              )}
            >
              {netVsAvg >= 0
                ? format(copy.netVsAvgPos, { diff: netVsAvg })
                : format(copy.netVsAvgNeg, { diff: netVsAvg })}
            </span>
          </div>
        ) : null}
      </div>

      {/* Career Trophy Cabinet (Past Seasons) */}
      {pastSeasons.length > 0 ? (
        <CareerTrophySection pastSeasons={pastSeasons} copy={copy} />
      ) : null}
    </section>
  );
}

function CareerTrophySection({
  pastSeasons,
  copy,
}: {
  pastSeasons: FplManagerHistory["past"];
  copy: Dictionary["settings"]["journey"];
}) {
  const [open, setOpen] = useState(false);

  const bestSeason = pastSeasons.reduce(
    (best, s) => (s.rank < best.rank ? s : best),
    pastSeasons[0]!
  );
  const newestFirst = [...pastSeasons].reverse();

  return (
    <div className="mt-5 border-t border-border pt-5 md:mt-6">
      <div className="bg-trophy-banner flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5 md:p-4">
        <div className="min-w-0">
          <span className="block text-xs font-bold text-gold-strong">
            {copy.bestFinishBadge}
          </span>
          <p className="mt-0.5 font-heading text-sm leading-snug font-extrabold text-navy md:text-base">
            {format(copy.bestFinishSummary, {
              season: bestSeason.seasonName,
              rank: numberFormat.format(bestSeason.rank),
              points: numberFormat.format(bestSeason.totalPoints),
            })}
          </p>
        </div>

        {bestSeason.rankPercent !== null ? (
          <span className="rounded-full border border-gold-strong/25 bg-card px-3 py-1 text-xs font-extrabold tabular-nums text-gold-strong shadow-2xs">
            {format(copy.topPercentChip, { percent: bestSeason.rankPercent })}
          </span>
        ) : null}
      </div>

      <button
        type="button"
        aria-expanded={open}
        aria-controls="past-seasons-panel"
        onClick={() => setOpen((prev) => !prev)}
        className="mt-3 flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-slate-50/80 px-3.5 py-2.5 text-start transition-colors hover:border-slate-300 hover:bg-slate-100/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="inline-flex items-center gap-2">
          <span className="font-sans text-xs font-bold text-navy md:text-sm">
            {copy.careerTitle}
          </span>
          <span className="rounded-full bg-navy/8 px-2 py-0.5 text-xs font-extrabold tabular-nums text-navy">
            {format(copy.careerCountBadge, { count: pastSeasons.length })}
          </span>
        </span>

        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-strong">
          <span>{open ? copy.careerHide : copy.careerShow}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
              open && "rotate-180"
            )}
          />
        </span>
      </button>

      <div
        id="past-seasons-panel"
        aria-hidden={!open}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
          open
            ? "mt-2.5 grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="overflow-hidden">
          <ul className="flex flex-col gap-2">
            {newestFirst.map((season) => (
              <li
                key={season.seasonName}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-slate-50/75 px-3.5 py-2.5"
              >
                <span
                  dir="ltr"
                  className="font-heading text-sm font-extrabold text-navy"
                >
                  {season.seasonName}
                </span>

                <div className="flex flex-wrap items-center gap-2 text-xs md:gap-2.5 md:text-sm">
                  <span className="font-semibold tabular-nums text-muted-foreground">
                    {format(copy.seasonPoints, {
                      points: numberFormat.format(season.totalPoints),
                    })}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading font-extrabold tabular-nums text-navy"
                  >
                    #{numberFormat.format(season.rank)}
                  </span>
                  {season.rankPercent !== null ? (
                    <span className="rounded-md bg-pitch-soft px-2 py-0.5 text-xs font-bold tabular-nums text-pitch-strong">
                      {format(copy.topPercentChip, {
                        percent: season.rankPercent,
                      })}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
