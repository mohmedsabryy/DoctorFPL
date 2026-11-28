import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Gate 1 verification: the fixtures-domain read services (Postgres mirror,
 * Fresh<T> envelope from the fixtures SyncRun), the players index used by the
 * live panel, the public-read rate limiter, and — when a production build is
 * being served on :3100 — the rendered /fixtures page in both locales and the
 * /api/fixtures/live route. Run with `npm run fixtures:check`.
 *
 * It imports the RAW query functions, not the cached wrappers: unstable_cache
 * needs a Next request context and throws under a plain tsx script (verified
 * against next/cache: "Invariant: incrementalCache missing"). The HTTP section
 * covers the wired path instead.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

/** RSC emits `<!-- -->` between interpolated text nodes; assertions strip them. */
function strip(html: string): string {
  return html.replace(/<!--.*?-->/g, "");
}

export function format(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole
  );
}

/**
 * One retry on a 15s timeout: Neon suspends idle compute and the first query
 * after a quiet period can exceed a single pass (docs/01-prd.md §14), which the
 * Phase 1 scripts handle the same way. Reads only — retrying is harmless.
 */
async function httpGet(
  url: string
): Promise<{ status: number; body: string } | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      return { status: response.status, body: await response.text() };
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 2000));
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function main(): Promise<void> {
  const {
    queryGameweekContext,
    queryGameweeks,
    queryGameweekFixtures,
    resolveDefaultGameweekId,
  } = await import("../src/server/services/fixtures");
  const { queryPlayerIndexForTeams } = await import(
    "../src/server/services/players"
  );
  const { getSmartLiveBundle, triggerBackgroundLiveRefresh } = await import(
    "../src/server/services/live-matchday"
  );
  const { allowPublicRead } = await import("../src/lib/rate-limit");
  const { prisma } = await import("../src/lib/prisma");
  const { en } = await import("../src/i18n/dictionaries/en");
  const { ar } = await import("../src/i18n/dictionaries/ar");

  console.log("\nfixtures:check — read services, limiter, page\n");

  // Derive the gameweek from the mirror rather than hardcoding ids.
  const current =
    (await prisma.gameweek.findFirst({
      where: { isCurrent: true },
      select: { id: true },
    }))?.id ?? null;
  const gameweek =
    current ??
    (await prisma.gameweek.findFirst({
      orderBy: { id: "desc" },
      select: { id: true },
    }))?.id ??
    1;

  // --- read services ----------------------------------------------------
  const context = await queryGameweekContext();
  check(
    "gameweek context: data present, meta from postgres",
    context.data !== null && context.meta.source === "postgres",
    context.meta.source
  );
  check(
    "gameweek context: current or next flagged",
    context.data?.current !== null || context.data?.next !== null,
    `current ${context.data?.current?.id ?? "-"}, next ${context.data?.next?.id ?? "-"}`
  );

  const allGameweeks = await queryGameweeks();
  check(
    "gameweeks: full season ordered by id",
    Array.isArray(allGameweeks.data) &&
      allGameweeks.data.length >= 38 &&
      allGameweeks.data.every(
        (row, index) =>
          index === 0 || row.id > (allGameweeks.data?.[index - 1]?.id ?? 0)
      ),
    `${allGameweeks.data?.length ?? 0} rows`
  );

  // --- default Gameweek rollover lifecycle (`finished && dataChecked`) --
  const mockNow = Date.parse("2026-11-24T12:00:00.000Z");
  const baseMockGws = [
    {
      id: 11,
      name: "Gameweek 11",
      deadlineTime: "2026-11-21T11:00:00.000Z",
      finished: false,
      dataChecked: false,
      isCurrent: true,
      isNext: false,
    },
    {
      id: 12,
      name: "Gameweek 12",
      deadlineTime: "2026-11-27T18:30:00.000Z",
      finished: false,
      dataChecked: false,
      isCurrent: false,
      isNext: true,
    },
  ];
  check(
    "default GW: shows current GW while matches are in progress",
    resolveDefaultGameweekId(baseMockGws, mockNow) === 11
  );
  check(
    "default GW: stays on current GW after final whistle until FPL dataChecked is true",
    resolveDefaultGameweekId(
      [
        { ...baseMockGws[0]!, finished: true, dataChecked: false },
        baseMockGws[1]!,
      ],
      mockNow
    ) === 11
  );
  check(
    "default GW: advances to next GW once finished AND dataChecked are both true",
    resolveDefaultGameweekId(
      [
        { ...baseMockGws[0]!, finished: true, dataChecked: true },
        baseMockGws[1]!,
      ],
      mockNow
    ) === 12
  );
  check(
    "default GW: advances to next GW once its deadline passes in wall-clock time",
    resolveDefaultGameweekId(
      baseMockGws,
      Date.parse("2026-11-28T15:00:00.000Z")
    ) === 12
  );

  const fixtures = await queryGameweekFixtures(gameweek);
  const dbCount = await prisma.fixture.count({ where: { gameweekId: gameweek } });
  check(
    "gameweek fixtures: count matches the mirror",
    (fixtures.data?.length ?? -1) === dbCount,
    `${fixtures.data?.length ?? "null"} vs ${dbCount}`
  );
  check(
    "gameweek fixtures: every row carries both teams",
    (fixtures.data ?? []).every(
      (fixture) =>
        fixture.home.id > 0 &&
        fixture.away.id > 0 &&
        fixture.home.id !== fixture.away.id
    )
  );
  const kickoffs = (fixtures.data ?? []).flatMap((fixture) =>
    fixture.kickoffTime ? [Date.parse(fixture.kickoffTime)] : []
  );
  check(
    "gameweek fixtures: kickoffs ordered ascending",
    kickoffs.every((value, index) => index === 0 || value >= kickoffs[index - 1]!),
    `${kickoffs.length} kickoffs`
  );

  // --- live-panel player index ------------------------------------------
  const teamIds = [
    ...new Set((fixtures.data ?? []).flatMap((f) => [f.home.id, f.away.id])),
  ].slice(0, 2);
  const index = await queryPlayerIndexForTeams(teamIds);
  check(
    "player index: only the requested teams",
    index.data !== null &&
      index.data.length > 0 &&
      index.data.every((player) => teamIds.includes(player.teamId)) &&
      index.meta.source === "postgres",
    `${index.data?.length ?? 0} players`
  );

  // --- smart Redis SWR live matchday bundle -----------------------------
  const firstBundle = await getSmartLiveBundle(gameweek);
  check(
    "live-matchday: smart bundle populates fixtures and live elements",
    firstBundle.bundle.data !== null &&
      firstBundle.bundle.data.fixtures.length === dbCount &&
      firstBundle.bundle.data.live !== null &&
      firstBundle.bundle.data.live.elements.length > 0,
    `source=${firstBundle.bundle.meta.source}, fixtures=${firstBundle.bundle.data?.fixtures.length ?? 0}`
  );
  if (firstBundle.needsBackgroundRefresh) {
    await triggerBackgroundLiveRefresh(gameweek);
  }
  const secondBundle = await getSmartLiveBundle(gameweek);
  check(
    "live-matchday: immediate repeat serves fresh from Redis without background refetch",
    secondBundle.bundle.data !== null &&
      (secondBundle.bundle.meta.source === "redis" ||
        secondBundle.bundle.meta.source === "fpl") &&
      secondBundle.needsBackgroundRefresh === false,
    `source=${secondBundle.bundle.meta.source}, swr=${secondBundle.needsBackgroundRefresh}`
  );

  // --- public-read limiter ----------------------------------------------
  const probe = `fixtures-check-${Date.now()}`;
  let allowed = 0;
  for (let i = 0; i < 60; i += 1) {
    if (await allowPublicRead(probe)) allowed += 1;
  }
  const sixtyFirst = await allowPublicRead(probe);
  check(
    "public read limiter: 60 allowed, 61st denied",
    allowed === 60 && sixtyFirst === false,
    `${allowed} allowed`
  );

  // --- HTTP (needs `next build` + `next start -p 3100`) ------------------
  const base = process.env.FIXTURES_CHECK_BASE ?? "http://localhost:3100";

  const enPage = await httpGet(`${base}/en/fixtures?gw=${gameweek}`);
  if (enPage === null) {
    console.log(
      "\n  info  no server on :3100 — HTTP assertions skipped (run `next build` then `npx next start -p 3100`)"
    );
  } else {
    const enBody = strip(enPage.body);
    check(
      "en/fixtures: 200 with the gameweek label",
      enPage.status === 200 &&
        enBody.includes(format(en.fixtures.gameweek, { gw: gameweek })),
      `status ${enPage.status}`
    );
    const enRows = (enBody.match(/data-fixture-id="/g) ?? []).length;
    check(
      "en/fixtures: one rendered row per fixture",
      enRows === dbCount,
      `${enRows} rows vs ${dbCount}`
    );
    // React SSR renders these as dateTime/hrefLang; HTML attribute matching is
    // case-insensitive, so the assertions must be too. Kickoff times render
    // only for SCHEDULED fixtures (30 Sep review: finished cards show the
    // score pill instead), so the expected count comes from the mirror.
    const scheduledHere = await prisma.fixture.count({
      where: {
        gameweekId: gameweek,
        kickoffTime: { not: null },
        started: { not: true },
        finished: false,
      },
    });
    // The header also renders the deadline as a <time> whenever this gameweek
    // is the current or next one (a client-upgraded LocalTime, 30 Sep).
    const headerDeadline =
      gameweek === context.data?.current?.id ||
      gameweek === context.data?.next?.id
        ? 1
        : 0;
    const timeCount = (enBody.match(/<time[^>]*datetime="/gi) ?? []).length;
    check(
      "en/fixtures: kickoff times only for scheduled fixtures, plus the deadline",
      timeCount === scheduledHere + headerDeadline,
      `${timeCount} times vs ${scheduledHere} scheduled + ${headerDeadline} deadline`
    );
    // 30 Sep review: FDR chips and navy circles both left the list; each row
    // now shows two bare crests rendered at 36×36 intrinsic (size-6 on CSS),
    // which is what this counts.
    const badgeCount = (enBody.match(/<img[^>]*width="36"/g) ?? []).length;
    check(
      "en/fixtures: team crests render in every row",
      badgeCount >= dbCount * 2,
      `${badgeCount} crests`
    );
    // The page-level freshness chip and local-times note were removed by
    // request (30 Sep review); per-match freshness stays in the panel, which
    // is client-rendered and therefore not assertable from static HTML.
    check(
      "en/fixtures: canonical + hreflang present",
      enBody.includes('rel="canonical"') &&
        /hreflang="ar"/i.test(enBody) &&
        /hreflang="x-default"/i.test(enBody)
    );

    // ?gw= must switch the rendered gameweek — this is what catches a route
    // that accidentally serves the build-time shell for every parameter.
    const otherGameweek = (
      await prisma.gameweek.findFirst({
        where: { id: { not: gameweek } },
        orderBy: { id: "asc" },
        select: { id: true },
      })
    )?.id;
    if (otherGameweek !== undefined) {
      const other = await httpGet(`${base}/en/fixtures?gw=${otherGameweek}`);
      const otherBody = other === null ? "" : strip(other.body);
      check(
        `en/fixtures: ?gw=${otherGameweek} renders that gameweek, not the default`,
        other !== null &&
          other.status === 200 &&
          otherBody.includes(
            format(en.fixtures.gameweek, { gw: otherGameweek })
          ) &&
          !otherBody.includes(format(en.fixtures.gameweek, { gw: gameweek })),
        other === null ? "no response" : `status ${other.status}`
      );
    }

    const arPage = await httpGet(`${base}/ar/fixtures?gw=${gameweek}`);
    const arBody = arPage === null ? "" : strip(arPage.body);
    check(
      "ar/fixtures: 200 with the Arabic gameweek label",
      arPage !== null &&
        arPage.status === 200 &&
        arBody.includes(format(ar.fixtures.gameweek, { gw: gameweek })),
      arPage === null ? "no response" : `status ${arPage.status}`
    );
    check(
      "ar/fixtures: Arabic page title in metadata",
      arBody.includes(format(ar.metadata.titles.fixtures, { gw: gameweek }))
    );


    // ?match= is URL state for the dialog; an unknown id must be ignored, not
    // crash the render (the deep link itself is exercised by the screenshots).
    const deepLink = await httpGet(
      `${base}/en/fixtures?gw=${gameweek}&match=999999`
    );
    check(
      "en/fixtures: unknown ?match id ignored without error",
      deepLink !== null && deepLink.status === 200,
      deepLink === null ? "no response" : `status ${deepLink.status}`
    );

    // The next gameweek is the upcoming-state case: every row should carry a
    // kickoff <time> pill and an open-match chevron.
    const nextGameweek = (
      await prisma.gameweek.findFirst({
        where: { isNext: true },
        select: { id: true },
      })
    )?.id;
    if (nextGameweek !== undefined) {
      const upcomingExpected = await prisma.fixture.count({
        where: {
          gameweekId: nextGameweek,
          kickoffTime: { not: null },
          started: { not: true },
          finished: false,
        },
      });
      const upcoming = await httpGet(`${base}/en/fixtures?gw=${nextGameweek}`);
      const upcomingTimes =
        upcoming === null
          ? -1
          : (strip(upcoming.body).match(/<time[^>]*datetime="/gi) ?? [])
              .length;
      check(
        `en/fixtures: ?gw=${nextGameweek} shows kickoff times for every scheduled fixture`,
        upcoming !== null &&
          upcoming.status === 200 &&
          // gw=next always renders its deadline as a <time> too.
          upcomingTimes === upcomingExpected + 1,
        `${upcomingTimes} times vs ${upcomingExpected} scheduled + 1 deadline`
      );
    }

    const live = await httpGet(`${base}/api/fixtures/live?gw=${gameweek}`);
    let liveJson: {
      data?: { players?: unknown[]; live?: unknown; fixtures?: unknown[] };
      meta?: unknown;
    } | null = null;
    try {
      liveJson = live === null ? null : JSON.parse(live.body);
    } catch {
      liveJson = null;
    }
    check(
      "api/fixtures/live: 200 envelope with players array",
      live !== null &&
        live.status === 200 &&
        Array.isArray(liveJson?.data?.players) &&
        liveJson?.meta !== undefined,
      live === null ? "no response" : `status ${live.status}`
    );

    check(
      "api/fixtures/live: payload trimmed to the panel's fields",
      live !== null &&
        live.body.length < 250_000 &&
        !live.body.includes("explain") &&
        !live.body.includes("expected_goals"),
      live === null ? "no response" : `${live.body.length} bytes`
    );

    const bad = await httpGet(`${base}/api/fixtures/live?gw=abc`);
    check(
      "api/fixtures/live: non-numeric gw is rejected",
      bad !== null && bad.status === 400,
      bad === null ? "no response" : `status ${bad.status}`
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
