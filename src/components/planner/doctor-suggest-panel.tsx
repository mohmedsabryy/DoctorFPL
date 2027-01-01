"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  CalendarClock,
  Check,
  Clock,
  Dices,
  Lock,
  RefreshCw,
  Route,
  Search,
  X,
} from "lucide-react";
import {
  DoctorSuggestIcon,
  GwPlanTacticalIcon,
} from "@/components/planner/planner-icons";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  DoctorSuggestBundleResponse,
  OptimizerChipCode,
  OptimizerChipMode,
  SuggestTransfersApiResponse,
} from "@/lib/optimizer-types";
import {
  FPL_FINAL_GW,
  getDoctorSuggestMaxGw,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  isDoctorSuggestAvailableForGw,
  isEligibleIncomingTransferTarget,
  solveTargetPlayerRoutes,
} from "@/lib/planner-engine";
import type {
  DoctorRouteTimingKind,
  DoctorTargetRouteKind,
  DoctorUserConstraints,
  PlannerDataset,
  PlannerGwFixtureTile,
  PlannerLineupPlan,
  PlannerPlayer,
  PlannerPriceSignalMap,
  PlannerTransferMove,
  ResolvedPlannerGwState,
} from "@/lib/planner-types";
import {
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import type { FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

type SuggestSubMode = "advice" | "unlock";
type UnlockPosFilter = 0 | 2 | 3 | 4;

const MAX_EXCLUDED_PER_POS = 3;
const TRUE_DIFFERENTIAL_MAX_OWN = 20;

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

function chipDisplayName(
  chip: OptimizerChipCode,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): string {
  switch (chip) {
    case "wildcard":
      return v2.chipWildcard;
    case "free_hit":
      return v2.chipFreeHit;
    case "bench_boost":
      return v2.chipBenchBoost;
    case "triple_captain":
      return v2.chipTripleCaptain;
  }
}

function toFplChipOverride(
  chipMode: OptimizerChipMode
): "wildcard" | "freehit" | undefined {
  if (chipMode === "wildcard") return "wildcard";
  if (chipMode === "free_hit") return "freehit";
  return undefined;
}

function formatVerdictCopy(
  suggest: SuggestTransfersApiResponse,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): { title: string; subtitle: string } {
  const gws = Math.max(1, suggest.horizon_gws.length);
  const bankStr = (suggest.remaining_bank / 10).toFixed(1);
  const gainStr = Math.max(0, suggest.weighted_5gw_net_gain).toFixed(1);
  const nextGw = Math.min(FPL_FINAL_GW, suggest.gw + 1);

  switch (suggest.verdict_code) {
    case "roll_for_flexibility":
      return {
        title: v2.verdictRollTitle,
        subtitle:
          suggest.free_transfers_after === 2
            ? format(v2.verdictRollSubDual, { gw: suggest.gw, nextGw })
            : format(v2.verdictRollSub, {
                gw: suggest.gw,
                nextGw,
                nextFt: suggest.free_transfers_after,
              }),
      };
    case "hold_no_hit":
      return {
        title: v2.verdictHoldNoHitTitle,
        subtitle: format(v2.verdictHoldNoHitSub, {
          gw: suggest.gw,
          nextGw,
        }),
      };
    case "use_free_transfers":
      return {
        title:
          suggest.transfers_count <= 1
            ? v2.verdictUseFtTitle
            : suggest.transfers_count === 2
              ? v2.verdictUseFtDualTitle
              : format(v2.verdictUseFtMultiTitle, {
                  count: suggest.transfers_count,
                }),
        subtitle: format(v2.verdictUseFtSub, {
          gain: gainStr,
          gws,
          bank: bankStr,
        }),
      };
    case "burn_guard_use_ft":
      return {
        title: format(v2.verdictBurnGuardTitle, {
          count: suggest.transfers_count,
        }),
        subtitle: format(v2.verdictBurnGuardSub, { bank: bankStr }),
      };
    case "worth_the_hit":
      return {
        title: format(v2.verdictWorthHitTitle, { cost: suggest.hit_cost }),
        subtitle: format(v2.verdictWorthHitSub, { gain: gainStr, gws }),
      };
    case "emergency_hit":
      return {
        title: format(v2.verdictEmergencyHitTitle, { cost: suggest.hit_cost }),
        subtitle: format(v2.verdictEmergencyHitSub, {
          gw: suggest.gw,
          gain: gainStr,
          gws,
        }),
      };
    case "wildcard_rebuild":
      return {
        title: v2.verdictWildcardTitle,
        subtitle: format(v2.verdictWildcardSub, {
          count: suggest.transfers_count,
          gain: gainStr,
          gws,
        }),
      };
    case "free_hit_rebuild":
      return {
        title: format(v2.verdictFreeHitTitle, { gw: suggest.gw }),
        subtitle: format(v2.verdictFreeHitSub, {
          count: suggest.transfers_count,
          pts: suggest.gw1_xi_xp_after.toFixed(1),
          gw: suggest.gw,
        }),
      };
    case "bench_boost_plan":
      return {
        title: format(v2.verdictBenchBoostTitle, { gw: suggest.gw }),
        subtitle: format(v2.verdictBenchBoostSub, {
          gw: suggest.gw,
          gain: gainStr,
        }),
      };
    case "triple_captain_plan":
      return {
        title: format(v2.verdictTripleCaptainTitle, { gw: suggest.gw }),
        subtitle: format(v2.verdictTripleCaptainSub, { gw: suggest.gw }),
      };
    case "balance_budget":
      return {
        title: v2.verdictBalanceTitle,
        subtitle: v2.verdictBalanceSub,
      };
  }
}

function routeKindLabel(
  kind: DoctorTargetRouteKind,
  unlockCopy: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["unlock"]
): string {
  switch (kind) {
    case "direct_1":
      return unlockCopy.routeDirect1;
    case "funding_2":
      return unlockCopy.routeFunding2;
    case "club_unlock_2":
      return unlockCopy.routeClubUnlock2;
    case "keep_stars_2":
      return unlockCopy.routeKeepStars2;
    case "deep_3":
      return unlockCopy.routeDeep3;
  }
}

function routeTimingLabel(
  kind: DoctorRouteTimingKind,
  nextGw: number,
  unlockCopy: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["unlock"]
): { label: string; toneClass: string } {
  switch (kind) {
    case "execute_free_now":
      return {
        label: unlockCopy.timingFreeNow,
        toneClass: "bg-pitch/15 text-pitch-strong",
      };
    case "hit_worth_it_now":
      return {
        label: unlockCopy.timingHitWorthNow,
        toneClass: "bg-warning/20 text-navy",
      };
    case "roll_for_next_gw":
      return {
        label: format(unlockCopy.timingRollNext, { nextGw }),
        toneClass: "bg-sky-500/15 text-navy",
      };
    case "multi_gw_or_wc":
    default:
      return {
        label: unlockCopy.timingMultiOrWc,
        toneClass: "bg-slate-200/80 text-navy",
      };
  }
}

function formatMiniFixtureTile(
  fixtures: ReadonlyArray<PlannerGwFixtureTile>,
  homeCode: string,
  awayCode: string,
  bgwLabel: string
): { label: string; fdrClass: string } {
  if (fixtures.length === 0) {
    return {
      label: bgwLabel,
      fdrClass:
        "border border-dashed border-slate-300 bg-slate-100 text-muted-foreground",
    };
  }
  const fx = fixtures[0]!;
  const label =
    fixtures.length > 1
      ? `${fx.opponentShort.toUpperCase()}+`
      : `${fx.opponentShort.toUpperCase()} (${fx.isHome ? homeCode : awayCode})`;
  return {
    label,
    fdrClass: FDR_PILL_CLASSES[fx.difficulty] ?? "bg-fdr-3 text-navy",
  };
}

export function DoctorSuggestPanel({
  locale,
  baseGw,
  dataset,
  gwState,
  optimizerBundle,
  isLoading,
  errorCode,
  onRetry,
  chipPreviewMode,
  onChangeChipPreviewMode,
  doctorConstraints,
  onToggleDoctorLock,
  onToggleDoctorExclude,
  onClearDoctorConstraints,
  priceSignalsById,
  plannedChipsByGw,
  isFreeSetupGw,
  onExecuteComboMoves,
  onOpenPlayerDossier,
  onJumpToGw,
}: {
  locale: Locale;
  baseGw: number;
  dataset: PlannerDataset;
  gwState: ResolvedPlannerGwState;
  optimizerBundle: DoctorSuggestBundleResponse | null;
  isLoading: boolean;
  errorCode: string | null;
  onRetry: () => void;
  chipPreviewMode: OptimizerChipMode;
  onChangeChipPreviewMode: (mode: OptimizerChipMode) => void;
  doctorConstraints?: DoctorUserConstraints;
  onToggleDoctorLock?: (playerId: number) => void;
  onToggleDoctorExclude?: (playerId: number) => void;
  onClearDoctorConstraints?: () => void;
  priceSignalsById?: PlannerPriceSignalMap;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  isFreeSetupGw: boolean;
  onExecuteComboMoves: (
    moves: ReadonlyArray<PlannerTransferMove>,
    options?: {
      chipOverride?: "wildcard" | "freehit";
      autoOptimizeLineup?: boolean;
      customLineup?: PlannerLineupPlan;
    }
  ) => void;
  onOpenPlayerDossier: (playerId: number) => void;
  onJumpToGw?: (gw: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.doctorSuggest;
  const v2 = copy.v2;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;
  const bgwLabel = dictionary.fdr.table.blankCell;

  const [subMode, setSubMode] = useState<SuggestSubMode>("advice");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applyWithOptimalXi, setApplyWithOptimalXi] = useState(false);

  // Get Player tab state
  const [unlockSearch, setUnlockSearch] = useState("");
  const [unlockPosFilter, setUnlockPosFilter] = useState<UnlockPosFilter>(0);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const deferredUnlockSearch = useDeferredValue(unlockSearch);

  // Reset inline confirmation whenever the active Gameweek changes so moves can never apply across GWs
  useEffect(() => {
    setConfirmOpen(false);
    setApplyWithOptimalXi(false);
  }, [gwState.gameweekId]);

  const playerMap = useMemo(
    () => new Map(dataset.players.map((p) => [p.id, p])),
    [dataset.players]
  );

  const displayName = (
    pid: number,
    fallbackEn: string,
    fallbackAr?: string | null
  ): string => {
    const p = playerMap.get(pid);
    if (locale === "ar") {
      return (
        playerArabicFallback(
          p?.webName ?? fallbackEn,
          p?.webNameAr ?? fallbackAr ?? null
        ) ??
        p?.webName ??
        fallbackEn
      );
    }
    return p?.webName ?? fallbackEn;
  };

  const lockedIds = useMemo(
    () => doctorConstraints?.lockedPlayerIds ?? [],
    [doctorConstraints?.lockedPlayerIds]
  );
  const excludedIds = useMemo(
    () => doctorConstraints?.excludedPlayerIds ?? [],
    [doctorConstraints?.excludedPlayerIds]
  );
  const excludedCountByPos = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const pid of excludedIds) {
      const pos = playerMap.get(pid)?.position.id;
      if (pos !== undefined) counts[pos] = (counts[pos] ?? 0) + 1;
    }
    return counts;
  }, [excludedIds, playerMap]);
  const totalConstraints = lockedIds.length + excludedIds.length;

  // Get Player: search & top targets
  const unlockOwnedSet = useMemo(
    () => new Set(gwState.squad.map((s) => s.player.id)),
    [gwState.squad]
  );

  const unlockSearchResults = useMemo(() => {
    const q = normalizeSearchToken(deferredUnlockSearch);
    const basePool = dataset.players.filter(
      (p) =>
        !unlockOwnedSet.has(p.id) &&
        isEligibleIncomingTransferTarget({
          player: p,
          gw: gwState.gameweekId,
          isFreeHit: gwState.activeChip === "freehit",
          teamFixtures: dataset.teamFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
          plannedChipsByGw,
        }) &&
        (unlockPosFilter === 0 || p.position.id === unlockPosFilter)
    );
    if (!q) {
      return [...basePool]
        .sort(
          (a, b) =>
            getPlayerHorizonXpts(b, gwState.gameweekId, 5) -
            getPlayerHorizonXpts(a, gwState.gameweekId, 5)
        )
        .slice(0, 8);
    }
    return basePool
      .filter((p) => {
        const hay = normalizeSearchToken(
          [
            p.webName,
            p.firstName,
            p.secondName,
            p.webNameAr ?? "",
            p.team.name,
            p.team.shortName,
          ].join(" ")
        );
        return hay.includes(q);
      })
      .sort(
        (a, b) =>
          getPlayerHorizonXpts(b, gwState.gameweekId, 5) -
          getPlayerHorizonXpts(a, gwState.gameweekId, 5)
      )
      .slice(0, 10);
  }, [
    dataset.players,
    dataset.teamFixtures,
    dataset.clubHealthByTeamId,
    deferredUnlockSearch,
    gwState.gameweekId,
    gwState.activeChip,
    plannedChipsByGw,
    unlockOwnedSet,
    unlockPosFilter,
  ]);

  const targetRouteReport = useMemo(() => {
    if (subMode !== "unlock" || !selectedTargetId || !gwState.isCompleteSquad) {
      return null;
    }
    void priceSignalsById;
    return solveTargetPlayerRoutes({
      targetPlayerId: selectedTargetId,
      gwState,
      dataset,
      isFreeSetupGw,
      plannedChipsByGw,
      userConstraints: doctorConstraints,
    });
  }, [
    subMode,
    selectedTargetId,
    gwState,
    dataset,
    isFreeSetupGw,
    plannedChipsByGw,
    doctorConstraints,
    priceSignalsById,
  ]);

  const suggest = optimizerBundle?.suggest ?? null;

  const maxSuggestGw = getDoctorSuggestMaxGw(baseGw);
  const isGwWithinSuggestWindow = isDoctorSuggestAvailableForGw(
    gwState.gameweekId,
    baseGw
  );

  // Derive authoritative Captain + strictly MID/FWD Differential Captain from backend captaincy scope
  // (prefers post-transfer scope when transfers exist and flags `from_suggested_transfer` cleanly!)
  const captainPair = useMemo(() => {
    if (!suggest) return null;
    const scope =
      suggest.post_transfer_captain ?? suggest.current_squad_captain ?? null;
    if (scope) {
      const capPlayer = playerMap.get(scope.safe_captain.player_id) ?? null;
      const diffPick = scope.differential_captain;
      const diffPlayer =
        diffPick && diffPick.position_id >= 3
          ? (playerMap.get(diffPick.player_id) ?? null)
          : null;
      return {
        capPlayer,
        capFromTransfer: Boolean(scope.safe_captain.from_suggested_transfer),
        diffPlayer:
          diffPlayer && diffPlayer.id !== capPlayer?.id ? diffPlayer : null,
        diffFromTransfer: Boolean(diffPick?.from_suggested_transfer),
        isTrueDiff: Boolean(diffPick?.is_true_differential),
      };
    }

    // Legacy fallback: strictly MID/FWD only (HARD-BAN GKP & DEF from Differential Captain!)
    const capPlayer = playerMap.get(suggest.captain_id) ?? null;
    const incomingIds = new Set(
      suggest.transfers.map((leg) => leg.in_player.player_id)
    );
    const xiAttackers = suggest.starting_xi_ids
      .map((id) => playerMap.get(id))
      .filter(
        (p): p is PlannerPlayer =>
          p !== undefined &&
          p.id !== suggest.captain_id &&
          p.position.id >= 3
      );

    const trueDiffs = xiAttackers
      .filter((p) => (p.selectedByPercent ?? 100) < TRUE_DIFFERENTIAL_MAX_OWN)
      .sort(
        (a, b) => getPlayerGwXpts(b, suggest.gw) - getPlayerGwXpts(a, suggest.gw)
      );

    const fallbackAlt =
      [...xiAttackers].sort(
        (a, b) => getPlayerGwXpts(b, suggest.gw) - getPlayerGwXpts(a, suggest.gw)
      )[0] ?? null;

    const diffPlayer = trueDiffs[0] ?? fallbackAlt;
    const isTrueDiff = Boolean(
      diffPlayer &&
        (diffPlayer.selectedByPercent ?? 100) < TRUE_DIFFERENTIAL_MAX_OWN
    );

    return {
      capPlayer,
      capFromTransfer: Boolean(capPlayer && incomingIds.has(capPlayer.id)),
      diffPlayer:
        diffPlayer && diffPlayer.id !== capPlayer?.id ? diffPlayer : null,
      diffFromTransfer: Boolean(diffPlayer && incomingIds.has(diffPlayer.id)),
      isTrueDiff,
    };
  }, [suggest, playerMap]);

  const handleConfirmApplyPlan = () => {
    if (
      !suggest ||
      suggest.transfers.length === 0 ||
      suggest.gw !== gwState.gameweekId ||
      !isGwWithinSuggestWindow
    ) {
      return;
    }
    const moves: PlannerTransferMove[] = suggest.transfers.map((leg) => ({
      outId: leg.out_player.player_id,
      inId: leg.in_player.player_id,
    }));
    const customLineup: PlannerLineupPlan | undefined =
      applyWithOptimalXi &&
      suggest.starting_xi_ids.length === 11 &&
      suggest.bench_order_ids.length === 4
        ? {
            starterIds: suggest.starting_xi_ids,
            benchIds: suggest.bench_order_ids,
            captainId: suggest.captain_id,
            viceCaptainId: suggest.vice_captain_id,
          }
        : undefined;

    onExecuteComboMoves(moves, {
      chipOverride: toFplChipOverride(suggest.chip_mode),
      autoOptimizeLineup: applyWithOptimalXi,
      customLineup,
    });
    setConfirmOpen(false);
    setApplyWithOptimalXi(false);
  };

  if (!isGwWithinSuggestWindow) {
    return (
      <div className="doctor-panel-enter flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-xs rounded-2xl border border-border bg-slate-50/85 p-5 shadow-xs">
          <div className="mx-auto inline-flex size-12 items-center justify-center rounded-2xl border border-navy/10 bg-navy text-pitch shadow-xs">
            <CalendarClock aria-hidden="true" className="size-5" />
          </div>

          <div className="mt-3 inline-flex items-center rounded-full bg-navy/8 px-2.5 py-0.5 text-micro font-extrabold text-navy tabular-nums">
            {format(dictionary.planner.timeline.gwFull, {
              gw: gwState.gameweekId,
            })}
          </div>

          <h3 className="mt-2 font-heading text-sm font-extrabold leading-snug text-navy">
            {v2.unavailableGwTitle}
          </h3>

          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {format(v2.unavailableGwSub, {
              fromGw: baseGw,
              toGw: maxSuggestGw,
            })}
          </p>

          {onJumpToGw ? (
            <button
              type="button"
              onClick={() => onJumpToGw(baseGw)}
              className="mt-4 inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-xs font-extrabold text-pitch shadow-xs transition-all hover:bg-navy-light active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <DoctorSuggestIcon className="size-4 shrink-0" />
              <span>{format(v2.unavailableGwCta, { gw: baseGw })}</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (!gwState.isCompleteSquad) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="inline-flex size-11 items-center justify-center rounded-2xl bg-navy/8 text-navy">
          <DoctorSuggestIcon className="size-5" />
        </div>
        <h3 className="font-heading text-sm font-extrabold text-navy">
          {v2.incompleteTitle}
        </h3>
        <p className="max-w-xs text-xs text-muted-foreground">
          {v2.incompleteSub}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Clean 2-Tab Sub-Mode Switcher (`خطة الجولة` | `ضم لاعب`) */}
      <div className="shrink-0 border-b border-border bg-slate-50/80 px-3 py-2">
        <div className="fdr-segmented-track grid grid-cols-2 gap-1 rounded-xl p-1">
          {(
            [
              { id: "advice", label: copy.modeAdvice },
              { id: "unlock", label: copy.modeUnlock },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={subMode === tab.id}
              onClick={() => setSubMode(tab.id)}
              className={cn(
                "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs font-extrabold transition-all",
                subMode === tab.id
                  ? "fdr-pill-active"
                  : "text-navy/70 hover:text-navy"
              )}
            >
              {tab.id === "advice" ? (
                <GwPlanTacticalIcon className="size-3.5 shrink-0" />
              ) : (
                <Route aria-hidden="true" className="size-3.5 shrink-0" />
              )}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {subMode === "advice" ? (
          <>
            {/* Preview Banner when inspecting Wildcard / Free Hit simulation */}
            {chipPreviewMode !== "none" ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/35 bg-pitch/12 px-3 py-2">
                <span className="text-xs font-extrabold text-navy">
                  {chipDisplayName(chipPreviewMode, v2)}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeChipPreviewMode("none")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-navy px-2.5 py-1 text-micro font-bold text-white transition-colors hover:bg-navy-light"
                >
                  <X aria-hidden="true" className="size-3" />
                  <span>{v2.chipsExitPreviewBtn}</span>
                </button>
              </div>
            ) : null}

            {/* Active Lock / Exclude Constraint Strip */}
            {totalConstraints > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-navy/15 bg-slate-50 px-2.5 py-2">
                {lockedIds.map((pid) => {
                  const p = playerMap.get(pid);
                  if (!p) return null;
                  return (
                    <button
                      key={`lock-${pid}`}
                      type="button"
                      onClick={() => onToggleDoctorLock?.(pid)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/30 bg-pitch/15 px-2 py-0.5 text-micro font-bold text-navy hover:bg-pitch/25"
                    >
                      <Lock
                        aria-hidden="true"
                        className="size-3 text-pitch-strong"
                      />
                      <span>
                        {v2.lockedTag}: {displayName(pid, p.webName, p.webNameAr)}
                      </span>
                      <X aria-hidden="true" className="size-3 opacity-65" />
                    </button>
                  );
                })}
                {excludedIds.map((pid) => {
                  const p = playerMap.get(pid);
                  if (!p) return null;
                  return (
                    <button
                      key={`excl-${pid}`}
                      type="button"
                      onClick={() => onToggleDoctorExclude?.(pid)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-danger/25 bg-danger/10 px-2 py-0.5 text-micro font-bold text-danger hover:bg-danger/15"
                    >
                      <Ban aria-hidden="true" className="size-3" />
                      <span>
                        {v2.excludedTag}:{" "}
                        {displayName(pid, p.webName, p.webNameAr)}
                      </span>
                      <X aria-hidden="true" className="size-3 opacity-65" />
                    </button>
                  );
                })}
                {onClearDoctorConstraints ? (
                  <button
                    type="button"
                    onClick={onClearDoctorConstraints}
                    className="ms-auto inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2 py-0.5 text-micro font-extrabold text-navy hover:bg-slate-100"
                  >
                    <RefreshCw aria-hidden="true" className="size-3" />
                    <span>{v2.resetLocksCta}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Clean Light Shimmer Loading State */}
            {isLoading && !suggest ? (
              <div className="rounded-2xl border border-border bg-slate-50/90 p-4">
                <div className="flex items-center gap-2 text-xs font-extrabold text-navy">
                  <RefreshCw
                    aria-hidden="true"
                    className="size-3.5 animate-spin text-pitch-strong"
                  />
                  <span>
                    {format(v2.solvingTitle, { gw: gwState.gameweekId })}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {v2.solvingSub}
                </p>
                <div className="doctor-analyzing-shimmer mt-3 h-1.5 w-full rounded-full" />
              </div>
            ) : null}

            {/* Clean Error / Retry State */}
            {!isLoading && errorCode && !suggest ? (() => {
              const isRateLimit = errorCode === "rate_limited";
              const isTimeout =
                errorCode === "request_timeout" || errorCode === "network_error";
              const isStaleData = errorCode === "stale_squad_data";
              const title = isRateLimit
                ? v2.errorRateLimitTitle
                : isTimeout
                  ? v2.errorTimeoutTitle
                  : isStaleData
                    ? v2.errorStaleDataTitle
                    : v2.errorTitle;
              const sub = isRateLimit
                ? v2.errorRateLimitSub
                : isTimeout
                  ? v2.errorTimeoutSub
                  : isStaleData
                    ? v2.errorStaleDataSub
                    : v2.errorSub;
              const ctaLabel = isStaleData ? v2.refreshPageCta : v2.retryCta;
              const handleAction = isStaleData
                ? () => {
                    if (typeof window !== "undefined") {
                      window.location.reload();
                    }
                  }
                : onRetry;
              return (
                <div className="rounded-2xl border border-danger/25 bg-danger/5 p-4 text-center">
                  <p className="font-heading text-sm font-extrabold text-navy">
                    {title}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
                  <button
                    type="button"
                    onClick={handleAction}
                    className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-navy px-4 py-1.5 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light"
                  >
                    <RefreshCw aria-hidden="true" className="size-3.5" />
                    <span>{ctaLabel}</span>
                  </button>
                </div>
              );
            })() : null}

            {/* Redesigned Clean Doctor Plan Body */}
            {suggest ? (
              <div className="doctor-panel-enter space-y-3">
                {/* 1. Light Compact Verdict Summary (Doctor Fantasy voice, zero heavy navy wall) */}
                {(() => {
                  const { title, subtitle } = formatVerdictCopy(suggest, v2);
                  return (
                    <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-3.5 shadow-xs">
                      {isLoading ? (
                        <div className="doctor-analyzing-shimmer absolute inset-x-0 top-0 h-1" />
                      ) : (
                        <div
                          aria-hidden="true"
                          className={cn(
                            "absolute inset-x-0 top-0 h-0.5",
                            suggest.transfers.length > 0
                              ? "bg-pitch"
                              : "bg-navy/20"
                          )}
                        />
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-heading text-base font-extrabold leading-snug text-navy">
                          {title}
                        </h3>
                        {suggest.hit_cost > 0 ? (
                          <span className="rounded-full border border-warning/40 bg-warning/15 px-2.5 py-0.5 text-micro font-extrabold text-navy tabular-nums">
                            {format(v2.hitCostTag, { pts: suggest.hit_cost })}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {subtitle}
                      </p>
                    </div>
                  );
                })()}

                {/* 2. Side-by-Side Captain & Differential Captain Cards */}
                {captainPair && captainPair.capPlayer ? (
                  <div className="grid grid-cols-2 gap-2">
                    {/* Best Captain Card */}
                    {(() => {
                      const cap = captainPair.capPlayer;
                      const capName = displayName(
                        cap.id,
                        cap.webName,
                        cap.webNameAr
                      );
                      const capXp = getPlayerGwXpts(cap, suggest.gw);
                      const capFx = formatMiniFixtureTile(
                        dataset.teamFixtures[cap.team.id]?.[suggest.gw] ?? [],
                        homeCode,
                        awayCode,
                        bgwLabel
                      );
                      return (
                        <button
                          type="button"
                          onClick={() => onOpenPlayerDossier(cap.id)}
                          className="flex cursor-pointer flex-col justify-between rounded-2xl border border-gold/45 bg-card p-2.5 text-start shadow-xs transition-all hover:border-gold hover:bg-slate-50/70 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 rounded-full bg-gold-soft ps-1 pe-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-navy">
                              <span
                                aria-hidden="true"
                                className="inline-flex size-4 items-center justify-center rounded-full bg-navy font-heading text-[length:var(--text-badge-micro)] leading-none font-extrabold text-gold"
                              >
                                {dictionary.home.pitch.captainShort}
                              </span>
                              <span>{v2.captainCardTitle}</span>
                            </span>
                            <span
                              dir="ltr"
                              className="font-heading text-micro font-extrabold text-pitch-strong tabular-nums"
                            >
                              {format(dictionary.planner.pitch.xptsUnit, {
                                pts: capXp.toFixed(1),
                              })}
                            </span>
                          </div>

                          <div className="mt-2.5 flex items-center gap-2">
                            <PlayerImage
                              code={cap.code}
                              alt={capName}
                              size={40}
                              className="size-9 shrink-0 rounded-full ring-2 ring-gold/65"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-extrabold text-navy">
                                {capName}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                <TeamBadge
                                  code={cap.team.code}
                                  shortName={cap.team.shortName}
                                  className="size-3.5 shrink-0"
                                />
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "rounded px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                    capFx.fdrClass
                                  )}
                                >
                                  {capFx.label}
                                </span>
                                {captainPair.capFromTransfer ? (
                                  <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-bold text-pitch-strong">
                                    {v2.captainAfterTransferTag}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })()}

                    {/* Differential / Alt Captain Card */}
                    {captainPair.diffPlayer ? (
                      (() => {
                        const diff = captainPair.diffPlayer;
                        const diffName = displayName(
                          diff.id,
                          diff.webName,
                          diff.webNameAr
                        );
                        const diffXp = getPlayerGwXpts(diff, suggest.gw);
                        const diffFx = formatMiniFixtureTile(
                          dataset.teamFixtures[diff.team.id]?.[suggest.gw] ??
                            [],
                          homeCode,
                          awayCode,
                          bgwLabel
                        );
                        const ownPct = (diff.selectedByPercent ?? 0).toFixed(1);
                        return (
                          <button
                            type="button"
                            onClick={() => onOpenPlayerDossier(diff.id)}
                            className="flex cursor-pointer flex-col justify-between rounded-2xl border border-pitch-strong/30 bg-card p-2.5 text-start shadow-xs transition-all hover:border-pitch-strong/65 hover:bg-slate-50/70 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="inline-flex items-center gap-1 rounded-full bg-pitch-soft px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong">
                                <Dices
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0"
                                />
                                <span className="truncate">
                                  {captainPair.isTrueDiff
                                    ? v2.diffCaptainCardTitle
                                    : v2.altCaptainCardTitle}
                                </span>
                              </span>
                              <span
                                dir="ltr"
                                className="font-heading text-micro font-extrabold text-pitch-strong tabular-nums"
                              >
                                {format(dictionary.planner.pitch.xptsUnit, {
                                  pts: diffXp.toFixed(1),
                                })}
                              </span>
                            </div>

                            <div className="mt-2.5 flex items-center gap-2">
                              <PlayerImage
                                code={diff.code}
                                alt={diffName}
                                size={40}
                                className="size-9 shrink-0 rounded-full ring-2 ring-pitch/55"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-extrabold text-navy">
                                  {diffName}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                  <span
                                    dir="ltr"
                                    className={cn(
                                      "rounded px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                      diffFx.fdrClass
                                    )}
                                  >
                                    {diffFx.label}
                                  </span>
                                  <span
                                    dir="ltr"
                                    className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums"
                                  >
                                    {format(v2.captainOwnShort, {
                                      pct: ownPct,
                                    })}
                                  </span>
                                  {captainPair.diffFromTransfer ? (
                                    <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-bold text-pitch-strong">
                                      {v2.captainAfterTransferTag}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </button>
                        );
                      })()
                    ) : null}
                  </div>
                ) : null}

                {/* 2b. Yellow-Flag Patience (`WAIT_FOR_PRESSER`) Watch Banner */}
                {suggest.presser_watch_alerts &&
                suggest.presser_watch_alerts.length > 0 ? (
                  <div className="rounded-xl border border-warning/35 bg-warning/10 px-3 py-2 text-micro font-bold text-navy">
                    {format(v2.waitForPresserNote, {
                      names: suggest.presser_watch_alerts
                        .map((a) => displayName(a.player_id, a.web_name, a.web_name_ar))
                        .join(" · "),
                    })}
                  </div>
                ) : null}

                {/* 3. Transfer Cards (OUT on Start/Right in RTL w/ Red Down Arrow | IN on End/Left in RTL w/ Green Up Arrow + 3-GW FDR) */}
                {suggest.transfers.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2.5 pt-0.5">
                      <div aria-hidden="true" className="h-px flex-1 bg-border/80" />
                      <span className="text-micro font-extrabold tracking-wide text-muted-foreground">
                        {v2.transfersSectionDivider}
                      </span>
                      <div aria-hidden="true" className="h-px flex-1 bg-border/80" />
                    </div>
                    {suggest.hit_cost > 0 ? (
                      <div className="rounded-xl border border-warning/35 bg-warning/10 px-3 py-1.5 text-center text-micro font-extrabold text-navy">
                        {format(v2.hitIncludedNote, { cost: suggest.hit_cost })}
                      </div>
                    ) : null}

                    {suggest.transfers.map((leg) => {
                      const outP = playerMap.get(leg.out_player.player_id);
                      const inP = playerMap.get(leg.in_player.player_id);
                      const outName = displayName(
                        leg.out_player.player_id,
                        leg.out_player.web_name,
                        leg.out_player.web_name_ar
                      );
                      const inName = displayName(
                        leg.in_player.player_id,
                        leg.in_player.web_name,
                        leg.in_player.web_name_ar
                      );
                      const posExcluded =
                        excludedCountByPos[leg.in_player.position_id] ?? 0;
                      const noStrongerAlts =
                        posExcluded >= MAX_EXCLUDED_PER_POS;

                      const outNext3 = [0, 1, 2].map((off) =>
                        formatMiniFixtureTile(
                          outP
                            ? (dataset.teamFixtures[outP.team.id]?.[
                                suggest.gw + off
                              ] ?? [])
                            : [],
                          homeCode,
                          awayCode,
                          bgwLabel
                        )
                      );
                      const inNext3 = [0, 1, 2].map((off) =>
                        formatMiniFixtureTile(
                          inP
                            ? (dataset.teamFixtures[inP.team.id]?.[
                                suggest.gw + off
                              ] ?? [])
                            : [],
                          homeCode,
                          awayCode,
                          bgwLabel
                        )
                      );

                      return (
                        <div
                          key={`${leg.out_player.player_id}-${leg.in_player.player_id}`}
                          className="doctor-plan-card rounded-2xl border border-border bg-card p-3"
                        >
                          {/* 2-Column Out (Right in RTL) vs In (Left in RTL) with Arrows & 3-GW FDR */}
                          <div className="grid grid-cols-2 gap-2.5">
                            {/* OUT COLUMN */}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenPlayerDossier(leg.out_player.player_id)
                                }
                                className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-start hover:opacity-85"
                              >
                                <div className="relative shrink-0">
                                  {outP ? (
                                    <PlayerImage
                                      code={outP.code}
                                      alt={outName}
                                      size={40}
                                      className="size-9 rounded-full ring-1 ring-danger/35"
                                    />
                                  ) : null}
                                  <span
                                    aria-hidden="true"
                                    className="absolute -bottom-0.5 -end-0.5 inline-flex size-4 items-center justify-center rounded-full bg-danger text-white shadow-xs"
                                  >
                                    <ArrowDown className="size-2.5 stroke-3" />
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1">
                                    <span className="truncate text-xs font-extrabold text-danger">
                                      {outName}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
                                    {outP ? (
                                      <TeamBadge
                                        code={outP.team.code}
                                        shortName={outP.team.shortName}
                                        className="size-3.5 shrink-0"
                                      />
                                    ) : null}
                                    <span dir="ltr">
                                      {format(copy.verdict.bankPill, {
                                        value: (
                                          leg.out_selling_price / 10
                                        ).toFixed(1),
                                      })}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              {/* OUT Player Next 3 GWs FDR */}
                              <div className="mt-2 grid grid-cols-3 gap-1">
                                {outNext3.map((tile, idx) => (
                                  <span
                                    key={idx}
                                    dir="ltr"
                                    className={cn(
                                      "truncate rounded px-0.5 py-0.5 text-center font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                      tile.fdrClass
                                    )}
                                  >
                                    {tile.label}
                                  </span>
                                ))}
                              </div>
                            </div>

                            {/* IN COLUMN */}
                            <div className="min-w-0 border-s border-border/75 ps-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenPlayerDossier(leg.in_player.player_id)
                                }
                                className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-start hover:opacity-85"
                              >
                                <div className="relative shrink-0">
                                  {inP ? (
                                    <PlayerImage
                                      code={inP.code}
                                      alt={inName}
                                      size={40}
                                      className="size-9 rounded-full ring-2 ring-pitch/65"
                                    />
                                  ) : null}
                                  <span
                                    aria-hidden="true"
                                    className="absolute -bottom-0.5 -end-0.5 inline-flex size-4 items-center justify-center rounded-full bg-pitch text-navy shadow-xs"
                                  >
                                    <ArrowUp className="size-2.5 stroke-3" />
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1">
                                    <span className="truncate text-xs font-extrabold text-navy">
                                      {inName}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
                                    {inP ? (
                                      <TeamBadge
                                        code={inP.team.code}
                                        shortName={inP.team.shortName}
                                        className="size-3.5 shrink-0"
                                      />
                                    ) : null}
                                    <span dir="ltr">
                                      {format(copy.verdict.bankPill, {
                                        value: (leg.in_cost / 10).toFixed(1),
                                      })}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              {/* IN Player Next 3 GWs FDR */}
                              <div className="mt-2 grid grid-cols-3 gap-1">
                                {inNext3.map((tile, idx) => (
                                  <span
                                    key={idx}
                                    dir="ltr"
                                    className={cn(
                                      "truncate rounded px-0.5 py-0.5 text-center font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                                      tile.fdrClass
                                    )}
                                  >
                                    {tile.label}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          {/* Single Clean Bottom Row: Keep / Other Target + Clear Expected Points */}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onToggleDoctorLock ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onToggleDoctorLock(leg.out_player.player_id)
                                  }
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-slate-50 px-2 py-0.5 text-micro font-bold text-navy/85 transition-colors hover:border-navy/30 hover:text-navy"
                                >
                                  <Lock
                                    aria-hidden="true"
                                    className="size-3"
                                  />
                                  <span>
                                    {format(v2.keepPlayerBtn, {
                                      name: outName,
                                    })}
                                  </span>
                                </button>
                              ) : null}
                              {onToggleDoctorExclude ? (
                                <button
                                  type="button"
                                  disabled={noStrongerAlts || isLoading}
                                  onClick={() =>
                                    onToggleDoctorExclude(
                                      leg.in_player.player_id
                                    )
                                  }
                                  className={cn(
                                    "inline-flex min-h-7 items-center gap-1 rounded-lg border px-2 py-0.5 text-micro font-bold transition-colors",
                                    noStrongerAlts
                                      ? "cursor-not-allowed border-border/70 bg-slate-100 text-muted-foreground"
                                      : "cursor-pointer border-border bg-slate-50 text-navy/85 hover:border-danger/40 hover:text-danger"
                                  )}
                                >
                                  <Ban aria-hidden="true" className="size-3" />
                                  <span>
                                    {noStrongerAlts
                                      ? v2.noStrongerOptionsBtn
                                      : v2.otherTargetBtn}
                                  </span>
                                </button>
                              ) : null}
                            </div>

                            <span
                              dir="ltr"
                              className={cn(
                                "inline-flex items-center rounded-lg px-2 py-1 font-heading text-xs font-extrabold tabular-nums",
                                leg.weighted_5gw_xp_delta > 0
                                  ? "bg-pitch-soft text-pitch-strong"
                                  : "bg-slate-100 text-muted-foreground"
                              )}
                            >
                              {format(dictionary.planner.pitch.xptsUnit, {
                                pts: `${leg.weighted_5gw_xp_delta >= 0 ? "+" : ""}${leg.weighted_5gw_xp_delta.toFixed(1)}`,
                              })}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {/* 4. Rotation & Minutes Alerts (shown ONLY when active alerts exist) */}
                {suggest.rotation_alerts.length > 0 ? (
                  <div className="rounded-2xl border border-warning/35 bg-warning/10 p-3">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy">
                      <AlertTriangle
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-warning"
                      />
                      <span>{v2.rotationTitle}</span>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {suggest.rotation_alerts.map((al) => (
                        <div
                          key={`${al.role}-${al.player_id}`}
                          className="rounded-xl bg-white/80 px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-extrabold text-navy">
                              {displayName(
                                al.player_id,
                                al.web_name,
                                al.web_name_ar
                              )}{" "}
                              <span className="text-micro font-bold text-muted-foreground">
                                ({al.team_short})
                              </span>
                            </span>
                            <div className="flex items-center gap-1.5 text-micro font-bold">
                              <span className="rounded bg-navy/8 px-1.5 py-0.5 text-navy">
                                {al.role === "incoming"
                                  ? v2.rotationIncomingRole
                                  : v2.rotationStarterRole}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-danger tabular-nums">
                                <Clock aria-hidden="true" className="size-3" />
                                {format(v2.rotationMins, {
                                  mins: Math.round(al.expected_minutes),
                                })}
                              </span>
                              {al.congestion_flag ? (
                                <span className="rounded bg-warning/25 px-1.5 py-0.5 text-navy">
                                  {v2.rotationCongestion}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          {al.doctor_note ? (
                            <p className="mt-1 text-micro font-medium text-navy/80">
                              {al.doctor_note}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* 5. Clean Bottom Apply CTA + Inline Confirmation Tray */}
                {suggest.transfers.length > 0 ? (
                  <div className="pt-0.5">
                    {!confirmOpen ? (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => setConfirmOpen(true)}
                        className="btn-tactile-pitch inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-xs transition-all active:translate-y-px active:scale-[0.985] disabled:cursor-wait disabled:opacity-60"
                      >
                        <Check aria-hidden="true" className="size-4 stroke-3" />
                        <span>
                          {suggest.chip_mode === "wildcard" ||
                          suggest.chip_mode === "free_hit"
                            ? format(v2.applyRebuildCta, {
                                chip: chipDisplayName(suggest.chip_mode, v2),
                                count: suggest.transfers.length,
                              })
                            : format(v2.applyMovesCta, {
                                count: suggest.transfers.length,
                              })}
                        </span>
                        {suggest.hit_cost > 0 ? (
                          <span className="rounded-md bg-navy/15 px-1.5 py-0.5 text-micro font-extrabold text-navy">
                            {format(v2.hitCostTag, { pts: suggest.hit_cost })}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      <div className="doctor-panel-enter rounded-2xl border border-navy/15 bg-slate-50 p-3.5 shadow-xs">
                        <p className="text-xs font-extrabold text-navy">
                          {format(v2.confirmApplyTitle, { gw: suggest.gw })}
                        </p>
                        <label className="mt-2 flex cursor-pointer items-center gap-2 text-micro font-bold text-navy/80">
                          <input
                            type="checkbox"
                            checked={applyWithOptimalXi}
                            onChange={(e) =>
                              setApplyWithOptimalXi(e.target.checked)
                            }
                            className="size-4 rounded accent-navy"
                          />
                          <span>{v2.confirmOptXiLabel}</span>
                        </label>
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleConfirmApplyPlan}
                            className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light active:translate-y-px"
                          >
                            <Check
                              aria-hidden="true"
                              className="size-3.5 stroke-3"
                            />
                            <span>{v2.confirmApplyBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmOpen(false)}
                            className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-white px-3.5 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
                          >
                            {v2.cancelBtn}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          /* TAB 2: GET ANY TARGET PLAYER (`ضم لاعب`) */
          <div className="doctor-panel-enter space-y-3">
            <div>
              <h3 className="font-heading text-sm font-extrabold text-navy">
                {copy.unlock.title}
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {copy.unlock.subtitle}
              </p>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={unlockSearch}
                onChange={(e) => {
                  setUnlockSearch(e.target.value);
                  setSelectedTargetId(null);
                }}
                placeholder={copy.unlock.searchPlaceholder}
                className="min-h-9 w-full rounded-xl border border-border bg-background ps-9 pe-8 text-xs font-medium text-navy placeholder:text-muted-foreground focus:border-navy focus:outline-none"
              />
              {unlockSearch ? (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockSearch("");
                    setSelectedTargetId(null);
                  }}
                  aria-label={copy.unlock.clearTarget}
                  className="absolute end-2 top-1/2 -translate-y-1/2 cursor-pointer p-1 text-muted-foreground hover:text-navy"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* Position Filter */}
            {!selectedTargetId ? (
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 0, label: copy.unlock.filterAll },
                    { id: 2, label: dictionary.players.positions[2] },
                    { id: 3, label: dictionary.players.positions[3] },
                    { id: 4, label: dictionary.players.positions[4] },
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setUnlockPosFilter(pos.id)}
                    className={cn(
                      "min-h-7 cursor-pointer rounded-lg px-2.5 py-0.5 text-micro font-extrabold transition-colors",
                      unlockPosFilter === pos.id
                        ? "bg-navy text-pitch"
                        : "border border-border bg-slate-50 text-navy/75 hover:text-navy"
                    )}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Target Candidate List OR Solved Routes */}
            {!selectedTargetId ? (
              <div className="space-y-1.5">
                <p className="text-micro font-extrabold text-muted-foreground">
                  {copy.unlock.popularHeading}
                </p>
                {unlockSearchResults.map((cand) => {
                  const name = displayName(cand.id, cand.webName, cand.webNameAr);
                  const xp5 = getPlayerHorizonXpts(cand, gwState.gameweekId, 5);
                  const gw0 = getPlayerGwXpts(cand, gwState.gameweekId);
                  const next3 = [0, 1, 2].map((off) =>
                    formatMiniFixtureTile(
                      dataset.teamFixtures[cand.team.id]?.[
                        gwState.gameweekId + off
                      ] ?? [],
                      homeCode,
                      awayCode,
                      bgwLabel
                    )
                  );
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setSelectedTargetId(cand.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-card p-2 text-start transition-colors hover:border-navy/35 hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <PlayerImage
                          code={cand.code}
                          alt={name}
                          size={40}
                          className="size-8 shrink-0 rounded-full"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="truncate text-xs font-extrabold text-navy">
                              {name}
                            </span>
                            <PositionBadge
                              positionId={cand.position.id}
                              label={
                                dictionary.players.positions[
                                  cand.position.id as 1 | 2 | 3 | 4
                                ]
                              }
                            />
                          </div>
                          <div className="mt-0.5 flex items-center gap-1">
                            {next3.map((tile, idx) => (
                              <span
                                key={idx}
                                dir="ltr"
                                className={cn(
                                  "rounded px-1 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold",
                                  tile.fdrClass
                                )}
                              >
                                {tile.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-end tabular-nums">
                        <div
                          dir="ltr"
                          className="text-xs font-extrabold text-navy"
                        >
                          {format(copy.verdict.bankPill, {
                            value: (cand.nowCost / 10).toFixed(1),
                          })}
                        </div>
                        <div
                          dir="ltr"
                          className="text-[length:var(--text-gw-sub)] font-bold text-pitch-strong"
                        >
                          {gw0.toFixed(1)} / {xp5.toFixed(1)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : targetRouteReport ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-slate-50 p-2.5">
                  <div className="flex items-center gap-2">
                    <PlayerImage
                      code={targetRouteReport.targetPlayer.code}
                      alt={targetRouteReport.targetPlayer.webName}
                      size={40}
                      className="size-9 rounded-full"
                    />
                    <div>
                      <div className="text-xs font-extrabold text-navy">
                        {displayName(
                          targetRouteReport.targetPlayer.id,
                          targetRouteReport.targetPlayer.webName,
                          targetRouteReport.targetPlayer.webNameAr
                        )}
                      </div>
                      <div className="text-micro font-bold text-muted-foreground tabular-nums">
                        {targetRouteReport.targetPlayer.team.shortName} ·{" "}
                        {format(copy.verdict.bankPill, {
                          value: (
                            targetRouteReport.targetPlayer.nowCost / 10
                          ).toFixed(1),
                        })}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTargetId(null)}
                    className="cursor-pointer rounded-lg border border-border bg-white px-2.5 py-1 text-micro font-extrabold text-navy hover:bg-slate-100"
                  >
                    {copy.unlock.clearTarget}
                  </button>
                </div>

                {targetRouteReport.routes.length === 0 ? (
                  <p className="rounded-xl border border-border bg-slate-50 p-3 text-center text-xs text-muted-foreground">
                    {format(copy.unlock.noRoute, {
                      cost: (
                        targetRouteReport.targetPlayer.nowCost / 10
                      ).toFixed(1),
                    })}
                  </p>
                ) : (
                  targetRouteReport.routes.map((route, idx) => {
                    const timing = routeTimingLabel(
                      route.timingKind,
                      Math.min(FPL_FINAL_GW, gwState.gameweekId + 1),
                      copy.unlock
                    );
                    return (
                      <div
                        key={route.id}
                        className="doctor-plan-card rounded-2xl border border-border bg-card p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-micro font-extrabold text-navy">
                            {format(copy.unlock.routeLabel, { num: idx + 1 })} ·{" "}
                            {routeKindLabel(route.routeKind, copy.unlock)}
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
                              timing.toneClass
                            )}
                          >
                            {timing.label}
                          </span>
                        </div>
                        <div className="mt-2 space-y-1.5">
                          {route.legs.map((leg) => (
                            <div
                              key={`${leg.outPlayer.player.id}-${leg.inPlayer.id}`}
                              className="flex items-center justify-between gap-2 text-xs font-bold"
                            >
                              <span className="truncate text-danger">
                                {displayName(
                                  leg.outPlayer.player.id,
                                  leg.outPlayer.player.webName,
                                  leg.outPlayer.player.webNameAr
                                )}
                              </span>
                              <ArrowRight
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-navy/45 rtl:rotate-180"
                              />
                              <span className="truncate text-navy">
                                {displayName(
                                  leg.inPlayer.id,
                                  leg.inPlayer.webName,
                                  leg.inPlayer.webNameAr
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                          <span
                            dir="ltr"
                            className="inline-flex items-center gap-1.5 text-micro font-extrabold text-pitch-strong tabular-nums"
                          >
                            <span>
                              {format(dictionary.planner.pitch.xptsUnit, {
                                pts: `${route.horizonXiNetGain >= 0 ? "+" : ""}${route.horizonXiNetGain.toFixed(1)}`,
                              })}
                            </span>
                            <span>
                              {format(copy.verdict.bankPill, {
                                value: (route.bankAfterTenths / 10).toFixed(1),
                              })}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onExecuteComboMoves(
                                route.legs.map((l) => ({
                                  outId: l.outPlayer.player.id,
                                  inId: l.inPlayer.id,
                                })),
                                { autoOptimizeLineup: false }
                              )
                            }
                            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-navy px-3 py-1 text-micro font-extrabold text-pitch hover:bg-navy-light"
                          >
                            <Check aria-hidden="true" className="size-3" />
                            <span>{copy.unlock.applyRoute}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
