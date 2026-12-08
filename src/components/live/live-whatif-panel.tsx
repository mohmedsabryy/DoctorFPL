"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  RotateCcw,
  Search,
  X,
  Zap,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  lookupWhatIfCurveRank,
  type LivePlayerMeta,
  type LiveSquadSlot,
} from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol, formatPointsText } from "./live-format";
import { LivePitchView, type WhatIfPitchOverride } from "./live-pitch-view";

const numFmt = new Intl.NumberFormat("en-US");

function goalPointsForPosition(positionId: number): number {
  if (positionId === 1) return 10;
  if (positionId === 2) return 6;
  if (positionId === 3) return 5;
  return 4;
}

type EventAction = {
  key: string;
  label: string;
  step: number;
};

function getAddActions(
  positionId: number,
  copy: Dictionary["live"]
): EventAction[] {
  if (positionId === 1) {
    return [
      { key: "cs", label: copy.whatIfEvtCs, step: 4 },
      { key: "pen", label: copy.whatIfEvtPenSave, step: 5 },
      { key: "saves", label: copy.whatIfEvtSaves, step: 1 },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3 },
    ];
  }
  if (positionId === 2) {
    return [
      { key: "cs", label: copy.whatIfEvtCs, step: 4 },
      { key: "goal", label: copy.whatIfEvtGoal, step: 6 },
      { key: "ast", label: copy.whatIfEvtAssist, step: 3 },
      { key: "def", label: copy.whatIfEvtDefcon, step: 2 },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3 },
    ];
  }
  if (positionId === 3) {
    return [
      { key: "goal", label: copy.whatIfEvtGoal, step: 5 },
      { key: "ast", label: copy.whatIfEvtAssist, step: 3 },
      { key: "def", label: copy.whatIfEvtDefcon, step: 2 },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3 },
    ];
  }
  return [
    { key: "goal", label: copy.whatIfEvtGoal, step: 4 },
    { key: "ast", label: copy.whatIfEvtAssist, step: 3 },
    { key: "bonus", label: copy.whatIfEvtBonus, step: 3 },
  ];
}

function getCancelActions(
  positionId: number,
  copy: Dictionary["live"]
): EventAction[] {
  if (positionId <= 2) {
    return [
      { key: "lose_cs", label: copy.whatIfEvtLoseCs, step: -4 },
      { key: "conc", label: copy.whatIfEvtConcede, step: -1 },
      { key: "yc", label: copy.whatIfEvtCard, step: -1 },
    ];
  }
  return [
    {
      key: "cancel_goal",
      label: copy.whatIfEvtCancelGoal,
      step: -goalPointsForPosition(positionId),
    },
    { key: "cancel_ast", label: copy.whatIfEvtCancelAssist, step: -3 },
    { key: "yc", label: copy.whatIfEvtCard, step: -1 },
  ];
}

function renderWithLtrTokens(
  template: string,
  tokens: Record<string, string>
) {
  const regex = /\{(\w+)\}/g;
  const nodes: Array<string | { key: string; val: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(template)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(template.slice(lastIndex, match.index));
    }
    const tokenKey = match[1]!;
    nodes.push({
      key: `${tokenKey}-${match.index}`,
      val: tokens[tokenKey] ?? match[0],
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < template.length) {
    nodes.push(template.slice(lastIndex));
  }
  return (
    <>
      {nodes.map((node, i) =>
        typeof node === "string" ? (
          <span key={i}>{node}</span>
        ) : (
          <span key={node.key} dir="ltr" className="inline-block font-extrabold">
            {node.val}
          </span>
        )
      )}
    </>
  );
}

export function LiveWhatIfPanel({
  data,
  locale,
}: {
  data: LiveManagerDashboardData;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const { squad, rank, allPlayers, fixtures } = data;

  const [workspaceMode, setWorkspaceMode] = useState<"pitch" | "rivals">(
    "pitch"
  );
  const [selectedFixtureId, setSelectedFixtureId] = useState<number | "all">(
    "all"
  );
  const [search, setSearch] = useState("");
  const [activePlayer, setActivePlayer] = useState<LivePlayerMeta | null>(null);

  // Simulation state
  const [deltasByPlayer, setDeltasByPlayer] = useState<Record<number, number>>(
    {}
  );
  const [simCaptainId, setSimCaptainId] = useState<number | null>(null);
  const [benchSwapApplied, setBenchSwapApplied] = useState(false);
  const [simBenchBoost, setSimBenchBoost] = useState(false);
  const [simTripleCap, setSimTripleCap] = useState(false);

  const playersById = useMemo(
    () => new Map(allPlayers.map((p) => [p.id, p])),
    [allPlayers]
  );

  const squadSlotById = useMemo(() => {
    const map = new Map<
      number,
      { slot: LiveSquadSlot; rawPoints: number; isBench: boolean; isStarter: boolean }
    >();
    for (const s of squad.pitchStarters) {
      map.set(s.element, {
        slot: s,
        rawPoints: s.rawPoints,
        isBench: false,
        isStarter: true,
      });
    }
    for (const s of squad.benchSlots) {
      map.set(s.element, {
        slot: s,
        rawPoints: s.rawPoints,
        isBench: true,
        isStarter: false,
      });
    }
    return map;
  }, [squad]);

  // Quick lookup for live points of rival players too
  const livePointsByPlayer = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of [...squad.pitchStarters, ...squad.benchSlots]) {
      map.set(s.element, s.rawPoints);
    }
    for (const row of [
      ...rank.eoNearRank.boosters,
      ...rank.eoNearRank.threatsScored,
      ...rank.eoNearRank.threatsRemaining,
      ...rank.eoNearRank.rivalBlanks,
    ]) {
      if (!map.has(row.player.id)) {
        map.set(row.player.id, row.livePoints);
      }
    }
    for (const m of data.matchdayStakes) {
      for (const p of m.ownedActive) map.set(p.player.id, p.rawPoints);
      for (const p of m.rivalThreats) map.set(p.player.id, p.livePoints);
      for (const p of m.dodgedRivals) map.set(p.player.id, p.livePoints);
    }
    return map;
  }, [squad, rank.eoNearRank, data.matchdayStakes]);

  const effectiveSimCapId = simCaptainId ?? squad.activeCaptainId;
  const baseCapMult = squad.activeChip === "3xc" ? 3 : 2;
  const activeSimCapMult =
    simTripleCap && squad.activeChip === null ? 3 : baseCapMult;
  const canSimulateChips = squad.activeChip === null;

  const getSimMultiplier = useMemo(() => {
    return (pid: number): number => {
      const actual = squad.multiplierByElement[pid] ?? 0;
      const slotInfo = squadSlotById.get(pid);

      if (simBenchBoost && squad.activeChip === null && slotInfo?.isBench) {
        return 1;
      }

      if (benchSwapApplied && !simBenchBoost && rank.bestBenchSwap) {
        if (pid === rank.bestBenchSwap.benchPlayer.id) {
          return pid === effectiveSimCapId ? activeSimCapMult : 1;
        }
        if (
          pid === rank.bestBenchSwap.outStarter.id &&
          pid !== effectiveSimCapId
        ) {
          return 0;
        }
      }

      if (actual === 0) return 0;
      if (pid === effectiveSimCapId) return activeSimCapMult;
      if (pid === squad.activeCaptainId && effectiveSimCapId !== pid) return 1;
      return 1;
    };
  }, [
    squad.multiplierByElement,
    squad.activeChip,
    squad.activeCaptainId,
    squadSlotById,
    simBenchBoost,
    benchSwapApplied,
    rank.bestBenchSwap,
    effectiveSimCapId,
    activeSimCapMult,
  ]);

  const handleAdjust = (playerId: number, step: number) => {
    setDeltasByPlayer((prev) => {
      const nextVal = (prev[playerId] ?? 0) + step;
      const nextMap = { ...prev };
      if (nextVal === 0) {
        delete nextMap[playerId];
      } else {
        nextMap[playerId] = Math.max(-20, Math.min(35, nextVal));
      }
      return nextMap;
    });
  };

  const handleClearPlayer = (playerId: number) => {
    setDeltasByPlayer((prev) => {
      const nextMap = { ...prev };
      delete nextMap[playerId];
      return nextMap;
    });
    if (simCaptainId === playerId) {
      setSimCaptainId(null);
    }
  };

  const handleResetAll = () => {
    setDeltasByPlayer({});
    setSimCaptainId(null);
    setBenchSwapApplied(false);
    setSimBenchBoost(false);
    setSimTripleCap(false);
  };

  // Exact zero-drift simulation calculation
  const simResult = useMemo(() => {
    const entries = Object.entries(deltasByPlayer);
    const hasCapSwap =
      simCaptainId !== null && simCaptainId !== squad.activeCaptainId;
    const hasBb = simBenchBoost && squad.activeChip === null;
    const hasTc = simTripleCap && squad.activeChip === null;
    const hasBenchSwap =
      benchSwapApplied && !hasBb && rank.bestBenchSwap !== null;

    if (
      entries.length === 0 &&
      !hasCapSwap &&
      !hasBb &&
      !hasTc &&
      !hasBenchSwap
    ) {
      return {
        simGw: squad.netGwPoints,
        simSafety: rank.safetyScore,
        simRank: rank.postSubsRank,
        rankSwing: 0,
        gwDelta: 0,
        hasChanges: false,
      };
    }

    let userExtraPts = 0;
    for (const [pid, slotInfo] of squadSlotById.entries()) {
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      const nextMult = getSimMultiplier(pid);
      if (nextMult !== actualMult) {
        userExtraPts += (nextMult - actualMult) * slotInfo.rawPoints;
      }
    }

    let fieldExtraPts = 0;
    for (const [pidStr, rawDelta] of entries) {
      const pid = Number(pidStr);
      const mult = getSimMultiplier(pid);
      const eoFrac = (rank.playerEoMap[pid]?.nearEo ?? 0) / 100;
      userExtraPts += rawDelta * mult;
      fieldExtraPts += rawDelta * eoFrac;
    }

    const effectiveScore =
      squad.liveTotalPoints + (userExtraPts - fieldExtraPts);
    const simRank = lookupWhatIfCurveRank(
      effectiveScore,
      rank.whatIfCurve,
      rank.postSubsRank
    );
    const simGw = squad.netGwPoints + userExtraPts;
    const simSafety = Math.round(rank.safetyScore + fieldExtraPts);
    const rankSwing = rank.postSubsRank - simRank;

    return {
      simGw,
      simSafety,
      simRank,
      rankSwing,
      gwDelta: userExtraPts,
      hasChanges: true,
    };
  }, [
    deltasByPlayer,
    simCaptainId,
    simBenchBoost,
    simTripleCap,
    benchSwapApplied,
    squad,
    squadSlotById,
    rank,
    getSimMultiplier,
  ]);

  // Visual overrides for the interactive 3D Pitch cards
  const pitchOverrides = useMemo(() => {
    const map: Record<number, WhatIfPitchOverride> = {};
    for (const slot of [...squad.pitchStarters, ...squad.benchSlots]) {
      const pid = slot.element;
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      const simMult = getSimMultiplier(pid);
      const rawDelta = deltasByPlayer[pid] ?? 0;
      const actualContrib = slot.rawPoints * actualMult;
      const simContrib = (slot.rawPoints + rawDelta) * simMult;
      const simShown =
        simMult > 0 ? simContrib : slot.rawPoints + rawDelta;
      const ptsDelta =
        simMult !== actualMult
          ? simContrib - actualContrib
          : simMult > 0
            ? rawDelta * simMult
            : rawDelta;
      const isCapChanged =
        (pid === effectiveSimCapId && pid !== squad.activeCaptainId) ||
        (simTripleCap && pid === effectiveSimCapId);
      const isBbBoosted = simBenchBoost && !slot.isActiveScoring;

      map[pid] = {
        shownPoints: simShown,
        ptsDelta,
        effectiveMultiplier: simMult,
        isSimulated:
          rawDelta !== 0 ||
          simMult !== actualMult ||
          isCapChanged ||
          isBbBoosted,
      };
    }
    return map;
  }, [
    squad,
    deltasByPlayer,
    getSimMultiplier,
    effectiveSimCapId,
    simTripleCap,
    simBenchBoost,
  ]);

  // Rival / Match player list (clean rows — tap any row to open action dialog!)
  const rivalPlayersList = useMemo(() => {
    const q = search.trim().toLowerCase();
    let pool = allPlayers;

    if (selectedFixtureId !== "all") {
      const fix = fixtures.find((f) => f.id === selectedFixtureId);
      if (fix) {
        pool = pool.filter(
          (p) => p.teamId === fix.homeTeamId || p.teamId === fix.awayTeamId
        );
      }
    }

    if (q.length > 0) {
      pool = pool.filter(
        (p) =>
          p.webName.toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
      );
    } else if (selectedFixtureId === "all") {
      pool = pool.filter((p) => {
        const eo = rank.playerEoMap[p.id]?.nearEo ?? p.selectedByPercent;
        const mult = squad.multiplierByElement[p.id] ?? 0;
        return eo > mult * 100 + 6;
      });
    }

    return [...pool]
      .sort((a, b) => {
        const aDelta = deltasByPlayer[a.id] ? 1 : 0;
        const bDelta = deltasByPlayer[b.id] ? 1 : 0;
        if (aDelta !== bDelta) return bDelta - aDelta;
        const eoA = rank.playerEoMap[a.id]?.nearEo ?? a.selectedByPercent;
        const eoB = rank.playerEoMap[b.id]?.nearEo ?? b.selectedByPercent;
        return eoB - eoA;
      })
      .slice(0, 14);
  }, [
    allPlayers,
    fixtures,
    selectedFixtureId,
    search,
    rank.playerEoMap,
    squad.multiplierByElement,
    deltasByPlayer,
  ]);

  const activeEntries = Object.entries(deltasByPlayer)
    .map(([pidStr, d]) => ({
      player: playersById.get(Number(pidStr)) ?? null,
      delta: d,
    }))
    .filter(
      (x): x is { player: LivePlayerMeta; delta: number } => x.player !== null
    );

  const activeSimCapPlayer = effectiveSimCapId
    ? playersById.get(effectiveSimCapId) ?? null
    : null;
  const simTripleCapGain = activeSimCapPlayer
    ? (squadSlotById.get(activeSimCapPlayer.id)?.rawPoints ?? 0)
    : 0;
  const bestAltCap = rank.captainComparison.bestSquadAlternative;

  // Dialog context for currently tapped player
  const activeSlotInfo = activePlayer
    ? squadSlotById.get(activePlayer.id) ?? null
    : null;
  const activeDelta = activePlayer
    ? (deltasByPlayer[activePlayer.id] ?? 0)
    : 0;
  const activeEo = activePlayer
    ? (rank.playerEoMap[activePlayer.id]?.nearEo ??
      activePlayer.selectedByPercent)
    : 0;
  const activeRawPts = activePlayer
    ? (livePointsByPlayer.get(activePlayer.id) ?? null)
    : null;
  const activeIsSimCap =
    activePlayer !== null && activePlayer.id === effectiveSimCapId;

  const displaySquad = useMemo(
    () => ({
      ...squad,
      activeChip: simBenchBoost && canSimulateChips ? "bboost" : squad.activeChip,
    }),
    [squad, simBenchBoost, canSimulateChips]
  );

  return (
    <div className="space-y-3.5">
      {/* LAYER 1: ALWAYS-VISIBLE STICKY BEFORE → AFTER RANK BAR */}
      <div className="live-whatif-sticky-bar">
        <div className="live-kpi-card-rank px-3.5 py-2.5 text-white shadow-md sm:px-4 sm:py-3">
          <div className="flex items-center justify-between gap-2 tabular-nums">
            {/* Current (Before) */}
            <div className="min-w-0">
              <span className="block text-[length:var(--text-badge-micro)] font-bold text-white/65">
                {copy.whatIfLiveRankLabel}
              </span>
              <span
                dir="ltr"
                className="block font-heading text-sm font-extrabold text-white/90 sm:text-base"
              >
                #{numFmt.format(rank.postSubsRank)}
              </span>
              <span className="block text-[length:var(--text-badge-micro)] font-semibold text-white/60">
                {formatPointsText(squad.netGwPoints, copy)}
              </span>
            </div>

            {/* Center Arrow / Live Swing Badge */}
            <div className="flex shrink-0 flex-col items-center gap-0.5">
              {simResult.hasChanges && simResult.rankSwing !== 0 ? (
                <span
                  dir="ltr"
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 font-heading text-xs font-black",
                    simResult.rankSwing > 0
                      ? "live-arrow-up"
                      : "live-arrow-down"
                  )}
                >
                  {simResult.rankSwing > 0
                    ? `▲ +${formatCompactRankSymbol(simResult.rankSwing)}`
                    : `▼ -${formatCompactRankSymbol(simResult.rankSwing)}`}
                </span>
              ) : (
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 text-white/40 rtl:rotate-180"
                />
              )}
              {simResult.gwDelta !== 0 ? (
                <span
                  dir="ltr"
                  className={cn(
                    "font-heading text-[length:var(--text-badge-micro)] font-extrabold",
                    simResult.gwDelta > 0 ? "text-pitch" : "text-danger"
                  )}
                >
                  {simResult.gwDelta > 0
                    ? `+${simResult.gwDelta}`
                    : simResult.gwDelta}
                </span>
              ) : null}
            </div>

            {/* What-If (After) + Reset */}
            <div className="flex items-center gap-2">
              <div className="min-w-0 text-end">
                <span className="block text-[length:var(--text-badge-micro)] font-bold text-pitch/90">
                  {copy.whatIfSimRank}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "block font-heading text-sm font-black sm:text-base",
                    simResult.rankSwing > 0
                      ? "text-pitch"
                      : simResult.rankSwing < 0
                        ? "text-danger"
                        : "text-white"
                  )}
                >
                  #{numFmt.format(simResult.simRank)}
                </span>
                <span className="block text-[length:var(--text-badge-micro)] font-semibold text-sky-bright">
                  {formatPointsText(simResult.simGw, copy)}
                </span>
              </div>

              {simResult.hasChanges ? (
                <button
                  type="button"
                  onClick={handleResetAll}
                  aria-label={copy.whatIfReset}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Slim Removable Active Scenarios Strip (only when active) */}
          {simResult.hasChanges ? (
            <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-white/12 pt-2">
              {simCaptainId !== null &&
              simCaptainId !== squad.activeCaptainId &&
              activeSimCapPlayer ? (
                <button
                  type="button"
                  onClick={() => setSimCaptainId(null)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-gold/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-gold hover:bg-gold/30"
                >
                  <span>
                    {renderWithLtrTokens(copy.whatIfChipCapActive, {
                      name: activeSimCapPlayer.webName,
                    })}
                  </span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {benchSwapApplied && !simBenchBoost ? (
                <button
                  type="button"
                  onClick={() => setBenchSwapApplied(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-sky-bright/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-sky-bright hover:bg-sky-bright/30"
                >
                  <span>{copy.whatIfChipBenchSwapActive}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {simBenchBoost ? (
                <button
                  type="button"
                  onClick={() => setSimBenchBoost(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-pitch hover:bg-pitch/30"
                >
                  <span>{copy.chipBenchBoost}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {simTripleCap ? (
                <button
                  type="button"
                  onClick={() => setSimTripleCap(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-pitch hover:bg-pitch/30"
                >
                  <span>{copy.chipTripleCaptain}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {activeEntries.map((item) => (
                <button
                  key={item.player.id}
                  type="button"
                  onClick={() => handleClearPlayer(item.player.id)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/14 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-white hover:bg-white/24"
                >
                  <span dir="ltr">{item.player.webName}</span>
                  <span
                    dir="ltr"
                    className={cn(
                      "font-heading font-black",
                      item.delta > 0 ? "text-pitch" : "text-danger"
                    )}
                  >
                    {item.delta > 0 ? `+${item.delta}` : item.delta}
                  </span>
                  <X aria-hidden="true" className="size-2.5 opacity-75" />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* LAYER 2: CLEAN 2-MODE WORKSPACE (Your Interactive Pitch | + Rival / Match) */}
      <div className="mx-auto max-w-3xl space-y-3.5">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200/90 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setWorkspaceMode("pitch")}
            className={cn(
              "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-colors sm:text-sm",
              workspaceMode === "pitch"
                ? "bg-navy text-pitch shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.whatIfModePitch}
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode("rivals")}
            className={cn(
              "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-colors sm:text-sm",
              workspaceMode === "rivals"
                ? "bg-navy text-pitch shadow-2xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            {copy.whatIfModeRivals}
          </button>
        </div>

        {workspaceMode === "pitch" ? (
          <div className="space-y-3">
            {/* Simple 1-Line Tap Instruction */}
            <p className="text-center text-xs font-semibold text-slate-500">
              {copy.whatIfPitchTapHint}
            </p>

            {/* INTERACTIVE 3D PITCH SIMULATOR (Tap any starter or bench player!) */}
            <LivePitchView
              squad={displaySquad}
              playerEoMap={rank.playerEoMap}
              simOverrideByElement={pitchOverrides}
              onCardClick={(slot) => {
                if (slot.player) setActivePlayer(slot.player);
              }}
              locale={locale}
              compactHeader
            />

            {/* 1 Clean Row of Instant Quick What-Ifs (Zero Clutter!) */}
            {bestAltCap || rank.bestBenchSwap || canSimulateChips ? (
              <section className="rounded-2xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-xs">
                <p className="mb-2 flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                  <Zap aria-hidden="true" className="size-3 text-pitch-strong" />
                  <span>{copy.whatIfQuickIdeasLabel}</span>
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {bestAltCap ? (
                    <button
                      type="button"
                      onClick={() =>
                        setSimCaptainId(
                          simCaptainId === bestAltCap.player.id
                            ? null
                            : bestAltCap.player.id
                        )
                      }
                      className={cn(
                        "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                        simCaptainId === bestAltCap.player.id
                          ? "border-navy bg-navy text-pitch"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      <span>
                        {renderWithLtrTokens(copy.whatIfChipCapActive, {
                          name: bestAltCap.player.webName,
                        })}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                          simCaptainId === bestAltCap.player.id
                            ? "bg-pitch/20 text-pitch"
                            : "live-arrow-up-light"
                        )}
                      >
                        +{bestAltCap.missedExtraPoints}
                      </span>
                    </button>
                  ) : null}

                  {rank.bestBenchSwap ? (
                    <button
                      type="button"
                      onClick={() => {
                        setBenchSwapApplied((v) => !v);
                        if (simBenchBoost) setSimBenchBoost(false);
                      }}
                      className={cn(
                        "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                        benchSwapApplied && !simBenchBoost
                          ? "border-navy bg-navy text-pitch"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      <span>
                        {renderWithLtrTokens(copy.whatIfQuickBenchSwapClean, {
                          bench: rank.bestBenchSwap.benchPlayer.webName,
                          out: rank.bestBenchSwap.outStarter.webName,
                        })}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                          benchSwapApplied && !simBenchBoost
                            ? "bg-pitch/20 text-pitch"
                            : "live-arrow-up-light"
                        )}
                      >
                        +{rank.bestBenchSwap.gainPoints}
                      </span>
                    </button>
                  ) : null}

                  {canSimulateChips && squad.benchPoints > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSimBenchBoost((v) => !v);
                        if (!simBenchBoost) setBenchSwapApplied(false);
                      }}
                      className={cn(
                        "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                        simBenchBoost
                          ? "border-navy bg-navy text-pitch"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      <span>{copy.whatIfToggleBenchBoost}</span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                          simBenchBoost
                            ? "bg-pitch/20 text-pitch"
                            : "live-arrow-up-light"
                        )}
                      >
                        +{squad.benchPoints}
                      </span>
                    </button>
                  ) : null}

                  {canSimulateChips ? (
                    <button
                      type="button"
                      onClick={() => setSimTripleCap((v) => !v)}
                      className={cn(
                        "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                        simTripleCap
                          ? "border-navy bg-navy text-pitch"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      <span>{copy.whatIfToggleTripleCap}</span>
                      {simTripleCapGain > 0 ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                            simTripleCap
                              ? "bg-pitch/20 text-pitch"
                              : "live-arrow-up-light"
                          )}
                        >
                          +{simTripleCapGain}
                        </span>
                      ) : null}
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}
          </div>
        ) : (
          /* MODE 2: CLEAN RIVAL / MATCH EVENT PICKER (Tap any player row -> clean action sheet!) */
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="space-y-2.5 border-b border-slate-100 px-3.5 py-3">
              {/* Match Filter Chips */}
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedFixtureId("all")}
                  className={cn(
                    "h-7.5 shrink-0 cursor-pointer rounded-xl px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                    selectedFixtureId === "all"
                      ? "bg-navy text-pitch"
                      : "border border-slate-200 bg-slate-50 text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.whatIfAllMatchesOption}
                </button>
                {fixtures.map((fix) => (
                  <button
                    key={fix.id}
                    type="button"
                    onClick={() => setSelectedFixtureId(fix.id)}
                    className={cn(
                      "inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2.5 font-heading text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                      selectedFixtureId === fix.id
                        ? "bg-navy text-pitch"
                        : "border border-slate-200 bg-slate-50 text-navy hover:border-navy/35"
                    )}
                  >
                    <span dir="ltr">
                      {fix.homeShort}
                      {fix.started
                        ? ` ${fix.homeScore ?? 0}-${fix.awayScore ?? 0} `
                        : " v "}
                      {fix.awayShort}
                    </span>
                  </button>
                ))}
              </div>

              {/* Clean Search */}
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
                />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={copy.whatIfSearchPlaceholder}
                  aria-label={copy.whatIfSearchPlaceholder}
                  className="h-9 rounded-xl ps-9 text-xs"
                />
              </div>

              <p className="text-[length:var(--text-live-micro)] font-semibold text-slate-500">
                {copy.whatIfRivalTapHint}
              </p>
            </div>

            {rivalPlayersList.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-slate-500">
                {copy.whatIfEmptySearch}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {rivalPlayersList.map((player) => {
                  const eo =
                    rank.playerEoMap[player.id]?.nearEo ??
                    player.selectedByPercent;
                  const delta = deltasByPlayer[player.id] ?? 0;
                  const pts = livePointsByPlayer.get(player.id) ?? null;
                  const mult = getSimMultiplier(player.id);

                  return (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => setActivePlayer(player)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2.5 text-start transition-colors hover:bg-slate-50"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                          <PlayerImage
                            code={player.code}
                            alt={player.webName}
                            size={110}
                            className="size-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <TeamBadge
                              code={player.teamCode}
                              shortName={player.teamShort}
                              className="size-3.5 shrink-0"
                            />
                            <span
                              dir="ltr"
                              className="truncate text-xs font-extrabold text-navy"
                            >
                              {player.webName}
                            </span>
                            {mult > 0 ? (
                              <span className="rounded bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
                                {copy.whatIfRoleStarter}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                            {format(copy.matchEoShort, { pct: Math.round(eo) })}
                            {pts !== null
                              ? ` · ${formatPointsText(pts, copy)}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        {delta !== 0 ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "rounded-lg px-2 py-0.5 font-heading text-xs font-black",
                              delta > 0
                                ? "bg-pitch text-navy-deep"
                                : "bg-danger text-white"
                            )}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        ) : null}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 text-slate-400 rtl:rotate-180"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* CLEAN FOCUSED 1-PLAYER ACTION DIALOG (Opens on Pitch Tap or Rival Row Tap!) */}
      <Dialog
        open={activePlayer !== null}
        onOpenChange={(open) => {
          if (!open) setActivePlayer(null);
        }}
      >
        <DialogContent className="max-w-sm overflow-x-hidden">
          {activePlayer ? (
            <>
              <DialogHeader className="text-start">
                <div className="flex items-center gap-3">
                  <div className="live-trio-portrait-stage relative flex size-12 shrink-0 items-end justify-center overflow-hidden rounded-full">
                    <PlayerImage
                      code={activePlayer.code}
                      alt={activePlayer.webName}
                      size={110}
                      className="size-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0">
                    <DialogTitle className="flex items-center gap-1.5 font-sans text-base font-extrabold text-navy">
                      <TeamBadge
                        code={activePlayer.teamCode}
                        shortName={activePlayer.teamShort}
                        className="size-4 shrink-0"
                      />
                      <span dir="ltr" className="truncate">
                        {activePlayer.webName}
                      </span>
                    </DialogTitle>
                    <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                      {activeRawPts !== null ? (
                        <span className="font-bold text-navy">
                          {formatPointsText(activeRawPts, copy)}
                        </span>
                      ) : null}
                      <span>·</span>
                      <span>
                        {format(copy.matchEoShort, {
                          pct: Math.round(activeEo),
                        })}
                      </span>
                      {activeDelta !== 0 ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-black",
                            activeDelta > 0
                              ? "bg-pitch text-navy-deep"
                              : "bg-danger text-white"
                          )}
                        >
                          {activeDelta > 0 ? `+${activeDelta}` : activeDelta}
                        </span>
                      ) : null}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {/* Live Rank Preview Strip INSIDE the Dialog! */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-navy-deep px-3 py-2 text-white tabular-nums">
                <div>
                  <span className="block text-[length:var(--text-badge-micro)] font-bold text-white/65">
                    {copy.whatIfSimRank}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading text-base font-black text-white"
                  >
                    #{numFmt.format(simResult.simRank)}
                  </span>
                </div>
                {simResult.rankSwing !== 0 ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-full px-2.5 py-0.5 font-heading text-xs font-black",
                      simResult.rankSwing > 0
                        ? "live-arrow-up"
                        : "live-arrow-down"
                    )}
                  >
                    {simResult.rankSwing > 0
                      ? `▲ +${formatCompactRankSymbol(simResult.rankSwing)}`
                      : `▼ -${formatCompactRankSymbol(simResult.rankSwing)}`}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-white/60">
                    {copy.whatIfNoChange}
                  </span>
                )}
              </div>

              {/* Captain / Bench Boost Quick Actions for Your Squad */}
              {activeSlotInfo?.isStarter ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSimCaptainId(
                        activePlayer.id === squad.activeCaptainId ||
                          activePlayer.id === simCaptainId
                          ? null
                          : activePlayer.id
                      )
                    }
                    className={cn(
                      "h-9 cursor-pointer rounded-xl border px-2.5 text-xs font-extrabold transition-colors",
                      activeIsSimCap
                        ? "border-navy bg-navy text-pitch"
                        : "border-gold/50 bg-gold-soft/50 text-navy hover:bg-gold-soft"
                    )}
                  >
                    {activeIsSimCap
                      ? copy.whatIfActiveCaptain
                      : copy.whatIfMakeCaptain}
                  </button>

                  {canSimulateChips ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeIsSimCap) {
                          setSimCaptainId(
                            activePlayer.id === squad.activeCaptainId
                              ? null
                              : activePlayer.id
                          );
                          setSimTripleCap(true);
                        } else {
                          setSimTripleCap((v) => !v);
                        }
                      }}
                      className={cn(
                        "h-9 cursor-pointer rounded-xl border px-2.5 text-xs font-extrabold transition-colors",
                        activeIsSimCap && simTripleCap
                          ? "border-pitch bg-pitch text-navy-deep"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35"
                      )}
                    >
                      {activeIsSimCap && simTripleCap
                        ? copy.whatIfActiveTripleCap
                        : copy.whatIfMakeTripleCap}
                    </button>
                  ) : null}
                </div>
              ) : activeSlotInfo?.isBench && canSimulateChips ? (
                <button
                  type="button"
                  onClick={() => {
                    setSimBenchBoost((v) => !v);
                    if (!simBenchBoost) setBenchSwapApplied(false);
                  }}
                  className={cn(
                    "h-9 w-full cursor-pointer rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    simBenchBoost
                      ? "border-navy bg-navy text-pitch"
                      : "border-pitch-strong/30 bg-pitch-soft/60 text-navy hover:bg-pitch-soft"
                  )}
                >
                  {copy.whatIfToggleBenchBoost}
                </button>
              ) : null}

              {/* Add Points Grid */}
              <div className="space-y-1.5">
                <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                  {copy.whatIfAddEventsHeading}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {getAddActions(activePlayer.positionId, copy).map((act) => (
                    <button
                      key={act.key}
                      type="button"
                      onClick={() => handleAdjust(activePlayer.id, act.step)}
                      className="flex h-9 cursor-pointer items-center justify-between rounded-xl border border-pitch-strong/25 bg-pitch-soft/55 px-3 text-xs font-extrabold text-navy transition-all hover:bg-pitch hover:text-navy-deep active:scale-95"
                    >
                      <span>{act.label}</span>
                      <span
                        dir="ltr"
                        className="font-heading font-black text-pitch-strong tabular-nums"
                      >
                        +{act.step}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Cancel / Lose Points Grid */}
              <div className="space-y-1.5">
                <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                  {copy.whatIfCancelEventsHeading}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {getCancelActions(activePlayer.positionId, copy).map(
                    (act) => (
                      <button
                        key={act.key}
                        type="button"
                        onClick={() => handleAdjust(activePlayer.id, act.step)}
                        className="flex h-9 cursor-pointer items-center justify-between rounded-xl border border-danger/25 bg-danger/6 px-3 text-xs font-extrabold text-danger transition-all hover:bg-danger hover:text-white active:scale-95"
                      >
                        <span className="truncate">{act.label}</span>
                        <span
                          dir="ltr"
                          className="font-heading font-black tabular-nums"
                        >
                          {act.step}
                        </span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                {activeDelta !== 0 || simCaptainId === activePlayer.id ? (
                  <button
                    type="button"
                    onClick={() => handleClearPlayer(activePlayer.id)}
                    className="cursor-pointer text-xs font-bold text-slate-500 hover:text-danger"
                  >
                    {copy.whatIfClearPlayer}
                  </button>
                ) : (
                  <span />
                )}

                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActivePlayer(null)}
                  className="btn-tactile-navy h-8.5 rounded-xl px-5 text-xs font-extrabold"
                >
                  {copy.whatIfDoneBtn}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
