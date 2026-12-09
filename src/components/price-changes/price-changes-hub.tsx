"use client";

import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import dynamic from "next/dynamic";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  ChevronDown,
  ImageDown,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
} from "lucide-react";
import { Container } from "@/components/container";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { normalizeSearchToken } from "@/lib/player-names";
import type { PlayerBoardItem, PlayerHistoryItem } from "@/lib/player-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import type {
  ManagerSquadPriceShield,
  PriceChangePlayerItem,
  PriceChangesBoardData,
  SquadPlayerValueShield,
} from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";
import { MyTeamIdDialog, MyTeamMoversStrip } from "./my-team-movers-strip";
import {
  CollapsibleMarketCharts,
  formatCompactSigned,
  PlayerRowInteractiveCharts,
  ThreeNightSparkline,
} from "./price-charts";
import { PriceChangeCountdown } from "./price-countdown";
import { PriceHistoryPanel } from "./price-history-panel";
import { PriceReplacementDialog } from "./price-replacement-dialog";

const SavePriceCardDialog = dynamic(
  () =>
    import("./save-price-card-dialog").then((m) => m.SavePriceCardDialog),
  { ssr: false }
);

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

type MainTab = "predictions" | "recent";
type DirectionFilter = "all" | "risers" | "fallers" | "locked";
type TableSortKey = "progress" | "status" | "price" | "speed" | "xpts";

const WATCHLIST_STORAGE_KEY = "dfpl:price-watchlist:v1";
const GUEST_MANAGER_STORAGE_KEY = "dfpl:price-manager-id:v1";
const PAGE_BATCH = 40;

function resolveStatusBadge(
  player: PriceChangePlayerItem,
  copy: Dictionary["priceChanges"]
): { label: string; className: string; isLocked?: boolean } {
  if (player.lockedUntilIso) {
    return {
      label: copy.statusPriceLocked,
      className: "pc-pill-lock",
      isLocked: true,
    };
  }
  const l = player.tonightLikelihood;
  const pct = player.priceChangePercent;

  if (l >= 5 || pct >= 100) {
    return {
      label: copy.statusVeryLikelyRise,
      className: "pc-status-rise-solid",
    };
  }
  if (l === 4 || pct >= 94) {
    return {
      label: copy.statusLikelyRise,
      className: "pc-pill-rise",
    };
  }
  if (l <= -5 || pct <= -100) {
    return {
      label: copy.statusVeryLikelyDrop,
      className: "pc-status-drop-solid",
    };
  }
  if (l === -4 || pct <= -94) {
    return {
      label: copy.statusLikelyDrop,
      className: "pc-pill-fall",
    };
  }
  if (l === 3 && pct >= 60) {
    return {
      label: copy.statusRising,
      className: "pc-pill-rise",
    };
  }
  if (l === -3 && pct <= -60) {
    return {
      label: copy.statusDropping,
      className: "pc-pill-fall",
    };
  }

  return {
    label: copy.statusUnlikely,
    className: "bg-slate-100 text-slate-600",
  };
}

function shortAssessmentTag(
  player: PriceChangePlayerItem,
  copy: Dictionary["priceChanges"]
): { label: string; className: string } | null {
  switch (player.verdict) {
    case "smart_buy":
      return { label: copy.verdictGoodPick, className: "pc-pill-rise" };
    case "bandwagon_trap":
      return { label: copy.verdictToughRun, className: "pc-pill-gold" };
    case "hold_shield":
      return {
        label: copy.verdictHold,
        className: "border border-sky/30 bg-sky-soft text-sky-strong",
      };
    case "justified_sell":
      return { label: copy.verdictSell, className: "pc-pill-fall" };
    default:
      return null;
  }
}

export function PriceChangesHub({
  locale,
  initialBoard,
  initialShield,
}: {
  locale: Locale;
  initialBoard: PriceChangesBoardData;
  initialShield: ManagerSquadPriceShield | null;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [, startTransition] = useTransition();

  const [board, setBoard] = useState<PriceChangesBoardData>(initialBoard);
  const [refreshing, setRefreshing] = useState(false);

  // Squad state (auto-loaded if linked on account, or entered via "My Team" modal)
  const [shield, setShield] = useState<ManagerSquadPriceShield | null>(
    initialShield
  );
  const [shieldLoading, setShieldLoading] = useState(false);
  const [shieldError, setShieldError] = useState<string | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);

  // Clean 2-tab & single-row filter state
  const [activeTab, setActiveTab] = useState<MainTab>("predictions");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [direction, setDirection] = useState<DirectionFilter>("all");
  const [onlyMyTeam, setOnlyMyTeam] = useState(false);
  const [onlyWatchlist, setOnlyWatchlist] = useState(false);
  const [positionId, setPositionId] = useState<number>(0);
  const [teamId, setTeamId] = useState<number>(0);

  // Sortable table columns + inline expanded interactive chart row
  const [sortKey, setSortKey] = useState<TableSortKey>("progress");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [expandedPlayerId, setExpandedPlayerId] = useState<number | null>(null);
  const [chartsOpen, setChartsOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);

  // Watchlist persisted locally
  const [watchlist, setWatchlist] = useState<Set<number>>(() => new Set());

  // Modals
  const [shareOpen, setShareOpen] = useState(false);
  const [replacementTarget, setReplacementTarget] = useState<{
    player: PriceChangePlayerItem;
    sellPriceTenths: number;
  } | null>(null);

  // Lazy-loaded full PlayerDialog & PlayerCompareDialog catalog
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

  const fetchManagerShield = useCallback(
    async (managerId: number, persistGuest = true): Promise<boolean> => {
      setShieldLoading(true);
      setShieldError(null);
      try {
        const res = await fetch(
          `/api/price-changes/squad?managerId=${managerId}`
        );
        if (!res.ok) {
          setShieldError(copy.myTeamLoadError);
          return false;
        }
        const json = (await res.json()) as { data?: ManagerSquadPriceShield };
        if (json.data) {
          setShield(json.data);
          if (persistGuest) {
            try {
              window.localStorage.setItem(
                GUEST_MANAGER_STORAGE_KEY,
                String(managerId)
              );
            } catch {
              // Ignore storage errors
            }
          }
          return true;
        }
        return false;
      } catch {
        setShieldError(copy.myTeamLoadError);
        return false;
      } finally {
        setShieldLoading(false);
      }
    },
    [copy.myTeamLoadError]
  );

  // Hydrate Watchlist & saved guest FPL ID once on mount
  useEffect(() => {
    try {
      const rawWatch = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
      if (rawWatch) {
        const parsed = JSON.parse(rawWatch) as unknown;
        if (Array.isArray(parsed)) {
          const clean = parsed.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n)
          );
          setWatchlist(new Set(clean));
        }
      }
    } catch {
      // Ignore
    }

    if (!initialShield) {
      try {
        const savedId = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
        if (savedId && /^\d+$/.test(savedId)) {
          void fetchManagerShield(Number(savedId), false);
        }
      } catch {
        // Ignore
      }
    }
  }, [initialShield, fetchManagerShield]);

  // Keyboard `/` search shortcut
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

  // Silent 15-minute live auto-refresh while tab is visible
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/price-changes");
        if (!res.ok) return;
        const json = (await res.json()) as { data?: PriceChangesBoardData };
        if (json.data && Array.isArray(json.data.players)) {
          setBoard(json.data);
        }
      } catch {
        // Silent
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleManualRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await fetch("/api/price-changes?refresh=1");
      if (res.ok) {
        const json = (await res.json()) as { data?: PriceChangesBoardData };
        if (json.data && Array.isArray(json.data.players)) {
          setBoard(json.data);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const handleClearManager = useCallback(() => {
    setShield(null);
    setShieldError(null);
    setOnlyMyTeam(false);
    try {
      window.localStorage.removeItem(GUEST_MANAGER_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const handleToggleMyTeam = useCallback(() => {
    if (!shield) {
      setTeamModalOpen(true);
      return;
    }
    setOnlyMyTeam((prev) => !prev);
    setVisibleCount(PAGE_BATCH);
  }, [shield]);

  const toggleWatch = useCallback((playerId: number) => {
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      try {
        window.localStorage.setItem(
          WATCHLIST_STORAGE_KEY,
          JSON.stringify([...next])
        );
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const ensureCatalogLoaded = useCallback(async (): Promise<
    PlayerBoardItem[]
  > => {
    if (catalogCacheRef.current) return catalogCacheRef.current;
    try {
      const res = await fetch("/api/price-changes/catalog");
      if (!res.ok) return [];
      const json = (await res.json()) as { data?: PlayerBoardItem[] };
      const list = Array.isArray(json.data) ? json.data : [];
      catalogCacheRef.current = list;
      setCatalogPlayers(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const handleOpenDossier = useCallback(async (player: PriceChangePlayerItem) => {
    setDossierHistory(null);
    if (catalogCacheRef.current) {
      const found =
        catalogCacheRef.current.find((p) => p.id === player.id) ?? null;
      if (found) setDossierPlayer(found);
    } else {
      try {
        const res = await fetch(
          `/api/price-changes/catalog?playerId=${player.id}`
        );
        if (res.ok) {
          const json = (await res.json()) as { data?: PlayerBoardItem };
          if (json.data) setDossierPlayer(json.data);
        }
      } catch {
        // Ignore
      }
    }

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

  const squadMap = useMemo(() => {
    const map = new Map<number, SquadPlayerValueShield>();
    if (!shield) return map;
    for (const sp of shield.players) {
      map.set(sp.playerId, sp);
    }
    return map;
  }, [shield]);

  const ownedIdSet = useMemo(() => new Set(squadMap.keys()), [squadMap]);

  const handleFindReplacement = useCallback(
    (player: PriceChangePlayerItem) => {
      const owned = squadMap.get(player.id);
      setReplacementTarget({
        player,
        sellPriceTenths: owned?.sellingPrice ?? player.nowCost,
      });
    },
    [squadMap]
  );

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
          `${p.webName} ${p.fullName} ${p.webNameAr ?? ""} ${p.teamShort} ${p.teamName} ${p.teamNameAr ?? ""}`
        )
      );
    }
    return map;
  }, [board.players]);

  const filteredPlayers = useMemo(() => {
    const q = normalizeSearchToken(deferredSearch);
    const list = board.players.filter((p) => {
      if (onlyMyTeam && !squadMap.has(p.id)) return false;
      if (onlyWatchlist && !watchlist.has(p.id)) return false;

      if (activeTab === "predictions") {
        if (direction === "risers" && (p.lockedUntilIso || p.priceChangePercent <= 0)) {
          return false;
        }
        if (direction === "fallers" && (p.lockedUntilIso || p.priceChangePercent >= 0)) {
          return false;
        }
        if (direction === "locked" && !p.lockedUntilIso) {
          return false;
        }
      } else {
        if (direction === "risers" && p.costChangeEvent <= 0 && p.costChangeStart <= 0) {
          return false;
        }
        if (direction === "fallers" && p.costChangeEvent >= 0 && p.costChangeStart >= 0) {
          return false;
        }
      }

      if (positionId !== 0 && p.positionId !== positionId) return false;
      if (teamId !== 0 && p.teamId !== teamId) return false;

      if (q) {
        const hay = searchIndex.get(p.id) ?? "";
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    const mult = sortDir === "desc" ? -1 : 1;

    sorted.sort((a, b) => {
      switch (sortKey) {
        case "status": {
          const sa = Math.abs(a.tonightLikelihood) * 1000 + Math.abs(a.priceChangePercent);
          const sb = Math.abs(b.tonightLikelihood) * 1000 + Math.abs(b.priceChangePercent);
          return (sa - sb) * mult;
        }
        case "price":
          return (a.nowCost - b.nowCost) * mult;
        case "speed":
          return (
            (Math.abs(a.hourlyTransferRate) - Math.abs(b.hourlyTransferRate)) *
            mult
          );
        case "xpts":
          return (a.gwXpts - b.gwXpts) * mult;
        default: {
          if (direction === "risers") {
            return (a.priceChangePercent - b.priceChangePercent) * mult;
          }
          if (direction === "fallers") {
            return (
              (Math.abs(a.priceChangePercent) - Math.abs(b.priceChangePercent)) *
              mult
            );
          }
          return (
            (Math.abs(a.priceChangePercent) - Math.abs(b.priceChangePercent)) *
              mult ||
            Math.abs(b.hourlyTransferRate) - Math.abs(a.hourlyTransferRate)
          );
        }
      }
    });

    return sorted;
  }, [
    board.players,
    activeTab,
    direction,
    onlyMyTeam,
    onlyWatchlist,
    positionId,
    teamId,
    deferredSearch,
    searchIndex,
    sortKey,
    sortDir,
    squadMap,
    watchlist,
  ]);

  function toggleSort(key: TableSortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  const hasActiveFilters =
    direction !== "all" ||
    onlyMyTeam ||
    onlyWatchlist ||
    positionId !== 0 ||
    teamId !== 0 ||
    searchQuery.trim().length > 0;

  const resetFilters = useCallback(() => {
    setDirection("all");
    setOnlyMyTeam(false);
    setOnlyWatchlist(false);
    setPositionId(0);
    setTeamId(0);
    setSearchQuery("");
    setSortKey("progress");
    setSortDir("desc");
    setVisibleCount(PAGE_BATCH);
  }, []);

  const visiblePlayers = filteredPlayers.slice(0, visibleCount);
  const remainingCount = Math.max(
    0,
    filteredPlayers.length - visiblePlayers.length
  );

  // Show Purchase & Selling Price columns when My Team is active (exact Official FPL match)
  const showMyTeamPriceCols = Boolean(shield && onlyMyTeam);
  const totalColSpan = showMyTeamPriceCols ? 10 : 8;

  const replacementBudgetTenths = replacementTarget
    ? replacementTarget.sellPriceTenths + (shield ? shield.bankTenths : 5)
    : 0;

  const SortIcon = ({ col }: { col: TableSortKey }) => {
    if (sortKey !== col) {
      return <ArrowUpDown aria-hidden="true" className="size-3 opacity-45" />;
    }
    return sortDir === "desc" ? (
      <ArrowDown aria-hidden="true" className="size-3 text-pitch-strong" />
    ) : (
      <ArrowUp aria-hidden="true" className="size-3 text-pitch-strong" />
    );
  };

  return (
    <div className="min-h-screen bg-canvas pb-14">
      {/* ================================================================
          COMPACT BROADCAST HERO (Zero KPI boxes, zero clutter)
         ================================================================ */}
      <section className="bg-hero-arena text-white">
        <Container className="py-4 md:py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-sans text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                {copy.heroTitle}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/15 px-2.5 py-0.5 text-chip-gw font-extrabold text-pitch">
                <span
                  aria-hidden="true"
                  className="size-1.5 animate-pulse rounded-full bg-pitch"
                />
                {copy.liveCadencePill}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="btn-save-image inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white"
              >
                <ImageDown aria-hidden="true" className="size-3.5 text-pitch" />
                <span>{copy.saveImageAction}</span>
              </button>

              <button
                type="button"
                onClick={handleManualRefresh}
                disabled={refreshing}
                aria-label={copy.refreshAction}
                className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-2.5 text-xs font-bold text-white/90 transition-colors hover:bg-white/16 disabled:opacity-60"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("size-3.5", refreshing && "animate-spin")}
                />
                <span className="hidden sm:inline">
                  {refreshing ? copy.refreshingAction : copy.refreshAction}
                </span>
              </button>
            </div>
          </div>
        </Container>
      </section>

      {/* ================================================================
          CLEAN WORKSPACE: Search -> 2 Tabs -> 1 Filter Row -> Table Immediately
         ================================================================ */}
      <Container className="mt-4 space-y-3">
        {/* Search Input + 2 Official-Style Tabs */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12 md:items-center">
          <div className="relative md:col-span-5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-slate-400"
            />
            <Input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_BATCH);
              }}
              placeholder={copy.searchPlaceholder}
              className="h-11 rounded-2xl border-slate-200 bg-white ps-10 text-sm shadow-2xs"
            />
          </div>

          {/* Strictly 2 Equal Tabs (Never Clips on Narrow Phones) */}
          <div
            role="tablist"
            aria-label={copy.tabsAria}
            className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/90 p-1 md:col-span-7"
          >
            {(
              [
                { key: "predictions", label: copy.tabPredictions },
                { key: "recent", label: copy.tabRecent },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => startTransition(() => setActiveTab(tab.key))}
                  className={cn(
                    "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-all sm:text-sm",
                    active
                      ? "bg-white text-navy shadow-xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Single Clean Horizontal Filter Strip */}
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
          {/* Rise & Drop Select */}
          <select
            aria-label={copy.directionAll}
            value={direction}
            onChange={(e) => {
              setDirection(e.target.value as DirectionFilter);
              setVisibleCount(PAGE_BATCH);
            }}
            className={cn(
              "h-9 shrink-0 cursor-pointer rounded-xl border px-2.5 text-xs font-bold focus:outline-none",
              direction !== "all"
                ? "border-navy bg-navy text-white"
                : "border-slate-200 bg-white text-navy"
            )}
          >
            <option value="all">{copy.directionAll}</option>
            <option value="risers">{copy.directionRisers}</option>
            <option value="fallers">{copy.directionFallers}</option>
            {activeTab === "predictions" ? (
              <option value="locked">{copy.directionLocked}</option>
            ) : null}
          </select>

          {/* My Team 1-Tap Filter / ID Prompt */}
          <button
            type="button"
            onClick={handleToggleMyTeam}
            className={cn(
              "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition-colors",
              onlyMyTeam
                ? "border-pitch-strong bg-pitch text-navy-deep"
                : shield
                  ? "border-navy/25 bg-navy/5 text-navy hover:bg-navy/10"
                  : "border-slate-200 bg-white text-navy hover:border-navy/30"
            )}
          >
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            <span>{copy.filterMyTeam}</span>
          </button>

          {/* Watchlist Pill */}
          <button
            type="button"
            onClick={() => {
              setOnlyWatchlist((w) => !w);
              setVisibleCount(PAGE_BATCH);
            }}
            className={cn(
              "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition-colors",
              onlyWatchlist
                ? "border-gold bg-gold-soft text-gold-strong"
                : "border-slate-200 bg-white text-navy hover:border-navy/30"
            )}
          >
            <Star
              aria-hidden="true"
              className={cn("size-3.5", onlyWatchlist && "fill-current")}
            />
            <span>{copy.filterWatchlist}</span>
            {watchlist.size > 0 ? (
              <span dir="ltr" className="text-chip-gw tabular-nums opacity-80">
                ({watchlist.size})
              </span>
            ) : null}
          </button>

          {/* Position Select */}
          <select
            aria-label={copy.filterAllPositions}
            value={positionId}
            onChange={(e) => {
              setPositionId(Number(e.target.value));
              setVisibleCount(PAGE_BATCH);
            }}
            className={cn(
              "h-9 shrink-0 cursor-pointer rounded-xl border px-2.5 text-xs font-bold focus:outline-none",
              positionId !== 0
                ? "border-navy bg-navy text-white"
                : "border-slate-200 bg-white text-navy"
            )}
          >
            <option value={0}>{copy.filterAllPositions}</option>
            <option value={1}>{copy.posGkp}</option>
            <option value={2}>{copy.posDef}</option>
            <option value={3}>{copy.posMid}</option>
            <option value={4}>{copy.posFwd}</option>
          </select>

          {/* Clubs Select */}
          <select
            aria-label={copy.filterAllClubs}
            value={teamId}
            onChange={(e) => {
              setTeamId(Number(e.target.value));
              setVisibleCount(PAGE_BATCH);
            }}
            className={cn(
              "h-9 shrink-0 cursor-pointer rounded-xl border px-2.5 text-xs font-bold focus:outline-none",
              teamId !== 0
                ? "border-navy bg-navy text-white"
                : "border-slate-200 bg-white text-navy"
            )}
          >
            <option value={0}>{copy.filterAllClubs}</option>
            {board.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.shortName}
              </option>
            ))}
          </select>

          {/* Reset */}
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-2.5 text-xs font-bold text-slate-600 hover:bg-slate-200 hover:text-navy"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              <span>{copy.resetFilters}</span>
            </button>
          ) : null}
        </div>

        {/* ================================================================
            MY SQUAD MINI-CARDS STRIP — SHOWN ONLY WHEN USER HAS ENTERED FPL ID
           ================================================================ */}
        {shield ? (
          <MyTeamMoversStrip
            locale={locale}
            shield={shield}
            playerById={playerById}
            onSelectPlayer={(p) => {
              setActiveTab("predictions");
              setExpandedPlayerId((prev) => (prev === p.id ? null : p.id));
              setOnlyMyTeam(true);
            }}
            onOpenChangeTeam={() => setTeamModalOpen(true)}
            onClearTeam={handleClearManager}
          />
        ) : null}

        {/* ================================================================
            TAB 1: UNIFIED OFFICIAL-STYLE PREDICTIONS TABLE + LIVE CHARTS
           ================================================================ */}
        {activeTab === "predictions" ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs">
            {/* Table Card Top Bar: Countdown + Live Market Charts Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-3.5 py-3 sm:px-4">
              <PriceChangeCountdown
                nextDeadlineIso={board.nextDeadlineIso}
                fetchedAtIso={board.fetchedAtIso}
                locale={locale}
                variant="card"
              />

              <button
                type="button"
                onClick={() => setChartsOpen((prev) => !prev)}
                aria-expanded={chartsOpen}
                className={cn(
                  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                  chartsOpen
                    ? "border-navy bg-navy text-white"
                    : "border-slate-200 bg-slate-50 text-navy hover:border-navy/30 hover:bg-slate-100"
                )}
              >
                <BarChart3
                  aria-hidden="true"
                  className={cn(
                    "size-4",
                    chartsOpen ? "text-pitch" : "text-pitch-strong"
                  )}
                />
                <span>
                  {chartsOpen ? copy.chartsToggleClose : copy.chartsToggleOpen}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 transition-transform duration-200",
                    chartsOpen && "rotate-180"
                  )}
                />
              </button>
            </div>

            {/* Collapsible BiDi-Fixed Live Market Charts Drawer */}
            {chartsOpen ? (
              <CollapsibleMarketCharts
                summary={board.summary}
                players={board.players}
                locale={locale}
                onSelectPlayer={(p) => {
                  setExpandedPlayerId(p.id);
                  setSearchQuery(p.webName);
                  setChartsOpen(false);
                }}
              />
            ) : null}

            {/* Empty State OR Unified Pinned-Column Sortable Table */}
            {filteredPlayers.length === 0 ? (
              <div className="p-10 text-center">
                <h3 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                  {onlyWatchlist
                    ? copy.emptyWatchlistTitle
                    : copy.emptyFilteredTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                  {onlyWatchlist
                    ? copy.emptyWatchlistBody
                    : copy.emptyFilteredBody}
                </p>
                {hasActiveFilters && !onlyWatchlist ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={resetFilters}
                    className="btn-tactile-navy mt-4 h-9 rounded-xl px-4 text-xs font-bold"
                  >
                    {copy.resetFilters}
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[var(--pc-table-min-w)] border-collapse text-start lg:min-w-full">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/95 text-chip-gw font-extrabold text-slate-500">
                        <th className="pc-sticky-col sticky start-0 z-10 bg-slate-50 py-2.5 ps-3 pe-2 text-start">
                          {copy.colPlayer}
                        </th>
                        <th className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSort("status")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                          >
                            <span>{copy.colStatus}</span>
                            <SortIcon col="status" />
                          </button>
                        </th>
                        <th className="w-32 px-2.5 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSort("progress")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                          >
                            <span>{copy.colProgress}</span>
                            <SortIcon col="progress" />
                          </button>
                        </th>
                        <th className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSort("price")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                          >
                            <span>{copy.colPrice}</span>
                            <SortIcon col="price" />
                          </button>
                        </th>
                        {showMyTeamPriceCols ? (
                          <>
                            <th className="px-2 py-2.5 text-center">
                              {copy.colPurchasePrice}
                            </th>
                            <th className="px-2 py-2.5 text-center">
                              {copy.colSellingPrice}
                            </th>
                          </>
                        ) : null}
                        <th className="px-2 py-2.5 text-center">
                          {copy.colTrend}
                        </th>
                        <th className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSort("speed")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                          >
                            <span>{copy.colSpeed}</span>
                            <SortIcon col="speed" />
                          </button>
                        </th>
                        <th className="px-2 py-2.5 text-center">
                          {copy.colFixtures}
                        </th>
                        <th className="py-2.5 ps-2 pe-3 text-center">
                          <button
                            type="button"
                            onClick={() => toggleSort("xpts")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-navy"
                          >
                            <span>{copy.colXpts}</span>
                            <SortIcon col="xpts" />
                          </button>
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {visiblePlayers.map((player) => {
                        const isExpanded = expandedPlayerId === player.id;
                        const isWatched = watchlist.has(player.id);
                        const squadEntry = squadMap.get(player.id);
                        const isLocked = Boolean(player.lockedUntilIso);
                        const isRising = player.priceChangePercent >= 0;
                        const absPct = Math.min(
                          100,
                          Math.abs(player.priceChangePercent)
                        );
                        const statusMeta = resolveStatusBadge(player, copy);
                        const assessTag = shortAssessmentTag(player, copy);

                        return (
                          <Fragment key={player.id}>
                            <tr
                              onClick={() =>
                                setExpandedPlayerId((prev) =>
                                  prev === player.id ? null : player.id
                                )
                              }
                              aria-expanded={isExpanded}
                              className={cn(
                                "pc-row-cv group cursor-pointer border-b border-slate-100 transition-colors hover:bg-slate-50/90",
                                isExpanded && "bg-slate-50"
                              )}
                            >
                              {/* Pinned Player Column */}
                              <td
                                className={cn(
                                  "pc-sticky-col sticky start-0 z-10 py-2.5 ps-2.5 pe-2 transition-colors",
                                  isExpanded
                                    ? "bg-slate-50"
                                    : "bg-white group-hover:bg-slate-50"
                                )}
                              >
                                <div className="flex items-center gap-1.5 sm:gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleWatch(player.id);
                                    }}
                                    aria-label={format(
                                      isWatched
                                        ? copy.watchRemoveAria
                                        : copy.watchAddAria,
                                      { name: player.webName }
                                    )}
                                    className={cn(
                                      "inline-flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors",
                                      isWatched
                                        ? "text-gold-strong"
                                        : "text-slate-300 hover:text-navy"
                                    )}
                                  >
                                    <Star
                                      aria-hidden="true"
                                      className={cn(
                                        "size-3.5",
                                        isWatched && "fill-current"
                                      )}
                                    />
                                  </button>

                                  <div className="relative size-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                    <PlayerImage
                                      code={player.code}
                                      alt={player.webName}
                                      size={110}
                                      className="size-full object-cover object-top"
                                    />
                                    {player.status !== "a" ? (
                                      <span
                                        aria-hidden="true"
                                        className={cn(
                                          "absolute end-0.5 top-0.5 size-2 rounded-full ring-1 ring-white",
                                          player.chanceOfPlaying !== null &&
                                            player.chanceOfPlaying >= 75
                                            ? "bg-status-doubtful"
                                            : "bg-danger"
                                        )}
                                      />
                                    ) : null}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1">
                                      <span
                                        dir="ltr"
                                        className="truncate text-xs font-extrabold text-navy sm:text-sm"
                                      >
                                        {player.webName}
                                      </span>
                                      <ChevronDown
                                        aria-hidden="true"
                                        className={cn(
                                          "size-3.5 shrink-0 text-slate-400 transition-transform duration-200",
                                          isExpanded && "rotate-180 text-navy"
                                        )}
                                      />
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1">
                                      <TeamBadge
                                        code={player.teamCode}
                                        shortName={player.teamShort}
                                        className="size-3.5"
                                      />
                                      <span
                                        dir="ltr"
                                        className="text-chip-gw font-semibold text-slate-500"
                                      >
                                        {player.teamShort}
                                      </span>
                                      <PositionBadge
                                        positionId={player.positionId}
                                        label={player.positionShort}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* Official-Style Status Pill */}
                              <td className="px-2 py-2.5 text-center">
                                <span
                                  className={cn(
                                    "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-chip-gw font-extrabold whitespace-nowrap",
                                    statusMeta.className
                                  )}
                                >
                                  {statusMeta.isLocked ? (
                                    <Lock
                                      aria-hidden="true"
                                      className="size-3 shrink-0"
                                    />
                                  ) : null}
                                  {statusMeta.label}
                                </span>
                              </td>

                              {/* Progress % + Live Bar */}
                              <td className="px-2.5 py-2.5">
                                <div className="flex flex-col items-center gap-1">
                                  <span
                                    dir="ltr"
                                    className={cn(
                                      "rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums",
                                      isLocked
                                        ? "pc-pill-lock"
                                        : player.priceChangePercent >= 100
                                          ? "pc-status-rise-solid"
                                          : player.priceChangePercent <= -100
                                            ? "pc-status-drop-solid"
                                            : isRising
                                              ? "pc-pill-rise"
                                              : "pc-pill-fall"
                                    )}
                                  >
                                    {player.priceChangePercent > 0 ? "+" : ""}
                                    {player.priceChangePercent.toFixed(1)}%
                                  </span>
                                  <div className="pc-progress-track w-24">
                                    <div
                                      className={cn(
                                        isLocked
                                          ? "pc-progress-fill-lock"
                                          : isRising
                                            ? "pc-progress-fill-rise"
                                            : "pc-progress-fill-fall",
                                        absPct >= 85 &&
                                          !isLocked &&
                                          "pc-progress-shimmer"
                                      )}
                                      style={{
                                        width: `${Math.max(4, absPct)}%`,
                                      }}
                                    />
                                  </div>
                                </div>
                              </td>

                              {/* Current Price */}
                              <td className="px-2 py-2.5 text-center text-xs font-extrabold text-navy tabular-nums sm:text-sm">
                                <span dir="ltr">
                                  {formatTenthsPrice(player.nowCost)}
                                </span>
                              </td>

                              {/* Purchase & Selling Price (when My Team active) */}
                              {showMyTeamPriceCols ? (
                                <>
                                  <td className="px-2 py-2.5 text-center text-xs font-semibold text-slate-600 tabular-nums sm:text-sm">
                                    <span dir="ltr">
                                      {squadEntry
                                        ? formatTenthsPrice(
                                            squadEntry.purchasePrice
                                          )
                                        : "–"}
                                    </span>
                                  </td>
                                  <td className="px-2 py-2.5 text-center tabular-nums">
                                    {squadEntry ? (
                                      <div className="flex flex-col items-center">
                                        <span
                                          dir="ltr"
                                          className="text-xs font-extrabold text-pitch-strong sm:text-sm"
                                        >
                                          {formatTenthsPrice(
                                            squadEntry.sellingPrice
                                          )}
                                        </span>
                                        {squadEntry.shieldStatus ===
                                        "danger_drop" ? (
                                          <span className="text-chip-gw font-bold text-danger">
                                            {copy.myTeamImpactLose}
                                          </span>
                                        ) : squadEntry.shieldStatus ===
                                          "cushion_safe" ? (
                                          <span className="text-chip-gw font-bold text-pitch-strong">
                                            {copy.myTeamImpactSafe}
                                          </span>
                                        ) : squadEntry.shieldStatus ===
                                          "profit_unlock" ? (
                                          <span className="text-chip-gw font-bold text-gold-strong">
                                            {copy.myTeamImpactGain}
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : (
                                      "–"
                                    )}
                                  </td>
                                </>
                              ) : null}

                              {/* 3-Day Live Sparkline */}
                              <td className="px-2 py-2.5 text-center">
                                <ThreeNightSparkline
                                  currentPct={player.priceChangePercent}
                                  projections={player.projections}
                                  isLocked={isLocked}
                                />
                              </td>

                              {/* Hourly Transfer Speed (BiDi-Safe) */}
                              <td className="px-2 py-2.5 text-center tabular-nums">
                                <span
                                  dir="ltr"
                                  className={cn(
                                    "text-xs font-extrabold",
                                    player.hourlyTransferRate > 0
                                      ? "text-pitch-strong"
                                      : player.hourlyTransferRate < 0
                                        ? "text-danger"
                                        : "text-slate-400"
                                  )}
                                >
                                  {formatCompactSigned(
                                    player.hourlyTransferRate
                                  )}
                                </span>
                              </td>

                              {/* Next 3 Official FDR */}
                              <td className="px-2 py-2.5 text-center">
                                <FixtureStrip
                                  fixtures={player.next3Fixtures}
                                  locale={locale}
                                  limit={3}
                                />
                              </td>

                              {/* GW xPts + Clean Assessment Tag */}
                              <td className="py-2.5 ps-2 pe-3 text-center">
                                <div className="flex flex-col items-center gap-0.5">
                                  <span
                                    dir="ltr"
                                    className="rounded-md bg-navy/8 px-2 py-0.5 text-xs font-extrabold text-navy tabular-nums"
                                  >
                                    {player.gwXpts.toFixed(1)}
                                  </span>
                                  {assessTag ? (
                                    <span
                                      className={cn(
                                        "rounded-full px-1.5 py-0.5 text-chip-gw font-bold whitespace-nowrap",
                                        assessTag.className
                                      )}
                                    >
                                      {assessTag.label}
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            </tr>

                            {/* Smooth Inline Interactive Live Charts Row */}
                            {isExpanded ? (
                              <tr className="border-b border-slate-200">
                                <td colSpan={totalColSpan} className="p-0">
                                  <PlayerRowInteractiveCharts
                                    player={player}
                                    activeGw={board.activeGw}
                                    locale={locale}
                                    squadEntry={squadEntry}
                                    onOpenDossier={handleOpenDossier}
                                    onFindReplacement={handleFindReplacement}
                                    onOpenCompare={handleOpenCompare}
                                  />
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Footer Count + Load More */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/50 px-4 py-3">
                  <span className="text-xs font-semibold text-slate-500">
                    {format(copy.showingCount, {
                      shown: visiblePlayers.length,
                      total: filteredPlayers.length,
                    })}
                  </span>

                  {remainingCount > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setVisibleCount((c) => c + PAGE_BATCH)}
                      className="h-9 rounded-xl border-slate-300 bg-white px-4 text-xs font-extrabold text-navy hover:bg-slate-50"
                    >
                      {format(copy.loadMore, { remaining: remainingCount })}
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : (
          /* ================================================================
             TAB 2: RECENT PRICE CHANGES (Official FPL Style Table + Season Bar Chart)
             ================================================================ */
          <PriceHistoryPanel
            locale={locale}
            activeGw={board.activeGw}
            filteredPlayers={filteredPlayers}
            playerById={playerById}
            historyEvents={board.historyEvents}
            historyDates={board.historyDates}
            onSelectPlayer={handleOpenDossier}
          />
        )}
      </Container>

      {/* ================================================================
          MODALS (My Team ID, Replacement Finder, Share Card, Dossier, Compare)
         ================================================================ */}
      <MyTeamIdDialog
        open={teamModalOpen}
        onClose={() => setTeamModalOpen(false)}
        locale={locale}
        initialId={shield?.managerId ?? null}
        loading={shieldLoading}
        error={shieldError}
        onSubmitId={async (id) => {
          const ok = await fetchManagerShield(id, true);
          if (ok) {
            setOnlyMyTeam(true);
            setVisibleCount(PAGE_BATCH);
          }
          return ok;
        }}
      />

      <PriceReplacementDialog
        open={replacementTarget !== null}
        targetPlayer={replacementTarget?.player ?? null}
        effectiveBudgetTenths={replacementBudgetTenths}
        referenceSellPriceTenths={replacementTarget?.sellPriceTenths ?? 0}
        allPlayers={board.players}
        ownedIds={ownedIdSet}
        locale={locale}
        onClose={() => setReplacementTarget(null)}
        onOpenDossier={handleOpenDossier}
        onOpenCompare={(a, b) => void handleOpenCompare(a, b)}
      />

      {shareOpen ? (
        <SavePriceCardDialog
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          locale={locale}
          activeGw={board.activeGw}
          players={board.players}
        />
      ) : null}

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
            const pcItem = playerById.get(p.id);
            if (pcItem) handleFindReplacement(pcItem);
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
