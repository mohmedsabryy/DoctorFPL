"use client";

import { memo, useCallback, useId, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Users } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { FplPositionId } from "@/lib/fpl-rules";
import {
  computeRankSwingForDeltaPoints,
  lookupWhatIfCurveRank,
  type EvaluatedSquadLive,
  type LiveSquadSlot,
  type PlayerEoDualStat,
  type PlayerFixtureBadge,
} from "@/lib/live-scoring";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import type { WhatIfRankPoint } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol, pointUnitForCount } from "./live-format";
import {
  LiveSpotlightTrio,
  type SpotlightTripletData,
} from "./live-spotlight-trio";

export type RivalPitchHighlight =
  | "shared"
  | "danger"
  | "rival_cap_edge"
  | "yours_edge";

export type WhatIfPitchOverride = {
  shownPoints: number;
  ptsDelta: number;
  effectiveMultiplier: number;
  isSimulated: boolean;
};

const exactRankFmt = new Intl.NumberFormat("en-US");

const StadiumGoalGraphic = memo(function StadiumGoalGraphic({
  compactDesktop = false,
}: {
  compactDesktop?: boolean;
}) {
  const netPatternId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 38"
      fill="none"
      className={cn(
        "h-7 w-full drop-shadow-sm sm:h-9",
        compactDesktop && "lg:h-6.5"
      )}
    >
      <defs>
        <pattern
          id={netPatternId}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 0 3 L 3 0 L 6 3 L 3 6 Z"
            className="stroke-white/35"
            strokeWidth="0.65"
          />
        </pattern>
      </defs>
      <polygon points="14,5 106,5 116,36 4,36" className="fill-navy-deep/80" />
      <polygon points="14,5 106,5 116,36 4,36" fill={`url(#${netPatternId})`} />
      <path
        d="M 4 36 V 11 L 14 5 H 106 L 116 11 V 36"
        className="stroke-white"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});

const PerspectivePitchSvg = memo(function PerspectivePitchSvg() {
  const clipId = useId();
  const stripeBands = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 470"
      preserveAspectRatio="none"
      fill="none"
      className="pointer-events-none absolute inset-0 size-full"
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M 42 0 L 558 0 L 598 240 L 598 466 L 2 466 L 2 240 Z" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect
          x="0"
          y="0"
          width="600"
          height="470"
          style={{ fill: "var(--color-turf-stripe-b)" }}
        />
        {stripeBands.map((band) =>
          band % 2 === 0 ? (
            <rect
              key={band}
              x="0"
              y={band * 58}
              width="600"
              height="58"
              style={{ fill: "var(--color-turf-stripe-a)" }}
            />
          ) : null
        )}
      </g>

      <path
        d="M 42 2 L 558 2 L 596 240 L 596 464 L 4 464 L 4 240 Z"
        className="stroke-white/75"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M 156 2 L 136 104 L 464 104 L 444 2"
        className="stroke-white/70"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M 228 2 L 220 44 L 380 44 L 372 2"
        className="stroke-white/65"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="300" cy="72" r="2.6" className="fill-white/80" />
      <path
        d="M 244 104 Q 300 138 356 104"
        className="stroke-white/70"
        strokeWidth="1.75"
      />
      <path
        d="M 42 14 Q 54 14 56 2"
        className="stroke-white/65"
        strokeWidth="1.5"
      />
      <path
        d="M 558 14 Q 546 14 544 2"
        className="stroke-white/65"
        strokeWidth="1.5"
      />
      <line
        x1="6"
        y1="322"
        x2="594"
        y2="322"
        className="stroke-white/75"
        strokeWidth="1.85"
      />
      <ellipse
        cx="300"
        cy="322"
        rx="78"
        ry="42"
        className="stroke-white/70"
        strokeWidth="1.75"
      />
      <circle cx="300" cy="322" r="3.5" className="fill-white/85" />
    </svg>
  );
});

function LedAdWing({
  brand,
  side,
  compactDesktop = false,
}: {
  brand: string;
  side: "start" | "end";
  compactDesktop?: boolean;
}) {
  return (
    <div
      className={cn(
        "bg-doctorfpl-adboard flex h-7 min-w-0 flex-1 items-center justify-center border border-white/35 px-1.5 sm:h-8 sm:px-2",
        compactDesktop && "lg:h-6 lg:px-1.5",
        side === "start" ? "rounded-ss-md" : "rounded-se-md"
      )}
    >
      <span dir="ltr" className="inline-flex items-center gap-1 sm:gap-1.5">
        <DoctorFplLogoMark
          className={cn(
            "size-3.5 shrink-0 sm:size-4",
            compactDesktop && "lg:size-3"
          )}
        />
        <span
          className={cn(
            "font-lang-wordmark text-chip-gw font-extrabold whitespace-nowrap text-navy sm:text-sm",
            compactDesktop && "lg:text-chip-gw"
          )}
        >
          {brand}
        </span>
      </span>
    </div>
  );
}

function positionShortLabel(
  posId: FplPositionId,
  pitchCopy: Dictionary["home"]["pitch"]
): string {
  switch (posId) {
    case 1:
      return pitchCopy.posGkp;
    case 2:
      return pitchCopy.posDef;
    case 3:
      return pitchCopy.posMid;
    case 4:
      return pitchCopy.posFwd;
  }
}

function formatFixtureMicro(
  badges: readonly PlayerFixtureBadge[],
  copy: Dictionary["live"]
): { text: string; isLive: boolean; isBlank: boolean } {
  if (badges.length === 0) {
    return { text: copy.badgeBlankGw, isLive: false, isBlank: true };
  }
  if (badges.length > 1) {
    const anyLive = badges.some((b) => b.started && !b.finished);
    const parts = badges.map((b) => {
      const venue = b.isHome ? copy.venueHomeShort : copy.venueAwayShort;
      if (b.started) {
        return `${b.opponentShort} ${b.homeScore ?? 0}-${b.awayScore ?? 0}`;
      }
      return `${b.opponentShort}(${venue})`;
    });
    return { text: parts.join("·"), isLive: anyLive, isBlank: false };
  }

  const b = badges[0]!;
  const venue = b.isHome ? copy.venueHomeShort : copy.venueAwayShort;
  if (b.started) {
    const score = `${b.homeScore ?? 0}-${b.awayScore ?? 0}`;
    return {
      text: `${b.opponentShort} ${score}`,
      isLive: !b.finished,
      isBlank: false,
    };
  }
  return {
    text: `${b.opponentShort} (${venue})`,
    isLive: false,
    isBlank: false,
  };
}

/**
 * Exact `Team Planner` Frosted-Glass Player Card (`.pitch-card-frame` +
 * `.planner-portrait-zoom` + circular `TeamBadge` + white nameplate +
 * Effective Ownership badge + Live Points + Color-Coded Rank Swing).
 */
const PlannerStyleLiveCard = memo(function PlannerStyleLiveCard({
  slot,
  rivalHighlight,
  simOverride,
  threatMode = false,
  compactDesktop = false,
  threatEoPercent,
  threatNetExposurePct,
  threatPerPtDrop,
  threatRanksLost,
  activeEoPercent,
  ranksSwung = 0,
  inBenchGrid = false,
  dictionary,
  onSelect,
}: {
  slot: LiveSquadSlot;
  rivalHighlight?: RivalPitchHighlight;
  simOverride?: WhatIfPitchOverride;
  threatMode?: boolean;
  compactDesktop?: boolean;
  threatEoPercent?: number;
  threatNetExposurePct?: number;
  threatPerPtDrop?: number;
  threatRanksLost?: number;
  activeEoPercent?: number;
  ranksSwung?: number;
  inBenchGrid?: boolean;
  dictionary: Dictionary;
  onSelect: (slot: LiveSquadSlot) => void;
}) {
  const copy = dictionary.live;
  const pitchCopy = dictionary.home.pitch;

  const rawWebName = slot.player?.webName ?? "---";
  const { label: displayName, sizeTier } = formatPitchDisplayName(
    rawWebName,
    "en"
  );

  const nameTextClass = compactDesktop
    ? sizeTier === "normal"
      ? "text-[length:var(--text-planner-name)] sm:text-xs lg:text-[length:var(--text-planner-name)]"
      : sizeTier === "medium"
        ? "text-[length:var(--text-planner-name-md)] tracking-tight sm:text-chip-name lg:text-[length:var(--text-planner-name-md)]"
        : "text-[length:var(--text-planner-name-sm)] tracking-tight sm:text-chip-gw lg:text-[length:var(--text-planner-name-sm)]"
    : sizeTier === "normal"
      ? "text-[length:var(--text-planner-name)] sm:text-xs"
      : sizeTier === "medium"
        ? "text-[length:var(--text-planner-name-md)] tracking-tight sm:text-chip-name"
        : "text-[length:var(--text-planner-name-sm)] tracking-tight sm:text-chip-gw";

  const fixInfo = formatFixtureMicro(slot.fixtures, copy);
  const shownPoints = simOverride
    ? simOverride.shownPoints
    : slot.isActiveScoring
      ? slot.multipliedPoints
      : slot.rawPoints;
  const hasPlayedOrLive = slot.minutes > 0 || slot.hasInPlayFixture;
  const lockedZero = slot.minutes === 0 && slot.allFixturesFinished;

  const effMult = simOverride
    ? simOverride.effectiveMultiplier
    : slot.effectiveMultiplier;
  const isActiveArmband = !threatMode && effMult >= 2;
  const isTopThreat = threatMode && slot.isCaptain;
  const isSimMode = Boolean(simOverride);
  const isStandardMyPitch = !threatMode && !rivalHighlight && !isSimMode;
  const roundedEo =
    activeEoPercent !== undefined ? Math.round(activeEoPercent) : null;

  const showRankSwingBar =
    isStandardMyPitch &&
    slot.isActiveScoring &&
    (hasPlayedOrLive || lockedZero) &&
    Math.abs(ranksSwung) >= 10;
  const isRankUp = ranksSwung > 0;
  const compactRank = showRankSwingBar
    ? formatCompactRankSymbol(ranksSwung)
    : null;

  return (
    <div
      className={cn(
        "relative flex justify-center",
        inBenchGrid
          ? "w-full min-w-0 sm:w-auto"
          : "max-w-[var(--planner-card-mobile-w)] min-w-0 flex-1 sm:max-w-none sm:flex-none"
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(slot)}
        className={cn(
          "group flex w-full cursor-pointer justify-center rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none motion-reduce:hover:translate-y-0 sm:w-[var(--planner-card-sm-w)]",
          compactDesktop && "lg:w-[var(--live-threat-card-lg-w)]"
        )}
      >
        <div
          className={cn(
            "pitch-card-frame relative box-border flex w-full flex-col overflow-hidden rounded-lg transition-all",
            simOverride?.isSimulated
              ? simOverride.ptsDelta < 0
                ? "ring-2 ring-danger shadow-md"
                : "ring-2 ring-pitch shadow-md"
              : rivalHighlight === "danger" ||
                  rivalHighlight === "rival_cap_edge" ||
                  isTopThreat
                ? "ring-2 ring-danger shadow-md"
                : rivalHighlight === "yours_edge"
                  ? "ring-2 ring-pitch-strong shadow-md"
                  : fixInfo.isLive
                    ? "ring-2 ring-pitch shadow-md"
                    : null,
            !threatMode &&
              !simOverride?.isSimulated &&
              (lockedZero || rivalHighlight === "shared") &&
              "opacity-85"
          )}
        >
          {/* Top Armband / Auto-Sub & Rival Highlight / Live Dot (zero portrait face overlap) */}
          <div className="pointer-events-none absolute inset-x-0.5 top-0.5 z-20 flex items-start justify-between gap-0.5">
            <div className="flex items-center gap-0.5">
              {isActiveArmband ? (
                <span
                  title={pitchCopy.captainAria}
                  className={cn(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-heading text-chip-gw leading-none font-extrabold shadow-xs sm:h-4.5 sm:min-w-4.5",
                    effMult === 3
                      ? "border-pitch bg-pitch text-navy-deep"
                      : "border-gold bg-navy text-gold"
                  )}
                >
                  {effMult === 3
                    ? copy.tripleCapShort
                    : pitchCopy.captainShort}
                </span>
              ) : !threatMode && slot.isViceCaptain ? (
                <span
                  title={pitchCopy.viceAria}
                  className="inline-flex size-4 items-center justify-center rounded-full border border-white/50 bg-navy font-heading text-chip-gw leading-none font-extrabold text-white shadow-xs sm:size-4.5"
                >
                  {pitchCopy.viceShort}
                </span>
              ) : null}

              {isStandardMyPitch && slot.wasAutoSubbedIn ? (
                <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs sm:size-4">
                  <ArrowUp aria-hidden="true" className="size-2.5" />
                </span>
              ) : isStandardMyPitch && slot.wasAutoSubbedOut ? (
                <span className="inline-flex size-3.5 items-center justify-center rounded-full bg-danger text-white shadow-xs sm:size-4">
                  <ArrowDown aria-hidden="true" className="size-2.5" />
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-0.5">
              {fixInfo.isLive ? (
                <span
                  aria-label={copy.badgeLiveMatch}
                  className="m-0.5 size-2 rounded-full bg-pitch animate-live-pulse"
                />
              ) : null}
            </div>
          </div>

          {/* Exact Team Planner Portrait + Club Crest */}
          <div
            className={cn(
              "relative h-[var(--planner-photo-mobile-h)] w-full overflow-hidden pt-0.5 sm:h-[var(--planner-photo-sm-h)] sm:pt-1",
              compactDesktop && "lg:h-[var(--live-threat-photo-lg-h)] lg:pt-0.5"
            )}
          >
            {slot.player ? (
              <>
                <PlayerImage
                  code={slot.player.code}
                  alt={slot.player.webName}
                  size={110}
                  priority={isStandardMyPitch && !inBenchGrid}
                  className="planner-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top"
                />
                <TeamBadge
                  code={slot.player.teamCode}
                  shortName={slot.player.teamShort}
                  className={cn(
                    "absolute end-0.5 bottom-0.5 z-10 size-3.5 rounded-full bg-white/95 p-0.5 shadow-xs sm:end-1 sm:bottom-1 sm:size-4",
                    compactDesktop && "lg:end-0.5 lg:bottom-0.5 lg:size-3.5"
                  )}
                />
              </>
            ) : null}
          </div>

          {/* White Nameplate + Points & Rank Impact Strip */}
          <div className="relative z-10 w-full border-t border-navy/20">
            <div
              dir="ltr"
              className={cn(
                "flex h-[var(--planner-name-mobile-h)] items-center justify-center overflow-hidden bg-white px-0.5 text-center font-sans leading-none font-extrabold text-navy sm:h-[var(--planner-name-sm-h)]",
                compactDesktop && "lg:h-[var(--live-threat-name-lg-h)]",
                nameTextClass
              )}
            >
              <span className="truncate">{displayName}</span>
            </div>

            <div
              className={cn(
                "w-full",
                isStandardMyPitch ||
                  Boolean(rivalHighlight) ||
                  threatMode ||
                  isSimMode
                  ? compactDesktop
                    ? "h-[var(--live-pitch-data-mobile-h)] sm:h-[var(--live-pitch-data-sm-h)] lg:h-[var(--live-threat-data-lg-h)]"
                    : "h-[var(--live-pitch-data-mobile-h)] sm:h-[var(--live-pitch-data-sm-h)]"
                  : "h-[var(--planner-data-mobile-h)] sm:h-[var(--planner-data-sm-h)]"
              )}
            >
              {isSimMode && simOverride ? (
                /* Interactive What-If Pitch Mode: Row 1 = Simulated Points | EO%, Row 2 = Delta (+16 / -4) or Fixture */
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className="flex items-center justify-center gap-1 border-t border-white/10 bg-navy px-0.5 text-center font-heading leading-none whitespace-nowrap tabular-nums sm:gap-1.5"
                  >
                    <span
                      className={cn(
                        "text-[length:var(--text-pitch-stat)] font-black sm:text-xs",
                        simOverride.ptsDelta > 0
                          ? "text-pitch"
                          : simOverride.ptsDelta < 0
                            ? "text-danger"
                            : "text-white"
                      )}
                    >
                      {hasPlayedOrLive || lockedZero || simOverride.isSimulated
                        ? shownPoints
                        : "–"}
                    </span>
                    {roundedEo !== null ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-px shrink-0 bg-white/25 sm:h-3"
                        />
                        <span
                          className={cn(
                            "text-[length:var(--text-live-pitch-eo)] font-extrabold sm:text-[length:var(--text-live-pitch-eo-sm)]",
                            roundedEo >= 100 ? "text-gold" : "text-white/80"
                          )}
                        >
                          {roundedEo}%
                        </span>
                      </>
                    ) : null}
                  </div>
                  {simOverride.ptsDelta !== 0 ? (
                    <div
                      dir="ltr"
                      className={cn(
                        "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-live-pitch-rank)] leading-none font-black whitespace-nowrap tabular-nums sm:text-[length:var(--text-live-pitch-rank-sm)]",
                        simOverride.ptsDelta > 0
                          ? "live-pitch-impact-up"
                          : "live-pitch-impact-down"
                      )}
                    >
                      <span>
                        {simOverride.ptsDelta > 0
                          ? `+${simOverride.ptsDelta}`
                          : simOverride.ptsDelta}
                      </span>
                    </div>
                  ) : (
                    <div
                      dir="ltr"
                      className={cn(
                        "flex items-center justify-center border-t border-slate-200 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold tracking-tight whitespace-nowrap uppercase tabular-nums sm:text-chip-gw",
                        fixInfo.isLive
                          ? "bg-pitch-soft text-pitch-strong"
                          : "bg-slate-100 text-navy"
                      )}
                    >
                      {fixInfo.text}
                    </div>
                  )}
                </div>
              ) : threatMode ? (
                /* Threat Pitch Card: supports Played Hurt (▼ -ranks), Live (● pts | -EO%), and Upcoming (OPP | -EO% + -ranks/pt watch bar) */
                (() => {
                  const shownThreatEo = Math.round(
                    threatNetExposurePct ?? threatEoPercent ?? 0
                  );
                  const isUpcomingThreat =
                    !hasPlayedOrLive && !lockedZero && slot.hasRemainingFixture;
                  const firstFix = slot.fixtures[0];
                  const oppCompact = firstFix ? firstFix.opponentShort : "–";
                  const perPt = Math.abs(threatPerPtDrop ?? 0);

                  return (
                    <div className="grid h-full grid-rows-2">
                      <div
                        dir="ltr"
                        className="flex items-center justify-center gap-1 border-t border-white/10 bg-navy px-0.5 text-center font-heading leading-none whitespace-nowrap tabular-nums sm:gap-1.5"
                      >
                        {isUpcomingThreat ? (
                          <span className="text-[length:var(--text-live-pitch-eo)] font-extrabold text-white/85 sm:text-[length:var(--text-live-pitch-eo-sm)]">
                            {oppCompact}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 text-[length:var(--text-pitch-stat)] font-black sm:text-xs",
                              hasPlayedOrLive || lockedZero
                                ? slot.rawPoints >= 8
                                  ? "text-danger"
                                  : "text-white"
                                : "text-white/55"
                            )}
                          >
                            {fixInfo.isLive ? (
                              <span className="size-1.5 shrink-0 rounded-full bg-danger animate-live-pulse" />
                            ) : null}
                            <span>
                              {hasPlayedOrLive || lockedZero
                                ? slot.rawPoints
                                : "–"}
                            </span>
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-px shrink-0 bg-white/25 sm:h-3"
                        />
                        <span
                          className={cn(
                            "text-[length:var(--text-live-pitch-eo)] font-extrabold sm:text-[length:var(--text-live-pitch-eo-sm)]",
                            shownThreatEo >= 80
                              ? "text-gold"
                              : isUpcomingThreat
                                ? "text-gold/90"
                                : "text-white/85"
                          )}
                        >
                          -{shownThreatEo}%
                        </span>
                      </div>

                      {(threatRanksLost ?? 0) >= 10 ? (
                        <div
                          dir="ltr"
                          className="live-threat-loss-bar flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-live-pitch-rank)] leading-none font-black tracking-tight whitespace-nowrap tabular-nums sm:text-[length:var(--text-live-pitch-rank-sm)]"
                        >
                          <span>
                            {`▼ -${formatCompactRankSymbol(threatRanksLost ?? 0)}`}
                          </span>
                        </div>
                      ) : (isUpcomingThreat || fixInfo.isLive) && perPt >= 10 ? (
                        <div
                          className={cn(
                            "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-badge-micro)] leading-none font-black tracking-tight whitespace-nowrap tabular-nums sm:text-[length:var(--text-live-pitch-eo)]",
                            fixInfo.isLive
                              ? "live-threat-live-bar"
                              : "live-threat-upcoming-bar"
                          )}
                        >
                          <span className="inline-flex items-center gap-0.5 truncate">
                            <span dir="ltr">
                              -{formatCompactRankSymbol(perPt)}
                            </span>
                            <span>/{copy.threatPerPtUnit}</span>
                          </span>
                        </div>
                      ) : (
                        <div
                          dir="ltr"
                          className="flex items-center justify-center border-t border-slate-200 bg-slate-100 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold tracking-tight whitespace-nowrap uppercase tabular-nums text-navy sm:text-chip-gw"
                        >
                          {fixInfo.text}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : isStandardMyPitch ? (
                /* DoctorFPL My Team Pitch Card: Row 1 = Points | EO%, Row 2 = Exact Rank Places Swung (or Fixture) */
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className="flex items-center justify-center gap-1 border-t border-white/10 bg-navy px-0.5 text-center font-heading leading-none whitespace-nowrap tabular-nums sm:gap-1.5"
                  >
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 text-[length:var(--text-pitch-stat)] font-black sm:text-xs",
                        hasPlayedOrLive || lockedZero
                          ? shownPoints >= 8
                            ? "text-pitch"
                            : "text-white"
                          : "text-white/55"
                      )}
                    >
                      {fixInfo.isLive ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-pitch animate-live-pulse" />
                      ) : null}
                      <span>
                        {hasPlayedOrLive || lockedZero ? shownPoints : "–"}
                      </span>
                      {slot.provisionalBonus > 0 && slot.isActiveScoring ? (
                        <span className="text-[length:var(--text-badge-micro)] text-sky-bright">
                          +{slot.provisionalBonus * slot.effectiveMultiplier}*
                        </span>
                      ) : null}
                    </span>

                    {roundedEo !== null ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-px shrink-0 bg-white/25 sm:h-3"
                        />
                        <span
                          title={format(copy.trioEoShort, { eo: roundedEo })}
                          className={cn(
                            "text-[length:var(--text-live-pitch-eo)] font-extrabold sm:text-[length:var(--text-live-pitch-eo-sm)]",
                            roundedEo >= 100 ? "text-gold" : "text-white/80"
                          )}
                        >
                          {roundedEo}%
                        </span>
                      </>
                    ) : null}
                  </div>

                  {showRankSwingBar && compactRank ? (
                    <div
                      dir="ltr"
                      className={cn(
                        "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-live-pitch-rank)] leading-none font-black tracking-tight whitespace-nowrap tabular-nums sm:text-[length:var(--text-live-pitch-rank-sm)]",
                        isRankUp
                          ? "live-pitch-impact-up"
                          : "live-pitch-impact-down"
                      )}
                    >
                      <span>
                        {isRankUp ? `▲ +${compactRank}` : `▼ -${compactRank}`}
                      </span>
                    </div>
                  ) : (
                    <div
                      dir="ltr"
                      className={cn(
                        "flex items-center justify-center border-t border-slate-200 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold tracking-tight whitespace-nowrap uppercase tabular-nums sm:text-chip-gw",
                        fixInfo.isLive
                          ? "bg-pitch-soft text-pitch-strong"
                          : "bg-slate-100 text-navy"
                      )}
                    >
                      {fixInfo.text}
                    </div>
                  )}
                </div>
              ) : (
                /* Rival Pitch Mode (Zero Portrait Overlap): Row 1 = Points (or Fixture), Row 2 = Color-Coded Status Bar */
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center gap-0.5 border-t border-white/10 bg-navy px-0.5 text-center font-heading text-[length:var(--text-pitch-stat)] leading-none font-black whitespace-nowrap tabular-nums sm:text-xs",
                      hasPlayedOrLive || lockedZero
                        ? shownPoints >= 8
                          ? "text-pitch"
                          : "text-white"
                        : "text-white/75"
                    )}
                  >
                    {fixInfo.isLive ? (
                      <span className="size-1.5 shrink-0 rounded-full bg-pitch animate-live-pulse" />
                    ) : null}
                    <span>
                      {hasPlayedOrLive || lockedZero
                        ? shownPoints
                        : fixInfo.text}
                    </span>
                  </div>
                  <div
                    className={cn(
                      "flex items-center justify-center border-t px-0.5 text-center text-[length:var(--text-badge-micro)] leading-none font-extrabold whitespace-nowrap sm:text-[length:var(--text-live-micro)]",
                      rivalHighlight === "yours_edge"
                        ? "live-pitch-impact-up border-white/15"
                        : rivalHighlight === "danger" ||
                            rivalHighlight === "rival_cap_edge"
                          ? "live-pitch-impact-down border-white/15"
                          : "border-slate-200 bg-slate-200/95 text-slate-700"
                    )}
                  >
                    {rivalHighlight === "yours_edge"
                      ? copy.rivalPitchYoursBadge
                      : rivalHighlight === "rival_cap_edge"
                        ? copy.rivalPitchCapDangerBadge
                        : rivalHighlight === "danger"
                          ? copy.rivalPitchDangerBadge
                          : copy.rivalPitchSharedBadge}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </button>
    </div>
  );
});

export const LivePitchView = memo(function LivePitchView({
  squad,
  playerEoMap,
  whatIfCurve,
  postSubsRank,
  liveTotalPoints,
  spotlightsNear,
  spotlightsTop10k,
  eoTierProp,
  onEoTierChange,
  hideSpotlights = false,
  stretchDesktop = false,
  desktopCardFrame = false,
  compactDesktop = false,
  rivalHighlightByElement,
  simOverrideByElement,
  onCardClick,
  threatMode = false,
  threatRanksLostByElement,
  userMultiplierByElement,
  ranksPerPoint,
  totalManagers,
  locale,
  compactHeader = false,
}: {
  squad: EvaluatedSquadLive;
  playerEoMap?: Record<number, PlayerEoDualStat>;
  whatIfCurve?: readonly WhatIfRankPoint[];
  postSubsRank?: number;
  liveTotalPoints?: number;
  spotlightsNear?: SpotlightTripletData;
  spotlightsTop10k?: SpotlightTripletData;
  eoTierProp?: "near" | "top10k";
  onEoTierChange?: (next: "near" | "top10k") => void;
  hideSpotlights?: boolean;
  stretchDesktop?: boolean;
  desktopCardFrame?: boolean;
  compactDesktop?: boolean;
  rivalHighlightByElement?: Record<number, RivalPitchHighlight>;
  simOverrideByElement?: Record<number, WhatIfPitchOverride>;
  onCardClick?: (slot: LiveSquadSlot) => void;
  threatMode?: boolean;
  threatRanksLostByElement?: Record<number, number>;
  userMultiplierByElement?: Record<number, number>;
  ranksPerPoint?: number;
  totalManagers?: number;
  locale: Locale;
  compactHeader?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;
  const pitchCopy = dictionary.home.pitch;
  const plannerPitchCopy = dictionary.planner.pitch;

  const [internalEoTier, setInternalEoTier] = useState<"near" | "top10k">(
    "near"
  );
  const [, startTransition] = useTransition();
  const eoTier = eoTierProp ?? internalEoTier;
  const handleSetEoTier = (next: "near" | "top10k") => {
    startTransition(() => {
      setInternalEoTier(next);
      onEoTierChange?.(next);
    });
  };
  const [selectedSlot, setSelectedSlot] = useState<LiveSquadSlot | null>(null);
  const handleSelectSlot = useCallback(
    (slot: LiveSquadSlot) => {
      if (onCardClick) onCardClick(slot);
      else setSelectedSlot(slot);
    },
    [onCardClick]
  );

  const starterRowsByPos = useMemo(() => {
    return {
      1: squad.pitchStarters.filter((s) => s.positionId === 1),
      2: squad.pitchStarters.filter((s) => s.positionId === 2),
      3: squad.pitchStarters.filter((s) => s.positionId === 3),
      4: squad.pitchStarters.filter((s) => s.positionId === 4),
    } as const;
  }, [squad.pitchStarters]);

  const slotMap = useMemo(() => {
    const map = new Map<number, LiveSquadSlot>();
    for (const s of [...squad.pitchStarters, ...squad.benchSlots]) {
      map.set(s.element, s);
    }
    return map;
  }, [squad.pitchStarters, squad.benchSlots]);

  const {
    eoByElement,
    ranksSwungByElement,
    threatNetExposureByElement,
    threatPerPtDropByElement,
  } = useMemo(() => {
    const eoOut: Record<number, number> = {};
    const swingsOut: Record<number, number> = {};
    const netExpOut: Record<number, number> = {};
    const perPtOut: Record<number, number> = {};
    const baseScore = liveTotalPoints ?? squad.liveTotalPoints;
    const baseRank = postSubsRank ?? 0;

    for (const slot of [...squad.pitchStarters, ...squad.benchSlots]) {
      const stat = playerEoMap?.[slot.element];
      const pct =
        eoTier === "near"
          ? (stat?.nearEo ?? slot.player?.selectedByPercent ?? 0)
          : (stat?.top10kEo ?? slot.player?.selectedByPercent ?? 0);
      eoOut[slot.element] = pct;

      if (threatMode) {
        const userMult = userMultiplierByElement?.[slot.element] ?? 0;
        const netExp = Math.max(0, pct - userMult * 100);
        netExpOut[slot.element] = netExp;
        perPtOut[slot.element] = Math.abs(
          computeRankSwingForDeltaPoints({
            netPointsDelta: -(netExp / 100),
            liveTotalPoints: baseScore,
            postSubsRank: baseRank,
            whatIfCurve,
            ranksPerPoint,
            totalManagers,
          })
        );
      } else if (
        slot.isActiveScoring &&
        baseRank > 0 &&
        whatIfCurve &&
        whatIfCurve.length > 0 &&
        (slot.minutes > 0 || slot.hasInPlayFixture || slot.allFixturesFinished)
      ) {
        const netPts = (slot.effectiveMultiplier - pct / 100) * slot.rawPoints;
        if (Math.abs(netPts) >= 0.05) {
          const rankWithout = lookupWhatIfCurveRank(
            baseScore - netPts,
            whatIfCurve,
            baseRank
          );
          swingsOut[slot.element] = rankWithout - baseRank;
        } else {
          swingsOut[slot.element] = 0;
        }
      }
    }
    return {
      eoByElement: eoOut,
      ranksSwungByElement: swingsOut,
      threatNetExposureByElement: netExpOut,
      threatPerPtDropByElement: perPtOut,
    };
  }, [
    squad.pitchStarters,
    squad.benchSlots,
    squad.liveTotalPoints,
    playerEoMap,
    eoTier,
    threatMode,
    userMultiplierByElement,
    whatIfCurve,
    postSubsRank,
    liveTotalPoints,
    ranksPerPoint,
    totalManagers,
  ]);

  const activeViceSlot = squad.viceCaptainActivated
    ? [...squad.pitchStarters, ...squad.benchSlots].find(
        (s) => s.viceCaptainActivated
      ) ?? null
    : null;

  const activeTriplet =
    eoTier === "near"
      ? spotlightsNear
      : (spotlightsTop10k ?? spotlightsNear);

  return (
    <div
      className={cn(
        "space-y-3",
        stretchDesktop && "lg:flex lg:h-full lg:flex-col lg:space-y-0",
        stretchDesktop && !desktopCardFrame && "lg:gap-3",
        desktopCardFrame &&
          "lg:overflow-hidden lg:rounded-2xl lg:border lg:border-slate-200/90 lg:bg-white lg:shadow-xs"
      )}
    >
      {/* Sleek Single-Row Effective Ownership Tier Switcher (My Rank | Top 10k) */}
      {!compactHeader && !threatMode && !rivalHighlightByElement ? (
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white px-3 py-1.5 shadow-2xs",
            desktopCardFrame &&
              "lg:min-h-[var(--live-dual-pitch-head-h)] lg:rounded-none lg:border-0 lg:border-b lg:border-slate-100 lg:px-4 lg:py-3 lg:shadow-none"
          )}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[length:var(--text-live-sub)] font-extrabold text-navy sm:text-xs">
            <Users
              aria-hidden="true"
              className="size-3.5 shrink-0 text-pitch-strong"
            />
            <span className="truncate">{copy.pitchEoToggleLabel}</span>
          </span>

          <div className="inline-flex shrink-0 items-center rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => handleSetEoTier("near")}
              className={cn(
                "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                eoTier === "near"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoMyRank}
            </button>
            <button
              type="button"
              onClick={() => handleSetEoTier("top10k")}
              className={cn(
                "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                eoTier === "top10k"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.pitchEoTop10k}
            </button>
          </div>
        </div>
      ) : null}

      {/* Auto-Sub / Vice Handover Banner */}
      {squad.appliedAutoSubs.length > 0 || activeViceSlot?.player ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1.5 rounded-xl border border-pitch-strong/25 bg-pitch-soft px-3 py-1.5 text-micro font-semibold text-pitch-strong",
            desktopCardFrame && "lg:mx-3 lg:mt-2.5"
          )}
        >
          {squad.appliedAutoSubs.map((sub, idx) => {
            const inPlayer =
              slotMap.get(sub.elementIn)?.player?.webName ?? `#${sub.elementIn}`;
            const outPlayer =
              slotMap.get(sub.elementOut)?.player?.webName ??
              `#${sub.elementOut}`;
            return (
              <span
                key={`${sub.elementIn}-${sub.elementOut}`}
                className="font-bold"
              >
                {idx > 0 ? " · " : ""}
                {format(copy.autoSubSwapItem, {
                  inName: inPlayer,
                  outName: outPlayer,
                })}
              </span>
            );
          })}
          {activeViceSlot?.player ? (
            <span>
              {format(copy.vicePromotedNotice, {
                name: activeViceSlot.player.webName,
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Exact Team Planner 3D Stadium Stage + Overlapping Frosted Bench */}
      <div
        className={cn(
          desktopCardFrame && "lg:flex lg:flex-1 lg:flex-col lg:p-3"
        )}
      >
        <div
          className={cn(
            "bg-pitch-card overflow-hidden rounded-2xl border border-navy/15 pt-2 pb-1 shadow-md sm:pt-3",
            stretchDesktop && "lg:flex lg:flex-1 lg:flex-col lg:justify-between"
          )}
        >
        {/* Goal + DoctorFPL LED Ad Wings */}
        <div className="relative z-10 mx-auto flex w-[var(--planner-top-span)] items-end">
          <LedAdWing
            brand={plannerPitchCopy.adBannerBrand}
            side="start"
            compactDesktop={compactDesktop}
          />
          <div
            className={cn(
              "w-[var(--planner-goal-mobile-w)] shrink-0 sm:w-[var(--pitch-goal-w)]",
              compactDesktop && "lg:w-[var(--live-threat-goal-lg-w)]"
            )}
          >
            <StadiumGoalGraphic compactDesktop={compactDesktop} />
          </div>
          <LedAdWing
            brand={plannerPitchCopy.adBannerBrand}
            side="end"
            compactDesktop={compactDesktop}
          />
        </div>

        {/* 3D Trapezoid Turf + 4 Positional Rows */}
        <div
          className={cn(
            "relative z-10 px-1 pt-1.5 pb-7 sm:px-3 sm:pt-2.5 sm:pb-10",
            compactDesktop && "lg:px-1.5 lg:pt-1.5 lg:pb-7"
          )}
        >
          <PerspectivePitchSvg />

          <div
            className={cn(
              "relative z-10 flex flex-col gap-1.5 sm:gap-2.5",
              compactDesktop && "lg:gap-1.5"
            )}
          >
            {([1, 2, 3, 4] as const).map((posId) => {
              const rowSlots = starterRowsByPos[posId];
              if (rowSlots.length === 0) return null;
              return (
                <div
                  key={posId}
                  className={cn(
                    "relative z-10 flex w-full items-start justify-center gap-1 px-0.5 sm:gap-2.5 sm:px-2",
                    compactDesktop && "lg:gap-1.5 lg:px-1"
                  )}
                >
                  {rowSlots.map((slot) => (
                    <PlannerStyleLiveCard
                      key={slot.element}
                      slot={slot}
                      rivalHighlight={rivalHighlightByElement?.[slot.element]}
                      simOverride={simOverrideByElement?.[slot.element]}
                      threatMode={threatMode}
                      compactDesktop={compactDesktop}
                      threatEoPercent={eoByElement[slot.element]}
                      threatNetExposurePct={
                        threatNetExposureByElement[slot.element]
                      }
                      threatPerPtDrop={threatPerPtDropByElement[slot.element]}
                      threatRanksLost={threatRanksLostByElement?.[slot.element]}
                      activeEoPercent={eoByElement[slot.element]}
                      ranksSwung={ranksSwungByElement[slot.element]}
                      dictionary={dictionary}
                      onSelect={handleSelectSlot}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* Overlapping Frosted Substitutes Bench Tray */}
        <div
          className={cn(
            "bg-pitch-bench-tray relative z-10 mx-1.5 -mt-5 mb-2 rounded-2xl px-1.5 py-2 text-white sm:mx-5 sm:-mt-6 sm:mb-2.5 sm:px-4 sm:py-2.5",
            compactDesktop && "lg:mx-2.5 lg:-mt-5 lg:mb-2 lg:px-2 lg:py-2",
            squad.activeChip === "bboost" && "planner-bench-boost-tray"
          )}
        >
          <div
            className={cn(
              "grid grid-cols-4 items-start gap-1 sm:flex sm:justify-center sm:gap-3.5",
              compactDesktop && "lg:gap-2"
            )}
          >
            {squad.benchSlots.map((slot, index) => {
              const slotLabel = threatMode
                ? positionShortLabel(slot.positionId, pitchCopy)
                : index === 0
                  ? pitchCopy.benchGk
                  : format(pitchCopy.benchSlotOrdered, {
                      order: index,
                      pos: positionShortLabel(slot.positionId, pitchCopy),
                    });

              return (
                <div
                  key={slot.element}
                  className="relative flex min-w-0 flex-col items-center gap-0.5"
                >
                  <span
                    className={cn(
                      "font-heading text-chip-gw font-extrabold tracking-wide text-white/90 sm:text-xs",
                      compactDesktop && "lg:text-chip-gw"
                    )}
                  >
                    {slotLabel}
                  </span>
                  <PlannerStyleLiveCard
                    slot={slot}
                    rivalHighlight={rivalHighlightByElement?.[slot.element]}
                    simOverride={simOverrideByElement?.[slot.element]}
                    threatMode={threatMode}
                    compactDesktop={compactDesktop}
                    threatEoPercent={playerEoMap?.[slot.element]?.nearEo}
                    threatRanksLost={threatRanksLostByElement?.[slot.element]}
                    activeEoPercent={eoByElement[slot.element]}
                    ranksSwung={ranksSwungByElement[slot.element]}
                    inBenchGrid
                    dictionary={dictionary}
                    onSelect={onCardClick ?? setSelectedSlot}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      </div>

      {/* 3-Card Spotlight Trio (Gameweek Hero · Gameweek Letdown · Rank Crusher) */}
      {!hideSpotlights &&
      !threatMode &&
      !rivalHighlightByElement &&
      !simOverrideByElement &&
      activeTriplet ? (
        <LiveSpotlightTrio triplet={activeTriplet} locale={locale} />
      ) : null}

      {/* Player Live Points Breakdown Dialog */}
      <Dialog
        open={selectedSlot !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSlot(null);
        }}
      >
        <DialogContent className="max-w-md overflow-x-hidden">
          {selectedSlot ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  {selectedSlot.player ? (
                    <div className="relative flex size-13 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                      <PlayerImage
                        code={selectedSlot.player.code}
                        alt={selectedSlot.player.webName}
                        size={110}
                        className="size-full object-contain object-bottom pt-0.5"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 text-start">
                    <DialogTitle
                      dir="ltr"
                      className="text-base font-extrabold text-navy"
                    >
                      {selectedSlot.player?.webName ?? `#${selectedSlot.element}`}
                    </DialogTitle>
                    <DialogDescription className="flex items-center gap-1.5 text-xs font-semibold">
                      {selectedSlot.player ? (
                        <span dir="ltr">
                          {selectedSlot.player.teamShort} ·{" "}
                          {selectedSlot.player.positionShort}
                        </span>
                      ) : null}
                      <span>·</span>
                      <span>{copy.playerBreakdownTitle}</span>
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-2 py-1">
                {selectedSlot.fixtures.map((fix) => (
                  <div
                    key={fix.fixtureId}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-navy"
                  >
                    <span dir="ltr">
                      {fix.opponentShort} (
                      {fix.isHome ? copy.venueHomeShort : copy.venueAwayShort})
                    </span>
                    {fix.started ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "tabular-nums",
                          !fix.finished ? "text-pitch-strong" : "text-navy"
                        )}
                      >
                        {fix.homeScore ?? 0} - {fix.awayScore ?? 0}{" "}
                        {fix.finished
                          ? `(${copy.badgeFullTime})`
                          : `(${copy.badgeLiveMatch})`}
                      </span>
                    ) : fix.kickoffTime ? (
                      <LocalTime
                        iso={fix.kickoffTime}
                        locale={locale}
                        variant="fixtureKickoff"
                        className="text-muted-foreground"
                      />
                    ) : null}
                  </div>
                ))}

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3.5">
                  <div className="flex items-center justify-between py-2 text-xs">
                    <span className="text-muted-foreground">
                      {copy.statMinutes}
                    </span>
                    <span
                      className="font-bold text-navy tabular-nums"
                      dir="ltr"
                    >
                      {selectedSlot.minutes}&apos;
                    </span>
                  </div>
                  {selectedSlot.goals > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statGoals}
                      </span>
                      <span
                        className="font-bold text-pitch-strong tabular-nums"
                        dir="ltr"
                      >
                        {selectedSlot.goals}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.assists > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statAssists}
                      </span>
                      <span
                        className="font-bold text-pitch-strong tabular-nums"
                        dir="ltr"
                      >
                        {selectedSlot.assists}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.saves > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statSaves}
                      </span>
                      <span
                        className="font-bold text-navy tabular-nums"
                        dir="ltr"
                      >
                        {selectedSlot.saves}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.defcon > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statDefcon}
                      </span>
                      <span
                        className="font-bold text-navy tabular-nums"
                        dir="ltr"
                      >
                        {selectedSlot.defcon}
                        {selectedSlot.defconTarget
                          ? `/${selectedSlot.defconTarget}`
                          : ""}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.yellowCards > 0 || selectedSlot.redCards > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statCards}
                      </span>
                      <span className="font-bold text-danger tabular-nums">
                        {selectedSlot.redCards > 0
                          ? format(copy.redCardsTag, {
                              count: selectedSlot.redCards,
                            })
                          : format(copy.yellowCardsTag, {
                              count: selectedSlot.yellowCards,
                            })}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.confirmedBonus > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statOfficialBonus}
                      </span>
                      <span
                        className="font-bold text-pitch-strong tabular-nums"
                        dir="ltr"
                      >
                        +{selectedSlot.confirmedBonus}
                      </span>
                    </div>
                  ) : selectedSlot.provisionalBonus > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statProvisionalBonus}
                      </span>
                      <span
                        className="font-bold text-sky-strong tabular-nums"
                        dir="ltr"
                      >
                        +{selectedSlot.provisionalBonus}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between py-2 text-xs">
                    <span className="text-muted-foreground">
                      {copy.statMultiplier}
                    </span>
                    <span
                      className="font-bold text-navy tabular-nums"
                      dir="ltr"
                    >
                      {selectedSlot.effectiveMultiplier}×
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="font-bold text-navy">
                      {copy.statTotalContribution}
                    </span>
                    <span
                      className="font-extrabold text-pitch-strong tabular-nums"
                      dir="ltr"
                    >
                      {selectedSlot.isActiveScoring
                        ? selectedSlot.multipliedPoints
                        : selectedSlot.rawPoints}
                    </span>
                  </div>
                </div>

                {!threatMode &&
                !rivalHighlightByElement &&
                eoByElement[selectedSlot.element] !== undefined ? (
                  (() => {
                    const slotEo = eoByElement[selectedSlot.element] ?? 0;
                    const effMult = selectedSlot.isActiveScoring
                      ? selectedSlot.effectiveMultiplier
                      : 0;
                    const netPtsVal =
                      Math.round(
                        (effMult - slotEo / 100) * selectedSlot.rawPoints * 100
                      ) / 100;
                    const slotSwing =
                      ranksSwungByElement[selectedSlot.element] ?? 0;
                    const absPts = Math.abs(netPtsVal).toFixed(2);
                    const ptsUnit = pointUnitForCount(
                      Math.round(Math.abs(netPtsVal)),
                      copy
                    );

                    return (
                      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5">
                        <div className="py-2 text-[length:var(--text-live-sub)] font-extrabold tracking-wide text-navy">
                          {copy.popupImpactHeading}
                        </div>
                        <div className="flex items-center justify-between py-2 text-xs">
                          <span className="text-muted-foreground">
                            {eoTier === "near"
                              ? copy.statEffectiveEoNear
                              : copy.statEffectiveEoTop10k}
                          </span>
                          <span
                            dir="ltr"
                            className="inline-block font-bold text-navy tabular-nums"
                          >
                            {slotEo.toFixed(1)}%
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-2 text-xs">
                          <span className="text-muted-foreground">
                            {copy.statNetPointsEdge}
                          </span>
                          <span
                            className={cn(
                              "font-bold tabular-nums",
                              netPtsVal > 0.04
                                ? "text-pitch-strong"
                                : netPtsVal < -0.04
                                  ? "text-danger"
                                  : "text-navy"
                            )}
                          >
                            <span dir="ltr" className="inline-block">
                              {netPtsVal > 0.04
                                ? `+${absPts}`
                                : netPtsVal < -0.04
                                  ? `-${absPts}`
                                  : "0.00"}
                            </span>{" "}
                            {ptsUnit}
                          </span>
                        </div>
                        {selectedSlot.isActiveScoring &&
                        (selectedSlot.minutes > 0 ||
                          selectedSlot.hasInPlayFixture ||
                          selectedSlot.allFixturesFinished) ? (
                          <div className="flex items-center justify-between py-2.5 text-xs">
                            <span className="font-bold text-navy">
                              {copy.statRankPlacesImpact}
                            </span>
                            <span
                              className={cn(
                                "font-extrabold tabular-nums",
                                slotSwing > 0
                                  ? "text-pitch-strong"
                                  : slotSwing < 0
                                    ? "text-danger"
                                    : "text-navy"
                              )}
                            >
                              <span dir="ltr" className="inline-block">
                                {slotSwing > 0
                                  ? `▲ +${exactRankFmt.format(Math.abs(slotSwing))}`
                                  : slotSwing < 0
                                    ? `▼ -${exactRankFmt.format(Math.abs(slotSwing))}`
                                    : "0"}
                              </span>
                            </span>
                          </div>
                        ) : null}
                      </div>
                    );
                  })()
                ) : null}

                {selectedSlot.player ? (
                  <div className="pt-1">
                    <Button asChild variant="outline" className="w-full">
                      <Link
                        href={`${localePath(locale, "/players")}?player=${selectedSlot.player.id}`}
                      >
                        {copy.openFullProfileAction}
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
});
