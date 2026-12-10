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
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  Check,
  ChevronDown,
  Info,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Container } from "@/components/container";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { useActiveLocale } from "@/components/locale-provider";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import {
  ClubFilterPopover,
  PositionFilterPopover,
} from "@/components/price-changes/price-filter-popovers";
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
import { ClubAvailabilityGrid } from "./club-availability-grid";
import {
  formatMissedMatchesLabel,
  formatNewsAgeLabel,
  parseInjuryDetails,
  resolveRiskPill,
  resolveStatusChip,
} from "./injury-helpers";
import { InjuryReplacementDialog } from "./injury-replacement-dialog";
import {
  InjuriesMyTeamDialog,
  MySquadRiskStrip,
} from "./my-squad-risk-strip";
import {
  DualRefereeCardsIcon,
  RedCardIcon,
  YellowCardIcon,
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

type MainTab = "injuries" | "cards" | "clubs";
type InjurySubFilter =
  | "all"
  | "injured"
  | "doubtful"
  | "suspended"
  | "recent"
  | "unavailable";
type CardsSubFilter = "all" | "one_away" | "two_away" | "past_5" | "reds";
type SortMode =
  | "ownership"
  | "recent"
  | "return_soon"
  | "risk_first"
  | "most_cards"
  | "cards_per_90"
  | "price";

const GUEST_MANAGER_STORAGE_KEY = "dfpl:injuries-manager-id:v1";
const FALLBACK_PRICE_MANAGER_KEY = "dfpl:price-manager-id:v1";
const PAGE_BATCH = 40;

function formatLocalUpdateTime(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

function SortFilterPopover({
  locale,
  tab,
  value,
  onChange,
}: {
  locale: Locale;
  tab: MainTab;
  value: SortMode;
  onChange: (next: SortMode) => void;
}) {
  const copy = getDictionary(locale).injuries;
  const [open, setOpen] = useState(false);

  const options: ReadonlyArray<{ id: SortMode; label: string }> =
    tab === "cards"
      ? [
          { id: "risk_first", label: copy.sortRiskFirst },
          { id: "most_cards", label: copy.sortMostCards },
          { id: "ownership", label: copy.sortOwnership },
          { id: "cards_per_90", label: copy.sortCardsPer90 },
          { id: "price", label: copy.sortPrice },
        ]
      : [
          { id: "ownership", label: copy.sortOwnership },
          { id: "recent", label: copy.sortRecent },
          { id: "return_soon", label: copy.sortReturnSoon },
          { id: "price", label: copy.sortPrice },
        ];

  const active = options.find((o) => o.id === value) ?? options[0];

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className="inline-flex h-8.5 min-w-0 flex-auto cursor-pointer items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-chip-gw font-bold whitespace-nowrap text-navy transition-colors hover:border-navy/30 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none sm:h-9 sm:flex-none sm:gap-1.5 sm:px-3 sm:text-xs"
        >
          <ArrowUpDown aria-hidden="true" className="size-3 shrink-0 opacity-75" />
          <span className="truncate">{active.label}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 opacity-75 transition-transform duration-150",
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
          className="z-50 w-48 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl outline-none"
        >
          <div className="space-y-0.5">
            {options.map((opt) => {
              const selected = opt.id === active.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChange(opt.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors",
                    selected
                      ? "bg-navy text-white"
                      : "text-navy hover:bg-slate-100"
                  )}
                >
                  <span>{opt.label}</span>
                  {selected ? (
                    <Check aria-hidden="true" className="size-3.5 text-pitch" />
                  ) : null}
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

  // Squad state (auto-loaded if linked on account, or entered via "My Team" modal)
  const [squad, setSquad] = useState<ManagerSquadInjuryLink | null>(
    initialSquad
  );
  const [squadLoading, setSquadLoading] = useState(false);
  const [squadError, setSquadError] = useState<string | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);

  // Navigation, search & filters
  const [activeTab, setActiveTab] = useState<MainTab>("injuries");
  const [injuryFilter, setInjuryFilter] = useState<InjurySubFilter>("all");
  const [cardsFilter, setCardsFilter] = useState<CardsSubFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("ownership");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [positionId, setPositionId] = useState<number>(0);
  const [teamId, setTeamId] = useState<number>(0);
  const [onlyMyTeam, setOnlyMyTeam] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);

  // Replacement, Dossier & Compare Modals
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
  const tableSectionRef = useRef<HTMLDivElement>(null);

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

  // Auto-hydrate saved guest FPL ID on mount (also shares ID entered in `/price-changes`)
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
      // Silent retry failure keeps current state intact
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

  const handleOpenDossier = useCallback(
    async (player: InjuryPlayerItem) => {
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
    },
    []
  );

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

  const handleFindReplacement = useCallback(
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

  // Pre-indexed bilingual search haystack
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

  const clubFilterOptions = useMemo(
    () =>
      [...board.teams]
        .sort((a, b) => a.shortName.localeCompare(b.shortName))
        .map((t) => ({
          id: t.id,
          code: t.code,
          shortName: t.shortName,
          name: t.name,
          nameAr: t.nameAr,
        })),
    [board.teams]
  );

  const filteredPlayers = useMemo(() => {
    const q = normalizeSearchToken(deferredSearch);

    const list = board.players.filter((p) => {
      if (onlyMyTeam && !ownedIdSet.has(p.id)) return false;
      if (positionId !== 0 && p.positionId !== positionId) return false;
      if (teamId !== 0 && p.teamId !== teamId) return false;

      if (q.length > 0) {
        const hay = searchIndex.get(p.id) ?? "";
        if (!hay.includes(q)) return false;
      }

      if (activeTab === "injuries") {
        if (injuryFilter === "all") {
          return (
            p.category === "injured" ||
            p.category === "doubtful" ||
            p.category === "suspended"
          );
        }
        if (injuryFilter === "injured") return p.category === "injured";
        if (injuryFilter === "doubtful") return p.category === "doubtful";
        if (injuryFilter === "suspended") return p.category === "suspended";
        if (injuryFilter === "recent") return p.isRecentNews;
        if (injuryFilter === "unavailable") return p.category === "unavailable";
        return true;
      }

      if (activeTab === "cards") {
        if (cardsFilter === "all") {
          return p.yellowCards > 0 || p.redCards > 0 || p.status === "s";
        }
        if (cardsFilter === "one_away") return p.riskTier === "one_away";
        if (cardsFilter === "two_away") return p.riskTier === "two_away";
        if (cardsFilter === "past_5") return p.yellowCards >= 5;
        if (cardsFilter === "reds") return p.redCards > 0;
        return true;
      }

      return true;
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
        if (sortMode === "risk_first") {
          if (riskRank[a.riskTier] !== riskRank[b.riskTier]) {
            return riskRank[a.riskTier] - riskRank[b.riskTier];
          }
          if (b.yellowCards !== a.yellowCards) {
            return b.yellowCards - a.yellowCards;
          }
          return b.selectedByPercent - a.selectedByPercent;
        }
        if (sortMode === "most_cards") {
          if (b.yellowCards !== a.yellowCards) {
            return b.yellowCards - a.yellowCards;
          }
          if (b.redCards !== a.redCards) return b.redCards - a.redCards;
          return b.selectedByPercent - a.selectedByPercent;
        }
        if (sortMode === "cards_per_90") {
          if (b.yellowsPer90 !== a.yellowsPer90) {
            return b.yellowsPer90 - a.yellowsPer90;
          }
          return b.yellowCards - a.yellowCards;
        }
        if (sortMode === "price") return b.nowCost - a.nowCost;
        return b.selectedByPercent - a.selectedByPercent;
      }

      // Injuries tab sorting
      if (sortMode === "recent") {
        const aTs = a.newsAddedIso ? Date.parse(a.newsAddedIso) : 0;
        const bTs = b.newsAddedIso ? Date.parse(b.newsAddedIso) : 0;
        if (bTs !== aTs) return bTs - aTs;
        return b.selectedByPercent - a.selectedByPercent;
      }
      if (sortMode === "return_soon") {
        const aRet = a.returnUtcMs ?? Number.MAX_SAFE_INTEGER;
        const bRet = b.returnUtcMs ?? Number.MAX_SAFE_INTEGER;
        if (aRet !== bRet) return aRet - bRet;
        return b.selectedByPercent - a.selectedByPercent;
      }
      if (sortMode === "price") return b.nowCost - a.nowCost;
      // Default: ownership descending (with suspended/injured/doubtful stars on top)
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
    positionId,
    teamId,
    activeTab,
    injuryFilter,
    cardsFilter,
    sortMode,
  ]);

  const filteredTeams = useMemo(() => {
    const q = normalizeSearchToken(deferredSearch);
    return board.teams.filter((t) => {
      if (teamId !== 0 && t.id !== teamId) return false;
      if (q.length > 0) {
        const hay = normalizeSearchToken(
          `${t.shortName} ${t.name} ${t.nameAr ?? ""}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [board.teams, teamId, deferredSearch]);

  const visiblePlayers = filteredPlayers.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredPlayers.length - visibleCount);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    positionId !== 0 ||
    teamId !== 0 ||
    onlyMyTeam ||
    (activeTab === "injuries" && injuryFilter !== "all") ||
    (activeTab === "cards" && cardsFilter !== "all");

  const handleResetFilters = () => {
    setSearchQuery("");
    setPositionId(0);
    setTeamId(0);
    setOnlyMyTeam(false);
    setInjuryFilter("all");
    setCardsFilter("all");
    setVisibleCount(PAGE_BATCH);
  };

  const handleSwitchTab = (next: MainTab) => {
    startTransition(() => {
      setActiveTab(next);
      setVisibleCount(PAGE_BATCH);
      if (next === "cards") {
        setSortMode("risk_first");
      } else if (next === "injuries") {
        setSortMode("ownership");
      }
    });
  };

  const handleJumpToCardsTable = () => {
    startTransition(() => {
      setActiveTab("cards");
      setCardsFilter("one_away");
      setSortMode("risk_first");
      setVisibleCount(PAGE_BATCH);
    });
    tableSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const updatedTimeStr = formatLocalUpdateTime(board.fetchedAtIso, locale);

  const squadFlaggedCount = useMemo(() => {
    if (!squad) return 0;
    let c = 0;
    for (const id of squad.playerIds) {
      const p = playerById.get(id);
      if (!p) continue;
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

  const injurySubTabs: ReadonlyArray<{
    id: InjurySubFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: copy.filterAllActive, count: board.counts.flaggedCore },
    { id: "injured", label: copy.filterInjured, count: board.counts.injured },
    { id: "doubtful", label: copy.filterDoubtful, count: board.counts.doubtful },
    {
      id: "suspended",
      label: copy.filterSuspended,
      count: board.counts.suspended,
    },
    { id: "recent", label: copy.filterRecent, count: board.counts.recentNews },
    {
      id: "unavailable",
      label: copy.filterUnavailable,
      count: board.counts.unavailable,
    },
  ];

  const cardsSubTabs: ReadonlyArray<{
    id: CardsSubFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: copy.filterCardsAll, count: board.counts.withCards },
    {
      id: "one_away",
      label: copy.filterCardsOneAway,
      count: board.counts.oneAway,
    },
    {
      id: "two_away",
      label: copy.filterCardsTwoAway,
      count: board.counts.twoAway,
    },
    {
      id: "past_5",
      label: copy.filterCardsPast5,
      count: board.counts.pastThreshold,
    },
    { id: "reds", label: copy.filterCardsReds, count: board.counts.withReds },
  ];

  return (
    <div className="min-h-screen bg-canvas pb-14">
      {/* ================================================================
          ZONE 1: COMPACT BROADCAST HERO HEADER (Single Clean Row)
         ================================================================ */}
      <section className="bg-hero-arena text-white">
        <Container className="py-4 md:py-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="truncate font-sans text-lg font-extrabold tracking-tight text-white sm:text-2xl">
                {copy.title}
              </h1>

              <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-pitch/35 bg-pitch/15 px-2.5 text-chip-gw font-extrabold text-pitch tabular-nums">
                {format(copy.gwBadge, { gw: board.nextGw })}
              </span>

              {/* Dynamic Premier League Cutoff Pill + Rules Popover */}
              <PopoverPrimitive.Root>
                <PopoverPrimitive.Trigger asChild>
                  <button
                    type="button"
                    aria-label={copy.rulesAria}
                    className="hidden h-7 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-2.5 text-chip-gw font-bold text-white/90 transition-colors hover:border-gold/50 hover:bg-white/14 sm:inline-flex"
                  >
                    <YellowCardIcon className="size-3.5" />
                    <span>
                      {format(copy.cutoffBadge, {
                        threshold: board.leagueThreshold,
                        cutoff: board.leagueCutoffMatch,
                      })}
                    </span>
                    {board.leagueMatchesUntilCutoff > 0 ? (
                      <span className="rounded-full bg-gold px-1.5 py-0.5 text-chip-gw font-extrabold text-navy-deep tabular-nums">
                        {format(copy.cutoffMatchesLeft, {
                          count: board.leagueMatchesUntilCutoff,
                        })}
                      </span>
                    ) : null}
                    <Info aria-hidden="true" className="size-3.5 opacity-80" />
                  </button>
                </PopoverPrimitive.Trigger>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    align="start"
                    sideOffset={8}
                    collisionPadding={14}
                    className="z-50 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-navy shadow-2xl outline-none"
                  >
                    <div className="flex items-center gap-2">
                      <DualRefereeCardsIcon className="size-5" />
                      <h3 className="font-sans text-sm font-extrabold text-navy">
                        {copy.rulesTitle}
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                      {copy.rulesIntro}
                    </p>
                    <ul className="mt-3 space-y-2 text-xs">
                      <li className="rounded-xl border border-gold/40 bg-gold-soft/45 px-2.5 py-2">
                        <p className="font-extrabold text-navy">
                          {copy.rule5Title}
                        </p>
                        <p className="mt-0.5 text-chip-gw text-slate-700">
                          {copy.rule5Desc}
                        </p>
                      </li>
                      <li className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                        <p className="font-extrabold text-navy">
                          {copy.rule10Title}
                        </p>
                        <p className="mt-0.5 text-chip-gw text-slate-600">
                          {copy.rule10Desc}
                        </p>
                      </li>
                      <li className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                        <p className="font-extrabold text-navy">
                          {copy.rule15Title}
                        </p>
                        <p className="mt-0.5 text-chip-gw text-slate-600">
                          {copy.rule15Desc}
                        </p>
                      </li>
                    </ul>
                    <p className="mt-2.5 text-chip-gw leading-relaxed text-slate-500">
                      {copy.rulesNote}
                    </p>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            </div>

            {/* Right Actions: My Team + Rules (mobile) + Refresh */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {updatedTimeStr ? (
                <span className="hidden text-chip-gw font-semibold text-white/65 md:inline">
                  {format(copy.updatedMeta, { time: updatedTimeStr })}
                </span>
              ) : null}

              <button
                type="button"
                onClick={() => setTeamModalOpen(true)}
                className={cn(
                  "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-extrabold transition-all active:scale-95 sm:h-9 sm:px-3",
                  squad
                    ? "border-pitch/60 bg-pitch/15 text-pitch hover:bg-pitch/25"
                    : "border-white/20 bg-white/10 text-white hover:bg-white/18"
                )}
              >
                <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
                <span>
                  {squad
                    ? format(copy.myTeamActiveBtn, { count: squadFlaggedCount })
                    : copy.myTeamBtn}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label={copy.refreshBtn}
                className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/18 bg-white/10 px-2.5 text-xs font-bold text-white transition-all hover:bg-white/18 active:scale-95 disabled:opacity-60 sm:h-9 sm:px-3"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5 shrink-0", refreshing && "animate-spin")}
                />
                <span className="hidden sm:inline">
                  {refreshing ? copy.refreshingBtn : copy.refreshBtn}
                </span>
              </button>
            </div>
          </div>

          {/* Mobile-only compact cutoff & rules strip inside hero */}
          <div className="mt-2 flex items-center justify-between gap-2 sm:hidden">
            <PopoverPrimitive.Root>
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label={copy.rulesAria}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-2.5 py-1 text-chip-gw font-bold text-white/90"
                >
                  <YellowCardIcon className="size-3" />
                  <span>
                    {format(copy.cutoffBadge, {
                      threshold: board.leagueThreshold,
                      cutoff: board.leagueCutoffMatch,
                    })}
                  </span>
                  <Info aria-hidden="true" className="size-3 opacity-75" />
                </button>
              </PopoverPrimitive.Trigger>
              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  className="z-50 w-76 rounded-2xl border border-slate-200 bg-white p-3.5 text-navy shadow-2xl outline-none"
                >
                  <div className="flex items-center gap-2">
                    <DualRefereeCardsIcon className="size-4.5" />
                    <h3 className="font-sans text-xs font-extrabold text-navy">
                      {copy.rulesTitle}
                    </h3>
                  </div>
                  <p className="mt-1 text-chip-gw leading-relaxed text-slate-600">
                    {copy.rulesIntro}
                  </p>
                  <ul className="mt-2.5 space-y-1.5 text-chip-gw">
                    <li className="rounded-lg border border-gold/40 bg-gold-soft/45 px-2.5 py-1.5">
                      <p className="font-extrabold text-navy">
                        {copy.rule5Title}
                      </p>
                      <p className="text-slate-700">{copy.rule5Desc}</p>
                    </li>
                    <li className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                      <p className="font-extrabold text-navy">
                        {copy.rule10Title}
                      </p>
                      <p className="text-slate-600">{copy.rule10Desc}</p>
                    </li>
                    <li className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                      <p className="font-extrabold text-navy">
                        {copy.rule15Title}
                      </p>
                      <p className="text-slate-600">{copy.rule15Desc}</p>
                    </li>
                  </ul>
                  <p className="mt-2 text-chip-gw text-slate-500">
                    {copy.rulesNote}
                  </p>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            {board.leagueMatchesUntilCutoff > 0 ? (
              <span className="rounded-full bg-gold px-2 py-0.5 text-chip-gw font-extrabold text-navy-deep tabular-nums">
                {format(copy.cutoffMatchesLeft, {
                  count: board.leagueMatchesUntilCutoff,
                })}
              </span>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="mt-4 space-y-5 md:mt-5 md:space-y-6">
        {/* ================================================================
            ZONE 2: CONDITIONAL MY SQUAD RISK RADAR STRIP
           ================================================================ */}
        {squad ? (
          <MySquadRiskStrip
            locale={locale}
            squad={squad}
            playerById={playerById}
            onSelectPlayer={(p) => void handleOpenDossier(p)}
            onOpenChangeTeam={() => setTeamModalOpen(true)}
            onClearTeam={handleClearTeam}
          />
        ) : null}

        {/* ================================================================
            ZONE 3: 1 YELLOW CARD AWAY SPOTLIGHT CARDS (CAROUSEL -> 4-COL GRID)
           ================================================================ */}
        <TightropeSpotlight
          locale={locale}
          players={board.players}
          ownedIds={ownedIdSet}
          hasSquad={squad !== null}
          leagueThreshold={board.leagueThreshold}
          leagueCutoffMatch={board.leagueCutoffMatch}
          onSelectPlayer={(p) => void handleOpenDossier(p)}
          onFindReplacement={handleFindReplacement}
          onViewAllInTable={handleJumpToCardsTable}
        />

        {/* ================================================================
            ZONE 4: UNIFIED BROADCAST WORKSPACE (3 TABS + PRO FILTERS + TABLE)
           ================================================================ */}
        <section
          ref={tableSectionRef}
          className="space-y-3.5 scroll-mt-20"
        >
          {/* Main Tabs + Unified Search & Filter Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs sm:p-3.5">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              {/* 3-Way Tactile Broadcast Tabs */}
              <div
                role="tablist"
                aria-label={copy.title}
                className="live-tab-dock grid grid-cols-3 gap-1 rounded-xl p-1 lg:inline-grid lg:shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "injuries"}
                  data-active={activeTab === "injuries" ? "true" : "false"}
                  onClick={() => handleSwitchTab("injuries")}
                  className="live-fotmob-tab flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-chip-name font-extrabold whitespace-nowrap sm:px-3.5 sm:text-xs"
                >
                  <span>{copy.tabInjuries}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                      activeTab === "injuries"
                        ? "bg-white/18 text-pitch"
                        : "bg-slate-200/80 text-slate-600"
                    )}
                  >
                    {board.counts.flaggedCore}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "cards"}
                  data-active={activeTab === "cards" ? "true" : "false"}
                  onClick={() => handleSwitchTab("cards")}
                  className="live-fotmob-tab flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-chip-name font-extrabold whitespace-nowrap sm:px-3.5 sm:text-xs"
                >
                  <YellowCardIcon className="hidden size-3.5 sm:block" />
                  <span>{copy.tabYellowCards}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                      activeTab === "cards"
                        ? "bg-white/18 text-gold"
                        : "bg-slate-200/80 text-slate-600"
                    )}
                  >
                    {board.counts.oneAway}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "clubs"}
                  data-active={activeTab === "clubs" ? "true" : "false"}
                  onClick={() => handleSwitchTab("clubs")}
                  className="live-fotmob-tab flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-chip-name font-extrabold whitespace-nowrap sm:px-3.5 sm:text-xs"
                >
                  <Building2
                    aria-hidden="true"
                    className="hidden size-3.5 sm:block"
                  />
                  <span>{copy.tabByClub}</span>
                </button>
              </div>

              {/* Search + Custom Radix Filter Popovers */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:flex-1 lg:justify-end">
                <div className="relative flex-1 lg:max-w-xs">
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
                    className="h-9 rounded-xl border-slate-200 bg-slate-50/70 ps-9 text-xs font-medium text-navy focus-visible:bg-white"
                  />
                </div>

                <div className="flex flex-nowrap items-center gap-1.5">
                  <ClubFilterPopover
                    locale={locale}
                    teams={clubFilterOptions}
                    value={teamId}
                    onChange={(id) => {
                      setTeamId(id);
                      setVisibleCount(PAGE_BATCH);
                    }}
                  />

                  {activeTab !== "clubs" ? (
                    <>
                      <PositionFilterPopover
                        locale={locale}
                        value={positionId}
                        onChange={(id) => {
                          setPositionId(id);
                          setVisibleCount(PAGE_BATCH);
                        }}
                      />

                      <SortFilterPopover
                        locale={locale}
                        tab={activeTab}
                        value={sortMode}
                        onChange={(m) => {
                          setSortMode(m);
                          setVisibleCount(PAGE_BATCH);
                        }}
                      />
                    </>
                  ) : null}

                  {squad ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyMyTeam((v) => !v);
                        setVisibleCount(PAGE_BATCH);
                      }}
                      className={cn(
                        "inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2 text-chip-gw font-bold whitespace-nowrap transition-colors sm:h-9 sm:px-2.5 sm:text-xs",
                        onlyMyTeam
                          ? "border-pitch-strong bg-pitch-strong text-white"
                          : "border-slate-200 bg-white text-navy hover:bg-slate-50"
                      )}
                    >
                      <ShieldCheck aria-hidden="true" className="size-3.5" />
                      <span className="hidden sm:inline">
                        {copy.onlyMyTeamFilter}
                      </span>
                    </button>
                  ) : null}

                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      aria-label={copy.resetFilters}
                      title={copy.resetFilters}
                      className="inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger sm:size-9"
                    >
                      <RotateCcw aria-hidden="true" className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Sub-Filter Strip (Horizontal Scrollable on Mobile) */}
            {activeTab !== "clubs" ? (
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <div className="inj-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  {activeTab === "injuries"
                    ? injurySubTabs.map((sub) => {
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
                              "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-chip-gw font-bold whitespace-nowrap transition-colors sm:text-xs",
                              active
                                ? "border-navy bg-navy text-white shadow-2xs"
                                : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-navy/30 hover:bg-white hover:text-navy"
                            )}
                          >
                            <span>{sub.label}</span>
                            <span
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                                active
                                  ? "bg-white/18 text-pitch"
                                  : "bg-slate-200/80 text-slate-600"
                              )}
                            >
                              {sub.count}
                            </span>
                          </button>
                        );
                      })
                    : cardsSubTabs.map((sub) => {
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
                              "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-chip-gw font-bold whitespace-nowrap transition-colors sm:text-xs",
                              active
                                ? "border-navy bg-navy text-white shadow-2xs"
                                : "border-slate-200 bg-slate-50/80 text-slate-700 hover:border-navy/30 hover:bg-white hover:text-navy"
                            )}
                          >
                            <span>{sub.label}</span>
                            <span
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums",
                                active
                                  ? "bg-white/18 text-gold"
                                  : "bg-slate-200/80 text-slate-600"
                              )}
                            >
                              {sub.count}
                            </span>
                          </button>
                        );
                      })}
                </div>

                <span className="hidden shrink-0 text-chip-gw font-bold text-slate-500 tabular-nums md:inline">
                  {format(copy.resultsCount, {
                    count: filteredPlayers.length,
                  })}
                </span>
              </div>
            ) : null}
          </div>

          {/* ==============================================================
              CONTENT BODY BY ACTIVE TAB (ZERO DUPLICATE MOBILE/DESKTOP DOM)
             ============================================================== */}
          {activeTab === "clubs" ? (
            <ClubAvailabilityGrid
              locale={locale}
              teams={filteredTeams}
              players={board.players}
              ownedIds={ownedIdSet}
              onlyMyTeam={onlyMyTeam}
              onSelectPlayer={(p) => void handleOpenDossier(p)}
              onFindReplacement={handleFindReplacement}
            />
          ) : filteredPlayers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-2xs">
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
              {hasActiveFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetFilters}
                  className="mt-4 h-9 rounded-xl px-4 text-xs font-bold"
                >
                  {copy.resetFilters}
                </Button>
              ) : null}
            </div>
          ) : activeTab === "injuries" ? (
            /* ============================================================
               TAB 1: INJURIES & SUSPENSIONS
               - Mobile (< lg): Structured 2-line Broadcast List (0px scroll)
               - Desktop (lg+): Full-Width Zero-Scroll Broadcast Table
               ============================================================ */
            isDesktop ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full table-fixed border-collapse text-start">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                      <th className="w-[24%] px-4 py-3 text-start">
                        {copy.colPlayer}
                      </th>
                      <th className="w-[14%] px-3 py-3 text-start">
                        {copy.colStatus}
                      </th>
                      <th className="w-[25%] px-3 py-3 text-start">
                        {copy.colDetails}
                      </th>
                      <th className="w-[14%] px-3 py-3 text-start">
                        {copy.colReturn}
                      </th>
                      <th className="w-[7%] px-2 py-3 text-center">
                        {copy.colOwnership}
                      </th>
                      <th className="w-[8%] px-2 py-3 text-center">
                        {copy.colNextFixture}
                      </th>
                      <th className="w-[8%] px-3 py-3 text-end">
                        {copy.colAction}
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
                      const missedTxt = formatMissedMatchesLabel(
                        player.missedMatchesEstimate,
                        copy
                      );
                      const nextFx = player.next3Fixtures[0] ?? null;
                      const isOwned = ownedIdSet.has(player.id);

                      return (
                        <tr
                          key={player.id}
                          className={cn(
                            "inj-row-cv transition-colors hover:bg-slate-50/90",
                            isOwned && "bg-pitch-soft/25"
                          )}
                        >
                          {/* Player Cell */}
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenDossier(player)}
                              className="group flex w-full cursor-pointer items-center gap-2.5 text-start"
                            >
                              <div className="relative size-10.5 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50">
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
                                    className="truncate text-sm font-extrabold text-navy group-hover:text-action"
                                  >
                                    {player.webName}
                                  </span>
                                  {isOwned ? (
                                    <span className="inj-pill-owned shrink-0 rounded px-1.5 py-0.5 text-chip-gw font-extrabold">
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
                                </div>
                              </div>
                            </button>
                          </td>

                          {/* Status & Chance Cell */}
                          <td className="px-3 py-2.5">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
                                  statusChip.className
                                )}
                              >
                                {player.category === "suspended" ? (
                                  <RedCardIcon className="size-3" />
                                ) : null}
                                <span>{statusChip.label}</span>
                              </span>
                              {player.category === "doubtful" &&
                              player.chanceOfPlaying !== null ? (
                                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                                  <div
                                    className="h-full rounded-full bg-gold"
                                    style={{
                                      width: `${Math.min(100, Math.max(0, player.chanceOfPlaying))}%`,
                                    }}
                                  />
                                </div>
                              ) : null}
                            </div>
                          </td>

                          {/* News & Reason Cell */}
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {player.isRecentNews ? (
                                <span className="inj-pill-recent rounded px-1.5 py-0.5 text-chip-gw font-extrabold">
                                  {copy.newBadge}
                                </span>
                              ) : null}
                              <span className="text-xs font-bold leading-snug text-navy">
                                {parsed?.reasonText ?? copy.noOfficialDetails}
                              </span>
                            </div>
                            {ageLabel ? (
                              <p className="mt-0.5 text-chip-gw font-medium text-slate-500">
                                {ageLabel}
                              </p>
                            ) : null}
                          </td>

                          {/* Expected Return Cell */}
                          <td className="px-3 py-2.5">
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1">
                                {player.expectedReturnGw ? (
                                  <span className="rounded-md bg-navy px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch tabular-nums">
                                    {format(copy.returnGwPill, {
                                      gw: player.expectedReturnGw,
                                    })}
                                  </span>
                                ) : null}
                                {parsed?.returnText ? (
                                  <span className="text-xs font-semibold text-slate-700">
                                    {parsed.returnText}
                                  </span>
                                ) : !player.expectedReturnGw ? (
                                  <span className="text-xs font-medium text-slate-400">
                                    {copy.returnUnknown}
                                  </span>
                                ) : null}
                              </div>
                              {missedTxt ? (
                                <p className="text-chip-gw font-semibold text-slate-500">
                                  {missedTxt}
                                </p>
                              ) : null}
                            </div>
                          </td>

                          {/* Ownership */}
                          <td className="px-2 py-2.5 text-center">
                            <span
                              dir="ltr"
                              className="text-xs font-extrabold text-navy tabular-nums"
                            >
                              {player.selectedByPercent.toFixed(1)}%
                            </span>
                          </td>

                          {/* Next Fixture */}
                          <td className="px-2 py-2.5 text-center">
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

                          {/* Action */}
                          <td className="px-3 py-2.5 text-end">
                            <button
                              type="button"
                              onClick={() => handleFindReplacement(player)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-chip-gw font-bold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white active:scale-95"
                            >
                              <ArrowLeftRight
                                aria-hidden="true"
                                className="size-3"
                              />
                              <span>{copy.actionReplace}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Mobile Zero-Horizontal-Scroll 2-Line Broadcast List Rows */
              <div className="space-y-2">
                {visiblePlayers.map((player) => {
                  const statusChip = resolveStatusChip(player, copy);
                  const parsed = parseInjuryDetails(player, locale, dictionary);
                  const ageLabel = formatNewsAgeLabel(
                    player.newsAddedIso,
                    copy
                  );
                  const missedTxt = formatMissedMatchesLabel(
                    player.missedMatchesEstimate,
                    copy
                  );
                  const isOwned = ownedIdSet.has(player.id);

                  return (
                    <article
                      key={player.id}
                      className={cn(
                        "inj-row-cv rounded-2xl border bg-white p-3 shadow-2xs",
                        isOwned
                          ? "border-pitch-strong/45 bg-pitch-soft/15"
                          : "border-slate-200/85"
                      )}
                    >
                      {/* Row 1: Identity + Status Pill */}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void handleOpenDossier(player)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start"
                        >
                          <div className="relative size-10.5 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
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
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-chip-gw font-semibold text-slate-500">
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
                        </button>

                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-chip-gw font-extrabold whitespace-nowrap",
                            statusChip.className
                          )}
                        >
                          {player.category === "suspended" ? (
                            <RedCardIcon className="size-3" />
                          ) : null}
                          <span>{statusChip.label}</span>
                        </span>
                      </div>

                      {/* Row 2: Reason + Return GW + 1-Tap Replace */}
                      <div className="mt-2.5 flex items-end justify-between gap-2 border-t border-slate-100 pt-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs font-bold leading-snug text-navy">
                            {parsed?.reasonText ?? copy.noOfficialDetails}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-chip-gw font-semibold text-slate-600">
                            {player.expectedReturnGw ? (
                              <span className="rounded-md bg-navy px-1.5 py-0.5 font-extrabold text-pitch tabular-nums">
                                {format(copy.returnGwPill, {
                                  gw: player.expectedReturnGw,
                                })}
                              </span>
                            ) : null}
                            {parsed?.returnText ? (
                              <span>{parsed.returnText}</span>
                            ) : null}
                            {missedTxt ? (
                              <span className="text-slate-500">
                                · {missedTxt}
                              </span>
                            ) : null}
                            {ageLabel ? (
                              <span className="text-slate-400">
                                · {ageLabel}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleFindReplacement(player)}
                          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-chip-gw font-bold text-navy active:scale-95"
                        >
                          <ArrowLeftRight
                            aria-hidden="true"
                            className="size-3"
                          />
                          <span>{copy.actionReplace}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : /* ============================================================
               TAB 2: YELLOW CARDS & DISCIPLINARY TABLE
               - Mobile (< lg): Sharp 4-column table (0px horizontal scroll)
               - Desktop (lg+): Full 8-column table with YellowCardMeter
               ============================================================ */
          isDesktop ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <table className="w-full table-fixed border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                    <th className="w-[25%] px-4 py-3 text-start">
                      {copy.colPlayer}
                    </th>
                    <th className="w-[19%] px-3 py-3 text-start">
                      {copy.colYellowProgress}
                    </th>
                    <th className="w-[15%] px-3 py-3 text-start">
                      {copy.colDisciplineStatus}
                    </th>
                    <th className="w-[6%] px-2 py-3 text-center">
                      {copy.colRedCards}
                    </th>
                    <th className="w-[11%] px-2 py-3 text-center">
                      {copy.colResetIn}
                    </th>
                    <th className="w-[8%] px-2 py-3 text-center">
                      {copy.colCardsPer90}
                    </th>
                    <th className="w-[7%] px-2 py-3 text-center">
                      {copy.colOwnership}
                    </th>
                    <th className="w-[9%] px-3 py-3 text-center">
                      {copy.colNextFixture}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePlayers.map((player) => {
                    const risk = resolveRiskPill(player, copy);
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
                                  <span className="inj-pill-owned shrink-0 rounded px-1.5 py-0.5 text-chip-gw font-extrabold">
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
                              {format(copy.cardsOfThreshold, {
                                count: player.yellowCards,
                                threshold: player.activeThreshold,
                              })}
                            </span>
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold whitespace-nowrap",
                              risk.className
                            )}
                          >
                            {risk.label}
                          </span>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          {player.redCards > 0 ? (
                            <span
                              title={format(copy.redsTooltip, {
                                count: player.redCards,
                              })}
                              dir="ltr"
                              className="inj-card-red-chip inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-heading text-xs font-black tabular-nums"
                            >
                              {player.redCards}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-300">–</span>
                          )}
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          <span className="text-xs font-bold text-slate-600 tabular-nums">
                            {player.matchesUntilReset > 0
                              ? format(copy.resetAfterMatch, {
                                  matches: player.matchesUntilReset,
                                  cutoff: player.activeCutoffMatch,
                                })
                              : copy.resetCompleted}
                          </span>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          <span
                            dir="ltr"
                            className="text-xs font-bold text-slate-700 tabular-nums"
                          >
                            {player.yellowsPer90 > 0
                              ? player.yellowsPer90.toFixed(2)
                              : "–"}
                          </span>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          <span
                            dir="ltr"
                            className="text-xs font-extrabold text-navy tabular-nums"
                          >
                            {player.selectedByPercent.toFixed(1)}%
                          </span>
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
            /* Mobile Razor-Sharp 4-Column Disciplinary Table (Zero Horizontal Scroll) */
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <table className="w-full table-fixed border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-chip-gw font-extrabold text-slate-600">
                    <th className="w-[44%] px-3 py-2.5 text-start">
                      {copy.colPlayer}
                    </th>
                    <th className="w-[22%] px-1.5 py-2.5 text-center">
                      {copy.colYellowProgress}
                    </th>
                    <th className="w-[20%] px-1.5 py-2.5 text-center">
                      {copy.colDisciplineStatus}
                    </th>
                    <th className="w-[14%] px-2 py-2.5 text-end">
                      {copy.colResetIn}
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
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <div className="relative size-8.5 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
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

                        <td className="px-1.5 py-2 text-center">
                          <div className="flex flex-col items-center gap-0.5">
                            <div className="flex items-center gap-1">
                              <span
                                dir="ltr"
                                className="font-heading text-xs font-black text-navy tabular-nums"
                              >
                                {format(copy.cardsOfThreshold, {
                                  count: player.yellowCards,
                                  threshold: player.activeThreshold,
                                })}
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

                        <td className="px-1.5 py-2 text-center">
                          <span
                            className={cn(
                              "inline-block max-w-full truncate rounded-full px-1.5 py-0.5 text-chip-gw font-extrabold",
                              risk.className
                            )}
                          >
                            {risk.label}
                          </span>
                        </td>

                        <td className="px-2 py-2 text-end">
                          <span className="text-chip-gw font-bold text-slate-600 tabular-nums">
                            {player.matchesUntilReset > 0
                              ? format(copy.resetAfterMatch, {
                                  matches: player.matchesUntilReset,
                                  cutoff: player.activeCutoffMatch,
                                })
                              : copy.resetCompleted}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Progressive Load More Button */}
          {activeTab !== "clubs" && remainingCount > 0 ? (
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
          MODALS (My Team ID, Fit Replacement Finder, Full Dossier, Compare)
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
            if (item) handleFindReplacement(item);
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
