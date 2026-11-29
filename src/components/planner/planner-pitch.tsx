"use client";

import { useId, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Plus,
  Radar,
  Sparkles,
  UserPlus,
  Wand2,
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
  PlannerChipAvailability,
  ResolvedPlannerGwState,
  ResolvedSquadPlayer,
} from "@/lib/planner-types";
import {
  checkSubstitution,
  FPL_STARTING_BOUNDS,
  type FplPositionId,
  type SubstitutionBlockReason,
} from "@/lib/fpl-rules";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { getChipImageSrc, type FplChipCode } from "@/lib/profile";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type PlannerPitchLens = "xpts" | "next3" | "prices";
type HaloAlign = "start" | "center" | "end";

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
        "planner-empty-slot group flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
        inBench
          ? "h-[var(--planner-empty-mobile-h)] w-full sm:h-[var(--planner-empty-sm-h)] sm:w-[var(--planner-card-sm-w)]"
          : "h-[var(--planner-empty-mobile-h)] min-w-0 flex-1 max-w-[var(--planner-card-mobile-w)] sm:h-[var(--planner-empty-sm-h)] sm:flex-none sm:max-w-none sm:w-[var(--planner-card-sm-w)]"
      )}
    >
      <span className="inline-flex size-6 items-center justify-center rounded-full border border-pitch/50 bg-pitch/20 text-pitch transition-transform group-hover:scale-110 sm:size-7">
        <Plus aria-hidden="true" className="size-3.5 sm:size-4" />
      </span>
      <span className="max-w-full truncate text-chip-gw font-extrabold text-white/95">
        {label}
      </span>
    </button>
  );
}

function PlannerPlayerCard({
  node,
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
  const homeBadge = dictionary.players.fixtures.homeBadge;
  const awayBadge = dictionary.players.fixtures.awayBadge;

  const effectiveXpts =
    Math.round(node.gwXpts * captainMultiplier * 10) / 10;

  const primaryFixture = node.gwFixtures[0] ?? null;
  const isDgw = node.gwFixtures.length >= 2;
  const isBlank = node.gwFixtures.length === 0;

  const fdrLevel = primaryFixture?.difficulty ?? 3;
  const fdrClass = isBlank
    ? "bg-slate-200 text-slate-700"
    : (FDR_PILL_CLASSES[fdrLevel] ?? "bg-fdr-3 text-navy");

  const fixtureText = isBlank
    ? plannerCopy.blankTag
    : isDgw
      ? node.gwFixtures
          .slice(0, 2)
          .map((fx) => fx.opponentShort)
          .join("+")
      : `${primaryFixture!.opponentShort} (${primaryFixture!.isHome ? homeBadge : awayBadge})`;

  const nameTextClass =
    sizeTier === "normal"
      ? "text-[length:var(--text-pitch-name)]"
      : sizeTier === "medium"
        ? "text-[length:var(--text-pitch-name-md)] tracking-tight"
        : "text-[length:var(--text-pitch-name-compact)] tracking-tight";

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
        className="group flex w-full cursor-pointer justify-center rounded-xl transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none motion-reduce:hover:translate-y-0 sm:w-[var(--planner-card-sm-w)]"
      >
        <div
          className={cn(
            "pitch-card-frame relative flex w-full flex-col overflow-hidden rounded-xl transition-all",
            isSelected && "-translate-y-0.5 shadow-lg ring-2 ring-gold",
            isReplacingOut && "ring-2 ring-sky-bright shadow-lg",
            isLegalSubTarget && "shadow-md ring-2 ring-pitch",
            isDimmedTarget && "opacity-45"
          )}
        >
          {/* Top Armband, New Signing & Availability Flags */}
          <div className="pointer-events-none absolute inset-x-1 top-1 z-20 flex items-start justify-between">
            <div className="flex flex-col items-start gap-0.5">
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

              {node.isTransferredInThisGw ? (
                <span className="rounded-xs bg-pitch px-1 py-px font-heading text-chip-gw font-extrabold leading-none text-navy-deep shadow-xs">
                  {plannerCopy.newSigningTag}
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

          {/* Studio Cutout Portrait + Club Crest */}
          <div className="relative h-[var(--planner-photo-mobile-h)] w-full overflow-hidden pt-0.5 sm:h-[var(--planner-photo-sm-h)] sm:pt-1">
            <PlayerImage
              code={player.code}
              alt=""
              size={110}
              className="pitch-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top drop-shadow-md"
            />
            <TeamBadge
              code={player.team.code}
              shortName={player.team.shortName}
              className="absolute bottom-0.5 end-0.5 z-10 size-3.5 rounded-full bg-white/95 p-0.5 shadow-xs sm:bottom-1 sm:end-1 sm:size-4"
            />
          </div>

          {/* Nameplate + Selected Data Lens */}
          <div className="relative z-10 w-full border-t border-navy/20">
            <div
              dir="ltr"
              className={cn(
                "truncate px-0.5 py-0.5 text-center font-sans font-extrabold leading-tight",
                nameTextClass,
                node.isFlaggedOut ? "bg-danger text-white" : "bg-white text-navy"
              )}
            >
              {displayName}
            </div>

            {lens === "xpts" ? (
              <>
                <div
                  dir="ltr"
                  className={cn(
                    "whitespace-nowrap border-t border-slate-200 px-0.5 py-px text-center font-heading text-chip-gw font-bold leading-tight tracking-tight tabular-nums",
                    fdrClass
                  )}
                >
                  {fixtureText}
                </div>
                <div
                  dir="ltr"
                  className={cn(
                    "whitespace-nowrap border-t border-white/15 px-0.5 py-0.5 text-center font-heading text-[length:var(--text-pitch-stat)] font-extrabold leading-tight tabular-nums",
                    effectiveXpts >= 8
                      ? "bg-navy text-pitch"
                      : "bg-navy text-white"
                  )}
                >
                  {format(plannerCopy.xptsUnit, {
                    pts: effectiveXpts.toFixed(1),
                  })}
                </div>
              </>
            ) : lens === "next3" ? (
              <div
                dir="ltr"
                className="grid grid-cols-3 gap-px border-t border-slate-200 bg-slate-200"
              >
                {[0, 1, 2].map((idx) => {
                  const fx = node.next3Fixtures[idx];
                  if (!fx) {
                    return (
                      <span
                        key={idx}
                        className="bg-slate-100 py-1 text-center font-heading text-[length:var(--text-pitch-next3)] font-bold leading-none text-slate-500"
                      >
                        —
                      </span>
                    );
                  }
                  const codeLabel = fx.isHome
                    ? fx.opponentShort.toUpperCase()
                    : fx.opponentShort.toLowerCase();
                  return (
                    <span
                      key={fx.fixtureId}
                      className={cn(
                        "py-1 text-center font-heading text-[length:var(--text-pitch-next3)] font-bold leading-none tracking-tight",
                        FDR_PILL_CLASSES[fx.difficulty] ?? "bg-fdr-3 text-navy"
                      )}
                    >
                      {codeLabel}
                    </span>
                  );
                })}
              </div>
            ) : (
              <>
                <div
                  dir="ltr"
                  className="whitespace-nowrap border-t border-slate-200 bg-pitch-soft px-0.5 py-px text-center font-heading text-chip-gw font-extrabold leading-tight text-pitch-strong tabular-nums"
                >
                  {format(plannerCopy.sellPriceLabel, {
                    sell: (node.sellingPrice / 10).toFixed(1),
                  })}
                </div>
                <div
                  dir="ltr"
                  className="whitespace-nowrap border-t border-white/15 bg-navy px-0.5 py-0.5 text-center font-heading text-chip-gw font-bold leading-tight text-white/90 tabular-nums"
                >
                  {format(plannerCopy.buyNowSub, {
                    buy: (node.purchasePrice / 10).toFixed(1),
                    now: (node.nowCost / 10).toFixed(1),
                  })}
                </div>
              </>
            )}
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
  replacingPlayerId,
  onToggleChip,
  onJumpToGw,
  onAutoPickXi,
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
  chipRadar: ChipRadarRecommendation;
  replacingPlayerId: number | null;
  onToggleChip: (code: FplChipCode) => void;
  onJumpToGw: (gw: number) => void;
  onAutoPickXi: () => void;
  onStartReplacePlayer: (playerId: number) => void;
  onAddEmptyPosition: (posId: FplPositionId) => void;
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
  const [showRadar, setShowRadar] = useState(false);

  const rowsByPosition = useMemo(() => {
    const groups: Record<FplPositionId, ResolvedSquadPlayer[]> = {
      1: [],
      2: [],
      3: [],
      4: [],
    };
    for (const s of gwState.starters) {
      const pos = (
        s.player.position.id >= 1 && s.player.position.id <= 4
          ? s.player.position.id
          : 3
      ) as FplPositionId;
      groups[pos].push(s);
    }
    return groups;
  }, [gwState.starters]);

  const emptyStarterSlotsByPos = useMemo(() => {
    const counts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    if (gwState.isCompleteSquad) return counts;

    const targetVisualRow: Record<FplPositionId, number> = {
      1: 1,
      2: Math.max(
        FPL_STARTING_BOUNDS[2].min,
        Math.min(4, rowsByPosition[2].length + gwState.emptySlotsByPos[2])
      ),
      3: Math.max(
        FPL_STARTING_BOUNDS[3].min,
        Math.min(4, rowsByPosition[3].length + gwState.emptySlotsByPos[3])
      ),
      4: Math.max(
        FPL_STARTING_BOUNDS[4].min,
        Math.min(2, rowsByPosition[4].length + gwState.emptySlotsByPos[4])
      ),
    };

    for (const pos of [1, 2, 3, 4] as const) {
      const neededInStarterRow = Math.max(
        0,
        Math.min(
          gwState.emptySlotsByPos[pos],
          targetVisualRow[pos] - rowsByPosition[pos].length
        )
      );
      counts[pos] = neededInStarterRow;
    }
    return counts;
  }, [gwState.isCompleteSquad, gwState.emptySlotsByPos, rowsByPosition]);

  const emptyBenchSlots = useMemo(() => {
    if (gwState.isCompleteSquad) return [] as FplPositionId[];
    const list: FplPositionId[] = [];
    for (const pos of [1, 2, 3, 4] as const) {
      const leftover = Math.max(
        0,
        gwState.emptySlotsByPos[pos] - emptyStarterSlotsByPos[pos]
      );
      for (let i = 0; i < leftover; i += 1) {
        list.push(pos);
      }
    }
    return list.slice(0, Math.max(0, 4 - gwState.bench.length));
  }, [
    gwState.isCompleteSquad,
    gwState.emptySlotsByPos,
    emptyStarterSlotsByPos,
    gwState.bench.length,
  ]);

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

  const activeChipBanner = useMemo(() => {
    switch (gwState.activeChip) {
      case "wildcard":
        return plannerCopy.pitch.wildcardActive;
      case "freehit":
        return format(plannerCopy.pitch.freeHitActive, {
          nextGw: Math.min(38, gwState.gameweekId + 1),
        });
      case "bboost":
        return plannerCopy.pitch.benchBoostActive;
      case "3xc":
        return plannerCopy.pitch.tripleCaptainActive;
      default:
        return null;
    }
  }, [gwState.activeChip, gwState.gameweekId, plannerCopy.pitch]);

  return (
    <div className="overflow-hidden rounded-2xl border border-white/15 bg-navy-deep shadow-xl">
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
                  <span
                    className={cn(
                      "mt-0.5 block truncate text-chip-gw font-bold leading-none",
                      isActive
                        ? "text-pitch"
                        : info.status === "used_official" ||
                            info.status === "used_plan"
                          ? "text-gold"
                          : "text-white/65"
                    )}
                  >
                    {statusText}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Collapsible Smart Chip Window Radar Drawer */}
        {showRadar ? (
          <div className="mt-2 rounded-xl border border-pitch/35 bg-navy-deep/95 p-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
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
                onClick={() => setShowRadar(false)}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>

            {chipRadar.expiringHalf1Chips.length > 0 &&
            gwState.gameweekId <= FPL_HALF_SEASON_SPLIT_GW ? (
              <p className="mb-1.5 text-chip-gw font-semibold text-gold">
                {format(plannerCopy.chips.expiresWarn, {
                  count: chipRadar.gwsLeftInHalf1,
                })}
              </p>
            ) : null}

            <div className="flex flex-col gap-1.5 text-white/90">
              {chipRadar.bestBenchBoostGw ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/6 px-2.5 py-1.5">
                  <span>
                    {format(plannerCopy.chips.radarBbBest, {
                      gw: chipRadar.bestBenchBoostGw.gameweekId,
                      pts: chipRadar.bestBenchBoostGw.benchXpts.toFixed(1),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToGw(chipRadar.bestBenchBoostGw!.gameweekId);
                      setShowRadar(false);
                    }}
                    className="cursor-pointer rounded-md bg-pitch/20 px-2 py-0.5 text-chip-gw font-extrabold text-pitch hover:bg-pitch/30"
                  >
                    {format(plannerCopy.chips.radarApplyBb, {
                      gw: chipRadar.bestBenchBoostGw.gameweekId,
                    })}
                  </button>
                </div>
              ) : null}

              {chipRadar.bestTripleCaptainGw ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/6 px-2.5 py-1.5">
                  <span>
                    {format(plannerCopy.chips.radarTcBest, {
                      player: chipRadar.bestTripleCaptainGw.player.webName,
                      gw: chipRadar.bestTripleCaptainGw.gameweekId,
                      pts: chipRadar.bestTripleCaptainGw.extraTcGain.toFixed(1),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToGw(chipRadar.bestTripleCaptainGw!.gameweekId);
                      setShowRadar(false);
                    }}
                    className="cursor-pointer rounded-md bg-pitch/20 px-2 py-0.5 text-chip-gw font-extrabold text-pitch hover:bg-pitch/30"
                  >
                    {format(plannerCopy.chips.radarApplyBb, {
                      gw: chipRadar.bestTripleCaptainGw.gameweekId,
                    })}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* 2. Compact 1-Row Tactical Sub-Bar: Formation + Icon Quick Actions + 3 Lenses */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/10 bg-navy-deep px-2 py-1.5 text-white sm:px-3.5">
        <div className="flex items-center gap-1 sm:gap-1.5">
          <span
            dir="ltr"
            className="rounded-lg border border-white/15 bg-navy-light px-1.5 py-0.5 font-heading text-chip-gw font-extrabold text-sky-bright sm:px-2 sm:py-1 sm:text-xs"
          >
            {gwState.formationLabel}
          </span>

          {gwState.isCompleteSquad ? (
            <button
              type="button"
              title={plannerCopy.actions.autoPickXi}
              aria-label={plannerCopy.actions.autoPickXi}
              onClick={() => {
                setSelected(null);
                onAutoPickXi();
              }}
              className="inline-flex size-7 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-pitch/40 bg-pitch/15 text-xs font-extrabold text-pitch transition-colors hover:bg-pitch/25 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:size-8 xl:w-auto xl:px-2.5"
            >
              <Wand2 aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="hidden xl:inline">
                {plannerCopy.actions.autoPickXi}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            title={plannerCopy.chips.radarTrigger}
            aria-label={plannerCopy.chips.radarTrigger}
            aria-expanded={showRadar}
            onClick={() => setShowRadar((prev) => !prev)}
            className={cn(
              "inline-flex size-7 cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:size-8 xl:w-auto xl:px-2.5",
              showRadar
                ? "border-pitch bg-pitch text-navy-deep"
                : "border-white/20 bg-white/8 text-white/90 hover:bg-white/14"
            )}
          >
            <Radar aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="hidden xl:inline">
              {plannerCopy.chips.radarTrigger}
            </span>
          </button>

          {/* Mobile Quick Market & Smart Upgrades Icon Triggers (`< lg`) */}
          <button
            type="button"
            title={plannerCopy.actions.openMarketMobile}
            aria-label={plannerCopy.actions.openMarketMobile}
            onClick={() => {
              setSelected(null);
              onOpenMobileMarket();
            }}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/18 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:size-8 lg:hidden"
          >
            <UserPlus aria-hidden="true" className="size-3.5 text-pitch" />
          </button>

          <button
            type="button"
            title={plannerCopy.actions.smartUpgradesMobile}
            aria-label={plannerCopy.actions.smartUpgradesMobile}
            onClick={() => {
              setSelected(null);
              onOpenSmartUpgrades();
            }}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-sky-bright/35 bg-sky-bright/15 text-sky-bright transition-colors hover:bg-sky-bright/25 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:size-8 lg:hidden"
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
          </button>
        </div>

        <div className="inline-flex shrink-0 rounded-xl border border-white/15 bg-navy p-0.5">
          {(
            [
              { id: "xpts", label: plannerCopy.pitch.lensXpts },
              { id: "next3", label: plannerCopy.pitch.lensNext3 },
              { id: "prices", label: plannerCopy.pitch.lensPrices },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={lens === item.id}
              onClick={() => setLens(item.id)}
              className={cn(
                "cursor-pointer rounded-lg px-1.5 py-1 text-chip-gw font-bold transition-colors sm:px-2.5 sm:text-chip-name",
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

      {/* Optional Active Chip or Flagged Captain Alert Strip */}
      {activeChipBanner || gwState.warnings.flaggedCaptain ? (
        <div className="bg-newsroom-bar flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5 text-xs font-bold text-white sm:px-4">
          {activeChipBanner ? (
            <span className="inline-flex items-center gap-1.5 text-pitch">
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{activeChipBanner}</span>
            </span>
          ) : null}

          {gwState.warnings.flaggedCaptain ? (
            <span className="inline-flex items-center gap-1.5 text-gold">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{plannerCopy.pitch.warnings.flaggedCaptain}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {/* 3. Proportional 3D Stadium Turf + Starting XI + Frosted Bench */}
      <div
        onClick={() => {
          if (selected) setSelected(null);
        }}
        className="bg-pitch-stage relative overflow-hidden pt-2 sm:pt-3"
      >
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
              const rowPlayers = rowsByPosition[posId];
              const emptyCount = emptyStarterSlotsByPos[posId];
              const totalRowItems = rowPlayers.length + emptyCount;
              if (totalRowItems === 0) return null;

              const capMult: 1 | 2 | 3 =
                gwState.activeChip === "3xc" ? 3 : 2;
              const rowHasSelected =
                selected?.zone === "starter" &&
                rowPlayers.some((p) => p.player.id === selected.id);

              return (
                <div
                  key={posId}
                  className={cn(
                    "relative flex w-full items-start justify-center gap-1 px-0.5 sm:gap-2.5 sm:px-2",
                    rowHasSelected ? "z-30" : "z-10"
                  )}
                >
                  {rowPlayers.map((node, colIdx) => {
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
                        haloAlign={resolveHaloAlign(colIdx, totalRowItems)}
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

                  {Array.from({ length: emptyCount }).map((_, idx) => (
                    <EmptyPitchSlotCard
                      key={`empty-${posId}-${idx}`}
                      posId={posId}
                      label={format(plannerCopy.pitch.emptySlotLabel, {
                        pos: positionShortLabel(posId, pitchCopy),
                      })}
                      onClick={() => {
                        setSelected(null);
                        onAddEmptyPosition(posId);
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* Frosted Substitutes Bench (Zero Bottom Action Panel — Direct On-Card Halo Instead) */}
        <div
          className={cn(
            "bg-pitch-bench-tray relative mx-1.5 -mt-5 mb-2 rounded-2xl px-1.5 py-2 text-white sm:mx-5 sm:-mt-6 sm:mb-2.5 sm:px-4 sm:py-2.5",
            selected?.zone === "bench" ? "z-30" : "z-10",
            gwState.activeChip === "bboost" && "planner-bench-boost-tray"
          )}
        >
          <div className="grid grid-cols-4 items-start gap-1 sm:flex sm:justify-center sm:gap-3.5">
            {gwState.bench.map((node, index) => {
              const id = node.player.id;
              const posId = (node.player.position.id as FplPositionId) || 3;
              const slotLabel =
                index === 0
                  ? pitchCopy.benchGk
                  : format(pitchCopy.benchSlotOrdered, {
                      order: index,
                      pos: positionShortLabel(posId, pitchCopy),
                    });

              const legal = isLegalSubTarget(id, "bench");
              const dimmed = Boolean(
                selected &&
                  selected.zone === "starter" &&
                  gwState.isCompleteSquad &&
                  !legal
              );
              const totalBenchCols = gwState.bench.length + emptyBenchSlots.length;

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
                    haloAlign={resolveHaloAlign(index, totalBenchCols)}
                    canMoveBenchStart={index > 1}
                    canMoveBenchEnd={index >= 1 && index < gwState.bench.length - 1}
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
                      const prevBench = gwState.bench[index - 1];
                      if (prevBench) {
                        onReorderBench(id, prevBench.player.id);
                      }
                    }}
                    onMoveBenchEnd={() => {
                      const nextBench = gwState.bench[index + 1];
                      if (nextBench) {
                        onReorderBench(id, nextBench.player.id);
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

            {emptyBenchSlots.map((posId, idx) => (
              <div
                key={`empty-bench-${posId}-${idx}`}
                className="flex min-w-0 flex-col items-center gap-0.5"
              >
                <span className="font-heading text-chip-gw font-extrabold tracking-wide text-white/75 sm:text-xs">
                  {positionShortLabel(posId, pitchCopy)}
                </span>
                <EmptyPitchSlotCard
                  posId={posId}
                  inBench
                  label={format(plannerCopy.pitch.emptySlotLabel, {
                    pos: positionShortLabel(posId, pitchCopy),
                  })}
                  onClick={() => {
                    setSelected(null);
                    onAddEmptyPosition(posId);
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
