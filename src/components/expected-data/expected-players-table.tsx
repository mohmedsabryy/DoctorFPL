"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import {
  fdrChipClass,
  filterAndSortExpectedPlayers,
  resolveProbabilityTier,
} from "@/lib/expected-data-engine";
import type {
  ExpectedPlayerRow,
  ExpectedPlayerSort,
  ExpectedProbTier,
  ExpectedTeamRef,
} from "@/lib/expected-data-types";
import { cn } from "@/lib/utils";

const INITIAL_PAGE_SIZE = 40;
const PAGE_INCREMENT = 40;
const POSITION_FILTER_OPTIONS = ["ALL", "FWD", "MID", "DEF"] as const;
const ALL_POS_KEY = "ALL";
const GOAL_TIER_KIND = "goalProb" as const;
const RETURN_TIER_KIND = "returnProb" as const;

const POS_BADGE_CLASSES: Readonly<Record<string, string>> = {
  GKP: "border-pos-gkp-border bg-pos-gkp-bg text-pos-gkp-ink",
  DEF: "border-pos-def-border bg-pos-def-bg text-pos-def-ink",
  MID: "border-pos-mid-border bg-pos-mid-bg text-pos-mid-ink",
  FWD: "border-pos-fwd-border bg-pos-fwd-bg text-pos-fwd-ink",
};

function tierBarClass(tier: ExpectedProbTier): string {
  switch (tier) {
    case "elite":
      return "exp-bar-elite";
    case "strong":
      return "exp-bar-strong";
    case "mid":
      return "exp-bar-mid";
    case "low":
    default:
      return "exp-bar-low";
  }
}

function playerDisplayName(p: ExpectedPlayerRow, locale: Locale): string {
  return locale === "ar" ? p.webNameAr || p.webName : p.webName;
}

function formatPrice(nowCost: number): string {
  return `£${(nowCost / 10).toFixed(1)}m`;
}

export function ExpectedPlayersTable({
  players,
  differentials,
  activeGwId,
  playerPropsGameweekId,
  initialDifferentialsOnly = false,
  onSelectGameweek,
  onExportContextChange,
  locale,
}: {
  players: ReadonlyArray<ExpectedPlayerRow>;
  differentials: ReadonlyArray<ExpectedPlayerRow>;
  activeGwId: number;
  playerPropsGameweekId: number | null;
  initialDifferentialsOnly?: boolean;
  onSelectGameweek: (gwId: number) => void;
  onExportContextChange?: (ctx: {
    rows: ReadonlyArray<ExpectedPlayerRow>;
    sort: ExpectedPlayerSort;
    differentialsOnly: boolean;
  }) => void;
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const copy = dict.expectedData.players;
  const teamCopy = dict.expectedData.teams;
  const posLabels = dict.players.filters;

  const [search, setSearch] = useState("");
  const [position, setPosition] = useState<string>(ALL_POS_KEY);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [clubMenuOpen, setClubMenuOpen] = useState(false);
  const [clubSearch, setClubSearch] = useState("");
  const [differentialsOnly, setDifferentialsOnly] = useState(
    initialDifferentialsOnly
  );
  const [availableOnly, setAvailableOnly] = useState(true);
  const [sort, setSort] = useState<ExpectedPlayerSort>("goalProb");
  const [visibleCount, setVisibleCount] = useState(INITIAL_PAGE_SIZE);

  // Sync external Differential CTA trigger cleanly during render
  const [prevInitDiff, setPrevInitDiff] = useState(initialDifferentialsOnly);
  if (prevInitDiff !== initialDifferentialsOnly) {
    setPrevInitDiff(initialDifferentialsOnly);
    setDifferentialsOnly(initialDifferentialsOnly);
    setVisibleCount(INITIAL_PAGE_SIZE);
  }

  const clubs = useMemo(() => {
    const map = new Map<number, ExpectedTeamRef>();
    for (const p of players) {
      if (!map.has(p.team.id)) map.set(p.team.id, p.team);
    }
    return [...map.values()].sort((a, b) =>
      a.shortName.localeCompare(b.shortName)
    );
  }, [players]);

  const filteredClubs = useMemo(() => {
    const q = clubSearch.trim().toLowerCase();
    if (!q) return clubs;
    return clubs.filter((c) => {
      const locName = clubDisplayName(c, locale, dict);
      return `${c.name} ${locName} ${c.shortName}`
        .toLowerCase()
        .includes(q);
    });
  }, [clubs, clubSearch, locale, dict]);

  const selectedClub = useMemo(
    () => clubs.find((c) => c.id === teamId) ?? null,
    [clubs, teamId]
  );

  const filtered = useMemo(
    () =>
      filterAndSortExpectedPlayers(players, {
        search,
        position,
        teamId,
        differentialsOnly,
        availableOnly,
        sort,
      }),
    [players, search, position, teamId, differentialsOnly, availableOnly, sort]
  );

  const shownRows = filtered.slice(0, visibleCount);
  const remainingCount = Math.max(0, filtered.length - shownRows.length);

  useEffect(() => {
    onExportContextChange?.({
      rows: filtered,
      sort,
      differentialsOnly,
    });
  }, [filtered, sort, differentialsOnly, onExportContextChange]);
  const hasFilters =
    search.trim().length > 0 ||
    position !== ALL_POS_KEY ||
    teamId !== null ||
    differentialsOnly ||
    !availableOnly;

  if (players.length === 0) {
    return (
      <div className="exp-panel-enter exp-surface-card rounded-2xl p-8 text-center">
        <h3 className="font-heading text-lg font-extrabold text-navy-deep">
          {format(copy.propsNotOpenTitle, { gw: activeGwId })}
        </h3>
        <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
          {copy.propsNotOpenBody}
        </p>
        {playerPropsGameweekId !== null &&
        playerPropsGameweekId !== activeGwId ? (
          <button
            type="button"
            onClick={() => onSelectGameweek(playerPropsGameweekId)}
            className="btn-tactile-pitch mt-5 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-5 py-2.5 text-sm font-extrabold"
          >
            {format(copy.switchToActivePropsGw, { gw: playerPropsGameweekId })}
          </button>
        ) : null}
      </div>
    );
  }

  const posShortLabel = (short: string): string => {
    if (short === "GKP") return posLabels.gkp;
    if (short === "DEF") return posLabels.def;
    if (short === "MID") return posLabels.mid;
    if (short === "FWD") return posLabels.fwd;
    return short;
  };

  const sortOptions: Array<{ id: ExpectedPlayerSort; label: string }> = [
    { id: "goalProb", label: copy.sortGoalProb },
    { id: "returnProb", label: copy.sortReturnProb },
    { id: "assistProb", label: copy.sortAssistProb },
    { id: "xPts", label: copy.sortXpts },
    { id: "ownership", label: copy.sortOwnership },
    { id: "price", label: copy.sortPrice },
  ];

  const activeSortLabel =
    sortOptions.find((s) => s.id === sort)?.label ?? copy.sortGoalProb;

  const resetAll = () => {
    setSearch("");
    setPosition(ALL_POS_KEY);
    setTeamId(null);
    setDifferentialsOnly(false);
    setAvailableOnly(true);
    setSort("goalProb");
    setVisibleCount(INITIAL_PAGE_SIZE);
  };

  const maxGoalProb = Math.max(0.55, players[0]?.anytimeGoalProb ?? 0.55);

  return (
    <div className="exp-panel-enter space-y-4">
      {/* DoctorFPL Differentials Strip (<10% Own, Likely Starters) */}
      {differentials.length > 0 ? (
        <section
          aria-label={copy.differentialsHeading}
          className="exp-surface-card rounded-2xl p-3.5 sm:p-4"
        >
          {/* Single-Row Header: Title + Inline Pill Strictly Aligned on Opposite Sides */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-pitch-soft text-pitch-strong">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                </span>
                <h2 className="font-sans text-sm font-extrabold leading-snug text-navy-deep sm:text-base">
                  {copy.differentialsHeading}
                </h2>
              </div>
              <p className="mt-0.5 text-chip-gw leading-snug text-muted-foreground sm:text-xs">
                {copy.differentialsSub}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setDifferentialsOnly((prev) => !prev);
                setVisibleCount(INITIAL_PAGE_SIZE);
              }}
              className={cn(
                "min-h-8 shrink-0 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-extrabold whitespace-nowrap transition-all sm:min-h-9 sm:px-3",
                differentialsOnly
                  ? "border-navy bg-navy text-white shadow-xs"
                  : "border-pitch-strong/30 bg-pitch-soft text-pitch-strong hover:bg-pitch-soft/80"
              )}
            >
              {copy.differentialsFilterChip}
            </button>
          </div>

          {/* Crisp Horizontal Scroll Strip on Mobile, 5-Col Grid on Desktop */}
          <div className="ask-no-scrollbar mt-3 flex gap-2.5 overflow-x-auto pb-1 lg:grid lg:grid-cols-5 lg:overflow-visible">
            {differentials.map((diff) => {
              const goalPct = Math.round(diff.anytimeGoalProb * 100);
              const fx = diff.fixtures[0];
              return (
                <Link
                  key={diff.playerId}
                  href={localePath(
                    locale,
                    `/players?q=${encodeURIComponent(diff.webName)}`
                  )}
                  className="exp-diff-card flex w-48 shrink-0 flex-col justify-between rounded-xl p-3 lg:w-auto"
                >
                  <div className="flex items-center gap-2.5">
                    <PlayerImage
                      code={diff.code}
                      alt=""
                      size={40}
                      className="size-10 rounded-full ring-1 ring-slate-200"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-sans text-sm font-bold text-navy-deep">
                        {playerDisplayName(diff, locale)}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <TeamBadge
                          code={diff.team.code}
                          shortName={diff.team.shortName}
                          className="size-4 shrink-0"
                        />
                        {fx ? (
                          <span
                            dir="ltr"
                            className={cn(
                              "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold",
                              fdrChipClass(fx.difficulty)
                            )}
                          >
                            {fx.opponent.shortName} (
                            {fx.isHome ? teamCopy.homeShort : teamCopy.awayShort})
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2">
                    <div className="flex items-baseline gap-1">
                      <span className="font-sans text-lg font-black tabular-nums text-pitch-strong">
                        {goalPct}%
                      </span>
                      <span className="text-chip-gw font-semibold text-muted-foreground">
                        {copy.colGoal}
                      </span>
                    </div>

                    <div className="text-end font-sans text-chip-gw font-bold tabular-nums text-slate-600">
                      <div>
                        {diff.selectedByPercent.toFixed(1)}% ·{" "}
                        {formatPrice(diff.nowCost)}
                      </div>
                      {diff.xPts !== null ? (
                        <div className="text-sky-strong">
                          {diff.xPts.toFixed(1)} {copy.colXpts}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Sleek DoctorFPL Filter Bar — ZERO Native <select> Dropdowns */}
      <div className="fdr-toolbar-card rounded-2xl p-3 sm:p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Search + Position Segmented Track */}
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-muted-foreground"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(INITIAL_PAGE_SIZE);
                }}
                placeholder={copy.searchPlaceholder}
                className="min-h-10 w-full rounded-xl border border-border bg-white ps-9 pe-3 text-sm text-navy-deep placeholder:text-muted-foreground focus:border-navy focus:outline-none"
              />
            </div>

            <div className="fdr-segmented-track grid grid-cols-4 gap-1 rounded-xl p-1 sm:inline-flex">
              {POSITION_FILTER_OPTIONS.map((pos) => {
                const active = position === pos;
                return (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => {
                      setPosition(pos);
                      setVisibleCount(INITIAL_PAGE_SIZE);
                    }}
                    className={cn(
                      "min-h-8 cursor-pointer rounded-lg px-3 text-xs font-extrabold whitespace-nowrap transition-all",
                      active
                        ? "bg-navy text-white shadow-xs"
                        : "text-navy/75 hover:bg-white/80 hover:text-navy"
                    )}
                  >
                    {pos === ALL_POS_KEY
                      ? copy.allPositions
                      : posShortLabel(pos)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Radix Club Picker + Custom Radix Sort Menu + Likely Starters Toggle */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {/* Custom Club Popover Picker with Crests */}
            <PopoverPrimitive.Root
              open={clubMenuOpen}
              onOpenChange={(next) => {
                setClubMenuOpen(next);
                if (!next) setClubSearch("");
              }}
            >
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-expanded={clubMenuOpen}
                  className={cn(
                    "inline-flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 text-xs font-extrabold transition-all",
                    selectedClub
                      ? "border-navy bg-navy text-white shadow-xs"
                      : "border-border bg-white text-navy hover:bg-slate-50"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {selectedClub ? (
                      <TeamBadge
                        code={selectedClub.code}
                        shortName={selectedClub.shortName}
                        className="size-4.5 shrink-0"
                      />
                    ) : (
                      <Shield
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-navy/60"
                      />
                    )}
                    <span className="truncate">
                      {selectedClub
                        ? clubDisplayName(selectedClub, locale, dict)
                        : copy.allClubs}
                    </span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0 opacity-75 transition-transform",
                      clubMenuOpen && "rotate-180"
                    )}
                  />
                </button>
              </PopoverPrimitive.Trigger>

              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  dir={dirFor(locale)}
                  align="start"
                  sideOffset={8}
                  collisionPadding={12}
                  className="z-50 w-76 rounded-2xl border border-border bg-card p-3 text-navy shadow-xl outline-none sm:w-84"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                    <span className="text-xs font-extrabold text-navy">
                      {copy.clubPickerTitle}
                    </span>
                    {selectedClub ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTeamId(null);
                          setClubMenuOpen(false);
                          setVisibleCount(INITIAL_PAGE_SIZE);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-chip-gw font-bold text-action hover:bg-slate-200"
                      >
                        <X aria-hidden="true" className="size-3" />
                        <span>{copy.clearClub}</span>
                      </button>
                    ) : null}
                  </div>

                  <div className="relative mt-2.5">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 start-2.5 my-auto size-3.5 text-muted-foreground"
                    />
                    <input
                      type="search"
                      value={clubSearch}
                      onChange={(e) => setClubSearch(e.target.value)}
                      placeholder={copy.clubSearchPlaceholder}
                      className="min-h-8 w-full rounded-lg border border-border bg-slate-50 ps-8 pe-2.5 text-xs text-navy-deep placeholder:text-muted-foreground focus:border-navy focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="mt-2.5 grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto">
                    {filteredClubs.map((club) => {
                      const active = teamId === club.id;
                      return (
                        <button
                          key={club.id}
                          type="button"
                          onClick={() => {
                            setTeamId(active ? null : club.id);
                            setClubMenuOpen(false);
                            setVisibleCount(INITIAL_PAGE_SIZE);
                          }}
                          className={cn(
                            "flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors",
                            active
                              ? "border-navy bg-navy text-white"
                              : "border-border/70 bg-slate-50/70 text-navy hover:bg-slate-100"
                          )}
                        >
                          <TeamBadge
                            code={club.code}
                            shortName={club.shortName}
                            className="size-4.5 shrink-0"
                          />
                          <span dir="ltr" className="truncate font-sans font-bold">
                            {club.shortName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            {/* Custom Radix Sort Dropdown Menu */}
            <DropdownMenu dir={dirFor(locale)}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-white px-3 text-xs font-extrabold text-navy transition-colors hover:bg-slate-50"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <ArrowUpDown
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-navy/60"
                    />
                    <span className="truncate">{activeSortLabel}</span>
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3.5 shrink-0 opacity-70"
                  />
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-48 rounded-2xl border border-border bg-card p-1.5 shadow-xl"
              >
                {sortOptions.map((opt) => {
                  const active = sort === opt.id;
                  return (
                    <DropdownMenuItem
                      key={opt.id}
                      onSelect={() => setSort(opt.id)}
                      className={cn(
                        "flex min-h-9 items-center justify-between rounded-xl px-3 py-1.5 text-xs font-bold",
                        active && "bg-navy/6 text-navy"
                      )}
                    >
                      <span>{opt.label}</span>
                      {active ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 text-pitch-strong"
                        />
                      ) : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Likely Starters Pill */}
            <button
              type="button"
              onClick={() => {
                setAvailableOnly((prev) => !prev);
                setVisibleCount(INITIAL_PAGE_SIZE);
              }}
              className={cn(
                "min-h-10 cursor-pointer rounded-xl border px-3 text-xs font-extrabold whitespace-nowrap transition-all",
                availableOnly
                  ? "border-pitch-strong/35 bg-pitch-soft text-pitch-strong"
                  : "border-border bg-white text-slate-600 hover:bg-slate-50",
                hasFilters ? "col-span-1" : "col-span-2 sm:col-span-1"
              )}
            >
              {copy.availableOnlyToggle}
            </button>

            {hasFilters ? (
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border border-border bg-white px-3 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-100 hover:text-navy"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                <span>{copy.resetFilters}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="exp-surface-card rounded-2xl p-8 text-center text-sm text-muted-foreground">
          <p>{copy.emptySearch}</p>
          <button
            type="button"
            onClick={resetAll}
            className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-navy px-4 py-1.5 text-xs font-bold text-white"
          >
            {copy.resetFilters}
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Broadcast Table (md+) */}
          <div className="exp-surface-card hidden overflow-hidden rounded-2xl md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b border-border bg-slate-50/90 text-xs font-bold text-slate-600">
                    <th className="px-4 py-3 text-start">{copy.colPlayer}</th>
                    <th className="px-3 py-3 text-start">{copy.colFixture}</th>
                    <th className="px-3 py-3 text-start">{copy.colGoal}</th>
                    <th className="px-3 py-3 text-end">{copy.colAssist}</th>
                    <th className="px-3 py-3 text-start">{copy.colReturn}</th>
                    <th className="px-3 py-3 text-end">{copy.colXpts}</th>
                    <th className="px-3 py-3 text-end">{copy.colOwn}</th>
                    <th className="px-4 py-3 text-end">{copy.colPrice}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {shownRows.map((p) => {
                    const goalPct = Math.round(p.anytimeGoalProb * 100);
                    const assistPct =
                      p.anytimeAssistProb !== null
                        ? Math.round(p.anytimeAssistProb * 100)
                        : null;
                    const returnPct = Math.round(p.goalOrAssistProb * 100);
                    const goalBarW = Math.min(
                      100,
                      Math.max(
                        5,
                        Math.round((p.anytimeGoalProb / maxGoalProb) * 100)
                      )
                    );
                    const retBarW = Math.min(
                      100,
                      Math.max(6, Math.round(p.goalOrAssistProb * 100))
                    );
                    const goalTier = resolveProbabilityTier(
                      p.anytimeGoalProb,
                      GOAL_TIER_KIND
                    );
                    const retTier = resolveProbabilityTier(
                      p.goalOrAssistProb,
                      RETURN_TIER_KIND
                    );

                    return (
                      <tr
                        key={p.playerId}
                        className="transition-colors hover:bg-slate-50/85"
                      >
                        <td className="px-4 py-2.5">
                          <Link
                            href={localePath(
                              locale,
                              `/players?q=${encodeURIComponent(p.webName)}`
                            )}
                            className="group flex items-center gap-3"
                          >
                            <PlayerImage
                              code={p.code}
                              alt=""
                              size={40}
                              className="size-9 rounded-full ring-1 ring-slate-200"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-sans text-sm font-bold text-navy-deep group-hover:text-sky-strong">
                                  {playerDisplayName(p, locale)}
                                </span>
                                {p.status === "d" &&
                                p.chanceOfPlaying !== null ? (
                                  <span className="rounded bg-status-doubtful/30 px-1.5 py-0.5 text-chip-gw font-bold tabular-nums text-gold-strong">
                                    {format(copy.doubtfulBadge, {
                                      pct: p.chanceOfPlaying,
                                    })}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <TeamBadge
                                  code={p.team.code}
                                  shortName={p.team.shortName}
                                  className="size-4"
                                />
                                <span dir="ltr" className="font-sans font-bold">
                                  {p.team.shortName}
                                </span>
                                <span
                                  className={cn(
                                    "rounded border px-1.5 py-0 text-chip-gw font-bold",
                                    POS_BADGE_CLASSES[p.positionShort]
                                  )}
                                >
                                  {posShortLabel(p.positionShort)}
                                </span>
                              </div>
                            </div>
                          </Link>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {p.fixtures.map((fx) => (
                              <span
                                key={fx.fixtureId}
                                dir="ltr"
                                className={cn(
                                  "shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-sans text-xs font-extrabold",
                                  fdrChipClass(fx.difficulty)
                                )}
                              >
                                {fx.opponent.shortName} (
                                {fx.isHome
                                  ? teamCopy.homeShort
                                  : teamCopy.awayShort}
                                )
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="w-36 px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-10 font-sans text-sm font-black tabular-nums text-navy-deep">
                              {goalPct}%
                            </span>
                            <div className="exp-mini-track flex-1">
                              <div
                                className={cn(
                                  "exp-bar-fill",
                                  tierBarClass(goalTier)
                                )}
                                style={{ width: `${goalBarW}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-end font-sans text-sm font-bold tabular-nums text-slate-700">
                          {assistPct !== null
                            ? `${assistPct}%`
                            : dict.common.notAvailable}
                        </td>

                        <td className="w-36 px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-10 font-sans text-sm font-extrabold tabular-nums text-navy-deep">
                              {returnPct}%
                            </span>
                            <div className="exp-mini-track flex-1">
                              <div
                                className={cn(
                                  "exp-bar-fill",
                                  tierBarClass(retTier)
                                )}
                                style={{ width: `${retBarW}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-end font-sans text-sm font-black tabular-nums text-sky-strong">
                          {p.xPts !== null
                            ? p.xPts.toFixed(1)
                            : dict.common.notAvailable}
                        </td>

                        <td className="px-3 py-2.5 text-end font-sans text-xs font-bold tabular-nums text-slate-600">
                          <span
                            className={cn(
                              p.isDifferential &&
                                "rounded-full bg-pitch-soft px-2 py-0.5 text-pitch-strong"
                            )}
                          >
                            {p.selectedByPercent.toFixed(1)}%
                          </span>
                        </td>

                        <td className="px-4 py-2.5 text-end font-sans text-xs font-extrabold tabular-nums text-navy-deep">
                          {formatPrice(p.nowCost)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sleek Mobile Player Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {shownRows.map((p) => {
              const goalPct = Math.round(p.anytimeGoalProb * 100);
              const assistPct =
                p.anytimeAssistProb !== null
                  ? Math.round(p.anytimeAssistProb * 100)
                  : null;
              const returnPct = Math.round(p.goalOrAssistProb * 100);
              const goalBarW = Math.min(
                100,
                Math.max(6, Math.round((p.anytimeGoalProb / maxGoalProb) * 100))
              );
              const goalTier = resolveProbabilityTier(
                p.anytimeGoalProb,
                GOAL_TIER_KIND
              );

              return (
                <Link
                  key={p.playerId}
                  href={localePath(
                    locale,
                    `/players?q=${encodeURIComponent(p.webName)}`
                  )}
                  className="exp-surface-card block rounded-2xl p-3.5"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PlayerImage
                        code={p.code}
                        alt=""
                        size={40}
                        className="size-10 rounded-full ring-1 ring-slate-200"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-sans text-sm font-bold text-navy-deep">
                            {playerDisplayName(p, locale)}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded border px-1.5 py-0 text-chip-gw font-bold",
                              POS_BADGE_CLASSES[p.positionShort]
                            )}
                          >
                            {posShortLabel(p.positionShort)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <TeamBadge
                            code={p.team.code}
                            shortName={p.team.shortName}
                            className="size-4 shrink-0"
                          />
                          <span
                            dir="ltr"
                            className="font-sans text-xs font-bold text-slate-600"
                          >
                            {p.team.shortName}
                          </span>
                          {p.fixtures[0] ? (
                            <span
                              dir="ltr"
                              className={cn(
                                "shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-sans text-chip-gw font-extrabold",
                                fdrChipClass(p.fixtures[0].difficulty)
                              )}
                            >
                              {p.fixtures[0].opponent.shortName} (
                              {p.fixtures[0].isHome
                                ? teamCopy.homeShort
                                : teamCopy.awayShort}
                              )
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-end font-sans tabular-nums">
                      <div className="text-base font-black text-pitch-strong">
                        {goalPct}%
                      </div>
                      <div className="text-chip-gw font-bold text-muted-foreground">
                        {formatPrice(p.nowCost)}
                      </div>
                    </div>
                  </div>

                  <div className="exp-mini-track mt-2.5">
                    <div
                      className={cn("exp-bar-fill", tierBarClass(goalTier))}
                      style={{ width: `${goalBarW}%` }}
                    />
                  </div>

                  <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center text-xs tabular-nums">
                    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
                      <div className="text-chip-gw text-muted-foreground">
                        {copy.colAssist}
                      </div>
                      <div className="font-sans font-extrabold text-navy-deep">
                        {assistPct !== null
                          ? `${assistPct}%`
                          : dict.common.notAvailable}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
                      <div className="text-chip-gw text-muted-foreground">
                        {copy.colReturn}
                      </div>
                      <div className="font-sans font-extrabold text-navy-deep">
                        {returnPct}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
                      <div className="text-chip-gw text-muted-foreground">
                        {copy.colXpts}
                      </div>
                      <div className="font-sans font-extrabold text-sky-strong">
                        {p.xPts !== null
                          ? p.xPts.toFixed(1)
                          : dict.common.notAvailable}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
                      <div className="text-chip-gw text-muted-foreground">
                        {copy.colOwn}
                      </div>
                      <div
                        className={cn(
                          "font-sans font-extrabold",
                          p.isDifferential
                            ? "text-pitch-strong"
                            : "text-navy-deep"
                        )}
                      >
                        {p.selectedByPercent.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Load More */}
          {remainingCount > 0 ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_INCREMENT)}
                className="exp-surface-card min-h-11 cursor-pointer rounded-xl px-6 py-2.5 text-xs font-extrabold text-navy transition-colors hover:bg-slate-50"
              >
                {format(copy.loadMore, { remaining: remainingCount })}
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
