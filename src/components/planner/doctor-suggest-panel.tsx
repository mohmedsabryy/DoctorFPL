"use client";

import { useDeferredValue, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Compass,
  Crown,
  Flame,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  FPL_FINAL_GW,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  resolveTransferPriceUrgency,
  solveTargetPlayerRoutes,
} from "@/lib/planner-engine";
import type {
  DoctorCaptainPick,
  DoctorCaptainReasonKind,
  DoctorComboPlan,
  DoctorComboPlanKind,
  DoctorRouteTimingKind,
  DoctorSuggestReport,
  DoctorTargetRouteKind,
  DoctorTransferLeg,
  PlannerDataset,
  PlannerGwFixtureTile,
  PlannerNextGwSlot,
  PlannerPriceSignalMap,
  PlannerTransferMove,
  ResolvedPlannerGwState,
  SmartUpgradeReasonKind,
} from "@/lib/planner-types";
import {
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import type { FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

type SuggestSubMode = "advice" | "unlock";

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

const SLOT_GRID_COLS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

function formatFixtureTileText(
  fixtures: ReadonlyArray<PlannerGwFixtureTile>,
  homeCode: string,
  awayCode: string,
  bgwLabel: string
): { label: string; fdrClass: string; isBlank: boolean } {
  if (fixtures.length === 0) {
    return {
      label: bgwLabel,
      fdrClass: "border border-dashed border-slate-300 bg-slate-100 text-muted-foreground",
      isBlank: true,
    };
  }
  if (fixtures.length >= 2) {
    const bestDiff = Math.min(...fixtures.map((f) => f.difficulty));
    const joined = fixtures
      .slice(0, 2)
      .map((f) => `${f.opponentShort.toUpperCase()}${f.isHome ? homeCode : awayCode}`)
      .join("+");
    return {
      label: joined,
      fdrClass: FDR_PILL_CLASSES[bestDiff] ?? "bg-fdr-2 text-navy",
      isBlank: false,
    };
  }
  const fx = fixtures[0]!;
  const venue = fx.isHome ? homeCode : awayCode;
  return {
    label: `${fx.opponentShort.toUpperCase()} ${venue}`,
    fdrClass: FDR_PILL_CLASSES[fx.difficulty] ?? "bg-fdr-3 text-navy",
    isBlank: false,
  };
}

function legReasonLabel(
  kind: SmartUpgradeReasonKind,
  reasons: ReturnType<typeof getDictionary>["planner"]["market"]["reasons"]
): string {
  switch (kind) {
    case "fix_injury":
      return reasons.fixInjury;
    case "fix_non_playing":
      return reasons.fixNonPlaying;
    case "fix_blank":
      return reasons.fixBlank;
    case "captain_upgrade":
      return reasons.captainUpgrade;
    case "dgw_target":
      return reasons.dgwTarget;
    case "oop_attacker":
      return reasons.oopAttacker;
    case "defcon_floor":
      return reasons.defconFloor;
    case "talisman_edge":
      return reasons.talismanEdge;
    case "leaky_opponent_def":
      return reasons.leakyOpponentDef;
    case "rising_trend":
      return reasons.risingTrend;
    case "due_haul":
      return reasons.dueHaul;
    case "funding_enabler":
      return reasons.fundingEnabler;
    case "club_slot_unlock":
      return reasons.clubSlotUnlock;
    case "nailed_upgrade":
      return reasons.nailedUpgrade;
    case "fixture_swing":
      return reasons.fixtureSwing;
    case "starter_upgrade":
      return reasons.starterUpgrade;
  }
}

function captainReasonLabel(
  kind: DoctorCaptainReasonKind,
  reasons: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["captaincy"]["reasons"]
): string {
  switch (kind) {
    case "dgw_standout":
      return reasons.dgwStandout;
    case "home_banker":
      return reasons.homeBanker;
    case "template_shield":
      return reasons.templateShield;
    case "highest_xpts":
      return reasons.highestXpts;
    case "oop_dual_ceiling":
      return reasons.oopDualCeiling;
    case "talisman_monopoly":
      return reasons.talismanMonopoly;
    case "leaky_defence_exploit":
      return reasons.leakyDefenceExploit;
    case "rising_form_surge":
      return reasons.risingFormSurge;
    case "defcon_plus_attack":
      return reasons.defconPlusAttack;
    case "low_own_explosive":
      return reasons.lowOwnExplosive;
    case "set_piece_punt":
      return reasons.setPiecePunt;
    case "green_fixture_punt":
      return reasons.greenFixturePunt;
    case "lowest_own_attacker":
      return reasons.lowestOwnAttacker;
  }
}

function planKindLabel(
  kind: DoctorComboPlanKind,
  plansCopy: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["plans"]
): string {
  switch (kind) {
    case "primary_optimal":
      return plansCopy.kindOptimal;
    case "funding_combo":
      return plansCopy.kindFunding;
    case "save_ft_single":
      return plansCopy.kindSaveFt;
    case "tactical_alt":
      return plansCopy.kindAlt;
  }
}

function routeKindLabel(
  kind: DoctorTargetRouteKind,
  unlockCopy: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["unlock"]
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
  unlockCopy: ReturnType<typeof getDictionary>["planner"]["doctorSuggest"]["unlock"]
): { text: string; toneClass: string } {
  switch (kind) {
    case "execute_free_now":
      return {
        text: unlockCopy.timingFreeNow,
        toneClass: "bg-pitch-soft text-pitch-strong",
      };
    case "hit_worth_it_now":
      return {
        text: unlockCopy.timingHitWorthNow,
        toneClass: "bg-pitch-soft text-pitch-strong",
      };
    case "roll_for_next_gw":
      return {
        text: format(unlockCopy.timingRollNext, { nextGw }),
        toneClass: "bg-sky-soft text-sky-strong",
      };
    case "multi_gw_or_wc":
      return {
        text: unlockCopy.timingMultiOrWc,
        toneClass: "bg-gold-soft text-gold-strong",
      };
  }
}

function HorizonSlotStrip({
  slots,
  homeCode,
  awayCode,
  bgwLabel,
}: {
  slots: ReadonlyArray<PlannerNextGwSlot>;
  homeCode: string;
  awayCode: string;
  bgwLabel: string;
}) {
  const visible = slots.slice(0, 4);
  if (visible.length === 0) return null;
  const colsClass = SLOT_GRID_COLS[visible.length] ?? "grid-cols-4";

  return (
    <div className={cn("mt-1.5 grid gap-1", colsClass)}>
      {visible.map((slot) => {
        const tile = formatFixtureTileText(
          slot.fixtures,
          homeCode,
          awayCode,
          bgwLabel
        );
        return (
          <span
            key={slot.gameweekId}
            dir={tile.isBlank ? undefined : "ltr"}
            className={cn(
              "flex h-4.5 items-center justify-center rounded-xs px-1 text-center font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold truncate uppercase",
              tile.fdrClass
            )}
          >
            {tile.label}
          </span>
        );
      })}
    </div>
  );
}

function LegComparisonBlock({
  leg,
  gw,
  horizonGwsCount,
  dictionary,
  onOpenPlayerDossier,
}: {
  leg: DoctorTransferLeg;
  gw: number;
  horizonGwsCount: number;
  dictionary: ReturnType<typeof getDictionary>;
  onOpenPlayerDossier: (playerId: number) => void;
}) {
  const dsCopy = dictionary.planner.doctorSuggest;
  const marketCopy = dictionary.planner.market;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;
  const reasonText = legReasonLabel(leg.reasonKind, marketCopy.reasons);

  const deltaTenths = leg.priceDeltaTenths;
  const deltaSign = deltaTenths > 0 ? "+" : deltaTenths < 0 ? "-" : "";
  const absDeltaStr = (Math.abs(deltaTenths) / 10).toFixed(1);

  return (
    <div className="rounded-xl border border-border/80 bg-slate-50/75 p-2">
      {/* Reason + Price Delta Strip */}
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md bg-navy/8 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-navy">
          <Zap aria-hidden="true" className="size-2.5 text-pitch-strong" />
          <span>{reasonText}</span>
        </span>
        {deltaTenths !== 0 ? (
          <span
            dir="ltr"
            className={cn(
              "font-heading text-[length:var(--text-gw-sub)] font-bold tabular-nums",
              deltaTenths < 0 ? "text-pitch-strong" : "text-muted-foreground"
            )}
          >
            {deltaSign}
            {format(dictionary.planner.hud.bankValue, { value: absDeltaStr })}
          </span>
        ) : null}
      </div>

      {/* OUT Row */}
      <div className="rounded-lg border border-border/70 bg-slate-100/80 p-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenPlayerDossier(leg.outPlayer.player.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-start focus-visible:outline-none"
          >
            <span className="shrink-0 rounded-xs bg-danger/12 px-1 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold text-danger uppercase">
              {dsCopy.plans.outTag}
            </span>
            <span className="size-7 shrink-0 overflow-hidden rounded-md border border-border bg-white opacity-85">
              <PlayerImage
                code={leg.outPlayer.player.code}
                alt=""
                size={110}
                className="player-avatar-face-zoom size-full object-cover object-top"
              />
            </span>
            <span className="min-w-0 flex-1 overflow-hidden">
              <span
                dir="ltr"
                className="block truncate font-sans text-xs font-bold text-muted-foreground line-through"
              >
                {leg.outPlayer.player.webName}
              </span>
              <span
                dir="ltr"
                className="flex items-center gap-1 text-[length:var(--text-gw-sub)] font-semibold text-muted-foreground tabular-nums"
              >
                <TeamBadge
                  code={leg.outPlayer.player.team.code}
                  shortName={leg.outPlayer.player.team.shortName}
                  className="size-3 shrink-0"
                />
                <span>{leg.outPlayer.player.team.shortName}</span>
                <span>·</span>
                <span>
                  {format(dictionary.planner.hud.bankValue, {
                    value: (leg.outSellingPrice / 10).toFixed(1),
                  })}
                </span>
              </span>
            </span>
          </button>

          <div className="flex shrink-0 flex-col items-end gap-0.5 whitespace-nowrap text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
            <span>
              {format(dsCopy.plans.gwXpShort, {
                gw,
                pts: leg.outGwXpts.toFixed(1),
              })}
            </span>
            {horizonGwsCount > 1 ? (
              <span>
                {format(dsCopy.plans.horizonXpShort, {
                  gws: horizonGwsCount,
                  pts: leg.outHorizonXpts.toFixed(1),
                })}
              </span>
            ) : null}
          </div>
        </div>

        <HorizonSlotStrip
          slots={leg.outHorizonSlots}
          homeCode={homeCode}
          awayCode={awayCode}
          bgwLabel={dsCopy.plans.bgwChip}
        />
      </div>

      {/* IN Row */}
      <div className="mt-1 rounded-lg border border-pitch-strong/35 bg-white p-1.5 shadow-2xs">
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenPlayerDossier(leg.inPlayer.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-start focus-visible:outline-none"
          >
            <span className="shrink-0 rounded-xs bg-pitch-soft px-1 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold text-pitch-strong uppercase">
              {dsCopy.plans.inTag}
            </span>
            <span className="size-7 shrink-0 overflow-hidden rounded-md border border-pitch-strong/35 bg-slate-50">
              <PlayerImage
                code={leg.inPlayer.code}
                alt=""
                size={110}
                className="player-avatar-face-zoom size-full object-cover object-top"
              />
            </span>
            <span className="min-w-0 flex-1 overflow-hidden">
              <span
                dir="ltr"
                className="block truncate font-sans text-xs font-extrabold text-navy"
              >
                {leg.inPlayer.webName}
              </span>
              <span
                dir="ltr"
                className="flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-navy/80 tabular-nums"
              >
                <TeamBadge
                  code={leg.inPlayer.team.code}
                  shortName={leg.inPlayer.team.shortName}
                  className="size-3 shrink-0"
                />
                <span>{leg.inPlayer.team.shortName}</span>
                <span>·</span>
                <span>
                  {format(dictionary.planner.hud.bankValue, {
                    value: (leg.inCost / 10).toFixed(1),
                  })}
                </span>
              </span>
            </span>
          </button>

          <div className="flex shrink-0 flex-col items-end gap-0.5 whitespace-nowrap text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
            <span>
              {format(dsCopy.plans.gwXpShort, {
                gw,
                pts: leg.inGwXpts.toFixed(1),
              })}
            </span>
            {horizonGwsCount > 1 ? (
              <span>
                {format(dsCopy.plans.horizonXpShort, {
                  gws: horizonGwsCount,
                  pts: leg.inHorizonXpts.toFixed(1),
                })}
              </span>
            ) : null}
          </div>
        </div>

        <HorizonSlotStrip
          slots={leg.inHorizonSlots}
          homeCode={homeCode}
          awayCode={awayCode}
          bgwLabel={dsCopy.plans.bgwChip}
        />
      </div>
    </div>
  );
}

function CaptainPickCard({
  pick,
  dictionary,
  onMakeCaptain,
  onOpenPlayerDossier,
}: {
  pick: DoctorCaptainPick;
  dictionary: ReturnType<typeof getDictionary>;
  onMakeCaptain: (playerId: number) => void;
  onOpenPlayerDossier: (playerId: number) => void;
}) {
  const capCopy = dictionary.planner.doctorSuggest.captaincy;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;
  const bgwLabel = dictionary.planner.doctorSuggest.plans.bgwChip;
  const isNormal = pick.mode === "normal";

  const tile = formatFixtureTileText(
    pick.fixtures,
    homeCode,
    awayCode,
    bgwLabel
  );
  const reasonText = captainReasonLabel(pick.reasonKind, capCopy.reasons);

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-between rounded-xl p-2.5",
        isNormal ? "doctor-cap-normal" : "doctor-cap-diff"
      )}
    >
      <div>
        {/* Mode Badge + Ownership */}
        <div className="flex items-center justify-between gap-1">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
              isNormal
                ? "bg-pitch-soft text-pitch-strong"
                : "bg-sky-soft text-sky-strong"
            )}
          >
            {isNormal ? (
              <ShieldCheck aria-hidden="true" className="size-2.5 shrink-0" />
            ) : (
              <Flame aria-hidden="true" className="size-2.5 shrink-0" />
            )}
            <span>
              {isNormal ? capCopy.normalBadge : capCopy.aggressiveBadge}
            </span>
          </span>

          <span className="truncate text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
            {format(capCopy.ownTag, { own: pick.ownershipPct.toFixed(1) })}
          </span>
        </div>

        {/* Player Identity + Fixture + Projected Captain Points */}
        <button
          type="button"
          onClick={() => onOpenPlayerDossier(pick.node.player.id)}
          className="mt-2 flex w-full min-w-0 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
        >
          <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-50">
            <PlayerImage
              code={pick.node.player.code}
              alt=""
              size={110}
              className="player-avatar-face-zoom size-full object-cover object-top"
            />
          </span>

          <span className="min-w-0 flex-1 overflow-hidden">
            <span
              dir="ltr"
              className="block truncate font-sans text-xs font-extrabold text-navy"
            >
              {pick.node.player.webName}
            </span>

            <span className="mt-0.5 flex flex-wrap items-center gap-1">
              <span
                dir={tile.isBlank ? undefined : "ltr"}
                className={cn(
                  "rounded-xs px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                  tile.fdrClass
                )}
              >
                {tile.label}
              </span>
              <span
                dir="ltr"
                className="font-heading text-[length:var(--text-gw-sub)] font-extrabold whitespace-nowrap text-pitch-strong tabular-nums"
              >
                {format(capCopy.projectedPts, {
                  pts: pick.captainTotalPts.toFixed(1),
                  mult: pick.captainMultiplier,
                })}
              </span>
            </span>
          </span>
        </button>

        <p className="mt-1.5 truncate text-[length:var(--text-gw-sub)] font-semibold text-muted-foreground">
          {reasonText}
        </p>
      </div>

      {/* 1-Tap Set Captain Action */}
      <button
        type="button"
        disabled={pick.isCurrentCaptain}
        onClick={() => onMakeCaptain(pick.node.player.id)}
        className={cn(
          "mt-2 inline-flex h-7 w-full cursor-pointer items-center justify-center gap-1 rounded-lg text-chip-gw font-extrabold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          pick.isCurrentCaptain
            ? "cursor-default border border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
            : "bg-navy text-white hover:bg-navy-light"
        )}
      >
        {pick.isCurrentCaptain ? (
          <>
            <Check aria-hidden="true" className="size-3 stroke-3" />
            <span>{capCopy.activeCaptain}</span>
          </>
        ) : (
          <span>{capCopy.setCaptain}</span>
        )}
      </button>
    </div>
  );
}

export function DoctorSuggestPanel({
  locale,
  dataset,
  gwState,
  report,
  priceSignalsById,
  plannedChipsByGw,
  isFreeSetupGw,
  onExecuteComboMoves,
  onSwapStarterBench,
  onMakeCaptain,
  onOpenPlayerDossier,
}: {
  locale: Locale;
  dataset: PlannerDataset;
  gwState: ResolvedPlannerGwState;
  report: DoctorSuggestReport;
  priceSignalsById?: PlannerPriceSignalMap;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  isFreeSetupGw: boolean;
  onExecuteComboMoves: (moves: ReadonlyArray<PlannerTransferMove>) => void;
  onSwapStarterBench: (starterId: number, benchId: number) => boolean;
  onMakeCaptain: (playerId: number) => void;
  onOpenPlayerDossier: (playerId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const dsCopy = dictionary.planner.doctorSuggest;
  const marketCopy = dictionary.planner.market;
  const chipsCopy = dictionary.planner.chips;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;

  const [subMode, setSubMode] = useState<SuggestSubMode>("advice");
  const [showMoreSingles, setShowMoreSingles] = useState(false);
  const [unlockSearch, setUnlockSearch] = useState("");
  const deferredUnlockSearch = useDeferredValue(unlockSearch);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);

  const gw = gwState.gameweekId;
  const nextGw = Math.min(FPL_FINAL_GW, gw + 1);

  const squadIdsSet = useMemo(
    () => new Set(gwState.squad.map((s) => s.player.id)),
    [gwState.squad]
  );

  // Pre-indexed normalized bilingual search haystacks (computed once per dataset)
  const searchHaystackById = useMemo(() => {
    const arClubs = dictionary.settings.clubs as Record<string, string>;
    const map = new Map<number, string>();
    for (const row of dataset.players) {
      const hay = [
        row.webName,
        row.firstName,
        row.secondName,
        row.webNameAr,
        playerArabicFallback(row.webName, row.webNameAr),
        row.team.name,
        row.team.shortName,
        arClubs[row.team.shortName],
      ]
        .filter((v): v is string => typeof v === "string" && v.length > 0)
        .map(normalizeSearchToken)
        .join(" ");
      map.set(row.id, hay);
    }
    return map;
  }, [dataset.players, dictionary.settings.clubs]);

  // Search results for "How to Get Player X?"
  const searchCandidates = useMemo(() => {
    const token = normalizeSearchToken(deferredUnlockSearch);
    if (!token) return [];

    return dataset.players
      .filter((row) => (searchHaystackById.get(row.id) ?? "").includes(token))
      .sort(
        (a, b) =>
          getPlayerGwXpts(b, gw) +
          getPlayerHorizonXpts(b, gw, report.horizonGwsCount) -
          (getPlayerGwXpts(a, gw) +
            getPlayerHorizonXpts(a, gw, report.horizonGwsCount)) ||
          b.totalPoints - a.totalPoints
      )
      .slice(0, 12);
  }, [
    deferredUnlockSearch,
    dataset.players,
    searchHaystackById,
    gw,
    report.horizonGwsCount,
  ]);

  const solverResult = useMemo(() => {
    if (selectedTargetId === null) return null;
    return solveTargetPlayerRoutes({
      targetPlayerId: selectedTargetId,
      gwState,
      dataset,
      isFreeSetupGw,
      plannedChipsByGw,
    });
  }, [selectedTargetId, gwState, dataset, isFreeSetupGw, plannedChipsByGw]);

  const verdictContent = useMemo(() => {
    const v = dsCopy.verdict;
    const chipName =
      report.recommendedChipCode === "wildcard"
        ? chipsCopy.names.wildcard
        : chipsCopy.names.freehit;

    switch (report.verdictKind) {
      case "balance_budget":
        return {
          title: format(v.balanceBudgetTitle, {
            deficit: (Math.abs(gwState.bankTenths) / 10).toFixed(1),
          }),
          body: v.balanceBudgetBody,
          pillClass: "bg-gold text-navy-deep",
        };
      case "chip_active":
        return {
          title: v.chipActiveTitle,
          body: format(v.chipActiveBody, { gw }),
          pillClass: "bg-pitch text-navy-deep",
        };
      case "crisis_chip":
        return {
          title: format(v.crisisChipTitle, { count: report.crisisCount }),
          body: format(v.crisisChipBody, { chip: chipName }),
          pillClass: "bg-gold text-navy-deep",
        };
      case "max_ft_use":
        return {
          title: v.maxFtTitle,
          body: v.maxFtBody,
          pillClass: "bg-gold text-navy-deep",
        };
      case "roll_ft":
        return {
          title: v.rollFtTitle,
          body: format(v.rollFtBody, { nextFt: report.nextGwFtIfRoll }),
          pillClass: "bg-sky-bright text-navy-deep",
        };
      case "take_hit":
        return {
          title: v.takeHitTitle,
          body: format(v.takeHitBody, { gws: report.horizonGwsCount }),
          pillClass: "bg-pitch text-navy-deep",
        };
      case "avoid_hit":
        return {
          title: v.avoidHitTitle,
          body: v.avoidHitBody,
          pillClass: "bg-gold text-navy-deep",
        };
      case "use_ft":
        return {
          title: v.useFtTitle,
          body: v.useFtBody,
          pillClass: "bg-pitch text-navy-deep",
        };
    }
  }, [
    dsCopy.verdict,
    chipsCopy.names,
    report.verdictKind,
    report.recommendedChipCode,
    report.crisisCount,
    report.nextGwFtIfRoll,
    report.horizonGwsCount,
    gwState.bankTenths,
    gw,
  ]);

  if (!gwState.isCompleteSquad) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="rounded-xl border border-dashed border-border bg-slate-50 p-6 text-center text-xs font-semibold leading-relaxed text-muted-foreground">
          {marketCopy.smartEmptyIncomplete}
        </div>
      </div>
    );
  }

  const renderPriceUrgencyBadge = (
    legs: ReadonlyArray<DoctorTransferLeg>
  ) => {
    const outIds = legs.map((l) => l.outPlayer.player.id);
    const inIds = legs.map((l) => l.inPlayer.id);
    const res = resolveTransferPriceUrgency(outIds, inIds, priceSignalsById);
    if (!res || !res.playerName || res.urgency === "safe_to_wait") {
      return null;
    }
    const isRise = res.urgency === "buy_tonight";
    return (
      <span
        className={cn(
          "rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
          isRise
            ? "bg-gold-soft text-navy"
            : "bg-destructive/12 text-destructive"
        )}
      >
        {format(
          isRise ? dsCopy.plans.priceBuyTonight : dsCopy.plans.priceSellTonight,
          { player: res.playerName }
        )}
      </span>
    );
  };

  const renderPlanCard = (plan: DoctorComboPlan, idx: number) => {
    const netVal = plan.horizonXiNetGain;
    const netSign = netVal >= 0 ? "+" : "";
    const gwSign = plan.gwXiNetGain >= 0 ? "+" : "";
    const labelTitle = idx === 0 ? dsCopy.plans.planA : dsCopy.plans.planB;
    const subTag = planKindLabel(plan.planKind, dsCopy.plans);

    return (
      <div key={plan.id} className="doctor-plan-card rounded-2xl p-2.5 sm:p-3">
        {/* Top Plan Header + 1-Tap Apply CTA */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="font-sans text-xs font-extrabold text-navy">
              {labelTitle}
            </span>
            <span className="rounded-md bg-navy/8 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy">
              {subTag}
            </span>
            <span
              className={cn(
                "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tabular-nums",
                plan.extraHitCost === 0
                  ? "bg-pitch-soft text-pitch-strong"
                  : "bg-gold-soft text-gold-strong"
              )}
            >
              {plan.extraHitCost === 0
                ? dsCopy.plans.freeTag
                : format(dsCopy.plans.hitTag, { cost: plan.extraHitCost })}
            </span>
            {renderPriceUrgencyBadge(plan.legs)}
          </div>

          <button
            type="button"
            onClick={() =>
              onExecuteComboMoves(
                plan.legs.map((l) => ({
                  outId: l.outPlayer.player.id,
                  inId: l.inPlayer.id,
                }))
              )
            }
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 text-xs font-extrabold text-navy-deep shadow-2xs transition-colors hover:bg-pitch-hover focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Sparkles aria-hidden="true" className="size-3 shrink-0" />
            <span>{dsCopy.plans.applyPlan}</span>
          </button>
        </div>

        {/* Transfer Legs */}
        <div className="mt-2 space-y-2">
          {plan.legs.map((leg) => (
            <LegComparisonBlock
              key={`${leg.outPlayer.player.id}-${leg.inPlayer.id}`}
              leg={leg}
              gw={gw}
              horizonGwsCount={plan.horizonGwsCount}
              dictionary={dictionary}
              onOpenPlayerDossier={onOpenPlayerDossier}
            />
          ))}
        </div>

        {/* Footer Net Gain & Remaining Bank */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2 text-[length:var(--text-gw-sub)] font-bold tabular-nums">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-md px-1.5 py-0.5 font-extrabold",
                netVal >= 0
                  ? "bg-pitch-soft text-pitch-strong"
                  : "bg-gold-soft text-gold-strong"
              )}
            >
              {plan.horizonGwsCount > 1
                ? format(dsCopy.plans.netHorizonBadge, {
                    sign: netSign,
                    pts: netVal.toFixed(1),
                    gws: plan.horizonGwsCount,
                  })
                : format(dsCopy.plans.netSingleGwBadge, {
                    sign: netSign,
                    pts: netVal.toFixed(1),
                    gw,
                  })}
            </span>

            {plan.horizonGwsCount > 1 ? (
              <span className="text-muted-foreground">
                {format(dsCopy.plans.gwImpactSub, {
                  gw,
                  sign: gwSign,
                  pts: plan.gwXiNetGain.toFixed(1),
                })}
              </span>
            ) : null}
          </div>

          <span className="ms-auto whitespace-nowrap text-navy/80">
            {format(dsCopy.plans.bankAfterSub, {
              value: (plan.bankAfterTenths / 10).toFixed(1),
            })}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Sub-Navigation Bar: `GW Strategy` vs `Get Player` */}
      <div className="shrink-0 border-b border-border bg-slate-50/75 px-3 py-2">
        <div className="fdr-segmented-track grid grid-cols-2 gap-1 rounded-xl p-1">
          <button
            type="button"
            aria-pressed={subMode === "advice"}
            onClick={() => setSubMode("advice")}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs font-extrabold transition-all",
              subMode === "advice"
                ? "fdr-pill-active-pitch"
                : "text-navy/75 hover:text-navy"
            )}
          >
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{dsCopy.modeAdvice}</span>
          </button>

          <button
            type="button"
            aria-pressed={subMode === "unlock"}
            onClick={() => setSubMode("unlock")}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-xs font-extrabold transition-all",
              subMode === "unlock"
                ? "fdr-pill-active-pitch"
                : "text-navy/75 hover:text-navy"
            )}
          >
            <Compass aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{dsCopy.modeUnlock}</span>
          </button>
        </div>
      </div>

      {/* SUB-MODE 1: GAMEWEEK VERDICT, CAPTAINCY, COMBO PLANS & HOLD SHIELD */}
      {subMode === "advice" ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {/* 1. Doctor's GW Verdict Banner */}
          <div className="doctor-verdict-navy rounded-2xl p-3 text-white">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tracking-wide uppercase",
                  verdictContent.pillClass
                )}
              >
                {format(dsCopy.verdict.badge, { gw })}
              </span>

              <div className="flex items-center gap-1.5 text-[length:var(--text-gw-sub)] font-bold text-white/85 tabular-nums">
                <span className="rounded-md bg-white/10 px-1.5 py-0.5">
                  {format(dsCopy.verdict.ftPill, { count: report.ftRemaining })}
                </span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5",
                    gwState.bankTenths < 0
                      ? "bg-danger/30 text-white"
                      : "bg-white/10"
                  )}
                >
                  {format(dsCopy.verdict.bankPill, {
                    value: (gwState.bankTenths / 10).toFixed(1),
                  })}
                </span>
              </div>
            </div>

            <h3 className="mt-2 font-sans text-sm font-extrabold text-white">
              {verdictContent.title}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-white/80">
              {verdictContent.body}
            </p>

            {/* Planned-Chip Horizon Notice (Dead-End WC / Skip FH / Prep BB) */}
            {report.plannedChipContext ? (
              <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-gold/35 bg-gold/15 px-2.5 py-1.5 text-[length:var(--text-gw-sub)] leading-snug font-bold text-white/95">
                <Zap
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0 text-gold"
                />
                <span>
                  {report.plannedChipContext.kind === "dead_end_wc"
                    ? format(dsCopy.plannedChip.deadEndWc, {
                        gw: report.plannedChipContext.chipGw,
                        gws: report.horizonGwsCount,
                      })
                    : report.plannedChipContext.kind === "skip_fh"
                      ? format(dsCopy.plannedChip.skipFh, {
                          gw: report.plannedChipContext.chipGw,
                        })
                      : format(dsCopy.plannedChip.prepBb, {
                          gw: report.plannedChipContext.chipGw,
                        })}
                </span>
              </div>
            ) : null}

            {/* Multi-GW Roll -> Free 2-Move Lookahead Callout */}
            {report.rollIntoNextGwTip ? (
              <div className="mt-2 rounded-xl border border-sky-bright/35 bg-sky-bright/12 px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[length:var(--text-gw-sub)] font-extrabold text-sky-bright">
                    {format(dsCopy.rollLookahead.badge, {
                      nextGw: report.rollIntoNextGwTip.nextGw,
                      ft: report.rollIntoNextGwTip.nextGwFreeTransfers,
                    })}
                  </span>
                  {report.rollIntoNextGwTip.hasDgwTarget ? (
                    <span className="rounded-md bg-pitch px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-navy-deep">
                      {dsCopy.rollLookahead.dgwTag}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[length:var(--text-gw-sub)] leading-snug font-semibold text-white/90">
                  {format(dsCopy.rollLookahead.body, {
                    nextGw: report.rollIntoNextGwTip.nextGw,
                    moves: report.rollIntoNextGwTip.legs
                      .map(
                        (leg) =>
                          `${leg.outPlayer.webName} → ${leg.inPlayer.webName}`
                      )
                      .join(" + "),
                    gain: report.rollIntoNextGwTip.nextGwHorizonGain.toFixed(1),
                  })}
                </p>
              </div>
            ) : null}

            {/* Free Bench Fix Callout (Before Spending Any Transfer!) */}
            {report.benchCoverTip ? (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-pitch/35 bg-white/10 px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <span className="block text-[length:var(--text-gw-sub)] font-extrabold text-pitch">
                    {dsCopy.benchTip.badge}
                  </span>
                  <p className="mt-0.5 text-[length:var(--text-gw-sub)] leading-snug font-semibold text-white/90">
                    {format(dsCopy.benchTip.body, {
                      benchIn: report.benchCoverTip.benchIn.player.webName,
                      inPts: report.benchCoverTip.benchIn.gwXpts.toFixed(1),
                      starterOut: report.benchCoverTip.starterOut.player.webName,
                      outPts: report.benchCoverTip.starterOut.gwXpts.toFixed(1),
                    })}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onSwapStarterBench(
                      report.benchCoverTip!.starterOut.player.id,
                      report.benchCoverTip!.benchIn.player.id
                    )
                  }
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center rounded-lg bg-pitch px-2.5 text-chip-gw font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
                >
                  {dsCopy.benchTip.action}
                </button>
              </div>
            ) : null}
          </div>

          {/* 2. Compact Captaincy Hub: Normal vs Differential */}
          {report.captaincy.normal || report.captaincy.aggressive ? (
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-0.5">
                <Crown
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-gold-strong"
                />
                <h4 className="font-sans text-xs font-extrabold text-navy">
                  {format(dsCopy.captaincy.heading, { gw })}
                </h4>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {report.captaincy.normal ? (
                  <CaptainPickCard
                    pick={report.captaincy.normal}
                    dictionary={dictionary}
                    onMakeCaptain={onMakeCaptain}
                    onOpenPlayerDossier={onOpenPlayerDossier}
                  />
                ) : null}
                {report.captaincy.aggressive ? (
                  <CaptainPickCard
                    pick={report.captaincy.aggressive}
                    dictionary={dictionary}
                    onMakeCaptain={onMakeCaptain}
                    onOpenPlayerDossier={onOpenPlayerDossier}
                  />
                ) : report.captaincy.normal ? (
                  <div className="doctor-cap-diff flex min-w-0 flex-col justify-between rounded-xl p-2.5">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-sky-soft px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-sky-strong">
                        <Flame aria-hidden="true" className="size-2.5 shrink-0" />
                        <span>{dsCopy.captaincy.aggressiveBadge}</span>
                      </span>
                      <p className="mt-2 font-sans text-xs font-extrabold text-navy">
                        {dsCopy.captaincy.noSafeDiffTitle}
                      </p>
                      <p className="mt-1 text-[length:var(--text-gw-sub)] leading-snug font-medium text-muted-foreground">
                        {dsCopy.captaincy.noSafeDiffBody}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* 3. Best 2 Transfer Combos (`Option 1` & `Option 2`) */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 px-0.5">
              <TrendingUp
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong"
              />
              <h4 className="font-sans text-xs font-extrabold text-navy">
                {report.verdictKind === "roll_ft"
                  ? dsCopy.plans.optionalHeading
                  : dsCopy.plans.heading}
              </h4>
            </div>

            {report.comboPlans.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-slate-50 p-4 text-center text-xs font-semibold leading-relaxed text-muted-foreground">
                {marketCopy.smartEmpty}
              </div>
            ) : (
              report.comboPlans.map((plan, idx) => renderPlanCard(plan, idx))
            )}
          </section>

          {/* 4. Patience / Hold Shield (Anti Knee-Jerk Protection) */}
          {report.holdShieldTip ? (
            <div className="doctor-hold-shield rounded-xl p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-chip-gw font-extrabold text-gold-strong">
                  <ShieldAlert aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{dsCopy.holdShield.badge}</span>
                </span>
                {report.holdShieldTip.lockedProfitTenths >= 2 ? (
                  <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy tabular-nums">
                    {format(dsCopy.holdShield.lockedValueNote, {
                      profit: (
                        report.holdShieldTip.lockedProfitTenths / 10
                      ).toFixed(1),
                    })}
                  </span>
                ) : null}
              </div>

              <p className="mt-1 text-xs leading-snug font-semibold text-navy/90">
                {format(dsCopy.holdShield.body, {
                  player: report.holdShieldTip.playerNode.player.webName,
                  pts: report.holdShieldTip.futureXpts.toFixed(1),
                  gws: report.holdShieldTip.futureSlots.length,
                })}
              </p>

              <HorizonSlotStrip
                slots={report.holdShieldTip.futureSlots}
                homeCode={homeCode}
                awayCode={awayCode}
                bgwLabel={dsCopy.plans.bgwChip}
              />
            </div>
          ) : null}

          {/* 5. Collapsible Extra Single-Position Swaps */}
          {report.singleAlternatives.length > 0 ? (
            <div className="rounded-xl border border-border bg-slate-50/70">
              <button
                type="button"
                aria-expanded={showMoreSingles}
                onClick={() => setShowMoreSingles((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-xs font-extrabold text-navy hover:bg-slate-100/80 focus-visible:outline-none"
              >
                <span>
                  {format(dsCopy.alternatives.toggle, {
                    count: report.singleAlternatives.length,
                  })}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                    showMoreSingles && "rotate-180"
                  )}
                />
              </button>

              <div
                data-state={showMoreSingles ? "open" : "closed"}
                className="fixture-accordion"
              >
                <div className="fixture-accordion-inner">
                  <div className="space-y-2 border-t border-border/70 p-2.5">
                    {report.singleAlternatives.map((leg) => (
                      <div
                        key={`alt-${leg.outPlayer.player.id}-${leg.inPlayer.id}`}
                        className="rounded-xl border border-border bg-white p-2"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
                            {format(dsCopy.plans.bankAfterSub, {
                              value: (
                                (gwState.bankTenths +
                                  leg.outSellingPrice -
                                  leg.inCost) /
                                10
                              ).toFixed(1),
                            })}
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              onExecuteComboMoves([
                                {
                                  outId: leg.outPlayer.player.id,
                                  inId: leg.inPlayer.id,
                                },
                              ])
                            }
                            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-navy px-2.5 text-chip-gw font-extrabold text-pitch transition-colors hover:bg-navy-light"
                          >
                            <span>{marketCopy.applyUpgrade}</span>
                          </button>
                        </div>

                        <LegComparisonBlock
                          leg={leg}
                          gw={gw}
                          horizonGwsCount={report.horizonGwsCount}
                          dictionary={dictionary}
                          onOpenPlayerDossier={onOpenPlayerDossier}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* SUB-MODE 2: TARGET PLAYER ROUTE SOLVER ("إزاي أجيب اللاعب X؟") */}
      {subMode === "unlock" ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {/* Intro + Search Bar */}
          <div className="space-y-2">
            {!solverResult ? (
              <div>
                <h3 className="font-sans text-xs font-extrabold text-navy">
                  {dsCopy.unlock.title}
                </h3>
                <p className="mt-0.5 text-[length:var(--text-gw-sub)] leading-relaxed font-medium text-muted-foreground">
                  {dsCopy.unlock.subtitle}
                </p>
              </div>
            ) : null}

            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={unlockSearch}
                onChange={(e) => setUnlockSearch(e.target.value)}
                placeholder={dsCopy.unlock.searchPlaceholder}
                autoComplete="off"
                className="h-9 w-full rounded-xl border border-input bg-slate-50 ps-9 pe-8 text-xs font-medium text-navy placeholder:text-muted-foreground focus-visible:border-sky-strong focus-visible:bg-white focus-visible:outline-none"
              />
              {unlockSearch ? (
                <button
                  type="button"
                  aria-label={dictionary.players.search.clear}
                  onClick={() => setUnlockSearch("")}
                  className="absolute inset-y-0 end-0 inline-flex w-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-navy"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Search Matches Dropdown List */}
          {unlockSearch.trim().length > 0 ? (
            <div className="divide-y divide-border rounded-xl border border-border bg-white">
              {searchCandidates.length === 0 ? (
                <div className="p-4 text-center text-xs font-semibold text-muted-foreground">
                  {dictionary.players.empty.heading}
                </div>
              ) : (
                searchCandidates.map((cand) => {
                  const owned = squadIdsSet.has(cand.id);
                  const cand4Xp = getPlayerHorizonXpts(
                    cand,
                    gw,
                    report.horizonGwsCount
                  );
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => {
                        setSelectedTargetId(cand.id);
                        setUnlockSearch("");
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-start transition-colors hover:bg-slate-50"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-50">
                          <PlayerImage
                            code={cand.code}
                            alt=""
                            size={110}
                            className="player-avatar-face-zoom size-full object-cover object-top"
                          />
                        </span>
                        <span className="min-w-0 flex-1 overflow-hidden">
                          <span
                            dir="ltr"
                            className="block truncate font-sans text-xs font-extrabold text-navy"
                          >
                            {cand.webName}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1">
                            <PositionBadge
                              positionId={cand.position.id}
                              label={cand.position.shortName}
                              locale={locale}
                              className="px-1 py-0 text-[length:var(--text-gw-sub)]"
                            />
                            <TeamBadge
                              code={cand.team.code}
                              shortName={cand.team.shortName}
                              className="size-3 shrink-0"
                            />
                            <span
                              dir="ltr"
                              className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground"
                            >
                              {cand.team.shortName}
                            </span>
                          </span>
                        </span>
                      </span>

                      <span className="flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="text-end">
                          <span
                            dir="ltr"
                            className="block font-heading text-xs font-extrabold text-navy"
                          >
                            {format(dictionary.planner.hud.bankValue, {
                              value: (cand.nowCost / 10).toFixed(1),
                            })}
                          </span>
                          <span
                            dir="auto"
                            className="block whitespace-nowrap text-[length:var(--text-gw-sub)] font-bold text-pitch-strong"
                          >
                            {format(dsCopy.plans.horizonXpShort, {
                              gws: report.horizonGwsCount,
                              pts: cand4Xp.toFixed(1),
                            })}
                          </span>
                        </span>

                        {owned ? (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
                            {marketCopy.inSquadTag}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          ) : null}

          {/* Quick High-Demand Target Chips (When No Target Picked Yet) */}
          {!solverResult && unlockSearch.trim().length === 0 ? (
            <div className="space-y-1.5">
              <h4 className="px-0.5 font-sans text-chip-gw font-extrabold text-muted-foreground uppercase">
                {dsCopy.unlock.popularHeading}
              </h4>

              <div className="grid grid-cols-2 gap-2">
                {report.popularTargets.map((cand) => {
                  const candHorizonXp = getPlayerHorizonXpts(
                    cand,
                    gw,
                    report.horizonGwsCount
                  );
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setSelectedTargetId(cand.id)}
                      className="doctor-plan-card flex min-w-0 cursor-pointer items-center gap-2 rounded-xl p-2 text-start"
                    >
                      <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-50">
                        <PlayerImage
                          code={cand.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <span className="min-w-0 flex-1 overflow-hidden">
                        <span
                          dir="ltr"
                          className="block truncate font-sans text-xs font-extrabold text-navy"
                        >
                          {cand.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="mt-0.5 flex items-center gap-1 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums"
                        >
                          <TeamBadge
                            code={cand.team.code}
                            shortName={cand.team.shortName}
                            className="size-3 shrink-0"
                          />
                          <span>
                            {format(dictionary.planner.hud.bankValue, {
                              value: (cand.nowCost / 10).toFixed(1),
                            })}
                          </span>
                          <span className="text-pitch-strong">
                            · {candHorizonXp.toFixed(1)}
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Active Target Solver Output */}
          {solverResult && unlockSearch.trim().length === 0 ? (
            <div className="space-y-3">
              {/* Target Spotlight Card */}
              <div className="doctor-verdict-navy rounded-2xl p-3 text-white">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPlayerDossier(solverResult.targetPlayer.id)
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start focus-visible:outline-none"
                  >
                    <span className="size-10 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-navy-light">
                      <PlayerImage
                        code={solverResult.targetPlayer.code}
                        alt=""
                        size={110}
                        className="player-avatar-face-zoom size-full object-cover object-top"
                      />
                    </span>

                    <span className="min-w-0 flex-1 overflow-hidden">
                      <span
                        dir="ltr"
                        className="block truncate font-sans text-sm font-extrabold text-white"
                      >
                        {solverResult.targetPlayer.webName}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-0.5 flex flex-wrap items-center gap-1.5 text-chip-gw font-bold text-white/85 tabular-nums"
                      >
                        <TeamBadge
                          code={solverResult.targetPlayer.team.code}
                          shortName={solverResult.targetPlayer.team.shortName}
                          className="size-3.5 shrink-0"
                        />
                        <span>{solverResult.targetPlayer.team.shortName}</span>
                        <span>·</span>
                        <span className="text-pitch">
                          {format(dictionary.planner.hud.bankValue, {
                            value: (
                              solverResult.targetPlayer.nowCost / 10
                            ).toFixed(1),
                          })}
                        </span>
                        <span>·</span>
                        <span dir="auto">
                          {format(dsCopy.plans.horizonXpShort, {
                            gws: report.horizonGwsCount,
                            pts: solverResult.targetHorizonXpts.toFixed(1),
                          })}
                        </span>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedTargetId(null)}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white/12 px-2 text-chip-gw font-bold text-white hover:bg-white/20"
                  >
                    <X aria-hidden="true" className="size-3" />
                    <span>{dsCopy.unlock.clearTarget}</span>
                  </button>
                </div>

                <HorizonSlotStrip
                  slots={solverResult.targetHorizonSlots}
                  homeCode={homeCode}
                  awayCode={awayCode}
                  bgwLabel={dsCopy.plans.bgwChip}
                />

                {/* Feasibility Status Pill */}
                {!solverResult.alreadyOwned ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
                        solverResult.clubCapBlockedDirect
                          ? "bg-gold text-navy-deep"
                          : solverResult.minDirectDeficitTenths === 0
                            ? "bg-pitch text-navy-deep"
                            : "bg-sky-bright text-navy-deep"
                      )}
                    >
                      {solverResult.clubCapBlockedDirect
                        ? format(dsCopy.unlock.statusClubBlocked, {
                            club: solverResult.targetPlayer.team.shortName,
                          })
                        : solverResult.minDirectDeficitTenths === 0
                          ? dsCopy.unlock.statusAffordable1
                          : format(dsCopy.unlock.statusNeedFunds, {
                              deficit: (
                                solverResult.minDirectDeficitTenths / 10
                              ).toFixed(1),
                            })}
                    </span>
                  </div>
                ) : null}

                {/* Target Injury / Blank Warning */}
                {solverResult.isTargetFlagged || solverResult.isTargetBlankGw ? (
                  <p className="mt-2 rounded-lg bg-gold/20 px-2 py-1 text-[length:var(--text-gw-sub)] font-bold text-gold">
                    {solverResult.isTargetBlankGw
                      ? format(dsCopy.unlock.warnBlank, {
                          name: solverResult.targetPlayer.webName,
                          gw,
                        })
                      : format(dsCopy.unlock.warnFlagged, {
                          name: solverResult.targetPlayer.webName,
                        })}
                  </p>
                ) : null}
              </div>

              {/* Routes Output */}
              {solverResult.alreadyOwned ? (
                <div className="rounded-xl border border-border bg-slate-50 p-4 text-center text-xs font-bold text-navy">
                  {format(dsCopy.unlock.alreadyOwned, {
                    name: solverResult.targetPlayer.webName,
                  })}
                </div>
              ) : solverResult.routes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-slate-50 p-4 text-center text-xs font-semibold text-muted-foreground">
                  {format(dsCopy.unlock.noRoute, {
                    cost: (solverResult.targetPlayer.nowCost / 10).toFixed(1),
                  })}
                </div>
              ) : (
                solverResult.routes.map((route, idx) => {
                  const timing = routeTimingLabel(
                    route.timingKind,
                    nextGw,
                    dsCopy.unlock
                  );
                  const netSign = route.horizonXiNetGain >= 0 ? "+" : "";

                  return (
                    <div
                      key={route.id}
                      className="doctor-plan-card rounded-2xl p-2.5 sm:p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-sans text-xs font-extrabold text-navy">
                            {format(dsCopy.unlock.routeLabel, { num: idx + 1 })}
                          </span>
                          <span className="rounded-md bg-navy/8 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy">
                            {routeKindLabel(route.routeKind, dsCopy.unlock)}
                          </span>
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tabular-nums",
                              route.extraHitCost === 0
                                ? "bg-pitch-soft text-pitch-strong"
                                : "bg-gold-soft text-gold-strong"
                            )}
                          >
                            {route.extraHitCost === 0
                              ? dsCopy.plans.freeTag
                              : format(dsCopy.plans.hitTag, {
                                  cost: route.extraHitCost,
                                })}
                          </span>
                          {renderPriceUrgencyBadge(route.legs)}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onExecuteComboMoves(
                              route.legs.map((l) => ({
                                outId: l.outPlayer.player.id,
                                inId: l.inPlayer.id,
                              }))
                            )
                          }
                          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 text-xs font-extrabold text-navy-deep shadow-2xs transition-colors hover:bg-pitch-hover"
                        >
                          <Sparkles aria-hidden="true" className="size-3 shrink-0" />
                          <span>{dsCopy.unlock.applyRoute}</span>
                        </button>
                      </div>

                      {/* Smart Timing Recommendation */}
                      <div className="mt-1.5">
                        <span
                          className={cn(
                            "inline-block rounded-md px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
                            timing.toneClass
                          )}
                        >
                          {timing.text}
                        </span>
                      </div>

                      <div className="mt-2 space-y-2">
                        {route.legs.map((leg) => (
                          <LegComparisonBlock
                            key={`${leg.outPlayer.player.id}-${leg.inPlayer.id}`}
                            leg={leg}
                            gw={gw}
                            horizonGwsCount={route.horizonGwsCount}
                            dictionary={dictionary}
                            onOpenPlayerDossier={onOpenPlayerDossier}
                          />
                        ))}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2 text-[length:var(--text-gw-sub)] font-bold tabular-nums">
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-extrabold",
                            route.horizonXiNetGain >= 0
                              ? "bg-pitch-soft text-pitch-strong"
                              : "bg-gold-soft text-gold-strong"
                          )}
                        >
                          {route.horizonGwsCount > 1
                            ? format(dsCopy.plans.netHorizonBadge, {
                                sign: netSign,
                                pts: route.horizonXiNetGain.toFixed(1),
                                gws: route.horizonGwsCount,
                              })
                            : format(dsCopy.plans.netSingleGwBadge, {
                                sign: netSign,
                                pts: route.horizonXiNetGain.toFixed(1),
                                gw,
                              })}
                        </span>

                        <span className="ms-auto whitespace-nowrap text-navy/80">
                          {format(dsCopy.plans.bankAfterSub, {
                            value: (route.bankAfterTenths / 10).toFixed(1),
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
