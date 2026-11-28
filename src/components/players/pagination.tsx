"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  PLAYER_PAGE_SIZE,
  type PlayerBoardSelection,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Clean editorial pagination (`Showing 1–50 of 674` + `Prev / Page / Next`).
 */
export function Pagination({
  selection,
  locale,
  onPageChange,
  className,
}: {
  selection: PlayerBoardSelection;
  locale: Locale;
  onPageChange: (page: number) => void;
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

  return (
    <nav
      aria-label={copy.pagination.label}
      className={cn(
        "flex flex-col gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground shadow-2xs sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <p className="font-medium tabular-nums">{range}</p>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl border border-border bg-muted/40 px-3 text-xs font-bold text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          <span>{copy.pagination.previous}</span>
        </button>

        <span className="text-xs font-bold tabular-nums text-navy sm:text-sm">
          {pageLabel}
        </span>

        <button
          type="button"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl border border-border bg-muted/40 px-3 text-xs font-bold text-navy transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span>{copy.pagination.next}</span>
          <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
        </button>
      </div>
    </nav>
  );
}
