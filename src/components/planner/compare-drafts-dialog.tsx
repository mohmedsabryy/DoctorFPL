"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, CopyPlus, GitCompareArrows, Trophy } from "lucide-react";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  FPL_FINAL_GW,
  simulatePlannerHorizon,
} from "@/lib/planner-engine";
import type {
  PlannerDataset,
  SavedPlannerDraftDto,
} from "@/lib/planner-types";
import { cn } from "@/lib/utils";

type PlanSummaryMetrics = {
  fiveGwNetXpts: number;
  totalHits: number;
  endGw: number;
  endBankTenths: number;
  baseSquadIds: Set<number>;
};

function summarizeDraft5Gw(
  draft: SavedPlannerDraftDto,
  dataset: PlannerDataset,
  fromGw: number
): PlanSummaryMetrics {
  const sim = simulatePlannerHorizon(draft.payload, dataset);
  const endGw = Math.min(FPL_FINAL_GW, fromGw + 4);
  let fiveGwNetXpts = 0;
  let totalHits = 0;

  for (let g = fromGw; g <= endGw; g += 1) {
    const state = sim.get(g);
    if (!state) continue;
    fiveGwNetXpts += state.netGwXpts;
    totalHits += state.hitCost;
  }

  const startState = sim.get(fromGw);
  const endState = sim.get(endGw);

  return {
    fiveGwNetXpts: Math.round(fiveGwNetXpts * 10) / 10,
    totalHits,
    endGw,
    endBankTenths: endState?.bankTenths ?? 0,
    baseSquadIds: new Set((startState?.squad ?? []).map((s) => s.player.id)),
  };
}

export function CompareDraftsDialog({
  open,
  onOpenChange,
  drafts,
  activeDraftId,
  activeGw,
  dataset,
  locale,
  onSwitchDraft,
  onDuplicateCurrentDraft,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  drafts: ReadonlyArray<SavedPlannerDraftDto>;
  activeDraftId: string | null;
  activeGw: number;
  dataset: PlannerDataset;
  locale: Locale;
  onSwitchDraft: (draftId: string) => void;
  onDuplicateCurrentDraft?: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.drafts;

  const [planAId, setPlanAId] = useState<string>(
    activeDraftId ?? drafts[0]?.id ?? ""
  );
  const [planBId, setPlanBId] = useState<string>(
    drafts.find((d) => d.id !== (activeDraftId ?? drafts[0]?.id))?.id ??
      drafts[1]?.id ??
      drafts[0]?.id ??
      ""
  );

  useEffect(() => {
    if (!open || drafts.length < 2) return;
    const defaultA = activeDraftId ?? drafts[0]!.id;
    const hasA = drafts.some((d) => d.id === planAId);
    const resolvedA = hasA ? planAId : defaultA;
    if (!hasA) setPlanAId(resolvedA);

    const hasDistinctB =
      planBId !== resolvedA && drafts.some((d) => d.id === planBId);
    if (!hasDistinctB) {
      const alt = drafts.find((d) => d.id !== resolvedA) ?? drafts[1]!;
      setPlanBId(alt.id);
    }
  }, [open, drafts, activeDraftId, planAId, planBId]);

  const playerMap = useMemo(
    () => new Map(dataset.players.map((p) => [p.id, p])),
    [dataset.players]
  );

  const planA = drafts.find((d) => d.id === planAId) ?? drafts[0] ?? null;
  const planB =
    drafts.find((d) => d.id === planBId) ?? drafts[1] ?? drafts[0] ?? null;

  const summaryA = useMemo(
    () => (planA ? summarizeDraft5Gw(planA, dataset, activeGw) : null),
    [planA, dataset, activeGw]
  );
  const summaryB = useMemo(
    () => (planB ? summarizeDraft5Gw(planB, dataset, activeGw) : null),
    [planB, dataset, activeGw]
  );

  const uniqueInA = useMemo(() => {
    if (!summaryA || !summaryB) return [];
    return Array.from(summaryA.baseSquadIds)
      .filter((id) => !summaryB.baseSquadIds.has(id))
      .map((id) => playerMap.get(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined);
  }, [summaryA, summaryB, playerMap]);

  const uniqueInB = useMemo(() => {
    if (!summaryA || !summaryB) return [];
    return Array.from(summaryB.baseSquadIds)
      .filter((id) => !summaryA.baseSquadIds.has(id))
      .map((id) => playerMap.get(id))
      .filter((p): p is NonNullable<typeof p> => p !== undefined);
  }, [summaryA, summaryB, playerMap]);

  const diff =
    summaryA && summaryB
      ? Math.round((summaryA.fiveGwNetXpts - summaryB.fiveGwNetXpts) * 10) / 10
      : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 overflow-x-hidden rounded-3xl sm:max-w-[var(--planner-compare-w)]">
        <DialogHeader>
          <DialogTitle className="font-sans text-base font-extrabold text-navy sm:text-lg">
            {copy.compareTitle}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            {copy.compareSubtitle}
          </DialogDescription>
        </DialogHeader>

        {drafts.length < 2 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-slate-50 p-6 text-center">
            <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-navy text-pitch">
              <GitCompareArrows aria-hidden="true" className="size-5" />
            </span>
            <p className="max-w-md text-xs leading-relaxed font-medium text-muted-foreground sm:text-sm">
              {copy.compareSinglePlanBody}
            </p>
            {onDuplicateCurrentDraft ? (
              <Button
                type="button"
                variant="pitch"
                onClick={onDuplicateCurrentDraft}
              >
                <CopyPlus aria-hidden="true" className="size-4" />
                <span>{copy.compareCreateSecond}</span>
              </Button>
            ) : null}
          </div>
        ) : planA && planB && summaryA && summaryB ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(
              [
                {
                  slotLabel: copy.planALabel,
                  selectedId: planA.id,
                  setSelectedId: setPlanAId,
                  draft: planA,
                  metrics: summaryA,
                  uniques: uniqueInA,
                  isWinner: diff > 0,
                  edgeVal: Math.abs(diff),
                },
                {
                  slotLabel: copy.planBLabel,
                  selectedId: planB.id,
                  setSelectedId: setPlanBId,
                  draft: planB,
                  metrics: summaryB,
                  uniques: uniqueInB,
                  isWinner: diff < 0,
                  edgeVal: Math.abs(diff),
                },
              ] as const
            ).map((col) => (
              <div
                key={col.slotLabel}
                className={cn(
                  "flex flex-col justify-between rounded-2xl border p-4",
                  col.isWinner
                    ? "border-pitch-strong bg-pitch-soft/35"
                    : "border-border bg-slate-50/70"
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-xs font-extrabold text-muted-foreground uppercase">
                      {col.slotLabel}
                    </span>
                    {col.isWinner ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pitch px-2.5 py-0.5 text-chip-gw font-extrabold text-navy-deep">
                        <Trophy aria-hidden="true" className="size-3" />
                        {format(copy.winnerEdge, {
                          diff: col.edgeVal.toFixed(1),
                        })}
                      </span>
                    ) : diff === 0 ? (
                      <span className="text-chip-gw font-bold text-muted-foreground">
                        {copy.equalPlans}
                      </span>
                    ) : null}
                  </div>

                  <select
                    aria-label={col.slotLabel}
                    value={col.selectedId}
                    onChange={(e) => col.setSelectedId(e.target.value)}
                    className="mt-2 h-10 w-full cursor-pointer rounded-xl border border-border bg-card px-3 font-sans text-sm font-extrabold text-navy"
                  >
                    {drafts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>

                  <dl className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-border bg-card p-2.5 text-center">
                      <dt className="text-chip-gw font-semibold text-muted-foreground">
                        {copy.fiveGwNetXpts}
                      </dt>
                      <dd
                        dir="ltr"
                        className="mt-0.5 font-heading text-lg font-extrabold text-pitch-strong tabular-nums"
                      >
                        {col.metrics.fiveGwNetXpts.toFixed(1)}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-border bg-card p-2.5 text-center">
                      <dt className="text-chip-gw font-semibold text-muted-foreground">
                        {copy.totalHits5Gw}
                      </dt>
                      <dd
                        dir="ltr"
                        className={cn(
                          "mt-0.5 font-heading text-lg font-extrabold tabular-nums",
                          col.metrics.totalHits > 0
                            ? "text-danger"
                            : "text-navy"
                        )}
                      >
                        {col.metrics.totalHits > 0
                          ? `-${col.metrics.totalHits}`
                          : "0"}
                      </dd>
                    </div>

                    <div className="rounded-xl border border-border bg-card p-2.5 text-center">
                      <dt className="text-chip-gw font-semibold text-muted-foreground">
                        {format(copy.endingBank, { gw: col.metrics.endGw })}
                      </dt>
                      <dd
                        dir="ltr"
                        className="mt-0.5 font-heading text-lg font-extrabold text-navy tabular-nums"
                      >
                        {format(dictionary.planner.hud.bankValue, {
                          value: (col.metrics.endBankTenths / 10).toFixed(1),
                        })}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3">
                    <span className="block text-xs font-extrabold text-navy">
                      {copy.uniquePlayers} ({col.uniques.length})
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {col.uniques.map((p) => (
                        <span
                          key={p.id}
                          dir="ltr"
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-xs font-bold text-navy"
                        >
                          <TeamBadge
                            code={p.team.code}
                            shortName={p.team.shortName}
                            className="size-3.5 shrink-0"
                          />
                          {p.webName}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-2">
                  <Button
                    type="button"
                    variant={
                      col.draft.id === activeDraftId ? "outline" : "default"
                    }
                    className="w-full"
                    onClick={() => {
                      onSwitchDraft(col.draft.id);
                      onOpenChange(false);
                    }}
                  >
                    {col.draft.id === activeDraftId ? (
                      <Check aria-hidden="true" className="size-4" />
                    ) : null}
                    <span>{copy.loadThisPlan}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
