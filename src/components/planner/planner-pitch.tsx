"use client";

import { useId, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Plus,
  Redo2,
  Undo2,
  X,
} from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  ALL_FPL_CHIPS,
  FPL_HALF_SEASON_SPLIT_GW,
} from "@/lib/planner-engine";
import type {
  ChipRadarRecommendation,
  ChipTipItem,
  PlannerChipAvailability,
  PlannerLineupPlan,
  PlannerPlayer,
  ResolvedPitchSlot,
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
} from "@/lib/planner-types";
import {
  checkSubstitution,
  type FplPositionId,
  type SubstitutionBlockReason,
} from "@/lib/fpl-rules";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { getChipImageSrc, type FplChipCode } from "@/lib/profile";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type PlannerPitchLens = "xpts" | "next3" | "prices" | "rotation";
type HaloAlign = "start" | "center" | "end";

export type PlannerOptimizePreview = {
  gw: number;
  optimalLineup: PlannerLineupPlan;
  currentXpts: number;
  optimalXpts: number;
  xptsGain: number;
  formationBefore: string;
  formationAfter: string;
  inStarters: PlannerPlayer[];
  outStarters: PlannerPlayer[];
  captainChanged: boolean;
  newCaptain: PlannerPlayer | null;
  viceChanged: boolean;
  newVice: PlannerPlayer | null;
  benchOrderChanged: boolean;
  alreadyOptimal: boolean;
};

/** Bespoke Tactical Playbook Shield Icon for `Doctor Suggest` (`اقتراحات الدكتور`). */
function DoctorSuggestIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M10 2.2 16.5 4.8v4.9c0 3.9-2.6 6.8-6.5 8.1-3.9-1.3-6.5-4.2-6.5-8.1V4.8L10 2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="7.4" cy="12.2" r="1.35" fill="currentColor" />
      <path
        d="M8.5 11.1 12.7 7M10.1 7h2.6v2.6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Bespoke Tactical Pitch Auto-Tune Icon for `Optimize Team` (`تحسين فريقك`). */
function OptimizeTeamIcon({
  className,
  spinning = false,
}: {
  className?: string;
  spinning?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={cn(className, spinning && "animate-spin")}
    >
      <rect
        x="2.4"
        y="3.2"
        width="15.2"
        height="13.6"
        rx="2.6"
        stroke="currentColor"
        strokeWidth="1.55"
      />
      <path
        d="M10 3.2v13.6"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="2 1.8"
      />
      <circle cx="6.2" cy="7.5" r="1.25" fill="currentColor" />
      <circle cx="6.2" cy="12.5" r="1.25" fill="currentColor" />
      <path
        d="M12.2 12.2 14.8 7.8m-2.1-.1 2.1.1-.1 2.1"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Bespoke Stacked Chip Card Icon for `Chip Planner` (`مخطط الخواص`). */
function ChipPlannerIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="2.8"
        y="4.4"
        width="11.2"
        height="12.6"
        rx="2.2"
        stroke="currentColor"
        strokeWidth="1.55"
      />
      <path
        d="M6.4 4.4V3.6A1.6 1.6 0 0 1 8 2h7.6a1.6 1.6 0 0 1 1.6 1.6v9.8a1.6 1.6 0 0 1-1.6 1.6H14"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="m8.4 8.2.75 1.55 1.7.25-1.23 1.2.29 1.7-1.51-.8-1.51.8.29-1.7-1.23-1.2 1.7-.25.75-1.55Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Bespoke Football Jersey Silhouette Icon for `Players` (`اللاعبون`). */
function PlayersMarketIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M7.2 3.2 4 4.6 2.2 7.8l2.5 1.4 1.1-1.5v8.8c0 .6.45 1.1 1.05 1.1h6.3c.6 0 1.05-.5 1.05-1.1V7.7l1.1 1.5 2.5-1.4L16 4.6l-3.2-1.4a2.9 2.9 0 0 1-5.6 0Z"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M8.4 10.6h3.2M10 9v3.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

function ruleFeedbackText(
  reason: SubstitutionBlockReason,
  pitchCopy: ReturnType<typeof getDictionary>["home"]["pitch"]
): string | null {
  switch (reason) {
    case "gk_only":
      return pitchCopy.ruleGkOnly;
    case "min_def":
      return pitchCopy.ruleMinDef;
    case "max_def":
      return pitchCopy.ruleMaxDef;
    case "min_mid":
      return pitchCopy.ruleMinMid;
    case "max_mid":
      return pitchCopy.ruleMaxMid;
    case "min_fwd":
      return pitchCopy.ruleMinFwd;
    case "max_fwd":
      return pitchCopy.ruleMaxFwd;
    default:
      return null;
  }
}

function positionShortLabel(
  posId: FplPositionId,
  pitchCopy: ReturnType<typeof getDictionary>["home"]["pitch"]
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

function slotPositionId(slot: ResolvedPitchSlot): FplPositionId {
  if (slot.kind === "empty") return slot.posId;
  const raw = slot.node.player.position.id;
  return raw === 1 || raw === 2 || raw === 3 || raw === 4 ? raw : 3;
}

function resolveHaloAlign(colIndex: number, rowLength: number): HaloAlign {
  if (rowLength >= 3) {
    if (colIndex === 0) return "start";
    if (colIndex === rowLength - 1) return "end";
  }
  return "center";
}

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
      <path d="M 42 14 Q 54 14 56 2" className="stroke-white/65" strokeWidth="1.5" />
      <path d="M 558 14 Q 546 14 544 2" className="stroke-white/65" strokeWidth="1.5" />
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
        <span className="font-lang-wordmark whitespace-nowrap text-chip-gw font-extrabold text-navy sm:text-sm">
          {brand}
        </span>
      </span>
    </div>
  );
}

/**
 * Empty `+ POS` Slot Card — locked to the EXACT same pixel height, width, and
 * `rounded-lg` corner radius as `PlannerPlayerCard` so removing any player leaves
 * a perfectly symmetrical placeholder on the pitch or bench.
 */
function EmptyPitchSlotCard({
  posId,
  label,
  inBench = false,
  onClick,
}: {
  posId: FplPositionId;
  label: string;
  inBench?: boolean;
  onClick: () => void;
}) {
  void posId;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "planner-empty-slot group box-border flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg px-1 text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
        inBench
          ? "h-[var(--planner-empty-mobile-h)] w-full sm:h-[var(--planner-empty-sm-h)] sm:w-[var(--planner-card-sm-w)]"
          : "h-[var(--planner-empty-mobile-h)] min-w-0 flex-1 max-w-[var(--planner-card-mobile-w)] sm:h-[var(--planner-empty-sm-h)] sm:flex-none sm:max-w-none sm:w-[var(--planner-card-sm-w)]"
      )}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full border border-pitch/55 bg-pitch/20 text-pitch transition-transform group-hover:scale-110 sm:size-8">
        <Plus aria-hidden="true" className="size-4" />
      </span>
      <span className="max-w-full truncate text-chip-gw font-extrabold text-white/95">
        {label}
      </span>
    </button>
  );
}

function PlannerPlayerCard({
  node,
  gwId,
  lens,
  isCaptain,
  isViceCaptain,
  captainMultiplier,
  isSelected,
  isReplacingOut,
  isLegalSubTarget,
  isDimmedTarget,
  inBenchGrid = false,
  haloBelow = false,
  haloAlign = "center",
  canMoveBenchStart = false,
  canMoveBenchEnd = false,
  dictionary,
  onClick,
  onRemove,
  onReplace,
  onMakeCaptain,
  onMakeVice,
  onMoveBenchStart,
  onMoveBenchEnd,
  onOpenDossier,
}: {
  node: ResolvedSquadPlayer;
  gwId: number;
  lens: PlannerPitchLens;
  isCaptain: boolean;
  isViceCaptain: boolean;
  captainMultiplier: 1 | 2 | 3;
  isSelected: boolean;
  isReplacingOut: boolean;
  isLegalSubTarget: boolean;
  isDimmedTarget: boolean;
  inBenchGrid?: boolean;
  haloBelow?: boolean;
  haloAlign?: HaloAlign;
  canMoveBenchStart?: boolean;
  canMoveBenchEnd?: boolean;
  dictionary: ReturnType<typeof getDictionary>;
  onClick: () => void;
  onRemove: () => void;
  onReplace: () => void;
  onMakeCaptain?: () => void;
  onMakeVice?: () => void;
  onMoveBenchStart?: () => void;
  onMoveBenchEnd?: () => void;
  onOpenDossier: () => void;
}) {
  const player = node.player;
  const { label: displayName, sizeTier } = formatPitchDisplayName(
    player.webName,
    "en"
  );
  const pitchCopy = dictionary.home.pitch;
  const plannerCopy = dictionary.planner.pitch;
  const actionCopy = plannerCopy.playerActions;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;

  const effectiveXpts =
    Math.round(node.gwXpts * captainMultiplier * 10) / 10;

  const primaryFixture = node.gwFixtures[0] ?? null;
  const isDgw = node.gwFixtures.length >= 2;
  const isBlank = node.gwFixtures.length === 0;

  const fdrLevel = primaryFixture?.difficulty ?? 3;
  const fdrClass = isBlank
    ? "bg-slate-200 text-slate-700"
    : (FDR_PILL_CLASSES[fdrLevel] ?? "bg-fdr-3 text-navy");

  // Strictly CAPITAL club codes + H/A for single & double GW without overflow
  const fixtureText = isBlank
    ? plannerCopy.blankTag.toUpperCase()
    : isDgw
      ? node.gwFixtures
          .slice(0, 2)
          .map(
            (fx) =>
              `${fx.opponentShort.toUpperCase()} ${fx.isHome ? homeCode : awayCode}`
          )
          .join("·")
      : `${primaryFixture!.opponentShort.toUpperCase()} (${primaryFixture!.isHome ? homeCode : awayCode})`;

  const nameTextClass =
    sizeTier === "normal"
      ? "text-[length:var(--text-planner-name)] sm:text-xs"
      : sizeTier === "medium"
        ? "text-[length:var(--text-planner-name-md)] tracking-tight sm:text-chip-name"
        : "text-[length:var(--text-planner-name-sm)] tracking-tight sm:text-chip-gw";

  return (
    <div
      className={cn(
        "relative flex justify-center",
        inBenchGrid
          ? "w-full min-w-0 sm:w-auto"
          : "min-w-0 flex-1 max-w-[var(--planner-card-mobile-w)] sm:flex-none sm:max-w-none",
        isSelected && "z-30"
      )}
    >
      {/* Main Selectable Player Card Button */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        aria-pressed={isSelected}
        className="group flex w-full cursor-pointer justify-center rounded-lg transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none motion-reduce:hover:translate-y-0 sm:w-[var(--planner-card-sm-w)]"
      >
        <div
          className={cn(
            "pitch-card-frame box-border relative flex w-full flex-col overflow-hidden rounded-lg transition-all",
            isSelected && "-translate-y-0.5 shadow-lg ring-2 ring-gold",
            isReplacingOut && "ring-2 ring-sky-bright shadow-lg",
            isLegalSubTarget && "shadow-md ring-2 ring-pitch",
            isDimmedTarget && "opacity-45"
          )}
        >
          {/* Top Armband & Availability Flags */}
          <div className="pointer-events-none absolute inset-x-0.5 top-0.5 z-20 flex items-start justify-between">
            <div className="flex items-start">
              {isCaptain ? (
                <span
                  title={pitchCopy.captainAria}
                  className={cn(
                    "inline-flex h-4 min-w-4 items-center justify-center rounded-full border px-1 font-heading text-chip-gw font-extrabold leading-none shadow-xs sm:h-4.5 sm:min-w-4.5",
                    captainMultiplier === 3
                      ? "border-pitch bg-pitch text-navy-deep"
                      : "border-gold bg-navy text-gold"
                  )}
                >
                  {captainMultiplier === 3
                    ? // i18n-exempt: universal FPL 3xC armband shorthand
                      "3×C"
                    : pitchCopy.captainShort}
                </span>
              ) : isViceCaptain ? (
                <span
                  title={pitchCopy.viceAria}
                  className="inline-flex size-4 items-center justify-center rounded-full border border-white/50 bg-navy font-heading text-chip-gw font-extrabold leading-none text-white shadow-xs sm:size-4.5"
                >
                  {pitchCopy.viceShort}
                </span>
              ) : null}
            </div>

            {!isSelected ? (
              <div className="flex items-center gap-0.5">
                {node.isFlaggedOut ? (
                  <span
                    title={pitchCopy.injuredAria}
                    className="inline-flex size-4 items-center justify-center rounded-xs bg-danger text-white shadow-xs sm:size-4.5"
                  >
                    <AlertTriangle aria-hidden="true" className="size-2.5 sm:size-3" />
                  </span>
                ) : node.isDoubtful ? (
                  <span className="inline-flex size-4 items-center justify-center rounded-xs bg-gold text-navy shadow-xs sm:size-4.5">
                    <AlertTriangle aria-hidden="true" className="size-2.5 sm:size-3" />
                  </span>
                ) : isLegalSubTarget ? (
                  <span className="inline-flex size-4 items-center justify-center rounded-full bg-pitch text-navy shadow-xs sm:size-4.5">
                    <ArrowUpDown aria-hidden="true" className="size-2.5" />
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Larger Zoomed Studio Cutout Portrait + Rounded Micro `NEW` Pill + Club Crest */}
          <div className="relative h-[var(--planner-photo-mobile-h)] w-full overflow-hidden pt-0.5 sm:h-[var(--planner-photo-sm-h)] sm:pt-1">
            <PlayerImage
              code={player.code}
              alt=""
              size={110}
              className="planner-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top drop-shadow-md"
            />
            {node.isTransferredInThisGw ? (
              <span className="pointer-events-none absolute bottom-0.5 start-0.5 z-20 rounded-full bg-pitch px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-extrabold leading-none text-navy-deep shadow-xs">
                {plannerCopy.newSigningTag}
              </span>
            ) : null}
            <TeamBadge
              code={player.team.code}
              shortName={player.team.shortName}
              className="absolute bottom-0.5 end-0.5 z-10 size-3.5 rounded-full bg-white/95 p-0.5 shadow-xs sm:bottom-1 sm:end-1 sm:size-4"
            />
          </div>

          {/* Slim Compact Nameplate + Fixed-Height Data Zone */}
          <div className="relative z-10 w-full border-t border-navy/20">
            <div
              dir="ltr"
              className={cn(
                "flex h-[var(--planner-name-mobile-h)] items-center justify-center overflow-hidden px-0.5 text-center font-sans font-extrabold leading-none sm:h-[var(--planner-name-sm-h)]",
                nameTextClass,
                node.isFlaggedOut ? "bg-danger text-white" : "bg-white text-navy"
              )}
            >
              <span className="truncate">{displayName}</span>
            </div>

            <div className="h-[var(--planner-data-mobile-h)] w-full sm:h-[var(--planner-data-sm-h)]">
              {lens === "xpts" ? (
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center border-t border-slate-200 px-0.5 text-center font-heading text-[length:var(--text-planner-fdr)] leading-none font-extrabold tracking-tight whitespace-nowrap uppercase tabular-nums sm:text-chip-gw",
                      fdrClass
                    )}
                  >
                    {fixtureText}
                  </div>
                  <div
                    dir="ltr"
                    className={cn(
                      "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-heading text-[length:var(--text-pitch-stat)] leading-none font-extrabold whitespace-nowrap tabular-nums",
                      effectiveXpts >= 8
                        ? "bg-navy text-pitch"
                        : "bg-navy text-white"
                    )}
                  >
                    {format(plannerCopy.xptsUnit, {
                      pts: effectiveXpts.toFixed(1),
                    })}
                  </div>
                </div>
              ) : lens === "next3" ? (
                <div
                  dir="ltr"
                  className="grid h-full grid-rows-3 gap-px border-t border-slate-200 bg-slate-200"
                >
                  {[0, 1, 2].map((idx) => {
                    const slot = node.next3GwSlots[idx];
                    if (!slot) {
                      return (
                        <span
                          key={idx}
                          className="flex items-center justify-center bg-slate-100 font-heading text-[length:var(--text-planner-next3-row)] leading-none font-bold text-slate-500"
                        >
                          —
                        </span>
                      );
                    }

                    const gwMobileText = format(plannerCopy.next3GwMobile, {
                      gw: slot.gameweekId,
                    });
                    const gwDesktopText = format(plannerCopy.next3GwDesktop, {
                      gw: slot.gameweekId,
                    });

                    const isSlotBlank = slot.fixtures.length === 0;
                    const isSlotDgw = slot.fixtures.length >= 2;
                    const slotPrimaryFx = slot.fixtures[0] ?? null;
                    const slotFdrClass = isSlotBlank
                      ? "bg-slate-100 text-slate-600"
                      : (FDR_PILL_CLASSES[slotPrimaryFx?.difficulty ?? 3] ??
                        "bg-fdr-3 text-navy");

                    const matchLabel = isSlotBlank
                      ? plannerCopy.blankTag.toUpperCase()
                      : isSlotDgw
                        ? slot.fixtures
                            .slice(0, 2)
                            .map((fx) => fx.opponentShort.toUpperCase())
                            .join("·")
                        : `${slotPrimaryFx!.opponentShort.toUpperCase()} (${
                            slotPrimaryFx!.isHome ? homeCode : awayCode
                          })`;

                    return (
                      <span
                        key={slot.gameweekId}
                        className="flex h-full min-w-0 items-stretch overflow-hidden"
                      >
                        <span className="flex w-[var(--planner-next3-gw-mobile-w)] shrink-0 items-center justify-center bg-navy font-heading text-[length:var(--text-planner-next3-gw)] leading-none font-extrabold text-white/95 tabular-nums sm:w-[var(--planner-next3-gw-sm-w)] sm:text-chip-gw">
                          <span className="sm:hidden">{gwMobileText}</span>
                          <span className="hidden sm:inline">{gwDesktopText}</span>
                        </span>
                        <span
                          className={cn(
                            "flex min-w-0 flex-1 items-center justify-center truncate px-0.5 font-heading text-[length:var(--text-planner-next3-row)] leading-none font-extrabold whitespace-nowrap uppercase sm:text-chip-gw",
                            slotFdrClass
                          )}
                        >
                          {matchLabel}
                        </span>
                      </span>
                    );
                  })}
                </div>
              ) : lens === "prices" ? (
                <div className="grid h-full grid-rows-2">
                  <div
                    dir="ltr"
                    className="flex items-center justify-center border-t border-slate-200 bg-pitch-soft px-0.5 text-center font-heading text-chip-gw leading-none font-extrabold whitespace-nowrap text-pitch-strong tabular-nums"
                  >
                    {format(plannerCopy.sellPriceLabel, {
                      sell: (node.sellingPrice / 10).toFixed(1),
                    })}
                  </div>
                  <div
                    dir="ltr"
                    className="flex items-center justify-center border-t border-white/15 bg-navy px-0.5 text-center font-heading text-chip-gw leading-none font-bold whitespace-nowrap text-white/90 tabular-nums"
                  >
                    {format(plannerCopy.buyNowSub, {
                      buy: (node.purchasePrice / 10).toFixed(1),
                      now: (node.nowCost / 10).toFixed(1),
                    })}
                  </div>
                </div>
              ) : (
                (() => {
                  const recent = player.recent5Roles ?? [];
                  const padCount = Math.max(0, 5 - recent.length);
                  const fiveSlots: Array<"start" | "sub" | "bench" | null> = [
                    ...Array.from({ length: padCount }, () => null),
                    ...recent.slice(-5),
                  ];
                  const risk =
                    player.rotationRiskByGw?.[gwId] ??
                    (node.isFlaggedOut
                      ? "high"
                      : node.isDoubtful
                        ? "medium"
                        : "low");
                  const riskLabel =
                    risk === "high"
                      ? plannerCopy.rotationRiskHigh
                      : risk === "medium"
                        ? plannerCopy.rotationRiskMedium
                        : plannerCopy.rotationRiskLow;
                  const riskClass =
                    risk === "high"
                      ? "bg-danger text-white"
                      : risk === "medium"
                        ? "bg-navy text-sky-bright"
                        : "bg-navy text-pitch";

                  return (
                    <div className="grid h-full grid-rows-2">
                      <div
                        dir="ltr"
                        className="flex items-center justify-center gap-0.5 border-t border-slate-200 bg-white px-1 sm:gap-1"
                      >
                        {fiveSlots.map((role, idx) => (
                          <span
                            key={idx}
                            className={cn(
                              "h-2 flex-1 rounded-xs sm:h-2.5",
                              role === "start"
                                ? "bg-pitch border border-pitch-strong/35"
                                : role === "sub"
                                  ? "bg-sky-bright border border-sky-strong/30"
                                  : role === "bench"
                                    ? "bg-slate-300"
                                    : "bg-slate-100"
                            )}
                          />
                        ))}
                      </div>
                      <div
                        className={cn(
                          "flex items-center justify-center border-t border-white/15 px-0.5 text-center font-sans text-[length:var(--text-planner-fdr)] leading-none font-extrabold whitespace-nowrap sm:text-chip-gw",
                          riskClass
                        )}
                      >
                        {riskLabel}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      </button>

      {/* Direct Corner `✕` Remove Badge on Selected Card */}
      {isSelected ? (
        <button
          type="button"
          title={actionCopy.removeEmpty}
          aria-label={actionCopy.removeEmpty}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute -end-1.5 -top-1.5 z-40 inline-flex size-5 cursor-pointer items-center justify-center rounded-full border border-white/90 bg-danger text-white shadow-md transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:size-6"
        >
          <X aria-hidden="true" className="size-3 stroke-2" />
        </button>
      ) : null}

      {/* Floating Professional Icon-Only Action Halo at the Selected Card */}
      {isSelected ? (
        <div
          className={cn(
            "pointer-events-none absolute z-40 flex",
            haloBelow ? "top-full mt-1.5" : "bottom-full mb-1.5",
            haloAlign === "start"
              ? "start-0 justify-start"
              : haloAlign === "end"
                ? "end-0 justify-end"
                : "inset-x-0 justify-center"
          )}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="planner-card-halo pointer-events-auto flex shrink-0 items-center gap-1 rounded-full px-1.5 py-1 text-white"
          >
            {/* 1. Swap / Replace in Transfer Market */}
            <button
              type="button"
              title={actionCopy.replace}
              aria-label={actionCopy.replace}
              onClick={onReplace}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs transition-transform hover:scale-105 hover:bg-pitch-hover focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <ArrowLeftRight aria-hidden="true" className="size-3.5" />
            </button>

            {/* 2. Starter Captain (`C`) */}
            {!inBenchGrid && !isCaptain && onMakeCaptain ? (
              <button
                type="button"
                title={actionCopy.makeCaptain}
                aria-label={actionCopy.makeCaptain}
                onClick={onMakeCaptain}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-gold font-heading text-xs font-extrabold text-navy-deep shadow-xs transition-transform hover:scale-105 hover:bg-gold/90 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {pitchCopy.captainShort}
              </button>
            ) : null}

            {/* 3. Starter Vice-Captain (`V`) */}
            {!inBenchGrid && !isViceCaptain && onMakeVice ? (
              <button
                type="button"
                title={actionCopy.makeVice}
                aria-label={actionCopy.makeVice}
                onClick={onMakeVice}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-white font-heading text-xs font-extrabold text-navy shadow-xs transition-transform hover:scale-105 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {pitchCopy.viceShort}
              </button>
            ) : null}

            {/* 4. Outfield Bench Priority Reorder Arrows */}
            {inBenchGrid && canMoveBenchStart && onMoveBenchStart ? (
              <button
                type="button"
                title={actionCopy.moveBenchStart}
                aria-label={actionCopy.moveBenchStart}
                onClick={onMoveBenchStart}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/12 text-white transition-colors hover:bg-white/22 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="size-3.5 rtl:rotate-180"
                />
              </button>
            ) : null}

            {inBenchGrid && canMoveBenchEnd && onMoveBenchEnd ? (
              <button
                type="button"
                title={actionCopy.moveBenchEnd}
                aria-label={actionCopy.moveBenchEnd}
                onClick={onMoveBenchEnd}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/12 text-white transition-colors hover:bg-white/22 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 rtl:rotate-180"
                />
              </button>
            ) : null}

            {/* 5. Player Full Stats Dossier (`i`) */}
            <button
              type="button"
              title={actionCopy.dossier}
              aria-label={actionCopy.dossier}
              onClick={onOpenDossier}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-sky-bright/40 bg-sky-bright/18 text-sky-bright transition-colors hover:bg-sky-bright/28 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
              <Info aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function chipLabelFor(
  code: FplChipCode,
  chipsCopy: ReturnType<typeof getDictionary>["planner"]["chips"]
): { name: string; short: string } {
  switch (code) {
    case "wildcard":
      return { name: chipsCopy.names.wildcard, short: chipsCopy.short.wildcard };
    case "freehit":
      return { name: chipsCopy.names.freehit, short: chipsCopy.short.freehit };
    case "bboost":
      return { name: chipsCopy.names.bboost, short: chipsCopy.short.bboost };
    case "3xc":
      return {
        name: chipsCopy.names.tripleCaptain,
        short: chipsCopy.short.tripleCaptain,
      };
  }
}

function chipTipReasonText(
  tip: ChipTipItem,
  chipsCopy: ReturnType<typeof getDictionary>["planner"]["chips"]
): string {
  switch (tip.code) {
    case "3xc":
      return format(chipsCopy.tipReasonTc, {
        player: tip.playerWebName ?? "—",
        fixture: tip.fixtureLabel ?? "",
      });
    case "bboost":
      if (tip.blockedReason === "bench_not_ready") {
        return format(chipsCopy.tipReasonBbBlocked, {
          count: tip.nonPlayingBenchCount ?? 2,
        });
      }
      if (tip.requiresPrecedingWc) {
        return format(chipsCopy.tipReasonBbWcChain, {
          gw: tip.gameweekId,
        });
      }
      if (tip.isDgwChip) {
        return chipsCopy.tipReasonBbDgw;
      }
      return format(chipsCopy.tipReasonBb, {
        count: tip.playingBenchCount ?? 4,
      });
    case "freehit":
      if (tip.fhReason === "dgw_surge") {
        return format(chipsCopy.tipReasonFhDgw, {
          count: tip.dgwTeamsCount ?? 4,
        });
      }
      if (tip.fhReason === "blank_wave") {
        return format(chipsCopy.tipReasonFhBlank, {
          count: tip.hardOrBlankCount ?? 2,
        });
      }
      return format(chipsCopy.tipReasonFh, {
        count: tip.hardOrBlankCount ?? 0,
      });
    case "wildcard":
      if (tip.wcReason === "crisis") {
        return format(chipsCopy.tipReasonWcCrisis, {
          count: tip.crisisCount ?? 3,
        });
      }
      if (tip.wcReason === "dgw_setup") {
        return format(chipsCopy.tipReasonWcDgw, {
          dgw: tip.dgwTargetGw ?? Math.min(38, tip.gameweekId + 1),
        });
      }
      return format(chipsCopy.tipReasonWc, {
        gw: tip.gameweekId,
        endGw: tip.horizonEndGw ?? Math.min(38, tip.gameweekId + 3),
      });
  }
}

function chipStatusBadgeText(
  info: PlannerChipAvailability,
  chipsCopy: ReturnType<typeof getDictionary>["planner"]["chips"]
): string {
  switch (info.status) {
    case "active":
      return chipsCopy.activeTag;
    case "used_official":
      return format(chipsCopy.usedOfficialTag, { gw: info.usedInGw ?? 1 });
    case "used_plan":
      return format(chipsCopy.usedPlanTag, { gw: info.usedInGw ?? 1 });
    case "blocked_consecutive_fh":
      return chipsCopy.blockedFhTag;
    default:
      return chipsCopy.availableTag;
  }
}

export function PlannerPitch({
  locale,
  gwState,
  chipRadar,
  showRadar,
  onToggleRadar,
  canUndo,
  canRedo,
  replacingPlayerId,
  onToggleChip,
  onJumpToGw,
  onRequestOptimizeTeam,
  isOptimizingTeam = false,
  optimizePreview = null,
  onApproveOptimizeTeam,
  onCancelOptimizeTeam,
  onUndo,
  onRedo,
  onStartReplacePlayer,
  onAddEmptyPosition,
  onRemovePlayerToEmpty,
  onSwapStarterBench,
  onReorderBench,
  onMakeCaptain,
  onMakeViceCaptain,
  onOpenPlayerDossier,
  onOpenMobileMarket,
  onOpenSmartUpgrades,
}: {
  locale: Locale;
  gwState: ResolvedPlannerGwState;
  chipRadar: ChipRadarRecommendation | null;
  showRadar: boolean;
  onToggleRadar: () => void;
  canUndo: boolean;
  canRedo: boolean;
  replacingPlayerId: number | null;
  onToggleChip: (code: FplChipCode) => void;
  onJumpToGw: (gw: number) => void;
  onRequestOptimizeTeam: () => void;
  isOptimizingTeam?: boolean;
  optimizePreview?: PlannerOptimizePreview | null;
  onApproveOptimizeTeam?: () => void;
  onCancelOptimizeTeam?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onStartReplacePlayer: (playerId: number) => void;
  onAddEmptyPosition: (posId: FplPositionId, slotToken: number) => void;
  onRemovePlayerToEmpty: (playerId: number) => void;
  onSwapStarterBench: (starterId: number, benchId: number) => boolean;
  onReorderBench: (firstId: number, secondId: number) => void;
  onMakeCaptain: (playerId: number) => void;
  onMakeViceCaptain: (playerId: number) => void;
  onOpenPlayerDossier: (playerId: number) => void;
  onOpenMobileMarket: () => void;
  onOpenSmartUpgrades: () => void;
}) {
  const dictionary = getDictionary(locale);
  const pitchCopy = dictionary.home.pitch;
  const plannerCopy = dictionary.planner;

  const [lens, setLens] = useState<PlannerPitchLens>("xpts");
  const [selected, setSelected] = useState<{
    id: number;
    zone: "starter" | "bench";
  } | null>(null);

  const starterSlotsByPos = useMemo(() => {
    const groups: Record<FplPositionId, ResolvedPitchSlot[]> = {
      1: [],
      2: [],
      3: [],
      4: [],
    };
    for (const slot of gwState.starterSlots) {
      groups[slotPositionId(slot)].push(slot);
    }
    return groups;
  }, [gwState.starterSlots]);

  const starterRuleSlots = useMemo(
    () =>
      gwState.starters.map((s) => ({
        id: s.player.id,
        positionId: (s.player.position.id as FplPositionId) || 3,
      })),
    [gwState.starters]
  );

  const benchRuleSlots = useMemo(
    () =>
      gwState.bench.map((b) => ({
        id: b.player.id,
        positionId: (b.player.position.id as FplPositionId) || 3,
      })),
    [gwState.bench]
  );

  const isLegalSubTarget = (
    candidateId: number,
    candidateZone: "starter" | "bench"
  ): boolean => {
    if (!selected || !gwState.isCompleteSquad) return false;
    if (selected.id === candidateId) return false;

    if (selected.zone === "bench" && candidateZone === "bench") {
      const idxA = gwState.bench.findIndex((b) => b.player.id === selected.id);
      const idxB = gwState.bench.findIndex((b) => b.player.id === candidateId);
      return idxA > 0 && idxB > 0;
    }

    if (selected.zone === candidateZone) return false;

    const starterId =
      selected.zone === "starter" ? selected.id : candidateId;
    const benchId =
      selected.zone === "bench" ? selected.id : candidateId;
    return checkSubstitution(
      starterRuleSlots,
      benchRuleSlots,
      starterId,
      benchId
    ).allowed;
  };

  const handleCardClick = (
    node: ResolvedSquadPlayer,
    zone: "starter" | "bench"
  ) => {
    if (!selected) {
      setSelected({ id: node.player.id, zone });
      return;
    }

    if (selected.id === node.player.id && selected.zone === zone) {
      setSelected(null);
      return;
    }

    // Bench <-> Bench outfield reorder
    if (selected.zone === "bench" && zone === "bench") {
      const idxA = gwState.bench.findIndex((b) => b.player.id === selected.id);
      const idxB = gwState.bench.findIndex(
        (b) => b.player.id === node.player.id
      );
      if (idxA > 0 && idxB > 0) {
        onReorderBench(selected.id, node.player.id);
        setSelected(null);
        return;
      }
      setSelected({ id: node.player.id, zone });
      return;
    }

    if (selected.zone === zone) {
      setSelected({ id: node.player.id, zone });
      return;
    }

    // Starter <-> Bench substitution
    const starterId =
      selected.zone === "starter" ? selected.id : node.player.id;
    const benchId =
      selected.zone === "bench" ? selected.id : node.player.id;

    const check = checkSubstitution(
      starterRuleSlots,
      benchRuleSlots,
      starterId,
      benchId
    );
    if (!check.allowed) {
      const msg = ruleFeedbackText(check.reason, pitchCopy);
      if (msg) {
        toastError("planner-sub-rule", msg);
      }
      return;
    }

    const ok = onSwapStarterBench(starterId, benchId);
    if (ok) {
      setSelected(null);
    }
  };

  return (
    <div className="space-y-2">
      {/* Top 4 Bespoke Tactical Quick Action Buttons ABOVE the Pitch:
          1. Doctor Suggest -> 2. Optimize Team -> 3. Chip Planner -> 4. Players */}
      <div className="flex items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            onOpenSmartUpgrades();
          }}
          className="planner-action-doctor flex min-h-9 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 whitespace-nowrap transition-all active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none max-sm:gap-0.5 max-sm:px-1 sm:gap-1.5 sm:px-2.5"
        >
          <DoctorSuggestIcon className="size-3 shrink-0 sm:size-4" />
          <span className="text-action-micro leading-tight font-extrabold whitespace-nowrap rtl:text-action-micro-ar sm:text-xs sm:rtl:text-xs">
            {plannerCopy.actions.quickUpgrades}
          </span>
        </button>

        <button
          type="button"
          disabled={!gwState.isCompleteSquad || isOptimizingTeam}
          onClick={() => {
            setSelected(null);
            onRequestOptimizeTeam();
          }}
          className={cn(
            "flex min-h-9 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 whitespace-nowrap transition-all active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55 max-sm:gap-0.5 max-sm:px-1 sm:gap-1.5 sm:px-2.5",
            isOptimizingTeam || optimizePreview
              ? "border-navy bg-navy text-pitch shadow-xs"
              : "planner-hud-shell text-navy hover:bg-muted/60"
          )}
        >
          <OptimizeTeamIcon
            spinning={isOptimizingTeam}
            className={cn(
              "size-3 shrink-0 sm:size-4",
              isOptimizingTeam || optimizePreview
                ? "text-pitch"
                : "text-pitch-strong"
            )}
          />
          <span className="text-action-micro leading-tight font-extrabold whitespace-nowrap rtl:text-action-micro-ar sm:text-xs sm:rtl:text-xs">
            {isOptimizingTeam
              ? plannerCopy.optimize.optimizingBtn
              : plannerCopy.actions.quickBestXi}
          </span>
        </button>

        <button
          type="button"
          aria-expanded={showRadar}
          onClick={onToggleRadar}
          className={cn(
            "flex min-h-9 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 whitespace-nowrap transition-all active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none max-sm:gap-0.5 max-sm:px-1 sm:gap-1.5 sm:px-2.5",
            showRadar
              ? "border-navy bg-navy text-pitch"
              : "planner-hud-shell text-navy hover:bg-muted/60"
          )}
        >
          <ChipPlannerIcon
            className={cn(
              "size-3 shrink-0 sm:size-4",
              showRadar ? "text-pitch" : "text-sky-strong"
            )}
          />
          <span className="text-action-micro leading-tight font-extrabold whitespace-nowrap rtl:text-action-micro-ar sm:text-xs sm:rtl:text-xs">
            {plannerCopy.actions.quickChipRadar}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelected(null);
            onOpenMobileMarket();
          }}
          className="planner-hud-shell flex min-h-9 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 whitespace-nowrap text-navy transition-all active:translate-y-px active:scale-[0.985] hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none max-sm:gap-0.5 max-sm:px-1 sm:gap-1.5 sm:px-2.5"
        >
          <PlayersMarketIcon className="size-3 shrink-0 text-navy sm:size-4" />
          <span className="text-action-micro leading-tight font-extrabold whitespace-nowrap rtl:text-action-micro-ar sm:text-xs sm:rtl:text-xs">
            {plannerCopy.actions.quickPlayers}
          </span>
        </button>
      </div>

      {/* Live Optimizing Tactical Scan Bar */}
      {isOptimizingTeam ? (
        <div className="doctor-verdict-navy doctor-panel-enter rounded-2xl px-3.5 py-2.5 text-white">
          <div className="flex items-center gap-2 text-xs font-extrabold text-white">
            <OptimizeTeamIcon spinning className="size-4 shrink-0 text-pitch" />
            <span>{plannerCopy.optimize.scanningPitch}</span>
          </div>
          <div className="doctor-analyzing-shimmer mt-2 h-1.5 w-full rounded-full bg-white/15" />
        </div>
      ) : null}

      {/* Interactive Optimize Team Preview-Before-Apply Card */}
      {!isOptimizingTeam && optimizePreview ? (
        optimizePreview.alreadyOptimal ? (
          <div className="doctor-panel-enter flex items-center justify-between gap-2 rounded-2xl border border-pitch-strong/35 bg-pitch-soft/85 px-3.5 py-2.5 text-xs font-extrabold text-navy">
            <div className="flex min-w-0 items-center gap-2">
              <Check
                aria-hidden="true"
                className="size-4 shrink-0 stroke-3 text-pitch-strong"
              />
              <span className="leading-snug">
                {format(plannerCopy.optimize.alreadyOptimal, {
                  gw: optimizePreview.gw,
                })}
              </span>
            </div>
            {onCancelOptimizeTeam ? (
              <button
                type="button"
                onClick={onCancelOptimizeTeam}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-navy/70 hover:bg-white/60 hover:text-navy"
              >
                <X aria-hidden="true" className="size-3.5" />
                <span className="sr-only">{dictionary.common.close}</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="doctor-plan-card doctor-panel-enter rounded-2xl border border-pitch-strong/40 p-3 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <OptimizeTeamIcon className="size-4 shrink-0 text-pitch-strong" />
                <span className="font-sans text-xs font-extrabold text-navy">
                  {format(plannerCopy.optimize.previewTitle, {
                    gw: optimizePreview.gw,
                  })}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {optimizePreview.formationBefore !==
                optimizePreview.formationAfter ? (
                  <span className="rounded-md bg-navy/8 px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-navy tabular-nums">
                    {format(plannerCopy.optimize.formationChange, {
                      from: optimizePreview.formationBefore,
                      to: optimizePreview.formationAfter,
                    })}
                  </span>
                ) : null}
                {optimizePreview.xptsGain > 0.05 ? (
                  <span
                    dir="ltr"
                    className="rounded-md bg-pitch-soft px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums"
                  >
                    {format(plannerCopy.optimize.gainBadge, {
                      pts: optimizePreview.xptsGain.toFixed(1),
                    })}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {optimizePreview.inStarters.map((inP, idx) => {
                const outP = optimizePreview.outStarters[idx];
                if (!outP) return null;
                return (
                  <span
                    key={`opt-swap-${inP.id}-${outP.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-slate-50 px-2 py-1 text-chip-gw font-bold text-navy"
                  >
                    <span>
                      {format(plannerCopy.optimize.swapLine, {
                        inName: inP.webName,
                        outName: outP.webName,
                      })}
                    </span>
                  </span>
                );
              })}
              {optimizePreview.captainChanged && optimizePreview.newCaptain ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-gold/40 bg-gold-soft/75 px-2 py-1 text-chip-gw font-extrabold text-navy">
                  <span>
                    {format(plannerCopy.optimize.captainLine, {
                      name: optimizePreview.newCaptain.webName,
                    })}
                  </span>
                </span>
              ) : null}
              {optimizePreview.viceChanged && optimizePreview.newVice ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-slate-50 px-2 py-1 text-chip-gw font-bold text-navy/85">
                  <span>
                    {format(plannerCopy.optimize.viceLine, {
                      name: optimizePreview.newVice.webName,
                    })}
                  </span>
                </span>
              ) : null}
              {optimizePreview.inStarters.length === 0 &&
              !optimizePreview.captainChanged &&
              !optimizePreview.viceChanged &&
              optimizePreview.benchOrderChanged ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-slate-50 px-2 py-1 text-chip-gw font-bold text-navy/85">
                  <span>{plannerCopy.optimize.benchOrderLine}</span>
                </span>
              ) : null}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {onApproveOptimizeTeam ? (
                <button
                  type="button"
                  onClick={onApproveOptimizeTeam}
                  className="btn-tactile-pitch inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-all active:translate-y-px active:scale-[0.985]"
                >
                  <Check aria-hidden="true" className="size-3.5 stroke-3" />
                  <span>{plannerCopy.optimize.approveCta}</span>
                </button>
              ) : null}
              {onCancelOptimizeTeam ? (
                <button
                  type="button"
                  onClick={onCancelOptimizeTeam}
                  className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-white px-3 text-xs font-bold text-navy/80 transition-colors hover:bg-slate-100"
                >
                  {plannerCopy.optimize.cancelCta}
                </button>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {/* Collapsible Smart Non-Overlapping 4-Chip Roadmap Card */}
      {showRadar && chipRadar ? (
        <div className="rounded-2xl border border-navy/20 bg-navy p-3 text-xs text-white shadow-md">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-sans font-extrabold text-pitch">
                {plannerCopy.chips.radarTitle}
              </span>
              <span className="rounded-md border border-white/15 bg-navy-light px-1.5 py-0.5 font-heading text-chip-gw font-extrabold text-sky-bright">
                {gwState.half === 1
                  ? plannerCopy.chips.half1Badge
                  : plannerCopy.chips.half2Badge}
              </span>
            </div>
            <button
              type="button"
              aria-label={dictionary.common.close}
              onClick={onToggleRadar}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          {chipRadar.expiringHalf1Chips.length > 0 &&
          gwState.gameweekId <= FPL_HALF_SEASON_SPLIT_GW ? (
            <p className="mb-2 text-chip-gw font-semibold text-gold">
              {format(plannerCopy.chips.expiresWarn, {
                count: chipRadar.gwsLeftInHalf1,
              })}
            </p>
          ) : null}

          {chipRadar.tips.length === 0 ? (
            <p className="text-chip-gw font-medium text-white/70">
              {plannerCopy.chips.allChipsUsed}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {chipRadar.tips.map((tip) => {
                const label = chipLabelFor(tip.code, plannerCopy.chips);
                const reason = chipTipReasonText(tip, plannerCopy.chips);
                const isBlockedBench = tip.blockedReason === "bench_not_ready";
                const isScheduled = Boolean(tip.scheduled);
                return (
                  <div
                    key={`${tip.code}-${tip.half}`}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5",
                      isBlockedBench
                        ? "border-gold/30 bg-gold/10"
                        : isScheduled
                          ? "border-pitch/40 bg-pitch/10"
                          : "border-white/10 bg-white/7"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Image
                        src={getChipImageSrc(tip.code)}
                        alt=""
                        width={22}
                        height={22}
                        className="size-5 shrink-0 rounded-full object-contain"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate font-sans text-xs font-extrabold text-white">
                            {label.name}
                          </span>
                          <span className="rounded-xs bg-white/12 px-1 py-px font-heading text-[length:var(--text-gw-sub)] font-bold text-sky-bright">
                            {format(plannerCopy.chips.radarHalfTag, {
                              half: tip.half,
                            })}
                          </span>
                          {isScheduled ? (
                            <span className="rounded-xs bg-pitch/20 px-1 py-px font-sans text-[length:var(--text-gw-sub)] font-extrabold text-pitch">
                              {plannerCopy.chips.radarScheduledTag}
                            </span>
                          ) : null}
                        </div>
                        <span
                          dir="auto"
                          className={cn(
                            "block truncate text-[length:var(--text-gw-sub)] font-semibold",
                            isBlockedBench ? "text-gold" : "text-white/75"
                          )}
                        >
                          {reason}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isBlockedBench ? (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleRadar();
                            onOpenSmartUpgrades();
                          }}
                          className="cursor-pointer rounded-lg border border-gold/45 bg-gold/20 px-2 py-1 font-sans text-chip-gw font-extrabold whitespace-nowrap text-gold transition-colors hover:bg-gold/30"
                        >
                          {plannerCopy.chips.fixBenchCta}
                        </button>
                      ) : (
                        <>
                          <span
                            dir="auto"
                            className="font-heading text-chip-gw font-extrabold text-pitch tabular-nums"
                          >
                            {format(plannerCopy.chips.tipGainBadge, {
                              pts: tip.gainPts.toFixed(1),
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToGw(tip.gameweekId);
                              onToggleRadar();
                            }}
                            className="cursor-pointer rounded-lg bg-pitch px-2 py-1 font-heading text-chip-gw font-extrabold whitespace-nowrap text-navy-deep transition-colors hover:bg-pitch-hover"
                          >
                            {format(plannerCopy.chips.radarApplyBb, {
                              gw: tip.gameweekId,
                            })}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {chipRadar.projectedAdvisories &&
          chipRadar.projectedAdvisories.length > 0 ? (
            <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
              <p className="text-[length:var(--text-gw-sub)] font-extrabold text-gold">
                {plannerCopy.chips.projectedAdvisoryHeading}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {chipRadar.projectedAdvisories.slice(0, 4).map((adv) => {
                  const kindLabel =
                    adv.kind === "dgw"
                      ? plannerCopy.chips.projectedKindDgw
                      : adv.kind === "bgw"
                        ? plannerCopy.chips.projectedKindBgw
                        : plannerCopy.chips.projectedKindMixed;
                  const note = locale === "ar" ? adv.noteAr : adv.noteEn;
                  return (
                    <span
                      key={`proj-adv-${adv.gwId}`}
                      title={note || undefined}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gold/45 bg-gold/12 px-2 py-1 text-[length:var(--text-gw-sub)] font-bold text-white/95"
                    >
                      <span className="font-heading font-extrabold text-gold">
                        {format(plannerCopy.chips.radarApplyBb, {
                          gw: adv.gwId,
                        })}
                      </span>
                      <span>{kindLabel}</span>
                      <span className="text-gold/90 tabular-nums">
                        {format(plannerCopy.chips.projectedProbTag, {
                          pct: adv.probabilityPct,
                        })}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Main Broadcast Stadium Pitch Container */}
      <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-navy-deep shadow-xl">
        {isOptimizingTeam ? (
          <div
            aria-hidden="true"
            className="planner-pitch-optimizing-scan pointer-events-none absolute inset-0 z-30"
          />
        ) : null}
        {/* 1. Single-Row `1x4` FPL Chips Strip */}
        <div className="border-b border-white/10 bg-navy px-2 py-2 text-white sm:px-3.5">
          <div className="grid grid-cols-4 gap-1 sm:gap-1.5">
            {ALL_FPL_CHIPS.map((code) => {
              const info = gwState.chips[code];
              const label = chipLabelFor(code, plannerCopy.chips);
              const isActive = info.status === "active";
              const canClick =
                isActive ||
                info.status === "available" ||
                info.status === "blocked_other_chip" ||
                info.status === "used_plan";

              const isDisabled = !canClick;
              const statusText = chipStatusBadgeText(info, plannerCopy.chips);

              return (
                <button
                  key={code}
                  type="button"
                  disabled={isDisabled}
                  title={`${label.name} · ${statusText}`}
                  aria-pressed={isActive}
                  onClick={() => {
                    if (info.status === "used_plan" && info.usedInGw) {
                      onJumpToGw(info.usedInGw);
                      return;
                    }
                    onToggleChip(code);
                  }}
                  className={cn(
                    "planner-chip-tile flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 py-1 text-start focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 sm:justify-start sm:gap-2 sm:px-2.5 sm:py-1.5",
                    isActive && "planner-chip-active"
                  )}
                >
                  <Image
                    src={getChipImageSrc(code)}
                    alt=""
                    width={24}
                    height={24}
                    className="size-[var(--planner-chip-img)] shrink-0 rounded-full object-contain"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-heading text-xs font-extrabold leading-none text-white sm:hidden">
                      {label.short}
                    </span>
                    <span className="hidden truncate font-sans text-xs font-extrabold leading-tight text-white sm:block">
                      {label.name}
                    </span>
                    {isActive ? (
                      <span
                        dir="ltr"
                        className="mt-1 inline-flex items-center rounded-xs bg-pitch px-1.5 py-0.5 font-heading text-[length:var(--text-planner-chip-sub)] font-extrabold leading-none text-navy-deep"
                      >
                        {statusText}
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "mt-1 block truncate text-[length:var(--text-planner-chip-sub)] font-bold leading-none",
                          info.status === "used_official" ||
                            info.status === "used_plan"
                            ? "text-gold"
                            : "text-white/65"
                        )}
                      >
                        {statusText}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Clean 1-Row Icon-Only Undo/Redo + 4-Lens Bar (xPts · Next 3 · Price · Rotation) */}
        <div className="flex items-center justify-between gap-1.5 border-b border-white/10 bg-navy-deep px-2 py-1.5 text-white sm:px-3.5">
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!canUndo}
              title={plannerCopy.actions.undoStep}
              aria-label={plannerCopy.actions.undoStep}
              onClick={() => {
                setSelected(null);
                onUndo();
              }}
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none disabled:cursor-not-allowed sm:size-8",
                canUndo
                  ? "border-white/20 bg-navy-light text-white hover:border-pitch/55 hover:bg-navy-surface hover:text-pitch"
                  : "border-white/10 bg-white/5 text-white/30"
              )}
            >
              <Undo2
                aria-hidden="true"
                className="size-3.5 shrink-0 rtl:-scale-x-100"
              />
            </button>

            <button
              type="button"
              disabled={!canRedo}
              title={plannerCopy.actions.redoStep}
              aria-label={plannerCopy.actions.redoStep}
              onClick={() => {
                setSelected(null);
                onRedo();
              }}
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none disabled:cursor-not-allowed sm:size-8",
                canRedo
                  ? "border-white/20 bg-navy-light text-white hover:border-pitch/55 hover:bg-navy-surface hover:text-pitch"
                  : "border-white/10 bg-white/5 text-white/30"
              )}
            >
              <Redo2
                aria-hidden="true"
                className="size-3.5 shrink-0 rtl:-scale-x-100"
              />
            </button>
          </div>

          <div className="inline-flex min-w-0 shrink items-center rounded-xl border border-white/15 bg-navy p-0.5">
            {(
              [
                { id: "xpts", label: plannerCopy.pitch.lensXpts },
                { id: "next3", label: plannerCopy.pitch.lensNext3 },
                { id: "prices", label: plannerCopy.pitch.lensPrices },
                { id: "rotation", label: plannerCopy.pitch.lensRotation },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={lens === item.id}
                onClick={() => setLens(item.id)}
                className={cn(
                  "cursor-pointer rounded-lg px-2 py-1 text-chip-gw font-bold whitespace-nowrap transition-colors sm:px-2.5 sm:text-chip-name",
                  lens === item.id
                    ? "bg-pitch text-navy-deep"
                    : "text-white/75 hover:text-white"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Flagged Captain Alert Strip Only (Zero Active-Chip Prose Banners) */}
        {gwState.warnings.flaggedCaptain ? (
          <div className="bg-newsroom-bar flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5 text-xs font-bold text-white sm:px-4">
            <span className="inline-flex items-center gap-1.5 text-gold">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{plannerCopy.pitch.warnings.flaggedCaptain}</span>
            </span>
          </div>
        ) : null}

        {/* 3. Proportional 3D Stadium Turf + In-Place Starting XI + In-Place Bench */}
        <div
          onClick={() => {
            if (selected) setSelected(null);
          }}
          className="bg-pitch-stage relative overflow-hidden pt-2 sm:pt-3"
        >
          {lens === "rotation" ? (
            <div className="relative z-10 mb-1.5 flex justify-center px-2">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-navy/85 px-2.5 py-0.5 text-[length:var(--text-planner-chip-sub)] font-bold text-white/95 shadow-xs sm:text-chip-gw">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-xs bg-pitch" />
                  <span>{plannerCopy.pitch.rotationLegendStart}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-xs bg-sky-bright" />
                  <span>{plannerCopy.pitch.rotationLegendSub}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-xs bg-slate-300" />
                  <span>{plannerCopy.pitch.rotationLegendBench}</span>
                </span>
              </div>
            </div>
          ) : null}
          <div className="relative z-10 mx-auto flex w-[var(--planner-top-span)] items-end">
            <LedAdWing brand={plannerCopy.pitch.adBannerBrand} side="start" />
            <div className="w-[var(--planner-goal-mobile-w)] shrink-0 sm:w-[var(--pitch-goal-w)]">
              <StadiumGoalGraphic />
            </div>
            <LedAdWing brand={plannerCopy.pitch.adBannerBrand} side="end" />
          </div>

          <div
            className={cn(
              "relative px-1 pb-7 pt-1.5 sm:px-3 sm:pb-10 sm:pt-2.5",
              selected?.zone === "starter" ? "z-30" : "z-10"
            )}
          >
            <PerspectivePitchSvg />

            <div className="relative z-10 flex flex-col gap-1.5 sm:gap-2.5">
              {([1, 2, 3, 4] as const).map((posId) => {
                const rowSlots = starterSlotsByPos[posId];
                if (rowSlots.length === 0) return null;

                const capMult: 1 | 2 | 3 =
                  gwState.activeChip === "3xc" ? 3 : 2;
                const rowHasSelected =
                  selected?.zone === "starter" &&
                  rowSlots.some(
                    (s) => s.kind === "player" && s.node.player.id === selected.id
                  );

                return (
                  <div
                    key={posId}
                    className={cn(
                      "relative flex w-full items-start justify-center gap-1 px-0.5 sm:gap-2.5 sm:px-2",
                      rowHasSelected ? "z-30" : "z-10"
                    )}
                  >
                    {rowSlots.map((slot, colIdx) => {
                      if (slot.kind === "empty") {
                        return (
                          <EmptyPitchSlotCard
                            key={`empty-starter-${slot.token}`}
                            posId={slot.posId}
                            label={format(plannerCopy.pitch.emptySlotLabel, {
                              pos: positionShortLabel(slot.posId, pitchCopy),
                            })}
                            onClick={() => {
                              setSelected(null);
                              onAddEmptyPosition(slot.posId, slot.token);
                            }}
                          />
                        );
                      }

                      const node = slot.node;
                      const id = node.player.id;
                      const legalSub = isLegalSubTarget(id, "starter");
                      const dimmed = Boolean(
                        selected &&
                          selected.zone === "bench" &&
                          gwState.isCompleteSquad &&
                          !legalSub
                      );

                      return (
                        <PlannerPlayerCard
                          key={id}
                          node={node}
                          gwId={gwState.gameweekId}
                          lens={lens}
                          isCaptain={gwState.captainId === id}
                          isViceCaptain={gwState.viceCaptainId === id}
                          captainMultiplier={
                            gwState.captainId === id ? capMult : 1
                          }
                          isSelected={
                            selected?.zone === "starter" && selected.id === id
                          }
                          isReplacingOut={replacingPlayerId === id}
                          isLegalSubTarget={legalSub}
                          isDimmedTarget={dimmed}
                          haloBelow={posId === 1}
                          haloAlign={resolveHaloAlign(colIdx, rowSlots.length)}
                          dictionary={dictionary}
                          onClick={() => handleCardClick(node, "starter")}
                          onRemove={() => {
                            onRemovePlayerToEmpty(id);
                            setSelected(null);
                          }}
                          onReplace={() => {
                            onStartReplacePlayer(id);
                            setSelected(null);
                          }}
                          onMakeCaptain={() => {
                            onMakeCaptain(id);
                            setSelected(null);
                          }}
                          onMakeVice={() => {
                            onMakeViceCaptain(id);
                            setSelected(null);
                          }}
                          onOpenDossier={() => {
                            onOpenPlayerDossier(id);
                            setSelected(null);
                          }}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Frosted Substitutes Bench (Preserves Exact Slot Positions 0..3) */}
          <div
            className={cn(
              "bg-pitch-bench-tray relative mx-1.5 -mt-5 mb-2 rounded-2xl px-1.5 py-2 text-white sm:mx-5 sm:-mt-6 sm:mb-2.5 sm:px-4 sm:py-2.5",
              selected?.zone === "bench" ? "z-30" : "z-10",
              gwState.activeChip === "bboost" && "planner-bench-boost-tray"
            )}
          >
            <div className="grid grid-cols-4 items-start gap-1 sm:flex sm:justify-center sm:gap-3.5">
              {gwState.benchSlots.map((slot, index) => {
                const posId = slotPositionId(slot);
                const slotLabel =
                  index === 0
                    ? pitchCopy.benchGk
                    : format(pitchCopy.benchSlotOrdered, {
                        order: index,
                        pos: positionShortLabel(posId, pitchCopy),
                      });

                if (slot.kind === "empty") {
                  return (
                    <div
                      key={`empty-bench-${slot.token}`}
                      className="flex min-w-0 flex-col items-center gap-0.5"
                    >
                      <span className="font-heading text-chip-gw font-extrabold tracking-wide text-white/75 sm:text-xs">
                        {slotLabel}
                      </span>
                      <EmptyPitchSlotCard
                        posId={slot.posId}
                        inBench
                        label={format(plannerCopy.pitch.emptySlotLabel, {
                          pos: positionShortLabel(slot.posId, pitchCopy),
                        })}
                        onClick={() => {
                          setSelected(null);
                          onAddEmptyPosition(slot.posId, slot.token);
                        }}
                      />
                    </div>
                  );
                }

                const node = slot.node;
                const id = node.player.id;
                const legal = isLegalSubTarget(id, "bench");
                const dimmed = Boolean(
                  selected &&
                    selected.zone === "starter" &&
                    gwState.isCompleteSquad &&
                    !legal
                );
                const prevBenchSlot = index > 1 ? gwState.benchSlots[index - 1] : null;
                const nextBenchSlot =
                  index >= 1 && index < gwState.benchSlots.length - 1
                    ? gwState.benchSlots[index + 1]
                    : null;

                return (
                  <div
                    key={id}
                    className={cn(
                      "relative flex min-w-0 flex-col items-center gap-0.5",
                      selected?.zone === "bench" && selected.id === id && "z-30"
                    )}
                  >
                    <span className="font-heading text-chip-gw font-extrabold tracking-wide text-white/90 sm:text-xs">
                      {slotLabel}
                    </span>
                    <PlannerPlayerCard
                      node={node}
                      gwId={gwState.gameweekId}
                      lens={lens}
                      isCaptain={gwState.captainId === id}
                      isViceCaptain={gwState.viceCaptainId === id}
                      captainMultiplier={1}
                      isSelected={
                        selected?.zone === "bench" && selected.id === id
                      }
                      isReplacingOut={replacingPlayerId === id}
                      isLegalSubTarget={legal}
                      isDimmedTarget={dimmed}
                      inBenchGrid
                      haloBelow={false}
                      haloAlign={resolveHaloAlign(
                        index,
                        gwState.benchSlots.length
                      )}
                      canMoveBenchStart={prevBenchSlot?.kind === "player"}
                      canMoveBenchEnd={nextBenchSlot?.kind === "player"}
                      dictionary={dictionary}
                      onClick={() => handleCardClick(node, "bench")}
                      onRemove={() => {
                        onRemovePlayerToEmpty(id);
                        setSelected(null);
                      }}
                      onReplace={() => {
                        onStartReplacePlayer(id);
                        setSelected(null);
                      }}
                      onMoveBenchStart={() => {
                        if (prevBenchSlot?.kind === "player") {
                          onReorderBench(id, prevBenchSlot.node.player.id);
                        }
                      }}
                      onMoveBenchEnd={() => {
                        if (nextBenchSlot?.kind === "player") {
                          onReorderBench(id, nextBenchSlot.node.player.id);
                        }
                      }}
                      onOpenDossier={() => {
                        onOpenPlayerDossier(id);
                        setSelected(null);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
