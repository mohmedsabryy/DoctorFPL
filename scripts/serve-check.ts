import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Gate 4 verification: the read services (Redis → RawFplSnapshot fallback with
 * the freshness envelope), SyncRun-derived meta for normalized reads, the
 * manager-entry cache seam (cache hits survive an FPL outage and bypass the
 * lookup allowance; uncached misses do not), and a client-bundle scan proving
 * the FPL API path never ships to the browser. Run with `npm run serve:check`.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const { CACHE_KEYS, cacheSet, cacheDel } = await import(
    "../src/lib/fpl-cache"
  );
  const {
    getCachedBootstrap,
    getCachedFixtures,
    getLiveEvent,
    getElementSummary,
  } = await import("../src/server/services/fpl-data");
  const { freshnessMeta, FRESHNESS_MS } = await import(
    "../src/server/services/freshness"
  );
  const { allowFplLookup } = await import("../src/lib/rate-limit");
  const { verifyManager } = await import("../src/lib/fpl-manager");
  const { prisma } = await import("../src/lib/prisma");

  console.log("\nserve:check — read services, fallback, seam\n");

  // Derive the gameweeks to probe from the mirror instead of hardcoding ids,
  // so this script stays valid as the season moves on.
  const fixturesGameweek =
    (await prisma.gameweek.findFirst({ where: { isCurrent: true }, select: { id: true } }))?.id ??
    (await prisma.gameweek.findFirst({ where: { isNext: true }, select: { id: true } }))?.id ??
    (await prisma.gameweek.findFirst({ orderBy: { id: "desc" }, select: { id: true } }))?.id ??
    1;

  const liveSnapshotRow = await prisma.rawFplSnapshot.findFirst({
    where: { endpoint: { startsWith: "event/" } },
    orderBy: { fetchedAt: "desc" },
    select: { endpoint: true },
  });
  const liveGameweek = liveSnapshotRow
    ? Number(
        liveSnapshotRow.endpoint.match(/^event\/(\d+)\/live$/)?.[1] ?? Number.NaN
      )
    : Number.NaN;

  const highestGameweek =
    (await prisma.gameweek.findFirst({ orderBy: { id: "desc" }, select: { id: true } }))?.id ??
    0;

  // --- warm Redis path -------------------------------------------------
  await cacheSet(
    CACHE_KEYS.bootstrap(),
    { elements: [{ id: 1 }], probe: "serve-check" },
    900
  );
  const warmBootstrap = await getCachedBootstrap();
  check(
    "warm bootstrap: source redis, fresh, value echoed",
    warmBootstrap.meta.source === "redis" &&
      warmBootstrap.meta.stale === false &&
      (warmBootstrap.data as unknown as { probe?: string } | null)?.probe ===
        "serve-check",
    warmBootstrap.meta.source
  );

  await cacheSet(
    CACHE_KEYS.fixtures(fixturesGameweek),
    [{ event: fixturesGameweek, probe: true }],
    600
  );
  const warmFixtures = await getCachedFixtures(fixturesGameweek);
  check(
    "warm fixtures: source redis, fresh",
    warmFixtures.meta.source === "redis" && warmFixtures.meta.stale === false,
    warmFixtures.meta.source
  );

  if (Number.isFinite(liveGameweek)) {
    await cacheSet(
      CACHE_KEYS.liveEvent(liveGameweek),
      { elements: [{ id: 1 }] },
      30
    );
    const warmLive = await getLiveEvent(liveGameweek);
    check(
      "warm live: source redis, fresh",
      warmLive.meta.source === "redis" && warmLive.meta.stale === false,
      warmLive.meta.source
    );
  } else {
    console.log(
      "  info  no live snapshot yet — run `npm run live:check` to exercise the live checks"
    );
  }

  // --- snapshot fallback ----------------------------------------------
  await cacheDel(CACHE_KEYS.bootstrap());
  const snapBootstrap = await getCachedBootstrap();
  check(
    "bootstrap fallback: snapshot with the real payload",
    snapBootstrap.meta.source === "snapshot" &&
      Array.isArray(snapBootstrap.data?.elements) &&
      snapBootstrap.data.elements.length > 400,
    `${snapBootstrap.meta.source}, ${snapBootstrap.data?.elements.length ?? 0} elements`
  );

  await cacheDel(CACHE_KEYS.fixtures(fixturesGameweek));
  const snapFixtures = await getCachedFixtures(fixturesGameweek);
  const fixturesFiltered =
    Array.isArray(snapFixtures.data) &&
    snapFixtures.data.length > 0 &&
    snapFixtures.data.every((fixture) => fixture.event === fixturesGameweek);
  check(
    "fixtures fallback: snapshot filtered to the gameweek",
    snapFixtures.meta.source === "snapshot" && fixturesFiltered,
    `${snapFixtures.meta.source}, ${snapFixtures.data?.length ?? 0} fixtures`
  );

  if (Number.isFinite(liveGameweek)) {
    await cacheDel(CACHE_KEYS.liveEvent(liveGameweek));
    const snapLive = await getLiveEvent(liveGameweek);
    check(
      "live fallback: source snapshot",
      snapLive.meta.source === "snapshot" &&
        Array.isArray(snapLive.data?.elements),
      snapLive.meta.source
    );
    const expectedLiveStale =
      snapLive.meta.updatedAt !== null &&
      Date.now() - Date.parse(snapLive.meta.updatedAt) > FRESHNESS_MS.live;
    check(
      "live fallback: stale mirrors the snapshot age",
      snapLive.meta.updatedAt !== null &&
        snapLive.meta.stale === expectedLiveStale,
      `updatedAt ${snapLive.meta.updatedAt}`
    );
  }

  // --- total miss -------------------------------------------------------
  const missing = await getLiveEvent(highestGameweek + 1);
  check(
    "missing gameweek: null, stale, source none",
    missing.data === null &&
      missing.meta.stale === true &&
      missing.meta.source === "none" &&
      missing.meta.updatedAt === null
  );

  const element = await getElementSummary(1);
  check(
    "element without a writer: null, stale, source none",
    element.data === null &&
      element.meta.stale === true &&
      element.meta.source === "none"
  );

  // --- SyncRun-derived freshness ---------------------------------------
  const bootstrapMeta = await freshnessMeta("bootstrap");
  check(
    "freshnessMeta(bootstrap): postgres + timestamp",
    bootstrapMeta.source === "postgres" && bootstrapMeta.updatedAt !== null,
    bootstrapMeta.updatedAt ?? "null"
  );
  const expectedBootstrapStale =
    bootstrapMeta.updatedAt !== null &&
    Date.now() - Date.parse(bootstrapMeta.updatedAt) > FRESHNESS_MS.bootstrap;
  check(
    "freshnessMeta(bootstrap): stale mirrors the run age",
    bootstrapMeta.updatedAt !== null &&
      bootstrapMeta.stale === expectedBootstrapStale
  );

  // --- manager-entry seam ----------------------------------------------
  // A unique probe user per run keeps repeat runs deterministic (the rate
  // limit bucket is per-user with a 10-minute window).
  const probeUser = `serve-check-probe-${Date.now()}`;
  const copy = {
    invalidId: "invalidId",
    rateLimited: "rateLimited",
    notFound: "notFound",
    unavailable: "unavailable",
  };
  const realFetch = globalThis.fetch;
  const fplHost = "fantasy.premierleague.com";
  const fplOnlyOutage = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes(fplHost)) return Promise.reject(new Error("stubbed outage"));
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;

  await cacheDel(CACHE_KEYS.entry(1));
  await cacheDel(CACHE_KEYS.entry(2));
  const live1 = await verifyManager(probeUser, 1, copy);
  check(
    "entry 1 lookup: succeeds live",
    live1.ok === true && live1.manager.id === 1
  );

  globalThis.fetch = fplOnlyOutage;
  let cached1;
  let outage2;
  try {
    cached1 = await verifyManager(probeUser, 1, copy);
    outage2 = await verifyManager(probeUser, 2, copy);
  } finally {
    globalThis.fetch = realFetch;
  }
  check(
    "entry 1 lookup under FPL outage: served from cache",
    cached1.ok === true && cached1.manager.id === 1
  );
  check(
    "entry 2 lookup under FPL outage: unavailable",
    outage2.ok === false && outage2.error === copy.unavailable
  );

  // Exhaust the probe user's allowance (10 per 10 min); the cached id must
  // still answer, an uncached one must be rejected without a fetch.
  for (let i = 0; i < 12; i += 1) {
    await allowFplLookup(probeUser);
  }
  const cachedAgain = await verifyManager(probeUser, 1, copy);
  check(
    "cache hit bypasses both fetch and allowance",
    cachedAgain.ok === true && cachedAgain.manager.id === 1
  );
  const limited = await verifyManager(probeUser, 9, copy);
  check(
    "uncached lookup on an exhausted allowance: rateLimited",
    limited.ok === false && limited.error === copy.rateLimited
  );

  // --- client bundle scan ----------------------------------------------
  const { readdirSync, readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const staticRoot = join(process.cwd(), ".next", "static");
  if (!existsSync(staticRoot)) {
    console.log("  info  .next/static absent — build first to scan client bundles");
  } else {
    const leaks: string[] = [];
    let scanned = 0;
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(path);
        } else if (entry.name.endsWith(".js")) {
          scanned += 1;
          const content = readFileSync(path, "utf8");
          if (
            content.includes("premierleague.com/api") ||
            content.includes("player_region_iso_code_short")
          ) {
            leaks.push(path);
          }
        }
      }
    };
    walk(staticRoot);
    check(
      "client bundles free of FPL API access",
      leaks.length === 0,
      leaks.length > 0 ? leaks.join(", ") : `${scanned} files scanned`
    );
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
  .finally(() => {
    process.exitCode = failures === 0 ? 0 : 1;
  });
