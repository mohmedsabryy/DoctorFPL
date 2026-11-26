"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  };
  meta: FreshMeta;
};

const WINDOW_BEFORE_MS = 10 * 60 * 1000;
const WINDOW_AFTER_MS = 150 * 60 * 1000;
const POLL_MS = 30_000;

/**
 * The client's own clock starts fast-forwarded: "now" is infinity so the
 * first server render never looks mid-poll. After mount the interval checks
 * the real clock and the window closes when the fixture list says so — see
 * useLiveWindow in the calling component.
 */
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
 * The fixture list. Each row expands INLINE into the match centre (FPL's
 * collapse idea, no dialog): the chevron rotates, the panel mounts under its
 * own row, and the URL carries `?match=` while exactly one panel is open so
 * the state stays shareable.
 *
 * Polling only runs while a match window is open — never on a quiet gameweek,
 * and never while the tab is hidden.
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

  // Prefetch on mount (30 Sep review): an expand then renders from memory
  // instead of starting a seconds-long round trip. Concurrent calls are
  // collapsed by the ref, so a very fast first expand reuses this fetch.
  useEffect(() => {
    void load();
  }, [load]);

  const toggleFixture = useCallback(
    (fixtureId: number) => {
      const next = expanded.includes(fixtureId)
        ? expanded.filter((id) => id !== fixtureId)
        : [...expanded, fixtureId];
      setExpanded(next);
      // One expanded match is shareable; several (or none) fall back to the
      // plain gameweek URL. replaceState keeps it client-side — no
      // navigation, and the canonical rules already drop the parameter.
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

  // A deep link lands with the row just below the sticky header (the li
  // carries scroll-mt for that). Deferred a tick: Next's own scroll
  // restoration runs after hydration and would otherwise undo it.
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
      // FPL sends null scores for the opening seconds of a match; the row
      // should read 0-0, not "no data". `finished` keeps null (missing).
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
          <div className="bg-pitch-card flex items-center justify-between gap-3 border-s-4 border-pitch px-4 py-3 text-white md:px-6">
            <h2 className="font-heading text-base font-extrabold tracking-wide text-white">
              {group.label}
            </h2>
            <span
              dir="ltr"
              className="rounded-full border border-pitch/35 bg-pitch/15 px-2.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-pitch"
            >
              {group.fixtures.length}
            </span>
          </div>
          <ul className="divide-y divide-border">
            {group.fixtures.map((fixture) => {
              const isOpen = expanded.includes(fixture.id);
              return (
                <li
                  key={fixture.id}
                  data-fixture-id={fixture.id}
                  className="scroll-mt-20"
                >
                  <FixtureRow
                    fixture={fixture}
                    status={statusFor(fixture)}
                    locale={locale}
                    expanded={isOpen}
                    onToggle={toggleFixture}
                  />
                  {isOpen ? (
                    <MatchPanel
                      fixture={fixture}
                      live={live}
                      state={liveState}
                      onRequest={load}
                      locale={locale}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
