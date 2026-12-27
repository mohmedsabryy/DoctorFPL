"use client";

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { playerArabicFallback } from "@/lib/player-names";
import type {
  PlannerDataset,
  PlannerGwFixtureTile,
  ResolvedPlannerGwState,
} from "@/lib/planner-types";
import { cn } from "@/lib/utils";

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

function formatNextFixtureChip(
  fixtures: ReadonlyArray<PlannerGwFixtureTile>,
  homeCode: string,
  awayCode: string,
  bgwLabel: string
): { label: string; fdrClass: string } {
  if (fixtures.length === 0) {
    return {
      label: bgwLabel,
      fdrClass:
        "border border-dashed border-slate-300 bg-slate-100 text-muted-foreground",
    };
  }
  const fx = fixtures[0]!;
  const label =
    fixtures.length > 1
      ? `${fx.opponentShort.toUpperCase()}+`
      : `${fx.opponentShort.toUpperCase()} (${fx.isHome ? homeCode : awayCode})`;
  return {
    label,
    fdrClass: FDR_PILL_CLASSES[fx.difficulty] ?? "bg-fdr-3 text-navy",
  };
}

export function PlannerTransfersReceipt({
  locale,
  gwState,
  teamFixtures,
  onUndoPair,
  onClearGwMoves,
}: {
  locale: Locale;
  gwState: ResolvedPlannerGwState;
  teamFixtures: PlannerDataset["teamFixtures"];
  onUndoPair: (outId: number, inId: number) => void;
  onClearGwMoves: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.transfers;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;
  const bgwLabel = dictionary.fdr.table.blankCell;

  if (gwState.transferPairs.length === 0) {
    return null;
  }

  const net3Gw = gwState.horizonTransferNetXpts;
  const isWorthIt = net3Gw >= 0;

  const localizedName = (webName: string, webNameAr?: string | null): string =>
    locale === "ar"
      ? (playerArabicFallback(webName, webNameAr ?? null) ?? webName)
      : webName;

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

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {gwState.transferPairs.map((pair) => {
          const gwSign = pair.gwXptsDelta >= 0 ? "+" : "";
          const h3Sign = pair.horizon3XptsDelta >= 0 ? "+" : "";
          const outName = localizedName(
            pair.outPlayer.webName,
            pair.outPlayer.webNameAr
          );
          const inName = localizedName(
            pair.inPlayer.webName,
            pair.inPlayer.webNameAr
          );
          const outFx = formatNextFixtureChip(
            teamFixtures[pair.outPlayer.team.id]?.[gwState.gameweekId] ?? [],
            homeCode,
            awayCode,
            bgwLabel
          );
          const inFx = formatNextFixtureChip(
            teamFixtures[pair.inPlayer.team.id]?.[gwState.gameweekId] ?? [],
            homeCode,
            awayCode,
            bgwLabel
          );

          return (
            <div
              key={`${pair.outPlayer.id}-${pair.inPlayer.id}`}
              className="rounded-xl border border-border bg-slate-50/85 p-2.5"
            >
              {/* Row 1: Full-width OUT -> IN with readable names, arrows, price & next GW FDR */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                {/* OUT */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <div className="relative shrink-0">
                    <span className="block size-7 overflow-hidden rounded-full border border-danger/35 bg-white">
                      <PlayerImage
                        code={pair.outPlayer.code}
                        alt={outName}
                        size={110}
                        className="player-avatar-face-zoom size-full object-cover object-top"
                      />
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -end-0.5 inline-flex size-3.5 items-center justify-center rounded-full bg-danger text-white shadow-xs"
                    >
                      <ArrowDown className="size-2 stroke-3" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-sans text-xs leading-tight font-extrabold text-danger">
                      {outName}
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <span
                        dir="ltr"
                        className="text-[length:var(--text-gw-sub)] leading-none font-semibold text-muted-foreground tabular-nums"
                      >
                        {format(dictionary.planner.hud.bankValue, {
                          value: (pair.outSellingPrice / 10).toFixed(1),
                        })}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                          outFx.fdrClass
                        )}
                      >
                        {outFx.label}
                      </span>
                    </div>
                  </div>
                </div>

                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-navy/45 rtl:rotate-180"
                />

                {/* IN */}
                <div className="flex min-w-0 items-center gap-1.5">
                  <div className="relative shrink-0">
                    <span className="block size-7 overflow-hidden rounded-full border border-pitch-strong/50 bg-white">
                      <PlayerImage
                        code={pair.inPlayer.code}
                        alt={inName}
                        size={110}
                        className="player-avatar-face-zoom size-full object-cover object-top"
                      />
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-0.5 -end-0.5 inline-flex size-3.5 items-center justify-center rounded-full bg-pitch text-navy shadow-xs"
                    >
                      <ArrowUp className="size-2 stroke-3" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-sans text-xs leading-tight font-extrabold text-navy">
                      {inName}
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <span
                        dir="ltr"
                        className="text-[length:var(--text-gw-sub)] leading-none font-bold text-pitch-strong tabular-nums"
                      >
                        {format(dictionary.planner.hud.bankValue, {
                          value: (pair.inCost / 10).toFixed(1),
                        })}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                          inFx.fdrClass
                        )}
                      >
                        {inFx.label}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 2: Clean xP Delta Summary + Compact Undo Button */}
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/65 pt-1.5">
                <div className="flex flex-wrap items-center gap-1.5 font-heading text-[length:var(--text-gw-sub)] leading-tight font-extrabold tabular-nums">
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
                  <span aria-hidden="true" className="text-border">
                    ·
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
                  className="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-border bg-card px-2 text-[length:var(--text-gw-sub)] font-bold text-navy transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger"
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
