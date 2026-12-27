"use client";

import { useDeferredValue, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CalendarClock,
  Check,
  Clock,
  Crown,
  Lock,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  ChipEvaluationDetailOut,
  DoctorSuggestBundleResponse,
  OptimizerChipCode,
  OptimizerChipMode,
  OptimizerTransferLegOut,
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

function formatFtCount(
  count: number,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): string {
  if (count === 1) return v2.ftCountSingle;
  if (count === 2) return v2.ftCountDual;
  return format(v2.ftCountPlural, { count });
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
        subtitle: format(v2.verdictEmergencyHitSub, { gain: gainStr, gws }),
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

function formatLegReason(
  leg: OptimizerTransferLegOut,
  locale: Locale,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): string {
  const m = leg.reason_meta ?? {};
  switch (leg.reason_code) {
    case "funding_enabler": {
      const fundedName =
        locale === "ar"
          ? String(m.funded_player_name_ar || m.funded_player_name || "")
          : String(m.funded_player_name || "");
      const cashTenths = Number(m.cash_freed_tenths ?? 0);
      return format(v2.reasonFundingEnabler, {
        player: fundedName,
        cash: (Math.max(0, cashTenths) / 10).toFixed(1),
      });
    }
    case "injury_replacement":
      return v2.reasonInjury;
    case "blank_gw_cover":
      return format(v2.reasonBlankGw, { gw: Number(m.out_gw ?? 0) });
    case "double_gw_target":
      return format(v2.reasonDoubleGw, { gw: Number(m.dgw ?? 0) });
    case "captaincy_upgrade":
      return format(v2.reasonCaptaincy, {
        xp: Number(m.captain_xp ?? leg.in_player.gw_xp).toFixed(1),
      });
    case "clean_sheet_odds":
      return format(v2.reasonCleanSheet, { pct: Number(m.cs_pct ?? 0) });
    case "goal_threat_odds":
      return format(v2.reasonGoalThreat, { pct: Number(m.goal_pct ?? 0) });
    case "fixture_swing":
      return format(v2.reasonFixtureSwing, {
        green: Number(m.green_gws ?? 3),
        total: Number(m.horizon_len ?? 6),
      });
    case "elite_consensus_buy":
      return format(v2.reasonEliteBuy, {
        pct: Number(m.elite_own_pct ?? 0),
      });
    case "starter_upgrade":
    default:
      if (leg.weighted_5gw_xp_delta <= 0.05) {
        return v2.reasonSquadRebalance;
      }
      if (m.is_gw0_starter === false) {
        return format(v2.reasonSquadDepth, {
          gain: leg.weighted_5gw_xp_delta.toFixed(1),
        });
      }
      return format(v2.reasonStarterUpgrade, {
        gain: leg.weighted_5gw_xp_delta.toFixed(1),
      });
  }
}

function formatChipMetric(
  ev: ChipEvaluationDetailOut,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): string {
  const val =
    ev.chip === "wildcard" || ev.chip === "free_hit"
      ? `${ev.score_value >= 0 ? "+" : ""}${ev.score_value.toFixed(1)}`
      : ev.score_value.toFixed(1);
  const thr = ev.threshold.toFixed(1);
  if (ev.chip === "wildcard") return format(v2.chipMetricWc, { val, thr });
  if (ev.chip === "free_hit") return format(v2.chipMetricFh, { val, thr });
  if (ev.chip === "bench_boost") return format(v2.chipMetricBb, { val, thr });
  return format(v2.chipMetricTc, { val, thr });
}

function formatChipReason(
  ev: ChipEvaluationDetailOut,
  v2: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["v2"]
): string {
  if (!ev.available) return v2.chipUnavailable;
  if (!ev.triggered) return v2.chipReasonSave;
  switch (ev.reason_code) {
    case "wc_xp_surge":
      return format(v2.chipReasonWcXp, { val: ev.score_value.toFixed(1) });
    case "wc_squad_crisis":
      return format(v2.chipReasonWcCrisis, {
        count: Number(ev.meta?.problems_count ?? 4),
      });
    case "fh_blank_gw_crisis":
      return format(v2.chipReasonFhBgw, {
        count: Number(ev.meta?.playing_starters ?? 0),
      });
    case "fh_ceiling_surge":
      return format(v2.chipReasonFhSurge, { val: ev.score_value.toFixed(1) });
    case "bb_dgw_trigger":
    case "bb_high_bench_xp":
      return format(v2.chipReasonBbTrigger, { val: ev.score_value.toFixed(1) });
    case "tc_dgw_captain_monster":
    case "tc_late_season_sgw_haul":
    case "tc_dgw_monster":
    case "tc_late_season_sgw":
      return format(v2.chipReasonTcTrigger, { val: ev.score_value.toFixed(1) });
    default:
      return v2.chipReasonSave;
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
  return {
    label: `${fx.opponentShort.toUpperCase()} ${fx.isHome ? homeCode : awayCode}`,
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
  const chips = optimizerBundle?.chips ?? null;

  const handleConfirmApplyPlan = () => {
    if (!suggest || suggest.transfers.length === 0) return;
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

  const maxSuggestGw = getDoctorSuggestMaxGw(baseGw);
  const isGwWithinSuggestWindow = isDoctorSuggestAvailableForGw(
    gwState.gameweekId,
    baseGw
  );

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
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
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
          <Sparkles aria-hidden="true" className="size-5" />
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
      {/* Clean 2-Tab Sub-Mode Switcher (`GW Plan` | `Get Player`) */}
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
                <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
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

            {/* Active Lock / Exclude Constraint Strip (visible immediately above cards) */}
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
                      <Lock aria-hidden="true" className="size-3 text-pitch-strong" />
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
                        {v2.excludedTag}: {displayName(pid, p.webName, p.webNameAr)}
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

            {/* Calm Shimmer Loading State */}
            {isLoading && !suggest ? (
              <div className="doctor-verdict-navy rounded-2xl p-4 text-white">
                <div className="flex items-center gap-2 text-xs font-extrabold text-pitch">
                  <RefreshCw aria-hidden="true" className="size-3.5 animate-spin" />
                  <span>{format(v2.solvingTitle, { gw: gwState.gameweekId })}</span>
                </div>
                <p className="mt-1.5 text-xs text-white/75">{v2.solvingSub}</p>
                <div className="doctor-analyzing-shimmer mt-3 h-2 w-full rounded-full" />
              </div>
            ) : null}

            {/* Clean Error / Retry State */}
            {!isLoading && errorCode && !suggest ? (
              <div className="rounded-2xl border border-danger/25 bg-danger/5 p-4 text-center">
                <p className="font-heading text-sm font-extrabold text-navy">
                  {v2.errorTitle}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {v2.errorSub}
                </p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-navy px-4 py-1.5 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light"
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                  <span>{v2.retryCta}</span>
                </button>
              </div>
            ) : null}

            {/* Authoritative Python HiGHS Verdict Card */}
            {suggest ? (
              <div className="doctor-panel-enter space-y-3">
                {(() => {
                  const { title, subtitle } = formatVerdictCopy(suggest, v2);
                  const capPlayer = playerMap.get(suggest.captain_id);
                  const vcPlayer = playerMap.get(suggest.vice_captain_id);
                  const horizonCount = Math.max(1, suggest.horizon_gws.length);
                  const hasMoves = suggest.transfers.length > 0;

                  return (
                    <div className="doctor-verdict-navy relative overflow-hidden rounded-2xl p-4 text-white">
                      {isLoading ? (
                        <div className="doctor-analyzing-shimmer absolute inset-x-0 top-0 h-1" />
                      ) : null}

                      {/* Top Badges Row (clean single analysis horizon badge) */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-0.5 text-micro font-extrabold tracking-wide text-pitch">
                          <Sparkles aria-hidden="true" className="size-3" />
                          <span>
                            {format(copy.verdict.badge, { gw: suggest.gw })}
                          </span>
                        </span>
                        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-micro font-bold text-white/85 tabular-nums">
                          {horizonCount === 1
                            ? v2.engineBadgeSingle
                            : format(v2.engineBadge, { gws: horizonCount })}
                        </span>
                      </div>

                      {/* Headline & Concise Doctor Verdict */}
                      <h3 className="mt-2.5 font-heading text-base font-extrabold leading-snug text-white">
                        {title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-white/80">
                        {subtitle}
                      </p>

                      {/* 4-Metric Impact Bar */}
                      <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-xl bg-white/8 p-2 text-center">
                        <div>
                          <div className="text-[length:var(--text-gw-sub)] font-bold text-white/65">
                            {format(v2.horizonLabel, { gws: horizonCount })}
                          </div>
                          <div
                            dir="ltr"
                            className="mt-0.5 font-heading text-xs font-extrabold text-pitch tabular-nums"
                          >
                            {suggest.weighted_5gw_net_gain >= 0 ? "+" : ""}
                            {suggest.weighted_5gw_net_gain.toFixed(1)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[length:var(--text-gw-sub)] font-bold text-white/65">
                            {format(v2.gwGainLabel, { gw: suggest.gw })}
                          </div>
                          <div
                            dir="ltr"
                            className="mt-0.5 font-heading text-xs font-extrabold text-white tabular-nums"
                          >
                            {suggest.gw1_net_gain >= 0 ? "+" : ""}
                            {suggest.gw1_net_gain.toFixed(1)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[length:var(--text-gw-sub)] font-bold text-white/65">
                            {v2.bankAfterLabel}
                          </div>
                          <div
                            dir="ltr"
                            className="mt-0.5 font-heading text-xs font-extrabold text-white tabular-nums"
                          >
                            {format(copy.verdict.bankPill, {
                              value: (suggest.remaining_bank / 10).toFixed(1),
                            })}
                          </div>
                        </div>
                        <div>
                          <div className="text-[length:var(--text-gw-sub)] font-bold text-white/65">
                            {format(v2.ftAfterLabel, {
                              gw: Math.min(FPL_FINAL_GW, suggest.gw + 1),
                            })}
                          </div>
                          <div className="mt-0.5 font-heading text-xs font-extrabold text-white tabular-nums">
                            {formatFtCount(suggest.free_transfers_after, v2)}
                          </div>
                        </div>
                      </div>

                      {/* Projected Formation & Captaincy Strip */}
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5 text-micro font-bold text-white/80">
                        <span className="tabular-nums">
                          {format(v2.formationLine, {
                            formation: suggest.formation,
                            pts: suggest.gw1_xi_xp_after.toFixed(1),
                          })}
                        </span>
                        {capPlayer && vcPlayer ? (
                          <span className="inline-flex items-center gap-1 text-pitch">
                            <Crown aria-hidden="true" className="size-3" />
                            <span>
                              {format(v2.captainLine, {
                                captain: displayName(
                                  capPlayer.id,
                                  capPlayer.webName,
                                  capPlayer.webNameAr
                                ),
                                vice: displayName(
                                  vcPlayer.id,
                                  vcPlayer.webName,
                                  vcPlayer.webNameAr
                                ),
                              })}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      {/* Apply CTA or Inline Review & Apply Confirmation */}
                      {hasMoves ? (
                        <div className="mt-3">
                          {!confirmOpen ? (
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => setConfirmOpen(true)}
                              className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-pitch px-4 py-2 text-xs font-extrabold text-navy shadow-sm transition-transform hover:brightness-105 active:translate-y-px disabled:cursor-wait disabled:opacity-60"
                            >
                              <Check aria-hidden="true" className="size-4 stroke-3" />
                              <span>
                                {suggest.chip_mode === "wildcard" ||
                                suggest.chip_mode === "free_hit"
                                  ? format(v2.applyRebuildCta, {
                                      chip: chipDisplayName(
                                        suggest.chip_mode,
                                        v2
                                      ),
                                      count: suggest.transfers.length,
                                    })
                                  : format(v2.applyMovesCta, {
                                      count: suggest.transfers.length,
                                    })}
                              </span>
                              {suggest.hit_cost > 0 ? (
                                <span className="rounded-md bg-navy/15 px-1.5 py-0.5 text-micro font-extrabold text-navy">
                                  {format(v2.hitCostTag, {
                                    pts: suggest.hit_cost,
                                  })}
                                </span>
                              ) : null}
                            </button>
                          ) : (
                            <div className="rounded-xl border border-pitch/35 bg-white/10 p-3">
                              <p className="text-xs font-extrabold text-white">
                                {format(v2.confirmApplyTitle, {
                                  gw: suggest.gw,
                                })}
                              </p>
                              <label className="mt-2 flex cursor-pointer items-center gap-2 text-micro font-bold text-white/85">
                                <input
                                  type="checkbox"
                                  checked={applyWithOptimalXi}
                                  onChange={(e) =>
                                    setApplyWithOptimalXi(e.target.checked)
                                  }
                                  className="size-4 rounded accent-pitch"
                                />
                                <span>{v2.confirmOptXiLabel}</span>
                              </label>
                              <div className="mt-2.5 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={handleConfirmApplyPlan}
                                  className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-pitch px-3 py-1.5 text-xs font-extrabold text-navy hover:brightness-105"
                                >
                                  <Check aria-hidden="true" className="size-3.5 stroke-3" />
                                  <span>{v2.confirmApplyBtn}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmOpen(false)}
                                  className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                                >
                                  {v2.cancelBtn}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })()}

                {/* Transfer Legs with Honest Reason Tags & Keep / Exclude Controls */}
                {suggest.transfers.length > 0 ? (
                  <div className="space-y-2">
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
                      const reasonText = formatLegReason(leg, locale, v2);
                      const elitePct = Number(
                        leg.reason_meta?.elite_own_pct ?? 0
                      );
                      const showElitePill =
                        elitePct >= 15 &&
                        leg.reason_code !== "elite_consensus_buy" &&
                        leg.reason_code !== "funding_enabler";
                      const isEnabler = leg.reason_code === "funding_enabler";
                      const posExcluded =
                        excludedCountByPos[leg.in_player.position_id] ?? 0;
                      const noStrongerAlts = posExcluded >= MAX_EXCLUDED_PER_POS;

                      return (
                        <div
                          key={`${leg.out_player.player_id}-${leg.in_player.player_id}`}
                          className="doctor-plan-card rounded-2xl border border-border bg-card p-3"
                        >
                          {/* Out -> In Player Row */}
                          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                            {/* OUT */}
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPlayerDossier(leg.out_player.player_id)
                              }
                              className="flex min-w-0 cursor-pointer items-center gap-2 text-start hover:opacity-85"
                            >
                              {outP ? (
                                <PlayerImage
                                  code={outP.code}
                                  alt={outName}
                                  size={40}
                                  className="size-9 shrink-0 rounded-full"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-extrabold text-danger">
                                  {outName}
                                </div>
                                <div className="flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
                                  {outP ? (
                                    <TeamBadge
                                      code={outP.team.code}
                                      shortName={outP.team.shortName}
                                      className="size-3.5"
                                    />
                                  ) : null}
                                  <span>{leg.out_player.team_short}</span>
                                  <span>·</span>
                                  <span dir="ltr">
                                    {format(copy.verdict.bankPill, {
                                      value: (leg.out_selling_price / 10).toFixed(1),
                                    })}
                                  </span>
                                </div>
                              </div>
                            </button>

                            <ArrowRight
                              aria-hidden="true"
                              className="size-4 shrink-0 text-navy/45 rtl:rotate-180"
                            />

                            {/* IN */}
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPlayerDossier(leg.in_player.player_id)
                              }
                              className="flex min-w-0 cursor-pointer items-center gap-2 text-start hover:opacity-85"
                            >
                              {inP ? (
                                <PlayerImage
                                  code={inP.code}
                                  alt={inName}
                                  size={40}
                                  className="size-9 shrink-0 rounded-full ring-2 ring-pitch/60"
                                />
                              ) : null}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-extrabold text-navy">
                                  {inName}
                                </div>
                                <div className="flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
                                  {inP ? (
                                    <TeamBadge
                                      code={inP.team.code}
                                      shortName={inP.team.shortName}
                                      className="size-3.5"
                                    />
                                  ) : null}
                                  <span>{leg.in_player.team_short}</span>
                                  <span>·</span>
                                  <span dir="ltr">
                                    {format(copy.verdict.bankPill, {
                                      value: (leg.in_cost / 10).toFixed(1),
                                    })}
                                  </span>
                                </div>
                              </div>
                            </button>
                          </div>

                          {/* Honest Reason Pill + Delta */}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-md px-2 py-0.5 text-micro font-extrabold",
                                  isEnabler
                                    ? "bg-slate-100 text-navy"
                                    : "bg-pitch/15 text-pitch-strong"
                                )}
                              >
                                {reasonText}
                              </span>
                              {showElitePill ? (
                                <span className="inline-flex items-center rounded-md bg-navy/8 px-1.5 py-0.5 text-micro font-bold text-navy tabular-nums">
                                  {format(v2.eliteOwnPill, { pct: elitePct })}
                                </span>
                              ) : null}
                            </div>
                            <span
                              dir="ltr"
                              className={cn(
                                "font-heading text-xs font-extrabold tabular-nums",
                                leg.weighted_5gw_xp_delta >= 0
                                  ? "text-pitch-strong"
                                  : "text-muted-foreground"
                              )}
                            >
                              {format(dictionary.planner.pitch.xptsUnit, {
                                pts: `${leg.weighted_5gw_xp_delta >= 0 ? "+" : ""}${leg.weighted_5gw_xp_delta.toFixed(1)}`,
                              })}
                            </span>
                          </div>

                          {/* Tactile Keep / Other Target Controls */}
                          {onToggleDoctorLock || onToggleDoctorExclude ? (
                            <div className="mt-2 flex items-center gap-1.5">
                              {onToggleDoctorLock ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onToggleDoctorLock(leg.out_player.player_id)
                                  }
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-slate-50 px-2 py-0.5 text-micro font-bold text-navy/80 transition-colors hover:border-navy/30 hover:text-navy"
                                >
                                  <Lock aria-hidden="true" className="size-3" />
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
                                      : "cursor-pointer border-border bg-slate-50 text-navy/80 hover:border-danger/40 hover:text-danger"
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
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {/* Rotation & Minutes Watch Alerts (including Admin `doctor_note`) */}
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

                {/* Chip Strategy Card (SAVE by default, strict triggers + 1-click WC/FH preview) */}
                {chips ? (
                  <div className="rounded-2xl border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy">
                        {chips.recommended_chip === "save" ? (
                          <ShieldCheck
                            aria-hidden="true"
                            className="size-4 text-pitch-strong"
                          />
                        ) : (
                          <Zap
                            aria-hidden="true"
                            className="size-4 text-warning"
                          />
                        )}
                        <span>
                          {format(v2.chipsCardTitle, { gw: chips.gw })}
                        </span>
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-micro font-extrabold",
                          chips.recommended_chip === "save"
                            ? "bg-slate-100 text-navy"
                            : "bg-pitch/20 text-pitch-strong"
                        )}
                      >
                        {chips.recommended_chip === "save"
                          ? v2.chipsSaveTitle
                          : format(v2.chipsPlayTitle, {
                              chip: chipDisplayName(chips.recommended_chip, v2),
                            })}
                      </span>
                    </div>

                    {chips.recommended_chip === "save" ? (
                      <p className="mt-1 text-micro text-muted-foreground">
                        {format(v2.chipsSaveSub, { gw: chips.gw })}
                      </p>
                    ) : null}

                    <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                      {chips.evaluations.map((ev) => {
                        const canPreview =
                          ev.available &&
                          (ev.chip === "wildcard" || ev.chip === "free_hit");
                        const isActivePreview = chipPreviewMode === ev.chip;
                        return (
                          <div
                            key={ev.chip}
                            className={cn(
                              "rounded-xl border p-2",
                              ev.triggered
                                ? "border-pitch-strong/45 bg-pitch/10"
                                : "border-border/80 bg-slate-50/70"
                            )}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-micro font-extrabold text-navy">
                                {chipDisplayName(ev.chip, v2)}
                              </span>
                              <span
                                dir="ltr"
                                className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums"
                              >
                                {ev.available
                                  ? formatChipMetric(ev, v2)
                                  : v2.chipUnavailable}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[length:var(--text-gw-sub)] leading-snug text-muted-foreground">
                              {formatChipReason(ev, v2)}
                            </p>
                            {canPreview ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeChipPreviewMode(
                                    isActivePreview ? "none" : ev.chip
                                  )
                                }
                                className={cn(
                                  "mt-1.5 inline-flex min-h-7 w-full cursor-pointer items-center justify-center rounded-lg px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold transition-colors",
                                  isActivePreview
                                    ? "bg-navy text-pitch"
                                    : "border border-border bg-white text-navy hover:bg-slate-100"
                                )}
                              >
                                {isActivePreview
                                  ? v2.chipsExitPreviewBtn
                                  : format(v2.chipsPreviewBtn, {
                                      chip: chipDisplayName(ev.chip, v2),
                                    })}
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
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
                                className={cn(
                                  "rounded px-1 py-0.2 text-[length:var(--text-gw-sub)] font-extrabold",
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
                        <div dir="ltr" className="text-xs font-extrabold text-navy">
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
