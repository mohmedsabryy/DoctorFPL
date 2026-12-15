"use client";

import { memo } from "react";
import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  DreamTeamMode,
  DreamTeamPlayerItem,
} from "@/lib/dream-team-types";
import { cn } from "@/lib/utils";

function buildContributionChips(
  player: DreamTeamPlayerItem,
  mode: DreamTeamMode,
  locale: Locale
): { label: string; tone: "mint" | "sky" | "gold" | "neutral" }[] {
  const copy = getDictionary(locale).dreamTeam;
  const s = player.stats;
  const chips: { label: string; tone: "mint" | "sky" | "gold" | "neutral" }[] = [];

  if (s.goals > 0) {
    chips.push({
      label: format(copy.chipGoalsShort, { n: s.goals }),
      tone: "mint",
    });
  }
  if (s.assists > 0) {
    chips.push({
      label: format(copy.chipAssistsShort, { n: s.assists }),
      tone: "sky",
    });
  }
  if (s.cleanSheets > 0 && player.positionId <= 3) {
    chips.push({
      label:
        s.cleanSheets === 1
          ? copy.chipCsShort
          : format(copy.chipCsMultiShort, { n: s.cleanSheets }),
      tone: "mint",
    });
  }
  if (player.positionId === 1 && s.saves >= 3) {
    chips.push({
      label: format(copy.chipSavesShort, { n: s.saves }),
      tone: "sky",
    });
  }
  if (mode === "gw") {
    const defconThreshold = player.positionId === 2 ? 10 : 12;
    if (player.positionId >= 2 && s.defcon >= defconThreshold) {
      chips.push({ label: copy.chipDefconShort, tone: "sky" });
    }
  }
  if (s.bonus > 0) {
    chips.push({
      label: format(copy.chipBonusShort, { n: s.bonus }),
      tone: "gold",
    });
  }
  if (chips.length === 0 && s.minutes > 0) {
    chips.push({
      label: format(copy.chipMinShort, { n: s.minutes }),
      tone: "neutral",
    });
  }

  return chips.slice(0, 4);
}

/**
 * Broadcast List View (`القائمة` / `List`) of the 11 Official FPL Dream Team
 * players with match/season contributions, Price, Ownership, and Points.
 */
export const DreamTeamList = memo(function DreamTeamList({
  locale,
  mode,
  players,
  onSelectPlayer,
}: {
  locale: Locale;
  mode: DreamTeamMode;
  players: readonly DreamTeamPlayerItem[];
  onSelectPlayer: (player: DreamTeamPlayerItem) => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.dreamTeam;

  return (
    <div className="dream-team-pitch-wrap mx-auto w-full overflow-hidden rounded-2xl border border-white/15 bg-white shadow-xl">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-start">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/90 text-micro font-extrabold tracking-wide text-slate-500 uppercase">
              <th className="py-2.5 ps-3 pe-2 text-start sm:ps-4">
                {copy.colPlayer}
              </th>
              <th className="hidden px-2 py-2.5 text-start sm:table-cell">
                {copy.colStats}
              </th>
              <th className="px-2 py-2.5 text-center">{copy.colPrice}</th>
              <th className="hidden px-2 py-2.5 text-center md:table-cell">
                {copy.colOwn}
              </th>
              <th className="py-2.5 ps-2 pe-3 text-center sm:pe-4">
                {copy.colPts}
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {players.map((player) => {
              const chips = buildContributionChips(player, mode, locale);
              const posLabel = dict.players.positions[player.positionId];

              return (
                <tr
                  key={player.id}
                  onClick={() => onSelectPlayer(player)}
                  className={cn(
                    "group cursor-pointer transition-colors hover:bg-slate-50/90",
                    player.isTopPlayer && "bg-pitch-soft/55 hover:bg-pitch-soft"
                  )}
                >
                  {/* Player Identity: Cutout + Name + Club + Position */}
                  <td className="py-2.5 ps-3 pe-2 sm:ps-4">
                    <div className="flex items-center gap-2.5">
                      <div className="relative size-10 shrink-0 overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200/80 sm:size-11">
                        <PlayerImage
                          code={player.code}
                          alt={player.webName}
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover"
                        />
                        {player.isTopPlayer ? (
                          <span
                            aria-hidden="true"
                            className="absolute end-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-studio-pl-plum ring-1 ring-pitch"
                          >
                            <svg viewBox="0 0 64 64" fill="none" className="size-3">
                              <path
                                d={DREAM_TEAM_STAR_PATH_D}
                                fill="var(--color-studio-fpl-mint)"
                              />
                            </svg>
                          </span>
                        ) : null}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="truncate text-sm font-extrabold text-navy-deep group-hover:text-action"
                          >
                            {player.webName}
                          </span>
                          {player.isTopPlayer ? (
                            <span className="inline-flex shrink-0 items-center rounded-full bg-studio-pl-plum px-1.5 py-0.5 text-chip-gw font-bold text-studio-fpl-mint">
                              {copy.topPlayerBadge}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <TeamBadge
                            code={player.team.code}
                            shortName={player.team.shortName}
                            className="size-3.5 shrink-0"
                          />
                          <span
                            dir="ltr"
                            className="text-micro font-bold text-slate-600"
                          >
                            {player.team.shortName}
                          </span>
                          <PositionBadge
                            positionId={player.positionId}
                            label={posLabel}
                            locale={locale}
                          />
                        </div>

                        {/* Compact mobile contribution pills */}
                        {chips.length > 0 ? (
                          <div className="mt-1 flex flex-wrap items-center gap-1 sm:hidden">
                            {chips.map((chip, idx) => (
                              <span
                                key={idx}
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 text-chip-gw font-bold tabular-nums",
                                  chip.tone === "mint"
                                    ? "bg-pitch-soft text-pitch-strong"
                                    : chip.tone === "sky"
                                      ? "bg-sky-soft text-sky-strong"
                                      : chip.tone === "gold"
                                        ? "bg-gold-soft text-gold-strong"
                                        : "bg-slate-100 text-slate-600"
                                )}
                              >
                                {chip.label}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  {/* Desktop Contributions */}
                  <td className="hidden px-2 py-2.5 sm:table-cell">
                    <div className="flex flex-wrap items-center gap-1">
                      {chips.map((chip, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            "rounded-md px-2 py-0.5 text-micro font-bold tabular-nums",
                            chip.tone === "mint"
                              ? "bg-pitch-soft text-pitch-strong"
                              : chip.tone === "sky"
                                ? "bg-sky-soft text-sky-strong"
                                : chip.tone === "gold"
                                  ? "bg-gold-soft text-gold-strong"
                                  : "bg-slate-100 text-slate-600"
                          )}
                        >
                          {chip.label}
                        </span>
                      ))}
                    </div>
                  </td>

                  {/* Price */}
                  <td className="px-2 py-2.5 text-center">
                    <span
                      dir="ltr"
                      className="text-xs font-bold tabular-nums text-slate-700"
                    >
                      {`£${(player.nowCost / 10).toFixed(1)}m`}
                    </span>
                  </td>

                  {/* Ownership % */}
                  <td className="hidden px-2 py-2.5 text-center md:table-cell">
                    <span
                      dir="ltr"
                      className="text-xs font-bold tabular-nums text-slate-600"
                    >
                      {`${player.selectedByPercent.toFixed(1)}%`}
                    </span>
                  </td>

                  {/* Points Pill */}
                  <td className="py-2.5 ps-2 pe-3 text-center sm:pe-4">
                    <span
                      dir="ltr"
                      className={cn(
                        "inline-flex min-w-10 items-center justify-center rounded-xl px-2.5 py-1 font-heading text-sm font-black tabular-nums",
                        player.isTopPlayer
                          ? "bg-pitch text-navy-deep shadow-xs"
                          : "bg-navy text-white"
                      )}
                    >
                      {player.points}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});
