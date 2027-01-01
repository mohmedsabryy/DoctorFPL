"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import dynamic from "next/dynamic";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  HelpCircle,
  ImageDown,
  Link2,
  Minus,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { linkFplManagerAction } from "@/actions/fpl-manager";
import { trackEvent } from "@/lib/analytics";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DoctorFplPageLoader,
  DoctorFplSectionLoader,
} from "@/components/ui/doctor-fpl-loader";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { computeDashboardFromTick } from "@/lib/live-client-engine";
import {
  LIVE_MANAGER_COOKIE,
  type LiveTickSnapshotV1,
} from "@/lib/live-tick-types";
import { parseFplManagerInput } from "@/lib/profile";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { LiveClubImpactCard } from "./live-club-impact";
import {
  fetchLiveTickCached,
  fetchManagerStaticCached,
  fetchMiniLeagueCached,
  fetchWhatIfCatalogCached,
  getCachedManagerStatic,
  getRememberedLeagueId,
} from "./live-client-cache";
import {
  formatChipName,
  formatPointsText,
  pointUnitForCount,
} from "./live-format";
import { LiveGwAudit } from "./live-gw-audit";
import { LivePitchView } from "./live-pitch-view";
import { LiveRankLadderCard } from "./live-rank-ladder";
import { LiveSpotlightTrio } from "./live-spotlight-trio";
import { LiveUpdatingCard } from "./live-updating-card";

function TabPanelLoader() {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs">
      <DoctorFplSectionLoader scene="live" />
    </div>
  );
}

const loadMatchdayRadar = () =>
  import("./live-matchday-radar").then((m) => ({
    default: m.LiveMatchdayRadar,
  }));

const loadLeaguesPanel = () =>
  import("./live-leagues-panel").then((m) => ({
    default: m.LiveLeaguesPanel,
  }));

const loadWhatIfPanel = () =>
  import("./live-whatif-panel").then((m) => ({
    default: m.LiveWhatIfPanel,
  }));

const loadShareDialog = () =>
  import("./save-live-rank-image-dialog").then((m) => ({
    default: m.SaveLiveRankImageDialog,
  }));

const LiveMatchdayRadar = dynamic(loadMatchdayRadar, {
  ssr: false,
  loading: TabPanelLoader,
});

const LiveLeaguesPanel = dynamic(loadLeaguesPanel, {
  ssr: false,
  loading: TabPanelLoader,
});

const LiveWhatIfPanel = dynamic(loadWhatIfPanel, {
  ssr: false,
  loading: TabPanelLoader,
});

const SaveLiveRankImageDialog = dynamic(loadShareDialog, {
  ssr: false,
});

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const LIVE_MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const LIVE_POLL_BASE_MS = 20_000;
const LIVE_POLL_JITTER_MS = 8_000;
const VISIBILITY_POLL_THROTTLE_MS = 10_000;
const numberFormat = new Intl.NumberFormat("en-US");

function persistLiveManagerId(managerId: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_MANAGER_STORAGE_KEY, String(managerId));
  } catch {
    // Safe no-op.
  }
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // i18n-exempt: HTTP browser cookie attribute header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=${managerId}; Path=/; Max-Age=${LIVE_MANAGER_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Safe no-op.
  }
}

function readPersistedLiveManagerId(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
    if (stored) {
      const parsed = Number(stored);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Safe no-op.
  }
  try {
    const prefix = `${LIVE_MANAGER_COOKIE}=`;
    const match = document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix));
    if (match) {
      const parsed = Number(match.slice(prefix.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Safe no-op.
  }
  return null;
}

type MainLiveTab = "team" | "matches" | "leagues" | "ownership";

function RankChevronGraphic() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className="size-11 shrink-0"
    >
      <polygon
        points="32,4 58,19 58,45 32,60 6,45 6,19"
        className="fill-navy-deep stroke-pitch/45"
        strokeWidth="2"
      />
      <path
        d="M 20 37 L 32 23 L 44 37"
        className="stroke-pitch"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 24 45 L 32 36 L 40 45"
        className="stroke-white/60"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MainTabIcon({
  tab,
  active,
}: {
  tab: MainLiveTab;
  active: boolean;
}) {
  const iconClass = cn(
    "size-3.5 shrink-0 transition-colors sm:size-4",
    active ? "text-pitch" : "text-slate-400"
  );

  if (tab === "team") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        className={iconClass}
      >
        <rect
          x="3"
          y="4.5"
          width="18"
          height="15"
          rx="2.5"
          className="stroke-current"
          strokeWidth="1.9"
        />
        <line
          x1="12"
          y1="4.5"
          x2="12"
          y2="19.5"
          className="stroke-current"
          strokeWidth="1.6"
        />
        <circle
          cx="12"
          cy="12"
          r="2.6"
          className="stroke-current"
          strokeWidth="1.6"
        />
      </svg>
    );
  }
  if (tab === "matches") {
    return <Activity aria-hidden="true" className={iconClass} strokeWidth={2.2} />;
  }
  if (tab === "leagues") {
    return <Trophy aria-hidden="true" className={iconClass} strokeWidth={2.1} />;
  }
  return (
    <SlidersHorizontal
      aria-hidden="true"
      className={iconClass}
      strokeWidth={2.2}
    />
  );
}

function FplOfficialArrowBadge({
  tone,
}: {
  tone: "up" | "down" | "neutral";
}) {
  if (tone === "neutral") {
    return (
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 sm:size-12">
        <Minus aria-hidden="true" className="size-5" strokeWidth={2.75} />
      </span>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="size-11 shrink-0 sm:size-12"
    >
      <circle
        cx="12"
        cy="12"
        r="12"
        style={{
          fill:
            tone === "up"
              ? "var(--color-fpl-verdict-up-circle)"
              : "var(--color-fpl-verdict-down-circle)",
        }}
      />
      {tone === "down" ? (
        <polygon
          points="6.7,10.3 8.8,8.2 12,11.4 15.2,8.2 17.3,10.3 12,15.6"
          className="fill-white"
        />
      ) : (
        <polygon
          points="6.7,13.7 8.8,15.8 12,12.6 15.2,15.8 17.3,13.7 12,8.4"
          style={{ fill: "var(--color-fpl-verdict-up-chevron)" }}
        />
      )}
    </svg>
  );
}

function mapParseError(
  reason: "empty" | "my_team_url" | "invalid_format" | "out_of_range",
  copy: Dictionary["live"]
): string {
  switch (reason) {
    case "empty":
      return copy.errorEmptyId;
    case "my_team_url":
      return copy.errorMyTeamUrl;
    case "invalid_format":
    case "out_of_range":
      return copy.errorInvalidId;
  }
}

export function LiveHub({
  initialData,
  initialViewer,
  initialRequestedId,
  initialRememberedId = null,
  initialUpdatingGw = null,
  locale: propLocale,
}: {
  initialData: LiveManagerDashboardData | null;
  initialViewer: {
    isSignedIn: boolean;
    linkedManagerId: number | null;
  };
  initialRequestedId: number | null;
  initialRememberedId?: number | null;
  initialUpdatingGw?: number | null;
  locale: Locale;
}) {
  const locale = useActiveLocale(propLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;

  const [data, setData] = useState<LiveManagerDashboardData | null>(initialData);
  const dataRef = useRef<LiveManagerDashboardData | null>(initialData);
  dataRef.current = data;

  const [linkedManagerId, setLinkedManagerId] = useState<number | null>(
    initialViewer.linkedManagerId
  );
  const [activeTab, setActiveTab] = useState<MainLiveTab>("team");
  const [visualTab, setVisualTab] = useState<MainLiveTab>("team");
  const [, startTabTransition] = useTransition();
  const [subsMode, setSubsMode] = useState<"post" | "pre">("post");
  const [teamEoTier, setTeamEoTier] = useState<"near" | "top10k">("near");
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [linkingAccount, setLinkingAccount] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [latestTick, setLatestTick] = useState<LiveTickSnapshotV1 | null>(null);
  const [updatingGw, setUpdatingGw] = useState<number | null>(initialUpdatingGw);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const lastPollAtRef = useRef<number>(0);

  const [rawIdInput, setRawIdInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(
    initialRequestedId !== null && initialData === null && initialUpdatingGw === null
      ? format(copy.errorNotFound, { id: initialRequestedId })
      : null
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareModalMounted, setShareModalMounted] = useState(false);
  const [shareModalMode, setShareModalMode] = useState<"pitch" | "rank">(
    "pitch"
  );
  const tabAnchorRef = useRef<HTMLDivElement>(null);
  const tabNavRef = useRef<HTMLElement>(null);

  const preloadTab = useCallback((tab: MainLiveTab) => {
    const current = dataRef.current;
    if (tab === "matches") {
      void loadMatchdayRadar();
    } else if (tab === "leagues") {
      void loadLeaguesPanel();
      if (current && current.leagues.length > 0) {
        const targetLeagueId =
          getRememberedLeagueId(current.manager.id) ??
          current.leagues.find((l) => l.leagueType === "x")?.id ??
          current.leagues[0]?.id;
        if (targetLeagueId) {
          void fetchMiniLeagueCached({
            leagueId: targetLeagueId,
            gameweekId: current.gameweekId,
            viewerManagerId: current.manager.id,
            page: 1,
          });
        }
      }
    } else if (tab === "ownership") {
      void loadWhatIfPanel();
      if (current && current.allPlayers.length === 0) {
        void fetchWhatIfCatalogCached(
          current.gameweekId,
          current.meta.updatedAt
        );
      }
    }
  }, []);

  const handleTabChange = useCallback(
    (nextTab: MainLiveTab) => {
      setVisualTab(nextTab);
      preloadTab(nextTab);
      startTabTransition(() => {
        setActiveTab(nextTab);
      });
      if (typeof window === "undefined" || !tabAnchorRef.current) return;
      const stickyTop = tabNavRef.current
        ? Number.parseFloat(window.getComputedStyle(tabNavRef.current).top) || 0
        : 0;
      const rect = tabAnchorRef.current.getBoundingClientRect();
      if (rect.top < stickyTop) {
        const targetTop = Math.max(0, window.scrollY + rect.top - stickyTop);
        window.scrollTo({ top: targetTop, behavior: "instant" });
      }
    },
    [preloadTab]
  );

  const syncUrlParams = useCallback((managerId: number, gwId?: number) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("id", String(managerId));
    if (gwId) {
      url.searchParams.set("gw", String(gwId));
    } else {
      url.searchParams.delete("gw");
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, []);

  const fetchDashboard = useCallback(
    async (
      managerId: number,
      options: {
        gwId?: number;
        forceFresh?: boolean;
        silent?: boolean;
        persistGuest?: boolean;
      } = {}
    ): Promise<boolean> => {
      const prevData = dataRef.current;
      if (!options.silent) {
        if (prevData === null) setLoadingInitial(true);
        else setRefreshing(true);
      }
      setInputError(null);

      try {
        const params = new URLSearchParams();
        params.set("id", String(managerId));
        if (options.gwId) params.set("gw", String(options.gwId));
        if (options.forceFresh) params.set("refresh", "1");
        if (options.silent) {
          params.set("lite", "1");
          if (
            prevData &&
            prevData.manager.id === managerId &&
            !prevData.isCohortWarming &&
            prevData.meta.updatedAt &&
            !options.forceFresh
          ) {
            params.set("since", prevData.meta.updatedAt);
          }
        }

        const res = await fetch(`/api/live/manager?${params.toString()}`, {
          cache: "no-store",
        });

        if (!res.ok) {
          if (!options.silent) {
            if (res.status === 404) {
              setInputError(format(copy.errorNotFound, { id: managerId }));
            } else {
              setInputError(copy.errorUnavailable);
            }
          }
          return false;
        }

        const json = (await res.json()) as {
          unchanged?: boolean;
          updating?: { gameweekId: number };
          data?: LiveManagerDashboardData;
        };
        if (json.updating?.gameweekId) {
          setData(null);
          setLatestTick(null);
          setUpdatingGw(json.updating.gameweekId);
          return true;
        }
        if (json.unchanged) {
          return true;
        }
        if (!json.data) return false;

        setUpdatingGw(null);
        setData(json.data);
        if (options.persistGuest) {
          persistLiveManagerId(managerId);
        }
        syncUrlParams(managerId, options.gwId);
        if (options.silent || options.forceFresh) {
          setRefreshVersion((v) => v + 1);
        }
        return true;
      } catch {
        if (!options.silent) {
          setInputError(copy.errorUnavailable);
        }
        return false;
      } finally {
        if (!options.silent) {
          setLoadingInitial(false);
          setRefreshing(false);
        }
      }
    },
    [copy.errorNotFound, copy.errorUnavailable, syncUrlParams]
  );

  const activeManagerId = data?.manager.id ?? null;
  const activeGameweekId = data?.gameweekId ?? null;

  // Polite idle prefetch of secondary tab JS chunks & immutable ManagerStaticBundle
  useEffect(() => {
    if (activeManagerId === null || typeof window === "undefined") return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const warm = () => {
      void loadMatchdayRadar();
      void loadLeaguesPanel();
      void loadWhatIfPanel();
      if (activeGameweekId !== null) {
        void fetchManagerStaticCached(activeManagerId, activeGameweekId);
      }
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(warm, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warm, 1400);
    return () => window.clearTimeout(timer);
  }, [activeManagerId, activeGameweekId]);

  useEffect(() => {
    if (initialRequestedId !== null || initialUpdatingGw !== null) {
      return;
    }
    const stored = readPersistedLiveManagerId();
    if (stored === null) return;
    if (initialData !== null && initialData.manager.id === stored) {
      // Keep cookie & localStorage aligned for SSR on future visits.
      persistLiveManagerId(stored);
      return;
    }
    void fetchDashboard(stored, { persistGuest: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkGameweekUpdateReady = useCallback(
    async (manual = false) => {
      if (updatingGw === null) return;
      if (manual) setCheckingUpdate(true);
      lastPollAtRef.current = Date.now();

      try {
        const resumeManagerId: number | null =
          initialRequestedId ??
          initialRememberedId ??
          readPersistedLiveManagerId() ??
          linkedManagerId ??
          null;

        if (resumeManagerId !== null) {
          await fetchDashboard(resumeManagerId, {
            silent: !manual,
            forceFresh: manual,
          });
          return;
        }

        // Guest with no stored team ID: probe `/api/live/tick` to see when FPL opens picks
        const res = await fetch("/api/live/tick", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          updating?: { gameweekId: number };
          v?: number;
        };
        if (json.updating?.gameweekId) {
          setUpdatingGw(json.updating.gameweekId);
        } else if (json.v === 1) {
          setUpdatingGw(null);
        }
      } catch {
        // Keep calm updating card until next check.
      } finally {
        if (manual) setCheckingUpdate(false);
      }
    },
    [
      updatingGw,
      initialRequestedId,
      initialRememberedId,
      linkedManagerId,
      fetchDashboard,
    ]
  );

  // Auto-check every 25s while Official FPL is in `"The game is being updated"` maintenance
  useEffect(() => {
    if (updatingGw === null) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void checkGameweekUpdateReady(false);
      }
    }, 25_000);

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastPollAtRef.current < VISIBILITY_POLL_THROTTLE_MS) return;
      void checkGameweekUpdateReady(false);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [updatingGw, checkGameweekUpdateReady]);

  const hasLiveFixture = useMemo(
    () => Boolean(data?.fixtures.some((f) => f.started && !f.finished)),
    [data]
  );

  const latestGwId = useMemo(() => {
    if (!data || data.gameweeks.length === 0) return data?.gameweekId ?? null;
    return data.gameweeks[data.gameweeks.length - 1]?.id ?? data.gameweekId;
  }, [data]);

  const shouldAutoPoll = Boolean(
    data &&
      data.gameweekId === latestGwId &&
      (hasLiveFixture || !data.allBonusConfirmed || data.isCohortWarming)
  );

  const pollLiveTick = useCallback(
    async (
      managerId: number,
      gwId: number,
      options: { forceFresh?: boolean } = {}
    ): Promise<boolean> => {
      const prevData = dataRef.current;
      if (!prevData || prevData.manager.id !== managerId) return false;

      if (options.forceFresh) setRefreshing(true);
      lastPollAtRef.current = Date.now();

      try {
        let staticBundle =
          getCachedManagerStatic(managerId, gwId) ??
          (await fetchManagerStaticCached(managerId, gwId));

        // Never let an incomplete static bundle (`preGwRank: null`) wipe a known
        // valid Pre-GW rank (which would hide Pre-GW & flip Safety to own pts).
        if (
          staticBundle &&
          staticBundle.preGwRank === null &&
          prevData.rank.preGwRank !== null
        ) {
          staticBundle = await fetchManagerStaticCached(managerId, gwId, {
            forceFresh: true,
          });
          if (staticBundle && staticBundle.preGwRank === null) {
            staticBundle = {
              ...staticBundle,
              preGwRank: prevData.rank.preGwRank,
            };
          }
        }

        if (staticBundle && !prevData.isCohortWarming) {
          const tickRes = await fetchLiveTickCached(gwId, {
            forceFresh: options.forceFresh,
          });
          if (tickRes) {
            const { tick, status } = tickRes;
            if (
              prevData.meta.updatedAt === tick.updatedAt &&
              !options.forceFresh
            ) {
              if (latestTick === null) setLatestTick(tick);
              return true;
            }
            if (
              status === "unchanged" &&
              prevData.meta.updatedAt === tick.updatedAt &&
              !options.forceFresh
            ) {
              return true;
            }
            if (
              tick.cohortSize > 0 &&
              (prevData.meta.updatedAt !== tick.updatedAt ||
                options.forceFresh)
            ) {
              const recomputed = computeDashboardFromTick({
                staticBundle,
                tick,
                gameweeks: prevData.gameweeks,
                lean: true,
              });
              setData(recomputed);
              setLatestTick(tick);
              setRefreshVersion((v) => v + 1);
              return true;
            }
            return true;
          }
        }

        // Seamless automatic fallback to `/api/live/manager` if tick or static bundle unavailable
        return await fetchDashboard(managerId, {
          gwId,
          silent: !options.forceFresh,
          forceFresh: options.forceFresh,
        });
      } finally {
        if (options.forceFresh) setRefreshing(false);
      }
    },
    [fetchDashboard, latestTick]
  );

  useEffect(() => {
    if (activeManagerId === null || activeGameweekId === null || !shouldAutoPoll) {
      return;
    }

    let timeoutId: number | null = null;
    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled) return;
      const delayMs =
        LIVE_POLL_BASE_MS + Math.floor(Math.random() * LIVE_POLL_JITTER_MS);
      timeoutId = window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          void pollLiveTick(activeManagerId, activeGameweekId);
        }
        scheduleNext();
      }, delayMs);
    };

    scheduleNext();

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const elapsed = Date.now() - lastPollAtRef.current;
      if (elapsed < VISIBILITY_POLL_THROTTLE_MS) return;
      void pollLiveTick(activeManagerId, activeGameweekId);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeManagerId, activeGameweekId, shouldAutoPoll, pollLiveTick]);

  const handleEntrySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawIdInput);
    if (!parsed.ok) {
      setInputError(mapParseError(parsed.reason, copy));
      return;
    }

    const ok = await fetchDashboard(parsed.id, { persistGuest: true });
    if (ok) {
      trackEvent("live_rank_search", { locale });
      setRawIdInput("");
      setSwitchModalOpen(false);
    }
  };

  const handleLinkCurrentToAccount = async () => {
    if (!data || linkingAccount) return;
    setLinkingAccount(true);
    try {
      const res = await linkFplManagerAction(data.manager.id);
      if (res.ok) {
        setLinkedManagerId(data.manager.id);
        persistLiveManagerId(data.manager.id);
        toastSuccess("live-link-team", copy.linkedSuccessToast);
      } else {
        toastError("live-link-error", res.error);
      }
    } finally {
      setLinkingAccount(false);
    }
  };

  const activeChipLabel = data
    ? formatChipName(data.squad.activeChip, copy)
    : null;

  const shownRank = data
    ? subsMode === "post"
      ? data.rank.postSubsRank
      : data.rank.preSubsRank
    : 0;
  const shownDelta = data
    ? subsMode === "post"
      ? data.rank.rankDelta
      : data.rank.preSubsRankDelta
    : null;
  const shownGwPts = data
    ? subsMode === "post"
      ? data.squad.netGwPoints
      : data.squad.preSubsNetGwPoints
    : 0;
  const shownTotalPts = data
    ? subsMode === "post"
      ? data.squad.liveTotalPoints
      : data.squad.preSubsLiveTotalPoints
    : 0;
  const shownSafety = data
    ? subsMode === "post"
      ? data.rank.safetyScore
      : data.rank.preSubsSafetyScore
    : 0;
  const shownSafetyDelta = shownGwPts - shownSafety;
  const shownAvgRaw = data
    ? subsMode === "post"
      ? (data.rank.displayOverallAverage ??
          data.rank.overallAverageGross ??
          data.rank.overallAverageNet)
      : (data.rank.preSubsDisplayOverallAverage ??
          data.rank.displayOverallAverage ??
          data.rank.overallAverageGross ??
          data.rank.overallAverageNet)
    : 0;
  const shownAvg = data
    ? subsMode === "post" && data.rank.isOverallAverageOfficialFinal
      ? Math.round(shownAvgRaw)
      : Math.round(shownAvgRaw * 10) / 10
    : 0;
  const shownTop10kAvg = data
    ? subsMode === "post"
      ? data.rank.top10kAverageNet
      : (data.rank.preSubsTop10kAverageNet ?? data.rank.top10kAverageNet)
    : 0;
  const shownGwRank = data
    ? subsMode === "post"
      ? data.rank.gwRank
      : (data.rank.preSubsGwRank ?? data.rank.gwRank)
    : null;
  const shownDeltaPctStr = useMemo(() => {
    if (
      !data?.rank.preGwRank ||
      data.rank.preGwRank <= 0 ||
      shownDelta === null ||
      shownDelta === 0
    ) {
      return null;
    }
    const rawPct = (shownDelta / data.rank.preGwRank) * 100;
    const absPct = Math.abs(rawPct);
    const formatted = absPct < 1 ? absPct.toFixed(2) : absPct.toFixed(1);
    return rawPct > 0 ? `+${formatted}%` : `-${formatted}%`;
  }, [data?.rank.preGwRank, shownDelta]);

  const activeSpotlightTriplet = useMemo(() => {
    if (!data) return null;
    if (teamEoTier === "top10k" && data.rank.spotlightsTop10k) {
      return data.rank.spotlightsTop10k;
    }
    return {
      star: data.rank.starPlayer,
      flop: data.rank.flopPlayer,
      killer: data.rank.killerPlayer,
    };
  }, [data, teamEoTier]);

  const tabs: Array<{ key: MainLiveTab; label: string }> = [
    { key: "team", label: copy.mainTabTeam },
    { key: "matches", label: copy.mainTabMatches },
    { key: "leagues", label: copy.mainTabLeagues },
    { key: "ownership", label: copy.mainTabOwnership },
  ];

  return (
    <div className="live-scope">
      {/* Compact Executive Broadcast Header — Mobile 2-Row / Desktop Unified Single-Row */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-2.5 md:py-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
            {/* Mobile Row 1 (Title + Share/Refresh) | Desktop dissolves via lg:contents into 1 row */}
            <div className="flex items-center justify-between gap-2 lg:contents">
              <div className="flex min-w-0 items-center gap-2 lg:order-1 lg:shrink-0">
                <h1 className="truncate font-heading text-[length:var(--text-live-page-title)] leading-tight font-extrabold tracking-tight text-white sm:text-2xl md:text-3xl">
                  {copy.pageTitle}
                </h1>

                {data ? (
                  hasLiveFixture ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pitch px-2 py-0.5 text-[length:var(--text-live-micro)] font-black text-navy-deep">
                      <span className="size-1.5 rounded-full bg-navy-deep animate-live-pulse" />
                      {copy.liveBadge}
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-white/90 tabular-nums">
                      {format(copy.gwShort, { gw: data.gameweekId })}
                    </span>
                  )
                ) : null}

                {data && data.allMatchesFinished && !data.allBonusConfirmed ? (
                  <span className="hidden rounded-full border border-sky-bright/35 bg-sky-bright/15 px-2 py-0.5 text-[length:var(--text-live-micro)] font-bold text-sky-bright sm:inline-flex">
                    {copy.provisionalWindowBadge}
                  </span>
                ) : null}
              </div>

              {data ? (
                <div className="flex shrink-0 items-center gap-1.5 lg:order-3">
                  <button
                    type="button"
                    onPointerEnter={() => void loadShareDialog()}
                    onFocus={() => void loadShareDialog()}
                    onClick={() => {
                      setShareModalMode("pitch");
                      setShareModalMounted(true);
                      setShareModalOpen(true);
                    }}
                    className="btn-save-image inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-[length:var(--text-live-sub)] font-bold sm:px-3"
                  >
                    <Share2
                      aria-hidden="true"
                      className="size-3.5 text-pitch"
                    />
                    <span className="sm:hidden">{copy.shareShortAction}</span>
                    <span className="hidden sm:inline">
                      {copy.shareCardAction}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() =>
                      void pollLiveTick(data.manager.id, data.gameweekId, {
                        forceFresh: true,
                      })
                    }
                    aria-label={copy.refreshAction}
                    className="btn-save-image inline-flex size-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-[length:var(--text-live-sub)] font-bold disabled:opacity-60 sm:w-auto sm:px-3"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 text-white",
                        refreshing && "animate-spin"
                      )}
                    />
                    <span className="hidden sm:inline">
                      {refreshing ? copy.refreshingAction : copy.refreshAction}
                    </span>
                  </button>
                </div>
              ) : null}
            </div>

            {/* Mobile Row 2 (Full-width Frosted Bar) | Desktop Centered Single-Line Broadcast Capsule */}
            {data ? (
              <div className="live-manager-bar flex items-center justify-between gap-2 rounded-xl px-3 py-2 lg:order-2 lg:gap-3 lg:rounded-full lg:px-4 lg:py-1.5">
                <div className="min-w-0 flex-1 lg:flex lg:flex-initial lg:items-center lg:gap-2.5">
                  <div className="flex items-center gap-1.5 lg:contents">
                    <span
                      dir="auto"
                      className="truncate text-xs font-extrabold tracking-tight text-pitch sm:text-sm lg:order-1"
                    >
                      {data.manager.teamName || data.manager.managerName}
                    </span>
                    <span className="inline-flex shrink-0 items-center rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[length:var(--text-badge-micro)] font-bold text-white/80 tabular-nums lg:order-4 lg:rounded-full lg:px-2 lg:text-[length:var(--text-live-micro)]">
                      <span dir="ltr" className="inline-block">
                        #{data.manager.id}
                      </span>
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className="hidden text-white/30 lg:order-2 lg:inline"
                  >
                    ·
                  </span>
                  <p className="mt-0.5 truncate text-[length:var(--text-live-micro)] font-semibold text-white/75 sm:text-xs lg:order-3 lg:mt-0 lg:text-[length:var(--text-live-sub)] lg:text-white/90">
                    <span dir="auto">{data.manager.managerName}</span>
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px shrink-0 bg-white/15 lg:block"
                />

                <div className="flex shrink-0 items-center gap-1.5">
                  {initialViewer.isSignedIn && linkedManagerId === null ? (
                    <button
                      type="button"
                      onClick={handleLinkCurrentToAccount}
                      disabled={linkingAccount}
                      className="btn-tactile-pitch inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold sm:px-3"
                    >
                      <Link2 aria-hidden="true" className="size-3" />
                      <span className="sm:hidden">
                        {linkingAccount
                          ? copy.linkingTeamAction
                          : copy.linkShortAction}
                      </span>
                      <span className="hidden sm:inline">
                        {linkingAccount
                          ? copy.linkingTeamAction
                          : copy.linkThisTeamAction}
                      </span>
                    </button>
                  ) : initialViewer.isSignedIn &&
                    linkedManagerId !== null &&
                    linkedManagerId !== data.manager.id ? (
                    <button
                      type="button"
                      onClick={() =>
                        void fetchDashboard(linkedManagerId, {
                          gwId: data.gameweekId,
                          persistGuest: true,
                        })
                      }
                      className="btn-tactile-pitch inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-extrabold"
                    >
                      <UserCheck aria-hidden="true" className="size-3" />
                      <span>{copy.myLinkedTeamAction}</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => {
                      setInputError(null);
                      setSwitchModalOpen(true);
                    }}
                    className="btn-save-image inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[length:var(--text-live-sub)] font-bold sm:px-3"
                  >
                    <Users
                      aria-hidden="true"
                      className="size-3 text-sky-bright"
                    />
                    <span className="sm:hidden">{copy.changeShortAction}</span>
                    <span className="hidden sm:inline">
                      {copy.changeTeamAction}
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      {/* Main Content */}
      {updatingGw !== null ? (
        <LiveUpdatingCard
          gameweekId={updatingGw}
          locale={locale}
          checking={checkingUpdate}
          onCheckNow={() => void checkGameweekUpdateReady(true)}
        />
      ) : loadingInitial ? (
        <DoctorFplPageLoader locale={locale} scene="live" compact />
      ) : !data ? (
        <Container className="py-6 sm:py-10">
          <div className="mx-auto max-w-[var(--live-entry-pedestal-w)]">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-md sm:p-7">
              <div className="mb-4 flex flex-col items-center text-center">
                <RankChevronGraphic />
                <h2 className="mt-2.5 text-base font-extrabold text-navy sm:text-lg">
                  {copy.entryPedestalTitle}
                </h2>
                <p className="mt-1 text-[length:var(--text-live-body)] leading-relaxed text-muted-foreground">
                  {copy.entryPedestalSubtitle}
                </p>
              </div>

              <form onSubmit={handleEntrySubmit} className="space-y-2.5">
                <Input
                  value={rawIdInput}
                  onChange={(e) => {
                    setRawIdInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  placeholder={copy.entryInputPlaceholder}
                  aria-label={copy.entryInputAria}
                  className="h-10 rounded-xl text-xs sm:text-sm"
                />

                {inputError ? (
                  <p className="rounded-xl bg-danger/8 px-3 py-2 text-xs font-semibold text-danger">
                    {inputError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  className="btn-tactile-pitch h-10 w-full rounded-xl text-xs font-extrabold sm:text-sm"
                >
                  {copy.entrySubmitAction}
                </Button>
              </form>

              <div className="mt-3.5 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setHelpOpen((prev) => !prev)}
                  aria-expanded={helpOpen}
                  className="flex w-full cursor-pointer items-center justify-between text-xs font-bold text-slate-600 hover:text-navy"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <HelpCircle aria-hidden="true" className="size-3.5" />
                    {copy.entryHelpToggle}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-4 transition-transform",
                      helpOpen && "rotate-180"
                    )}
                  />
                </button>
                {helpOpen ? (
                  <p className="mt-2 rounded-xl bg-slate-50 p-3 text-[length:var(--text-live-body)] leading-relaxed text-slate-600">
                    {copy.entryHelpSteps}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </Container>
      ) : (
        <div>
          {/* ZONE 1: Verdict Strip + Broadcast Scoreboard (lg:col-span-8) + Expandable Live Rank Ladder (lg:col-span-4) */}
          <Container className="pt-3 pb-2.5 lg:pt-3.5 lg:pb-3">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-stretch lg:gap-4">
              <div
                className={cn(
                  "flex flex-col gap-3",
                  data.rank.milestones.length > 0
                    ? "lg:col-span-8"
                    : "lg:col-span-12"
                )}
              >
                {(() => {
                  const verdictTone =
                    shownSafetyDelta > 0 ||
                    (shownSafetyDelta === 0 && (shownDelta ?? 0) > 0)
                      ? "up"
                      : shownSafetyDelta < 0 ||
                          (shownSafetyDelta === 0 && (shownDelta ?? 0) < 0)
                        ? "down"
                        : "neutral";

                  const verdictTitle =
                    verdictTone === "up"
                      ? copy.heroVerdictGreenTitle
                      : verdictTone === "down"
                        ? copy.heroVerdictRedTitle
                        : copy.heroVerdictNeutralTitle;

                  const leadParts =
                    shownSafetyDelta > 0
                      ? format(copy.heroGreenArrowLead, {
                          unit: pointUnitForCount(shownSafetyDelta, copy),
                        }).split("{num}")
                      : null;

                  const scaleMax =
                    shownSafety > 0
                      ? Math.max(
                          shownSafety * 1.6,
                          Math.max(0, shownGwPts) * 1.12,
                          shownSafety + 20
                        )
                      : Math.max(10, shownGwPts);

                  const safetyMarkerPct =
                    shownSafety > 0
                      ? Math.max(
                          25,
                          Math.min(
                            82,
                            Math.round((shownSafety / scaleMax) * 100)
                          )
                        )
                      : shownSafetyDelta < 0
                        ? 50
                        : 35;

                  const safetyProgressPct =
                    shownSafety > 0
                      ? Math.max(
                          4,
                          Math.min(
                            100,
                            Math.round(
                              (Math.max(0, shownGwPts) / scaleMax) * 100
                            )
                          )
                        )
                      : shownSafetyDelta < 0
                        ? 12
                        : shownSafetyDelta > 0
                          ? 60
                          : 35;

                  return (
                    <div
                      className={cn(
                        "rounded-2xl tabular-nums",
                        verdictTone === "up"
                          ? "live-verdict-strip-up"
                          : verdictTone === "down"
                            ? "live-verdict-strip-down"
                            : "live-verdict-strip-neutral"
                      )}
                    >
                      <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5 sm:px-5 sm:pt-4 sm:pb-3">
                        {/* Start: Official FPL Arrow Emblem + Distinct Bold Verdict */}
                        <div className="flex min-w-0 items-center gap-3.5">
                          <FplOfficialArrowBadge tone={verdictTone} />
                          <div className="min-w-0">
                            <p
                              className={cn(
                                "live-verdict-title text-xl sm:text-2xl",
                                locale === "en" && "tracking-tight uppercase"
                              )}
                            >
                              {verdictTitle}
                            </p>
                            <p
                              className={cn(
                                "mt-1 font-sans text-xs leading-snug font-semibold sm:text-sm",
                                verdictTone === "neutral"
                                  ? "text-slate-600"
                                  : "opacity-90"
                              )}
                            >
                              {leadParts ? (
                                <>
                                  {leadParts[0]}
                                  <span
                                    dir="ltr"
                                    className="inline-block font-extrabold"
                                  >
                                    +{shownSafetyDelta}
                                  </span>
                                  {leadParts[1]}
                                </>
                              ) : shownSafetyDelta < 0 ? (
                                format(copy.heroGreenArrowNeed, {
                                  pts: formatPointsText(
                                    Math.abs(shownSafetyDelta),
                                    copy
                                  ),
                                })
                              ) : (
                                format(copy.heroGreenArrowExact, {
                                  safety: formatPointsText(shownSafety, copy),
                                })
                              )}
                            </p>
                          </div>
                        </div>

                        {/* End: Architectural Safety Gap Readout */}
                        <div className="flex shrink-0 flex-col items-end">
                          <span
                            dir="ltr"
                            className={cn(
                              "live-verdict-title inline-flex items-center justify-center rounded-xl px-3 py-1 text-lg sm:text-xl",
                              verdictTone === "up"
                                ? "live-verdict-gap-up"
                                : verdictTone === "down"
                                  ? "live-verdict-gap-down"
                                  : "live-verdict-gap-neutral"
                            )}
                          >
                            {shownSafetyDelta > 0
                              ? `+${shownSafetyDelta}`
                              : shownSafetyDelta < 0
                                ? `${shownSafetyDelta}`
                                : "0"}
                          </span>
                          <span
                            className={cn(
                              "mt-1 text-[length:var(--text-live-micro)] font-semibold",
                              verdictTone === "neutral"
                                ? "text-slate-600"
                                : "opacity-75"
                            )}
                          >
                            {format(copy.heroVerdictSafetySub, {
                              pts: shownSafety,
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Modern Inset Safety Progress Line with Calibrated Safety Threshold Tick */}
                      {shownSafety > 0 ? (
                        <div className="px-4 pt-0.5 pb-3 sm:px-5 sm:pb-3.5">
                          <div className="relative flex items-center">
                            <div className="live-verdict-track h-1.5 w-full overflow-hidden rounded-full">
                              <div
                                className={cn(
                                  "h-full rounded-full transition-all duration-500 ease-out",
                                  verdictTone === "up"
                                    ? "live-verdict-fill-up"
                                    : verdictTone === "down"
                                      ? "live-verdict-fill-down"
                                      : "live-verdict-fill-neutral"
                                )}
                                style={{ width: `${safetyProgressPct}%` }}
                              />
                            </div>
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded-full bg-navy/55 ring-2 ring-white"
                              style={{ insetInlineStart: `${safetyMarkerPct}%` }}
                            />
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}

                <div className="live-kpi-card-rank flex flex-1 flex-col justify-between p-4 sm:p-5">
                  {/* Top Controls: Post-Subs / Pre-Subs + Optional Active Chip */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-full border border-white/15 bg-white/8 p-0.5">
                      <button
                        type="button"
                        onClick={() => setSubsMode("post")}
                        className={cn(
                          "cursor-pointer rounded-full px-3 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                          subsMode === "post"
                            ? "bg-pitch text-navy-deep"
                            : "text-white/75 hover:text-white"
                        )}
                      >
                        {copy.withAutoSubs}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubsMode("pre")}
                        className={cn(
                          "cursor-pointer rounded-full px-3 py-0.5 text-[length:var(--text-live-micro)] font-extrabold transition-colors sm:text-[length:var(--text-live-sub)]",
                          subsMode === "pre"
                            ? "bg-pitch text-navy-deep"
                            : "text-white/75 hover:text-white"
                        )}
                      >
                        {copy.startingXiOnly}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {activeChipLabel ? (
                        <span className="rounded-full bg-pitch/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch">
                          {activeChipLabel}
                        </span>
                      ) : null}

                      <button
                        type="button"
                        onPointerEnter={() => void loadShareDialog()}
                        onFocus={() => void loadShareDialog()}
                        onClick={() => {
                          setShareModalMode("pitch");
                          setShareModalMounted(true);
                          setShareModalOpen(true);
                        }}
                        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/10 px-2.5 text-[length:var(--text-live-micro)] font-extrabold text-white transition-colors hover:border-pitch/55 hover:bg-white/16 active:scale-[0.98]"
                      >
                        <ImageDown
                          aria-hidden="true"
                          className="size-3.5 text-pitch"
                        />
                        <span>{copy.saveSquadPitchBtn}</span>
                      </button>
                    </div>
                  </div>

                  {/* Symmetrical 2-Column Hero: Centered Commanding GW Points & Live Overall Rank */}
                  <div className="mt-4 grid grid-cols-2 items-center gap-3 tabular-nums sm:gap-5">
                    {/* Hero 1: Centered Eye-Catcher Live GW Points */}
                    <div className="flex min-w-0 flex-col items-center justify-center text-center">
                      <span className="block text-[length:var(--text-live-sub)] font-bold text-white/75 sm:text-xs">
                        {copy.kpiGwPoints}
                      </span>
                      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                        <span
                          dir="ltr"
                          className="inline-block text-[length:var(--text-live-hero-num)] leading-none font-black tracking-tight text-pitch drop-shadow-xs sm:text-[length:var(--text-live-hero-num-sm)]"
                        >
                          {shownGwPts}
                        </span>
                        {data.squad.transferHitCost > 0 ? (
                          <span className="rounded-full bg-danger/25 px-2 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-white">
                            {format(copy.kpiHitBadge, {
                              cost: data.squad.transferHitCost,
                            })}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-[length:var(--text-live-micro)] font-semibold text-white/70 sm:text-[length:var(--text-live-sub)]">
                        {data.squad.inPlayScoringSlots > 0
                          ? `${format(copy.kpiPlayedCount, {
                              played: data.squad.playedScoringSlots,
                              total: data.squad.totalScoringSlots,
                            })} · ${copy.tileInPlay}: ${data.squad.inPlayScoringSlots}`
                          : data.squad.toPlayScoringSlots > 0
                            ? `${format(copy.kpiPlayedCount, {
                                played: data.squad.playedScoringSlots,
                                total: data.squad.totalScoringSlots,
                              })} · ${format(copy.kpiRemainingCount, {
                                count: data.squad.toPlayScoringSlots,
                              })}`
                            : format(copy.kpiPlayedCount, {
                                played: data.squad.playedScoringSlots,
                                total: data.squad.totalScoringSlots,
                              })}
                      </p>
                    </div>

                    {/* Hero 2: Live World Rank + Exact % Change (Symmetrically centered on Desktop lg+) */}
                    <div className="min-w-0 border-s border-white/12 ps-3.5 sm:ps-5 lg:flex lg:flex-col lg:items-center lg:justify-center lg:text-center">
                      <span className="block text-[length:var(--text-live-sub)] font-bold text-white/75 sm:text-xs">
                        {copy.kpiLiveRank}
                      </span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 lg:justify-center">
                        <span
                          dir="ltr"
                          className="inline-block text-[length:var(--text-live-hero-rank)] leading-none font-black tracking-tight text-white sm:text-[length:var(--text-live-hero-rank-sm)]"
                        >
                          #{numberFormat.format(shownRank)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)] lg:justify-center">
                        {shownDelta !== null ? (
                          shownDelta > 0 ? (
                            <>
                              <span className="live-arrow-up inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-extrabold">
                                <ArrowUp
                                  aria-hidden="true"
                                  className="size-2.5"
                                />
                                <span dir="ltr" className="inline-block">
                                  +{numberFormat.format(shownDelta)}
                                </span>
                              </span>
                              {shownDeltaPctStr ? (
                                <span
                                  dir="ltr"
                                  className="inline-block font-extrabold text-pitch"
                                >
                                  ({shownDeltaPctStr})
                                </span>
                              ) : null}
                            </>
                          ) : shownDelta < 0 ? (
                            <>
                              <span className="live-arrow-down inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-extrabold">
                                <ArrowDown
                                  aria-hidden="true"
                                  className="size-2.5"
                                />
                                <span dir="ltr" className="inline-block">
                                  -{numberFormat.format(Math.abs(shownDelta))}
                                </span>
                              </span>
                              {shownDeltaPctStr ? (
                                <span
                                  dir="ltr"
                                  className="live-delta-pct-down inline-block font-extrabold"
                                >
                                  ({shownDeltaPctStr})
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-white/12 px-1.5 py-0.5 font-bold text-white/85">
                              <Minus aria-hidden="true" className="size-2.5" />
                            </span>
                          )
                        ) : null}
                      </div>

                      {data.rank.preGwRank ? (
                        <p className="mt-1 text-[length:var(--text-live-micro)] text-white/70">
                          {copy.heroPreGwPrefix}{" "}
                          <span
                            dir="ltr"
                            className="inline-block font-bold text-white/90"
                          >
                            #{numberFormat.format(data.rank.preGwRank)}
                          </span>
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Clean 4-Cell Executive Broadcast Stat Ticker (Average Highlighted in Broadcast Cyan) */}
                  <div className="mt-4 grid grid-cols-4 border-t border-white/12 pt-3 text-center tabular-nums">
                    <div className="flex flex-col items-center px-1">
                      <span className="whitespace-nowrap text-[length:var(--text-live-sub)] font-bold text-white/70 sm:text-xs">
                        {copy.heroStatSafety}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-1 inline-block text-sm font-black text-white sm:text-base"
                      >
                        {shownSafety}
                      </span>
                    </div>
                    <div className="flex flex-col items-center border-s border-white/10 px-1">
                      <span className="whitespace-nowrap text-[length:var(--text-live-sub)] font-bold text-sky-bright/90 sm:text-xs">
                        {copy.heroStatAvg}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-1 inline-block text-sm font-black text-sky-bright sm:text-base"
                      >
                        {shownAvg}
                      </span>
                    </div>
                    <div className="flex flex-col items-center border-s border-white/10 px-1">
                      <span className="whitespace-nowrap text-[length:var(--text-live-sub)] font-bold text-white/70 sm:text-xs">
                        {copy.heroStatTop10k}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-1 inline-block text-sm font-black text-white sm:text-base"
                      >
                        {shownTop10kAvg}
                      </span>
                    </div>
                    <div className="flex flex-col items-center border-s border-white/10 px-1">
                      <span className="whitespace-nowrap text-[length:var(--text-live-sub)] font-bold text-white/70 sm:text-xs">
                        {copy.heroStatGwRank}
                      </span>
                      <span
                        dir="ltr"
                        className="mt-1 inline-block text-sm font-black text-white sm:text-base"
                      >
                        {shownGwRank
                          ? numberFormat.format(shownGwRank)
                          : "–"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Desktop Side Broadcast Card: Expandable Rank Targets matching Verdict + Scoreboard height */}
              {data.rank.milestones.length > 0 ? (
                <div className="hidden lg:col-span-4 lg:flex">
                  <LiveRankLadderCard
                    locale={locale}
                    milestones={data.rank.milestones}
                    liveRank={shownRank}
                    liveTotalPoints={shownTotalPts}
                    compact
                  />
                </div>
              ) : null}
            </div>
          </Container>

          {/* Scroll anchor directly above sticky tab dock */}
          <div ref={tabAnchorRef} aria-hidden="true" />

          {/* ZONE 2: Sticky Tactile Broadcast 4-Tab Pill Dock */}
          <nav
            ref={tabNavRef}
            aria-label={copy.pageTitle}
            className="live-fotmob-tabbar sticky top-[var(--header-mobile-height)] z-30 py-1.5 sm:py-2 lg:top-[var(--live-header-desktop-offset)]"
          >
            <Container className="px-2.5 sm:px-6">
              <div
                role="tablist"
                className="live-tab-dock flex items-stretch gap-1 rounded-2xl p-1 sm:grid sm:grid-cols-4 lg:mx-auto lg:max-w-2xl"
              >
                {tabs.map((tab) => {
                  const isActive = visualTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-active={isActive}
                      onPointerEnter={() => preloadTab(tab.key)}
                      onFocus={() => preloadTab(tab.key)}
                      onTouchStart={() => preloadTab(tab.key)}
                      onClick={() => handleTabChange(tab.key)}
                      className="live-fotmob-tab flex flex-[1_1_auto] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-center sm:flex-row sm:gap-1.5 sm:px-3 sm:py-2"
                    >
                      <MainTabIcon tab={tab.key} active={isActive} />
                      <span className="text-[length:var(--text-live-tab-mobile)] leading-tight font-extrabold whitespace-nowrap sm:text-xs lg:text-sm">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Container>
          </nav>

          {/* ZONE 3: Active Tab Content (Desktop Zero-Gap Multi-Column Grids, Mobile Unchanged) */}
          <Container className="py-3.5 md:py-5">
            {activeTab === "team" ? (
              <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-stretch lg:gap-5">
                {/* Desktop Primary Column (Right in RTL, 7 cols): Full Hero Pitch -> Club Impact | Mobile transparent via contents */}
                <div className="contents lg:col-span-7 lg:col-start-1 lg:flex lg:flex-col lg:gap-5">
                  <div className="order-1 lg:order-none">
                    <LivePitchView
                      squad={data.squad}
                      playerEoMap={data.rank.playerEoMap}
                      whatIfCurve={data.rank.whatIfCurve}
                      postSubsRank={data.rank.postSubsRank}
                      liveTotalPoints={data.squad.liveTotalPoints}
                      eoTierProp={teamEoTier}
                      onEoTierChange={setTeamEoTier}
                      hideSpotlights
                      locale={locale}
                    />
                  </div>

                  <div className="order-3 lg:order-none lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
                    <LiveClubImpactCard
                      locale={locale}
                      clubs={data.clubImpacts}
                      desktopFillHeight
                    />
                  </div>
                </div>

                {/* Desktop Side Column (Left in RTL, 5 cols): GW Decisions -> Spotlight Trio -> Compact Threats Pitch | Mobile transparent via contents */}
                <div className="contents lg:col-span-5 lg:col-start-8 lg:flex lg:flex-col lg:gap-5">
                  <div className="order-4 lg:order-none">
                    <LiveGwAudit
                      data={data}
                      locale={locale}
                      layout="rail"
                      hideMiniMilestones
                    />
                  </div>

                  {activeSpotlightTriplet ? (
                    <div className="order-1 -mt-1 lg:order-none lg:mt-0">
                      <LiveSpotlightTrio
                        triplet={activeSpotlightTriplet}
                        locale={locale}
                      />
                    </div>
                  ) : null}

                  {data.rank.threatSquadNear ? (
                    <section className="order-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:order-none">
                      <div className="border-b border-slate-100 px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-4.5 w-1 shrink-0 rounded-full bg-danger"
                          />
                          <h3 className="font-sans text-sm font-extrabold tracking-tight text-navy sm:text-base">
                            {copy.threatPitchTitle}
                          </h3>
                        </div>
                        <p className="mt-1 ps-3 text-xs leading-relaxed text-slate-500">
                          {copy.threatPitchSubtitle}
                        </p>
                      </div>
                      <div className="p-2 sm:p-3 lg:p-2.5">
                        <LivePitchView
                          squad={data.rank.threatSquadNear}
                          playerEoMap={data.rank.playerEoMap}
                          threatMode
                          compactDesktop
                          threatRanksLostByElement={data.rank.threatRanksLostNear}
                          locale={locale}
                          compactHeader
                        />
                      </div>
                    </section>
                  ) : null}
                </div>

                {/* Mobile Item 5 | Hidden on Desktop (already displayed in Hero Rank Targets card) */}
                <div className="order-5 lg:hidden">
                  <LiveRankLadderCard
                    locale={locale}
                    milestones={data.rank.milestones}
                    liveRank={shownRank}
                    liveTotalPoints={shownTotalPts}
                  />
                </div>
              </div>
            ) : activeTab === "matches" ? (
              <LiveMatchdayRadar
                edgeRadar={data.edgeRadar}
                matchdayStakes={data.matchdayStakes}
                gameweekId={data.gameweekId}
                locale={locale}
              />
            ) : activeTab === "leagues" ? (
              <LiveLeaguesPanel
                leagues={data.leagues}
                gameweekId={data.gameweekId}
                viewerManagerId={data.manager.id}
                viewerTeamName={data.manager.teamName}
                viewerSquad={data.squad}
                viewerTransfersReceipt={data.transfersReceipt}
                viewerSeasonChips={data.seasonChips}
                refreshVersion={refreshVersion}
                latestTick={latestTick}
                locale={locale}
              />
            ) : (
              <LiveWhatIfPanel data={data} locale={locale} />
            )}

            {shareModalMounted ? (
              <SaveLiveRankImageDialog
                open={shareModalOpen}
                onOpenChange={setShareModalOpen}
                data={data}
                locale={locale}
                subsMode={subsMode}
                initialMode={shareModalMode}
              />
            ) : null}
          </Container>
        </div>
      )}

      {/* Switch / Inspect Any FPL Team Modal */}
      <Dialog open={switchModalOpen} onOpenChange={setSwitchModalOpen}>
        <DialogContent className="max-w-md overflow-x-hidden">
          <DialogHeader className="text-start">
            <DialogTitle className="text-base font-extrabold text-navy">
              {copy.switchTeamDialogTitle}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {copy.switchTeamDialogDesc}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEntrySubmit} className="space-y-3 pt-1">
            <Input
              value={rawIdInput}
              onChange={(e) => {
                setRawIdInput(e.target.value);
                if (inputError) setInputError(null);
              }}
              placeholder={copy.entryInputPlaceholder}
              aria-label={copy.entryInputAria}
              className="h-10 rounded-xl text-sm"
            />
            {inputError ? (
              <p className="rounded-xl bg-danger/8 px-3 py-2 text-xs font-semibold text-danger">
                {inputError}
              </p>
            ) : null}
            <Button
              type="submit"
              disabled={refreshing || loadingInitial}
              className="btn-tactile-pitch h-10 w-full rounded-xl text-sm font-extrabold"
            >
              {refreshing || loadingInitial
                ? copy.entryLoadingAction
                : copy.entrySubmitAction}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
