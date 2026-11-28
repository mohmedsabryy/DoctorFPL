"use client";

import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { MAX_SEARCH_LENGTH } from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Live instant player & club search input (`/` shortcut to focus).
 */
export function PlayerSearch({
  locale,
  value,
  onChange,
  className,
}: {
  locale: Locale;
  value: string;
  onChange: (next: string) => void;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const copy = getDictionary(locale).players;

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
    <div role="search" className={cn("relative", className)}>
      <label htmlFor="players-search" className="sr-only">
        {copy.search.label}
      </label>

      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-white/60"
      />

      <input
        ref={inputRef}
        id="players-search"
        name="q"
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={copy.search.placeholder}
        maxLength={MAX_SEARCH_LENGTH}
        autoComplete="off"
        enterKeyHint="search"
        className="h-11 w-full rounded-xl border border-white/16 bg-white/10 ps-10 pe-11 text-sm font-medium text-white placeholder:text-white/55 backdrop-blur-xs transition-colors focus-visible:border-sky-bright focus-visible:bg-white/14 focus-visible:ring-2 focus-visible:ring-sky-bright/30 focus-visible:outline-none"
      />

      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={copy.search.clear}
          className="absolute inset-y-0 end-0 inline-flex h-full w-11 cursor-pointer items-center justify-center rounded-e-xl text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 items-center rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-xs text-white/65 sm:inline-flex"
        >
          /
        </kbd>
      )}
    </div>
  );
}
