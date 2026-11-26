import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  PLAYER_PAGE_SIZE,
  playersHref,
  type PlayerBoardSelection,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Text pagination: a range on the start side, Prev / page / Next on the end
 * side. No boxed page numbers; the ledger stays editorial.
 */
export function Pagination({
  query,
  selection,
  locale,
  className,
}: {
  query: PlayersQuery;
  selection: PlayerBoardSelection;
  locale: Locale;
  className?: string;
}) {
  const copy = getDictionary(locale).players;
  const { page, pageCount, total } = selection;

  if (total === 0) return null;

  const from = (page - 1) * PLAYER_PAGE_SIZE + 1;
  const to = Math.min(page * PLAYER_PAGE_SIZE, total);
  const range = format(copy.pagination.range, { from, to, total });
  const pageLabel = format(copy.pagination.page, {
    page,
    pages: pageCount,
  });

  const prevHref = playersHref(locale, {
    ...query,
    page: page - 1,
    player: null,
  });
  const nextHref = playersHref(locale, {
    ...query,
    page: page + 1,
    player: null,
  });

  return (
    <nav
      aria-label={copy.pagination.label}
      className={cn(
        "flex flex-col gap-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <p>{range}</p>

      <div className="flex items-center gap-4">
        {page > 1 ? (
          <Link
            href={prevHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-navy transition-colors hover:text-sky-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronLeft
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
            {copy.pagination.previous}
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-medium text-muted-foreground/50"
          >
            <ChevronLeft
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
            {copy.pagination.previous}
          </span>
        )}

        <span className="text-sm font-medium tabular-nums text-navy">
          {pageLabel}
        </span>

        {page < pageCount ? (
          <Link
            href={nextHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-medium text-navy transition-colors hover:text-sky-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {copy.pagination.next}
            <ChevronRight
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-medium text-muted-foreground/50"
          >
            {copy.pagination.next}
            <ChevronRight
              aria-hidden="true"
              className="size-4 rtl:rotate-180"
            />
          </span>
        )}
      </div>
    </nav>
  );
}
