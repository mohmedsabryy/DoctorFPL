"use client";

import { useMemo, useState } from "react";
import { RotateCcw, Search, X, Zap } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { lookupWhatIfCurveRank, type LivePlayerMeta } from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatCompactRankSymbol, formatPointsText } from "./live-format";

const numFmt = new Intl.NumberFormat("en-US");

function goalPointsForPosition(positionId: number): number {
  if (positionId === 1) return 10;
  if (positionId === 2) return 6;
  if (positionId === 3) return 5;
  return 4;
}

type ScenarioAction = {
  key: string;
  label: string;
  step: number;
  tone: "primary" | "neutral" | "danger";
};

function actionsForPosition(
  positionId: number,
  copy: Dictionary["live"]
): ScenarioAction[] {
  if (positionId === 1) {
    return [
      { key: "cs", label: copy.whatIfEvtCs, step: 4, tone: "primary" },
      { key: "pen", label: copy.whatIfEvtPenSave, step: 5, tone: "neutral" },
      { key: "saves", label: copy.whatIfEvtSaves, step: 1, tone: "neutral" },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3, tone: "neutral" },
      { key: "conc", label: copy.whatIfEvtConcede, step: -1, tone: "danger" },
    ];
  }
  if (positionId === 2) {
    return [
      { key: "cs", label: copy.whatIfEvtCs, step: 4, tone: "primary" },
      { key: "goal", label: copy.whatIfEvtGoal, step: 6, tone: "neutral" },
      { key: "ast", label: copy.whatIfEvtAssist, step: 3, tone: "neutral" },
      { key: "def", label: copy.whatIfEvtDefcon, step: 2, tone: "neutral" },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3, tone: "neutral" },
      { key: "yc", label: copy.whatIfEvtCard, step: -1, tone: "danger" },
    ];
  }
  if (positionId === 3) {
    return [
      { key: "goal", label: copy.whatIfEvtGoal, step: 5, tone: "primary" },
      { key: "ast", label: copy.whatIfEvtAssist, step: 3, tone: "neutral" },
      { key: "def", label: copy.whatIfEvtDefcon, step: 2, tone: "neutral" },
      { key: "bonus", label: copy.whatIfEvtBonus, step: 3, tone: "neutral" },
      { key: "yc", label: copy.whatIfEvtCard, step: -1, tone: "danger" },
    ];
  }
  return [
    { key: "goal", label: copy.whatIfEvtGoal, step: 4, tone: "primary" },
    { key: "ast", label: copy.whatIfEvtAssist, step: 3, tone: "neutral" },
    { key: "bonus", label: copy.whatIfEvtBonus, step: 3, tone: "neutral" },
    { key: "yc", label: copy.whatIfEvtCard, step: -1, tone: "danger" },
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

function PlayerScenarioRow({
  player,
  simMult,
  isBenchSlot,
  rawPoints,
  nearEo,
  deltaPts,
  playerRankSwing,
  onAdjust,
  onClear,
  copy,
}: {
  player: LivePlayerMeta;
  simMult: number;
  isBenchSlot: boolean;
  rawPoints: number | null;
  nearEo: number;
  deltaPts: number;
  playerRankSwing: number;
  onAdjust: (playerId: number, step: number) => void;
  onClear: (playerId: number) => void;
  copy: Dictionary["live"];
}) {
  const actions = actionsForPosition(player.positionId, copy);
  const roleLabel =
    simMult >= 2
      ? format(copy.whatIfRoleCaptain, { mult: simMult })
      : simMult === 1
        ? copy.whatIfRoleStarter
        : isBenchSlot
          ? copy.whatIfRoleBench
          : copy.whatIfRoleUnowned;

  return (
    <div className="space-y-2.5 px-3.5 py-3 transition-colors hover:bg-slate-50/40">
      <div className="flex items-center justify-between gap-2">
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
            <div className="flex flex-wrap items-center gap-1.5">
              <TeamBadge
                code={player.teamCode}
                shortName={player.teamShort}
                className="size-3.5 shrink-0"
              />
              <span
                dir="ltr"
                className="truncate text-xs font-extrabold text-navy sm:text-[length:var(--text-live-sec-title)]"
              >
                {player.webName}
              </span>
              {rawPoints !== null ? (
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-600 tabular-nums">
                  {formatPointsText(rawPoints, copy)}
                </span>
              ) : null}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
              <span
                className={cn(
                  "font-bold",
                  simMult >= 2
                    ? "text-navy"
                    : simMult === 1
                      ? "text-pitch-strong"
                      : "text-slate-500"
                )}
              >
                {roleLabel}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                {format(copy.matchEoShort, { pct: Math.round(nearEo) })}
              </span>
            </div>
          </div>
        </div>

        {/* Active adjustment summary + live per-player rank impact */}
        {deltaPts !== 0 ? (
          <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
            <div className="flex flex-col items-end gap-0.5">
              <span
                dir="ltr"
                className={cn(
                  "rounded-lg px-2 py-0.5 font-heading text-xs font-black",
                  deltaPts > 0
                    ? "bg-pitch text-navy-deep"
                    : "bg-danger text-white"
                )}
              >
                {deltaPts > 0 ? `+${deltaPts}` : deltaPts}
              </span>
              {Math.abs(playerRankSwing) >= 10 ? (
                <span
                  dir="ltr"
                  className={cn(
                    "font-heading text-[length:var(--text-badge-micro)] font-extrabold",
                    playerRankSwing > 0 ? "text-pitch-strong" : "text-danger"
                  )}
                >
                  {playerRankSwing > 0
                    ? `▲ +${formatCompactRankSymbol(playerRankSwing)}`
                    : `▼ -${formatCompactRankSymbol(playerRankSwing)}`}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onClear(player.id)}
              aria-label={copy.whatIfReset}
              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200 hover:text-navy"
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Position-Aware Tactile Event Buttons (Zero RTL sign flipping!) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {actions.map((act) => (
          <button
            key={act.key}
            type="button"
            onClick={() => onAdjust(player.id, act.step)}
            className={cn(
              "inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[length:var(--text-live-micro)] font-extrabold transition-all active:scale-95",
              act.tone === "primary"
                ? "border-pitch-strong/25 bg-pitch-soft/80 text-pitch-strong hover:bg-pitch hover:text-navy-deep"
                : act.tone === "danger"
                  ? "border-danger/25 bg-danger/8 text-danger hover:bg-danger hover:text-white"
                  : "border-slate-200 bg-slate-50 text-navy hover:border-navy/30 hover:bg-slate-100"
            )}
          >
            <span>{act.label}</span>
            <span
              dir="ltr"
              className="inline-block font-heading font-black opacity-85 tabular-nums"
            >
              {act.step > 0 ? `+${act.step}` : act.step}
            </span>
          </button>
        ))}
      </div>
    </div>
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
  const { squad, rank, allPlayers } = data;

  const [sourceMode, setSourceMode] = useState<"squad" | "bench" | "rivals">(
    "squad"
  );
  const [search, setSearch] = useState("");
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
      { rawPoints: number; isBench: boolean; isActive: boolean }
    >();
    for (const s of squad.pitchStarters) {
      map.set(s.element, {
        rawPoints: s.rawPoints,
        isBench: false,
        isActive: s.isActiveScoring,
      });
    }
    for (const s of squad.benchSlots) {
      map.set(s.element, {
        rawPoints: s.rawPoints,
        isBench: true,
        isActive: s.isActiveScoring,
      });
    }
    return map;
  }, [squad]);

  const effectiveSimCapId = simCaptainId ?? squad.activeCaptainId;
  const baseCapMult = squad.activeChip === "3xc" ? 3 : 2;
  const activeSimCapMult =
    simTripleCap && squad.activeChip === null ? 3 : baseCapMult;

  const getSimMultiplier = useMemo(() => {
    return (pid: number): number => {
      const actual = squad.multiplierByElement[pid] ?? 0;
      const slotInfo = squadSlotById.get(pid);

      if (simBenchBoost && squad.activeChip === null && slotInfo?.isBench) {
        return 1;
      }

      if (actual === 0) return 0;

      if (pid === effectiveSimCapId) {
        return activeSimCapMult;
      }

      if (pid === squad.activeCaptainId && effectiveSimCapId !== pid) {
        return 1;
      }

      return 1;
    };
  }, [
    squad.multiplierByElement,
    squad.activeChip,
    squad.activeCaptainId,
    squadSlotById,
    simBenchBoost,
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
        nextMap[playerId] = Math.max(-15, Math.min(35, nextVal));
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
        rankSwingPct: null as string | null,
        netFieldGain: 0,
        gwDelta: 0,
        perPlayerSwing: {} as Record<number, number>,
        hasChanges: false,
      };
    }

    // 1. Points from personal decision changes (Captain swap, TC, BB, Bench swap)
    let userExtraPts = 0;
    for (const [pid, slotInfo] of squadSlotById.entries()) {
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      const nextMult = getSimMultiplier(pid);
      if (nextMult !== actualMult) {
        userExtraPts += (nextMult - actualMult) * slotInfo.rawPoints;
      }
    }
    if (hasBenchSwap && rank.bestBenchSwap) {
      userExtraPts += rank.bestBenchSwap.gainPoints;
    }

    // 2. Points from simulated player match events (user vs field EO)
    let fieldExtraPts = 0;
    const perPlayerSwing: Record<number, number> = {};

    for (const [pidStr, rawDelta] of entries) {
      const pid = Number(pidStr);
      const mult = getSimMultiplier(pid);
      const eoFrac = (rank.playerEoMap[pid]?.nearEo ?? 0) / 100;
      const uAdd = rawDelta * mult;
      const fAdd = rawDelta * eoFrac;
      userExtraPts += uAdd;
      fieldExtraPts += fAdd;

      const individualNet = uAdd - fAdd;
      if (Math.abs(individualNet) >= 0.05) {
        const indRank = lookupWhatIfCurveRank(
          squad.liveTotalPoints + individualNet,
          rank.whatIfCurve,
          rank.postSubsRank
        );
        perPlayerSwing[pid] = rank.postSubsRank - indRank;
      }
    }

    const netFieldGain = Math.round((userExtraPts - fieldExtraPts) * 10) / 10;
    const effectiveScore = squad.liveTotalPoints + (userExtraPts - fieldExtraPts);
    const simRank = lookupWhatIfCurveRank(
      effectiveScore,
      rank.whatIfCurve,
      rank.postSubsRank
    );
    const simGw = squad.netGwPoints + userExtraPts;
    const simSafety = Math.round(rank.safetyScore + fieldExtraPts);
    const rankSwing = rank.postSubsRank - simRank;

    let rankSwingPct: string | null = null;
    if (rank.postSubsRank > 0 && rankSwing !== 0) {
      const rawPct = (rankSwing / rank.postSubsRank) * 100;
      const absPct = Math.abs(rawPct);
      const fmt = absPct < 1 ? absPct.toFixed(2) : absPct.toFixed(1);
      rankSwingPct = rawPct > 0 ? `+${fmt}%` : `-${fmt}%`;
    }

    return {
      simGw,
      simSafety,
      simRank,
      rankSwing,
      rankSwingPct,
      netFieldGain,
      gwDelta: userExtraPts,
      perPlayerSwing,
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

  // Starters for Interactive Captain Picker (sorted by raw points desc)
  const captainCandidates = useMemo(() => {
    const actualCapRaw =
      (squad.activeCaptainId
        ? squadSlotById.get(squad.activeCaptainId)?.rawPoints
        : 0) ?? 0;

    return squad.pitchStarters
      .filter((s) => s.player !== null && s.isActiveScoring)
      .map((s) => ({
        player: s.player!,
        rawPoints: s.rawPoints,
        isActualCaptain: s.element === squad.activeCaptainId,
        deltaVsActual: (s.rawPoints - actualCapRaw) * (baseCapMult - 1),
      }))
      .sort(
        (a, b) =>
          b.rawPoints - a.rawPoints ||
          Number(b.isActualCaptain) - Number(a.isActualCaptain)
      );
  }, [squad.pitchStarters, squad.activeCaptainId, squadSlotById, baseCapMult]);

  // Smart 1-tap contextual match events
  const quickScenarios = useMemo(() => {
    const list: Array<{
      id: string;
      template: string;
      name: string;
      playerId: number;
      step: number;
      isRival: boolean;
    }> = [];

    const capSlot = squad.pitchStarters.find(
      (s) => s.element === effectiveSimCapId && s.player !== null
    );
    if (capSlot?.player) {
      list.push({
        id: `cap-${capSlot.player.id}`,
        template: copy.whatIfQuickCapGoal,
        name: capSlot.player.webName,
        playerId: capSlot.player.id,
        step: goalPointsForPosition(capSlot.player.positionId),
        isRival: false,
      });
    }

    const defSlot = squad.pitchStarters.find(
      (s) => s.positionId === 2 && s.player !== null
    );
    if (defSlot?.player) {
      list.push({
        id: `def-${defSlot.player.id}`,
        template: copy.whatIfQuickDefCs,
        name: defSlot.player.webName,
        playerId: defSlot.player.id,
        step: 4,
        isRival: false,
      });
    }

    const topRival =
      rank.eoNearRank.threatsRemaining[0] ?? rank.eoNearRank.threatsScored[0];
    if (topRival) {
      list.push({
        id: `riv-${topRival.player.id}`,
        template: copy.whatIfQuickRivalGoal,
        name: topRival.player.webName,
        playerId: topRival.player.id,
        step: goalPointsForPosition(topRival.player.positionId),
        isRival: true,
      });
    }
    return list;
  }, [squad.pitchStarters, effectiveSimCapId, rank.eoNearRank, copy]);

  const displayedPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length > 0) {
      return allPlayers
        .filter(
          (p) =>
            p.webName.toLowerCase().includes(q) ||
            p.teamShort.toLowerCase().includes(q)
        )
        .slice(0, 12);
    }

    if (sourceMode === "squad") {
      return [...squad.pitchStarters, ...squad.benchSlots]
        .filter((s) => s.isActiveScoring && s.player !== null)
        .map((s) => s.player!);
    }

    if (sourceMode === "bench") {
      return squad.benchSlots
        .filter((s) => !s.isActiveScoring && s.player !== null)
        .map((s) => s.player!);
    }

    return [...allPlayers]
      .filter((p) => {
        const eo = rank.playerEoMap[p.id]?.nearEo ?? p.selectedByPercent;
        const mult = squad.multiplierByElement[p.id] ?? 0;
        return eo > mult * 100 + 8;
      })
      .sort(
        (a, b) =>
          (rank.playerEoMap[b.id]?.nearEo ?? b.selectedByPercent) -
          (rank.playerEoMap[a.id]?.nearEo ?? a.selectedByPercent)
      )
      .slice(0, 12);
  }, [search, sourceMode, allPlayers, squad, rank.playerEoMap]);

  const activeEntries = Object.entries(deltasByPlayer)
    .map(([pidStr, d]) => ({
      player: playersById.get(Number(pidStr)) ?? null,
      delta: d,
    }))
    .filter(
      (x): x is { player: LivePlayerMeta; delta: number } => x.player !== null
    );

  const simSafetyDiff = simResult.simGw - simResult.simSafety;
  const activeSimCapPlayer = effectiveSimCapId
    ? playersById.get(effectiveSimCapId) ?? null
    : null;
  const simTripleCapGain = activeSimCapPlayer
    ? (squadSlotById.get(activeSimCapPlayer.id)?.rawPoints ?? 0)
    : 0;
  const canSimulateChips = squad.activeChip === null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
      {/* LEFT / TOP: Broadcast Simulation Console */}
      <aside className="lg:sticky lg:top-28 lg:col-span-5">
        <section className="live-kpi-card-rank p-4 text-white sm:p-5">
          {/* Console Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-sans text-sm font-extrabold tracking-tight text-white sm:text-base">
                {copy.whatIfTitle}
              </h2>
              <p className="mt-0.5 text-[length:var(--text-live-micro)] leading-relaxed text-white/75">
                {data.allMatchesFinished
                  ? format(copy.whatIfFinishedNote, { gw: data.gameweekId })
                  : copy.whatIfSubtitle}
              </p>
            </div>

            {simResult.hasChanges ? (
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 text-[length:var(--text-live-micro)] font-extrabold text-white transition-colors hover:bg-white/20"
              >
                <RotateCcw aria-hidden="true" className="size-3" />
                <span>{copy.whatIfReset}</span>
              </button>
            ) : null}
          </div>

          {/* Centerpiece Simulated Rank Display */}
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/6 px-4 py-3.5 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-micro)] font-bold text-white/70">
              {copy.whatIfSimRank}
            </span>
            <span
              dir="ltr"
              className={cn(
                "mt-1 block font-heading text-3xl leading-none font-black tracking-tight sm:text-4xl",
                simResult.rankSwing > 0
                  ? "text-pitch"
                  : simResult.rankSwing < 0
                    ? "text-danger"
                    : "text-white"
              )}
            >
              #{numFmt.format(simResult.simRank)}
            </span>

            {simResult.hasChanges ? (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-xs">
                {simResult.rankSwing !== 0 ? (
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
                  <span className="rounded-full bg-white/12 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-white/80">
                    {copy.whatIfNoChange}
                  </span>
                )}

                {simResult.rankSwingPct ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "font-heading text-xs font-extrabold",
                      simResult.rankSwing > 0
                        ? "text-pitch"
                        : "live-delta-pct-down"
                    )}
                  >
                    ({simResult.rankSwingPct})
                  </span>
                ) : null}

                <span className="text-[length:var(--text-live-micro)] font-semibold text-white/60">
                  {renderWithLtrTokens(copy.whatIfFromRank, {
                    rank: `#${numFmt.format(rank.postSubsRank)}`,
                  })}
                </span>
              </div>
            ) : (
              <p className="mt-2 text-[length:var(--text-live-micro)] font-medium text-white/65">
                {copy.whatIfPromptEmpty}
              </p>
            )}
          </div>

          {/* 3-Cell Broadcast Telemetry Strip */}
          <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-white/12 pt-3 text-center tabular-nums">
            <div className="flex flex-col items-center">
              <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
                {copy.whatIfSimGw}
              </span>
              <div className="mt-0.5 flex items-baseline justify-center gap-1">
                <span
                  dir="ltr"
                  className="font-heading text-lg font-black text-pitch sm:text-xl"
                >
                  {simResult.simGw}
                </span>
                {simResult.gwDelta !== 0 ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "font-heading text-[length:var(--text-live-micro)] font-extrabold",
                      simResult.gwDelta > 0 ? "text-pitch" : "text-danger"
                    )}
                  >
                    {simResult.gwDelta > 0
                      ? `+${simResult.gwDelta}`
                      : simResult.gwDelta}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col items-center border-s border-e border-white/10 px-1">
              <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
                {copy.whatIfSimSafety}
              </span>
              <span
                dir="ltr"
                className="mt-0.5 font-heading text-lg font-black text-sky-bright sm:text-xl"
              >
                {simResult.simSafety}
              </span>
              <span
                className={cn(
                  "text-[length:var(--text-badge-micro)] font-extrabold",
                  simSafetyDiff >= 0 ? "text-pitch" : "text-white/65"
                )}
              >
                {simSafetyDiff >= 0
                  ? copy.whatIfGreenArrowOk
                  : format(copy.whatIfNeedMore, {
                      pts: Math.abs(simSafetyDiff),
                    })}
              </span>
            </div>

            <div className="flex flex-col items-center">
              <span className="text-[length:var(--text-live-micro)] font-bold text-white/70">
                {copy.whatIfNetField}
              </span>
              <span
                dir="ltr"
                className={cn(
                  "mt-0.5 font-heading text-lg font-black sm:text-xl",
                  simResult.netFieldGain > 0
                    ? "text-pitch"
                    : simResult.netFieldGain < 0
                      ? "text-danger"
                      : "text-white/80"
                )}
              >
                {simResult.netFieldGain > 0
                  ? `+${simResult.netFieldGain.toFixed(1)}`
                  : simResult.netFieldGain.toFixed(1)}
              </span>
            </div>
          </div>

          {/* Removable Active Changes Strip */}
          {simResult.hasChanges ? (
            <div className="mt-3.5 border-t border-white/12 pt-3">
              <span className="mb-1.5 block text-[length:var(--text-badge-micro)] font-bold text-white/60">
                {copy.whatIfActiveList}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {simCaptainId !== null &&
                simCaptainId !== squad.activeCaptainId &&
                activeSimCapPlayer ? (
                  <button
                    type="button"
                    onClick={() => setSimCaptainId(null)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-gold/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-gold hover:bg-gold/30"
                  >
                    <span>
                      {renderWithLtrTokens(copy.whatIfChipCapActive, {
                        name: activeSimCapPlayer.webName,
                      })}
                    </span>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                ) : null}

                {benchSwapApplied && !simBenchBoost ? (
                  <button
                    type="button"
                    onClick={() => setBenchSwapApplied(false)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-sky-bright/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-sky-bright hover:bg-sky-bright/30"
                  >
                    <span>{copy.whatIfChipBenchSwapActive}</span>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                ) : null}

                {simBenchBoost ? (
                  <button
                    type="button"
                    onClick={() => setSimBenchBoost(false)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-pitch hover:bg-pitch/30"
                  >
                    <span>{copy.chipBenchBoost}</span>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                ) : null}

                {simTripleCap ? (
                  <button
                    type="button"
                    onClick={() => setSimTripleCap(false)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-pitch hover:bg-pitch/30"
                  >
                    <span>{copy.chipTripleCaptain}</span>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                ) : null}

                {activeEntries.map((item) => (
                  <button
                    key={item.player.id}
                    type="button"
                    onClick={() => handleClearPlayer(item.player.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/12 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-bold text-white hover:bg-white/22"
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
                    <X aria-hidden="true" className="size-3 opacity-75" />
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </aside>

      {/* RIGHT / BOTTOM: Interactive Decisions Lab + Player Events */}
      <div className="space-y-4 lg:col-span-7">
        {/* Card 1: Decisions Lab (Swap Captain · Bench & Chips · 1-Tap Match Events) */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <span
              aria-hidden="true"
              className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
            />
            <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
              {copy.whatIfDecisionsTitle}
            </h3>
          </div>

          <div className="divide-y divide-slate-100">
            {/* A. Interactive Captain Picker */}
            <div className="px-4 py-3">
              <p className="mb-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                {copy.whatIfCapPickerTitle}
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {captainCandidates.map((cand) => {
                  const isSelectedCap = cand.player.id === effectiveSimCapId;
                  return (
                    <button
                      key={cand.player.id}
                      type="button"
                      onClick={() =>
                        setSimCaptainId(
                          cand.isActualCaptain ||
                            cand.player.id === simCaptainId
                            ? null
                            : cand.player.id
                        )
                      }
                      className={cn(
                        "flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-start transition-all",
                        isSelectedCap
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/75 text-navy hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      <div className="live-trio-portrait-stage relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={cand.player.code}
                          alt={cand.player.webName}
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>
                      <div className="min-w-0 tabular-nums">
                        <span
                          dir="ltr"
                          className={cn(
                            "block max-w-24 truncate text-xs font-extrabold",
                            isSelectedCap ? "text-white" : "text-navy"
                          )}
                        >
                          {cand.player.webName}
                        </span>
                        <div className="mt-0.5 flex items-center gap-1 text-[length:var(--text-badge-micro)] font-bold">
                          {cand.isActualCaptain ? (
                            <span
                              className={cn(
                                isSelectedCap
                                  ? "text-pitch"
                                  : "text-slate-500"
                              )}
                            >
                              {copy.whatIfCapCurrentBadge}
                            </span>
                          ) : (
                            <span
                              dir="ltr"
                              className={cn(
                                "font-heading font-black",
                                cand.deltaVsActual > 0
                                  ? isSelectedCap
                                    ? "text-pitch"
                                    : "text-pitch-strong"
                                  : cand.deltaVsActual < 0
                                    ? "text-danger"
                                    : "text-slate-400"
                              )}
                            >
                              {cand.deltaVsActual > 0
                                ? `+${cand.deltaVsActual}`
                                : cand.deltaVsActual}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* B. Bench & Chips Toggles */}
            {rank.bestBenchSwap || canSimulateChips ? (
              <div className="px-4 py-3">
                <p className="mb-2 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                  {copy.whatIfChipAndBenchTitle}
                </p>
                <div className="flex flex-wrap gap-2">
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
              </div>
            ) : null}

            {/* C. 1-Tap Quick Match Events */}
            {quickScenarios.length > 0 ? (
              <div className="px-4 py-3">
                <p className="mb-2 flex items-center gap-1 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
                  <Zap aria-hidden="true" className="size-3 text-pitch-strong" />
                  <span>{copy.whatIfQuickTitle}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {quickScenarios.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleAdjust(sc.playerId, sc.step)}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-[length:var(--text-live-sub)] font-bold transition-all active:scale-95",
                        sc.isRival
                          ? "border-danger/25 bg-danger/6 text-danger hover:bg-danger/12"
                          : "border-pitch-strong/25 bg-pitch-soft/65 text-navy hover:bg-pitch-soft"
                      )}
                    >
                      <span>
                        {renderWithLtrTokens(sc.template, { name: sc.name })}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "font-heading text-[length:var(--text-live-micro)] font-black",
                          sc.isRival ? "text-danger" : "text-pitch-strong"
                        )}
                      >
                        +{sc.step}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* Card 2: Position-Aware Player Event Simulator */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="space-y-3 border-b border-slate-100 px-4 py-3">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4.5 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                  {copy.whatIfEventsTitle}
                </h3>
              </div>

              <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-0.5 sm:inline-flex sm:shrink-0">
                <button
                  type="button"
                  onClick={() => setSourceMode("squad")}
                  className={cn(
                    "h-8 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                    sourceMode === "squad"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.whatIfYourSquad}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("bench")}
                  className={cn(
                    "h-8 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                    sourceMode === "bench"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.whatIfBenchTab}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode("rivals")}
                  className={cn(
                    "h-8 cursor-pointer rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold whitespace-nowrap transition-colors",
                    sourceMode === "rivals"
                      ? "bg-navy text-pitch shadow-2xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.whatIfRivalThreats}
                </button>
              </div>
            </div>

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
          </div>

          {displayedPlayers.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs font-semibold text-slate-500">
              {copy.whatIfEmptySearch}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {displayedPlayers.map((player) => {
                const slotInfo = squadSlotById.get(player.id);
                return (
                  <PlayerScenarioRow
                    key={player.id}
                    player={player}
                    simMult={getSimMultiplier(player.id)}
                    isBenchSlot={Boolean(slotInfo?.isBench)}
                    rawPoints={slotInfo?.rawPoints ?? null}
                    nearEo={
                      rank.playerEoMap[player.id]?.nearEo ??
                      player.selectedByPercent
                    }
                    deltaPts={deltasByPlayer[player.id] ?? 0}
                    playerRankSwing={simResult.perPlayerSwing[player.id] ?? 0}
                    onAdjust={handleAdjust}
                    onClear={handleClearPlayer}
                    copy={copy}
                  />
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
