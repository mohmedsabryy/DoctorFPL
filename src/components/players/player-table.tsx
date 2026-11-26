import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { FormSparkline } from "@/components/players/form-sparkline";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { PriceValue } from "@/components/players/price-value";
import { TeamBadge } from "@/components/team-badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { PlayerBoardItem } from "@/lib/player-types";
import {
  playersHref,
  toggleSort,
  type PlayerSortKey,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Framed Pro Stats Table (Desktop `lg+` when `?view=table`).
 */

const ALIGN = {
  start: "text-start",
  center: "text-center",
  end: "text-end",
} as const;

export function PlayerTable({
  rows,
  query,
  locale,
}: {
  rows: PlayerBoardItem[];
  query: PlayersQuery;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  if (rows.length === 0) return null;

  const columns: Array<{
    key: PlayerSortKey;
    label: string;
    align: keyof typeof ALIGN;
    className?: string;
  }> = [
    {
      key: "name",
      label: copy.columns.player,
      align: "start",
      className: "ps-[var(--players-name-offset)]",
    },
    { key: "team", label: copy.columns.team, align: "start" },
    { key: "position", label: copy.columns.position, align: "center" },
    { key: "price", label: copy.columns.price, align: "end" },
    { key: "points", label: copy.columns.points, align: "end" },
    { key: "form", label: copy.columns.form, align: "end" },
    { key: "ownership", label: copy.columns.ownership, align: "end" },
    { key: "fixtures", label: copy.columns.fixtures, align: "start" },
  ];

  return (
    <div className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:block">
      <Table className="table-fixed">
        <TableCaption className="sr-only">{copy.title}</TableCaption>
        <colgroup>
          <col className="w-[26%]" />
          <col className="w-[10%]" />
          <col className="w-[7%]" />
          <col className="w-[9%]" />
          <col className="w-[8%]" />
          <col className="w-[10%]" />
          <col className="w-[8%]" />
          <col className="w-[22%]" />
        </colgroup>

        <TableHeader className="bg-navy text-white">
          <TableRow className="h-12 border-b-0 hover:bg-transparent">
            {columns.map((column) => {
              const active = query.sort === column.key;
              const ariaSort = active
                ? query.dir === "asc"
                  ? "ascending"
                  : "descending"
                : "none";

              return (
                <TableHead
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cn(
                    "h-12 px-4 font-heading text-xs font-extrabold tracking-wider uppercase",
                    ALIGN[column.align],
                    column.className
                  )}
                >
                  <Link
                    href={playersHref(
                      locale,
                      toggleSort(query, column.key)
                    )}
                    className={cn(
                      "group inline-flex items-center gap-1 whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none",
                      active
                        ? "text-pitch"
                        : "text-white/80 hover:text-white"
                    )}
                  >
                    {column.label}
                    <span
                      aria-hidden="true"
                      className="inline-flex size-3.5 items-center justify-center"
                    >
                      {active ? (
                        query.dir === "asc" ? (
                          <ArrowUp className="size-3.5 text-pitch" />
                        ) : (
                          <ArrowDown className="size-3.5 text-pitch" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 opacity-35 group-hover:opacity-80" />
                      )}
                    </span>
                  </Link>
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>

        <TableBody>
          {rows.map((row) => {
            const playerName =
              locale === "ar"
                ? (row.webNameAr ?? row.webName)
                : row.webName;
            const teamShort =
              locale === "ar"
                ? (row.team.shortNameAr ?? row.team.shortName)
                : row.team.shortName;
            const form =
              row.form === null ? notAvailable : row.form.toFixed(1);
            const ownership =
              row.selectedByPercent === null
                ? notAvailable
                : `${row.selectedByPercent.toFixed(1)}%`;

            return (
              <TableRow
                key={row.id}
                className="group relative h-[var(--players-row-height)] even:bg-muted/20 hover:bg-sky/6"
              >
                <TableCell className="px-4">
                  <div className="flex items-center gap-3">
                    <PlayerImage
                      code={row.code}
                      alt=""
                      size={40}
                      className="rounded-lg ring-1 ring-border"
                    />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          dir="auto"
                          className="block min-w-0 truncate font-bold text-navy group-hover:text-sky-strong"
                        >
                          {playerName}
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-sky-strong opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 rtl:rotate-180"
                        />
                      </div>
                      <PlayerBadges
                        kinds={row.badgeKinds}
                        availability={row.availability}
                        chanceOfPlaying={row.chanceOfPlaying}
                        locale={locale}
                        className="mt-1"
                      />
                    </div>
                  </div>
                  <Link
                    href={playersHref(locale, {
                      ...query,
                      player: row.id,
                    })}
                    scroll={false}
                    aria-label={format(copy.row.open, {
                      name: playerName,
                    })}
                    className="absolute inset-0 z-10 rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
                  />
                </TableCell>

                <TableCell className="px-4">
                  <span className="flex items-center gap-2 text-xs font-bold text-navy">
                    <TeamBadge
                      code={row.team.code}
                      shortName={teamShort}
                      className="size-5"
                    />
                    <span dir="ltr">{teamShort}</span>
                  </span>
                </TableCell>

                <TableCell className="px-4 text-center">
                  <PositionBadge
                    positionId={row.position.id}
                    label={row.position.shortName}
                  />
                </TableCell>

                <TableCell className="px-4 text-end">
                  <PriceValue
                    cost={row.nowCost}
                    change={row.costChangeEvent}
                    locale={locale}
                    className="justify-end font-semibold text-navy"
                  />
                </TableCell>

                <TableCell className="px-4 text-end">
                  <span
                    className={cn(
                      "inline-flex min-w-9 items-center justify-center rounded-lg px-2 py-0.5 font-heading text-base font-extrabold tabular-nums",
                      query.sort === "points"
                        ? "bg-pitch-soft text-pitch-strong"
                        : "bg-muted text-navy"
                    )}
                  >
                    {row.totalPoints}
                  </span>
                </TableCell>

                <TableCell className="px-4 text-end">
                  <div className="flex items-center justify-end gap-1.5">
                    <span className="font-semibold tabular-nums text-navy">
                      {form}
                    </span>
                    <FormSparkline values={row.formSpark} locale={locale} />
                  </div>
                </TableCell>

                <TableCell className="px-4 text-end font-medium tabular-nums text-muted-foreground">
                  <span dir="ltr">{ownership}</span>
                </TableCell>

                <TableCell className="px-4">
                  <FixtureStrip
                    fixtures={row.nextFixtures}
                    locale={locale}
                    limit={3}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
