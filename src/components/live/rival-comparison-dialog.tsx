"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Layers, Sparkles, Swords } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  computeH2HComebackProjection,
  type EvaluatedSquadLive,
  type LiveSquadSlot,
  type RivalDiffEntry,
  type RivalDiffReason,
} from "@/lib/live-scoring";
import type { FplChipCode } from "@/lib/profile";
import type {
  GwTransfersReceipt,
  LiveMiniLeagueStandingItem,
  SeasonChipsSummary,
} from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import { formatChipName, formatPointsText } from "./live-format";
import { LivePitchView, type RivalPitchHighlight } from "./live-pitch-view";

function buildClientRivalDiffs(
  viewer: EvaluatedSquadLive,
  rival: EvaluatedSquadLive
): {
  yourDiffs: RivalDiffEntry[];
  theirDiffs: RivalDiffEntry[];
  sharedCount: number;
  rivalHighlights: Record<number, RivalPitchHighlight>;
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
  const rivalHighlights: Record<number, RivalPitchHighlight> = {};
  let sharedCount = 0;

  for (const elId of allElementIds) {
    const vMult = viewer.multiplierByElement[elId] ?? 0;
    const rMult = rival.multiplierByElement[elId] ?? 0;
    if (vMult === 0 && rMult === 0) continue;

    if (vMult === rMult) {
      sharedCount += 1;
      if (rMult > 0) rivalHighlights[elId] = "shared";
      continue;
    }

    if (rMult > 0) {
      rivalHighlights[elId] =
        vMult === 0
          ? "danger"
          : rMult > vMult
            ? "rival_cap_edge"
            : "shared";
    }

    const slot = slotByEl.get(elId);
    if (!slot?.player) continue;

    const edge = vMult - rMult;
    const reason: RivalDiffReason =
      edge > 0
        ? rMult === 0
          ? "unique_yours"
          : "captain_edge_yours"
        : vMult === 0
          ? "unique_rival"
          : "captain_edge_rival";

    const item: RivalDiffEntry = {
      player: slot.player,
      livePoints: slot.rawPoints,
      viewerMultiplier: vMult,
      rivalMultiplier: rMult,
      netMultiplierEdge: edge,
      netPointsSwing: edge * slot.rawPoints,
      reason,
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
      Number(b.hasRemainingFixture) - Number(a.hasRemainingFixture) ||
      b.netPointsSwing - a.netPointsSwing ||
      b.livePoints - a.livePoints
  );
  theirDiffs.sort(
    (a, b) =>
      Number(b.hasRemainingFixture) - Number(a.hasRemainingFixture) ||
      a.netPointsSwing - b.netPointsSwing ||
      b.livePoints - a.livePoints
  );

  return { yourDiffs, theirDiffs, sharedCount, rivalHighlights };
}

function describeDiffReason(
  item: RivalDiffEntry,
  copy: Dictionary["live"]
): string {
  switch (item.reason) {
    case "unique_yours":
      return copy.rivalReasonUniqueYours;
    case "unique_rival":
      return copy.rivalReasonUniqueRival;
    case "captain_edge_yours":
      return format(copy.rivalReasonCapYours, {
        you: item.viewerMultiplier,
        them: item.rivalMultiplier,
      });
    case "captain_edge_rival":
      return format(copy.rivalReasonCapRival, {
        you: item.viewerMultiplier,
        them: item.rivalMultiplier,
      });
  }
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

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative flex size-8 shrink-0 items-end justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-100">
          <PlayerImage
            code={item.player.code}
            alt={item.player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <TeamBadge
              code={item.player.teamCode}
              shortName={item.player.teamShort}
              className="size-3.5 shrink-0"
            />
            <span
              dir="ltr"
              className="truncate text-[length:var(--text-live-body)] font-extrabold text-navy"
            >
              {item.player.webName}
            </span>
            {item.hasInPlayFixture ? (
              <span className="size-1.5 shrink-0 rounded-full bg-pitch animate-live-pulse" />
            ) : null}
          </div>
          <p className="text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
            {describeDiffReason(item, copy)}
          </p>
        </div>
      </div>

      <span
        dir="ltr"
        className={cn(
          "shrink-0 rounded-lg px-2 py-0.5 text-[length:var(--text-live-sub)] font-black tabular-nums",
          side === "yours" ? "live-arrow-up-light" : "live-arrow-down-light"
        )}
      >
        {side === "yours" ? `+${swing}` : `-${swing}`}
      </span>
    </div>
  );
}

function MiniTransferList({
  title,
  receipt,
  copy,
}: {
  title: string;
  receipt: GwTransfersReceipt;
  copy: Dictionary["live"];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
        <span className="text-[length:var(--text-live-sub)] font-extrabold text-navy">
          {title}
        </span>
        {receipt.mode === "made" ? (
          <span
            dir="ltr"
            className={cn(
              "rounded-md px-1.5 py-0.5 text-[length:var(--text-live-micro)] font-black tabular-nums",
              receipt.netDiff > 0
                ? "live-arrow-up-light"
                : receipt.netDiff < 0
                  ? "live-arrow-down-light"
                  : "bg-slate-100 text-slate-600"
            )}
          >
            {receipt.netDiff > 0 ? `+${receipt.netDiff}` : receipt.netDiff}
          </span>
        ) : null}
      </div>
      <div className="p-2.5">
        {receipt.mode === "rolled" ? (
          <p className="text-[length:var(--text-live-sub)] text-slate-500">
            {copy.auditTransfersRolled}
          </p>
        ) : receipt.mode === "chip" ? (
          <p className="text-[length:var(--text-live-sub)] font-semibold text-sky-strong">
            {copy.rivalTransfersChipNote}
          </p>
        ) : (
          <div className="space-y-2">
            {receipt.moves.map((m) => (
              <div
                key={`${m.playerOut.id}-${m.playerIn.id}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-[length:var(--text-live-micro)]"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-navy">
                    <div className="live-trio-portrait-stage relative flex size-6 shrink-0 items-end justify-center overflow-hidden rounded-full">
                      <PlayerImage
                        code={m.playerIn.code}
                        alt={m.playerIn.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <span className="rounded bg-pitch-soft px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
                      {copy.auditTransferInLabel}
                    </span>
                    <span dir="ltr" className="truncate font-extrabold">
                      {m.playerIn.webName}
                    </span>
                    <span
                      dir="ltr"
                      className="font-heading font-black text-pitch-strong tabular-nums"
                    >
                      ({m.inPoints})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <div className="live-trio-portrait-stage relative flex size-6 shrink-0 items-end justify-center overflow-hidden rounded-full opacity-75">
                      <PlayerImage
                        code={m.playerOut.code}
                        alt={m.playerOut.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <span className="rounded bg-danger/10 px-1 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-danger">
                      {copy.auditTransferOutLabel}
                    </span>
                    <span dir="ltr" className="truncate font-semibold">
                      {m.playerOut.webName}
                    </span>
                    <span dir="ltr" className="font-heading font-bold tabular-nums">
                      ({m.outPoints})
                    </span>
                  </div>
                </div>
                <span
                  dir="ltr"
                  className={cn(
                    "shrink-0 rounded-lg px-2 py-0.5 font-heading text-xs font-black tabular-nums",
                    m.pointsDiff > 0
                      ? "live-arrow-up-light"
                      : m.pointsDiff < 0
                        ? "live-arrow-down-light"
                        : "bg-slate-200/70 text-slate-600"
                  )}
                >
                  {m.pointsDiff > 0 ? `+${m.pointsDiff}` : m.pointsDiff}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ChipsRow({
  label,
  chips,
  copy,
}: {
  label: string;
  chips: SeasonChipsSummary;
  copy: Dictionary["live"];
}) {
  const renderChip = (code: FplChipCode) => formatChipName(code, copy) ?? code;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <p className="mb-2 text-[length:var(--text-live-sub)] font-extrabold text-navy">
        {label}
      </p>
      <div className="space-y-2">
        <div>
          <span className="text-[length:var(--text-live-micro)] font-bold text-pitch-strong">
            {copy.rivalSpyChipsAvailable}:
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            {chips.availableChips.length === 0 ? (
              <span className="text-[length:var(--text-live-micro)] text-muted-foreground">
                {copy.rivalSpyChipsNoneLeft}
              </span>
            ) : (
              chips.availableChips.map((code) => (
                <span
                  key={code}
                  className="rounded-md bg-pitch-soft px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong"
                >
                  {renderChip(code)}
                </span>
              ))
            )}
          </div>
        </div>

        <div>
          <span className="text-[length:var(--text-live-micro)] font-bold text-slate-500">
            {copy.rivalSpyChipsUsed}:
          </span>
          <div className="mt-1 flex flex-wrap gap-1">
            {chips.usedThisHalf.length === 0 ? (
              <span className="text-[length:var(--text-live-micro)] text-muted-foreground">
                {copy.rivalSpyChipsNoneUsed}
              </span>
            ) : (
              chips.usedThisHalf.map((item) => (
                <span
                  key={`${item.code}-${item.gw}`}
                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[length:var(--text-live-micro)] font-semibold text-slate-600"
                >
                  {renderChip(item.code)} ({format(copy.gwShort, { gw: item.gw })})
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RivalDuelPanel({
  active = true,
  docked = false,
  gameweekId,
  viewerSquad,
  viewerTeamName,
  viewerTransfersReceipt,
  viewerSeasonChips,
  rival,
  locale,
}: {
  active?: boolean;
  docked?: boolean;
  gameweekId: number;
  viewerSquad: EvaluatedSquadLive;
  viewerTeamName: string;
  viewerTransfersReceipt: GwTransfersReceipt;
  viewerSeasonChips: SeasonChipsSummary;
  rival: LiveMiniLeagueStandingItem | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const [room, setRoom] = useState<"diffs" | "spy" | "pitch">("diffs");
  const [raceMode, setRaceMode] = useState<"league" | "gw">("league");
  const [spyData, setSpyData] = useState<{
    transfersReceipt: GwTransfersReceipt;
    seasonChips: SeasonChipsSummary;
  } | null>(null);
  const [spyLoading, setSpyLoading] = useState(false);

  useEffect(() => {
    if (!active || !rival) return;
    setRoom("diffs");
    setSpyData(null);

    let cancelled = false;
    setSpyLoading(true);
    fetch(`/api/live/rival-spy?id=${rival.entry}&gw=${gameweekId}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            data?: {
              transfersReceipt: GwTransfersReceipt;
              seasonChips: SeasonChipsSummary;
            };
          } | null
        ) => {
          if (!cancelled && json?.data) {
            setSpyData(json.data);
          }
        }
      )
      .catch(() => {
        // Safe fallback.
      })
      .finally(() => {
        if (!cancelled) setSpyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [active, rival, gameweekId]);

  const diffData = useMemo(() => {
    if (!rival?.squad) return null;
    return buildClientRivalDiffs(viewerSquad, rival.squad);
  }, [viewerSquad, rival]);

  const projection = useMemo(() => {
    if (!rival?.squad) return null;
    const exactDiff =
      raceMode === "league"
        ? viewerSquad.liveTotalPoints - rival.liveTotalPoints
        : viewerSquad.netGwPoints - rival.liveNetGwPoints;
    return computeH2HComebackProjection(
      viewerSquad,
      rival.squad,
      raceMode,
      exactDiff
    );
  }, [viewerSquad, rival, raceMode]);

  if (!rival) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-navy text-pitch">
          <Swords aria-hidden="true" className="size-5" />
        </span>
        <h3 className="mt-3 text-sm font-extrabold text-navy">
          {copy.duelDockEmptyTitle}
        </h3>
        <p className="mt-1 max-w-xs text-xs text-slate-500">
          {copy.duelDockEmptySubtitle}
        </p>
      </div>
    );
  }

  const shownYouPts =
    raceMode === "league" ? viewerSquad.liveTotalPoints : viewerSquad.netGwPoints;
  const shownRivalPts =
    raceMode === "league" ? rival.liveTotalPoints : rival.liveNetGwPoints;
  const activeDiff = shownYouPts - shownRivalPts;

  return (
    <div className="space-y-3">
      {docked ? (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-navy">
              <Swords aria-hidden="true" className="size-4 shrink-0 text-pitch-strong" />
              <span className="truncate">
                {format(copy.rivalModalTitle, {
                  rival: rival.entryName || rival.playerName,
                })}
              </span>
            </h3>
            <p className="truncate text-[length:var(--text-live-sub)] font-medium text-slate-500">
              {rival.playerName}
            </p>
          </div>
          <span
            dir="ltr"
            className="shrink-0 rounded-full bg-navy px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-pitch"
          >
            #{rival.liveLeagueRank}
          </span>
        </div>
      ) : null}

      {/* Versus Scoreboard + League/GW Toggle + xPts Comeback Engine */}
      <div className="space-y-2.5 rounded-2xl bg-navy-deep p-3.5 text-white">
        <div className="flex justify-center">
          <div className="inline-flex rounded-full border border-white/15 bg-white/8 p-0.5">
            <button
              type="button"
              onClick={() => setRaceMode("league")}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                raceMode === "league"
                  ? "bg-pitch text-navy-deep"
                  : "text-white/75 hover:text-white"
              )}
            >
              {copy.rivalModeLeague}
            </button>
            <button
              type="button"
              onClick={() => setRaceMode("gw")}
              className={cn(
                "cursor-pointer rounded-full px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                raceMode === "gw"
                  ? "bg-pitch text-navy-deep"
                  : "text-white/75 hover:text-white"
              )}
            >
              {copy.rivalModeGw}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 items-center gap-2 tabular-nums">
          <div className="min-w-0 text-start">
            <p className="truncate text-[length:var(--text-live-micro)] font-semibold text-white/70">
              {viewerTeamName || copy.rivalYourTotal}
            </p>
            <p
              dir="ltr"
              className="text-lg font-black text-white sm:text-2xl"
            >
              {shownYouPts}
            </p>
            <p className="text-[length:var(--text-live-micro)] font-bold text-pitch">
              {copy.colGwNet}: {viewerSquad.netGwPoints}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold",
                activeDiff > 0
                  ? "live-arrow-up"
                  : activeDiff < 0
                    ? "live-arrow-down"
                    : "bg-white/12 text-white"
              )}
            >
              {activeDiff > 0
                ? format(copy.rivalYouLeadBy, {
                    pts: formatPointsText(activeDiff, copy),
                  })
                : activeDiff < 0
                  ? format(copy.rivalYouTrailBy, {
                      pts: formatPointsText(Math.abs(activeDiff), copy),
                    })
                  : copy.rivalLevelPoints}
            </span>
          </div>

          <div className="min-w-0 text-end">
            <p className="truncate text-[length:var(--text-live-micro)] font-semibold text-white/70">
              {rival.entryName || copy.rivalTheirTotal}
            </p>
            <p
              dir="ltr"
              className="text-lg font-black text-white sm:text-2xl"
            >
              {shownRivalPts}
            </p>
            <p className="text-[length:var(--text-live-micro)] font-bold text-sky-bright">
              {copy.colGwNet}: {rival.liveNetGwPoints}
            </p>
          </div>
        </div>

        {/* xPts Comeback / Win Probability Engine Strip */}
        {projection ? (
          <div className="rounded-xl bg-white/8 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[length:var(--text-live-micro)]">
              <span className="inline-flex items-center gap-1 font-bold text-white/90">
                <Sparkles aria-hidden="true" className="size-3 text-pitch" />
                {projection.isSettled
                  ? projection.currentDiff > 0
                    ? format(copy.rivalComebackSettledWin, {
                        pts: formatPointsText(projection.currentDiff, copy),
                      })
                    : projection.currentDiff < 0
                      ? format(copy.rivalComebackSettledLoss, {
                          pts: formatPointsText(
                            Math.abs(projection.currentDiff),
                            copy
                          ),
                        })
                      : copy.rivalComebackSettledTie
                  : format(copy.rivalComebackLiveChance, {
                      pct: projection.winProbabilityPct,
                    })}
              </span>
              {!projection.isSettled ? (
                <span className="font-semibold text-sky-bright tabular-nums">
                  {format(copy.rivalComebackRemLine, {
                    you: projection.viewerRemainingSlots,
                    them: projection.rivalRemainingSlots,
                  })}
                </span>
              ) : null}
            </div>
            <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-danger/45">
              <div
                className="h-full bg-pitch transition-all"
                style={{ width: `${projection.winProbabilityPct}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* 3-Room Sub-Tab Switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setRoom("diffs")}
          className={cn(
            "h-8.5 cursor-pointer rounded-lg px-1.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
            room === "diffs"
              ? "bg-navy text-white shadow-2xs"
              : "text-slate-600 hover:text-navy"
          )}
        >
          {copy.rivalRoomDiffs}
        </button>
        <button
          type="button"
          onClick={() => setRoom("spy")}
          className={cn(
            "h-8.5 cursor-pointer rounded-lg px-1.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
            room === "spy"
              ? "bg-navy text-white shadow-2xs"
              : "text-slate-600 hover:text-navy"
          )}
        >
          {copy.rivalRoomSpy}
        </button>
        <button
          type="button"
          onClick={() => setRoom("pitch")}
          className={cn(
            "h-8.5 cursor-pointer rounded-lg px-1.5 text-[length:var(--text-live-sub)] font-extrabold transition-colors",
            room === "pitch"
              ? "bg-navy text-white shadow-2xs"
              : "text-slate-600 hover:text-navy"
          )}
        >
          {copy.rivalRoomPitch}
        </button>
      </div>

      {/* Room 1: Differentials */}
      {room === "diffs" && diffData ? (
        <div className="space-y-3">
          <div
            className={cn(
              "grid grid-cols-1 gap-3",
              !docked && "md:grid-cols-2"
            )}
          >
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 bg-pitch-soft/60 px-3 py-2 text-[length:var(--text-live-sub)] font-extrabold text-navy">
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

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 bg-danger/8 px-3 py-2 text-[length:var(--text-live-sub)] font-extrabold text-navy">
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

          <p className="text-center text-[length:var(--text-live-micro)] font-semibold text-muted-foreground">
            {format(copy.rivalSharedCount, {
              count: diffData.sharedCount,
            })}
          </p>
        </div>
      ) : room === "spy" ? (
        /* Room 2: Rival Spy — Transfers & Season Chips */
        spyLoading ? (
          <div className="space-y-2.5 py-2">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-[length:var(--text-live-sub)] font-extrabold text-navy">
              <ArrowLeftRight aria-hidden="true" className="size-3.5 text-sky-strong" />
              <span>{copy.auditTransfersTitle}</span>
            </div>
            <div
              className={cn(
                "grid grid-cols-1 gap-2.5",
                !docked && "sm:grid-cols-2"
              )}
            >
              <MiniTransferList
                title={copy.rivalSpyYourTransfers}
                receipt={viewerTransfersReceipt}
                copy={copy}
              />
              {spyData ? (
                <MiniTransferList
                  title={copy.rivalSpyTheirTransfers}
                  receipt={spyData.transfersReceipt}
                  copy={copy}
                />
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 pt-1 text-[length:var(--text-live-sub)] font-extrabold text-navy">
              <Layers aria-hidden="true" className="size-3.5 text-pitch-strong" />
              <span>
                {format(copy.rivalSpyChipsTitle, {
                  half: viewerSeasonChips.currentHalf,
                })}
              </span>
            </div>
            <div
              className={cn(
                "grid grid-cols-1 gap-2.5",
                !docked && "sm:grid-cols-2"
              )}
            >
              <ChipsRow
                label={viewerTeamName || copy.youBadge}
                chips={viewerSeasonChips}
                copy={copy}
              />
              {spyData ? (
                <ChipsRow
                  label={rival.entryName || rival.playerName}
                  chips={spyData.seasonChips}
                  copy={copy}
                />
              ) : null}
            </div>
          </div>
        )
      ) : rival.squad ? (
        /* Room 3: Color-Coded Rival 3D Pitch */
        <LivePitchView
          squad={rival.squad}
          rivalHighlightByElement={diffData?.rivalHighlights}
          locale={locale}
          compactHeader
        />
      ) : null}
    </div>
  );
}

export function RivalComparisonDialog({
  open,
  onOpenChange,
  gameweekId,
  viewerSquad,
  viewerTeamName,
  viewerTransfersReceipt,
  viewerSeasonChips,
  rival,
  locale,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  gameweekId: number;
  viewerSquad: EvaluatedSquadLive;
  viewerTeamName: string;
  viewerTransfersReceipt: GwTransfersReceipt;
  viewerSeasonChips: SeasonChipsSummary;
  rival: LiveMiniLeagueStandingItem | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[var(--live-rival-dialog-w)] overflow-x-hidden overflow-y-auto">
        {rival ? (
          <>
            <DialogHeader className="text-start">
              <DialogTitle className="flex items-center gap-1.5 text-sm font-extrabold text-navy sm:text-base">
                <Swords aria-hidden="true" className="size-4 text-pitch-strong" />
                <span>
                  {format(copy.rivalModalTitle, {
                    rival: rival.entryName || rival.playerName,
                  })}
                </span>
              </DialogTitle>
              <DialogDescription className="text-[length:var(--text-live-sub)] font-medium">
                {rival.playerName}
              </DialogDescription>
            </DialogHeader>

            <RivalDuelPanel
              active={open}
              gameweekId={gameweekId}
              viewerSquad={viewerSquad}
              viewerTeamName={viewerTeamName}
              viewerTransfersReceipt={viewerTransfersReceipt}
              viewerSeasonChips={viewerSeasonChips}
              rival={rival}
              locale={locale}
            />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
