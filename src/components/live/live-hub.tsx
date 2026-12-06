"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  HelpCircle,
  Link2,
  Minus,
  RefreshCw,
  Share2,
  ShieldCheck,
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
import { parseFplManagerInput, type FplChipCode } from "@/lib/profile";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { LiveManagerDashboardData } from "@/server/services/live-rank";
import { LiveEoPanel } from "./live-eo-panel";
import { LiveLeaguesPanel } from "./live-leagues-panel";
import { LivePitchView } from "./live-pitch-view";
import { SaveLiveRankImageDialog } from "./save-live-rank-image-dialog";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const LIVE_POLL_INTERVAL_MS = 25_000;
const numberFormat = new Intl.NumberFormat("en-US");

type ActiveTab = "team" | "eo" | "leagues";

function RankChevronGraphic() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      className="size-12 shrink-0"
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

function chipDisplayName(
  chip: FplChipCode | null,
  copy: Dictionary["live"]
): string | null {
  switch (chip) {
    case "wildcard":
      return copy.chipWildcard;
    case "freehit":
      return copy.chipFreeHit;
    case "bboost":
      return copy.chipBenchBoost;
    case "3xc":
      return copy.chipTripleCaptain;
    default:
      return null;
  }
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
  const [activeTab, setActiveTab] = useState<ActiveTab>("team");
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [linkingAccount, setLinkingAccount] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);

  // Entry Input & Switch Modal State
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
            // Ignore private-mode storage errors.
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

  // Restore guest manager ID from localStorage when landing without linked/URL ID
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
    () =>
      Boolean(data?.fixtures.some((f) => f.started && !f.finished)),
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

  // 25s silent background polling + tab visibility wakeup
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

  const captainSlot = useMemo(() => {
    if (!data) return null;
    return (
      [...data.squad.pitchStarters, ...data.squad.benchSlots].find(
        (s) => s.element === data.squad.activeCaptainId
      ) ?? null
    );
  }, [data]);

  const activeChipLabel = data
    ? chipDisplayName(data.squad.activeChip, copy)
    : null;

  return (
    <div>
      {/* Broadcast Hero Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
                  {copy.pageTitle}
                </h1>

                {data ? (
                  <>
                    {/* Gameweek Selector */}
                    {data.gameweeks.length > 1 ? (
                      <div className="relative inline-flex items-center">
                        <select
                          value={data.gameweekId}
                          aria-label={format(copy.gwLabel, {
                            gw: data.gameweekId,
                          })}
                          onChange={(e) => {
                            const nextGw = Number(e.target.value);
                            if (Number.isInteger(nextGw) && nextGw > 0) {
                              void fetchDashboard(data.manager.id, {
                                gwId: nextGw,
                              });
                            }
                          }}
                          className="h-8 cursor-pointer appearance-none rounded-full border border-white/20 bg-white/10 ps-3 pe-7 text-xs font-bold text-white backdrop-blur-xs focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                        >
                          {[...data.gameweeks]
                            .sort((a, b) => b.id - a.id)
                            .map((gw) => (
                              <option
                                key={gw.id}
                                value={gw.id}
                                className="bg-navy text-white"
                              >
                                {format(copy.gwLabel, { gw: gw.id })}
                              </option>
                            ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute end-2 size-3.5 text-white/75"
                        />
                      </div>
                    ) : (
                      <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white">
                        {format(copy.gwLabel, { gw: data.gameweekId })}
                      </span>
                    )}

                    {/* Status Pill */}
                    {hasLiveFixture ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-pitch px-2.5 py-0.5 text-micro font-black text-navy-deep">
                        <span className="size-1.5 rounded-full bg-navy-deep animate-live-pulse" />
                        {copy.liveBadge}
                      </span>
                    ) : data.allMatchesFinished && !data.allBonusConfirmed ? (
                      <span className="rounded-full border border-sky-bright/35 bg-sky-bright/15 px-2.5 py-0.5 text-micro font-bold text-sky-bright">
                        {copy.provisionalWindowBadge}
                      </span>
                    ) : data.allBonusConfirmed ? (
                      <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-micro font-bold text-white/85">
                        {copy.finalizedBadge}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>

              {data ? (
                <p
                  dir="auto"
                  className="truncate text-xs font-semibold text-white/80 sm:text-sm"
                >
                  <span className="font-bold text-pitch">
                    {data.manager.teamName || data.manager.managerName}
                  </span>
                  <span className="mx-1.5 text-white/40">·</span>
                  <span>{data.manager.managerName}</span>
                  <span className="mx-1.5 text-white/40">·</span>
                  <span dir="ltr" className="font-mono text-xs text-white/70">
                    #{data.manager.id}
                  </span>
                </p>
              ) : null}
            </div>

            {/* Header Actions */}
            {data ? (
              <div className="flex flex-wrap items-center gap-2">
                {initialViewer.isSignedIn && linkedManagerId === null ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleLinkCurrentToAccount}
                    disabled={linkingAccount}
                    className="btn-tactile-pitch h-9 gap-1.5 rounded-xl px-3 text-xs font-bold"
                  >
                    <Link2 aria-hidden="true" className="size-3.5" />
                    <span>
                      {linkingAccount
                        ? copy.linkingTeamAction
                        : copy.linkThisTeamAction}
                    </span>
                  </Button>
                ) : initialViewer.isSignedIn &&
                  linkedManagerId !== null &&
                  linkedManagerId !== data.manager.id ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      void fetchDashboard(linkedManagerId, {
                        gwId: data.gameweekId,
                      })
                    }
                    className="btn-tactile-pitch h-9 gap-1.5 rounded-xl px-3 text-xs font-bold"
                  >
                    <UserCheck aria-hidden="true" className="size-3.5" />
                    <span>{copy.myLinkedTeamAction}</span>
                  </Button>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    setInputError(null);
                    setSwitchModalOpen(true);
                  }}
                  className="btn-save-image inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
                >
                  <Users aria-hidden="true" className="size-3.5 text-sky-bright" />
                  <span>{copy.changeTeamAction}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  className="btn-save-image inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
                >
                  <Share2 aria-hidden="true" className="size-3.5 text-pitch" />
                  <span>{copy.shareCardAction}</span>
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
                  className="btn-save-image inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold disabled:opacity-60"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 text-white",
                      refreshing && "animate-spin"
                    )}
                  />
                  <span>
                    {refreshing ? copy.refreshingAction : copy.refreshAction}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </Container>
      </section>

      {/* Main Content */}
      <Container className="py-5 md:py-7">
        {loadingInitial ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        ) : !data ? (
          /* Entry Pedestal for Guest / Unlinked First Visit */
          <div className="mx-auto max-w-[var(--live-entry-pedestal-w)] py-4 sm:py-8">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-md sm:p-8">
              <div className="mb-5 flex flex-col items-center text-center">
                <RankChevronGraphic />
                <h2 className="mt-3 text-xl font-extrabold text-navy sm:text-2xl">
                  {copy.entryPedestalTitle}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {copy.entryPedestalSubtitle}
                </p>
              </div>

              <form onSubmit={handleEntrySubmit} className="space-y-3">
                <Input
                  value={rawIdInput}
                  onChange={(e) => {
                    setRawIdInput(e.target.value);
                    if (inputError) setInputError(null);
                  }}
                  placeholder={copy.entryInputPlaceholder}
                  aria-label={copy.entryInputAria}
                  className="h-11 rounded-xl text-sm"
                />

                {inputError ? (
                  <p className="rounded-xl bg-danger/8 px-3 py-2 text-xs font-semibold text-danger">
                    {inputError}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  className="btn-tactile-pitch h-11 w-full rounded-xl text-sm font-extrabold"
                >
                  {copy.entrySubmitAction}
                </Button>
              </form>

              <div className="mt-4 border-t border-slate-100 pt-3">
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
                  <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                    {copy.entryHelpSteps}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Above-the-Fold 1x4 Broadcast Scoreboard */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {/* KPI 1: Live GW Net Points */}
              <div className="live-kpi-card flex flex-col justify-between p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-slate-500">
                    {copy.kpiGwPoints}
                  </span>
                  {data.squad.transferHitCost > 0 ? (
                    <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-danger tabular-nums">
                      {format(copy.kpiHitBadge, {
                        cost: data.squad.transferHitCost,
                      })}
                    </span>
                  ) : null}
                </div>

                <div className="my-1.5 flex items-baseline gap-2 tabular-nums">
                  <span
                    dir="ltr"
                    className="text-3xl font-black tracking-tight text-navy sm:text-4xl"
                  >
                    {data.squad.netGwPoints}
                  </span>
                  {data.squad.provisionalBonusTotal > 0 ? (
                    <span className="rounded-lg bg-sky-soft px-1.5 py-0.5 text-micro font-bold text-sky-strong">
                      {format(copy.kpiProvBonusBadge, {
                        pts: data.squad.provisionalBonusTotal,
                      })}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 text-micro font-semibold text-muted-foreground tabular-nums">
                  <span>
                    {format(copy.kpiPlayedCount, {
                      played: data.squad.playedScoringSlots,
                      total: data.squad.totalScoringSlots,
                    })}
                  </span>
                  <span className="text-navy">
                    {data.squad.remainingFixtureAppearances > 0
                      ? format(copy.kpiRemainingCount, {
                          count: data.squad.remainingFixtureAppearances,
                        })
                      : copy.kpiAllPlayed}
                  </span>
                </div>
              </div>

              {/* KPI 2: Live Overall Rank + Arrow (Hero Navy Card) */}
              <div className="live-kpi-card-rank flex flex-col justify-between p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-white/75">
                    {copy.kpiLiveRank}
                  </span>
                  {data.rank.rankDeltaPercent !== null &&
                  data.rank.rankDelta !== null &&
                  data.rank.rankDelta !== 0 ? (
                    <span
                      dir="ltr"
                      className={cn(
                        "text-micro font-extrabold tabular-nums",
                        data.rank.rankDelta > 0
                          ? "text-pitch"
                          : "text-danger"
                      )}
                    >
                      {data.rank.rankDelta > 0 ? "+" : ""}
                      {data.rank.rankDeltaPercent}%
                    </span>
                  ) : null}
                </div>

                <div className="my-1.5 flex flex-wrap items-center gap-2 tabular-nums">
                  <span
                    dir="ltr"
                    className="text-2xl font-black tracking-tight text-white sm:text-3xl"
                  >
                    #{numberFormat.format(data.rank.estimatedLiveRank)}
                  </span>

                  {data.rank.rankDelta !== null ? (
                    data.rank.rankDelta > 0 ? (
                      <span
                        dir="ltr"
                        className="live-arrow-up inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-micro font-extrabold"
                      >
                        <ArrowUp aria-hidden="true" className="size-3" />+
                        {numberFormat.format(data.rank.rankDelta)}
                      </span>
                    ) : data.rank.rankDelta < 0 ? (
                      <span
                        dir="ltr"
                        className="live-arrow-down inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-micro font-extrabold"
                      >
                        <ArrowDown aria-hidden="true" className="size-3" />-
                        {numberFormat.format(Math.abs(data.rank.rankDelta))}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-white/12 px-2 py-0.5 text-micro font-bold text-white/85">
                        <Minus aria-hidden="true" className="size-3" />
                      </span>
                    )
                  ) : null}
                </div>

                <div className="text-micro font-medium text-white/70 tabular-nums">
                  {data.isCohortWarming
                    ? copy.kpiWarmingCohort
                    : data.rank.preGwRank
                      ? format(copy.kpiPreGwRank, {
                          rank: numberFormat.format(data.rank.preGwRank),
                        })
                      : copy.kpiRankHold}
                </div>
              </div>

              {/* KPI 3: Safety Score */}
              <div className="live-kpi-card flex flex-col justify-between p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-slate-500">
                    {copy.kpiSafetyScore}
                  </span>
                  <ShieldCheck
                    aria-hidden="true"
                    className={cn(
                      "size-4",
                      data.rank.safetyDelta >= 0
                        ? "text-pitch-strong"
                        : "text-danger"
                    )}
                  />
                </div>

                <div className="my-1.5 flex flex-wrap items-center gap-2 tabular-nums">
                  <span
                    dir="ltr"
                    className="text-3xl font-black tracking-tight text-navy sm:text-4xl"
                  >
                    {data.rank.safetyScore}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-micro font-extrabold",
                      data.rank.safetyDelta > 0
                        ? "live-arrow-up-light"
                        : data.rank.safetyDelta < 0
                          ? "live-arrow-down-light"
                          : "bg-slate-100 text-slate-700"
                    )}
                  >
                    {data.rank.safetyDelta > 0
                      ? format(copy.kpiAboveSafety, {
                          pts: data.rank.safetyDelta,
                        })
                      : data.rank.safetyDelta < 0
                        ? format(copy.kpiBelowSafety, {
                            pts: data.rank.safetyDelta,
                          })
                        : copy.kpiAtSafety}
                  </span>
                </div>

                <div className="text-micro font-semibold text-muted-foreground tabular-nums">
                  {format(copy.kpiTop10kAvg, {
                    pts: data.rank.top10kAverageNet,
                  })}
                </div>
              </div>

              {/* KPI 4: Live Total Points & Captain */}
              <div className="live-kpi-card flex flex-col justify-between p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-bold text-slate-500">
                    {copy.kpiLiveTotal}
                  </span>
                  {activeChipLabel ? (
                    <span className="rounded-full bg-navy px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                      {activeChipLabel}
                    </span>
                  ) : null}
                </div>

                <div className="my-1.5 flex items-baseline gap-2 tabular-nums">
                  <span
                    dir="ltr"
                    className="text-3xl font-black tracking-tight text-navy sm:text-4xl"
                  >
                    {numberFormat.format(data.squad.liveTotalPoints)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 text-micro font-semibold text-muted-foreground tabular-nums">
                  {captainSlot?.player ? (
                    <span className="truncate text-navy">
                      {format(copy.kpiCaptainSummary, {
                        name: captainSlot.player.webName,
                        pts: captainSlot.multipliedPoints,
                      })}
                    </span>
                  ) : null}
                  <span>
                    {format(copy.kpiBenchPoints, {
                      pts: data.squad.benchPoints,
                    })}
                  </span>
                </div>
              </div>
            </div>

            {/* Primary 3-Tab Switcher */}
            <div
              role="tablist"
              className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "team"}
                onClick={() => setActiveTab("team")}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-2 text-xs font-extrabold transition-colors sm:text-sm",
                  activeTab === "team"
                    ? "bg-navy text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-navy"
                )}
              >
                <span className="truncate">{copy.tabTeam}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "eo"}
                onClick={() => setActiveTab("eo")}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-2 text-xs font-extrabold transition-colors sm:text-sm",
                  activeTab === "eo"
                    ? "bg-navy text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-navy"
                )}
              >
                <span className="truncate">{copy.tabEo}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "leagues"}
                onClick={() => setActiveTab("leagues")}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-extrabold transition-colors sm:text-sm",
                  activeTab === "leagues"
                    ? "bg-navy text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-50 hover:text-navy"
                )}
              >
                <Trophy
                  aria-hidden="true"
                  className={cn(
                    "hidden size-3.5 shrink-0 sm:inline",
                    activeTab === "leagues" ? "text-pitch" : "text-slate-400"
                  )}
                />
                <span className="truncate">{copy.tabLeagues}</span>
                {data.leagues.length > 0 ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold tabular-nums",
                      activeTab === "leagues"
                        ? "bg-white/15 text-pitch"
                        : "bg-slate-100 text-slate-600"
                    )}
                  >
                    {data.leagues.length}
                  </span>
                ) : null}
              </button>
            </div>

            {/* Active Tab Panel */}
            {activeTab === "team" ? (
              <LivePitchView squad={data.squad} locale={locale} />
            ) : activeTab === "eo" ? (
              <LiveEoPanel
                eoNearRank={data.rank.eoNearRank}
                eoTop10k={data.rank.eoTop10k}
                locale={locale}
              />
            ) : (
              <LiveLeaguesPanel
                leagues={data.leagues}
                gameweekId={data.gameweekId}
                viewerManagerId={data.manager.id}
                viewerTeamName={data.manager.teamName}
                viewerSquad={data.squad}
                refreshVersion={refreshVersion}
                locale={locale}
              />
            )}

            <SaveLiveRankImageDialog
              open={shareModalOpen}
              onOpenChange={setShareModalOpen}
              data={data}
              locale={locale}
            />
          </div>
        )}
      </Container>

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
