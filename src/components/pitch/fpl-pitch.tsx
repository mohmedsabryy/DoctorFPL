"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Crown,
  Newspaper,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  applySubstitution,
  calculateTeamGwPoints,
  checkSubstitution,
  findAutoSubReplacement,
  getFormationLabel,
  swapCaptaincy,
  swapViceCaptaincy,
  type FplPositionId,
  type SubstitutionBlockReason,
} from "@/lib/fpl-rules";
import {
  formatPitchDisplayName,
  type PitchSquadPlayer,
  type PitchSquadState,
} from "@/lib/pitch-squad";
import { cn } from "@/lib/utils";

type PitchViewMode = "points" | "fixtures";
type DemoScenario = 0 | 1 | 2;
type SubPhase = "pre" | "post";

const FDR_BAR_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

function ruleFeedbackText(
  reason: SubstitutionBlockReason,
  copy: ReturnType<typeof getDictionary>["home"]["pitch"]
): string | null {
  switch (reason) {
    case "gk_only":
      return copy.ruleGkOnly;
    case "min_def":
      return copy.ruleMinDef;
    case "max_def":
      return copy.ruleMaxDef;
    case "min_mid":
      return copy.ruleMinMid;
    case "max_mid":
      return copy.ruleMaxMid;
    case "min_fwd":
      return copy.ruleMinFwd;
    case "max_fwd":
      return copy.ruleMaxFwd;
    default:
      return null;
  }
}

function positionShortLabel(
  posId: FplPositionId,
  copy: ReturnType<typeof getDictionary>["home"]["pitch"]
): string {
  switch (posId) {
    case 1:
      return copy.posGkp;
    case 2:
      return copy.posDef;
    case 3:
      return copy.posMid;
    case 4:
      return copy.posFwd;
  }
}

function localizedPlayerName(player: PitchSquadPlayer, locale: Locale): string {
  return locale === "ar" ? (player.webNameAr ?? player.webName) : player.webName;
}

function localizedTeamShort(player: PitchSquadPlayer, locale: Locale): string {
  return locale === "ar"
    ? (player.teamShortAr ?? player.teamShort)
    : player.teamShort;
}

/** Crisp Goal Frame & Honeycomb Net anchored along the center of the top goal-line. */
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
      {/* Back net box */}
      <polygon
        points="14,5 106,5 116,36 4,36"
        className="fill-navy-deep/80"
      />
      <polygon points="14,5 106,5 116,36 4,36" fill={`url(#${netPatternId})`} />
      {/* Goal frame posts & crossbar */}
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

/**
 * True 3D Perspective Trapezoid Stadium Pitch SVG.
 * Top goal-line spans x = 72..528 (76% width centered), matching `--pitch-top-span`,
 * and flares smoothly to full width by the DEF/MID rows for generous mobile card room.
 */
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

      {/* Mowed grass turf clipped inside the 3D trapezoid */}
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

      {/* Perspective crisp white pitch markings */}
      <path
        d="M 72 2 L 528 2 L 596 240 L 596 464 L 4 464 L 4 240 Z"
        className="stroke-white/75"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Top 18-yard penalty trapezoid */}
      <path
        d="M 168 2 L 142 104 L 458 104 L 432 2"
        className="stroke-white/70"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Top 6-yard goal box */}
      <path
        d="M 232 2 L 222 44 L 378 44 L 368 2"
        className="stroke-white/65"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Penalty spot & foreshortened D-arc */}
      <circle cx="300" cy="72" r="2.6" className="fill-white/80" />
      <path
        d="M 244 104 Q 300 138 356 104"
        className="stroke-white/70"
        strokeWidth="1.75"
      />
      {/* Corner arcs */}
      <path d="M 72 14 Q 84 14 86 2" className="stroke-white/65" strokeWidth="1.5" />
      <path d="M 528 14 Q 516 14 514 2" className="stroke-white/65" strokeWidth="1.5" />
      {/* Wide halfway line & perspective center oval */}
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

function PitchPlayerCard({
  player,
  locale,
  viewMode,
  isCaptain,
  isViceCaptain,
  isDoubled,
  isSelected,
  isLegalTarget,
  isDimmedTarget,
  spotlightKind,
  animState,
  variant,
  inBenchGrid = false,
  copy,
  homeBadge,
  awayBadge,
  onClick,
}: {
  player: PitchSquadPlayer;
  locale: Locale;
  viewMode: PitchViewMode;
  isCaptain: boolean;
  isViceCaptain: boolean;
  isDoubled: boolean;
  isSelected: boolean;
  isLegalTarget: boolean;
  isDimmedTarget: boolean;
  spotlightKind: "captain" | "differential" | null;
  animState: "in" | "out" | null;
  variant: "full" | "auth";
  inBenchGrid?: boolean;
  copy: ReturnType<typeof getDictionary>["home"]["pitch"];
  homeBadge: string;
  awayBadge: string;
  onClick: () => void;
}) {
  const rawName = localizedPlayerName(player, locale);
  const { label: displayName, sizeTier } = formatPitchDisplayName(
    rawName,
    locale
  );
  const teamShort = localizedTeamShort(player, locale);

  const effectivePoints = player.isFlaggedOut
    ? 0
    : isDoubled
      ? player.gwPoints * 2
      : player.gwPoints;

  const fdrClass =
    FDR_BAR_CLASSES[player.nextDifficulty] ?? "bg-fdr-3 text-navy";

  const statPillClass =
    viewMode === "fixtures"
      ? fdrClass
      : player.isFlaggedOut
        ? "bg-danger/90 text-white"
        : effectivePoints >= 10
          ? "bg-pitch text-navy"
          : "bg-slate-100 text-navy";

  const pointsTemplate =
    locale === "ar"
      ? effectivePoints === 0 ||
        (effectivePoints >= 3 && effectivePoints <= 10)
        ? copy.pointsUnit
        : copy.pointsUnitSingle
      : effectivePoints === 1
        ? copy.pointsUnitSingle
        : copy.pointsUnit;

  const statText =
    viewMode === "fixtures"
      ? `${player.nextOpponentShort} (${player.nextIsHome ? homeBadge : awayBadge})`
      : player.isFlaggedOut
        ? copy.injuredTag
        : format(pointsTemplate, { pts: effectivePoints });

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
          "pitch-card-frame relative flex w-full flex-col overflow-hidden rounded-xl transition-all",
          variant === "auth"
            ? "sm:w-[var(--pitch-auth-card-w)]"
            : "sm:w-[var(--pitch-card-w-sm)]",
          isSelected && "-translate-y-0.5 shadow-lg ring-2 ring-gold",
          isLegalTarget && "shadow-md ring-2 ring-pitch",
          isDimmedTarget && "opacity-45",
          spotlightKind === "captain" && "shadow-md ring-2 ring-gold",
          spotlightKind === "differential" &&
            "animate-spotlight-ring shadow-md ring-2 ring-pitch",
          animState === "in" && "animate-pitch-sub-in ring-2 ring-pitch",
          animState === "out" && "animate-pitch-sub-out ring-2 ring-danger"
        )}
      >
        {/* Top-corner Armband / Status Badges */}
        <div className="pointer-events-none absolute inset-x-1 top-1 z-20 flex items-start justify-between">
          <div className="flex flex-col items-start gap-0.5">
            {isCaptain ? (
              <span
                title={copy.captainAria}
                className="inline-flex size-4.5 items-center justify-center rounded-full border border-gold bg-navy font-heading text-xs font-extrabold leading-none text-gold shadow-xs"
              >
                {copy.captainShort}
              </span>
            ) : isViceCaptain ? (
              <span
                title={copy.viceAria}
                className="inline-flex size-4.5 items-center justify-center rounded-full border border-white/50 bg-navy font-heading text-xs font-extrabold leading-none text-white shadow-xs"
              >
                {copy.viceShort}
              </span>
            ) : spotlightKind ? (
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-navy/85 text-pitch shadow-xs">
                <Star aria-hidden="true" className="size-2.5 fill-current" />
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-0.5">
            {animState === "in" ? (
              <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy shadow-xs">
                <ArrowUp aria-hidden="true" className="size-3 stroke-[2.75]" />
              </span>
            ) : animState === "out" ? (
              <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-danger text-white shadow-xs">
                <ArrowDown aria-hidden="true" className="size-3 stroke-[2.75]" />
              </span>
            ) : player.isFlaggedOut ? (
              <span
                title={copy.injuredAria}
                className="inline-flex size-4.5 items-center justify-center rounded-sm bg-danger text-white shadow-xs"
              >
                <AlertTriangle aria-hidden="true" className="size-3" />
              </span>
            ) : isLegalTarget ? (
              <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-gold text-navy shadow-xs">
                <ArrowUpDown aria-hidden="true" className="size-2.5" />
              </span>
            ) : null}
          </div>
        </div>

        {/* Zoomed High-Res Portrait Viewport clipped neatly above Nameplate */}
        <div
          className={cn(
            "relative w-full overflow-hidden pt-1",
            variant === "full"
              ? "h-[var(--pitch-photo-box-h)] sm:h-[var(--pitch-photo-box-h-lg)]"
              : "h-[var(--pitch-photo-box-h)]"
          )}
        >
          <PlayerImage
            code={player.code}
            alt=""
            size={110}
            className="pitch-portrait-zoom h-full w-full max-w-none bg-transparent object-contain object-top drop-shadow-md"
          />
          <TeamBadge
            code={player.teamCode}
            shortName={teamShort}
            className="absolute bottom-1 end-1 z-10 size-4 rounded-full bg-white/95 p-0.5 shadow-xs"
          />
        </div>

        {/* Flush Edge-to-Edge 2-Tier Nameplate */}
        <div className="relative z-10 w-full border-t border-navy/20">
          <div
            dir="auto"
            className={cn(
              "whitespace-nowrap px-0.5 py-0.5 text-center font-extrabold leading-tight",
              nameTextClass,
              player.isFlaggedOut
                ? "bg-danger text-white"
                : "bg-white text-navy"
            )}
          >
            {displayName}
          </div>
          <div
            dir={viewMode === "fixtures" ? "ltr" : "auto"}
            className={cn(
              "whitespace-nowrap border-t border-slate-200 px-0.5 py-0.5 text-center font-sans text-[length:var(--text-pitch-stat)] font-bold leading-tight tabular-nums",
              statPillClass
            )}
          >
            {statText}
          </div>
        </div>
      </div>
    </button>
  );
}

/**
 * 3D Perspective DoctorFPL Interactive Pitch Component.
 *
 * - Perspective trapezoid turf with goal-line DoctorFPL LED boards & honeycomb goal net
 * - Framed player cards with zoomed-in `110x140` studio cutouts & smart full names
 * - Strictly enforces all 8 legal FPL formations + 3 live editorial newsroom scenarios
 */
export function FplPitch({
  locale,
  squad,
  variant = "full",
  className,
}: {
  locale: Locale;
  squad: PitchSquadState;
  variant?: "full" | "auth";
  className?: string;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.home.pitch;
  const homeBadge = dictionary.players.fixtures.homeBadge;
  const awayBadge = dictionary.players.fixtures.awayBadge;

  const [starters, setStarters] = useState<PitchSquadPlayer[]>(squad.starters);
  const [bench, setBench] = useState<PitchSquadPlayer[]>(squad.bench);
  const [captainId, setCaptainId] = useState<number>(squad.captainId);
  const [viceCaptainId, setViceCaptainId] = useState<number>(squad.viceCaptainId);

  const [viewMode, setViewMode] = useState<PitchViewMode>("points");
  const [autoPlay, setAutoPlay] = useState<boolean>(true);
  const [scenario, setScenario] = useState<DemoScenario>(0);
  const [subPhase, setSubPhase] = useState<SubPhase>("pre");
  const [animInId, setAnimInId] = useState<number | null>(null);
  const [animOutId, setAnimOutId] = useState<number | null>(null);
  const [spotlightId, setSpotlightId] = useState<number | null>(null);

  const [selected, setSelected] = useState<{
    id: number;
    zone: "starter" | "bench";
  } | null>(null);
  const [ruleAlert, setRuleAlert] = useState<string | null>(null);

  const applyScenarioState = useCallback(
    (targetScenario: DemoScenario, phase: SubPhase) => {
      setScenario(targetScenario);
      setSubPhase(phase);
      setAnimInId(null);
      setAnimOutId(null);
      setSpotlightId(null);

      if (targetScenario === 0) {
        setViewMode("points");
        setCaptainId(squad.captainId);
        setViceCaptainId(squad.viceCaptainId);

        if (phase === "pre") {
          setStarters(squad.starters);
          setBench(squad.bench);
          return;
        }

        const replacement = findAutoSubReplacement(
          squad.starters,
          squad.bench,
          squad.demoOutId
        );
        if (replacement) {
          const applied = applySubstitution(
            squad.starters,
            squad.bench,
            squad.demoOutId,
            replacement.id
          );
          if (applied) {
            setStarters(applied.starters);
            setBench(applied.bench);
            setAnimInId(replacement.id);
            setAnimOutId(squad.demoOutId);
            return;
          }
        }
        setStarters(squad.starters);
        setBench(squad.bench);
        return;
      }

      const replacement = findAutoSubReplacement(
        squad.starters,
        squad.bench,
        squad.demoOutId
      );
      const healthy = replacement
        ? (applySubstitution(
            squad.starters,
            squad.bench,
            squad.demoOutId,
            replacement.id
          ) ?? { starters: squad.starters, bench: squad.bench })
        : { starters: squad.starters, bench: squad.bench };

      setStarters(healthy.starters);
      setBench(healthy.bench);

      if (targetScenario === 1) {
        setViewMode("points");
        const swapped = swapCaptaincy(
          healthy.starters,
          squad.captainId,
          squad.viceCaptainId,
          squad.captainPickId
        );
        setCaptainId(swapped.captainId);
        setViceCaptainId(swapped.viceCaptainId);
        setSpotlightId(swapped.captainId);
        return;
      }

      setViewMode("fixtures");
      setCaptainId(squad.captainId);
      setViceCaptainId(squad.viceCaptainId);
      setSpotlightId(squad.differentialPickId);
    },
    [squad]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAutoPlay(false);
      applyScenarioState(0, "post");
    }
  }, [applyScenarioState]);

  useEffect(() => {
    if (!autoPlay) return;

    let stepTimer: number | undefined;
    let currentIndex = 0;

    const triggerScenario = (idx: DemoScenario) => {
      if (stepTimer) window.clearTimeout(stepTimer);
      if (idx === 0) {
        applyScenarioState(0, "pre");
        stepTimer = window.setTimeout(() => {
          applyScenarioState(0, "post");
        }, 1800);
      } else {
        applyScenarioState(idx, "post");
      }
    };

    triggerScenario(0);
    const cycleTimer = window.setInterval(() => {
      currentIndex = (currentIndex + 1) % 3;
      triggerScenario(currentIndex as DemoScenario);
    }, 5200);

    return () => {
      if (stepTimer) window.clearTimeout(stepTimer);
      window.clearInterval(cycleTimer);
    };
  }, [autoPlay, applyScenarioState]);

  const { total: totalGwPoints, activeDoubledId } = useMemo(
    () => calculateTeamGwPoints(starters, captainId, viceCaptainId),
    [starters, captainId, viceCaptainId]
  );

  const formationLabel = useMemo(() => getFormationLabel(starters), [starters]);

  const rowsByPosition = useMemo(() => {
    const groups: Record<FplPositionId, PitchSquadPlayer[]> = {
      1: [],
      2: [],
      3: [],
      4: [],
    };
    for (const player of starters) {
      groups[player.positionId].push(player);
    }
    return groups;
  }, [starters]);

  const allSquadPlayers = useMemo(
    () => [...squad.starters, ...squad.bench],
    [squad]
  );

  const newsContent = useMemo(() => {
    const outPlayer =
      allSquadPlayers.find((p) => p.id === squad.demoOutId) ?? squad.starters[0]!;
    const inPlayer =
      allSquadPlayers.find((p) => p.id === squad.demoInId) ?? squad.bench[1]!;
    const capPlayer =
      allSquadPlayers.find((p) => p.id === squad.captainPickId) ??
      squad.starters[4]!;
    const diffPlayer =
      allSquadPlayers.find((p) => p.id === squad.differentialPickId) ??
      squad.starters[3]!;

    if (scenario === 0) {
      return {
        tag: copy.newsTag1,
        body: format(copy.newsBody1, {
          out: localizedPlayerName(outPlayer, locale),
          team: localizedTeamShort(outPlayer, locale),
          in: localizedPlayerName(inPlayer, locale),
        }),
      };
    }

    if (scenario === 1) {
      const opp =
        locale === "ar"
          ? capPlayer.nextOpponentShortAr
          : capPlayer.nextOpponentShort;
      return {
        tag: copy.newsTag2,
        body: format(copy.newsBody2, {
          player: localizedPlayerName(capPlayer, locale),
          team: localizedTeamShort(capPlayer, locale),
          form: capPlayer.form.toFixed(1),
          opp,
        }),
      };
    }

    return {
      tag: copy.newsTag3,
      body: format(copy.newsBody3, {
        player: localizedPlayerName(diffPlayer, locale),
        team: localizedTeamShort(diffPlayer, locale),
        own: diffPlayer.selectedByPercent.toFixed(1),
        form: diffPlayer.form.toFixed(1),
      }),
    };
  }, [allSquadPlayers, squad, scenario, copy, locale]);

  const selectedPlayer = useMemo(() => {
    if (!selected) return null;
    return (
      (selected.zone === "starter" ? starters : bench).find(
        (p) => p.id === selected.id
      ) ?? null
    );
  }, [selected, starters, bench]);

  const handleScenarioPick = (idx: DemoScenario) => {
    setAutoPlay(false);
    setSelected(null);
    setRuleAlert(null);
    applyScenarioState(idx, "post");
  };

  const handleCardClick = (player: PitchSquadPlayer, zone: "starter" | "bench") => {
    setAutoPlay(false);
    setSpotlightId(null);
    setRuleAlert(null);

    if (!selected) {
      setSelected({ id: player.id, zone });
      return;
    }

    if (selected.id === player.id && selected.zone === zone) {
      setSelected(null);
      return;
    }

    if (selected.zone === zone) {
      setSelected({ id: player.id, zone });
      return;
    }

    const starterId = selected.zone === "starter" ? selected.id : player.id;
    const benchId = selected.zone === "bench" ? selected.id : player.id;

    const check = checkSubstitution(starters, bench, starterId, benchId);
    if (!check.allowed) {
      setRuleAlert(ruleFeedbackText(check.reason, copy));
      return;
    }

    const applied = applySubstitution(starters, bench, starterId, benchId);
    if (applied) {
      if (starterId === captainId) {
        setCaptainId(benchId);
      } else if (starterId === viceCaptainId) {
        setViceCaptainId(benchId);
      }

      setStarters(applied.starters);
      setBench(applied.bench);
      setAnimInId(benchId);
      setAnimOutId(starterId);
      setSelected(null);
    }
  };

  const handleMakeCaptain = () => {
    if (!selectedPlayer || selected?.zone !== "starter") return;
    setAutoPlay(false);
    setSpotlightId(null);
    setRuleAlert(null);
    const updated = swapCaptaincy(
      starters,
      captainId,
      viceCaptainId,
      selectedPlayer.id
    );
    setCaptainId(updated.captainId);
    setViceCaptainId(updated.viceCaptainId);
    setSelected(null);
  };

  const handleMakeViceCaptain = () => {
    if (!selectedPlayer || selected?.zone !== "starter") return;
    setAutoPlay(false);
    setSpotlightId(null);
    setRuleAlert(null);
    const updated = swapViceCaptaincy(
      starters,
      captainId,
      viceCaptainId,
      selectedPlayer.id
    );
    setCaptainId(updated.captainId);
    setViceCaptainId(updated.viceCaptainId);
    setSelected(null);
  };

  const handleReplay = () => {
    setSelected(null);
    setRuleAlert(null);
    setAutoPlay(true);
  };

  const isTargetLegal = (
    candidate: PitchSquadPlayer,
    candidateZone: "starter" | "bench"
  ): boolean => {
    if (!selected || selected.zone === candidateZone) return false;
    const starterId =
      selected.zone === "starter" ? selected.id : candidate.id;
    const benchId =
      selected.zone === "bench" ? selected.id : candidate.id;
    return checkSubstitution(starters, bench, starterId, benchId).allowed;
  };

  const positionRows: FplPositionId[] = [1, 2, 3, 4];

  const scenarioPills: Array<{ id: DemoScenario; label: string }> = [
    { id: 0, label: copy.newsPill1 },
    { id: 1, label: copy.newsPill2 },
    { id: 2, label: copy.newsPill3 },
  ];

  const demoSubPlayer =
    allSquadPlayers.find((p) => p.id === squad.demoInId) ?? squad.bench[1];

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-white/15 bg-navy-deep shadow-2xl",
        className
      )}
    >
      {/* 1. Top Broadcast Score & Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-navy px-3 py-2 text-white sm:px-4">
        <div className="flex items-center gap-2">
          <div
            key={totalGwPoints}
            className="animate-score-pop inline-flex items-center gap-2 rounded-xl border border-pitch/40 bg-pitch/15 px-3 py-1"
          >
            <span className="text-xs font-bold text-white/85">
              {copy.gwPointsLabel}
            </span>
            <span
              dir="ltr"
              className="font-heading text-xl font-extrabold tabular-nums text-pitch"
            >
              {totalGwPoints}
            </span>
          </div>

          <span
            dir="ltr"
            className="rounded-lg border border-white/15 bg-navy-light px-2.5 py-1 font-heading text-xs font-extrabold tracking-wide text-sky-bright"
          >
            {formationLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {autoPlay && scenario === 0 ? (
            <span
              className={cn(
                "hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold sm:inline-flex",
                subPhase === "post"
                  ? "bg-pitch/20 text-pitch"
                  : "bg-danger/20 text-gold"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  subPhase === "post" ? "bg-pitch" : "bg-gold"
                )}
              />
              {subPhase === "post"
                ? format(copy.autoSubDone, {
                    gain: demoSubPlayer?.gwPoints ?? 10,
                  })
                : copy.autoSubAlert}
            </span>
          ) : !autoPlay ? (
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-navy-light/70 px-2.5 py-1 text-xs font-semibold text-white/85 transition-colors hover:bg-navy-light hover:text-white focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <RotateCcw aria-hidden="true" className="size-3.5 text-pitch" />
              {copy.replayDemo}
            </button>
          ) : null}

          <div className="inline-flex rounded-xl border border-white/15 bg-navy-deep p-0.5">
            <button
              type="button"
              onClick={() => {
                setAutoPlay(false);
                setViewMode("points");
              }}
              aria-pressed={viewMode === "points"}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-colors",
                viewMode === "points"
                  ? "bg-pitch text-navy"
                  : "text-white/75 hover:text-white"
              )}
            >
              {copy.viewPoints}
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoPlay(false);
                setViewMode("fixtures");
              }}
              aria-pressed={viewMode === "fixtures"}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition-colors",
                viewMode === "fixtures"
                  ? "bg-pitch text-navy"
                  : "text-white/75 hover:text-white"
              )}
            >
              {copy.viewFixtures}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Live Editorial Newsroom Ticker Bar */}
      <div className="bg-newsroom-bar flex items-start gap-2 border-b border-white/10 px-3 py-2 text-white sm:items-center sm:gap-2.5 sm:px-4">
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-pitch/35 bg-pitch/15 px-2 py-0.5 font-heading text-xs font-extrabold tracking-wide text-pitch">
          <Newspaper aria-hidden="true" className="size-3" />
          {newsContent.tag}
        </span>
        <p className="min-w-0 line-clamp-2 text-xs leading-snug font-semibold text-white/95 sm:line-clamp-none sm:truncate sm:text-sm">
          {newsContent.body}
        </p>
      </div>

      {/* 3. 3D Perspective Stadium Stage: Goal-Line Ad Board + Angled Trapezoid Turf + Frosted Bench */}
      <div className="bg-pitch-stage relative overflow-hidden pt-3">
        {/* Top Goal-Line Ad Board (76% centered -> exact match to SVG trapezoid top edge x=72..528) */}
        <div className="relative z-10 mx-auto flex w-[var(--pitch-top-span)] items-end">
          <LedAdWing brand={copy.adBannerBrand} side="start" />
          <div className="w-[var(--pitch-goal-w)] shrink-0">
            <StadiumGoalGraphic />
          </div>
          <LedAdWing brand={copy.adBannerBrand} side="end" />
        </div>

        {/* Perspective Trapezoid Turf + Starting XI Formation Rows */}
        <div className="relative px-1 pb-11 pt-2 sm:px-3 sm:pb-11 sm:pt-2.5">
          <PerspectivePitchSvg />

          <div className="relative z-10 flex flex-col gap-2.5 sm:gap-3">
            {positionRows.map((posId) => {
              const rowPlayers = rowsByPosition[posId];
              if (rowPlayers.length === 0) return null;

              return (
                <div
                  key={posId}
                  className="flex w-full items-start justify-center gap-1.5 px-0.5 sm:gap-2.5 sm:px-2"
                >
                  {rowPlayers.map((player) => {
                    const legal = isTargetLegal(player, "starter");
                    const dimmed = Boolean(
                      selected && selected.zone === "bench" && !legal
                    );
                    const animState =
                      animInId === player.id
                        ? "in"
                        : animOutId === player.id
                          ? "out"
                          : null;
                    const spotlightKind =
                      spotlightId === player.id
                        ? scenario === 1
                          ? "captain"
                          : scenario === 2
                            ? "differential"
                            : null
                        : null;

                    return (
                      <PitchPlayerCard
                        key={player.id}
                        player={player}
                        locale={locale}
                        viewMode={viewMode}
                        isCaptain={player.id === captainId}
                        isViceCaptain={player.id === viceCaptainId}
                        isDoubled={player.id === activeDoubledId}
                        isSelected={
                          selected?.zone === "starter" &&
                          selected.id === player.id
                        }
                        isLegalTarget={legal}
                        isDimmedTarget={dimmed}
                        spotlightKind={spotlightKind}
                        animState={animState}
                        variant={variant}
                        copy={copy}
                        homeBadge={homeBadge}
                        awayBadge={awayBadge}
                        onClick={() => handleCardClick(player, "starter")}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Frosted Substitutes Bench Tray overlapping lower turf & stadium apron */}
        <div className="bg-pitch-bench-tray relative z-10 mx-1.5 -mt-6 mb-2.5 rounded-2xl px-1.5 py-2.5 text-white sm:mx-6 sm:px-4">
          {ruleAlert || selectedPlayer ? (
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
              {ruleAlert ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-danger/25 px-2.5 py-0.5 text-xs font-bold text-gold">
                  <ShieldAlert
                    aria-hidden="true"
                    className="size-3.5 text-danger"
                  />
                  {ruleAlert}
                </span>
              ) : selectedPlayer ? (
                <>
                  <span className="text-xs font-semibold text-white">
                    {format(copy.selectedPrompt, {
                      name: localizedPlayerName(selectedPlayer, locale),
                    })}
                  </span>
                  {selected?.zone === "starter" &&
                  selectedPlayer.id !== captainId ? (
                    <button
                      type="button"
                      onClick={handleMakeCaptain}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-gold px-2.5 py-1 text-xs font-extrabold text-navy transition-colors hover:bg-gold/90"
                    >
                      <Crown aria-hidden="true" className="size-3" />
                      {copy.makeCaptain}
                    </button>
                  ) : null}
                  {selected?.zone === "starter" &&
                  selectedPlayer.id !== viceCaptainId ? (
                    <button
                      type="button"
                      onClick={handleMakeViceCaptain}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/30 bg-white px-2.5 py-1 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
                    >
                      {copy.makeViceCaptain}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(null);
                      setRuleAlert(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/25 bg-navy/60 px-2.5 py-1 text-xs font-semibold text-white/90 hover:bg-navy"
                  >
                    <X aria-hidden="true" className="size-3" />
                    {copy.cancelSelect}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-4 items-start gap-1.5 sm:flex sm:justify-center sm:gap-3.5">
            {bench.map((player, index) => {
              const slotLabel =
                index === 0
                  ? copy.benchGk
                  : format(copy.benchSlotOrdered, {
                      order: index,
                      pos: positionShortLabel(player.positionId, copy),
                    });

              const legal = isTargetLegal(player, "bench");
              const dimmed = Boolean(
                selected && selected.zone === "starter" && !legal
              );
              const animState =
                animInId === player.id
                  ? "in"
                  : animOutId === player.id
                    ? "out"
                    : null;

              return (
                <div
                  key={player.id}
                  className="flex min-w-0 flex-col items-center gap-1"
                >
                  <span className="font-heading text-xs font-extrabold tracking-wide text-white/90">
                    {slotLabel}
                  </span>
                  <PitchPlayerCard
                    player={player}
                    locale={locale}
                    viewMode={viewMode}
                    isCaptain={player.id === captainId}
                    isViceCaptain={player.id === viceCaptainId}
                    isDoubled={false}
                    isSelected={
                      selected?.zone === "bench" && selected.id === player.id
                    }
                    isLegalTarget={legal}
                    isDimmedTarget={dimmed}
                    spotlightKind={null}
                    animState={animState}
                    variant={variant}
                    inBenchGrid
                    copy={copy}
                    homeBadge={homeBadge}
                    awayBadge={awayBadge}
                    onClick={() => handleCardClick(player, "bench")}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Scenario Selector Pills & Interaction Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-navy-deep px-2.5 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {scenarioPills.map((pill) => {
            const active = scenario === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => handleScenarioPick(pill.id)}
                aria-pressed={active}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition-colors sm:gap-1.5 sm:px-3",
                  active
                    ? "border-pitch/50 bg-pitch/15 text-pitch"
                    : "border-white/15 bg-navy-light/40 text-white/75 hover:border-white/30 hover:text-white"
                )}
              >
                <Sparkles
                  aria-hidden="true"
                  className={cn(
                    "size-3",
                    active ? "text-pitch" : "text-sky-bright"
                  )}
                />
                {pill.label}
              </button>
            );
          })}
        </div>

        <span className="hidden text-xs text-white/65 sm:inline">
          {copy.interactiveHint}
        </span>
      </div>
    </div>
  );
}
