"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, LayoutGrid, List } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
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
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import type {
  EvaluatedSquadLive,
  LiveSquadSlot,
  PlayerFixtureBadge,
} from "@/lib/live-scoring";
import { cn } from "@/lib/utils";

function StadiumGoalSvg() {
  const netId = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 38"
      fill="none"
      className="h-8 w-full drop-shadow-sm sm:h-9"
    >
      <defs>
        <pattern
          id={netId}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 0 3 L 3 0 L 6 3 L 3 6 Z"
            className="stroke-white/35"
            strokeWidth="0.65"
          />
        </pattern>
      </defs>
      <polygon
        points="14,5 106,5 116,36 4,36"
        className="fill-navy-deep/80"
      />
      <polygon points="14,5 106,5 116,36 4,36" fill={`url(#${netId})`} />
      <path
        d="M 4 36 V 11 L 14 5 H 106 L 116 11 V 36"
        className="stroke-white"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LiveTrapezoidPitchSvg() {
  const clipId = useId();
  const bands = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 470"
      preserveAspectRatio="none"
      fill="none"
      className="pointer-events-none absolute inset-0 size-full"
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points="72,18 528,18 600,115 600,470 0,470 0,115" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {bands.map((idx) => (
          <rect
            key={idx}
            x="0"
            y={18 + idx * 57}
            width="600"
            height="58"
            className={
              idx % 2 === 0 ? "fill-turf-stripe-a" : "fill-turf-stripe-b"
            }
          />
        ))}
        <polygon
          points="74,20 526,20 598,116 598,468 2,468 2,116"
          className="stroke-white/45"
          strokeWidth="2"
        />
        <polygon
          points="192,20 408,20 434,96 166,96"
          className="stroke-white/40"
          strokeWidth="1.75"
        />
        <polygon
          points="248,20 352,20 362,50 238,50"
          className="stroke-white/40"
          strokeWidth="1.5"
        />
        <path
          d="M 252 96 Q 300 124 348 96"
          className="stroke-white/40"
          strokeWidth="1.6"
        />
        <line
          x1="14"
          y1="262"
          x2="586"
          y2="262"
          className="stroke-white/35"
          strokeWidth="1.6"
        />
        <ellipse
          cx="300"
          cy="262"
          rx="62"
          ry="28"
          className="stroke-white/35"
          strokeWidth="1.6"
        />
      </g>
    </svg>
  );
}

function posPillClass(posShort: string): string {
  switch (posShort) {
    case "GKP":
      return "pos-pill-gkp";
    case "DEF":
      return "pos-pill-def";
    case "MID":
      return "pos-pill-mid";
    case "FWD":
      return "pos-pill-fwd";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function formatFixtureMicro(
  badges: readonly PlayerFixtureBadge[],
  copy: Dictionary["live"]
): { text: string; isLive: boolean; isBlank: boolean } {
  if (badges.length === 0) {
    return { text: copy.badgeBlankGw, isLive: false, isBlank: true };
  }
  if (badges.length > 1) {
    const anyLive = badges.some((b) => b.started && !b.finished);
    const parts = badges.map((b) => {
      const venue = b.isHome ? "H" : "A";
      if (b.started) {
        return `${b.opponentShort} ${b.homeScore ?? 0}-${b.awayScore ?? 0}`;
      }
      return `${b.opponentShort}(${venue})`;
    });
    return { text: parts.join(" · "), isLive: anyLive, isBlank: false };
  }

  const b = badges[0]!;
  const venue = b.isHome ? "H" : "A";
  if (b.started) {
    const score = `${b.homeScore ?? 0}-${b.awayScore ?? 0}`;
    return {
      text: `${b.opponentShort} ${score}`,
      isLive: !b.finished,
      isBlank: false,
    };
  }
  return {
    text: `${b.opponentShort} (${venue})`,
    isLive: false,
    isBlank: false,
  };
}

function LivePitchCard({
  slot,
  copy,
  onSelect,
  benchLabel,
}: {
  slot: LiveSquadSlot;
  copy: Dictionary["live"];
  onSelect: (slot: LiveSquadSlot) => void;
  benchLabel?: string;
}) {
  const displayName = slot.player?.webName ?? "---";
  const nameTierClass =
    displayName.length > 11
      ? "text-[length:var(--text-planner-name-sm)] sm:text-[length:var(--text-pitch-name-md)]"
      : displayName.length > 8
        ? "text-[length:var(--text-planner-name-md)] sm:text-[length:var(--text-pitch-name)]"
        : "text-[length:var(--text-planner-name)] sm:text-[length:var(--text-pitch-name)]";

  const fixInfo = formatFixtureMicro(slot.fixtures, copy);
  const shownPoints = slot.isActiveScoring
    ? slot.multipliedPoints
    : slot.rawPoints;
  const hasPlayedOrLive = slot.minutes > 0 || slot.hasInPlayFixture;
  const lockedZero = slot.minutes === 0 && slot.allFixturesFinished;

  const armbandLabel =
    slot.effectiveMultiplier === 3
      ? "3×C"
      : slot.isCaptain && !slot.viceCaptainActivated && slot.effectiveMultiplier >= 2
        ? "C"
        : slot.viceCaptainActivated
          ? "VC"
          : slot.isViceCaptain
            ? "V"
            : null;

  return (
    <div className="flex flex-col items-center">
      {benchLabel ? (
        <span
          dir="ltr"
          className="mb-1 rounded-full bg-white/14 px-2 py-0.5 text-chip-gw font-bold text-white/90 tabular-nums"
        >
          {benchLabel}
        </span>
      ) : null}

      <button
        type="button"
        onClick={() => onSelect(slot)}
        className={cn(
          "group relative flex w-[var(--planner-card-mobile-w)] cursor-pointer flex-col overflow-hidden rounded-xl border bg-white/16 shadow-sm backdrop-blur-xs transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:w-[var(--planner-card-sm-w)]",
          fixInfo.isLive
            ? "border-pitch ring-1 ring-pitch/50"
            : lockedZero
              ? "border-white/20 opacity-80"
              : "border-white/35"
        )}
      >
        {/* Armband Badge */}
        {armbandLabel ? (
          <span
            dir="ltr"
            className={cn(
              "absolute start-1 top-1 z-20 inline-flex min-w-4.5 items-center justify-center rounded-full px-1 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-black shadow-xs",
              slot.effectiveMultiplier >= 2
                ? "bg-pitch text-navy-deep"
                : "bg-navy-deep/85 text-white"
            )}
          >
            {armbandLabel}
          </span>
        ) : null}

        {/* Auto-Sub In / Out Indicator */}
        {slot.wasAutoSubbedIn ? (
          <span className="absolute end-1 top-1 z-20 inline-flex items-center gap-0.5 rounded-full bg-pitch px-1 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-black text-navy-deep shadow-xs">
            <ArrowUp aria-hidden="true" className="size-2.5" />
          </span>
        ) : slot.wasAutoSubbedOut ? (
          <span className="absolute end-1 top-1 z-20 inline-flex items-center gap-0.5 rounded-full bg-danger px-1 py-0.5 text-[length:var(--text-badge-micro)] leading-none font-black text-white shadow-xs">
            <ArrowDown aria-hidden="true" className="size-2.5" />
          </span>
        ) : fixInfo.isLive ? (
          <span
            aria-label={copy.badgeLiveMatch}
            className="absolute end-1.5 top-1.5 z-20 size-2 rounded-full bg-pitch animate-live-pulse"
          />
        ) : null}

        {/* Portrait Zone */}
        <div className="relative flex h-[var(--planner-photo-mobile-h)] w-full items-end justify-center overflow-hidden pt-1 sm:h-[var(--planner-photo-sm-h)]">
          {slot.player ? (
            <PlayerImage
              code={slot.player.code}
              alt={slot.player.webName}
              size={110}
              className="planner-portrait-zoom pointer-events-none select-none"
            />
          ) : null}
        </div>

        {/* Name Bar */}
        <div
          dir="ltr"
          className="flex h-[var(--planner-name-mobile-h)] w-full items-center justify-center bg-white px-1 text-center font-bold text-navy sm:h-[var(--planner-name-sm-h)]"
        >
          <span className={cn("max-w-full truncate leading-none", nameTierClass)}>
            {displayName}
          </span>
        </div>

        {/* Points + Match Micro Strip */}
        <div
          className={cn(
            "flex flex-col items-center justify-center px-1 py-0.5 tabular-nums",
            shownPoints >= 10
              ? "bg-pitch text-navy-deep"
              : hasPlayedOrLive || lockedZero
                ? "bg-navy-deep text-white"
                : "bg-navy/90 text-white/85"
          )}
        >
          <div
            dir="ltr"
            className="flex items-center justify-center gap-1 text-[length:var(--text-pitch-stat)] leading-tight font-extrabold sm:text-xs"
          >
            <span>
              {hasPlayedOrLive || lockedZero ? shownPoints : "–"}
            </span>
            {slot.provisionalBonus > 0 && slot.isActiveScoring ? (
              <span
                className={cn(
                  "rounded px-0.5 text-[length:var(--text-badge-micro)] font-black",
                  shownPoints >= 10
                    ? "bg-navy-deep/15 text-navy-deep"
                    : "bg-pitch/20 text-pitch"
                )}
              >
                {format(copy.badgeProvBonusShort, {
                  pts: slot.provisionalBonus * slot.effectiveMultiplier,
                })}
              </span>
            ) : null}
          </div>
          <span
            dir="ltr"
            className={cn(
              "max-w-full truncate text-[length:var(--text-planner-next3-row)] leading-tight font-semibold",
              shownPoints >= 10
                ? "text-navy-deep/80"
                : fixInfo.isLive
                  ? "text-pitch"
                  : "text-white/70"
            )}
          >
            {fixInfo.text}
          </span>
        </div>
      </button>
    </div>
  );
}

export function LivePitchView({
  squad,
  locale,
  compactHeader = false,
}: {
  squad: EvaluatedSquadLive;
  locale: Locale;
  compactHeader?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;
  const pitchCopy = dictionary.home.pitch;

  const [viewMode, setViewMode] = useState<"pitch" | "list">("pitch");
  const [selectedSlot, setSelectedSlot] = useState<LiveSquadSlot | null>(null);

  const lines = useMemo(() => {
    const gkp = squad.pitchStarters.filter((s) => s.positionId === 1);
    const def = squad.pitchStarters.filter((s) => s.positionId === 2);
    const mid = squad.pitchStarters.filter((s) => s.positionId === 3);
    const fwd = squad.pitchStarters.filter((s) => s.positionId === 4);
    return { gkp, def, mid, fwd };
  }, [squad.pitchStarters]);

  const slotMap = useMemo(() => {
    const map = new Map<number, LiveSquadSlot>();
    for (const s of [...squad.pitchStarters, ...squad.benchSlots]) {
      map.set(s.element, s);
    }
    return map;
  }, [squad.pitchStarters, squad.benchSlots]);

  const activeViceSlot = squad.viceCaptainActivated
    ? [...squad.pitchStarters, ...squad.benchSlots].find(
        (s) => s.viceCaptainActivated
      ) ?? null
    : null;

  return (
    <div className="space-y-3">
      {/* Top Toolbar: Auto-Sub Notices + Pitch/List Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {squad.appliedAutoSubs.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-pitch-strong/25 bg-pitch-soft px-3 py-1.5 text-xs font-semibold text-pitch-strong">
              <ArrowUp aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{copy.autoSubNoticeTitle}:</span>
              {squad.appliedAutoSubs.map((sub, idx) => {
                const inPlayer =
                  slotMap.get(sub.elementIn)?.player?.webName ?? `#${sub.elementIn}`;
                const outPlayer =
                  slotMap.get(sub.elementOut)?.player?.webName ??
                  `#${sub.elementOut}`;
                return (
                  <span key={`${sub.elementIn}-${sub.elementOut}`} className="font-bold">
                    {idx > 0 ? " · " : ""}
                    {format(copy.autoSubSwapItem, {
                      inName: inPlayer,
                      outName: outPlayer,
                    })}
                  </span>
                );
              })}
            </div>
          ) : null}

          {activeViceSlot?.player ? (
            <div className="rounded-xl border border-sky-strong/25 bg-sky-soft px-3 py-1.5 text-xs font-semibold text-sky-strong">
              {format(copy.vicePromotedNotice, {
                name: activeViceSlot.player.webName,
              })}
            </div>
          ) : null}
        </div>

        {!compactHeader ? (
          <div className="ms-auto inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode("pitch")}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors",
                viewMode === "pitch"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <LayoutGrid aria-hidden="true" className="size-3.5" />
              <span>{copy.viewPitch}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors",
                viewMode === "list"
                  ? "bg-navy text-white shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              <List aria-hidden="true" className="size-3.5" />
              <span>{copy.viewList}</span>
            </button>
          </div>
        ) : null}
      </div>

      {viewMode === "pitch" ? (
        <div className="overflow-hidden rounded-2xl border border-navy/15 bg-dugout shadow-md">
          {/* 3D Stadium Turf */}
          <div className="relative px-1.5 pt-2 pb-4 sm:px-4 sm:pt-3 sm:pb-5">
            <LiveTrapezoidPitchSvg />

            {/* Goal + DoctorFPL LED Ad Boards */}
            <div className="relative z-10 mx-auto mb-2 flex w-[var(--planner-top-span)] items-end justify-between gap-1.5 sm:mb-3">
              <div className="flex h-5 flex-1 items-center justify-center gap-1 rounded-t-md border border-white/15 bg-navy-deep/95 px-1.5 text-[length:var(--text-badge-micro)] font-extrabold tracking-wide text-white shadow-xs sm:h-6 sm:text-chip-gw">
                <DoctorFplLogoMark className="size-3 shrink-0 sm:size-3.5" />
                <span className="truncate">{pitchCopy.adBannerBrand}</span>
              </div>
              <div className="w-[var(--planner-goal-mobile-w)] shrink-0 sm:w-[var(--pitch-goal-w)]">
                <StadiumGoalSvg />
              </div>
              <div className="flex h-5 flex-1 items-center justify-center gap-1 rounded-t-md border border-white/15 bg-navy-deep/95 px-1.5 text-[length:var(--text-badge-micro)] font-extrabold tracking-wide text-pitch shadow-xs sm:h-6 sm:text-chip-gw">
                <span className="truncate" dir="ltr">
                  {copy.domainBrand}
                </span>
              </div>
            </div>

            {/* 4 Positional Lines */}
            <div className="relative z-10 space-y-2.5 sm:space-y-3.5">
              {[lines.gkp, lines.def, lines.mid, lines.fwd].map((row, rowIdx) => (
                <div
                  key={rowIdx}
                  className="flex flex-nowrap items-center justify-around gap-1 sm:justify-evenly sm:gap-2"
                >
                  {row.map((slot) => (
                    <LivePitchCard
                      key={slot.element}
                      slot={slot}
                      copy={copy}
                      onSelect={setSelectedSlot}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Bench Dugout Tray */}
          <div className="border-t border-white/12 bg-navy-deep/95 px-2 py-3 sm:px-5 sm:py-4">
            <p className="mb-2 text-center text-chip-gw font-bold tracking-wide text-white/75">
              {squad.activeChip === "bboost"
                ? copy.benchBoostActiveHeading
                : copy.benchHeading}
            </p>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
              {squad.benchSlots.map((slot, idx) => {
                const posCode =
                  slot.player?.positionShort ?? copy.benchFallbackShort;
                const label =
                  idx === 0 && slot.positionId === 1
                    ? posCode
                    : `${idx}. ${posCode}`;
                return (
                  <LivePitchCard
                    key={slot.element}
                    slot={slot}
                    copy={copy}
                    onSelect={setSelectedSlot}
                    benchLabel={label}
                  />
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80">
                  <TableHead className="text-start">{copy.colPlayer}</TableHead>
                  <TableHead className="text-center">{copy.colFixture}</TableHead>
                  <TableHead className="text-center">{copy.colMins}</TableHead>
                  <TableHead className="text-center">{copy.colBonus}</TableHead>
                  <TableHead className="text-center">{copy.colMult}</TableHead>
                  <TableHead className="text-end">{copy.colPoints}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...squad.pitchStarters, ...squad.benchSlots].map((slot) => {
                  const fixInfo = formatFixtureMicro(slot.fixtures, copy);
                  const isBenchInactive = !slot.isActiveScoring;
                  return (
                    <TableRow
                      key={slot.element}
                      onClick={() => setSelectedSlot(slot)}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-slate-50",
                        isBenchInactive && "bg-slate-50/60 opacity-75"
                      )}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          {slot.player ? (
                            <TeamBadge
                              code={slot.player.teamCode}
                              shortName={slot.player.teamShort}
                              className="size-5.5 shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                dir="ltr"
                                className="truncate font-bold text-navy"
                              >
                                {slot.player?.webName ?? `#${slot.element}`}
                              </span>
                              {slot.player ? (
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "rounded px-1 py-0.5 text-[length:var(--text-badge-micro)] font-bold",
                                    posPillClass(slot.player.positionShort)
                                  )}
                                >
                                  {slot.player.positionShort}
                                </span>
                              ) : null}
                              {slot.wasAutoSubbedIn ? (
                                <span className="rounded bg-pitch-soft px-1 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-pitch-strong">
                                  {copy.badgeSubIn}
                                </span>
                              ) : slot.wasAutoSubbedOut ? (
                                <span className="rounded bg-danger/10 px-1 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-danger">
                                  {copy.badgeSubOut}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <span
                          dir="ltr"
                          className={cn(
                            "text-xs font-semibold tabular-nums",
                            fixInfo.isLive ? "font-bold text-pitch-strong" : "text-slate-600"
                          )}
                        >
                          {fixInfo.text}
                        </span>
                      </TableCell>
                      <TableCell className="text-center font-medium text-slate-700 tabular-nums">
                        {slot.minutes}
                      </TableCell>
                      <TableCell className="text-center text-xs tabular-nums">
                        {slot.confirmedBonus > 0 ? (
                          <span className="font-bold text-pitch-strong">
                            {format(copy.bonusConfirmedTag, {
                              pts: slot.confirmedBonus,
                            })}
                          </span>
                        ) : slot.provisionalBonus > 0 ? (
                          <span className="font-bold text-sky-strong">
                            {format(copy.bonusProvisionalTag, {
                              pts: slot.provisionalBonus,
                            })}
                          </span>
                        ) : (
                          "–"
                        )}
                      </TableCell>
                      <TableCell className="text-center font-bold text-navy tabular-nums" dir="ltr">
                        {slot.effectiveMultiplier}×
                      </TableCell>
                      <TableCell className="text-end font-extrabold text-navy tabular-nums" dir="ltr">
                        {slot.isActiveScoring ? slot.multipliedPoints : slot.rawPoints}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </div>
      )}

      {/* Player Live Points Breakdown Dialog */}
      <Dialog
        open={selectedSlot !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSlot(null);
        }}
      >
        <DialogContent className="max-w-md overflow-x-hidden">
          {selectedSlot ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  {selectedSlot.player ? (
                    <div className="relative flex size-14 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-navy-deep">
                      <PlayerImage
                        code={selectedSlot.player.code}
                        alt={selectedSlot.player.webName}
                        size={110}
                        className="size-full object-cover object-top"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 text-start">
                    <DialogTitle dir="ltr" className="truncate text-lg font-extrabold text-navy">
                      {selectedSlot.player?.webName ?? `#${selectedSlot.element}`}
                    </DialogTitle>
                    <DialogDescription className="flex items-center gap-1.5 text-xs font-semibold">
                      {selectedSlot.player ? (
                        <span dir="ltr">
                          {selectedSlot.player.teamShort} · {selectedSlot.player.positionShort}
                        </span>
                      ) : null}
                      <span>·</span>
                      <span>{copy.playerBreakdownTitle}</span>
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div className="space-y-2 py-1">
                {selectedSlot.fixtures.map((fix) => (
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
                          !fix.finished ? "text-pitch-strong" : "text-navy"
                        )}
                      >
                        {fix.homeScore ?? 0} - {fix.awayScore ?? 0}{" "}
                        {fix.finished ? `(${copy.badgeFullTime})` : `(${copy.badgeLiveMatch})`}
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

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3.5">
                  <div className="flex items-center justify-between py-2 text-xs">
                    <span className="text-muted-foreground">{copy.statMinutes}</span>
                    <span className="font-bold text-navy tabular-nums" dir="ltr">
                      {selectedSlot.minutes}&apos;
                    </span>
                  </div>
                  {selectedSlot.goals > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statGoals}</span>
                      <span className="font-bold text-pitch-strong tabular-nums" dir="ltr">
                        {selectedSlot.goals}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.assists > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statAssists}</span>
                      <span className="font-bold text-pitch-strong tabular-nums" dir="ltr">
                        {selectedSlot.assists}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.saves > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statSaves}</span>
                      <span className="font-bold text-navy tabular-nums" dir="ltr">
                        {selectedSlot.saves}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.defcon > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statDefcon}</span>
                      <span className="font-bold text-navy tabular-nums" dir="ltr">
                        {selectedSlot.defcon}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.yellowCards > 0 || selectedSlot.redCards > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statCards}</span>
                      <span className="font-bold text-danger tabular-nums" dir="ltr">
                        {selectedSlot.redCards > 0
                          ? format(copy.redCardsTag, {
                              count: selectedSlot.redCards,
                            })
                          : format(copy.yellowCardsTag, {
                              count: selectedSlot.yellowCards,
                            })}
                      </span>
                    </div>
                  ) : null}
                  {selectedSlot.confirmedBonus > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statOfficialBonus}</span>
                      <span className="font-bold text-pitch-strong tabular-nums" dir="ltr">
                        +{selectedSlot.confirmedBonus}
                      </span>
                    </div>
                  ) : selectedSlot.provisionalBonus > 0 ? (
                    <div className="flex items-center justify-between py-2 text-xs">
                      <span className="text-muted-foreground">{copy.statProvisionalBonus}</span>
                      <span className="font-bold text-sky-strong tabular-nums" dir="ltr">
                        +{selectedSlot.provisionalBonus}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between py-2 text-xs">
                    <span className="text-muted-foreground">{copy.statMultiplier}</span>
                    <span className="font-bold text-navy tabular-nums" dir="ltr">
                      {selectedSlot.effectiveMultiplier}×
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="font-bold text-navy">{copy.statTotalContribution}</span>
                    <span className="font-extrabold text-pitch-strong tabular-nums" dir="ltr">
                      {selectedSlot.isActiveScoring
                        ? selectedSlot.multipliedPoints
                        : selectedSlot.rawPoints}
                    </span>
                  </div>
                </div>

                {selectedSlot.player ? (
                  <div className="pt-1">
                    <Button asChild variant="outline" className="w-full">
                      <Link
                        href={`${localePath(locale, "/players")}?player=${selectedSlot.player.id}`}
                      >
                        {copy.openFullProfileAction}
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
