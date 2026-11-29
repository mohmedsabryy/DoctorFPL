"use client";

import { ArrowRight, RotateCcw, TrendingUp } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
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
    <section className="planner-hud-shell rounded-2xl p-3.5 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-sans text-sm font-extrabold text-navy">
            {format(copy.heading, {
              gw: gwState.gameweekId,
              count: gwState.transferPairs.length,
            })}
          </h2>

          {/* Multi-GW Horizon "Hit Worth-It" Verdict Pill */}
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-chip-name font-extrabold tabular-nums",
              isWorthIt
                ? "border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
                : "border-gold-strong/30 bg-gold-soft text-gold-strong"
            )}
          >
            <TrendingUp aria-hidden="true" className="size-3.5 shrink-0" />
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
          className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-slate-50 px-2.5 py-1 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-navy"
        >
          <RotateCcw aria-hidden="true" className="size-3" />
          <span>{copy.clearGwMoves}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2">
        {gwState.transferPairs.map((pair) => {
          const gwSign = pair.gwXptsDelta >= 0 ? "+" : "";
          const h3Sign = pair.horizon3XptsDelta >= 0 ? "+" : "";

          return (
            <div
              key={`${pair.outPlayer.id}-${pair.inPlayer.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-slate-50/70 px-3 py-2"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {/* Outgoing Player */}
                <div className="flex min-w-0 items-center gap-1.5 opacity-80">
                  <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-danger/30 bg-white">
                    <PlayerImage
                      code={pair.outPlayer.code}
                      alt=""
                      size={110}
                      className="player-avatar-face-zoom size-full object-cover object-top"
                    />
                  </span>
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block truncate font-sans text-xs font-bold text-navy line-through"
                    >
                      {pair.outPlayer.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="flex items-center gap-1 text-chip-gw font-semibold text-muted-foreground tabular-nums"
                    >
                      <TeamBadge
                        code={pair.outPlayer.team.code}
                        shortName={pair.outPlayer.team.shortName}
                        className="size-3 shrink-0"
                      />
                      {format(dictionary.planner.hud.bankValue, {
                        value: (pair.outSellingPrice / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>

                <ArrowRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-pitch-strong rtl:rotate-180"
                />

                {/* Incoming Player */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-pitch-strong/40 bg-white">
                    <PlayerImage
                      code={pair.inPlayer.code}
                      alt=""
                      size={110}
                      className="player-avatar-face-zoom size-full object-cover object-top"
                    />
                  </span>
                  <div className="min-w-0">
                    <span
                      dir="ltr"
                      className="block truncate font-sans text-xs font-extrabold text-navy"
                    >
                      {pair.inPlayer.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="flex items-center gap-1 text-chip-gw font-bold text-pitch-strong tabular-nums"
                    >
                      <TeamBadge
                        code={pair.inPlayer.team.code}
                        shortName={pair.inPlayer.team.shortName}
                        className="size-3 shrink-0"
                      />
                      {format(dictionary.planner.hud.bankValue, {
                        value: (pair.inCost / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="flex flex-col items-end gap-1 text-chip-gw leading-snug font-bold tabular-nums">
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
                  onClick={() =>
                    onUndoPair(pair.outPlayer.id, pair.inPlayer.id)
                  }
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-chip-name font-bold text-navy transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger"
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  <span>{copy.undoMove}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
