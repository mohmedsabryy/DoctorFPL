"use client";

import { Check, Plus } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName } from "@/lib/club-name";
import { formatPlayerDisplayName } from "@/lib/player-names";
import type { PlayerBoardItem } from "@/lib/player-types";
import { cn } from "@/lib/utils";

/**
 * Broadcast Studio Player Cards Grid.
 *
 * High-res `500x500` studio cutouts, strict vertical symmetry, pure official
 * FPL injury/doubt flags only when present, position-smart 3rd metric, and
 * Official FPL rectangular `Next 3` tiles.
 */
export function PlayerCards({
  rows,
  locale,
  compareIds,
  soldPlayer,
  onOpenPlayer,
  onToggleCompare,
  onCompareWithSold,
}: {
  rows: PlayerBoardItem[];
  locale: Locale;
  compareIds: readonly number[];
  soldPlayer: PlayerBoardItem | null;
  onOpenPlayer: (playerId: number) => void;
  onToggleCompare: (playerId: number) => void;
  onCompareWithSold: (candidateId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  if (rows.length === 0) return null;

  const soldName = soldPlayer
    ? formatPlayerDisplayName(soldPlayer, locale)
    : null;

  return (
    <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {rows.map((row) => {
        const playerName = formatPlayerDisplayName(row, locale);
        const clubShort = clubCompactName(row.team, locale, dictionary);
        const isCompared = compareIds.includes(row.id);
        const form = row.form === null ? notAvailable : row.form.toFixed(1);
        const ownership =
          row.selectedByPercent === null
            ? notAvailable
            : `${row.selectedByPercent.toFixed(1)}%`;

        const thirdStat =
          row.position.id === 1
            ? {
                label: copy.columns.saves,
                value: String(row.saves ?? 0),
                highlight: false,
              }
            : row.position.id === 2
              ? {
                  label: copy.columns.defcon,
                  value: String(row.defcon ?? 0),
                  highlight: (row.defconPer90 ?? 0) >= 10,
                }
              : {
                  label: copy.columns.xgi,
                  value:
                    row.expectedGoalInvolvements !== null &&
                    row.expectedGoalInvolvements !== undefined
                      ? row.expectedGoalInvolvements.toFixed(2)
                      : notAvailable,
                  highlight: (row.xgiPer90 ?? 0) >= 0.6,
                };

        return (
          <li key={row.id} className="flex">
            <article
              className={cn(
                "group relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border bg-card shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0",
                isCompared
                  ? "border-sky-bright ring-2 ring-sky-bright/25"
                  : "border-border hover:border-sky-strong/40"
              )}
            >
              <button
                type="button"
                aria-label={format(copy.row.open, { name: playerName })}
                onClick={() => onOpenPlayer(row.id)}
                className="flex w-full flex-1 cursor-pointer flex-col text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {/* Royal Broadcast Studio Stage */}
                <div className="player-card-stage relative flex w-full flex-col justify-between px-3.5 pt-3 pb-0 text-white">
                  <div className="flex min-h-6 items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <TeamBadge
                        code={row.team.code}
                        shortName={row.team.shortName}
                        className="size-4 shrink-0"
                      />
                      <span className="truncate text-xs font-bold text-white/90">
                        {clubShort}
                      </span>
                      <PositionBadge
                        positionId={row.position.id}
                        label={row.position.shortName}
                        locale={locale}
                      />
                    </span>

                    <PlayerBadges
                      availability={row.availability}
                      chanceOfPlaying={row.chanceOfPlaying}
                      locale={locale}
                      tone="navy"
                    />
                  </div>

                  <div className="mt-2 flex items-end justify-between gap-3">
                    <div className="flex h-[var(--players-card-photo-h)] w-[var(--players-card-photo-w)] shrink-0 items-end justify-center overflow-hidden">
                      <PlayerImage
                        code={row.code}
                        alt=""
                        size={500}
                        className="size-full object-contain object-bottom transition-transform duration-200 group-hover:scale-105 motion-reduce:group-hover:scale-100"
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col items-end justify-end pb-3 text-end">
                      <span className="inline-flex items-baseline gap-1 rounded-xl bg-pitch px-2.5 py-1 text-navy shadow-xs">
                        <span className="font-heading text-xl font-extrabold leading-none tabular-nums">
                          {row.totalPoints}
                        </span>
                        <span className="text-chart-axis font-bold">
                          {copy.card.ptsLabel}
                        </span>
                      </span>

                      <p
                        dir="auto"
                        className="mt-2 w-full truncate font-sans text-base font-extrabold leading-snug text-white"
                      >
                        {playerName}
                      </p>

                      <PriceValue
                        cost={row.nowCost}
                        change={row.costChangeEvent}
                        locale={locale}
                        className="mt-0.5 text-xs font-bold text-white/80"
                      />
                    </div>
                  </div>
                </div>

                {/* Balanced 3-Column Metrics */}
                <div className="w-full px-3.5 pt-3 pb-2.5">
                  <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-muted/35 py-2 text-center rtl:divide-x-reverse">
                    <div className="flex flex-col items-center gap-0.5 px-1">
                      <span
                        dir="ltr"
                        className="font-heading text-sm font-extrabold tabular-nums text-navy"
                      >
                        {form}
                      </span>
                      <span className="text-chart-axis font-medium text-muted-foreground">
                        {copy.columns.form}
                      </span>
                    </div>

                    <div className="flex flex-col items-center gap-0.5 px-1">
                      <span
                        dir="ltr"
                        className="font-heading text-sm font-extrabold tabular-nums text-navy"
                      >
                        {ownership}
                      </span>
                      <span className="text-chart-axis font-medium text-muted-foreground">
                        {copy.columns.ownership}
                      </span>
                    </div>

                    <div className="flex flex-col items-center gap-0.5 px-1">
                      <span
                        dir="ltr"
                        className={cn(
                          "font-heading text-sm font-extrabold tabular-nums",
                          thirdStat.highlight
                            ? "text-pitch-strong"
                            : "text-navy"
                        )}
                      >
                        {thirdStat.value}
                      </span>
                      <span
                        dir="auto"
                        className="text-chart-axis font-medium text-muted-foreground"
                      >
                        {thirdStat.label}
                      </span>
                    </div>
                  </div>
                </div>
              </button>

              {/* Footer: Official FPL Next 3 + Compare */}
              <div className="flex items-center justify-between gap-2 overflow-x-auto border-t border-border/80 bg-card px-3.5 py-2.5">
                <FixtureStrip
                  fixtures={row.nextFixtures}
                  locale={locale}
                  limit={3}
                />

                {soldPlayer && soldName ? (
                  <button
                    type="button"
                    onClick={() => onCompareWithSold(row.id)}
                    className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-sky-strong/30 bg-sky/10 px-2.5 py-1 text-chart-axis font-bold text-sky-strong transition-colors hover:bg-sky/18 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <span>
                      {format(copy.replacement.compareWithSold, {
                        name: soldName,
                      })}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-pressed={isCompared}
                    onClick={() => onToggleCompare(row.id)}
                    className={cn(
                      "inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-chart-axis font-bold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      isCompared
                        ? "border-navy bg-navy text-white"
                        : "border-border bg-muted/40 text-navy hover:border-sky-strong/40 hover:bg-muted"
                    )}
                  >
                    {isCompared ? (
                      <Check
                        aria-hidden="true"
                        className="size-3 text-pitch"
                      />
                    ) : (
                      <Plus aria-hidden="true" className="size-3" />
                    )}
                    <span>
                      {isCompared ? copy.compare.selected : copy.compare.add}
                    </span>
                  </button>
                )}
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
