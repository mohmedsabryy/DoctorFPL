"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import {
  ArrowDown,
  ArrowUp,
  LayoutGrid,
  RotateCcw,
  Table2,
} from "lucide-react";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PlayerTeamRef } from "@/lib/player-types";
import {
  clearPlayerFilters,
  PLAYER_SORT_KEYS,
  playersHref,
  toggleSort,
  withPosition,
  withTeam,
  withView,
  type PlayerSortKey,
  type PlayersQuery,
} from "@/lib/players-query";
import { cn } from "@/lib/utils";

/**
 * Scouting Control Deck:
 * - Position segmented pills
 * - Club filter
 * - Sort selector & direction toggle (shown on mobile always, and on desktop
 *   whenever `cards` view is active so card sorting is one click away)
 * - Desktop Display Mode Switcher (`Player Cards` <-> `Stats Table`)
 */
export function PlayerFilters({
  locale,
  query,
  teams,
}: {
  locale: Locale;
  query: PlayersQuery;
  teams: PlayerTeamRef[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const copy = getDictionary(locale).players;

  const positions: Array<{ id: number | null; label: string }> = [
    { id: null, label: copy.filters.allPositions },
    { id: 1, label: copy.filters.gkp },
    { id: 2, label: copy.filters.def },
    { id: 3, label: copy.filters.mid },
    { id: 4, label: copy.filters.fwd },
  ];

  const sortLabels: Record<PlayerSortKey, string> = {
    name: copy.columns.player,
    team: copy.columns.team,
    position: copy.columns.position,
    price: copy.columns.price,
    points: copy.columns.points,
    form: copy.columns.form,
    ownership: copy.columns.ownership,
    fixtures: copy.columns.fixtures,
  };

  const hasActiveFilter =
    query.position !== null ||
    query.team !== null ||
    query.q !== "" ||
    query.preset !== "all";

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={copy.filters.positionLabel}
          className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
        >
          {positions.map((pos) => {
            const active = query.position === pos.id;
            return (
              <Link
                key={pos.id ?? "all"}
                href={playersHref(locale, withPosition(query, pos.id))}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center justify-center rounded-lg px-3 text-xs font-bold transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none lg:min-h-8",
                  active
                    ? "bg-navy text-white shadow-2xs"
                    : "text-muted-foreground hover:bg-card hover:text-navy"
                )}
              >
                {pos.label}
              </Link>
            );
          })}
        </div>

        <select
          aria-label={copy.filters.teamLabel}
          disabled={pending}
          value={query.team ?? ""}
          onChange={(event) => {
            const raw = event.target.value;
            const nextTeam = raw ? Number(raw) : null;
            startTransition(() => {
              router.push(playersHref(locale, withTeam(query, nextTeam)));
            });
          }}
          className="h-10 min-w-40 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm font-semibold text-navy outline-none transition-colors hover:border-sky-strong focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60"
        >
          <option value="">{copy.filters.allTeams}</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {locale === "ar" ? (team.nameAr ?? team.name) : team.name}
            </option>
          ))}
        </select>

        {hasActiveFilter ? (
          <Link
            href={playersHref(locale, clearPlayerFilters(query))}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3 text-xs font-bold text-sky-strong transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            {copy.filters.clearAll}
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Sort Controls: always shown on mobile/tablet, and shown on desktop when Cards view is active */}
        <div
          className={cn(
            "flex flex-1 items-center gap-2 sm:flex-initial",
            query.view === "table" ? "lg:hidden" : "lg:flex"
          )}
        >
          <select
            aria-label={copy.sort.label}
            disabled={pending}
            value={query.sort}
            onChange={(event) => {
              const nextSort = event.target.value as PlayerSortKey;
              startTransition(() => {
                router.push(playersHref(locale, toggleSort(query, nextSort)));
              });
            }}
            className="h-10 flex-1 cursor-pointer rounded-xl border border-input bg-card px-3 text-xs font-bold text-navy outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 sm:min-w-32"
          >
            {PLAYER_SORT_KEYS.map((key) => (
              <option key={key} value={key}>
                {sortLabels[key]}
              </option>
            ))}
          </select>

          <Link
            href={playersHref(locale, toggleSort(query, query.sort))}
            aria-label={copy.sort.direction}
            className="inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-3 text-xs font-bold text-navy transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {query.dir === "asc" ? (
              <ArrowUp aria-hidden="true" className="size-3.5 text-sky-strong" />
            ) : (
              <ArrowDown aria-hidden="true" className="size-3.5 text-sky-strong" />
            )}
            <span className="hidden sm:inline">
              {query.dir === "asc" ? copy.sort.lowToHigh : copy.sort.highToLow}
            </span>
          </Link>
        </div>

        {/* Desktop Display Mode Switcher (Cards Grid <-> Pro Stats Table) */}
        <div
          role="group"
          aria-label={copy.view.label}
          className="hidden items-center gap-1 rounded-xl border border-border bg-muted/60 p-1 lg:flex"
        >
          <Link
            href={playersHref(locale, withView(query, "cards"))}
            aria-current={query.view === "cards" ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              query.view === "cards"
                ? "bg-navy text-white shadow-2xs"
                : "text-muted-foreground hover:text-navy"
            )}
          >
            <LayoutGrid
              aria-hidden="true"
              className={cn(
                "size-3.5",
                query.view === "cards" ? "text-pitch" : "text-muted-foreground"
              )}
            />
            {copy.view.cards}
          </Link>

          <Link
            href={playersHref(locale, withView(query, "table"))}
            aria-current={query.view === "table" ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              query.view === "table"
                ? "bg-navy text-white shadow-2xs"
                : "text-muted-foreground hover:text-navy"
            )}
          >
            <Table2
              aria-hidden="true"
              className={cn(
                "size-3.5",
                query.view === "table" ? "text-pitch" : "text-muted-foreground"
              )}
            />
            {copy.view.table}
          </Link>
        </div>
      </div>
    </div>
  );
}
