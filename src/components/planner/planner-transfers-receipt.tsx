"use client";

import { ArrowRight, RotateCcw, TrendingUp } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { ResolvedPlannerGwState } from "@/lib/planner-types";
import { cn } from "@/lib/utils";

export function PlannerTransfersReceipt({
  locale,
  gwState,
  onUndoPair,
  onClearGwMoves,
}: {
  locale: Locale;
  gwState: ResolvedPlannerGwState;
  onUndoPair: (outId: number, inId: number) => void;
  onClearGwMoves: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.transfers;

  if (gwState.transferPairs.length === 0) {
    return null;
  }

  const net3Gw = gwState.horizonTransferNetXpts;
  const isWorthIt = net3Gw >= 0;

  return (
    <section className="planner-hud-shell rounded-2xl p-2.5 sm:p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="font-sans text-xs font-extrabold text-navy">
            {format(copy.heading, {
              gw: gwState.gameweekId,
              count: gwState.transferPairs.length,
            })}
          </h2>

          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold whitespace-nowrap tabular-nums sm:text-chip-gw",
              isWorthIt
                ? "border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
                : "border-gold-strong/30 bg-gold-soft text-gold-strong"
            )}
          >
            <TrendingUp aria-hidden="true" className="size-3 shrink-0" />
            <span>
              {isWorthIt
                ? format(copy.worthItPositive, { pts: net3Gw.toFixed(1) })
                : format(copy.worthItNegative, { pts: net3Gw.toFixed(1) })}
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={onClearGwMoves}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border border-border bg-slate-50 px-2 text-[length:var(--text-gw-sub)] font-bold whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-navy sm:h-7 sm:text-chip-gw"
        >
          <RotateCcw aria-hidden="true" className="size-3" />
          <span>{copy.clearGwMoves}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {gwState.transferPairs.map((pair) => {
          const gwSign = pair.gwXptsDelta >= 0 ? "+" : "";
          const h3Sign = pair.horizon3XptsDelta >= 0 ? "+" : "";

          return (
            <div
              key={`${pair.outPlayer.id}-${pair.inPlayer.id}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-slate-50/80 px-2.5 py-1.5"
            >
              {/* Strict Column 1: Out -> In (overflow-hidden prevents any collision with Column 2) */}
              <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden opacity-85">
                  <span className="size-6 shrink-0 overflow-hidden rounded-full border border-danger/30 bg-white">
                    <PlayerImage
                      code={pair.outPlayer.code}
                      alt=""
                      size={110}
                      className="player-avatar-face-zoom size-full object-cover object-top"
                    />
                  </span>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <span
                      dir="ltr"
                      className="block truncate font-sans text-xs leading-tight font-bold text-muted-foreground line-through"
                    >
                      {pair.outPlayer.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="block truncate text-[length:var(--text-gw-sub)] leading-tight font-semibold text-muted-foreground tabular-nums"
                    >
                      {format(dictionary.planner.hud.bankValue, {
                        value: (pair.outSellingPrice / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>

                <ArrowRight
                  aria-hidden="true"
                  className="size-3 shrink-0 text-pitch-strong rtl:rotate-180"
                />

                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                  <span className="size-6 shrink-0 overflow-hidden rounded-full border border-pitch-strong/40 bg-white">
                    <PlayerImage
                      code={pair.inPlayer.code}
                      alt=""
                      size={110}
                      className="player-avatar-face-zoom size-full object-cover object-top"
                    />
                  </span>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <span
                      dir="ltr"
                      className="block truncate font-sans text-xs leading-tight font-extrabold text-navy"
                    >
                      {pair.inPlayer.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="block truncate text-[length:var(--text-gw-sub)] leading-tight font-bold text-pitch-strong tabular-nums"
                    >
                      {format(dictionary.planner.hud.bankValue, {
                        value: (pair.inCost / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Strict Column 2: Isolated Delta Badge + Compact Undo Button */}
              <div className="flex shrink-0 items-center gap-1.5">
                <div className="flex flex-col items-end rounded-md border border-border/80 bg-card px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-tight font-extrabold whitespace-nowrap tabular-nums">
                  <span
                    className={
                      pair.gwXptsDelta >= 0
                        ? "text-pitch-strong"
                        : "text-muted-foreground"
                    }
                  >
                    {format(copy.gwDeltaLabel, {
                      gw: gwState.gameweekId,
                      sign: gwSign,
                      pts: pair.gwXptsDelta.toFixed(1),
                    })}
                  </span>
                  <span
                    className={
                      pair.horizon3XptsDelta >= 0
                        ? "text-navy"
                        : "text-danger"
                    }
                  >
                    {format(copy.h3DeltaLabel, {
                      sign: h3Sign,
                      pts: pair.horizon3XptsDelta.toFixed(1),
                    })}
                  </span>
                </div>

                <button
                  type="button"
                  title={copy.undoMove}
                  aria-label={copy.undoMove}
                  onClick={() =>
                    onUndoPair(pair.outPlayer.id, pair.inPlayer.id)
                  }
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border bg-card text-chip-gw font-bold text-navy transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger xl:w-auto xl:px-2"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  <span className="hidden xl:inline">{copy.undoMove}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
