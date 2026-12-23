"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Crown,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";
import { AskMarkdown } from "@/components/ask/ask-markdown";
import { ExclusiveStarAvatar } from "@/components/exclusive/exclusive-avatar";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AskCaptaincyGridBlock,
  AskChipStrategyBlock,
  AskDoctorIntelBlock,
  AskDreamTeamBlock,
  AskExclusiveSnapshotBlock,
  AskFdrSwingRow,
  AskFixturesSummaryBlock,
  AskIllegalMoveReason,
  AskLeagueIntelBlock,
  AskLineupAuditBlock,
  AskLinkFplPromptBlock,
  AskLiveImpactBlock,
  AskPlayerCompareBlock,
  AskPositionId,
  AskPriceMoverItem,
  AskPriceOutlookBlock,
  AskScoutListBlock,
  AskScoutPlayerItem,
  AskSiteGuideBlock,
  AskSpecialGwsBlock,
  AskTransferPlanBlock,
  AskUiBlock,
} from "@/lib/ask-types";
import { formatExclusiveCompactRank } from "@/lib/exclusive-teams-types";
import { parseFplManagerInput } from "@/lib/profile";
import { cn } from "@/lib/utils";

const numFmt = new Intl.NumberFormat("en-US");

function formatPrice(tenths: number): string {
  return `${tenths < 0 ? "-" : ""}£${(Math.abs(tenths) / 10).toFixed(1)}m`;
}

function formatSigned(val: number): string {
  const fixed = Math.abs(val).toFixed(1);
  if (val > 0) return `+${fixed}`;
  if (val < 0) return `-${fixed}`;
  return "0.0";
}

function formatRankCompact(delta: number): string {
  const abs = Math.abs(delta);
  const sign = delta >= 0 ? "▲ +" : "▼ -";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `${sign}${abs}`;
}

function positionLabel(
  posId: AskPositionId,
  cards: ReturnType<typeof getDictionary>["ask"]["cards"]
): string {
  if (posId === 1) return cards.posGkp;
  if (posId === 2) return cards.posDef;
  if (posId === 3) return cards.posMid;
  return cards.posFwd;
}

function tacticalTagLabel(
  tag: string,
  cards: ReturnType<typeof getDictionary>["ask"]["cards"]
): string | null {
  switch (tag) {
    case "oop":
      return cards.tagOop;
    case "defcon":
      return cards.tagDefcon;
    case "talisman":
      return cards.tagTalisman;
    case "due_haul":
      return cards.tagDueHaul;
    case "rising":
      return cards.tagRising;
    case "returning":
      return cards.tagReturning;
    case "dropped_risk":
      return cards.tagDroppedRisk;
    case "tightrope":
      return cards.tagTightrope;
    case "price_rise":
      return cards.tagPriceRise;
    case "price_drop":
      return cards.tagPriceDrop;
    default:
      return null;
  }
}

function PlayerPortraitCircle({
  code,
  size = "md",
}: {
  code: number;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-full border border-border/80",
        size === "sm" ? "ask-portrait-well-sm" : "ask-portrait-well"
      )}
    >
      <PlayerImage
        code={code}
        alt=""
        size={110}
        className="ask-portrait-img"
      />
    </div>
  );
}

// ── 1. Captaincy Grid Card ──────────────────────────────────────────────────

function CaptaincyGridCard({
  block,
  locale,
}: {
  block: AskCaptaincyGridBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;
  const candidateCount = block.candidates.length;
  const gridColsClass =
    candidateCount >= 4
      ? "grid-cols-2 md:grid-cols-4"
      : candidateCount === 3
        ? "grid-cols-2 md:grid-cols-3"
        : "grid-cols-2";

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {format(c.captaincyTitle, { gw: block.gwId })}
          </h3>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-navy/8 px-2.5 py-0.5 text-micro font-bold text-navy">
          {block.scopedToSquad ? c.captaincySquadBadge : c.captaincyLeagueBadge}
        </span>
      </header>

      <div
        className={cn(
          "grid gap-2.5 p-3 sm:gap-3 sm:p-3.5",
          gridColsClass
        )}
      >
        {block.candidates.map((cand, idx) => {
          const isTop = idx === 0;
          const roleLabel =
            cand.roleTag === "safe"
              ? c.roleSafe
              : cand.roleTag === "differential"
                ? c.roleDifferential
                : cand.roleTag === "vice"
                  ? c.roleVice
                  : null;
          // i18n-exempt: official FPL venue code H/A
          const venueSuffix = cand.isHome ? "H" : "A";
          const fdrLabel = `${cand.opponentShort} (${venueSuffix})`;

          return (
            <Link
              key={cand.playerId}
              href={`${localePath(locale, "/players")}?player=${cand.playerId}`}
              className={cn(
                "group flex min-w-0 flex-col justify-between rounded-xl border p-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm",
                isTop
                  ? "border-pitch-strong/45 bg-pitch-soft/30"
                  : "border-border/80 bg-white hover:border-navy/30"
              )}
            >
              <div>
                <div className="flex min-h-5 items-center justify-between gap-1">
                  {roleLabel ? (
                    <span
                      className={cn(
                        "whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-extrabold leading-tight",
                        cand.roleTag === "safe"
                          ? "bg-pitch-strong text-white"
                          : cand.roleTag === "differential"
                            ? "bg-navy text-pitch"
                            : "bg-navy/10 text-navy"
                      )}
                    >
                      {roleLabel}
                    </span>
                  ) : (
                    <span />
                  )}
                  {cand.isDoubleGw ? (
                    <span className="whitespace-nowrap rounded-md bg-gold/25 px-1.5 py-0.5 text-micro font-extrabold leading-tight text-navy">
                      {c.doubleGwTag}
                    </span>
                  ) : cand.isCurrentCaptain ? (
                    <span className="whitespace-nowrap rounded-md bg-navy/10 px-1.5 py-0.5 text-micro font-bold leading-tight text-navy">
                      {c.currentCapBadge}
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 flex flex-col items-center text-center">
                  <PlayerPortraitCircle code={cand.code} size="sm" />
                  <p
                    dir="ltr"
                    className="mt-1.5 max-w-full truncate text-sm font-extrabold text-navy"
                  >
                    {cand.webName}
                  </p>
                  <p className="mt-0.5 whitespace-nowrap text-micro font-semibold text-muted-foreground">
                    <bdi dir="ltr">{cand.teamShort}</bdi> ·{" "}
                    {positionLabel(cand.positionId, c)}
                  </p>

                  <div className="mt-2 w-full rounded-lg bg-canvas/85 px-2 py-1.5">
                    <p
                      dir="ltr"
                      className={cn(
                        "font-heading text-xl font-black leading-none tabular-nums",
                        isTop ? "text-pitch-strong" : "text-navy"
                      )}
                    >
                      {cand.gwXpts.toFixed(1)}
                    </p>
                    <p className="mt-0.5 whitespace-nowrap text-micro font-semibold text-muted-foreground">
                      {c.predictedPts}
                    </p>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
                    {cand.fixtures && cand.fixtures.length > 1 ? (
                      cand.fixtures.slice(0, 2).map((fx, fIdx) => {
                        // i18n-exempt: official FPL venue code H/A
                        const suf = fx.isBlank ? "-" : fx.isHome ? "H" : "A";
                        return (
                          <FdrChip
                            key={`${cand.playerId}-capfx-${fIdx}`}
                            opponent={fx.opponentShort}
                            suffix={suf}
                            difficulty={fx.isBlank ? null : fx.fdr}
                            label={`${fx.opponentShort} (${suf})`}
                          />
                        );
                      })
                    ) : (
                      <FdrChip
                        opponent={cand.opponentShort}
                        suffix={venueSuffix}
                        difficulty={cand.fdr}
                        label={fdrLabel}
                      />
                    )}
                  </div>
                </div>
              </div>

              <dl className="mt-2 space-y-1 border-t border-border/70 pt-2 text-micro sm:text-xs">
                <div className="flex items-center justify-between gap-1.5">
                  <dt className="whitespace-nowrap text-muted-foreground">
                    {c.haulOdds}
                  </dt>
                  <dd
                    dir="ltr"
                    className="whitespace-nowrap font-bold text-navy tabular-nums"
                  >
                    {Math.round(cand.haulProb * 100)}%
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <dt className="whitespace-nowrap text-muted-foreground">
                    {c.price}
                  </dt>
                  <dd
                    dir="ltr"
                    className="whitespace-nowrap font-bold text-navy tabular-nums"
                  >
                    {formatPrice(cand.priceTenths)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <dt className="whitespace-nowrap text-muted-foreground">
                    {c.owned}
                  </dt>
                  <dd
                    dir="ltr"
                    className="whitespace-nowrap font-bold text-navy tabular-nums"
                  >
                    {cand.ownershipPct.toFixed(1)}%
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <dt className="whitespace-nowrap text-muted-foreground">
                    {c.points}
                  </dt>
                  <dd
                    dir="ltr"
                    className="whitespace-nowrap font-bold text-navy tabular-nums"
                  >
                    {cand.seasonPoints}
                  </dd>
                </div>
                {cand.allTimeCapPct !== null ? (
                  <div className="pt-1 text-center">
                    <span className="inline-block whitespace-nowrap rounded-full bg-navy/8 px-2 py-0.5 text-micro font-bold text-navy tabular-nums">
                      {format(c.allTimeCap, {
                        pct: cand.allTimeCapPct.toFixed(0),
                      })}
                    </span>
                  </div>
                ) : null}
              </dl>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// ── 2. Transfer Plan Card (+ Action Bridge to `/planner`) ───────────────────

function TransferPlanCard({
  block,
  locale,
}: {
  block: AskTransferPlanBlock;
  locale: Locale;
}) {
  const askCopy = getDictionary(locale).ask;
  const c = askCopy.cards;
  const isEvalMode = block.mode === "evaluate";
  const illegalReasons = block.illegalReasons ?? [];
  const isIllegalMove = illegalReasons.length > 0;

  const illegalReasonLabel = (reason: AskIllegalMoveReason): string => {
    switch (reason) {
      case "club_cap_exceeded":
        return c.transferIllegalClubCap;
      case "unaffordable":
        return c.transferIllegalBudget;
      case "wrong_position":
        return c.transferIllegalPos;
      case "already_owned":
        return c.transferIllegalOwned;
      case "not_owned":
        return c.transferIllegalNotOwned;
      case "player_unavailable":
        return c.transferIllegalUnavailable;
    }
  };

  const renderAvailabilityBadge = (
    status: string,
    chanceOfPlaying: number | null
  ) => {
    const isOut =
      status === "i" ||
      status === "s" ||
      status === "u" ||
      chanceOfPlaying === 0;
    if (isOut) {
      return (
        <span className="inline-block whitespace-nowrap rounded-full bg-destructive/12 px-1.5 py-0.5 text-micro font-bold leading-none text-destructive">
          {c.transferUnavailableFlag}
        </span>
      );
    }
    if (status === "d" || (chanceOfPlaying !== null && chanceOfPlaying < 100)) {
      return (
        <span className="inline-block whitespace-nowrap rounded-full bg-gold/25 px-1.5 py-0.5 text-micro font-bold leading-none text-navy">
          {format(c.transferInjuredFlag, { chance: chanceOfPlaying ?? 75 })}
        </span>
      );
    }
    return null;
  };

  const verdictLabel = isIllegalMove
    ? c.verdictBlocked
    : block.verdict === "crisis_chip"
      ? c.verdictCrisisChip
      : block.verdict === "balance_budget"
        ? c.verdictBalanceBudget
        : block.verdict === "keep_squad"
          ? c.verdictKeepSquad
          : block.verdict === "roll"
            ? c.verdictRoll
            : block.verdict === "hit_worth_it"
              ? c.verdictHitWorthIt
              : block.verdict === "target_route"
                ? c.verdictTargetRoute
                : c.verdictMakeMove;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {format(c.transferTitle, { gw: block.gwId })}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-micro font-bold text-slate-700 ring-1 ring-border/80 tabular-nums">
            <span>
              {block.freeTransfers === 1
                ? askCopy.teamBarFtSingle
                : format(askCopy.teamBarFtPlural, {
                    ft: block.freeTransfers,
                  })}
            </span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <bdi dir="ltr">{formatPrice(block.bankTenths)}</bdi>
          </span>
          <span
            className={cn(
              "whitespace-nowrap rounded-full px-2.5 py-0.5 text-micro font-extrabold",
              isIllegalMove
                ? "bg-destructive/12 text-destructive"
                : block.verdict === "crisis_chip" ||
                    block.verdict === "balance_budget"
                  ? "bg-gold text-navy-deep"
                  : block.verdict === "roll" || block.verdict === "keep_squad"
                    ? "bg-navy/10 text-navy"
                    : "bg-pitch-strong text-white"
            )}
          >
            {verdictLabel}
          </span>
        </div>
      </header>

      <div className="space-y-3 p-3 sm:p-3.5">
        {block.verdict === "crisis_chip" && block.recommendedChipCode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold/45 bg-gold/12 px-3 py-2">
            <div className="min-w-0">
              <span className="block text-xs font-extrabold text-navy">
                {block.recommendedChipCode === "freehit"
                  ? c.transferChipFreeHit
                  : c.transferChipWildcard}
              </span>
              {block.recommendedChipReason ? (
                <span className="mt-0.5 block text-micro font-semibold text-navy/80">
                  {block.recommendedChipReason === "squad_collision"
                    ? c.transferCrisisReasonCollision
                    : block.recommendedChipReason === "gw_bottleneck"
                      ? c.transferCrisisReasonBottleneck
                      : block.recommendedChipReason === "horizon_decay"
                        ? c.transferCrisisReasonDecay
                        : block.recommendedChipReason === "blank_wave"
                          ? c.transferCrisisReasonBlank
                          : c.transferCrisisReasonInjuries}
                </span>
              ) : null}
            </div>
            <Link
              href={{
                pathname: localePath(locale, "/planner"),
                query: { askChip: block.recommendedChipCode },
              }}
              className="btn-tactile-navy inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-micro font-extrabold text-pitch transition-all active:translate-y-px active:scale-[0.985]"
            >
              <span>
                {format(c.transferCrisisChipCta, {
                  chip:
                    block.recommendedChipCode === "freehit"
                      ? c.transferChipFreeHit
                      : c.transferChipWildcard,
                })}
              </span>
            </Link>
          </div>
        ) : null}
        {block.plannedChipContext ? (
          <div className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/10 px-3 py-1.5 text-micro font-extrabold text-navy">
            <Zap
              aria-hidden="true"
              className="size-3.5 shrink-0 text-gold-strong"
            />
            <span>
              {block.plannedChipContext.kind === "dead_end_wc"
                ? format(c.transferPlannedWcNote, {
                    gw: block.plannedChipContext.chipGw,
                    gws: block.horizonGws,
                  })
                : block.plannedChipContext.kind === "skip_fh"
                  ? format(c.transferPlannedFhNote, {
                      gw: block.plannedChipContext.chipGw,
                    })
                  : format(c.transferPlannedBbNote, {
                      gw: block.plannedChipContext.chipGw,
                    })}
            </span>
          </div>
        ) : null}
        {block.rollIntoNextGwTip && block.rollIntoNextGwTip.moves.length > 0 ? (
          <div className="rounded-xl border border-sky-bright/35 bg-sky-soft/45 px-3 py-2 text-navy">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-micro font-extrabold text-sky-strong">
                {format(c.transferRollLookaheadTitle, {
                  nextGw: block.rollIntoNextGwTip.nextGw,
                  ft: block.rollIntoNextGwTip.nextGwFreeTransfers,
                })}
              </span>
              {block.rollIntoNextGwTip.hasDgwTarget ? (
                <span className="rounded-full bg-pitch px-1.5 py-0.5 text-micro font-extrabold text-navy-deep">
                  {c.doubleGwTag}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-micro leading-snug font-semibold text-navy/90">
              {format(c.transferRollLookaheadBody, {
                moves: block.rollIntoNextGwTip.moves.join(" + "),
                gain: block.rollIntoNextGwTip.nextGwHorizonGain.toFixed(1),
              })}
            </p>
          </div>
        ) : null}
        {isIllegalMove ? (
          <div className="flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/8 px-3 py-2 text-xs font-bold text-destructive">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{illegalReasons.map(illegalReasonLabel).join(" · ")}</span>
          </div>
        ) : null}

        {block.plans.map((plan) => (
          <div
            key={plan.rank}
            className="rounded-xl border border-border/80 bg-canvas/45 p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-xs font-extrabold text-navy">
                  {isEvalMode
                    ? c.transferEvalLabel
                    : block.plans.length === 1
                      ? c.transferBestPlanLabel
                      : format(c.transferOptionLabel, { rank: plan.rank })}
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-bold tabular-nums",
                    block.chipOverride
                      ? "bg-navy text-pitch"
                      : plan.hitCost > 0
                        ? "bg-destructive/12 text-destructive"
                        : "bg-pitch-soft text-pitch-strong"
                  )}
                >
                  {block.chipOverride === "wildcard"
                    ? c.transferChipWildcard
                    : block.chipOverride === "freehit"
                      ? c.transferChipFreeHit
                      : plan.hitCost > 0
                        ? format(c.transferHitBadge, { hit: plan.hitCost })
                        : c.transferFreeBadge}
                </span>
                {plan.moves.length >= 2 ? (
                  <span className="whitespace-nowrap rounded-full bg-navy/8 px-2 py-0.5 text-micro font-bold text-navy tabular-nums">
                    {format(c.transferMoveCountBadge, {
                      count: plan.moves.length,
                    })}
                  </span>
                ) : null}
                {plan.priceUrgency ? (
                  <span
                    className={cn(
                      "whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-bold",
                      plan.priceUrgency === "buy_tonight"
                        ? "bg-gold/25 text-navy"
                        : plan.priceUrgency === "sell_tonight"
                          ? "bg-destructive/12 text-destructive"
                          : "bg-muted text-muted-foreground"
                    )}
                  >
                    {plan.priceUrgency === "buy_tonight"
                      ? c.transferBuyTonight
                      : plan.priceUrgency === "sell_tonight"
                        ? c.transferSellTonight
                        : c.transferSafeWait}
                  </span>
                ) : null}
              </div>

              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-black tabular-nums",
                  plan.netGain >= 0
                    ? "bg-pitch-soft text-pitch-strong"
                    : "bg-destructive/10 text-destructive"
                )}
              >
                <span className="text-micro font-bold opacity-85">
                  {c.transferNetLabel}
                </span>
                <bdi dir="ltr">{formatSigned(plan.netGain)}</bdi>
              </span>
            </div>

            <div
              className={cn(
                "mt-2.5 space-y-2",
                plan.moves.length > 4
                  ? "ask-thin-scroll max-h-96 overflow-y-auto pe-1"
                  : ""
              )}
            >
              {plan.moves.map((mv, mIdx) => (
                <div
                  key={`${mv.out.playerId}-${mv.in.playerId}-${mIdx}`}
                  className="overflow-hidden rounded-xl border border-border/75 bg-white"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-2 sm:p-2.5">
                    {/* OUT Player */}
                    <div className="flex items-center justify-between gap-2.5 bg-destructive/4 px-3 py-2 sm:bg-transparent sm:p-0">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-5 min-w-9 shrink-0 items-center justify-center rounded-md bg-destructive/12 px-1.5 text-micro font-extrabold text-destructive">
                          {c.transferOutTag}
                        </span>
                        <PlayerPortraitCircle code={mv.out.code} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1">
                            <p className="truncate text-xs font-bold text-slate-700 sm:text-sm">
                              <bdi dir="ltr">{mv.out.webName}</bdi>
                            </p>
                            {renderAvailabilityBadge(
                              mv.out.status,
                              mv.out.chanceOfPlaying
                            )}
                          </div>
                          <p className="truncate text-micro font-semibold text-destructive tabular-nums">
                            <bdi dir="ltr">
                              {mv.out.teamShort} ·{" "}
                              {formatPrice(mv.outSellingPriceTenths)}
                            </bdi>
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Swap Connector */}
                    <div className="flex items-center justify-center border-y border-border/60 bg-canvas/55 py-1 sm:border-y-0 sm:bg-transparent sm:py-0">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-navy/8 text-navy sm:size-7">
                        <ArrowDown
                          aria-hidden="true"
                          className="size-3.5 sm:hidden"
                        />
                        <ArrowRight
                          aria-hidden="true"
                          className="hidden size-3.5 sm:block rtl:rotate-180"
                        />
                      </span>
                    </div>

                    {/* IN Player */}
                    <div className="flex items-center justify-between gap-2.5 bg-pitch-soft/25 px-3 py-2 sm:bg-transparent sm:p-0">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-5 min-w-9 shrink-0 items-center justify-center rounded-md bg-pitch-strong text-micro font-extrabold text-white">
                          {c.transferInTag}
                        </span>
                        <PlayerPortraitCircle code={mv.in.code} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1">
                            <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                              <bdi dir="ltr">{mv.in.webName}</bdi>
                            </p>
                            {renderAvailabilityBadge(
                              mv.in.status,
                              mv.in.chanceOfPlaying
                            )}
                          </div>
                          <p className="truncate text-micro font-bold text-pitch-strong tabular-nums">
                            <bdi dir="ltr">
                              {mv.in.teamShort} · {formatPrice(mv.inCostTenths)}
                            </bdi>
                          </p>
                        </div>
                      </div>
                      {plan.moves.length >= 2 &&
                      typeof mv.moveHorizonDelta === "number" ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-micro font-black tabular-nums",
                            mv.moveHorizonDelta >= 0
                              ? "bg-pitch-soft text-pitch-strong"
                              : "bg-destructive/10 text-destructive"
                          )}
                        >
                          {formatSigned(mv.moveHorizonDelta)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-col gap-2.5 border-t border-border/60 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div
                className={cn(
                  "grid gap-1.5 text-center sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:text-start",
                  plan.horizonGws > 1 ? "grid-cols-3" : "grid-cols-2"
                )}
              >
                <div className="rounded-lg bg-white px-2 py-1 ring-1 ring-border/60 sm:inline-flex sm:items-center sm:gap-1">
                  <span className="block text-micro font-semibold text-muted-foreground sm:inline">
                    {c.transferGainGwLabel}
                  </span>
                  <bdi
                    dir="ltr"
                    className="text-xs font-extrabold text-navy tabular-nums"
                  >
                    {formatSigned(plan.gwXptsGain)}
                  </bdi>
                </div>
                {plan.horizonGws > 1 ? (
                  <div className="rounded-lg bg-white px-2 py-1 ring-1 ring-border/60 sm:inline-flex sm:items-center sm:gap-1">
                    <span className="block text-micro font-semibold text-muted-foreground sm:inline">
                      {format(c.transferGainHorizonLabel, {
                        gws: plan.horizonGws,
                      })}
                    </span>
                    <bdi
                      dir="ltr"
                      className="text-xs font-extrabold text-pitch-strong tabular-nums"
                    >
                      {formatSigned(plan.horizonXptsGain)}
                    </bdi>
                  </div>
                ) : null}
                <div className="rounded-lg bg-white px-2 py-1 ring-1 ring-border/60 sm:inline-flex sm:items-center sm:gap-1">
                  <span className="block text-micro font-semibold text-muted-foreground sm:inline">
                    {c.transferBankAfterLabel}
                  </span>
                  <bdi
                    dir="ltr"
                    className="text-xs font-extrabold text-navy tabular-nums"
                  >
                    {formatPrice(plan.bankAfterTenths)}
                  </bdi>
                </div>
              </div>

              {!isIllegalMove && !(isEvalMode && plan.netGain < 0) ? (
                <Link
                  href={plan.plannerHref}
                  className="btn-tactile-navy group inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-bold text-white sm:h-8 sm:w-auto sm:rounded-lg"
                >
                  <span>{c.transferApplyPlanner}</span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                  />
                </Link>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── 3. Player Compare Card (+ Action Bridge to `/players?compare=`) ─────────

function PlayerCompareCard({
  block,
  locale,
}: {
  block: AskPlayerCompareBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;
  const isSingleDossier = block.players.length === 1;
  const maxHorizon = Math.max(...block.players.map((p) => p.horizonXpts), 0.1);

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {format(isSingleDossier ? c.dossierTitle : c.compareTitle, {
              gws: block.horizonGws,
            })}
          </h3>
        </div>
        {block.compareHref ? (
          <Link
            href={block.compareHref}
            className="group inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-navy px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-navy-light"
          >
            {isSingleDossier ? (
              <ExternalLink aria-hidden="true" className="size-3" />
            ) : (
              <ArrowLeftRight aria-hidden="true" className="size-3" />
            )}
            <span>
              {isSingleDossier ? c.dossierOpenCta : c.compareFullCta}
            </span>
          </Link>
        ) : null}
      </header>

      <div
        className={cn(
          "grid gap-2.5 p-3 sm:gap-3 sm:p-3.5",
          isSingleDossier
            ? "grid-cols-1"
            : block.players.length >= 3
              ? "grid-cols-1 sm:grid-cols-3"
              : "grid-cols-2"
        )}
      >
        {block.players.map((p) => {
          const isLeader = !isSingleDossier && p.horizonXpts >= maxHorizon - 0.05;
          const visibleFixtures = p.nextFixtures.slice(
            0,
            isSingleDossier ? 5 : 3
          );
          return (
            <div
              key={p.playerId}
              className={cn(
                "flex flex-col rounded-xl border p-2.5 sm:p-3",
                isLeader
                  ? "border-pitch-strong/45 bg-pitch-soft/25"
                  : "border-border/80 bg-white"
              )}
            >
              <div
                className={cn(
                  "flex gap-2",
                  isSingleDossier
                    ? "items-center"
                    : "flex-col items-center text-center sm:flex-row sm:text-start"
                )}
              >
                <PlayerPortraitCircle code={p.code} size="sm" />
                <div className="min-w-0 max-w-full">
                  <div
                    className={cn(
                      "flex flex-wrap items-center gap-1",
                      isSingleDossier
                        ? ""
                        : "justify-center sm:justify-start"
                    )}
                  >
                    <p
                      dir="ltr"
                      className="truncate text-xs font-extrabold text-navy sm:text-sm"
                    >
                      {p.webName}
                    </p>
                    {p.status === "i" ||
                    p.status === "s" ||
                    p.status === "u" ||
                    p.chanceOfPlaying === 0 ? (
                      <span className="inline-block whitespace-nowrap rounded-full bg-destructive/12 px-1.5 py-0.5 text-micro font-bold leading-none text-destructive">
                        {c.transferUnavailableFlag}
                      </span>
                    ) : p.status === "d" ||
                      (p.chanceOfPlaying !== null && p.chanceOfPlaying < 100) ? (
                      <span className="inline-block whitespace-nowrap rounded-full bg-gold/25 px-1.5 py-0.5 text-micro font-bold leading-none text-navy">
                        {format(c.transferInjuredFlag, {
                          chance: p.chanceOfPlaying ?? 75,
                        })}
                      </span>
                    ) : null}
                  </div>
                  <p
                    dir="ltr"
                    className="text-micro font-semibold text-muted-foreground tabular-nums"
                  >
                    {p.teamShort} · {formatPrice(p.priceTenths)}
                  </p>
                </div>
              </div>

              <div
                className={cn(
                  "mt-2.5 grid gap-1 rounded-lg bg-canvas/85 px-1.5 py-2 text-center sm:gap-1.5 sm:p-2",
                  isSingleDossier ? "grid-cols-3" : "grid-cols-2"
                )}
              >
                <div className="min-w-0">
                  <p className="whitespace-nowrap text-micro font-semibold text-muted-foreground">
                    {format(c.compareGwXp, { gw: block.gwId })}
                  </p>
                  <p
                    dir="ltr"
                    className="mt-0.5 text-base font-black text-navy tabular-nums"
                  >
                    {p.gwXpts.toFixed(1)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="whitespace-nowrap text-micro font-semibold text-muted-foreground">
                    {format(c.compareHorizonXp, { gws: block.horizonGws })}
                  </p>
                  <p
                    dir="ltr"
                    className={cn(
                      "mt-0.5 text-base font-black tabular-nums",
                      isLeader || isSingleDossier
                        ? "text-pitch-strong"
                        : "text-navy"
                    )}
                  >
                    {p.horizonXpts.toFixed(1)}
                  </p>
                </div>
                {isSingleDossier ? (
                  <div className="min-w-0">
                    <p className="whitespace-nowrap text-micro font-semibold text-muted-foreground">
                      {c.haulOdds}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-0.5 text-base font-black text-navy tabular-nums"
                    >
                      {Math.round(p.haulProb * 100)}%
                    </p>
                  </div>
                ) : null}
              </div>

              <dl
                className={cn(
                  "mt-2.5 text-xs",
                  isSingleDossier
                    ? "grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4"
                    : "space-y-1"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{c.compareForm}</dt>
                  <dd dir="ltr" className="font-bold text-navy tabular-nums">
                    {p.form.toFixed(1)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{c.compareXgi}</dt>
                  <dd dir="ltr" className="font-bold text-navy tabular-nums">
                    {p.xgiPer90.toFixed(2)}
                  </dd>
                </div>
                {isSingleDossier ? (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{c.compareDefcon}</dt>
                    <dd dir="ltr" className="font-bold text-navy tabular-nums">
                      {p.defconPer90.toFixed(1)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{c.owned}</dt>
                  <dd dir="ltr" className="font-bold text-navy tabular-nums">
                    {p.ownershipPct.toFixed(1)}%
                  </dd>
                </div>
              </dl>

              {visibleFixtures.length > 0 ? (
                <div
                  className={cn(
                    "mt-2.5 grid gap-1 border-t border-border/60 pt-2",
                    isSingleDossier
                      ? "grid-cols-5"
                      : "grid-cols-3 gap-0.5 sm:gap-1"
                  )}
                >
                  {visibleFixtures.map((fx, fIdx) => {
                    // i18n-exempt: official FPL venue code H/A
                    const suf = fx.isBlank ? "-" : fx.isHome ? "H" : "A";
                    return (
                      <FdrChip
                        key={`${p.playerId}-fx-${fx.gwId}-${fIdx}`}
                        opponent={fx.opponentShort}
                        suffix={suf}
                        difficulty={fx.isBlank ? null : fx.fdr}
                        label={`${fx.opponentShort} (${suf})`}
                        className="w-full min-w-0 px-0.5 sm:min-w-0 sm:px-1"
                      />
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── 4. Scout List & Factual Leaderboard Card ────────────────────────────────

function formatCompactCount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1000) return `${(val / 1000).toFixed(val >= 100_000 ? 0 : 1)}k`;
  return String(val);
}

function resolveScoutCardTitle(
  block: AskScoutListBlock,
  c: ReturnType<typeof getDictionary>["ask"]["cards"]
): string {
  const gw = block.gwId;
  switch (block.sortBy) {
    case "price_desc":
      return format(c.scoutTitlePriceDesc, { gw });
    case "price_asc":
      return format(c.scoutTitlePriceAsc, { gw });
    case "goals":
      return format(c.scoutTitleGoals, { gw });
    case "assists":
      return format(c.scoutTitleAssists, { gw });
    case "total_points":
      return format(c.scoutTitlePoints, { gw });
    case "event_points":
      return format(c.scoutTitleEventPoints, { gw });
    case "xgi":
      return format(c.scoutTitleXgi, { gw });
    case "ownership_desc":
      return format(c.scoutTitleOwnership, { gw });
    case "transfers_in":
      return format(c.scoutTitleTransfersIn, { gw });
    case "transfers_out":
      return format(c.scoutTitleTransfersOut, { gw });
    case "clean_sheets":
      return format(c.scoutTitleCleanSheets, { gw });
    case "saves":
      return format(c.scoutTitleSaves, { gw });
    case "bonus":
      return format(c.scoutTitleBonus, { gw });
    case "cost_change_season":
      return format(c.scoutTitleCostChange, { gw });
    case "value_per_million":
    case "value":
      return format(c.scoutTitleValue, { gw });
    case "form":
      return format(c.scoutTitleForm, { gw });
    case "defcon":
      return format(c.scoutTitleDefcon, { gw });
    case "differential":
      return format(c.scoutTitleDiff, { gw });
    default:
      return format(c.scoutTitle, { gw });
  }
}

function resolveScoutHeroMetric(
  p: AskScoutPlayerItem,
  block: AskScoutListBlock,
  c: ReturnType<typeof getDictionary>["ask"]["cards"]
): { value: string; label: string } {
  switch (block.sortBy) {
    case "price_desc":
    case "price_asc":
      return { value: formatPrice(p.priceTenths), label: c.scoutMetricPrice };
    case "goals":
      return { value: String(p.goals ?? 0), label: c.scoutMetricGoals };
    case "assists":
      return { value: String(p.assists ?? 0), label: c.scoutMetricAssists };
    case "total_points":
      return { value: String(p.seasonPoints), label: c.scoutMetricPoints };
    case "event_points":
      return { value: String(p.eventPoints ?? 0), label: c.scoutMetricLastGw };
    case "xgi":
      return { value: (p.xgi ?? 0).toFixed(2), label: c.scoutMetricXgi };
    case "ownership_desc":
      return {
        value: `${p.ownershipPct.toFixed(1)}%`,
        label: c.scoutMetricOwned,
      };
    case "transfers_in":
      return {
        value: formatCompactCount(p.transfersInEvent ?? 0),
        label: c.scoutMetricTransfersIn,
      };
    case "transfers_out":
      return {
        value: formatCompactCount(p.transfersOutEvent ?? 0),
        label: c.scoutMetricTransfersOut,
      };
    case "clean_sheets":
      return {
        value: String(p.cleanSheets ?? 0),
        label: c.scoutMetricCleanSheets,
      };
    case "saves":
      return { value: String(p.saves ?? 0), label: c.scoutMetricSaves };
    case "bonus":
      return { value: String(p.bonus ?? 0), label: c.scoutMetricBonus };
    case "cost_change_season": {
      const delta = (p.costChangeStart ?? 0) / 10;
      return {
        value: `${delta >= 0 ? "+" : "-"}£${Math.abs(delta).toFixed(1)}m`,
        label: c.scoutMetricSeasonRise,
      };
    }
    case "value_per_million":
    case "value":
      return {
        value: (p.horizonXpts / Math.max(4, p.priceTenths / 10)).toFixed(1),
        label: c.scoutMetricValue,
      };
    case "form":
      return { value: p.form.toFixed(1), label: c.scoutMetricForm };
    case "defcon":
      return { value: p.defconPer90.toFixed(1), label: c.scoutMetricDefcon };
    case "gw_xpts":
      return {
        value: p.gwXpts.toFixed(1),
        label: format(c.scoutMetricGwXp, { gw: block.gwId }),
      };
    default:
      return {
        value: p.horizonXpts.toFixed(1),
        label: format(c.scoutHorizonXp, { gws: block.horizonGws }),
      };
  }
}

function ScoutListCard({
  block,
  locale,
}: {
  block: AskScoutListBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;
  const cardTitle = resolveScoutCardTitle(block, c);

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {cardTitle}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {block.clubShort ? (
            <span
              dir="ltr"
              className="rounded-full bg-navy/10 px-2 py-0.5 text-micro font-bold text-navy"
            >
              {block.clubShort}
            </span>
          ) : null}
          {block.minPriceTenths ? (
            <span
              dir="ltr"
              className="rounded-full bg-navy/10 px-2 py-0.5 text-micro font-bold text-navy tabular-nums"
            >
              ≥ {formatPrice(block.minPriceTenths)}
            </span>
          ) : null}
          {block.maxPriceTenths ? (
            <span
              dir="ltr"
              className="rounded-full bg-navy/10 px-2 py-0.5 text-micro font-bold text-navy tabular-nums"
            >
              ≤ {formatPrice(block.maxPriceTenths)}
            </span>
          ) : null}
        </div>
      </header>

      <div className="divide-y divide-border/70">
        {block.players.map((p, idx) => {
          const hero = resolveScoutHeroMetric(p, block, c);
          const isOut =
            p.status === "i" ||
            p.status === "s" ||
            p.status === "u" ||
            p.chanceOfPlaying === 0;
          const isDoubtful =
            !isOut &&
            (p.status === "d" ||
              (p.chanceOfPlaying !== null && p.chanceOfPlaying < 100));

          return (
            <Link
              key={p.playerId}
              href={`${localePath(locale, "/players")}?player=${p.playerId}`}
              className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-canvas/70 sm:px-4"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-canvas text-micro font-black text-muted-foreground tabular-nums">
                  {idx + 1}
                </span>
                <PlayerPortraitCircle code={p.code} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-extrabold text-navy">
                      <bdi dir="ltr">{p.webName}</bdi>
                    </p>
                    {isOut ? (
                      <span className="whitespace-nowrap rounded-full bg-destructive/12 px-1.5 py-0.5 text-micro font-bold text-destructive">
                        {c.transferUnavailableFlag}
                      </span>
                    ) : isDoubtful ? (
                      <span className="whitespace-nowrap rounded-full bg-gold/25 px-1.5 py-0.5 text-micro font-bold text-navy">
                        {format(c.transferInjuredFlag, {
                          chance: p.chanceOfPlaying ?? 75,
                        })}
                      </span>
                    ) : null}
                    {p.clubCapBlocked ? (
                      <span className="whitespace-nowrap rounded-full bg-destructive/12 px-1.5 py-0.5 text-micro font-bold text-destructive">
                        {c.scoutClubCapBadge}
                      </span>
                    ) : null}
                    {!isOut && block.mode !== "leaderboard"
                      ? p.tacticalTags.slice(0, 1).map((tag) => {
                          const label = tacticalTagLabel(tag, c);
                          return label ? (
                            <span
                              key={tag}
                              className="whitespace-nowrap rounded-full bg-pitch-soft px-1.5 py-0.5 text-micro font-bold text-pitch-strong"
                            >
                              {label}
                            </span>
                          ) : null;
                        })
                      : null}
                  </div>
                  <p className="truncate text-micro font-semibold text-muted-foreground tabular-nums">
                    <bdi dir="ltr">{p.teamShort}</bdi> ·{" "}
                    {positionLabel(p.positionId, c)} ·{" "}
                    <bdi dir="ltr">{formatPrice(p.priceTenths)}</bdi> ·{" "}
                    <bdi dir="ltr">{p.ownershipPct.toFixed(1)}%</bdi>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <div className="hidden items-center gap-1 sm:flex">
                  {p.nextFixtures.slice(0, 3).map((fx, fIdx) => {
                    // i18n-exempt: official FPL venue code H/A
                    const suf = fx.isBlank ? "-" : fx.isHome ? "H" : "A";
                    return (
                      <FdrChip
                        key={`${p.playerId}-sf-${fx.gwId}-${fIdx}`}
                        opponent={fx.opponentShort}
                        suffix={suf}
                        difficulty={fx.isBlank ? null : fx.fdr}
                        label={`${fx.opponentShort} (${suf})`}
                      />
                    );
                  })}
                </div>
                <div className="text-end">
                  <p
                    dir="ltr"
                    className="font-heading text-base font-black leading-tight text-pitch-strong tabular-nums"
                  >
                    {hero.value}
                  </p>
                  <p className="whitespace-nowrap text-micro font-semibold text-muted-foreground">
                    {hero.label}
                  </p>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// ── 5. Squad Audit & Best XI Card ───────────────────────────────────────────

function LineupAuditCard({
  block,
  locale,
}: {
  block: AskLineupAuditBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="bg-navy px-3.5 py-3 text-white sm:px-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="min-w-0 truncate font-sans text-xs font-extrabold sm:text-sm">
            {format(c.auditTitle, { gw: block.gwId })}
          </h3>
          <Link
            href={block.plannerHref}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white/14 px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-white/22"
          >
            <span>{c.auditOpenPlanner}</span>
            <ChevronRight aria-hidden="true" className="size-3 rtl:rotate-180" />
          </Link>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-white/8 p-2.5 text-center">
          <div>
            <p className="text-micro text-white/70">{c.auditRating}</p>
            <p dir="ltr" className="font-heading text-lg font-black text-pitch tabular-nums">
              {block.expertRatingPct.toFixed(1)}%
            </p>
          </div>
          <div className="border-x border-white/12">
            <p className="text-micro text-white/70">{c.auditProjectedXi}</p>
            <p dir="ltr" className="font-heading text-lg font-black text-white tabular-nums">
              {block.projectedXiXpts.toFixed(1)}
            </p>
          </div>
          <div>
            <p className="text-micro text-white/70">{c.auditFormation}</p>
            <p dir="ltr" className="font-heading text-lg font-black text-sky-bright tabular-nums">
              {block.formation}
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-3.5 p-3.5 sm:p-4">
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { id: "cap", role: c.auditCaptain, player: block.captain },
            { id: "vice", role: c.auditVice, player: block.vice },
          ].map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-2.5 rounded-xl border border-border/75 bg-canvas/55 p-2.5"
            >
              <PlayerPortraitCircle code={item.player.code} size="sm" />
              <div className="min-w-0">
                <p className="text-micro font-bold text-muted-foreground">
                  {item.role}
                </p>
                <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                  <bdi dir="ltr">{item.player.webName}</bdi>
                </p>
              </div>
            </div>
          ))}
        </div>

        {block.starters && block.starters.length > 0 ? (
          <div>
            <p className="mb-2 text-micro font-extrabold text-muted-foreground">
              {c.auditBestXiHeading}
            </p>
            <div className="space-y-2">
              {(
                [
                  { pos: 1 as const, label: c.lineGkp },
                  { pos: 2 as const, label: c.lineDef },
                  { pos: 3 as const, label: c.lineMid },
                  { pos: 4 as const, label: c.lineFwd },
                ] as const
              ).map(({ pos, label }) => {
                const linePlayers = block.starters!.filter(
                  (sp) => sp.positionId === pos
                );
                if (linePlayers.length === 0) return null;
                return (
                  <div
                    key={`xi-line-${pos}`}
                    className="rounded-xl border border-border/70 bg-canvas/45 p-2"
                  >
                    <p className="mb-1.5 text-micro font-extrabold text-muted-foreground">
                      {label}
                    </p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3">
                      {linePlayers.map((sp) => {
                        const isCap = sp.playerId === block.captain.playerId;
                        const isVice = sp.playerId === block.vice.playerId;
                        // i18n-exempt: official FPL venue code H/A
                        const venueSuf = sp.isHome ? "H" : "A";
                        return (
                          <Link
                            key={sp.playerId}
                            href={`${localePath(locale, "/players")}?player=${sp.playerId}`}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5 transition-colors hover:border-pitch-strong",
                              isCap
                                ? "border-pitch-strong/45 bg-pitch-soft/25"
                                : "border-border/70 bg-white"
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <PlayerPortraitCircle code={sp.code} size="sm" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <p className="truncate text-xs font-extrabold text-navy">
                                    <bdi dir="ltr">{sp.webName}</bdi>
                                  </p>
                                  {isCap ? (
                                    <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-pitch-strong font-heading text-micro font-black text-white">
                                      {"C" /* i18n-exempt: universal FPL captain symbol */}
                                    </span>
                                  ) : isVice ? (
                                    <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-navy font-heading text-micro font-black text-white">
                                      {"V" /* i18n-exempt: universal FPL vice-captain symbol */}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1">
                                  <FdrChip
                                    opponent={sp.opponentShort}
                                    suffix={venueSuf}
                                    difficulty={
                                      /* i18n-exempt: internal blank-gameweek code check */
                                      sp.opponentShort === "BGW" ? null : sp.fdr
                                    }
                                    label={`${sp.opponentShort} (${venueSuf})`}
                                  />
                                </div>
                              </div>
                            </div>
                            <span
                              dir="ltr"
                              className="shrink-0 font-heading text-sm font-black text-pitch-strong tabular-nums"
                            >
                              {sp.gwXpts.toFixed(1)}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {block.benchOrder.length > 0 ? (
          <div>
            <p className="mb-2 text-micro font-extrabold text-muted-foreground">
              {c.auditBenchOrder}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {block.benchOrder.map((bp, i) => (
                <div
                  key={bp.playerId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/75 bg-canvas/55 px-2.5 py-2 sm:flex-col sm:items-center sm:gap-1 sm:text-center"
                >
                  <span className="shrink-0 rounded-md bg-navy/8 px-1.5 py-0.5 text-micro font-extrabold text-navy tabular-nums">
                    {i === 0 ? c.posGkp : format(c.benchSlotLabel, { n: i })}
                  </span>
                  <p
                    dir="ltr"
                    className="min-w-0 truncate text-xs font-extrabold text-navy"
                  >
                    {bp.webName}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {block.alerts.length > 0 ? (
          <div className="space-y-1.5 border-t border-border/70 pt-3">
            {block.alerts.map((al, aIdx) => {
              const detail = al.detailValue ?? "";
              const bodyText =
                al.code === "injured_starter"
                  ? format(c.alertInjuredBody, { detail })
                  : al.code === "injured_bench"
                    ? format(c.alertInjuredBenchBody, { detail })
                    : al.code === "doubtful_starter"
                      ? format(c.alertDoubtfulBody, { detail })
                      : al.code === "yellow_tightrope"
                        ? format(c.alertYellowBody, { detail })
                        : al.code === "price_drop_risk"
                          ? format(c.alertPriceDropBody, { detail })
                          : al.code === "idle_bank"
                            ? format(c.alertIdleBank, { detail })
                            : c.alertRotationBody;

              return (
                <div
                  key={`${al.code}-${aIdx}`}
                  className={cn(
                    "flex items-start gap-2 rounded-xl px-3 py-2 text-xs leading-snug",
                    al.severity === "danger"
                      ? "bg-destructive/10 text-destructive"
                      : al.severity === "warn"
                        ? "bg-gold/18 text-navy"
                        : "bg-muted text-slate-700"
                  )}
                >
                  <ShieldAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <AskMarkdown
                      content={
                        al.playerName
                          ? `**${al.playerName}** · ${bodyText}`
                          : bodyText
                      }
                      locale={locale}
                      className="space-y-0 text-xs font-medium leading-snug text-current sm:text-xs sm:leading-snug [&_strong]:font-extrabold [&_strong]:text-current"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ── 6. Chip Strategy Card ───────────────────────────────────────────────────

function ChipStrategyCard({
  block,
  locale,
}: {
  block: AskChipStrategyBlock;
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const c = dict.ask.cards;
  const pChips = dict.planner.chips;

  const chipReasonSubtitle = (
    item: AskChipStrategyBlock["chips"][number]
  ): string | null => {
    if (item.status === "used") return null;
    if (item.chip === "TC") {
      if (item.highlightPlayerName && item.fixtureLabel) {
        return format(pChips.tipReasonTc, {
          player: item.highlightPlayerName,
          fixture: item.fixtureLabel,
        });
      }
      return item.highlightPlayerName;
    }
    if (item.chip === "BB") {
      if (item.blockedReason === "bench_not_ready") {
        return format(pChips.tipReasonBbBlocked, {
          count: item.nonPlayingBenchCount ?? 2,
        });
      }
      if (item.requiresPrecedingWc && item.recommendedGw) {
        return format(pChips.tipReasonBbWcChain, { gw: item.recommendedGw });
      }
      if (item.isDgwChip) return pChips.tipReasonBbDgw;
      if (item.playingBenchCount) {
        return format(pChips.tipReasonBb, { count: item.playingBenchCount });
      }
      return null;
    }
    if (item.chip === "FH") {
      if (item.fhReason === "dgw_surge") {
        return format(pChips.tipReasonFhDgw, {
          count: item.dgwTeamsCount ?? 4,
        });
      }
      if (item.fhReason === "blank_wave") {
        return format(pChips.tipReasonFhBlank, {
          count: item.hardOrBlankCount ?? 2,
        });
      }
      if (item.hardOrBlankCount !== null && item.hardOrBlankCount !== undefined) {
        return format(pChips.tipReasonFh, { count: item.hardOrBlankCount });
      }
      return null;
    }
    if (item.chip === "WC") {
      if (item.wcReason === "crisis") {
        return format(pChips.tipReasonWcCrisis, { count: item.crisisCount ?? 3 });
      }
      if (item.wcReason === "dgw_setup") {
        return format(pChips.tipReasonWcDgw, {
          dgw: item.dgwTargetGw ?? Math.min(38, (item.recommendedGw ?? block.currentGwId) + 1),
        });
      }
      if (item.recommendedGw) {
        return format(pChips.tipReasonWc, {
          gw: item.recommendedGw,
          endGw: item.horizonEndGw ?? Math.min(38, item.recommendedGw + 3),
        });
      }
    }
    return null;
  };

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <span
          aria-hidden="true"
          className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
        />
        <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
          {format(c.chipsTitle, { gw: block.currentGwId })}
        </h3>
      </header>

      <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-4 sm:p-3.5">
        {block.chips.map((item) => {
          const isBenchBoostChip =
            // i18n-exempt
            item.chip === "BB";
          const statusLabel =
            item.status === "used"
              ? c.chipUsed
              : item.status === "scheduled" && item.recommendedGw
                ? format(c.chipScheduled, { gw: item.recommendedGw })
                : item.status === "blocked"
                  ? isBenchBoostChip
                    ? c.chipBlocked
                    : c.chipBlockedGeneric
                  : item.status === "fire_now" && item.recommendedGw
                    ? format(c.chipFireNow, { gw: item.recommendedGw })
                    : item.status === "target_window" && item.recommendedGw
                      ? format(c.chipTargetGw, { gw: item.recommendedGw })
                      : c.chipHold;
          const reasonSub = chipReasonSubtitle(item);
          const halfNum = item.half ?? (block.currentGwId <= 19 ? 1 : 2);

          return (
            <div
              key={item.chip}
              className={cn(
                "flex flex-col items-center justify-between rounded-xl border p-3 text-center",
                item.status === "fire_now"
                  ? "border-pitch-strong/50 bg-pitch-soft/35"
                  : item.status === "used"
                    ? "border-border/60 bg-muted/45 opacity-65"
                    : "border-border/80 bg-white"
              )}
            >
              <div className="flex flex-wrap items-center justify-center gap-1">
                <span
                  dir="ltr"
                  className="font-heading text-base font-black text-navy"
                >
                  {item.chip}
                </span>
                {item.status !== "used" ? (
                  <span className="rounded-sm bg-navy/8 px-1.5 py-px text-micro font-bold text-navy">
                    {format(c.chipHalfTag, { half: halfNum })}
                  </span>
                ) : null}
                {item.isDgwChip && item.status !== "used" ? (
                  <span className="rounded-sm bg-pitch-soft px-1.5 py-px text-micro font-extrabold text-pitch-strong">
                    {c.chipDgwTag}
                  </span>
                ) : null}
              </div>
              <span
                className={cn(
                  "mt-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-bold",
                  item.status === "fire_now"
                    ? "bg-pitch-strong text-white"
                    : item.status === "scheduled"
                      ? "bg-sky-soft text-sky-strong"
                      : item.status === "blocked"
                        ? "bg-destructive/12 text-destructive"
                        : item.status === "target_window"
                          ? "bg-navy/10 text-navy"
                          : "bg-muted text-muted-foreground"
                )}
              >
                {statusLabel}
              </span>
              {reasonSub ? (
                <p
                  dir="auto"
                  className="mt-1.5 line-clamp-2 max-w-full text-micro font-semibold leading-snug text-slate-700"
                >
                  {reasonSub}
                </p>
              ) : null}
              {item.highlightGainPts &&
              item.highlightGainPts > 0 &&
              item.status !== "used" &&
              item.status !== "blocked" ? (
                <p className="mt-1 inline-flex items-center gap-1 text-micro font-extrabold text-pitch-strong tabular-nums">
                  <bdi dir="ltr">+{item.highlightGainPts.toFixed(1)}</bdi>
                  <span>{c.ptsUnit}</span>
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {block.projectedAdvisories && block.projectedAdvisories.length > 0 ? (
        <div className="border-t border-border/70 bg-gold/10 px-3.5 py-2.5 sm:px-4">
          <p className="text-micro font-extrabold text-navy">
            {pChips.projectedAdvisoryHeading}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {block.projectedAdvisories.slice(0, 4).map((adv) => {
              const kindLabel =
                adv.kind === "dgw"
                  ? pChips.projectedKindDgw
                  : adv.kind === "bgw"
                    ? pChips.projectedKindBgw
                    : pChips.projectedKindMixed;
              const note = locale === "ar" ? adv.noteAr : adv.noteEn;
              return (
                <span
                  key={`ask-proj-adv-${adv.gwId}`}
                  title={note || undefined}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gold-strong/45 bg-white/85 px-2 py-0.5 text-micro font-bold text-navy"
                >
                  <span className="font-heading font-extrabold text-navy">
                    {format(c.gwShort, { gw: adv.gwId })}
                  </span>
                  <span>{kindLabel}</span>
                  <span className="font-extrabold text-gold-strong tabular-nums">
                    {format(pChips.projectedProbTag, {
                      pct: adv.probabilityPct,
                    })}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}

// ── 7. Doctor Verified Intel Card ───────────────────────────────────────────

function formatIntelSnippet(
  snippet: string,
  cards: ReturnType<typeof getDictionary>["ask"]["cards"]
): string {
  const starterMatch = snippet.match(
    /^predicted_starter\|prob:(\d+)%\|lastMins:(\d+)$/
  );
  if (starterMatch) {
    return format(cards.intelLineupStarter, {
      prob: starterMatch[1]!,
      mins: starterMatch[2]!,
    });
  }
  const benchMatch = snippet.match(
    /^potential_bench\|prob:(\d+)%\|lastMins:(\d+)$/
  );
  if (benchMatch) {
    return format(cards.intelLineupBench, {
      prob: benchMatch[1]!,
      mins: benchMatch[2]!,
    });
  }
  const outMatch = snippet.match(/^not_in_predicted_xi\|formation:(.+)$/);
  if (outMatch) {
    return format(cards.intelLineupOut, {
      formation: outMatch[1]!,
    });
  }
  return snippet;
}

function DoctorIntelCard({
  block,
  locale,
}: {
  block: AskDoctorIntelBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;

  const sourceLabel = (src: AskDoctorIntelBlock["items"][number]["source"]) => {
    if (src === "press_conference") return c.intelSourcePress;
    if (src === "predicted_lineup") return c.intelSourceLineup;
    if (src === "doctor_note") return c.intelSourceDoctorNote;
    if (src === "editorial") return c.intelSourceEditorial;
    return c.intelSourceInjury;
  };

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <span
          aria-hidden="true"
          className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
        />
        <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
          {c.intelTitle}
        </h3>
      </header>

      <div className="divide-y divide-border/70">
        {block.items.map((item, idx) => (
          <div key={`${item.source}-${idx}`} className="space-y-1.5 p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {item.clubCode && item.clubShort ? (
                  <TeamBadge
                    code={item.clubCode}
                    shortName={item.clubShort}
                    className="size-5 shrink-0"
                  />
                ) : null}
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full px-2 py-0.5 text-micro font-bold",
                    item.source === "doctor_note"
                      ? "bg-destructive/12 text-destructive"
                      : "bg-navy/10 text-navy"
                  )}
                >
                  {sourceLabel(item.source)}
                </span>
              </div>
              <Link
                href={item.href}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-micro font-bold text-pitch-strong hover:underline"
              >
                <span>{c.intelOpenSource}</span>
                <ExternalLink aria-hidden="true" className="size-3" />
              </Link>
            </div>
            <p className="text-xs font-extrabold leading-snug text-navy sm:text-sm">
              {item.title}
            </p>
            <div className="line-clamp-3">
              <AskMarkdown
                content={formatIntelSnippet(item.snippet, c)}
                locale={locale}
                className="space-y-1 text-xs leading-relaxed text-slate-700 sm:text-xs sm:leading-relaxed"
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── 8. Live Rank, Threats, What-If & All-Time Card ──────────────────────────

function LiveImpactCard({
  block,
  locale,
}: {
  block: AskLiveImpactBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 bg-navy px-3.5 py-3 text-white sm:px-4">
        <h3 className="min-w-0 truncate font-sans text-xs font-extrabold sm:text-sm">
          {format(c.liveTitle, { gw: block.gwId })}
        </h3>
        <Link
          href={block.liveHref}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-white/14 px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-white/22"
        >
          <span>{c.liveOpenHub}</span>
          <ChevronRight aria-hidden="true" className="size-3 rtl:rotate-180" />
        </Link>
      </header>

      <div className="space-y-3.5 p-3.5 sm:p-4">
        {block.livePoints !== null && block.liveRank !== null ? (
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-canvas p-2.5 text-center">
            <div>
              <p className="text-micro text-muted-foreground">
                {c.livePointsLabel}
              </p>
              <p dir="ltr" className="font-heading text-lg font-black text-navy tabular-nums">
                {block.livePoints}
              </p>
            </div>
            <div className="border-x border-border/70">
              <p className="text-micro text-muted-foreground">
                {c.liveSafetyLabel}
              </p>
              <p dir="ltr" className="font-heading text-lg font-black text-sky-strong tabular-nums">
                {block.safetyScore ?? "-"}
              </p>
            </div>
            <div>
              <p className="text-micro text-muted-foreground">
                {c.liveRankLabel}
              </p>
              <p dir="ltr" className="font-heading text-base font-black text-navy tabular-nums">
                {numFmt.format(block.liveRank)}
              </p>
              {block.rankDelta !== null ? (
                <p
                  dir="ltr"
                  className={cn(
                    "inline-flex items-center gap-0.5 text-micro font-bold tabular-nums",
                    block.arrow === "green"
                      ? "text-pitch-strong"
                      : block.arrow === "red"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  )}
                >
                  {block.arrow === "green" ? (
                    <TrendingUp aria-hidden="true" className="size-3" />
                  ) : block.arrow === "red" ? (
                    <TrendingDown aria-hidden="true" className="size-3" />
                  ) : null}
                  <span>{formatRankCompact(block.rankDelta)}</span>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {block.whatIfSummary ? (() => {
          const wi = block.whatIfSummary;
          const isPositive =
            wi.rankSwing > 0 || (wi.rankSwing === 0 && wi.pointsDelta > 0);
          const isNegative =
            wi.rankSwing < 0 || (wi.rankSwing === 0 && wi.pointsDelta < 0);
          return (
            <div
              className={cn(
                "rounded-xl border p-3",
                isPositive
                  ? "border-pitch-strong/40 bg-pitch-soft/30"
                  : isNegative
                    ? "border-destructive/30 bg-destructive/5"
                    : "border-border bg-muted/40"
              )}
            >
              <p
                className={cn(
                  "text-micro font-bold",
                  isPositive
                    ? "text-pitch-strong"
                    : isNegative
                      ? "text-destructive"
                      : "text-muted-foreground"
                )}
              >
                {c.liveWhatIfTitle}
              </p>
              <p className="mt-0.5 text-sm font-extrabold text-navy">
                <bdi dir="ltr">{wi.playerName}</bdi> ·{" "}
                <bdi dir="ltr">{numFmt.format(wi.projectedRank)}</bdi>
              </p>
              <p
                className={cn(
                  "mt-1 inline-flex flex-wrap items-center gap-1.5 text-xs font-bold tabular-nums",
                  isPositive
                    ? "text-pitch-strong"
                    : isNegative
                      ? "text-destructive"
                      : "text-muted-foreground"
                )}
              >
                <bdi dir="ltr">{formatSigned(wi.pointsDelta)}</bdi>
                <span>{c.ptsUnit}</span>
                <span aria-hidden="true">·</span>
                <bdi dir="ltr">{formatRankCompact(wi.rankSwing)}</bdi>
              </p>
            </div>
          );
        })() : null}

        {block.threats.length > 0 ? (
          <div>
            <p className="mb-2 text-micro font-extrabold text-muted-foreground">
              {c.liveThreatsTitle}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {block.threats.map((th) => (
                <div
                  key={th.playerId}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PlayerPortraitCircle code={th.code} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-navy">
                        <bdi dir="ltr">{th.webName}</bdi>
                      </p>
                      <p className="inline-flex items-center gap-1 text-micro font-semibold text-muted-foreground tabular-nums">
                        <bdi dir="ltr">{th.livePoints}</bdi>
                        <span>{c.points}</span>
                        <span aria-hidden="true">·</span>
                        <bdi dir="ltr">{th.eoPct}%</bdi>
                      </p>
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className="shrink-0 whitespace-nowrap rounded-md bg-destructive/10 px-2 py-0.5 text-micro font-extrabold text-destructive tabular-nums"
                  >
                    {formatRankCompact(th.rankSwing)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {block.allTimeTopCaptains.length > 0 ? (
          <div>
            <p className="mb-2 text-micro font-extrabold text-muted-foreground">
              {c.liveAllTimeTitle}
            </p>
            <div className="space-y-2">
              {block.allTimeTopCaptains.map((cap) => (
                <div key={cap.playerId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold text-navy">
                    <span dir="ltr">
                      {cap.webName} ({cap.teamShort})
                    </span>
                    <span dir="ltr" className="tabular-nums">
                      {cap.pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-pitch-strong"
                      style={{ width: `${Math.min(100, Math.max(4, cap.pct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ── 9. Dedicated Price Outlook & 50% Profit Shield Card ─────────────────────

function PriceMoverRow({
  item,
  locale,
  c,
}: {
  item: AskPriceMoverItem;
  locale: Locale;
  c: ReturnType<typeof getDictionary>["ask"]["cards"];
}) {
  const isRise = item.direction === "rise";
  const isFall = item.direction === "fall";
  const pctAbs = Math.min(130, Math.abs(item.progressPct));
  const shieldBadge =
    item.shieldStatus === "danger_drop"
      ? { label: c.priceShieldDanger, cls: "bg-destructive/12 text-destructive" }
      : item.shieldStatus === "profit_unlock"
        ? { label: c.priceShieldProfit, cls: "bg-pitch-soft text-pitch-strong" }
        : item.shieldStatus === "safe_buffer"
          ? { label: c.priceShieldSafe, cls: "bg-navy/10 text-navy" }
          : null;

  return (
    <Link
      href={`${localePath(locale, "/players")}?player=${item.playerId}`}
      className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-canvas/70 sm:px-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <PlayerPortraitCircle code={item.code} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-sm font-extrabold text-navy">
              <bdi dir="ltr">{item.webName}</bdi>
            </p>
            {shieldBadge ? (
              <span
                className={cn(
                  "whitespace-nowrap rounded-full px-1.5 py-0.5 text-micro font-bold",
                  shieldBadge.cls
                )}
              >
                {shieldBadge.label}
              </span>
            ) : null}
          </div>
          <p className="truncate text-micro font-semibold text-muted-foreground tabular-nums">
            <bdi dir="ltr">
              {item.teamShort} · {formatPrice(item.priceTenths)}
              {item.sellingPriceTenths
                ? ` (${formatPrice(item.sellingPriceTenths)})`
                : ""}
            </bdi>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="hidden w-16 sm:block">
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full",
                isRise
                  ? "bg-pitch-strong"
                  : isFall
                    ? "bg-destructive"
                    : "bg-navy/35"
              )}
              style={{ width: `${Math.min(100, Math.max(8, pctAbs))}%` }}
            />
          </div>
        </div>
        <span
          dir="ltr"
          className={cn(
            "inline-flex items-center gap-0.5 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-black tabular-nums",
            isRise
              ? "bg-pitch-soft text-pitch-strong"
              : isFall
                ? "bg-destructive/12 text-destructive"
                : "bg-muted text-slate-700"
          )}
        >
          {isRise ? (
            <TrendingUp aria-hidden="true" className="size-3" />
          ) : isFall ? (
            <TrendingDown aria-hidden="true" className="size-3" />
          ) : null}
          <span>
            {item.progressPct > 0 ? "+" : ""}
            {Math.round(item.progressPct)}%
          </span>
        </span>
      </div>
    </Link>
  );
}

function PriceOutlookCard({
  block,
  locale,
}: {
  block: AskPriceOutlookBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;
  const title =
    block.scope === "my_squad" ? c.priceOutlookSquadTitle : c.priceOutlookTitle;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {title}
          </h3>
        </div>
        <Link
          href={block.pricesHref}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-navy px-2.5 text-micro font-extrabold text-white transition-colors hover:bg-navy-light"
        >
          <span>{c.priceOutlookOpenAll}</span>
          <ChevronRight aria-hidden="true" className="size-3 rtl:rotate-180" />
        </Link>
      </header>

      {block.focusPlayers.length > 0 ? (
        <div className="divide-y divide-border/70">
          {block.focusPlayers.map((item) => (
            <PriceMoverRow
              key={`pf-${item.playerId}`}
              item={item}
              locale={locale}
              c={c}
            />
          ))}
        </div>
      ) : (
        <div className="divide-y divide-border/70">
          {block.risers.length > 0 ? (
            <div>
              <p className="bg-pitch-soft/35 px-3.5 py-1.5 text-micro font-extrabold text-pitch-strong sm:px-4">
                {c.priceOutlookRisers}
              </p>
              <div className="divide-y divide-border/60">
                {block.risers.map((item) => (
                  <PriceMoverRow
                    key={`pr-${item.playerId}`}
                    item={item}
                    locale={locale}
                    c={c}
                  />
                ))}
              </div>
            </div>
          ) : null}
          {block.fallers.length > 0 ? (
            <div>
              <p className="bg-destructive/8 px-3.5 py-1.5 text-micro font-extrabold text-destructive sm:px-4">
                {c.priceOutlookFallers}
              </p>
              <div className="divide-y divide-border/60">
                {block.fallers.map((item) => (
                  <PriceMoverRow
                    key={`pd-${item.playerId}`}
                    item={item}
                    locale={locale}
                    c={c}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

// ── 9B. League Table, Attack/Defence & Set-Piece Takers Card ───────────────

function LeagueIntelCard({
  block,
  locale,
}: {
  block: AskLeagueIntelBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;
  const title =
    block.mode === "set_pieces"
      ? c.leagueSetPiecesTitle
      : block.mode === "attack_defense"
        ? c.leagueAttackDefTitle
        : c.leagueStandingsTitle;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {title}
          </h3>
        </div>
        {block.focusClubShort ? (
          <span
            dir="ltr"
            className="shrink-0 rounded-full bg-navy/10 px-2.5 py-0.5 text-micro font-bold text-navy"
          >
            {block.focusClubShort}
          </span>
        ) : null}
      </header>

      {block.mode === "set_pieces" && block.setPieces.length > 0 ? (
        <div className="divide-y divide-border/70">
          {block.setPieces.map((entry) => (
            <div key={entry.teamShort} className="space-y-2 p-3.5 sm:p-4">
              <div className="flex items-center gap-2">
                <TeamBadge
                  code={entry.teamCode}
                  shortName={entry.teamShort}
                  className="size-6 shrink-0"
                />
                <span dir="ltr" className="text-xs font-extrabold text-navy sm:text-sm">
                  {entry.teamShort}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 sm:gap-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-canvas/55 px-3 py-2 sm:flex-col sm:items-start">
                  <p className="shrink-0 text-micro font-bold text-muted-foreground">
                    {c.setPiecePenalties}
                  </p>
                  <p dir="ltr" className="truncate text-xs font-extrabold text-navy">
                    {entry.penalties.length > 0
                      ? entry.penalties.map((p) => p.webName).join(" · ")
                      : "-"}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-canvas/55 px-3 py-2 sm:flex-col sm:items-start">
                  <p className="shrink-0 text-micro font-bold text-muted-foreground">
                    {c.setPieceCorners}
                  </p>
                  <p dir="ltr" className="truncate text-xs font-bold text-slate-700">
                    {entry.corners.length > 0
                      ? entry.corners.map((p) => p.webName).join(" · ")
                      : "-"}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-canvas/55 px-3 py-2 sm:flex-col sm:items-start">
                  <p className="shrink-0 text-micro font-bold text-muted-foreground">
                    {c.setPieceFreekicks}
                  </p>
                  <p dir="ltr" className="truncate text-xs font-bold text-slate-700">
                    {entry.freekicks.length > 0
                      ? entry.freekicks.map((p) => p.webName).join(" · ")
                      : "-"}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="divide-y divide-border/70">
          {block.clubs.map((club) => {
            const isFocus =
              block.focusClubShort !== null &&
              club.teamShort === block.focusClubShort;
            return (
              <div
                key={club.teamId}
                className={cn(
                  "flex items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-4",
                  isFocus ? "bg-pitch-soft/30" : ""
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-canvas text-micro font-black text-muted-foreground tabular-nums">
                    {club.leagueRank}
                  </span>
                  <TeamBadge
                    code={club.teamCode}
                    shortName={club.teamShort}
                    className="size-6 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                      <bdi dir="ltr">{club.teamName}</bdi>
                    </p>
                    <p className="text-micro font-semibold text-muted-foreground tabular-nums">
                      {c.leaguePlayedShort}: <bdi dir="ltr">{club.played}</bdi> ·{" "}
                      {c.leagueLast5GfGa}:{" "}
                      <bdi dir="ltr">
                        {club.recent5Gf}/{club.recent5Ga}
                      </bdi>
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <p
                    dir="ltr"
                    className="font-heading text-base font-black leading-tight text-pitch-strong tabular-nums"
                  >
                    {club.points}
                  </p>
                  <p className="text-micro font-semibold text-muted-foreground">
                    {c.leaguePtsShort}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ── 10. Inline Open-Access FPL ID Prompt Card ───────────────────────────────

function InlineLinkFplCard({
  locale,
  onApplyManagerId,
}: {
  block: AskLinkFplPromptBlock;
  locale: Locale;
  onApplyManagerId: (managerId: number) => Promise<boolean>;
}) {
  const copy = getDictionary(locale).ask;
  const [val, setVal] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    const parsed = parseFplManagerInput(val);
    if (!parsed.ok) {
      setErr(copy.fplInvalidError);
      return;
    }
    setLoading(true);
    try {
      const ok = await onApplyManagerId(parsed.id);
      if (!ok) setErr(copy.fplNotFoundError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="ask-card-surface ask-card-enter rounded-2xl border-s-4 border-s-pitch-strong p-4">
      <h3 className="font-sans text-sm font-extrabold text-navy">
        {copy.inlineLinkTitle}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {copy.inlineLinkDesc}
      </p>
      <form
        onSubmit={handleSubmit}
        className="mt-3 flex flex-col gap-2 sm:flex-row"
      >
        <Input
          dir="ltr"
          value={val}
          onChange={(e) => {
            setVal(e.target.value);
            if (err) setErr(null);
          }}
          placeholder={copy.fplInputPlaceholder}
          className="h-10 min-w-0 flex-1 rounded-xl bg-white"
          disabled={loading}
        />
        <Button
          type="submit"
          disabled={loading || !val.trim()}
          className="btn-tactile-pitch h-10 shrink-0 rounded-xl px-4 text-xs font-bold"
        >
          {loading ? copy.fplLoadingAction : copy.fplApplyAction}
        </Button>
      </form>
      {err ? (
        <p className="mt-1.5 text-xs font-medium text-destructive">{err}</p>
      ) : null}
    </section>
  );
}

// ── 12. Exclusive Teams Snapshot Card (Spotlight / Board / Consensus) ───────

function ExclusiveSnapshotCard({
  block,
  locale,
}: {
  block: AskExclusiveSnapshotBlock;
  locale: Locale;
}) {
  const cards = getDictionary(locale).ask.cards;

  if (block.mode === "star_spotlight" && block.spotlight) {
    const s = block.spotlight;
    const starName = locale === "ar" ? s.nameAr : s.nameEn;
    return (
      <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
        <header className="flex items-center justify-between gap-2.5 bg-navy px-3.5 py-3 text-white sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <ExclusiveStarAvatar
              photoUrl={s.photoUrl}
              avatarKey={s.avatarKey}
              alt={starName}
              shape="circle"
              className="size-10 shrink-0 sm:size-11"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="truncate font-sans text-sm font-extrabold text-white">
                  {starName}
                </h3>
                {s.allTimeRank !== null ? (
                  <span className="whitespace-nowrap rounded-full bg-gold/20 px-2 py-0.5 text-micro font-extrabold text-gold tabular-nums">
                    {format(cards.exclusiveAllTimeRank, { rank: s.allTimeRank })}
                  </span>
                ) : null}
                {s.isLive ? (
                  <span className="whitespace-nowrap rounded-full bg-pitch px-2 py-0.5 text-micro font-extrabold text-navy-deep">
                    {cards.exclusiveLiveBadge}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-micro text-white/75">
                {cards.exclusiveSpotlightTitle}
              </p>
            </div>
          </div>

          <Link
            href={localePath(locale, s.href)}
            className="hidden h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-3 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover sm:inline-flex"
          >
            <span>{cards.exclusiveOpenPitch}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
          </Link>
        </header>

        <div className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-4">
          <div className="rounded-xl border border-border/70 bg-canvas/70 px-3 py-2.5">
            <p className="text-micro font-bold text-muted-foreground">
              {format(cards.exclusiveGwPts, { gw: s.gwId ?? block.gwId ?? 1 })}
            </p>
            <p
              dir="ltr"
              className="mt-0.5 font-heading text-xl font-black text-navy tabular-nums"
            >
              {s.gwPoints ?? 0}
              {s.transferCost > 0 ? (
                <span className="ms-1 text-xs font-bold text-destructive">
                  (-{s.transferCost})
                </span>
              ) : null}
            </p>
          </div>

          <div className="rounded-xl border border-border/70 bg-canvas/70 px-3 py-2.5">
            <p className="text-micro font-bold text-muted-foreground">
              {cards.exclusiveTotalPts}
            </p>
            <p
              dir="ltr"
              className="mt-0.5 font-heading text-xl font-black text-navy tabular-nums"
            >
              {s.totalPoints !== null ? numFmt.format(s.totalPoints) : "—"}
            </p>
          </div>

          <div className="rounded-xl border border-border/70 bg-canvas/70 px-3 py-2.5">
            <p className="text-micro font-bold text-muted-foreground">
              {cards.exclusiveCaptain}
            </p>
            <p className="mt-0.5 flex items-baseline gap-1 truncate text-sm font-extrabold text-navy">
              <bdi dir="ltr" className="truncate">
                {s.captainName ?? "—"}
              </bdi>
              {s.captainPoints !== null ? (
                <bdi
                  dir="ltr"
                  className="shrink-0 text-xs font-bold text-pitch-strong tabular-nums"
                >
                  ({s.captainPoints})
                </bdi>
              ) : null}
            </p>
          </div>

          <div className="rounded-xl border border-border/70 bg-canvas/70 px-3 py-2.5">
            <p className="text-micro font-bold text-muted-foreground">
              {s.privacyShield
                ? cards.exclusivePrivacyProtected
                : cards.exclusiveOverallRank}
            </p>
            {s.privacyShield ? (
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-muted-foreground">
                <ShieldCheck aria-hidden="true" className="size-3.5 text-pitch-strong" />
                <span>—</span>
              </p>
            ) : (() => {
              const compactRank =
                s.overallRankCompact ??
                (s.overallRank != null
                  ? formatExclusiveCompactRank(s.overallRank)
                  : null);
              if (!compactRank) {
                return (
                  <p
                    dir="ltr"
                    className="mt-0.5 font-heading text-xl font-black text-navy tabular-nums"
                  >
                    —
                  </p>
                );
              }
              const isGreen = s.rankArrow === "up";
              const isRed = s.rankArrow === "down";
              return (
                <div
                  dir="ltr"
                  className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"
                >
                  <span className="font-heading text-xl font-black text-navy tabular-nums">
                    {compactRank}
                  </span>
                  {s.rankDeltaCompact && (isGreen || isRed) ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 text-micro leading-none font-extrabold tabular-nums",
                        isGreen ? "text-pitch-strong" : "text-danger"
                      )}
                    >
                      {isGreen ? (
                        <ArrowUp aria-hidden="true" className="size-3 shrink-0" />
                      ) : (
                        <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
                      )}
                      <span>{s.rankDeltaCompact}</span>
                    </span>
                  ) : null}
                </div>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-canvas/45 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-muted-foreground">
              {cards.exclusiveTransfers}:
            </span>
            {s.transfersSummary.length === 0 ? (
              <span className="font-semibold text-navy">
                {cards.exclusiveNoTransfers}
              </span>
            ) : (
              s.transfersSummary.map((t, idx) => (
                <span
                  key={`${t.outName}-${t.inName}-${idx}`}
                  dir="ltr"
                  className="rounded-lg border border-border/80 bg-white px-2 py-0.5 text-micro font-bold text-navy"
                >
                  {t.outName} → {t.inName}
                </span>
              ))
            )}
          </div>
          {s.activeChip ? (
            <span
              dir="ltr"
              className="rounded-full bg-navy px-2.5 py-0.5 text-micro font-extrabold text-pitch"
            >
              {s.activeChip}
            </span>
          ) : null}
        </div>

        <div className="border-t border-border/60 p-3 sm:hidden">
          <Link
            href={localePath(locale, s.href)}
            className="btn-tactile-pitch inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold"
          >
            <span>{cards.exclusiveOpenPitch}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
          </Link>
        </div>
      </section>
    );
  }

  if (block.mode === "all_time_consensus" && block.consensus) {
    const c = block.consensus;
    const sections = [
      { title: cards.exclusiveMostCaptained, list: c.mostCaptained },
      { title: cards.exclusiveMostSelected, list: c.mostSelected },
      { title: cards.exclusiveMostIn, list: c.mostTransferredIn },
      { title: cards.exclusiveMostOut, list: c.mostTransferredOut },
    ].filter((sec) => sec.list.length > 0);
    return (
      <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
        <header className="flex items-center justify-between gap-2 bg-navy px-3.5 py-3 text-white sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Crown aria-hidden="true" className="size-4 shrink-0 text-gold" />
            <div className="min-w-0">
              <h3 className="truncate font-sans text-xs font-extrabold sm:text-sm">
                {format(cards.exclusiveConsensusTitle, {
                  gw: block.gwId ?? 1,
                })}
              </h3>
              <p className="text-micro text-white/75">
                {format(cards.exclusiveManagersCount, {
                  count: c.managersCount,
                })}
              </p>
            </div>
          </div>
          <Link
            href={localePath(locale, block.exploreHref)}
            className="hidden h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover sm:inline-flex"
          >
            <span>{cards.exclusiveExploreAll}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
          </Link>
        </header>

        <div className="grid grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-2">
          {sections.map((sec) => (
            <div
              key={sec.title}
              className="rounded-xl border border-border/75 bg-canvas/55 p-3"
            >
              <p className="mb-2 text-micro font-extrabold text-muted-foreground">
                {sec.title}
              </p>
              <div className="space-y-1.5">
                {sec.list.map((item) => (
                  <div
                    key={`${sec.title}-${item.webName}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <TeamBadge
                        code={item.teamCode}
                        shortName={item.webName}
                        className="size-5 shrink-0"
                      />
                      <span dir="ltr" className="truncate font-bold text-navy">
                        {item.webName}
                      </span>
                    </div>
                    <span
                      dir="ltr"
                      className="shrink-0 font-heading text-xs font-black text-pitch-strong tabular-nums"
                    >
                      {item.percent}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {c.chipsUsage.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-canvas/45 px-3.5 py-2.5">
            <span className="text-micro font-bold text-muted-foreground">
              {cards.exclusiveChipsTitle}:
            </span>
            {c.chipsUsage.map((chip) => (
              <span
                key={chip.chip}
                dir="ltr"
                className="rounded-lg border border-border/80 bg-white px-2 py-0.5 text-micro font-extrabold text-navy tabular-nums"
              >
                {chip.chip} {chip.usedPercent}%
              </span>
            ))}
          </div>
        ) : null}

        <div className="border-t border-border/60 p-3 sm:hidden">
          <Link
            href={localePath(locale, block.exploreHref)}
            className="btn-tactile-pitch inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold"
          >
            <span>{cards.exclusiveExploreAll}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 bg-navy px-3.5 py-3 text-white sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Trophy aria-hidden="true" className="size-4 shrink-0 text-pitch" />
          <h3 className="truncate font-sans text-xs font-extrabold sm:text-sm">
            {format(cards.exclusiveBoardTitle, { gw: block.gwId ?? 1 })}
          </h3>
        </div>
        <Link
          href={localePath(locale, block.exploreHref)}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
        >
          <span>{cards.exclusiveExploreAll}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 rtl:rotate-180"
          />
        </Link>
      </header>
      <div className="grid grid-cols-1 divide-y divide-border/60 sm:grid-cols-2 sm:divide-y-0">
        {block.stars.map((s, sIdx) => {
          const name = locale === "ar" ? s.nameAr : s.nameEn;
          const totalStars = block.stars.length;
          const lastStarRow = totalStars - (totalStars % 2 === 0 ? 2 : 1);
          return (
            <Link
              key={s.slug}
              href={localePath(locale, s.href)}
              className={cn(
                "flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-canvas/70 sm:px-4",
                sIdx < lastStarRow ? "sm:border-b sm:border-border/60" : "",
                sIdx % 2 === 0 ? "sm:border-e sm:border-border/60" : ""
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <ExclusiveStarAvatar
                  photoUrl={s.photoUrl}
                  avatarKey={s.avatarKey}
                  alt={name}
                  shape="circle"
                  className="size-9 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                    {name}
                  </p>
                  <p className="truncate text-micro text-muted-foreground">
                    {s.captainName ? (
                      <>
                        {cards.exclusiveCaptain}:{" "}
                        <bdi dir="ltr" className="font-bold text-navy">
                          {s.captainName}
                        </bdi>
                      </>
                    ) : (
                      cards.exclusiveSpotlightTitle
                    )}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {(() => {
                  const compactRank = s.privacyShield
                    ? null
                    : (s.overallRankCompact ??
                      (s.overallRank != null
                        ? formatExclusiveCompactRank(s.overallRank)
                        : null));
                  if (!compactRank) return null;
                  return (
                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-0.5 rounded-lg bg-canvas px-2 py-1 font-heading text-xs font-black text-navy tabular-nums"
                    >
                      <span>{compactRank}</span>
                      {s.rankArrow === "up" ? (
                        <ArrowUp
                          aria-hidden="true"
                          className="size-3 shrink-0 text-pitch-strong"
                        />
                      ) : s.rankArrow === "down" ? (
                        <ArrowDown
                          aria-hidden="true"
                          className="size-3 shrink-0 text-danger"
                        />
                      ) : null}
                    </span>
                  );
                })()}
                <span
                  dir="ltr"
                  className="rounded-lg bg-pitch/15 px-2.5 py-1 font-heading text-sm font-black text-navy tabular-nums"
                >
                  {s.gwPoints ?? 0}
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 text-muted-foreground rtl:rotate-180"
                />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// ── 13. Fixtures Summary Card ───────────────────────────────────────────────

function FixturesSummaryCard({
  block,
  locale,
}: {
  block: AskFixturesSummaryBlock;
  locale: Locale;
}) {
  const cards = getDictionary(locale).ask.cards;
  const intlTag = locale === "ar" ? "ar-EG" : "en-GB";
  const dateFmt = new Intl.DateTimeFormat(intlTag, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const timeFmt = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const formattedDeadline = block.deadlineIso
    ? (() => {
        try {
          return dateFmt.format(new Date(block.deadlineIso));
        } catch {
          return null;
        }
      })()
    : null;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 bg-navy px-3.5 py-3 text-white sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-pitch" />
          <div className="min-w-0">
            <h3 className="truncate font-sans text-xs font-extrabold sm:text-sm">
              {block.focusClubShort
                ? format(cards.fixturesClubTitle, {
                    club: block.focusClubShort,
                  })
                : format(cards.fixturesTitle, { gw: block.gwId })}
            </h3>
            {formattedDeadline ? (
              <p className="truncate text-micro text-white/75">
                {cards.fixturesDeadlineLabel}: {formattedDeadline}
              </p>
            ) : null}
          </div>
        </div>
        <Link
          href={localePath(locale, block.fixturesHref)}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
        >
          <span>{cards.fixturesOpenAll}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 rtl:rotate-180"
          />
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:p-3.5">
        {block.fixtures.slice(0, 10).map((f) => {
          const isLive = f.started && !f.finished;
          const focusDiff =
            block.focusClubShort === f.awayShort ? f.awayFdr : f.homeFdr;
          const pillColour =
            block.focusClubShort && isDifficulty(focusDiff)
              ? fdrColour(focusDiff)
              : null;
          const pillInk =
            block.focusClubShort && isDifficulty(focusDiff)
              ? fdrInk(focusDiff)
              : null;

          const centerText = f.kickoffIso
            ? timeFmt.format(new Date(f.kickoffIso))
            : f.gwId
              ? format(cards.gwShort, { gw: f.gwId })
              : "—";

          return (
            <div
              key={f.id}
              dir="ltr"
              className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-border/75 bg-canvas/55 px-3 py-2"
            >
              <div className="flex min-w-0 items-center justify-end gap-1.5">
                <span className="truncate text-xs font-extrabold text-navy">
                  {f.homeShort}
                </span>
                <TeamBadge
                  code={f.homeCode}
                  shortName={f.homeShort}
                  className="size-5 shrink-0"
                />
              </div>

              <div className="shrink-0 text-center">
                {f.started || f.finished ? (
                  <div className="flex flex-col items-center">
                    <span className="rounded-lg bg-navy px-2 py-0.5 font-heading text-xs font-black text-white tabular-nums">
                      {f.homeScore ?? 0} - {f.awayScore ?? 0}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 text-micro font-extrabold",
                        isLive ? "text-pitch-strong" : "text-muted-foreground"
                      )}
                    >
                      {isLive ? cards.fixturesStatusLive : cards.fixturesStatusFt}
                    </span>
                  </div>
                ) : pillColour && pillInk ? (
                  <span
                    className="inline-flex min-w-12 items-center justify-center rounded-md border border-black/10 px-2 py-1 text-micro font-extrabold whitespace-nowrap tabular-nums"
                    style={{
                      backgroundColor: `var(${pillColour})`,
                      color: `var(${pillInk})`,
                    }}
                  >
                    {centerText}
                  </span>
                ) : (
                  <span className="inline-flex min-w-12 items-center justify-center rounded-md border border-border/80 bg-white px-2 py-1 text-micro font-extrabold text-navy whitespace-nowrap tabular-nums">
                    {centerText}
                  </span>
                )}
              </div>

              <div className="flex min-w-0 items-center gap-1.5">
                <TeamBadge
                  code={f.awayCode}
                  shortName={f.awayShort}
                  className="size-5 shrink-0"
                />
                <span className="truncate text-xs font-extrabold text-navy">
                  {f.awayShort}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── 14. Dream Team Card ─────────────────────────────────────────────────────

function DreamTeamCard({
  block,
  locale,
}: {
  block: AskDreamTeamBlock;
  locale: Locale;
}) {
  const cards = getDictionary(locale).ask.cards;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="bg-navy px-3.5 py-3 text-white sm:px-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Trophy aria-hidden="true" className="size-4 shrink-0 text-gold" />
            <h3 className="truncate font-sans text-xs font-extrabold sm:text-sm">
              {block.mode === "overall"
                ? cards.dreamTeamSeasonTitle
                : format(cards.dreamTeamGwTitle, { gw: block.gwId ?? 1 })}
            </h3>
            <span
              dir="ltr"
              className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-micro font-extrabold text-white tabular-nums"
            >
              {block.formation}
            </span>
          </div>

          <Link
            href={localePath(locale, block.dreamTeamHref)}
            className="hidden h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover sm:inline-flex"
          >
            <span>{cards.dreamTeamOpenAll}</span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
          </Link>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-micro text-white/80 tabular-nums">
          <span className="font-extrabold text-pitch">
            {format(cards.dreamTeamTotalPts, { pts: block.totalPoints })}
          </span>
          {block.averageGwScore !== null ? (
            <>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span>
                {format(cards.dreamTeamAvgLabel, { pts: block.averageGwScore })}
              </span>
            </>
          ) : null}
          {block.highestGwScore !== null ? (
            <>
              <span aria-hidden="true" className="opacity-45">
                ·
              </span>
              <span>
                {format(cards.dreamTeamHighLabel, { pts: block.highestGwScore })}
              </span>
            </>
          ) : null}
          {block.isProvisional ? (
            <span className="rounded-full bg-gold/20 px-2 py-0.5 text-micro font-bold text-gold">
              {cards.dreamTeamProvisional}
            </span>
          ) : null}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-4 sm:p-3.5">
        {block.players.map((p) => (
          <div
            key={p.id}
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2",
              p.isTopPlayer
                ? "border-gold/70 bg-gold/10"
                : "border-border/75 bg-canvas/50"
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <PlayerImage
                code={p.code}
                alt={p.webName}
                size={110}
                className="h-9 w-7 shrink-0 rounded-md object-cover object-top"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold text-navy">
                  <bdi dir="ltr">{p.webName}</bdi>
                </p>
                <p className="truncate text-micro text-muted-foreground">
                  <bdi dir="ltr">{p.teamShort}</bdi> ·{" "}
                  {positionLabel(p.positionId, cards)}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end">
              <span
                dir="ltr"
                className="font-heading text-sm font-black text-navy tabular-nums"
              >
                {p.points}
              </span>
              {p.isTopPlayer ? (
                <Crown
                  aria-label={cards.dreamTeamTopPlayer}
                  className="size-3.5 text-gold"
                />
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-border/60 p-3 sm:hidden">
        <Link
          href={localePath(locale, block.dreamTeamHref)}
          className="btn-tactile-pitch inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold"
        >
          <span>{cards.dreamTeamOpenAll}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 rtl:rotate-180"
          />
        </Link>
      </div>
    </section>
  );
}

// ── 15. Site Guide, FDR Swings & Custom Q&A Card ────────────────────────────

function FdrSwingList({
  rows,
  heading,
  tone,
  avgLabel,
}: {
  rows: AskFdrSwingRow[];
  heading: string;
  tone: "easy" | "hard";
  avgLabel: string;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            "size-2 rounded-full",
            tone === "easy" ? "bg-pitch-strong" : "bg-destructive"
          )}
        />
        <p
          className={cn(
            "text-micro font-extrabold",
            tone === "easy" ? "text-pitch-strong" : "text-destructive"
          )}
        >
          {heading}
        </p>
      </div>

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={`${tone}-${row.teamShort}`}
            className="rounded-xl border border-border/75 bg-canvas/55 p-2.5"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <TeamBadge
                  code={row.teamCode}
                  shortName={row.teamShort}
                  className="size-5 shrink-0"
                />
                <span
                  dir="ltr"
                  className="truncate text-xs font-extrabold text-navy"
                >
                  {row.teamName}
                </span>
              </div>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-micro font-extrabold tabular-nums",
                  tone === "easy"
                    ? "bg-pitch-soft text-pitch-strong"
                    : "bg-destructive/12 text-destructive"
                )}
              >
                <span>{avgLabel}</span>
                <bdi dir="ltr">{row.avgDifficulty.toFixed(2)}</bdi>
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {row.fixtures.slice(0, 5).map((fx, fIdx) => {
                // i18n-exempt: official FPL venue code H/A
                const suf = fx.isBlank ? "-" : fx.isHome ? "H" : "A";
                return (
                  <FdrChip
                    key={`${row.teamShort}-sw-${fx.gwId}-${fIdx}`}
                    opponent={fx.opponentShort}
                    suffix={suf}
                    difficulty={fx.isBlank ? null : fx.fdr}
                    label={`${fx.opponentShort} (${suf})`}
                    className="w-full min-w-0 px-0.5 sm:min-w-0 sm:px-1"
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SiteGuideCard({
  block,
  locale,
}: {
  block: AskSiteGuideBlock;
  locale: Locale;
}) {
  const cards = getDictionary(locale).ask.cards;
  const title = locale === "ar" ? block.titleAr : block.titleEn;
  const highlights = locale === "ar" ? block.highlightsAr : block.highlightsEn;
  const easyFdr = (block.fdrRows ?? []).filter((r) => r.tier === "easy");
  const hardFdr = (block.fdrRows ?? []).filter((r) => r.tier === "hard");
  const hasFdrRows = easyFdr.length > 0 || hardFdr.length > 0;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {title}
          </h3>
        </div>
        <span className="shrink-0 whitespace-nowrap rounded-full bg-navy/8 px-2.5 py-0.5 text-micro font-bold text-navy">
          {cards.siteGuideBadge}
        </span>
      </header>

      <div className="space-y-3.5 p-3.5 sm:p-4">
        {hasFdrRows ? (
          <div className="space-y-4">
            <FdrSwingList
              rows={easyFdr}
              heading={cards.fdrEasiestHeading}
              tone="easy"
              avgLabel={cards.fdrAvgLabel}
            />
            <FdrSwingList
              rows={hardFdr}
              heading={cards.fdrHardestHeading}
              tone="hard"
              avgLabel={cards.fdrAvgLabel}
            />
          </div>
        ) : highlights.length > 0 ? (
          <ul className="space-y-2.5">
            {highlights.map((item, idx) => (
              <li
                key={`${idx}-${item.slice(0, 20)}`}
                className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700"
              >
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-pitch-strong"
                />
                <AskMarkdown
                  content={item}
                  locale={locale}
                  className="min-w-0 flex-1 space-y-0 text-xs leading-relaxed text-slate-700 sm:text-xs sm:leading-relaxed"
                />
              </li>
            ))}
          </ul>
        ) : null}

        {block.actions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {block.actions.map((action, idx) => (
              <Link
                key={`${action.href}-${idx}`}
                href={localePath(locale, action.href)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold transition-all active:translate-y-px",
                  action.primary
                    ? "btn-tactile-pitch"
                    : "border border-border bg-canvas text-navy hover:bg-navy/5"
                )}
              >
                <span>{locale === "ar" ? action.labelAr : action.labelEn}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 rtl:rotate-180"
                />
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

// ── 16. Double & Blank Gameweeks Radar Card ─────────────────────────────────

function SpecialGwsCard({
  block,
  locale,
}: {
  block: AskSpecialGwsBlock;
  locale: Locale;
}) {
  const c = getDictionary(locale).ask.cards;

  return (
    <section className="ask-card-surface ask-card-enter overflow-hidden rounded-2xl">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-canvas/85 px-3.5 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
          />
          <h3 className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm">
            {format(c.specialGwsTitle, { from: block.fromGw, to: block.toGw })}
          </h3>
        </div>
        <Link
          href={localePath(locale, block.plannerHref)}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
        >
          <span>{c.specialGwsOpenPlanner}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 rtl:rotate-180"
          />
        </Link>
      </header>

      <div className="p-3 sm:p-3.5">
        {block.items.length === 0 ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-pitch-strong/25 bg-pitch-soft/30 p-3">
            <CheckCircle2
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-pitch-strong"
            />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-extrabold text-navy">
                {c.specialGwsNoneTitle}
              </p>
              <p className="text-micro font-medium leading-relaxed text-slate-700">
                {format(c.specialGwsNoneBody, {
                  from: block.fromGw,
                  to: block.toGw,
                })}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {block.items.map((item) => {
              const kindLabel =
                item.kind === "mixed"
                  ? c.specialGwsKindMixed
                  : item.kind === "dgw"
                    ? c.specialGwsKindDgw
                    : c.specialGwsKindBgw;
              const itemNote = locale === "ar" ? item.noteAr : item.noteEn;
              return (
                <div
                  key={`${item.gwId}-${item.isProjected ? "proj" : "off"}`}
                  className={cn(
                    "rounded-xl border p-3",
                    item.isProjected
                      ? "border-dashed border-gold-strong/45 bg-gold/8"
                      : "border-border/80 bg-white"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md bg-navy px-2 py-0.5 font-heading text-micro font-black text-white tabular-nums">
                        <CalendarDays aria-hidden="true" className="size-3" />
                        <span>{format(c.specialGwsGwBadge, { gw: item.gwId })}</span>
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-micro font-extrabold",
                          item.kind === "dgw"
                            ? "bg-pitch-soft text-pitch-strong"
                            : item.kind === "bgw"
                              ? "bg-destructive/12 text-destructive"
                              : "bg-gold/25 text-navy"
                        )}
                      >
                        {kindLabel}
                      </span>
                      {item.isProjected ? (
                        <span className="rounded-full border border-dashed border-gold-strong/50 bg-white/85 px-2 py-0.5 text-micro font-extrabold text-gold-strong tabular-nums">
                          {format(c.specialGwsProjectedBadge, {
                            pct: item.probabilityPct ?? 60,
                          })}
                        </span>
                      ) : (
                        <span className="rounded-full bg-pitch/20 px-2 py-0.5 text-micro font-extrabold text-pitch-strong">
                          {c.specialGwsConfirmedBadge}
                        </span>
                      )}
                    </div>
                    {item.chipHint ? (
                      <span className="rounded-full bg-navy/8 px-2 py-0.5 text-micro font-extrabold text-navy">
                        {format(c.specialGwsChipHint, { chip: item.chipHint })}
                      </span>
                    ) : null}
                  </div>
                  {itemNote ? (
                    <p
                      dir="auto"
                      className="mt-1.5 text-micro font-semibold text-slate-700"
                    >
                      {itemNote}
                    </p>
                  ) : null}

                  {item.dgwClubs.length > 0 ? (
                    <div className="mt-2">
                      <p className="mb-1 text-micro font-bold text-pitch-strong">
                        {format(c.specialGwsDgwClubsLabel, {
                          count: item.dgwClubs.length,
                        })}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {item.dgwClubs.map((club) => (
                          <span
                            key={`dgw-${item.gwId}-${club.teamId}`}
                            className="inline-flex items-center gap-1 rounded-md border border-pitch-strong/25 bg-pitch-soft/35 px-1.5 py-0.5 text-micro font-extrabold text-navy"
                          >
                            <TeamBadge
                              code={club.teamCode}
                              shortName={club.teamShort}
                              className="size-3.5 shrink-0"
                            />
                            <bdi dir="ltr">{club.teamShort}</bdi>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {item.bgwClubs.length > 0 ? (
                    <div className="mt-2">
                      <p className="mb-1 text-micro font-bold text-destructive">
                        {format(c.specialGwsBgwClubsLabel, {
                          count: item.bgwClubs.length,
                        })}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {item.bgwClubs.map((club) => (
                          <span
                            key={`bgw-${item.gwId}-${club.teamId}`}
                            className="inline-flex items-center gap-1 rounded-md border border-destructive/20 bg-destructive/8 px-1.5 py-0.5 text-micro font-extrabold text-destructive"
                          >
                            <TeamBadge
                              code={club.teamCode}
                              shortName={club.teamShort}
                              className="size-3.5 shrink-0"
                            />
                            <bdi dir="ltr">{club.teamShort}</bdi>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {block.linked ? (
                    <div className="mt-2 space-y-1 border-t border-border/60 pt-2 text-micro font-semibold">
                      {item.dgwClubs.length > 0 ? (
                        <p className="text-pitch-strong">
                          {item.ownedDgwPlayers.length > 0
                            ? format(c.specialGwsOwnedDgw, {
                                count: item.ownedDgwPlayers.length,
                                players: item.ownedDgwPlayers.join(", "),
                              })
                            : format(c.specialGwsOwnedZeroDgw, { gw: item.gwId })}
                        </p>
                      ) : null}
                      {item.bgwClubs.length > 0 ? (
                        <p
                          className={
                            item.ownedBgwPlayers.length > 0
                              ? "text-destructive"
                              : "text-slate-600"
                          }
                        >
                          {item.ownedBgwPlayers.length > 0
                            ? format(c.specialGwsOwnedBgw, {
                                count: item.ownedBgwPlayers.length,
                                players: item.ownedBgwPlayers.join(", "),
                              })
                            : format(c.specialGwsOwnedZeroBgw, { gw: item.gwId })}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

// ── Unified Block Renderer ──────────────────────────────────────────────────

export function AskUiBlockView({
  block,
  locale,
  onApplyManagerId,
}: {
  block: AskUiBlock;
  locale: Locale;
  onApplyManagerId: (managerId: number) => Promise<boolean>;
}) {
  switch (block.kind) {
    case "captaincy_grid":
      return <CaptaincyGridCard block={block} locale={locale} />;
    case "transfer_plan":
      return <TransferPlanCard block={block} locale={locale} />;
    case "player_compare":
      return <PlayerCompareCard block={block} locale={locale} />;
    case "scout_list":
      return <ScoutListCard block={block} locale={locale} />;
    case "lineup_audit":
      return <LineupAuditCard block={block} locale={locale} />;
    case "chip_strategy":
      return <ChipStrategyCard block={block} locale={locale} />;
    case "doctor_intel":
      return <DoctorIntelCard block={block} locale={locale} />;
    case "live_impact":
      return <LiveImpactCard block={block} locale={locale} />;
    case "price_outlook":
      return <PriceOutlookCard block={block} locale={locale} />;
    case "league_intel":
      return <LeagueIntelCard block={block} locale={locale} />;
    case "exclusive_snapshot":
      return <ExclusiveSnapshotCard block={block} locale={locale} />;
    case "fixtures_summary":
      return <FixturesSummaryCard block={block} locale={locale} />;
    case "special_gws":
      return <SpecialGwsCard block={block} locale={locale} />;
    case "dream_team_card":
      return <DreamTeamCard block={block} locale={locale} />;
    case "site_guide_card":
      return <SiteGuideCard block={block} locale={locale} />;
    case "link_fpl_prompt":
      return (
        <InlineLinkFplCard
          block={block}
          locale={locale}
          onApplyManagerId={onApplyManagerId}
        />
      );
  }
}
