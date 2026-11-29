"use client";

import { useId, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Crown,
  Plus,
  Radar,
  ShieldAlert,
  Sparkles,
  Trash2,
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
import { cn } from "@/lib/utils";

export type PlannerPitchLens = "xpts" | "next3" | "prices";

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

function StadiumGoalGraphic() {
  const netPatternId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 38"
      fill="none"
      className="h-8 w-full drop-shadow-sm sm:h-9"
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
          <path d="M 72 0 L 528 0 L 598 240 L 598 466 L 2 466 L 2 240 Z" />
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
        d="M 72 2 L 528 2 L 596 240 L 596 464 L 4 464 L 4 240 Z"
        className="stroke-white/75"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M 168 2 L 142 104 L 458 104 L 432 2"
        className="stroke-white/70"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M 232 2 L 222 44 L 378 44 L 368 2"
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
      <path d="M 72 14 Q 84 14 86 2" className="stroke-white/65" strokeWidth="1.5" />
      <path d="M 528 14 Q 516 14 514 2" className="stroke-white/65" strokeWidth="1.5" />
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
        "bg-doctorfpl-adboard flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 border border-white/35 px-2",
        side === "start" ? "rounded-ss-md" : "rounded-se-md"
      )}
    >
      <DoctorFplLogoMark className="size-4 shrink-0" />
      <span className="truncate font-heading text-xs font-extrabold tracking-tight text-navy sm:text-sm">
        {brand}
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
      onClick={onClick}
      className={cn(
        "planner-empty-slot group flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl px-1.5 py-3 text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
        inBench
          ? "min-h-24 w-full sm:w-[var(--pitch-card-w-sm)]"
          : "min-h-24 min-w-0 flex-1 max-w-[var(--pitch-card-mobile-w)] sm:flex-none sm:max-w-none sm:w-[var(--pitch-card-w-sm)]"
      )}
    >
      <span className="inline-flex size-7 items-center justify-center rounded-full border border-pitch/50 bg-pitch/20 text-pitch transition-transform group-hover:scale-110">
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
  lens,
  isCaptain,
  isViceCaptain,
  captainMultiplier,
  isSelected,
  isReplacingOut,
  isLegalSubTarget,
  isDimmedTarget,
  inBenchGrid = false,
  dictionary,
  onClick,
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
  dictionary: ReturnType<typeof getDictionary>;
  onClick: () => void;
}) {
  const player = node.player;
  const { label: displayName, sizeTier } = formatPitchDisplayName(
    player.webName,
    "en"
  );
  const pitchCopy = dictionary.home.pitch;
  const plannerCopy = dictionary.planner.pitch;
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
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isSelected}
      className={cn(
        "group flex cursor-pointer justify-center rounded-xl transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none motion-reduce:hover:translate-y-0",
        inBenchGrid
          ? "w-full min-w-0 sm:w-auto"
          : "min-w-0 flex-1 max-w-[var(--pitch-card-mobile-w)] sm:flex-none sm:max-w-none"
      )}
    >
      <div
        className={cn(
          "pitch-card-frame relative flex w-full flex-col overflow-hidden rounded-xl transition-all sm:w-[var(--pitch-card-w-sm)]",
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
                  "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full border px-1 font-heading text-chip-gw font-extrabold leading-none shadow-xs",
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
                className="inline-flex size-4.5 items-center justify-center rounded-full border border-white/50 bg-navy font-heading text-chip-gw font-extrabold leading-none text-white shadow-xs"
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

          <div className="flex items-center gap-0.5">
            {node.isFlaggedOut ? (
              <span
                title={pitchCopy.injuredAria}
                className="inline-flex size-4.5 items-center justify-center rounded-xs bg-danger text-white shadow-xs"
              >
                <AlertTriangle aria-hidden="true" className="size-3" />
              </span>
            ) : node.isDoubtful ? (
              <span className="inline-flex size-4.5 items-center justify-center rounded-xs bg-gold text-navy shadow-xs">
                <AlertTriangle aria-hidden="true" className="size-3" />
              </span>
            ) : isLegalSubTarget ? (
              <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy shadow-xs">
                <ArrowUpDown aria-hidden="true" className="size-2.5" />
              </span>
            ) : null}
          </div>
        </div>

        {/* Studio Cutout Portrait + Club Crest */}
        <div className="relative h-[var(--pitch-photo-box-h)] w-full overflow-hidden pt-1 sm:h-[var(--pitch-photo-box-h-lg)]">
          <PlayerImage
            code={player.code}
            alt=""
            size={110}
            className="pitch-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top drop-shadow-md"
          />
          <TeamBadge
            code={player.team.code}
            shortName={player.team.shortName}
            className="absolute bottom-1 end-1 z-10 size-4 rounded-full bg-white/95 p-0.5 shadow-xs"
          />
        </div>

        {/* Nameplate + Selected Data Lens */}
        <div className="relative z-10 w-full border-t border-navy/20">
          <div
            dir="ltr"
            className={cn(
              "whitespace-nowrap px-0.5 py-0.5 text-center font-sans font-extrabold leading-tight",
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
                  "truncate border-t border-slate-200 px-0.5 py-px text-center font-sans text-chip-gw font-extrabold leading-tight tabular-nums",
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
                      className="bg-slate-100 py-1 text-center font-sans text-chip-gw font-bold text-slate-500"
                    >
                      —
                    </span>
                  );
                }
                return (
                  <span
                    key={fx.fixtureId}
                    className={cn(
                      "truncate px-0.5 py-1 text-center font-sans text-chip-gw font-extrabold leading-none",
                      FDR_PILL_CLASSES[fx.difficulty] ?? "bg-fdr-3 text-navy"
                    )}
                  >
                    {fx.opponentShort}
                  </span>
                );
              })}
            </div>
          ) : (
            <>
              <div
                dir="ltr"
                className="whitespace-nowrap border-t border-slate-200 bg-pitch-soft px-0.5 py-px text-center font-sans text-chip-gw font-extrabold leading-tight text-pitch-strong tabular-nums"
              >
                {format(plannerCopy.sellPriceLabel, {
                  sell: (node.sellingPrice / 10).toFixed(1),
                })}
              </div>
              <div
                dir="ltr"
                className="whitespace-nowrap border-t border-white/15 bg-navy px-0.5 py-0.5 text-center font-sans text-chip-gw font-bold leading-tight text-white/90 tabular-nums"
              >
                £{(node.purchasePrice / 10).toFixed(1)} → £
                {(node.nowCost / 10).toFixed(1)}
              </div>
            </>
          )}
        </div>
      </div>
    </button>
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
}) {
  const dictionary = getDictionary(locale);
  const pitchCopy = dictionary.home.pitch;
  const plannerCopy = dictionary.planner;

  const [lens, setLens] = useState<PlannerPitchLens>("xpts");
  const [selected, setSelected] = useState<{
    id: number;
    zone: "starter" | "bench";
  } | null>(null);
  const [ruleAlert, setRuleAlert] = useState<string | null>(null);
  const [showRadar, setShowRadar] = useState(false);

  const selectedNode = useMemo(() => {
    if (!selected) return null;
    const pool = selected.zone === "starter" ? gwState.starters : gwState.bench;
    return pool.find((n) => n.player.id === selected.id) ?? null;
  }, [selected, gwState.starters, gwState.bench]);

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

  // Empty starter slots when building a partial squad from scratch
  const emptyStarterSlotsByPos = useMemo(() => {
    const counts: Record<FplPositionId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    if (gwState.isCompleteSquad) return counts;

    // Default target visual frame 1-4-4-2 (`11` starters) while empty
    const targetVisualRow: Record<FplPositionId, number> = {
      1: 1,
      2: Math.max(FPL_STARTING_BOUNDS[2].min, Math.min(4, rowsByPosition[2].length + gwState.emptySlotsByPos[2])),
      3: Math.max(FPL_STARTING_BOUNDS[3].min, Math.min(4, rowsByPosition[3].length + gwState.emptySlotsByPos[3])),
      4: Math.max(FPL_STARTING_BOUNDS[4].min, Math.min(2, rowsByPosition[4].length + gwState.emptySlotsByPos[4])),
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
    setRuleAlert(null);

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
      setRuleAlert(ruleFeedbackText(check.reason, pitchCopy));
      return;
    }

    const ok = onSwapStarterBench(starterId, benchId);
    if (ok) {
      setSelected(null);
    }
  };

  const selectedBenchIndex = useMemo(() => {
    if (!selected || selected.zone !== "bench") return -1;
    return gwState.bench.findIndex((b) => b.player.id === selected.id);
  }, [selected, gwState.bench]);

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
      {/* 1. Official Half-Season Chips Bar (`GW 1-19` vs `GW 20-38`) */}
      <div className="border-b border-white/10 bg-navy px-3 py-2.5 text-white sm:px-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-white/15 bg-navy-light px-2 py-0.5 font-heading text-xs font-extrabold text-sky-bright">
              {gwState.half === 1
                ? plannerCopy.chips.half1Badge
                : plannerCopy.chips.half2Badge}
            </span>
            {chipRadar.expiringHalf1Chips.length > 0 &&
            gwState.gameweekId <= FPL_HALF_SEASON_SPLIT_GW &&
            chipRadar.gwsLeftInHalf1 <= 7 ? (
              <span className="hidden items-center gap-1 rounded-md border border-gold/35 bg-gold/15 px-2 py-0.5 text-chip-gw font-bold text-gold sm:inline-flex">
                <Sparkles aria-hidden="true" className="size-3 shrink-0" />
                {format(plannerCopy.chips.expiresWarn, {
                  count: chipRadar.gwsLeftInHalf1,
                })}
              </span>
            ) : null}
          </div>

          <button
            type="button"
            aria-expanded={showRadar}
            onClick={() => setShowRadar((prev) => !prev)}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
              showRadar
                ? "border-pitch bg-pitch text-navy-deep"
                : "border-white/20 bg-white/8 text-white/90 hover:bg-white/14"
            )}
          >
            <Radar aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{plannerCopy.chips.radarTrigger}</span>
          </button>
        </div>

        {/* Collapsible Smart Chip Window Radar */}
        {showRadar ? (
          <div className="mb-2.5 rounded-xl border border-pitch/35 bg-navy-deep/90 p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-sans font-extrabold text-pitch">
                {plannerCopy.chips.radarTitle}
              </span>
              <button
                type="button"
                aria-label={dictionary.common.close}
                onClick={() => setShowRadar(false)}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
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

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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
                aria-pressed={isActive}
                onClick={() => {
                  if (info.status === "used_plan" && info.usedInGw) {
                    onJumpToGw(info.usedInGw);
                    return;
                  }
                  onToggleChip(code);
                }}
                className={cn(
                  "planner-chip-tile flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-start focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45",
                  isActive && "planner-chip-active"
                )}
              >
                <Image
                  src={getChipImageSrc(code)}
                  alt=""
                  width={28}
                  height={28}
                  className="size-[var(--planner-chip-img)] shrink-0 rounded-full object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-sans text-xs font-extrabold leading-tight text-white">
                    {label.name}
                  </span>
                  <span
                    className={cn(
                      "block truncate text-chip-gw font-bold leading-tight",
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
      </div>

      {/* 2. Secondary Tactical Bar: Formation + Auto-Pick XI + 3 Card Lenses */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-navy-deep px-3 py-2 text-white sm:px-4">
        <div className="flex items-center gap-2">
          <span
            dir="ltr"
            className="rounded-lg border border-white/15 bg-navy-light px-2.5 py-1 font-heading text-xs font-extrabold text-sky-bright"
          >
            {gwState.formationLabel}
          </span>

          {gwState.isCompleteSquad ? (
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setRuleAlert(null);
                onAutoPickXi();
              }}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-pitch/40 bg-pitch/15 px-2.5 py-1 text-xs font-extrabold text-pitch transition-colors hover:bg-pitch/25 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <Wand2 aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{plannerCopy.actions.autoPickXi}</span>
            </button>
          ) : null}
        </div>

        <div className="inline-flex rounded-xl border border-white/15 bg-navy p-0.5">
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
                "cursor-pointer rounded-lg px-2.5 py-1 text-chip-name font-bold transition-colors",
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

      {/* Optional Active Chip or Pre-Deadline Squad Health Alert Strip */}
      {activeChipBanner ||
      gwState.warnings.flaggedCaptain ||
      gwState.warnings.incompleteSquad ? (
        <div className="bg-newsroom-bar flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5 text-xs font-bold text-white sm:px-4">
          {activeChipBanner ? (
            <span className="inline-flex items-center gap-1.5 text-pitch">
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{activeChipBanner}</span>
            </span>
          ) : null}

          {gwState.warnings.incompleteSquad ? (
            <span className="inline-flex items-center gap-1.5 text-gold">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>
                {format(plannerCopy.pitch.warnings.incompleteSquad, {
                  count: gwState.squad.length,
                })}
              </span>
            </span>
          ) : gwState.warnings.flaggedCaptain ? (
            <span className="inline-flex items-center gap-1.5 text-gold">
              <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{plannerCopy.pitch.warnings.flaggedCaptain}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {/* 3. 3D Perspective Stadium Turf + Starting XI + Frosted Bench */}
      <div className="bg-pitch-stage relative overflow-hidden pt-3">
        <div className="relative z-10 mx-auto flex w-[var(--pitch-top-span)] items-end">
          <LedAdWing brand={pitchCopy.adBannerBrand} side="start" />
          <div className="w-[var(--pitch-goal-w)] shrink-0">
            <StadiumGoalGraphic />
          </div>
          <LedAdWing brand={pitchCopy.adBannerBrand} side="end" />
        </div>

        <div className="relative px-1 pb-11 pt-2 sm:px-3 sm:pb-11 sm:pt-2.5">
          <PerspectivePitchSvg />

          <div className="relative z-10 flex flex-col gap-2.5 sm:gap-3">
            {([1, 2, 3, 4] as const).map((posId) => {
              const rowPlayers = rowsByPosition[posId];
              const emptyCount = emptyStarterSlotsByPos[posId];
              if (rowPlayers.length === 0 && emptyCount === 0) return null;

              const capMult: 1 | 2 | 3 =
                gwState.activeChip === "3xc" ? 3 : 2;

              return (
                <div
                  key={posId}
                  className="flex w-full items-start justify-center gap-1.5 px-0.5 sm:gap-2.5 sm:px-2"
                >
                  {rowPlayers.map((node) => {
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
                        dictionary={dictionary}
                        onClick={() => handleCardClick(node, "starter")}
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

        {/* Contextual Selected Player Action Strip + Frosted Substitutes Bench */}
        <div
          className={cn(
            "bg-pitch-bench-tray relative z-10 mx-1.5 -mt-6 mb-2.5 rounded-2xl px-1.5 py-2.5 text-white sm:mx-5 sm:px-4",
            gwState.activeChip === "bboost" && "planner-bench-boost-tray"
          )}
        >
          {ruleAlert || selectedNode ? (
            <div className="mb-2.5 rounded-xl border border-white/15 bg-navy-deep/85 px-2.5 py-2">
              {ruleAlert ? (
                <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-gold">
                  <ShieldAlert
                    aria-hidden="true"
                    className="size-4 shrink-0 text-danger"
                  />
                  <span>{ruleAlert}</span>
                </div>
              ) : selectedNode ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TeamBadge
                      code={selectedNode.player.team.code}
                      shortName={selectedNode.player.team.shortName}
                      className="size-4 shrink-0"
                    />
                    <span dir="ltr" className="font-sans text-xs font-extrabold text-white">
                      {selectedNode.player.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="rounded-md bg-white/10 px-1.5 py-0.5 text-chip-gw font-bold text-pitch tabular-nums"
                    >
                      {format(plannerCopy.hud.bankValue, {
                        value: (selectedNode.sellingPrice / 10).toFixed(1),
                      })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onStartReplacePlayer(selectedNode.player.id);
                        setSelected(null);
                      }}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 py-1 text-xs font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
                    >
                      <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                      <span>{plannerCopy.pitch.playerActions.replace}</span>
                    </button>

                    {selected?.zone === "starter" &&
                    selectedNode.player.id !== gwState.captainId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onMakeCaptain(selectedNode.player.id);
                          setSelected(null);
                        }}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-gold px-2.5 py-1 text-xs font-extrabold text-navy transition-colors hover:bg-gold/90"
                      >
                        <Crown aria-hidden="true" className="size-3.5" />
                        <span>
                          {plannerCopy.pitch.playerActions.makeCaptain}
                        </span>
                      </button>
                    ) : null}

                    {selected?.zone === "starter" &&
                    selectedNode.player.id !== gwState.viceCaptainId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onMakeViceCaptain(selectedNode.player.id);
                          setSelected(null);
                        }}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-white/25 bg-white px-2.5 py-1 text-xs font-extrabold text-navy hover:bg-slate-100"
                      >
                        <span>{plannerCopy.pitch.playerActions.makeVice}</span>
                      </button>
                    ) : null}

                    {selected?.zone === "bench" && selectedBenchIndex > 1 ? (
                      <button
                        type="button"
                        aria-label={
                          plannerCopy.pitch.playerActions.moveBenchStart
                        }
                        title={plannerCopy.pitch.playerActions.moveBenchStart}
                        onClick={() => {
                          const prevBench =
                            gwState.bench[selectedBenchIndex - 1];
                          if (prevBench) {
                            onReorderBench(
                              selectedNode.player.id,
                              prevBench.player.id
                            );
                          }
                        }}
                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20"
                      >
                        <ChevronLeft
                          aria-hidden="true"
                          className="size-4 rtl:rotate-180"
                        />
                      </button>
                    ) : null}

                    {selected?.zone === "bench" &&
                    selectedBenchIndex >= 1 &&
                    selectedBenchIndex < gwState.bench.length - 1 ? (
                      <button
                        type="button"
                        aria-label={
                          plannerCopy.pitch.playerActions.moveBenchEnd
                        }
                        title={plannerCopy.pitch.playerActions.moveBenchEnd}
                        onClick={() => {
                          const nextBench =
                            gwState.bench[selectedBenchIndex + 1];
                          if (nextBench) {
                            onReorderBench(
                              selectedNode.player.id,
                              nextBench.player.id
                            );
                          }
                        }}
                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20"
                      >
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 rtl:rotate-180"
                        />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => {
                        onOpenPlayerDossier(selectedNode.player.id);
                      }}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/20"
                    >
                      <BarChart3 aria-hidden="true" className="size-3.5" />
                      <span>{plannerCopy.pitch.playerActions.dossier}</span>
                    </button>

                    <button
                      type="button"
                      aria-label={plannerCopy.pitch.playerActions.removeEmpty}
                      title={plannerCopy.pitch.playerActions.removeEmpty}
                      onClick={() => {
                        onRemovePlayerToEmpty(selectedNode.player.id);
                        setSelected(null);
                      }}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-danger/40 bg-danger/15 text-white hover:bg-danger hover:text-white"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </button>

                    <button
                      type="button"
                      aria-label={dictionary.common.close}
                      onClick={() => {
                        setSelected(null);
                        setRuleAlert(null);
                      }}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-navy/70 text-white/85 hover:bg-navy"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-4 items-start gap-1.5 sm:flex sm:justify-center sm:gap-3.5">
            {gwState.bench.map((node, index) => {
              const posId = (node.player.position.id as FplPositionId) || 3;
              const slotLabel =
                index === 0
                  ? pitchCopy.benchGk
                  : format(pitchCopy.benchSlotOrdered, {
                      order: index,
                      pos: positionShortLabel(posId, pitchCopy),
                    });

              const legal = isLegalSubTarget(node.player.id, "bench");
              const dimmed = Boolean(
                selected &&
                  selected.zone === "starter" &&
                  gwState.isCompleteSquad &&
                  !legal
              );

              return (
                <div
                  key={node.player.id}
                  className="flex min-w-0 flex-col items-center gap-1"
                >
                  <span className="font-heading text-xs font-extrabold tracking-wide text-white/90">
                    {slotLabel}
                  </span>
                  <PlannerPlayerCard
                    node={node}
                    lens={lens}
                    isCaptain={gwState.captainId === node.player.id}
                    isViceCaptain={gwState.viceCaptainId === node.player.id}
                    captainMultiplier={1}
                    isSelected={
                      selected?.zone === "bench" &&
                      selected.id === node.player.id
                    }
                    isReplacingOut={replacingPlayerId === node.player.id}
                    isLegalSubTarget={legal}
                    isDimmedTarget={dimmed}
                    inBenchGrid
                    dictionary={dictionary}
                    onClick={() => handleCardClick(node, "bench")}
                  />
                </div>
              );
            })}

            {emptyBenchSlots.map((posId, idx) => (
              <div
                key={`empty-bench-${posId}-${idx}`}
                className="flex min-w-0 flex-col items-center gap-1"
              >
                <span className="font-heading text-xs font-extrabold tracking-wide text-white/75">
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
