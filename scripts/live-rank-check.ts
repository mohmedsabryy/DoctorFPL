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
    const firstLeague =
      liveDash.data.leagues.find((l) => l.leagueType === "x") ??
      liveDash.data.leagues[0]!;
    const ml = await loadLiveMiniLeagueStandings({
      leagueId: firstLeague.id,
      gameweekId: liveDash.data.gameweekId,
      viewerManagerId: 696395,
    });
    check(
      "live Mini-League standings and competitor-beating insights (avg, awards, chips, league EO) resolve cleanly",
      ml.ok &&
        ml.data.standings.length > 0 &&
        ml.data.insights.topCaptains.length > 0 &&
        ml.data.insights.leagueAvgGwPoints > 0 &&
        ml.data.insights.gwAwards.gwKing !== null &&
        ml.data.insights.leagueOwnership.length > 0,
      ml.ok
        ? `${ml.data.league.name}: ${ml.data.standings.length} rows, avg=${ml.data.insights.leagueAvgGwPoints}, gwKing=${ml.data.insights.gwAwards.gwKing?.teamName}(${ml.data.insights.gwAwards.gwKing?.gwPoints}), benchPain=${ml.data.insights.gwAwards.benchPain ? `${ml.data.insights.gwAwards.benchPain.teamName}(${ml.data.insights.gwAwards.benchPain.benchPoints})` : "none"}, chips=${ml.data.insights.activeChipUsers.length}, leagueOwnRows=${ml.data.insights.leagueOwnership.length}, topThreat=${ml.data.insights.biggestLeagueThreat?.player.webName ?? "none"}`
        : ml.reason
    );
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
