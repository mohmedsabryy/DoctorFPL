"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Crown, Crosshair, Flag } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { RankMilestoneItem } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatPointsText, formatTierLabel } from "./live-format";

const numFmt = new Intl.NumberFormat("en-US");

type LadderEntry =
  | { kind: "milestone"; item: RankMilestoneItem }
  | { kind: "viewer" };

export function LiveRankLadderCard({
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
      ...ordered.slice(0, viewerPos).map((item) => ({ kind: "milestone" as const, item })),
      { kind: "viewer" },
      ...ordered.slice(viewerPos).map((item) => ({ kind: "milestone" as const, item })),
    ];

    if (compact) {
      const start = Math.max(0, viewerPos - 3);
      const end = Math.min(fullList.length, viewerPos + 2);
      const sliced = fullList.slice(start, end);
      // Ensure at least 5 items when near the top or bottom
      if (sliced.length < 5 && fullList.length >= 5) {
        if (start === 0) return { visibleEntries: fullList.slice(0, 5), canExpand: false };
        return { visibleEntries: fullList.slice(fullList.length - 5), canExpand: false };
      }
      return { visibleEntries: sliced, canExpand: false };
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

  if (compact) {
    return (
      <section className="live-kpi-card-rank flex h-full flex-col justify-between p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-white/10 text-pitch">
              <Flag className="size-3.5" aria-hidden />
            </span>
            <h2 className="text-xs font-extrabold tracking-tight text-white">
              {copy.ladderCompactTitle}
            </h2>
          </div>
          <span
            dir="ltr"
            className="rounded-full bg-white/10 px-2 py-0.5 text-xs font-bold tabular-nums text-white/80"
          >
            {numFmt.format(liveTotalPoints)}
          </span>
        </div>

        <div className="relative space-y-1.5">
          <div
            aria-hidden
            className="pointer-events-none absolute start-2.5 top-2 bottom-2 w-0.5 rounded-full bg-white/15"
          />

          {visibleEntries.map((entry, idx) => {
            if (entry.kind === "viewer") {
              return (
                <div
                  key="viewer-pin"
                  className="live-ladder-you-pin-dark relative flex items-center justify-between gap-2 rounded-xl px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="relative z-10 flex size-3.5 shrink-0 items-center justify-center rounded-full bg-pitch text-navy-deep">
                      <Crosshair className="size-2.5" aria-hidden />
                    </span>
                    <span className="truncate text-xs font-extrabold text-pitch">
                      {copy.ladderYouHere}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs font-black tabular-nums">
                    <span dir="ltr" className="text-white">
                      #{numFmt.format(liveRank)}
                    </span>
                  </div>
                </div>
              );
            }

            const m = entry.item;
            const isAhead = m.signedDiffFromViewer > 0;
            const isTopCrown = m.targetRank <= 1_000;
            return (
              <div
                key={`${m.key}-${idx}`}
                className="relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-white/5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "relative z-10 size-2.5 shrink-0 rounded-full border",
                      isTopCrown
                        ? "border-gold bg-gold"
                        : isAhead
                          ? "border-pitch bg-pitch/80"
                          : "border-white/40 bg-navy-deep"
                    )}
                  />
                  <span className="truncate font-bold text-white/90">
                    {formatTierLabel(m.key, copy)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <span
                    className={cn(
                      "text-xs font-semibold",
                      isAhead ? "text-pitch" : "text-white/60"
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
                    className="min-w-10 rounded bg-white/10 px-1.5 py-0.5 text-center font-extrabold text-white"
                  >
                    {numFmt.format(m.requiredScore)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-navy text-pitch">
            <Flag className="size-4" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-navy">
              {copy.ladderTitle}
            </h3>
            <p className="text-xs text-slate-500">{copy.ladderSubtitle}</p>
          </div>
        </div>
        {canExpand && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-navy transition hover:border-slate-300 hover:bg-slate-50"
          >
            {expanded ? (
              <>
                {copy.ladderShowCompact}
                <ChevronUp className="size-3.5" aria-hidden />
              </>
            ) : (
              <>
                {format(copy.ladderShowAll, { count: milestones.length })}
                <ChevronDown className="size-3.5" aria-hidden />
              </>
            )}
          </button>
        )}
      </div>

      <div className="relative p-3 sm:p-4">
        <div
          aria-hidden
          className="live-ladder-line pointer-events-none absolute start-7 top-6 bottom-6 w-0.5 rounded-full sm:start-8"
        />

        <div className="space-y-1.5">
          {visibleEntries.map((entry, idx) => {
            if (entry.kind === "viewer") {
              return (
                <div
                  key="viewer-full"
                  className="live-ladder-you-pin relative flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs">
                      <Crosshair className="size-3" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-extrabold text-pitch">
                        {copy.ladderYouHere}
                      </span>
                      <span
                        dir="ltr"
                        className="block text-xs font-black tabular-nums text-white"
                      >
                        #{numFmt.format(liveRank)}
                      </span>
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-sm font-black tabular-nums text-white"
                  >
                    {numFmt.format(liveTotalPoints)}
                  </span>
                </div>
              );
            }

            const m = entry.item;
            const isAhead = m.signedDiffFromViewer > 0;
            const isExact = m.signedDiffFromViewer === 0;
            const isCrown = m.targetRank <= 100;

            return (
              <div
                key={`${m.key}-${idx}`}
                className={cn(
                  "relative flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 transition",
                  isAhead
                    ? "bg-pitch-soft/35"
                    : "hover:bg-slate-50"
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                      isCrown
                        ? "border-gold-strong bg-gold/25 text-gold-strong"
                        : isAhead
                          ? "border-pitch-strong bg-pitch-soft text-pitch-strong"
                          : "border-slate-300 bg-white text-slate-400"
                    )}
                  >
                    {isCrown ? (
                      <Crown className="size-2.5" aria-hidden />
                    ) : (
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          isAhead ? "bg-pitch-strong" : "bg-slate-300"
                        )}
                      />
                    )}
                  </span>

                  <span className="truncate text-xs font-extrabold text-navy sm:text-sm">
                    {formatTierLabel(m.key, copy)}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
                      isAhead || isExact
                        ? "bg-pitch-soft text-pitch-strong"
                        : "bg-slate-100 text-slate-600"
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
                    className="min-w-12 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-black tabular-nums text-navy"
                  >
                    {numFmt.format(m.requiredScore)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
