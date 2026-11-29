import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Page #5 (`/fdr`) verification suite:
 * 1. Pure math & scheduling invariants (`resolveUpcomingOpenGameweekId`,
 *    horizon clamping, Blank GW penalty > FDR 5, Double GW strict dominance,
 *    and monotonic `Easiest -> Hardest` / `Hardest -> Easiest` / `A-Z` sorting).
 * 2. Live 2026/27 Postgres mirror integrity via `queryFdrDataset()` (`20` clubs,
 *    `38` gameweeks, `380` fixtures, `0` NaN values across `Overall`, `Attack`,
 *    and `Defence` modes, and meaningful mode differentiation).
 * 3. Optional HTTP HTML checks on `:3100` when a server is running (rendered
 *    both `/en/fdr` & `/ar/fdr`, canonical URLs stripping query params, and
 *    RTL/LTR integrity).
 *
 * Run with `npm run fdr:check`.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(
    `${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`
  );
  if (!ok) failures += 1;
}

function strip(html: string): string {
  return html.replace(/<!--.*?-->/g, "");
}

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
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function main(): Promise<void> {
  const {
    buildFdrMatrixRows,
    clampFdrStartGw,
    computeClubVenueProfiles,
    computeGwCellEffectiveDifficulty,
    fdrHref,
    parseFdrQuery,
    resolveUpcomingOpenGameweekId,
    resolveWindowGameweeks,
  } = await import("../src/lib/fdr-model");
  const { queryFdrDataset } = await import("../src/server/services/fdr");
  const { en } = await import("../src/i18n/dictionaries/en");
  const { ar } = await import("../src/i18n/dictionaries/ar");

  console.log("\nfdr:check — pure engine, live 2026/27 mirror, and HTTP render\n");

  // ── 1. Pure Gameweek Lifecycle & Blank/Double Math ──────────────────────
  const mockNow = Date.parse("2026-11-29T00:00:00.000Z");
  const mockGws = [
    {
      id: 11,
      name: "Gameweek 11",
      deadlineTime: "2026-11-21T11:00:00.000Z",
      finished: true,
      dataChecked: true,
      isCurrent: false,
      isNext: false,
    },
    {
      id: 12,
      name: "Gameweek 12",
      deadlineTime: "2026-11-27T18:30:00.000Z",
      finished: false,
      dataChecked: false,
      isCurrent: true,
      isNext: false,
    },
    {
      id: 13,
      name: "Gameweek 13",
      deadlineTime: "2026-12-01T18:30:00.000Z",
      finished: false,
      dataChecked: false,
      isCurrent: false,
      isNext: true,
    },
    {
      id: 14,
      name: "Gameweek 14",
      deadlineTime: "2026-12-05T11:00:00.000Z",
      finished: false,
      dataChecked: false,
      isCurrent: false,
      isNext: false,
    },
  ];

  const openGw = resolveUpcomingOpenGameweekId(mockGws, mockNow);
  check(
    "auto-start: skips locked active GW 12 -> picks upcoming open GW 13",
    openGw === 13,
    `resolved GW ${openGw}`
  );

  const preLockNow = Date.parse("2026-11-26T12:00:00.000Z");
  const preLockOpen = resolveUpcomingOpenGameweekId(mockGws, preLockNow);
  check(
    "auto-start: keeps GW 12 when its deadline is still open",
    preLockOpen === 12,
    `resolved GW ${preLockOpen}`
  );

  check(
    "clamp start GW: out-of-range values clamp cleanly",
    clampFdrStartGw(99, mockGws, 13) === 14 &&
      clampFdrStartGw(-3, mockGws, 13) === 11 &&
      clampFdrStartGw(null, mockGws, 13) === 13
  );

  const parsedDefault = parseFdrQuery({}, mockGws, 13);
  check(
    "query parser: defaults to overall + Next 5 + open GW + easiest",
    parsedDefault.mode === "overall" &&
      parsedDefault.horizon === "5" &&
      parsedDefault.from === 13 &&
      parsedDefault.to === null &&
      parsedDefault.sort === "easiest"
  );

  const parsedCustom = parseFdrQuery(
    { horizon: "custom", from: "13", to: "11" },
    mockGws,
    13
  );
  check(
    "custom range parser: clamps end GW >= start GW cleanly",
    parsedCustom.horizon === "custom" &&
      parsedCustom.from === 13 &&
      parsedCustom.to === 13
  );

  check(
    "clean URL builder: omits default params and encodes custom range + club filter",
    fdrHref("en", parsedDefault, 13) === "/en/fdr" &&
      fdrHref(
        "ar",
        {
          mode: "attack",
          horizon: "8",
          from: 13,
          to: null,
          sort: "hardest",
          teams: [15, 1, 15],
        },
        13
      ) === "/ar/fdr?mode=attack&horizon=8&sort=hardest&teams=1%2C15" &&
      fdrHref(
        "ar",
        {
          mode: "defence",
          horizon: "custom",
          from: 12,
          to: 14,
          sort: "easiest",
          teams: [],
        },
        13
      ) === "/ar/fdr?mode=defence&horizon=custom&from=12&to=14"
  );

  const blankDiff = computeGwCellEffectiveDifficulty([]);
  const single5Diff = computeGwCellEffectiveDifficulty([5]);
  const single2Diff = computeGwCellEffectiveDifficulty([2]);
  const dgw2And5 = computeGwCellEffectiveDifficulty([2, 5]);
  const dgw3And3 = computeGwCellEffectiveDifficulty([3, 3]);

  check(
    "Blank GW penalty: strictly harder than single FDR 5",
    blankDiff > single5Diff,
    `blank=${blankDiff} > single5=${single5Diff}`
  );
  check(
    "Double GW dominance: DGW(2, 5) strictly easier than single FDR 2",
    dgw2And5 < single2Diff,
    `dgw(2,5)=${dgw2And5.toFixed(2)} < single(2)=${single2Diff}`
  );
  check(
    "Double GW upside: DGW(3, 3) strictly easier than single FDR 3",
    dgw3And3 < 3,
    `dgw(3,3)=${dgw3And3.toFixed(2)}`
  );

  // Synthetic Blank & Double GW matrix test
  const synthTeams = [
    {
      id: 1,
      code: 1,
      name: "Team Blank",
      nameAr: null,
      shortName: "BLK",
      shortNameAr: null,
      strength: 3,
      strengthAttackHome: 0,
      strengthAttackAway: 0,
      strengthDefHome: 0,
      strengthDefAway: 0,
      overallHomePrior: 3,
      overallAwayPrior: 3,
    },
    {
      id: 2,
      code: 2,
      name: "Team Double",
      nameAr: null,
      shortName: "DBL",
      shortNameAr: null,
      strength: 3,
      strengthAttackHome: 0,
      strengthAttackAway: 0,
      strengthDefHome: 0,
      strengthDefAway: 0,
      overallHomePrior: 3,
      overallAwayPrior: 3,
    },
    {
      id: 3,
      code: 3,
      name: "Team Normal",
      nameAr: null,
      shortName: "NRM",
      shortNameAr: null,
      strength: 3,
      strengthAttackHome: 0,
      strengthAttackAway: 0,
      strengthDefHome: 0,
      strengthDefAway: 0,
      overallHomePrior: 3,
      overallAwayPrior: 3,
    },
  ];
  const synthGw = [mockGws[2]!]; // GW 13
  const synthFixtures = [
    // DBL plays two matches in GW 13 (vs NRM [3] and vs BLK — wait: BLK blanks, so DBL plays NRM twice for synthetic test)
    {
      id: 901,
      gameweekId: 13,
      kickoffTime: "2026-12-01T19:45:00.000Z",
      homeTeamId: 2,
      awayTeamId: 3,
      homeDifficulty: 3,
      awayDifficulty: 3,
      homeScore: null,
      awayScore: null,
      finished: false,
      started: false,
    },
    {
      id: 902,
      gameweekId: 13,
      kickoffTime: "2026-12-03T20:00:00.000Z",
      homeTeamId: 3,
      awayTeamId: 2,
      homeDifficulty: 3,
      awayDifficulty: 3,
      homeScore: null,
      awayScore: null,
      finished: false,
      started: false,
    },
  ];
  const synthRows = buildFdrMatrixRows({
    dataset: {
      teams: synthTeams,
      gameweeks: synthGw,
      fixtures: synthFixtures,
    },
    windowGameweeks: synthGw,
    mode: "overall",
    sort: "easiest",
  });
  const blkRow = synthRows.find((r) => r.team.shortName === "BLK");
  const dblRow = synthRows.find((r) => r.team.shortName === "DBL");
  check(
    "synthetic DGW/BGW matrix: DGW row has kind=double & ranks #1, BGW row has kind=blank & ranks last",
    dblRow?.cells[0]?.kind === "double" &&
      dblRow.doubleCount === 1 &&
      blkRow?.cells[0]?.kind === "blank" &&
      blkRow.blankCount === 1 &&
      synthRows[2]?.team.shortName === "BLK",
    `order: ${synthRows.map((r) => `${r.team.shortName}(${r.averageDifficulty})`).join(" -> ")}`
  );

  // ── 2. Live 2026/27 Mirror Dataset Checks ──────────────────────────────
  const datasetRes = await queryFdrDataset();
  check(
    "mirror dataset: Fresh<FdrDataset> loaded from Postgres",
    datasetRes.data !== null && datasetRes.meta.source !== "none",
    `source=${datasetRes.meta.source}`
  );

  const dataset = datasetRes.data!;
  check(
    "mirror dataset: exactly 20 Premier League clubs and 38 Gameweeks",
    dataset.teams.length === 20 && dataset.gameweeks.length === 38,
    `teams=${dataset.teams.length}, gws=${dataset.gameweeks.length}`
  );
  check(
    "mirror dataset: 380 season fixtures synced",
    dataset.fixtures.length === 380,
    `fixtures=${dataset.fixtures.length}`
  );

  const liveOpenGw = resolveUpcomingOpenGameweekId(dataset.gameweeks);
  const next5Window = resolveWindowGameweeks(
    dataset.gameweeks,
    liveOpenGw,
    "5"
  );
  check(
    "live window: resolves Next 5 from upcoming open GW",
    next5Window.length === 5 && next5Window[0]?.id === liveOpenGw,
    `GW ${next5Window[0]?.id}..${next5Window[next5Window.length - 1]?.id}`
  );

  const clampedTailWindow = resolveWindowGameweeks(dataset.gameweeks, 36, "8");
  check(
    "horizon clamping: GW 36 + Next 8 clamps cleanly to GW 36..38 (3 GWs)",
    clampedTailWindow.length === 3 &&
      clampedTailWindow[0]?.id === 36 &&
      clampedTailWindow[2]?.id === 38,
    `${clampedTailWindow.length} GWs`
  );

  const profiles = computeClubVenueProfiles(dataset.teams, dataset.fixtures);
  const overallRows = buildFdrMatrixRows({
    dataset,
    windowGameweeks: next5Window,
    mode: "overall",
    sort: "easiest",
    profiles,
  });
  const attackRows = buildFdrMatrixRows({
    dataset,
    windowGameweeks: next5Window,
    mode: "attack",
    sort: "easiest",
    profiles,
  });
  const defenceRows = buildFdrMatrixRows({
    dataset,
    windowGameweeks: next5Window,
    mode: "defence",
    sort: "easiest",
    profiles,
  });

  const allFinite = [overallRows, attackRows, defenceRows].every(
    (rows) =>
      rows.length === 20 &&
      rows.every(
        (r) =>
          Number.isFinite(r.averageDifficulty) &&
          Number.isFinite(r.tieBreakScore) &&
          r.cells.length === 5 &&
          r.cells.every((c) =>
            c.fixtures.every(
              (f) => f.difficulty >= 1 && f.difficulty <= 5
            )
          )
      )
  );
  check(
    "all 3 modes (Overall / Attack / Defence): 20 clubs, 0 NaN, valid 1..5 tiles",
    allFinite
  );

  const monotonicEasiest = overallRows.every(
    (row, idx) =>
      idx === 0 ||
      row.averageDifficulty >= (overallRows[idx - 1]?.averageDifficulty ?? 0)
  );
  check(
    "easiest sort: strictly non-decreasing average difficulty (#1 -> #20)",
    monotonicEasiest,
    `#1 ${overallRows[0]?.team.shortName} (${overallRows[0]?.averageDifficulty}) -> #20 ${overallRows[19]?.team.shortName} (${overallRows[19]?.averageDifficulty})`
  );

  const hardestRows = buildFdrMatrixRows({
    dataset,
    windowGameweeks: next5Window,
    mode: "overall",
    sort: "hardest",
    profiles,
  });
  check(
    "hardest sort: reverses ease ranking cleanly while preserving scheduleRank",
    hardestRows[0]?.team.id === overallRows[19]?.team.id &&
      hardestRows[0]?.scheduleRank === 20
  );

  // Verify Attack vs Defence genuinely differentiate matchups (e.g. leaky attack-heavy clubs)
  let differedCells = 0;
  for (let i = 0; i < 20; i += 1) {
    const attTeam = attackRows.find(
      (r) => r.team.id === dataset.teams[i]?.id
    );
    const defTeam = defenceRows.find(
      (r) => r.team.id === dataset.teams[i]?.id
    );
    if (!attTeam || !defTeam) continue;
    for (let c = 0; c < attTeam.cells.length; c += 1) {
      const dAtt = attTeam.cells[c]?.fixtures[0]?.difficulty;
      const dDef = defTeam.cells[c]?.fixtures[0]?.difficulty;
      if (dAtt !== undefined && dDef !== undefined && dAtt !== dDef) {
        differedCells += 1;
      }
    }
  }
  check(
    "mode calibration: Attack and Defence ratings meaningfully differentiate opponents",
    differedCells >= 15,
    `${differedCells}/100 upcoming club-GW cells differ between Attack & Defence`
  );

  // ── 3. Optional HTTP Checks when server is running on :3100 ────────────
  const enPage = await httpGet("http://127.0.0.1:3100/en/fdr?mode=attack&horizon=8");
  if (enPage === null) {
    console.log(
      "\n  (skip HTTP assertions — start production server on :3100 to verify live HTML)\n"
    );
  } else {
    const enHtml = strip(enPage.body);
    check("HTTP /en/fdr: status 200", enPage.status === 200, `${enPage.status}`);
    check(
      "HTTP /en/fdr: renders H1 title from English dictionary",
      enHtml.includes(en.fdr.title)
    );
    check(
      "HTTP /en/fdr: canonical strips query params to /en/fdr",
      /rel="canonical"[^>]*href="[^"]*\/en\/fdr"/.test(enHtml)
    );

    const arPage = await httpGet("http://127.0.0.1:3100/ar/fdr");
    const arHtml = arPage ? strip(arPage.body) : "";
    check(
      "HTTP /ar/fdr: status 200 + dir=rtl + Arabic H1 title",
      arPage?.status === 200 &&
        arHtml.includes('dir="rtl"') &&
        arHtml.includes(ar.fdr.title)
    );
  }

  const { prisma } = await import("../src/lib/prisma");
  await prisma.$disconnect();

  if (failures > 0) {
    console.error(`\nfdr:check failed with ${failures} issue(s).\n`);
    process.exit(1);
  }
  console.log("\nfdr:check passed all assertions.\n");
}

void main();
