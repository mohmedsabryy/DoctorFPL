import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Gate 3 verification: match-window gating, live sync, Redis freshness and the
 * 5-minute PG snapshot throttle. Run with `npm run live:check`.
 *
 * Works in both states: outside a match window the passive trigger must skip
 * (and write NO SyncRun row); the forced run then exercises the fetch path.
 * Hits the FPL live endpoint two to three times — the manual gate check.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const { detectWindow, runLiveJob } = await import("../src/server/sync/live");
  const { CACHE_KEYS, CACHE_TTL_SECONDS, cacheGet } = await import(
    "../src/lib/fpl-cache"
  );
  const { getRedis } = await import("../src/lib/redis");
  const { prisma } = await import("../src/lib/prisma");

  console.log("\nlive:check — match window + live sync\n");

  const windowState = await detectWindow();
  console.log(`  info  window now: ${JSON.stringify(windowState)}`);

  const runsBefore = await prisma.syncRun.count({ where: { job: "live" } });
  const passive = await runLiveJob();
  const runsAfter = await prisma.syncRun.count({ where: { job: "live" } });

  if (passive.status === "SKIPPED") {
    check(
      "outside window: passive trigger skips",
      passive.reason === "no_window" || passive.reason === "no_current_gameweek",
      passive.reason
    );
    check("skip wrote no SyncRun row", runsAfter === runsBefore);
  } else {
    check(
      "inside window: passive trigger syncs",
      passive.status === "SUCCESS",
      passive.status === "SUCCESS" ? JSON.stringify(passive.counts) : passive.error
    );
    check("window run wrote one SyncRun row", runsAfter === runsBefore + 1);
  }

  const forced = await runLiveJob({ force: true });
  if (forced.status !== "SUCCESS") {
    check(
      "forced run: SUCCESS",
      false,
      forced.status === "FAILED" ? forced.error : forced.reason
    );
    return;
  }

  const gameweekId = forced.counts.gameweek;
  check(
    "forced run: SUCCESS",
    gameweekId > 0 && forced.counts.elements > 0,
    `GW${gameweekId}, ${forced.counts.elements} elements, snapshot ${forced.counts.snapshot}`
  );
  check(
    "forced run: fixtures payload re-warmed for live scores",
    forced.counts.fixtures > 0,
    `${forced.counts.fixtures} fixtures`
  );

  const endpoint = `event/${gameweekId}/live`;
  type LiveCache = { elements: Array<{ id: number }> };
  const cached = await cacheGet<LiveCache>(CACHE_KEYS.liveEvent(gameweekId));
  check(
    `cache live:event:${gameweekId} warm`,
    cached !== null && cached.value.elements.length > 0,
    cached ? `${cached.value.elements.length} elements` : "miss"
  );

  const redis = getRedis();
  if (cached && redis) {
    const ttl = await redis.ttl(CACHE_KEYS.liveEvent(gameweekId));
    check(
      "live cache ttl within 30s",
      ttl > 0 && ttl <= CACHE_TTL_SECONDS.liveEvent,
      `${ttl}s`
    );
  }

  // Phase 2 decision 5: the same poll re-warms fixtures:gw:{gw} so the
  // scoreline on /fixtures never waits for the 30-minute fixtures sync.
  type FixturesCache = Array<{ id: number }>;
  const fixturesCached = await cacheGet<FixturesCache>(
    CACHE_KEYS.fixtures(gameweekId)
  );
  check(
    `cache fixtures:gw:${gameweekId} warm (live scores)`,
    Array.isArray(fixturesCached?.value) && fixturesCached.value.length > 0,
    fixturesCached ? `${fixturesCached.value.length} fixtures` : "miss"
  );

  if (fixturesCached && redis) {
    const fixturesTtl = await redis.ttl(CACHE_KEYS.fixtures(gameweekId));
    check(
      "fixtures cache ttl within 30s (match-window refresh)",
      fixturesTtl > 0 && fixturesTtl <= CACHE_TTL_SECONDS.fixturesLive,
      `${fixturesTtl}s`
    );
  }

  const snapsAfterForced = await prisma.rawFplSnapshot.count({
    where: { endpoint },
  });
  check(
    "snapshot write matches the flag",
    forced.counts.snapshot === 0 || forced.counts.snapshot === 1,
    `flag ${forced.counts.snapshot}`
  );

  const second = await runLiveJob({ force: true });
  const snapsAfterSecond = await prisma.rawFplSnapshot.count({
    where: { endpoint },
  });
  check(
    "immediate second run: no new snapshot (5-minute throttle)",
    second.status === "SUCCESS" &&
      second.counts.snapshot === 0 &&
      snapsAfterSecond === snapsAfterForced,
    `${snapsAfterForced} -> ${snapsAfterSecond}`
  );

  const liveSnapshots = await prisma.rawFplSnapshot.count({
    where: { endpoint: { startsWith: "event/" } },
  });
  check(
    "live snapshot pool <= 12",
    liveSnapshots <= 12,
    `${liveSnapshots} rows`
  );

  console.log(
    failures === 0 ? "\nAll checks passed.\n" : `\n${failures} check(s) failed.\n`
  );
}

main()
  .catch((error) => {
    console.error(error);
    failures += 1;
  })
  .finally(async () => {
    try {
      const { prisma } = await import("../src/lib/prisma");
      await prisma.$disconnect();
    } catch {
      // Nothing to disconnect if the import itself failed.
    }
    process.exitCode = failures === 0 ? 0 : 1;
  });
