"use client";

import { memo, useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { RankMilestoneItem } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatPointsText, formatTierLabel } from "./live-format";

const numFmt = new Intl.NumberFormat("en-US");

type LadderEntry =
  | { kind: "milestone"; item: RankMilestoneItem }
  | { kind: "viewer" };

export const LiveRankLadderCard = memo(function LiveRankLadderCard({
  locale,
  milestones,
  liveRank,
  liveTotalPoints,
  compact = false,
}: {
  locale: Locale;
  milestones: RankMilestoneItem[];
  liveRank: number;
  liveTotalPoints: number;
  compact?: boolean;
}) {
  const copy = getDictionary(locale).live;
  const [expanded, setExpanded] = useState(false);

  const { visibleEntries, canExpand } = useMemo(() => {
    const ordered = [...milestones].sort((a, b) => a.targetRank - b.targetRank);
    const insertIdx = ordered.findIndex((m) => m.targetRank > liveRank);
    const viewerPos = insertIdx === -1 ? ordered.length : insertIdx;

    const fullList: LadderEntry[] = [
      ...ordered
        .slice(0, viewerPos)
        .map((item) => ({ kind: "milestone" as const, item })),
      { kind: "viewer" },
      ...ordered
        .slice(viewerPos)
        .map((item) => ({ kind: "milestone" as const, item })),
    ];

    if (compact) {
      if (expanded || fullList.length <= 6) {
        return { visibleEntries: fullList, canExpand: fullList.length > 6 };
      }
      const start = Math.max(0, viewerPos - 3);
      const end = Math.min(fullList.length, viewerPos + 3);
      let sliced = fullList.slice(start, end);
      if (sliced.length < 6 && fullList.length >= 6) {
        if (start === 0) sliced = fullList.slice(0, 6);
        else sliced = fullList.slice(fullList.length - 6);
      }
      return { visibleEntries: sliced, canExpand: fullList.length > 6 };
    }

    if (expanded || fullList.length <= 7) {
      return { visibleEntries: fullList, canExpand: fullList.length > 7 };
    }

    const start = Math.max(0, viewerPos - 4);
    const end = Math.min(fullList.length, viewerPos + 3);
    let sliced = fullList.slice(start, end);
    if (sliced.length < 7 && fullList.length >= 7) {
      if (start === 0) sliced = fullList.slice(0, 7);
      else sliced = fullList.slice(fullList.length - 7);
    }
    return { visibleEntries: sliced, canExpand: true };
  }, [milestones, liveRank, compact, expanded]);

  if (milestones.length === 0) return null;

  /* Desktop Hero Right Rail Compact View (circle-free clean broadcast list) */
  if (compact) {
    return (
      <section className="live-kpi-card-rank flex h-full w-full flex-col justify-between p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4 w-1 shrink-0 rounded-full bg-pitch"
            />
            <h2 className="font-sans text-sm font-extrabold tracking-tight text-white">
              {copy.ladderCompactTitle}
            </h2>
          </div>
          <span
            dir="ltr"
            className="rounded-lg bg-white/10 px-2 py-0.5 font-heading text-xs font-black tabular-nums text-pitch"
          >
            {numFmt.format(liveTotalPoints)}
          </span>
        </div>

        <div
          className={cn(
            "flex-1 space-y-1.5",
            expanded &&
              "live-thin-scroll-dark max-h-[var(--live-hero-ladder-scroll-h)] overflow-y-auto pe-1"
          )}
        >
          {visibleEntries.map((entry, idx) => {
            if (entry.kind === "viewer") {
              return (
                <div
                  key="viewer-pin"
                  className="live-ladder-you-pin-dark flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full bg-pitch animate-live-pulse" />
                    <span className="truncate text-xs font-extrabold text-pitch">
                      {copy.ladderYouHere}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className="shrink-0 font-heading text-xs font-black tabular-nums text-white"
                  >
                    #{numFmt.format(liveRank)}
                  </span>
                </div>
              );
            }

            const m = entry.item;
            const isAhead = m.signedDiffFromViewer > 0;
            const isElite = m.targetRank <= 1_000;
            return (
              <div
                key={`${m.key}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-white/5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-4 w-0.5 shrink-0 rounded-full",
                      isElite
                        ? "bg-gold"
                        : isAhead
                          ? "bg-pitch"
                          : "bg-white/25"
                    )}
                  />
                  <span
                    dir="ltr"
                    className={cn(
                      "font-heading text-xs font-black tracking-wide whitespace-nowrap",
                      isElite ? "text-gold" : "text-white"
                    )}
                  >
                    {formatTierLabel(m.key, copy)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <span
                    className={cn(
                      "text-[length:var(--text-live-micro)] font-bold whitespace-nowrap",
                      isAhead ? "text-pitch" : "text-white/65"
                    )}
                  >
                    {m.signedDiffFromViewer < 0
                      ? format(copy.ladderAboveBy, {
                          pts: formatPointsText(
                            Math.abs(m.signedDiffFromViewer),
                            copy
                          ),
                        })
                      : m.signedDiffFromViewer > 0
                        ? format(copy.ladderAheadBy, {
                            pts: formatPointsText(m.signedDiffFromViewer, copy),
                          })
                        : copy.ladderOnTarget}
                  </span>
                  <span
                    dir="ltr"
                    className="min-w-10 rounded-md bg-white/10 px-1.5 py-0.5 text-center font-heading text-xs font-black text-white"
                  >
                    {numFmt.format(m.requiredScore)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {canExpand ? (
          <div className="mt-2.5 border-t border-white/10 pt-2.5">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 py-1.5 text-[length:var(--text-live-micro)] font-extrabold text-white/90 transition-colors hover:bg-white/14"
            >
              {expanded ? (
                <>
                  {copy.ladderShowCompact}
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  {format(copy.ladderShowAll, { count: milestones.length })}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        ) : null}
      </section>
    );
  }

  /* Main Broadcast Rank Targets Table (zero radio circles, zero icon-in-a-box) */
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
      <div className="border-b border-slate-100 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
            {copy.ladderTitle}
          </h3>
        </div>
        <p className="mt-1 ps-3 text-xs leading-relaxed text-slate-500">
          {copy.ladderSubtitle}
        </p>
      </div>

      {/* Crisp 3-Column Table Header */}
      <div className="grid grid-cols-12 items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
        <span className="col-span-3">{copy.ladderColTier}</span>
        <span className="col-span-6 text-center">{copy.ladderColGap}</span>
        <span className="col-span-3 text-end">{copy.ladderColPoints}</span>
      </div>

      <div className="divide-y divide-slate-100/90">
        {visibleEntries.map((entry, idx) => {
          if (entry.kind === "viewer") {
            return (
              <div key="viewer-full" className="bg-slate-50/50 px-2.5 py-2">
                <div className="live-ladder-you-pin grid grid-cols-12 items-center gap-2 rounded-xl px-3 py-2.5">
                  <div className="col-span-8 flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full bg-pitch animate-live-pulse" />
                    <span className="truncate text-xs font-extrabold text-pitch">
                      {copy.ladderYouHere}
                    </span>
                    <span
                      dir="ltr"
                      className="shrink-0 font-heading text-sm font-black tabular-nums text-white"
                    >
                      #{numFmt.format(liveRank)}
                    </span>
                  </div>
                  <div className="col-span-4 text-end">
                    <span
                      dir="ltr"
                      className="inline-block rounded-lg bg-white/15 px-2.5 py-0.5 font-heading text-sm font-black tabular-nums text-white"
                    >
                      {numFmt.format(liveTotalPoints)}
                    </span>
                  </div>
                </div>
              </div>
            );
          }

          const m = entry.item;
          const isAhead = m.signedDiffFromViewer > 0;
          const isExact = m.signedDiffFromViewer === 0;
          const isElite = m.targetRank <= 1_000;
          const absGap = Math.abs(m.signedDiffFromViewer);
          const isCloseTarget = !isAhead && !isExact && absGap <= 15;

          return (
            <div
              key={`${m.key}-${idx}`}
              className={cn(
                "grid grid-cols-12 items-center gap-2 px-4 py-2.5 transition-colors hover:bg-slate-50/60",
                isAhead && "bg-pitch-soft/15"
              )}
            >
              {/* Tier Badge */}
              <div className="col-span-3 flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-5 w-0.5 shrink-0 rounded-full",
                    isElite
                      ? "bg-gold-strong"
                      : isAhead
                        ? "bg-pitch-strong"
                        : isCloseTarget
                          ? "bg-navy"
                          : "bg-slate-200"
                  )}
                />
                <span
                  dir="ltr"
                  className={cn(
                    "font-heading text-sm font-black tracking-wide whitespace-nowrap",
                    isElite ? "text-gold-strong" : "text-navy"
                  )}
                >
                  {formatTierLabel(m.key, copy)}
                </span>
              </div>

              {/* Clean Points Gap Pill */}
              <div className="col-span-6 text-center">
                <span
                  className={cn(
                    "inline-flex items-center rounded-lg px-2.5 py-0.5 text-[length:var(--text-live-micro)] whitespace-nowrap tabular-nums",
                    isAhead || isExact
                      ? "live-arrow-up-light font-extrabold"
                      : isCloseTarget
                        ? "bg-navy/5 font-extrabold text-navy"
                        : "bg-slate-100/90 font-bold text-slate-600"
                  )}
                >
                  {m.signedDiffFromViewer < 0
                    ? format(copy.ladderAboveBy, {
                        pts: formatPointsText(absGap, copy),
                      })
                    : m.signedDiffFromViewer > 0
                      ? format(copy.ladderAheadBy, {
                          pts: formatPointsText(m.signedDiffFromViewer, copy),
                        })
                      : copy.ladderOnTarget}
                </span>
              </div>

              {/* Required Total Points */}
              <div className="col-span-3 text-end">
                <span
                  dir="ltr"
                  className={cn(
                    "inline-block font-heading text-sm font-black tabular-nums",
                    isAhead ? "text-slate-500" : "text-navy"
                  )}
                >
                  {numFmt.format(m.requiredScore)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Clean Full-Width Bottom Toggle (Matches Club Impact) */}
      {canExpand ? (
        <div className="border-t border-slate-100 p-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 py-2 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
          >
            {expanded ? (
              <>
                {copy.ladderShowCompact}
                <ChevronUp className="size-3.5" aria-hidden="true" />
              </>
            ) : (
              <>
                {format(copy.ladderShowAll, { count: milestones.length })}
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      ) : null}
    </section>
  );
});
