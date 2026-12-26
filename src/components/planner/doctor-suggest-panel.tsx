"use client";

import { useDeferredValue, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  Flame,
  Layers,
  Lock,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  computeIncomingSchedulePenalty,
  FPL_FINAL_GW,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
  isEligibleIncomingTransferTarget,
  resolveTransferPriceUrgency,
  solveTargetPlayerRoutes,
} from "@/lib/planner-engine";
import type {
  DoctorCaptainPick,
  DoctorCaptainReasonKind,
  DoctorComboPlan,
  DoctorRouteTimingKind,
  DoctorSuggestReport,
  DoctorTargetRouteKind,
  DoctorTransferLeg,
  DoctorUserConstraints,
  PlannerDataset,
  PlannerGwFixtureTile,
  PlannerNextGwSlot,
  PlannerPriceSignalMap,
  PlannerTransferMove,
  ResolvedPlannerGwState,
  SmartUpgradeReasonKind,
  SquadXrayReasonCode,
  SquadXrayReplacementBucket,
  SquadXrayVerdict,
} from "@/lib/planner-types";
import {
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import type { FplChipCode } from "@/lib/profile";
import { cn } from "@/lib/utils";

type SuggestSubMode = "advice" | "xray" | "unlock";
type XrayFilterMode = "all" | "sell" | "hold";
type UnlockPosFilter = 0 | 2 | 3 | 4;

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
      fdrClass:
        "border border-dashed border-slate-300 bg-slate-100 text-muted-foreground",
      isBlank: true,
    };
  }
  if (fixtures.length >= 2) {
    const bestDiff = Math.min(...fixtures.map((f) => f.difficulty));
    const joined = fixtures
      .slice(0, 2)
      .map(
        (f) =>
          `${f.opponentShort.toUpperCase()}${f.isHome ? homeCode : awayCode}`
      )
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
    case "odds_goal_threat":
      return reasons.oddsGoalThreat;
    case "odds_clean_sheet":
      return reasons.oddsCleanSheet;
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
    case "odds_goal_machine":
      return reasons.oddsGoalMachine;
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

function xrayVerdictBadge(
  verdict: SquadXrayVerdict,
  xrayCopy: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["xray"]
): { label: string; toneClass: string } {
  switch (verdict) {
    case "urgent_sell":
      return {
        label: xrayCopy.verdictUrgent,
        toneClass: "bg-danger/12 text-danger",
      };
    case "sell_candidate":
      return {
        label: xrayCopy.verdictSell,
        toneClass: "bg-gold-soft text-gold-strong",
      };
    case "watch":
      return {
        label: xrayCopy.verdictWatch,
        toneClass: "bg-sky-soft text-sky-strong",
      };
    case "hold_now":
      return {
        label: xrayCopy.verdictHold,
        toneClass: "bg-pitch-soft text-pitch-strong",
      };
    case "core_lock":
      return {
        label: xrayCopy.verdictCore,
        toneClass: "bg-navy/10 text-navy",
      };
  }
}

function xrayReasonLabel(
  code: SquadXrayReasonCode,
  gw: number,
  reasons: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["xray"]["reasons"]
): string {
  switch (code) {
    case "injured_or_suspended":
      return reasons.injuredOrSuspended;
    case "blank_gw":
      return format(reasons.blankGw, { gw });
    case "dropped_or_fringe":
      return reasons.droppedOrFringe;
    case "rotation_risk":
      return reasons.rotationRisk;
    case "cold_and_tough_run":
      return reasons.coldAndToughRun;
    case "cold_form":
      return reasons.coldForm;
    case "tough_run_ahead":
      return reasons.toughRunAhead;
    case "franchise_anchor":
      return reasons.franchiseAnchor;
    case "blazing_form":
      return reasons.blazingForm;
    case "easy_fixture_now":
      return format(reasons.easyFixtureNow, { gw });
    case "easy_run_ahead":
      return reasons.easyRunAhead;
    case "dgw_ahead":
      return reasons.dgwAhead;
    case "strong_value_starter":
      return reasons.strongValueStarter;
    case "reliable_gk":
      return reasons.reliableGk;
    case "bench_fodder_hold":
      return reasons.benchFodderHold;
    case "fixture_turn_watch":
      return reasons.fixtureTurnWatch;
    case "solid_bench_cover":
      return reasons.solidBenchCover;
  }
}

function xrayBucketLabel(
  bucket: SquadXrayReplacementBucket,
  xrayCopy: ReturnType<
    typeof getDictionary
  >["planner"]["doctorSuggest"]["xray"]
): { label: string; toneClass: string } {
  switch (bucket) {
    case "safest":
      return {
        label: xrayCopy.bucketSafest,
        toneClass: "bg-pitch-soft text-pitch-strong",
      };
    case "upside":
      return {
        label: xrayCopy.bucketUpside,
        toneClass: "bg-sky-soft text-sky-strong",
      };
    case "value":
      return {
        label: xrayCopy.bucketValue,
        toneClass: "bg-gold-soft text-gold-strong",
      };
  }
}

function HorizonSlotStrip({
  slots,
  homeCode,
  awayCode,
  bgwLabel,
  maxSlots = 4,
}: {
  slots: ReadonlyArray<PlannerNextGwSlot>;
  homeCode: string;
  awayCode: string;
  bgwLabel: string;
  maxSlots?: number;
}) {
  const visible = slots.slice(0, maxSlots);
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
              "flex h-5 items-center justify-center rounded-xs px-1 text-center font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold truncate uppercase",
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
  onLockOutPlayer,
  onExcludeInPlayer,
}: {
  leg: DoctorTransferLeg;
  gw: number;
  horizonGwsCount: number;
  dictionary: ReturnType<typeof getDictionary>;
  onOpenPlayerDossier: (playerId: number) => void;
  onLockOutPlayer?: (playerId: number) => void;
  onExcludeInPlayer?: (playerId: number) => void;
}) {
  const dsCopy = dictionary.planner.doctorSuggest;
  const marketCopy = dictionary.planner.market;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;
  const reasonText = legReasonLabel(leg.reasonKind, marketCopy.reasons);

  const deltaTenths = leg.priceDeltaTenths;
  const deltaSign = deltaTenths > 0 ? "+" : deltaTenths < 0 ? "-" : "";
  const absDeltaStr = (Math.abs(deltaTenths) / 10).toFixed(1);
  const oddsProofText =
    leg.inPlayer.position.id >= 3 && typeof leg.inAnytimeGoalPct === "number"
      ? format(dsCopy.plans.oddsGoalTag, { pct: leg.inAnytimeGoalPct })
      : leg.inPlayer.position.id <= 2 && typeof leg.inCleanSheetPct === "number"
        ? format(dsCopy.plans.oddsCsTag, { pct: leg.inCleanSheetPct })
        : leg.inPlayer.position.id >= 3 && typeof leg.inTeamXg === "number"
          ? format(dsCopy.captaincy.oddsTeamXgChip, {
              xg: leg.inTeamXg.toFixed(1),
            })
          : null;

  return (
    <div className="rounded-xl border border-border/80 bg-slate-50/70 p-2.5">
      {/* Crisp 1-Line Reason + Live Odds Proof + Price Delta */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-md bg-navy/8 px-2 py-0.5 text-chip-gw font-extrabold text-navy">
            <Zap aria-hidden="true" className="size-3 shrink-0 text-pitch-strong" />
            <span className="truncate">{reasonText}</span>
          </span>
          {oddsProofText ? (
            <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
              {oddsProofText}
            </span>
          ) : null}
        </div>
        {deltaTenths !== 0 ? (
          <span
            dir="ltr"
            className={cn(
              "shrink-0 font-heading text-chip-gw font-extrabold tabular-nums",
              deltaTenths < 0 ? "text-pitch-strong" : "text-muted-foreground"
            )}
          >
            {deltaSign}
            {format(dictionary.planner.hud.bankValue, { value: absDeltaStr })}
          </span>
        ) : null}
      </div>

      {/* OUT Row */}
      <div className="rounded-xl border border-border/70 bg-white/70 p-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenPlayerDossier(leg.outPlayer.player.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
          >
            <span className="shrink-0 rounded-md bg-danger/12 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold text-danger uppercase">
              {dsCopy.plans.outTag}
            </span>
            <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-50 opacity-85">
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
                className="flex items-center gap-1 text-chip-gw font-semibold text-muted-foreground tabular-nums"
              >
                <TeamBadge
                  code={leg.outPlayer.player.team.code}
                  shortName={leg.outPlayer.player.team.shortName}
                  className="size-3.5 shrink-0"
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

          <div className="flex shrink-0 flex-col items-end gap-0.5 whitespace-nowrap text-chip-gw font-bold text-muted-foreground tabular-nums">
            <span>
              {format(dsCopy.plans.gwXpShort, {
                gw,
                pts: leg.outGwXpts.toFixed(1),
              })}
            </span>
            {horizonGwsCount > 1 ? (
              <span className="text-[length:var(--text-gw-sub)]">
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
          maxSlots={3}
        />
      </div>

      {/* Directional Connector */}
      <div className="my-1 flex items-center justify-center">
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-pitch-soft text-pitch-strong">
          <ArrowDown aria-hidden="true" className="size-3 stroke-3" />
        </span>
      </div>

      {/* IN Row */}
      <div className="rounded-xl border border-pitch-strong/35 bg-white p-2 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenPlayerDossier(leg.inPlayer.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
          >
            <span className="shrink-0 rounded-md bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold text-pitch-strong uppercase">
              {dsCopy.plans.inTag}
            </span>
            <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-pitch-strong/35 bg-slate-50">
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
                className="flex items-center gap-1 text-chip-gw font-bold text-navy/80 tabular-nums"
              >
                <TeamBadge
                  code={leg.inPlayer.team.code}
                  shortName={leg.inPlayer.team.shortName}
                  className="size-3.5 shrink-0"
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

          <div className="flex shrink-0 flex-col items-end gap-0.5 whitespace-nowrap text-chip-gw font-extrabold text-pitch-strong tabular-nums">
            <span>
              {format(dsCopy.plans.gwXpShort, {
                gw,
                pts: leg.inGwXpts.toFixed(1),
              })}
            </span>
            {horizonGwsCount > 1 ? (
              <span className="text-[length:var(--text-gw-sub)]">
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
          maxSlots={3}
        />
      </div>

      {/* Self-Explanatory Quick Refine Pills (Keep Out / Skip In) */}
      {onLockOutPlayer || onExcludeInPlayer ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {onLockOutPlayer ? (
            <button
              type="button"
              onClick={() => onLockOutPlayer(leg.outPlayer.player.id)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2 text-chip-gw font-bold text-navy/80 transition-colors hover:border-navy/40 hover:bg-navy hover:text-white focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Lock aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">
                {format(dsCopy.plans.keepOutShort, {
                  name: leg.outPlayer.player.webName,
                })}
              </span>
            </button>
          ) : null}
          {onExcludeInPlayer ? (
            <button
              type="button"
              onClick={() => onExcludeInPlayer(leg.inPlayer.id)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2 text-chip-gw font-bold text-muted-foreground transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Ban aria-hidden="true" className="size-3 shrink-0" />
              <span>{dsCopy.plans.skipInShort}</span>
            </button>
          ) : null}
        </div>
      ) : null}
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
  const isTrueDiff = !isNormal && pick.isTrueDifferential !== false;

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
        "flex min-w-0 flex-col justify-between rounded-2xl p-2.5",
        isNormal
          ? "doctor-cap-normal"
          : isTrueDiff
            ? "doctor-cap-diff"
            : "doctor-cap-alt"
      )}
    >
      <div>
        {/* Honest Mode Badge + Ownership */}
        <div className="flex items-center justify-between gap-1">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
              isNormal
                ? "bg-pitch-soft text-pitch-strong"
                : isTrueDiff
                  ? "bg-sky-soft text-sky-strong"
                  : "bg-slate-200/80 text-navy"
            )}
          >
            {isNormal ? (
              <ShieldCheck aria-hidden="true" className="size-3 shrink-0" />
            ) : isTrueDiff ? (
              <Flame aria-hidden="true" className="size-3 shrink-0" />
            ) : (
              <Crown aria-hidden="true" className="size-3 shrink-0" />
            )}
            <span className="truncate">
              {isNormal
                ? capCopy.normalBadge
                : isTrueDiff
                  ? capCopy.aggressiveBadge
                  : capCopy.alternativeBadge}
            </span>
          </span>

          <span className="shrink-0 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground tabular-nums">
            {format(capCopy.ownTag, { own: pick.ownershipPct.toFixed(0) })}
          </span>
        </div>

        {/* Player Identity + Fixture + Projected Captain Points */}
        <button
          type="button"
          onClick={() => onOpenPlayerDossier(pick.node.player.id)}
          className="mt-2.5 flex w-full min-w-0 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
        >
          <span className="size-10 shrink-0 overflow-hidden rounded-xl border border-border bg-slate-50">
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

            <span className="mt-1 flex flex-wrap items-center gap-1">
              <span
                dir={tile.isBlank ? undefined : "ltr"}
                className={cn(
                  "rounded-xs px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold whitespace-nowrap uppercase",
                  tile.fdrClass
                )}
              >
                {tile.label}
              </span>
              <span
                dir="ltr"
                className="font-heading text-chip-gw font-extrabold whitespace-nowrap text-pitch-strong tabular-nums"
              >
                {format(capCopy.projectedPts, {
                  pts: pick.captainTotalPts.toFixed(1),
                  mult: pick.captainMultiplier,
                })}
              </span>
            </span>
          </span>
        </button>

        {/* Live Bookmaker Odds Proof Row (Anytime Scorer %, Team xG, or Clean Sheet %) */}
        {typeof pick.anytimeGoalPct === "number" ||
        typeof pick.cleanSheetPct === "number" ||
        (typeof pick.teamXg === "number" && pick.node.player.position.id >= 3) ? (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {typeof pick.anytimeGoalPct === "number" ? (
              <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
                {format(capCopy.oddsGoalChip, { pct: pick.anytimeGoalPct })}
              </span>
            ) : typeof pick.cleanSheetPct === "number" ? (
              <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
                {format(capCopy.oddsCsChip, { pct: pick.cleanSheetPct })}
              </span>
            ) : null}
            {typeof pick.teamXg === "number" && pick.node.player.position.id >= 3 ? (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-bold text-navy/80 tabular-nums">
                {format(capCopy.oddsTeamXgChip, { xg: pick.teamXg.toFixed(1) })}
              </span>
            ) : null}
          </div>
        ) : null}

        <p className="mt-1.5 truncate text-chip-gw font-semibold text-muted-foreground">
          {reasonText}
        </p>
      </div>

      {/* 1-Tap Set Captain Action */}
      <button
        type="button"
        disabled={pick.isCurrentCaptain}
        onClick={() => onMakeCaptain(pick.node.player.id)}
        className={cn(
          "mt-2.5 inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-xl text-chip-gw font-extrabold transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
          pick.isCurrentCaptain
            ? "cursor-default border border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
            : "btn-tactile-navy active:translate-y-px active:scale-[0.985]"
        )}
      >
        {pick.isCurrentCaptain ? (
          <>
            <Check aria-hidden="true" className="size-3.5 stroke-3" />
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
  doctorConstraints,
  isMilpLoading = false,
  onToggleDoctorLock,
  onToggleDoctorExclude,
  onClearDoctorConstraints,
  priceSignalsById,
  plannedChipsByGw,
  isFreeSetupGw,
  onExecuteComboMoves,
  onSwapStarterBench,
  onMakeCaptain,
  onMakeViceCaptain,
  onActivateChip,
  onOpenPlayerDossier,
}: {
  locale: Locale;
  dataset: PlannerDataset;
  gwState: ResolvedPlannerGwState;
  report: DoctorSuggestReport;
  doctorConstraints?: DoctorUserConstraints;
  isMilpLoading?: boolean;
  onToggleDoctorLock?: (playerId: number) => void;
  onToggleDoctorExclude?: (playerId: number) => void;
  onClearDoctorConstraints?: () => void;
  priceSignalsById?: PlannerPriceSignalMap;
  plannedChipsByGw?: Partial<Record<number, FplChipCode | null>>;
  isFreeSetupGw: boolean;
  onExecuteComboMoves: (
    moves: ReadonlyArray<PlannerTransferMove>,
    options?: { autoOptimizeLineup?: boolean }
  ) => void;
  onSwapStarterBench: (starterId: number, benchId: number) => boolean;
  onMakeCaptain: (playerId: number) => void;
  onMakeViceCaptain?: (playerId: number) => void;
  onActivateChip?: (chip: FplChipCode) => void;
  onOpenPlayerDossier: (playerId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const dsCopy = dictionary.planner.doctorSuggest;
  const marketCopy = dictionary.planner.market;
  const chipsCopy = dictionary.planner.chips;
  const homeCode = dictionary.fdr.table.homeSuffix;
  const awayCode = dictionary.fdr.table.awaySuffix;

  const [subMode, setSubMode] = useState<SuggestSubMode>("advice");
  const [xrayFilter, setXrayFilter] = useState<XrayFilterMode>("all");
  const [expandedXrayId, setExpandedXrayId] = useState<number | null>(null);
  const [unlockSearch, setUnlockSearch] = useState("");
  const deferredUnlockSearch = useDeferredValue(unlockSearch);
  const [unlockPosFilter, setUnlockPosFilter] = useState<UnlockPosFilter>(0);
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [confirmPlanKey, setConfirmPlanKey] = useState<string | null>(null);
  const [confirmAutoLineup, setConfirmAutoLineup] = useState(false);

  const playerByIdMap = useMemo(
    () => new Map(dataset.players.map((p) => [p.id, p])),
    [dataset.players]
  );
  const lockedIds = useMemo(
    () => doctorConstraints?.lockedPlayerIds ?? [],
    [doctorConstraints?.lockedPlayerIds]
  );
  const excludedIds = useMemo(
    () => doctorConstraints?.excludedPlayerIds ?? [],
    [doctorConstraints?.excludedPlayerIds]
  );
  const hasActiveFilters = lockedIds.length > 0 || excludedIds.length > 0;

  const gw = gwState.gameweekId;
  const nextGw = Math.min(FPL_FINAL_GW, gw + 1);
  const gwDeadlineIso = useMemo(
    () => dataset.gameweeks.find((g) => g.id === gw)?.deadlineTime ?? null,
    [dataset.gameweeks, gw]
  );

  const squadIdsSet = useMemo(
    () => new Set(gwState.squad.map((s) => s.player.id)),
    [gwState.squad]
  );

  // Pre-indexed normalized bilingual search haystacks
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

  // Curated position-filtered popular targets for Tab 3 (`Get Player`)
  // Enforces 1-per-club diversity + 5-GW green fixture-run weighting across all 20 clubs!
  const filteredPopularTargets = useMemo(() => {
    if (unlockPosFilter === 0) return report.popularTargets;
    const isFh = gwState.activeChip === "freehit";
    const ranked = dataset.players
      .filter(
        (p) =>
          p.position.id === unlockPosFilter &&
          !squadIdsSet.has(p.id) &&
          !excludedIds.includes(p.id) &&
          p.nowCost >= 45 &&
          isEligibleIncomingTransferTarget({
            player: p,
            gw,
            isFreeHit: isFh,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw,
          })
      )
      .sort((a, b) => {
        const schedA =
          computeIncomingSchedulePenalty({
            player: a,
            gw,
            isFreeHit: isFh,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw,
          }) * 1.45;
        const schedB =
          computeIncomingSchedulePenalty({
            player: b,
            gw,
            isFreeHit: isFh,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
            plannedChipsByGw,
          }) * 1.45;
        return (
          getPlayerGwXpts(b, gw) * 1.05 +
          getPlayerHorizonXpts(b, gw, report.horizonGwsCount) +
          schedB -
          (getPlayerGwXpts(a, gw) * 1.05 +
            getPlayerHorizonXpts(a, gw, report.horizonGwsCount) +
            schedA)
        );
      });

    const out: typeof ranked = [];
    const seenTeams = new Set<number>();
    for (const p of ranked) {
      if (seenTeams.has(p.team.id)) continue;
      seenTeams.add(p.team.id);
      out.push(p);
      if (out.length >= 6) break;
    }
    if (out.length < 6) {
      const used = new Set(out.map((p) => p.id));
      for (const p of ranked) {
        if (used.has(p.id)) continue;
        out.push(p);
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [
    unlockPosFilter,
    report.popularTargets,
    dataset.players,
    dataset.teamFixtures,
    dataset.clubHealthByTeamId,
    gwState.activeChip,
    plannedChipsByGw,
    squadIdsSet,
    excludedIds,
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
      userConstraints: doctorConstraints,
    });
  }, [
    selectedTargetId,
    gwState,
    dataset,
    isFreeSetupGw,
    plannedChipsByGw,
    doctorConstraints,
  ]);

  const primaryPlanMovesCount = report.comboPlans[0]?.movesCount ?? 1;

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
      case "crisis_chip": {
        const reason = report.recommendedChipReason ?? "injuries_crisis";
        if (reason === "squad_collision") {
          return {
            title: format(v.crisisCollisionTitle, {
              count: report.collisionStartersCount ?? report.crisisCount,
            }),
            body: format(v.crisisCollisionBody, { chip: chipName }),
            pillClass: "bg-gold text-navy-deep",
          };
        }
        if (reason === "gw_bottleneck") {
          return {
            title: format(v.crisisBottleneckTitle, {
              count: report.crisisCount,
            }),
            body: format(v.crisisBottleneckBody, { chip: chipName }),
            pillClass: "bg-gold text-navy-deep",
          };
        }
        if (reason === "horizon_decay") {
          return {
            title: format(v.crisisDecayTitle, {
              count: report.crisisCount,
            }),
            body: format(v.crisisDecayBody, { chip: chipName }),
            pillClass: "bg-gold text-navy-deep",
          };
        }
        if (reason === "blank_wave") {
          return {
            title: format(v.crisisBlankTitle, {
              count: report.crisisCount,
            }),
            body: format(v.crisisBlankBody, { chip: chipName }),
            pillClass: "bg-gold text-navy-deep",
          };
        }
        return {
          title: format(v.crisisChipTitle, { count: report.crisisCount }),
          body: format(v.crisisChipBody, { chip: chipName }),
          pillClass: "bg-gold text-navy-deep",
        };
      }
      case "max_ft_use":
        return {
          title: v.maxFtTitle,
          body: v.maxFtBody,
          pillClass: "bg-gold text-navy-deep",
        };
      case "roll_ft": {
        const wcNext =
          report.plannedChipContext?.kind === "dead_end_wc" &&
          report.plannedChipContext.chipGw === nextGw;
        return {
          title: v.rollFtTitle,
          body: wcNext
            ? format(v.rollFtBodyWc, {
                nextFt: report.nextGwFtIfRoll,
                wcGw: nextGw,
              })
            : format(v.rollFtBody, {
                nextGw,
                nextFt: report.nextGwFtIfRoll,
              }),
          pillClass: "bg-sky-bright text-navy-deep",
        };
      }
      case "keep_squad":
        return {
          title: v.keepSquadTitle,
          body: format(v.keepSquadBody, { gw }),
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
          title:
            primaryPlanMovesCount > 1
              ? format(v.useFtTitleMulti, { count: primaryPlanMovesCount })
              : v.useFtTitle,
          body: v.useFtBody,
          pillClass: "bg-pitch text-navy-deep",
        };
    }
  }, [
    dsCopy.verdict,
    chipsCopy.names,
    report.verdictKind,
    report.recommendedChipCode,
    report.recommendedChipReason,
    report.collisionStartersCount,
    report.crisisCount,
    report.nextGwFtIfRoll,
    report.horizonGwsCount,
    report.plannedChipContext,
    gwState.bankTenths,
    gw,
    nextGw,
    primaryPlanMovesCount,
  ]);

  if (!gwState.isCompleteSquad) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        <div className="rounded-2xl border border-dashed border-border bg-slate-50 p-6 text-center text-xs font-semibold leading-relaxed text-muted-foreground">
          {marketCopy.smartEmptyIncomplete}
        </div>
      </div>
    );
  }

  const renderPriceUrgencyBadge = (
    legs: ReadonlyArray<DoctorTransferLeg>,
    bankAfterTenths?: number
  ) => {
    const outIds = legs.map((l) => l.outPlayer.player.id);
    const inIds = legs.map((l) => l.inPlayer.id);
    const outSellingPrices: Record<
      number,
      { purchasePrice: number; nowCost: number }
    > = {};
    for (const l of legs) {
      outSellingPrices[l.outPlayer.player.id] = {
        purchasePrice: l.outPlayer.purchasePrice,
        nowCost: l.outPlayer.player.nowCost,
      };
    }
    const res = resolveTransferPriceUrgency(outIds, inIds, priceSignalsById, {
      bankAfterTenths,
      outSellingPrices,
      deadlineIso: gwDeadlineIso,
    });
    if (!res || !res.playerName || res.urgency === "safe_to_wait") {
      return null;
    }
    const hasShortfall =
      typeof res.shortfallTenths === "number" && res.shortfallTenths > 0;
    const isRise = res.urgency === "buy_tonight";
    return (
      <span
        className={cn(
          "rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
          hasShortfall
            ? "bg-danger/12 text-danger"
            : isRise
              ? "bg-gold-soft text-gold-strong"
              : "bg-danger/12 text-danger"
        )}
      >
        {hasShortfall
          ? format(dsCopy.plans.priceShortfall, {
              player: res.playerName,
              shortfall: ((res.shortfallTenths ?? 0) / 10).toFixed(1),
            })
          : format(
              isRise
                ? dsCopy.plans.priceBuyTonight
                : dsCopy.plans.priceSellTonight,
              { player: res.playerName }
            )}
      </span>
    );
  };

  const renderApprovalBar = ({
    confirmKey,
    moves,
    movesSummary,
    bankAfterTenths,
    ctaLabel,
    defaultAutoLineup = false,
  }: {
    confirmKey: string;
    moves: ReadonlyArray<PlannerTransferMove>;
    movesSummary: ReadonlyArray<{ outName: string; inName: string }>;
    bankAfterTenths: number;
    ctaLabel: string;
    defaultAutoLineup?: boolean;
  }) => {
    const isConfirming = confirmPlanKey === confirmKey;
    if (!isConfirming) {
      return (
        <button
          type="button"
          onClick={() => {
            setConfirmAutoLineup(defaultAutoLineup);
            setConfirmPlanKey(confirmKey);
          }}
          className="btn-tactile-pitch mt-3 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-extrabold transition-all active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Check aria-hidden="true" className="size-3.5 shrink-0 stroke-3" />
          <span>{ctaLabel}</span>
        </button>
      );
    }

    return (
      <div className="doctor-panel-enter mt-3 rounded-xl border border-pitch-strong/35 bg-pitch-soft/55 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-navy">
            {dsCopy.plans.confirmHeading}
          </span>
          <span className="font-heading text-chip-gw font-bold text-navy/80 tabular-nums">
            {format(dsCopy.plans.bankAfterSub, {
              value: (bankAfterTenths / 10).toFixed(1),
            })}
          </span>
        </div>

        <div className="mt-1.5 space-y-1">
          {movesSummary.slice(0, 4).map((row, idx) => (
            <div
              key={`${confirmKey}-sum-${idx}`}
              className="flex items-center gap-1.5 text-chip-gw font-bold text-navy"
            >
              <span dir="ltr" className="truncate text-muted-foreground line-through">
                {row.outName}
              </span>
              <ArrowRight
                aria-hidden="true"
                className="size-3 shrink-0 text-pitch-strong rtl:rotate-180"
              />
              <span dir="ltr" className="truncate font-extrabold text-navy">
                {row.inName}
              </span>
            </div>
          ))}
        </div>

        <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-chip-gw font-semibold text-navy/85 select-none">
          <input
            type="checkbox"
            checked={confirmAutoLineup}
            onChange={(e) => setConfirmAutoLineup(e.target.checked)}
            className="size-3.5 cursor-pointer rounded accent-navy"
          />
          <span>{dsCopy.plans.confirmOptimizeLabel}</span>
        </label>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setConfirmPlanKey(null);
              onExecuteComboMoves(moves, {
                autoOptimizeLineup: confirmAutoLineup,
              });
            }}
            className="btn-tactile-pitch inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-all active:translate-y-px active:scale-[0.985]"
          >
            <Check aria-hidden="true" className="size-3.5 stroke-3" />
            <span>{dsCopy.plans.confirmApplyCta}</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmPlanKey(null)}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-white px-3 text-xs font-bold text-navy/80 transition-colors hover:bg-slate-100"
          >
            {dsCopy.plans.confirmCancelCta}
          </button>
        </div>
      </div>
    );
  };

  const renderPlanCard = (plan: DoctorComboPlan, planIdx: number) => {
    const netVal = plan.horizonXiNetGain;
    const netSign = netVal >= 0 ? "+" : "";
    const gwSign = plan.gwXiNetGain >= 0 ? "+" : "";
    const isAltPlan = planIdx > 0;
    const headerTitle = isAltPlan
      ? dsCopy.plans.planB
      : report.comboPlans.length > 1
        ? dsCopy.plans.planA
        : plan.movesCount === 1
          ? format(dsCopy.plans.gwMoveTitle, { gw })
          : format(dsCopy.plans.gwMultiTitle, { gw, count: plan.movesCount });
    const priceBadge = renderPriceUrgencyBadge(plan.legs, plan.bankAfterTenths);

    return (
      <div
        key={plan.id}
        className={cn(
          "doctor-plan-card doctor-panel-enter rounded-2xl p-3",
          isAltPlan && "border-border/80 bg-slate-50/45"
        )}
      >
        {/* Clean 1-Line Card Header: Title + Single Cost Pill (Zero Badge Soup!) */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-sans text-xs font-extrabold text-navy">
              {headerTitle}
            </span>
            {report.comboPlans.length > 1 ? (
              <span
                className={cn(
                  "shrink-0 rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold",
                  isAltPlan
                    ? "bg-sky-soft text-sky-strong"
                    : "bg-navy/10 text-navy"
                )}
              >
                {isAltPlan ? dsCopy.plans.kindAlt : dsCopy.plans.kindOptimal}
              </span>
            ) : null}
          </div>
          <span
            className={cn(
              "shrink-0 rounded-md px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tabular-nums",
              plan.extraHitCost === 0
                ? "bg-pitch-soft text-pitch-strong"
                : "bg-gold-soft text-gold-strong"
            )}
          >
            {plan.extraHitCost === 0
              ? dsCopy.plans.freeTag
              : format(dsCopy.plans.hitTag, { cost: plan.extraHitCost })}
          </span>
        </div>

        {/* Optional Single Urgent Price Alert Row */}
        {priceBadge ? <div className="mt-1.5">{priceBadge}</div> : null}

        {/* Transfer Legs */}
        <div className="mt-2.5 space-y-2.5">
          {plan.legs.map((leg) => (
            <LegComparisonBlock
              key={`${leg.outPlayer.player.id}-${leg.inPlayer.id}`}
              leg={leg}
              gw={gw}
              horizonGwsCount={plan.horizonGwsCount}
              dictionary={dictionary}
              onOpenPlayerDossier={onOpenPlayerDossier}
              onLockOutPlayer={onToggleDoctorLock}
              onExcludeInPlayer={onToggleDoctorExclude}
            />
          ))}
        </div>

        {/* Clean 3-Column Impact Summary Strip */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-border/70 pt-2.5 text-center tabular-nums">
          <div className="rounded-xl bg-slate-50 px-2 py-1.5">
            <span className="block text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
              {format(dsCopy.plans.impactGwLabel, { gw })}
            </span>
            <span
              dir="ltr"
              className={cn(
                "mt-0.5 block font-heading text-xs font-extrabold",
                plan.gwXiNetGain >= 0 ? "text-pitch-strong" : "text-gold-strong"
              )}
            >
              {format(dsCopy.roadmap.xiPts, {
                pts: `${gwSign}${plan.gwXiNetGain.toFixed(1)}`,
              })}
            </span>
          </div>

          <div className="rounded-xl bg-pitch-soft/75 px-2 py-1.5">
            <span className="block text-[length:var(--text-gw-sub)] font-bold text-navy/80">
              {plan.horizonGwsCount > 1
                ? format(dsCopy.plans.impactHorizonLabel, {
                    gws: plan.horizonGwsCount,
                  })
                : format(dsCopy.plans.impactGwLabel, { gw })}
            </span>
            <span
              dir="ltr"
              className={cn(
                "mt-0.5 block font-heading text-xs font-extrabold",
                netVal >= 0 ? "text-pitch-strong" : "text-gold-strong"
              )}
            >
              {format(dsCopy.roadmap.xiPts, {
                pts: `${netSign}${netVal.toFixed(1)}`,
              })}
            </span>
          </div>

          <div className="rounded-xl bg-slate-50 px-2 py-1.5">
            <span className="block text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
              {dsCopy.plans.impactBankLabel}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block font-heading text-xs font-extrabold text-navy"
            >
              {format(dictionary.planner.hud.bankValue, {
                value: (plan.bankAfterTenths / 10).toFixed(1),
              })}
            </span>
          </div>
        </div>

        {/* Bottom Full-Width Review & Approval CTA */}
        {renderApprovalBar({
          confirmKey: plan.id,
          moves: plan.legs.map((l) => ({
            outId: l.outPlayer.player.id,
            inId: l.inPlayer.id,
          })),
          movesSummary: plan.legs.map((l) => ({
            outName: l.outPlayer.player.webName,
            inName: l.inPlayer.webName,
          })),
          bankAfterTenths: plan.bankAfterTenths,
          ctaLabel:
            plan.movesCount === 1
              ? dsCopy.plans.reviewApplyCta
              : format(dsCopy.plans.reviewApplyMultiCta, {
                  count: plan.movesCount,
                }),
        })}
      </div>
    );
  };

  const xrayActionBadgeCount = report.squadXray
    ? report.squadXray.urgentCount + report.squadXray.sellCandidateCount
    : 0;
  const hasUrgentXrayFire = (report.squadXray?.urgentCount ?? 0) > 0;

  const jumpToUnlockPlayer = (playerId: number) => {
    setSelectedTargetId(playerId);
    setUnlockSearch("");
    setSubMode("unlock");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top 3-Tab Navigation: `GW Plan` | `My Squad` | `Get Player` */}
      <div className="shrink-0 border-b border-border bg-slate-50/90 px-3 py-2">
        <div className="fdr-segmented-track grid grid-cols-3 gap-1 rounded-xl p-1">
          <button
            type="button"
            aria-pressed={subMode === "advice"}
            onClick={() => setSubMode("advice")}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-chip-gw font-extrabold transition-all",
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
            aria-pressed={subMode === "xray"}
            onClick={() => setSubMode("xray")}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-chip-gw font-extrabold transition-all",
              subMode === "xray"
                ? "fdr-pill-active-pitch"
                : "text-navy/75 hover:text-navy"
            )}
          >
            <Users aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{dsCopy.modeXray}</span>
            {xrayActionBadgeCount > 0 ? (
              <span
                className={cn(
                  "inline-flex min-w-4.5 items-center justify-center rounded-full px-1 py-0 text-[length:var(--text-gw-sub)] leading-tight font-extrabold tabular-nums",
                  subMode === "xray"
                    ? "bg-pitch text-navy-deep"
                    : hasUrgentXrayFire
                      ? "bg-danger/15 text-danger"
                      : "bg-gold-soft text-gold-strong"
                )}
              >
                {xrayActionBadgeCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-pressed={subMode === "unlock"}
            onClick={() => setSubMode("unlock")}
            className={cn(
              "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1 text-chip-gw font-extrabold transition-all",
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

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 1: GW PLAN — SINGLE UNIFIED DOCTOR BRAIN (DECISION -> CAPTAIN -> ROADMAP)
         ═══════════════════════════════════════════════════════════════════════ */}
      {subMode === "advice" ? (
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5">
          {/* Active Lock / Exclude Refine Chips (Strictly When Manager Set Them) */}
          {hasActiveFilters ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {lockedIds.map((pid) => {
                const p = playerByIdMap.get(pid);
                if (!p) return null;
                return (
                  <button
                    key={`lock-${pid}`}
                    type="button"
                    onClick={() => onToggleDoctorLock?.(pid)}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-navy/20 bg-navy/8 px-2 text-[length:var(--text-gw-sub)] font-extrabold text-navy transition-colors hover:bg-navy/15"
                  >
                    <Lock
                      aria-hidden="true"
                      className="size-2.5 text-pitch-strong"
                    />
                    <span>
                      {format(dsCopy.controls.lockedChip, {
                        name: p.webName,
                      })}
                    </span>
                    <X aria-hidden="true" className="size-2.5 opacity-70" />
                  </button>
                );
              })}
              {excludedIds.map((pid) => {
                const p = playerByIdMap.get(pid);
                if (!p) return null;
                return (
                  <button
                    key={`excl-${pid}`}
                    type="button"
                    onClick={() => onToggleDoctorExclude?.(pid)}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-danger/25 bg-danger/10 px-2 text-[length:var(--text-gw-sub)] font-extrabold text-danger transition-colors hover:bg-danger/15"
                  >
                    <Ban aria-hidden="true" className="size-2.5" />
                    <span>
                      {format(dsCopy.controls.excludedChip, {
                        name: p.webName,
                      })}
                    </span>
                    <X aria-hidden="true" className="size-2.5 opacity-70" />
                  </button>
                );
              })}
              {onClearDoctorConstraints ? (
                <button
                  type="button"
                  onClick={onClearDoctorConstraints}
                  className="cursor-pointer px-1 text-[length:var(--text-gw-sub)] font-extrabold text-muted-foreground underline underline-offset-2 hover:text-navy"
                >
                  {dsCopy.controls.clearAll}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* ZONE 1 & 2: Calm Analyzing State (~120ms MILP) OR Final Unified Decision */}
          {isMilpLoading ? (
            <div className="doctor-verdict-navy rounded-2xl p-4 text-white">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-pitch/20 px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-pitch">
                  <Sparkles
                    aria-hidden="true"
                    className="size-3 animate-pulse"
                  />
                  <span>{format(dsCopy.verdict.badge, { gw })}</span>
                </span>
                <div className="flex items-center gap-1.5 text-[length:var(--text-gw-sub)] font-bold text-white/80 tabular-nums">
                  <span className="rounded-md bg-white/10 px-1.5 py-0.5">
                    {format(dsCopy.verdict.ftPill, {
                      count: report.ftRemaining,
                    })}
                  </span>
                  <span className="rounded-md bg-white/10 px-1.5 py-0.5">
                    {format(dsCopy.verdict.bankPill, {
                      value: (gwState.bankTenths / 10).toFixed(1),
                    })}
                  </span>
                </div>
              </div>
              <p className="mt-3 font-sans text-sm font-extrabold text-white">
                {dsCopy.controls.milpOptimizing}
              </p>
              <p className="mt-0.5 text-xs text-white/75">
                {dsCopy.controls.milpOptimizingSub}
              </p>
              <div className="doctor-analyzing-shimmer mt-3 h-2 w-full rounded-full bg-white/10" />
            </div>
          ) : (
            <div className="doctor-panel-enter space-y-3">
              {/* 1. Hero Decision Banner */}
              <div className="doctor-verdict-navy rounded-2xl p-3.5 text-white">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tracking-wide uppercase",
                        verdictContent.pillClass
                      )}
                    >
                      {format(dsCopy.verdict.badge, { gw })}
                    </span>
                    {report.oddsCoverageGw === gw ? (
                      <span className="rounded-md bg-white/12 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-pitch">
                        {dsCopy.verdict.oddsBackedBadge}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5 text-[length:var(--text-gw-sub)] font-bold text-white/90 tabular-nums">
                    <span className="rounded-md bg-white/12 px-2 py-0.5">
                      {format(dsCopy.verdict.ftPill, {
                        count: report.ftRemaining,
                      })}
                    </span>
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5",
                        gwState.bankTenths < 0
                          ? "bg-danger/35 text-white"
                          : "bg-white/12"
                      )}
                    >
                      {format(dsCopy.verdict.bankPill, {
                        value: (gwState.bankTenths / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>

                <h3 className="mt-2.5 font-sans text-base leading-snug font-extrabold text-white">
                  {verdictContent.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-white/80">
                  {verdictContent.body}
                </p>

                {/* Half-1 Chip Expiry Alert (GW 17..19) */}
                {report.expiringHalf1Chips &&
                report.expiringHalf1Chips.length > 0 ? (
                  <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-gold/35 bg-gold/15 px-2.5 py-1.5 text-chip-gw font-bold text-white/95">
                    <ShieldAlert
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-gold"
                    />
                    <span className="truncate">
                      {format(dsCopy.verdict.expiringChipsNote, {
                        chips: report.expiringHalf1Chips
                          .map((code) =>
                            code === "3xc"
                              ? chipsCopy.names.tripleCaptain
                              : chipsCopy.names[code]
                          )
                          .join(" · "),
                      })}
                    </span>
                  </div>
                ) : null}

                {/* 1-Tap Chip Activation CTA on Crisis Chip */}
                {report.verdictKind === "crisis_chip" &&
                report.recommendedChipCode &&
                onActivateChip ? (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => onActivateChip(report.recommendedChipCode!)}
                      className="btn-tactile-pitch inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-all active:translate-y-px active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <Zap aria-hidden="true" className="size-3.5 shrink-0" />
                      <span>
                        {format(dsCopy.verdict.activateChipCta, {
                          chip:
                            report.recommendedChipCode === "wildcard"
                              ? chipsCopy.names.wildcard
                              : chipsCopy.names.freehit,
                        })}
                      </span>
                    </button>
                  </div>
                ) : null}

                {/* Planned-Chip Horizon Notice */}
                {report.plannedChipContext ? (
                  <div className="mt-2.5 flex items-start gap-1.5 rounded-xl border border-gold/35 bg-gold/15 px-2.5 py-2 text-chip-gw leading-snug font-bold text-white/95">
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

                {/* Free Bench Solution Callout (Always Checked First!) */}
                {report.benchCoverTip ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-pitch/35 bg-white/10 px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <span className="block text-[length:var(--text-gw-sub)] font-extrabold text-pitch">
                        {dsCopy.benchTip.badge}
                      </span>
                      <p className="mt-0.5 text-chip-gw leading-snug font-semibold text-white/95">
                        {format(dsCopy.benchTip.body, {
                          benchIn: report.benchCoverTip.benchIn.player.webName,
                          inPts: report.benchCoverTip.benchIn.gwXpts.toFixed(1),
                          starterOut:
                            report.benchCoverTip.starterOut.player.webName,
                          outPts:
                            report.benchCoverTip.starterOut.gwXpts.toFixed(1),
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
                      className="btn-tactile-pitch inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg px-2.5 text-chip-gw font-extrabold transition-all active:translate-y-px active:scale-[0.985]"
                    >
                      {dsCopy.benchTip.action}
                    </button>
                  </div>
                ) : null}
              </div>

              {/* 2A. Active Wildcard / Free Hit Full 15-Player Rebuild Card */}
              {report.chipRebuildPlan && report.chipRebuildPlan.movesCount > 0
                ? (() => {
                    const rebuild = report.chipRebuildPlan;
                    const gwGainSign = rebuild.gwXiNetGain >= 0 ? "+" : "";
                    const horGainSign =
                      rebuild.horizonXiNetGain >= 0 ? "+" : "";
                    const shownChanges = rebuild.topChanges.slice(0, 5);
                    const remainingSwaps = Math.max(
                      0,
                      rebuild.movesCount - shownChanges.length
                    );
                    return (
                      <section className="doctor-plan-card rounded-2xl border border-pitch-strong/35 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md bg-pitch-soft px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong">
                            <Layers
                              aria-hidden="true"
                              className="size-3 shrink-0"
                            />
                            <span>
                              {rebuild.chip === "wildcard"
                                ? dsCopy.rebuild.wcBadge
                                : format(dsCopy.rebuild.fhBadge, { gw })}
                            </span>
                          </span>
                          <p className="text-xs font-extrabold text-navy tabular-nums">
                            {format(dsCopy.rebuild.summary, {
                              moves: rebuild.movesCount,
                              kept: rebuild.keptCount,
                            })}
                          </p>
                        </div>

                        {shownChanges.length > 0 ? (
                          <div className="mt-2.5 space-y-1.5">
                            {shownChanges.map((ch) => (
                              <div
                                key={`rb-${ch.outPlayer.id}-${ch.inPlayer.id}`}
                                className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-slate-50/80 px-2.5 py-1.5 text-chip-gw"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <span
                                    dir="ltr"
                                    className="truncate font-bold text-muted-foreground line-through"
                                  >
                                    {ch.outPlayer.webName}
                                  </span>
                                  <ArrowRight
                                    aria-hidden="true"
                                    className="size-3 shrink-0 text-pitch-strong rtl:rotate-180"
                                  />
                                  <span
                                    dir="ltr"
                                    className="truncate font-extrabold text-navy"
                                  >
                                    {ch.inPlayer.webName}
                                  </span>
                                </div>
                                <span
                                  dir="ltr"
                                  className="shrink-0 font-heading font-extrabold text-pitch-strong tabular-nums"
                                >
                                  {rebuild.horizonGwsCount > 1
                                    ? `${ch.horizonDelta >= 0 ? "+" : ""}${ch.horizonDelta.toFixed(1)}`
                                    : `${ch.gwDelta >= 0 ? "+" : ""}${ch.gwDelta.toFixed(1)}`}
                                </span>
                              </div>
                            ))}
                            {remainingSwaps > 0 ? (
                              <p className="px-1 text-chip-gw font-bold text-muted-foreground">
                                {format(dsCopy.rebuild.moreSwaps, {
                                  count: remainingSwaps,
                                })}
                              </p>
                            ) : null}
                          </div>
                        ) : null}

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2.5 text-chip-gw font-bold tabular-nums">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md bg-pitch-soft px-2 py-0.5 font-extrabold text-pitch-strong">
                              {rebuild.horizonGwsCount > 1
                                ? format(dsCopy.plans.netHorizonBadge, {
                                    sign: horGainSign,
                                    pts: rebuild.horizonXiNetGain.toFixed(1),
                                    gws: rebuild.horizonGwsCount,
                                  })
                                : format(dsCopy.plans.netSingleGwBadge, {
                                    sign: gwGainSign,
                                    pts: rebuild.gwXiNetGain.toFixed(1),
                                    gw,
                                  })}
                            </span>
                            {rebuild.horizonGwsCount > 1 ? (
                              <span className="text-muted-foreground">
                                {format(dsCopy.plans.gwImpactSub, {
                                  gw,
                                  sign: gwGainSign,
                                  pts: rebuild.gwXiNetGain.toFixed(1),
                                })}
                              </span>
                            ) : null}
                          </div>

                          <div className="ms-auto flex items-center gap-2 whitespace-nowrap text-navy/80">
                            <span>
                              {format(dsCopy.rebuild.benchCost, {
                                value: (rebuild.benchCostTenths / 10).toFixed(1),
                              })}
                            </span>
                            <span>
                              {format(dsCopy.plans.bankAfterSub, {
                                value: (rebuild.bankAfterTenths / 10).toFixed(1),
                              })}
                            </span>
                          </div>
                        </div>

                        {renderApprovalBar({
                          confirmKey: `rebuild-${rebuild.chip}-${gw}`,
                          moves: rebuild.moves,
                          movesSummary: shownChanges.map((ch) => ({
                            outName: ch.outPlayer.webName,
                            inName: ch.inPlayer.webName,
                          })),
                          bankAfterTenths: rebuild.bankAfterTenths,
                          ctaLabel: dsCopy.rebuild.applyRebuild,
                          defaultAutoLineup: true,
                        })}
                      </section>
                    );
                  })()
                : null}

              {/* 2B. Recommended Transfer Card(s) (Best Plan + Optional Club-Diverse Alternative) */}
              {!report.chipRebuildPlan && report.comboPlans.length > 0 ? (
                <section className="space-y-2.5">
                  {report.comboPlans.map((plan, idx) =>
                    renderPlanCard(plan, idx)
                  )}
                </section>
              ) : null}

              {/* 2C. Next-GW Preview Card (When Rolling FT — Crisp, Accurate Copy!) */}
              {!report.chipRebuildPlan &&
              report.comboPlans.length === 0 &&
              report.rollIntoNextGwTip ? (
                <section className="doctor-roll-preview rounded-2xl p-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-sky-soft px-2 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-sky-strong">
                        {format(dsCopy.rollLookahead.badge, {
                          nextGw: report.rollIntoNextGwTip.nextGw,
                          ft: report.rollIntoNextGwTip.nextGwFreeTransfers,
                        })}
                      </span>
                      {report.rollIntoNextGwTip.hasDgwTarget ? (
                        <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong">
                          {dsCopy.rollLookahead.dgwTag}
                        </span>
                      ) : null}
                    </div>
                    <span
                      dir="ltr"
                      className="rounded-md bg-pitch-soft px-2 py-0.5 font-heading text-chip-gw font-extrabold text-pitch-strong tabular-nums"
                    >
                      {format(dsCopy.rollLookahead.gainBadge, {
                        gain: report.rollIntoNextGwTip.nextGwHorizonGain.toFixed(
                          1
                        ),
                      })}
                    </span>
                  </div>

                  <p className="mt-2 text-xs leading-snug font-semibold text-navy/85">
                    {report.rollIntoNextGwTip.rollReasonKind ===
                    "preserve_for_wc"
                      ? format(dsCopy.rollLookahead.bodyPreserveWc, {
                          nextGw: report.rollIntoNextGwTip.nextGw,
                          ft: report.rollIntoNextGwTip.nextGwFreeTransfers,
                        })
                      : report.rollIntoNextGwTip.rollReasonKind ===
                          "unlock_combo"
                        ? format(dsCopy.rollLookahead.bodyUnlockCombo, {
                            nextGw: report.rollIntoNextGwTip.nextGw,
                            ft: report.rollIntoNextGwTip.nextGwFreeTransfers,
                            count: report.rollIntoNextGwTip.legs.length,
                          })
                        : format(dsCopy.rollLookahead.bodyBetterEntry, {
                            nextGw: report.rollIntoNextGwTip.nextGw,
                            ft: report.rollIntoNextGwTip.nextGwFreeTransfers,
                          })}
                  </p>

                  {report.rollIntoNextGwTip.legs.length > 0 ? (
                    <div className="mt-2 space-y-1.5">
                      {report.rollIntoNextGwTip.legs.map((leg) => (
                        <div
                          key={`roll-${leg.outPlayer.id}-${leg.inPlayer.id}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span
                              dir="ltr"
                              className="truncate font-bold text-muted-foreground line-through"
                            >
                              {leg.outPlayer.webName}
                            </span>
                            <ArrowRight
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-sky-strong rtl:rotate-180"
                            />
                            <span
                              dir="ltr"
                              className="truncate font-extrabold text-navy"
                            >
                              {leg.inPlayer.webName}
                            </span>
                          </span>
                          <TeamBadge
                            code={leg.inPlayer.team.code}
                            shortName={leg.inPlayer.team.shortName}
                            className="size-4 shrink-0"
                          />
                        </div>
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* 2D. Progressive Disclosure: 5-GW Roadmap Accordion (Zero Duplicate Roll Box!) */}
              {report.milpSummary && report.milpSummary.roadmap.length >= 2 ? (
                <div className="overflow-hidden rounded-xl border border-border/80 bg-slate-50/80">
                  <button
                    type="button"
                    aria-expanded={roadmapOpen}
                    onClick={() => setRoadmapOpen((v) => !v)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-start text-chip-gw font-extrabold text-navy transition-colors hover:bg-slate-100/80"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Route
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-pitch-strong"
                      />
                      <span className="truncate">
                        {report.milpSummary.totalHorizonXiNetGain !== 0
                          ? format(dsCopy.roadmap.toggleOpen, {
                              gws: report.milpSummary.roadmap.length,
                              sign:
                                report.milpSummary.totalHorizonXiNetGain >= 0
                                  ? "+"
                                  : "",
                              pts: report.milpSummary.totalHorizonXiNetGain.toFixed(
                                1
                              ),
                            })
                          : format(dsCopy.roadmap.toggleOpenFlat, {
                              gws: report.milpSummary.roadmap.length,
                            })}
                      </span>
                    </span>
                    {roadmapOpen ? (
                      <ChevronUp
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    ) : (
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                    )}
                  </button>

                  <div
                    className="doctor-accordion-grid"
                    data-open={roadmapOpen ? "true" : "false"}
                  >
                    <div className="overflow-hidden">
                      <div className="divide-y divide-border/60 border-t border-border/60 bg-white px-3 py-1">
                        {report.milpSummary.roadmap.map((step) => (
                          <div
                            key={step.gameweekId}
                            className="flex items-start justify-between gap-2 py-2 text-chip-gw"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-heading font-extrabold text-navy">
                                  {format(dsCopy.roadmap.gwLabel, {
                                    gw: step.gameweekId,
                                  })}
                                </span>
                                <span className="rounded-xs bg-navy/8 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy/80 tabular-nums">
                                  {format(dsCopy.roadmap.ftBadge, {
                                    count: step.freeTransfersBefore,
                                  })}
                                </span>
                                {step.hitsTaken > 0 ? (
                                  <span className="rounded-xs bg-gold-soft px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-gold-strong tabular-nums">
                                    {format(dsCopy.roadmap.hitBadge, {
                                      cost: step.hitsTaken * 4,
                                    })}
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 truncate font-semibold text-navy/85">
                                {step.moves.length === 0
                                  ? dsCopy.roadmap.rollLabel
                                  : step.moves
                                      .map(
                                        (m) =>
                                          `${m.outPlayer.webName} → ${m.inPlayer.webName}`
                                      )
                                      .join(" + ")}
                              </p>
                            </div>

                            <div className="shrink-0 text-end tabular-nums">
                              <span className="block font-heading font-extrabold text-pitch-strong">
                                {format(dsCopy.roadmap.xiPts, {
                                  pts: step.projectedXiXpts.toFixed(1),
                                })}
                              </span>
                              {step.captainName ? (
                                <span className="block truncate text-[length:var(--text-gw-sub)] font-semibold text-muted-foreground">
                                  {format(dsCopy.roadmap.captainTag, {
                                    name: step.captainName,
                                  })}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* ZONE 3: GW CAPTAINCY & SMART VICE-CAPTAIN */}
          {report.captaincy.normal || report.captaincy.aggressive ? (
            <section className="space-y-2">
              <div className="flex items-center gap-1.5 px-0.5">
                <Crown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-gold-strong"
                />
                <h4 className="font-sans text-xs font-extrabold text-navy">
                  {format(dsCopy.captaincy.heading, { gw })}
                </h4>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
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
                  <div className="doctor-cap-alt flex min-w-0 flex-col justify-between rounded-2xl p-2.5">
                    <div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-navy">
                        <ShieldCheck
                          aria-hidden="true"
                          className="size-3 shrink-0"
                        />
                        <span>{dsCopy.captaincy.alternativeBadge}</span>
                      </span>
                      <p className="mt-2.5 font-sans text-xs font-extrabold text-navy">
                        {dsCopy.captaincy.noSafeDiffTitle}
                      </p>
                      <p className="mt-1 text-chip-gw leading-snug font-medium text-muted-foreground">
                        {dsCopy.captaincy.noSafeDiffBody}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Smart Vice-Captain Strip (1-Tap Set V + Fixture Diversification) */}
              {report.captaincy.viceCaptain ? (() => {
                const vc = report.captaincy.viceCaptain;
                const isCurrentVc = gwState.viceCaptainId === vc.player.id;
                const vcTile = formatFixtureTileText(
                  vc.gwFixtures,
                  homeCode,
                  awayCode,
                  dsCopy.plans.bgwChip
                );
                return (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-slate-50/85 px-2.5 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenPlayerDossier(vc.player.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
                    >
                      <span className="shrink-0 rounded-md bg-navy/10 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-navy">
                        {dsCopy.captaincy.viceBadge}
                      </span>
                      <span className="size-7 shrink-0 overflow-hidden rounded-lg border border-border bg-white">
                        <PlayerImage
                          code={vc.player.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <span className="min-w-0 flex-1 overflow-hidden">
                        <span className="flex items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="truncate font-sans text-xs font-extrabold text-navy"
                          >
                            {vc.player.webName}
                          </span>
                          <span
                            dir={vcTile.isBlank ? undefined : "ltr"}
                            className={cn(
                              "shrink-0 rounded-xs px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold uppercase",
                              vcTile.fdrClass
                            )}
                          >
                            {vcTile.label}
                          </span>
                        </span>
                        <span className="block truncate text-[length:var(--text-gw-sub)] font-semibold text-muted-foreground">
                          {report.captaincy.viceSharesFixture
                            ? dsCopy.captaincy.viceSharesFixture
                            : dsCopy.captaincy.viceSmartDiffMatch}
                        </span>
                      </span>
                    </button>

                    {onMakeViceCaptain ? (
                      <button
                        type="button"
                        disabled={isCurrentVc}
                        onClick={() => onMakeViceCaptain(vc.player.id)}
                        className={cn(
                          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-gw-sub)] font-extrabold transition-colors",
                          isCurrentVc
                            ? "cursor-default border border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
                            : "border border-border bg-white text-navy hover:bg-navy hover:text-white"
                        )}
                      >
                        {isCurrentVc ? (
                          <>
                            <Check aria-hidden="true" className="size-3 stroke-3" />
                            <span>{dsCopy.captaincy.activeVice}</span>
                          </>
                        ) : (
                          <span>{dsCopy.captaincy.setVice}</span>
                        )}
                      </button>
                    ) : null}
                  </div>
                );
              })() : null}
            </section>
          ) : null}

          {/* ZONE 4 (Strictly Conditional): Patience Reminder with Clear This-GW -> Next-3 Contrast */}
          {!isMilpLoading && report.holdShieldTip ? (() => {
            const shield = report.holdShieldTip;
            const curFxs =
              shield.currentFixtures ?? shield.playerNode.gwFixtures;
            const curTile = formatFixtureTileText(
              curFxs,
              homeCode,
              awayCode,
              dsCopy.plans.bgwChip
            );
            return (
              <div className="doctor-hold-shield rounded-2xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-gold-strong">
                    <ShieldAlert
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    <span>
                      {format(dsCopy.holdShield.badge, {
                        player: shield.playerNode.player.webName,
                      })}
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {typeof shield.nextCleanSheetPct === "number" ? (
                      <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
                        {format(dsCopy.holdShield.nextCsChip, {
                          pct: shield.nextCleanSheetPct,
                        })}
                      </span>
                    ) : typeof shield.nextAnytimeGoalPct === "number" ? (
                      <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold text-pitch-strong tabular-nums">
                        {format(dsCopy.holdShield.nextGoalChip, {
                          pct: shield.nextAnytimeGoalPct,
                        })}
                      </span>
                    ) : null}
                    {shield.lockedProfitTenths >= 2 ? (
                      <span className="rounded-md bg-white/85 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy tabular-nums">
                        {format(dsCopy.holdShield.lockedValueNote, {
                          profit: (shield.lockedProfitTenths / 10).toFixed(1),
                        })}
                      </span>
                    ) : null}
                  </div>
                </div>

                <p className="mt-1 text-xs leading-snug font-semibold text-navy/85">
                  {format(dsCopy.holdShield.body, {
                    pts: shield.futureXpts.toFixed(1),
                    gws: shield.futureSlots.length,
                  })}
                </p>

                <div className="mt-2 flex items-center gap-1.5">
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
                      {format(dsCopy.holdShield.thisGwTag, { gw })}
                    </span>
                    <span
                      dir={curTile.isBlank ? undefined : "ltr"}
                      className={cn(
                        "rounded-xs px-1.5 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold uppercase",
                        curTile.fdrClass
                      )}
                    >
                      {curTile.label}
                    </span>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3 shrink-0 text-muted-foreground rtl:rotate-180"
                  />
                  <span className="text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
                    {dsCopy.holdShield.nextTag}
                  </span>
                  <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
                    {shield.futureSlots.slice(0, 3).map((slot) => {
                      const tile = formatFixtureTileText(
                        slot.fixtures,
                        homeCode,
                        awayCode,
                        dsCopy.plans.bgwChip
                      );
                      return (
                        <span
                          key={slot.gameweekId}
                          dir={tile.isBlank ? undefined : "ltr"}
                          className={cn(
                            "flex h-5 items-center justify-center rounded-xs px-1 text-center font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold truncate uppercase",
                            tile.fdrClass
                          )}
                        >
                          {tile.label}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })() : null}
        </div>
      ) : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 2: MY SQUAD (15-PLAYER CHECK — ALWAYS SUMS TO 15, ZERO JARGON!)
         ═══════════════════════════════════════════════════════════════════════ */}
      {subMode === "xray" && report.squadXray
        ? (() => {
            const xray = report.squadXray;
            const sellTotal = xray.urgentCount + xray.sellCandidateCount;
            const watchTotal = xray.watchCount;
            const holdCoreTotal = xray.holdCount + xray.coreCount;
            const reviewTotal = sellTotal + watchTotal;
            const isRollAligned =
              report.verdictKind === "roll_ft" ||
              report.verdictKind === "avoid_hit" ||
              report.verdictKind === "keep_squad";

            const filteredRows = xray.players.filter((item) => {
              if (xrayFilter === "sell") {
                return (
                  item.verdict === "urgent_sell" ||
                  item.verdict === "sell_candidate" ||
                  item.verdict === "watch"
                );
              }
              if (xrayFilter === "hold") {
                return (
                  item.verdict === "hold_now" || item.verdict === "core_lock"
                );
              }
              return true;
            });

            return (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
                {/* 1. 15-Player Summary Banner (Exact 3-Bucket Sum = 15, Aligned with GW Plan) */}
                <div className="doctor-verdict-navy rounded-2xl p-3.5 text-white">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="rounded-md bg-pitch px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tracking-wide text-navy-deep uppercase">
                      {format(dsCopy.xray.bannerBadge, { gw })}
                    </span>
                    <div className="flex items-center gap-1 text-[length:var(--text-gw-sub)] font-extrabold tabular-nums">
                      {sellTotal > 0 ? (
                        <span className="rounded-md bg-gold px-1.5 py-0.5 text-navy-deep">
                          {format(dsCopy.xray.countSell, { count: sellTotal })}
                        </span>
                      ) : null}
                      {watchTotal > 0 ? (
                        <span className="rounded-md bg-sky-bright/25 px-1.5 py-0.5 text-sky-bright">
                          {format(dsCopy.xray.countWatch, {
                            count: watchTotal,
                          })}
                        </span>
                      ) : null}
                      <span className="rounded-md bg-pitch/20 px-1.5 py-0.5 text-pitch">
                        {format(dsCopy.xray.countHold, {
                          count: holdCoreTotal,
                        })}
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-2 font-sans text-sm font-extrabold text-white">
                    {xray.squadIsHealthyToRoll
                      ? dsCopy.xray.healthyTitle
                      : isRollAligned
                        ? format(dsCopy.xray.rollWaitTitle, {
                            count: sellTotal,
                          })
                        : format(dsCopy.xray.actionTitle, { count: sellTotal })}
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/80">
                    {xray.squadIsHealthyToRoll
                      ? dsCopy.xray.healthyBody
                      : isRollAligned
                        ? dsCopy.xray.rollWaitBody
                        : dsCopy.xray.actionBody}
                  </p>
                </div>

                {/* 2. Quick Triage Filter Strip */}
                <div className="fdr-segmented-track grid grid-cols-3 gap-1 rounded-xl p-0.5">
                  {(
                    [
                      {
                        id: "all",
                        label: format(dsCopy.xray.filterAll, {
                          count: xray.players.length,
                        }),
                      },
                      {
                        id: "sell",
                        label: format(dsCopy.xray.filterSell, {
                          count: reviewTotal,
                        }),
                      },
                      {
                        id: "hold",
                        label: format(dsCopy.xray.filterHold, {
                          count: holdCoreTotal,
                        }),
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={xrayFilter === tab.id}
                      onClick={() => setXrayFilter(tab.id)}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center justify-center rounded-lg px-1.5 text-chip-gw font-extrabold transition-all",
                        xrayFilter === tab.id
                          ? "fdr-pill-active text-white"
                          : "text-navy/75 hover:text-navy"
                      )}
                    >
                      <span className="truncate">{tab.label}</span>
                    </button>
                  ))}
                </div>

                {/* 3. Scannable 15-Player Cards (Fixture + GW xP + Plain Verdict — Zero Jargon!) */}
                <div className="space-y-2">
                  {filteredRows.map((item) => {
                    const p = item.node.player;
                    const badge = xrayVerdictBadge(item.verdict, dsCopy.xray);
                    const reasonText = xrayReasonLabel(
                      item.primaryReason,
                      gw,
                      dsCopy.xray.reasons
                    );
                    const isExpanded = expandedXrayId === p.id;
                    const isLocked = lockedIds.includes(p.id);
                    const curTile = formatFixtureTileText(
                      item.node.gwFixtures,
                      homeCode,
                      awayCode,
                      dsCopy.plans.bgwChip
                    );

                    return (
                      <div
                        key={p.id}
                        className="overflow-hidden rounded-2xl border border-border/80 bg-white transition-colors"
                      >
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedXrayId((cur) =>
                              cur === p.id ? null : p.id
                            )
                          }
                          className="flex w-full cursor-pointer items-center gap-2.5 p-2.5 text-start transition-colors hover:bg-slate-50/90"
                        >
                          <span className="size-9 shrink-0 overflow-hidden rounded-xl border border-border bg-slate-50">
                            <PlayerImage
                              code={p.code}
                              alt=""
                              size={110}
                              className="player-avatar-face-zoom size-full object-cover object-top"
                            />
                          </span>

                          <span className="min-w-0 flex-1 overflow-hidden">
                            <span className="flex items-center gap-1.5">
                              <span
                                dir="ltr"
                                className="truncate font-sans text-xs font-extrabold text-navy"
                              >
                                {p.webName}
                              </span>
                              <TeamBadge
                                code={p.team.code}
                                shortName={p.team.shortName}
                                className="size-3.5 shrink-0"
                              />
                              <span className="shrink-0 rounded-xs bg-slate-100 px-1 py-0 text-[length:var(--text-gw-sub)] font-bold text-muted-foreground">
                                {item.isStarter
                                  ? dsCopy.xray.starterTag
                                  : dsCopy.xray.benchTag}
                              </span>
                            </span>
                            <span className="mt-0.5 block truncate text-chip-gw font-medium text-muted-foreground">
                              {reasonText}
                            </span>
                          </span>

                          <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                            <span
                              className={cn(
                                "rounded-md px-1.5 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold",
                                badge.toneClass
                              )}
                            >
                              {badge.label}
                            </span>
                            <span className="flex items-center gap-1">
                              <span
                                dir={curTile.isBlank ? undefined : "ltr"}
                                className={cn(
                                  "rounded-xs px-1 py-0.5 font-heading text-[length:var(--text-gw-sub)] leading-none font-extrabold uppercase",
                                  curTile.fdrClass
                                )}
                              >
                                {curTile.label}
                              </span>
                              <span className="font-heading text-chip-gw font-extrabold text-pitch-strong">
                                {item.node.gwXpts.toFixed(1)}
                              </span>
                            </span>
                          </span>

                          {isExpanded ? (
                            <ChevronUp
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDown
                              aria-hidden="true"
                              className="size-4 shrink-0 text-muted-foreground"
                            />
                          )}
                        </button>

                        <div
                          className="doctor-accordion-grid"
                          data-open={isExpanded ? "true" : "false"}
                        >
                          <div className="overflow-hidden">
                            <div className="space-y-2.5 border-t border-border/70 bg-slate-50/75 p-3">
                              {/* Meta + 4-GW Fixtures + Actions */}
                              <div className="flex flex-wrap items-center justify-between gap-2 text-chip-gw font-bold tabular-nums">
                                <div className="flex items-center gap-1.5">
                                  <PositionBadge
                                    positionId={p.position.id}
                                    label={p.position.shortName}
                                    locale={locale}
                                    className="px-1.5 py-0 text-[length:var(--text-gw-sub)]"
                                  />
                                  <span dir="ltr" className="text-navy">
                                    {format(dictionary.planner.hud.bankValue, {
                                      value: (
                                        item.node.sellingPrice / 10
                                      ).toFixed(1),
                                    })}
                                  </span>
                                  <span className="text-muted-foreground">
                                    ·{" "}
                                    {format(dsCopy.plans.horizonXpShort, {
                                      gws: xray.horizonGws.length,
                                      pts: getPlayerHorizonXpts(
                                        p,
                                        gw,
                                        xray.horizonGws.length
                                      ).toFixed(1),
                                    })}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {onToggleDoctorLock ? (
                                    <button
                                      type="button"
                                      onClick={() => onToggleDoctorLock(p.id)}
                                      className={cn(
                                        "inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-[length:var(--text-gw-sub)] font-extrabold transition-colors",
                                        isLocked
                                          ? "bg-navy text-white"
                                          : "border border-border bg-white text-navy hover:bg-slate-100"
                                      )}
                                    >
                                      <Lock
                                        aria-hidden="true"
                                        className="size-3"
                                      />
                                      <span>
                                        {format(dsCopy.plans.keepOutShort, {
                                          name: p.webName,
                                        })}
                                      </span>
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => onOpenPlayerDossier(p.id)}
                                    className="inline-flex h-7 cursor-pointer items-center rounded-lg border border-border bg-white px-2 text-[length:var(--text-gw-sub)] font-extrabold text-navy hover:bg-slate-100"
                                  >
                                    {dictionary.players.compare.tabs.stats}
                                  </button>
                                </div>
                              </div>

                              <HorizonSlotStrip
                                slots={item.horizonSlots}
                                homeCode={homeCode}
                                awayCode={awayCode}
                                bgwLabel={dsCopy.plans.bgwChip}
                              />

                              {/* Direct Positive Replacements */}
                              {item.verdict === "core_lock" ||
                              item.slotRole === "bench_fodder" ||
                              item.primaryReason === "reliable_gk" ? (
                                <p className="rounded-xl bg-white px-2.5 py-2 text-chip-gw font-semibold text-muted-foreground">
                                  {dsCopy.xray.noReplacementsNeeded}
                                </p>
                              ) : item.replacements.length === 0 ? (
                                <p className="rounded-xl bg-white px-2.5 py-2 text-chip-gw font-semibold text-muted-foreground">
                                  {dsCopy.xray.noAffordableReplacements}
                                </p>
                              ) : (
                                <div className="space-y-1.5 pt-0.5">
                                  <p className="text-chip-gw font-extrabold text-navy">
                                    {format(dsCopy.xray.replacementsHeading, {
                                      gw,
                                    })}
                                  </p>

                                  {item.replacements.map((rep) => {
                                    const bInfo = xrayBucketLabel(
                                      rep.bucket,
                                      dsCopy.xray
                                    );
                                    const hSign =
                                      rep.horizonGain >= 0 ? "+" : "";
                                    const gSign = rep.gwGain >= 0 ? "+" : "";
                                    const pSign =
                                      rep.priceDeltaTenths > 0
                                        ? "+"
                                        : rep.priceDeltaTenths < 0
                                          ? "-"
                                          : "";

                                    return (
                                      <div
                                        key={`${p.id}-${rep.player.id}`}
                                        className="rounded-xl border border-border/80 bg-white p-2.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex min-w-0 flex-1 items-center gap-2">
                                            <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-50">
                                              <PlayerImage
                                                code={rep.player.code}
                                                alt=""
                                                size={110}
                                                className="player-avatar-face-zoom size-full object-cover object-top"
                                              />
                                            </span>
                                            <div className="min-w-0 flex-1">
                                              <div className="flex items-center gap-1.5">
                                                <span
                                                  className={cn(
                                                    "shrink-0 rounded-xs px-1.5 py-0.5 text-[length:var(--text-gw-sub)] leading-none font-extrabold",
                                                    bInfo.toneClass
                                                  )}
                                                >
                                                  {bInfo.label}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    onOpenPlayerDossier(
                                                      rep.player.id
                                                    )
                                                  }
                                                  dir="ltr"
                                                  className="truncate cursor-pointer font-sans text-xs font-extrabold text-navy hover:underline"
                                                >
                                                  {rep.player.webName}
                                                </button>
                                                <TeamBadge
                                                  code={rep.player.team.code}
                                                  shortName={
                                                    rep.player.team.shortName
                                                  }
                                                  className="size-3.5 shrink-0"
                                                />
                                              </div>

                                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[length:var(--text-gw-sub)] font-bold tabular-nums">
                                                <span
                                                  dir="ltr"
                                                  className="text-navy"
                                                >
                                                  {format(
                                                    dictionary.planner.hud
                                                      .bankValue,
                                                    {
                                                      value: (
                                                        rep.costTenths / 10
                                                      ).toFixed(1),
                                                    }
                                                  )}
                                                  {rep.priceDeltaTenths !== 0
                                                    ? ` (${pSign}${(Math.abs(rep.priceDeltaTenths) / 10).toFixed(1)})`
                                                    : ""}
                                                </span>
                                                <span
                                                  className={cn(
                                                    "font-extrabold",
                                                    rep.horizonGain >= 0
                                                      ? "text-pitch-strong"
                                                      : "text-muted-foreground"
                                                  )}
                                                >
                                                  {format(
                                                    dsCopy.plans
                                                      .netHorizonBadge,
                                                    {
                                                      sign: hSign,
                                                      pts: rep.horizonGain.toFixed(
                                                        1
                                                      ),
                                                      gws: xray.horizonGws
                                                        .length,
                                                    }
                                                  )}
                                                </span>
                                                <span className="text-muted-foreground">
                                                  {format(
                                                    dsCopy.plans.gwImpactSub,
                                                    {
                                                      gw,
                                                      sign: gSign,
                                                      pts: rep.gwGain.toFixed(
                                                        1
                                                      ),
                                                    }
                                                  )}
                                                </span>
                                              </div>
                                            </div>
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() =>
                                              onExecuteComboMoves(
                                                [
                                                  {
                                                    outId: p.id,
                                                    inId: rep.player.id,
                                                  },
                                                ],
                                                { autoOptimizeLineup: false }
                                              )
                                            }
                                            className="btn-tactile-pitch inline-flex h-8 shrink-0 cursor-pointer items-center rounded-lg px-2.5 text-chip-gw font-extrabold transition-all active:translate-y-px active:scale-[0.985]"
                                          >
                                            {dsCopy.xray.applySwap}
                                          </button>
                                        </div>

                                        {rep.waitUntilGw !== null ? (
                                          <span className="mt-1.5 inline-block rounded-md bg-gold-soft px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-extrabold text-gold-strong">
                                            {format(dsCopy.xray.waitUntilBadge, {
                                              gw: rep.waitUntilGw,
                                            })}
                                          </span>
                                        ) : null}

                                        <HorizonSlotStrip
                                          slots={rep.horizonSlots}
                                          homeCode={homeCode}
                                          awayCode={awayCode}
                                          bgwLabel={dsCopy.plans.bgwChip}
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Smart 2-Move Bridge When a Standout Star Is Just Over Direct Budget */}
                              {item.nearBudgetTarget ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    jumpToUnlockPlayer(
                                      item.nearBudgetTarget!.player.id
                                    )
                                  }
                                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-sky-strong/30 bg-sky-soft/75 px-3 py-2 text-start text-chip-gw font-extrabold text-sky-strong transition-colors hover:bg-sky-soft"
                                >
                                  <span className="truncate">
                                    {format(dsCopy.xray.nearBudgetCta, {
                                      deficit: (
                                        item.nearBudgetTarget.deficitTenths / 10
                                      ).toFixed(1),
                                      player:
                                        item.nearBudgetTarget.player.webName,
                                      gain: item.nearBudgetTarget.horizonGain.toFixed(
                                        1
                                      ),
                                    })}
                                  </span>
                                  <ArrowRight
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 rtl:rotate-180"
                                  />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        : null}

      {/* ═══════════════════════════════════════════════════════════════════════
          TAB 3: GET PLAYER — TARGET ROUTE SOLVER ("كيف تضم أي لاعب؟")
         ═══════════════════════════════════════════════════════════════════════ */}
      {subMode === "unlock" ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
          {/* Intro + Search Bar */}
          <div className="space-y-2">
            {!solverResult ? (
              <div>
                <h3 className="font-sans text-sm font-extrabold text-navy">
                  {dsCopy.unlock.title}
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed font-medium text-muted-foreground">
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
                className="h-10 w-full rounded-xl border border-input bg-slate-50 ps-9 pe-8 text-xs font-medium text-navy placeholder:text-muted-foreground focus-visible:border-sky-strong focus-visible:bg-white focus-visible:outline-none"
              />
              {unlockSearch ? (
                <button
                  type="button"
                  aria-label={dictionary.players.search.clear}
                  onClick={() => setUnlockSearch("")}
                  className="absolute inset-y-0 end-0 inline-flex w-9 cursor-pointer items-center justify-center text-muted-foreground hover:text-navy"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Search Matches Dropdown */}
          {unlockSearch.trim().length > 0 ? (
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-white">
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
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-start transition-colors hover:bg-slate-50"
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

          {/* Curated High-Demand Target Chips with Position Filters */}
          {!solverResult && unlockSearch.trim().length === 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="px-0.5 font-sans text-chip-gw font-extrabold text-muted-foreground uppercase">
                  {dsCopy.unlock.popularHeading}
                </h4>

                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 0, label: dsCopy.unlock.filterAll },
                      { id: 2, label: dictionary.players.filters.def },
                      { id: 3, label: dictionary.players.filters.mid },
                      { id: 4, label: dictionary.players.filters.fwd },
                    ] as const
                  ).map((posOpt) => (
                    <button
                      key={posOpt.id}
                      type="button"
                      onClick={() => setUnlockPosFilter(posOpt.id)}
                      className={cn(
                        "h-6 cursor-pointer rounded-md px-2 text-[length:var(--text-gw-sub)] font-extrabold transition-colors",
                        unlockPosFilter === posOpt.id
                          ? "bg-navy text-white"
                          : "bg-slate-100 text-navy/75 hover:bg-slate-200"
                      )}
                    >
                      {posOpt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {filteredPopularTargets.map((cand) => {
                  const candHorizonXp = getPlayerHorizonXpts(
                    cand,
                    gw,
                    report.horizonGwsCount
                  );
                  const candSlots: PlannerNextGwSlot[] = [0, 1, 2]
                    .filter((o) => gw + o <= FPL_FINAL_GW)
                    .map((o) => ({
                      gameweekId: gw + o,
                      fixtures: dataset.teamFixtures[cand.team.id]?.[gw + o] ?? [],
                    }));

                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setSelectedTargetId(cand.id)}
                      className="doctor-plan-card flex min-w-0 cursor-pointer flex-col rounded-xl p-2.5 text-start"
                    >
                      <div className="flex min-w-0 items-center gap-2">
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
                      </div>

                      <HorizonSlotStrip
                        slots={candSlots}
                        homeCode={homeCode}
                        awayCode={awayCode}
                        bgwLabel={dsCopy.plans.bgwChip}
                        maxSlots={3}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Active Target Solver Output */}
          {solverResult && unlockSearch.trim().length === 0 ? (
            <div className="doctor-panel-enter space-y-3">
              {/* Target Spotlight Card */}
              <div className="doctor-verdict-navy rounded-2xl p-3.5 text-white">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPlayerDossier(solverResult.targetPlayer.id)
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start focus-visible:outline-none"
                  >
                    <span className="size-11 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-navy-light">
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
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-white/12 px-2.5 text-chip-gw font-bold text-white hover:bg-white/20"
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

                {!solverResult.alreadyOwned ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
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

                {solverResult.isTargetFlagged || solverResult.isTargetBlankGw ? (
                  <p className="mt-2 rounded-lg bg-gold/20 px-2.5 py-1.5 text-chip-gw font-bold text-gold">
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
                <div className="rounded-2xl border border-border bg-slate-50 p-4 text-center text-xs font-bold text-navy">
                  {format(dsCopy.unlock.alreadyOwned, {
                    name: solverResult.targetPlayer.webName,
                  })}
                </div>
              ) : solverResult.routes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-slate-50 p-4 text-center text-xs font-semibold text-muted-foreground">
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
                      className="doctor-plan-card rounded-2xl p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-sans text-xs font-extrabold text-navy">
                            {format(dsCopy.unlock.routeLabel, { num: idx + 1 })}
                          </span>
                          <span className="rounded-md bg-navy/8 px-1.5 py-0.5 text-[length:var(--text-gw-sub)] font-bold text-navy">
                            {routeKindLabel(route.routeKind, dsCopy.unlock)}
                          </span>
                        </div>

                        <span
                          className={cn(
                            "shrink-0 rounded-md px-2 py-0.5 font-heading text-[length:var(--text-gw-sub)] font-extrabold tabular-nums",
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
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "inline-block rounded-md px-2 py-0.5 text-chip-gw font-extrabold",
                            timing.toneClass
                          )}
                        >
                          {timing.text}
                        </span>
                        {renderPriceUrgencyBadge(
                          route.legs,
                          route.bankAfterTenths
                        )}
                      </div>

                      <div className="mt-2.5 space-y-2">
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

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-2.5 text-chip-gw font-bold tabular-nums">
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 font-extrabold",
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

                      {renderApprovalBar({
                        confirmKey: route.id,
                        moves: route.legs.map((l) => ({
                          outId: l.outPlayer.player.id,
                          inId: l.inPlayer.id,
                        })),
                        movesSummary: route.legs.map((l) => ({
                          outName: l.outPlayer.player.webName,
                          inName: l.inPlayer.webName,
                        })),
                        bankAfterTenths: route.bankAfterTenths,
                        ctaLabel: dsCopy.unlock.applyRoute,
                      })}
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
