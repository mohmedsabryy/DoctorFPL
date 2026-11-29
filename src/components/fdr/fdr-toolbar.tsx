"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { FdrClubFilter } from "@/components/fdr/fdr-club-filter";
import {
  FdrAttackTargetIcon,
  FdrDefenceShieldIcon,
  FdrOverallPitchIcon,
} from "@/components/fdr/fdr-icons";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  FdrGameweekDto,
  FdrHorizon,
  FdrMode,
  FdrSort,
  FdrTeamDto,
} from "@/lib/fdr-model";
import { cn } from "@/lib/utils";

type PresetHorizon = Exclude<FdrHorizon, "custom">;

/**
 * Unified Single-Row Desktop / Compact Mobile Control Bar for `/fdr`:
 * - Desktop (`lg+`): `[Mode Switcher] · [Club Filter] · [Range Presets + Custom] · [Sort]`
 *   sit side-by-side on ONE horizontal row, with the Club Filter positioned
 *   directly between Mode and Range, and a quiet micro-line tucked beneath Mode.
 * - Mobile (`< lg`): Clean compact stack (`Mode` -> `Range` -> `Club Filter + Sort`).
 */
export function FdrToolbar({
  locale,
  mode,
  horizon,
  fromGw,
  toGw,
  defaultOpenGwId,
  gameweeks,
  teams,
  selectedTeamIds,
  sort,
  onModeChange,
  onPresetHorizonChange,
  onApplyCustomRange,
  onToggleClub,
  onClearClubs,
  onSortChange,
}: {
  locale: Locale;
  mode: FdrMode;
  horizon: FdrHorizon;
  fromGw: number;
  toGw: number | null;
  defaultOpenGwId: number;
  gameweeks: readonly FdrGameweekDto[];
  teams: readonly FdrTeamDto[];
  selectedTeamIds: readonly number[];
  sort: FdrSort;
  onModeChange: (mode: FdrMode) => void;
  onPresetHorizonChange: (horizon: PresetHorizon) => void;
  onApplyCustomRange: (from: number, to: number) => void;
  onToggleClub: (teamId: number) => void;
  onClearClubs: () => void;
  onSortChange: (sort: FdrSort) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fdr;

  const maxGw = gameweeks[gameweeks.length - 1]?.id ?? 38;
  const activeCustomEnd = toGw ?? Math.min(maxGw, fromGw + 4);

  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<number>(fromGw);
  const [draftTo, setDraftTo] = useState<number>(activeCustomEnd);

  const activeFromRef = useRef<HTMLButtonElement | null>(null);
  const activeToRef = useRef<HTMLButtonElement | null>(null);

  const handleOpenCustomChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const startVal = horizon === "custom" ? fromGw : defaultOpenGwId;
      const endVal =
        horizon === "custom" && toGw !== null
          ? Math.max(startVal, toGw)
          : Math.min(maxGw, startVal + 4);
      setDraftFrom(startVal);
      setDraftTo(endVal);
    }
    setCustomOpen(nextOpen);
  };

  useEffect(() => {
    if (!customOpen) return;
    const frame = window.requestAnimationFrame(() => {
      activeFromRef.current?.scrollIntoView({ block: "center" });
      activeToRef.current?.scrollIntoView({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [customOpen]);

  const modeHint =
    mode === "attack"
      ? copy.modes.attackHint
      : mode === "defence"
        ? copy.modes.defenceHint
        : copy.modes.overallHint;

  const modeOptions: Array<{
    key: FdrMode;
    label: string;
    icon: typeof FdrOverallPitchIcon;
  }> = [
    { key: "overall", label: copy.modes.overall, icon: FdrOverallPitchIcon },
    { key: "attack", label: copy.modes.attack, icon: FdrAttackTargetIcon },
    { key: "defence", label: copy.modes.defence, icon: FdrDefenceShieldIcon },
  ];

  const presetOptions: Array<{ key: PresetHorizon; label: string }> = [
    { key: "3", label: copy.horizons.next3 },
    { key: "5", label: copy.horizons.next5 },
    { key: "8", label: copy.horizons.next8 },
    { key: "10", label: copy.horizons.next10 },
    { key: "all", label: copy.horizons.all },
  ];

  const isCustomActive = horizon === "custom";
  const customPillLabel = isCustomActive
    ? fromGw === activeCustomEnd
      ? format(copy.horizons.customSingleActive, { gw: fromGw })
      : format(copy.horizons.customRangeActive, {
          from: fromGw,
          to: activeCustomEnd,
        })
    : copy.horizons.custom;

  const validEndGameweeks = gameweeks.filter((gw) => gw.id >= draftFrom);

  return (
    <div className="fdr-toolbar-card rounded-2xl p-3 sm:px-4 sm:py-3">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between lg:gap-2 xl:flex-nowrap xl:gap-2.5">
        {/* Slot 1: Mode Switcher + Quiet Micro-Explanation directly underneath */}
        <div className="flex shrink-0 flex-col">
          <div
            role="group"
            aria-label={copy.modes.label}
            className="fdr-segmented-track grid w-full grid-cols-3 gap-1 rounded-xl p-1 lg:inline-flex lg:w-fit"
          >
            {modeOptions.map((opt) => {
              const active = mode === opt.key;
              const Icon = opt.icon;

              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onModeChange(opt.key)}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-3 lg:px-2 xl:px-3",
                    active
                      ? "btn-tactile-navy text-white"
                      : "text-navy/75 hover:bg-white/75 hover:text-navy"
                  )}
                >
                  <Icon
                    className={cn(
                      "size-3.5 shrink-0 transition-colors sm:size-4",
                      active ? "text-pitch" : "text-navy/60"
                    )}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <p className="text-micro mt-1 ps-1 font-medium text-muted-foreground/85">
            {modeHint}
          </p>
        </div>

        {/* Slot 2 (Desktop lg+): Multi-Select Club Filter — directly between Mode & Range */}
        <FdrClubFilter
          locale={locale}
          teams={teams}
          selectedIds={selectedTeamIds}
          onToggleClub={onToggleClub}
          onClearClubs={onClearClubs}
          className="hidden shrink-0 lg:inline-flex"
        />

        {/* Slots 3 & 4: Range Presets (+ Custom), Mobile Club Filter, & Sort Order */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-border/60 pt-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between lg:flex-nowrap lg:gap-2 lg:border-t-0 lg:pt-0 xl:gap-2.5">
          {/* Slot 3: Gameweek Range + Custom 2-Column Picker Popover */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="text-chip-name shrink-0 font-bold text-navy/75 lg:hidden xl:inline">
              {copy.horizons.label}:
            </span>
            <div
              role="group"
              aria-label={copy.horizons.label}
              className="fdr-segmented-track flex min-w-0 flex-1 items-center justify-between gap-0.5 rounded-xl p-1 md:inline-flex md:flex-initial md:gap-1"
            >
              {presetOptions.map((opt) => {
                const active = horizon === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onPresetHorizonChange(opt.key)}
                    className={cn(
                      "inline-flex min-h-10 min-w-8 flex-1 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-extrabold whitespace-nowrap tabular-nums transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-2.5 md:flex-initial lg:px-2 xl:px-2.5",
                      active
                        ? "fdr-pill-active"
                        : "text-navy/75 hover:bg-white/80 hover:text-navy"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}

              {/* Custom Range Popover Trigger */}
              <PopoverPrimitive.Root
                open={customOpen}
                onOpenChange={handleOpenCustomChange}
              >
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-pressed={isCustomActive}
                    className={cn(
                      "inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-extrabold whitespace-nowrap tabular-nums transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-3",
                      isCustomActive
                        ? "fdr-pill-active-pitch"
                        : "text-navy/75 hover:bg-white/80 hover:text-navy"
                    )}
                  >
                    <span>{customPillLabel}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "hidden size-3 shrink-0 transition-transform duration-150 sm:inline",
                        customOpen && "rotate-180"
                      )}
                    />
                  </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    dir={dirFor(locale)}
                    align="center"
                    sideOffset={8}
                    collisionPadding={12}
                    className="z-50 w-76 rounded-2xl border border-border bg-card p-3.5 text-navy shadow-xl outline-none sm:w-84"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                      <span className="text-xs font-extrabold text-navy">
                        {copy.horizons.customPopoverTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftFrom(defaultOpenGwId);
                          setDraftTo(Math.min(maxGw, defaultOpenGwId + 4));
                        }}
                        className="text-micro inline-flex cursor-pointer items-center gap-1 font-bold text-action hover:underline focus-visible:outline-none"
                      >
                        <RotateCcw
                          aria-hidden="true"
                          className="size-3 shrink-0"
                        />
                        <span>
                          {format(copy.horizons.customOpenPreset, {
                            gw: defaultOpenGwId,
                          })}
                        </span>
                      </button>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                      <div className="flex flex-col gap-1.5">
                        <span className="text-micro font-bold text-muted-foreground">
                          {copy.horizons.customFromLabel}
                        </span>
                        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-xl border border-border/80 bg-slate-50/80 p-1">
                          {gameweeks.map((gw) => {
                            const selected = gw.id === draftFrom;
                            return (
                              <button
                                key={gw.id}
                                ref={selected ? activeFromRef : undefined}
                                type="button"
                                onClick={() => {
                                  setDraftFrom(gw.id);
                                  if (draftTo < gw.id) {
                                    setDraftTo(gw.id);
                                  }
                                }}
                                className={cn(
                                  "flex min-h-8 w-full cursor-pointer items-center justify-between gap-1 rounded-lg px-2.5 py-1 text-start font-sans text-xs font-bold whitespace-nowrap tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                  selected
                                    ? "fdr-pill-active"
                                    : "text-navy hover:bg-white"
                                )}
                              >
                                <span>
                                  {format(copy.gameweekItem, { gw: gw.id })}
                                </span>
                                {selected ? (
                                  <Check
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 text-pitch"
                                  />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-micro font-bold text-muted-foreground">
                          {copy.horizons.customToLabel}
                        </span>
                        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-xl border border-border/80 bg-slate-50/80 p-1">
                          {validEndGameweeks.map((gw) => {
                            const selected = gw.id === draftTo;
                            return (
                              <button
                                key={gw.id}
                                ref={selected ? activeToRef : undefined}
                                type="button"
                                onClick={() =>
                                  setDraftTo(Math.max(draftFrom, gw.id))
                                }
                                className={cn(
                                  "flex min-h-8 w-full cursor-pointer items-center justify-between gap-1 rounded-lg px-2.5 py-1 text-start font-sans text-xs font-bold whitespace-nowrap tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                  selected
                                    ? "fdr-pill-active"
                                    : "text-navy hover:bg-white"
                                )}
                              >
                                <span>
                                  {format(copy.gameweekItem, { gw: gw.id })}
                                </span>
                                {selected ? (
                                  <Check
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 text-pitch"
                                  />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onApplyCustomRange(
                          draftFrom,
                          Math.max(draftFrom, draftTo)
                        );
                        setCustomOpen(false);
                      }}
                      className="btn-tactile-navy mt-3 inline-flex min-h-10 w-full cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-extrabold text-white transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985]"
                    >
                      {copy.horizons.customApply}
                    </button>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>
          </div>

          {/* Mobile & Tablet (< lg): Club Filter + Sort Order */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between lg:contents">
            <FdrClubFilter
              locale={locale}
              teams={teams}
              selectedIds={selectedTeamIds}
              onToggleClub={onToggleClub}
              onClearClubs={onClearClubs}
              className="flex w-full sm:w-auto lg:hidden"
            />

            {/* Slot 4: Sort Order */}
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 md:justify-end">
              <span className="text-chip-name shrink-0 font-bold text-navy/75 lg:hidden xl:inline">
                {copy.sort.label}:
              </span>
              <div
                role="group"
                aria-label={copy.sort.label}
                className="fdr-segmented-track grid flex-1 grid-cols-3 gap-1 rounded-xl p-1 sm:inline-flex sm:flex-initial"
              >
                <button
                  type="button"
                  aria-pressed={sort === "easiest"}
                  aria-label={copy.sort.easiestAria}
                  onClick={() => onSortChange("easiest")}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-2.5 lg:px-2 xl:px-2.5",
                    sort === "easiest"
                      ? "fdr-pill-active-pitch"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  <ArrowUpNarrowWide
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                  />
                  <span>{copy.sort.easiest}</span>
                </button>

                <button
                  type="button"
                  aria-pressed={sort === "hardest"}
                  aria-label={copy.sort.hardestAria}
                  onClick={() => onSortChange("hardest")}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-xs font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-2.5 lg:px-2 xl:px-2.5",
                    sort === "hardest"
                      ? "fdr-pill-active"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  <ArrowDownWideNarrow
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                  />
                  <span>{copy.sort.hardest}</span>
                </button>

                <button
                  type="button"
                  aria-pressed={sort === "alpha"}
                  aria-label={copy.sort.alphaAria}
                  onClick={() => onSortChange("alpha")}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985] sm:px-2.5 lg:px-2 xl:px-2.5",
                    sort === "alpha"
                      ? "fdr-pill-active"
                      : "text-navy/75 hover:bg-white/80 hover:text-navy"
                  )}
                >
                  <span>{copy.sort.alpha}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
