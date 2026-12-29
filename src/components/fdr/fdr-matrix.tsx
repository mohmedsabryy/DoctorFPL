"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { FdrMatrixCell } from "@/components/fdr/fdr-cell";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  FdrClubRow,
  FdrGameweekDto,
  FdrMode,
  FdrSort,
} from "@/lib/fdr-model";
import { cn } from "@/lib/utils";

/**
 * Interactive 20-Club Broadcast FDR Matrix:
 * - Centered `sticky start-0` Club column (`[Rank · Crest · 3-letter Code]`)
 *   across both Mobile and Desktop in Arabic and English.
 * - Zero horizontal scroll on Desktop (`lg+`) for up to `10` Gameweeks; smooth
 *   horizontal scroll with directional step buttons on `Full` (`> 10` GWs) and
 *   on narrow mobile viewports.
 */
export function FdrMatrix({
  rows,
  windowGameweeks,
  defaultOpenGwId,
  mode,
  sort,
  locale,
  onSortChange,
  maxUnscrolledDesktopGws = 10,
}: {
  rows: readonly FdrClubRow[];
  windowGameweeks: readonly FdrGameweekDto[];
  defaultOpenGwId: number;
  mode: FdrMode;
  sort: FdrSort;
  locale: Locale;
  onSortChange: (sort: FdrSort) => void;
  maxUnscrolledDesktopGws?: number;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fdr;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  const gwCount = windowGameweeks.length;
  const fitsDesktopViewport = gwCount <= maxUnscrolledDesktopGws;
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
            "w-full border-separate border-spacing-0",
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
              {/* Centered Pinned Start Column Header: Club */}
              <th
                scope="col"
                className={cn(
                  "ios-sticky-start z-20 w-[var(--fdr-sticky-mobile-w)] min-w-[var(--fdr-sticky-mobile-w)] max-w-[var(--fdr-sticky-mobile-w)] border-e border-white/12 bg-navy px-2 text-center sm:w-[var(--fdr-sticky-sm-w)] sm:min-w-[var(--fdr-sticky-sm-w)] sm:max-w-[var(--fdr-sticky-sm-w)] sm:px-3 lg:w-[var(--fdr-sticky-lg-w)] lg:min-w-[var(--fdr-sticky-lg-w)] lg:max-w-[var(--fdr-sticky-lg-w)]",
                  canScrollBack && "fdr-sticky-shadow"
                )}
              >
                <button
                  type="button"
                  onClick={() =>
                    onSortChange(sort === "alpha" ? "easiest" : "alpha")
                  }
                  className={cn(
                    "text-chart-axis group inline-flex cursor-pointer items-center justify-center gap-1 font-sans font-extrabold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/75 sm:text-xs",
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

          <tbody>
            {rows.map((row) => {
              const isTopThreeEase = row.scheduleRank <= 3;

              return (
                <tr
                  key={row.team.id}
                  className="group min-h-[var(--fdr-row-min-h)] transition-colors even:bg-slate-50/65 hover:bg-sky/5"
                >
                  {/* Centered Sticky Start Cell: [Rank · Crest · 3-Letter ShortName] */}
                  <td
                    className={cn(
                      "ios-sticky-start z-10 w-[var(--fdr-sticky-mobile-w)] min-w-[var(--fdr-sticky-mobile-w)] max-w-[var(--fdr-sticky-mobile-w)] border-e border-b border-border/80 bg-card px-1.5 py-1.5 transition-colors group-last:border-b-0 group-even:bg-slate-50 group-hover:bg-slate-50 sm:w-[var(--fdr-sticky-sm-w)] sm:min-w-[var(--fdr-sticky-sm-w)] sm:max-w-[var(--fdr-sticky-sm-w)] sm:px-2.5 lg:w-[var(--fdr-sticky-lg-w)] lg:min-w-[var(--fdr-sticky-lg-w)] lg:max-w-[var(--fdr-sticky-lg-w)]",
                      canScrollBack && "fdr-sticky-shadow"
                    )}
                  >
                    <div className="flex w-full items-center justify-center gap-1.5 sm:gap-2">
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

                      <Link
                        href={localePath(
                          locale,
                          `/players?team=${row.team.id}`
                        )}
                        aria-label={format(copy.table.scoutClubAria, {
                          club: row.team.shortName,
                        })}
                        className="inline-flex items-center gap-1.5 rounded-md py-0.5 outline-none hover:text-action focus-visible:ring-2 focus-visible:ring-ring/60 sm:gap-2"
                      >
                        <TeamBadge
                          code={row.team.code}
                          shortName={row.team.shortName}
                          className="size-5 shrink-0 sm:size-6"
                        />
                        <span
                          dir="ltr"
                          className="text-chip-name w-8 font-sans font-extrabold whitespace-nowrap text-navy sm:w-9 sm:text-xs lg:text-sm"
                        >
                          {row.team.shortName}
                        </span>
                      </Link>
                    </div>
                  </td>

                  {/* Gameweek Fixture Cells */}
                  {row.cells.map((cell) => (
                    <td
                      key={cell.gameweekId}
                      className={cn(
                        "min-w-[var(--fdr-gw-mobile-w)] border-b border-border/80 p-1 align-middle group-last:border-b-0 sm:min-w-[var(--fdr-gw-col-min-w)] sm:p-1.5",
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
