"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, RotateCcw, Search, Sparkles } from "lucide-react";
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

function csPointsForPosition(positionId: number): number {
  if (positionId === 1 || positionId === 2) return 4;
  if (positionId === 3) return 1;
  return 0;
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
  const goalPts = goalPointsForPosition(player.positionId);
  const csPts = csPointsForPosition(player.positionId);

  return (
    <div className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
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
              className="size-4 shrink-0"
            />
            <span dir="ltr" className="truncate text-xs font-bold text-navy sm:text-sm">
              {player.webName}
            </span>
            {deltaPts !== 0 ? (
              <span
                dir="ltr"
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-black tabular-nums",
                  deltaPts > 0 ? "bg-pitch text-navy-deep" : "bg-danger text-white"
                )}
              >
                {deltaPts > 0 ? `+${deltaPts}` : deltaPts}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 text-micro text-muted-foreground tabular-nums">
            <span className="font-semibold text-slate-700">
              {userMult > 0
                ? format(copy.eoYourMult, { mult: userMult })
                : copy.eoUnowned}
            </span>
            <span>·</span>
            <span dir="ltr">
              {format(copy.eoBadgeShort, { eo: nearEo.toFixed(0) })}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => onAdjust(player.id, goalPts)}
          className="h-7 cursor-pointer rounded-lg border border-pitch-strong/25 bg-pitch-soft px-2 text-micro font-extrabold text-pitch-strong transition-colors hover:bg-pitch hover:text-navy-deep"
        >
          {copy.whatIfAddGoal}
        </button>
        <button
          type="button"
          onClick={() => onAdjust(player.id, 3)}
          className="h-7 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 text-micro font-bold text-navy transition-colors hover:bg-slate-100"
        >
          {copy.whatIfAddAssist}
        </button>
        {csPts > 0 ? (
          <button
            type="button"
            onClick={() => onAdjust(player.id, csPts)}
            className="h-7 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 text-micro font-bold text-navy transition-colors hover:bg-slate-100"
          >
            {copy.whatIfAddCs}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onAdjust(player.id, 3)}
          className="h-7 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 text-micro font-bold text-navy transition-colors hover:bg-slate-100"
        >
          {copy.whatIfAddBonus}
        </button>
        <button
          type="button"
          onClick={() => onAdjust(player.id, -2)}
          className="h-7 cursor-pointer rounded-lg border border-danger/25 bg-danger/8 px-2 text-micro font-bold text-danger transition-colors hover:bg-danger/15"
        >
          {copy.whatIfMinusTwo}
        </button>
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

  // Compute instant simulated GW, Safety, and Rank
  const simResult = useMemo(() => {
    let userExtraPts = 0;
    let fieldExtraPts = 0;

    for (const [pidStr, rawDelta] of Object.entries(deltasByPlayer)) {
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
      hasChanges: Object.keys(deltasByPlayer).length > 0,
    };
  }, [deltasByPlayer, squad, rank]);

  const displayedPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length > 0) {
      return allPlayers
        .filter(
          (p) =>
            p.webName.toLowerCase().includes(q) ||
            p.teamShort.toLowerCase().includes(q)
        )
        .slice(0, 15);
    }

    if (sourceMode === "squad") {
      return [...squad.pitchStarters, ...squad.benchSlots]
        .filter((s) => s.isActiveScoring && s.player !== null)
        .map((s) => s.player!);
    }

    // High-EO rivals not owned or owned at 1x while EO is high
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
      .slice(0, 14);
  }, [search, sourceMode, allPlayers, squad, rank.playerEoMap]);

  const activeEntries = Object.entries(deltasByPlayer)
    .map(([pidStr, d]) => ({
      player: playersById.get(Number(pidStr)) ?? null,
      delta: d,
    }))
    .filter((x): x is { player: LivePlayerMeta; delta: number } => x.player !== null);

  return (
    <div className="space-y-4">
      {/* Live Simulation Scoreboard */}
      <div className="rounded-2xl bg-navy-deep p-3.5 text-white shadow-sm sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="size-4 text-pitch" />
            <div>
              <h3 className="text-xs font-extrabold text-white sm:text-sm">
                {copy.whatIfTitle}
              </h3>
              <p className="hidden text-micro text-white/70 sm:block">
                {copy.whatIfSubtitle}
              </p>
            </div>
          </div>

          {simResult.hasChanges ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDeltasByPlayer({})}
              className="h-8 gap-1 border-white/20 bg-white/10 px-2.5 text-xs font-bold text-white hover:bg-white/20 hover:text-white"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              <span>{copy.whatIfReset}</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl bg-white/8 px-3 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/65 uppercase">
              {copy.whatIfSimRank}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-base font-black text-white sm:text-lg"
            >
              #{numFmt.format(simResult.simRank)}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-3 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/65 uppercase">
              {copy.whatIfRankSwing}
            </span>
            <span
              dir="ltr"
              className={cn(
                "mt-0.5 inline-flex items-center justify-center gap-0.5 text-base font-black sm:text-lg",
                simResult.rankSwing > 0
                  ? "text-pitch"
                  : simResult.rankSwing < 0
                    ? "text-danger"
                    : "text-white/80"
              )}
            >
              {simResult.rankSwing > 0 ? (
                <>
                  <ArrowUp aria-hidden="true" className="size-3.5" />+
                  {numFmt.format(simResult.rankSwing)}
                </>
              ) : simResult.rankSwing < 0 ? (
                <>
                  <ArrowDown aria-hidden="true" className="size-3.5" />-
                  {numFmt.format(Math.abs(simResult.rankSwing))}
                </>
              ) : (
                "0"
              )}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-3 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/65 uppercase">
              {copy.whatIfSimGw}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-base font-black text-pitch sm:text-lg"
            >
              {simResult.simGw}
            </span>
          </div>

          <div className="rounded-xl bg-white/8 px-3 py-2 text-center tabular-nums">
            <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/65 uppercase">
              {copy.whatIfSimSafety}
            </span>
            <span
              dir="ltr"
              className="mt-0.5 block text-base font-black text-sky-bright sm:text-lg"
            >
              {simResult.simSafety}
            </span>
          </div>
        </div>

        {/* Active Scenario Chips */}
        {activeEntries.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
            <span className="text-micro font-semibold text-white/70">
              {copy.whatIfActiveList}:
            </span>
            {activeEntries.map(({ player, delta }) => (
              <button
                key={player.id}
                type="button"
                onClick={() => handleAdjust(player.id, -delta)}
                dir="ltr"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-micro font-bold text-white hover:bg-white/25"
              >
                <span>{player.webName}</span>
                <span className={delta > 0 ? "text-pitch" : "text-danger"}>
                  {delta > 0 ? `+${delta}` : delta}
                </span>
                <span className="text-white/60">×</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Player Controls Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/75 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => {
                setSourceMode("squad");
                setSearch("");
              }}
              className={cn(
                "h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors",
                sourceMode === "squad" && !search
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.whatIfYourSquad}
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode("rivals");
                setSearch("");
              }}
              className={cn(
                "h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors",
                sourceMode === "rivals" && !search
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
          {displayedPlayers.map((player) => {
            const mult = squad.multiplierByElement[player.id] ?? 0;
            const nearEo =
              rank.playerEoMap[player.id]?.nearEo ?? player.selectedByPercent;
            return (
              <PlayerScenarioRow
                key={player.id}
                player={player}
                userMult={mult}
                nearEo={nearEo}
                deltaPts={deltasByPlayer[player.id] ?? 0}
                onAdjust={handleAdjust}
                copy={copy}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
