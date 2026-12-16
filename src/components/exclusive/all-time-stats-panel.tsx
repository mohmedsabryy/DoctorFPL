"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  ExclusiveAllTimeStats,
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
 * Dedicated All-Time Top 25 Aggregate Stats Panel (rendered strictly on `/exclusive-teams/all-time`).
 *
 * Shows all 5 core metrics in one scannable broadcast surface:
 * - Most Captained (`الأكثر كابتنة`)
 * - Most Selected (`الأكثر امتلاكاً`)
 * - Most Transferred In (`الأكثر شراءً`)
 * - Most Transferred Out (`الأكثر بيعاً`)
 * - Season & Active-GW Chips Usage % (`نسب استخدام الخواص`)
 *
 * Clicking any of the 4 player tiles smoothly opens a full Top-5 leaderboard
 * with player portraits, club crests, and percentage progress bars.
 */
export function AllTimeStatsPanel({
  locale,
  stats,
}: {
  locale: Locale;
  stats: ExclusiveAllTimeStats;
}) {
  const copy = getDictionary(locale).exclusiveTeams;
  const [expandedTab, setExpandedTab] = useState<StatTabKey | null>(null);

  const tiles: Array<{
    key: StatTabKey;
    label: string;
    entries: ExclusiveStatPlayerEntry[];
    tone: "mint" | "navy" | "in" | "out";
  }> = [
    {
      key: "captained",
      label: copy.topCaptainLabel,
      entries: stats.mostCaptained,
      tone: "mint",
    },
    {
      key: "selected",
      label: copy.mostSelectedLabel,
      entries: stats.mostSelected,
      tone: "navy",
    },
    {
      key: "in",
      label: copy.topTransferInLabel,
      entries: stats.mostTransferredIn,
      tone: "in",
    },
    {
      key: "out",
      label: copy.topTransferOutLabel,
      entries: stats.mostTransferredOut,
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
      {/* Compact Royal Navy Broadcast Header */}
      <div className="bg-gw-spotlight flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4.5 w-1 rounded-full bg-gold"
          />
          <h2 className="font-heading text-sm font-black text-white sm:text-base">
            {copy.allTimeStatsTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-lg border border-pitch/40 bg-pitch/15 px-2 py-0.5 text-chip-gw font-extrabold text-pitch tabular-nums">
            {format(copy.gameweekLabel, { gw: stats.gameweekId })}
          </span>
          <span className="rounded-lg border border-white/15 bg-white/8 px-2 py-0.5 text-chip-gw font-bold text-white/85 tabular-nums">
            {format(copy.allTimeManagersCount, { count: stats.syncedCount })}
          </span>
        </div>
      </div>

      <div className="space-y-3.5 p-3.5 sm:p-4">
        {/* 4 Core Player Stat Tiles (2x2 on Mobile, 4x1 on Desktop) */}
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
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <PlayerImage
                        code={leader.code}
                        alt={leader.webName}
                        size={110}
                        className="size-8.5 shrink-0 rounded-lg bg-navy/8 object-cover object-top sm:size-9"
                      />
                      <span
                        dir="ltr"
                        className="truncate text-start font-heading text-xs font-black text-navy-deep sm:text-sm"
                      >
                        {leader.webName}
                      </span>
                    </div>

                    <span
                      dir="ltr"
                      className={cn(
                        "shrink-0 rounded-lg px-1.5 py-0.5 font-heading text-chip-gw font-black tabular-nums sm:px-2 sm:text-micro",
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
                ) : (
                  <div className="flex h-8.5 items-center text-xs font-bold text-slate-400">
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
                {format(copy.allTimeStatsBreakdownCount, {
                  count: stats.syncedCount,
                })}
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
                            {`${entry.count}/${stats.syncedCount}`}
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
                          style={{ width: `${Math.max(4, Math.min(100, entry.percent))}%` }}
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

        {/* Chips Usage % Strip (WC · FH · BB · TC) */}
        <div className="border-t border-slate-100 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-micro font-extrabold text-navy-deep">
              {copy.chipsUsageTitle}
            </span>
            <span className="text-chip-gw font-bold text-slate-400">
              {copy.chipsUsageSeasonHint}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {stats.chipsUsage.map((item) => {
              const title = chipFullName(item.chip, copy);
              return (
                <div
                  key={item.chip}
                  title={title}
                  className="rounded-xl border border-slate-200/85 bg-slate-50/80 px-2 py-2 sm:px-2.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      {/* eslint-disable-next-line @next/next/no-img-element -- Official bundled FPL chip badge */}
                      <img
                        src={getChipImageSrc(chipImageCode(item.chip))}
                        alt={title}
                        width={20}
                        height={20}
                        className="size-4.5 shrink-0 object-contain sm:size-5"
                      />
                      <span
                        dir="ltr"
                        className="font-heading text-xs font-black text-navy-deep"
                      >
                        {item.chip}
                      </span>
                    </div>

                    <span
                      dir="ltr"
                      className="font-heading text-xs font-black text-navy tabular-nums"
                    >
                      {`${item.seasonUsedPercent}%`}
                    </span>
                  </div>

                  {/* Usage Progress Rail */}
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      style={{
                        width: `${Math.min(100, item.seasonUsedPercent)}%`,
                      }}
                      className="h-full rounded-full bg-navy transition-all duration-300"
                    />
                  </div>

                  {/* Active GW Usage Badge (Only when >= 1 manager used it this GW) */}
                  {item.gwUsedCount > 0 ? (
                    <span className="mt-1.5 inline-block rounded-md bg-pitch/18 px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch-strong tabular-nums">
                      {format(copy.chipsActiveInGwBadge, {
                        gw: stats.gameweekId,
                        percent: item.gwUsedPercent,
                      })}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
