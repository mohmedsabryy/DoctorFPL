"use client";

import Link from "next/link";
import { ArrowUpRight, X } from "lucide-react";
import { DreamTeamStarBadge } from "@/components/dream-team/dream-team-badge";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  DreamTeamMode,
  DreamTeamPlayerItem,
} from "@/lib/dream-team-types";
import { cn } from "@/lib/utils";

/**
 * Crisp Player Match / Season Breakdown Modal for `/dream-team`.
 * Powered 100% by the zero-DB Dream Team payload — zero extra requests on click.
 */
export function DreamTeamPlayerDialog({
  open,
  player,
  mode,
  gameweekId,
  locale,
  onClose,
}: {
  open: boolean;
  player: DreamTeamPlayerItem | null;
  mode: DreamTeamMode;
  gameweekId: number | null;
  locale: Locale;
  onClose: () => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.dreamTeam;

  if (!player) return null;

  const s = player.stats;
  const posLabel = dict.players.positions[player.positionId];
  const breakdownHeading =
    mode === "gw" && gameweekId !== null
      ? format(copy.gwBreakdownHeading, { gw: gameweekId })
      : copy.seasonBreakdownHeading;

  const statTiles: {
    key: string;
    label: string;
    value: string;
    highlight?: boolean;
  }[] = [
    {
      key: "minutes",
      label: copy.statMinutes,
      value: `${s.minutes}'`,
    },
    {
      key: "goals",
      label: copy.statGoals,
      value: String(s.goals),
      highlight: s.goals > 0,
    },
    {
      key: "assists",
      label: copy.statAssists,
      value: String(s.assists),
      highlight: s.assists > 0,
    },
    ...(player.positionId === 1
      ? [
          {
            key: "saves",
            label: copy.statSaves,
            value: String(s.saves),
            highlight: s.saves >= 3,
          },
        ]
      : [
          {
            key: "defcon",
            label: copy.statDefcon,
            value: String(s.defcon),
            highlight:
              mode === "gw" &&
              s.defcon >= (player.positionId === 2 ? 10 : 12),
          },
        ]),
    {
      key: "cs",
      label: copy.statCleanSheet,
      value: String(s.cleanSheets),
      highlight: s.cleanSheets > 0 && player.positionId <= 3,
    },
    {
      key: "bonus",
      label: copy.statBonus,
      value: s.bonus > 0 ? `+${s.bonus}` : "0",
      highlight: s.bonus > 0,
    },
    {
      key: "bps",
      label: copy.statBps,
      value: String(s.bps),
    },
    {
      key: "xg_xa",
      label: `${copy.statXg} / ${copy.statXa}`,
      value: `${s.expectedGoals.toFixed(2)} / ${s.expectedAssists.toFixed(2)}`,
    },
  ];

  const playersHubHref = `${localePath(locale, "/players")}?q=${encodeURIComponent(
    player.webName
  )}`;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        dir={dirFor(locale)}
        showCloseButton={false}
        className="dream-team-modal-max-w grid-cols-1 gap-0 overflow-hidden overflow-x-hidden border-0 p-0 shadow-2xl"
      >
        <DialogTitle className="sr-only">{player.webName}</DialogTitle>
        <DialogDescription className="sr-only">
          {breakdownHeading}
        </DialogDescription>

        {/* DoctorFPL Royal Broadcast Navy Header */}
        <div className="dream-team-spotlight-card relative px-4 pt-4 pb-3.5 text-white">
          <DialogClose asChild>
            <button
              type="button"
              aria-label={copy.closeDialog}
              className="absolute end-3 top-3 z-20 flex size-8 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white/85 transition-colors hover:bg-white/22 hover:text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
            >
              <X className="size-4" />
            </button>
          </DialogClose>

          <div className="flex items-end gap-3.5 pe-8">
            <div className="dream-team-star-pedestal relative size-22 shrink-0 overflow-hidden rounded-2xl">
              <PlayerImage
                code={player.code}
                alt={player.webName}
                size={500}
                className="size-full object-cover object-top"
              />
            </div>

            <div className="min-w-0 flex-1 pb-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <TeamBadge
                  code={player.team.code}
                  shortName={player.team.shortName}
                  className="size-4.5 shrink-0"
                />
                <span
                  dir="ltr"
                  className="text-xs font-extrabold text-white/80"
                >
                  {player.team.name}
                </span>
                <PositionBadge
                  positionId={player.positionId}
                  label={posLabel}
                  locale={locale}
                />
              </div>

              <h3
                dir="ltr"
                className="mt-1 truncate font-heading text-xl font-black leading-tight text-white"
              >
                {player.webName}
              </h3>

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  dir="ltr"
                  className={cn(
                    "inline-flex items-center gap-1 rounded-xl px-2.5 py-1 font-heading text-sm font-black tabular-nums",
                    player.isTopPlayer
                      ? "bg-pitch text-navy-deep"
                      : "bg-white/15 text-white"
                  )}
                >
                  {format(copy.ptsUnit, { pts: player.points })}
                </span>

                {player.isTopPlayer ? (
                  <span className="inline-flex items-center gap-1 rounded-xl border border-dream-star-fill/40 bg-navy-deep px-2 py-1 text-micro font-bold text-dream-star-fill">
                    <DreamTeamStarBadge
                      showOuterRing={false}
                      className="size-3.5"
                    />
                    <span>
                      {mode === "gw"
                        ? copy.playerOfWeekLabel
                        : copy.playerOfSeasonLabel}
                    </span>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* 3 Compact Meta KPIs: Price · Own % · Dream Team Appearances */}
          <div className="mt-3.5 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-white/12 bg-white/8 px-2.5 py-2 text-center">
              <span className="block text-chip-gw font-semibold text-white/70">
                {copy.colPrice}
              </span>
              <span
                dir="ltr"
                className="mt-0.5 block font-heading text-sm font-black tabular-nums text-white"
              >
                {`£${(player.nowCost / 10).toFixed(1)}m`}
              </span>
            </div>

            <div className="rounded-xl border border-white/12 bg-white/8 px-2.5 py-2 text-center">
              <span className="block text-chip-gw font-semibold text-white/70">
                {copy.colOwn}
              </span>
              <span
                dir="ltr"
                className="mt-0.5 block font-heading text-sm font-black tabular-nums text-white"
              >
                {`${player.selectedByPercent.toFixed(1)}%`}
              </span>
            </div>

            <div className="rounded-xl border border-white/12 bg-white/8 px-2.5 py-2 text-center">
              <span className="block text-chip-gw font-semibold text-white/70">
                {copy.statTotwCount}
              </span>
              <span
                dir="ltr"
                className="mt-0.5 block font-heading text-sm font-black tabular-nums text-pitch"
              >
                {format(copy.appearancesValue, {
                  count: player.dreamteamCount,
                })}
              </span>
            </div>
          </div>
        </div>

        {/* Stat Receipt Body */}
        <div className="bg-white p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-navy-deep">
              {breakdownHeading}
            </h4>
            {mode === "gw" ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600 tabular-nums">
                {`${copy.statSeasonPts}: ${player.totalSeasonPoints}`}
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-4 gap-2">
            {statTiles.map((tile) => (
              <div
                key={tile.key}
                className={cn(
                  "rounded-xl border px-2 py-2 text-center",
                  tile.highlight
                    ? "border-pitch/40 bg-pitch-soft/60"
                    : "border-slate-200/80 bg-slate-50/75"
                )}
              >
                <span className="block truncate text-chip-gw font-bold text-slate-500">
                  {tile.label}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "mt-0.5 block font-heading text-sm font-black tabular-nums",
                    tile.highlight ? "text-pitch-strong" : "text-navy-deep"
                  )}
                >
                  {tile.value}
                </span>
              </div>
            ))}
          </div>

          <Link
            href={playersHubHref}
            onClick={onClose}
            className="btn-tactile-navy mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-extrabold text-white"
          >
            <span>{copy.viewInPlayersHub}</span>
            <ArrowUpRight className="size-4 rtl:-scale-x-100" />
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}
