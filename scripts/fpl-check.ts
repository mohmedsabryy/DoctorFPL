import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Gate 1 verification: exercises the extended FPL client against the live API
 * (one call per endpoint) and round-trips every documented cache key against
 * the real Upstash instance. Run with `npm run fpl:check`.
 *
 * Redis is optional: with no credentials the cache section prints a skip note
 * and the client checks still run. Nothing here writes to Postgres.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const {
    fetchBootstrap,
    fetchFixtures,
    fetchEventLive,
    fetchElementSummary,
    fetchManagerEntry,
  } = await import("../src/lib/fpl-api");
  const {
    CACHE_KEYS,
    CACHE_TTL_SECONDS,
    cacheGet,
    cacheSet,
    cacheDel,
  } = await import("../src/lib/fpl-cache");
  const { getRedis } = await import("../src/lib/redis");

  console.log("\nfpl:check — FPL client + Redis cache\n");

  const badLive = await fetchEventLive(0);
  check(
    "fetchEventLive(0) => invalid_id",
    !badLive.ok && badLive.reason === "invalid_id"
  );
  const badSummary = await fetchElementSummary(-1);
  check(
    "fetchElementSummary(-1) => invalid_id",
    !badSummary.ok && badSummary.reason === "invalid_id"
  );

  const bootstrap = await fetchBootstrap();
  if (!bootstrap.ok) {
    check("fetchBootstrap", false, bootstrap.reason);
    return;
  }

  const { elements, teams, element_types, events } = bootstrap.data;
  check("bootstrap-static: 20 teams", teams.length === 20, `got ${teams.length}`);
  check(
    "bootstrap-static: 4 positions",
    element_types.length === 4,
    `got ${element_types.length}`
  );
  check(
    "bootstrap-static: >= 38 gameweeks",
    events.length >= 38,
    `got ${events.length}`
  );
  check(
    "bootstrap-static: >= 400 players",
    elements.length >= 400,
    `got ${elements.length}`
  );

  const nextEvent =
    events.find((event) => event.is_next) ??
    events.find((event) => event.is_current) ??
    events[0];
  console.log(`  info  next deadline: GW${nextEvent.id} at ${nextEvent.deadline_time}`);

  const fixtures = await fetchFixtures();
  if (fixtures.ok) {
    check(
      "fixtures: >= 380 rows",
      fixtures.data.length >= 380,
      `got ${fixtures.data.length}`
    );
    const sample = fixtures.data[0];
    check(
      "fixtures: rows carry both teams",
      typeof sample?.team_h === "number" && typeof sample?.team_a === "number"
    );
  } else {
    check("fetchFixtures", false, fixtures.reason);
  }

  const gw = nextEvent.id;
  const finishedEvents = events.filter((event) => event.finished);
  const liveEvent =
    finishedEvents[finishedEvents.length - 1] ??
    events.find((event) => event.is_current) ??
    nextEvent;
  const live = await fetchEventLive(liveEvent.id);
  if (live.ok) {
    // FPL returns an empty elements array for a gameweek that has not kicked
    // off yet; a finished gameweek must carry data.
    const passes = liveEvent.finished
      ? live.data.elements.length > 0
      : Array.isArray(live.data.elements);
    check(
      `event/${liveEvent.id}/live: elements present`,
      passes,
      `${live.data.elements.length} elements${liveEvent.finished ? "" : ", not started"}`
    );
  } else {
    check(`fetchEventLive(${liveEvent.id})`, false, live.reason);
  }

  const playerId = elements[0].id;
  const summary = await fetchElementSummary(playerId);
  if (summary.ok) {
    check(
      `element-summary/${playerId}: history arrays`,
      Array.isArray(summary.data.history) &&
        Array.isArray(summary.data.history_past)
    );
  } else {
    check(`fetchElementSummary(${playerId})`, false, summary.reason);
  }

  const entry = await fetchManagerEntry(1);
  check("fetchManagerEntry(1): manager 1", entry.ok && entry.manager.id === 1);
  const invalidEntry = await fetchManagerEntry(0);
  check(
    "fetchManagerEntry(0): invalid_id",
    !invalidEntry.ok && invalidEntry.reason === "invalid_id"
  );

  const redis = getRedis();
  if (!redis) {
    console.log("  info  Redis unconfigured — cache round-trip skipped");
  } else {
    const samples: Array<[string, number]> = [
      [CACHE_KEYS.bootstrap(), CACHE_TTL_SECONDS.bootstrap],
      [CACHE_KEYS.fixtures(gw), CACHE_TTL_SECONDS.fixtures],
      [CACHE_KEYS.liveEvent(gw), CACHE_TTL_SECONDS.liveEvent],
      [CACHE_KEYS.element(playerId), CACHE_TTL_SECONDS.element],
      [CACHE_KEYS.entry(1), CACHE_TTL_SECONDS.entry],
    ];

    for (const [key, ttl] of samples) {
      const marker = { probe: key };
      await cacheSet(key, marker, ttl);
      const read = await cacheGet<typeof marker>(key);
      const ttlStored = await redis.ttl(key);
      check(
        `cache ${key}`,
        read !== null &&
          read.value.probe === key &&
          !Number.isNaN(Date.parse(read.fetchedAt)) &&
          ttlStored > 0 &&
          ttlStored <= ttl,
        `ttl ${ttlStored}s of ${ttl}s`
      );
      await cacheDel(key);
      const afterDelete = await cacheGet(key);
      check(`cache ${key} cleared`, afterDelete === null);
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
  .finally(() => {
    process.exitCode = failures === 0 ? 0 : 1;
  });
