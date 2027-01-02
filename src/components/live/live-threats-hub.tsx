"use client";

import { memo, useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp } from "lucide-react";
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
import {
  computeRankSwingForDeltaPoints,
  type EoBreakdownResult,
  type EoPlayerImpactRow,
  type EvaluatedSquadLive,
  type LiveSquadSlot,
  type PlayerEoDualStat,
  type PlayerFixtureBadge,
} from "@/lib/live-scoring";
import type { WhatIfRankPoint } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol, pointUnitForCount } from "./live-format";
import { LivePitchView } from "./live-pitch-view";

type ThreatViewMode = "radar" | "pitch";
type ThreatFilterTab = "all" | "upcoming" | "hurt";

const exactRankFmt = new Intl.NumberFormat("en-US");
const DEFAULT_VISIBLE_ROWS = 6;

function defaultPosExpectedPts(positionId: 1 | 2 | 3 | 4): number {
  switch (positionId) {
    case 1:
      return 3.6;
    case 2:
      return 3.8;
    case 3:
      return 4.2;
    case 4:
      return 4.6;
  }
}

type RemainingDangerSummary = {
  expectedDropRanks: number;
  riskLevel: "high" | "mid" | "low";
  topMatchLabel: string | null;
  topMatchDropRanks: number;
};

function computeRemainingDangerSummary(params: {
  upcomingThreats: readonly EoPlayerImpactRow[];
  liveTotalPoints: number;
  postSubsRank: number;
  whatIfCurve: readonly WhatIfRankPoint[];
  ranksPerPoint: number;
  totalManagers: number;
}): RemainingDangerSummary | null {
  const {
    upcomingThreats,
    liveTotalPoints,
    postSubsRank,
    whatIfCurve,
    ranksPerPoint,
    totalManagers,
  } = params;
  if (upcomingThreats.length === 0) return null;

  let totalExpectedNetPtsLoss = 0;
  const fixtureLossMap = new Map<
    number,
    { label: string; ptsLoss: number }
  >();

  for (const row of upcomingThreats) {
    const absLeverage = Math.max(0, row.eoPercent / 100 - row.userMultiplier);
    if (absLeverage < 0.04) continue;

    const baseXpts =
      row.player.expectedMatchPoints && row.player.expectedMatchPoints > 0
        ? row.player.expectedMatchPoints
        : defaultPosExpectedPts(row.player.positionId);

    for (const fix of row.fixtures) {
      let remWeight = 0;
      if (!fix.started) {
        remWeight = 1;
      } else if (!fix.finished) {
        remWeight =
          row.minutes === 0 && fix.minutesPlayed >= 15
            ? 0.2
            : Math.max(0.12, (90 - Math.min(85, fix.minutesPlayed)) / 90);
      }
      if (remWeight <= 0) continue;

      const ptsLoss = absLeverage * remWeight * baseXpts;
      totalExpectedNetPtsLoss += ptsLoss;

      const homeShort = fix.isHome ? row.player.teamShort : fix.opponentShort;
      const awayShort = fix.isHome ? fix.opponentShort : row.player.teamShort;
      const existing = fixtureLossMap.get(fix.fixtureId);
      if (existing) {
        existing.ptsLoss += ptsLoss;
      } else {
        fixtureLossMap.set(fix.fixtureId, {
          label: `${homeShort} × ${awayShort}`,
          ptsLoss,
        });
      }
    }
  }

  if (totalExpectedNetPtsLoss < 0.4) return null;

  const expectedDropRanks = Math.abs(
    computeRankSwingForDeltaPoints({
      netPointsDelta: -totalExpectedNetPtsLoss,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    })
  );
  if (expectedDropRanks < 200) return null;

  let topMatch: { label: string; ptsLoss: number } | null = null;
  for (const entry of fixtureLossMap.values()) {
    if (!topMatch || entry.ptsLoss > topMatch.ptsLoss) {
      topMatch = entry;
    }
  }

  const topMatchDropRanks = topMatch
    ? Math.abs(
        computeRankSwingForDeltaPoints({
          netPointsDelta: -topMatch.ptsLoss,
          liveTotalPoints,
          postSubsRank,
          whatIfCurve,
          ranksPerPoint,
          totalManagers,
        })
      )
    : 0;

  const pctDrop = postSubsRank > 0 ? expectedDropRanks / postSubsRank : 0;
  const riskLevel: "high" | "mid" | "low" =
    totalExpectedNetPtsLoss >= 10 || pctDrop >= 0.12
      ? "high"
      : totalExpectedNetPtsLoss >= 4.5 || pctDrop >= 0.05
        ? "mid"
        : "low";

  return {
    expectedDropRanks,
    riskLevel,
    topMatchLabel: topMatch ? topMatch.label : null,
    topMatchDropRanks,
  };
}

function formatFixtureShort(
  fixtures: readonly PlayerFixtureBadge[],
  copy: Dictionary["live"]
): string {
  if (fixtures.length === 0) return copy.badgeBlankGw;
  const target =
    fixtures.find((f) => f.started && !f.finished) ??
    fixtures.find((f) => !f.started) ??
    fixtures[0]!;
  const venue = target.isHome ? copy.venueHomeShort : copy.venueAwayShort;
  if (target.started) {
    return `${target.opponentShort} ${target.homeScore ?? 0}-${target.awayScore ?? 0}`;
  }
  return `${target.opponentShort} (${venue})`;
}

function buildRowFromSlot(params: {
  slot: LiveSquadSlot;
  eoTier: "near" | "top10k";
  playerEoMap: Record<number, PlayerEoDualStat>;
  userMultiplierByElement: Record<number, number>;
  ranksLostByElement: Record<number, number>;
}): EoPlayerImpactRow | null {
  const {
    slot,
    eoTier,
    playerEoMap,
    userMultiplierByElement,
    ranksLostByElement,
  } = params;
  if (!slot.player) return null;

  const stat = playerEoMap[slot.element];
  const eoPercent =
    eoTier === "top10k"
      ? (stat?.top10kEo ?? slot.player.selectedByPercent)
      : (stat?.nearEo ?? slot.player.selectedByPercent);
  const ownershipPercent =
    eoTier === "top10k"
      ? (stat?.top10kOwn ?? eoPercent)
      : (stat?.nearOwn ?? eoPercent);
  const captainPercent =
    eoTier === "top10k" ? (stat?.top10kCap ?? 0) : (stat?.nearCap ?? 0);
  const userMultiplier = userMultiplierByElement[slot.element] ?? 0;
  const leverage = userMultiplier - eoPercent / 100;
  const netImpactPoints = Math.round(leverage * slot.rawPoints * 10) / 10;
  const ranksLost = ranksLostByElement[slot.element] ?? 0;

  return {
    player: slot.player,
    livePoints: slot.rawPoints,
    provisionalBonus: slot.provisionalBonus,
    minutes: slot.minutes,
    hasInPlayFixture: slot.hasInPlayFixture,
    hasRemainingFixture: slot.hasRemainingFixture,
    allFixturesFinished: slot.allFixturesFinished,
    fixtures: slot.fixtures,
    userMultiplier,
    eoPercent: Math.round(eoPercent * 10) / 10,
    ownershipPercent: Math.round(ownershipPercent * 10) / 10,
    captainPercent: Math.round(captainPercent * 10) / 10,
    netImpactPoints,
    ranksSwung: ranksLost > 0 ? -ranksLost : 0,
    leveragePerPoint: Math.round(leverage * 100) / 100,
  };
}

type ScenarioRow = {
  key: string;
  label: string;
  pointsDelta: number;
  rankSwing: number;
};

function buildImpactScenarios(params: {
  row: EoPlayerImpactRow;
  liveTotalPoints: number;
  postSubsRank: number;
  whatIfCurve: readonly WhatIfRankPoint[];
  ranksPerPoint: number;
  totalManagers: number;
  copy: Dictionary["live"];
}): ScenarioRow[] {
  const {
    row,
    liveTotalPoints,
    postSubsRank,
    whatIfCurve,
    ranksPerPoint,
    totalManagers,
    copy,
  } = params;
  const leverage = row.userMultiplier - row.eoPercent / 100;
  const posId = row.player.positionId;

  const isLive = row.hasInPlayFixture;
  const templates: Array<{ key: string; label: string; pts: number }> = isLive
    ? posId <= 2
      ? [
          { key: "live-cs", label: copy.threatScenarioLiveCs, pts: 4 },
          { key: "live-ast", label: copy.threatScenarioLiveAssist, pts: 3 },
          {
            key: "live-goal",
            label: format(copy.threatScenarioLiveGoal, { pts: 6 }),
            pts: 6,
          },
          { key: "live-haul", label: copy.threatScenarioLiveHaul, pts: 10 },
        ]
      : posId === 3
        ? [
            { key: "live-ast", label: copy.threatScenarioLiveAssist, pts: 3 },
            {
              key: "live-goal",
              label: format(copy.threatScenarioLiveGoal, { pts: 5 }),
              pts: 5,
            },
            {
              key: "live-gb",
              label: format(copy.threatScenarioLiveGoalBonus, { pts: 8 }),
              pts: 8,
            },
            { key: "live-haul", label: copy.threatScenarioLiveHaul, pts: 10 },
          ]
        : [
            { key: "live-ast", label: copy.threatScenarioLiveAssist, pts: 3 },
            {
              key: "live-goal",
              label: format(copy.threatScenarioLiveGoal, { pts: 4 }),
              pts: 4,
            },
            {
              key: "live-gb",
              label: format(copy.threatScenarioLiveGoalBonus, { pts: 7 }),
              pts: 7,
            },
            { key: "live-haul", label: copy.threatScenarioLiveHaul, pts: 10 },
          ]
    : posId <= 2
      ? [
          { key: "blank", label: copy.threatScenarioBlank, pts: 2 },
          { key: "cs", label: copy.threatScenarioCs, pts: 6 },
          { key: "csb", label: copy.threatScenarioCsBonus, pts: 9 },
          { key: "def-haul", label: copy.threatScenarioDefHaul, pts: 15 },
        ]
      : posId === 3
        ? [
            { key: "blank", label: copy.threatScenarioBlank, pts: 2 },
            { key: "ast", label: copy.threatScenarioAssist, pts: 5 },
            { key: "gb", label: copy.threatScenarioGoalMid, pts: 9 },
            { key: "haul", label: copy.threatScenarioHaul, pts: 13 },
          ]
        : [
            { key: "blank", label: copy.threatScenarioBlank, pts: 2 },
            { key: "goal", label: copy.threatScenarioGoalFwd, pts: 6 },
            { key: "gb", label: copy.threatScenarioGoalBonusFwd, pts: 9 },
            { key: "haul", label: copy.threatScenarioHaul, pts: 13 },
          ];

  return templates.map((t) => ({
    key: t.key,
    label: t.label,
    pointsDelta: t.pts,
    rankSwing: computeRankSwingForDeltaPoints({
      netPointsDelta: leverage * t.pts,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    }),
  }));
}

function userPositionBadgeLabel(
  mult: number,
  copy: Dictionary["live"]
): string {
  if (mult >= 3) return copy.threatOwnedTcTag;
  if (mult === 2) return copy.threatOwnedCapTag;
  if (mult === 1) return copy.threatOwned1xTag;
  return copy.threatUnownedTag;
}

const ThreatRadarRow = memo(function ThreatRadarRow({
  row,
  maxAbsExposure,
  liveTotalPoints,
  postSubsRank,
  whatIfCurve,
  ranksPerPoint,
  totalManagers,
  copy,
  onSelect,
}: {
  row: EoPlayerImpactRow;
  maxAbsExposure: number;
  liveTotalPoints: number;
  postSubsRank: number;
  whatIfCurve: readonly WhatIfRankPoint[];
  ranksPerPoint: number;
  totalManagers: number;
  copy: Dictionary["live"];
  onSelect: (row: EoPlayerImpactRow) => void;
}) {
  const leverage = row.userMultiplier - row.eoPercent / 100;
  const netExposurePct = Math.round(leverage * 100);
  const absExposure = Math.abs(netExposurePct);
  const meterPct = Math.max(
    14,
    Math.min(100, Math.round((absExposure / Math.max(30, maxAbsExposure)) * 100))
  );

  const isLive = row.hasInPlayFixture;
  const isUpcoming = !isLive && row.hasRemainingFixture;
  const isFinished = row.allFixturesFinished && !isLive && !isUpcoming;
  const hasRealizedSwing = Math.abs(row.ranksSwung) >= 10 && !isUpcoming;
  const isSafeBlank =
    isFinished && row.livePoints <= 3 && row.ranksSwung > -500;

  const perPtSwing = Math.abs(
    computeRankSwingForDeltaPoints({
      netPointsDelta: leverage * 1,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    })
  );

  // Quick signature event preview for upcoming players (CS + 90' = 6 for GKP/DEF, Goal + 90' = 7 for MID / 6 for FWD)
  const previewEventPts = row.player.positionId === 3 ? 7 : 6;
  const previewEventSwing = Math.abs(
    computeRankSwingForDeltaPoints({
      netPointsDelta: leverage * previewEventPts,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    })
  );

  const fixtureText = formatFixtureShort(row.fixtures, copy);

  const railClass = isLive
    ? "live-threat-row-live"
    : isUpcoming
      ? "live-threat-row-upcoming"
      : isSafeBlank
        ? "live-threat-row-safe"
        : "live-threat-row-danger";

  const meterFillClass = isUpcoming
    ? "live-threat-meter-upcoming"
    : "live-threat-meter-danger";

  const showOwnershipChip = row.userMultiplier >= 1;
  const showRivalCapBadge = row.captainPercent >= 12;

  return (
    <button
      type="button"
      onClick={() => onSelect(row)}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/85 bg-white px-2.5 py-2 text-start transition-all hover:-translate-y-px hover:border-slate-300 hover:bg-slate-50/70 focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none motion-reduce:hover:translate-y-0 sm:gap-3 sm:px-3",
        railClass
      )}
    >
      {/* Studio Portrait + Club Crest */}
      <div className="live-trio-portrait-stage relative flex size-10 shrink-0 items-end justify-center overflow-hidden rounded-xl sm:size-11">
        <PlayerImage
          code={row.player.code}
          alt={row.player.webName}
          size={110}
          className="planner-portrait-zoom size-full object-contain object-top"
        />
        <TeamBadge
          code={row.player.teamCode}
          shortName={row.player.teamShort}
          className="absolute end-0.5 bottom-0.5 z-10 size-3.5 rounded-full bg-white p-0.5 shadow-2xs sm:size-4"
        />
        {isLive ? (
          <span
            aria-label={copy.threatStatusLive}
            className="absolute start-1 top-1 z-10 size-2 rounded-full bg-danger animate-live-pulse"
          />
        ) : null}
      </div>

      {/* Middle: Full Name + Context Status + Fixture / Key Event Preview */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            dir="ltr"
            className="truncate font-sans text-xs font-extrabold text-navy sm:text-sm"
          >
            {row.player.webName}
          </span>
          {showRivalCapBadge ? (
            <span className="shrink-0 rounded-md bg-navy px-1.5 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-extrabold whitespace-nowrap text-gold tabular-nums">
              {format(copy.threatRivalCapPill, {
                pct: Math.round(row.captainPercent),
              })}
            </span>
          ) : null}
          {showOwnershipChip ? (
            <span className="shrink-0 rounded-md bg-gold-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-extrabold whitespace-nowrap text-gold-strong">
              {userPositionBadgeLabel(row.userMultiplier, copy)}
            </span>
          ) : null}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[length:var(--text-live-micro)] font-semibold text-slate-500 sm:text-[length:var(--text-live-sub)]">
          {/* Status Dot + Label */}
          <span
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap font-bold",
              isLive
                ? "text-danger"
                : isUpcoming
                  ? "text-gold-strong"
                  : isSafeBlank
                    ? "text-pitch-strong"
                    : "text-slate-600"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                isLive
                  ? "bg-danger"
                  : isUpcoming
                    ? "bg-gold"
                    : isSafeBlank
                      ? "bg-pitch-strong"
                      : "bg-slate-400"
              )}
            />
            {isLive
              ? copy.threatStatusLive
              : isUpcoming
                ? copy.threatStatusToPlay
                : isSafeBlank
                  ? copy.threatStatusSafe
                  : copy.threatStatusPlayed}
          </span>

          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>

          {isUpcoming ? (
            <>
              <span
                dir="ltr"
                className="font-bold whitespace-nowrap text-navy tabular-nums"
              >
                {fixtureText}
              </span>
              {previewEventSwing >= 50 ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-danger/8 px-1.5 py-0.5 font-extrabold whitespace-nowrap text-danger tabular-nums">
                  <span>
                    {row.player.positionId <= 2
                      ? copy.threatCsDropLabel
                      : copy.threatGoalDropLabel}
                  </span>
                  <span aria-hidden="true">≈</span>
                  <span dir="ltr">
                    -{formatCompactRankSymbol(previewEventSwing)}
                  </span>
                </span>
              ) : null}
            </>
          ) : (
            <>
              <span className="font-extrabold whitespace-nowrap text-navy tabular-nums">
                <span dir="ltr">{row.livePoints}</span>{" "}
                {pointUnitForCount(Math.abs(row.livePoints), copy)}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span dir="ltr" className="whitespace-nowrap tabular-nums">
                {fixtureText}
              </span>
            </>
          )}
        </div>
      </div>

      {/* End: Net Exposure % + Danger Meter + Exact Rank Swing / Per-Pt Preview */}
      <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
        <div className="flex items-center gap-1.5">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs leading-none font-black sm:text-sm",
              isUpcoming ? "text-navy" : "text-danger"
            )}
          >
            {netExposurePct > 0 ? `+${netExposurePct}%` : `${netExposurePct}%`}
          </span>
        </div>

        <div className="live-threat-meter-track w-14">
          <div
            className={cn("h-full rounded-full", meterFillClass)}
            style={{ width: `${meterPct}%` }}
          />
        </div>

        {hasRealizedSwing ? (
          <span
            dir="ltr"
            className="live-threat-loss-bar inline-flex items-center justify-center rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] leading-none font-black whitespace-nowrap shadow-2xs"
          >
            {`▼ -${formatCompactRankSymbol(row.ranksSwung)}`}
          </span>
        ) : perPtSwing >= 10 ? (
          <span
            className={cn(
              "inline-flex items-center justify-center gap-0.5 rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] leading-none font-extrabold whitespace-nowrap",
              isLive ? "live-threat-live-bar" : "live-threat-upcoming-bar"
            )}
          >
            <span dir="ltr">-{formatCompactRankSymbol(perPtSwing)}</span>
            <span>/{copy.threatPerPtUnit}</span>
          </span>
        ) : null}
      </div>
    </button>
  );
});

export const LiveThreatsHub = memo(function LiveThreatsHub({
  eoTier,
  eoNearRank,
  eoTop10k,
  threatSquadNear,
  threatRanksLostNear,
  threatSquadTop10k,
  threatRanksLostTop10k,
  playerEoMap,
  userMultiplierByElement,
  whatIfCurve,
  postSubsRank,
  liveTotalPoints,
  ranksPerPoint,
  totalManagers,
  locale,
}: {
  eoTier: "near" | "top10k";
  eoNearRank: EoBreakdownResult;
  eoTop10k: EoBreakdownResult;
  threatSquadNear: EvaluatedSquadLive | null;
  threatRanksLostNear: Record<number, number>;
  threatSquadTop10k?: EvaluatedSquadLive | null;
  threatRanksLostTop10k?: Record<number, number>;
  playerEoMap: Record<number, PlayerEoDualStat>;
  userMultiplierByElement: Record<number, number>;
  whatIfCurve: readonly WhatIfRankPoint[];
  postSubsRank: number;
  liveTotalPoints: number;
  ranksPerPoint: number;
  totalManagers: number;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;

  const [viewMode, setViewMode] = useState<ThreatViewMode>("radar");
  const [filterTab, setFilterTab] = useState<ThreatFilterTab>("all");
  const [expanded, setExpanded] = useState(false);
  const [selectedRow, setSelectedRow] = useState<EoPlayerImpactRow | null>(null);
  const [, startTransition] = useTransition();

  const activeEo = eoTier === "top10k" ? eoTop10k : eoNearRank;
  const activeThreatSquad =
    eoTier === "top10k" && threatSquadTop10k
      ? threatSquadTop10k
      : threatSquadNear;
  const activeThreatRanksLost =
    eoTier === "top10k" && threatRanksLostTop10k
      ? threatRanksLostTop10k
      : threatRanksLostNear;

  const { allThreats, upcomingThreats, hurtThreats } = useMemo(() => {
    const scored = activeEo.threatsScored ?? [];
    const remaining = activeEo.threatsRemaining ?? [];
    const blanks = activeEo.rivalBlanks ?? [];

    // Upcoming & Live threats (union of threatsRemaining + live threatsScored)
    const upcomingMap = new Map<number, EoPlayerImpactRow>();
    for (const r of remaining) {
      upcomingMap.set(r.player.id, r);
    }
    for (const r of scored) {
      if (r.hasInPlayFixture || r.hasRemainingFixture) {
        if (!upcomingMap.has(r.player.id)) {
          upcomingMap.set(r.player.id, r);
        }
      }
    }
    const upcomingList = Array.from(upcomingMap.values()).sort(
      (a, b) =>
        Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint) ||
        b.eoPercent - a.eoPercent
    );

    const hurtList = [...scored].sort(
      (a, b) =>
        a.ranksSwung - b.ranksSwung ||
        a.netImpactPoints - b.netImpactPoints ||
        Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint)
    );

    // Combined "Top Threats" list
    const combinedMap = new Map<number, EoPlayerImpactRow>();
    for (const r of upcomingList) combinedMap.set(r.player.id, r);
    for (const r of hurtList) {
      if (!combinedMap.has(r.player.id)) combinedMap.set(r.player.id, r);
    }
    for (const r of blanks) {
      if (!combinedMap.has(r.player.id)) combinedMap.set(r.player.id, r);
    }
    const hasActiveUpcoming = upcomingList.length > 0;
    const allList = Array.from(combinedMap.values()).sort((a, b) => {
      if (hasActiveUpcoming) {
        return (
          Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint) ||
          Math.abs(b.ranksSwung) - Math.abs(a.ranksSwung)
        );
      }
      return (
        Math.abs(b.ranksSwung) - Math.abs(a.ranksSwung) ||
        Math.abs(b.leveragePerPoint) - Math.abs(a.leveragePerPoint)
      );
    });

    return {
      allThreats: allList,
      upcomingThreats: upcomingList,
      hurtThreats: hurtList,
    };
  }, [activeEo]);

  const hasUpcoming = upcomingThreats.length > 0;
  const hasHurt = hurtThreats.length > 0;

  // Keep selected filter valid when live state shifts between pre-GW / mid-GW / post-GW
  const effectiveFilter: ThreatFilterTab =
    filterTab === "upcoming" && !hasUpcoming
      ? "all"
      : filterTab === "hurt" && !hasHurt
        ? "all"
        : filterTab;

  const activeList = useMemo(() => {
    switch (effectiveFilter) {
      case "upcoming":
        return upcomingThreats;
      case "hurt":
        return hurtThreats;
      default:
        return allThreats;
    }
  }, [effectiveFilter, allThreats, upcomingThreats, hurtThreats]);

  const visibleRows = expanded
    ? activeList
    : activeList.slice(0, DEFAULT_VISIBLE_ROWS);

  const maxAbsExposure = useMemo(() => {
    let maxVal = 40;
    for (const r of activeList) {
      const pct = Math.abs(
        Math.round((r.userMultiplier - r.eoPercent / 100) * 100)
      );
      if (pct > maxVal) maxVal = pct;
    }
    return maxVal;
  }, [activeList]);

  const handlePitchCardClick = useCallback(
    (slot: LiveSquadSlot) => {
      const built = buildRowFromSlot({
        slot,
        eoTier,
        playerEoMap,
        userMultiplierByElement,
        ranksLostByElement: activeThreatRanksLost,
      });
      if (built) setSelectedRow(built);
    },
    [eoTier, playerEoMap, userMultiplierByElement, activeThreatRanksLost]
  );

  const handleModeChange = (next: ThreatViewMode) => {
    startTransition(() => setViewMode(next));
  };

  const handleFilterChange = (next: ThreatFilterTab) => {
    startTransition(() => {
      setFilterTab(next);
      setExpanded(false);
    });
  };

  const remainingDanger = useMemo(
    () =>
      computeRemainingDangerSummary({
        upcomingThreats,
        liveTotalPoints,
        postSubsRank,
        whatIfCurve,
        ranksPerPoint,
        totalManagers,
      }),
    [
      upcomingThreats,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    ]
  );

  // Dialog calculations for the selected player (kept above early return for React Hooks rules)
  const dialogData = useMemo(() => {
    if (!selectedRow) return null;
    const leverage = selectedRow.userMultiplier - selectedRow.eoPercent / 100;
    const netExposurePct = Math.round(leverage * 100);
    const hasPlayedOrLive =
      selectedRow.minutes > 0 ||
      selectedRow.hasInPlayFixture ||
      selectedRow.allFixturesFinished;
    const canStillAdd =
      selectedRow.hasRemainingFixture || selectedRow.hasInPlayFixture;
    const perPtSwing = computeRankSwingForDeltaPoints({
      netPointsDelta: leverage * 1,
      liveTotalPoints,
      postSubsRank,
      whatIfCurve,
      ranksPerPoint,
      totalManagers,
    });
    const scenarios = canStillAdd
      ? buildImpactScenarios({
          row: selectedRow,
          liveTotalPoints,
          postSubsRank,
          whatIfCurve,
          ranksPerPoint,
          totalManagers,
          copy,
        })
      : [];
    return {
      leverage,
      netExposurePct,
      hasPlayedOrLive,
      canStillAdd,
      perPtSwing,
      scenarios,
    };
  }, [
    selectedRow,
    liveTotalPoints,
    postSubsRank,
    whatIfCurve,
    ranksPerPoint,
    totalManagers,
    copy,
  ]);

  if (!activeThreatSquad && allThreats.length === 0) {
    return null;
  }

  const subtitleText =
    hasUpcoming && hasHurt
      ? format(copy.threatHubSubtitleLive, {
          upcoming: upcomingThreats.length,
          hurt: hurtThreats.length,
        })
      : hasUpcoming
        ? format(copy.threatHubSubtitleUpcomingOnly, {
            upcoming: upcomingThreats.length,
          })
        : copy.threatHubSubtitleFinished;

  const filterPills: Array<{
    key: ThreatFilterTab;
    label: string;
    count?: number;
  }> = [
    { key: "all", label: copy.threatFilterAll },
    ...(hasUpcoming
      ? [
          {
            key: "upcoming" as const,
            label: copy.threatFilterUpcoming,
            count: upcomingThreats.length,
          },
        ]
      : []),
    ...(hasHurt && hasUpcoming
      ? [
          {
            key: "hurt" as const,
            label: copy.threatFilterHurt,
            count: hurtThreats.length,
          },
        ]
      : []),
  ];

  return (
    <section className="order-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:order-none">
      {/* Header: Broadcast Title + Segmented Radar / Pitch Switcher */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-3.5 py-3 sm:px-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-4.5 w-1 shrink-0 rounded-full bg-danger"
            />
            <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
              {copy.threatHubTitle}
            </h3>
          </div>
          <p className="mt-0.5 ps-3 text-[length:var(--text-live-sub)] leading-relaxed font-medium text-slate-500 sm:text-xs">
            {subtitleText}
          </p>
        </div>

        {activeThreatSquad ? (
          <div className="inline-flex shrink-0 items-center rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => handleModeChange("radar")}
              className={cn(
                "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                viewMode === "radar"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.threatModeRadar}
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("pitch")}
              className={cn(
                "h-7 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                viewMode === "pitch"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.threatModePitch}
            </button>
          </div>
        ) : null}
      </div>

      {viewMode === "radar" ? (
        <div className="p-3 sm:p-3.5">
          {/* Expected Remaining Danger Broadcast Strip (auto-hidden once GW finishes) */}
          {remainingDanger ? (
            <div className="live-threat-danger-strip mb-2.5 rounded-xl px-3 py-2.5 text-white shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-[length:var(--text-live-sub)] font-bold text-white/85 sm:text-xs">
                    {copy.threatRemainingDangerLabel}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-1.5 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-extrabold whitespace-nowrap",
                      remainingDanger.riskLevel === "high"
                        ? "bg-danger text-white"
                        : remainingDanger.riskLevel === "mid"
                          ? "bg-gold text-navy-deep"
                          : "bg-pitch/20 text-pitch"
                    )}
                  >
                    {remainingDanger.riskLevel === "high"
                      ? copy.threatRemainingRiskHigh
                      : remainingDanger.riskLevel === "mid"
                        ? copy.threatRemainingRiskMid
                        : copy.threatRemainingRiskLow}
                  </span>
                </div>
                <span
                  dir="ltr"
                  className="shrink-0 font-heading text-sm leading-none font-black whitespace-nowrap text-gold tabular-nums sm:text-base"
                >
                  {`▼ -${formatCompactRankSymbol(remainingDanger.expectedDropRanks)}`}
                </span>
              </div>

              {remainingDanger.topMatchLabel &&
              remainingDanger.topMatchDropRanks >= 100 ? (
                <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/10 pt-1.5 text-[length:var(--text-live-micro)] sm:text-[length:var(--text-live-sub)]">
                  <span className="font-semibold text-white/70">
                    {copy.threatTopDangerMatchLabel}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-extrabold tabular-nums">
                    <span dir="ltr" className="text-white">
                      {remainingDanger.topMatchLabel}
                    </span>
                    <span
                      dir="ltr"
                      className="rounded-md bg-danger/30 px-1.5 py-0.5 text-white"
                    >
                      -{formatCompactRankSymbol(remainingDanger.topMatchDropRanks)}
                    </span>
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Tactile Single-Row Filter Pills (only shown when multiple filters apply) */}
          {filterPills.length > 1 ? (
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              {filterPills.map((pill) => {
                const isActive = effectiveFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => handleFilterChange(pill.key)}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                      isActive
                        ? "bg-navy text-white shadow-2xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy"
                    )}
                  >
                    <span>{pill.label}</span>
                    {pill.count !== undefined && pill.count > 0 ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-heading text-[length:var(--text-badge-micro)] leading-none font-black tabular-nums",
                          isActive
                            ? "bg-white/20 text-white"
                            : "bg-white text-navy"
                        )}
                      >
                        {pill.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Broadcast Threat Rows */}
          {visibleRows.length > 0 ? (
            <div className="space-y-1.5">
              {visibleRows.map((row) => (
                <ThreatRadarRow
                  key={`${effectiveFilter}-${row.player.id}`}
                  row={row}
                  maxAbsExposure={maxAbsExposure}
                  liveTotalPoints={liveTotalPoints}
                  postSubsRank={postSubsRank}
                  whatIfCurve={whatIfCurve}
                  ranksPerPoint={ranksPerPoint}
                  totalManagers={totalManagers}
                  copy={copy}
                  onSelect={setSelectedRow}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs font-semibold text-slate-500">
              {effectiveFilter === "upcoming"
                ? copy.threatEmptyUpcoming
                : copy.threatEmptyHurt}
            </div>
          )}

          {/* Footer: Expand Toggle + Tap-to-Inspect Hint */}
          <div className="mt-2.5 flex flex-col gap-2">
            {activeList.length > DEFAULT_VISIBLE_ROWS ? (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100"
              >
                <span>
                  {expanded
                    ? copy.threatShowLess
                    : format(copy.threatShowAll, { count: activeList.length })}
                </span>
                {expanded ? (
                  <ChevronUp aria-hidden="true" className="size-3.5" />
                ) : (
                  <ChevronDown aria-hidden="true" className="size-3.5" />
                )}
              </button>
            ) : null}

            <p className="text-center text-[length:var(--text-live-micro)] font-semibold text-slate-400">
              {copy.threatTapHint}
            </p>
          </div>
        </div>
      ) : activeThreatSquad ? (
        <div className="p-2 sm:p-3 lg:p-2.5">
          <LivePitchView
            squad={activeThreatSquad}
            playerEoMap={playerEoMap}
            eoTierProp={eoTier}
            threatMode
            compactDesktop
            threatRanksLostByElement={activeThreatRanksLost}
            userMultiplierByElement={userMultiplierByElement}
            whatIfCurve={whatIfCurve}
            postSubsRank={postSubsRank}
            liveTotalPoints={liveTotalPoints}
            ranksPerPoint={ranksPerPoint}
            totalManagers={totalManagers}
            onCardClick={handlePitchCardClick}
            locale={locale}
            compactHeader
          />
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 px-2 text-[length:var(--text-live-micro)] font-bold text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="live-threat-loss-bar inline-block h-2.5 w-4 rounded-xs"
              />
              {copy.threatPitchLegendHurt}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="live-threat-upcoming-bar inline-block h-2.5 w-4 rounded-xs"
              />
              {copy.threatPitchLegendUpcoming}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-danger"
              />
              {copy.threatPitchLegendLive}
            </span>
          </div>
        </div>
      ) : null}

      {/* Interactive Player Threat Impact Scenario Dialog */}
      <Dialog
        open={selectedRow !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedRow(null);
        }}
      >
        <DialogContent className="max-w-md overflow-x-hidden">
          {selectedRow && dialogData ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="relative flex size-13 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                    <PlayerImage
                      code={selectedRow.player.code}
                      alt={selectedRow.player.webName}
                      size={110}
                      className="size-full object-contain object-bottom pt-0.5"
                    />
                  </div>
                  <div className="min-w-0 text-start">
                    <DialogTitle
                      dir="ltr"
                      className="text-base font-extrabold text-navy"
                    >
                      {selectedRow.player.webName}
                    </DialogTitle>
                    <DialogDescription className="flex items-center gap-1.5 text-xs font-semibold">
                      <span dir="ltr">
                        {selectedRow.player.teamShort} ·{" "}
                        {selectedRow.player.positionShort}
                      </span>
                      <span>·</span>
                      <span>
                        {eoTier === "top10k"
                          ? copy.pitchEoTop10k
                          : copy.pitchEoMyRank}
                      </span>
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-2.5 py-1">
                {/* Fixtures Strip */}
                {selectedRow.fixtures.map((fix) => (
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
                          !fix.finished ? "text-danger" : "text-navy"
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

                {/* 3-Cell Exposure Summary Strip */}
                <div className="grid grid-cols-3 rounded-xl border border-slate-200 bg-slate-50/75 py-2 text-center tabular-nums">
                  <div className="px-1.5">
                    <span className="block text-[length:var(--text-live-micro)] font-bold text-slate-500">
                      {copy.threatDialogRivalEo}
                    </span>
                    <span
                      dir="ltr"
                      className="mt-0.5 block font-heading text-sm font-black text-navy"
                    >
                      {selectedRow.eoPercent.toFixed(1)}%
                    </span>
                    {selectedRow.captainPercent >= 5 ? (
                      <span className="block text-[length:var(--text-badge-micro)] font-bold text-slate-500">
                        {format(copy.threatCapPctTag, {
                          pct: Math.round(selectedRow.captainPercent),
                        })}
                      </span>
                    ) : null}
                  </div>

                  <div className="border-s border-slate-200/80 px-1.5">
                    <span className="block text-[length:var(--text-live-micro)] font-bold text-slate-500">
                      {copy.threatDialogYourStatus}
                    </span>
                    <span className="mt-0.5 block text-xs font-extrabold text-navy">
                      {userPositionBadgeLabel(selectedRow.userMultiplier, copy)}
                    </span>
                  </div>

                  <div className="border-s border-slate-200/80 px-1.5">
                    <span className="block text-[length:var(--text-live-micro)] font-bold text-slate-500">
                      {copy.threatDialogNetExposure}
                    </span>
                    <span
                      dir="ltr"
                      className="mt-0.5 block font-heading text-sm font-black text-danger"
                    >
                      {dialogData.netExposurePct > 0
                        ? `+${dialogData.netExposurePct}%`
                        : `${dialogData.netExposurePct}%`}
                    </span>
                  </div>
                </div>

                {/* Current Realized Impact (if already playing or played) */}
                {dialogData.hasPlayedOrLive ? (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3.5">
                    <div className="py-2 text-[length:var(--text-live-sub)] font-extrabold text-navy">
                      {copy.threatDialogSoFarTitle}
                    </div>
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.trioStatPts}
                      </span>
                      <span className="font-extrabold text-navy tabular-nums">
                        <span dir="ltr">{selectedRow.livePoints}</span>{" "}
                        {pointUnitForCount(
                          Math.abs(selectedRow.livePoints),
                          copy
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">
                        {copy.statRankPlacesImpact}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "font-heading font-black tabular-nums",
                          selectedRow.ranksSwung < 0
                            ? "text-danger"
                            : "text-navy"
                        )}
                      >
                        {selectedRow.ranksSwung < 0
                          ? `▼ -${exactRankFmt.format(Math.abs(selectedRow.ranksSwung))}`
                          : "0"}
                      </span>
                    </div>
                  </div>
                ) : null}

                {/* Exact Rank Impact Scenarios Table (Upcoming or In-Play) */}
                {dialogData.scenarios.length > 0 ? (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-3.5 py-2">
                      <span className="text-xs font-extrabold text-navy">
                        {selectedRow.hasInPlayFixture
                          ? copy.threatDialogScenariosTitleLiveThreat
                          : copy.threatDialogScenariosTitleThreat}
                      </span>
                      {Math.abs(dialogData.perPtSwing) >= 10 ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-danger/10 px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-extrabold text-danger tabular-nums">
                          <span dir="ltr">
                            -{formatCompactRankSymbol(Math.abs(dialogData.perPtSwing))}
                          </span>
                          <span>/{copy.threatPerPtUnit}</span>
                        </span>
                      ) : null}
                    </div>

                    <div className="divide-y divide-slate-100 px-3.5">
                      {dialogData.scenarios.map((sc) => {
                        const absSwing = Math.abs(sc.rankSwing);
                        return (
                          <div
                            key={sc.key}
                            className="flex items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <span className="font-semibold text-navy">
                              {sc.label}
                            </span>
                            <span
                              dir="ltr"
                              className={cn(
                                "shrink-0 rounded-lg px-2 py-0.5 font-heading text-xs font-black tabular-nums",
                                absSwing < 10
                                  ? "bg-slate-100 text-slate-600"
                                  : "live-threat-loss-bar"
                              )}
                            >
                              {absSwing < 10
                                ? "0"
                                : `▼ -${formatCompactRankSymbol(absSwing)}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[length:var(--text-live-micro)] font-medium text-slate-500">
                      {format(copy.threatDialogScenariosFoot, {
                        eo: `${dialogData.netExposurePct}%`,
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="pt-0.5">
                  <Button asChild variant="outline" className="w-full">
                    <Link
                      href={`${localePath(locale, "/players")}?player=${selectedRow.player.id}`}
                    >
                      {copy.openFullProfileAction}
                    </Link>
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
});
