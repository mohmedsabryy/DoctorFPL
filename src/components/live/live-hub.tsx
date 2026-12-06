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
  Target,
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
import { LiveLeaguesPanel } from "./live-leagues-panel";
import { LiveMatchdayRadar } from "./live-matchday-radar";
import { LivePitchView } from "./live-pitch-view";
import { LiveSummaryPanel } from "./live-summary-panel";
import { LiveWhatIfPanel } from "./live-whatif-panel";
import { SaveLiveRankImageDialog } from "./save-live-rank-image-dialog";

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const LIVE_POLL_INTERVAL_MS = 25_000;
const numberFormat = new Intl.NumberFormat("en-US");

type SectionAnchor = "squad" | "radar" | "leagues" | "swings" | "lab";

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
  const [activeAnchor, setActiveAnchor] = useState<SectionAnchor>("squad");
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

  const scrollToSection = (anchor: SectionAnchor) => {
    setActiveAnchor(anchor);
    if (typeof document === "undefined") return;
    const el = document.getElementById(`live-sec-${anchor}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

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
    ? chipDisplayName(data.squad.activeChip, copy)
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
  const shownDeltaPct = data
    ? subsMode === "post"
      ? data.rank.rankDeltaPercent
      : data.rank.preSubsDeltaPercent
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

  // Next unreached milestone directly above viewer's live rank
  const nextMilestone = useMemo(() => {
    if (!data || data.rank.milestones.length === 0) return null;
    const unreached = data.rank.milestones.filter((m) => m.pointsAway > 0);
    if (unreached.length > 0) {
      return unreached[unreached.length - 1]!;
    }
    return data.rank.milestones[0]!;
  }, [data]);

  const milestoneProgressPct = useMemo(() => {
    if (!nextMilestone) return 100;
    if (nextMilestone.pointsAway <= 0) return 100;
    const span = Math.max(15, nextMilestone.pointsAway + 15);
    return Math.max(12, Math.min(96, Math.round((15 / span) * 100)));
  }, [nextMilestone]);

  const jumpItems: Array<{ key: SectionAnchor; label: string }> = [
    { key: "squad", label: copy.jumpSquad },
    { key: "radar", label: copy.jumpRadar },
    { key: "leagues", label: copy.jumpLeagues },
    { key: "swings", label: copy.jumpSwings },
    { key: "lab", label: copy.jumpLab },
  ];

  return (
    <div>
      {/* Compact Broadcast Hero Header */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-2.5 md:py-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-lg font-extrabold tracking-tight text-white sm:text-2xl md:text-3xl">
                  {copy.pageTitle}
                </h1>

                {data ? (
                  <>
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
                          className="h-7 cursor-pointer appearance-none rounded-full border border-white/20 bg-white/10 ps-2.5 pe-6 text-micro font-bold text-white backdrop-blur-xs focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                        >
                          {[...data.gameweeks]
                            .sort((a, b) => b.id - a.id)
                            .map((gw) => (
                              <option
                                key={gw.id}
                                value={gw.id}
                                className="bg-navy text-white"
                              >
                                {format(copy.gwShort, { gw: gw.id })}
                              </option>
                            ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute end-1.5 size-3 text-white/75"
                        />
                      </div>
                    ) : (
                      <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-micro font-bold text-white">
                        {format(copy.gwShort, { gw: data.gameweekId })}
                      </span>
                    )}

                    {hasLiveFixture ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pitch px-2 py-0.5 text-[length:var(--text-badge-micro)] font-black text-navy-deep">
                        <span className="size-1.5 rounded-full bg-navy-deep animate-live-pulse" />
                        {copy.liveBadge}
                      </span>
                    ) : data.allMatchesFinished && !data.allBonusConfirmed ? (
                      <span className="rounded-full border border-sky-bright/35 bg-sky-bright/15 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-sky-bright">
                        {copy.provisionalWindowBadge}
                      </span>
                    ) : null}

                    {activeChipLabel ? (
                      <span className="rounded-full bg-pitch/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-pitch">
                        {activeChipLabel}
                      </span>
                    ) : null}
                  </>
                ) : null}
              </div>

              {data ? (
                <p
                  dir="auto"
                  className="text-micro font-semibold text-white/80 sm:text-xs"
                >
                  <span className="font-bold text-pitch">
                    {data.manager.teamName || data.manager.managerName}
                  </span>
                  <span className="mx-1.5 text-white/40">·</span>
                  <span>{data.manager.managerName}</span>
                  <span className="mx-1.5 text-white/40">·</span>
                  <span dir="ltr" className="font-mono text-white/65">
                    #{data.manager.id}
                  </span>
                </p>
              ) : null}
            </div>

            {/* Compact Header Action Strip */}
            {data ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {initialViewer.isSignedIn && linkedManagerId === null ? (
                  <button
                    type="button"
                    onClick={handleLinkCurrentToAccount}
                    disabled={linkingAccount}
                    className="btn-tactile-pitch inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-extrabold"
                  >
                    <Link2 aria-hidden="true" className="size-3" />
                    <span>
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
                    className="btn-tactile-pitch inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-extrabold"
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
                  className="btn-save-image inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-bold"
                >
                  <Users aria-hidden="true" className="size-3 text-sky-bright" />
                  <span>{copy.changeTeamAction}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  className="btn-save-image inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-bold"
                >
                  <Share2 aria-hidden="true" className="size-3 text-pitch" />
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
                  aria-label={copy.refreshAction}
                  className="btn-save-image inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-bold disabled:opacity-60"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      "size-3 text-white",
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
        </Container>
      </section>

      {/* Main Content */}
      <Container className="py-3 md:py-5">
        {loadingInitial ? (
          <div className="space-y-3">
            <Skeleton className="h-36 w-full rounded-2xl" />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        ) : !data ? (
          /* Entry Pedestal */
          <div className="mx-auto max-w-[var(--live-entry-pedestal-w)] py-4 sm:py-8">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-md sm:p-7">
              <div className="mb-4 flex flex-col items-center text-center">
                <RankChevronGraphic />
                <h2 className="mt-2.5 text-lg font-extrabold text-navy sm:text-xl">
                  {copy.entryPedestalTitle}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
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
                  <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                    {copy.entryHelpSteps}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* ZONE 1: Unified Zero-Duplication Broadcast Scoreboard + Visual Next-Target Bar */}
            <div className="live-kpi-card-rank p-3.5 sm:p-4">
              {/* Row 1: Green Arrow Verdict + Auto-Subs Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 text-micro font-extrabold",
                    shownSafetyDelta > 0
                      ? "live-arrow-up"
                      : shownSafetyDelta < 0
                        ? "live-arrow-down"
                        : "bg-white/12 text-white/90"
                  )}
                >
                  {shownSafetyDelta > 0
                    ? format(copy.verdictGreen, { pts: shownSafetyDelta })
                    : shownSafetyDelta < 0
                      ? format(copy.verdictRed, {
                          pts: Math.abs(shownSafetyDelta),
                        })
                      : copy.verdictHold}
                </span>

                <div className="inline-flex rounded-full border border-white/15 bg-white/8 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSubsMode("post")}
                    className={cn(
                      "cursor-pointer rounded-full px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold transition-colors sm:px-2.5 sm:text-micro",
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
                      "cursor-pointer rounded-full px-2 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold transition-colors sm:px-2.5 sm:text-micro",
                      subsMode === "pre"
                        ? "bg-pitch text-navy-deep"
                        : "text-white/75 hover:text-white"
                    )}
                  >
                    {copy.startingXiOnly}
                  </button>
                </div>
              </div>

              {/* Row 2: Unclipped Live Rank + Arrow + Pre-GW & Top % */}
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    dir="ltr"
                    className="text-[length:var(--text-live-hero-rank)] leading-none font-black tracking-tight text-white sm:text-[length:var(--text-live-hero-rank-sm)]"
                  >
                    #{numberFormat.format(shownRank)}
                  </span>

                  {shownDelta !== null ? (
                    shownDelta > 0 ? (
                      <span
                        dir="ltr"
                        className="live-arrow-up inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-micro font-extrabold"
                      >
                        <ArrowUp aria-hidden="true" className="size-3" />+
                        {numberFormat.format(shownDelta)}
                        {shownDeltaPct !== null ? ` (+${shownDeltaPct}%)` : ""}
                      </span>
                    ) : shownDelta < 0 ? (
                      <span
                        dir="ltr"
                        className="live-arrow-down inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-micro font-extrabold"
                      >
                        <ArrowDown aria-hidden="true" className="size-3" />-
                        {numberFormat.format(Math.abs(shownDelta))}
                        {shownDeltaPct !== null ? ` (${shownDeltaPct}%)` : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-white/12 px-2 py-0.5 text-micro font-bold text-white/85">
                        <Minus aria-hidden="true" className="size-3" />
                      </span>
                    )
                  ) : null}
                </div>

                <div className="flex items-center gap-2 text-micro font-medium text-white/75">
                  <span>
                    {data.isCohortWarming
                      ? copy.kpiWarmingCohort
                      : data.rank.preGwRank
                        ? format(copy.kpiPreGwRank, {
                            rank: numberFormat.format(data.rank.preGwRank),
                          })
                        : copy.kpiRankHold}
                  </span>
                  <span>·</span>
                  <span className="font-bold text-sky-bright">
                    {format(copy.topPercentBadge, {
                      pct: data.rank.overallRankPercent,
                    })}
                  </span>
                </div>
              </div>

              {/* Row 3: 5 Non-Duplicated Compact Metrics (Zero `...` on 8-digit numbers!) */}
              <div className="mt-3 grid grid-cols-5 gap-1 border-t border-white/12 pt-2.5 text-center tabular-nums">
                <div>
                  <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/60 uppercase">
                    {copy.tileGwLive}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-[length:var(--text-live-stat-dense)] font-black text-pitch sm:text-sm"
                  >
                    {shownGwPts}
                  </span>
                </div>

                <div>
                  <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/60 uppercase">
                    {copy.greenArrowLine}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-[length:var(--text-live-stat-dense)] font-black text-white sm:text-sm"
                  >
                    {shownSafety}
                  </span>
                </div>

                <div>
                  <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/60 uppercase">
                    {copy.seasonTotalShort}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-[length:var(--text-live-stat-dense)] font-black text-white sm:text-sm"
                  >
                    {numberFormat.format(shownTotalPts)}
                  </span>
                </div>

                <div>
                  <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/60 uppercase">
                    {copy.gwRankShort}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-[length:var(--text-live-stat-dense)] font-black text-white sm:text-sm"
                  >
                    {data.rank.gwRank
                      ? numberFormat.format(data.rank.gwRank)
                      : "–"}
                  </span>
                </div>

                <div>
                  <span className="block text-[length:var(--text-live-tile-label)] font-bold text-white/60 uppercase">
                    {copy.colPlayed}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 block text-[length:var(--text-live-stat-dense)] font-black text-sky-bright sm:text-sm"
                  >
                    {data.squad.playedScoringSlots}/{data.squad.totalScoringSlots}
                  </span>
                </div>
              </div>

              {/* Row 4: Visual Progress Bar to Next Rank Target */}
              {nextMilestone ? (
                <div className="mt-2.5 rounded-xl bg-white/8 px-3 py-2">
                  <div className="flex items-center justify-between gap-2 text-micro tabular-nums">
                    <span className="inline-flex items-center gap-1 font-bold text-white">
                      <Target aria-hidden="true" className="size-3 text-pitch" />
                      {format(copy.nextMilestoneTitle, {
                        tier: nextMilestone.key.toUpperCase(),
                      })}
                    </span>
                    <span className="font-extrabold text-pitch">
                      {nextMilestone.pointsAway > 0
                        ? format(copy.nextMilestoneNeed, {
                            pts: nextMilestone.pointsAway,
                            req: nextMilestone.requiredScore,
                          })
                        : format(copy.nextMilestoneUnlocked, {
                            tier: nextMilestone.key.toUpperCase(),
                          })}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                    <div
                      className="h-full rounded-full bg-pitch transition-all"
                      style={{ width: `${milestoneProgressPct}%` }}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* Sticky Quick-Jump Anchor Bar */}
            <nav
              aria-label={copy.pageTitle}
              className="sticky top-[var(--header-mobile-height)] z-30 flex items-center gap-1 rounded-2xl border border-slate-200/95 bg-white/95 p-1 shadow-xs backdrop-blur-md lg:top-[var(--header-height)]"
            >
              {jumpItems.map((item) => {
                const active = activeAnchor === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => scrollToSection(item.key)}
                    className={cn(
                      "flex min-h-8.5 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-xl px-1.5 text-[length:var(--text-live-tab-mobile)] font-extrabold whitespace-nowrap transition-colors sm:px-2.5 sm:text-xs",
                      active
                        ? "bg-navy text-white shadow-2xs"
                        : "text-slate-600 hover:bg-slate-50 hover:text-navy"
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* SECTION 1 (Priority #1): Official DoctorFPL Pitch + 3 Live Lenses */}
            <div id="live-sec-squad" className="scroll-mt-28">
              <LivePitchView
                squad={data.squad}
                playerEoMap={data.rank.playerEoMap}
                locale={locale}
              />
            </div>

            {/* SECTION 2 (Priority #2): Edge-of-Points Radar + Matchday Stakes Compass */}
            <div id="live-sec-radar" className="scroll-mt-28">
              <LiveMatchdayRadar
                edgeRadar={data.edgeRadar}
                matchdayStakes={data.matchdayStakes}
                locale={locale}
              />
            </div>

            {/* SECTION 3 (Priority #3): Live Mini-Leagues (Trophy-Free Dropdown!) */}
            <div id="live-sec-leagues" className="scroll-mt-28">
              <LiveLeaguesPanel
                leagues={data.leagues}
                gameweekId={data.gameweekId}
                viewerManagerId={data.manager.id}
                viewerTeamName={data.manager.teamName}
                viewerSquad={data.squad}
                refreshVersion={refreshVersion}
                locale={locale}
              />
            </div>

            {/* SECTION 4 (Priority #4): Squad Impact, Captain vs Tiers & Rival Pressure */}
            <div id="live-sec-swings" className="scroll-mt-28">
              <LiveSummaryPanel data={data} locale={locale} />
            </div>

            {/* SECTION 5 (Priority #5): Interactive Live Rank Lab (What-If Simulator) */}
            <div id="live-sec-lab" className="scroll-mt-28">
              <LiveWhatIfPanel data={data} locale={locale} />
            </div>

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
