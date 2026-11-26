"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  MAX_SEARCH_LENGTH,
  playersHref,
  withSearch,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Search is a GET form, so it works without JavaScript and keeps the sort.
 * Submitting drops the preset (the parser defaults it to All), closes the
 * dossier, and returns to page one. `/` focuses the field when the user is not
 * already typing somewhere.
 */
export function PlayerSearch({
  locale,
  query,
  className,
}: {
  locale: Locale;
  query: PlayersQuery;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(query.q);
  const copy = getDictionary(locale).players;

  useEffect(() => {
    setValue(query.q);
  }, [query.q]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      event.preventDefault();
      inputRef.current?.focus();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <form
      action={`/${locale}/players`}
      method="get"
      role="search"
      className={cn("relative", className)}
    >
      <label htmlFor="players-search" className="sr-only">
        {copy.search.label}
      </label>

      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />

      <input
        ref={inputRef}
        id="players-search"
        name="q"
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={copy.search.placeholder}
        maxLength={MAX_SEARCH_LENGTH}
        autoComplete="off"
        enterKeyHint="search"
        className="h-11 w-full rounded-lg border border-input bg-card ps-9 pe-12 text-sm text-navy placeholder:text-muted-foreground focus-visible:border-sky-strong focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none sm:h-11"
      />

      <input type="hidden" name="sort" value={query.sort} />
      <input type="hidden" name="dir" value={query.dir} />
      {query.position !== null ? (
        <input type="hidden" name="pos" value={query.position} />
      ) : null}
      {query.team !== null ? (
        <input type="hidden" name="team" value={query.team} />
      ) : null}

      {query.q ? (
        <Link
          href={playersHref(locale, withSearch(query, ""))}
          aria-label={copy.search.clear}
          className="absolute inset-y-0 end-0 inline-flex h-full w-11 items-center justify-center rounded-e-lg text-muted-foreground transition-colors hover:bg-muted hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X aria-hidden="true" className="size-4" />
        </Link>
      ) : (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute end-2 top-1/2 hidden -translate-y-1/2 items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline-flex"
        >
          /
        </kbd>
      )}
    </form>
  );
}
