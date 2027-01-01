"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ExternalLink,
  Lock,
  Star,
  TrendingUp,
  X,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { SITE_TIME_ZONE } from "@/lib/datetime";
import type {
  PriceChangePlayerItem,
  SquadPlayerValueShield,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";
import { formatCompactSigned } from "./price-charts";

const compactFmt = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const intFmt = new Intl.NumberFormat("en-US");

function formatShortDate(iso: string, locale: Locale): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en-GB", {
    day: "numeric",
    month: "short",
    timeZone: SITE_TIME_ZONE,
    numberingSystem: "latn",
  }).format(new Date(ts));
}

function statusMetaForModal(
  player: PriceChangePlayerItem,
  copy: Dictionary["priceChanges"]
): { label: string; className: string; isLocked?: boolean } {
  if (player.lockedUntilIso) {
    return {
      label: copy.statusPriceLocked,
      className: "pc-pill-lock",
      isLocked: true,
    };
  }
  const l = player.tonightLikelihood;
  const pct = player.priceChangePercent;
  if (l >= 5 || pct >= 100) {
    return {
      label: copy.statusVeryLikelyRise,
      className: "pc-status-rise-solid",
    };
  }
  if (l === 4 || pct >= 94) {
    return { label: copy.statusLikelyRise, className: "pc-pill-rise" };
  }
  if (l <= -5 || pct <= -100) {
    return {
      label: copy.statusVeryLikelyDrop,
      className: "pc-status-drop-solid",
    };
  }
  if (l === -4 || pct <= -94) {
    return { label: copy.statusLikelyDrop, className: "pc-pill-fall" };
  }
  if (l === 3 && pct >= 60) {
    return { label: copy.statusRising, className: "pc-pill-rise" };
  }
  if (l === -3 && pct <= -60) {
    return { label: copy.statusDropping, className: "pc-pill-fall" };
  }
  return {
    label: copy.statusUnlikely,
    className: "bg-white/12 text-white/85",
  };
}

/**
 * Zero-Horizontal-Scroll Broadcast Player Price Chart Modal:
 * Opens cleanly on tapping ANY player row so the entire 3-day interactive chart,
 * GW transfers In/Out comparison, squad selling value, fixtures, and tools fit
 * cleanly inside the screen without scrolling horizontally.
 */
export function PlayerPriceChartDialog({
  open,
  player,
  activeGw,
  locale,
  isWatched,
  squadEntry,
  onClose,
  onToggleWatch,
  onOpenDossier,
  onFindReplacement,
  onOpenCompare,
}: {
  open: boolean;
  player: PriceChangePlayerItem | null;
  activeGw: number;
  locale: Locale;
  isWatched: boolean;
  squadEntry: SquadPlayerValueShield | undefined;
  onClose: () => void;
  onToggleWatch: (playerId: number) => void;
  onOpenDossier: (player: PriceChangePlayerItem) => void;
  onFindReplacement: (player: PriceChangePlayerItem) => void;
  onOpenCompare: (playerId: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [activeIdx, setActiveIdx] = useState<number>(1);

  const points = useMemo(() => {
    if (!player) return [];
    return [
      {
        label: copy.rowChartStepNow,
        pct: player.priceChangePercent,
      },
      {
        label: copy.rowChartStepTonight,
        pct:
          player.projections[0]?.projectedPercent ?? player.priceChangePercent,
      },
      {
        label: copy.rowChartStepTomorrow,
        pct:
          player.projections[1]?.projectedPercent ?? player.priceChangePercent,
      },
      {
        label: copy.rowChartStepDay2,
        pct:
          player.projections[2]?.projectedPercent ?? player.priceChangePercent,
      },
    ];
  }, [player, copy]);

  if (!player) return null;

  const isLocked = Boolean(player.lockedUntilIso);
  const isRising = player.priceChangePercent >= 0;
  const status = statusMetaForModal(player, copy);
  const selectedPt = points[activeIdx] ?? points[0]!;

  // Responsive SVG geometry (always scales cleanly to 100% of modal width)
  const mags = points.map((pt) => Math.abs(pt.pct));
  const maxVal = Math.max(112, ...mags);
  const W = 320;
  const H = 112;
  const padX = 24;
  const padTop = 16;
  const padBottom = 20;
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

  const totalTr = player.transfersInEvent + player.transfersOutEvent;
  const inShare =
    totalTr > 0 ? Math.round((player.transfersInEvent / totalTr) * 100) : 50;
  const outShare = 100 - inShare;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        {/* Stadium Player Header */}
        <div className="bg-pitch-card px-4 py-3.5 text-white">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="relative size-12 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-navy-deep/75">
                <PlayerImage
                  code={player.code}
                  alt={player.webName}
                  size={110}
                  className="size-full object-cover object-top"
                />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle
                    dir="ltr"
                    className="truncate font-sans text-base font-extrabold text-white"
                  >
                    {player.webName}
                  </DialogTitle>
                  <span
                    dir="ltr"
                    className="rounded-md bg-white/14 px-2 py-0.5 text-xs font-extrabold text-pitch tabular-nums"
                  >
                    {formatTenthsPrice(player.nowCost)}
                  </span>
                </div>

                <DialogDescription className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-white/80">
                  <TeamBadge
                    code={player.teamCode}
                    shortName={player.teamShort}
                    className="size-3.5"
                  />
                  <span dir="ltr" className="font-bold">
                    {player.teamShort}
                  </span>
                  <PositionBadge
                    positionId={player.positionId}
                    label={player.positionShort}
                  />
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-chip-gw font-extrabold",
                      status.className
                    )}
                  >
                    {status.isLocked ? (
                      <Lock aria-hidden="true" className="size-2.5" />
                    ) : null}
                    {status.label}
                  </span>
                </DialogDescription>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleWatch(player.id)}
                aria-label={format(
                  isWatched ? copy.watchRemoveAria : copy.watchAddAria,
                  { name: player.webName }
                )}
                className={cn(
                  "inline-flex size-8 cursor-pointer items-center justify-center rounded-full border transition-colors",
                  isWatched
                    ? "border-gold/60 bg-gold/20 text-gold"
                    : "border-white/15 bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
                )}
              >
                <Star
                  aria-hidden="true"
                  className={cn("size-4", isWatched && "fill-current")}
                />
              </button>

              <DialogClose asChild>
                <button
                  type="button"
                  aria-label={getDictionary(locale).common.close}
                  className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </DialogClose>
            </div>
          </div>
        </div>

        {/* Zero-Horizontal-Scroll Body */}
        <div className="max-h-[75dvh] space-y-3 overflow-x-hidden overflow-y-auto bg-canvas p-3.5 sm:p-4">
          {/* Card 1: Interactive 3-Day Price Forecast SVG Chart */}
          <div className="rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-2xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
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

              <path d={areaD} fill={fillColor} opacity="0.16" />
              <path
                d={lineD}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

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
                        r="10"
                        fill={fillColor}
                        opacity="0.24"
                      />
                    ) : null}
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r={isActive ? 5 : 3.6}
                      fill={isActive ? strokeColor : "var(--color-white)"}
                      stroke={strokeColor}
                      strokeWidth="2"
                    />
                    <text
                      x={c.x}
                      y={H - 4}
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

            {/* All 4 Step Buttons Always Visible Side-by-Side */}
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {points.map((pt, idx) => (
                <button
                  key={pt.label}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={cn(
                    "cursor-pointer rounded-xl px-1 py-1.5 text-center transition-colors",
                    idx === activeIdx
                      ? "bg-navy text-white shadow-2xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                >
                  <span className="block text-chip-gw font-bold leading-tight">
                    {pt.label}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-chip-gw font-extrabold tabular-nums"
                  >
                    {pt.pct > 0 ? "+" : ""}
                    {pt.pct.toFixed(1)}%
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Card 2: GW Transfers In vs Out + 3 Organized KPI Tiles */}
          <div className="space-y-3 rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-2xs">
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
                <FixtureStrip
                  fixtures={player.next3Fixtures}
                  locale={locale}
                  limit={3}
                />
              )}
            </div>

            {/* Dual Bar */}
            <div className="space-y-1.5">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-pitch transition-all duration-300"
                  style={{ width: `${inShare}%` }}
                />
                <div
                  className="h-full bg-danger transition-all duration-300"
                  style={{ width: `${outShare}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                <span className="inline-flex items-center gap-1 text-pitch-strong">
                  <span>{copy.rowChartTransfersIn}:</span>
                  <span dir="ltr">{intFmt.format(player.transfersInEvent)}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-danger">
                  <span>{copy.rowChartTransfersOut}:</span>
                  <span dir="ltr">{intFmt.format(player.transfersOutEvent)}</span>
                </span>
              </div>
            </div>

            {/* 3 Balanced Compact Stats */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center">
                <span className="block truncate text-chip-gw font-semibold text-slate-500">
                  {copy.rowChartNetFlow}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "mt-0.5 block text-xs font-extrabold tabular-nums sm:text-sm",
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

              <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center">
                <span className="block truncate text-chip-gw font-semibold text-slate-500">
                  {copy.colSpeed}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "mt-0.5 block text-xs font-extrabold tabular-nums sm:text-sm",
                    player.hourlyTransferRate > 0
                      ? "text-pitch-strong"
                      : player.hourlyTransferRate < 0
                        ? "text-danger"
                        : "text-navy"
                  )}
                >
                  {formatCompactSigned(player.hourlyTransferRate)}
                </span>
              </div>

              <div className="rounded-xl bg-slate-50 px-2.5 py-2 text-center">
                <span className="block truncate text-chip-gw font-semibold text-slate-500">
                  {copy.colXpts}
                </span>
                <span
                  dir="ltr"
                  className="mt-0.5 block text-xs font-extrabold text-navy tabular-nums sm:text-sm"
                >
                  {player.gwXpts.toFixed(1)}
                </span>
              </div>
            </div>

            {player.estimatedTransfersLeft !== null && !isLocked ? (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-chip-gw font-bold text-slate-600">
                <span>{copy.rowChartEstLeft}</span>
                <span dir="ltr" className="font-extrabold text-navy tabular-nums">
                  {player.estimatedTransfersLeft === 0
                    ? copy.rowChartReadyToMove
                    : `~${compactFmt.format(player.estimatedTransfersLeft)}`}
                </span>
              </div>
            ) : null}

            {/* Owned Squad Value Strip */}
            {squadEntry ? (
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-navy/12 bg-navy/4 p-2.5 text-center tabular-nums">
                <div>
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.colPurchasePrice}
                  </span>
                  <span dir="ltr" className="text-xs font-extrabold text-navy">
                    {formatTenthsPrice(squadEntry.purchasePrice)}
                  </span>
                </div>
                <div className="border-x border-slate-200/80">
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.colPrice}
                  </span>
                  <span dir="ltr" className="text-xs font-extrabold text-navy">
                    {formatTenthsPrice(squadEntry.nowCost)}
                  </span>
                </div>
                <div>
                  <span className="block text-chip-gw font-semibold text-slate-500">
                    {copy.colSellingPrice}
                  </span>
                  <span
                    dir="ltr"
                    className="text-xs font-extrabold text-pitch-strong"
                  >
                    {formatTenthsPrice(squadEntry.sellingPrice)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {/* 3 Clean Untruncated Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDossier(player);
              }}
              className="btn-tactile-navy inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl px-2.5 text-chip-gw font-bold whitespace-nowrap sm:flex-1 sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <ExternalLink
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch"
              />
              <span>{copy.actionDossier}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onFindReplacement(player);
              }}
              className="inline-flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-chip-gw font-bold whitespace-nowrap text-navy hover:bg-slate-50 sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <TrendingUp aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{copy.actionReplacement}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCompare(player.id);
              }}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-chip-gw font-bold whitespace-nowrap text-navy hover:bg-slate-50 sm:flex-1 sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <ArrowLeftRight aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{copy.actionCompare}</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
