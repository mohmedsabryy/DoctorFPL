"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Calendar, TrendingUp } from "lucide-react";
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

type HistoryMode = "daily" | "gw" | "season";

function HistoryPlayerRow({
  player,
  oldCost,
  newCost,
  delta,
  onSelect,
}: {
  player: PriceChangePlayerItem;
  oldCost: number;
  newCost: number;
  delta: number;
  onSelect: () => void;
}) {
  const isUp = delta > 0;
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 text-start transition-all hover:border-navy/20 hover:bg-white"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-white bg-white shadow-xs">
          <PlayerImage
            code={player.code}
            alt={player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <p dir="ltr" className="truncate text-xs font-extrabold text-navy sm:text-sm">
            {player.webName}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5">
            <TeamBadge
              code={player.teamCode}
              shortName={player.teamShort}
              className="size-3.5"
            />
            <span dir="ltr" className="text-chip-gw font-semibold text-slate-500">
              {player.teamShort}
            </span>
            <PositionBadge
              positionId={player.positionId}
              label={player.positionShort}
            />
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
        <span
          dir="ltr"
          className={cn(
            "rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
            isUp ? "pc-pill-rise" : "pc-pill-fall"
          )}
        >
          {formatSignedTenthsPrice(delta)}
        </span>
        <span dir="ltr" className="text-chip-gw font-bold text-slate-500">
          {formatTenthsPrice(oldCost)} →{" "}
          <span className="text-navy">{formatTenthsPrice(newCost)}</span>
        </span>
      </div>
    </button>
  );
}

/**
 * Price Changes History Tab:
 * - Nightly Log (persisted daily UTC changes from `price_change_events`)
 * - This GW Changes (all live `costChangeEvent !== 0` movers)
 * - Season Movers (animated horizontal bar chart of biggest risers & fallers)
 */
export function PriceHistoryPanel({
  locale,
  activeGw,
  players,
  playerById,
  historyEvents,
  historyDates,
  onSelectPlayer,
}: {
  locale: Locale;
  activeGw: number;
  players: ReadonlyArray<PriceChangePlayerItem>;
  playerById: ReadonlyMap<number, PriceChangePlayerItem>;
  historyEvents: ReadonlyArray<PriceHistoryEventDto>;
  historyDates: ReadonlyArray<string>;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const gwMovers = useMemo(() => {
    const risers = players
      .filter((p) => p.costChangeEvent > 0)
      .sort(
        (a, b) =>
          b.costChangeEvent - a.costChangeEvent ||
          b.selectedByPercent - a.selectedByPercent
      );
    const fallers = players
      .filter((p) => p.costChangeEvent < 0)
      .sort(
        (a, b) =>
          a.costChangeEvent - b.costChangeEvent ||
          b.selectedByPercent - a.selectedByPercent
      );
    return { risers, fallers, total: risers.length + fallers.length };
  }, [players]);

  const [mode, setMode] = useState<HistoryMode>(() =>
    historyDates.length > 0 ? "daily" : "gw"
  );
  const [selectedDate, setSelectedDate] = useState<string>(
    () => historyDates[0] ?? ""
  );

  const activeDate = historyDates.includes(selectedDate)
    ? selectedDate
    : (historyDates[0] ?? "");

  const dailyBuckets = useMemo(() => {
    const filtered = historyEvents.filter((e) => e.changeDate === activeDate);
    const risers = filtered.filter((e) => e.delta > 0);
    const fallers = filtered.filter((e) => e.delta < 0);
    return { risers, fallers };
  }, [historyEvents, activeDate]);

  const seasonBuckets = useMemo(() => {
    const risers = [...players]
      .filter((p) => p.costChangeStart > 0)
      .sort(
        (a, b) =>
          b.costChangeStart - a.costChangeStart ||
          b.totalPoints - a.totalPoints
      )
      .slice(0, 12);

    const fallers = [...players]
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
  }, [players]);

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { key: "gw", label: format(copy.historyModeGw, { count: gwMovers.total }) },
              { key: "daily", label: copy.historyModeDaily },
              { key: "season", label: copy.historyModeSeason },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMode(tab.key)}
              className={cn(
                "h-9 cursor-pointer rounded-xl px-3.5 text-xs font-extrabold transition-all",
                mode === tab.key
                  ? "bg-navy text-white shadow-xs"
                  : "text-slate-600 hover:bg-slate-100 hover:text-navy"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode === "daily" && historyDates.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <Calendar aria-hidden="true" className="size-3.5 text-slate-400" />
            {historyDates.slice(0, 7).map((dateStr) => (
              <button
                key={dateStr}
                type="button"
                dir="ltr"
                onClick={() => setSelectedDate(dateStr)}
                className={cn(
                  "cursor-pointer rounded-lg px-2.5 py-1 text-chip-gw font-bold tabular-nums transition-colors",
                  activeDate === dateStr
                    ? "bg-pitch text-navy-deep"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}
              >
                {dateStr.slice(5)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Mode 1: Daily Persisted Nightly Log */}
      {mode === "daily" ? (
        historyDates.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-xs">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-sky-soft text-sky-strong">
              <Calendar aria-hidden="true" className="size-6" />
            </div>
            <h3 className="mt-3 font-sans text-base font-extrabold text-navy">
              {copy.historyDailyEmptyTitle}
            </h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {format(copy.historyDailyEmptyBody, { gw: activeGw })}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setMode("gw")}
                className="btn-tactile-navy h-9 cursor-pointer rounded-xl px-4 text-xs font-bold"
              >
                {format(copy.historyModeGw, { count: gwMovers.total })}
              </button>
              <button
                type="button"
                onClick={() => setMode("season")}
                className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-navy hover:bg-slate-50"
              >
                {copy.historyModeSeason}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Daily Risers */}
            <div className="pc-accent-bar-rise rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-pitch-strong">
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                  {copy.historyRisersHeading}
                </h3>
                <span className="pc-pill-rise rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums">
                  {dailyBuckets.risers.length}
                </span>
              </div>
              <div className="space-y-2">
                {dailyBuckets.risers.map((ev) => {
                  const p = playerById.get(ev.playerId);
                  if (!p) return null;
                  return (
                    <HistoryPlayerRow
                      key={ev.id}
                      player={p}
                      oldCost={ev.oldCost}
                      newCost={ev.newCost}
                      delta={ev.delta}
                      onSelect={() => onSelectPlayer(p)}
                    />
                  );
                })}
                {dailyBuckets.risers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {copy.chartNoSpotlightRisers}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Daily Fallers */}
            <div className="pc-accent-bar-fall rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-danger">
                  <ArrowDownRight aria-hidden="true" className="size-4" />
                  {copy.historyFallersHeading}
                </h3>
                <span className="pc-pill-fall rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums">
                  {dailyBuckets.fallers.length}
                </span>
              </div>
              <div className="space-y-2">
                {dailyBuckets.fallers.map((ev) => {
                  const p = playerById.get(ev.playerId);
                  if (!p) return null;
                  return (
                    <HistoryPlayerRow
                      key={ev.id}
                      player={p}
                      oldCost={ev.oldCost}
                      newCost={ev.newCost}
                      delta={ev.delta}
                      onSelect={() => onSelectPlayer(p)}
                    />
                  );
                })}
                {dailyBuckets.fallers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {copy.chartNoSpotlightFallers}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        )
      ) : null}

      {/* Mode 2: This Gameweek Confirmed Movers */}
      {mode === "gw" ? (
        gwMovers.total === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-muted-foreground">
            {format(copy.historyGwEmpty, { gw: activeGw })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* GW Risers */}
            <div className="pc-accent-bar-rise rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-pitch-strong">
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                  {copy.historyRisersHeading}
                </h3>
                <span className="pc-pill-rise rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums">
                  {gwMovers.risers.length}
                </span>
              </div>
              <div className="space-y-2">
                {gwMovers.risers.map((p) => (
                  <HistoryPlayerRow
                    key={p.id}
                    player={p}
                    oldCost={p.nowCost - p.costChangeEvent}
                    newCost={p.nowCost}
                    delta={p.costChangeEvent}
                    onSelect={() => onSelectPlayer(p)}
                  />
                ))}
                {gwMovers.risers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {copy.chartNoSpotlightRisers}
                  </p>
                ) : null}
              </div>
            </div>

            {/* GW Fallers */}
            <div className="pc-accent-bar-fall rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-danger">
                  <ArrowDownRight aria-hidden="true" className="size-4" />
                  {copy.historyFallersHeading}
                </h3>
                <span className="pc-pill-fall rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums">
                  {gwMovers.fallers.length}
                </span>
              </div>
              <div className="space-y-2">
                {gwMovers.fallers.map((p) => (
                  <HistoryPlayerRow
                    key={p.id}
                    player={p}
                    oldCost={p.nowCost - p.costChangeEvent}
                    newCost={p.nowCost}
                    delta={p.costChangeEvent}
                    onSelect={() => onSelectPlayer(p)}
                  />
                ))}
                {gwMovers.fallers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {copy.chartNoSpotlightFallers}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        )
      ) : null}

      {/* Mode 3: Season Biggest Movers Visual Bar Chart */}
      {mode === "season" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Top Season Risers Bar Chart */}
          <div className="pc-accent-bar-rise rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-pitch-strong">
                <TrendingUp aria-hidden="true" className="size-4" />
                {copy.historySeasonTopRisers}
              </h3>
            </div>
            <div className="space-y-2.5">
              {seasonBuckets.risers.map((p, idx) => {
                const widthPct = Math.max(
                  18,
                  Math.round((p.costChangeStart / seasonBuckets.maxAbs) * 100)
                );
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPlayer(p)}
                    className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50"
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
                          <span className="font-semibold text-slate-500">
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
                            width: `${widthPct}%`,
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

          {/* Top Season Fallers Bar Chart */}
          <div className="pc-accent-bar-fall rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-danger">
                <ArrowDownRight aria-hidden="true" className="size-4" />
                {copy.historySeasonTopFallers}
              </h3>
            </div>
            <div className="space-y-2.5">
              {seasonBuckets.fallers.map((p, idx) => {
                const widthPct = Math.max(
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
                    className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50"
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
                          <span className="font-semibold text-slate-500">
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
                            width: `${widthPct}%`,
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
        </div>
      ) : null}
    </div>
  );
}
