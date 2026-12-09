"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  HelpCircle,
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
import { Container } from "@/components/container";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { parseFplManagerInput } from "@/lib/profile";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { LiveClubImpactCard } from "./live-club-impact";
import {
  formatChipName,
  formatPointsText,
  pointUnitForCount,
} from "./live-format";
import { LiveGwAudit } from "./live-gw-audit";
import { LiveLeaguesPanel } from "./live-leagues-panel";
import { LiveMatchdayRadar } from "./live-matchday-radar";
import { LivePitchView } from "./live-pitch-view";
import { LiveRankLadderCard } from "./live-rank-ladder";
import { LiveWhatIfPanel } from "./live-whatif-panel";
import { SaveLiveRankImageDialog } from "./save-live-rank-image-dialog";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const LIVE_POLL_INTERVAL_MS = 25_000;
const numberFormat = new Intl.NumberFormat("en-US");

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
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600 sm:size-10">
        <Minus aria-hidden="true" className="size-4.5" strokeWidth={2.75} />
      </span>
    );
  }

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="size-9 shrink-0 drop-shadow-xs sm:size-10"
    >
      <circle
        cx="12"
        cy="12"
        r="11"
        style={{
          fill:
            tone === "up"
              ? "var(--color-fpl-arrow-up)"
              : "var(--color-fpl-arrow-down)",
          stroke:
            tone === "up"
              ? "var(--color-fpl-arrow-up-ring)"
              : "var(--color-fpl-arrow-down-ring)",
        }}
        strokeWidth="1.25"
      />
      {tone === "down" ? (
        <polygon
          points="7.1,10.1 9.3,7.9 12,10.6 14.7,7.9 16.9,10.1 12,15.0"
          className="fill-white"
        />
      ) : (
        <polygon
          points="7.1,13.9 9.3,16.1 12,13.4 14.7,16.1 16.9,13.9 12,9.0"
          className="fill-white"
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
  locale,
}: {
  initialData: LiveManagerDashboardData | null;
  initialViewer: {
    isSignedIn: boolean;
    linkedManagerId: number | null;
  };
  initialRequestedId: number | null;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.live;

  const [data, setData] = useState<LiveManagerDashboardData | null>(initialData);
  const [linkedManagerId, setLinkedManagerId] = useState<number | null>(
    initialViewer.linkedManagerId
  );
  const [activeTab, setActiveTab] = useState<MainLiveTab>("team");
  const [subsMode, setSubsMode] = useState<"post" | "pre">("post");
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [linkingAccount, setLinkingAccount] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const [rawIdInput, setRawIdInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(
    initialRequestedId !== null && initialData === null
      ? format(copy.errorNotFound, { id: initialRequestedId })
      : null
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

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
      if (!options.silent) {
        if (data === null) setLoadingInitial(true);
        else setRefreshing(true);
      }
      setInputError(null);

      try {
        const params = new URLSearchParams();
        params.set("id", String(managerId));
        if (options.gwId) params.set("gw", String(options.gwId));
        if (options.forceFresh) params.set("refresh", "1");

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
          data?: LiveManagerDashboardData;
        };
        if (!json.data) return false;

        setData(json.data);
        if (options.persistGuest && typeof window !== "undefined") {
          try {
            window.localStorage.setItem(
              GUEST_MANAGER_STORAGE_KEY,
              String(managerId)
            );
          } catch {
            // Safe no-op.
          }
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
    [data, copy.errorNotFound, copy.errorUnavailable, syncUrlParams]
  );

  useEffect(() => {
    if (initialData !== null || initialRequestedId !== null) return;
    if (typeof window === "undefined") return;
    try {
      const stored = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
      if (!stored) return;
      const parsed = Number(stored);
      if (Number.isInteger(parsed) && parsed > 0) {
        void fetchDashboard(parsed, { persistGuest: false });
      }
    } catch {
      // Safe no-op.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  useEffect(() => {
    if (!data || !shouldAutoPoll) return;
    const managerId = data.manager.id;
    const gwId = data.gameweekId;

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchDashboard(managerId, { gwId, silent: true });
      }
    }, LIVE_POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchDashboard(managerId, { gwId, silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [data, shouldAutoPoll, fetchDashboard]);

  const handleEntrySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawIdInput);
    if (!parsed.ok) {
      setInputError(mapParseError(parsed.reason, copy));
      return;
    }

    const ok = await fetchDashboard(parsed.id, { persistGuest: true });
    if (ok) {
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

  const tabs: Array<{ key: MainLiveTab; label: string }> = [
    { key: "team", label: copy.mainTabTeam },
    { key: "matches", label: copy.mainTabMatches },
    { key: "leagues", label: copy.mainTabLeagues },
    { key: "ownership", label: copy.mainTabOwnership },
  ];

  return (
    <div>
      {/* Compact Executive Broadcast Header — Zero Orphan Buttons */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-2.5 md:py-3.5">
          {/* Row 1: Title + GW/Live Pill (Start) & Share + Refresh (End) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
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
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  className="btn-save-image inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-[length:var(--text-live-sub)] font-bold sm:px-3"
                >
                  <Share2 aria-hidden="true" className="size-3.5 text-pitch" />
                  <span className="sm:hidden">{copy.shareShortAction}</span>
                  <span className="hidden sm:inline">
                    {copy.shareCardAction}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() =>
                    void fetchDashboard(data.manager.id, {
                      gwId: data.gameweekId,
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

          {/* Row 2: Frosted Manager Identity Bar + Inline Link & Change ID */}
          {data ? (
            <div className="live-manager-bar mt-2.5 flex items-center justify-between gap-2 rounded-xl px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    dir="auto"
                    className="truncate text-xs font-extrabold tracking-tight text-pitch sm:text-sm"
                  >
                    {data.manager.teamName || data.manager.managerName}
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[length:var(--text-badge-micro)] font-bold text-white/80 tabular-nums">
                    <span dir="ltr" className="inline-block">
                      #{data.manager.id}
                    </span>
                  </span>
                </div>
                <p
                  dir="auto"
                  className="mt-0.5 truncate text-[length:var(--text-live-micro)] font-semibold text-white/75 sm:text-xs"
                >
                  {data.manager.managerName}
                </p>
              </div>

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
        </Container>
      </section>

      {/* Main Content */}
      {loadingInitial ? (
        <Container className="py-4">
          <div className="space-y-3">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        </Container>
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
          {/* ZONE 1: Above-Card Rank Verdict Strip + Broadcast Scoreboard (lg:col-span-8) + Live Rank Ladder (lg:col-span-4) */}
          <Container className="pt-3 pb-2.5">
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
                      Math.min(82, Math.round((shownSafety / scaleMax) * 100))
                    )
                  : 0;

              const safetyProgressPct =
                shownSafety > 0
                  ? Math.max(
                      4,
                      Math.min(
                        100,
                        Math.round((Math.max(0, shownGwPts) / scaleMax) * 100)
                      )
                    )
                  : 100;

              return (
                <div
                  className={cn(
                    "mb-3 rounded-2xl tabular-nums",
                    verdictTone === "up"
                      ? "live-verdict-strip-up"
                      : verdictTone === "down"
                        ? "live-verdict-strip-down"
                        : "live-verdict-strip-neutral"
                  )}
                >
                  <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2.5 sm:px-5 sm:pt-4 sm:pb-3">
                    {/* Start: Official FPL Arrow Emblem + Athletic Display Verdict */}
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span
                        className={cn(
                          "inline-flex shrink-0",
                          verdictTone === "up"
                            ? "live-verdict-arrow-ring-up"
                            : verdictTone === "down"
                              ? "live-verdict-arrow-ring-down"
                              : null
                        )}
                      >
                        <FplOfficialArrowBadge tone={verdictTone} />
                      </span>
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "font-heading text-lg leading-none font-extrabold sm:text-xl",
                            locale === "en" && "tracking-wide uppercase"
                          )}
                        >
                          {verdictTitle}
                        </p>
                        <p className="mt-1 font-sans text-xs leading-snug font-semibold text-slate-600 sm:text-sm">
                          {leadParts ? (
                            <>
                              {leadParts[0]}
                              <span
                                dir="ltr"
                                className="inline-block font-extrabold text-navy"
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

                    {/* End: Architectural Tinted Safety Gap Readout */}
                    <div className="flex shrink-0 flex-col items-end">
                      <span
                        dir="ltr"
                        className={cn(
                          "inline-flex items-center justify-center rounded-xl px-3 py-1 font-heading text-lg leading-none font-black sm:text-xl",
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
                      <span className="mt-1 text-[length:var(--text-live-micro)] font-semibold text-slate-400">
                        {format(copy.heroVerdictSafetySub, {
                          pts: shownSafety,
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Modern Inset Safety Progress Line with Calibrated Safety Threshold Tick */}
                  {shownSafety > 0 ? (
                    <div className="px-4 pb-3 pt-0.5 sm:px-5 sm:pb-3.5">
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

            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:items-stretch">
              <div className="live-kpi-card-rank flex flex-col justify-between p-4 sm:p-5 lg:col-span-8">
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

                  {activeChipLabel ? (
                    <span className="rounded-full bg-pitch/20 px-2.5 py-0.5 text-[length:var(--text-live-micro)] font-extrabold text-pitch">
                      {activeChipLabel}
                    </span>
                  ) : null}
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

                  {/* Hero 2: Live World Rank + Exact % Change */}
                  <div className="min-w-0 border-s border-white/12 ps-3.5 sm:ps-5">
                    <span className="block text-[length:var(--text-live-sub)] font-bold text-white/75 sm:text-xs">
                      {copy.kpiLiveRank}
                    </span>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        dir="ltr"
                        className="inline-block text-[length:var(--text-live-hero-rank)] leading-none font-black tracking-tight text-white sm:text-[length:var(--text-live-hero-rank-sm)]"
                      >
                        #{numberFormat.format(shownRank)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[length:var(--text-live-micro)]">
                      {shownDelta !== null ? (
                        shownDelta > 0 ? (
                          <>
                            <span className="live-arrow-up inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-extrabold">
                              <ArrowUp aria-hidden="true" className="size-2.5" />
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
                              <ArrowDown aria-hidden="true" className="size-2.5" />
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
                      {Math.round(data.rank.overallAverageNet)}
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
                      {data.rank.top10kAverageNet}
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
                      {data.rank.gwRank
                        ? numberFormat.format(data.rank.gwRank)
                        : "–"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Desktop Top-Right Compact Rank Ladder */}
              <div className="hidden lg:col-span-4 lg:block">
                <LiveRankLadderCard
                  locale={locale}
                  milestones={data.rank.milestones}
                  liveRank={shownRank}
                  liveTotalPoints={shownTotalPts}
                  compact
                />
              </div>
            </div>
          </Container>

          {/* ZONE 2: Sticky Tactile Broadcast 4-Tab Pill Dock */}
          <nav
            aria-label={copy.pageTitle}
            className="live-fotmob-tabbar sticky top-[var(--header-mobile-height)] z-30 py-1.5 sm:py-2 lg:top-[var(--header-height)]"
          >
            <Container className="px-2.5 sm:px-6">
              <div
                role="tablist"
                className="live-tab-dock flex items-stretch gap-1 rounded-2xl p-1 sm:grid sm:grid-cols-4"
              >
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-active={isActive}
                      onClick={() => setActiveTab(tab.key)}
                      className="live-fotmob-tab flex flex-[1_1_auto] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-center sm:flex-row sm:gap-1.5 sm:px-3 sm:py-2"
                    >
                      <MainTabIcon tab={tab.key} active={isActive} />
                      <span className="text-[length:var(--text-live-tab-mobile)] leading-tight font-extrabold whitespace-nowrap sm:text-xs">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Container>
          </nav>

          {/* ZONE 3: Active Tab Content (Desktop Broadcast Multi-Column Grids) */}
          <Container className="py-3.5 md:py-5">
            {activeTab === "team" ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
                <div className="space-y-4 lg:col-span-7">
                  <LivePitchView
                    squad={data.squad}
                    playerEoMap={data.rank.playerEoMap}
                    whatIfCurve={data.rank.whatIfCurve}
                    postSubsRank={data.rank.postSubsRank}
                    liveTotalPoints={data.squad.liveTotalPoints}
                    spotlightsNear={{
                      star: data.rank.starPlayer,
                      flop: data.rank.flopPlayer,
                      killer: data.rank.killerPlayer,
                    }}
                    spotlightsTop10k={data.rank.spotlightsTop10k}
                    locale={locale}
                  />
                  {data.rank.threatSquadNear ? (
                    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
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
                      <div className="p-2 sm:p-3">
                        <LivePitchView
                          squad={data.rank.threatSquadNear}
                          playerEoMap={data.rank.playerEoMap}
                          threatMode
                          threatRanksLostByElement={data.rank.threatRanksLostNear}
                          locale={locale}
                          compactHeader
                        />
                      </div>
                    </section>
                  ) : null}
                  <LiveClubImpactCard
                    locale={locale}
                    clubs={data.clubImpacts}
                  />
                </div>
                <div className="space-y-4 lg:sticky lg:top-28 lg:col-span-5">
                  <LiveGwAudit
                    data={data}
                    locale={locale}
                    layout="rail"
                    hideMiniMilestones
                  />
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
                locale={locale}
              />
            ) : (
              <LiveWhatIfPanel data={data} locale={locale} />
            )}

            <SaveLiveRankImageDialog
              open={shareModalOpen}
              onOpenChange={setShareModalOpen}
              data={data}
              locale={locale}
            />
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
