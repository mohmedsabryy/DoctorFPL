"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { FPL_HALF_SEASON_SPLIT_GW } from "@/lib/planner-engine";
import type {
  ExpertRatingInsight,
  PlannerGameweekDto,
  ResolvedPlannerGwState,
} from "@/lib/planner-types";
import { getChipImageSrc, type FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

function chipShortLabel(
  code: FplChipCode,
  shortCopy: ReturnType<typeof getDictionary>["planner"]["chips"]["short"]
): string {
  switch (code) {
    case "wildcard":
      return shortCopy.wildcard;
    case "freehit":
      return shortCopy.freehit;
    case "bboost":
      return shortCopy.bboost;
    case "3xc":
      return shortCopy.tripleCaptain;
  }
}

function formatExpertInsight(
  insight: ExpertRatingInsight,
  insightsCopy: ReturnType<typeof getDictionary>["planner"]["hud"]["expertInsights"]
): { text: string; positive: boolean } {
  switch (insight.kind) {
    case "optimal_ready":
      return { text: insightsCopy.optimalReady, positive: true };
    case "incomplete_squad":
      return {
        text: format(insightsCopy.incompleteSquad, { picked: insight.picked }),
        positive: false,
      };
    case "over_budget":
      return {
        text: format(insightsCopy.overBudget, { deficit: insight.deficit }),
        positive: false,
      };
    case "captain_flagged":
      return { text: insightsCopy.captainFlagged, positive: false };
    case "suboptimal_captain":
      return {
        text: format(insightsCopy.suboptimalCaptain, {
          player: insight.bestPlayer,
          pts: insight.gainPts.toFixed(1),
        }),
        positive: false,
      };
    case "bench_points_left":
      return {
        text: format(insightsCopy.benchPointsLeft, {
          pts: insight.deltaPts.toFixed(1),
        }),
        positive: false,
      };
    case "flagged_starters":
      return {
        text: format(insightsCopy.flaggedStarters, { count: insight.count }),
        positive: false,
      };
    case "defensive_double_tough":
      return {
        text: format(insightsCopy.defensiveDoubleTough, {
          club: insight.clubShort,
        }),
        positive: false,
      };
    case "club_schedule_trap":
      return {
        text: format(insightsCopy.clubScheduleTrap, {
          club: insight.clubShort,
        }),
        positive: false,
      };
    case "thin_bench":
      return { text: insightsCopy.thinBench, positive: false };
    case "idle_bank":
      return {
        text: format(insightsCopy.idleBank, { bank: insight.bank }),
        positive: false,
      };
    case "negative_hit":
      return {
        text: format(insightsCopy.negativeHit, { cost: insight.cost }),
        positive: false,
      };
  }
}

export function PlannerTimelineHud({
  locale,
  baseGw,
  activeGw,
  gameweeks,
  horizonMap,
  gwState,
  hasAnyChanges,
  currentFtOverride,
  currentBankOverride,
  autoFt,
  autoBank,
  onSelectGw,
  onResetAll,
  onApplyBalanceOverride,
}: {
  locale: Locale;
  baseGw: number;
  activeGw: number;
  gameweeks: ReadonlyArray<PlannerGameweekDto>;
  horizonMap: ReadonlyMap<number, ResolvedPlannerGwState>;
  gwState: ResolvedPlannerGwState;
  hasAnyChanges: boolean;
  currentFtOverride: number | null;
  currentBankOverride: number | null;
  autoFt: number;
  autoBank: number;
  onSelectGw: (gw: number) => void;
  onResetAll: () => void;
  onApplyBalanceOverride: (ft: number | null, bankTenths: number | null) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [overrideOpen, setOverrideOpen] = useState(false);
  const [ftDraft, setFtDraft] = useState<number>(currentFtOverride ?? autoFt);
  const [bankDraftStr, setBankDraftStr] = useState<string>(
    ((currentBankOverride ?? autoBank) / 10).toFixed(1)
  );

  const upcomingGws = gameweeks.filter((gw) => gw.id >= baseGw);
  const activeGwMeta =
    gameweeks.find((gw) => gw.id === activeGw) ?? upcomingGws[0] ?? null;

  useEffect(() => {
    const btn = activeBtnRef.current;
    const container = scrollRef.current;
    if (!btn || !container) return;
    btn.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeGw]);

  const handleOpenOverride = (next: boolean) => {
    if (next) {
      setFtDraft(currentFtOverride ?? autoFt);
      setBankDraftStr(((currentBankOverride ?? autoBank) / 10).toFixed(1));
    }
    setOverrideOpen(next);
  };

  const handleSaveOverride = () => {
    const parsedBank = Number(bankDraftStr.trim());
    const bankTenths = Number.isFinite(parsedBank)
      ? Math.max(0, Math.min(1200, Math.round(parsedBank * 10)))
      : autoBank;
    const nextFt = ftDraft === autoFt ? null : ftDraft;
    const nextBank = bankTenths === autoBank ? null : bankTenths;
    onApplyBalanceOverride(nextFt, nextBank);
    setOverrideOpen(false);
  };

  const isOverBudget = gwState.bankTenths < 0;
  const absBankStr = (Math.abs(gwState.bankTenths) / 10).toFixed(1);
  const bankDisplayStr =
    gwState.bankTenths < 0
      ? `-£${absBankStr}m`
      : format(copy.hud.bankValue, { value: absBankStr });

  return (
    <section className="planner-hud-shell overflow-hidden rounded-2xl">
      {/* Row 1: Chronological Multi-GW Pill Timeline + Deadline & Reset Plan Action */}
      <div className="border-b border-border/80 bg-slate-50/80 px-2.5 py-2 sm:px-4">
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <span className="inline-flex shrink-0 items-center rounded-md bg-navy px-2 py-0.5 font-heading text-[length:var(--text-planner-pill-top)] font-extrabold text-pitch">
              {format(copy.timeline.gwFull, { gw: activeGw })}
            </span>
            {activeGwMeta ? (
              <span className="truncate font-medium text-muted-foreground">
                <span className="hidden sm:inline">
                  {format(copy.deadlinePrefix, { time: "" })}
                </span>
                <LocalTime
                  iso={activeGwMeta.deadlineTime}
                  locale={locale}
                  variant="fixtureKickoff"
                  className="text-[length:var(--text-planner-pill-top)] font-bold text-navy sm:text-xs"
                />
              </span>
            ) : null}
          </div>

          {hasAnyChanges ? (
            <button
              type="button"
              onClick={onResetAll}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-lg border border-border bg-card px-2 text-chip-gw font-semibold whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span>{copy.actions.resetPlan}</span>
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={activeGw <= baseGw}
            aria-label={copy.timeline.prevGwAria}
            onClick={() => onSelectGw(Math.max(baseGw, activeGw - 1))}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </button>

          <div
            ref={scrollRef}
            className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {upcomingGws.map((gw) => {
              const state = horizonMap.get(gw.id);
              const isSelected = gw.id === activeGw;
              const chip = state?.activeChip ?? null;
              const hit = state?.hitCost ?? 0;
              const moves = state?.transfersCount ?? 0;
              const ft = state?.freeTransfersAvailable ?? 1;
              const isHalfSplitEnd = gw.id === FPL_HALF_SEASON_SPLIT_GW;
              const isHalfSplitStart = gw.id === FPL_HALF_SEASON_SPLIT_GW + 1;

              const subText =
                hit > 0
                  ? format(copy.timeline.hitBadge, { count: moves, cost: hit })
                  : moves > 0
                    ? moves === 1
                      ? copy.timeline.movesSingle
                      : format(copy.timeline.movesPlural, { count: moves })
                    : ft === 1
                      ? copy.timeline.ftSingle
                      : format(copy.timeline.ftPlural, { count: ft });

              return (
                <div key={gw.id} className="flex shrink-0 items-center gap-1.5">
                  {isHalfSplitStart && gw.id > baseGw ? (
                    <div
                      aria-hidden="true"
                      className="mx-0.5 flex h-8 flex-col items-center justify-center border-s-2 border-dashed border-pitch-strong/45 ps-1"
                    >
                      <span className="whitespace-nowrap text-chip-gw font-extrabold text-pitch-strong">
                        {copy.timeline.half2StartTag}
                      </span>
                    </div>
                  ) : null}

                  <button
                    ref={isSelected ? activeBtnRef : undefined}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectGw(gw.id)}
                    className={cn(
                      "relative flex min-h-11 w-auto min-w-[var(--planner-gw-pill-min-w)] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-3 py-1.5 transition-all focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
                      isSelected
                        ? "fdr-pill-active-pitch border-navy"
                        : "border-border bg-card text-navy hover:border-navy/35 hover:bg-muted/50"
                    )}
                  >
                    <span className="flex items-center gap-1 font-heading text-[length:var(--text-planner-pill-top)] font-extrabold leading-none whitespace-nowrap">
                      <span>{format(copy.timeline.gwShort, { gw: gw.id })}</span>
                      {chip ? (
                        <Image
                          src={getChipImageSrc(chip)}
                          alt=""
                          width={12}
                          height={12}
                          className="size-3 rounded-full object-contain"
                        />
                      ) : null}
                    </span>

                    <span
                      className={cn(
                        "whitespace-nowrap text-[length:var(--text-planner-pill-sub)] font-bold leading-none tabular-nums",
                        hit > 0
                          ? isSelected
                            ? "text-gold"
                            : "text-danger"
                          : moves > 0
                            ? isSelected
                              ? "text-pitch"
                              : "text-pitch-strong"
                            : isSelected
                              ? "text-white/80"
                              : "text-muted-foreground"
                      )}
                    >
                      {subText}
                    </span>

                    {isHalfSplitEnd ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "hidden rounded-xs px-1 text-chip-gw font-bold leading-tight sm:inline-block",
                          isSelected
                            ? "bg-gold/25 text-gold"
                            : "bg-gold-soft text-gold-strong"
                        )}
                      >
                        {copy.timeline.half1EndTag}
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={activeGw >= 38}
            aria-label={copy.timeline.nextGwAria}
            onClick={() => onSelectGw(Math.min(38, activeGw + 1))}
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </button>
        </div>
      </div>

      {/* Row 2: Compact Single-Row 5-Column Scoreboard (`1x5` on Mobile & Desktop) */}
      <dl className="grid grid-cols-5 gap-px bg-border">
        {/* Metric 1: Free Transfers + 1-Click Balance Override */}
        <div className="flex min-w-0 flex-col justify-between bg-card px-1 py-2 sm:px-3 sm:py-2.5">
          <div className="flex min-w-0 items-center justify-between gap-0.5">
            <dt className="truncate text-[length:var(--text-planner-hud-label)] font-bold text-muted-foreground sm:text-xs">
              <span className="sm:hidden">{copy.hud.freeTransfersMobile}</span>
              <span className="hidden sm:inline">{copy.hud.freeTransfers}</span>
            </dt>

            <PopoverPrimitive.Root
              open={overrideOpen}
              onOpenChange={handleOpenOverride}
            >
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  title={copy.hud.overrideTrigger}
                  aria-label={copy.hud.overrideTrigger}
                  className={cn(
                    "inline-flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-md border text-xs transition-colors hover:bg-muted sm:size-5",
                    currentFtOverride !== null || currentBankOverride !== null
                      ? "border-pitch-strong/40 bg-pitch-soft text-pitch-strong"
                      : "border-border text-muted-foreground"
                  )}
                >
                  <SlidersHorizontal aria-hidden="true" className="size-2.5" />
                </button>
              </PopoverPrimitive.Trigger>

              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  dir={dirFor(locale)}
                  sideOffset={8}
                  collisionPadding={12}
                  className="z-50 w-72 rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-xl outline-none"
                >
                  <p className="font-sans text-sm font-extrabold text-navy">
                    {format(copy.hud.overrideTitle, { gw: baseGw })}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {copy.hud.overrideHint}
                  </p>

                  <div className="mt-3">
                    <span className="block text-xs font-bold text-navy">
                      {copy.hud.overrideFtLabel}
                    </span>
                    <div className="mt-1.5 grid grid-cols-5 gap-1">
                      {[1, 2, 3, 4, 5].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setFtDraft(val)}
                          className={cn(
                            "h-9 cursor-pointer rounded-lg border font-heading text-sm font-extrabold tabular-nums transition-colors",
                            ftDraft === val
                              ? "border-navy bg-navy text-pitch"
                              : "border-border bg-card text-navy hover:bg-muted"
                          )}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3">
                    <label
                      htmlFor="planner-bank-override"
                      className="block text-xs font-bold text-navy"
                    >
                      {copy.hud.overrideBankLabel}
                    </label>
                    <Input
                      id="planner-bank-override"
                      dir="ltr"
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={bankDraftStr}
                      onChange={(e) => setBankDraftStr(e.target.value)}
                      className="mt-1 h-9 text-start tabular-nums"
                    />
                  </div>

                  <div className="mt-3.5 flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onApplyBalanceOverride(null, null);
                        setOverrideOpen(false);
                      }}
                    >
                      {copy.hud.overrideReset}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSaveOverride}
                    >
                      {copy.hud.overrideApply}
                    </Button>
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
          </div>

          <dd className="mt-0.5 font-heading text-[length:var(--text-planner-hud-val-mobile)] font-extrabold leading-tight text-navy tabular-nums sm:text-xl">
            {format(copy.hud.ftValue, { count: gwState.freeTransfersAvailable })}
          </dd>
          <span className="hidden text-chip-gw font-semibold text-muted-foreground tabular-nums sm:block">
            {format(copy.hud.ftNextSub, { next: gwState.freeTransfersNextGw })}
          </span>
        </div>

        {/* Metric 2: Transfers & Hits */}
        <div className="flex min-w-0 flex-col justify-between bg-card px-1 py-2 sm:px-3 sm:py-2.5">
          <dt className="truncate text-[length:var(--text-planner-hud-label)] font-bold text-muted-foreground sm:text-xs">
            {copy.hud.transfersHits}
          </dt>
          <dd
            className={cn(
              "mt-0.5 font-heading text-[length:var(--text-planner-hud-val-mobile)] font-extrabold leading-tight tabular-nums sm:text-xl",
              gwState.hitCost > 0
                ? "text-danger"
                : gwState.activeChip === "wildcard" ||
                    gwState.activeChip === "freehit"
                  ? "text-pitch-strong"
                  : "text-navy"
            )}
          >
            {gwState.activeChip === "wildcard" ||
            gwState.activeChip === "freehit"
              ? format(copy.hud.transfersChipFree, {
                  count: gwState.transfersCount,
                  chip: chipShortLabel(gwState.activeChip, copy.chips.short),
                })
              : gwState.hitCost > 0
                ? format(copy.hud.transfersHitValue, {
                    count: gwState.transfersCount,
                    cost: gwState.hitCost,
                  })
                : format(copy.hud.transfersFreeValue, {
                    count: gwState.transfersCount,
                  })}
          </dd>
          <span className="hidden text-chip-gw font-semibold text-muted-foreground tabular-nums sm:block">
            {gwState.transfersCount === 1
              ? copy.timeline.movesSingle
              : format(copy.timeline.movesPlural, {
                  count: gwState.transfersCount,
                })}
          </span>
        </div>

        {/* Metric 3: DoctorFPL Expert Rating (Between Hit & Bank) + 5-Pillar Breakdown Popover */}
        <PopoverPrimitive.Root>
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              title={copy.hud.expertPopoverAria}
              aria-label={copy.hud.expertPopoverAria}
              className="group flex min-w-0 cursor-pointer flex-col justify-between bg-card px-1 py-2 text-start transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/60 focus-visible:outline-none sm:px-3 sm:py-2.5"
            >
              <dt className="flex w-full min-w-0 items-center justify-between gap-0.5 text-[length:var(--text-planner-hud-label)] font-bold text-muted-foreground sm:text-xs">
                <span className="truncate">
                  <span className="sm:hidden">{copy.hud.expertRatingShort}</span>
                  <span className="hidden sm:inline">{copy.hud.expertRating}</span>
                </span>
                <Info
                  aria-hidden="true"
                  className="size-3 shrink-0 text-muted-foreground/75 transition-colors group-hover:text-navy"
                />
              </dt>

              <dd
                key={`${activeGw}-${gwState.expertRating}`}
                dir="ltr"
                className={cn(
                  "animate-score-pop mt-0.5 truncate text-start font-heading text-[length:var(--text-planner-hud-val-mobile)] font-extrabold leading-tight tabular-nums sm:text-xl",
                  gwState.expertRating >= 85
                    ? "text-pitch-strong"
                    : gwState.expertRating >= 70
                      ? "text-navy"
                      : gwState.expertRating > 0
                        ? "text-gold-strong"
                        : "text-muted-foreground"
                )}
              >
                {format(copy.hud.expertRatingValue, {
                  score: gwState.expertRating.toFixed(1),
                })}
              </dd>

              <span className="hidden truncate text-chip-gw font-semibold text-muted-foreground sm:block">
                {gwState.expertRating >= 85
                  ? copy.hud.expertTierElite
                  : gwState.expertRating >= 70
                    ? copy.hud.expertTierStrong
                    : copy.hud.expertTierNeedsWork}
              </span>
            </button>
          </PopoverPrimitive.Trigger>

          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              dir={dirFor(locale)}
              sideOffset={8}
              collisionPadding={12}
              className="z-50 w-80 max-w-[calc(100vw-var(--dialog-inset))] rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-xl outline-none"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Sparkles
                      aria-hidden="true"
                      className="size-4 shrink-0 text-pitch-strong"
                    />
                    <p className="truncate font-sans text-sm font-extrabold text-navy">
                      {copy.hud.expertModalTitle}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {format(copy.hud.expertModalSubtitle, { gw: activeGw })}
                  </p>
                </div>

                <span
                  dir="ltr"
                  className={cn(
                    "shrink-0 rounded-xl px-2.5 py-1 font-heading text-base font-extrabold tabular-nums",
                    gwState.expertRating >= 85
                      ? "bg-pitch-soft text-pitch-strong"
                      : gwState.expertRating >= 70
                        ? "bg-slate-100 text-navy"
                        : "bg-gold-soft text-gold-strong"
                  )}
                >
                  {format(copy.hud.expertRatingValue, {
                    score: gwState.expertRating.toFixed(1),
                  })}
                </span>
              </div>

              <div className="mt-3.5 space-y-2.5">
                {(
                  [
                    {
                      label: copy.hud.expertPillarLineup,
                      val: gwState.expertBreakdown.lineupScore,
                    },
                    {
                      label: copy.hud.expertPillarCaptain,
                      val: gwState.expertBreakdown.captaincyScore,
                    },
                    {
                      label: copy.hud.expertPillarHorizon,
                      val: gwState.expertBreakdown.fixtureHorizonScore,
                    },
                    {
                      label: copy.hud.expertPillarBench,
                      val: gwState.expertBreakdown.availabilityBenchScore,
                    },
                    {
                      label: copy.hud.expertPillarEfficiency,
                      val: gwState.expertBreakdown.efficiencyScore,
                    },
                  ] as const
                ).map((pillar) => (
                  <div key={pillar.label} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-navy">
                        {pillar.label}
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 font-heading font-extrabold text-navy tabular-nums"
                      >
                        {pillar.val}%
                      </span>
                    </div>
                    <div className="expert-pillar-track">
                      <div
                        style={{ width: `${pillar.val}%` }}
                        className={cn(
                          "h-full rounded-full transition-all",
                          pillar.val >= 85
                            ? "bg-pitch-strong"
                            : pillar.val >= 70
                              ? "bg-action"
                              : "bg-gold"
                        )}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {gwState.expertBreakdown.insights.length > 0 ? (
                <div className="mt-3.5 border-t border-border pt-3">
                  <span className="block text-chip-gw font-extrabold uppercase text-muted-foreground">
                    {copy.hud.expertInsightsHeading}
                  </span>
                  <ul className="mt-1.5 space-y-1.5">
                    {gwState.expertBreakdown.insights.map((ins, idx) => {
                      const formatted = formatExpertInsight(
                        ins,
                        copy.hud.expertInsights
                      );
                      return (
                        <li
                          key={idx}
                          className={cn(
                            "flex items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold leading-snug",
                            formatted.positive
                              ? "bg-pitch-soft/80 text-pitch-strong"
                              : "bg-slate-100 text-navy"
                          )}
                        >
                          <CheckCircle2
                            aria-hidden="true"
                            className={cn(
                              "mt-0.5 size-3.5 shrink-0",
                              formatted.positive
                                ? "text-pitch-strong"
                                : "text-action"
                            )}
                          />
                          <span>{formatted.text}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>

        {/* Metric 4: Bank & Selling Value */}
        <div className="flex min-w-0 flex-col justify-between bg-card px-1 py-2 sm:px-3 sm:py-2.5">
          <dt className="truncate text-[length:var(--text-planner-hud-label)] font-bold text-muted-foreground sm:text-xs">
            {copy.hud.bank}
          </dt>
          <dd
            dir="ltr"
            className={cn(
              "mt-0.5 truncate text-start font-heading text-[length:var(--text-planner-hud-val-mobile)] font-extrabold leading-tight tabular-nums sm:text-xl",
              isOverBudget ? "text-danger" : "text-pitch-strong"
            )}
          >
            {bankDisplayStr}
          </dd>
          <span
            className={cn(
              "hidden truncate text-chip-gw font-semibold tabular-nums sm:block",
              isOverBudget ? "font-bold text-danger" : "text-muted-foreground"
            )}
          >
            {isOverBudget
              ? format(copy.hud.overBudgetSub, { value: absBankStr })
              : format(copy.hud.squadValueSub, {
                  value: (gwState.squadSellingValueTenths / 10).toFixed(1),
                })}
          </span>
        </div>

        {/* Metric 5: Projected GW xPts */}
        <div className="flex min-w-0 flex-col justify-between bg-card px-1 py-2 sm:px-3 sm:py-2.5">
          <dt className="truncate text-[length:var(--text-planner-hud-label)] font-bold text-muted-foreground sm:text-xs">
            <span className="sm:hidden">
              {format(copy.hud.projectedXptsMobile, { gw: activeGw })}
            </span>
            <span className="hidden sm:inline">
              {format(copy.hud.projectedXpts, { gw: activeGw })}
            </span>
          </dt>
          <dd
            key={`${activeGw}-${gwState.netGwXpts}`}
            dir="ltr"
            className="animate-score-pop mt-0.5 text-start font-heading text-[length:var(--text-planner-hud-val-mobile)] font-extrabold leading-tight text-navy tabular-nums sm:text-xl"
          >
            {gwState.netGwXpts.toFixed(1)}
          </dd>
          <span className="hidden truncate text-chip-gw font-semibold text-muted-foreground tabular-nums sm:block">
            {gwState.hitCost > 0
              ? format(copy.hud.netXptsSub, { cost: gwState.hitCost })
              : format(copy.hud.benchXptsSub, {
                  pts: gwState.benchXpts.toFixed(1),
                })}
          </span>
        </div>
      </dl>
    </section>
  );
}
