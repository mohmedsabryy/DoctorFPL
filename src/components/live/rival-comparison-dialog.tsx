"use client";

import { useMemo, useState } from "react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type {
  EvaluatedSquadLive,
  LiveSquadSlot,
  RivalDiffEntry,
} from "@/lib/live-scoring";
import type { LiveMiniLeagueStandingItem } from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { LivePitchView } from "./live-pitch-view";

function buildClientRivalDiffs(
  viewer: EvaluatedSquadLive,
  rival: EvaluatedSquadLive
): {
  yourDiffs: RivalDiffEntry[];
  theirDiffs: RivalDiffEntry[];
  sharedCount: number;
} {
  const slotByEl = new Map<number, LiveSquadSlot>();
  for (const s of [
    ...viewer.pitchStarters,
    ...viewer.benchSlots,
    ...rival.pitchStarters,
    ...rival.benchSlots,
  ]) {
    if (!slotByEl.has(s.element)) {
      slotByEl.set(s.element, s);
    }
  }

  const allElementIds = new Set<number>([
    ...Object.keys(viewer.multiplierByElement).map(Number),
    ...Object.keys(rival.multiplierByElement).map(Number),
  ]);

  const yourDiffs: RivalDiffEntry[] = [];
  const theirDiffs: RivalDiffEntry[] = [];
  let sharedCount = 0;

  for (const elId of allElementIds) {
    const vMult = viewer.multiplierByElement[elId] ?? 0;
    const rMult = rival.multiplierByElement[elId] ?? 0;
    if (vMult === 0 && rMult === 0) continue;

    if (vMult === rMult) {
      sharedCount += 1;
      continue;
    }

    const slot = slotByEl.get(elId);
    if (!slot?.player) continue;

    const edge = vMult - rMult;
    const item: RivalDiffEntry = {
      player: slot.player,
      livePoints: slot.rawPoints,
      viewerMultiplier: vMult,
      rivalMultiplier: rMult,
      netMultiplierEdge: edge,
      netPointsSwing: edge * slot.rawPoints,
      hasInPlayFixture: slot.hasInPlayFixture,
      hasRemainingFixture: slot.hasRemainingFixture,
      fixtures: slot.fixtures,
    };

    if (edge > 0) {
      yourDiffs.push(item);
    } else {
      theirDiffs.push(item);
    }
  }

  yourDiffs.sort(
    (a, b) =>
      b.netPointsSwing - a.netPointsSwing ||
      b.netMultiplierEdge - a.netMultiplierEdge ||
      b.livePoints - a.livePoints
  );
  theirDiffs.sort(
    (a, b) =>
      a.netPointsSwing - b.netPointsSwing ||
      a.netMultiplierEdge - b.netMultiplierEdge ||
      b.livePoints - a.livePoints
  );

  return { yourDiffs, theirDiffs, sharedCount };
}

function DiffPlayerRow({
  item,
  side,
  copy,
}: {
  item: RivalDiffEntry;
  side: "yours" | "theirs";
  copy: Dictionary["live"];
}) {
  const swing =
    side === "yours" ? item.netPointsSwing : Math.abs(item.netPointsSwing);
  const fixStr = item.fixtures
    .map((f) => {
      if (f.started) {
        return `${f.opponentShort} ${f.homeScore ?? 0}-${f.awayScore ?? 0}`;
      }
      return `${f.opponentShort}(${f.isHome ? "H" : "A"})`;
    })
    .join(" · ");

  return (
    <div className="flex items-center justify-between gap-2.5 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
          <PlayerImage
            code={item.player.code}
            alt={item.player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <TeamBadge
              code={item.player.teamCode}
              shortName={item.player.teamShort}
              className="size-4 shrink-0"
            />
            <span dir="ltr" className="truncate text-xs font-bold text-navy sm:text-sm">
              {item.player.webName}
            </span>
            {item.hasInPlayFixture ? (
              <span className="size-1.5 shrink-0 rounded-full bg-pitch animate-live-pulse" />
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 text-micro text-muted-foreground tabular-nums">
            <span dir="ltr" className="font-semibold text-slate-700">
              {format(copy.rivalMultVs, {
                you: item.viewerMultiplier,
                them: item.rivalMultiplier,
              })}
            </span>
            {fixStr ? (
              <>
                <span>·</span>
                <span dir="ltr" className="truncate">
                  {fixStr}
                </span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <span
        dir="ltr"
        className={cn(
          "shrink-0 rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums",
          side === "yours" ? "live-arrow-up-light" : "live-arrow-down-light"
        )}
      >
        {side === "yours" ? `+${swing}` : `-${swing}`}
      </span>
    </div>
  );
}

export function RivalComparisonDialog({
  open,
  onOpenChange,
  viewerSquad,
  viewerTeamName,
  rival,
  locale,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  viewerSquad: EvaluatedSquadLive;
  viewerTeamName: string;
  rival: LiveMiniLeagueStandingItem | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const [tab, setTab] = useState<"diffs" | "pitch">("diffs");

  const diffData = useMemo(() => {
    if (!rival?.squad) return null;
    return buildClientRivalDiffs(viewerSquad, rival.squad);
  }, [viewerSquad, rival]);

  const totalLead = rival
    ? viewerSquad.liveTotalPoints - rival.liveTotalPoints
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[var(--live-rival-dialog-w)] overflow-x-hidden overflow-y-auto">
        {rival ? (
          <>
            <DialogHeader className="text-start">
              <DialogTitle className="text-base font-extrabold text-navy sm:text-lg">
                {format(copy.rivalModalTitle, {
                  rival: rival.entryName || rival.playerName,
                })}
              </DialogTitle>
              <DialogDescription className="text-xs font-medium">
                {rival.playerName}
              </DialogDescription>
            </DialogHeader>

            {/* Head-to-Head Scoreboard */}
            <div className="grid grid-cols-3 items-center gap-2 rounded-2xl bg-navy-deep p-3.5 text-white">
              <div className="min-w-0 text-start">
                <p className="truncate text-micro font-medium text-white/70">
                  {viewerTeamName || copy.rivalYourTotal}
                </p>
                <p className="text-xl font-black text-white tabular-nums sm:text-2xl" dir="ltr">
                  {viewerSquad.liveTotalPoints}
                </p>
                <p className="text-micro font-bold text-pitch tabular-nums">
                  {copy.colGwNet}: {viewerSquad.netGwPoints}
                </p>
              </div>

              <div className="flex flex-col items-center justify-center text-center">
                <span
                  className={cn(
                    "rounded-full px-2.5 py-1 text-micro font-extrabold tabular-nums",
                    totalLead > 0
                      ? "live-arrow-up"
                      : totalLead < 0
                        ? "live-arrow-down"
                        : "bg-white/12 text-white"
                  )}
                >
                  {totalLead > 0
                    ? format(copy.rivalYouLeadBy, { pts: totalLead })
                    : totalLead < 0
                      ? format(copy.rivalYouTrailBy, {
                          pts: Math.abs(totalLead),
                        })
                      : copy.rivalLevelPoints}
                </span>
              </div>

              <div className="min-w-0 text-end">
                <p className="truncate text-micro font-medium text-white/70">
                  {rival.entryName || copy.rivalTheirTotal}
                </p>
                <p className="text-xl font-black text-white tabular-nums sm:text-2xl" dir="ltr">
                  {rival.liveTotalPoints}
                </p>
                <p className="text-micro font-bold text-sky-bright tabular-nums">
                  {copy.colGwNet}: {rival.liveNetGwPoints}
                </p>
              </div>
            </div>

            {/* 2-Tab Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTab("diffs")}
                className={cn(
                  "h-9 cursor-pointer rounded-lg text-xs font-bold transition-colors",
                  tab === "diffs"
                    ? "bg-navy text-white shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.rivalTabDiffs}
              </button>
              <button
                type="button"
                onClick={() => setTab("pitch")}
                className={cn(
                  "h-9 cursor-pointer truncate rounded-lg px-2 text-xs font-bold transition-colors",
                  tab === "pitch"
                    ? "bg-navy text-white shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {format(copy.rivalTabPitch, {
                  rival: rival.entryName || rival.playerName,
                })}
              </button>
            </div>

            {tab === "diffs" && diffData ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {/* Viewer Differentials */}
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 bg-pitch-soft/60 px-3.5 py-2 text-xs font-extrabold text-navy">
                      {format(copy.rivalYourDiffsHeading, {
                        count: diffData.yourDiffs.length,
                      })}
                    </div>
                    {diffData.yourDiffs.length === 0 ? (
                      <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                        {copy.rivalNoDiffs}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {diffData.yourDiffs.map((item) => (
                          <DiffPlayerRow
                            key={item.player.id}
                            item={item}
                            side="yours"
                            copy={copy}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Rival Differentials */}
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <div className="border-b border-slate-100 bg-danger/8 px-3.5 py-2 text-xs font-extrabold text-navy">
                      {format(copy.rivalTheirDiffsHeading, {
                        count: diffData.theirDiffs.length,
                      })}
                    </div>
                    {diffData.theirDiffs.length === 0 ? (
                      <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                        {copy.rivalNoDiffs}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {diffData.theirDiffs.map((item) => (
                          <DiffPlayerRow
                            key={item.player.id}
                            item={item}
                            side="theirs"
                            copy={copy}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-center text-micro font-medium text-muted-foreground">
                  {format(copy.rivalSharedCount, {
                    count: diffData.sharedCount,
                  })}
                </p>
              </div>
            ) : rival.squad ? (
              <LivePitchView
                squad={rival.squad}
                locale={locale}
                compactHeader
              />
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
