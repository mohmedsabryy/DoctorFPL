"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import dynamic from "next/dynamic";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  Check,
  ChevronDown,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useIsDesktop } from "@/hooks/use-media-query";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  InjuriesBoardData,
  InjuryPlayerItem,
  ManagerSquadInjuryLink,
} from "@/lib/injuries-types";
import { normalizeSearchToken } from "@/lib/player-names";
import type { PlayerBoardItem, PlayerHistoryItem } from "@/lib/player-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { cn } from "@/lib/utils";
import {
  formatNewsAgeLabel,
  parseInjuryDetails,
  resolveRiskPill,
  resolveStatusChip,
} from "./injury-helpers";
import { InjuryReplacementDialog } from "./injury-replacement-dialog";
import { InjuriesMyTeamDialog } from "./my-squad-risk-strip";
import {
  DualRefereeCardsIcon,
  RedCardIcon,
  YellowCardMeter,
} from "./referee-card-icons";
import { TightropeSpotlight } from "./tightrope-spotlight";

const PlayerDialog = dynamic(
  () =>
    import("@/components/players/player-dialog").then((m) => m.PlayerDialog),
  { ssr: false }
);

const PlayerCompareDialog = dynamic(
  () =>
    import("@/components/players/player-compare-dialog").then(
      (m) => m.PlayerCompareDialog
    ),
  { ssr: false }
);

type MainTab = "injuries" | "cards";
type InjurySubFilter = "all" | "injured" | "doubtful";
type CardsSubFilter = "all" | "suspended" | "one_away";

const GUEST_MANAGER_STORAGE_KEY = "dfpl:injuries-manager-id:v1";
const FALLBACK_PRICE_MANAGER_KEY = "dfpl:price-manager-id:v1";
const PAGE_BATCH = 40;

type ClubOption = {
  id: number;
  code: number;
  shortName: string;
};

/**
 * Roomy, height-matched Club Filter Popover (`h-9.5 px-3`) so the trigger sits
 * flush beside the search bar with generous horizontal padding and zero clipping.
 */
function InjuriesClubFilterPopover({
  locale,
  teams,
  value,
  onChange,
}: {
  locale: Locale;
  teams: ReadonlyArray<ClubOption>;
  value: number;
  onChange: (teamId: number) => void;
}) {
  const copy = getDictionary(locale).injuries;
  const [open, setOpen] = useState(false);
  const selected = teams.find((t) => t.id === value) ?? null;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-9.5 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none",
            selected
              ? "border-navy bg-navy text-white shadow-2xs"
              : "border-slate-200 bg-white text-navy hover:border-navy/30 hover:bg-slate-50"
          )}
        >
          {selected ? (
            <>
              <TeamBadge
                code={selected.code}
                shortName={selected.shortName}
                className="size-3.5 shrink-0"
              />
              <span dir="ltr">{selected.shortName}</span>
            </>
          ) : (
            <span>{copy.filterClubsAll}</span>
          )}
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
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl outline-none"
        >
          <button
            type="button"
            onClick={() => {
              onChange(0);
              setOpen(false);
            }}
            className={cn(
              "mb-1.5 flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-extrabold transition-colors",
              value === 0
                ? "bg-navy text-white"
                : "bg-slate-50 text-navy hover:bg-slate-100"
            )}
          >
            <span>{copy.filterClubsAllOption}</span>
            {value === 0 ? (
              <Check aria-hidden="true" className="size-3.5 text-pitch" />
            ) : null}
          </button>

          <div className="grid max-h-64 grid-cols-2 gap-1 overflow-y-auto">
            {teams.map((t) => {
              const active = t.id === value;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onChange(t.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-start text-xs font-bold transition-colors",
                    active
                      ? "bg-navy text-white"
                      : "text-navy hover:bg-slate-100"
                  )}
                >
                  <TeamBadge
                    code={t.code}
                    shortName={t.shortName}
                    className="size-4 shrink-0"
                  />
                  <span dir="ltr" className="truncate">
                    {t.shortName}
                  </span>
                </button>
              );
            })}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export function InjuriesHub({
  locale: propLocale,
  initialBoard,
  initialSquad,
}: {
  locale: Locale;
  initialBoard: InjuriesBoardData;
  initialSquad: ManagerSquadInjuryLink | null;
}) {
  const locale = useActiveLocale(propLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.injuries;
  const isDesktop = useIsDesktop();
  const [, startTransition] = useTransition();

  const [board, setBoard] = useState<InjuriesBoardData>(initialBoard);
  const [refreshing, setRefreshing] = useState(false);

  // Linked or entered FPL squad (1-tap toggle across the whole page)
  const [squad, setSquad] = useState<ManagerSquadInjuryLink | null>(
    initialSquad
  );
  const [squadLoading, setSquadLoading] = useState(false);
  const [squadError, setSquadError] = useState<string | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [onlyMyTeam, setOnlyMyTeam] = useState(false);

  // Clean 2-tab navigation & 2-control filters
  const [activeTab, setActiveTab] = useState<MainTab>("injuries");
  const [injuryFilter, setInjuryFilter] = useState<InjurySubFilter>("all");
  const [cardsFilter, setCardsFilter] = useState<CardsSubFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [teamId, setTeamId] = useState<number>(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);

  // Player Dossier, Compare & in-dossier Replacement Modals
  const [replacementTarget, setReplacementTarget] = useState<{
    player: InjuryPlayerItem;
    sellPriceTenths: number;
  } | null>(null);

  const catalogCacheRef = useRef<PlayerBoardItem[] | null>(null);
  const [catalogPlayers, setCatalogPlayers] = useState<PlayerBoardItem[]>([]);
  const [dossierPlayer, setDossierPlayer] = useState<PlayerBoardItem | null>(
    null
  );
  const [dossierHistory, setDossierHistory] = useState<
    PlayerHistoryItem[] | null
  >(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSlotA, setCompareSlotA] = useState<number | null>(null);
  const [compareSlotB, setCompareSlotB] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const fetchManagerSquad = useCallback(
    async (managerId: number, persistGuest = true): Promise<boolean> => {
      setSquadLoading(true);
      setSquadError(null);
      try {
        const res = await fetch(`/api/injuries/squad?managerId=${managerId}`);
        if (!res.ok) {
          setSquadError(copy.myTeamLoadError);
          return false;
        }
        const json = (await res.json()) as { data?: ManagerSquadInjuryLink };
        if (json.data) {
          setSquad(json.data);
          if (persistGuest) {
            try {
              window.localStorage.setItem(
                GUEST_MANAGER_STORAGE_KEY,
                String(managerId)
              );
            } catch {
              // Ignore
            }
          }
          return true;
        }
        return false;
      } catch {
        setSquadError(copy.myTeamLoadError);
        return false;
      } finally {
        setSquadLoading(false);
      }
    },
    [copy.myTeamLoadError]
  );

  // Auto-hydrate saved guest FPL ID on mount
  useEffect(() => {
    if (initialSquad) return;
    try {
      const savedId =
        window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY) ??
        window.localStorage.getItem(FALLBACK_PRICE_MANAGER_KEY);
      if (savedId && /^\d+$/.test(savedId)) {
        void fetchManagerSquad(Number(savedId), false);
      }
    } catch {
      // Ignore
    }
  }, [initialSquad, fetchManagerSquad]);

  // Keyboard `/` shortcut focuses search bar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/injuries?refresh=1");
      if (res.ok) {
        const json = (await res.json()) as { data?: InjuriesBoardData };
        if (json.data && Array.isArray(json.data.players)) {
          setBoard(json.data);
        }
      }
    } catch {
      // Keep current state intact on silent failure
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleClearTeam = useCallback(() => {
    setSquad(null);
    setOnlyMyTeam(false);
    try {
      window.localStorage.removeItem(GUEST_MANAGER_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const ensureCatalogLoaded = useCallback(async () => {
    if (catalogCacheRef.current) return catalogCacheRef.current;
    try {
      const res = await fetch("/api/price-changes/catalog");
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: PlayerBoardItem[] };
      const rows = Array.isArray(json.data) ? json.data : [];
      catalogCacheRef.current = rows;
      setCatalogPlayers(rows);
      return rows;
    } catch {
      return [];
    }
  }, []);

  const handleOpenDossier = useCallback(async (player: InjuryPlayerItem) => {
    setDossierHistory(null);
    const cachedRows = catalogCacheRef.current;
    let target: PlayerBoardItem | null =
      cachedRows?.find((p) => p.id === player.id) ?? null;

    if (!target) {
      try {
        const res = await fetch(
          `/api/price-changes/catalog?playerId=${player.id}`
        );
        if (res.ok) {
          const json = (await res.json()) as { data?: PlayerBoardItem };
          target = json.data ?? null;
        }
      } catch {
        target = null;
      }
    }
    if (!target) return;
    setDossierPlayer(target);

    try {
      const hRes = await fetch(`/api/players/${player.id}/history`);
      if (hRes.ok) {
        const hJson = (await hRes.json()) as { data?: PlayerHistoryItem[] };
        setDossierHistory(Array.isArray(hJson.data) ? hJson.data : []);
      } else {
        setDossierHistory([]);
      }
    } catch {
      setDossierHistory([]);
    }
  }, []);

  const handleOpenCompare = useCallback(
    async (playerIdA: number, playerIdB?: number) => {
      await ensureCatalogLoaded();
      setCompareSlotA(playerIdA);
      setCompareSlotB(playerIdB ?? null);
      setCompareOpen(true);
    },
    [ensureCatalogLoaded]
  );

  const playerById = useMemo(
    () => new Map(board.players.map((p) => [p.id, p])),
    [board.players]
  );

  const ownedIdSet = useMemo(
    () => new Set(squad?.playerIds ?? []),
    [squad?.playerIds]
  );

  const handleFindReplacementFromDossier = useCallback(
    (player: InjuryPlayerItem) => {
      const sellPriceTenths =
        squad?.sellPriceById[String(player.id)] ?? player.nowCost;
      setReplacementTarget({ player, sellPriceTenths });
    },
    [squad]
  );

  const replacementBudgetTenths = useMemo(() => {
    if (!replacementTarget) return 0;
    const bank = squad ? squad.bankTenths : 15;
    return replacementTarget.sellPriceTenths + bank;
  }, [replacementTarget, squad]);

  const compareBenchmarks = useMemo(() => {
    let maxPoints = 1;
    let maxMinutes = 1;
    let maxBonus = 1;
    let maxSaves = 1;
    let maxCleanSheets = 1;
    for (const p of catalogPlayers) {
      if (p.totalPoints > maxPoints) maxPoints = p.totalPoints;
      if (p.minutes > maxMinutes) maxMinutes = p.minutes;
      if ((p.bonus ?? 0) > maxBonus) maxBonus = p.bonus ?? 0;
      if ((p.saves ?? 0) > maxSaves) maxSaves = p.saves ?? 0;
      if ((p.cleanSheets ?? 0) > maxCleanSheets) {
        maxCleanSheets = p.cleanSheets ?? 0;
      }
    }
    return { maxPoints, maxMinutes, maxBonus, maxSaves, maxCleanSheets };
  }, [catalogPlayers]);

  const comparePlayerA = useMemo(
    () =>
      compareSlotA !== null
        ? (catalogPlayers.find((p) => p.id === compareSlotA) ?? null)
        : null,
    [catalogPlayers, compareSlotA]
  );

  const comparePlayerB = useMemo(
    () =>
      compareSlotB !== null
        ? (catalogPlayers.find((p) => p.id === compareSlotB) ?? null)
        : null,
    [catalogPlayers, compareSlotB]
  );

  const searchIndex = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of board.players) {
      map.set(
        p.id,
        normalizeSearchToken(
          `${p.webName} ${p.firstName} ${p.secondName} ${p.webNameAr ?? ""} ${p.teamShort} ${p.teamName} ${p.teamNameAr ?? ""}`
        )
      );
    }
    return map;
  }, [board.players]);

  const clubFilterOptions = useMemo<ClubOption[]>(
    () =>
      [...board.teams]
        .sort((a, b) => a.shortName.localeCompare(b.shortName))
        .map((t) => ({
          id: t.id,
          code: t.code,
          shortName: t.shortName,
        })),
    [board.teams]
  );

  // Strictly excludes departed/unavailable players.
  // Tab 1 (`Injuries`): Injured & Doubtful only.
  // Tab 2 (`Cards & Bans`): All booked + Suspended players.
  const filteredPlayers = useMemo(() => {
    const q = normalizeSearchToken(deferredSearch);

    const list = board.players.filter((p) => {
      if (p.category === "unavailable") return false;
      if (onlyMyTeam && !ownedIdSet.has(p.id)) return false;
      if (teamId !== 0 && p.teamId !== teamId) return false;

      if (q.length > 0) {
        const hay = searchIndex.get(p.id) ?? "";
        if (!hay.includes(q)) return false;
      }

      if (activeTab === "injuries") {
        if (injuryFilter === "all") {
          return p.category === "injured" || p.category === "doubtful";
        }
        if (injuryFilter === "injured") return p.category === "injured";
        if (injuryFilter === "doubtful") return p.category === "doubtful";
        return false;
      }

      // Tab 2: Cards & Bans
      if (cardsFilter === "all") {
        return (
          p.category === "suspended" || p.yellowCards > 0 || p.redCards > 0
        );
      }
      if (cardsFilter === "suspended") return p.category === "suspended";
      if (cardsFilter === "one_away") return p.riskTier === "one_away";
      return false;
    });

    const riskRank: Record<InjuryPlayerItem["riskTier"], number> = {
      suspended: 0,
      one_away: 1,
      two_away: 2,
      past_threshold: 3,
      watch: 4,
      clear: 5,
    };

    list.sort((a, b) => {
      if (activeTab === "cards") {
        if (riskRank[a.riskTier] !== riskRank[b.riskTier]) {
          return riskRank[a.riskTier] - riskRank[b.riskTier];
        }
        if (b.yellowCards !== a.yellowCards) {
          return b.yellowCards - a.yellowCards;
        }
        return b.selectedByPercent - a.selectedByPercent;
      }

      if (b.selectedByPercent !== a.selectedByPercent) {
        return b.selectedByPercent - a.selectedByPercent;
      }
      return b.totalPoints - a.totalPoints;
    });

    return list;
  }, [
    board.players,
    deferredSearch,
    searchIndex,
    onlyMyTeam,
    ownedIdSet,
    teamId,
    activeTab,
    injuryFilter,
    cardsFilter,
  ]);

  const visiblePlayers = filteredPlayers.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredPlayers.length - visibleCount);

  const squadFlaggedCount = useMemo(() => {
    if (!squad) return 0;
    let c = 0;
    for (const id of squad.playerIds) {
      const p = playerById.get(id);
      if (!p || p.category === "unavailable") continue;
      if (
        p.category === "injured" ||
        p.category === "doubtful" ||
        p.category === "suspended" ||
        p.riskTier === "one_away"
      ) {
        c += 1;
      }
    }
    return c;
  }, [squad, playerById]);

  const handleSwitchTab = (next: MainTab) => {
    startTransition(() => {
      setActiveTab(next);
      setVisibleCount(PAGE_BATCH);
    });
  };

  const handleResetFilters = () => {
    setSearchQuery("");
    setTeamId(0);
    setOnlyMyTeam(false);
    setInjuryFilter("all");
    setCardsFilter("all");
    setVisibleCount(PAGE_BATCH);
  };

  const injurySubTabs: ReadonlyArray<{ id: InjurySubFilter; label: string }> = [
    { id: "all", label: copy.filterAllActive },
    { id: "injured", label: copy.filterInjured },
    { id: "doubtful", label: copy.filterDoubtful },
  ];

  const cardsSubTabs: ReadonlyArray<{ id: CardsSubFilter; label: string }> = [
    { id: "all", label: copy.filterCardsAll },
    { id: "suspended", label: copy.filterCardsSuspended },
    { id: "one_away", label: copy.filterCardsOneAway },
  ];

  return (
    <div className="min-h-screen bg-canvas pb-14">
      {/* ================================================================
          ZONE 1: CLEAN UNCLIPPED HERO HEADER
          - Mobile (< sm): Balanced 2-row header (Row 1: full Title + (i) | Refresh;
            Row 2: My Team toggle + Change ID) — zero title truncation!
          - Desktop (sm+): Spacious single-row broadcast header.
         ================================================================ */}
      <section className="bg-hero-arena text-white">
        <Container className="py-3.5 md:py-4.5">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            {/* Row 1 (Mobile) / Start (Desktop): Full Unclipped Title + (i) Rules + Mobile Refresh */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h1 className="font-sans text-lg font-extrabold tracking-tight text-white sm:text-xl">
                  {copy.title}
                </h1>

                <PopoverPrimitive.Root>
                  <PopoverPrimitive.Trigger asChild>
                    <button
                      type="button"
                      aria-label={copy.rulesAria}
                      className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
                    >
                      <Info aria-hidden="true" className="size-3.5" />
                    </button>
                  </PopoverPrimitive.Trigger>
                  <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                      align="start"
                      sideOffset={8}
                      collisionPadding={14}
                      className="z-50 w-76 rounded-2xl border border-slate-200 bg-white p-3.5 text-navy shadow-2xl outline-none sm:w-80 sm:p-4"
                    >
                      <div className="flex items-center gap-2">
                        <DualRefereeCardsIcon className="size-5" />
                        <h3 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                          {copy.rulesTitle}
                        </h3>
                      </div>
                      <p className="mt-1.5 text-chip-gw leading-relaxed text-slate-600 sm:text-xs">
                        {copy.rulesIntro}
                      </p>
                      <ul className="mt-2.5 space-y-1.5 text-chip-gw sm:text-xs">
                        <li className="rounded-xl border border-gold/40 bg-gold-soft/45 px-2.5 py-2">
                          <p className="font-extrabold text-navy">
                            {copy.rule5Title}
                          </p>
                          <p className="mt-0.5 text-slate-700">
                            {copy.rule5Desc}
                          </p>
                        </li>
                        <li className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                          <p className="font-extrabold text-navy">
                            {copy.rule10Title}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            {copy.rule10Desc}
                          </p>
                        </li>
                        <li className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                          <p className="font-extrabold text-navy">
                            {copy.rule15Title}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            {copy.rule15Desc}
                          </p>
                        </li>
                      </ul>
                      <p className="mt-2 text-chip-gw leading-relaxed text-slate-500">
                        {copy.rulesNote}
                      </p>
                    </PopoverPrimitive.Content>
                  </PopoverPrimitive.Portal>
                </PopoverPrimitive.Root>
              </div>

              {/* Mobile-only Refresh icon aligned neatly on Row 1 */}
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label={copy.refreshBtn}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-xl border border-white/18 bg-white/10 text-white transition-colors hover:bg-white/18 active:scale-95 disabled:opacity-60 sm:hidden"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5", refreshing && "animate-spin")}
                />
              </button>
            </div>

            {/* Row 2 (Mobile) / End (Desktop): My Team Toggle + Change ID + Desktop Refresh */}
            <div className="flex items-center gap-2">
              {squad ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyMyTeam((v) => !v);
                      setVisibleCount(PAGE_BATCH);
                    }}
                    className={cn(
                      "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold whitespace-nowrap transition-all active:scale-95",
                      onlyMyTeam
                        ? "border-pitch bg-pitch text-navy-deep shadow-xs"
                        : "border-pitch/50 bg-pitch/15 text-pitch hover:bg-pitch/25"
                    )}
                  >
                    <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>
                      {format(copy.myTeamActiveBtn, {
                        count: squadFlaggedCount,
                      })}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTeamModalOpen(true)}
                    className="inline-flex h-8.5 cursor-pointer items-center rounded-xl border border-white/15 bg-white/8 px-2.5 text-chip-gw font-bold whitespace-nowrap text-white/85 transition-colors hover:bg-white/16 hover:text-white active:scale-95"
                  >
                    {copy.myTeamChangeBtn}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setTeamModalOpen(true)}
                  className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-extrabold whitespace-nowrap text-white transition-all hover:bg-white/18 active:scale-95"
                >
                  <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{copy.myTeamBtn}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label={copy.refreshBtn}
                className="hidden h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/18 bg-white/10 px-3 text-xs font-bold text-white transition-colors hover:bg-white/18 active:scale-95 disabled:opacity-60 sm:inline-flex"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5", refreshing && "animate-spin")}
                />
                <span>
                  {refreshing ? copy.refreshingBtn : copy.refreshBtn}
                </span>
              </button>
            </div>
          </div>
        </Container>
      </section>

      <Container className="mt-4 space-y-5 md:mt-5">
        {/* Quiet 1-Line Active My-Team Banner (Only when toggled ON) */}
        {onlyMyTeam && squad ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/25 bg-pitch-soft/65 px-3 py-2 text-xs font-bold text-pitch-strong">
            <span className="truncate">
              {copy.myTeamFilterActiveLabel}
              {squad.teamName ? ` · ${squad.teamName}` : ""}
            </span>
            <button
              type="button"
              onClick={() => setOnlyMyTeam(false)}
              className="shrink-0 cursor-pointer rounded-lg bg-white px-2.5 py-1 text-chip-gw font-extrabold text-navy shadow-2xs hover:bg-slate-50"
            >
              {copy.myTeamShowAllBtn}
            </button>
          </div>
        ) : null}

        {/* ================================================================
            ZONE 2: SNUG COMPACT 1-CARD-AWAY SPOTLIGHT CARDS
           ================================================================ */}
        <TightropeSpotlight
          locale={locale}
          players={board.players}
          ownedIds={ownedIdSet}
          onlyMyTeam={onlyMyTeam}
          leagueThreshold={board.leagueThreshold}
          leagueCutoffMatch={board.leagueCutoffMatch}
          leagueMatchesUntilCutoff={board.leagueMatchesUntilCutoff}
          onSelectPlayer={(p) => void handleOpenDossier(p)}
        />

        {/* ================================================================
            ZONE 3: ULTRA-CLEAN 2-TAB WORKSPACE (Injuries | Cards & Bans)
           ================================================================ */}
        <section className="space-y-3">
          <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs">
            {/* Row 1: 2 Equal Symmetric Tabs (50% / 50%) + Search & Roomy Club Filter */}
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div
                role="tablist"
                aria-label={copy.title}
                className="live-tab-dock grid grid-cols-2 gap-1 rounded-xl p-1 lg:w-72 lg:shrink-0"
              >
                {(
                  [
                    { id: "injuries", label: copy.tabInjuries },
                    { id: "cards", label: copy.tabYellowCards },
                  ] as const
                ).map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-active={active ? "true" : "false"}
                      onClick={() => handleSwitchTab(t.id)}
                      className="live-fotmob-tab flex h-9 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-extrabold whitespace-nowrap"
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 lg:flex-1 lg:justify-end">
                <div className="relative min-w-0 flex-1 lg:max-w-xs">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleCount(PAGE_BATCH);
                    }}
                    placeholder={copy.searchPlaceholder}
                    className="h-9.5 rounded-xl border-slate-200 bg-slate-50/70 ps-9 text-xs font-medium text-navy focus-visible:bg-white"
                  />
                </div>

                <InjuriesClubFilterPopover
                  locale={locale}
                  teams={clubFilterOptions}
                  value={teamId}
                  onChange={(id) => {
                    setTeamId(id);
                    setVisibleCount(PAGE_BATCH);
                  }}
                />
              </div>
            </div>

            {/* Row 2: Fixed Single-Row 3-Way Sub-Filters (Zero Horizontal Scroll) */}
            {activeTab === "injuries" ? (
              <div className="grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2.5 sm:flex sm:items-center sm:gap-1.5">
                {injurySubTabs.map((sub) => {
                  const active = injuryFilter === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setInjuryFilter(sub.id);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "flex h-8 cursor-pointer items-center justify-center rounded-full border px-3 text-xs font-bold whitespace-nowrap transition-colors sm:px-4",
                        active
                          ? "border-navy bg-navy text-white shadow-2xs"
                          : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-navy/30 hover:bg-white hover:text-navy"
                      )}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 border-t border-slate-100 pt-2.5 sm:flex sm:items-center sm:gap-1.5">
                {cardsSubTabs.map((sub) => {
                  const active = cardsFilter === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setCardsFilter(sub.id);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "flex h-8 cursor-pointer items-center justify-center rounded-full border px-3 text-xs font-bold whitespace-nowrap transition-colors sm:px-4",
                        active
                          ? "border-navy bg-navy text-white shadow-2xs"
                          : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-navy/30 hover:bg-white hover:text-navy"
                      )}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ==============================================================
              DATA BODY BY ACTIVE TAB (ZERO DUPLICATE DOM, ZERO OVERFLOW)
             ============================================================== */}
          {filteredPlayers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-2xs">
              <p className="text-sm font-extrabold text-navy">
                {activeTab === "injuries"
                  ? copy.emptyInjuriesTitle
                  : copy.emptyCardsTitle}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {activeTab === "injuries"
                  ? copy.emptyInjuriesBody
                  : copy.emptyCardsBody}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="mt-3.5 h-9 rounded-xl px-4 text-xs font-bold"
              >
                {copy.resetFilters}
              </Button>
            </div>
          ) : activeTab === "injuries" ? (
            isDesktop ? (
              /* Desktop Clean 5-Column Injuries Table */
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full table-fixed border-collapse text-start">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                      <th className="w-[30%] px-4 py-3 text-start">
                        {copy.colPlayer}
                      </th>
                      <th className="w-[13%] px-3 py-3 text-start">
                        {copy.colStatus}
                      </th>
                      <th className="w-[29%] px-3 py-3 text-start">
                        {copy.colDetails}
                      </th>
                      <th className="w-[18%] px-3 py-3 text-start">
                        {copy.colReturn}
                      </th>
                      <th className="w-[10%] px-3 py-3 text-center">
                        {copy.colNextFixture}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visiblePlayers.map((player) => {
                      const statusChip = resolveStatusChip(player, copy);
                      const parsed = parseInjuryDetails(
                        player,
                        locale,
                        dictionary
                      );
                      const ageLabel = formatNewsAgeLabel(
                        player.newsAddedIso,
                        copy
                      );
                      const nextFx = player.next3Fixtures[0] ?? null;
                      const isOwned = ownedIdSet.has(player.id);

                      return (
                        <tr
                          key={player.id}
                          onClick={() => void handleOpenDossier(player)}
                          className={cn(
                            "inj-row-cv cursor-pointer transition-colors hover:bg-slate-50/90",
                            isOwned && "bg-pitch-soft/25"
                          )}
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <div className="relative size-10 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50">
                                <PlayerImage
                                  code={player.code}
                                  alt={player.webName}
                                  size={110}
                                  className="size-full object-cover object-top"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    dir="ltr"
                                    className="truncate text-sm font-extrabold text-navy"
                                  >
                                    {player.webName}
                                  </span>
                                  {player.isRecentNews ? (
                                    <span className="inj-pill-recent shrink-0 rounded px-1.5 py-0.5 text-chip-gw font-extrabold">
                                      {copy.newBadge}
                                    </span>
                                  ) : null}
                                  {isOwned ? (
                                    <span className="inj-pill-owned shrink-0 rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold">
                                      {copy.squadRadarInSquadTag}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                                  <TeamBadge
                                    code={player.teamCode}
                                    shortName={player.teamShort}
                                    className="size-3.5 shrink-0"
                                  />
                                  <span dir="ltr">{player.teamShort}</span>
                                  <PositionBadge
                                    positionId={player.positionId}
                                    label={player.positionShort}
                                  />
                                  <span
                                    dir="ltr"
                                    className="font-bold text-navy tabular-nums"
                                  >
                                    {formatTenthsPrice(player.nowCost)}
                                  </span>
                                  <span>·</span>
                                  <span dir="ltr" className="tabular-nums">
                                    {player.selectedByPercent.toFixed(1)}%
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
                                statusChip.className
                              )}
                            >
                              {statusChip.label}
                            </span>
                          </td>

                          <td className="px-3 py-2.5">
                            <p className="text-xs font-bold leading-snug text-navy">
                              {parsed?.reasonText ?? copy.noOfficialDetails}
                            </p>
                            {ageLabel ? (
                              <p className="mt-0.5 text-chip-gw font-medium text-slate-400">
                                {ageLabel}
                              </p>
                            ) : null}
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {player.expectedReturnGw ? (
                                <span className="rounded-md bg-navy px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch tabular-nums">
                                  {format(copy.returnGwPill, {
                                    gw: player.expectedReturnGw,
                                  })}
                                </span>
                              ) : null}
                              {parsed?.returnText ? (
                                <span className="text-xs font-semibold text-slate-600">
                                  {parsed.returnText}
                                </span>
                              ) : !player.expectedReturnGw ? (
                                <span className="text-xs font-medium text-slate-400">
                                  {copy.returnUnknown}
                                </span>
                              ) : null}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-center">
                            {nextFx ? (
                              <div className="inline-flex justify-center">
                                <FixtureStrip
                                  fixtures={[nextFx]}
                                  locale={locale}
                                  limit={1}
                                />
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">–</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Mobile Clean 2-Line Clickable Injury Cards */
              <div className="space-y-2">
                {visiblePlayers.map((player) => {
                  const statusChip = resolveStatusChip(player, copy);
                  const parsed = parseInjuryDetails(player, locale, dictionary);
                  const ageLabel = formatNewsAgeLabel(
                    player.newsAddedIso,
                    copy
                  );
                  const isOwned = ownedIdSet.has(player.id);

                  return (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => void handleOpenDossier(player)}
                      className={cn(
                        "inj-row-cv block w-full cursor-pointer rounded-2xl border bg-white p-3 text-start shadow-2xs transition-colors active:bg-slate-50",
                        isOwned
                          ? "border-pitch-strong/45 bg-pitch-soft/15"
                          : "border-slate-200/85"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <div className="relative size-10 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            <PlayerImage
                              code={player.code}
                              alt={player.webName}
                              size={110}
                              className="size-full object-cover object-top"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                dir="ltr"
                                className="truncate text-sm font-extrabold text-navy"
                              >
                                {player.webName}
                              </span>
                              {player.isRecentNews ? (
                                <span className="inj-pill-recent shrink-0 rounded px-1.5 py-0.5 text-chip-gw font-extrabold">
                                  {copy.newBadge}
                                </span>
                              ) : null}
                              {isOwned ? (
                                <span className="inj-pill-owned shrink-0 rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold">
                                  {copy.squadRadarInSquadTag}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                              <TeamBadge
                                code={player.teamCode}
                                shortName={player.teamShort}
                                className="size-3.5 shrink-0"
                              />
                              <span dir="ltr">{player.teamShort}</span>
                              <span>·</span>
                              <span
                                dir="ltr"
                                className="font-bold text-navy tabular-nums"
                              >
                                {formatTenthsPrice(player.nowCost)}
                              </span>
                              <span>·</span>
                              <span dir="ltr" className="tabular-nums">
                                {player.selectedByPercent.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        </div>

                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-chip-gw font-extrabold whitespace-nowrap",
                            statusChip.className
                          )}
                        >
                          {statusChip.label}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 pt-2 text-xs">
                        <span className="font-bold text-navy">
                          {parsed?.reasonText ?? copy.noOfficialDetails}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                          {player.expectedReturnGw ? (
                            <span className="rounded-md bg-navy px-1.5 py-0.5 font-extrabold text-pitch tabular-nums">
                              {format(copy.returnGwPill, {
                                gw: player.expectedReturnGw,
                              })}
                            </span>
                          ) : null}
                          {parsed?.returnText ? (
                            <span className="text-slate-600">
                              {parsed.returnText}
                            </span>
                          ) : !player.expectedReturnGw && ageLabel ? (
                            <span className="text-slate-400">{ageLabel}</span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : isDesktop ? (
            /* Desktop Clean 5-Column Cards & Bans Table */
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <table className="w-full table-fixed border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                    <th className="w-[34%] px-4 py-3 text-start">
                      {copy.colPlayer}
                    </th>
                    <th className="w-[24%] px-3 py-3 text-start">
                      {copy.colYellowProgress}
                    </th>
                    <th className="w-[9%] px-2 py-3 text-center">
                      {copy.colRedCards}
                    </th>
                    <th className="w-[21%] px-3 py-3 text-center">
                      {copy.colDisciplineStatus}
                    </th>
                    <th className="w-[12%] px-3 py-3 text-center">
                      {copy.colNextFixture}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePlayers.map((player) => {
                    const risk = resolveRiskPill(player, copy);
                    const parsed =
                      player.category === "suspended"
                        ? parseInjuryDetails(player, locale, dictionary)
                        : null;
                    const isOwned = ownedIdSet.has(player.id);
                    const nextFx = player.next3Fixtures[0] ?? null;

                    return (
                      <tr
                        key={player.id}
                        onClick={() => void handleOpenDossier(player)}
                        className={cn(
                          "inj-row-cv cursor-pointer transition-colors hover:bg-slate-50/90",
                          isOwned && "bg-pitch-soft/25"
                        )}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <div className="relative size-10 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50">
                              <PlayerImage
                                code={player.code}
                                alt={player.webName}
                                size={110}
                                className="size-full object-cover object-top"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  dir="ltr"
                                  className="truncate text-sm font-extrabold text-navy"
                                >
                                  {player.webName}
                                </span>
                                {isOwned ? (
                                  <span className="inj-pill-owned shrink-0 rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold">
                                    {copy.squadRadarInSquadTag}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
                                <TeamBadge
                                  code={player.teamCode}
                                  shortName={player.teamShort}
                                  className="size-3.5 shrink-0"
                                />
                                <span dir="ltr">{player.teamShort}</span>
                                <PositionBadge
                                  positionId={player.positionId}
                                  label={player.positionShort}
                                />
                                <span dir="ltr" className="tabular-nums">
                                  {player.selectedByPercent.toFixed(1)}%
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <YellowCardMeter
                              yellowCards={player.yellowCards}
                              activeThreshold={player.activeThreshold}
                              isOneAway={player.riskTier === "one_away"}
                            />
                            <span
                              dir="ltr"
                              className="font-heading text-sm font-black text-navy tabular-nums"
                            >
                              {player.yellowCards}
                            </span>
                          </div>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          {player.redCards > 0 ? (
                            <span
                              title={format(copy.redsTooltip, {
                                count: player.redCards,
                              })}
                              dir="ltr"
                              className="inj-card-red-chip inline-flex items-center rounded-md px-1.5 py-0.5 font-heading text-xs font-black tabular-nums"
                            >
                              {player.redCards}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-300">–</span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-center">
                          <div className="flex flex-col items-center gap-1">
                            {risk ? (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
                                  risk.className
                                )}
                              >
                                {player.category === "suspended" ? (
                                  <RedCardIcon className="size-3" />
                                ) : null}
                                <span>{risk.label}</span>
                              </span>
                            ) : (
                              <span className="text-xs text-slate-300">–</span>
                            )}
                            {player.category === "suspended" &&
                            (player.expectedReturnGw || parsed?.reasonText) ? (
                              <span className="text-chip-gw font-semibold text-slate-500">
                                {parsed?.reasonText}
                                {player.expectedReturnGw
                                  ? ` · ${format(copy.returnGwPill, { gw: player.expectedReturnGw })}`
                                  : ""}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-center">
                          {nextFx ? (
                            <div className="inline-flex justify-center">
                              <FixtureStrip
                                fixtures={[nextFx]}
                                locale={locale}
                                limit={1}
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">–</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* Mobile Razor-Sharp 3-Column Cards & Bans Table (Zero Truncation) */
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <table className="w-full table-fixed border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                    <th className="w-[50%] px-3 py-2.5 text-start">
                      {copy.colPlayer}
                    </th>
                    <th className="w-[28%] px-1.5 py-2.5 text-center">
                      {copy.colYellowProgress}
                    </th>
                    <th className="w-[22%] px-2 py-2.5 text-end">
                      {copy.colDisciplineStatus}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePlayers.map((player) => {
                    const risk = resolveRiskPill(player, copy);
                    const isOwned = ownedIdSet.has(player.id);

                    return (
                      <tr
                        key={player.id}
                        onClick={() => void handleOpenDossier(player)}
                        className={cn(
                          "inj-row-cv cursor-pointer active:bg-slate-50",
                          isOwned && "bg-pitch-soft/25"
                        )}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                              <PlayerImage
                                code={player.code}
                                alt={player.webName}
                                size={110}
                                className="size-full object-cover object-top"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span
                                dir="ltr"
                                className="block truncate text-xs font-extrabold text-navy"
                              >
                                {player.webName}
                              </span>
                              <div className="mt-0.5 flex items-center gap-1 text-chip-gw font-semibold text-slate-500">
                                <TeamBadge
                                  code={player.teamCode}
                                  shortName={player.teamShort}
                                  className="size-3 shrink-0"
                                />
                                <span dir="ltr">{player.teamShort}</span>
                                <span>·</span>
                                <span dir="ltr" className="tabular-nums">
                                  {player.selectedByPercent.toFixed(1)}%
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-1.5 py-2.5 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <div className="flex items-center gap-1">
                              <span
                                dir="ltr"
                                className="font-heading text-xs font-black text-navy tabular-nums"
                              >
                                {player.yellowCards}
                              </span>
                              {player.redCards > 0 ? (
                                <span
                                  dir="ltr"
                                  className="inj-card-red-chip rounded px-1 text-chip-gw font-black tabular-nums"
                                >
                                  {player.redCards}
                                </span>
                              ) : null}
                            </div>
                            <YellowCardMeter
                              yellowCards={player.yellowCards}
                              activeThreshold={player.activeThreshold}
                              isOneAway={player.riskTier === "one_away"}
                              compact
                            />
                          </div>
                        </td>

                        <td className="px-2 py-2.5 text-end">
                          <div className="flex flex-col items-end gap-0.5">
                            {risk ? (
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full px-2 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
                                  risk.className
                                )}
                              >
                                {risk.label}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-300">–</span>
                            )}
                            {player.category === "suspended" &&
                            player.expectedReturnGw ? (
                              <span className="text-chip-gw font-bold text-slate-500 tabular-nums">
                                {format(copy.returnGwPill, {
                                  gw: player.expectedReturnGw,
                                })}
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Progressive Load More Button */}
          {remainingCount > 0 ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((c) => c + PAGE_BATCH)}
                className="h-9.5 rounded-xl border-slate-300 bg-white px-5 text-xs font-extrabold text-navy hover:bg-slate-50"
              >
                {format(copy.loadMore, { remaining: remainingCount })}
              </Button>
            </div>
          ) : null}
        </section>
      </Container>

      {/* ================================================================
          MODALS (My Team ID, Full Player Dossier & Compare)
         ================================================================ */}
      <InjuriesMyTeamDialog
        open={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
        locale={locale}
        initialId={squad?.managerId ?? null}
        loading={squadLoading}
        error={squadError}
        onSubmitId={async (id) => {
          const ok = await fetchManagerSquad(id, true);
          return ok;
        }}
        onClearTeam={handleClearTeam}
      />

      <InjuryReplacementDialog
        open={replacementTarget !== null}
        targetPlayer={replacementTarget?.player ?? null}
        effectiveBudgetTenths={replacementBudgetTenths}
        referenceSellPriceTenths={replacementTarget?.sellPriceTenths ?? 0}
        allPlayers={board.players}
        ownedIds={ownedIdSet}
        locale={locale}
        onClose={() => setReplacementTarget(null)}
        onOpenDossier={(p) => void handleOpenDossier(p)}
        onOpenCompare={(a, b) => void handleOpenCompare(a, b)}
      />

      {dossierPlayer ? (
        <PlayerDialog
          open={Boolean(dossierPlayer)}
          player={dossierPlayer}
          initialHistory={dossierHistory}
          teamFixtures={dossierPlayer.nextFixtures}
          inSquad={ownedIdSet.has(dossierPlayer.id)}
          locale={locale}
          onClose={() => {
            setDossierPlayer(null);
            setDossierHistory(null);
          }}
          onFindReplacements={(p) => {
            setDossierPlayer(null);
            const item = playerById.get(p.id);
            if (item) handleFindReplacementFromDossier(item);
          }}
          onComparePlayer={(pid) => {
            setDossierPlayer(null);
            void handleOpenCompare(pid);
          }}
        />
      ) : null}

      {compareOpen && catalogPlayers.length > 0 ? (
        <PlayerCompareDialog
          open={compareOpen}
          onOpenChange={(next) => setCompareOpen(next)}
          rows={catalogPlayers}
          playerA={comparePlayerA}
          playerB={comparePlayerB}
          benchmarks={compareBenchmarks}
          locale={locale}
          onSelectSlotA={(id) => setCompareSlotA(id)}
          onSelectSlotB={(id) => setCompareSlotB(id)}
        />
      ) : null}
    </div>
  );
}
