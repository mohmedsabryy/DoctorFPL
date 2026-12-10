"use client";

import { useMemo } from "react";
import { ArrowLeftRight, X } from "lucide-react";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { InjuryPlayerItem } from "@/lib/injuries-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { cn } from "@/lib/utils";

/**
 * Instant 0ms In-Page Replacement Finder for injured, doubtful, suspended,
 * or suspension-tightrope players. Strictly filters fit (`status === "a"`)
 * same-position replacements within exact selling price + bank budget.
 */
export function InjuryReplacementDialog({
  open,
  targetPlayer,
  effectiveBudgetTenths,
  referenceSellPriceTenths,
  allPlayers,
  ownedIds,
  locale,
  onClose,
  onOpenDossier,
  onOpenCompare,
}: {
  open: boolean;
  targetPlayer: InjuryPlayerItem | null;
  effectiveBudgetTenths: number;
  referenceSellPriceTenths: number;
  allPlayers: ReadonlyArray<InjuryPlayerItem>;
  ownedIds: ReadonlySet<number>;
  locale: Locale;
  onClose: () => void;
  onOpenDossier: (player: InjuryPlayerItem) => void;
  onOpenCompare: (idA: number, idB: number) => void;
}) {
  const copy = getDictionary(locale).injuries;
  const common = getDictionary(locale).common;

  const candidates = useMemo(() => {
    if (!targetPlayer) return [];
    return allPlayers
      .filter(
        (p) =>
          p.id !== targetPlayer.id &&
          p.positionId === targetPlayer.positionId &&
          !ownedIds.has(p.id) &&
          p.nowCost <= effectiveBudgetTenths &&
          p.status === "a" &&
          p.category === "available" &&
          p.gwXpts > 0.8
      )
      .sort((a, b) => {
        // Slightly prefer non-tightrope replacements when xPts is virtually tied
        const aRiskPenalty = a.riskTier === "one_away" ? 0.25 : 0;
        const bRiskPenalty = b.riskTier === "one_away" ? 0.25 : 0;
        const scoreDiff =
          b.gwXpts - bRiskPenalty - (a.gwXpts - aRiskPenalty);
        if (Math.abs(scoreDiff) >= 0.15) return scoreDiff;
        return a.next3AvgFdr - b.next3AvgFdr;
      })
      .slice(0, 12);
  }, [targetPlayer, allPlayers, ownedIds, effectiveBudgetTenths]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        {/* Broadcast Stadium Header */}
        <div className="bg-pitch-card flex items-start justify-between gap-3 px-4 py-4 text-white sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            {targetPlayer ? (
              <div className="relative size-12 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-navy-deep/70">
                <PlayerImage
                  code={targetPlayer.code}
                  alt={targetPlayer.webName}
                  size={110}
                  className="size-full object-cover object-top"
                />
              </div>
            ) : null}
            <div className="min-w-0">
              <DialogTitle className="truncate font-sans text-base font-extrabold text-white">
                {targetPlayer
                  ? format(copy.replacementTitle, { name: targetPlayer.webName })
                  : ""}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-white/75">
                {targetPlayer
                  ? format(copy.replacementSubtitle, {
                      pos: targetPlayer.positionShort,
                      budget: formatTenthsPrice(effectiveBudgetTenths),
                    })
                  : ""}
              </DialogDescription>
            </div>
          </div>

          <DialogClose asChild>
            <button
              type="button"
              aria-label={common.close}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white transition-colors hover:bg-white/22"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </DialogClose>
        </div>

        {/* Ranked Fit Candidates */}
        <div className="max-h-[65dvh] space-y-2.5 overflow-y-auto bg-canvas p-4">
          {candidates.length === 0 ? (
            <p className="rounded-xl bg-white py-8 text-center text-sm text-muted-foreground">
              {copy.replacementNoMatches}
            </p>
          ) : (
            candidates.map((cand) => {
              const priceDiff = cand.nowCost - referenceSellPriceTenths;
              const diffLabel =
                priceDiff < 0
                  ? format(copy.replacementSave, {
                      amount: formatTenthsPrice(Math.abs(priceDiff)),
                    })
                  : priceDiff > 0
                    ? format(copy.replacementExtra, {
                        amount: formatTenthsPrice(priceDiff),
                      })
                    : copy.replacementSame;

              return (
                <div
                  key={cand.id}
                  className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDossier(cand);
                    }}
                    className="flex min-w-0 cursor-pointer items-center gap-2.5 text-start"
                  >
                    <div className="relative size-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                      <PlayerImage
                        code={cand.code}
                        alt={cand.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          dir="ltr"
                          className="truncate text-sm font-extrabold text-navy"
                        >
                          {cand.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="rounded-md bg-navy px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch tabular-nums"
                        >
                          {format(copy.replacementXptsShort, {
                            pts: cand.gwXpts.toFixed(1),
                          })}
                        </span>
                        {cand.riskTier === "one_away" ? (
                          <span className="inj-pill-one-away rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold">
                            {copy.tightropeOneAwayBadge}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                        <TeamBadge
                          code={cand.teamCode}
                          shortName={cand.teamShort}
                          className="size-3.5"
                        />
                        <span dir="ltr">{cand.teamShort}</span>
                        <span>·</span>
                        <span dir="ltr" className="font-bold text-navy">
                          {formatTenthsPrice(cand.nowCost)}
                        </span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 font-bold",
                            priceDiff <= 0
                              ? "pc-pill-rise"
                              : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {diffLabel}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                    <FixtureStrip
                      fixtures={cand.next3Fixtures}
                      locale={locale}
                      limit={3}
                    />

                    {targetPlayer ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCompare(targetPlayer.id, cand.id);
                        }}
                        aria-label={copy.actionCompare}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-chip-gw font-bold text-navy hover:bg-slate-50"
                      >
                        <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                        <span>{copy.actionCompare}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
