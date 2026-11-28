"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ViewerSquadState } from "@/app/api/fixtures/live/route";
import { LocalTime } from "@/components/local-time";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { dayKeyInSiteZone, formatDayHeading } from "@/lib/datetime";
import type { FplEventLive, FplFixture } from "@/lib/fpl-types";
import { cn } from "@/lib/utils";
import type { FreshMeta } from "@/server/services/freshness";
import type { FixtureListItem } from "@/server/services/fixtures";
import type { PlayerRef } from "@/server/services/players";
import { FixtureRow, type FixtureStatus } from "./fixture-row";
import { MatchPanel } from "./match-panel";

export type LivePayload = {
  data: {
    live: FplEventLive | null;
    fixtures: FplFixture[];
    players: PlayerRef[];
    viewer?: ViewerSquadState;
  };
  meta: FreshMeta;
};

type LiteLivePayload = {
  data: {
    live: FplEventLive | null;
    fixtures: FplFixture[];
  };
  meta: FreshMeta;
};

const WINDOW_BEFORE_MS = 10 * 60 * 1000;
const WINDOW_AFTER_MS = 165 * 60 * 1000;
const POLL_MS = 25_000;
const FOCUS_THROTTLE_MS = 10_000;
const COLLAPSE_EXIT_MS = 280;

export function isMatchWindow(
  fixtures: FixtureListItem[],
  now: number,
  liveFixtures?: FplFixture[] | null
): boolean {
  if (fixtures.some((fixture) => fixture.started && !fixture.finished)) {
    return true;
  }
  if (
    liveFixtures?.some((fixture) => fixture.started && !fixture.finished)
  ) {
    return true;
  }

  const kicks = fixtures.flatMap((fixture) =>
    fixture.kickoffTime ? [Date.parse(fixture.kickoffTime)] : []
  );
  if (kicks.length === 0) return false;

  const first = Math.min(...kicks);
  const last = Math.max(...kicks);
  return now >= first - WINDOW_BEFORE_MS && now <= last + WINDOW_AFTER_MS;
}

interface Group {
  key: string;
  label: string;
  fixtures: FixtureListItem[];
}

/**
 * Day-grouped Broadcast Fixture Board with:
 * - Self-healing initial hydration + zero-DB `25s` lite polling (`?lite=1`)
 * - Instant tab-focus / network-reconnect wakeup
 * - 1-tap manual Refresh control with live status counter & last-updated clock
 * - Smooth inline CSS-grid expansion (`0fr <-> 1fr`) and `?match=` deep links
 */
export function FixturesBoard({
  fixtures,
  gameweekId,
  locale,
  initialMatchId = null,
}: {
  fixtures: FixtureListItem[];
  gameweekId: number;
  locale: Locale;
  /** The ?match= deep link, already validated against this gameweek's list. */
  initialMatchId?: number | null;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;

  const [live, setLive] = useState<LivePayload | null>(null);
  const [liveState, setLiveState] = useState<"idle" | "ready" | "error">(
    "idle"
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [clock, setClock] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<number[]>(
    initialMatchId === null ? [] : [initialMatchId]
  );
  const [mountedPanels, setMountedPanels] = useState<number[]>(
    initialMatchId === null ? [] : [initialMatchId]
  );
  const unmountTimersRef = useRef<Map<number, number>>(new Map());
  const loadingRef = useRef(false);
  const lastLoadedAtRef = useRef(0);
  const hasFullDataRef = useRef(false);

  const loadFull = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const response = await fetch(`/api/fixtures/live?gw=${gameweekId}`, {
        cache: "no-store",
      });
      if (!response.ok) throw new Error(String(response.status));
      const payload = (await response.json()) as LivePayload;
      setLive(payload);
      setLiveState("ready");
      hasFullDataRef.current = true;
      lastLoadedAtRef.current = Date.now();
    } catch {
      setLiveState("error");
    } finally {
      loadingRef.current = false;
    }
  }, [gameweekId]);

  const loadLite = useCallback(
    async (options: { forceFresh?: boolean } = {}) => {
      if (!hasFullDataRef.current) {
        await loadFull();
        return;
      }
      if (loadingRef.current) return;
      loadingRef.current = true;
      try {
        const params = new URLSearchParams({
          gw: String(gameweekId),
          lite: "1",
        });
        if (options.forceFresh) params.set("refresh", "1");

        const response = await fetch(`/api/fixtures/live?${params.toString()}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error(String(response.status));
        const litePayload = (await response.json()) as LiteLivePayload;

        setLive((prev) =>
          prev
            ? {
                data: {
                  ...prev.data,
                  live: litePayload.data.live,
                  fixtures: litePayload.data.fixtures,
                },
                meta: litePayload.meta,
              }
            : null
        );
        setLiveState("ready");
        lastLoadedAtRef.current = Date.now();
      } catch {
        // Preserve existing live data on transient poll failure
      } finally {
        loadingRef.current = false;
      }
    },
    [gameweekId, loadFull]
  );

  const handleManualRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await loadLite({ forceFresh: true });
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, loadLite]);

  useEffect(() => {
    hasFullDataRef.current = false;
    void loadFull();
  }, [loadFull]);

  useEffect(() => {
    const timers = unmountTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const toggleFixture = useCallback(
    (fixtureId: number) => {
      const wasOpen = expanded.includes(fixtureId);
      const next = wasOpen
        ? expanded.filter((id) => id !== fixtureId)
        : [...expanded, fixtureId];
      setExpanded(next);

      const pendingTimer = unmountTimersRef.current.get(fixtureId);
      if (pendingTimer !== undefined) {
        window.clearTimeout(pendingTimer);
        unmountTimersRef.current.delete(fixtureId);
      }

      if (!wasOpen) {
        setMountedPanels((prev) =>
          prev.includes(fixtureId) ? prev : [...prev, fixtureId]
        );
      } else {
        const timerId = window.setTimeout(() => {
          setMountedPanels((prev) => prev.filter((id) => id !== fixtureId));
          unmountTimersRef.current.delete(fixtureId);
        }, COLLAPSE_EXIT_MS);
        unmountTimersRef.current.set(fixtureId, timerId);
      }

      const url = new URL(window.location.href);
      if (next.length === 1) {
        url.searchParams.set("match", String(next[0]));
      } else {
        url.searchParams.delete("match");
      }
      window.history.replaceState(null, "", url);
    },
    [expanded]
  );

  useEffect(() => {
    if (initialMatchId === null) return;
    const timer = window.setTimeout(() => {
      document
        .querySelector(`[data-fixture-id="${initialMatchId}"]`)
        ?.scrollIntoView({ block: "start" });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [initialMatchId]);

  useEffect(() => {
    setClock(Date.now());
    const id = window.setInterval(() => setClock(Date.now()), POLL_MS);
    return () => window.clearInterval(id);
  }, []);

  const liveFixtures = live?.data.fixtures ?? null;

  const inWindow = useMemo(
    () =>
      clock === null ? false : isMatchWindow(fixtures, clock, liveFixtures),
    [clock, fixtures, liveFixtures]
  );

  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.hidden) return;
      if (Date.now() - lastLoadedAtRef.current < FOCUS_THROTTLE_MS) return;
      void loadLite();
    };

    document.addEventListener("visibilitychange", refreshOnReturn);
    window.addEventListener("focus", refreshOnReturn);
    window.addEventListener("online", refreshOnReturn);

    let intervalId: number | null = null;
    if (inWindow) {
      intervalId = window.setInterval(() => {
        if (!document.hidden) void loadLite();
      }, POLL_MS);
    }

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      window.removeEventListener("focus", refreshOnReturn);
      window.removeEventListener("online", refreshOnReturn);
    };
  }, [inWindow, loadLite]);

  const groups = useMemo<Group[]>(() => {
    const list: Group[] = [];
    for (const fixture of fixtures) {
      const key = fixture.kickoffTime
        ? dayKeyInSiteZone(fixture.kickoffTime)
        : "tbc";
      const label = fixture.kickoffTime
        ? formatDayHeading(fixture.kickoffTime, locale)
        : copy.tbc;
      const last = list[list.length - 1];
      if (last && last.key === key) {
        last.fixtures.push(fixture);
      } else {
        list.push({ key, label, fixtures: [fixture] });
      }
    }
    return list;
  }, [fixtures, locale, copy.tbc]);

  const liveById = useMemo(
    () => new Map((liveFixtures ?? []).map((row) => [row.id, row])),
    [liveFixtures]
  );

  const statusMap = useMemo(() => {
    const map = new Map<number, FixtureStatus>();
    for (const fixture of fixtures) {
      const liveFixture = liveById.get(fixture.id);
      const finished = liveFixture?.finished ?? fixture.finished;
      const started = liveFixture?.started ?? fixture.started;
      const homeScore = liveFixture?.team_h_score ?? fixture.homeScore;
      const awayScore = liveFixture?.team_a_score ?? fixture.awayScore;
      const minutes = liveFixture?.minutes ?? 0;

      if (finished) {
        map.set(fixture.id, {
          state: "finished",
          label: copy.fullTime,
          homeScore,
          awayScore,
          minutes,
        });
      } else if (started) {
        map.set(fixture.id, {
          state: "live",
          label: copy.live,
          homeScore: homeScore ?? 0,
          awayScore: awayScore ?? 0,
          minutes,
        });
      } else {
        map.set(fixture.id, {
          state: "scheduled",
          label: null,
          homeScore: null,
          awayScore: null,
          minutes: 0,
        });
      }
    }
    return map;
  }, [fixtures, liveById, copy.fullTime, copy.live]);

  const counts = useMemo(() => {
    let liveCount = 0;
    let finishedCount = 0;
    let upcomingCount = 0;
    for (const st of statusMap.values()) {
      if (st.state === "live") liveCount += 1;
      else if (st.state === "finished") finishedCount += 1;
      else upcomingCount += 1;
    }
    return { liveCount, finishedCount, upcomingCount };
  }, [statusMap]);

  const updatedIso = live?.meta.updatedAt ?? null;
  const updatedParts = dictionary.common.updated.split("{time}");

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* Live Matchday Broadcast Status & 1-Tap Instant Sync Strip */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-2xs transition-colors sm:px-5",
          counts.liveCount > 0
            ? "border-danger/30 bg-danger/6"
            : "border-border bg-card"
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {counts.liveCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-danger px-2.5 py-1 text-xs font-extrabold text-white shadow-2xs">
              <span className="relative flex size-2 shrink-0">
                <span
                  aria-hidden="true"
                  className="absolute inline-flex size-full animate-live-pulse rounded-full bg-white motion-reduce:hidden"
                />
                <span
                  aria-hidden="true"
                  className="relative inline-flex size-2 rounded-full bg-white"
                />
              </span>
              <span>
                {format(copy.liveNowBar, { count: counts.liveCount })}
              </span>
            </span>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-muted-foreground">
            {counts.finishedCount > 0 ? (
              <span className="rounded-lg border border-border bg-muted/55 px-2 py-0.5 text-navy tabular-nums">
                {format(copy.summaryFinished, { count: counts.finishedCount })}
              </span>
            ) : null}
            {counts.upcomingCount > 0 ? (
              <span className="rounded-lg border border-border bg-muted/35 px-2 py-0.5 text-muted-foreground tabular-nums">
                {format(copy.summaryUpcoming, { count: counts.upcomingCount })}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2.5 ms-auto">
          {updatedIso ? (
            <span className="hidden text-chart-axis font-medium text-muted-foreground tabular-nums sm:inline">
              {updatedParts[0]}
              <LocalTime
                iso={updatedIso}
                locale={locale}
                className="font-bold text-navy"
              />
              {updatedParts[1] ?? ""}
            </span>
          ) : null}

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void handleManualRefresh()}
            className="inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/45 px-3 py-1.5 text-xs font-extrabold text-navy transition-all hover:border-sky-strong/35 hover:bg-muted active:scale-98 disabled:cursor-not-allowed disabled:opacity-65 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-sky-strong",
                isRefreshing && "animate-spin motion-reduce:animate-none"
              )}
            />
            <span>{isRefreshing ? copy.refreshing : copy.refreshNow}</span>
          </button>
        </div>
      </div>

      {groups.map((group) => (
        <section
          key={group.key}
          className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
        >
          <div className="bg-pitch-card flex items-center justify-between gap-3 border-s-4 border-pitch px-3.5 py-2.5 text-white md:px-6 md:py-3">
            <h2 className="font-heading text-sm font-extrabold tracking-wide text-white sm:text-base">
              {group.label}
            </h2>
            <span
              dir="ltr"
              className="text-chart-axis rounded-full border border-pitch/35 bg-pitch/15 px-2 py-0.5 font-heading font-extrabold tabular-nums text-pitch sm:text-xs"
            >
              {group.fixtures.length}
            </span>
          </div>
          <ul className="divide-y divide-border">
            {group.fixtures.map((fixture) => {
              const isOpen = expanded.includes(fixture.id);
              const isMounted = isOpen || mountedPanels.includes(fixture.id);
              const rowStatus = statusMap.get(fixture.id) ?? {
                state: "scheduled",
                label: null,
                homeScore: null,
                awayScore: null,
                minutes: 0,
              };

              return (
                <li
                  key={fixture.id}
                  data-fixture-id={fixture.id}
                  className="scroll-mt-20"
                >
                  <FixtureRow
                    fixture={fixture}
                    status={rowStatus}
                    locale={locale}
                    expanded={isOpen}
                    onToggle={toggleFixture}
                  />
                  <div
                    className="fixture-accordion"
                    data-state={isOpen ? "open" : "closed"}
                    aria-hidden={!isOpen}
                  >
                    <div className="fixture-accordion-inner">
                      {isMounted ? (
                        <MatchPanel
                          fixture={fixture}
                          gameweekId={gameweekId}
                          status={rowStatus}
                          live={live}
                          state={liveState}
                          onRequest={loadFull}
                          locale={locale}
                        />
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
