"use client";

import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Check,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  formatPlayerClubName,
  formatPlayerDisplayName,
} from "@/lib/player-names";
import type { PlayerBoardItem } from "@/lib/player-types";
import type {
  PlayerSortKey,
  PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

type TableColumn = {
  id: string;
  sortKey: PlayerSortKey;
  label: string;
};

export function formatSetPiecesLabel(
  row: Pick<
    PlayerBoardItem,
    "penaltiesOrder" | "cornersOrder" | "freekicksOrder"
  >,
  copy: Dictionary["players"]
): string {
  const roles: string[] = [];
  if (row.penaltiesOrder === 1) roles.push(copy.tags.penaltiesFirst);
  else if (row.penaltiesOrder === 2) roles.push(copy.tags.penaltiesSecond);
  if (row.cornersOrder === 1) roles.push(copy.tags.corners);
  if (row.freekicksOrder === 1) roles.push(copy.tags.freekicks);
  return roles.length > 0 ? roles.join(" · ") : copy.tags.setPieceNone;
}

/**
 * Unified Stats Table across both Mobile & Desktop:
 * - Mobile (`< sm`): Compact typography, `32px` face-zoomed avatar, `156px`
 *   pinned Player column, and tight `px-1.5` stat cells so 3–4 stat columns
 *   (and all 3 `Next 3` tiles) are visible simultaneously while scrolling.
 * - Desktop (`lg+`): `table-fixed` across 100% container width with zero
 *   horizontal scroll; every column header and cell is centered.
 */
export function PlayerTable({
  rows,
  query,
  locale,
  compareIds,
  soldPlayer,
  onSortChange,
  onOpenPlayer,
  onToggleCompare,
  onCompareWithSold,
}: {
  rows: PlayerBoardItem[];
  query: PlayersQuery;
  locale: Locale;
  compareIds: readonly number[];
  soldPlayer: PlayerBoardItem | null;
  onSortChange: (sort: PlayerSortKey) => void;
  onOpenPlayer: (playerId: number) => void;
  onToggleCompare: (playerId: number) => void;
  onCompareWithSold: (candidateId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  if (rows.length === 0) return null;

  const statColumns: TableColumn[] = [
    { id: "price", sortKey: "price", label: copy.columns.price },
    { id: "points", sortKey: "points", label: copy.columns.points },
    { id: "goals", sortKey: "goals", label: copy.columns.goals },
    { id: "assists", sortKey: "assists", label: copy.columns.assists },
    { id: "form", sortKey: "form", label: copy.columns.form },
    { id: "ownership", sortKey: "ownership", label: copy.columns.ownership },
    { id: "defcon", sortKey: "defcon", label: copy.columns.defcon },
    { id: "xgi", sortKey: "xgi", label: copy.columns.xgi },
  ];

  const isArabic = locale === "ar";
  const soldName = soldPlayer
    ? formatPlayerDisplayName(soldPlayer, locale)
    : null;

  function renderSortHeader(label: string, sortKey: PlayerSortKey) {
    const active = query.sort === sortKey;
    return (
      <button
        type="button"
        onClick={() => onSortChange(sortKey)}
        className={cn(
          "text-chart-axis group inline-flex cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap font-sans font-extrabold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:gap-1",
          isArabic
            ? "sm:text-chart-axis lg:text-chip-name"
            : "sm:text-xs xl:text-sm",
          active ? "text-pitch" : "text-white/85 hover:text-white"
        )}
      >
        <span>{label}</span>
        {active ? (
          query.dir === "asc" ? (
            <ArrowUp
              aria-hidden="true"
              className={cn(
                "size-2.5 shrink-0 text-pitch",
                isArabic ? "lg:size-3" : "sm:size-3 lg:size-3.5"
              )}
            />
          ) : (
            <ArrowDown
              aria-hidden="true"
              className={cn(
                "size-2.5 shrink-0 text-pitch",
                isArabic ? "lg:size-3" : "sm:size-3 lg:size-3.5"
              )}
            />
          )
        ) : (
          <ArrowUpDown
            aria-hidden="true"
            className={cn(
              "size-2.5 shrink-0 opacity-35 transition-opacity group-hover:opacity-80",
              isArabic ? "lg:size-3" : "sm:size-3 lg:size-3.5"
            )}
          />
        )}
      </button>
    );
  }

  function renderStatCell(row: PlayerBoardItem, columnId: string) {
    switch (columnId) {
      case "price":
        return (
          <PriceValue
            cost={row.nowCost}
            change={row.costChangeEvent}
            locale={locale}
            className="text-chart-axis justify-center font-semibold text-navy sm:text-sm lg:text-table-cell"
          />
        );
      case "points":
        return (
          <span
            className={cn(
              "inline-flex min-w-7 items-center justify-center rounded-md px-1 py-0.5 font-heading text-xs font-extrabold tabular-nums sm:min-w-9 sm:rounded-lg sm:px-2 sm:text-base lg:min-w-10 lg:px-2.5 lg:text-lg",
              query.sort === "points"
                ? "bg-pitch-soft text-pitch-strong"
                : "bg-muted text-navy"
            )}
          >
            {row.totalPoints}
          </span>
        );
      case "goals":
        return (
          <span className="text-chart-axis font-bold tabular-nums text-navy sm:text-sm lg:text-table-cell">
            {row.goalsScored ?? 0}
          </span>
        );
      case "assists":
        return (
          <span className="text-chart-axis font-bold tabular-nums text-navy sm:text-sm lg:text-table-cell">
            {row.assists ?? 0}
          </span>
        );
      case "form":
        return (
          <span
            dir="ltr"
            className={cn(
              "text-chart-axis font-bold tabular-nums sm:text-sm lg:text-table-cell",
              (row.form ?? 0) >= 6.5 ? "text-pitch-strong" : "text-navy"
            )}
          >
            {row.form === null ? notAvailable : row.form.toFixed(1)}
          </span>
        );
      case "ownership":
        return (
          <span
            dir="ltr"
            className="text-chart-axis font-medium tabular-nums text-muted-foreground sm:text-sm lg:text-table-cell"
          >
            {row.selectedByPercent === null
              ? notAvailable
              : `${row.selectedByPercent.toFixed(1)}%`}
          </span>
        );
      case "defcon":
        return (
          <span
            className={cn(
              "text-chart-axis font-bold tabular-nums sm:text-sm lg:text-table-cell",
              query.sort === "defcon" ? "text-pitch-strong" : "text-navy"
            )}
          >
            {row.defcon ?? 0}
          </span>
        );
      case "xgi":
        return (
          <span
            dir="ltr"
            className={cn(
              "text-chart-axis font-bold tabular-nums sm:text-sm lg:text-table-cell",
              query.sort === "xgi" ? "text-pitch-strong" : "text-navy"
            )}
          >
            {row.expectedGoalInvolvements === null ||
            row.expectedGoalInvolvements === undefined
              ? notAvailable
              : row.expectedGoalInvolvements.toFixed(2)}
          </span>
        );
      default:
        return null;
    }
  }

  return (
    <div className="relative w-full max-w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <div className="relative w-full max-w-full overflow-x-auto lg:overflow-x-visible">
        <table className="w-full border-separate border-spacing-0 text-xs sm:text-sm lg:table-fixed">
          <caption className="sr-only">{copy.title}</caption>

          <colgroup className="hidden lg:table-column-group">
            <col className="w-[22%]" />
            <col className="w-[8.5%]" />
            <col className="w-[6.5%]" />
            <col className="w-[6.5%]" />
            <col className="w-[6.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[7.5%]" />
            <col className="w-[8%]" />
            <col className="w-[6.5%]" />
            <col className="w-[20.5%]" />
          </colgroup>

          <thead className="bg-navy text-white">
            <tr className="h-9 sm:h-11 lg:h-12">
              <th
                scope="col"
                className="ios-sticky-start z-10 w-[var(--players-mobile-sticky-w)] min-w-[var(--players-mobile-sticky-w)] max-w-[var(--players-mobile-sticky-w)] border-e border-white/10 bg-navy px-1.5 text-center sm:w-[var(--players-sticky-col-w)] sm:min-w-[var(--players-sticky-col-w)] sm:max-w-[var(--players-sticky-col-w)] sm:px-3 lg:static lg:w-auto lg:min-w-0 lg:max-w-none lg:border-e-0"
              >
                {renderSortHeader(copy.columns.player, "name")}
              </th>

              {statColumns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className="px-1.5 text-center whitespace-nowrap sm:px-2.5 lg:px-1.5"
                >
                  {renderSortHeader(column.label, column.sortKey)}
                </th>
              ))}

              <th
                scope="col"
                className="px-2 text-center whitespace-nowrap sm:px-2.5 lg:px-2"
              >
                {renderSortHeader(copy.columns.fixtures, "fixtures")}
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map((row) => {
              const playerName = formatPlayerDisplayName(row, locale);
              const clubShort = formatPlayerClubName(row.team, true);
              const isCompared = compareIds.includes(row.id);
              const compareLabel =
                soldPlayer && soldName
                  ? format(copy.replacement.compareWithSold, { name: soldName })
                  : format(copy.compare.toggleAria, { name: playerName });

              return (
                <tr
                  key={row.id}
                  className={cn(
                    "group h-[var(--players-mobile-row-h)] transition-colors sm:h-[var(--players-row-height)]",
                    isCompared
                      ? "bg-sky/8"
                      : "even:bg-muted/15 hover:bg-sky/5"
                  )}
                >
                  {/* Pinned Compact Player + Inline Compare Button */}
                  <td className="ios-sticky-start z-10 w-[var(--players-mobile-sticky-w)] min-w-[var(--players-mobile-sticky-w)] max-w-[var(--players-mobile-sticky-w)] border-e border-b border-border/70 bg-card px-1.5 py-1 group-last:border-b-0 group-even:bg-slate-50 group-hover:bg-slate-50 sm:w-[var(--players-sticky-col-w)] sm:min-w-[var(--players-sticky-col-w)] sm:max-w-[var(--players-sticky-col-w)] sm:px-3 sm:py-2 lg:static lg:w-auto lg:min-w-0 lg:max-w-none lg:border-e-0">
                    <div className="flex w-full items-center gap-1.5 sm:gap-2.5">
                      {/* Compare Button */}
                      <button
                        type="button"
                        aria-label={compareLabel}
                        title={compareLabel}
                        aria-pressed={soldPlayer ? undefined : isCompared}
                        onClick={() => {
                          if (soldPlayer) onCompareWithSold(row.id);
                          else onToggleCompare(row.id);
                        }}
                        className={cn(
                          "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:size-8 sm:rounded-lg",
                          soldPlayer
                            ? "border-sky-strong/35 bg-sky/10 text-sky-strong hover:bg-sky/20"
                            : isCompared
                              ? "border-pitch bg-pitch text-navy shadow-2xs"
                              : "border-border bg-muted/45 text-muted-foreground hover:border-sky-strong/50 hover:bg-sky/10 hover:text-sky-strong"
                        )}
                      >
                        {!soldPlayer && isCompared ? (
                          <Check
                            aria-hidden="true"
                            className="size-3 shrink-0 sm:size-3.5"
                            strokeWidth={2.75}
                          />
                        ) : (
                          <ArrowLeftRight
                            aria-hidden="true"
                            className="size-3 shrink-0 sm:size-3.5"
                          />
                        )}
                      </button>

                      {/* Player Avatar + Name */}
                      <button
                        type="button"
                        onClick={() => onOpenPlayer(row.id)}
                        aria-label={format(copy.row.open, { name: playerName })}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:gap-2.5 lg:gap-3"
                      >
                        <span className="size-8 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-100 shadow-2xs sm:size-11 sm:rounded-xl lg:size-12">
                          <PlayerImage
                            code={row.code}
                            alt=""
                            size={110}
                            className="player-avatar-face-zoom size-full object-cover object-top"
                          />
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1">
                            <span
                              dir="ltr"
                              className="text-chart-axis truncate font-sans font-bold leading-tight text-navy group-hover:text-sky-strong sm:text-sm lg:text-table-cell"
                            >
                              {playerName}
                            </span>
                            {row.availability ? (
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "size-1.5 shrink-0 rounded-full sm:hidden",
                                  row.availability === "doubtful"
                                    ? "bg-gold-strong"
                                    : "bg-danger"
                                )}
                              />
                            ) : null}
                            <PlayerBadges
                              availability={row.availability}
                              chanceOfPlaying={row.chanceOfPlaying}
                              locale={locale}
                              className="hidden sm:inline-flex"
                            />
                          </span>

                          <span className="text-chip-gw mt-0.5 flex items-center gap-1 text-muted-foreground sm:gap-1.5 sm:text-xs">
                            <TeamBadge
                              code={row.team.code}
                              shortName={row.team.shortName}
                              className="size-3 shrink-0 sm:size-3.5 lg:size-4"
                            />
                            <span dir="ltr" className="shrink-0 font-semibold">
                              {clubShort}
                            </span>
                            <PositionBadge
                              positionId={row.position.id}
                              label={row.position.shortName}
                              locale={locale}
                              className="text-chip-gw px-1 py-0 sm:px-1.5 sm:text-chart-axis"
                            />
                          </span>
                        </span>
                      </button>
                    </div>
                  </td>

                  {/* Centered Stat Cells */}
                  {statColumns.map((column) => (
                    <td
                      key={column.id}
                      onClick={() => onOpenPlayer(row.id)}
                      className="cursor-pointer border-b border-border/70 px-1.5 py-1.5 text-center whitespace-nowrap group-last:border-b-0 sm:px-2.5 sm:py-2 lg:px-1.5"
                    >
                      {renderStatCell(row, column.id)}
                    </td>
                  ))}

                  {/* Centered Official FPL Next 3 Tiles */}
                  <td
                    onClick={() => onOpenPlayer(row.id)}
                    className="cursor-pointer border-b border-border/70 px-1.5 py-1.5 text-center whitespace-nowrap group-last:border-b-0 sm:px-2.5 sm:py-2 lg:px-2"
                  >
                    <FixtureStrip
                      fixtures={row.nextFixtures}
                      locale={locale}
                      limit={3}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
