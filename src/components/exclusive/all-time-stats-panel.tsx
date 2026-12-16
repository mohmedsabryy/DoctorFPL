"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  ExclusiveAllTimeStatsBundle,
  ExclusiveAllTimeStatsMode,
  ExclusiveAllTimeStatsSnapshot,
  ExclusiveChipCode,
  ExclusiveStatPlayerEntry,
} from "@/lib/exclusive-teams-types";
import { getChipImageSrc, type FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

type StatTabKey = "captained" | "selected" | "in" | "out";

function chipImageCode(chip: ExclusiveChipCode): FplChipCode {
  switch (chip) {
    case "WC":
      return "wildcard";
    case "FH":
      return "freehit";
    case "BB":
      return "bboost";
    case "TC":
      return "3xc";
  }
}

function chipFullName(
  chip: ExclusiveChipCode,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (chip) {
    case "WC":
      return copy.chips.wc;
    case "FH":
      return copy.chips.fh;
    case "BB":
      return copy.chips.bb;
    case "TC":
      return copy.chips.tc;
  }
}

/**
 * Dedicated All-Time Top 25 Aggregate Stats Panel (strictly on `/exclusive-teams/all-time`).
 *
 * - Royal Navy header with DoctorFPL Electric Pitch Mint 2-mode toggle:
 *   `Selected Gameweek (الجولة X ▾)` vs `Season (الموسم)`
 * - Unclipped player highlight tiles (`Most Captained`, `Most Selected`,
 *   `Most Transferred In`, `Most Transferred Out`) with 1-tap Top-5 breakdown
 * - Compact, balanced 4-chip usage strip (`WC · FH · BB · TC`) with zero overflow
 */
export function AllTimeStatsPanel({
  locale,
  stats,
}: {
  locale: Locale;
  stats: ExclusiveAllTimeStatsBundle;
}) {
  const copy = getDictionary(locale).exclusiveTeams;

  const [mode, setMode] = useState<ExclusiveAllTimeStatsMode>("gw");
  const [selectedGwId, setSelectedGwId] = useState<number>(
    stats.latestGwStats.gameweekId ??
      stats.availableGameweeks[stats.availableGameweeks.length - 1] ??
      1
  );
  const [gwSnapshot, setGwSnapshot] = useState<ExclusiveAllTimeStatsSnapshot>(
    stats.latestGwStats
  );
  const [loadingGw, setLoadingGw] = useState(false);
  const [gwPickerOpen, setGwPickerOpen] = useState(false);
  const [expandedTab, setExpandedTab] = useState<StatTabKey | null>(null);

  const gwCacheRef = useRef<Map<number, ExclusiveAllTimeStatsSnapshot>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (stats.latestGwStats.gameweekId !== null) {
      gwCacheRef.current.set(
        stats.latestGwStats.gameweekId,
        stats.latestGwStats
      );
    }
  }, [stats.latestGwStats]);

  const loadGwStats = useCallback(async (gwId: number) => {
    setMode("gw");
    setSelectedGwId(gwId);

    const cached = gwCacheRef.current.get(gwId);
    if (cached) {
      setGwSnapshot(cached);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingGw(true);

    try {
      const res = await fetch(
        `/api/exclusive-teams/all-time-stats?gw=${gwId}`,
        { signal: controller.signal }
      );
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok: boolean;
        data?: ExclusiveAllTimeStatsSnapshot;
      };
      if (json.ok && json.data) {
        gwCacheRef.current.set(gwId, json.data);
        setGwSnapshot(json.data);
      }
    } catch {
      // Aborted or transient error — keep previous snapshot safely
    } finally {
      if (!controller.signal.aborted) {
        setLoadingGw(false);
      }
    }
  }, []);

  const isSeasonMode = mode === "season";
  const currentSnapshot = isSeasonMode ? stats.seasonStats : gwSnapshot;

  const tiles: Array<{
    key: StatTabKey;
    label: string;
    entries: ExclusiveStatPlayerEntry[];
    tone: "mint" | "navy" | "in" | "out";
  }> = [
    {
      key: "captained",
      label: copy.topCaptainLabel,
      entries: currentSnapshot.mostCaptained,
      tone: "mint",
    },
    {
      key: "selected",
      label: copy.mostSelectedLabel,
      entries: currentSnapshot.mostSelected,
      tone: "navy",
    },
    {
      key: "in",
      label: copy.topTransferInLabel,
      entries: currentSnapshot.mostTransferredIn,
      tone: "in",
    },
    {
      key: "out",
      label: copy.topTransferOutLabel,
      entries: currentSnapshot.mostTransferredOut,
      tone: "out",
    },
  ];

  const activeTile = expandedTab
    ? tiles.find((t) => t.key === expandedTab) ?? null
    : null;

  const handleToggleTile = (key: StatTabKey) => {
    setExpandedTab((prev) => (prev === key ? null : key));
  };

  return (
    <section className="exclusive-tactical-card overflow-hidden rounded-2xl bg-white">
      {/* Royal Navy Broadcast Header + Electric Pitch Mint GW / Season Toggle */}
      <div className="bg-gw-spotlight flex flex-col gap-2.5 px-3.5 py-3 text-white sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4.5 w-1 shrink-0 rounded-full bg-gold"
            />
            <h2 className="font-heading text-sm font-black text-white sm:text-base">
              {copy.allTimeStatsTitle}
            </h2>
          </div>

          <span className="rounded-lg border border-white/15 bg-white/8 px-2 py-0.5 text-chip-gw font-bold text-white/80 tabular-nums">
            {format(copy.allTimeManagersCount, {
              count: currentSnapshot.managersCount,
            })}
          </span>
        </div>

        {/* 2-Tab Electric Pitch Mint Switcher (`الجولة X ▾` | `الموسم`) */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/14 bg-navy-deep/65 p-1 sm:inline-flex sm:items-center">
          {/* Tab 1: Selected Gameweek with Dropdown Picker */}
          <PopoverPrimitive.Root
            open={gwPickerOpen}
            onOpenChange={(nextOpen) => {
              if (nextOpen && isSeasonMode) {
                setMode("gw");
                setGwPickerOpen(false);
                return;
              }
              setGwPickerOpen(nextOpen);
            }}
          >
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-lg px-3 text-xs font-extrabold whitespace-nowrap transition-all duration-150 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
                  !isSeasonMode
                    ? "bg-pitch text-navy-deep shadow-xs"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                )}
              >
                {loadingGw ? (
                  <Spinner className="size-3.5 shrink-0 text-navy-deep" />
                ) : null}
                <span>
                  {format(copy.gameweekLabel, { gw: selectedGwId })}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 transition-transform duration-150",
                    gwPickerOpen && "rotate-180"
                  )}
                />
              </button>
            </PopoverPrimitive.Trigger>

            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content
                align="center"
                side="bottom"
                sideOffset={8}
                collisionPadding={16}
                dir={dirFor(locale)}
                className="z-50 max-h-72 w-68 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl focus:outline-none"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  {[...stats.availableGameweeks].reverse().map((gwId) => {
                    const selected = !isSeasonMode && gwId === selectedGwId;
                    return (
                      <button
                        key={gwId}
                        type="button"
                        onClick={() => {
                          setGwPickerOpen(false);
                          void loadGwStats(gwId);
                        }}
                        className={cn(
                          "cursor-pointer whitespace-nowrap rounded-xl px-2 py-2 text-center text-xs font-extrabold tabular-nums transition-colors",
                          selected
                            ? "bg-pitch text-navy-deep shadow-xs"
                            : "bg-slate-50 text-navy-deep hover:bg-slate-100"
                        )}
                      >
                        {format(copy.gameweekLabel, { gw: gwId })}
                      </button>
                    );
                  })}
                </div>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </PopoverPrimitive.Root>

          {/* Tab 2: Full Season Stats */}
          <button
            type="button"
            onClick={() => {
              setGwPickerOpen(false);
              setMode("season");
            }}
            className={cn(
              "inline-flex h-8.5 cursor-pointer items-center justify-center rounded-lg px-3.5 text-xs font-extrabold whitespace-nowrap transition-all duration-150 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              isSeasonMode
                ? "bg-pitch text-navy-deep shadow-xs"
                : "text-white/80 hover:bg-white/10 hover:text-white"
            )}
          >
            {copy.seasonStatsTab}
          </button>
        </div>
      </div>

      <div
        className={cn(
          "space-y-3.5 p-3.5 transition-opacity duration-150 sm:p-4",
          loadingGw && "opacity-65"
        )}
      >
        {/* 4 Core Player Stat Tiles (Stacked Name + % so player names NEVER clip on mobile!) */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {tiles.map((tile) => {
            const leader = tile.entries[0] ?? null;
            const isOpen = expandedTab === tile.key;
            const hasMore = tile.entries.length > 0;
            const isOutTone = tile.tone === "out";
            const isInTone = tile.tone === "in";
            const isMintTone = tile.tone === "mint";

            return (
              <button
                key={tile.key}
                type="button"
                disabled={!hasMore}
                onClick={() => hasMore && handleToggleTile(tile.key)}
                aria-expanded={isOpen}
                className={cn(
                  "group flex flex-col justify-between gap-2 rounded-xl border p-2.5 text-start transition-all duration-150 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:p-3",
                  hasMore ? "cursor-pointer" : "cursor-default opacity-80",
                  isOpen
                    ? "border-navy bg-navy/5 shadow-xs"
                    : "border-slate-200/90 bg-slate-50/75 hover:border-navy/30 hover:bg-white"
                )}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="truncate text-chip-gw font-extrabold text-slate-500">
                    {tile.label}
                  </span>
                  {hasMore ? (
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-navy",
                        isOpen && "rotate-180 text-navy"
                      )}
                    />
                  ) : null}
                </div>

                {leader ? (
                  <div className="flex items-center gap-2">
                    <PlayerImage
                      code={leader.code}
                      alt={leader.webName}
                      size={110}
                      className="size-9.5 shrink-0 rounded-lg bg-navy/8 object-cover object-top"
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        dir="ltr"
                        className="block truncate text-start font-heading text-xs font-black leading-tight text-navy-deep sm:text-sm"
                      >
                        {leader.webName}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "mt-1 inline-block rounded-md px-1.5 py-0.5 font-heading text-chip-gw leading-none font-black tabular-nums",
                          isOutTone
                            ? "bg-danger/12 text-danger"
                            : isMintTone || isInTone
                              ? "bg-pitch/20 text-pitch-strong"
                              : "bg-navy/10 text-navy"
                        )}
                      >
                        {`${leader.percent}%`}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-9.5 items-center text-xs font-bold text-slate-400">
                    {copy.noTransfersShort}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Expandable Top-5 Leaderboard Breakdown */}
        {activeTile && activeTile.entries.length > 0 ? (
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-navy-deep">
                {activeTile.label}
              </span>
              <span className="text-chip-gw font-bold text-slate-500">
                {isSeasonMode
                  ? copy.seasonStatsTab
                  : format(copy.gameweekLabel, { gw: selectedGwId })}
              </span>
            </div>

            <div className="space-y-2">
              {activeTile.entries.map((entry, idx) => {
                const isOutTone = activeTile.tone === "out";
                const isNavyTone = activeTile.tone === "navy";
                return (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2.5 rounded-xl bg-white px-2.5 py-2 shadow-2xs ring-1 ring-slate-200/75"
                  >
                    <span
                      dir="ltr"
                      className="w-4 shrink-0 text-center font-heading text-xs font-black text-slate-400 tabular-nums"
                    >
                      {idx + 1}
                    </span>

                    <PlayerImage
                      code={entry.code}
                      alt={entry.webName}
                      size={40}
                      className="size-8 shrink-0 rounded-lg bg-navy/8 object-cover object-top"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {entry.teamCode ? (
                            <TeamBadge
                              code={entry.teamCode}
                              shortName=""
                              className="size-4 shrink-0"
                            />
                          ) : null}
                          <span
                            dir="ltr"
                            className="truncate text-xs font-extrabold text-navy-deep"
                          >
                            {entry.webName}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="text-chip-gw font-bold text-slate-400 tabular-nums"
                          >
                            {`${entry.count}/${entry.denominator}`}
                          </span>
                          <span
                            dir="ltr"
                            className={cn(
                              "min-w-10 rounded-md px-1.5 py-0.5 text-center font-heading text-chip-gw font-black tabular-nums",
                              isOutTone
                                ? "bg-danger/12 text-danger"
                                : isNavyTone
                                  ? "bg-navy/10 text-navy"
                                  : "bg-pitch/20 text-pitch-strong"
                            )}
                          >
                            {`${entry.percent}%`}
                          </span>
                        </div>
                      </div>

                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          style={{
                            width: `${Math.max(4, Math.min(100, entry.percent))}%`,
                          }}
                          className={cn(
                            "h-full rounded-full transition-all duration-300",
                            isOutTone
                              ? "bg-danger"
                              : isNavyTone
                                ? "bg-navy"
                                : "bg-pitch-strong"
                          )}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Compact, Zero-Overflow Chips Usage Strip (`WC · FH · BB · TC`) */}
        <div className="border-t border-slate-100 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-micro font-extrabold text-navy-deep">
              {copy.chipsUsageTitle}
            </span>
            <span className="text-chip-gw font-bold text-slate-400">
              {isSeasonMode
                ? copy.chipsUsageSeasonHint
                : format(copy.gameweekLabel, { gw: selectedGwId })}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {currentSnapshot.chipsUsage.map((item) => {
              const title = chipFullName(item.chip, copy);
              return (
                <div
                  key={item.chip}
                  title={title}
                  className="flex flex-col items-center rounded-xl border border-slate-200/85 bg-slate-50/80 px-1.5 py-2 text-center sm:px-2.5"
                >
                  <div className="flex items-center justify-center gap-1">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Official bundled FPL chip badge */}
                    <img
                      src={getChipImageSrc(chipImageCode(item.chip))}
                      alt={title}
                      width={16}
                      height={16}
                      className="size-4 shrink-0 object-contain"
                    />
                    <span
                      dir="ltr"
                      className="font-heading text-chip-gw font-black text-navy-deep sm:text-micro"
                    >
                      {item.chip}
                    </span>
                  </div>

                  <span
                    dir="ltr"
                    className={cn(
                      "mt-1 font-heading text-xs leading-none font-black tabular-nums sm:text-sm",
                      item.usedPercent > 0 ? "text-navy-deep" : "text-slate-400"
                    )}
                  >
                    {`${item.usedPercent}%`}
                  </span>

                  {/* Clean Progress Rail */}
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      style={{
                        width: `${Math.min(100, item.usedPercent)}%`,
                      }}
                      className={cn(
                        "h-full rounded-full transition-all duration-300",
                        item.usedPercent > 0 ? "bg-pitch-strong" : "bg-transparent"
                      )}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
