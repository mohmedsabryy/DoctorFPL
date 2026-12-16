"use client";

import { memo, useCallback, useId, useRef, useState } from "react";
import { format } from "@/i18n/dictionaries";
import type { ExclusiveSparkPoint } from "@/lib/exclusive-teams-types";
import { cn } from "@/lib/utils";

/**
 * Lightweight Broadcast Sparkline SVG showing a star's Gameweek scoring
 * momentum across the season:
 * - `variant="card"`: clean static curve for Star Collector Cards.
 * - `variant="hero"`: interactive hover/tap chart inside the Navy Hero with
 *   glowing crosshair, floating GW + Points tooltip, and click-to-jump GW!
 */
export const ExclusiveSparkline = memo(function ExclusiveSparkline({
  points,
  variant = "card",
  activeGwId = null,
  interactive = false,
  gameweekTemplate,
  pointsShort,
  onSelectGw,
  className,
}: {
  points: readonly ExclusiveSparkPoint[];
  variant?: "card" | "hero";
  activeGwId?: number | null;
  interactive?: boolean;
  gameweekTemplate?: string;
  pointsShort?: string;
  onSelectGw?: (gwId: number) => void;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `exspark_${uid}`;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const isHero = variant === "hero";
  const W = isHero ? 280 : 200;
  const H = isHero ? 64 : 38;
  const padX = isHero ? 10 : 6;
  const padTop = isHero ? 10 : 6;
  const padBottom = isHero ? 10 : 5;

  const resolveNearestIndex = useCallback(
    (clientX: number): number | null => {
      const el = wrapRef.current;
      if (!el || points.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(rel * (points.length - 1));
      return Math.max(0, Math.min(points.length - 1, idx));
    },
    [points.length]
  );

  if (points.length < 2) return null;

  const values = points.map((p) => p.points);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(12, maxVal - minVal);
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;

  const innerW = W - padX * 2;
  const innerH = H - padTop - padBottom;

  const coords = points.map((pt, i) => {
    const x =
      padX +
      (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
    const ratio = (pt.points - minVal) / span;
    const y = padTop + (1 - ratio) * innerH;
    return { x, y, gw: pt.gw, points: pt.points };
  });

  const avgRatio = (avg - minVal) / span;
  const avgY = padTop + (1 - avgRatio) * innerH;

  // Build smooth quadratic Bezier path
  // i18n-exempt: geometric SVG path coordinates
  let linePath = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1]!;
    const curr = coords[i]!;
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    const midY = ((prev.y + curr.y) / 2).toFixed(1);
    // i18n-exempt: geometric SVG path coordinates
    linePath += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${midX} ${midY}`;
  }
  const last = coords[coords.length - 1]!;
  // i18n-exempt: geometric SVG path coordinates
  linePath += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

  const first = coords[0]!;
  // i18n-exempt: geometric SVG path coordinates
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(H - 1).toFixed(1)} L ${first.x.toFixed(1)} ${(H - 1).toFixed(1)} Z`;

  const selectedPoint =
    activeGwId !== null
      ? coords.find((c) => c.gw === activeGwId) ?? last
      : last;

  const hoveredPoint =
    interactive && hoveredIdx !== null ? (coords[hoveredIdx] ?? null) : null;
  const focusPoint = hoveredPoint ?? selectedPoint;

  const tooltipLeftPct = hoveredPoint
    ? Math.max(14, Math.min(86, (hoveredPoint.x / W) * 100))
    : 50;

  return (
    <div
      ref={wrapRef}
      dir="ltr"
      onPointerMove={
        interactive
          ? (e) => {
              const idx = resolveNearestIndex(e.clientX);
              if (idx !== null) setHoveredIdx(idx);
            }
          : undefined
      }
      onPointerDown={
        interactive
          ? (e) => {
              const idx = resolveNearestIndex(e.clientX);
              if (idx !== null) setHoveredIdx(idx);
            }
          : undefined
      }
      onPointerLeave={interactive ? () => setHoveredIdx(null) : undefined}
      onClick={
        interactive && onSelectGw
          ? (e) => {
              const idx = resolveNearestIndex(e.clientX);
              const pt = idx !== null ? coords[idx] : null;
              if (pt) onSelectGw(pt.gw);
            }
          : undefined
      }
      className={cn(
        "relative w-full select-none",
        interactive && "cursor-pointer touch-pan-y",
        className
      )}
    >
      {/* Floating Interactive Broadcast Tooltip */}
      {interactive && hoveredPoint && gameweekTemplate ? (
        <div
          style={{ left: `${tooltipLeftPct}%` }}
          className="exclusive-spark-tooltip pointer-events-none absolute -top-7.5 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg border border-pitch/55 bg-navy-deep/95 px-2 py-0.5 text-chip-gw font-extrabold text-white shadow-lg"
        >
          <span>{format(gameweekTemplate, { gw: hoveredPoint.gw })}</span>
          <span className="mx-1 text-white/40">{"·" /* i18n-exempt: separator dot */}</span>
          <span className="font-heading font-black text-pitch tabular-nums">
            {pointsShort
              ? `${hoveredPoint.points} ${pointsShort}`
              : String(hoveredPoint.points)}
          </span>
        </div>
      ) : null}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="block size-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={isHero ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
              stopOpacity={isHero ? "0.36" : "0.22"}
            />
            <stop
              offset="100%"
              stopColor={isHero ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
              stopOpacity="0"
            />
          </linearGradient>
        </defs>

        {/* Subtle Top/Bottom Guide Rails on Hero */}
        {isHero ? (
          <>
            <line
              x1={padX}
              y1={padTop}
              x2={W - padX}
              y2={padTop}
              stroke="var(--color-white)"
              strokeOpacity="0.08"
              strokeWidth="1"
            />
            <line
              x1={padX}
              y1={H - padBottom}
              x2={W - padX}
              y2={H - padBottom}
              stroke="var(--color-white)"
              strokeOpacity="0.08"
              strokeWidth="1"
            />
          </>
        ) : null}

        {/* Subtle Average Reference Dashed Line */}
        <line
          x1={padX}
          y1={avgY}
          x2={W - padX}
          y2={avgY}
          stroke={isHero ? "var(--color-white)" : "var(--color-navy)"}
          strokeOpacity={isHero ? "0.16" : "0.12"}
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Soft Area Fill */}
        <path d={areaPath} fill={`url(#${gradId})`} />

        {/* Interactive Vertical Crosshair Line */}
        {interactive && hoveredPoint ? (
          <line
            x1={hoveredPoint.x}
            y1={padTop - 4}
            x2={hoveredPoint.x}
            y2={H - 2}
            stroke="var(--color-pitch)"
            strokeOpacity="0.65"
            strokeWidth="1.2"
            strokeDasharray="2 2"
          />
        ) : null}

        {/* Crisp Smooth Trend Line */}
        <path
          d={linePath}
          stroke={isHero ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
          strokeWidth={isHero ? "2.2" : "1.8"}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Subtle Data Nodes on Hero */}
        {isHero
          ? coords.map((c) => {
              const isFocused = c.gw === focusPoint.gw;
              if (isFocused) return null;
              const isSelected = c.gw === selectedPoint.gw;
              return (
                <circle
                  key={c.gw}
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? "2.4" : "1.8"}
                  fill={isSelected ? "var(--color-sky-bright)" : "var(--color-white)"}
                  fillOpacity={isSelected ? "0.95" : "0.45"}
                />
              );
            })
          : null}

        {/* Highlighted Focused / Active Point Halo + Dot */}
        <circle
          cx={focusPoint.x}
          cy={focusPoint.y}
          r={hoveredPoint ? "6.4" : isHero ? "5.2" : "4"}
          fill={isHero ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
          fillOpacity={hoveredPoint ? "0.3" : "0.22"}
        />
        <circle
          cx={focusPoint.x}
          cy={focusPoint.y}
          r={hoveredPoint ? "3.4" : isHero ? "2.8" : "2.3"}
          fill={isHero ? "var(--color-pitch)" : "var(--color-pitch-strong)"}
          stroke={isHero ? "var(--color-navy-deep)" : "var(--color-white)"}
          strokeWidth="1.3"
        />
      </svg>
    </div>
  );
});
