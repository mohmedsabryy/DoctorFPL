import { fetchEventLive, fetchFixtures } from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheDel,
  cacheGet,
  cacheSet,
} from "@/lib/fpl-cache";
import { fixtureIsFinished, type FplFixtures } from "@/lib/fpl-types";
import { prisma } from "@/lib/prisma";
import { warmLiveBundleFromRaw } from "@/server/services/live-matchday";
import { runSyncJob, type SyncCounts, type SyncSummary } from "./runner";
import { writeSnapshot } from "./snapshot";

/** A window opens 10 minutes before a kickoff and closes 150 minutes after it. */
const PRE_KICKOFF_MS = 10 * 60_000;
const POST_KICKOFF_MS = 150 * 60_000;

/** PG snapshot cadence: Redis carries the 30s freshness, Postgres only fallback. */
const SNAPSHOT_INTERVAL_MS = 5 * 60_000;

export type WindowState =
  | { active: true; gameweekId: number }
  | { active: false; reason: "no_current_gameweek" | "no_window" };

type CachedWindowSchedule = {
  gameweekId: number | null;
  fixtures: Array<{
    kickoffMs: number | null;
    started: boolean | null;
    finished: boolean;
  }>;
};

export async function invalidateLiveWindowScheduleCache(): Promise<void> {
  await cacheDel(CACHE_KEYS.liveWindowSchedule());
}

/**
 * True while the current gameweek has a match in play, or a kickoff in the
 * window around now. Caches the current GW's fixture kickoff schedule in
 * Upstash Redis for 15 minutes so 1-minute QStash triggers outside matchdays
 * incur ZERO Postgres queries and ZERO Neon compute wakeups.
 */
export async function detectWindow(now = new Date()): Promise<WindowState> {
  const cached = await cacheGet<CachedWindowSchedule>(
    CACHE_KEYS.liveWindowSchedule()
  );

  let schedule: CachedWindowSchedule;
  if (cached) {
    schedule = cached.value;
  } else {
    const candidates = await prisma.gameweek.findMany({
      where: {
        OR: [
          { isCurrent: true },
          { deadlineTime: { lte: now }, finished: false },
        ],
      },
      orderBy: { id: "desc" },
      take: 1,
      select: { id: true },
    });
    const gameweek = candidates[0] ?? null;
    if (!gameweek) {
      schedule = { gameweekId: null, fixtures: [] };
    } else {
      const fixtures = await prisma.fixture.findMany({
        where: { gameweekId: gameweek.id },
        select: { kickoffTime: true, started: true, finished: true },
      });
      schedule = {
        gameweekId: gameweek.id,
        fixtures: fixtures.map((f) => ({
          kickoffMs: f.kickoffTime ? f.kickoffTime.getTime() : null,
          started: f.started,
          finished: f.finished,
        })),
      };
    }

    await cacheSet(
      CACHE_KEYS.liveWindowSchedule(),
      schedule,
      CACHE_TTL_SECONDS.liveWindowSchedule
    );
  }

  if (schedule.gameweekId === null) {
    return { active: false, reason: "no_current_gameweek" };
  }

  const t = now.getTime();
  const active = schedule.fixtures.some((fixture) => {
    if (fixture.started && !fixture.finished) return true;
    if (fixture.kickoffMs === null) return false;
    return (
      fixture.kickoffMs - PRE_KICKOFF_MS <= t &&
      t <= fixture.kickoffMs + POST_KICKOFF_MS
    );
  });

  return active
    ? { active: true, gameweekId: schedule.gameweekId }
    : { active: false, reason: "no_window" };
}

async function snapshotDue(endpoint: string): Promise<boolean> {
  const latest = await prisma.rawFplSnapshot.findFirst({
    where: { endpoint },
    orderBy: { fetchedAt: "desc" },
    select: { fetchedAt: true },
  });
  return (
    latest === null ||
    Date.now() - latest.fetchedAt.getTime() >= SNAPSHOT_INTERVAL_MS
  );
}

/**
 * One live poll: fetch the current gameweek, warm Redis (30s TTL) and write a
 * PG snapshot at most every 5 minutes. The snapshot is the last-known-good the
 * read services fall back to when Redis has expired and the API is down.
 *
 * The poll also re-warms the fixtures payload — scores live there, not in
 * `event/{gw}/live` — so F1's scoreline is never 30 minutes old during a match
 * (Phase 2 decision 5). That refresh is cache-only and best-effort: a fixtures
 * outage must not fail a live run whose live half succeeded.
 */
export async function syncLive(gameweekId: number): Promise<SyncCounts> {
  // No retry here on purpose: the 30s poll cadence IS the retry, and one 8s
  // timeout per poll is what keeps the dual-poll route inside maxDuration
  // (a fetchWithRetry attempt could add 10s to each of the two polls).
  const result = await fetchEventLive(gameweekId);
  if (!result.ok) {
    throw new Error(`event/${gameweekId}/live fetch failed: ${result.reason}`);
  }

  await cacheSet(
    CACHE_KEYS.liveEvent(gameweekId),
    result.data,
    CACHE_TTL_SECONDS.liveEvent
  );

  const fixturesResult = await fetchFixtures();
  let fixtureScores = 0;
  let gameweekFixtures: FplFixtures = [];
  if (fixturesResult.ok) {
    gameweekFixtures = fixturesResult.data
      .filter((fixture) => fixture.event === gameweekId)
      .map((fixture) => ({
        ...fixture,
        finished: fixtureIsFinished(fixture),
      }));
    await cacheSet(
      CACHE_KEYS.fixtures(gameweekId),
      gameweekFixtures,
      CACHE_TTL_SECONDS.fixturesLive
    );
    fixtureScores = gameweekFixtures.length;
  } else {
    console.error(
      `[sync] live fixtures refresh failed: ${fixturesResult.reason}`
    );
  }

  // Keep `live:bundle:v1:{gw}` directly warm from the scheduled QStash tick so
  // `/live`, `/api/live/tick`, and `/fixtures` share zero-duplicate FPL polls.
  if (gameweekFixtures.length > 0) {
    await warmLiveBundleFromRaw(gameweekId, result.data, gameweekFixtures);
  }

  const endpoint = `event/${gameweekId}/live`;
  const shouldSnapshot = await snapshotDue(endpoint);
  if (shouldSnapshot) {
    await writeSnapshot(endpoint, result.data);
  }

  return {
    gameweek: gameweekId,
    elements: result.data.elements.length,
    fixtures: fixtureScores,
    snapshot: shouldSnapshot ? 1 : 0,
  };
}

/**
 * The composition the QStash trigger calls: gate first — a no-op trigger
 * writes NOTHING (no SyncRun row, no FPL call) — then a real run through the
 * runner. `force` exists for verification; with no current gameweek it falls
 * back to the latest finished one so a check can always exercise the path.
 */
export async function runLiveJob(
  options: { force?: boolean } = {}
): Promise<SyncSummary> {
  const window = await detectWindow();

  if (!window.active && !options.force) {
    return { job: "live", status: "SKIPPED", reason: window.reason };
  }

  let gameweekId: number | null = window.active ? window.gameweekId : null;

  if (gameweekId === null) {
    const latest = await prisma.gameweek.findFirst({
      where: { finished: true },
      orderBy: { id: "desc" },
      select: { id: true },
    });
    gameweekId = latest?.id ?? null;
  }

  if (gameweekId === null) {
    return { job: "live", status: "SKIPPED", reason: "no_current_gameweek" };
  }

  const id = gameweekId;
  return runSyncJob("live", () => syncLive(id));
}
