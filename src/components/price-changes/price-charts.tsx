"use client";

import { memo, useMemo } from "react";
import { ArrowDownRight, ArrowUpRight, Zap } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  PriceChangePlayerItem,
  PriceChangesMarketSummary,
  PriceNightProjection,
} from "@/lib/price-changes-types";

const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatCompactSigned(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 1000) return `${sign}${compactFmt.format(abs)}`;
  return `${sign}${Math.round(abs)}`;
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
    <div className="pc-card-enter space-y-3.5 border-b border-slate-200/80 bg-slate-50/75 p-3.5 sm:p-4">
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
