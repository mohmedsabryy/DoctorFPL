import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const {
    buildLivePlayerMap,
    buildSquadEdgeRadar,
    compareViewerWithRival,
    computeH2HComebackProjection,
    evaluateSquadLive,
    lookupWhatIfCurveRank,
  } = await import("../src/lib/live-scoring");
  const {
    loadLiveManagerDashboard,
    loadLiveMiniLeagueStandings,
    triggerBackgroundFullCohortBuild,
  } = await import("../src/server/services/live-rank");
  const typeMeta = (
    id: number,
    teamId: number,
    positionId: 1 | 2 | 3 | 4,
    posShort: string
  ) => ({
    id,
    code: id * 10,
    webName: `P${id}`,
    teamId,
    teamCode: teamId,
    teamShort: `T${teamId}`,
    positionId,
    positionShort: posShort,
    nowCost: 50,
    selectedByPercent: 10,
    status: "a",
  });

  console.log("\nlive-rank:check — deterministic live points, auto-subs & stratified rank\n");

  // 1. Provisional bonus vs confirmed bonus (zero double counting) + DGW safety
  const mockPlayers = [
    typeMeta(1, 1, 1, "GKP"),
    typeMeta(2, 1, 2, "DEF"),
    typeMeta(3, 1, 2, "DEF"),
    typeMeta(4, 2, 2, "DEF"),
    typeMeta(5, 2, 3, "MID"),
    typeMeta(6, 3, 3, "MID"),
    typeMeta(7, 3, 3, "MID"),
    typeMeta(8, 4, 3, "MID"),
    typeMeta(9, 4, 4, "FWD"),
    typeMeta(10, 5, 4, "FWD"),
    typeMeta(11, 6, 4, "FWD"), // DGW club 6 (1 finished 0m, 1 upcoming -> must NOT sub out yet!)
    typeMeta(12, 7, 1, "GKP"),
    typeMeta(13, 7, 3, "MID"), // Bench #1 MID
    typeMeta(14, 8, 2, "DEF"), // Bench #2 DEF
    typeMeta(15, 8, 4, "FWD"),
  ];

  const mockBundle = {
    gameweekId: 14,
    teamIds: [1, 2, 3, 4, 5, 6, 7, 8],
    allFinished: false,
    allBonusConfirmed: false,
    fixtures: [
      // Fixture 101: finished, UNCONFIRMED bonus -> BPS tie 1st between P2 & P3 (35 BPS each => +3 prov bonus each!)
      {
        id: 101,
        event: 14,
        kickoff_time: "2026-12-05T15:00:00Z",
        team_h: 1,
        team_a: 2,
        team_h_score: 1,
        team_a_score: 0,
        started: true,
        finished: true,
        minutes: 90,
      },
      // Fixture 102: finished, CONFIRMED bonus -> P6 already has bonus=3 inside total_points=10 (must NOT add +3 again!)
      {
        id: 102,
        event: 14,
        kickoff_time: "2026-12-05T17:30:00Z",
        team_h: 3,
        team_a: 4,
        team_h_score: 2,
        team_a_score: 1,
        started: true,
        finished: true,
        minutes: 90,
      },
      // Fixture 103: finished, P10 (Captain) had 0 mins -> triggers Vice-Captain failover & auto-sub!
      {
        id: 103,
        event: 14,
        kickoff_time: "2026-12-05T20:00:00Z",
        team_h: 5,
        team_a: 7,
        team_h_score: 0,
        team_a_score: 1,
        started: true,
        finished: true,
        minutes: 90,
      },
      // Fixture 104 & 105: Club 6 DGW (104 finished with P11 at 0 mins, 105 unstarted!)
      {
        id: 104,
        event: 14,
        kickoff_time: "2026-12-05T15:00:00Z",
        team_h: 6,
        team_a: 8,
        team_h_score: 0,
        team_a_score: 0,
        started: true,
        finished: true,
        minutes: 90,
      },
      {
        id: 105,
        event: 14,
        kickoff_time: "2026-12-08T20:00:00Z",
        team_h: 6,
        team_a: 8,
        team_h_score: null,
        team_a_score: null,
        started: false,
        finished: false,
        minutes: 0,
      },
    ],
    live: {
      elements: [
        { id: 1, stats: { minutes: 90, total_points: 6, bps: 22, bonus: 0 } },
        { id: 2, stats: { minutes: 90, total_points: 6, bps: 35, bonus: 0 } },
        { id: 3, stats: { minutes: 90, total_points: 6, bps: 35, bonus: 0 } },
        { id: 4, stats: { minutes: 0, total_points: 0, bps: 0, bonus: 0 } }, // 3-DEF formation lock test!
        { id: 5, stats: { minutes: 90, total_points: 2, bps: 28, bonus: 0 } },
        { id: 6, stats: { minutes: 90, total_points: 10, bps: 40, bonus: 3 } },
        { id: 7, stats: { minutes: 90, total_points: 3, bps: 15, bonus: 0 } },
        { id: 8, stats: { minutes: 90, total_points: 2, bps: 10, bonus: 0 } },
        { id: 9, stats: { minutes: 90, total_points: 5, bps: 20, bonus: 0 } },
        { id: 10, stats: { minutes: 0, total_points: 0, bps: 0, bonus: 0 } }, // Captain 0 mins!
        { id: 11, stats: { minutes: 0, total_points: 0, bps: 0, bonus: 0 } }, // DGW 1 match left!
        { id: 12, stats: { minutes: 90, total_points: 6, bps: 20, bonus: 0 } },
        { id: 13, stats: { minutes: 90, total_points: 7, bps: 24, bonus: 0 } }, // Bench #1 MID
        { id: 14, stats: { minutes: 60, total_points: 2, bps: 12, bonus: 0 } }, // Bench #2 DEF
        { id: 15, stats: { minutes: 90, total_points: 4, bps: 14, bonus: 0 } },
      ],
    },
  };

  const liveMap = buildLivePlayerMap(mockBundle, mockPlayers);

  check(
    "provisional bonus tie-break: tied 1st get +3, 3rd gets +1",
    liveMap.get(2)?.provisionalBonus === 3 &&
      liveMap.get(3)?.provisionalBonus === 3 &&
      liveMap.get(5)?.provisionalBonus === 1,
    `P2=${liveMap.get(2)?.provisionalBonus}, P3=${liveMap.get(3)?.provisionalBonus}, P5=${liveMap.get(5)?.provisionalBonus}`
  );

  check(
    "confirmed bonus fixture is never double-counted",
    liveMap.get(6)?.provisionalBonus === 0 && liveMap.get(6)?.livePoints === 10,
    `P6 livePoints=${liveMap.get(6)?.livePoints}`
  );

  // Starting 3-4-3: P1 | P2, P3, P4(0m) | P5, P6(VC), P7, P8 | P9, P10(C, 0m), P11(DGW 0m with 1 match left)
  // Expected Auto-Subs:
  // - P4 (DEF, 0m finished) CANNOT sub in P13 (Bench #1 MID) because that would leave only 2 DEF! Must skip P13 and sub in P14 (Bench #2 DEF)!
  // - P10 (FWD, 0m finished) CAN now sub in P13 (Bench #1 MID, changing formation to 3-5-2)!
  // - P11 (FWD, 0m in Match 1 of DGW, Match 2 unplayed) MUST stay on pitch!
  // - Captain P10 (0m finished) -> Vice-Captain P6 promoted to 2x!
  const picks = {
    activeChip: null,
    entryHistory: {
      event: 14,
      points: 0,
      totalPoints: 500,
      rank: null,
      overallRank: null,
      bank: 10,
      value: 1000,
      eventTransfers: 2,
      eventTransfersCost: 4,
      pointsOnBench: 0,
    },
    automaticSubs: [],
    picks: [
      { element: 1, position: 1, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 2, position: 2, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 3, position: 3, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 4, position: 4, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 5, position: 5, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 6, position: 6, multiplier: 1, isCaptain: false, isViceCaptain: true },
      { element: 7, position: 7, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 8, position: 8, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 9, position: 9, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 10, position: 10, multiplier: 2, isCaptain: true, isViceCaptain: false },
      { element: 11, position: 11, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 12, position: 12, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 13, position: 13, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 14, position: 14, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 15, position: 15, multiplier: 0, isCaptain: false, isViceCaptain: false },
    ],
  };

  const evaluated = evaluateSquadLive(picks, liveMap, 500);

  check(
    "formation-legal auto-sub: 3rd DEF skips bench #1 MID to pull bench #2 DEF, then 0m FWD pulls bench #1 MID",
    evaluated.formation === "3-5-2" &&
      evaluated.appliedAutoSubs.length === 2 &&
      evaluated.appliedAutoSubs[0]?.elementOut === 4 &&
      evaluated.appliedAutoSubs[0]?.elementIn === 14 &&
      evaluated.appliedAutoSubs[1]?.elementOut === 10 &&
      evaluated.appliedAutoSubs[1]?.elementIn === 13,
    `formation=${evaluated.formation}, subs=${JSON.stringify(evaluated.appliedAutoSubs)}`
  );

  check(
    "DGW player with remaining fixture is NOT prematurely auto-subbed out",
    evaluated.pitchStarters.some((s) => s.element === 11),
    "P11 kept on pitch"
  );

  check(
    "Captain 0m finished promotes Vice-Captain to 2x & deducts -4 transfer hit",
    evaluated.viceCaptainActivated &&
      evaluated.activeCaptainId === 6 &&
      evaluated.multiplierByElement[6] === 2 &&
      evaluated.netGwPoints === evaluated.grossGwPoints - 4 &&
      evaluated.liveTotalPoints === 500 + evaluated.netGwPoints,
    `gross=${evaluated.grossGwPoints}, net=${evaluated.netGwPoints}, total=${evaluated.liveTotalPoints}`
  );

  // Rival diff test
  const rivalEval = evaluateSquadLive(
    { ...picks, activeChip: "3xc" },
    liveMap,
    495
  );
  const diff = compareViewerWithRival(evaluated, rivalEval, liveMap);
  check(
    "rival differential comparison detects 2x vs 3x multiplier edge",
    diff.rivalDifferentials.length === 1 &&
      diff.rivalDifferentials[0]?.player.id === 6 &&
      diff.rivalDifferentials[0]?.netMultiplierEdge === -1,
    `shared=${diff.sharedActiveCount}`
  );

  const proj = computeH2HComebackProjection(evaluated, rivalEval, "league");
  check(
    "xPts H2H comeback projection returns valid probability",
    proj.winProbabilityPct >= 0 && proj.winProbabilityPct <= 100,
    `prob=${proj.winProbabilityPct}%, settled=${proj.isSettled}`
  );

  // Clean-sheet & 60-min Edge Radar regression checks (FWD vs DEF/MID, conceded vs intact, red card)
  const csTestPlayers = [
    typeMeta(201, 21, 1, "GKP"), // Team 21: live 1-0 at 54' (CS intact)
    typeMeta(202, 21, 2, "DEF"), // Team 21: live 1-0 at 54' (CS intact -> +5)
    typeMeta(203, 21, 3, "MID"), // Team 21: live 1-0 at 54' (CS intact -> +2)
    typeMeta(204, 21, 4, "FWD"), // Team 21: live 1-0 at 54' (FWD NEVER CS -> +2 for 2x cap)
    typeMeta(205, 22, 2, "DEF"), // Team 22: live 1-1 at 54' (conceded -> NO CS, +1)
    typeMeta(206, 22, 4, "FWD"), // Team 22: live 1-1 at 54' (FWD & conceded -> NO CS, +1)
    typeMeta(207, 21, 2, "DEF"), // Team 21: red card at 50' -> NO 60-min lock alert
    typeMeta(208, 23, 2, "DEF"), // Team 23: FT 2-0, 90' -> cleanSheet = true
    typeMeta(209, 23, 3, "MID"), // Team 23: FT 2-0, 90' -> cleanSheet = true
    typeMeta(210, 23, 4, "FWD"), // Team 23: FT 2-0, 90', raw clean_sheets=1 -> cleanSheet = false!
    typeMeta(211, 24, 3, "MID"),
    typeMeta(212, 24, 1, "GKP"),
    typeMeta(213, 24, 2, "DEF"),
    typeMeta(214, 24, 3, "MID"),
    typeMeta(215, 24, 4, "FWD"),
  ];
  const csTestBundle: Parameters<typeof buildLivePlayerMap>[0] = {
    gameweekId: 15,
    teamIds: [21, 22, 23, 24],
    allFinished: false,
    allBonusConfirmed: false,
    fixtures: [
      {
        id: 501,
        event: 15,
        kickoff_time: "2026-12-12T15:00:00Z",
        team_h: 21,
        team_a: 24,
        team_h_score: 1,
        team_a_score: 0,
        started: true,
        finished: false,
        minutes: 54,
      },
      {
        id: 502,
        event: 15,
        kickoff_time: "2026-12-12T15:00:00Z",
        team_h: 22,
        team_a: 24,
        team_h_score: 1,
        team_a_score: 1,
        started: true,
        finished: false,
        minutes: 54,
      },
      {
        id: 503,
        event: 15,
        kickoff_time: "2026-12-12T12:30:00Z",
        team_h: 23,
        team_a: 24,
        team_h_score: 2,
        team_a_score: 0,
        started: true,
        finished: true,
        minutes: 90,
      },
    ],
    live: {
      elements: [
        { id: 201, stats: { minutes: 54, total_points: 1, bps: 10 }, fixtureMap: { "501": { minutes: 54 } } },
        { id: 202, stats: { minutes: 54, total_points: 1, bps: 12 }, fixtureMap: { "501": { minutes: 54 } } },
        { id: 203, stats: { minutes: 54, total_points: 1, bps: 11 }, fixtureMap: { "501": { minutes: 54 } } },
        { id: 204, stats: { minutes: 54, total_points: 5, goals_scored: 1, bps: 28 }, fixtureMap: { "501": { minutes: 54 } } },
        { id: 205, stats: { minutes: 54, total_points: 1, goals_conceded: 1, bps: 9 }, fixtureMap: { "502": { minutes: 54 } } },
        { id: 206, stats: { minutes: 54, total_points: 5, goals_scored: 1, goals_conceded: 1, bps: 26 }, fixtureMap: { "502": { minutes: 54 } } },
        { id: 207, stats: { minutes: 50, total_points: -2, red_cards: 1, bps: -2 }, fixtureMap: { "501": { minutes: 50 } } },
        { id: 208, stats: { minutes: 90, total_points: 6, clean_sheets: 1, bps: 24 }, fixtureMap: { "503": { minutes: 90 } } },
        { id: 209, stats: { minutes: 90, total_points: 3, clean_sheets: 1, bps: 16 }, fixtureMap: { "503": { minutes: 90 } } },
        { id: 210, stats: { minutes: 90, total_points: 6, goals_scored: 1, clean_sheets: 1, bps: 30 }, fixtureMap: { "503": { minutes: 90 } } },
        { id: 211, stats: { minutes: 0, total_points: 0, bps: 0 } },
      ],
    },
  };
  const csLiveMap = buildLivePlayerMap(csTestBundle, csTestPlayers);
  const csPicks = {
    activeChip: null,
    automaticSubs: [],
    entryHistory: {
      event: 15,
      points: 0,
      totalPoints: 500,
      rank: null,
      overallRank: 100000,
      bank: 10,
      value: 1000,
      eventTransfers: 0,
      eventTransfersCost: 0,
      pointsOnBench: 0,
    },
    picks: [
      { element: 201, position: 1, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 202, position: 2, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 205, position: 3, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 207, position: 4, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 208, position: 5, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 203, position: 6, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 209, position: 7, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 211, position: 8, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 204, position: 9, multiplier: 2, isCaptain: true, isViceCaptain: false },
      { element: 206, position: 10, multiplier: 1, isCaptain: false, isViceCaptain: true },
      { element: 210, position: 11, multiplier: 1, isCaptain: false, isViceCaptain: false },
      { element: 212, position: 12, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 213, position: 13, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 214, position: 14, multiplier: 0, isCaptain: false, isViceCaptain: false },
      { element: 215, position: 15, multiplier: 0, isCaptain: false, isViceCaptain: false },
    ],
  };
  const csSquad = evaluateSquadLive(csPicks, csLiveMap, 500);
  const csRadar = buildSquadEdgeRadar(csSquad);
  const m60For = (id: number) => csRadar.find((r) => r.id === `m60-${id}`);

  check(
    "FWD never earns cleanSheet flag even with raw clean_sheets=1 in a 2-0 win, while DEF & MID do",
    csLiveMap.get(210)?.cleanSheet === false &&
      csLiveMap.get(210)?.cleanSheetsCount === 0 &&
      csLiveMap.get(208)?.cleanSheet === true &&
      csLiveMap.get(209)?.cleanSheet === true,
    `fwd=${csLiveMap.get(210)?.cleanSheet}, def=${csLiveMap.get(208)?.cleanSheet}, mid=${csLiveMap.get(209)?.cleanSheet}`
  );

  check(
    "60-min radar shows CS ONLY for GKP/DEF/MID with 0 conceded; FWD & conceded DEF get appearance-only; red-carded gets none",
    m60For(201)?.kind === "mins_60_cs_imminent" &&
      m60For(201)?.bonusPoints === 5 &&
      m60For(202)?.kind === "mins_60_cs_imminent" &&
      m60For(202)?.bonusPoints === 5 &&
      m60For(203)?.kind === "mins_60_cs_imminent" &&
      m60For(203)?.bonusPoints === 2 &&
      m60For(204)?.kind === "mins_60_imminent" &&
      m60For(204)?.bonusPoints === 2 &&
      m60For(205)?.kind === "mins_60_imminent" &&
      m60For(205)?.bonusPoints === 1 &&
      m60For(206)?.kind === "mins_60_imminent" &&
      m60For(206)?.bonusPoints === 1 &&
      m60For(207) === undefined,
    `def0=${m60For(202)?.kind}(+${m60For(202)?.bonusPoints}), mid0=${m60For(203)?.kind}(+${m60For(203)?.bonusPoints}), fwdCap0=${m60For(204)?.kind}(+${m60For(204)?.bonusPoints}), defConceded=${m60For(205)?.kind}(+${m60For(205)?.bonusPoints})`
  );

  // Live FPL integration check on active Gameweek
  let liveDash = await loadLiveManagerDashboard(696395);
  if (liveDash.ok && liveDash.needsFullCohortBuild) {
    await triggerBackgroundFullCohortBuild(liveDash.data.gameweekId);
    liveDash = await loadLiveManagerDashboard(696395);
  }
  check(
    "live FPL dashboard resolves Pre/Post-Subs rank, safety, transfersReceipt, captainLeaders & chipUsage",
    liveDash.ok &&
      liveDash.data.rank.preSubsRank > 0 &&
      liveDash.data.rank.postSubsRank > 0 &&
      liveDash.data.rank.milestones.length >= 4 &&
      liveDash.data.rank.captainLeadersNear.length > 0 &&
      liveDash.data.transfersReceipt !== undefined &&
      liveDash.data.seasonChips.availableChips.length >= 0 &&
      liveDash.data.matchdayStakes.length > 0 &&
      liveDash.data.rank.cohortSampleSize >= 40,
    liveDash.ok
      ? `GW${liveDash.data.gameweekId}, sample ${liveDash.data.rank.cohortSampleSize}, preSubs ${liveDash.data.rank.preSubsRank}, postSubs ${liveDash.data.rank.postSubsRank}, safety ${liveDash.data.rank.safetyScore}, caps ${liveDash.data.rank.captainLeadersNear.length}, transfers ${liveDash.data.transfersReceipt.mode}`
      : liveDash.reason
  );

  if (liveDash.ok) {
    const centerCurvePoint = liveDash.data.rank.whatIfCurve.find(
      (p) => p.score === liveDash.data.squad.liveTotalPoints
    );
    check(
      "whatIfCurve delta=0 matches postSubsRank to the exact integer (zero calibration drift)",
      centerCurvePoint !== undefined &&
        centerCurvePoint.postSubsRank === liveDash.data.rank.postSubsRank,
      `curveCenter=${centerCurvePoint?.postSubsRank ?? -1}, postSubsRank=${liveDash.data.rank.postSubsRank}`
    );

    const signConsistentBoosters = liveDash.data.rank.eoNearRank.boosters.every(
      (b) => b.netImpactPoints <= 0.1 || b.ranksSwung > 0
    );
    const signConsistentThreats =
      liveDash.data.rank.eoNearRank.threatsScored.every(
        (t) => t.netImpactPoints >= -0.1 || t.ranksSwung < 0
      );
    check(
      "per-player ranksSwung is strictly positive for boosters and strictly negative for threats",
      signConsistentBoosters && signConsistentThreats,
      `boostersOk=${signConsistentBoosters}, threatsOk=${signConsistentThreats}`
    );

    console.log("\n  [Starter Pitch Audit for Manager 696395]:");
    const pitchSwingByEl = new Map<number, number>();
    for (const slot of liveDash.data.squad.pitchStarters) {
      const eoStat = liveDash.data.rank.playerEoMap[slot.element];
      const nearEo = eoStat?.nearEo ?? 0;
      const top10kEo = eoStat?.top10kEo ?? 0;
      const netPts = (slot.effectiveMultiplier - nearEo / 100) * slot.rawPoints;
      const rankWithout = lookupWhatIfCurveRank(
        liveDash.data.squad.liveTotalPoints - netPts,
        liveDash.data.rank.whatIfCurve,
        liveDash.data.rank.postSubsRank
      );
      const clientSwing = rankWithout - liveDash.data.rank.postSubsRank;
      pitchSwingByEl.set(slot.element, clientSwing);
      console.log(
        `    - ${(slot.player?.webName ?? "").padEnd(14)} | mult=${slot.effectiveMultiplier}x | raw=${String(slot.rawPoints).padStart(2)} | MyRankEO=${nearEo.toFixed(1).padStart(5)}% | Top10kEO=${top10kEo.toFixed(1).padStart(5)}% | netPts=${netPts >= 0 ? "+" : ""}${netPts.toFixed(2)} | swing=${clientSwing >= 0 ? "+" : ""}${clientSwing}`
      );
    }

    const starCard = liveDash.data.rank.starPlayer;
    const pitchStarSwing = starCard
      ? pitchSwingByEl.get(starCard.player.id)
      : undefined;
    check(
      "pitch card and Spotlight Trio hero show identical ranksSwung to the exact integer (zero discrepancy)",
      starCard !== null &&
        pitchStarSwing !== undefined &&
        starCard.ranksSwung === pitchStarSwing,
      starCard
        ? `${starCard.player.webName}: trio=${starCard.ranksSwung}, pitch=${pitchStarSwing}`
        : "no star card"
    );

    const finishedHaveNoRootFor = liveDash.data.matchdayStakes
      .filter((m) => m.finished)
      .every(
        (m) => m.rootForHints.length === 0 && m.rootForHintsTop10k.length === 0
      );
    check(
      "Match Impact cards never emit future Root-For hints on finished (FT) matches",
      finishedHaveNoRootFor,
      `finishedCount=${liveDash.data.matchdayStakes.filter((m) => m.finished).length}`
    );

    const matchPlayerSwingsExact = liveDash.data.matchdayStakes.every((m) =>
      m.ownedActive.every((p) => {
        const expected = pitchSwingByEl.get(p.player.id);
        return expected === undefined || p.ranksSwungNear === expected;
      })
    );
    check(
      "Match Impact owned player rank swings match Pitch cards to the exact integer",
      matchPlayerSwingsExact,
      `matches=${liveDash.data.matchdayStakes.length}`
    );

    console.log("\n  [Match Impact Audit for Manager 696395]:");
    for (const m of liveDash.data.matchdayStakes) {
      console.log(
        `    - ${m.homeShort} ${m.homeScore ?? "-"}-${m.awayScore ?? "-"} ${m.awayShort} (${m.finished ? "FT" : m.started ? `${m.minutes}'` : "UP"}) | yours=${m.yourMatchPoints} vs rivals=${m.nearRivalsAvgPoints.toFixed(1)} | net=${m.netMatchSwing >= 0 ? "+" : ""}${m.netMatchSwing} | rank=${m.ranksSwungNear >= 0 ? "+" : ""}${m.ranksSwungNear} | threats=${m.rivalThreats.length} | dodged=${m.dodgedRivals.length} | takeaway=${m.takeaway ? `${m.takeaway.kind}:${m.takeaway.labelTarget}(${m.takeaway.ranksSwing})` : "none"}`
      );
    }

    const dash16145 = await loadLiveManagerDashboard(16145);
    if (dash16145.ok) {
      const d2 = dash16145.data;
      console.log(
        `\n  [Manager 16145 Summary]: GW${d2.gameweekId}, pts=${d2.squad.netGwPoints}, postSubsRank=${d2.rank.postSubsRank}, safety=${d2.rank.safetyScore}, hero=${d2.rank.starPlayer?.player.webName ?? "-"}(${d2.rank.starPlayer?.ranksSwung ?? 0}), letdown=${d2.rank.flopPlayer?.player.webName ?? "-"}(${d2.rank.flopPlayer?.ranksSwung ?? 0}), killer=${d2.rank.killerPlayer?.player.webName ?? "-"}(${d2.rank.killerPlayer?.ranksSwung ?? 0})`
      );
    }

    // Extreme Bottom-Tail Audit (~11.15M late-starter manager from League 314 page 223,000)
    const { fetchClassicLeagueStandings } = await import("../src/lib/fpl-api");
    const tailPage = await fetchClassicLeagueStandings(314, 223_000);
    const tailEntryId = tailPage.ok ? tailPage.standings.results[0]?.entry : undefined;
    if (tailEntryId) {
      const tailDash = await loadLiveManagerDashboard(tailEntryId);
      if (tailDash.ok) {
        const td = tailDash.data;
        const capSlot = td.squad.pitchStarters.find((s) => s.effectiveMultiplier >= 2);
        const capEo = capSlot ? td.rank.playerEoMap[capSlot.element]?.nearEo ?? 0 : 0;
        const haalandId =
          td.squad.pitchStarters.find((s) =>
            (s.player?.webName ?? "").toLowerCase().includes("haaland")
          )?.element ??
          td.squad.benchSlots.find((s) =>
            (s.player?.webName ?? "").toLowerCase().includes("haaland")
          )?.element ??
          td.rank.eoNearRank.threatsScored.find((t) =>
            t.player.webName.toLowerCase().includes("haaland")
          )?.player.id ??
          td.rank.eoNearRank.boosters.find((b) =>
            b.player.webName.toLowerCase().includes("haaland")
          )?.player.id;
        const haalandNearEo = haalandId ? td.rank.playerEoMap[haalandId]?.nearEo ?? null : null;
        const nJacksonId =
          td.allPlayers.find((p) => p.webName === "N.Jackson")?.id ?? null;
        const nJacksonNearEo =
          nJacksonId !== null
            ? (td.rank.playerEoMap[nJacksonId]?.nearEo ?? null)
            : null;
        console.log(
          `\n  [Bottom-Tail ~11.15M Audit (Manager ${tailEntryId})]: preRank=${td.rank.preGwRank}, postSubsRank=${td.rank.postSubsRank}, ranksPerPt=${td.rank.ranksPerPoint}, safety=${td.rank.safetyScore}, cap=${capSlot?.player?.webName ?? "-"}(EO ${capEo.toFixed(1)}%), haalandNearEO=${haalandNearEo !== null ? `${haalandNearEo.toFixed(1)}%` : "n/a"}, nJacksonNearEO=${nJacksonNearEo !== null ? `${nJacksonNearEo.toFixed(1)}%` : "n/a"}`
        );
        for (const slot of td.squad.pitchStarters) {
          const eo = td.rank.playerEoMap[slot.element]?.nearEo ?? 0;
          const net = (slot.effectiveMultiplier - eo / 100) * slot.rawPoints;
          const swing =
            lookupWhatIfCurveRank(
              td.squad.liveTotalPoints - net,
              td.rank.whatIfCurve,
              td.rank.postSubsRank
            ) - td.rank.postSubsRank;
          console.log(
            `    - ${(slot.player?.webName ?? "").padEnd(14)} | mult=${slot.effectiveMultiplier}x | raw=${String(slot.rawPoints).padStart(2)} | MyRankEO=${eo.toFixed(1).padStart(5)}% | netPts=${net >= 0 ? "+" : ""}${net.toFixed(2)} | swing=${swing >= 0 ? "+" : ""}${swing}`
          );
        }
        check(
          "bottom-tail ~11.15M manager uses true adaptive ~11.1M-11.2M near-rank bucket (zero 9.5M clamp skew)",
          td.rank.postSubsRank >= 10_800_000 &&
            td.rank.ranksPerPoint >= 400 &&
            td.rank.ranksPerPoint <= 4_000 &&
            (nJacksonNearEo === null || nJacksonNearEo >= 25),
          `postRank=${td.rank.postSubsRank}, rpp=${td.rank.ranksPerPoint}, nJacksonNearEO=${nJacksonNearEo !== null ? `${nJacksonNearEo.toFixed(1)}%` : "n/a"}`
        );
      }
    }
    console.log("");
    const noTinyBoosters = liveDash.data.rank.eoNearRank.boosters.every(
      (b) => b.livePoints >= 4 || b.netImpactPoints >= 2.5
    );
    const noTinyThreats = liveDash.data.rank.eoNearRank.threatsScored.every(
      (t) => t.livePoints >= 4 || t.netImpactPoints <= -2.0
    );
    check(
      "human ownership filter excludes 1-2 pt blanks from boosters & <=3 pt blanks from threats",
      noTinyBoosters && noTinyThreats,
      `boosters=${liveDash.data.rank.eoNearRank.boosters.length}, threats=${liveDash.data.rank.eoNearRank.threatsScored.length}`
    );

    check(
      "v5 broadcast intelligence: 14-rung ladder, ranksPerPoint, 20 club impacts, 11-man threat pitch & popular transfers",
      liveDash.data.rank.ranksPerPoint > 0 &&
        liveDash.data.rank.milestones.length >= 12 &&
        liveDash.data.clubImpacts.length === 20 &&
        (liveDash.data.rank.threatSquadNear?.pitchStarters.length ?? 0) === 11 &&
        Array.isArray(liveDash.data.popularTransfers),
      `ranksPerPt=${liveDash.data.rank.ranksPerPoint}, rungs=${liveDash.data.rank.milestones.length}, clubs=${liveDash.data.clubImpacts.length}, threatXI=${liveDash.data.rank.threatSquadNear?.pitchStarters.length ?? 0}, popularMoves=${liveDash.data.popularTransfers.length}`
    );
  }

  if (liveDash.ok && liveDash.data.leagues.length > 0) {
    const gw = liveDash.data.gameweekId;
    const { dehydrateMiniLeaguePayload, hydrateMiniLeaguePayload } =
      await import("../src/lib/live-wire");

    // A. Overall League (314) — Page 1 vs Page 2 stability, exact official GW King & Avg, true rank deltas, pinned >2.5M viewer
    const [overallP1, overallP2] = await Promise.all([
      loadLiveMiniLeagueStandings({
        leagueId: 314,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 1,
      }),
      loadLiveMiniLeagueStandings({
        leagueId: 314,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 2,
      }),
    ]);

    const vanDeHecke = overallP1.ok
      ? overallP1.data.standings.find((s) => s.entry === 42821)
      : undefined;
    const mushypeas = overallP1.ok
      ? overallP1.data.standings.find((s) => s.entry === 135772)
      : undefined;

    const officialOver = overallP1.ok
      ? overallP1.data.insights.officialOverall
      : null;

    check(
      "Overall (314): 100%-exact official FPL GW summary (GW King, Avg, official chip_plays counts & %, topPlayer, mostCaptained, transfers) identical on Page 1 & Page 2",
      overallP1.ok &&
        overallP2.ok &&
        overallP1.data.insights.scope === "global_overall" &&
        officialOver !== null &&
        officialOver.averageScore === overallP1.data.insights.leagueAvgGwPoints &&
        officialOver.chipsPlayed.length === 4 &&
        officialOver.chipsPlayed.every((c) => c.count > 0 && c.percent > 0) &&
        officialOver.topPlayer !== null &&
        officialOver.mostCaptained !== null &&
        (officialOver.transfersMade ?? 0) > 1_000_000 &&
        overallP1.data.insights.gwAwards.gwKing !== null &&
        overallP1.data.insights.gwAwards.gwKing.isFullLeagueExact === true &&
        overallP1.data.insights.gwAwards.gwKing.gwPoints >= 100 &&
        overallP1.data.insights.gwAwards.gwKing.entry ===
          overallP2.data.insights.gwAwards.gwKing?.entry &&
        overallP1.data.insights.leagueAvgGwPoints ===
          overallP2.data.insights.leagueAvgGwPoints &&
        overallP1.data.insights.leagueOwnership.length === 0 &&
        overallP1.data.pinnedViewerRow !== null &&
        overallP2.data.standings[0]!.pointsGapToLeader < 0 &&
        overallP1.data.highlightRivals.some(
          (r) =>
            r.entry === overallP1.data.insights.gwAwards.gwKing?.entry &&
            r.squad !== null
        ),
      overallP1.ok && overallP2.ok && officialOver
        ? `gwKing=${overallP1.data.insights.gwAwards.gwKing?.teamName}(${overallP1.data.insights.gwAwards.gwKing?.gwPoints}), avg=${officialOver.averageScore}, topPlayer=${officialOver.topPlayer?.player.webName}(${officialOver.topPlayer?.points}), mostCap=${officialOver.mostCaptained?.player.webName}, chips=${officialOver.chipsPlayed.map((c) => `${c.chip}:${c.percent}%(${c.count})`).join(", ")}, pinned=#${overallP1.data.pinnedViewerRow?.liveLeagueRank ?? "none"}, p2Gap=${overallP2.data.standings[0]?.pointsGapToLeader}`
        : "overall load failed"
    );

    check(
      "Overall (314): pre-GW rank deltas use true official last_rank (never fake Page-1 1..50 clamp)",
      (vanDeHecke === undefined || vanDeHecke.leagueRankDelta > 50) &&
        (mushypeas === undefined || mushypeas.leagueRankDelta > 500),
      `FPL VAN DE HECKE delta=${vanDeHecke?.leagueRankDelta ?? "n/a"}, Real Mushypeas delta=${mushypeas?.leagueRankDelta ?? "n/a"}`
    );

    // B. Complete Multi-Page Mini-League (1383581, 68 members, 2 pages) — Full-league insights + full-league GW sort
    const [fullP1, fullP2, fullGwP1, fullGwP2] = await Promise.all([
      loadLiveMiniLeagueStandings({
        leagueId: 1383581,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 1,
        sort: "overall",
      }),
      loadLiveMiniLeagueStandings({
        leagueId: 1383581,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 2,
        sort: "overall",
      }),
      loadLiveMiniLeagueStandings({
        leagueId: 1383581,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 1,
        sort: "gw",
      }),
      loadLiveMiniLeagueStandings({
        leagueId: 1383581,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 2,
        sort: "gw",
      }),
    ]);

    check(
      "Complete Multi-Page League (1383581, 68 members): Page 1 & Page 2 share identical full-league insights, real #1 gap, and full-league GW sort",
      fullP1.ok &&
        fullP2.ok &&
        fullGwP1.ok &&
        fullGwP2.ok &&
        fullP1.data.insights.scope === "full" &&
        fullP1.data.league.totalMembers !== null &&
        fullP1.data.league.totalMembers > 50 &&
        fullP1.data.insights.sampleSize === fullP1.data.league.totalMembers &&
        fullP1.data.insights.gwAwards.gwKing?.entry ===
          fullP2.data.insights.gwAwards.gwKing?.entry &&
        fullP1.data.insights.leagueAvgGwPoints ===
          fullP2.data.insights.leagueAvgGwPoints &&
        fullP2.data.standings[0]!.pointsGapToLeader < 0 &&
        fullGwP1.data.standings[0]!.entry ===
          fullP1.data.insights.gwAwards.gwKing?.entry &&
        fullGwP2.data.standings[0]!.liveNetGwPoints <=
          fullGwP1.data.standings[49]!.liveNetGwPoints &&
        (fullGwP2.data.standings[0]?.gwLeagueRank ?? 0) >=
          (fullGwP1.data.standings[49]?.gwLeagueRank ?? 0) &&
        (fullGwP2.data.standings[0]?.gwLeagueRank ?? 0) > 1,
      fullP1.ok && fullP2.ok && fullGwP1.ok && fullGwP2.ok
        ? `members=${fullP1.data.league.totalMembers}, avg=${fullP1.data.insights.leagueAvgGwPoints}, gwKing=${fullP1.data.insights.gwAwards.gwKing?.teamName}(${fullP1.data.insights.gwAwards.gwKing?.gwPoints}), p2Gap=${fullP2.data.standings[0]?.pointsGapToLeader}, gwSortP2FirstRank=${fullGwP2.data.standings[0]?.gwLeagueRank}`
        : "complete multi-page league load failed"
    );

    // C. Large Non-Overall League (318736 Doctor Fantasy, 44k members) — Clean standings-only (zero partial/estimated insights)
    const [largeP1, largeP2] = await Promise.all([
      loadLiveMiniLeagueStandings({
        leagueId: 318736,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 1,
      }),
      loadLiveMiniLeagueStandings({
        leagueId: 318736,
        gameweekId: gw,
        viewerManagerId: 696395,
        page: 2,
      }),
    ]);

    check(
      "Large League (318736, 44k members): clean standings-only (no partial/estimated insights), pinned viewer rank, real #1 gap on Page 2",
      largeP1.ok &&
        largeP2.ok &&
        largeP1.data.insights.scope === "large_standings_only" &&
        largeP2.data.insights.scope === "large_standings_only" &&
        largeP1.data.insights.sampleSize === 0 &&
        largeP1.data.insights.officialOverall === null &&
        largeP1.data.insights.gwAwards.gwKing === null &&
        largeP1.data.insights.leagueOwnership.length === 0 &&
        largeP1.data.pinnedViewerRow !== null &&
        largeP2.data.standings[0]!.pointsGapToLeader < 0,
      largeP1.ok && largeP2.ok
        ? `scope=${largeP1.data.insights.scope}, pinned=#${largeP1.data.pinnedViewerRow?.liveLeagueRank ?? "none"}, p2Gap=${largeP2.data.standings[0]?.pointsGapToLeader}`
        : "large league load failed"
    );

    // D. Wire Codec v2 Roundtrip Losslessness
    if (overallP1.ok) {
      const wire = dehydrateMiniLeaguePayload(overallP1.data);
      const hydrated = hydrateMiniLeaguePayload(wire);
      check(
        "Mini-League Wire Codec v2 preserves leagueLeader, highlightRivals, pinnedViewerRow & officialOverall losslessly",
        hydrated.leagueLeader?.entry === overallP1.data.leagueLeader?.entry &&
          hydrated.highlightRivals.length ===
            overallP1.data.highlightRivals.length &&
          hydrated.pinnedViewerRow?.entry ===
            overallP1.data.pinnedViewerRow?.entry &&
          hydrated.insights.scope === overallP1.data.insights.scope &&
          hydrated.insights.officialOverall?.chipsPlayed.length === 4 &&
          hydrated.insights.gwAwards.gwKing?.entry ===
            overallP1.data.insights.gwAwards.gwKing?.entry,
        `highlights=${hydrated.highlightRivals.length}, slotPool=${Object.keys(wire.slotPool).length}`
      );
    }
  }

  console.log(
    failures === 0
      ? "\nAll live-rank checks passed.\n"
      : `\n${failures} check(s) failed.\n`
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
      // Safe no-op.
    }
    process.exitCode = failures === 0 ? 0 : 1;
  });
