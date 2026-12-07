"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  RotateCcw,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type { LivePlayerMeta } from "@/lib/live-scoring";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";

const numFmt = new Intl.NumberFormat("en-US");

function goalPointsForPosition(positionId: number): number {
  if (positionId === 1) return 10;
  if (positionId === 2) return 6;
  if (positionId === 3) return 5;
  return 4;
}

function lookupSimulatedRank(
  effectiveScore: number,
  curve: LiveManagerDashboardData["rank"]["whatIfCurve"],
  fallbackRank: number
): number {
  if (curve.length === 0) return fallbackRank;
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;

  if (effectiveScore <= first.score) {
    const deficit = first.score - effectiveScore;
    return Math.round(first.postSubsRank + deficit * 32_000);
  }
  if (effectiveScore >= last.score) {
    const excess = effectiveScore - last.score;
    return Math.max(1, Math.round(last.postSubsRank * Math.exp(-0.28 * excess)));
  }

  for (let i = 0; i < curve.length - 1; i += 1) {
    const lo = curve[i]!;
    const hi = curve[i + 1]!;
    if (effectiveScore >= lo.score && effectiveScore <= hi.score) {
      const t = effectiveScore - lo.score;
      const logR =
        Math.log(Math.max(1, lo.postSubsRank)) +
        t *
          (Math.log(Math.max(1, hi.postSubsRank)) -
            Math.log(Math.max(1, lo.postSubsRank)));
      return Math.max(1, Math.round(Math.exp(logR)));
    }
  }

  return fallbackRank;
}

type ScenarioAction = {
  label: string;
  step: number;
  tone: "primary" | "neutral" | "danger";
};

function actionsForPosition(
  positionId: number,
  copy: Dictionary["live"]
): ScenarioAction[] {
  if (positionId === 1) {
    // Goalkeeper: Clean Sheet, Penalty Save, 3 Saves, Bonus, Goals Conceded (never +Goal first!)
    return [
      { label: copy.whatIfAddCs, step: 4, tone: "primary" },
      { label: copy.whatIfAddPenSave, step: 5, tone: "neutral" },
      { label: copy.whatIfAddSaves3, step: 1, tone: "neutral" },
      { label: copy.whatIfAddBonus, step: 3, tone: "neutral" },
      { label: copy.whatIfConcede2, step: -1, tone: "danger" },
    ];
  }
  if (positionId === 2) {
    // Defender: Clean Sheet, DEFCON, Assist, Goal, Bonus
    return [
      { label: copy.whatIfAddCs, step: 4, tone: "primary" },
      { label: copy.whatIfAddDefcon, step: 2, tone: "neutral" },
      { label: copy.whatIfAddAssist, step: 3, tone: "neutral" },
      { label: copy.whatIfAddGoal, step: 6, tone: "neutral" },
      { label: copy.whatIfAddBonus, step: 3, tone: "neutral" },
    ];
  }
  // Midfielder / Forward
  return [
    {
      label: copy.whatIfAddGoal,
      step: goalPointsForPosition(positionId),
      tone: "primary",
    },
    { label: copy.whatIfAddAssist, step: 3, tone: "neutral" },
    { label: copy.whatIfAddDefcon, step: 2, tone: "neutral" },
    { label: copy.whatIfAddBonus, step: 3, tone: "neutral" },
    { label: copy.whatIfMinusTwo, step: -2, tone: "danger" },
  ];
}

function PlayerScenarioRow({
  player,
  userMult,
  nearEo,
  deltaPts,
  onAdjust,
  copy,
}: {
  player: LivePlayerMeta;
  userMult: number;
  nearEo: number;
  deltaPts: number;
  onAdjust: (playerId: number, step: number) => void;
  copy: Dictionary["live"];
}) {
  const actions = actionsForPosition(player.positionId, copy);

  return (
    <div className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
          <PlayerImage
            code={player.code}
            alt={player.webName}
            size={110}
            className="size-full object-contain object-bottom"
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
              className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
            >
              {player.webName}
            </span>
            {deltaPts !== 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-black tabular-nums",
                  deltaPts > 0
                    ? "bg-pitch text-navy-deep"
                    : "bg-danger text-white"
                )}
              >
                {deltaPts > 0 ? `+${deltaPts}` : deltaPts}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 text-[length:var(--text-live-micro)] text-muted-foreground tabular-nums">
            <span className="font-semibold text-slate-700">
              {userMult > 0
                ? format(copy.eoYourMult, { mult: userMult })
                : copy.eoUnowned}
            </span>
            <span>·</span>
            <span dir="ltr">
              {format(copy.eoBadgeShort, { eo: Math.round(nearEo) })}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {actions.map((act) => (
          <button
            key={act.label}
            type="button"
            onClick={() => onAdjust(player.id, act.step)}
            className={cn(
              "h-7 cursor-pointer rounded-lg border px-2 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
              act.tone === "primary"
                ? "border-pitch-strong/25 bg-pitch-soft text-pitch-strong hover:bg-pitch hover:text-navy-deep"
                : act.tone === "danger"
                  ? "border-danger/25 bg-danger/8 text-danger hover:bg-danger/15"
                  : "border-slate-200 bg-slate-50 text-navy hover:bg-slate-100"
            )}
          >
            {act.label}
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

  const [sourceMode, setSourceMode] = useState<"squad" | "rivals">("squad");
  const [search, setSearch] = useState("");
  const [deltasByPlayer, setDeltasByPlayer] = useState<Record<number, number>>(
    {}
  );
  const [altCapApplied, setAltCapApplied] = useState(false);
  const [benchSwapApplied, setBenchSwapApplied] = useState(false);

  const playersById = useMemo(
    () => new Map(allPlayers.map((p) => [p.id, p])),
    [allPlayers]
  );

  const handleAdjust = (playerId: number, step: number) => {
    setDeltasByPlayer((prev) => {
      const nextVal = (prev[playerId] ?? 0) + step;
      const copyMap = { ...prev };
      if (nextVal === 0) {
        delete copyMap[playerId];
      } else {
        copyMap[playerId] = Math.max(-15, Math.min(35, nextVal));
      }
      return copyMap;
    });
  };

  // Exact zero-drift baseline when untouched!
  const simResult = useMemo(() => {
    const entries = Object.entries(deltasByPlayer);
    const altCapBonus =
      altCapApplied && rank.captainComparison.bestSquadAlternative
        ? rank.captainComparison.bestSquadAlternative.missedExtraPoints
        : 0;
    const benchSwapBonus =
      benchSwapApplied && rank.bestBenchSwap ? rank.bestBenchSwap.gainPoints : 0;
    const directDecisionExtra = altCapBonus + benchSwapBonus;

    if (entries.length === 0 && directDecisionExtra === 0) {
      return {
        simGw: squad.netGwPoints,
        simSafety: rank.safetyScore,
        simRank: rank.postSubsRank,
        rankSwing: 0,
        hasChanges: false,
      };
    }

    let userExtraPts = directDecisionExtra;
    let fieldExtraPts = 0;

    for (const [pidStr, rawDelta] of entries) {
      const pid = Number(pidStr);
      const userMult = squad.multiplierByElement[pid] ?? 0;
      const eoFrac = (rank.playerEoMap[pid]?.nearEo ?? 0) / 100;
      userExtraPts += rawDelta * userMult;
      fieldExtraPts += rawDelta * eoFrac;
    }

    const netRelativeGain = userExtraPts - fieldExtraPts;
    const effectiveScore = squad.liveTotalPoints + netRelativeGain;
    const simRank = lookupSimulatedRank(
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
      hasChanges: true,
    };
  }, [deltasByPlayer, altCapApplied, benchSwapApplied, squad, rank]);

  // Auto-generated 1-tap quick scenarios
  const quickScenarios = useMemo(() => {
    const list: Array<{ label: string; playerId: number; step: number }> = [];
    const capSlot = squad.pitchStarters.find(
      (s) => s.element === squad.activeCaptainId && s.player !== null
    );
    if (capSlot?.player) {
      list.push({
        label: format(copy.whatIfQuickCapGoal, { name: capSlot.player.webName }),
        playerId: capSlot.player.id,
        step: goalPointsForPosition(capSlot.player.positionId),
      });
    }

    const defSlot = squad.pitchStarters.find(
      (s) => s.positionId === 2 && s.player !== null
    );
    if (defSlot?.player) {
      list.push({
        label: format(copy.whatIfQuickDefCs, { name: defSlot.player.webName }),
        playerId: defSlot.player.id,
        step: 4,
      });
    }

    const topRival =
      rank.eoNearRank.threatsRemaining[0] ?? rank.eoNearRank.threatsScored[0];
    if (topRival) {
      list.push({
        label: format(copy.whatIfQuickRivalGoal, {
          name: topRival.player.webName,
        }),
        playerId: topRival.player.id,
        step: goalPointsForPosition(topRival.player.positionId),
      });
    }
    return list;
  }, [squad, rank, copy]);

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

  return (
    <div className="space-y-3">
      {/* Simulation Scoreboard */}
      <div className="rounded-2xl bg-navy-deep p-3.5 text-white shadow-xs sm:p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles aria-hidden="true" className="size-4 text-pitch" />
            <div>
              <h3 className="text-[length:var(--text-live-sec-title)] font-extrabold text-white sm:text-sm">
                {copy.whatIfTitle}
              </h3>
              <p className="text-[length:var(--text-live-micro)] text-white/70">
                {data.allMatchesFinished
                  ? format(copy.whatIfFinishedNote, { gw: data.gameweekId })
                  : copy.whatIfSubtitle}
              </p>
            </div>
          </div>

          {simResult.hasChanges ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDeltasByPlayer({});
                setAltCapApplied(false);
                setBenchSwapApplied(false);
              }}
              className="h-7.5 gap-1 border-white/20 bg-white/10 px-2.5 text-[length:var(--text-live-micro)] font-bold text-white hover:bg-white/20 hover:text-white"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              <span>{copy.whatIfReset}</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl bg-white/8 px-2.5 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-micro)] font-bold text-white/65">
              {copy.whatIfSimRank}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-sm font-black text-white sm:text-base"
            >
              #{numFmt.format(simResult.simRank)}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-2.5 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-micro)] font-bold text-white/65">
              {copy.whatIfRankSwing}
            </span>
            <span
              dir="ltr"
              className={cn(
                "mt-0.5 inline-flex items-center justify-center gap-0.5 text-sm font-black sm:text-base",
                simResult.rankSwing > 0
                  ? "text-pitch"
                  : simResult.rankSwing < 0
                    ? "text-danger"
                    : "text-white/75"
              )}
            >
              {simResult.rankSwing > 0 ? (
                <>
                  <ArrowUp aria-hidden="true" className="size-3" />+
                  {numFmt.format(simResult.rankSwing)}
                </>
              ) : simResult.rankSwing < 0 ? (
                <>
                  <ArrowDown aria-hidden="true" className="size-3" />-
                  {numFmt.format(Math.abs(simResult.rankSwing))}
                </>
              ) : (
                copy.whatIfNoChange
              )}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-2.5 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-micro)] font-bold text-white/65">
              {copy.whatIfSimGw}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-sm font-black text-pitch sm:text-base"
            >
              {simResult.simGw}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-2.5 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-micro)] font-bold text-white/65">
              {copy.whatIfSimSafety}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-sm font-black text-sky-bright sm:text-base"
            >
              {simResult.simSafety}
            </span>
          </div>
        </div>

        {/* 1-Tap Quick Scenarios + Squad Decision Alternatives */}
        {quickScenarios.length > 0 ||
        rank.captainComparison.bestSquadAlternative ||
        rank.bestBenchSwap ? (
          <div className="mt-2.5 border-t border-white/10 pt-2.5">
            <p className="mb-1.5 flex items-center gap-1 text-[length:var(--text-live-micro)] font-bold text-white/70">
              <Zap aria-hidden="true" className="size-3 text-pitch" />
              <span>{copy.whatIfQuickTitle}</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {rank.captainComparison.bestSquadAlternative ? (
                <button
                  type="button"
                  onClick={() => setAltCapApplied((v) => !v)}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold transition-colors",
                    altCapApplied
                      ? "border-pitch bg-pitch text-navy-deep"
                      : "border-gold/40 bg-gold/15 text-gold hover:bg-gold hover:text-navy-deep"
                  )}
                >
                  {format(copy.whatIfQuickAltCap, {
                    name: rank.captainComparison.bestSquadAlternative.player.webName,
                    pts: rank.captainComparison.bestSquadAlternative.missedExtraPoints,
                  })}
                </button>
              ) : null}
              {rank.bestBenchSwap ? (
                <button
                  type="button"
                  onClick={() => setBenchSwapApplied((v) => !v)}
                  className={cn(
                    "cursor-pointer rounded-full border px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold transition-colors",
                    benchSwapApplied
                      ? "border-pitch bg-pitch text-navy-deep"
                      : "border-sky-bright/40 bg-sky-bright/15 text-sky-bright hover:bg-sky-bright hover:text-navy-deep"
                  )}
                >
                  {format(copy.whatIfQuickBenchSwap, {
                    bench: rank.bestBenchSwap.benchPlayer.webName,
                    out: rank.bestBenchSwap.outStarter.webName,
                    pts: rank.bestBenchSwap.gainPoints,
                  })}
                </button>
              ) : null}
              {quickScenarios.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  onClick={() => handleAdjust(sc.playerId, sc.step)}
                  className="cursor-pointer rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[length:var(--text-live-micro)] font-bold text-white transition-colors hover:border-pitch hover:bg-pitch hover:text-navy-deep"
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {activeEntries.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
            <span className="text-[length:var(--text-live-micro)] font-bold text-white/60">
              {copy.whatIfActiveList}:
            </span>
            {activeEntries.map((item) => (
              <button
                key={item.player.id}
                type="button"
                onClick={() => handleAdjust(item.player.id, -item.delta)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/12 px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold text-white hover:bg-white/20"
              >
                <span dir="ltr">{item.player.webName}</span>
                <span
                  dir="ltr"
                  className={
                    item.delta > 0 ? "text-pitch" : "text-danger"
                  }
                >
                  {item.delta > 0 ? `+${item.delta}` : item.delta}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Player Scenario Controls */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/75 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-0.5">
            <button
              type="button"
              onClick={() => setSourceMode("squad")}
              className={cn(
                "h-7.5 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                sourceMode === "squad"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.whatIfYourSquad}
            </button>
            <button
              type="button"
              onClick={() => setSourceMode("rivals")}
              className={cn(
                "h-7.5 cursor-pointer rounded-lg px-3 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
                sourceMode === "rivals"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.whatIfRivalThreats}
            </button>
          </div>

          <div className="relative w-full sm:w-56">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={copy.whatIfSearchPlaceholder}
              aria-label={copy.whatIfSearchPlaceholder}
              className="h-8 rounded-xl ps-8 text-xs"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {displayedPlayers.map((player) => (
            <PlayerScenarioRow
              key={player.id}
              player={player}
              userMult={squad.multiplierByElement[player.id] ?? 0}
              nearEo={rank.playerEoMap[player.id]?.nearEo ?? player.selectedByPercent}
              deltaPts={deltasByPlayer[player.id] ?? 0}
              onAdjust={handleAdjust}
              copy={copy}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
