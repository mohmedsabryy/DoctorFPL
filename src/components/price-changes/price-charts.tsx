"use client";

import { memo, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  ExternalLink,
  Lock,
  TrendingUp,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import type {
  DoctorPriceVerdictReasonKey,
  PriceChangePlayerItem,
  PriceChangesMarketSummary,
  PriceNightProjection,
  SquadPlayerValueShield,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";

const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const intFmt = new Intl.NumberFormat("en-US");

export function formatCompactSigned(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 1000) return `${sign}${compactFmt.format(abs)}`;
  return `${sign}${Math.round(abs)}`;
}

function formatShortDate(iso: string, locale: Locale): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date(ts));
}

function reasonCopy(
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

/**
 * Compact inline 3-Day Trajectory Sparkline inside every table row
 * (`Now -> Tonight -> Tomorrow -> +2d`) with a subtle dashed 100% target line.
 */
export const ThreeNightSparkline = memo(function ThreeNightSparkline({
  currentPct,
  projections,
  isLocked,
}: {
  currentPct: number;
  projections: ReadonlyArray<PriceNightProjection>;
  isLocked: boolean;
}) {
  const isRising = currentPct >= 0;
  const pts = [
    Math.abs(currentPct),
    Math.abs(projections[0]?.projectedPercent ?? currentPct),
    Math.abs(projections[1]?.projectedPercent ?? currentPct),
    Math.abs(projections[2]?.projectedPercent ?? currentPct),
  ];

  const maxVal = Math.max(105, ...pts);
  const w = 72;
  const h = 26;
  const padX = 5;
  const padY = 4;
  const usableW = w - padX * 2;
  const usableH = h - padY * 2;

  const yFor = (val: number) =>
    padY + usableH * (1 - Math.max(0, Math.min(maxVal, val)) / maxVal);
  const xFor = (idx: number) => padX + (usableW * idx) / 3;

  const targetY = yFor(100);
  const coords = pts.map((v, idx) => ({
    x: xFor(idx),
    y: yFor(v),
    hit: v >= 96,
  }));

  const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const area = `${coords[0]!.x.toFixed(1)},${(h - padY).toFixed(1)} ${poly} ${coords[3]!.x.toFixed(1)},${(h - padY).toFixed(1)}`;

  const strokeColor = isLocked
    ? "var(--color-sky-strong)"
    : isRising
      ? "var(--color-pitch-strong)"
      : "var(--color-danger)";

  const fillColor = isLocked
    ? "var(--color-sky)"
    : isRising
      ? "var(--color-pitch)"
      : "var(--color-fdr-4)";

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="mx-auto h-6.5 w-18 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <line
        x1={padX}
        y1={targetY}
        x2={w - padX}
        y2={targetY}
        stroke="var(--color-slate-300)"
        strokeWidth="1"
        strokeDasharray="2.5 2.5"
      />
      <polygon points={area} fill={fillColor} opacity="0.16" />
      <polyline
        points={poly}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {coords.map((c, idx) => (
        <circle
          key={idx}
          cx={c.x}
          cy={c.y}
          r={idx === 0 ? 2 : c.hit ? 3.1 : 2.2}
          fill={c.hit ? fillColor : "var(--color-white)"}
          stroke={strokeColor}
          strokeWidth="1.4"
        />
      ))}
    </svg>
  );
});

/**
 * Interactive Expanded Live Charts Panel rendered right beneath any tapped
 * table row:
 * 1) Clickable/hoverable 4-point 3-Day Price Forecast SVG Area Chart
 * 2) Live GW Transfers In vs Out comparison bar + speed + est. remaining
 * 3) Squad 50% selling breakdown (when owned) + quick actions
 */
export const PlayerRowInteractiveCharts = memo(
  function PlayerRowInteractiveCharts({
    player,
    activeGw,
    locale,
    squadEntry,
    onOpenDossier,
    onFindReplacement,
    onOpenCompare,
  }: {
    player: PriceChangePlayerItem;
    activeGw: number;
    locale: Locale;
    squadEntry: SquadPlayerValueShield | undefined;
    onOpenDossier: (player: PriceChangePlayerItem) => void;
    onFindReplacement: (player: PriceChangePlayerItem) => void;
    onOpenCompare: (playerId: number) => void;
  }) {
    const copy = getDictionary(locale).priceChanges;
    const [activeIdx, setActiveIdx] = useState<number>(1);

    const isLocked = Boolean(player.lockedUntilIso);
    const isRising = player.priceChangePercent >= 0;

    const points = useMemo(
      () => [
        {
          label: copy.rowChartStepNow,
          pct: player.priceChangePercent,
          likelihood: player.tonightLikelihood,
        },
        {
          label: copy.rowChartStepTonight,
          pct: player.projections[0]?.projectedPercent ?? player.priceChangePercent,
          likelihood: player.projections[0]?.likelihood ?? 0,
        },
        {
          label: copy.rowChartStepTomorrow,
          pct: player.projections[1]?.projectedPercent ?? player.priceChangePercent,
          likelihood: player.projections[1]?.likelihood ?? 0,
        },
        {
          label: copy.rowChartStepDay2,
          pct: player.projections[2]?.projectedPercent ?? player.priceChangePercent,
          likelihood: player.projections[2]?.likelihood ?? 0,
        },
      ],
      [player, copy]
    );

    const selectedPt = points[activeIdx] ?? points[0]!;

    // Chart SVG geometry (always plots magnitude 0..maxAbs toward 100% line)
    const mags = points.map((pt) => Math.abs(pt.pct));
    const maxVal = Math.max(110, ...mags);
    const W = 280;
    const H = 104;
    const padX = 24;
    const padTop = 16;
    const padBottom = 18;
    const usableW = W - padX * 2;
    const usableH = H - padTop - padBottom;

    const yFor = (val: number) =>
      padTop + usableH * (1 - Math.max(0, Math.min(maxVal, val)) / maxVal);
    const xFor = (idx: number) => padX + (usableW * idx) / 3;
    const targetY = yFor(100);

    const coords = points.map((pt, idx) => ({
      x: xFor(idx),
      y: yFor(Math.abs(pt.pct)),
      pt,
    }));

    const lineD = coords
      .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");
    const areaD = `${lineD} L ${coords[3]!.x.toFixed(1)} ${(H - padBottom).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(H - padBottom).toFixed(1)} Z`;

    const strokeColor = isLocked
      ? "var(--color-sky-strong)"
      : isRising
        ? "var(--color-pitch-strong)"
        : "var(--color-danger)";
    const fillColor = isLocked
      ? "var(--color-sky)"
      : isRising
        ? "var(--color-pitch)"
        : "var(--color-fdr-4)";

    // Transfers In vs Out share
    const totalTr = player.transfersInEvent + player.transfersOutEvent;
    const inShare =
      totalTr > 0 ? Math.round((player.transfersInEvent / totalTr) * 100) : 50;
    const outShare = 100 - inShare;

    return (
      <div className="pc-card-enter space-y-3 bg-slate-50/90 p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Chart 1: Interactive 3-Day Forecast Area Chart */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 lg:col-span-6">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-navy">
                {copy.rowChartForecastTitle}
              </span>
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums",
                  isLocked
                    ? "pc-pill-lock"
                    : selectedPt.pct >= 0
                      ? "pc-pill-rise"
                      : "pc-pill-fall"
                )}
              >
                {selectedPt.pct > 0 ? "+" : ""}
                {selectedPt.pct.toFixed(1)}%
              </span>
            </div>

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="h-28 w-full overflow-visible"
            >
              {/* 100% reference line */}
              <line
                x1={padX - 6}
                y1={targetY}
                x2={W - padX + 6}
                y2={targetY}
                stroke="var(--color-slate-300)"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <text
                x={W - padX + 6}
                y={targetY - 4}
                textAnchor="end"
                fontSize="9"
                fontWeight="700"
                fill="var(--color-slate-500)"
              >
                100%
              </text>

              {/* Area + Line */}
              <path d={areaD} fill={fillColor} opacity="0.16" />
              <path
                d={lineD}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Interactive nodes */}
              {coords.map((c, idx) => {
                const isActive = idx === activeIdx;
                return (
                  <g
                    key={c.pt.label}
                    onClick={() => setActiveIdx(idx)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className="cursor-pointer"
                  >
                    {isActive ? (
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r="11"
                        fill={fillColor}
                        opacity="0.22"
                      />
                    ) : null}
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r={isActive ? 5.2 : 3.8}
                      fill={isActive ? strokeColor : "var(--color-white)"}
                      stroke={strokeColor}
                      strokeWidth="2.2"
                    />
                    <text
                      x={c.x}
                      y={H - 3}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight={isActive ? "800" : "600"}
                      fill={
                        isActive
                          ? "var(--color-navy-deep)"
                          : "var(--color-slate-500)"
                      }
                    >
                      {c.pt.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Quick interactive step selector pills */}
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {points.map((pt, idx) => (
                <button
                  key={pt.label}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={cn(
                    "cursor-pointer rounded-lg px-1.5 py-1 text-center text-chip-gw font-bold transition-colors",
                    idx === activeIdx
                      ? "bg-navy text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                >
                  <span className="block">{pt.label}</span>
                  <span dir="ltr" className="block tabular-nums">
                    {pt.pct > 0 ? "+" : ""}
                    {pt.pct.toFixed(1)}%
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Chart 2: Live GW Transfers In vs Out + Speed + Notes */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 lg:col-span-6">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-navy">
                  {format(copy.rowChartTransfersTitle, { gw: activeGw })}
                </span>
                {isLocked && player.lockedUntilIso ? (
                  <span className="pc-pill-lock inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-chip-gw font-bold">
                    <Lock aria-hidden="true" className="size-3" />
                    {format(copy.rowChartLockedUntil, {
                      date: formatShortDate(player.lockedUntilIso, locale),
                    })}
                  </span>
                ) : (
                  <span className="inline-flex items-baseline gap-1 text-xs font-extrabold tabular-nums">
                    <span
                      dir="ltr"
                      className={
                        player.hourlyTransferRate > 0
                          ? "text-pitch-strong"
                          : player.hourlyTransferRate < 0
                            ? "text-danger"
                            : "text-slate-500"
                      }
                    >
                      {formatCompactSigned(player.hourlyTransferRate)}
                    </span>
                    <span className="text-chip-gw font-semibold text-slate-500">
                      {copy.chartPerHourUnit}
                    </span>
                  </span>
                )}
              </div>

              {/* Dual In vs Out Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-pitch transition-all duration-300"
                    style={{ width: `${inShare}%` }}
                  />
                  <div
                    className="h-full bg-danger transition-all duration-300"
                    style={{ width: `${outShare}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-pitch-strong">
                    <span>{copy.rowChartTransfersIn}:</span>
                    <span dir="ltr">{intFmt.format(player.transfersInEvent)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-danger">
                    <span>{copy.rowChartTransfersOut}:</span>
                    <span dir="ltr">{intFmt.format(player.transfersOutEvent)}</span>
                  </span>
                </div>
              </div>

              {/* 2 Compact Stats: Net + Est. Needed */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.rowChartNetFlow}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "mt-0.5 block text-sm font-extrabold tabular-nums",
                      player.netTransfersEvent > 0
                        ? "text-pitch-strong"
                        : player.netTransfersEvent < 0
                          ? "text-danger"
                          : "text-navy"
                    )}
                  >
                    {formatCompactSigned(player.netTransfersEvent)}
                  </span>
                </div>

                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.rowChartEstLeft}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-sm font-extrabold text-navy tabular-nums"
                  >
                    {player.estimatedTransfersLeft === 0
                      ? copy.rowChartReadyToMove
                      : player.estimatedTransfersLeft !== null
                        ? `~${compactFmt.format(player.estimatedTransfersLeft)}`
                        : "–"}
                  </span>
                </div>
              </div>

              {/* Clean 1-line reason + owned selling value */}
              {squadEntry ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-navy/10 bg-navy/4 px-3 py-2 text-xs">
                  <span className="font-bold text-navy">
                    {copy.rowChartYourValueTitle}:
                  </span>
                  <span dir="ltr" className="font-extrabold text-navy tabular-nums">
                    {formatTenthsPrice(squadEntry.purchasePrice)} →{" "}
                    <span className="text-pitch-strong">
                      {formatTenthsPrice(squadEntry.sellingPrice)}
                    </span>
                  </span>
                </div>
              ) : player.verdict !== "neutral" ? (
                <p className="text-xs font-medium text-slate-600">
                  {reasonCopy(player.verdictReasonKey, copy)}
                </p>
              ) : null}
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
              <button
                type="button"
                onClick={() => onOpenDossier(player)}
                className="inline-flex h-8.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3 text-xs font-bold text-white transition-colors hover:bg-navy-light"
              >
                <ExternalLink aria-hidden="true" className="size-3.5 text-pitch" />
                <span>{copy.actionDossier}</span>
              </button>
              <button
                type="button"
                onClick={() => onFindReplacement(player)}
                className="inline-flex h-8.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:bg-slate-50"
              >
                <TrendingUp aria-hidden="true" className="size-3.5" />
                <span>{copy.actionReplacement}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenCompare(player.id)}
                className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy transition-colors hover:bg-slate-50"
              >
                <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                <span>{copy.actionCompare}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

/**
 * Clean, 100% BiDi-Fixed Collapsible Market Charts Drawer
 * (opened on demand via the compact "Market Charts" button inside the table header).
 */
export const CollapsibleMarketCharts = memo(function CollapsibleMarketCharts({
  summary,
  players,
  locale,
  onSelectPlayer,
}: {
  summary: PriceChangesMarketSummary;
  players: ReadonlyArray<PriceChangePlayerItem>;
  locale: Locale;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const totalVel = summary.velocityRisersTotal + summary.velocityFallersTotal;
  const buyShare =
    totalVel > 0
      ? Math.round((summary.velocityRisersTotal / totalVel) * 100)
      : 50;
  const sellShare = 100 - buyShare;

  const { topRisers, topFallers, maxAbsRate } = useMemo(() => {
    const risers = players
      .filter((p) => !p.lockedUntilIso && p.hourlyTransferRate > 0)
      .sort((a, b) => b.hourlyTransferRate - a.hourlyTransferRate)
      .slice(0, 5);

    const fallers = players
      .filter((p) => !p.lockedUntilIso && p.hourlyTransferRate < 0)
      .sort((a, b) => a.hourlyTransferRate - b.hourlyTransferRate)
      .slice(0, 5);

    const maxR = risers[0]?.hourlyTransferRate ?? 100;
    const maxF = Math.abs(fallers[0]?.hourlyTransferRate ?? 100);
    return {
      topRisers: risers,
      topFallers: fallers,
      maxAbsRate: Math.max(100, maxR, maxF),
    };
  }, [players]);

  return (
    <div className="pc-card-enter space-y-4 border-b border-slate-200/80 bg-slate-50/75 p-4">
      {/* 1. Crisp Horizontal Buying vs Selling Balance Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs font-extrabold text-navy">
          <span>{copy.chartMarketBalanceTitle}</span>
          <div className="flex items-center gap-3 tabular-nums">
            <span className="inline-flex items-baseline gap-1 text-pitch-strong">
              <span>{copy.chartBuyingLabel}</span>
              <span dir="ltr">{buyShare}%</span>
            </span>
            <span className="inline-flex items-baseline gap-1 text-danger">
              <span>{copy.chartSellingLabel}</span>
              <span dir="ltr">{sellShare}%</span>
            </span>
          </div>
        </div>

        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-pitch transition-all duration-500"
            style={{ width: `${buyShare}%` }}
          />
          <div
            className="h-full bg-danger transition-all duration-500"
            style={{ width: `${sellShare}%` }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between text-chip-gw font-bold tabular-nums">
          <span className="inline-flex items-baseline gap-1 text-pitch-strong">
            <ArrowUpRight aria-hidden="true" className="size-3.5 self-center" />
            <span dir="ltr" className="font-extrabold text-navy">
              {formatCompactSigned(summary.velocityRisersTotal)}
            </span>
            <span className="text-slate-500">{copy.chartPerHourUnit}</span>
          </span>
          <span className="inline-flex items-baseline gap-1 text-danger">
            <span dir="ltr" className="font-extrabold text-navy">
              {formatCompactSigned(-summary.velocityFallersTotal)}
            </span>
            <span className="text-slate-500">{copy.chartPerHourUnit}</span>
            <ArrowDownRight aria-hidden="true" className="size-3.5 self-center" />
          </span>
        </div>
      </div>

      {/* 2. Fastest Movers Per Hour Dual Bar Chart (100% BiDi-safe) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-navy">
            <Zap aria-hidden="true" className="size-3.5 text-sky-strong" />
            {copy.chartVelocityTitle}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
          {/* Risers */}
          <div className="space-y-2">
            <p className="text-chip-gw font-extrabold text-pitch-strong">
              ▲ {copy.chartTopRisers}
            </p>
            {topRisers.length > 0 ? (
              topRisers.map((p, idx) => {
                const wPct = Math.max(
                  14,
                  Math.round((p.hourlyTransferRate / maxAbsRate) * 100)
                );
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPlayer(p)}
                    className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50"
                  >
                    <div className="relative size-8 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                      <PlayerImage
                        code={p.code}
                        alt={p.webName}
                        size={40}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                        <span
                          dir="ltr"
                          className="truncate font-bold text-navy group-hover:text-pitch-strong"
                        >
                          {p.webName}{" "}
                          <span className="font-semibold text-slate-400">
                            {p.teamShort}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-baseline gap-1 tabular-nums">
                          <span
                            dir="ltr"
                            className="font-extrabold text-pitch-strong"
                          >
                            {formatCompactSigned(p.hourlyTransferRate)}
                          </span>
                          <span className="text-chip-gw font-semibold text-slate-400">
                            {copy.chartPerHourUnit}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="pc-chart-bar-rise h-full rounded-full"
                          style={{
                            width: `${wPct}%`,
                            animationDelay: `${idx * 45}ms`,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <p className="py-3 text-center text-xs text-muted-foreground">
                {copy.chartNoRisers}
              </p>
            )}
          </div>

          {/* Fallers */}
          <div className="space-y-2 border-t border-slate-100 pt-3 md:border-t-0 md:border-s md:ps-6 md:pt-0">
            <p className="text-chip-gw font-extrabold text-danger">
              ▼ {copy.chartTopFallers}
            </p>
            {topFallers.length > 0 ? (
              topFallers.map((p, idx) => {
                const wPct = Math.max(
                  14,
                  Math.round(
                    (Math.abs(p.hourlyTransferRate) / maxAbsRate) * 100
                  )
                );
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPlayer(p)}
                    className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50"
                  >
                    <div className="relative size-8 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                      <PlayerImage
                        code={p.code}
                        alt={p.webName}
                        size={40}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                        <span
                          dir="ltr"
                          className="truncate font-bold text-navy group-hover:text-danger"
                        >
                          {p.webName}{" "}
                          <span className="font-semibold text-slate-400">
                            {p.teamShort}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-baseline gap-1 tabular-nums">
                          <span
                            dir="ltr"
                            className="font-extrabold text-danger"
                          >
                            {formatCompactSigned(p.hourlyTransferRate)}
                          </span>
                          <span className="text-chip-gw font-semibold text-slate-400">
                            {copy.chartPerHourUnit}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="pc-chart-bar-fall h-full rounded-full"
                          style={{
                            width: `${wPct}%`,
                            animationDelay: `${idx * 45}ms`,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <p className="py-3 text-center text-xs text-muted-foreground">
                {copy.chartNoFallers}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
