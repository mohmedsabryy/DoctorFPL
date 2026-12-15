"use client";

import { memo, useEffect, useId, useState } from "react";
import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  formatDreamTeamCardName,
  groupDreamTeamByLines,
} from "@/lib/dream-team-engine";
import type {
  DreamTeamMetricLens,
  DreamTeamPlayerItem,
  DreamTeamVisualMode,
} from "@/lib/dream-team-types";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { getTeamKit, getTeamKitCdnFallback } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

function formatMetricValue(
  player: DreamTeamPlayerItem,
  metric: DreamTeamMetricLens,
  locale: Locale
): string {
  const copy = getDictionary(locale).dreamTeam;
  switch (metric) {
    case "price":
      return `£${(player.nowCost / 10).toFixed(1)}m`;
    case "ownership":
      return `${player.selectedByPercent.toFixed(1)}%`;
    case "bps":
      return String(player.stats.bps);
    case "dreamteam_count":
      return format(copy.appearancesValue, { count: player.dreamteamCount });
    case "points":
    default:
      return String(player.points);
  }
}

const DreamTeamCardVisual = memo(function DreamTeamCardVisual({
  player,
  visualMode,
}: {
  player: DreamTeamPlayerItem;
  visualMode: DreamTeamVisualMode;
}) {
  const isGk = player.positionId === 1;
  const chain = playerImageChain(110);
  const [photoStep, setPhotoStep] = useState(0);
  const [kitFallback, setKitFallback] = useState(false);

  useEffect(() => {
    setPhotoStep(0);
    setKitFallback(false);
  }, [player.id, visualMode]);

  const photoExhausted = photoStep >= chain.length;
  const renderKit = visualMode === "kit" || photoExhausted;

  if (renderKit) {
    const kitSrc = kitFallback
      ? getTeamKitCdnFallback(player.team.code, isGk)
      : getTeamKit(player.team.code, isGk);
    if (!kitSrc) return null;
    return (
      /* eslint-disable-next-line @next/next/no-img-element -- Same-origin local 3D Premier League kit PNG with CDN fallback. */
      <img
        src={kitSrc}
        alt=""
        draggable={false}
        decoding="async"
        onError={() => {
          if (!kitFallback) setKitFallback(true);
        }}
        className="pointer-events-none h-full max-w-[82%] object-contain select-none drop-shadow-sm"
      />
    );
  }

  const size = chain[photoStep] ?? 110;
  const photoSrc = getPlayerImage(player.code, size);
  if (!photoSrc) return null;

  return (
    /* eslint-disable-next-line @next/next/no-img-element -- Official PL cutout with graceful size-chain fallback to 3D kit. */
    <img
      src={photoSrc}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => setPhotoStep((s) => s + 1)}
      className="pointer-events-none h-[112%] w-auto max-w-none self-start object-contain select-none"
    />
  );
});

const DreamTeamPitchBackdropSvg = memo(function DreamTeamPitchBackdropSvg() {
  const uid = useId().replace(/:/g, "");
  const floodId = `dtp_flood_${uid}`;
  const bottomShadeId = `dtp_bshade_${uid}`;

  const stripeCount = 8;
  const stripeH = 100 / stripeCount;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 660"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full select-none"
    >
      <defs>
        <radialGradient id={floodId} cx="50%" cy="22%" r="64%">
          <stop offset="0%" stopColor="var(--color-pitch)" stopOpacity="0.18" />
          <stop offset="55%" stopColor="var(--color-white)" stopOpacity="0.03" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" stopOpacity="0.22" />
        </radialGradient>
        <linearGradient id={bottomShadeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-navy-deep)" stopOpacity="0" />
          <stop offset="100%" stopColor="var(--color-navy-deep)" stopOpacity="0.26" />
        </linearGradient>
      </defs>

      {/* Mowed Turf Stripes */}
      <rect x="0" y="0" width="600" height="660" fill="var(--color-turf-stripe-b)" />
      {Array.from({ length: stripeCount }).map((_, idx) =>
        idx % 2 === 0 ? (
          <rect
            key={idx}
            x="0"
            y={`${idx * stripeH}%`}
            width="600"
            height={`${stripeH + 0.3}%`}
            fill="var(--color-turf-stripe-a)"
          />
        ) : null
      )}

      {/* Floodlight Glow & Bottom Depth Vignette */}
      <rect x="0" y="0" width="600" height="660" fill={`url(#${floodId})`} />
      <rect x="0" y="420" width="600" height="240" fill={`url(#${bottomShadeId})`} />

      {/* Crisp White Pitch Markings */}
      <g
        fill="none"
        stroke="var(--color-white)"
        strokeOpacity="0.62"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Outer Touchlines */}
        <path
          // i18n-exempt: geometric SVG path
          d="M 18 4 L 582 4 L 582 646 Q 582 652 576 652 L 24 652 Q 18 652 18 646 Z"
        />
        {/* 18-Yard Penalty Box */}
        <path
          // i18n-exempt: geometric SVG path
          d="M 148 4 L 136 122 L 464 122 L 452 4"
        />
        {/* 6-Yard Goal Box */}
        <path
          // i18n-exempt: geometric SVG path
          d="M 218 4 L 212 52 L 388 52 L 382 4"
        />
        {/* Penalty D-Arc */}
        <path
          // i18n-exempt: geometric SVG path
          d="M 236 122 Q 300 162 364 122"
        />
        {/* Corner Arcs */}
        <path
          // i18n-exempt: geometric SVG path
          d="M 32 4 Q 30 18 18 19"
          strokeWidth="1.8"
        />
        <path
          // i18n-exempt: geometric SVG path
          d="M 568 4 Q 570 18 582 19"
          strokeWidth="1.8"
        />
        {/* Halfway Line & Center Circle */}
        <line x1="18" y1="538" x2="582" y2="538" />
        <ellipse cx="300" cy="538" rx="86" ry="54" />
      </g>

      {/* Penalty & Center Spots */}
      <circle cx="300" cy="86" r="3.4" fill="var(--color-white)" fillOpacity="0.82" />
      <circle cx="300" cy="538" r="4" fill="var(--color-white)" fillOpacity="0.82" />
    </svg>
  );
});

const DreamTeamGoalNetSvg = memo(function DreamTeamGoalNetSvg() {
  const uid = useId().replace(/:/g, "");
  const netId = `dtg_net_${uid}`;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 34"
      fill="none"
      className="h-7 w-24 shrink-0 sm:h-8.5 sm:w-30"
    >
      <defs>
        <pattern id={netId} width="8" height="8" patternUnits="userSpaceOnUse">
          <path
            // i18n-exempt: geometric SVG path
            d="M 0 4 L 4 0 L 8 4 L 4 8 Z"
            fill="none"
            stroke="var(--color-white)"
            strokeOpacity="0.45"
            strokeWidth="0.9"
          />
        </pattern>
      </defs>
      <rect
        x="4"
        y="4"
        width="112"
        height="30"
        rx="2"
        fill="var(--color-navy-deep)"
        fillOpacity="0.65"
      />
      <rect x="4" y="4" width="112" height="30" fill={`url(#${netId})`} />
      <path
        // i18n-exempt: geometric SVG path
        d="M 4 34 L 4 4 L 116 4 L 116 34"
        stroke="var(--color-white)"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});

/**
 * Interactive 3D Broadcast Stadium Pitch for the Official FPL Dream Team:
 * - Strictly 11 starters (ZERO bench) in the exact official legal formation.
 * - Supports 3D Club Kits (default) & Player Cutout Photos.
 * - Highlights the official Player of the Week / Season with a mint star rim.
 */
export const DreamTeamPitch = memo(function DreamTeamPitch({
  locale,
  players,
  visualMode,
  metricLens,
  onSelectPlayer,
}: {
  locale: Locale;
  players: readonly DreamTeamPlayerItem[];
  visualMode: DreamTeamVisualMode;
  metricLens: DreamTeamMetricLens;
  onSelectPlayer: (player: DreamTeamPlayerItem) => void;
}) {
  const lines = groupDreamTeamByLines(players);
  const rows: { key: string; items: DreamTeamPlayerItem[] }[] = [
    { key: "gkp", items: lines.gkp },
    { key: "def", items: lines.def },
    { key: "mid", items: lines.mid },
    { key: "fwd", items: lines.fwd },
  ];

  const hasFiveInAnyRow =
    lines.def.length >= 5 || lines.mid.length >= 5;

  return (
    <div className="dream-team-pitch-wrap mx-auto w-full">
      {/* Top Broadcast LED Ad Boards + 3D Stadium Goal Frame */}
      <div
        dir="ltr"
        className="flex items-end justify-between gap-1.5 px-1 sm:gap-2.5 sm:px-2"
      >
        {/* Left LED Board: Lion + DOCTOR FPL */}
        <div className="dream-team-ad-ribbon flex h-7 flex-1 items-center justify-center gap-1.5 rounded-t-lg px-2 shadow-sm sm:h-8 sm:gap-2">
          <svg
            aria-hidden="true"
            viewBox="16 4 224 248"
            className="h-4.5 w-auto shrink-0 sm:h-5"
          >
            <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
            <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
          </svg>
          <span className="truncate font-heading text-xs font-black tracking-wide text-white sm:text-sm">
            {"DOCTOR " /* i18n-exempt: brand wordmark */}
            <span className="text-pitch">
              {"FPL" /* i18n-exempt: brand acronym */}
            </span>
          </span>
        </div>

        {/* Center 3D Box Goal */}
        <DreamTeamGoalNetSvg />

        {/* Right LED Board: Lion + doctorfpl.com */}
        <div className="dream-team-ad-ribbon flex h-7 flex-1 items-center justify-center gap-1.5 rounded-t-lg px-2 shadow-sm sm:h-8 sm:gap-2">
          <svg
            aria-hidden="true"
            viewBox="16 4 224 248"
            className="h-4.5 w-auto shrink-0 sm:h-5"
          >
            <path d={LION_CROWN_D} fill="var(--color-pitch)" fillRule="evenodd" />
            <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
          </svg>
          <span className="truncate text-micro font-extrabold tracking-tight text-white sm:text-xs">
            {"doctorfpl.com" /* i18n-exempt: official brand domain */}
          </span>
        </div>
      </div>

      {/* Main Stadium Pitch Canvas (Strictly 11 Starters, ZERO Bench) */}
      <div className="relative overflow-hidden rounded-b-2xl border-x border-b border-white/20 shadow-xl">
        <DreamTeamPitchBackdropSvg />

        <div className="relative z-10 flex flex-col justify-between gap-3.5 px-1.5 pt-3.5 pb-5 sm:gap-5 sm:px-4 sm:pt-5 sm:pb-7">
          {rows.map((row) => {
            const denseRow = row.items.length >= 5 || hasFiveInAnyRow && row.items.length >= 5;
            return (
              <div
                key={row.key}
                dir="ltr"
                className={cn(
                  "flex items-stretch justify-center",
                  row.items.length >= 5
                    ? "gap-1 sm:gap-2.5"
                    : row.items.length === 4
                      ? "gap-1.5 sm:gap-4"
                      : "gap-3 sm:gap-7"
                )}
              >
                {row.items.map((player) => {
                  const displayName = formatDreamTeamCardName(player.webName);
                  const metricText = formatMetricValue(
                    player,
                    metricLens,
                    locale
                  );

                  return (
                    <button
                      key={player.id}
                      type="button"
                      data-star={player.isTopPlayer ? "true" : "false"}
                      onClick={() => onSelectPlayer(player)}
                      className={cn(
                        "dream-team-pitch-card group relative flex cursor-pointer flex-col overflow-hidden rounded-xl text-center focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-95",
                        denseRow
                          ? "dream-team-card-w-dense"
                          : "dream-team-card-w"
                      )}
                    >
                      {/* Star of the Week Corner Emblem */}
                      {player.isTopPlayer ? (
                        <span
                          aria-hidden="true"
                          className="absolute end-1 top-1 z-20 flex size-4.5 items-center justify-center rounded-full bg-studio-pl-plum shadow-sm ring-1 ring-pitch/80 sm:size-5.5"
                        >
                          <svg
                            viewBox="0 0 64 64"
                            fill="none"
                            className="size-3.5 sm:size-4"
                          >
                            <path
                              d={DREAM_TEAM_STAR_PATH_D}
                              fill="var(--color-studio-fpl-mint)"
                            />
                          </svg>
                        </span>
                      ) : null}

                      {/* Kit or Player Cutout Window */}
                      <div className="dream-team-media-h relative flex w-full items-center justify-center overflow-hidden px-1 pt-1.5 pb-0.5">
                        <DreamTeamCardVisual
                          player={player}
                          visualMode={visualMode}
                        />
                      </div>

                      {/* Crisp High-Contrast Nameplate */}
                      <div className="flex h-5 items-center justify-center bg-white px-1 sm:h-6 sm:px-1.5">
                        <span
                          dir="ltr"
                          className={cn(
                            "w-full truncate font-extrabold leading-none text-navy-deep",
                            denseRow
                              ? "text-chip-gw sm:text-xs"
                              : "text-micro sm:text-xs"
                          )}
                        >
                          {displayName}
                        </span>
                      </div>

                      {/* Points / Active Metric Strip */}
                      <div
                        className={cn(
                          "flex h-5.5 items-center justify-center px-1 sm:h-6.5",
                          player.isTopPlayer
                            ? "dream-team-pts-bar-star text-navy-deep"
                            : "dream-team-pts-bar text-white"
                        )}
                      >
                        <span
                          dir="ltr"
                          className={cn(
                            "font-heading font-black leading-none tabular-nums",
                            denseRow
                              ? "text-micro sm:text-xs"
                              : "text-xs sm:text-sm"
                          )}
                        >
                          {metricText}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
