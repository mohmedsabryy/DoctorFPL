"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search, Shield, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type { FdrTeamDto } from "@/lib/fdr-model";
import { normalizeSearchToken } from "@/lib/player-names";
import { cn } from "@/lib/utils";

/**
 * Multi-Select Premier League Club Filter Popover for `/fdr`.
 *
 * Displays crisp 3-letter Premier League club codes (`ARS`, `LIV`, `MCI`...) in
 * a compact 3-column grid across all viewports and locales while keeping full
 * Arabic + English search matching (`ارسنال` -> `ARS`).
 */
export function FdrClubFilter({
  locale,
  teams,
  selectedIds,
  onToggleClub,
  onClearClubs,
  className,
}: {
  locale: Locale;
  teams: readonly FdrTeamDto[];
  selectedIds: readonly number[];
  onToggleClub: (teamId: number) => void;
  onClearClubs: () => void;
  className?: string;
}) {
  const dictionary = getDictionary(locale);
  const enDictionary = getDictionary("en");
  const arDictionary = getDictionary("ar");
  const copy = dictionary.fdr.clubFilter;

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const hasSelection = selectedIds.length > 0;

  const sortedTeams = useMemo(
    () =>
      [...teams].sort((a, b) => a.shortName.localeCompare(b.shortName)),
    [teams]
  );

  const filteredTeams = useMemo(() => {
    const q = normalizeSearchToken(search);
    if (!q) return sortedTeams;

    return sortedTeams.filter((team) => {
      const arName = clubDisplayName(team, "ar", arDictionary);
      const enName = clubDisplayName(team, "en", enDictionary);
      const haystack = normalizeSearchToken(
        `${arName} ${enName} ${team.shortName} ${team.name}`
      );
      return haystack.includes(q);
    });
  }, [sortedTeams, search, arDictionary, enDictionary]);

  const triggerLabel = hasSelection
    ? format(copy.triggerCount, { count: selectedIds.length })
    : copy.triggerAll;

  return (
    <div
      className={cn(
        "fdr-segmented-track inline-flex items-center gap-0.5 rounded-xl p-1",
        className
      )}
    >
      <PopoverPrimitive.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            aria-expanded={open}
            className={cn(
              "inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:scale-[0.985]",
              hasSelection
                ? "fdr-pill-active-pitch"
                : "text-navy/80 hover:bg-white/80 hover:text-navy"
            )}
          >
            <Shield
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0",
                hasSelection ? "text-pitch" : "text-navy/60"
              )}
            />
            <span>{triggerLabel}</span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 opacity-75 transition-transform duration-150",
                open && "rotate-180"
              )}
            />
          </button>
        </PopoverPrimitive.Trigger>

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            dir={dirFor(locale)}
            align="center"
            sideOffset={8}
            collisionPadding={12}
            className="z-50 w-80 rounded-2xl border border-border bg-card p-3.5 text-navy shadow-xl outline-none sm:w-96"
          >
            {/* Header + Reset */}
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
              <span className="text-xs font-extrabold text-navy">
                {copy.popoverTitle}
              </span>
              {hasSelection ? (
                <button
                  type="button"
                  onClick={onClearClubs}
                  className="text-micro inline-flex cursor-pointer items-center gap-1 rounded-md bg-muted/70 px-2 py-1 font-bold text-action transition-colors hover:bg-muted focus-visible:outline-none"
                >
                  <X aria-hidden="true" className="size-3 shrink-0" />
                  <span>
                    {format(copy.clearSelection, {
                      count: selectedIds.length,
                    })}
                  </span>
                </button>
              ) : (
                <span className="text-micro font-semibold text-muted-foreground">
                  {copy.selectAll}
                </span>
              )}
            </div>

            {/* Instant Search */}
            <div className="relative mt-2.5">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 start-3 my-auto size-3.5 text-muted-foreground"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="h-9 w-full rounded-xl border border-input bg-slate-50 ps-8 pe-3 font-sans text-xs font-medium text-navy placeholder:text-muted-foreground/75 outline-none focus-visible:border-action focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>

            {/* 3-Column 3-Letter Club Code Grid */}
            {filteredTeams.length === 0 ? (
              <p className="py-6 text-center text-xs font-medium text-muted-foreground">
                {copy.noMatch}
              </p>
            ) : (
              <div className="mt-2.5 grid max-h-68 grid-cols-3 gap-1.5 overflow-y-auto p-0.5">
                {filteredTeams.map((team) => {
                  const checked = selectedSet.has(team.id);

                  return (
                    <button
                      key={team.id}
                      type="button"
                      dir="ltr"
                      aria-pressed={checked}
                      onClick={() => onToggleClub(team.id)}
                      className={cn(
                        "flex min-h-10 cursor-pointer items-center justify-between gap-1 rounded-xl border px-2 py-1.5 transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        checked
                          ? "border-navy bg-navy text-white shadow-2xs"
                          : "border-border/70 bg-slate-50/70 text-navy hover:border-slate-300 hover:bg-white"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <TeamBadge
                          code={team.code}
                          shortName={team.shortName}
                          className="size-4.5 shrink-0"
                        />
                        <span className="font-sans text-xs font-extrabold tracking-tight">
                          {team.shortName}
                        </span>
                      </span>

                      <span
                        className={cn(
                          "inline-flex size-4 shrink-0 items-center justify-center rounded-sm border transition-colors",
                          checked
                            ? "border-pitch bg-pitch text-navy-deep"
                            : "border-slate-300 bg-white"
                        )}
                      >
                        {checked ? (
                          <Check
                            aria-hidden="true"
                            className="size-3 shrink-0"
                            strokeWidth={3}
                          />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>

      {hasSelection ? (
        <button
          type="button"
          aria-label={copy.clearAria}
          title={copy.clearAria}
          onClick={onClearClubs}
          className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-navy/65 transition-colors hover:bg-white/85 hover:text-danger focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
