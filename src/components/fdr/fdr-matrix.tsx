"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pin,
} from "lucide-react";
import { FdrMatrixCell } from "@/components/fdr/fdr-cell";
import { fdrColour, fdrInk } from "@/components/fdr/palette";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type {
  FdrClubRow,
  FdrGameweekDto,
  FdrMode,
  FdrSort,
} from "@/lib/fdr-model";
import { cn } from "@/lib/utils";

/**
 * Interactive 20-Club Broadcast FDR Matrix:
 * - Single unified `sticky start-0` column holding `[Rank · Pin · Crest + Club | Avg]`
 *   so there are zero multi-sticky seam glitches and both the club identity and
 *   its window difficulty score stay pinned while scrolling horizontally.
 * - Zero horizontal scroll on Desktop (`lg+`) for `Next 3 · 5 · 8 · 10`; smooth
 *   horizontal scroll with directional step buttons on `Full` (`> 10` GWs) and
 *   on narrow mobile viewports (`> 3` GWs).
 */
export function FdrMatrix({
  rows,
  windowGameweeks,
  defaultOpenGwId,
  mode,
  sort,
  locale,
  pinnedIds,
  onSortChange,
  onTogglePin,
}: {
  rows: readonly FdrClubRow[];
  windowGameweeks: readonly FdrGameweekDto[];
  defaultOpenGwId: number;
  mode: FdrMode;
  sort: FdrSort;
  locale: Locale;
  pinnedIds: ReadonlySet<number>;
  onSortChange: (sort: FdrSort) => void;
  onTogglePin: (teamId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fdr;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  const gwCount = windowGameweeks.length;
  const fitsDesktopViewport = gwCount <= 10;
  const firstGwId = windowGameweeks[0]?.id ?? defaultOpenGwId;

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxOffset = Math.max(0, el.scrollWidth - el.clientWidth);
    const currentOffset = Math.abs(el.scrollLeft);
    setCanScrollBack(currentOffset > 4);
    setCanScrollForward(maxOffset > 6 && currentOffset < maxOffset - 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ left: 0 });
    updateScrollState();
  }, [firstGwId, gwCount, locale, updateScrollState]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollState();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateScrollState())
        : null;
    observer?.observe(el);

    return () => observer?.disconnect();
  }, [rows.length, gwCount, updateScrollState]);

  const stepHorizontalScroll = useCallback(
    (direction: "backward" | "forward") => {
      const el = scrollRef.current;
      if (!el) return;
      const step = Math.max(220, Math.round(el.clientWidth * 0.55));
      const isRtl = locale === "ar";
      const delta =
        direction === "forward"
          ? isRtl
            ? -step
            : step
          : isRtl
            ? step
            : -step;
      el.scrollBy({ left: delta, behavior: "smooth" });
    },
    [locale]
  );

  if (rows.length === 0 || gwCount === 0) {
    return null;
  }

  const avgActive = sort === "easiest" || sort === "hardest";

  return (
    <div className="relative w-full max-w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      {/* Desktop Horizontal Scroll Assist Bar when Full Season (> 10 GWs) overflows */}
      {!fitsDesktopViewport && (canScrollBack || canScrollForward) ? (
        <div className="hidden items-center justify-end gap-1.5 border-b border-border/70 bg-slate-50/90 px-3 py-1.5 lg:flex">
          <button
            type="button"
            disabled={!canScrollBack}
            aria-label={copy.table.scrollBackwardAria}
            onClick={() => stepHorizontalScroll("backward")}
            className="btn-social inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-navy transition-opacity disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </button>
          <button
            type="button"
            disabled={!canScrollForward}
            aria-label={copy.table.scrollForwardAria}
            onClick={() => stepHorizontalScroll("forward")}
            className="btn-social inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-navy transition-opacity disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </button>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        onScroll={updateScrollState}
        className={cn(
          "relative w-full max-w-full overflow-x-auto",
          fitsDesktopViewport && "lg:overflow-x-visible"
        )}
      >
        <table
          className={cn(
            "w-full border-collapse",
            fitsDesktopViewport && "lg:table-fixed"
          )}
        >
          <caption className="sr-only">{copy.table.caption}</caption>

          {fitsDesktopViewport ? (
            <colgroup className="hidden lg:table-column-group">
              <col className="w-[var(--fdr-sticky-lg-w)]" />
              {windowGameweeks.map((gw) => (
                <col key={gw.id} />
              ))}
            </colgroup>
          ) : null}

          <thead className="bg-navy text-white">
            <tr className="h-10 sm:h-11">
              {/* Pinned Start Column Header: Club + Schedule Avg */}
              <th
                scope="col"
                className={cn(
                  "sticky start-0 z-20 w-[var(--fdr-sticky-mobile-w)] min-w-[var(--fdr-sticky-mobile-w)] max-w-[var(--fdr-sticky-mobile-w)] border-e border-white/12 bg-navy px-2 sm:w-[var(--fdr-sticky-sm-w)] sm:min-w-[var(--fdr-sticky-sm-w)] sm:max-w-[var(--fdr-sticky-sm-w)] sm:px-3 lg:w-[var(--fdr-sticky-lg-w)] lg:min-w-[var(--fdr-sticky-lg-w)] lg:max-w-[var(--fdr-sticky-lg-w)]",
                  canScrollBack && "fdr-sticky-shadow"
                )}
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSortChange("alpha")}
                    className={cn(
                      "text-chart-axis group inline-flex cursor-pointer items-center gap-1 font-sans font-extrabold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/75 sm:text-xs",
                      sort === "alpha"
                        ? "text-pitch"
                        : "text-white/85 hover:text-white"
                    )}
                  >
                    <span>{copy.table.clubColumn}</span>
                    {sort === "alpha" ? (
                      <ArrowUp
                        aria-hidden="true"
                        className="size-3 shrink-0 text-pitch"
                      />
                    ) : (
                      <ArrowUpDown
                        aria-hidden="true"
                        className="size-3 shrink-0 opacity-35 transition-opacity group-hover:opacity-80"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    title={copy.table.avgTooltip}
                    onClick={() =>
                      onSortChange(sort === "easiest" ? "hardest" : "easiest")
                    }
                    className={cn(
                      "text-chart-axis group inline-flex cursor-pointer items-center gap-0.5 font-sans font-extrabold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/75 sm:gap-1 sm:text-xs",
                      avgActive
                        ? "text-pitch"
                        : "text-white/85 hover:text-white"
                    )}
                  >
                    <span>{copy.table.avgColumn}</span>
                    {sort === "easiest" ? (
                      <ArrowUp
                        aria-hidden="true"
                        className="size-3 shrink-0 text-pitch"
                      />
                    ) : sort === "hardest" ? (
                      <ArrowDown
                        aria-hidden="true"
                        className="size-3 shrink-0 text-pitch"
                      />
                    ) : (
                      <ArrowUpDown
                        aria-hidden="true"
                        className="size-3 shrink-0 opacity-35 transition-opacity group-hover:opacity-80"
                      />
                    )}
                  </button>
                </div>
              </th>

              {/* Gameweek Column Headers */}
              {windowGameweeks.map((gw) => {
                const isOpenGw = gw.id === defaultOpenGwId;

                return (
                  <th
                    key={gw.id}
                    scope="col"
                    title={format(copy.gwColumnFull, { gw: gw.id })}
                    className={cn(
                      "min-w-[var(--fdr-gw-mobile-w)] px-1 text-center whitespace-nowrap sm:min-w-[var(--fdr-gw-col-min-w)] sm:px-1.5",
                      fitsDesktopViewport && "lg:min-w-0",
                      isOpenGw && "bg-navy-light"
                    )}
                  >
                    <div className="inline-flex flex-col items-center justify-center leading-none">
                      <span
                        className={cn(
                          "text-chart-axis font-sans font-extrabold tabular-nums sm:text-xs",
                          isOpenGw ? "text-pitch" : "text-white/90"
                        )}
                      >
                        {format(copy.gwColumn, { gw: gw.id })}
                      </span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-border/80">
            {rows.map((row) => {
              const clubFull = clubDisplayName(row.team, locale, dictionary);
              const isPinned = pinnedIds.has(row.team.id);

              const avgBg = fdrColour(row.summaryBucket);
              const avgInk = fdrInk(row.summaryBucket);
              const isTopThreeEase = row.scheduleRank <= 3;

              return (
                <tr
                  key={row.team.id}
                  className={cn(
                    "group min-h-[var(--fdr-row-min-h)] transition-colors",
                    isPinned
                      ? "bg-sky/8"
                      : "even:bg-slate-50/65 hover:bg-sky/5"
                  )}
                >
                  {/* Sticky Start Cell: Rank + Pin + Crest + Club Link + Avg Badge */}
                  <td
                    className={cn(
                      "sticky start-0 z-10 w-[var(--fdr-sticky-mobile-w)] min-w-[var(--fdr-sticky-mobile-w)] max-w-[var(--fdr-sticky-mobile-w)] border-e border-border/80 px-1.5 py-1.5 transition-colors sm:w-[var(--fdr-sticky-sm-w)] sm:min-w-[var(--fdr-sticky-sm-w)] sm:max-w-[var(--fdr-sticky-sm-w)] sm:px-3 lg:w-[var(--fdr-sticky-lg-w)] lg:min-w-[var(--fdr-sticky-lg-w)] lg:max-w-[var(--fdr-sticky-lg-w)]",
                      isPinned
                        ? "bg-sky-soft group-hover:bg-sky-soft"
                        : "bg-card group-even:bg-slate-50 group-hover:bg-slate-50",
                      canScrollBack && "fdr-sticky-shadow"
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5 sm:gap-2">
                      {/* Start cluster: Ease Rank + Pin + Club Link */}
                      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                        <span
                          className={cn(
                            "text-chip-gw inline-flex size-5 shrink-0 items-center justify-center rounded-md font-sans font-extrabold tabular-nums sm:size-6 sm:text-xs",
                            isTopThreeEase
                              ? "bg-pitch-soft text-pitch-strong"
                              : "bg-muted/75 text-muted-foreground"
                          )}
                        >
                          {row.scheduleRank}
                        </span>

                        <button
                          type="button"
                          aria-pressed={isPinned}
                          aria-label={
                            isPinned
                              ? format(copy.pin.unpinClubAria, {
                                  club: clubFull,
                                })
                              : format(copy.pin.pinClubAria, {
                                  club: clubFull,
                                })
                          }
                          title={
                            isPinned
                              ? format(copy.pin.unpinClubAria, {
                                  club: clubFull,
                                })
                              : format(copy.pin.pinClubAria, {
                                  club: clubFull,
                                })
                          }
                          onClick={() => onTogglePin(row.team.id)}
                          className={cn(
                            "hidden size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:inline-flex",
                            isPinned
                              ? "border-sky-strong/40 bg-sky/15 text-sky-strong"
                              : "border-transparent text-muted-foreground/55 hover:border-border hover:bg-muted/60 hover:text-navy"
                          )}
                        >
                          <Pin aria-hidden="true" className="size-3.5" />
                        </button>

                        <Link
                          href={localePath(
                            locale,
                            `/players?team=${row.team.id}`
                          )}
                          aria-label={format(copy.table.scoutClubAria, {
                            club: clubFull,
                          })}
                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-0.5 outline-none hover:text-action focus-visible:ring-2 focus-visible:ring-ring/60 sm:gap-2"
                        >
                          <TeamBadge
                            code={row.team.code}
                            shortName={row.team.shortName}
                            className="size-5 shrink-0 sm:size-6"
                          />
                          <span
                            dir="ltr"
                            className="text-chip-name font-sans font-extrabold whitespace-nowrap text-navy sm:hidden"
                          >
                            {row.team.shortName}
                          </span>
                          <span className="hidden truncate text-xs font-bold text-navy sm:inline lg:text-sm">
                            {clubFull}
                          </span>
                        </Link>
                      </div>

                      {/* Trailing cluster: DGW / BGW micro-tags + Schedule Avg Pill */}
                      <div className="flex shrink-0 items-center gap-1">
                        {row.doubleCount > 0 ? (
                          <span className="text-chip-gw hidden rounded-sm border border-pitch-strong/30 bg-pitch-soft px-1 py-0.5 font-extrabold text-pitch-strong tabular-nums md:inline-block">
                            {format(copy.legend.dgwCount, {
                              count: row.doubleCount,
                            })}
                          </span>
                        ) : null}

                        {row.blankCount > 0 ? (
                          <span className="text-chip-gw hidden rounded-sm border border-slate-300 bg-slate-200/80 px-1 py-0.5 font-bold text-slate-700 tabular-nums md:inline-block">
                            {format(copy.legend.bgwCount, {
                              count: row.blankCount,
                            })}
                          </span>
                        ) : null}

                        <span
                          dir="ltr"
                          title={`${copy.table.avgTooltip}: ${row.averageDifficulty.toFixed(2)}`}
                          style={{
                            backgroundColor: avgBg
                              ? `var(${avgBg})`
                              : undefined,
                            color: `var(${avgInk})`,
                          }}
                          className={cn(
                            "text-chip-gw inline-flex h-6 min-w-10 items-center justify-center rounded-sm border px-1 font-sans font-extrabold tabular-nums sm:h-7 sm:min-w-12 sm:px-1.5 sm:text-xs",
                            row.summaryBucket === 3
                              ? "border-slate-300/95"
                              : "border-black/10"
                          )}
                        >
                          {row.averageDifficulty.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* Gameweek Fixture Cells */}
                  {row.cells.map((cell) => (
                    <td
                      key={cell.gameweekId}
                      className={cn(
                        "min-w-[var(--fdr-gw-mobile-w)] p-1 align-middle sm:min-w-[var(--fdr-gw-col-min-w)] sm:p-1.5",
                        fitsDesktopViewport && "lg:min-w-0",
                        cell.gameweekId === defaultOpenGwId && "bg-pitch/4"
                      )}
                    >
                      <FdrMatrixCell
                        team={row.team}
                        cell={cell}
                        mode={mode}
                        locale={locale}
                        dictionary={dictionary}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
