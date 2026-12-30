"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Briefcase, Check, ChevronDown, Plus, Search, Users, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { getPlayerImage } from "@/lib/player-image";
import {
  formatPlayerDisplayName,
  normalizeSearchToken,
} from "@/lib/player-names";
import {
  formatCompactFixturePill,
  formatStudioPrice,
} from "@/lib/studio-layout";
import {
  STUDIO_MAX_PLAYERS,
  type StudioEntityKind,
  type StudioManagerItem,
  type StudioPlayerItem,
  type StudioTeamRef,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { getTeamKit } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

type SortMetric = "points" | "xpts" | "form" | "price" | "ownership";

const BATCH_SIZE = 36;

type StudioPlayerPickerProps = {
  locale: Locale;
  players: StudioPlayerItem[];
  managers: StudioManagerItem[];
  teams: StudioTeamRef[];
  selectedEntityKeys: Set<string>;
  totalSelectedCount: number;
  visualMode: StudioVisualMode;
  isSwapping: boolean;
  onSelectEntity: (entityKind: StudioEntityKind, entityId: number) => void;
  onCancelSwap?: () => void;
  /** Hide the Managers tab when picking strictly FPL squad players (Team Reveal). */
  hideManagers?: boolean;
  /** Override max selection count (defaults to `STUDIO_MAX_PLAYERS`). */
  maxSelection?: number;
  /** Optional externally suggested position filter (`0=All, 1=GKP, 2=DEF, 3=MID, 4=FWD`). */
  preferredPosition?: number | null;
  /** Optional strict whitelist of allowed FPL position IDs (e.g. `[2]` when targeting a DEF slot). */
  allowedPositions?: number[] | null;
  /** Optional validator returning a short badge label (e.g. `"3/3"`) when a player is blocked by FPL rules. */
  getPlayerBlockedTag?: (player: StudioPlayerItem) => string | null;
  /** Optional banner message shown above search (e.g. targeting a specific pitch slot). */
  targetPrompt?: string | null;
  onClearTarget?: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
};

function getSortValue(player: StudioPlayerItem, sort: SortMetric): number {
  switch (sort) {
    case "xpts":
      return player.xPtsNext ?? -1;
    case "form":
      return player.form ?? -1;
    case "price":
      return player.nowCost;
    case "ownership":
      return player.selectedByPercent ?? -1;
    case "points":
    default:
      return player.totalPoints;
  }
}

function formatSortValue(player: StudioPlayerItem, sort: SortMetric): string {
  switch (sort) {
    case "xpts":
      return player.xPtsNext !== null ? player.xPtsNext.toFixed(1) : "—";
    case "form":
      return player.form !== null ? player.form.toFixed(1) : "—";
    case "price":
      return formatStudioPrice(player.nowCost);
    case "ownership":
      return player.selectedByPercent !== null
        ? `${player.selectedByPercent.toFixed(1)}%`
        : "—";
    case "points":
    default:
      return String(player.totalPoints);
  }
}

const PlayerRowThumb = memo(function PlayerRowThumb({
  player,
  visualMode,
}: {
  player: StudioPlayerItem;
  visualMode: StudioVisualMode;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const isGk = player.positionId === 1;
  const kitSrc = getTeamKit(player.team.code, isGk);
  const photoSrc = getPlayerImage(player.code, 110);

  const src =
    visualMode === "kit" || imgFailed || !photoSrc ? kitSrc : photoSrc;

  return (
    <div className="relative flex size-10 shrink-0 items-end justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-slate-100/90">
      {src ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => {
            if (visualMode === "photo" && !imgFailed) setImgFailed(true);
          }}
          className={cn(
            "select-none object-contain",
            visualMode === "kit" || imgFailed
              ? "size-8.5 self-center"
              : "h-10 w-auto object-top"
          )}
        />
      ) : null}
    </div>
  );
});

const ManagerRowThumb = memo(function ManagerRowThumb({
  manager,
}: {
  manager: StudioManagerItem;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative flex size-10 shrink-0 items-end justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-slate-100/90">
      {manager.imageSrc && !imgFailed ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={manager.imageSrc}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-10 w-auto select-none object-contain object-top"
        />
      ) : (
        <div className="flex size-full items-center justify-center p-1.5">
          <TeamBadge
            code={manager.team.code}
            shortName={manager.team.shortName}
            className="size-7"
          />
        </div>
      )}
    </div>
  );
});

export const StudioPlayerPicker = memo(function StudioPlayerPicker({
  locale,
  players,
  managers,
  teams,
  selectedEntityKeys,
  totalSelectedCount,
  visualMode,
  isSwapping,
  onSelectEntity,
  onCancelSwap,
  hideManagers = false,
  maxSelection = STUDIO_MAX_PLAYERS,
  preferredPosition = null,
  allowedPositions = null,
  getPlayerBlockedTag,
  targetPrompt = null,
  onClearTarget,
  searchInputRef,
  className,
}: StudioPlayerPickerProps) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.studio;
  const posCopy = dictionary.players.positions;

  const [entityTab, setEntityTab] = useState<StudioEntityKind>("player");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [positionFilter, setPositionFilter] = useState<number>(
    preferredPosition ?? 0
  );
  const [teamFilter, setTeamFilter] = useState<number>(0);
  const [sortMetric, setSortMetric] = useState<SortMetric>("points");
  const [visibleLimit, setVisibleLimit] = useState(BATCH_SIZE);
  const [clubOpen, setClubOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(
    null
  );

  // When rendered inside a mobile Radix Dialog, portal dropdowns into the
  // DialogContent subtree so Radix's scroll-lock never blocks touch/wheel scrolling.
  const pickerRootRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) {
      setPortalContainer(null);
      return;
    }
    setPortalContainer(
      node.closest<HTMLElement>('[data-slot="dialog-content"]')
    );
  }, []);

  useEffect(() => {
    if (hideManagers && entityTab === "manager") {
      setEntityTab("player");
    }
  }, [hideManagers, entityTab]);

  const allowedPosKey = allowedPositions ? allowedPositions.join(",") : "";

  useEffect(() => {
    if (allowedPositions && allowedPositions.length === 1) {
      setPositionFilter(allowedPositions[0]);
      setVisibleLimit(BATCH_SIZE);
      return;
    }
    if (allowedPositions && allowedPositions.length > 1) {
      if (
        preferredPosition !== null &&
        preferredPosition !== undefined &&
        allowedPositions.includes(preferredPosition)
      ) {
        setPositionFilter(preferredPosition);
      } else {
        setPositionFilter(0);
      }
      setVisibleLimit(BATCH_SIZE);
      return;
    }
    if (preferredPosition !== null && preferredPosition !== undefined) {
      setPositionFilter(preferredPosition);
      setVisibleLimit(BATCH_SIZE);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferredPosition, allowedPosKey]);

  // Pre-build bilingual player search tokens
  const searchablePlayers = useMemo(() => {
    return players.map((p) => {
      const arName = formatPlayerDisplayName(p, "ar");
      const clubAr = clubDisplayName(p.team, "ar", dictionary);
      const clubEn = clubDisplayName(p.team, "en", dictionary);
      const haystack = normalizeSearchToken(
        `${p.webName} ${p.firstName} ${p.secondName} ${arName} ${p.team.shortName} ${clubEn} ${clubAr}`
      );
      return { player: p, haystack };
    });
  }, [players, dictionary]);

  // Pre-build bilingual manager search tokens
  const searchableManagers = useMemo(() => {
    return managers.map((m) => {
      const clubAr = clubDisplayName(m.team, "ar", dictionary);
      const clubEn = clubDisplayName(m.team, "en", dictionary);
      const haystack = normalizeSearchToken(
        `${m.displayName} ${m.fullName} ${m.nameAr} ${m.team.shortName} ${clubEn} ${clubAr}`
      );
      return { manager: m, haystack };
    });
  }, [managers, dictionary]);

  const filteredPlayers = useMemo(() => {
    const token = normalizeSearchToken(deferredQuery.trim());
    const allowedSet =
      allowedPositions && allowedPositions.length > 0
        ? new Set(allowedPositions)
        : null;
    const matches: StudioPlayerItem[] = [];

    for (const entry of searchablePlayers) {
      const p = entry.player;
      if (allowedSet && !allowedSet.has(p.positionId)) continue;
      if (positionFilter !== 0 && p.positionId !== positionFilter) continue;
      if (teamFilter !== 0 && p.team.id !== teamFilter) continue;
      if (token && !entry.haystack.includes(token)) continue;
      matches.push(p);
    }

    matches.sort((a, b) => {
      const diff = getSortValue(b, sortMetric) - getSortValue(a, sortMetric);
      if (diff !== 0) return diff;
      return b.totalPoints - a.totalPoints;
    });

    return matches;
  }, [
    searchablePlayers,
    allowedPositions,
    deferredQuery,
    positionFilter,
    teamFilter,
    sortMetric,
  ]);

  const filteredManagers = useMemo(() => {
    const token = normalizeSearchToken(deferredQuery.trim());
    if (!token) return managers;
    return searchableManagers
      .filter((entry) => entry.haystack.includes(token))
      .map((entry) => entry.manager);
  }, [managers, searchableManagers, deferredQuery]);

  const visiblePlayers = filteredPlayers.slice(0, visibleLimit);
  const hasMore = filteredPlayers.length > visibleLimit;
  const atMax = !isSwapping && !targetPrompt && totalSelectedCount >= maxSelection;

  const activeTeam = useMemo(
    () => teams.find((t) => t.id === teamFilter) ?? null,
    [teams, teamFilter]
  );

  const positionTabs = [
    { id: 0, label: copy.posAll },
    { id: 1, label: posCopy[1] },
    { id: 2, label: posCopy[2] },
    { id: 3, label: posCopy[3] },
    { id: 4, label: posCopy[4] },
  ];

  const sortOptions: { id: SortMetric; label: string }[] = [
    { id: "points", label: copy.sortPoints },
    { id: "xpts", label: copy.sortXpts },
    { id: "form", label: copy.sortForm },
    { id: "price", label: copy.sortPrice },
    { id: "ownership", label: copy.sortOwnership },
  ];

  const activeSortLabel =
    sortOptions.find((s) => s.id === sortMetric)?.label ?? copy.sortPoints;

  return (
    <div ref={pickerRootRef} className={cn("flex min-h-0 flex-col", className)}>
      {/* Swap or Targeted Slot Mode Notice */}
      {isSwapping || targetPrompt ? (
        <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-pitch/40 bg-pitch-soft px-3 py-2 text-xs font-bold text-navy-deep">
          <span>{targetPrompt ?? copy.swappingPrompt}</span>
          {onClearTarget || onCancelSwap ? (
            <button
              type="button"
              onClick={onClearTarget ?? onCancelSwap}
              className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-navy hover:bg-slate-100"
              aria-label={copy.cancelSwap}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Primary Entity Switcher: Players | Managers */}
      {!hideManagers ? (
        <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setEntityTab("player");
              setQuery("");
            }}
            className={cn(
              "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors",
              entityTab === "player"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-700 hover:text-navy"
            )}
          >
            <Users className="size-3.5" />
            <span>{copy.tabPlayers}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEntityTab("manager");
              setQuery("");
            }}
            className={cn(
              "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors",
              entityTab === "manager"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-700 hover:text-navy"
            )}
          >
            <Briefcase className="size-3.5" />
            <span>{copy.tabManagers}</span>
          </button>
        </div>
      ) : null}

      {/* Instant Bilingual Search */}
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-500"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleLimit(BATCH_SIZE);
          }}
          placeholder={
            entityTab === "manager"
              ? copy.searchManagerPlaceholder
              : copy.searchPlaceholder
          }
          className="h-9.5 w-full rounded-xl border border-slate-200 bg-slate-50 ps-9 pe-8 text-xs font-medium text-navy-deep transition-colors placeholder:text-slate-500 focus:border-navy focus:bg-white focus:outline-none"
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={copy.clearSearch}
            className="absolute top-1/2 end-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-200/70 hover:text-navy"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {/* Player-Only Position & Club/Sort Filters */}
      {entityTab === "player" ? (
        <>
          <div className="mt-2 grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1">
            {positionTabs.map((tab) => {
              const active = positionFilter === tab.id;
              const isLockedOut =
                allowedPositions !== null &&
                allowedPositions.length > 0 &&
                (tab.id === 0
                  ? allowedPositions.length === 1
                  : !allowedPositions.includes(tab.id));
              return (
                <button
                  key={tab.id}
                  type="button"
                  disabled={isLockedOut}
                  onClick={() => {
                    if (isLockedOut) return;
                    setPositionFilter(tab.id);
                    setVisibleLimit(BATCH_SIZE);
                  }}
                  className={cn(
                    "whitespace-nowrap rounded-lg py-1.5 text-center text-micro font-bold transition-colors",
                    isLockedOut
                      ? "cursor-not-allowed text-slate-400 opacity-45"
                      : active
                        ? "cursor-pointer bg-navy text-white shadow-xs"
                        : "cursor-pointer text-slate-700 hover:text-navy"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <PopoverPrimitive.Root open={clubOpen} onOpenChange={setClubOpen}>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex h-8.5 w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors",
                    activeTeam
                      ? "border-navy bg-navy/5 text-navy"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {activeTeam ? (
                      <>
                        <TeamBadge
                          code={activeTeam.code}
                          shortName={activeTeam.shortName}
                          className="size-4 shrink-0"
                        />
                        <span className="truncate">
                          {clubDisplayName(activeTeam, locale, dictionary)}
                        </span>
                      </>
                    ) : (
                      <span className="truncate">{copy.allClubs}</span>
                    )}
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
                <PopoverPrimitive.Content
                  dir={dirFor(locale)}
                  sideOffset={6}
                  collisionPadding={12}
                  align="start"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  className="z-50 max-h-64 w-56 overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setTeamFilter(0);
                      setVisibleLimit(BATCH_SIZE);
                      setClubOpen(false);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold transition-colors",
                      teamFilter === 0
                        ? "bg-navy text-white"
                        : "text-navy-deep hover:bg-slate-100"
                    )}
                  >
                    <span>{copy.allClubs}</span>
                    {teamFilter === 0 ? <Check className="size-3.5" /> : null}
                  </button>
                  <div className="mt-1 space-y-0.5">
                    {teams.map((team) => {
                      const selected = teamFilter === team.id;
                      return (
                        <button
                          key={team.id}
                          type="button"
                          onClick={() => {
                            setTeamFilter(team.id);
                            setVisibleLimit(BATCH_SIZE);
                            setClubOpen(false);
                          }}
                          className={cn(
                            "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors",
                            selected
                              ? "bg-navy text-white"
                              : "text-slate-700 hover:bg-slate-100"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <TeamBadge
                              code={team.code}
                              shortName={team.shortName}
                              className="size-4 shrink-0"
                            />
                            <span className="truncate">
                              {clubDisplayName(team, locale, dictionary)}
                            </span>
                          </span>
                          {selected ? (
                            <Check className="size-3.5 shrink-0" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            <PopoverPrimitive.Root open={sortOpen} onOpenChange={setSortOpen}>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  className="flex h-8.5 w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300"
                >
                  <span className="truncate">{activeSortLabel}</span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
                <PopoverPrimitive.Content
                  dir={dirFor(locale)}
                  sideOffset={6}
                  collisionPadding={12}
                  align="end"
                  onWheel={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  className="z-50 max-h-64 w-44 overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl"
                >
                  {sortOptions.map((opt) => {
                    const selected = sortMetric === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSortMetric(opt.id);
                          setVisibleLimit(BATCH_SIZE);
                          setSortOpen(false);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors",
                          selected
                            ? "bg-navy text-white"
                            : "text-slate-700 hover:bg-slate-100"
                        )}
                      >
                        <span>{opt.label}</span>
                        {selected ? <Check className="size-3.5" /> : null}
                      </button>
                    );
                  })}
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
          </div>
        </>
      ) : null}

      {/* Count Header */}
      <div className="mt-2.5 flex items-center justify-between border-b border-slate-200/80 pb-1.5 text-micro font-bold text-slate-500">
        <span>
          {entityTab === "manager"
            ? `${filteredManagers.length} ${copy.managersFound}`
            : `${filteredPlayers.length} ${copy.playersFound}`}
        </span>
        <span className="tabular-nums">
          {totalSelectedCount} / {maxSelection}
        </span>
      </div>

      {/* Scrollable Entity List (Players OR Managers) */}
      <div className="mt-1.5 min-h-0 flex-1 space-y-1 overflow-y-auto pe-0.5">
        {entityTab === "manager" ? (
          filteredManagers.length === 0 ? (
            <div className="py-10 text-center text-xs font-medium text-slate-500">
              {copy.noManagersMatch}
            </div>
          ) : (
            filteredManagers.map((manager) => {
              const key = `manager:${manager.id}`;
              const isAdded = selectedEntityKeys.has(key);
              const disabled = !isAdded && atMax;
              const nextFx = manager.nextFixtures[0];
              return (
                <button
                  key={manager.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectEntity("manager", manager.id)}
                  className={cn(
                    "studio-player-row-cv group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2 py-1.5 text-start transition-colors",
                    isAdded
                      ? "border-pitch/55 bg-pitch-soft/80"
                      : "border-transparent bg-slate-50/80 hover:border-slate-200 hover:bg-white",
                    disabled && "cursor-not-allowed opacity-45"
                  )}
                >
                  <ManagerRowThumb manager={manager} />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-start text-xs font-bold text-navy-deep">
                      {locale === "ar" ? manager.nameAr : manager.fullName}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-micro font-medium text-slate-500">
                      <TeamBadge
                        code={manager.team.code}
                        shortName={manager.team.shortName}
                        className="size-3.5 shrink-0"
                      />
                      <span className="truncate font-bold text-slate-700">
                        {clubDisplayName(manager.team, locale, dictionary)}
                      </span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {nextFx ? (
                      <span
                        dir="ltr"
                        className="rounded-md bg-slate-200/75 px-1.5 py-0.5 text-chip-gw font-extrabold text-navy"
                      >
                        {formatCompactFixturePill(nextFx)}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        "flex size-7 items-center justify-center rounded-lg transition-colors",
                        isAdded
                          ? "bg-pitch text-navy-deep shadow-xs"
                          : "bg-white text-navy ring-1 ring-slate-200 group-hover:bg-navy group-hover:text-white group-hover:ring-navy"
                      )}
                    >
                      {isAdded ? (
                        <Check className="size-3.5 stroke-[2.6]" />
                      ) : (
                        <Plus className="size-3.5 stroke-[2.5]" />
                      )}
                    </span>
                  </div>
                </button>
              );
            })
          )
        ) : visiblePlayers.length === 0 ? (
          <div className="py-10 text-center text-xs font-medium text-slate-500">
            {copy.noPlayersMatch}
          </div>
        ) : (
          <>
            {visiblePlayers.map((player) => {
              const key = `player:${player.id}`;
              const isAdded = selectedEntityKeys.has(key);
              const blockedTag =
                !isAdded && getPlayerBlockedTag
                  ? getPlayerBlockedTag(player)
                  : null;
              const disabled = !isAdded && !getPlayerBlockedTag && atMax;
              return (
                <button
                  key={player.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectEntity("player", player.id)}
                  className={cn(
                    "studio-player-row-cv group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2 py-1.5 text-start transition-colors",
                    isAdded
                      ? "border-pitch/55 bg-pitch-soft/80"
                      : blockedTag
                        ? "border-transparent bg-slate-50/60 opacity-55 hover:bg-slate-100/80"
                        : "border-transparent bg-slate-50/80 hover:border-slate-200 hover:bg-white",
                    disabled && "cursor-not-allowed opacity-45"
                  )}
                >
                  <PlayerRowThumb player={player} visualMode={visualMode} />

                  <div className="min-w-0 flex-1">
                    <p
                      dir="ltr"
                      className="truncate text-start text-xs font-bold text-navy-deep"
                    >
                      {player.webName}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-0.5 flex items-center gap-1 text-micro font-medium tabular-nums text-slate-500"
                    >
                      <span className="font-bold text-slate-700">
                        {player.team.shortName}
                      </span>
                      <span>{"·" /* i18n-exempt: separator */}</span>
                      <span>{formatStudioPrice(player.nowCost)}</span>
                      {player.selectedByPercent !== null ? (
                        <>
                          <span>{"·" /* i18n-exempt: separator */}</span>
                          <span>{player.selectedByPercent.toFixed(1)}%</span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-extrabold tabular-nums text-navy">
                      {formatSortValue(player, sortMetric)}
                    </span>
                    {blockedTag ? (
                      <span
                        dir="ltr"
                        className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-slate-200/90 px-1.5 text-chip-gw font-black tabular-nums text-slate-600"
                      >
                        {blockedTag}
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "flex size-7 items-center justify-center rounded-lg transition-colors",
                          isAdded
                            ? "bg-pitch text-navy-deep shadow-xs"
                            : "bg-white text-navy ring-1 ring-slate-200 group-hover:bg-navy group-hover:text-white group-hover:ring-navy"
                        )}
                      >
                        {isAdded ? (
                          <Check className="size-3.5 stroke-[2.6]" />
                        ) : (
                          <Plus className="size-3.5 stroke-[2.5]" />
                        )}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {hasMore ? (
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + BATCH_SIZE)}
                className="mt-2 w-full cursor-pointer rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-bold text-navy transition-colors hover:bg-slate-100"
              >
                {copy.loadMorePlayers}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
});
