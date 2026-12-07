"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, LayoutGrid, List } from "lucide-react";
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
import type {
  EvaluatedSquadLive,
  LiveSquadSlot,
  PlayerEoDualStat,
  PlayerFixtureBadge,
} from "@/lib/live-scoring";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { cn } from "@/lib/utils";
import { formatCompactRankPlaces } from "./live-format";

export type LivePitchLens = "points" | "radar";
export type RivalPitchHighlight = "shared" | "danger" | "rival_cap_edge";

function StadiumGoalGraphic() {
  const netPatternId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 38"
      fill="none"
      className="h-7 w-full drop-shadow-sm sm:h-9"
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
}

function PerspectivePitchSvg() {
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
}

function LedAdWing({ brand, side }: { brand: string; side: "start" | "end" }) {
  return (
    <div
      className={cn(
        "bg-doctorfpl-adboard flex h-7 min-w-0 flex-1 items-center justify-center border border-white/35 px-1.5 sm:h-8 sm:px-2",
        side === "start" ? "rounded-ss-md" : "rounded-se-md"
      )}
    >
      <span dir="ltr" className="inline-flex items-center gap-1 sm:gap-1.5">
        <DoctorFplLogoMark className="size-3.5 shrink-0 sm:size-4" />
        <span className="font-lang-wordmark text-chip-gw font-extrabold whitespace-nowrap text-navy sm:text-sm">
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

function posPillClass(posShort: string): string {
  switch (posShort) {
    case "GKP":
      return "pos-pill-gkp";
    case "DEF":
      return "pos-pill-def";
    case "MID":
      return "pos-pill-mid";
    case "FWD":
      return "pos-pill-fwd";
    default:
      return "bg-muted text-muted-foreground";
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
 * `.planner-portrait-zoom` + circular `TeamBadge` + white nameplate + 2-row
 * data zone) adapted for 3 Live Matchday Lenses (`Points`, `Impact`, `BPS/DEFCON`).
 */
function PlannerStyleLiveCard({
  slot,
  lens,
  rivalHighlight,
  threatMode = false,
  threatEoPercent,
  threatRanksLost,
  inBenchGrid = false,
  dictionary,
  onSelect,
}: {
  slot: LiveSquadSlot;
  lens: LivePitchLens;
  rivalHighlight?: RivalPitchHighlight;
  threatMode?: boolean;
  threatEoPercent?: number;
  threatRanksLost?: number;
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

  const nameTextClass =
    sizeTier === "normal"
      ? "text-[length:var(--text-planner-name)] sm:text-xs"
      : sizeTier === "medium"
        ? "text-[length:var(--text-planner-name-md)] tracking-tight sm:text-chip-name"
        : "text-[length:var(--text-planner-name-sm)] tracking-tight sm:text-chip-gw";

  const fixInfo = formatFixtureMicro(slot.fixtures, copy);
  const shownPoints = slot.isActiveScoring
    ? slot.multipliedPoints
    : slot.rawPoints;
  const hasPlayedOrLive = slot.minutes > 0 || slot.hasInPlayFixture;
  const lockedZero = slot.minutes === 0 && slot.allFixturesFinished;

  const inBonus = slot.confirmedBonus > 0 || slot.provisionalBonus > 0;
  const defconEarned =
    slot.defconTarget !== null && slot.defcon >= slot.defconTarget;
  const gkSavePt = slot.positionId === 1 && slot.saves >= 3;

  const isActiveArmband = !threatMode && slot.effectiveMultiplier >= 2;
  const isTopThreat = threatMode && slot.isCaptain;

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
        className="group flex w-full cursor-pointer justify-center rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none motion-reduce:hover:translate-y-0 sm:w-[var(--planner-card-sm-w)]"
      >
        <div
          className={cn(
            "pitch-card-frame relative box-border flex w-full flex-col overflow-hidden rounded-lg transition-all",
            rivalHighlight === "danger" ||
              rivalHighlight === "rival_cap_edge" ||
              isTopThreat
              ? "ring-2 ring-danger shadow-md"
              : fixInfo.isLive
                ? "ring-2 ring-pitch shadow-md"
                : null,
            (!threatMode && (lockedZero || rivalHighlight === "shared")) && "opacity-80"
          )}
        >
          {/* Top Armband & Auto-Sub / Live / Rival Highlight Flags */}
          <div className="pointer-events-none absolute inset-x-0.5 top-0.5 z-20 flex items-start justify-between">
            <div className="flex items-start">
              {isActiveArmband ? (
                <span
                  title={pitchCopy.captainAria}
                  className={cn(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-heading text-chip-gw leading-none font-extrabold shadow-xs sm:h-4.5 sm:min-w-4.5",
                    slot.effectiveMultiplier === 3
                      ? "border-pitch bg-pitch text-navy-deep"
                      : "border-gold bg-navy text-gold"
                  )}
                >
                  {slot.effectiveMultiplier === 3
                    ? copy.tripleCapShort
                    : pitchCopy.captainShort}
                </span>
              ) : slot.isViceCaptain ? (
                <span
                  title={pitchCopy.viceAria}
                  className="inline-flex size-4 items-center justify-center rounded-full border border-white/50 bg-navy font-heading text-chip-gw leading-none font-extrabold text-white shadow-xs sm:size-4.5"
                >
                  {pitchCopy.viceShort}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-0.5">
              {rivalHighlight ? (
                <span
                  className={cn(
                    "rounded px-1 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-extrabold shadow-xs",
                    rivalHighlight === "shared"
                      ? "live-rival-shared-pill"
                      : "live-rival-danger-pill"
                  )}
                >
                  {rivalHighlight === "shared"
                    ? copy.rivalPitchSharedBadge
                    : rivalHighlight === "rival_cap_edge"
                      ? copy.rivalPitchCapDangerBadge
                      : copy.rivalPitchDangerBadge}
                </span>
              ) : slot.wasAutoSubbedIn ? (
                <span className="inline-flex size-4 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs">
                  <ArrowUp aria-hidden="true" className="size-2.5" />
                </span>
              ) : slot.wasAutoSubbedOut ? (
                <span className="inline-flex size-4 items-center justify-center rounded-full bg-danger text-white shadow-xs">
                  <ArrowDown aria-hidden="true" className="size-2.5" />
                </span>
              ) : fixInfo.isLive ? (
                <span
                  aria-label={copy.badgeLiveMatch}
                  className="m-0.5 size-2 rounded-full bg-pitch animate-live-pulse"
                />
              ) : null}
            </div>
          </div>

          {/* Exact Team Planner Portrait + Club Crest */}
          <div className="relative h-[var(--planner-photo-mobile-h)] w-full overflow-hidden pt-0.5 sm:h-[var(--planner-photo-sm-h)] sm:pt-1">
            {slot.player ? (
              <>
                <PlayerImage
                  code={slot.player.code}
                  alt={slot.player.webName}
                  size={110}
                  className="planner-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top drop-shadow-md"
                />
                <TeamBadge
                  code={slot.player.teamCode}
                  shortName={slot.player.teamShort}
                  className="absolute end-0.5 bottom-0.5 z-10 size-3.5 rounded-full bg-white/95 p-0.5 shadow-xs sm:end-1 sm:bottom-1 sm:size-4"
                />
              </>
            ) : null}
          </div>

          {/* White Nameplate + 2-Row Live Lens Data Strip */}
          <div className="relative z-10 w-full border-t border-navy/20">
            <div
              dir="ltr"
              className={cn(
                "flex h-[var(--planner-name-mobile-h)] items-center justify-center overflow-hidden bg-white px-0.5 text-center font-sans leading-none font-extrabold text-navy sm:h-[var(--planner-name-sm-h)]",
                nameTextClass
              )}
            >
              <span className="truncate">{displayName}</span>
            </div>

            <div className="h-[var(--planner-data-mobile-h)] w-full sm:h-[var(--planner-data-sm-h)]">
              {threatMode ? (
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className="flex items-center justify-center border-t border-slate-200 bg-slate-100 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold whitespace-nowrap tabular-nums text-navy sm:text-chip-gw"
                  >
                    {format(copy.threatPitchEoBadge, {
                      eo: Math.round(threatEoPercent ?? 0),
                    })}
                  </div>
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center gap-1 border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold whitespace-nowrap tabular-nums sm:text-chip-gw",
                      (threatRanksLost ?? 0) >= 1_000
                        ? "live-threat-loss-bar"
                        : "bg-navy text-white"
                    )}
                  >
                    <span>{slot.rawPoints}</span>
                    {(threatRanksLost ?? 0) >= 1_000 ? (
                      <span className="opacity-90">
                        ·{" "}
                        {format(copy.threatPitchLossLine, {
                          ranks: formatCompactRankPlaces(
                            threatRanksLost ?? 0,
                            copy
                          ),
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : lens === "points" ? (
                <div className="grid h-full grid-rows-2">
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
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center gap-0.5 border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-pitch-stat)] leading-none font-extrabold whitespace-nowrap tabular-nums",
                      shownPoints >= 8
                        ? "bg-navy text-pitch"
                        : "bg-navy text-white"
                    )}
                  >
                    <span>
                      {hasPlayedOrLive || lockedZero ? shownPoints : "–"}
                    </span>
                    {slot.provisionalBonus > 0 && slot.isActiveScoring ? (
                      <span className="text-[length:var(--text-badge-micro)] text-sky-bright">
                        +{slot.provisionalBonus * slot.effectiveMultiplier}*
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : (
                /* Lens 2: BPS & DEFCON / Saves */
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center border-t border-slate-200 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold whitespace-nowrap tabular-nums sm:text-chip-gw",
                      inBonus
                        ? "bg-sky-soft text-sky-strong"
                        : "bg-slate-100 text-navy"
                    )}
                  >
                    {format(copy.cardBpsTag, { bps: slot.bps })}
                  </div>
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold whitespace-nowrap tabular-nums sm:text-chip-gw",
                      defconEarned || gkSavePt
                        ? "bg-pitch text-navy-deep"
                        : "bg-navy text-white/90"
                    )}
                  >
                    {slot.defconTarget !== null
                      ? format(copy.cardDefconTag, {
                          cur: slot.defcon,
                          target: slot.defconTarget,
                        })
                      : format(copy.cardSavesTag, { saves: slot.saves })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}

export function LivePitchView({
  squad,
  playerEoMap,
  rivalHighlightByElement,
  threatMode = false,
  threatRanksLostByElement,
  locale,
  compactHeader = false,
}: {
  squad: EvaluatedSquadLive;
  playerEoMap?: Record<number, PlayerEoDualStat>;
  rivalHighlightByElement?: Record<number, RivalPitchHighlight>;
  threatMode?: boolean;
  threatRanksLostByElement?: Record<number, number>;
  locale: Locale;
  compactHeader?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;
  const pitchCopy = dictionary.home.pitch;
  const plannerPitchCopy = dictionary.planner.pitch;

  const [viewMode, setViewMode] = useState<"pitch" | "list">("pitch");
  const [lens, setLens] = useState<LivePitchLens>("points");
  const [selectedSlot, setSelectedSlot] = useState<LiveSquadSlot | null>(null);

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

  const activeViceSlot = squad.viceCaptainActivated
    ? [...squad.pitchStarters, ...squad.benchSlots].find(
        (s) => s.viceCaptainActivated
      ) ?? null
    : null;

  return (
    <div className="space-y-2">
      {/* Single-Row Ultra-Compact Pitch Toolbar */}
      {!compactHeader ? (
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode("pitch")}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[length:var(--text-live-sub)] font-extrabold transition-colors sm:px-2.5",
                viewMode === "pitch"
                  ? "bg-navy text-white"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <LayoutGrid aria-hidden="true" className="size-3" />
              <span>{copy.viewPitch}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[length:var(--text-live-sub)] font-extrabold transition-colors sm:px-2.5",
                viewMode === "list"
                  ? "bg-navy text-white"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <List aria-hidden="true" className="size-3" />
              <span>{copy.viewList}</span>
            </button>
          </div>

          {viewMode === "pitch" ? (
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setLens("points")}
                className={cn(
                  "h-7 cursor-pointer rounded-lg px-2 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors sm:px-2.5",
                  lens === "points"
                    ? "bg-navy text-white"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.lensPointsMatch}
              </button>
              <button
                type="button"
                onClick={() => setLens("radar")}
                className={cn(
                  "h-7 cursor-pointer rounded-lg px-2 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors sm:px-2.5",
                  lens === "radar"
                    ? "bg-navy text-white"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.lensBpsDefcon}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Auto-Sub / Vice Handover Banner */}
      {squad.appliedAutoSubs.length > 0 || activeViceSlot?.player ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-pitch-strong/25 bg-pitch-soft px-3 py-1.5 text-micro font-semibold text-pitch-strong">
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

      {viewMode === "pitch" ? (
        /* Exact Team Planner 3D Stadium Stage + Overlapping Frosted Bench */
        <div className="bg-pitch-card overflow-hidden rounded-2xl border border-navy/15 pt-2 pb-1 shadow-md sm:pt-3">
          {/* Goal + DoctorFPL LED Ad Wings */}
          <div className="relative z-10 mx-auto flex w-[var(--planner-top-span)] items-end">
            <LedAdWing brand={plannerPitchCopy.adBannerBrand} side="start" />
            <div className="w-[var(--planner-goal-mobile-w)] shrink-0 sm:w-[var(--pitch-goal-w)]">
              <StadiumGoalGraphic />
            </div>
            <LedAdWing brand={plannerPitchCopy.adBannerBrand} side="end" />
          </div>

          {/* 3D Trapezoid Turf + 4 Positional Rows */}
          <div className="relative z-10 px-1 pt-1.5 pb-7 sm:px-3 sm:pt-2.5 sm:pb-10">
            <PerspectivePitchSvg />

            <div className="relative z-10 flex flex-col gap-1.5 sm:gap-2.5">
              {([1, 2, 3, 4] as const).map((posId) => {
                const rowSlots = starterRowsByPos[posId];
                if (rowSlots.length === 0) return null;
                return (
                  <div
                    key={posId}
                    className="relative z-10 flex w-full items-start justify-center gap-1 px-0.5 sm:gap-2.5 sm:px-2"
                  >
                    {rowSlots.map((slot) => (
                      <PlannerStyleLiveCard
                        key={slot.element}
                        slot={slot}
                        lens={lens}
                        rivalHighlight={rivalHighlightByElement?.[slot.element]}
                        threatMode={threatMode}
                        threatEoPercent={playerEoMap?.[slot.element]?.nearEo}
                        threatRanksLost={threatRanksLostByElement?.[slot.element]}
                        dictionary={dictionary}
                        onSelect={setSelectedSlot}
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
              squad.activeChip === "bboost" && "planner-bench-boost-tray"
            )}
          >
            <div className="grid grid-cols-4 items-start gap-1 sm:flex sm:justify-center sm:gap-3.5">
              {squad.benchSlots.map((slot, index) => {
                const slotLabel =
                  index === 0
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
                    <span className="font-heading text-chip-gw font-extrabold tracking-wide text-white/90 sm:text-xs">
                      {slotLabel}
                    </span>
                    <PlannerStyleLiveCard
                      slot={slot}
                      lens={lens}
                      rivalHighlight={rivalHighlightByElement?.[slot.element]}
                      threatMode={threatMode}
                      threatEoPercent={playerEoMap?.[slot.element]?.nearEo}
                      threatRanksLost={threatRanksLostByElement?.[slot.element]}
                      inBenchGrid
                      dictionary={dictionary}
                      onSelect={setSelectedSlot}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Zero-Horizontal-Scroll Responsive List Table (`table-fixed w-full`) */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[length:var(--text-live-tile-label)] font-extrabold text-slate-500 uppercase">
                <th className="w-[var(--live-col-player)] px-2.5 py-2 text-start">
                  {copy.colPlayer}
                </th>
                <th className="w-[var(--live-col-match)] px-1 py-2 text-center">
                  {copy.colFixture}
                </th>
                <th className="w-[var(--live-col-min)] px-1 py-2 text-center">
                  {copy.colMinShort}
                </th>
                <th className="w-[var(--live-col-eo)] px-1 py-2 text-center">
                  {copy.colEoShort}
                </th>
                <th className="w-[var(--live-col-pts)] px-2 py-2 text-end">
                  {copy.colPtsShort}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...squad.pitchStarters, ...squad.benchSlots].map((slot) => {
                const fixInfo = formatFixtureMicro(slot.fixtures, copy);
                const isBenchInactive = !slot.isActiveScoring;
                const nearEo =
                  playerEoMap?.[slot.element]?.nearEo ??
                  slot.player?.selectedByPercent ??
                  0;
                const pts = slot.isActiveScoring
                  ? slot.multipliedPoints
                  : slot.rawPoints;

                return (
                  <tr
                    key={slot.element}
                    onClick={() => setSelectedSlot(slot)}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-slate-50",
                      isBenchInactive && "bg-slate-50/70 opacity-70"
                    )}
                  >
                    <td className="px-2.5 py-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {slot.player ? (
                          <TeamBadge
                            code={slot.player.teamCode}
                            shortName={slot.player.teamShort}
                            className="size-4 shrink-0"
                          />
                        ) : null}
                        <span
                          dir="ltr"
                          className="min-w-0 truncate text-[length:var(--text-live-player-name)] font-bold text-navy sm:text-xs"
                        >
                          {slot.player?.webName ?? `#${slot.element}`}
                        </span>
                        {slot.effectiveMultiplier >= 2 ? (
                          <span
                            dir="ltr"
                            className="shrink-0 rounded bg-pitch px-1 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-black text-navy-deep"
                          >
                            {slot.effectiveMultiplier === 3
                              ? copy.tripleCapShort
                              : copy.capShort}
                          </span>
                        ) : slot.player ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "hidden shrink-0 rounded px-1 py-0.5 text-[length:var(--text-badge-micro)] font-bold sm:inline",
                              posPillClass(slot.player.positionShort)
                            )}
                          >
                            {slot.player.positionShort}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-1 py-2 text-center">
                      <span
                        dir="ltr"
                        className={cn(
                          "block truncate text-micro font-semibold tabular-nums",
                          fixInfo.isLive
                            ? "font-bold text-pitch-strong"
                            : "text-slate-600"
                        )}
                      >
                        {fixInfo.text}
                      </span>
                    </td>

                    <td
                      dir="ltr"
                      className="px-1 py-2 text-center text-micro font-semibold text-slate-600 tabular-nums"
                    >
                      {slot.minutes}
                    </td>

                    <td
                      dir="ltr"
                      className="px-1 py-2 text-center text-micro font-bold text-slate-700 tabular-nums"
                    >
                      {Math.round(nearEo)}%
                    </td>

                    <td
                      dir="ltr"
                      className="px-2 py-2 text-end text-xs font-extrabold text-navy tabular-nums"
                    >
                      {pts}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
}
