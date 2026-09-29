import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Gate 2 verification: runs the bootstrap and fixtures jobs twice through the
 * exact composition the cron routes use (`runSyncJob`), then asserts the
 * Postgres mirror is idempotent and FK-complete, that SyncRun logged only real
 * runs, that RawFplSnapshot retention rolled, and that Redis was warmed. Run
 * with `npm run sync:check`.
 *
 * Hits the FPL API four times (bootstrap + fixtures x2) and Neon; this is the
 * manual gate check, not something any user request triggers.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const { runSyncJob } = await import("../src/server/sync/runner");
  const { syncBootstrap } = await import("../src/server/sync/bootstrap");
  const { syncFixtures } = await import("../src/server/sync/fixtures");
  const { CACHE_KEYS, cacheGet } = await import("../src/lib/fpl-cache");
  const { getRedis } = await import("../src/lib/redis");
  const { prisma } = await import("../src/lib/prisma");

  const since = new Date();
  console.log("\nsync:check — bootstrap + fixtures mirror\n");

  const run = async (
    label: string,
    job: "bootstrap" | "fixtures",
    work: () => Promise<Record<string, number>>
  ) => {
    const started = Date.now();
    const summary = await runSyncJob(job, work);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const detail =
      summary.status === "SUCCESS"
        ? `${seconds}s ${JSON.stringify(summary.counts)}`
        : summary.status === "FAILED"
          ? `failed: ${summary.error}`
          : `skipped: ${summary.reason}`;
    check(`${label}: SUCCESS`, summary.status === "SUCCESS", detail);
  };

  const mirrorCounts = async () => ({
    positions: await prisma.position.count(),
    teams: await prisma.team.count(),
    gameweeks: await prisma.gameweek.count(),
    players: await prisma.player.count(),
    fixtures: await prisma.fixture.count(),
  });

  await run("bootstrap run 1", "bootstrap", syncBootstrap);
  await run("fixtures run 1", "fixtures", syncFixtures);

  const countsBefore = await mirrorCounts();

  await run("bootstrap run 2", "bootstrap", syncBootstrap);
  await run("fixtures run 2", "fixtures", syncFixtures);

  const countsAfter = await mirrorCounts();
  check(
    "idempotent row counts",
    JSON.stringify(countsBefore) === JSON.stringify(countsAfter),
    JSON.stringify(countsAfter)
  );
  check("mirror: 20 teams", countsAfter.teams === 20, `got ${countsAfter.teams}`);
  check(
    "mirror: 4 positions",
    countsAfter.positions === 4,
    `got ${countsAfter.positions}`
  );
  check(
    "mirror: >= 38 gameweeks",
    countsAfter.gameweeks >= 38,
    `got ${countsAfter.gameweeks}`
  );
  check(
    "mirror: >= 400 players",
    countsAfter.players >= 400,
    `got ${countsAfter.players}`
  );
  check(
    "mirror: >= 380 fixtures",
    countsAfter.fixtures >= 380,
    `got ${countsAfter.fixtures}`
  );

  const teamIds = (await prisma.team.findMany({ select: { id: true } })).map(
    (row) => row.id
  );
  const positionIds = (
    await prisma.position.findMany({ select: { id: true } })
  ).map((row) => row.id);
  const orphanPlayers = await prisma.player.count({
    where: {
      OR: [
        { teamId: { notIn: teamIds } },
        { positionId: { notIn: positionIds } },
      ],
    },
  });
  check("players FK-complete", orphanPlayers === 0, `orphans ${orphanPlayers}`);

  const orphanFixtures = await prisma.fixture.count({
    where: {
      OR: [
        { homeTeamId: { notIn: teamIds } },
        { awayTeamId: { notIn: teamIds } },
      ],
    },
  });
  check(
    "fixtures FK-complete",
    orphanFixtures === 0,
    `orphans ${orphanFixtures}`
  );

  const runs = await prisma.syncRun.groupBy({
    by: ["job", "status"],
    where: { startedAt: { gte: since } },
    _count: { _all: true },
  });
  const runCount = (job: string, status: string) =>
    runs.find((row) => row.job === job && row.status === status)?._count._all ??
    0;
  check(
    "SyncRun: 2 bootstrap SUCCESS rows",
    runCount("bootstrap", "SUCCESS") === 2,
    `got ${runCount("bootstrap", "SUCCESS")}`
  );
  check(
    "SyncRun: 2 fixtures SUCCESS rows",
    runCount("fixtures", "SUCCESS") === 2,
    `got ${runCount("fixtures", "SUCCESS")}`
  );
  check(
    "SyncRun: no FAILED rows",
    runCount("bootstrap", "FAILED") + runCount("fixtures", "FAILED") === 0
  );

  const bootstrapSnaps = await prisma.rawFplSnapshot.count({
    where: { endpoint: "bootstrap-static" },
  });
  check(
    "snapshot retention: bootstrap-static keeps 2",
    bootstrapSnaps === 2,
    `got ${bootstrapSnaps}`
  );
  const fixtureSnaps = await prisma.rawFplSnapshot.count({
    where: { endpoint: "fixtures" },
  });
  check(
    "snapshot retention: fixtures keeps 2",
    fixtureSnaps === 2,
    `got ${fixtureSnaps}`
  );

  const redis = getRedis();
  if (!redis) {
    console.log("  info  Redis unconfigured — cache warm checks skipped");
  } else {
    type BootstrapCache = { elements: unknown[] };
    const bootstrapCache = await cacheGet<BootstrapCache>(
      CACHE_KEYS.bootstrap()
    );
    check(
      "cache bootstrap:current warm",
      bootstrapCache !== null &&
        bootstrapCache.value.elements.length === countsAfter.players,
      bootstrapCache ? `${bootstrapCache.value.elements.length} elements` : "miss"
    );
    if (bootstrapCache) {
      const ttl = await redis.ttl(CACHE_KEYS.bootstrap());
      check("cache bootstrap:current ttl", ttl > 0 && ttl <= 900, `${ttl}s`);
    }

    const gameweeks = await prisma.gameweek.findMany({
      where: { OR: [{ isCurrent: true }, { isNext: true }] },
      select: { id: true },
    });
    check(
      "current/next gameweek present in mirror",
      gameweeks.length > 0,
      `got ${gameweeks.length}`
    );
    type FixtureCache = Array<{ event: number | null }>;
    for (const { id } of gameweeks) {
      const cached = await cacheGet<FixtureCache>(CACHE_KEYS.fixtures(id));
      const warm =
        cached !== null &&
        cached.value.length > 0 &&
        cached.value.every((fixture) => fixture.event === id);
      check(
        `cache fixtures:gw:${id} warm`,
        warm,
        cached ? `${cached.value.length} fixtures` : "miss"
      );
    }
  }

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
