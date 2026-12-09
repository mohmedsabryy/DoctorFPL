"use client";

import { memo, useMemo } from "react";
import { ArrowDownRight, ArrowUpRight, Flame, Zap } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatSignedTenthsPrice,
  formatTenthsPrice,
} from "@/lib/price-changes-engine";
import type {
  PriceChangePlayerItem,
  PriceChangesMarketSummary,
  PriceNightProjection,
  PriceOutStepPoint,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";

const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function formatCompactRate(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 1000) return `${sign}${compactFmt.format(abs)}`;
  return `${sign}${Math.round(abs)}`;
}

/**
 * Lively Semi-Circular SVG Market Momentum Gauge showing overall Buying vs
 * Selling pressure across the live FPL transfer market.
 */
export const MarketMomentumGauge = memo(function MarketMomentumGauge({
  summary,
  locale,
}: {
  summary: PriceChangesMarketSummary;
  locale: Locale;
}) {
  const copy = getDictionary(locale).priceChanges;

  const totalVel = summary.velocityRisersTotal + summary.velocityFallersTotal;
  const buyShare =
    totalVel > 0
      ? Math.round((summary.velocityRisersTotal / totalVel) * 100)
      : 50;
  const sellShare = 100 - buyShare;

  // Semi-circle arc length (r = 56, circumference/2 = pi * 56 ≈ 175.93)
  const r = 56;
  const arcLen = Math.PI * r;
  const buyArcOffset = arcLen * (1 - buyShare / 100);
  // Needle angle: -90deg (100% sell) to +90deg (100% buy)
  const needleAngle = ((buyShare - 50) / 50) * 82;

  const moodLabel =
    buyShare >= 56
      ? copy.chartTempBuyers
      : buyShare <= 44
        ? copy.chartTempSellers
        : copy.chartTempBalanced;

  const moodTone =
    buyShare >= 56
      ? "pc-pill-rise"
      : buyShare <= 44
        ? "pc-pill-fall"
        : "border border-slate-200 bg-slate-100 text-slate-700";

  return (
    <div className="pc-card-shell flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 rounded-full bg-pitch-strong"
          />
          <h3 className="font-sans text-sm font-extrabold text-navy">
            {copy.chartMarketTempTitle}
          </h3>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
            moodTone
          )}
        >
          {moodLabel}
        </span>
      </div>

      {/* Semi-circular Broadcast Gauge */}
      <div className="relative mx-auto my-2 flex w-full max-w-48 flex-col items-center">
        <svg
          viewBox="0 0 140 82"
          className="h-auto w-full overflow-visible"
          aria-hidden="true"
        >
          {/* Base crimson/sell arc */}
          <path
            d="M 14 70 A 56 56 0 0 1 126 70"
            fill="none"
            stroke="var(--color-fdr-4)"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.88"
          />
          {/* Live mint/buy arc */}
          <path
            d="M 14 70 A 56 56 0 0 1 126 70"
            fill="none"
            stroke="var(--color-pitch)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={buyArcOffset}
            className="pc-gauge-arc"
          />
          {/* Subtle tick marks */}
          <circle cx="14" cy="70" r="2.2" fill="var(--color-white)" />
          <circle cx="70" cy="14" r="2.2" fill="var(--color-white)" />
          <circle cx="126" cy="70" r="2.2" fill="var(--color-white)" />

          {/* Center Pivot & Needle */}
          <g
            transform={`translate(70 70) rotate(${needleAngle})`}
            className="transition-transform duration-500 ease-out"
          >
            <path
              d="M -2.5 0 L 0 -42 L 2.5 0 Z"
              fill="var(--color-navy-deep)"
            />
            <circle cx="0" cy="0" r="5.5" fill="var(--color-navy-deep)" />
            <circle cx="0" cy="0" r="2.3" fill="var(--color-pitch)" />
          </g>
        </svg>

        <div className="-mt-1 flex w-full items-center justify-between text-xs font-extrabold tabular-nums">
          <span className="text-pitch-strong" dir="ltr">
            {buyShare}%
          </span>
          <span className="text-danger" dir="ltr">
            {sellShare}%
          </span>
        </div>
      </div>

      {/* Bottom Split Bar */}
      <div className="space-y-1.5">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-pitch transition-all duration-500"
            style={{ width: `${buyShare}%` }}
          />
          <div
            className="h-full bg-danger transition-all duration-500"
            style={{ width: `${sellShare}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-chip-gw font-bold">
          <span className="inline-flex items-center gap-1 text-pitch-strong">
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
            <span>{copy.chartTempBuyingShare}</span>
            <span dir="ltr" className="tabular-nums text-navy">
              {format(copy.chartPerHourShort, {
                rate: formatCompactRate(summary.velocityRisersTotal),
              })}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-danger">
            <span dir="ltr" className="tabular-nums text-navy">
              {format(copy.chartPerHourShort, {
                rate: formatCompactRate(-summary.velocityFallersTotal),
              })}
            </span>
            <span>{copy.chartTempSellingShare}</span>
            <ArrowDownRight aria-hidden="true" className="size-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
});

/**
 * Interactive Dual-Side Hourly Velocity Race Chart:
 * Visualizes the fastest-rising vs fastest-falling players per hour with
 * animated bars and 1-tap inspection.
 */
export const VelocityRaceChart = memo(function VelocityRaceChart({
  players,
  locale,
  onSelectPlayer,
}: {
  players: ReadonlyArray<PriceChangePlayerItem>;
  locale: Locale;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const { topRisers, topFallers, maxAbsRate } = useMemo(() => {
    const risers = players
      .filter((p) => !p.lockedUntilIso && p.hourlyTransferRate > 0)
      .sort((a, b) => b.hourlyTransferRate - a.hourlyTransferRate)
      .slice(0, 4);

    const fallers = players
      .filter((p) => !p.lockedUntilIso && p.hourlyTransferRate < 0)
      .sort((a, b) => a.hourlyTransferRate - b.hourlyTransferRate)
      .slice(0, 4);

    const maxR = risers[0]?.hourlyTransferRate ?? 100;
    const maxF = Math.abs(fallers[0]?.hourlyTransferRate ?? 100);

    return {
      topRisers: risers,
      topFallers: fallers,
      maxAbsRate: Math.max(100, maxR, maxF),
    };
  }, [players]);

  return (
    <div className="pc-card-shell flex flex-col rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs lg:col-span-2">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 rounded-full bg-sky"
          />
          <h3 className="font-sans text-sm font-extrabold text-navy">
            {copy.chartVelocityTitle}
          </h3>
        </div>
        <Zap aria-hidden="true" className="size-4 text-sky-strong" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
        {/* Risers Velocity Bars */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-chip-gw font-extrabold text-pitch-strong">
            <span>{copy.chartVelocityRisers}</span>
            <span aria-hidden="true">▲</span>
          </div>
          {topRisers.length > 0 ? (
            topRisers.map((p, idx) => {
              const pctWidth = Math.max(
                14,
                Math.round((p.hourlyTransferRate / maxAbsRate) * 100)
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPlayer(p)}
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none"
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
                        <span className="font-semibold text-slate-500">
                          {p.teamShort}
                        </span>
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 font-extrabold text-pitch-strong tabular-nums"
                      >
                        {format(copy.chartPerHourShort, {
                          rate: formatCompactRate(p.hourlyTransferRate),
                        })}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="pc-chart-bar-rise h-full rounded-full"
                        style={{
                          width: `${pctWidth}%`,
                          animationDelay: `${idx * 55}ms`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {copy.chartNoSpotlightRisers}
            </p>
          )}
        </div>

        {/* Fallers Velocity Bars */}
        <div className="space-y-2 border-t border-slate-100 pt-3 sm:border-t-0 sm:border-s sm:ps-5 sm:pt-0">
          <div className="flex items-center justify-between text-chip-gw font-extrabold text-danger">
            <span>{copy.chartVelocityFallers}</span>
            <span aria-hidden="true">▼</span>
          </div>
          {topFallers.length > 0 ? (
            topFallers.map((p, idx) => {
              const pctWidth = Math.max(
                14,
                Math.round((Math.abs(p.hourlyTransferRate) / maxAbsRate) * 100)
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPlayer(p)}
                  className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl p-1 text-start transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none"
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
                        <span className="font-semibold text-slate-500">
                          {p.teamShort}
                        </span>
                      </span>
                      <span
                        dir="ltr"
                        className="shrink-0 font-extrabold text-danger tabular-nums"
                      >
                        {format(copy.chartPerHourShort, {
                          rate: formatCompactRate(p.hourlyTransferRate),
                        })}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="pc-chart-bar-fall h-full rounded-full"
                        style={{
                          width: `${pctWidth}%`,
                          animationDelay: `${idx * 55}ms`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              );
            })
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {copy.chartNoSpotlightFallers}
            </p>
          )}
        </div>
      </div>
    </div>
  );
});

/**
 * Compact Spotlight Duel Card showing the closest risers & fallers right now.
 */
export const TonightSpotlightStrip = memo(function TonightSpotlightStrip({
  players,
  locale,
  onSelectPlayer,
}: {
  players: ReadonlyArray<PriceChangePlayerItem>;
  locale: Locale;
  onSelectPlayer: (player: PriceChangePlayerItem) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  const { risers, fallers } = useMemo(() => {
    const active = players.filter((p) => !p.lockedUntilIso);
    const r = active
      .filter((p) => p.priceChangePercent >= 50)
      .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
      .slice(0, 3);
    const f = active
      .filter((p) => p.priceChangePercent <= -50)
      .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
      .slice(0, 3);
    return { risers: r, fallers: f };
  }, [players]);

  if (risers.length === 0 && fallers.length === 0) return null;

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {/* Closest Risers */}
      <div className="pc-accent-bar-rise rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-pitch-strong">
            <Flame aria-hidden="true" className="size-3.5" />
            {copy.chartSpotlightRisers}
          </span>
          <span dir="ltr" className="text-chip-gw font-bold text-slate-500">
            {formatSignedTenthsPrice(1)}
          </span>
        </div>
        {risers.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {risers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlayer(p)}
                className="flex cursor-pointer flex-col items-center rounded-xl border border-slate-100 bg-slate-50/70 p-2 text-center transition-all hover:-translate-y-0.5 hover:border-pitch/50 hover:bg-pitch-soft/30"
              >
                <div className="relative size-11 overflow-hidden rounded-full border border-white bg-white shadow-xs">
                  <PlayerImage
                    code={p.code}
                    alt={p.webName}
                    size={110}
                    className="size-full object-cover object-top"
                  />
                </div>
                <span
                  dir="ltr"
                  className="mt-1.5 w-full truncate text-xs font-extrabold text-navy"
                >
                  {p.webName}
                </span>
                <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-slate-500">
                  <TeamBadge code={p.teamCode} shortName={p.teamShort} className="size-3.5" />
                  <span dir="ltr">{formatTenthsPrice(p.nowCost)}</span>
                </div>
                <span
                  dir="ltr"
                  className="pc-pill-rise mt-1.5 rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums"
                >
                  +{p.priceChangePercent.toFixed(1)}%
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">
            {copy.chartNoSpotlightRisers}
          </p>
        )}
      </div>

      {/* Closest Fallers */}
      <div className="pc-accent-bar-fall rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-danger">
            <ArrowDownRight aria-hidden="true" className="size-3.5" />
            {copy.chartSpotlightFallers}
          </span>
          <span dir="ltr" className="text-chip-gw font-bold text-slate-500">
            {formatSignedTenthsPrice(-1)}
          </span>
        </div>
        {fallers.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {fallers.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlayer(p)}
                className="flex cursor-pointer flex-col items-center rounded-xl border border-slate-100 bg-slate-50/70 p-2 text-center transition-all hover:-translate-y-0.5 hover:border-danger/40 hover:bg-danger/5"
              >
                <div className="relative size-11 overflow-hidden rounded-full border border-white bg-white shadow-xs">
                  <PlayerImage
                    code={p.code}
                    alt={p.webName}
                    size={110}
                    className="size-full object-cover object-top"
                  />
                </div>
                <span
                  dir="ltr"
                  className="mt-1.5 w-full truncate text-xs font-extrabold text-navy"
                >
                  {p.webName}
                </span>
                <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-slate-500">
                  <TeamBadge code={p.teamCode} shortName={p.teamShort} className="size-3.5" />
                  <span dir="ltr">{formatTenthsPrice(p.nowCost)}</span>
                </div>
                <span
                  dir="ltr"
                  className="pc-pill-fall mt-1.5 rounded-full px-2 py-0.5 text-chip-gw font-extrabold tabular-nums"
                >
                  {p.priceChangePercent.toFixed(1)}%
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">
            {copy.chartNoSpotlightFallers}
          </p>
        )}
      </div>
    </div>
  );
});

/**
 * Crisp inline 3-Night Trajectory Sparkline SVG (`Now -> N1 -> N2 -> N3`)
 * showing visual progress toward the 100% trigger threshold.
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
  const w = 76;
  const h = 28;
  const padX = 5;
  const padY = 4;
  const usableW = w - padX * 2;
  const usableH = h - padY * 2;

  const yFor = (val: number) => {
    const clamped = Math.max(0, Math.min(maxVal, val));
    return padY + usableH * (1 - clamped / maxVal);
  };
  const xFor = (idx: number) => padX + (usableW * idx) / 3;

  const targetY = yFor(100);
  const coords = pts.map((v, idx) => ({
    x: xFor(idx),
    y: yFor(v),
    hit: v >= 96,
  }));

  const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPoints = `${coords[0]!.x.toFixed(1)},${(h - padY).toFixed(1)} ${polyPoints} ${coords[3]!.x.toFixed(1)},${(h - padY).toFixed(1)}`;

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
      className="h-[var(--pc-spark-h)] w-[var(--pc-spark-w)] shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {/* 100% Trigger Threshold Dashed Line */}
      <line
        x1={padX}
        y1={targetY}
        x2={w - padX}
        y2={targetY}
        stroke="var(--color-slate-300)"
        strokeWidth="1"
        strokeDasharray="2.5 2.5"
      />
      {/* Area Fill */}
      <polygon points={areaPoints} fill={fillColor} opacity="0.16" />
      {/* Trajectory Polyline */}
      <polyline
        points={polyPoints}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 3-Night Nodes */}
      {coords.map((c, idx) => (
        <circle
          key={idx}
          cx={c.x}
          cy={c.y}
          r={idx === 0 ? 2 : c.hit ? 3.2 : 2.3}
          fill={c.hit ? fillColor : "var(--color-white)"}
          stroke={strokeColor}
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
});

/**
 * Interactive 3-Night Budget Margin Chart for Price-Out Guard:
 * Clearly shows emerald spare bank above £0.0m vs crimson deficit below £0.0m.
 */
export const BudgetMarginChart = memo(function BudgetMarginChart({
  steps,
  locale,
}: {
  steps: ReadonlyArray<PriceOutStepPoint>;
  locale: Locale;
}) {
  const copy = getDictionary(locale).priceChanges;

  const stepLabels: Record<PriceOutStepPoint["stepKey"], string> = {
    now: copy.guardStepNow,
    tonight: copy.guardStepTonight,
    tomorrow: copy.guardStepTomorrow,
    day2: copy.guardStepDay2,
  };

  const maxAbs = Math.max(
    4,
    ...steps.map((s) => Math.abs(s.marginTenths))
  );

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-navy">
          {copy.guardChartTitle}
        </span>
        <span className="text-chip-gw font-bold text-slate-500" dir="ltr">
          {formatTenthsPrice(0)}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {steps.map((step) => {
          const pctHeight = Math.max(
            14,
            Math.round((Math.abs(step.marginTenths) / maxAbs) * 100)
          );
          const isPositive = step.marginTenths >= 0;

          return (
            <div key={step.stepKey} className="flex flex-col items-center">
              <span
                dir="ltr"
                className={cn(
                  "mb-1.5 rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums sm:text-xs",
                  isPositive
                    ? "pc-pill-rise"
                    : "pc-pill-fall"
                )}
              >
                {formatSignedTenthsPrice(step.marginTenths)}
              </span>

              {/* Visual positive/negative bar column */}
              <div className="flex h-24 w-full max-w-14 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1">
                {/* Positive half */}
                <div className="flex flex-1 items-end justify-center border-b border-dashed border-slate-300 pb-0.5">
                  {isPositive ? (
                    <div
                      className="w-full rounded-t-md bg-pitch transition-all duration-300"
                      style={{
                        height: `${step.marginTenths === 0 ? 12 : pctHeight}%`,
                      }}
                    />
                  ) : null}
                </div>
                {/* Negative half */}
                <div className="flex flex-1 items-start justify-center pt-0.5">
                  {!isPositive ? (
                    <div
                      className="w-full rounded-b-md bg-danger transition-all duration-300"
                      style={{ height: `${pctHeight}%` }}
                    />
                  ) : null}
                </div>
              </div>

              <span className="mt-1.5 text-center text-chip-gw font-bold text-navy sm:text-xs">
                {stepLabels[step.stepKey]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});
