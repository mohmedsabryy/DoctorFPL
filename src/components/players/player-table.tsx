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
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerBoardItem } from "@/lib/player-types";
import {
  playersHref,
  toggleSort,
  type PlayerSortKey,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * The desktop ledger.
 *
 * Fixed layout, 60px rows, one-pixel rules, no zebra and no vertical lines.
 * The header sticks under the site header; the table is a white sheet with
 * top and bottom rules, not a rounded card.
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
    <div className="hidden border-y border-border bg-card lg:block">
      <Table className="table-fixed">
        <TableCaption className="sr-only">{copy.title}</TableCaption>
        <colgroup>
          <col className="w-[34%]" />
          <col className="w-[11%]" />
          <col className="w-[6%]" />
          <col className="w-[9%]" />
          <col className="w-[7%]" />
          <col className="w-[10%]" />
          <col className="w-[8%]" />
          <col className="w-[15%]" />
        </colgroup>

        <TableHeader className="sticky top-[var(--header-height)] z-30">
          <TableRow className="h-10 hover:bg-transparent">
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
                    "h-10 px-4 text-xs font-medium",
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
                      "group inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active && "text-navy"
                    )}
                  >
                    {column.label}
                    <span
                      aria-hidden="true"
                      className="inline-flex size-3 items-center justify-center"
                    >
                      {active ? (
                        query.dir === "asc" ? (
                          <ArrowUp className="size-3" />
                        ) : (
                          <ArrowDown className="size-3" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 opacity-0 group-hover:opacity-40 group-focus-visible:opacity-40" />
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
                className="group h-[var(--players-row-height)] hover:bg-background"
              >
                <TableCell className="px-4">
                  <div className="flex items-center gap-3">
                    <PlayerImage code={row.code} alt="" size={40} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          href={playersHref(locale, {
                            ...query,
                            player: row.id,
                          })}
                          scroll={false}
                          dir="auto"
                          className="relative block min-w-0 truncate font-semibold text-navy after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-navy after:content-[''] after:transition-transform after:duration-200 group-hover:after:scale-x-100 focus-visible:after:scale-x-100 rtl:origin-right"
                        >
                          {playerName}
                        </Link>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3 shrink-0 text-muted-foreground/50 opacity-0 transition-opacity group-hover:opacity-100 rtl:rotate-180"
                        />
                      </div>
                      <PlayerBadges
                        kinds={row.badgeKinds}
                        availability={row.availability}
                        chanceOfPlaying={row.chanceOfPlaying}
                        locale={locale}
                        className="mt-0.5"
                      />
                    </div>
                  </div>
                </TableCell>

                <TableCell className="px-4">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <TeamBadge
                      code={row.team.code}
                      shortName={teamShort}
                      className="size-5"
                    />
                    <span dir="ltr">{teamShort}</span>
                  </span>
                </TableCell>

                <TableCell className="px-4 text-center text-xs text-muted-foreground">
                  <span dir="ltr">{row.position.shortName}</span>
                </TableCell>

                <TableCell className="px-4 text-end">
                  <PriceValue
                    cost={row.nowCost}
                    change={row.costChangeEvent}
                    locale={locale}
                    className="text-muted-foreground"
                  />
                </TableCell>

                <TableCell className="px-4 text-end text-sm font-semibold text-navy">
                  {row.totalPoints}
                </TableCell>

                <TableCell className="px-4 text-end">
                  <div className="flex items-center justify-end gap-1.5">
                    <span className="tabular-nums text-muted-foreground">
                      {form}
                    </span>
                    <FormSparkline
                      values={row.formSpark}
                      locale={locale}
                    />
                  </div>
                </TableCell>

                <TableCell className="px-4 text-end">
                  <span
                    dir="ltr"
                    className="text-sm text-muted-foreground"
                  >
                    {ownership}
                  </span>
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
