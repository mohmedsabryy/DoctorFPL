import "dotenv/config";
import {
  allocateThreeWayPercentages,
  buildExpectedClubRowsForGw,
  buildExpectedPlayerRowsForGw,
  combineAtLeastOneProb,
  computeGoalOrAssistProb,
  DIFFERENTIAL_OWNERSHIP_CAP,
  estimateModelAssistProb,
  filterAndSortExpectedPlayers,
  isPlayerLikelyStarter,
  resolveDefaultExpectedGameweek,
  selectDifferentialPicks,
  selectVisibleExpectedGameweeks,
  type ExpectedPlayerInput,
} from "../src/lib/expected-data-engine";
import { evaluateDixonColesSummary } from "../src/lib/odds-math";
import { prisma } from "../src/lib/prisma";
import { queryExpectedDataDataset } from "../src/server/services/expected-data";
import type {
  ExpectedDataRawFixture,
  ExpectedGameweekOption,
  ExpectedTeamRef,
} from "../src/lib/expected-data-types";

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  console.log("\n=== Expected Data Verification Suite ===\n");

  // 1. Pure Math Invariants (Dixon-Coles 2+ Goals, Scoreline, 1X2 Rounding)
  const dc = evaluateDixonColesSummary(2.15, 0.72);
  check(
    "Dixon-Coles 1X2 sums to 1.000",
    Math.abs(dc.homeWinProb + dc.drawProb + dc.awayWinProb - 1) < 1e-6
  );
  check(
    "Dixon-Coles homeScore2PlusProb in valid range (0.55..0.72 for λ=2.15)",
    dc.homeScore2PlusProb > 0.55 && dc.homeScore2PlusProb < 0.72,
    `got ${dc.homeScore2PlusProb.toFixed(4)}`
  );
  check(
    "Dixon-Coles homeConcede2PlusProb equals awayScore2PlusProb",
    Math.abs(dc.homeConcede2PlusProb - dc.awayScore2PlusProb) < 1e-9
  );
  check(
    "Dixon-Coles mostLikelyScore has positive probability & sensible score",
    dc.mostLikelyScore.prob > 0.08 &&
      dc.mostLikelyScore.home >= dc.mostLikelyScore.away
  );

  const [hPct, dPct, aPct] = allocateThreeWayPercentages(0.3333, 0.3333, 0.3334);
  check(
    "Largest-remainder 3-way rounding always sums to exactly 100",
    hPct + dPct + aPct === 100,
    `got ${hPct}+${dPct}+${aPct}`
  );

  // 2. DGW Probability Aggregation
  const dgwCs = combineAtLeastOneProb([0.4, 0.3]);
  check(
    "DGW atLeastOneCleanSheet matches 1 - (0.6 * 0.7) = 0.58",
    Math.abs(dgwCs - 0.58) < 1e-4,
    `got ${dgwCs}`
  );

  const mockTeams = new Map<number, ExpectedTeamRef>([
    [1, { id: 1, code: 3, name: "Arsenal", nameAr: "أرسنال", shortName: "ARS", shortNameAr: "أرسنال" }],
    [2, { id: 2, code: 1, name: "Opponent A", nameAr: null, shortName: "OPA", shortNameAr: null }],
    [3, { id: 3, code: 2, name: "Opponent B", nameAr: null, shortName: "OPB", shortNameAr: null }],
  ]);
  const mockDgwFixtures: ExpectedDataRawFixture[] = [
    {
      fixtureId: 9001,
      gameweekId: 25,
      kickoffTime: "2027-02-14T15:00:00Z",
      homeTeamId: 1,
      awayTeamId: 2,
      homeDifficulty: 2,
      awayDifficulty: 5,
      homeWinProb: 0.65,
      drawProb: 0.2,
      awayWinProb: 0.15,
      over25Prob: 0.55,
      bttsProb: 0.42,
      homeExpectedGoals: 2.0,
      awayExpectedGoals: 0.8,
      homeCleanSheetProb: 0.45,
      awayCleanSheetProb: 0.14,
      bookmakersCount: 20,
      hasPinnacle: true,
      playerProps: {},
    },
    {
      fixtureId: 9002,
      gameweekId: 25,
      kickoffTime: "2027-02-17T20:00:00Z",
      homeTeamId: 3,
      awayTeamId: 1,
      homeDifficulty: 4,
      awayDifficulty: 2,
      homeWinProb: 0.25,
      drawProb: 0.25,
      awayWinProb: 0.5,
      over25Prob: 0.52,
      bttsProb: 0.46,
      homeExpectedGoals: 1.0,
      awayExpectedGoals: 1.6,
      homeCleanSheetProb: 0.2,
      awayCleanSheetProb: 0.38,
      bookmakersCount: 20,
      hasPinnacle: true,
      playerProps: {},
    },
  ];
  const dgwClubs = buildExpectedClubRowsForGw(mockDgwFixtures, mockTeams, 25);
  const arsDgw = dgwClubs.find((c) => c.team.id === 1);
  check(
    "DGW club row aggregates 2 fixtures with summed xG (3.60) & combined CS (65.9%)",
    Boolean(
      arsDgw &&
        arsDgw.isDouble &&
        Math.abs(arsDgw.expectedGoals - 3.6) < 0.01 &&
        Math.abs(arsDgw.cleanSheetProb - (1 - 0.55 * 0.62)) < 0.002
    ),
    arsDgw ? `xG=${arsDgw.expectedGoals}, cs=${arsDgw.cleanSheetProb}` : "missing"
  );

  // 3. Player Goal/Assist Combined Probability
  const retProb = computeGoalOrAssistProb(0.4, 0.25);
  check(
    "Goal-or-Assist combined prob matches 1 - (0.6 * 0.75) = 0.55",
    Math.abs(retProb - 0.55) < 1e-4,
    `got ${retProb}`
  );
  const estA = estimateModelAssistProb({
    xaPer90: 0.3,
    teamExpectedGoals: 1.9,
    positionShort: "MID",
  });
  check(
    "Model assist fallback produces bounded positive probability for creators",
    estA !== null && estA > 0.15 && estA < 0.45,
    `got ${estA}`
  );
  check(
    "Model assist fallback returns null for GKP",
    estimateModelAssistProb({
      xaPer90: 0.1,
      teamExpectedGoals: 1.5,
      positionShort: "GKP",
    }) === null
  );

  // 3b. Multi-Day Full-GW Retention & Sparse Future GW Filtering
  const mockGwMidDay2: ExpectedGameweekOption[] = [
    {
      id: 18,
      name: "Gameweek 18",
      deadlineTime: "2026-12-29T18:00:00.000Z",
      isCurrent: true,
      isNext: false,
      fixtureCount: 10,
      unfinishedFixtureCount: 7, // Day 1 finished (3), Day 2 pending (7)
      totalScheduledFixtures: 10,
      hasPlayerProps: true,
      playerPropsCount: 200,
    },
    {
      id: 19,
      name: "Gameweek 19",
      deadlineTime: "2027-01-01T18:30:00.000Z",
      isCurrent: false,
      isNext: true,
      fixtureCount: 1, // Sparse early single-match odds
      unfinishedFixtureCount: 10,
      totalScheduledFixtures: 10,
      hasPlayerProps: false,
      playerPropsCount: 0,
    },
  ];
  const visMidDay2 = selectVisibleExpectedGameweeks(mockGwMidDay2);
  const defMidDay2 = resolveDefaultExpectedGameweek(
    visMidDay2,
    Date.parse("2026-12-30T10:00:00.000Z")
  );
  check(
    "Mid-GW Day 2 keeps full 10-fixture GW18 as default and hides sparse 1/10 GW19",
    visMidDay2.map((g) => g.id).join(",") === "18" &&
      defMidDay2?.id === 18 &&
      defMidDay2?.fixtureCount === 10,
    `visible=${visMidDay2.map((g) => g.id).join(",")}, default=${defMidDay2?.id}`
  );

  const mockGwAllMatchesEnded: ExpectedGameweekOption[] = [
    {
      id: 18,
      name: "Gameweek 18",
      deadlineTime: "2026-12-29T18:00:00.000Z",
      isCurrent: true,
      isNext: false,
      fixtureCount: 10,
      unfinishedFixtureCount: 0, // All 10 matches finished, GW not yet marked finished
      totalScheduledFixtures: 10,
      hasPlayerProps: true,
      playerPropsCount: 200,
    },
    {
      id: 19,
      name: "Gameweek 19",
      deadlineTime: "2027-01-01T18:30:00.000Z",
      isCurrent: false,
      isNext: true,
      fixtureCount: 10,
      unfinishedFixtureCount: 10,
      totalScheduledFixtures: 10,
      hasPlayerProps: true,
      playerPropsCount: 190,
    },
  ];
  const visEnd = selectVisibleExpectedGameweeks(mockGwAllMatchesEnded);
  const defEnd = resolveDefaultExpectedGameweek(
    visEnd,
    Date.parse("2026-12-30T23:00:00.000Z")
  );
  check(
    "End-of-GW hides finished GW18 from upcoming switcher and defaults to GW19",
    visEnd.map((g) => g.id).join(",") === "19" && defEnd?.id === 19,
    `visible=${visEnd.map((g) => g.id).join(",")}, default=${defEnd?.id}`
  );

  // 3c. Bench Sub Filtering Across Non-nextGwId Gameweeks (Nmecha Regression Test)
  const benchSubInput: ExpectedPlayerInput = {
    id: 347,
    code: 1001,
    webName: "Nmecha",
    webNameAr: "نميتشا",
    teamId: 1,
    positionId: 4,
    positionShort: "FWD",
    nowCost: 52,
    selectedByPercent: 0.3,
    status: "a",
    chanceOfPlaying: 100,
    penaltiesOrder: null,
    xaPer90: 0.08,
    seasonMinutes: 297,
    seasonStarts: 1,
    nextGwId: 19,
    nextGwXpts: 1.4,
    nextGwExpectedMins: 19,
    modelExpectedMinsPerMatch: 19,
    modelStartPct: 12,
  };
  const nailedDiffInput: ExpectedPlayerInput = {
    id: 26,
    code: 1002,
    webName: "Havertz",
    webNameAr: "هافيرتز",
    teamId: 1,
    positionId: 4,
    positionShort: "FWD",
    nowCost: 78,
    selectedByPercent: 9.1,
    status: "a",
    chanceOfPlaying: 100,
    penaltiesOrder: null,
    xaPer90: 0.22,
    seasonMinutes: 1308,
    seasonStarts: 16,
    nextGwId: 19,
    nextGwXpts: 6.5,
    nextGwExpectedMins: 75,
    modelExpectedMinsPerMatch: 75,
    modelStartPct: 88,
  };
  check(
    "Bench sub (19 xMins, 12% start%) is NOT classified as likely starter",
    !isPlayerLikelyStarter(benchSubInput) && isPlayerLikelyStarter(nailedDiffInput)
  );
  const crossGwFixtures: ExpectedDataRawFixture[] = [
    {
      ...mockDgwFixtures[0]!,
      gameweekId: 20, // Deliberately != nextGwId (19)
      playerProps: {
        347: {
          anytimeGoalProb: 0.38,
          anytimeAssistProb: null,
          impliedXgGivenStart: 0.48,
          impliedXaGivenStart: null,
          bookmakersCount: 5,
        },
        26: {
          anytimeGoalProb: 0.35,
          anytimeAssistProb: null,
          impliedXgGivenStart: 0.43,
          impliedXaGivenStart: null,
          bookmakersCount: 5,
        },
      },
    },
  ];
  const crossGwPlayers = buildExpectedPlayerRowsForGw(
    crossGwFixtures,
    mockTeams,
    new Map([
      [347, benchSubInput],
      [26, nailedDiffInput],
    ]),
    20
  );
  const crossGwDiffs = selectDifferentialPicks(crossGwPlayers, 5);
  check(
    "Cross-GW (gwId !== nextGwId) differentials strictly exclude bench sub Nmecha and pick nailed starter Havertz",
    crossGwDiffs.length === 1 && crossGwDiffs[0]?.playerId === 26,
    `picked=${crossGwDiffs.map((p) => p.webName).join(",")}`
  );

  const mockBgwAndLegacyPartial: ExpectedGameweekOption[] = [
    {
      id: 17,
      name: "Gameweek 17",
      deadlineTime: "2026-12-26T11:00:00.000Z",
      isCurrent: true,
      isNext: false,
      fixtureCount: 3, // Legacy partial completed GW
      unfinishedFixtureCount: 0,
      totalScheduledFixtures: 10,
      hasPlayerProps: true,
      playerPropsCount: 136,
    },
    {
      id: 18,
      name: "Gameweek 18",
      deadlineTime: "2026-12-29T18:00:00.000Z",
      isCurrent: false,
      isNext: true,
      fixtureCount: 4, // 4-match Blank Gameweek (4/4 = 100% coverage)
      unfinishedFixtureCount: 4,
      totalScheduledFixtures: 4,
      hasPlayerProps: true,
      playerPropsCount: 80,
    },
  ];
  const visBgw = selectVisibleExpectedGameweeks(mockBgwAndLegacyPartial);
  check(
    "Suppresses legacy partial finished GW (3/10) while preserving complete 4/4 Blank GW",
    visBgw.map((g) => g.id).join(",") === "18",
    `visible=${visBgw.map((g) => g.id).join(",")}`
  );

  // 4. Live Postgres Dataset Integrity
  const liveRes = await queryExpectedDataDataset();
  const ds = liveRes.data;
  check(
    "Live Expected Data dataset loads cleanly from cached Postgres snapshot",
    ds !== null && ds.gameweeks.length >= 1,
    ds ? `gws=${ds.gameweeks.map((g) => g.id).join(",")}` : "null dataset"
  );

  if (ds) {
    const activeGw = ds.defaultGameweekId;
    const clubs = ds.clubsByGw[activeGw] ?? [];
    const matches = ds.matchesByGw[activeGw] ?? [];
    const diffs = ds.differentialsByGw[activeGw] ?? [];

    check(
      `Active GW ${activeGw} has club rows (${clubs.length})`,
      clubs.length >= 10
    );
    check(
      `Active GW ${activeGw} has match cards (${matches.length}) with 100%-summing 1X2`,
      matches.length >= 5 &&
        matches.every((m) => m.homeWinPct + m.drawPct + m.awayWinPct === 100)
    );
    check(
      `Active GW ${activeGw} club clean sheets are strictly sorted descending`,
      clubs.every(
        (c, idx) => idx === 0 || clubs[idx - 1]!.cleanSheetProb >= c.cleanSheetProb
      )
    );

    const propsGw = ds.playerPropsGameweekId;
    if (propsGw !== null) {
      const propPlayers = ds.playersByGw[propsGw] ?? [];
      const propDiffs = ds.differentialsByGw[propsGw] ?? [];

      check(
        `Player props GW ${propsGw} has players (${propPlayers.length}) with valid Goal & Return probabilities`,
        propPlayers.length >= 100 &&
          propPlayers.every(
            (p) =>
              p.anytimeGoalProb > 0 &&
              p.anytimeGoalProb <= 0.95 &&
              p.goalOrAssistProb >= p.anytimeGoalProb
          )
      );
      check(
        `Differentials strip selects strictly likely starters under ${DIFFERENTIAL_OWNERSHIP_CAP}% ownership (${propDiffs.length} picks)`,
        propDiffs.length >= 3 &&
          propDiffs.every(
            (p) =>
              p.selectedByPercent < DIFFERENTIAL_OWNERSHIP_CAP &&
              p.isLikelyStarter &&
              (p.xPts === null || p.xPts >= 2.5)
          )
      );

      const recomputedDiffs = selectDifferentialPicks(propPlayers, 5);
      check(
        "Differentials selection is 100% deterministic & sorted by anytimeGoalProb",
        recomputedDiffs.length === propDiffs.length &&
          recomputedDiffs.every(
            (d, i) =>
              d.playerId === propDiffs[i]!.playerId &&
              (i === 0 ||
                recomputedDiffs[i - 1]!.anytimeGoalProb >= d.anytimeGoalProb)
          )
      );

      const fwdFiltered = filterAndSortExpectedPlayers(propPlayers, {
        search: "",
        position: "FWD",
        teamId: null,
        differentialsOnly: false,
        availableOnly: true,
        sort: "xPts",
      });
      check(
        "Player filter + xPts sort works cleanly",
        fwdFiltered.length > 0 &&
          fwdFiltered.every((p) => p.positionShort === "FWD") &&
          fwdFiltered.every(
            (p, idx) =>
              idx === 0 || (fwdFiltered[idx - 1]!.xPts ?? -1) >= (p.xPts ?? -1)
          )
      );

      console.log(
        `\n  Snapshot preview (GW ${propsGw}):\n` +
          `   • Top CS: ${clubs[0]?.team.shortName} (${Math.round((clubs[0]?.cleanSheetProb ?? 0) * 100)}%)\n` +
          `   • Top Scorer: ${propPlayers[0]?.webName} (${Math.round((propPlayers[0]?.anytimeGoalProb ?? 0) * 100)}%)\n` +
          `   • Top Differentials (<10%): ${propDiffs
            .map(
              (d) =>
                `${d.webName} (${Math.round(d.anytimeGoalProb * 100)}%, ${d.selectedByPercent.toFixed(1)}% own)`
            )
            .join(" | ")}\n`
      );
    } else {
      console.log(`  INFO  No player props synced in active snapshot yet (GW ${activeGw}, diffs=${diffs.length})`);
    }

    // 5. Latest Finished Gameweek Recap Integrity
    const recap = ds.latestRecap;
    check(
      `Latest finished GW Recap loads cleanly (${recap ? `GW ${recap.gameweekId}` : "null"})`,
      recap !== null &&
        recap.mostPoints !== null &&
        recap.mostXg !== null &&
        recap.mostXa !== null &&
        recap.bestAttack !== null &&
        recap.bestDefence !== null &&
        recap.clubs.length >= 10
    );
    if (recap) {
      console.log(
        `  GW ${recap.gameweekId} Recap preview:\n` +
          `   • Most Points: ${recap.mostPoints?.webName} (${recap.mostPoints?.value})\n` +
          `   • Most Captained: ${recap.mostCaptained?.webName ?? "-"} (${recap.mostCaptained?.value ?? "-"}, ${recap.mostCaptained?.pct ?? "-"}%) | Most Bought: ${recap.mostBought?.webName ?? "-"} (+${recap.mostBought?.value ?? "-"})\n` +
          `   • Most xG: ${recap.mostXg?.webName} (${recap.mostXg?.value}) | Most xA: ${recap.mostXa?.webName} (${recap.mostXa?.value})\n` +
          `   • Best Attack (xG): ${recap.bestAttack?.team.shortName} (${recap.bestAttack?.value}) | Best Defence (xGC): ${recap.bestDefence?.team.shortName} (${recap.bestDefence?.value})\n` +
          `   • Over: ${recap.xgOverperformer?.webName} (+${recap.xgOverperformer?.value}) | Under: ${recap.xgUnderperformer?.webName} (${recap.xgUnderperformer?.value})\n`
      );
    }
  }

  await prisma.$disconnect();
  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
