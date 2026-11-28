/**
 * Gate 2a verification: the pure player-board kernel first (badges, price
 * change, badge truncation), then the query state, then the read layer over
 * the mirror. HTTP checks are appended when the page lands.
 *
 * Run with `npm run players:check`.
 */

import { loadEnvFile } from "./load-env";
import type { PlayerBadgeKind } from "../src/lib/player-badges";
import type {
  NextFixture,
  PlayerBoardItem,
  PlayerPositionRef,
  PlayerTeamRef,
} from "../src/lib/player-types";
import type { PlayersQuery } from "../src/lib/players-query";

loadEnvFile(".env");

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

const EMPTY_SPARK: PlayerBoardItem["formSpark"] = [
  null,
  null,
  null,
  null,
  null,
];

/** One retry for Neon's suspended compute; these are read-only queries. */
async function withDbRetry<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      if (attempt === 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw new Error("unreachable");
}

function makeTeam(
  id: number,
  name: string,
  shortName: string
): PlayerTeamRef {
  return { id, code: id, name, nameAr: null, shortName, shortNameAr: null };
}

function makePosition(
  id: number,
  name: string,
  shortName: string
): PlayerPositionRef {
  return { id, name, nameAr: null, shortName };
}

let fixtureSequence = 0;

function makeFixture(
  difficulty: number | null,
  isHome = true
): NextFixture {
  fixtureSequence += 1;
  return {
    fixtureId: 2000 + fixtureSequence,
    gameweekId: 8,
    kickoffTime: null,
    opponent: { id: 99, code: 99, shortName: "OPP" },
    isHome,
    difficulty,
  };
}

function makeRow(
  overrides: Partial<PlayerBoardItem> & Pick<PlayerBoardItem, "id" | "webName">
): PlayerBoardItem {
  return {
    code: overrides.id,
    webNameAr: null,
    team: makeTeam(1, "Liverpool", "LIV"),
    position: makePosition(3, "Midfielder", "MID"),
    nowCost: 100,
    costChangeEvent: 0,
    totalPoints: 100,
    form: 5,
    selectedByPercent: 20,
    minutes: 630,
    status: "a",
    chanceOfPlaying: null,
    teamFinishedFixtures: 7,
    nextFixtures: [],
    next3Average: null,
    formSpark: EMPTY_SPARK,
    badgeKinds: [],
    availability: null,
    ...overrides,
    id: overrides.id,
    webName: overrides.webName,
  };
}

async function main(): Promise<void> {
  const {
    availabilityKind,
    isDifferential,
    isDifferentialBadge,
    isHotForm,
    isNailed,
    playerBadgeSummary,
    priceChangeDirection,
    visibleBadgeKinds,
  } = await import("../src/lib/player-badges");
  const { calculatePlayerNextGwXpts, computeLeagueStrengthAverages } =
    await import("../src/lib/xpts");

  console.log("\nplayers:check - pure kernel\n");

  // --- availability ------------------------------------------------------
  check("availability: available -> null", availabilityKind("a") === null);
  check("availability: injured", availabilityKind("i") === "injured");
  check("availability: suspended", availabilityKind("s") === "suspended");
  check("availability: unavailable", availabilityKind("u") === "unavailable");
  check("availability: doubtful", availabilityKind("d") === "doubtful");
  check(
    "availability: unknown non-available is unavailable",
    availabilityKind("x") === "unavailable"
  );

  // --- nailed ------------------------------------------------------------
  check("nailed: exactly 70% of 7 fixtures", isNailed(441, 7) === true);
  check("nailed: one minute short", isNailed(440, 7) === false);
  check("nailed: exactly 70% of 8 fixtures", isNailed(504, 8) === true);
  check("nailed: no finished fixtures", isNailed(0, 0) === false);

  // --- differential ------------------------------------------------------
  check("differential: 4.9%", isDifferential(4.9) === true);
  check("differential: 5.0% is not differential", isDifferential(5) === false);
  check("differential: null", isDifferential(null) === false);
  check("differential: zero", isDifferential(0) === true);

  const differentialBase = {
    minutes: 630,
    teamFinishedFixtures: 7,
    status: "a",
    selectedByPercent: 4.9,
    form: 4.5,
  };
  check(
    "differential badge: base",
    isDifferentialBadge(differentialBase) === true
  );
  check(
    "differential badge: ownership 5.0",
    isDifferentialBadge({ ...differentialBase, selectedByPercent: 5 }) ===
      false
  );
  check(
    "differential badge: form 4.49",
    isDifferentialBadge({ ...differentialBase, form: 4.49 }) === false
  );
  check(
    "differential badge: null form",
    isDifferentialBadge({ ...differentialBase, form: null }) === false
  );
  check(
    "differential badge: null ownership",
    isDifferentialBadge({ ...differentialBase, selectedByPercent: null }) ===
      false
  );
  check(
    "differential badge: doubtful is not available",
    isDifferentialBadge({ ...differentialBase, status: "d" }) === false
  );
  check(
    "differential badge: not nailed",
    isDifferentialBadge({ ...differentialBase, minutes: 440 }) === false
  );

  // --- hot form ----------------------------------------------------------
  check("hot form: 7.0", isHotForm(7) === true);
  check("hot form: 6.99", isHotForm(6.99) === false);
  check("hot form: null", isHotForm(null) === false);

  // --- summary order -----------------------------------------------------
  const flagged = playerBadgeSummary({
    minutes: 630,
    teamFinishedFixtures: 7,
    status: "d",
    selectedByPercent: 4.9,
    form: 7.2,
  });
  check(
    "badges: flagged priority",
    flagged.kinds.join(",") === "availability,hot-form,nailed",
    flagged.kinds.join(",")
  );
  check(
    "badges: flagged availability subtype",
    flagged.availability === "doubtful"
  );

  const gem = playerBadgeSummary({
    minutes: 630,
    teamFinishedFixtures: 7,
    status: "a",
    selectedByPercent: 4.9,
    form: 7.2,
  });
  check(
    "badges: available differential priority",
    gem.kinds.join(",") === "hot-form,differential,nailed",
    gem.kinds.join(",")
  );
  check(
    "badges: available differential has no availability",
    gem.availability === null
  );

  const quiet = playerBadgeSummary({
    minutes: 100,
    teamFinishedFixtures: 7,
    status: "a",
    selectedByPercent: 20,
    form: 5,
  });
  check("badges: quiet player has none", quiet.kinds.length === 0);
  check("badges: quiet player availability null", quiet.availability === null);

  // --- DoctorFPL xPts engine ---------------------------------------------
  const sampleStrengths = new Map([
    [
      1,
      {
        id: 1,
        strengthAttackHome: 1350,
        strengthAttackAway: 1310,
        strengthDefHome: 1340,
        strengthDefAway: 1300,
      },
    ],
    [
      2,
      {
        id: 2,
        strengthAttackHome: 1050,
        strengthAttackAway: 1030,
        strengthDefHome: 1050,
        strengthDefAway: 1030,
      },
    ],
  ]);
  const sampleAverages = computeLeagueStrengthAverages(
    sampleStrengths.values()
  );

  const eliteFwdBase = {
    positionId: 4,
    teamId: 1,
    status: "a",
    chanceOfPlaying: null,
    minutes: 960,
    starts: 11,
    teamFinishedFixtures: 11,
    form: 7.4,
    formSpark: [8, 6, 9, 2, 12] as PlayerBoardItem["formSpark"],
    goalsScored: 10,
    assists: 2,
    expectedGoals: 8.6,
    expectedAssists: 1.5,
    defcon: 24,
    saves: 0,
    bonus: 14,
    yellowCards: 1,
    redCards: 0,
    penaltiesOrder: 1,
  };

  const easyHomeFix: NextFixture = {
    fixtureId: 901,
    gameweekId: 12,
    kickoffTime: null,
    opponent: { id: 2, code: 2, shortName: "IPS" },
    isHome: true,
    difficulty: 2,
  };
  const toughAwayFix: NextFixture = {
    fixtureId: 902,
    gameweekId: 12,
    kickoffTime: null,
    opponent: { id: 1, code: 1, shortName: "MCI" },
    isHome: false,
    difficulty: 5,
  };

  const xptsHomeEasy = calculatePlayerNextGwXpts(
    { ...eliteFwdBase, nextFixtures: [easyHomeFix] },
    12,
    sampleStrengths,
    sampleAverages
  );
  const xptsAwayTough = calculatePlayerNextGwXpts(
    { ...eliteFwdBase, teamId: 2, nextFixtures: [toughAwayFix] },
    12,
    sampleStrengths,
    sampleAverages
  );
  const xptsInjured = calculatePlayerNextGwXpts(
    { ...eliteFwdBase, status: "i", nextFixtures: [easyHomeFix] },
    12,
    sampleStrengths,
    sampleAverages
  );
  const xptsBlankGw = calculatePlayerNextGwXpts(
    { ...eliteFwdBase, nextFixtures: [{ ...easyHomeFix, gameweekId: 13 }] },
    12,
    sampleStrengths,
    sampleAverages
  );
  const xptsDoubt50 = calculatePlayerNextGwXpts(
    {
      ...eliteFwdBase,
      status: "d",
      chanceOfPlaying: 50,
      nextFixtures: [easyHomeFix],
    },
    12,
    sampleStrengths,
    sampleAverages
  );
  const xptsDoubleGw = calculatePlayerNextGwXpts(
    {
      ...eliteFwdBase,
      nextFixtures: [easyHomeFix, { ...easyHomeFix, fixtureId: 903 }],
    },
    12,
    sampleStrengths,
    sampleAverages
  );
  const cameoSubFluke = calculatePlayerNextGwXpts(
    {
      ...eliteFwdBase,
      minutes: 15,
      starts: 0,
      form: 1.0,
      goalsScored: 1,
      assists: 0,
      expectedGoals: 0.45,
      expectedAssists: 0,
      bonus: 0,
      penaltiesOrder: null,
      nextFixtures: [easyHomeFix],
    },
    12,
    sampleStrengths,
    sampleAverages
  );

  check(
    "xpts: elite home forward projects realistic 5.5-9.5 range",
    xptsHomeEasy.total >= 5.5 && xptsHomeEasy.total <= 9.5,
    String(xptsHomeEasy.total)
  );
  check(
    "xpts: easy home beats tough away",
    xptsHomeEasy.total > xptsAwayTough.total,
    `${xptsHomeEasy.total} vs ${xptsAwayTough.total}`
  );
  check("xpts: injured player is 0.0", xptsInjured.total === 0);
  check("xpts: blank GW is 0.0", xptsBlankGw.total === 0);
  check(
    "xpts: 50% doubt lowers projection",
    xptsDoubt50.total > 0 && xptsDoubt50.total < xptsHomeEasy.total * 0.65,
    `${xptsDoubt50.total} vs ${xptsHomeEasy.total}`
  );
  check(
    "xpts: double GW sums both fixtures",
    xptsDoubleGw.total >= xptsHomeEasy.total * 1.85,
    `${xptsDoubleGw.total} vs ${xptsHomeEasy.total}`
  );
  check(
    "xpts: Bayesian shrinkage prevents 15-min cameo fluke explosion",
    cameoSubFluke.total < 2.2,
    String(cameoSubFluke.total)
  );

  // Zeroed FPL bootstrap team strengths (exact 2026/27 upstream regression guard)
  const zeroStrengths = new Map([
    [
      1,
      {
        id: 1,
        strengthAttackHome: 0,
        strengthAttackAway: 0,
        strengthDefHome: 0,
        strengthDefAway: 0,
      },
    ],
    [
      2,
      {
        id: 2,
        strengthAttackHome: 0,
        strengthAttackAway: 0,
        strengthDefHome: 0,
        strengthDefAway: 0,
      },
    ],
  ]);
  const zeroAverages = computeLeagueStrengthAverages(zeroStrengths.values());
  const xptsZeroStrength = calculatePlayerNextGwXpts(
    { ...eliteFwdBase, nextFixtures: [easyHomeFix] },
    12,
    zeroStrengths,
    zeroAverages
  );
  check(
    "xpts: zeroed team strengths fallback cleanly without NaN",
    Number.isFinite(xptsZeroStrength.total) && xptsZeroStrength.total > 4,
    String(xptsZeroStrength.total)
  );

  // --- truncation --------------------------------------------------------
  const three: PlayerBadgeKind[] = [
    "availability",
    "hot-form",
    "differential",
  ];
  const truncated = visibleBadgeKinds(three, 2);
  check(
    "badges: truncate to two",
    truncated.visible.length === 2 && truncated.hidden === 1,
    `${truncated.visible.join(",")} +${truncated.hidden}`
  );
  check(
    "badges: keep priority order when truncating",
    truncated.visible[0] === "availability" &&
      truncated.visible[1] === "hot-form"
  );
  check(
    "badges: no hidden when under the limit",
    visibleBadgeKinds(["nailed"], 2).hidden === 0
  );
  const none = visibleBadgeKinds(three, 0);
  check(
    "badges: limit zero hides all",
    none.visible.length === 0 && none.hidden === 3
  );

  // --- price change ------------------------------------------------------
  check("price: rise", priceChangeDirection(1) === "up");
  check("price: fall", priceChangeDirection(-1) === "down");
  check("price: unchanged", priceChangeDirection(0) === "none");

  // --- query state -------------------------------------------------------
  const {
    PLAYER_PAGE_SIZE,
    defaultDirection,
    parsePlayersQuery,
    playersHref,
    presetQuery,
    selectPlayerBoard,
    toggleSort,
    withSearch,
  } = await import("../src/lib/players-query");

  const emptyQuery = parsePlayersQuery({});
  check(
    "query: defaults",
    emptyQuery.preset === "all" &&
      emptyQuery.sort === "points" &&
      emptyQuery.dir === "desc" &&
      emptyQuery.page === 1 &&
      emptyQuery.q === "" &&
      emptyQuery.player === null
  );

  const parsedQuery = parsePlayersQuery({
    preset: "differentials",
    sort: "bogus",
    dir: "asc",
    page: "3",
    q: "  Salah  ",
    player: "42",
  });
  check("query: unknown sort falls back", parsedQuery.sort === "points");
  check("query: preset kept", parsedQuery.preset === "differentials");
  check("query: dir kept", parsedQuery.dir === "asc");
  check("query: page parsed", parsedQuery.page === 3);
  check("query: search trimmed", parsedQuery.q === "Salah");
  check("query: player parsed", parsedQuery.player === 42);

  const invalidQuery = parsePlayersQuery({
    preset: "nope",
    dir: "sideways",
    page: "-2",
    player: "abc",
    q: ["first", "second"],
  });
  check("query: invalid preset", invalidQuery.preset === "all");
  check("query: invalid dir falls back", invalidQuery.dir === "desc");
  check("query: negative page clamps", invalidQuery.page === 1);
  check("query: invalid player", invalidQuery.player === null);
  check("query: array search takes first", invalidQuery.q === "first");

  check("query: default direction name", defaultDirection("name") === "asc");
  check(
    "query: default direction points",
    defaultDirection("points") === "desc"
  );
  check(
    "query: default direction fixtures",
    defaultDirection("fixtures") === "asc"
  );

  const defaultHref = playersHref("en", emptyQuery);
  check("href: default", defaultHref === "/en/players", defaultHref);
  const fixturesHref = playersHref("en", {
    ...emptyQuery,
    sort: "fixtures",
    dir: "asc",
  });
  check(
    "href: default direction omitted",
    fixturesHref === "/en/players?sort=fixtures",
    fixturesHref
  );
  const pointsAscHref = playersHref("en", { ...emptyQuery, dir: "asc" });
  check(
    "href: explicit non-default direction kept",
    pointsAscHref === "/en/players?dir=asc",
    pointsAscHref
  );

  const complexQuery: PlayersQuery = {
    ...emptyQuery,
    preset: "differentials",
    sort: "form",
    dir: "asc",
    page: 2,
    q: "salah salah",
    player: 7,
  };
  const complexHref = playersHref("ar", complexQuery);
  const resolvedHref = new URL(complexHref, "https://doctorfpl.test");
  check("href: locale prefix", resolvedHref.pathname === "/ar/players");
  check(
    "href: preset",
    resolvedHref.searchParams.get("preset") === "differentials"
  );
  check("href: sort", resolvedHref.searchParams.get("sort") === "form");
  check("href: dir", resolvedHref.searchParams.get("dir") === "asc");
  check("href: page", resolvedHref.searchParams.get("page") === "2");
  check("href: q", resolvedHref.searchParams.get("q") === "salah salah");
  check("href: player", resolvedHref.searchParams.get("player") === "7");

  const roundTrip = parsePlayersQuery(
    Object.fromEntries(resolvedHref.searchParams)
  );
  check("href: round-trip preset", roundTrip.preset === complexQuery.preset);
  check("href: round-trip sort", roundTrip.sort === complexQuery.sort);
  check("href: round-trip dir", roundTrip.dir === complexQuery.dir);
  check("href: round-trip page", roundTrip.page === complexQuery.page);
  check("href: round-trip q", roundTrip.q === complexQuery.q);
  check("href: round-trip player", roundTrip.player === complexQuery.player);

  const searchedQuery = withSearch(
    { ...emptyQuery, preset: "injured", page: 4, player: 9 },
    "  Salah  "
  );
  check("search: query trimmed", searchedQuery.q === "Salah");
  check("search: resets preset", searchedQuery.preset === "all");
  check("search: resets page", searchedQuery.page === 1);
  check("search: closes player", searchedQuery.player === null);
  check(
    "search: keeps sort",
    searchedQuery.sort === "points" && searchedQuery.dir === "desc"
  );

  const bestQuery = presetQuery(
    { ...emptyQuery, q: "salah", page: 3, player: 9 },
    "best-fixtures"
  );
  check(
    "preset: best fixtures sorts by fixtures",
    bestQuery.sort === "fixtures" && bestQuery.dir === "asc"
  );
  check("preset: clears search", bestQuery.q === "");
  check("preset: resets page", bestQuery.page === 1);
  check("preset: closes player", bestQuery.player === null);

  const differentialQuery = presetQuery(emptyQuery, "differentials");
  check(
    "preset: differentials sorts by points",
    differentialQuery.sort === "points" && differentialQuery.dir === "desc"
  );

  const toggledQuery = toggleSort(
    { ...emptyQuery, page: 3, player: 9 },
    "points"
  );
  check("sort: flips points", toggledQuery.dir === "asc");
  check("sort: resets page", toggledQuery.page === 1);
  check("sort: closes player", toggledQuery.player === null);
  const newSortQuery = toggleSort(emptyQuery, "fixtures");
  check(
    "sort: new column uses default direction",
    newSortQuery.dir === "asc"
  );

  // --- board selection ---------------------------------------------------
  const liv = makeTeam(11, "Liverpool", "LIV");
  const che = makeTeam(12, "Chelsea", "CHE");
  const newcastle = makeTeam(13, "Newcastle", "NEW");
  const everton = makeTeam(14, "Everton", "EVE");
  const midfielder = makePosition(3, "Midfielder", "MID");
  const forward = makePosition(4, "Forward", "FWD");

  const boardRows: PlayerBoardItem[] = [
    makeRow({
      id: 1,
      webName: "Salah",
      team: liv,
      position: midfielder,
      totalPoints: 212,
      form: 8.4,
      selectedByPercent: 24.6,
      minutes: 630,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 2.33,
      costChangeEvent: 1,
      formSpark: [6, 2, 9, 12, 8] as PlayerBoardItem["formSpark"],
    }),
    makeRow({
      id: 2,
      webName: "Palmer",
      team: che,
      position: midfielder,
      totalPoints: 198,
      form: 6.9,
      selectedByPercent: 41.2,
      minutes: 600,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 4,
      costChangeEvent: -1,
    }),
    makeRow({
      id: 3,
      webName: "Isak",
      team: newcastle,
      position: forward,
      totalPoints: 150,
      form: 7.5,
      selectedByPercent: 8.5,
      minutes: 500,
      teamFinishedFixtures: 7,
      status: "i",
      next3Average: 3,
    }),
    makeRow({
      id: 4,
      webName: "Young",
      team: everton,
      position: midfielder,
      totalPoints: 0,
      form: null,
      selectedByPercent: null,
      minutes: 0,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: null,
    }),
  ];

  const bou = makeTeam(15, "Bournemouth", "BOU");
  const differentialCandidates: PlayerBoardItem[] = [
    makeRow({
      id: 5,
      webName: "Evanilson",
      team: bou,
      position: forward,
      totalPoints: 37,
      form: 9.5,
      selectedByPercent: 4.5,
      minutes: 592,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 3,
      nextFixtures: [makeFixture(2), makeFixture(3), makeFixture(4)],
    }),
    makeRow({
      id: 6,
      webName: "Tavernier",
      team: bou,
      position: midfielder,
      totalPoints: 42,
      form: 5.5,
      selectedByPercent: 9.4,
      minutes: 574,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 3,
      nextFixtures: [makeFixture(2), makeFixture(3), makeFixture(4)],
    }),
    makeRow({
      id: 7,
      webName: "Neutral",
      team: bou,
      position: midfielder,
      totalPoints: 30,
      form: 4.5,
      selectedByPercent: 4,
      minutes: 630,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 3,
      nextFixtures: [makeFixture(3), makeFixture(3), makeFixture(3)],
    }),
    makeRow({
      id: 8,
      webName: "HardFixtures",
      team: bou,
      position: midfielder,
      totalPoints: 28,
      form: 4.5,
      selectedByPercent: 4,
      minutes: 630,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 3.67,
      nextFixtures: [makeFixture(4), makeFixture(3), makeFixture(4)],
    }),
    makeRow({
      id: 9,
      webName: "NotNailed",
      team: bou,
      position: midfielder,
      totalPoints: 25,
      form: 4.5,
      selectedByPercent: 4,
      minutes: 400,
      teamFinishedFixtures: 7,
      status: "a",
      next3Average: 2.67,
      nextFixtures: [makeFixture(2), makeFixture(3), makeFixture(3)],
    }),
  ];

  check(
    "differential candidates: badge set",
    differentialCandidates
      .filter((row) => isDifferentialBadge(row))
      .map((row) => row.id)
      .join(",") === "5,7,8"
  );

  check("row: price change carried", boardRows[0]?.costChangeEvent === 1);
  check("row: form spark length", boardRows[0]?.formSpark.length === 5);

  const selected = selectPlayerBoard(boardRows, emptyQuery, "en");
  check(
    "select: default points desc",
    selected.rows.map((row) => row.webName).join(",") ===
      "Salah,Palmer,Isak,Young"
  );
  check("select: total", selected.total === 4);
  check("select: page count", selected.pageCount === 1);

  const byName = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, q: "salah" },
    "en"
  );
  check(
    "select: search by player",
    byName.rows.length === 1 && byName.rows[0]?.id === 1
  );
  const byTeam = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, q: "liv" },
    "en"
  );
  check(
    "select: search by team short name",
    byTeam.rows.length === 1 && byTeam.rows[0]?.id === 1
  );
  const byFullTeam = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, q: "liverpool" },
    "en"
  );
  check(
    "select: search by team name",
    byFullTeam.rows.length === 1 && byFullTeam.rows[0]?.id === 1
  );
  const noMatch = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, q: "zzz" },
    "en"
  );
  check(
    "select: search miss",
    noMatch.total === 0 && noMatch.pageCount === 1 && noMatch.rows.length === 0
  );

  const differentials = selectPlayerBoard(
    differentialCandidates,
    { ...emptyQuery, preset: "differentials" },
    "en"
  );
  check(
    "select: differentials",
    differentials.rows.length === 1 && differentials.rows[0]?.id === 5
  );
  check(
    "select: differentials reject ownership 9.4",
    !differentials.rows.some((row) => row.id === 6)
  );
  check(
    "select: differentials require one easy fixture",
    !differentials.rows.some((row) => row.id === 7)
  );
  check(
    "select: differentials reject average above 3",
    !differentials.rows.some((row) => row.id === 8)
  );
  check(
    "select: differentials reject non-nailed",
    !differentials.rows.some((row) => row.id === 9)
  );
  const injured = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, preset: "injured" },
    "en"
  );
  check(
    "select: injured",
    injured.rows.length === 1 && injured.rows[0]?.id === 3
  );
  const scorers = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, preset: "top-scorers" },
    "en"
  );
  check(
    "select: top scorers excludes zero",
    scorers.rows.length === 3 && !scorers.rows.some((row) => row.id === 4)
  );

  const byNameAsc = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, sort: "name", dir: "asc" },
    "en"
  );
  check(
    "select: name asc",
    byNameAsc.rows.map((row) => row.webName).join(",") ===
      "Isak,Palmer,Salah,Young"
  );
  const formAsc = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, sort: "form", dir: "asc" },
    "en"
  );
  check(
    "select: form asc keeps null last",
    formAsc.rows.map((row) => row.webName).join(",") ===
      "Palmer,Isak,Salah,Young"
  );
  const fixturesAsc = selectPlayerBoard(
    boardRows,
    { ...emptyQuery, sort: "fixtures", dir: "asc" },
    "en"
  );
  check(
    "select: fixtures asc keeps null last",
    fixturesAsc.rows.map((row) => row.webName).join(",") ===
      "Salah,Isak,Palmer,Young"
  );

  const combined = selectPlayerBoard(
    differentialCandidates,
    { ...emptyQuery, preset: "differentials", q: "evanilson" },
    "en"
  );
  check(
    "select: search and preset compose",
    combined.rows.length === 1 && combined.rows[0]?.id === 5
  );

  const manyRows = Array.from({ length: 55 }, (_, index) =>
    makeRow({
      id: 100 + index,
      webName: `Player ${100 + index}`,
      team: liv,
      position: midfielder,
      totalPoints: index,
    })
  );
  const firstPage = selectPlayerBoard(manyRows, emptyQuery, "en");
  const secondPage = selectPlayerBoard(
    manyRows,
    { ...emptyQuery, page: 2 },
    "en"
  );
  const clampedPage = selectPlayerBoard(
    manyRows,
    { ...emptyQuery, page: 999 },
    "en"
  );
  check(
    "select: page size",
    firstPage.rows.length === PLAYER_PAGE_SIZE,
    String(firstPage.rows.length)
  );
  check(
    "select: page count",
    firstPage.total === 55 && firstPage.pageCount === 2
  );
  check(
    "select: page one starts at top points",
    firstPage.rows[0]?.totalPoints === 54
  );
  check("select: second page remainder", secondPage.rows.length === 5);
  check(
    "select: out-of-range page clamps",
    clampedPage.page === 2 && clampedPage.rows.length === 5
  );
  check(
    "select: clamped page starts at the right row",
    clampedPage.rows[0]?.totalPoints === 4
  );

  // --- read layer --------------------------------------------------------
  console.log("\nplayers:check - read layer\n");

  const { queryPlayerBoard, queryPlayerDetail, queryPlayerHistory } =
    await import("../src/server/services/players");
  const { prisma } = await import("../src/lib/prisma");

  const board = await withDbRetry(() => queryPlayerBoard());
  const rows = board.data ?? [];

  const totalDbPlayers = await prisma.player.count();
  check(
    "db: board data present",
    board.data !== null,
    board.meta.source
  );
  check(
    "db: board player count matches mirror",
    rows.length === totalDbPlayers && rows.length >= 600,
    `${rows.length} / ${totalDbPlayers}`
  );
  check(
    "db: 20 teams",
    new Set(rows.map((row) => row.team.id)).size === 20
  );
  const nanXptsRows = rows.filter(
    (row) =>
      row.epNext === null ||
      row.epNext === undefined ||
      !Number.isFinite(row.epNext) ||
      !row.xPtsBreakdown ||
      !Number.isFinite(row.xPtsBreakdown.total) ||
      !Number.isFinite(row.xPtsBreakdown.appearance) ||
      !Number.isFinite(row.xPtsBreakdown.attack) ||
      !Number.isFinite(row.xPtsBreakdown.cleanSheet) ||
      !Number.isFinite(row.xPtsBreakdown.defconOrSaves) ||
      !Number.isFinite(row.xPtsBreakdown.bonusNet)
  );
  const positiveXptsRows = rows.filter((row) => (row.epNext ?? 0) > 0);
  check(
    "db: zero NaN xPts across all synced players",
    nanXptsRows.length === 0 && positiveXptsRows.length >= 200,
    `nan=${nanXptsRows.length}, positive=${positiveXptsRows.length}`
  );
  const checkNowMs = Date.now();
  check(
    "db: upcoming nextFixtures never include already kicked-off matches",
    rows.every((row) =>
      row.nextFixtures.every(
        (fix) => !fix.kickoffTime || Date.parse(fix.kickoffTime) > checkNowMs
      )
    )
  );
  check(
    "db: every player carries open transfersGameweekId",
    rows.every(
      (row) =>
        typeof row.transfersGameweekId === "number" &&
        row.transfersGameweekId >= 1 &&
        row.transfersGameweekId <= 38
    )
  );
  check(
    "db: next fixtures capped at five",
    rows.every((row) => row.nextFixtures.length <= 5)
  );
  check(
    "db: no own-team opponent",
    rows.every((row) =>
      row.nextFixtures.every(
        (fixture) => fixture.opponent.id !== row.team.id
      )
    )
  );
  check(
    "db: difficulties are 1-5 or null",
    rows.every((row) =>
      row.nextFixtures.every(
        (fixture) =>
          fixture.difficulty === null ||
          (Number.isInteger(fixture.difficulty) &&
            fixture.difficulty >= 1 &&
            fixture.difficulty <= 5)
      )
    )
  );

  const finishedFixtures = await prisma.fixture.findMany({
    where: { finished: true },
    select: { homeTeamId: true, awayTeamId: true },
  });
  const directFinished = new Map<number, number>();
  for (const fixture of finishedFixtures) {
    directFinished.set(
      fixture.homeTeamId,
      (directFinished.get(fixture.homeTeamId) ?? 0) + 1
    );
    directFinished.set(
      fixture.awayTeamId,
      (directFinished.get(fixture.awayTeamId) ?? 0) + 1
    );
  }
  const finishedMismatches = rows.filter(
    (row) =>
      row.teamFinishedFixtures !==
      (directFinished.get(row.team.id) ?? 0)
  );
  check(
    "db: team finished fixtures match direct counts",
    finishedMismatches.length === 0,
    `${finishedMismatches.length} mismatches`
  );

  const defaultQuery = parsePlayersQuery({});
  const defaultSelection = selectPlayerBoard(rows, defaultQuery, "en");
  check(
    "db: default selection is 50 rows",
    defaultSelection.rows.length === PLAYER_PAGE_SIZE,
    String(defaultSelection.rows.length)
  );
  check(
    "db: default total matches the board",
    defaultSelection.total === rows.length
  );

  function allSelected(query: PlayersQuery): PlayerBoardItem[] {
    const first = selectPlayerBoard(rows, query, "en");
    const all: PlayerBoardItem[] = [];
    for (let page = 1; page <= first.pageCount; page += 1) {
      all.push(
        ...selectPlayerBoard(rows, { ...query, page }, "en").rows
      );
    }
    return all;
  }

  const dbDifferentialQuery = {
    ...defaultQuery,
    preset: "differentials" as const,
  };
  const differentialRows = allSelected(dbDifferentialQuery);
  const differentialBadgeRows = rows.filter((row) =>
    row.badgeKinds.includes("differential")
  );

  const expectedDifferentialPresets = rows.filter(
    (row) =>
      isDifferentialBadge(row) &&
      row.next3Average !== null &&
      row.next3Average <= 3 &&
      row.nextFixtures
        .slice(0, 3)
        .some(
          (fixture) => fixture.difficulty !== null && fixture.difficulty <= 2
        )
  );
  check(
    "db: differential preset count matches predicate",
    differentialRows.length === expectedDifferentialPresets.length &&
      differentialRows.length > 0,
    String(differentialRows.length)
  );
  check(
    "db: differential badge count matches predicate",
    differentialBadgeRows.length ===
      rows.filter((row) => isDifferentialBadge(row)).length &&
      differentialBadgeRows.length > 0,
    String(differentialBadgeRows.length)
  );
  const arabicClubSearch = selectPlayerBoard(
    rows,
    { ...defaultQuery, q: "ارسنال" },
    "ar"
  );
  check(
    "db: normalized Arabic club search matches Arsenal players",
    arabicClubSearch.total > 15 &&
      arabicClubSearch.rows.every((row) => row.team.shortName === "ARS"),
    String(arabicClubSearch.total)
  );
  const sampleSold = defaultSelection.rows[0];
  if (sampleSold) {
    const replacementSelection = selectPlayerBoard(
      rows,
      { ...defaultQuery, sell: sampleSold.id, sort: "form", dir: "desc" },
      "en",
      { squadIds: new Set([sampleSold.id]), bankTenths: 5 }
    );
    check(
      "db: replacement mode matches position, budget, and excludes sold player",
      replacementSelection.rows.every(
        (row) =>
          row.id !== sampleSold.id &&
          row.position.id === sampleSold.position.id &&
          row.status === "a" &&
          row.nowCost <= sampleSold.nowCost + 5
      ),
      `${replacementSelection.total} candidates`
    );
  }
  check(
    "db: every differential row meets the full definition",
    differentialRows.every(
      (row) =>
        isDifferentialBadge(row) &&
        row.next3Average !== null &&
        row.next3Average <= 3 &&
        row.nextFixtures
          .slice(0, 3)
          .some(
            (fixture) =>
              fixture.difficulty !== null && fixture.difficulty <= 2
          )
    )
  );
  check(
    "db: every differential badge row meets the badge definition",
    differentialBadgeRows.every((row) => isDifferentialBadge(row))
  );
  check(
    "db: every badge-eligible row is badged",
    rows.filter((row) => isDifferentialBadge(row)).length ===
      differentialBadgeRows.length
  );

  const injuredQuery = {
    ...defaultQuery,
    preset: "injured" as const,
  };
  const injuredRows = allSelected(injuredQuery);
  const injuredCount = await prisma.player.count({
    where: { status: { not: "a" } },
  });
  check(
    "db: injured filter matches the mirror",
    injuredRows.length === injuredCount,
    `${injuredRows.length} vs ${injuredCount}`
  );
  check(
    "db: injured rows are not available",
    injuredRows.every((row) => row.status !== "a")
  );

  const dbBestQuery = presetQuery(defaultQuery, "best-fixtures");
  const bestRows = allSelected(dbBestQuery);
  const bestAverages = bestRows.map((row) => row.next3Average);
  const knownAverages = bestAverages.filter(
    (value): value is number => value !== null
  );
  const bestAscending = knownAverages.every(
    (value, index) =>
      index === 0 || (knownAverages[index - 1] ?? 0) <= value
  );
  const bestNullsLast = bestAverages
    .slice(knownAverages.length)
    .every((value) => value === null);
  check("db: best fixtures ascending", bestAscending);
  check("db: best fixtures nulls last", bestNullsLast);

  const statCount = await prisma.playerGameweekStat.count();
  check(
    "db: form spark has five slots",
    rows.every((row) => row.formSpark.length === 5)
  );
  check(
    "db: form spark is neutral while stats are empty",
    statCount > 0 ||
      rows.every((row) => row.formSpark.every((value) => value === null)),
    `${statCount} stat rows`
  );

  const top = defaultSelection.rows[0];
  if (top) {
    const detail = await withDbRetry(() => queryPlayerDetail(top.id));
    check("db: detail loads the top player", detail.data?.id === top.id);
    check(
      "db: detail carries the team",
      detail.data?.team.id === top.team.id
    );
    check("db: detail meta", detail.meta.source === "postgres");

    const history = await withDbRetry(() => queryPlayerHistory(top.id));
    check("db: history loads", history.data !== null);
    check(
      "db: history is empty until the element-summary job",
      statCount > 0 ||
        (history.data?.length === 0 && history.meta.source === "none"),
      `${history.data?.length ?? "null"} rows / ${history.meta.source}`
    );
  } else {
    check("db: detail loads the top player", false, "no top row");
  }

  const missingDetail = await queryPlayerDetail(-1);
  check("db: missing detail returns null", missingDetail.data === null);
  const missingHistory = await queryPlayerHistory(-1);
  check("db: missing history returns null", missingHistory.data === null);

  console.log(
    failures === 0
      ? "\nplayers:check - all checks passed\n"
      : `\nplayers:check - ${failures} failure(s)\n`
  );
  if (failures > 0) process.exitCode = 1;
}

void main();

