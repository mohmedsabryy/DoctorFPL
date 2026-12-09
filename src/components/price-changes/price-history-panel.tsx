"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Calendar, TrendingUp } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatSignedTenthsPrice,
  formatTenthsPrice,
} from "@/lib/price-changes-engine";
import type {
  PriceChangePlayerItem,
  PriceHistoryEventDto,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";

type RecentMode = "daily" | "gw" | "season";
type RecentSortKey = "date" | "change" | "prev" | "new";

type RecentTableRow = {
  key: string;
  player: PriceChangePlayerItem;
  dateLabel: string;
  sortDateVal: string;
  delta: number;
  oldCost: number;
  newCost: number;
};

function formatHumanDate(isoDate: string, locale: Locale): string {
  const ts = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(ts));
}

function formatChangePill(delta: number): string {
  const abs = (Math.abs(delta) / 10).toFixed(1);
  return delta > 0 ? `+${abs}` : `-${abs}`;
}

/**
 * Clean Official-FPL-style Recent Price Changes Table (`Player` pinned · `Date` ·
 * `Change (+0.1 / -0.1)` · `Previous Price` · `New Price`) plus Season Movers Bar Chart.
 */
export function PriceHistoryPanel({
  locale,
  activeGw,
  filteredPlayers,
  playerById,
  historyEvents,
  historyDates,
  onSelectPlayer,
}: {
  locale: Locale;
  activeGw: number;
  filteredPlayers: ReadonlyArray<PriceChangePlayerItem>;
  playerById: ReadonlyMap<number, PriceChangePlayerItem>;
  historyEvents: ReadonlyArray<PriceHistoryEventDto>;
  historyDates: ReadonlyArray<string>;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const allowedIds = useMemo(
    () => new Set(filteredPlayers.map((p) => p.id)),
    [filteredPlayers]
  );

  const gwRows = useMemo<RecentTableRow[]>(() => {
    return filteredPlayers
      .filter((p) => p.costChangeEvent !== 0)
      .map((p) => ({
        key: `gw-${p.id}`,
        player: p,
        dateLabel: format(copy.recentGwLabel, { gw: activeGw }),
        sortDateVal: String(activeGw).padStart(3, "0"),
        delta: p.costChangeEvent,
        oldCost: p.nowCost - p.costChangeEvent,
        newCost: p.nowCost,
      }));
  }, [filteredPlayers, activeGw, copy.recentGwLabel]);

  const dailyRows = useMemo<RecentTableRow[]>(() => {
    const out: RecentTableRow[] = [];
    for (const ev of historyEvents) {
      if (!allowedIds.has(ev.playerId)) continue;
      const p = playerById.get(ev.playerId);
      if (!p) continue;
      out.push({
        key: ev.id,
        player: p,
        dateLabel: formatHumanDate(ev.changeDate, locale),
        sortDateVal: ev.changeDate,
        delta: ev.delta,
        oldCost: ev.oldCost,
        newCost: ev.newCost,
      });
    }
    return out;
  }, [historyEvents, allowedIds, playerById, locale]);

  const [mode, setMode] = useState<RecentMode>(() =>
    historyDates.length > 0 ? "daily" : "gw"
  );
  const [sortKey, setSortKey] = useState<RecentSortKey>("date");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  function toggleSort(key: RecentSortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  const activeTableRows = useMemo(() => {
    const base = mode === "daily" ? dailyRows : gwRows;
    const sorted = [...base];
    const mult = sortDir === "desc" ? -1 : 1;
    sorted.sort((a, b) => {
      switch (sortKey) {
        case "change":
          return (
            (a.delta - b.delta) * mult ||
            b.player.selectedByPercent - a.player.selectedByPercent
          );
        case "prev":
          return (a.oldCost - b.oldCost) * mult;
        case "new":
          return (a.newCost - b.newCost) * mult;
        default: {
          const cmp = a.sortDateVal.localeCompare(b.sortDateVal) * mult;
          if (cmp !== 0) return cmp;
          return (
            Math.abs(b.delta) - Math.abs(a.delta) ||
            b.player.selectedByPercent - a.player.selectedByPercent
          );
        }
      }
    });
    return sorted;
  }, [mode, dailyRows, gwRows, sortKey, sortDir]);

  const seasonBuckets = useMemo(() => {
    const risers = [...filteredPlayers]
      .filter((p) => p.costChangeStart > 0)
      .sort(
        (a, b) =>
          b.costChangeStart - a.costChangeStart ||
          b.totalPoints - a.totalPoints
      )
      .slice(0, 12);

    const fallers = [...filteredPlayers]
      .filter((p) => p.costChangeStart < 0)
      .sort(
        (a, b) =>
          a.costChangeStart - b.costChangeStart ||
          b.selectedByPercent - a.selectedByPercent
      )
      .slice(0, 12);

    const maxAbs = Math.max(
      1,
      risers[0]?.costChangeStart ?? 1,
      Math.abs(fallers[0]?.costChangeStart ?? 1)
    );
    return { risers, fallers, maxAbs };
  }, [filteredPlayers]);

  const SortIcon = ({ col }: { col: RecentSortKey }) => {
    if (sortKey !== col) {
      return <ArrowUpDown aria-hidden="true" className="size-3 opacity-45" />;
    }
    return sortDir === "desc" ? (
      <ArrowDown aria-hidden="true" className="size-3 text-pitch-strong" />
    ) : (
      <ArrowUp aria-hidden="true" className="size-3 text-pitch-strong" />
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
      {/* Compact Sub-mode Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              {
                key: "gw",
                label: format(copy.recentModeGw, {
                  gw: activeGw,
                  count: gwRows.length,
                }),
              },
              { key: "daily", label: copy.recentModeDaily },
              { key: "season", label: copy.recentModeSeason },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setMode(item.key)}
              className={cn(
                "h-8 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-colors",
                mode === item.key
                  ? "bg-navy text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-navy"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode: Daily or This GW (Official FPL Style Table) */}
      {mode === "daily" || mode === "gw" ? (
        mode === "daily" && dailyRows.length === 0 ? (
          <div className="p-8 text-center">
            <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-slate-100 text-navy">
              <Calendar aria-hidden="true" className="size-5" />
            </div>
            <h3 className="mt-3 font-sans text-sm font-extrabold text-navy sm:text-base">
              {copy.recentDailyEmptyTitle}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              {format(copy.recentDailyEmptyBody, { gw: activeGw })}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setMode("gw")}
                className="btn-tactile-navy h-9 cursor-pointer rounded-xl px-4 text-xs font-bold"
              >
                {format(copy.recentModeGw, {
                  gw: activeGw,
                  count: gwRows.length,
                })}
              </button>
              <button
                type="button"
                onClick={() => setMode("season")}
                className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-navy hover:bg-slate-50"
              >
                {copy.recentModeSeason}
              </button>
            </div>
          </div>
        ) : activeTableRows.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {format(copy.recentGwEmpty, { gw: activeGw })}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[var(--pc-recent-min-w)] border-collapse text-start">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-500">
                  <th className="pc-sticky-col sticky start-0 z-10 bg-slate-50 py-2.5 ps-3 pe-2 text-start">
                    {copy.colPlayer}
                  </th>
                  <th className="px-2.5 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => toggleSort("date")}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                    >
                      <span>{copy.recentColDate}</span>
                      <SortIcon col="date" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => toggleSort("change")}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                    >
                      <span>{copy.recentColChange}</span>
                      <SortIcon col="change" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => toggleSort("prev")}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                    >
                      <span>{copy.recentColPrevPrice}</span>
                      <SortIcon col="prev" />
                    </button>
                  </th>
                  <th className="py-2.5 ps-2.5 pe-3 text-center">
                    <button
                      type="button"
                      onClick={() => toggleSort("new")}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                    >
                      <span>{copy.recentColNewPrice}</span>
                      <SortIcon col="new" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeTableRows.map((row) => {
                  const isUp = row.delta > 0;
                  return (
                    <tr
                      key={row.key}
                      onClick={() => onSelectPlayer(row.player)}
                      className="pc-row-cv group cursor-pointer border-b border-slate-100 transition-colors last:border-b-0 hover:bg-slate-50"
                    >
                      <td className="pc-sticky-col sticky start-0 z-10 bg-white py-2.5 ps-2.5 pe-2 group-hover:bg-slate-50">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative size-8.5 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                            <PlayerImage
                              code={row.player.code}
                              alt={row.player.webName}
                              size={110}
                              className="size-full object-cover object-top"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span
                              dir="ltr"
                              className="block truncate text-xs font-extrabold text-navy sm:text-sm"
                            >
                              {row.player.webName}
                            </span>
                            <div className="mt-0.5 flex items-center gap-1">
                              <TeamBadge
                                code={row.player.teamCode}
                                shortName={row.player.teamShort}
                                className="size-3.5 shrink-0"
                              />
                              <span
                                dir="ltr"
                                className="text-chip-gw font-bold text-slate-500"
                              >
                                {row.player.teamShort}
                              </span>
                              <PositionBadge
                                positionId={row.player.positionId}
                                label={row.player.positionShort}
                                className="px-1.5 py-0 text-chip-gw"
                              />
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5 text-center text-xs font-semibold whitespace-nowrap text-slate-600 tabular-nums">
                        {row.dateLabel}
                      </td>

                      <td className="px-2.5 py-2.5 text-center">
                        <span
                          dir="ltr"
                          className={cn(
                            "inline-flex min-w-12 items-center justify-center rounded-md px-2 py-1 text-xs font-extrabold tabular-nums",
                            isUp
                              ? "pc-status-rise-solid"
                              : "pc-status-drop-solid"
                          )}
                        >
                          {formatChangePill(row.delta)}
                        </span>
                      </td>

                      <td className="px-2.5 py-2.5 text-center text-xs font-semibold text-slate-500 tabular-nums sm:text-sm">
                        <span dir="ltr">{formatTenthsPrice(row.oldCost)}</span>
                      </td>

                      <td className="py-2.5 ps-2.5 pe-3 text-center text-xs font-extrabold text-navy tabular-nums sm:text-sm">
                        <span dir="ltr">{formatTenthsPrice(row.newCost)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        /* Season Movers Visual Animated Bar Chart */
        <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2">
          <div className="space-y-2.5">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold text-pitch-strong sm:text-sm">
              <TrendingUp aria-hidden="true" className="size-4" />
              {copy.recentSeasonRisers}
            </h3>
            {seasonBuckets.risers.map((p, idx) => {
              const wPct = Math.max(
                18,
                Math.round((p.costChangeStart / seasonBuckets.maxAbs) * 100)
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPlayer(p)}
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start hover:bg-slate-50"
                >
                  <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    <PlayerImage
                      code={p.code}
                      alt={p.webName}
                      size={110}
                      className="size-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span
                        dir="ltr"
                        className="truncate font-extrabold text-navy group-hover:text-pitch-strong"
                      >
                        {p.webName}{" "}
                        <span className="font-semibold text-slate-400">
                          {p.teamShort}
                        </span>
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 font-extrabold text-pitch-strong tabular-nums"
                      >
                        {formatSignedTenthsPrice(p.costChangeStart)}{" "}
                        <span className="font-semibold text-slate-400">
                          ({formatTenthsPrice(p.nowCost)})
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="pc-chart-bar-rise h-full rounded-full"
                        style={{
                          width: `${wPct}%`,
                          animationDelay: `${idx * 35}ms`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-4 md:border-t-0 md:border-s md:ps-5 md:pt-0">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold text-danger sm:text-sm">
              <ArrowDown aria-hidden="true" className="size-4" />
              {copy.recentSeasonFallers}
            </h3>
            {seasonBuckets.fallers.map((p, idx) => {
              const wPct = Math.max(
                18,
                Math.round(
                  (Math.abs(p.costChangeStart) / seasonBuckets.maxAbs) * 100
                )
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPlayer(p)}
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start hover:bg-slate-50"
                >
                  <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    <PlayerImage
                      code={p.code}
                      alt={p.webName}
                      size={110}
                      className="size-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                      <span
                        dir="ltr"
                        className="truncate font-extrabold text-navy group-hover:text-danger"
                      >
                        {p.webName}{" "}
                        <span className="font-semibold text-slate-400">
                          {p.teamShort}
                        </span>
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 font-extrabold text-danger tabular-nums"
                      >
                        {formatSignedTenthsPrice(p.costChangeStart)}{" "}
                        <span className="font-semibold text-slate-400">
                          ({formatTenthsPrice(p.nowCost)})
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="pc-chart-bar-fall h-full rounded-full"
                        style={{
                          width: `${wPct}%`,
                          animationDelay: `${idx * 35}ms`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
