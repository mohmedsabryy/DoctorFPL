"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ViewerSquadState } from "@/app/api/fixtures/live/route";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { dayKeyInSiteZone, formatDayHeading } from "@/lib/datetime";
import type { FplEventLive, FplFixture } from "@/lib/fpl-types";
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

const WINDOW_BEFORE_MS = 10 * 60 * 1000;
const WINDOW_AFTER_MS = 150 * 60 * 1000;
const POLL_MS = 30_000;
const COLLAPSE_EXIT_MS = 280;

export function isMatchWindow(fixtures: FixtureListItem[], now: number): boolean {
  if (fixtures.some((fixture) => fixture.started && !fixture.finished)) {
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
 * Day-grouped fixture list with smooth inline CSS-grid expansion (`0fr <-> 1fr`),
 * shareable `?match=` URL state when one panel is open, and smart match-window
 * live polling.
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
  const copy = getDictionary(locale).fixtures;

  const [live, setLive] = useState<LivePayload | null>(null);
  const [liveState, setLiveState] = useState<"idle" | "ready" | "error">(
    "idle"
  );
  const [clock, setClock] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<number[]>(
    initialMatchId === null ? [] : [initialMatchId]
  );
  const [mountedPanels, setMountedPanels] = useState<number[]>(
    initialMatchId === null ? [] : [initialMatchId]
  );
  const unmountTimersRef = useRef<Map<number, number>>(new Map());

  const loadingRef = useRef(false);
  const load = useCallback(async () => {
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
    } catch {
      setLiveState("error");
    } finally {
      loadingRef.current = false;
    }
  }, [gameweekId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const inWindow = useMemo(
    () => (clock === null ? false : isMatchWindow(fixtures, clock)),
    [clock, fixtures]
  );

  useEffect(() => {
    if (!inWindow) return;

    const tick = async () => {
      if (document.hidden) return;
      await load();
    };

    void tick();
    const id = window.setInterval(() => {
      void tick();
    }, POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [inWindow, load]);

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

  const liveFixtures = live?.data.fixtures ?? null;
  const liveById = useMemo(
    () => new Map((liveFixtures ?? []).map((row) => [row.id, row])),
    [liveFixtures]
  );

  const statusFor = (fixture: FixtureListItem): FixtureStatus => {
    const liveFixture = liveById.get(fixture.id);
    const finished = liveFixture?.finished ?? fixture.finished;
    const started = liveFixture?.started ?? fixture.started;
    const homeScore = liveFixture?.team_h_score ?? fixture.homeScore;
    const awayScore = liveFixture?.team_a_score ?? fixture.awayScore;

    if (finished) {
      return { state: "finished", label: copy.fullTime, homeScore, awayScore };
    }
    if (started) {
      return {
        state: "live",
        label: copy.live,
        homeScore: homeScore ?? 0,
        awayScore: awayScore ?? 0,
      };
    }
    return { state: "scheduled", label: null, homeScore: null, awayScore: null };
  };

  return (
    <div className="flex flex-col gap-6">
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
              const rowStatus = statusFor(fixture);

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
                          onRequest={load}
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
