"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Calculator,
  Clock,
  ImageDown,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
} from "lucide-react";
import { Container } from "@/components/container";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsDesktop } from "@/hooks/use-media-query";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { normalizeSearchToken } from "@/lib/player-names";
import type { PlayerBoardItem, PlayerHistoryItem } from "@/lib/player-types";
import {
  formatSignedTenthsPrice,
  formatTenthsPrice,
} from "@/lib/price-changes-engine";
import type {
  DoctorPriceVerdictKind,
  DoctorPriceVerdictReasonKey,
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  PriceChangesBoardData,
  PriceTacticalTag,
  SquadPlayerValueShield,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";
import {
  MarketMomentumGauge,
  ThreeNightSparkline,
  TonightSpotlightStrip,
  VelocityRaceChart,
} from "./price-charts";
import { PriceChangeCountdown } from "./price-countdown";
import { PriceHistoryPanel } from "./price-history-panel";
import { PriceOutGuardPanel } from "./price-out-guard";
import { PriceReplacementDialog } from "./price-replacement-dialog";
import {
  SquadValueShieldStrip,
  SquadValueShieldTab,
} from "./squad-value-shield";

const SavePriceCardDialog = dynamic(
  () =>
    import("./save-price-card-dialog").then((m) => m.SavePriceCardDialog),
  { ssr: false }
);

const PlayerDialog = dynamic(
  () =>
    import("@/components/players/player-dialog").then((m) => m.PlayerDialog),
  { ssr: false }
);

const PlayerCompareDialog = dynamic(
  () =>
    import("@/components/players/player-compare-dialog").then(
      (m) => m.PlayerCompareDialog
    ),
  { ssr: false }
);

type MainTab = "predictions" | "squad" | "history" | "budget";
type CategoryFilter =
  | "all"
  | "risers"
  | "fallers"
  | "squad"
  | "watchlist"
  | "locked";
type TimingFilter = "all" | "tonight" | "3days";
type SortKey =
  | "closest"
  | "risers"
  | "fallers"
  | "speed"
  | "xpts"
  | "price";

const WATCHLIST_STORAGE_KEY = "dfpl:price-watchlist:v1";
const GUEST_MANAGER_STORAGE_KEY = "dfpl:price-manager-id:v1";
const PAGE_BATCH = 36;

const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function formatCompactCount(n: number): string {
  if (Math.abs(n) >= 1000) return compactFmt.format(n);
  return String(Math.round(n));
}

function likelihoodLabel(
  likelihood: number,
  pct: number,
  copy: Dictionary["priceChanges"]
): string {
  if (likelihood >= 5 || pct >= 100) return copy.likelihoodRiseVery;
  if (likelihood === 4 || pct >= 94) return copy.likelihoodRiseLikely;
  if (likelihood === 3 || pct >= 55) return copy.likelihoodRiseWatch;
  if (likelihood <= -5 || pct <= -100) return copy.likelihoodFallVery;
  if (likelihood === -4 || pct <= -94) return copy.likelihoodFallLikely;
  if (likelihood === -3 || pct <= -55) return copy.likelihoodFallWatch;
  return copy.likelihoodStable;
}

function verdictMeta(
  verdict: DoctorPriceVerdictKind,
  copy: Dictionary["priceChanges"]
): { label: string; className: string } {
  switch (verdict) {
    case "smart_buy":
      return { label: copy.verdictSmartBuy, className: "pc-pill-rise" };
    case "bandwagon_trap":
      return { label: copy.verdictTrap, className: "pc-pill-gold" };
    case "hold_shield":
      return {
        label: copy.verdictHold,
        className: "border border-sky/30 bg-sky-soft text-sky-strong",
      };
    case "justified_sell":
      return { label: copy.verdictFairSell, className: "pc-pill-fall" };
    case "locked_watch":
      return { label: copy.verdictLocked, className: "pc-pill-lock" };
    default:
      return {
        label: copy.verdictNeutral,
        className: "border border-slate-200 bg-slate-100 text-slate-600",
      };
  }
}

function verdictReasonText(
  key: DoctorPriceVerdictReasonKey,
  copy: Dictionary["priceChanges"]
): string {
  switch (key) {
    case "strong_xpts_fixtures":
      return copy.reasonStrongXptsFixtures;
    case "high_xpts_momentum":
      return copy.reasonHighXptsMomentum;
    case "tough_fixtures_trap":
      return copy.reasonToughFixturesTrap;
    case "low_xpts_hype":
      return copy.reasonLowXptsHype;
    case "rotation_or_flag_trap":
      return copy.reasonRotationOrFlagTrap;
    case "due_haul_hold":
      return copy.reasonDueHaulHold;
    case "nailed_good_fixtures":
      return copy.reasonNailedGoodFixtures;
    case "injury_or_flag_sell":
      return copy.reasonInjuryOrFlagSell;
    case "cooling_tough_run":
      return copy.reasonCoolingToughRun;
    case "price_locked":
      return copy.reasonPriceLocked;
    default:
      return copy.reasonQuietMarket;
  }
}

function tacticalTagLabel(
  tag: PriceTacticalTag,
  copy: Dictionary["priceChanges"]
): string | null {
  switch (tag) {
    case "oop":
      return copy.tacticalOop;
    case "defcon":
      return copy.tacticalDefcon;
    case "due_haul":
      return copy.tacticalDueHaul;
    case "dropped_risk":
      return copy.tacticalDroppedRisk;
    default:
      return null;
  }
}

function formatShortDate(iso: string, locale: Locale): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date(ts));
}

function getTimingTag(
  player: PriceChangePlayerItem,
  copy: Dictionary["priceChanges"]
): { text: string; tone: string } | null {
  if (player.lockedUntilIso) {
    return { text: copy.verdictLocked, tone: "pc-pill-lock" };
  }
  const isRising = player.priceChangePercent >= 0;
  if (player.timingBucket === "tonight") {
    return {
      text: copy.nightTonight,
      tone: isRising ? "bg-pitch text-navy-deep" : "bg-danger text-white",
    };
  }
  if (player.timingBucket === "tomorrow") {
    return {
      text: copy.nightTomorrow,
      tone: isRising ? "pc-pill-rise" : "pc-pill-fall",
    };
  }
  if (player.timingBucket === "day2") {
    return {
      text: copy.nightDay2,
      tone: isRising ? "pc-pill-rise" : "pc-pill-fall",
    };
  }
  return null;
}

/**
 * Mobile & Tablet Lively Broadcast Momentum Card (`< lg`).
 */
const MobilePriceCard = memo(function MobilePriceCard({
  player,
  locale,
  copy,
  isWatched,
  squadEntry,
  onToggleWatch,
  onOpenDossier,
  onOpenBudgetCheck,
  onFindReplacement,
  onOpenCompare,
}: {
  player: PriceChangePlayerItem;
  locale: Locale;
  copy: Dictionary["priceChanges"];
  isWatched: boolean;
  squadEntry: SquadPlayerValueShield | undefined;
  onToggleWatch: (id: number) => void;
  onOpenDossier: (player: PriceChangePlayerItem) => void;
  onOpenBudgetCheck: (player: PriceChangePlayerItem) => void;
  onFindReplacement: (player: PriceChangePlayerItem) => void;
  onOpenCompare: (playerId: number) => void;
}) {
  const isLocked = Boolean(player.lockedUntilIso);
  const isRising = player.priceChangePercent >= 0;
  const absPct = Math.min(100, Math.abs(player.priceChangePercent));
  const vMeta = verdictMeta(player.verdict, copy);
  const timingTag = getTimingTag(player, copy);
  const tTag = tacticalTagLabel(player.tacticalTag, copy);
  const likeText = likelihoodLabel(
    player.tonightLikelihood,
    player.priceChangePercent,
    copy
  );

  return (
    <article
      className={cn(
        "pc-card-shell pc-card-cv flex flex-col justify-between rounded-2xl border bg-white p-3.5 shadow-xs",
        squadEntry?.shieldStatus === "danger_drop"
          ? "border-danger/40"
          : player.timingBucket === "tonight" && !isLocked
            ? isRising
              ? "border-pitch/55"
              : "border-danger/40"
            : "border-slate-200/80"
      )}
    >
      {/* Top Row: Portrait + Identity + Watch + Price */}
      <div className="flex items-start justify-between gap-2.5">
        <button
          type="button"
          onClick={() => onOpenDossier(player)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start"
        >
          <div className="relative size-[var(--pc-card-photo-size)] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <PlayerImage
              code={player.code}
              alt={player.webName}
              size={110}
              className="size-full object-cover object-top"
            />
            {player.status !== "a" ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute end-1 top-1 size-2.5 rounded-full ring-2 ring-white",
                  player.chanceOfPlaying !== null && player.chanceOfPlaying >= 75
                    ? "bg-status-doubtful"
                    : "bg-danger"
                )}
              />
            ) : null}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3
                dir="ltr"
                className="truncate text-sm font-extrabold text-navy"
              >
                {player.webName}
              </h3>
              {squadEntry ? (
                <span className="shrink-0 rounded-md bg-navy px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch">
                  {copy.filterMySquad}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <TeamBadge
                code={player.teamCode}
                shortName={player.teamShort}
                className="size-3.5"
              />
              <span
                dir="ltr"
                className="text-chip-gw font-bold text-slate-500"
              >
                {player.teamShort}
              </span>
              <PositionBadge
                positionId={player.positionId}
                label={player.positionShort}
              />
              <span
                dir="ltr"
                className="text-chip-gw font-semibold text-slate-400 tabular-nums"
              >
                {format(copy.ownShort, {
                  own: player.selectedByPercent.toFixed(1),
                })}
              </span>
            </div>
          </div>
        </button>

        {/* Price + Watch Star */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="text-end tabular-nums">
            <span dir="ltr" className="block text-sm font-extrabold text-navy">
              {formatTenthsPrice(player.nowCost)}
            </span>
            {player.costChangeEvent !== 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "text-chip-gw font-extrabold",
                  player.costChangeEvent > 0
                    ? "text-pitch-strong"
                    : "text-danger"
                )}
              >
                {format(copy.gwChangeTag, {
                  delta: formatSignedTenthsPrice(player.costChangeEvent),
                })}
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onToggleWatch(player.id)}
            aria-label={format(
              isWatched ? copy.watchRemoveAria : copy.watchAddAria,
              { name: player.webName }
            )}
            className={cn(
              "inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border transition-colors",
              isWatched
                ? "border-gold/50 bg-gold-soft text-gold-strong"
                : "border-slate-200 bg-slate-50 text-slate-400 hover:text-navy"
            )}
          >
            <Star
              aria-hidden="true"
              className={cn("size-4", isWatched && "fill-current")}
            />
          </button>
        </div>
      </div>

      {/* Live Progress Bar + 3-Night Sparkline */}
      <div className="mt-3 rounded-xl bg-slate-50/85 p-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              dir="ltr"
              className={cn(
                "text-sm font-extrabold tabular-nums",
                isLocked
                  ? "text-sky-strong"
                  : isRising
                    ? "text-pitch-strong"
                    : "text-danger"
              )}
            >
              {player.priceChangePercent > 0 ? "+" : ""}
              {player.priceChangePercent.toFixed(1)}%
            </span>
            {timingTag ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                  timingTag.tone
                )}
              >
                {timingTag.text}
              </span>
            ) : (
              <span className="text-chip-gw font-bold text-slate-500">
                {likeText}
              </span>
            )}
          </div>

          <ThreeNightSparkline
            currentPct={player.priceChangePercent}
            projections={player.projections}
            isLocked={isLocked}
          />
        </div>

        <div className="pc-progress-track pc-progress-track-lg">
          <div
            className={cn(
              isLocked
                ? "pc-progress-fill-lock"
                : isRising
                  ? "pc-progress-fill-rise"
                  : "pc-progress-fill-fall",
              absPct >= 85 && !isLocked && "pc-progress-shimmer"
            )}
            style={{ width: `${Math.max(4, absPct)}%` }}
          />
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-chip-gw font-bold text-slate-500 tabular-nums">
          {isLocked && player.lockedUntilIso ? (
            <span className="inline-flex items-center gap-1 text-sky-strong">
              <Lock aria-hidden="true" className="size-3" />
              {format(copy.lockedUntilLabel, {
                date: formatShortDate(player.lockedUntilIso, locale),
              })}
            </span>
          ) : (
            <>
              <span dir="ltr">
                {format(copy.chartPerHourShort, {
                  rate:
                    player.hourlyTransferRate > 0
                      ? `+${formatCompactCount(player.hourlyTransferRate)}`
                      : formatCompactCount(player.hourlyTransferRate),
                })}
              </span>
              {player.estimatedTransfersLeft !== null ? (
                <span className="text-navy">
                  {player.estimatedTransfersLeft === 0
                    ? copy.thresholdCrossed
                    : format(copy.estLeftShort, {
                        count: formatCompactCount(
                          player.estimatedTransfersLeft
                        ),
                      })}
                </span>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Squad 50% Cushion Notice (if owned) */}
      {squadEntry && squadEntry.shieldStatus !== "stable" ? (
        <div
          className={cn(
            "mt-2 flex items-center justify-between rounded-xl px-2.5 py-1.5 text-chip-gw font-extrabold",
            squadEntry.shieldStatus === "danger_drop"
              ? "pc-pill-fall"
              : squadEntry.shieldStatus === "profit_unlock"
                ? "pc-pill-gold"
                : "pc-pill-rise"
          )}
        >
          <span>
            {squadEntry.shieldStatus === "danger_drop"
              ? copy.shieldStatusDanger
              : squadEntry.shieldStatus === "cushion_safe"
                ? copy.shieldStatusCushion
                : squadEntry.shieldStatus === "profit_unlock"
                  ? copy.shieldStatusProfit
                  : copy.shieldStatusBuilding}
          </span>
          <span dir="ltr" className="tabular-nums">
            {copy.shieldColSell}: {formatTenthsPrice(squadEntry.sellingPrice)}
          </span>
        </div>
      ) : null}

      {/* Verdict + Next 3 FDR */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {player.verdict !== "neutral" ? (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                vMeta.className
              )}
            >
              {vMeta.label}
            </span>
          ) : null}
          <span
            dir="ltr"
            className="rounded-md bg-navy/8 px-1.5 py-0.5 text-chip-gw font-extrabold text-navy tabular-nums"
          >
            {format(copy.xptsShort, { pts: player.gwXpts.toFixed(1) })}
          </span>
          {tTag ? (
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-slate-600">
              {tTag}
            </span>
          ) : null}
        </div>

        <FixtureStrip
          fixtures={player.next3Fixtures}
          locale={locale}
          limit={3}
        />
      </div>

      {/* Bottom Action Bar */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2.5">
        <button
          type="button"
          onClick={() => onOpenBudgetCheck(player)}
          className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-xl bg-navy/5 px-2 text-chip-gw font-bold text-navy transition-colors hover:bg-navy hover:text-white"
        >
          <Calculator aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{copy.actionBudgetCheck}</span>
        </button>
        <button
          type="button"
          onClick={() => onFindReplacement(player)}
          className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-chip-gw font-bold text-navy transition-colors hover:bg-slate-50"
        >
          <TrendingUp aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{copy.actionReplacement}</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenCompare(player.id)}
          className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-chip-gw font-bold text-navy transition-colors hover:bg-slate-50"
        >
          <ArrowLeftRight aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{copy.actionCompare}</span>
        </button>
      </div>
    </article>
  );
});

/**
 * Desktop Live Broadcast Table Row (`lg+`).
 */
const DesktopPriceRow = memo(function DesktopPriceRow({
  player,
  locale,
  copy,
  isWatched,
  squadEntry,
  onToggleWatch,
  onOpenDossier,
  onOpenBudgetCheck,
  onFindReplacement,
  onOpenCompare,
}: {
  player: PriceChangePlayerItem;
  locale: Locale;
  copy: Dictionary["priceChanges"];
  isWatched: boolean;
  squadEntry: SquadPlayerValueShield | undefined;
  onToggleWatch: (id: number) => void;
  onOpenDossier: (player: PriceChangePlayerItem) => void;
  onOpenBudgetCheck: (player: PriceChangePlayerItem) => void;
  onFindReplacement: (player: PriceChangePlayerItem) => void;
  onOpenCompare: (playerId: number) => void;
}) {
  const isLocked = Boolean(player.lockedUntilIso);
  const isRising = player.priceChangePercent >= 0;
  const absPct = Math.min(100, Math.abs(player.priceChangePercent));
  const vMeta = verdictMeta(player.verdict, copy);
  const vReason = verdictReasonText(player.verdictReasonKey, copy);
  const timingTag = getTimingTag(player, copy);
  const tTag = tacticalTagLabel(player.tacticalTag, copy);

  return (
    <tr
      className={cn(
        "pc-row-cv border-b border-slate-100 transition-colors last:border-b-0 hover:bg-slate-50/85",
        squadEntry?.shieldStatus === "danger_drop" && "bg-pc-fall-bg/35"
      )}
    >
      {/* Player + Watch Star */}
      <td className="py-2.5 ps-3 pe-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleWatch(player.id)}
            aria-label={format(
              isWatched ? copy.watchRemoveAria : copy.watchAddAria,
              { name: player.webName }
            )}
            className={cn(
              "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
              isWatched
                ? "bg-gold-soft text-gold-strong"
                : "text-slate-300 hover:bg-slate-100 hover:text-navy"
            )}
          >
            <Star
              aria-hidden="true"
              className={cn("size-3.5", isWatched && "fill-current")}
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenDossier(player)}
            className="group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start"
          >
            <div className="relative size-[var(--pc-table-photo-size)] shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <PlayerImage
                code={player.code}
                alt={player.webName}
                size={110}
                className="size-full object-cover object-top"
              />
              {player.status !== "a" ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute end-0.5 top-0.5 size-2 rounded-full ring-1 ring-white",
                    player.chanceOfPlaying !== null &&
                      player.chanceOfPlaying >= 75
                      ? "bg-status-doubtful"
                      : "bg-danger"
                  )}
                />
              ) : null}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  dir="ltr"
                  className="truncate text-sm font-extrabold text-navy group-hover:text-pitch-strong"
                >
                  {player.webName}
                </span>
                {squadEntry ? (
                  <span
                    className={cn(
                      "shrink-0 rounded px-1.5 py-0.5 text-chip-gw font-extrabold",
                      squadEntry.shieldStatus === "danger_drop"
                        ? "pc-pill-fall"
                        : squadEntry.shieldStatus === "cushion_safe"
                          ? "pc-pill-rise"
                          : "bg-navy text-pitch"
                    )}
                  >
                    {squadEntry.shieldStatus === "danger_drop"
                      ? copy.shieldStatusDanger
                      : squadEntry.shieldStatus === "cushion_safe"
                        ? copy.shieldStatusCushion
                        : copy.filterMySquad}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <TeamBadge
                  code={player.teamCode}
                  shortName={player.teamShort}
                  className="size-3.5"
                />
                <span
                  dir="ltr"
                  className="text-chip-gw font-bold text-slate-500"
                >
                  {player.teamShort}
                </span>
                <PositionBadge
                  positionId={player.positionId}
                  label={player.positionShort}
                />
                <span
                  dir="ltr"
                  className="text-chip-gw font-semibold text-slate-400 tabular-nums"
                >
                  {player.selectedByPercent.toFixed(1)}%
                </span>
              </div>
            </div>
          </button>
        </div>
      </td>

      {/* Price & GW Change */}
      <td className="px-2 py-2.5 text-center tabular-nums">
        <span dir="ltr" className="block text-sm font-extrabold text-navy">
          {formatTenthsPrice(player.nowCost)}
        </span>
        {player.costChangeEvent !== 0 ? (
          <span
            dir="ltr"
            className={cn(
              "text-chip-gw font-extrabold",
              player.costChangeEvent > 0 ? "text-pitch-strong" : "text-danger"
            )}
          >
            {formatSignedTenthsPrice(player.costChangeEvent)}
          </span>
        ) : (
          <span dir="ltr" className="text-chip-gw font-semibold text-slate-400">
            {formatSignedTenthsPrice(player.costChangeStart)}
          </span>
        )}
      </td>

      {/* Live Progress Bar + % */}
      <td className="px-2.5 py-2.5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span
            dir="ltr"
            className={cn(
              "text-xs font-extrabold tabular-nums",
              isLocked
                ? "text-sky-strong"
                : isRising
                  ? "text-pitch-strong"
                  : "text-danger"
            )}
          >
            {player.priceChangePercent > 0 ? "+" : ""}
            {player.priceChangePercent.toFixed(1)}%
          </span>
          {timingTag ? (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                timingTag.tone
              )}
            >
              {timingTag.text}
            </span>
          ) : null}
        </div>
        <div className="pc-progress-track">
          <div
            className={cn(
              isLocked
                ? "pc-progress-fill-lock"
                : isRising
                  ? "pc-progress-fill-rise"
                  : "pc-progress-fill-fall",
              absPct >= 85 && !isLocked && "pc-progress-shimmer"
            )}
            style={{ width: `${Math.max(4, absPct)}%` }}
          />
        </div>
      </td>

      {/* Hourly Speed & Est. Transfers Left */}
      <td className="px-2 py-2.5 text-center tabular-nums">
        {isLocked && player.lockedUntilIso ? (
          <span className="pc-pill-lock inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-chip-gw font-bold">
            <Lock aria-hidden="true" className="size-3" />
            {formatShortDate(player.lockedUntilIso, locale)}
          </span>
        ) : (
          <>
            <span
              dir="ltr"
              className={cn(
                "block text-xs font-extrabold",
                player.hourlyTransferRate > 0
                  ? "text-pitch-strong"
                  : player.hourlyTransferRate < 0
                    ? "text-danger"
                    : "text-slate-400"
              )}
            >
              {format(copy.chartPerHourShort, {
                rate:
                  player.hourlyTransferRate > 0
                    ? `+${formatCompactCount(player.hourlyTransferRate)}`
                    : formatCompactCount(player.hourlyTransferRate),
              })}
            </span>
            {player.estimatedTransfersLeft !== null ? (
              <span className="block text-chip-gw font-semibold text-slate-500">
                {player.estimatedTransfersLeft === 0
                  ? copy.thresholdCrossed
                  : format(copy.estLeftShort, {
                      count: formatCompactCount(player.estimatedTransfersLeft),
                    })}
              </span>
            ) : null}
          </>
        )}
      </td>

      {/* 3-Night Trajectory Sparkline */}
      <td className="px-2 py-2.5">
        <div className="flex flex-col items-center gap-0.5">
          <ThreeNightSparkline
            currentPct={player.priceChangePercent}
            projections={player.projections}
            isLocked={isLocked}
          />
          <div
            dir="ltr"
            className="flex items-center gap-1.5 text-chip-gw font-bold text-slate-400 tabular-nums"
          >
            {player.projections.map((pr) => (
              <span
                key={pr.offset}
                className={cn(
                  Math.abs(pr.likelihood) >= 4 &&
                    (pr.likelihood > 0 ? "text-pitch-strong" : "text-danger")
                )}
              >
                {Math.round(pr.projectedPercent)}%
              </span>
            ))}
          </div>
        </div>
      </td>

      {/* Next 3 FDR */}
      <td className="px-2 py-2.5 text-center">
        <FixtureStrip
          fixtures={player.next3Fixtures}
          locale={locale}
          limit={3}
        />
      </td>

      {/* DoctorFPL Smart Verdict + xPts */}
      <td className="px-2 py-2.5">
        <div className="flex flex-col items-start gap-1">
          <div className="flex flex-wrap items-center gap-1">
            {player.verdict !== "neutral" ? (
              <span
                title={vReason}
                className={cn(
                  "rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                  vMeta.className
                )}
              >
                {vMeta.label}
              </span>
            ) : null}
            <span
              dir="ltr"
              className="rounded-md bg-navy/8 px-1.5 py-0.5 text-chip-gw font-extrabold text-navy tabular-nums"
            >
              {format(copy.xptsShort, { pts: player.gwXpts.toFixed(1) })}
            </span>
            {tTag ? (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-slate-600">
                {tTag}
              </span>
            ) : null}
          </div>
          {player.verdict !== "neutral" ? (
            <span className="line-clamp-1 text-chip-gw font-medium text-slate-500">
              {vReason}
            </span>
          ) : null}
        </div>
      </td>

      {/* Quick Tools */}
      <td className="py-2.5 ps-1 pe-3">
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => onOpenBudgetCheck(player)}
            title={copy.actionBudgetCheck}
            aria-label={copy.actionBudgetCheck}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-navy/15 bg-navy/5 text-navy transition-colors hover:bg-navy hover:text-white"
          >
            <Calculator aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onFindReplacement(player)}
            title={copy.actionReplacement}
            aria-label={copy.actionReplacement}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-navy/30 hover:text-navy"
          >
            <TrendingUp aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenCompare(player.id)}
            title={copy.actionCompare}
            aria-label={copy.actionCompare}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-navy/30 hover:text-navy"
          >
            <ArrowLeftRight aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
});

export function PriceChangesHub({
  locale,
  initialBoard,
  initialShield,
}: {
  locale: Locale;
  initialBoard: PriceChangesBoardData;
  initialShield: ManagerSquadPriceShield | null;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.priceChanges;
  const isDesktop = useIsDesktop();
  const [, startTransition] = useTransition();

  const [board, setBoard] = useState<PriceChangesBoardData>(initialBoard);
  const [refreshing, setRefreshing] = useState(false);

  // Squad Value Shield state (linked account or guest FPL ID)
  const [shield, setShield] = useState<ManagerSquadPriceShield | null>(
    initialShield
  );
  const [shieldLoading, setShieldLoading] = useState(false);
  const [shieldError, setShieldError] = useState<string | null>(null);

  // Active tab & filters
  const [activeTab, setActiveTab] = useState<MainTab>("predictions");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [timing, setTiming] = useState<TimingFilter>("all");
  const [positionId, setPositionId] = useState<number>(0);
  const [teamId, setTeamId] = useState<number>(0);
  const [sortBy, setSortBy] = useState<SortKey>("closest");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);

  // Watchlist persisted locally
  const [watchlist, setWatchlist] = useState<Set<number>>(() => new Set());

  // Budget Check (Price-Out Guard) selected IDs
  const [guardSellId, setGuardSellId] = useState<number | null>(null);
  const [guardBuyId, setGuardBuyId] = useState<number | null>(null);

  // Modals
  const [shareOpen, setShareOpen] = useState(false);
  const [replacementTarget, setReplacementTarget] = useState<{
    player: PriceChangePlayerItem;
    sellPriceTenths: number;
  } | null>(null);

  // Lazy-loaded full PlayerDialog & PlayerCompareDialog catalog
  const catalogCacheRef = useRef<PlayerBoardItem[] | null>(null);
  const [catalogPlayers, setCatalogPlayers] = useState<PlayerBoardItem[]>([]);
  const [dossierPlayer, setDossierPlayer] = useState<PlayerBoardItem | null>(
    null
  );
  const [dossierHistory, setDossierHistory] = useState<
    PlayerHistoryItem[] | null
  >(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSlotA, setCompareSlotA] = useState<number | null>(null);
  const [compareSlotB, setCompareSlotB] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Hydrate Watchlist & saved guest FPL ID once on mount
  useEffect(() => {
    try {
      const rawWatch = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
      if (rawWatch) {
        const parsed = JSON.parse(rawWatch) as unknown;
        if (Array.isArray(parsed)) {
          const clean = parsed.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n)
          );
          setWatchlist(new Set(clean));
        }
      }
    } catch {
      // Ignore storage errors
    }

    if (!initialShield) {
      try {
        const savedId = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
        if (savedId && /^\d+$/.test(savedId)) {
          void fetchManagerShield(Number(savedId), false);
        }
      } catch {
        // Ignore storage errors
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard `/` search shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        activeTab === "predictions" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTab]);

  // Silent 15-minute live auto-refresh while page is open
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/price-changes");
        if (!res.ok) return;
        const json = (await res.json()) as { data?: PriceChangesBoardData };
        if (json.data && Array.isArray(json.data.players)) {
          setBoard(json.data);
        }
      } catch {
        // Silent background refresh
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  const fetchManagerShield = useCallback(
    async (managerId: number, persistGuest = true) => {
      setShieldLoading(true);
      setShieldError(null);
      try {
        const res = await fetch(`/api/price-changes/squad?managerId=${managerId}`);
        if (!res.ok) {
          setShieldError(copy.shieldLoadError);
          return;
        }
        const json = (await res.json()) as { data?: ManagerSquadPriceShield };
        if (json.data) {
          setShield(json.data);
          if (persistGuest) {
            try {
              window.localStorage.setItem(
                GUEST_MANAGER_STORAGE_KEY,
                String(managerId)
              );
            } catch {
              // Ignore storage errors
            }
          }
        }
      } catch {
        setShieldError(copy.shieldLoadError);
      } finally {
        setShieldLoading(false);
      }
    },
    [copy.shieldLoadError]
  );

  const handleClearManager = useCallback(() => {
    setShield(null);
    setShieldError(null);
    try {
      window.localStorage.removeItem(GUEST_MANAGER_STORAGE_KEY);
    } catch {
      // Ignore
    }
    if (category === "squad") setCategory("all");
  }, [category]);

  const handleManualRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch("/api/price-changes?refresh=1");
      if (res.ok) {
        const json = (await res.json()) as { data?: PriceChangesBoardData };
        if (json.data && Array.isArray(json.data.players)) {
          setBoard(json.data);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const toggleWatch = useCallback((playerId: number) => {
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      try {
        window.localStorage.setItem(
          WATCHLIST_STORAGE_KEY,
          JSON.stringify([...next])
        );
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const ensureCatalogLoaded = useCallback(async (): Promise<PlayerBoardItem[]> => {
    if (catalogCacheRef.current) return catalogCacheRef.current;
    try {
      const res = await fetch("/api/price-changes/catalog");
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: PlayerBoardItem[] };
      const list = Array.isArray(json.data) ? json.data : [];
      catalogCacheRef.current = list;
      setCatalogPlayers(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const handleOpenDossier = useCallback(
    async (player: PriceChangePlayerItem) => {
      setDossierHistory(null);
      // Fast single-player lookup if full catalog isn't loaded yet
      if (catalogCacheRef.current) {
        const found =
          catalogCacheRef.current.find((p) => p.id === player.id) ?? null;
        if (found) setDossierPlayer(found);
      } else {
        try {
          const res = await fetch(
            `/api/price-changes/catalog?playerId=${player.id}`
          );
          if (res.ok) {
            const json = (await res.json()) as { data?: PlayerBoardItem };
            if (json.data) setDossierPlayer(json.data);
          }
        } catch {
          // Ignore
        }
      }

      try {
        const hRes = await fetch(`/api/players/${player.id}/history`);
        if (hRes.ok) {
          const hJson = (await hRes.json()) as { data?: PlayerHistoryItem[] };
          setDossierHistory(Array.isArray(hJson.data) ? hJson.data : []);
        } else {
          setDossierHistory([]);
        }
      } catch {
        setDossierHistory([]);
      }
    },
    []
  );

  const handleOpenCompare = useCallback(
    async (playerIdA: number, playerIdB?: number) => {
      await ensureCatalogLoaded();
      setCompareSlotA(playerIdA);
      setCompareSlotB(playerIdB ?? null);
      setCompareOpen(true);
    },
    [ensureCatalogLoaded]
  );

  const compareBenchmarks = useMemo(() => {
    let maxPoints = 1;
    let maxMinutes = 1;
    let maxBonus = 1;
    let maxSaves = 1;
    let maxCleanSheets = 1;
    for (const p of catalogPlayers) {
      if (p.totalPoints > maxPoints) maxPoints = p.totalPoints;
      if (p.minutes > maxMinutes) maxMinutes = p.minutes;
      if ((p.bonus ?? 0) > maxBonus) maxBonus = p.bonus ?? 0;
      if ((p.saves ?? 0) > maxSaves) maxSaves = p.saves ?? 0;
      if ((p.cleanSheets ?? 0) > maxCleanSheets) {
        maxCleanSheets = p.cleanSheets ?? 0;
      }
    }
    return { maxPoints, maxMinutes, maxBonus, maxSaves, maxCleanSheets };
  }, [catalogPlayers]);

  const comparePlayerA = useMemo(
    () =>
      compareSlotA !== null
        ? (catalogPlayers.find((p) => p.id === compareSlotA) ?? null)
        : null,
    [catalogPlayers, compareSlotA]
  );

  const comparePlayerB = useMemo(
    () =>
      compareSlotB !== null
        ? (catalogPlayers.find((p) => p.id === compareSlotB) ?? null)
        : null,
    [catalogPlayers, compareSlotB]
  );

  const playerById = useMemo(
    () => new Map(board.players.map((p) => [p.id, p])),
    [board.players]
  );

  const squadMap = useMemo(() => {
    const map = new Map<number, SquadPlayerValueShield>();
    if (!shield) return map;
    for (const sp of shield.players) {
      map.set(sp.playerId, sp);
    }
    return map;
  }, [shield]);

  const ownedIdSet = useMemo(() => new Set(squadMap.keys()), [squadMap]);

  const handleOpenBudgetCheckFromPlayer = useCallback(
    (player: PriceChangePlayerItem) => {
      if (squadMap.has(player.id) || player.priceChangePercent < 0) {
        setGuardSellId(player.id);
      } else {
        setGuardBuyId(player.id);
      }
      startTransition(() => setActiveTab("budget"));
    },
    [squadMap]
  );

  const handleFindReplacement = useCallback(
    (player: PriceChangePlayerItem, explicitSellPrice?: number) => {
      const owned = squadMap.get(player.id);
      const sellPrice =
        explicitSellPrice ?? owned?.sellingPrice ?? player.nowCost;
      setReplacementTarget({ player, sellPriceTenths: sellPrice });
    },
    [squadMap]
  );

  // Pre-indexed bilingual search haystack
  const searchIndex = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of board.players) {
      map.set(
        p.id,
        normalizeSearchToken(
          `${p.webName} ${p.fullName} ${p.webNameAr ?? ""} ${p.teamShort} ${p.teamName} ${p.teamNameAr ?? ""}`
        )
      );
    }
    return map;
  }, [board.players]);

  const filteredPlayers = useMemo(() => {
    const q = normalizeSearchToken(deferredSearch);
    const list = board.players.filter((p) => {
      if (category === "risers") {
        if (p.lockedUntilIso || p.priceChangePercent <= 0) return false;
      } else if (category === "fallers") {
        if (p.lockedUntilIso || p.priceChangePercent >= 0) return false;
      } else if (category === "squad") {
        if (!squadMap.has(p.id)) return false;
      } else if (category === "watchlist") {
        if (!watchlist.has(p.id)) return false;
      } else if (category === "locked") {
        if (!p.lockedUntilIso) return false;
      }

      if (timing === "tonight") {
        if (p.timingBucket !== "tonight") return false;
      } else if (timing === "3days") {
        if (
          p.timingBucket !== "tonight" &&
          p.timingBucket !== "tomorrow" &&
          p.timingBucket !== "day2"
        ) {
          return false;
        }
      }

      if (positionId !== 0 && p.positionId !== positionId) return false;
      if (teamId !== 0 && p.teamId !== teamId) return false;

      if (q) {
        const hay = searchIndex.get(p.id) ?? "";
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case "risers":
          return (
            b.priceChangePercent - a.priceChangePercent ||
            b.hourlyTransferRate - a.hourlyTransferRate
          );
        case "fallers":
          return (
            a.priceChangePercent - b.priceChangePercent ||
            a.hourlyTransferRate - b.hourlyTransferRate
          );
        case "speed":
          return (
            Math.abs(b.hourlyTransferRate) - Math.abs(a.hourlyTransferRate)
          );
        case "xpts":
          return b.gwXpts - a.gwXpts;
        case "price":
          return b.nowCost - a.nowCost;
        default: {
          if (category === "risers") {
            return (
              b.priceChangePercent - a.priceChangePercent ||
              b.hourlyTransferRate - a.hourlyTransferRate
            );
          }
          if (category === "fallers") {
            return (
              a.priceChangePercent - b.priceChangePercent ||
              a.hourlyTransferRate - b.hourlyTransferRate
            );
          }
          return (
            Math.abs(b.priceChangePercent) - Math.abs(a.priceChangePercent) ||
            Math.abs(b.hourlyTransferRate) - Math.abs(a.hourlyTransferRate)
          );
        }
      }
    });

    return sorted;
  }, [
    board.players,
    category,
    timing,
    positionId,
    teamId,
    deferredSearch,
    searchIndex,
    sortBy,
    squadMap,
    watchlist,
  ]);

  const hasActiveFilters =
    category !== "all" ||
    timing !== "all" ||
    positionId !== 0 ||
    teamId !== 0 ||
    searchQuery.trim().length > 0 ||
    sortBy !== "closest";

  const resetFilters = useCallback(() => {
    setCategory("all");
    setTiming("all");
    setPositionId(0);
    setTeamId(0);
    setSearchQuery("");
    setSortBy("closest");
    setVisibleCount(PAGE_BATCH);
  }, []);

  const visiblePlayers = filteredPlayers.slice(0, visibleCount);
  const remainingCount = Math.max(
    0,
    filteredPlayers.length - visiblePlayers.length
  );

  const replacementBudgetTenths = replacementTarget
    ? replacementTarget.sellPriceTenths +
      (shield ? shield.bankTenths : 5)
    : 0;

  return (
    <div className="min-h-screen bg-canvas pb-14">
      {/* ================================================================
          ZONE 1: COMPACT BROADCAST HERO ARENA
         ================================================================ */}
      <section className="bg-hero-arena text-white">
        <Container className="py-5 md:py-7">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            {/* Title + Live Pulse + Action CTAs */}
            <div className="min-w-0 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-sans text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  {copy.heroTitle}
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/15 px-2.5 py-0.5 text-chip-gw font-extrabold text-pitch">
                  <span
                    aria-hidden="true"
                    className="size-1.5 animate-pulse rounded-full bg-pitch"
                  />
                  {copy.liveCadencePill}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => startTransition(() => setActiveTab("budget"))}
                  className="btn-tactile-pitch h-9 rounded-xl px-3.5 text-xs font-extrabold"
                >
                  <Calculator aria-hidden="true" className="me-1.5 size-3.5" />
                  {copy.budgetCheckCta}
                </Button>

                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="btn-save-image inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white"
                >
                  <ImageDown aria-hidden="true" className="size-3.5 text-pitch" />
                  <span>{copy.saveImageAction}</span>
                </button>

                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={refreshing}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-bold text-white/90 transition-colors hover:bg-white/16 disabled:opacity-60"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn("size-3.5", refreshing && "animate-spin")}
                  />
                  <span>
                    {refreshing ? copy.refreshingAction : copy.refreshAction}
                  </span>
                </button>
              </div>
            </div>

            {/* Live Nightly Countdown */}
            <PriceChangeCountdown
              nextDeadlineIso={board.nextDeadlineIso}
              locale={locale}
            />
          </div>

          {/* 4 Interactive Market Pulse KPI Pills */}
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab("predictions");
                setCategory("risers");
                setTiming("all");
                setVisibleCount(PAGE_BATCH);
              }}
              className="pc-hero-stat group flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-start transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <span className="block truncate text-chip-gw font-semibold text-white/70">
                  {copy.statRisersTonight}
                </span>
                <span
                  dir="ltr"
                  className="mt-0.5 block font-heading text-2xl font-extrabold text-pitch tabular-nums"
                >
                  {board.summary.likelyRisersTonight}
                </span>
              </div>
              <ArrowUpRight
                aria-hidden="true"
                className="size-5 shrink-0 text-pitch/80 transition-transform group-hover:translate-x-0.5"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("predictions");
                setCategory("fallers");
                setTiming("all");
                setVisibleCount(PAGE_BATCH);
              }}
              className="pc-hero-stat group flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-start transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <span className="block truncate text-chip-gw font-semibold text-white/70">
                  {copy.statFallersTonight}
                </span>
                <span
                  dir="ltr"
                  className="mt-0.5 block font-heading text-2xl font-extrabold text-fdr-4 tabular-nums"
                >
                  {board.summary.likelyFallersTonight}
                </span>
              </div>
              <ArrowDownRight
                aria-hidden="true"
                className="size-5 shrink-0 text-fdr-4/85 transition-transform group-hover:translate-y-0.5"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("predictions");
                setCategory("locked");
                setTiming("all");
                setVisibleCount(PAGE_BATCH);
              }}
              className="pc-hero-stat group flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-start transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <span className="block truncate text-chip-gw font-semibold text-white/70">
                  {copy.statLockedCount}
                </span>
                <span
                  dir="ltr"
                  className="mt-0.5 block font-heading text-2xl font-extrabold text-sky-bright tabular-nums"
                >
                  {board.summary.lockedCount}
                </span>
              </div>
              <Lock
                aria-hidden="true"
                className="size-4.5 shrink-0 text-sky-bright/85"
              />
            </button>

            <button
              type="button"
              onClick={() => startTransition(() => setActiveTab("history"))}
              className="pc-hero-stat group flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-start transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <span className="block truncate text-chip-gw font-semibold text-white/70">
                  {format(copy.statMovedGw, { gw: board.activeGw })}
                </span>
                <span
                  dir="ltr"
                  className="mt-0.5 block font-heading text-2xl font-extrabold text-gold tabular-nums"
                >
                  {board.summary.movedThisGwCount}
                </span>
              </div>
              <Sparkles
                aria-hidden="true"
                className="size-4.5 shrink-0 text-gold/85"
              />
            </button>
          </div>
        </Container>
      </section>

      {/* ================================================================
          ZONE 2: PERSONALIZED SQUAD VALUE SHIELD + TACTILE 4-TAB DOCK
         ================================================================ */}
      <Container className="mt-5 space-y-5">
        <SquadValueShieldStrip
          locale={locale}
          shield={shield}
          loading={shieldLoading}
          error={shieldError}
          onLookupManagerId={(id) => void fetchManagerShield(id, true)}
          onClearManager={handleClearManager}
          onOpenMySquadTab={() => startTransition(() => setActiveTab("squad"))}
        />

        {/* Sticky Frosted 4-Tab Broadcast Dock */}
        <div
          role="tablist"
          aria-label={copy.tabsAria}
          className="live-tab-dock mx-auto flex w-full max-w-2xl items-center gap-1 rounded-2xl p-1.5"
        >
          {(
            [
              {
                key: "predictions",
                label: copy.tabPredictions,
                icon: TrendingUp,
                badge: null,
              },
              {
                key: "squad",
                label: copy.tabMySquad,
                icon: ShieldCheck,
                badge:
                  shield && shield.atRiskCount > 0 ? shield.atRiskCount : null,
              },
              {
                key: "history",
                label: copy.tabHistory,
                icon: Clock,
                badge: null,
              },
              {
                key: "budget",
                label: copy.tabBudgetCheck,
                icon: Calculator,
                badge: null,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => startTransition(() => setActiveTab(tab.key))}
                className={cn(
                  "flex min-h-10.5 flex-[1_1_auto] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-extrabold whitespace-nowrap transition-all sm:px-3.5 sm:text-sm",
                  active
                    ? "bg-navy text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-100/80 hover:text-navy"
                )}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0",
                    active ? "text-pitch" : "text-slate-400"
                  )}
                />
                <span>{tab.label}</span>
                {tab.badge !== null ? (
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-danger text-chip-gw font-extrabold text-white tabular-nums">
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* ================================================================
            TAB 1: LIVE PREDICTIONS + LIVELY CHARTS + FILTERABLE BOARD
           ================================================================ */}
        {activeTab === "predictions" ? (
          <div className="space-y-5">
            {/* Lively Market Pulse Charts (Momentum Gauge + Velocity Race + Tonight Spotlight) */}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
              <MarketMomentumGauge summary={board.summary} locale={locale} />
              <VelocityRaceChart
                players={board.players}
                locale={locale}
                onSelectPlayer={handleOpenDossier}
              />
            </div>

            <TonightSpotlightStrip
              players={board.players}
              locale={locale}
              onSelectPlayer={handleOpenDossier}
            />

            {/* Unified Broadcast Filter & Sort Bar */}
            <div className="space-y-3 rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-xs sm:p-4">
              {/* Row 1: Category Pills + Window Selector */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "all", label: copy.filterAll },
                      { key: "risers", label: copy.filterRisers },
                      { key: "fallers", label: copy.filterFallers },
                      {
                        key: "squad",
                        label: shield
                          ? `${copy.filterMySquad} (${shield.players.length})`
                          : copy.filterMySquad,
                      },
                      {
                        key: "watchlist",
                        label:
                          watchlist.size > 0
                            ? `${copy.filterWatchlist} (${watchlist.size})`
                            : copy.filterWatchlist,
                      },
                      {
                        key: "locked",
                        label: `${copy.filterLocked} (${board.summary.lockedCount})`,
                      },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => {
                        setCategory(cat.key);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-all",
                        category === cat.key
                          ? cat.key === "risers"
                            ? "bg-pitch text-navy-deep shadow-xs"
                            : cat.key === "fallers"
                              ? "bg-danger text-white shadow-xs"
                              : "bg-navy text-white shadow-xs"
                          : "bg-slate-100/85 text-slate-600 hover:bg-slate-200/70 hover:text-navy"
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Window Pills */}
                <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start lg:self-auto">
                  {(
                    [
                      { key: "all", label: copy.timingAll },
                      { key: "tonight", label: copy.timingTonight },
                      { key: "3days", label: copy.timingThreeDays },
                    ] as const
                  ).map((win) => (
                    <button
                      key={win.key}
                      type="button"
                      onClick={() => {
                        setTiming(win.key);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "h-7.5 cursor-pointer rounded-lg px-2.5 text-chip-gw font-extrabold transition-all",
                        timing === win.key
                          ? "bg-white text-navy shadow-xs"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {win.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 2: Search + Positions + Club + Sort + Reset */}
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                <div className="relative flex-1">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleCount(PAGE_BATCH);
                    }}
                    placeholder={copy.searchPlaceholder}
                    className="h-10 rounded-xl ps-9 text-sm"
                  />
                </div>

                {/* Position Segmented Pills (strictly single-row on mobile) */}
                <div className="flex flex-nowrap items-center gap-1 rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      { id: 0, label: copy.posAll },
                      { id: 1, label: copy.posGkp },
                      { id: 2, label: copy.posDef },
                      { id: 3, label: copy.posMid },
                      { id: 4, label: copy.posFwd },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => {
                        setPositionId(pos.id);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "h-8 flex-1 cursor-pointer rounded-lg px-2 text-chip-gw font-extrabold whitespace-nowrap transition-all sm:flex-none sm:px-2.5",
                        positionId === pos.id
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-600 hover:text-navy"
                      )}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>

                {/* Club + Sort + Reset */}
                <div className="flex flex-nowrap items-center gap-2">
                  <select
                    aria-label={copy.allClubs}
                    value={teamId}
                    onChange={(e) => {
                      setTeamId(Number(e.target.value));
                      setVisibleCount(PAGE_BATCH);
                    }}
                    className="h-10 min-w-0 flex-1 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-navy focus:border-navy focus:outline-none lg:w-32 lg:flex-none"
                  >
                    <option value={0}>{copy.allClubs}</option>
                    {board.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.shortName}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={copy.sortLabel}
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="h-10 min-w-0 flex-1 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-navy focus:border-navy focus:outline-none lg:w-40 lg:flex-none"
                  >
                    <option value="closest">{copy.sortClosest}</option>
                    <option value="risers">{copy.sortRisersFirst}</option>
                    <option value="fallers">{copy.sortFallersFirst}</option>
                    <option value="speed">{copy.sortSpeed}</option>
                    <option value="xpts">{copy.sortXpts}</option>
                    <option value="price">{copy.sortPrice}</option>
                  </select>

                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      title={copy.resetFilters}
                      aria-label={copy.resetFilters}
                      className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-navy"
                    >
                      <RotateCcw aria-hidden="true" className="size-3.5" />
                      <span className="hidden sm:inline">
                        {copy.resetFilters}
                      </span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between text-chip-gw font-semibold text-slate-500">
                <span>
                  {format(copy.showingCount, {
                    shown: visiblePlayers.length,
                    total: filteredPlayers.length,
                  })}
                </span>
              </div>
            </div>

            {/* Empty States */}
            {filteredPlayers.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-xs">
                <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-navy">
                  {category === "watchlist" ? (
                    <Star aria-hidden="true" className="size-6 text-gold-strong" />
                  ) : category === "squad" && !shield ? (
                    <ShieldCheck aria-hidden="true" className="size-6 text-pitch-strong" />
                  ) : (
                    <AlertTriangle aria-hidden="true" className="size-6 text-slate-400" />
                  )}
                </div>
                <h3 className="mt-3 font-sans text-base font-extrabold text-navy">
                  {category === "watchlist"
                    ? copy.emptyWatchlistTitle
                    : category === "squad" && !shield
                      ? copy.emptySquadPromptTitle
                      : copy.emptyFilteredTitle}
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground sm:text-sm">
                  {category === "watchlist"
                    ? copy.emptyWatchlistBody
                    : category === "squad" && !shield
                      ? copy.emptySquadPromptBody
                      : copy.emptyFilteredBody}
                </p>
                {hasActiveFilters && category !== "watchlist" ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={resetFilters}
                    className="btn-tactile-navy mt-4 h-9 rounded-xl px-4 text-xs font-bold"
                  >
                    {copy.resetFilters}
                  </Button>
                ) : null}
              </div>
            ) : isDesktop ? (
              /* Desktop Broadcast Table (zero horizontal scroll, zero duplicate DOM) */
              <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
                <table className="w-full table-fixed border-collapse text-start">
                  <thead>
                    <tr className="border-b border-slate-200 bg-navy text-chip-gw font-extrabold text-white/85 uppercase">
                      <th className="w-[24%] py-3 ps-4 pe-2 text-start">
                        {copy.colPlayer}
                      </th>
                      <th className="w-[8%] px-2 py-3 text-center">
                        {copy.colPrice}
                      </th>
                      <th className="w-[15%] px-2.5 py-3 text-start">
                        {copy.colProgress}
                      </th>
                      <th className="w-[10%] px-2 py-3 text-center">
                        {copy.colVelocity}
                      </th>
                      <th className="w-[11%] px-2 py-3 text-center">
                        {copy.colForecast}
                      </th>
                      <th className="w-[13%] px-2 py-3 text-center">
                        {copy.colFixtures}
                      </th>
                      <th className="w-[12%] px-2 py-3 text-start">
                        {copy.colVerdict}
                      </th>
                      <th className="w-[7%] py-3 ps-1 pe-3 text-end">
                        {copy.colActions}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePlayers.map((player) => (
                      <DesktopPriceRow
                        key={player.id}
                        player={player}
                        locale={locale}
                        copy={copy}
                        isWatched={watchlist.has(player.id)}
                        squadEntry={squadMap.get(player.id)}
                        onToggleWatch={toggleWatch}
                        onOpenDossier={handleOpenDossier}
                        onOpenBudgetCheck={handleOpenBudgetCheckFromPlayer}
                        onFindReplacement={handleFindReplacement}
                        onOpenCompare={handleOpenCompare}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Mobile & Tablet Lively Momentum Cards Grid */
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {visiblePlayers.map((player) => (
                  <MobilePriceCard
                    key={player.id}
                    player={player}
                    locale={locale}
                    copy={copy}
                    isWatched={watchlist.has(player.id)}
                    squadEntry={squadMap.get(player.id)}
                    onToggleWatch={toggleWatch}
                    onOpenDossier={handleOpenDossier}
                    onOpenBudgetCheck={handleOpenBudgetCheckFromPlayer}
                    onFindReplacement={handleFindReplacement}
                    onOpenCompare={handleOpenCompare}
                  />
                ))}
              </div>
            )}

            {/* Progressive Load More */}
            {remainingCount > 0 ? (
              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setVisibleCount((c) => c + PAGE_BATCH)}
                  className="h-10 rounded-xl border-slate-300 bg-white px-6 text-xs font-extrabold text-navy hover:bg-slate-50"
                >
                  {format(copy.loadMore, { remaining: remainingCount })}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ================================================================
            TAB 2: FULL 15-PLAYER MY SQUAD VALUE SHIELD
           ================================================================ */}
        {activeTab === "squad" ? (
          <SquadValueShieldTab
            locale={locale}
            shield={shield}
            playerById={playerById}
            onSelectPlayer={handleOpenDossier}
            onFindReplacement={(p, sellingPrice) =>
              handleFindReplacement(p, sellingPrice)
            }
            onOpenBudgetCheck={(sellId) => {
              setGuardSellId(sellId);
              startTransition(() => setActiveTab("budget"));
            }}
          />
        ) : null}

        {/* ================================================================
            TAB 3: NIGHTLY LOG, THIS GW CHANGES & SEASON MOVERS
           ================================================================ */}
        {activeTab === "history" ? (
          <PriceHistoryPanel
            locale={locale}
            activeGw={board.activeGw}
            players={board.players}
            playerById={playerById}
            historyEvents={board.historyEvents}
            historyDates={board.historyDates}
            onSelectPlayer={handleOpenDossier}
          />
        ) : null}

        {/* ================================================================
            TAB 4: INTERACTIVE 3-NIGHT PRICE-OUT GUARD (BUDGET CHECK)
           ================================================================ */}
        {activeTab === "budget" ? (
          <PriceOutGuardPanel
            locale={locale}
            players={board.players}
            deadlinesIso={board.deadlinesIso}
            shield={shield}
            sellPlayerId={guardSellId}
            buyPlayerId={guardBuyId}
            onChangeSellPlayerId={setGuardSellId}
            onChangeBuyPlayerId={setGuardBuyId}
          />
        ) : null}
      </Container>

      {/* ================================================================
          MODALS (In-page Replacement Finder, Share Card, Dossier, Compare)
         ================================================================ */}
      <PriceReplacementDialog
        open={replacementTarget !== null}
        targetPlayer={replacementTarget?.player ?? null}
        effectiveBudgetTenths={replacementBudgetTenths}
        referenceSellPriceTenths={
          replacementTarget?.sellPriceTenths ?? 0
        }
        allPlayers={board.players}
        ownedIds={ownedIdSet}
        locale={locale}
        onClose={() => setReplacementTarget(null)}
        onOpenDossier={handleOpenDossier}
        onOpenCompare={(a, b) => void handleOpenCompare(a, b)}
        onCheckBudget={(sellId, buyId) => {
          setGuardSellId(sellId);
          setGuardBuyId(buyId);
          startTransition(() => setActiveTab("budget"));
        }}
      />

      {shareOpen ? (
        <SavePriceCardDialog
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          locale={locale}
          activeGw={board.activeGw}
          players={board.players}
        />
      ) : null}

      {dossierPlayer ? (
        <PlayerDialog
          open={Boolean(dossierPlayer)}
          player={dossierPlayer}
          initialHistory={dossierHistory}
          teamFixtures={dossierPlayer.nextFixtures}
          inSquad={ownedIdSet.has(dossierPlayer.id)}
          locale={locale}
          onClose={() => {
            setDossierPlayer(null);
            setDossierHistory(null);
          }}
          onFindReplacements={(p) => {
            setDossierPlayer(null);
            const pcItem = playerById.get(p.id);
            if (pcItem) handleFindReplacement(pcItem);
          }}
          onComparePlayer={(pid) => {
            setDossierPlayer(null);
            void handleOpenCompare(pid);
          }}
        />
      ) : null}

      {compareOpen && catalogPlayers.length > 0 ? (
        <PlayerCompareDialog
          open={compareOpen}
          onOpenChange={(next) => setCompareOpen(next)}
          rows={catalogPlayers}
          playerA={comparePlayerA}
          playerB={comparePlayerB}
          benchmarks={compareBenchmarks}
          locale={locale}
          onSelectSlotA={(id) => setCompareSlotA(id)}
          onSelectSlotB={(id) => setCompareSlotB(id)}
        />
      ) : null}
    </div>
  );
}
