"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatPlayerClubName } from "@/lib/player-names";
import type { PlayerTeamRef } from "@/lib/player-types";
import type { PlayersQuery } from "@/lib/players-query";
import { cn } from "@/lib/utils";

const QUICK_PRICE_STEPS = [45, 55, 65, 80] as const;

/**
 * Clean Single-Row Filter Bar for `/players`:
 * - Position segmented pills (`All · GKP · DEF · MID · FWD`)
 * - Club Popover with official crests & localized names
 * - Interactive Price Slider Popover with `±0.1m` precision steppers
 * - Reset button (when any filter is active)
 */
export function PlayerFilters({
  locale,
  query,
  teams,
  minBoardCost,
  maxBoardCost,
  onPositionChange,
  onTeamChange,
  onMaxCostChange,
  onReset,
}: {
  locale: Locale;
  query: PlayersQuery;
  teams: PlayerTeamRef[];
  minBoardCost: number;
  maxBoardCost: number;
  onPositionChange: (pos: number | null) => void;
  onTeamChange: (teamId: number | null) => void;
  onMaxCostChange: (maxCost: number | null) => void;
  onReset: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;

  const [clubOpen, setClubOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);

  const positions: Array<{ id: number | null; label: string }> = [
    { id: null, label: copy.filters.allPositions },
    { id: 1, label: copy.filters.gkp },
    { id: 2, label: copy.filters.def },
    { id: 3, label: copy.filters.mid },
    { id: 4, label: copy.filters.fwd },
  ];

  const selectedTeam =
    query.team !== null
      ? (teams.find((team) => team.id === query.team) ?? null)
      : null;

  const sliderValue =
    query.maxCost !== null && query.maxCost < maxBoardCost
      ? Math.max(minBoardCost, query.maxCost)
      : maxBoardCost;

  const isPriceFiltered =
    query.maxCost !== null && query.maxCost < maxBoardCost;

  const activePriceLabel = isPriceFiltered
    ? format(copy.budget.upTo, { value: (sliderValue / 10).toFixed(1) })
    : copy.budget.allPrices;

  const hasActiveFilter =
    query.position !== null ||
    query.team !== null ||
    isPriceFiltered ||
    query.sell !== null ||
    query.q !== "";

  function applySliderTenths(nextTenths: number) {
    const clamped = Math.min(maxBoardCost, Math.max(minBoardCost, nextTenths));
    onMaxCostChange(clamped >= maxBoardCost ? null : clamped);
  }

  const isArabic = locale === "ar";

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2.5 shadow-2xs sm:p-3">
      {/* Position Segmented Control — strictly single-row (never wraps 5th item) */}
      <div
        role="group"
        aria-label={copy.filters.positionLabel}
        className="flex w-full flex-nowrap items-center gap-0.5 rounded-xl border border-border bg-muted/50 p-1 sm:w-auto"
      >
        {positions.map((pos) => {
          const active = query.position === pos.id;
          return (
            <button
              key={pos.id ?? "all"}
              type="button"
              aria-pressed={active}
              onClick={() => onPositionChange(pos.id)}
              className={cn(
                "inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-lg px-1.5 font-bold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:flex-initial sm:px-3 sm:text-xs lg:min-h-8",
                isArabic ? "text-chart-axis" : "text-xs",
                active
                  ? "bg-navy text-white shadow-2xs"
                  : "text-muted-foreground hover:bg-card hover:text-navy"
              )}
            >
              {pos.label}
            </button>
          );
        })}
      </div>

      {/* Club + Price + Reset strictly on a single mobile row (`sm:contents` on desktop) */}
      <div className="flex w-full flex-nowrap items-center gap-1.5 sm:contents">
        {/* Club Picker Popover */}
        <PopoverPrimitive.Root open={clubOpen} onOpenChange={setClubOpen}>
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              aria-label={copy.filters.teamLabel}
              className={cn(
                "inline-flex min-h-9 min-w-0 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-chart-axis font-bold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-10 sm:gap-2 sm:px-3 sm:text-sm",
                selectedTeam
                  ? "border-navy/30 bg-navy/5 text-navy"
                  : "border-input bg-card text-navy hover:bg-muted/50"
              )}
            >
              {selectedTeam ? (
                <>
                  <TeamBadge
                    code={selectedTeam.code}
                    shortName={selectedTeam.shortName}
                    className="size-3.5 shrink-0 sm:size-4"
                  />
                  <span dir="ltr" className="sm:hidden">
                    {selectedTeam.shortName}
                  </span>
                  <span
                    dir="ltr"
                    className="hidden max-w-28 truncate sm:inline"
                  >
                    {formatPlayerClubName(selectedTeam)}
                  </span>
                </>
              ) : (
                <span>{copy.filters.allTeams}</span>
              )}
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-3 shrink-0 text-muted-foreground transition-transform duration-150 sm:size-3.5",
                  clubOpen && "rotate-180"
                )}
              />
            </button>
          </PopoverPrimitive.Trigger>

          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              dir={dirFor(locale)}
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="z-50 w-72 rounded-2xl border border-border bg-card p-2 text-navy shadow-xl outline-none sm:w-80"
            >
              <div className="max-h-80 overflow-y-auto p-1">
                <button
                  type="button"
                  onClick={() => {
                    setClubOpen(false);
                    onTeamChange(null);
                  }}
                  className={cn(
                    "mb-1.5 flex min-h-10 w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm",
                    selectedTeam === null
                      ? "bg-navy text-white"
                      : "bg-muted/40 text-navy hover:bg-muted"
                  )}
                >
                  <span>{copy.filters.allTeams}</span>
                  {selectedTeam === null ? (
                    <Check
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-pitch"
                    />
                  ) : null}
                </button>

                <div className="grid grid-cols-2 gap-1">
                  {teams.map((team) => {
                    const active = query.team === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => {
                          setClubOpen(false);
                          onTeamChange(team.id);
                        }}
                        className={cn(
                          "flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-start text-xs font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          active
                            ? "bg-navy text-white shadow-2xs"
                            : "text-navy hover:bg-muted/70"
                        )}
                      >
                        <TeamBadge
                          code={team.code}
                          shortName={team.shortName}
                          className="size-4 shrink-0"
                        />
                        <span dir="ltr" className="min-w-0 flex-1 truncate">
                          {formatPlayerClubName(team)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>

        {/* Interactive Price Slider + 0.1m Stepper Popover */}
        <PopoverPrimitive.Root open={priceOpen} onOpenChange={setPriceOpen}>
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              aria-label={copy.budget.label}
              className={cn(
                "inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2.5 text-chart-axis font-bold whitespace-nowrap tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-10 sm:gap-1.5 sm:px-3 sm:text-sm",
                isPriceFiltered
                  ? "border-navy/30 bg-navy/5 text-navy"
                  : "border-input bg-card text-navy hover:bg-muted/50"
              )}
            >
              <span dir="auto">{activePriceLabel}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-3 shrink-0 text-muted-foreground transition-transform duration-150 sm:size-3.5",
                  priceOpen && "rotate-180"
                )}
              />
            </button>
          </PopoverPrimitive.Trigger>

          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              dir={dirFor(locale)}
              align="start"
              sideOffset={6}
              collisionPadding={12}
              className="z-50 w-72 rounded-2xl border border-border bg-card p-3.5 text-navy shadow-xl outline-none sm:w-80"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-muted-foreground">
                    {copy.budget.sliderTitle}
                  </span>
                  <span
                    dir="ltr"
                    className="rounded-lg bg-navy px-2.5 py-1 font-heading text-sm font-extrabold tabular-nums text-white"
                  >
                    {isPriceFiltered
                      ? format(copy.priceFormat, {
                          value: (sliderValue / 10).toFixed(1),
                        })
                      : copy.budget.anyShort}
                  </span>
                </div>

                <div dir="ltr" className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label={copy.budget.decreaseAria}
                    disabled={sliderValue <= minBoardCost}
                    onClick={() => applySliderTenths(sliderValue - 1)}
                    className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-muted/50 text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Minus aria-hidden="true" className="size-4" />
                  </button>

                  <input
                    type="range"
                    aria-label={copy.budget.label}
                    min={minBoardCost}
                    max={maxBoardCost}
                    step={1}
                    value={sliderValue}
                    onChange={(event) =>
                      applySliderTenths(Number(event.target.value))
                    }
                    className="players-price-slider h-2 flex-1 cursor-pointer rounded-lg bg-slate-200"
                  />

                  <button
                    type="button"
                    aria-label={copy.budget.increaseAria}
                    disabled={!isPriceFiltered}
                    onClick={() => applySliderTenths(sliderValue + 1)}
                    className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-muted/50 text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                  </button>
                </div>

                <div
                  dir="ltr"
                  className="flex items-center justify-between px-1 text-chart-axis font-semibold tabular-nums text-muted-foreground"
                >
                  <span>
                    {format(copy.priceFormat, {
                      value: (minBoardCost / 10).toFixed(1),
                    })}
                  </span>
                  <span>
                    {format(copy.priceFormat, {
                      value: (maxBoardCost / 10).toFixed(1),
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1 border-t border-border pt-2.5">
                  {QUICK_PRICE_STEPS.map((tenths) => {
                    const active = query.maxCost === tenths;
                    return (
                      <button
                        key={tenths}
                        type="button"
                        onClick={() => onMaxCostChange(tenths)}
                        className={cn(
                          "flex min-h-8 cursor-pointer items-center justify-center rounded-lg text-chart-axis font-bold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          active
                            ? "bg-navy text-white"
                            : "bg-muted/50 text-navy hover:bg-muted"
                        )}
                      >
                        <span dir="ltr">
                          {format(copy.priceFormat, {
                            value: (tenths / 10).toFixed(1),
                          })}
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => onMaxCostChange(null)}
                    className={cn(
                      "flex min-h-8 cursor-pointer items-center justify-center rounded-lg text-chart-axis font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      !isPriceFiltered
                        ? "bg-navy text-white"
                        : "bg-muted/50 text-navy hover:bg-muted"
                    )}
                  >
                    {copy.budget.anyShort}
                  </button>
                </div>
              </div>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>

        {hasActiveFilter ? (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-border bg-muted/50 px-2.5 text-chart-axis font-bold whitespace-nowrap text-sky-strong transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:min-h-10 sm:gap-1.5 sm:px-3 sm:text-xs"
          >
            <RotateCcw aria-hidden="true" className="size-3 shrink-0 sm:size-3.5" />
            <span>{copy.filters.clearAll}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
