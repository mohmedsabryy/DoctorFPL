import assert from "node:assert/strict";
import {
  classifyInjuryCategory,
  computeLeagueCutoffSummary,
  computePlayerDisciplinaryProfile,
  isDepartedOrLoanedNews,
  resolveExpectedReturnEstimate,
} from "../src/lib/injuries-engine";
import { loadInjuriesBoard } from "../src/server/services/injuries";

async function main() {
  // 1. Official PL 5-yellow tightrope before club Match 19
  const fourBefore19 = computePlayerDisciplinaryProfile({
    yellowCards: 4,
    redCards: 0,
    status: "a",
    minutes: 1080,
    teamFinishedFixtures: 14,
  });
  assert.equal(fourBefore19.activeThreshold, 5);
  assert.equal(fourBefore19.activeCutoffMatch, 19);
  assert.equal(fourBefore19.matchesUntilReset, 5);
  assert.equal(fourBefore19.cardsRemainingToBan, 1);
  assert.equal(fourBefore19.nextBanLength, 1);
  assert.equal(fourBefore19.riskTier, "one_away");
  assert.equal(fourBefore19.yellowsPer90, 0.33);

  // 2. Player who already served 5-yellow ban before Match 19 rolls cleanly to 10-card threshold
  const fiveServed = computePlayerDisciplinaryProfile({
    yellowCards: 5,
    redCards: 0,
    status: "a",
    minutes: 1000,
    teamFinishedFixtures: 14,
  });
  assert.equal(fiveServed.activeThreshold, 10);
  assert.equal(fiveServed.activeCutoffMatch, 32);
  assert.equal(fiveServed.cardsRemainingToBan, 5);
  assert.equal(fiveServed.alreadyServed5YellowBan, true);
  assert.equal(fiveServed.riskTier, "past_threshold");

  // 3. After club Match 19, 4 yellow cards are no longer 1-away from ban
  const fourAfter19 = computePlayerDisciplinaryProfile({
    yellowCards: 4,
    redCards: 0,
    status: "a",
    minutes: 1620,
    teamFinishedFixtures: 19,
  });
  assert.equal(fourAfter19.activeThreshold, 10);
  assert.equal(fourAfter19.cardsRemainingToBan, 6);
  assert.equal(fourAfter19.riskTier, "watch");

  // 4. 9 yellow cards before Match 32 -> 1 away from 2-match ban
  const nineBefore32 = computePlayerDisciplinaryProfile({
    yellowCards: 9,
    redCards: 0,
    status: "a",
    minutes: 2100,
    teamFinishedFixtures: 28,
  });
  assert.equal(nineBefore32.activeThreshold, 10);
  assert.equal(nineBefore32.nextBanLength, 2);
  assert.equal(nineBefore32.matchesUntilReset, 4);
  assert.equal(nineBefore32.riskTier, "one_away");

  // 5. 14 yellow cards after Match 32 -> 1 away from 3-match ban
  const fourteenLate = computePlayerDisciplinaryProfile({
    yellowCards: 14,
    redCards: 1,
    status: "a",
    minutes: 2800,
    teamFinishedFixtures: 34,
  });
  assert.equal(fourteenLate.activeThreshold, 15);
  assert.equal(fourteenLate.nextBanLength, 3);
  assert.equal(fourteenLate.riskTier, "one_away");

  // 6. Status & departed classification
  assert.equal(classifyInjuryCategory("i", 0), "injured");
  assert.equal(classifyInjuryCategory("d", 75), "doubtful");
  assert.equal(classifyInjuryCategory("s", 0), "suspended");
  assert.equal(
    isDepartedOrLoanedNews("u", "Joined Ajax on loan for the season"),
    true
  );
  assert.equal(
    isDepartedOrLoanedNews("u", "Ineligible to face parent club"),
    false
  );

  // 7. Return date -> Expected GW & Missed Matches calculation
  const refNow = Date.parse("2026-12-10T12:00:00Z");
  const retEst = resolveExpectedReturnEstimate({
    news: "Thigh injury - Expected back 20 Dec",
    nowMs: refNow,
    nextFixtures: [
      {
        fixtureId: 1,
        gameweekId: 15,
        kickoffTime: "2026-12-12T15:00:00Z",
        opponent: { id: 1, code: 1, shortName: "ARS" },
        isHome: true,
        difficulty: 3,
      },
      {
        fixtureId: 2,
        gameweekId: 16,
        kickoffTime: "2026-12-20T16:30:00Z",
        opponent: { id: 2, code: 2, shortName: "CHE" },
        isHome: false,
        difficulty: 4,
      },
    ],
    upcomingGws: [],
  });
  assert.equal(retEst.expectedReturnGw, 16);
  assert.equal(retEst.missedMatchesEstimate, 1);

  // 8. League cutoff summary
  const cutoff = computeLeagueCutoffSummary([14, 14, 14, 15]);
  assert.equal(cutoff.leagueThreshold, 5);
  assert.equal(cutoff.leagueCutoffMatch, 19);
  assert.equal(cutoff.leagueMatchesUntilCutoff, 5);

  // 9. Live board smoke verification
  const { board } = await loadInjuriesBoard();
  assert.equal(board.teams.length, 20, "expected 20 Premier League teams");
  assert.ok(board.players.length > 500, "expected full Premier League squad pool");
  assert.ok(board.counts.flaggedCore > 0, "expected active flagged players");
  for (const p of board.players) {
    assert.ok(Number.isFinite(p.selectedByPercent), `finite own% for ${p.webName}`);
    assert.ok(Number.isFinite(p.yellowsPer90), `finite yc/90 for ${p.webName}`);
  }

  console.log(
    `injuries:check PASS — ${board.players.length} players, ${board.teams.length} clubs, flagged=${board.counts.flaggedCore}, oneAway=${board.counts.oneAway}, twoAway=${board.counts.twoAway}, reds=${board.counts.withReds}, source=${board.source}`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("injuries:check FAIL:", err);
    process.exit(1);
  });
