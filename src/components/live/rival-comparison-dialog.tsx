"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { Sparkles, Swords } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DoctorFplSectionLoader } from "@/components/ui/doctor-fpl-loader";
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
import {
  fetchRivalSpyCached,
  getCachedRivalSpy,
  type RivalSpyClientData,
} from "./live-client-cache";
import { LivePitchView, type RivalPitchHighlight } from "./live-pitch-view";

const HALF_CHIPS: readonly FplChipCode[] = [
  "wildcard",
  "freehit",
  "bboost",
  "3xc",
];

function shortChipLabel(code: FplChipCode, copy: Dictionary["live"]): string {
  switch (code) {
    case "wildcard":
      return copy.rivalChipShortWc;
    case "freehit":
      return copy.rivalChipShortFh;
    case "bboost":
      return copy.rivalChipShortBb;
    case "3xc":
      return copy.rivalChipShortTc;
  }
}

function summarizeSquadLines(squad: EvaluatedSquadLive) {
  const active = [...squad.pitchStarters, ...squad.benchSlots].filter(
    (s) => s.isActiveScoring
  );
  let defencePts = 0;
  let attackPts = 0;
  let captainPts = 0;
  let captainName: string | null = null;

  for (const s of active) {
    if (s.positionId <= 2) defencePts += s.multipliedPoints;
    else attackPts += s.multipliedPoints;

    if (s.element === squad.activeCaptainId) {
      captainPts = s.multipliedPoints;
      captainName = s.player?.webName ?? null;
    }
  }

  return {
    defencePts,
    attackPts,
    captainPts,
    captainName,
    benchPts: squad.benchPoints,
    hits: squad.transferHitCost,
  };
}

function buildClientRivalComparison(
  viewer: EvaluatedSquadLive,
  rival: EvaluatedSquadLive
): {
  yourDiffs: RivalDiffEntry[];
  theirDiffs: RivalDiffEntry[];
  sharedCount: number;
  overlapPct: number;
  yourDiffSum: number;
  theirDiffSum: number;
  netDiffSwing: number;
  rivalHighlights: Record<number, RivalPitchHighlight>;
  viewerHighlights: Record<number, RivalPitchHighlight>;
  yourLines: ReturnType<typeof summarizeSquadLines>;
  theirLines: ReturnType<typeof summarizeSquadLines>;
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
  const viewerHighlights: Record<number, RivalPitchHighlight> = {};
  let sharedCount = 0;

  for (const elId of allElementIds) {
    const vMult = viewer.multiplierByElement[elId] ?? 0;
    const rMult = rival.multiplierByElement[elId] ?? 0;
    if (vMult === 0 && rMult === 0) continue;

    if (vMult === rMult) {
      sharedCount += 1;
      rivalHighlights[elId] = "shared";
      viewerHighlights[elId] = "shared";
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
    if (vMult > 0) {
      viewerHighlights[elId] =
        rMult === 0 || vMult > rMult ? "yours_edge" : "shared";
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

  const yourDiffSum = yourDiffs.reduce((s, d) => s + d.netPointsSwing, 0);
  const theirDiffSum = theirDiffs.reduce(
    (s, d) => s + Math.abs(d.netPointsSwing),
    0
  );
  const baseSlots = Math.max(
    1,
    Math.min(viewer.totalScoringSlots, rival.totalScoringSlots)
  );
  const overlapPct = Math.min(100, Math.round((sharedCount / baseSlots) * 100));

  return {
    yourDiffs,
    theirDiffs,
    sharedCount,
    overlapPct,
    yourDiffSum,
    theirDiffSum,
    netDiffSwing: yourDiffSum - theirDiffSum,
    rivalHighlights,
    viewerHighlights,
    yourLines: summarizeSquadLines(viewer),
    theirLines: summarizeSquadLines(rival),
  };
}

function BreakdownDuelRow({
  label,
  youVal,
  themVal,
  youSub,
  themSub,
  invertWinner = false,
}: {
  label: string;
  youVal: number;
  themVal: number;
  youSub?: string | null;
  themSub?: string | null;
  invertWinner?: boolean;
}) {
  const total = Math.max(1, Math.abs(youVal) + Math.abs(themVal));
  const youPct =
    youVal === 0 && themVal === 0
      ? 50
      : Math.max(8, Math.min(92, Math.round((Math.abs(youVal) / total) * 100)));

  const youAhead = invertWinner ? youVal < themVal : youVal > themVal;
  const themAhead = invertWinner ? themVal < youVal : themVal > youVal;

  return (
    <div className="space-y-1">
      <div className="grid grid-cols-12 items-baseline gap-1 text-xs tabular-nums">
        <div className="col-span-3 flex flex-col items-start">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-black sm:text-sm",
              youAhead
                ? "text-pitch-strong"
                : themAhead
                  ? "text-slate-400"
                  : "text-navy"
            )}
          >
            {invertWinner && youVal > 0 ? `-${youVal}` : youVal}
          </span>
          {youSub ? (
            <span
              dir="ltr"
              className="max-w-full truncate text-[length:var(--text-badge-micro)] font-semibold text-slate-400"
            >
              {youSub}
            </span>
          ) : null}
        </div>

        <div className="col-span-6 text-center">
          <span className="text-[length:var(--text-live-micro)] font-extrabold text-slate-600">
            {label}
          </span>
        </div>

        <div className="col-span-3 flex flex-col items-end">
          <span
            dir="ltr"
            className={cn(
              "font-heading text-xs font-black sm:text-sm",
              themAhead
                ? "text-danger"
                : youAhead
                  ? "text-slate-400"
                  : "text-navy"
            )}
          >
            {invertWinner && themVal > 0 ? `-${themVal}` : themVal}
          </span>
          {themSub ? (
            <span
              dir="ltr"
              className="max-w-full truncate text-[length:var(--text-badge-micro)] font-semibold text-slate-400"
            >
              {themSub}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn(
            "h-full rounded-full transition-all",
            youAhead ? "bg-pitch-strong" : "bg-navy/35"
          )}
          style={{ width: `${youPct}%` }}
        />
        <div
          className={cn(
            "h-full flex-1 rounded-full transition-all",
            themAhead ? "bg-danger" : "bg-slate-300"
          )}
        />
      </div>
    </div>
  );
}

function CompactDiffRow({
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
  const isCapEdge =
    item.reason === "captain_edge_yours" ||
    item.reason === "captain_edge_rival";

  return (
    <div className="flex items-center justify-between gap-1.5 px-2 py-2 sm:px-2.5">
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="live-trio-portrait-stage relative flex size-7 shrink-0 items-end justify-center overflow-hidden rounded-full">
          <PlayerImage
            code={item.player.code}
            alt={item.player.webName}
            size={110}
            className="size-full object-cover object-top"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <span
              dir="ltr"
              className="truncate text-[length:var(--text-live-sub)] font-extrabold text-navy"
            >
              {item.player.webName}
            </span>
            {item.hasInPlayFixture ? (
              <span className="size-1.5 shrink-0 rounded-full bg-pitch animate-live-pulse" />
            ) : null}
          </div>
          {isCapEdge ? (
            <span className="block truncate text-[length:var(--text-badge-micro)] font-bold text-slate-500">
              {format(copy.rivalDiffsCapTag, {
                you: Math.max(item.viewerMultiplier, item.rivalMultiplier),
                them: Math.min(item.viewerMultiplier, item.rivalMultiplier),
              })}
            </span>
          ) : null}
        </div>
      </div>

      <span
        dir="ltr"
        className={cn(
          "shrink-0 rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black tabular-nums",
          side === "yours" ? "live-arrow-up-light" : "live-arrow-down-light"
        )}
      >
        {side === "yours" ? `+${swing}` : `-${swing}`}
      </span>
    </div>
  );
}

function ChipsMatrixCard({
  viewerName,
  rivalName,
  viewerChips,
  rivalChips,
  copy,
}: {
  viewerName: string;
  rivalName: string;
  viewerChips: SeasonChipsSummary;
  rivalChips: SeasonChipsSummary | null;
  copy: Dictionary["live"];
}) {
  const renderCell = (chips: SeasonChipsSummary, code: FplChipCode) => {
    const used = chips.usedThisHalf.find((c) => c.code === code);
    if (used) {
      return (
        <span className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-500 tabular-nums">
          {format(copy.rivalChipUsedGw, { gw: used.gw })}
        </span>
      );
    }
    if (chips.availableChips.includes(code)) {
      return (
        <span className="inline-flex rounded-md bg-pitch-soft px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
          {copy.rivalChipReady}
        </span>
      );
    }
    return <span className="text-xs text-slate-300">–</span>;
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
      <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2.5">
        <span
          aria-hidden="true"
          className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
        />
        <h4 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
          {format(copy.rivalChipsMatrixTitle, {
            half: viewerChips.currentHalf,
          })}
        </h4>
      </div>

      <div className="grid grid-cols-12 items-center gap-1 border-b border-slate-100 bg-slate-50/75 px-3 py-1.5 text-center text-[length:var(--text-badge-micro)] font-extrabold text-slate-500">
        <span className="col-span-4 text-start">{copy.colManager}</span>
        {HALF_CHIPS.map((code) => (
          <span key={code} className="col-span-2">
            {shortChipLabel(code, copy)}
          </span>
        ))}
      </div>

      <div className="divide-y divide-slate-100">
        <div className="grid grid-cols-12 items-center gap-1 px-3 py-2 text-center">
          <span
            dir="auto"
            className="col-span-4 truncate text-start text-[length:var(--text-live-sub)] font-extrabold text-navy"
          >
            {viewerName}
          </span>
          {HALF_CHIPS.map((code) => (
            <div key={code} className="col-span-2">
              {renderCell(viewerChips, code)}
            </div>
          ))}
        </div>

        {rivalChips ? (
          <div className="grid grid-cols-12 items-center gap-1 px-3 py-2 text-center">
            <span
              dir="auto"
              className="col-span-4 truncate text-start text-[length:var(--text-live-sub)] font-bold text-slate-700"
            >
              {rivalName}
            </span>
            {HALF_CHIPS.map((code) => (
              <div key={code} className="col-span-2">
                {renderCell(rivalChips, code)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function CompactTransfersBox({
  title,
  receipt,
  copy,
}: {
  title: string;
  receipt: GwTransfersReceipt;
  copy: Dictionary["live"];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-1.5">
        <span className="truncate text-[length:var(--text-live-micro)] font-extrabold text-navy">
          {title}
        </span>
        {receipt.mode === "made" ? (
          <span
            dir="ltr"
            className={cn(
              "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-black tabular-nums",
              receipt.netDiff > 0
                ? "live-arrow-up-light"
                : receipt.netDiff < 0
                  ? "live-arrow-down-light"
                  : "bg-slate-200/70 text-slate-600"
            )}
          >
            {receipt.netDiff > 0 ? `+${receipt.netDiff}` : receipt.netDiff}
          </span>
        ) : null}
      </div>

      <div className="p-2">
        {receipt.mode === "rolled" ? (
          <p className="py-1 text-center text-[length:var(--text-live-micro)] font-semibold text-slate-500">
            {copy.rivalTransfersRolledShort}
          </p>
        ) : receipt.mode === "chip" ? (
          <p className="py-1 text-center text-[length:var(--text-live-micro)] font-semibold text-sky-strong">
            {copy.rivalTransfersChipNote}
          </p>
        ) : (
          <div className="space-y-1.5">
            {receipt.moves.map((m) => (
              <div
                key={`${m.playerOut.id}-${m.playerIn.id}`}
                className="flex items-center justify-between gap-1.5 rounded-lg bg-slate-50/80 px-2 py-1.5 text-[length:var(--text-live-micro)]"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-navy">
                    <div className="live-trio-portrait-stage relative flex size-5.5 shrink-0 items-end justify-center overflow-hidden rounded-full">
                      <PlayerImage
                        code={m.playerIn.code}
                        alt={m.playerIn.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <span className="rounded bg-pitch-soft px-1 text-[length:var(--text-badge-micro)] font-extrabold text-pitch-strong">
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
                    <div className="live-trio-portrait-stage relative flex size-5.5 shrink-0 items-end justify-center overflow-hidden rounded-full opacity-75">
                      <PlayerImage
                        code={m.playerOut.code}
                        alt={m.playerOut.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                    <span className="rounded bg-danger/10 px-1 text-[length:var(--text-badge-micro)] font-extrabold text-danger">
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
                    "shrink-0 rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black tabular-nums",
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

function renderVerdictWithLtr(
  template: string,
  name: string,
  ptsLabel: string
) {
  const parts = template.split("{name}");
  if (parts.length < 2) return template;
  const afterName = parts[1]!.split("{pts}");
  return (
    <>
      {parts[0]}
      <span dir="ltr" className="inline-block font-extrabold text-white">
        {name}
      </span>
      {afterName[0]}
      <span dir="ltr" className="inline-block font-heading font-black text-pitch">
        {ptsLabel}
      </span>
      {afterName[1] ?? ""}
    </>
  );
}

export const RivalDuelPanel = memo(function RivalDuelPanel({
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
  const [mainTab, setMainTab] = useState<"h2h" | "pitch">("h2h");
  const [pitchOwner, setPitchOwner] = useState<"rival" | "yours">("rival");
  const [raceMode, setRaceMode] = useState<"league" | "gw">("league");
  const [spyData, setSpyData] = useState<RivalSpyClientData | null>(() =>
    active && rival ? getCachedRivalSpy(rival.entry, gameweekId) : null
  );
  const [spyLoading, setSpyLoading] = useState(false);

  const rivalEntryId = rival?.entry ?? null;

  useEffect(() => {
    if (!active || rivalEntryId === null) return;
    setMainTab("h2h");
    setPitchOwner("rival");

    const cached = getCachedRivalSpy(rivalEntryId, gameweekId);
    if (cached) {
      setSpyData(cached);
      setSpyLoading(false);
      return;
    }

    setSpyData(null);
    let cancelled = false;
    setSpyLoading(true);
    void fetchRivalSpyCached(rivalEntryId, gameweekId)
      .then((res) => {
        if (!cancelled && res) {
          setSpyData(res);
        }
      })
      .finally(() => {
        if (!cancelled) setSpyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [active, rivalEntryId, gameweekId]);

  const cmp = useMemo(() => {
    if (!rival?.squad) return null;
    return buildClientRivalComparison(viewerSquad, rival.squad);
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

  const gwDeciderVerdict = useMemo(() => {
    if (!cmp) return null;
    const capDiff = cmp.yourLines.captainPts - cmp.theirLines.captainPts;
    const topYourDiff = cmp.yourDiffs[0];
    const topTheirDiff = cmp.theirDiffs[0];
    const bestSingleDiff =
      topYourDiff &&
      (!topTheirDiff ||
        topYourDiff.netPointsSwing >= Math.abs(topTheirDiff.netPointsSwing))
        ? {
            name: topYourDiff.player.webName,
            signed: `+${topYourDiff.netPointsSwing}`,
            abs: topYourDiff.netPointsSwing,
          }
        : topTheirDiff
          ? {
              name: topTheirDiff.player.webName,
              signed: `-${Math.abs(topTheirDiff.netPointsSwing)}`,
              abs: Math.abs(topTheirDiff.netPointsSwing),
            }
          : null;

    if (
      Math.abs(capDiff) >= 8 &&
      (!bestSingleDiff || Math.abs(capDiff) >= bestSingleDiff.abs * 0.85)
    ) {
      const winnerCapName =
        capDiff > 0 ? cmp.yourLines.captainName : cmp.theirLines.captainName;
      if (winnerCapName) {
        return {
          kind: "captain" as const,
          name: winnerCapName,
          pts: capDiff > 0 ? `+${capDiff}` : `${capDiff}`,
        };
      }
    }

    if (bestSingleDiff && bestSingleDiff.abs >= 4) {
      return {
        kind: "diff" as const,
        name: bestSingleDiff.name,
        pts: bestSingleDiff.signed,
      };
    }

    return { kind: "close" as const, name: "", pts: "" };
  }, [cmp]);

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
    raceMode === "league"
      ? viewerSquad.liveTotalPoints
      : viewerSquad.netGwPoints;
  const shownRivalPts =
    raceMode === "league" ? rival.liveTotalPoints : rival.liveNetGwPoints;
  const activeDiff = shownYouPts - shownRivalPts;

  const subYouLabel =
    raceMode === "league"
      ? format(copy.rivalSubGwLabel, { pts: viewerSquad.netGwPoints })
      : format(copy.rivalSubTotalLabel, { pts: viewerSquad.liveTotalPoints });
  const subRivalLabel =
    raceMode === "league"
      ? format(copy.rivalSubGwLabel, { pts: rival.liveNetGwPoints })
      : format(copy.rivalSubTotalLabel, { pts: rival.liveTotalPoints });

  const myName = viewerTeamName || copy.youBadge;
  const rivalName = rival.entryName || rival.playerName;
  const activePitchDiffCount =
    pitchOwner === "rival"
      ? (cmp?.theirDiffs.length ?? 0)
      : (cmp?.yourDiffs.length ?? 0);

  return (
    <div className="space-y-3">
      {docked ? (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 font-sans text-sm font-extrabold text-navy">
              <Swords
                aria-hidden="true"
                className="size-4 shrink-0 text-pitch-strong"
              />
              <span className="truncate">
                {format(copy.rivalModalTitle, { rival: rivalName })}
              </span>
            </h3>
            <p className="truncate text-[length:var(--text-live-sub)] font-medium text-slate-500">
              {rival.playerName}
            </p>
          </div>
          <span
            dir="ltr"
            className="shrink-0 rounded-full bg-navy px-2.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-pitch"
          >
            #{rival.liveLeagueRank}
          </span>
        </div>
      ) : null}

      {/* Broadcast Head-to-Head Hero Scoreboard (Zero Duplicated Numbers!) */}
      <div className="space-y-2.5 rounded-2xl bg-navy-deep p-3.5 text-white">
        <div className="flex justify-center">
          <div className="inline-flex rounded-full border border-white/15 bg-white/8 p-0.5">
            <button
              type="button"
              onClick={() => setRaceMode("league")}
              className={cn(
                "cursor-pointer rounded-full px-3 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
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
                "cursor-pointer rounded-full px-3 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                raceMode === "gw"
                  ? "bg-pitch text-navy-deep"
                  : "text-white/75 hover:text-white"
              )}
            >
              {copy.rivalModeGw}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 items-center gap-1.5 tabular-nums">
          <div className="min-w-0 text-start">
            <p
              dir="auto"
              className="truncate text-[length:var(--text-live-micro)] font-bold text-white/75"
            >
              {myName}
            </p>
            <p
              dir="ltr"
              className="font-heading text-xl font-black text-white sm:text-2xl"
            >
              {shownYouPts}
            </p>
            <p className="text-[length:var(--text-live-micro)] font-bold text-pitch">
              {subYouLabel}
            </p>
          </div>

          <div className="flex flex-col items-center text-center">
            {(() => {
              const deltaParts =
                activeDiff > 0
                  ? copy.rivalYouLeadBy.split("+{pts}")
                  : activeDiff < 0
                    ? copy.rivalYouTrailBy.split("-{pts}")
                    : null;
              return (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[length:var(--text-live-micro)] font-extrabold whitespace-nowrap",
                    activeDiff > 0
                      ? "live-arrow-up"
                      : activeDiff < 0
                        ? "live-arrow-down"
                        : "bg-white/12 text-white"
                  )}
                >
                  {deltaParts && deltaParts.length >= 2 ? (
                    <>
                      {deltaParts[0]}
                      <span
                        dir="ltr"
                        className="inline-block font-heading font-black"
                      >
                        {activeDiff > 0
                          ? `+${activeDiff}`
                          : `-${Math.abs(activeDiff)}`}
                      </span>
                      {deltaParts[1]}
                    </>
                  ) : (
                    copy.rivalLevelPoints
                  )}
                </span>
              );
            })()}
          </div>

          <div className="min-w-0 text-end">
            <p
              dir="auto"
              className="truncate text-[length:var(--text-live-micro)] font-bold text-white/75"
            >
              {rivalName}
            </p>
            <p
              dir="ltr"
              className="font-heading text-xl font-black text-white sm:text-2xl"
            >
              {shownRivalPts}
            </p>
            <p className="text-[length:var(--text-live-micro)] font-bold text-sky-bright">
              {subRivalLabel}
            </p>
          </div>
        </div>

        {/* Live Comeback Probability Bar (Live only) OR Meaningful GW Decider Verdict (Finished) */}
        {projection && !projection.isSettled ? (
          <div className="rounded-xl bg-white/8 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[length:var(--text-live-micro)]">
              <span className="inline-flex items-center gap-1 font-bold text-white/95">
                <Sparkles aria-hidden="true" className="size-3 text-pitch" />
                {format(copy.rivalComebackLiveChance, {
                  pct: projection.winProbabilityPct,
                })}
              </span>
              <span className="font-semibold text-sky-bright tabular-nums">
                {format(copy.rivalComebackRemLine, {
                  you: projection.viewerRemainingSlots,
                  them: projection.rivalRemainingSlots,
                })}
              </span>
            </div>
            <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-danger/45">
              <div
                className="h-full bg-pitch transition-all"
                style={{ width: `${projection.winProbabilityPct}%` }}
              />
            </div>
          </div>
        ) : gwDeciderVerdict ? (
          <div className="flex items-center justify-center gap-1.5 rounded-xl bg-white/8 px-3 py-1.5 text-center text-[length:var(--text-live-micro)] font-semibold text-white/85">
            <Sparkles aria-hidden="true" className="size-3 shrink-0 text-pitch" />
            <span>
              {gwDeciderVerdict.kind === "captain"
                ? renderVerdictWithLtr(
                    copy.rivalVerdictCaptain,
                    gwDeciderVerdict.name,
                    gwDeciderVerdict.pts
                  )
                : gwDeciderVerdict.kind === "diff"
                  ? renderVerdictWithLtr(
                      copy.rivalVerdictDiff,
                      gwDeciderVerdict.name,
                      gwDeciderVerdict.pts
                    )
                  : copy.rivalVerdictClose}
            </span>
          </div>
        ) : null}
      </div>

      {/* Streamlined 2-Tab Switcher (Head-to-Head | Pitch View) */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setMainTab("h2h")}
          className={cn(
            "h-8.5 cursor-pointer rounded-lg px-2 text-xs font-extrabold transition-colors",
            mainTab === "h2h"
              ? "bg-navy text-pitch shadow-2xs"
              : "text-slate-600 hover:text-navy"
          )}
        >
          {copy.rivalTabH2h}
        </button>
        <button
          type="button"
          onClick={() => setMainTab("pitch")}
          className={cn(
            "h-8.5 cursor-pointer rounded-lg px-2 text-xs font-extrabold transition-colors",
            mainTab === "pitch"
              ? "bg-navy text-pitch shadow-2xs"
              : "text-slate-600 hover:text-navy"
          )}
        >
          {copy.rivalTabPitchView}
        </button>
      </div>

      {/* TAB 1: Unified Broadcast Head-to-Head Story */}
      {mainTab === "h2h" && cmp ? (
        <div className="space-y-3">
          {/* A. Exclusive "Where the GW Was Won" Tug-of-War Breakdown + Squad Overlap DNA */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h4 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                  {copy.rivalBreakdownTitle}
                </h4>
              </div>

              <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-slate-600 tabular-nums">
                {format(copy.rivalSharedCount, {
                  pct: cmp.overlapPct,
                  count: cmp.sharedCount,
                })}
              </span>
            </div>

            <div className="space-y-3 px-3.5 py-3">
              <BreakdownDuelRow
                label={copy.rivalBreakdownCap}
                youVal={cmp.yourLines.captainPts}
                themVal={cmp.theirLines.captainPts}
                youSub={cmp.yourLines.captainName}
                themSub={cmp.theirLines.captainName}
              />
              <BreakdownDuelRow
                label={copy.rivalBreakdownDef}
                youVal={cmp.yourLines.defencePts}
                themVal={cmp.theirLines.defencePts}
              />
              <BreakdownDuelRow
                label={copy.rivalBreakdownAtk}
                youVal={cmp.yourLines.attackPts}
                themVal={cmp.theirLines.attackPts}
              />
              <BreakdownDuelRow
                label={copy.rivalBreakdownBench}
                youVal={cmp.yourLines.benchPts}
                themVal={cmp.theirLines.benchPts}
              />
              {cmp.yourLines.hits > 0 || cmp.theirLines.hits > 0 ? (
                <BreakdownDuelRow
                  label={copy.rivalBreakdownHits}
                  youVal={cmp.yourLines.hits}
                  themVal={cmp.theirLines.hits}
                  invertWinner
                />
              ) : null}
            </div>
          </section>

          {/* B. Face-to-Face Side-by-Side Key Differentials */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h4 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                  {copy.rivalDiffsTitle}
                </h4>
              </div>
              {(() => {
                const netParts = copy.rivalDiffsNetLabel.split("{val}");
                const signedVal =
                  cmp.netDiffSwing > 0
                    ? `+${cmp.netDiffSwing}`
                    : `${cmp.netDiffSwing}`;
                return (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold tabular-nums",
                      cmp.netDiffSwing > 0
                        ? "live-arrow-up-light"
                        : cmp.netDiffSwing < 0
                          ? "live-arrow-down-light"
                          : "bg-slate-100 text-slate-600"
                    )}
                  >
                    {netParts[0]}
                    <span
                      dir="ltr"
                      className="inline-block font-heading font-black"
                    >
                      {signedVal}
                    </span>
                    {netParts[1] ?? ""}
                  </span>
                );
              })()}
            </div>

            <div className="grid grid-cols-2">
              {/* Your Differentials Column */}
              <div className="min-w-0 border-e border-slate-100">
                <div className="flex items-center justify-between gap-1 border-b border-slate-100 bg-pitch-soft/55 px-2.5 py-1.5 text-[length:var(--text-live-micro)] font-extrabold text-navy">
                  <span className="truncate">{copy.rivalYourDiffsHeading}</span>
                  <span
                    dir="ltr"
                    className="font-heading font-black text-pitch-strong tabular-nums"
                  >
                    +{cmp.yourDiffSum}
                  </span>
                </div>
                {cmp.yourDiffs.length === 0 ? (
                  <p className="px-2 py-5 text-center text-[length:var(--text-live-micro)] text-slate-400">
                    {copy.rivalNoDiffs}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {cmp.yourDiffs.map((item) => (
                      <CompactDiffRow
                        key={item.player.id}
                        item={item}
                        side="yours"
                        copy={copy}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Rival's Differentials Column */}
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-1 border-b border-slate-100 bg-danger/8 px-2.5 py-1.5 text-[length:var(--text-live-micro)] font-extrabold text-navy">
                  <span className="truncate">
                    {copy.rivalTheirDiffsHeading}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading font-black text-danger tabular-nums"
                  >
                    -{cmp.theirDiffSum}
                  </span>
                </div>
                {cmp.theirDiffs.length === 0 ? (
                  <p className="px-2 py-5 text-center text-[length:var(--text-live-micro)] text-slate-400">
                    {copy.rivalNoDiffs}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {cmp.theirDiffs.map((item) => (
                      <CompactDiffRow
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
          </section>

          {/* C. Compact Season Chips Matrix + GW Transfers */}
          {spyLoading ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs">
              <DoctorFplSectionLoader
                locale={locale}
                label={copy.rivalSpyLoading}
                compact
              />
            </div>
          ) : (
            <>
              <ChipsMatrixCard
                viewerName={myName}
                rivalName={rivalName}
                viewerChips={viewerSeasonChips}
                rivalChips={spyData?.seasonChips ?? null}
                copy={copy}
              />

              <section className="space-y-2">
                <div className="flex items-center gap-2 px-0.5">
                  <span
                    aria-hidden="true"
                    className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
                  />
                  <h4 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                    {copy.auditTransfersTitle}
                  </h4>
                </div>
                <div
                  className={cn(
                    "grid grid-cols-1 gap-2",
                    !docked && "sm:grid-cols-2"
                  )}
                >
                  <CompactTransfersBox
                    title={copy.rivalSpyYourTransfers}
                    receipt={viewerTransfersReceipt}
                    copy={copy}
                  />
                  {spyData ? (
                    <CompactTransfersBox
                      title={copy.rivalSpyTheirTransfers}
                      receipt={spyData.transfersReceipt}
                      copy={copy}
                    />
                  ) : null}
                </div>
              </section>
            </>
          )}
        </div>
      ) : rival.squad ? (
        /* TAB 2: Interactive Dual-Pitch View (Zero Face Overlap!) */
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setPitchOwner("rival")}
                className={cn(
                  "h-7 cursor-pointer rounded-md px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                  pitchOwner === "rival"
                    ? "bg-navy text-pitch shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.rivalPitchToggleRival}
              </button>
              <button
                type="button"
                onClick={() => setPitchOwner("yours")}
                className={cn(
                  "h-7 cursor-pointer rounded-md px-2.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                  pitchOwner === "yours"
                    ? "bg-navy text-pitch shadow-2xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.rivalPitchToggleYours}
              </button>
            </div>

            {cmp ? (
              <div className="flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-bold text-slate-600 tabular-nums">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 rounded-full",
                    pitchOwner === "rival" ? "bg-danger" : "bg-pitch-strong"
                  )}
                />
                <span>
                  {format(copy.rivalPitchLegendCounts, {
                    diff: activePitchDiffCount,
                    shared: cmp.sharedCount,
                  })}
                </span>
              </div>
            ) : null}
          </div>

          <LivePitchView
            squad={pitchOwner === "rival" ? rival.squad : viewerSquad}
            rivalHighlightByElement={
              pitchOwner === "rival"
                ? cmp?.rivalHighlights
                : cmp?.viewerHighlights
            }
            locale={locale}
            compactHeader
          />
        </div>
      ) : null}
    </div>
  );
});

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
              <DialogTitle className="flex items-center gap-1.5 font-sans text-sm font-extrabold text-navy sm:text-base">
                <Swords
                  aria-hidden="true"
                  className="size-4 shrink-0 text-pitch-strong"
                />
                <span>
                  {format(copy.rivalModalTitle, {
                    rival: rival.entryName || rival.playerName,
                  })}
                </span>
              </DialogTitle>
              <DialogDescription className="flex items-center gap-2 text-[length:var(--text-live-sub)] font-medium">
                <span>{rival.playerName}</span>
                <span
                  dir="ltr"
                  className="rounded-md bg-slate-100 px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-extrabold text-navy tabular-nums"
                >
                  #{rival.liveLeagueRank}
                </span>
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
