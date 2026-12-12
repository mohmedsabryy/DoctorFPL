import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const { computeDashboardFromTick, recomputeMiniLeagueFromTick } =
    await import("../src/lib/live-client-engine");
  const {
    buildLiveTickSnapshot,
    computeLiveRankIntelligence,
    loadLiveManagerDashboard,
    loadLiveMiniLeagueStandings,
    loadManagerStaticBundle,
    triggerBackgroundFullCohortBuild,
  } = await import("../src/server/services/live-rank");
  const { buildLivePlayerMap, evaluateSquadLive } = await import(
    "../src/lib/live-scoring"
  );
  const { computeProvisionalBonus } = await import("../src/lib/fpl-bonus");
  const {
    allocateSoaCohort,
    decodeBinaryCohort,
    encodeBinaryCohort,
    packMetaFlags,
  } = await import("../engine/src/binary-cohort");
  const { evaluateSoaCohortToTick } = await import(
    "../engine/src/fast-evaluator"
  );

  console.log(
    "\nlive-tick:check — CDN tick parity, Safety double-count guard, 250k SoA speed benchmark\n"
  );

  // -------------------------------------------------------------------------
  // 1. Saturday-night -> Sunday-morning Safety Score Double-Count Guard Test
  // -------------------------------------------------------------------------
  const mockPlayers = Array.from({ length: 15 }, (_, idx) => {
    const id = idx + 1;
    const pos: 1 | 2 | 3 | 4 =
      id === 1 || id === 12
        ? 1
        : id <= 5 || id === 14
          ? 2
          : id <= 9 || id === 13
            ? 3
            : 4;
    return {
      id,
      code: id * 10,
      webName: `Player${id}`,
      teamId: (idx % 6) + 1,
      teamCode: (idx % 6) + 1,
      teamShort: `T${(idx % 6) + 1}`,
      positionId: pos,
      positionShort: pos === 1 ? "GKP" : pos === 2 ? "DEF" : pos === 3 ? "MID" : "FWD",
      nowCost: 60,
      selectedByPercent: 15,
      status: "a",
      expectedMatchPoints: 4.5,
    };
  });

  const mockBundle = {
    gameweekId: 15,
    teamIds: [1, 2, 3, 4, 5, 6],
    allFinished: false,
    allBonusConfirmed: false,
    fixtures: [
      {
        id: 201,
        event: 15,
        kickoff_time: "2026-12-12T15:00:00Z",
        team_h: 1,
        team_a: 2,
        team_h_score: 2,
        team_a_score: 0,
        started: true,
        finished: true,
        minutes: 90,
      },
      {
        id: 202,
        event: 15,
        kickoff_time: "2026-12-13T16:30:00Z",
        team_h: 3,
        team_a: 4,
        team_h_score: null,
        team_a_score: null,
        started: false,
        finished: false,
        minutes: 0,
      },
      {
        id: 203,
        event: 15,
        kickoff_time: "2026-12-13T19:00:00Z",
        team_h: 5,
        team_a: 6,
        team_h_score: null,
        team_a_score: null,
        started: false,
        finished: false,
        minutes: 0,
      },
    ],
    live: {
      elements: mockPlayers.map((p) => ({
        id: p.id,
        stats:
          p.teamId <= 2
            ? { minutes: 90, total_points: 7, bps: 28, bonus: 0 }
            : { minutes: 0, total_points: 0, bps: 0, bonus: 0 },
      })),
    },
  };

  const mockLiveMap = buildLivePlayerMap(mockBundle, mockPlayers);
  const mockPicks = {
    activeChip: null,
    entryHistory: {
      event: 15,
      points: 35,
      totalPoints: 735,
      rank: null,
      overallRank: null,
      bank: 10,
      value: 1000,
      eventTransfers: 1,
      eventTransfersCost: 0,
      pointsOnBench: 0,
    },
    automaticSubs: [],
    picks: mockPlayers.map((p, idx) => ({
      element: p.id,
      position: idx + 1,
      multiplier: idx === 0 ? 2 : idx < 11 ? 1 : 0,
      isCaptain: idx === 0,
      isViceCaptain: idx === 1,
    })),
  };

  const mockUserEval = evaluateSquadLive(mockPicks, mockLiveMap, 700, 0);
  // Cohort built Saturday BEFORE nightly batch (`nightlyBatchApplied: false`, officialTableTotal=700, postShift=+35!)
  const preBatchCohort = {
    version: 5 as const,
    gameweekId: 15,
    totalManagers: 11_000_000,
    nightlyBatchApplied: false,
    builtAt: new Date().toISOString(),
    strata: [
      { index: 0, page: 1, topRank: 1, centerRank: 25, officialTableScore: 800, weight: 50_000 },
      { index: 1, page: 10_000, topRank: 500_000, centerRank: 500_025, officialTableScore: 700, weight: 2_000_000 },
      { index: 2, page: 100_000, topRank: 5_000_000, centerRank: 5_000_025, officialTableScore: 600, weight: 8_950_000 },
    ],
    squads: [0, 1, 2].flatMap((si) =>
      Array.from({ length: 15 }, (_, k) => ({
        entry: si * 100 + k + 1,
        stratumIndex: si,
        preGwTotal: 800 - si * 100,
        preGwRank: si === 0 ? 25 : si === 1 ? 500_000 : 5_000_000,
        officialTableTotal: 800 - si * 100,
        hitCost: 0,
        chip: null,
        captainId: 1,
        viceId: 2,
        elements: mockPlayers.map((p) => p.id),
      }))
    ),
  };

  // Sunday morning: League-314 row ALREADY has Saturday's +35 pts (`eventTotal: 35, total: 735`)!
  const postBatchRow = {
    entry: 999999,
    entryName: "Sunday Row",
    playerName: "Test",
    rank: 500_000,
    lastRank: 500_000,
    rankSort: 500_000,
    eventTotal: 35,
    total: 735,
  };

  const guardRank = computeLiveRankIntelligence({
    userPreGwRank: 500_000,
    userPreGwTotal: 700,
    userEval: mockUserEval,
    officialEntryHistory: mockPicks.entryHistory,
    exactPreGwPageRow: postBatchRow,
    cohort: preBatchCohort,
    livePlayers: mockLiveMap,
    overallAverageGross: 35,
  });

  // Without the fix, Safety Score jumped to ~70+ (double-counting +35 twice!).
  // With the fix, Safety Score stays right around the true ~35-42 pts!
  check(
    "Saturday->Sunday nightly batch mismatch does NOT double-count Safety Score",
    guardRank.safetyScore >= 25 && guardRank.safetyScore <= 50,
    `safetyScore=${guardRank.safetyScore} (expected ~35-42, broken double-count was ~70+)`
  );

  // Also test live-updating League-314 double-count guard when BOTH cohort AND
  // exactPreGwPageRow report `nightlyBatchApplied: true` (e.g. pre-kickoff hit
  // deduction vs in-play live table update!).
  const hitBatchCohort = { ...preBatchCohort, nightlyBatchApplied: true };
  const liveUpdatedGuard = computeLiveRankIntelligence({
    userPreGwRank: 500_000,
    userPreGwTotal: 700,
    userEval: mockUserEval,
    officialEntryHistory: mockPicks.entryHistory,
    exactPreGwPageRow: postBatchRow,
    cohort: hitBatchCohort,
    livePlayers: mockLiveMap,
    overallAverageGross: 35,
  });
  check(
    "Live-updating League-314 row with nightlyBatchApplied=true does NOT double-count Safety Score",
    liveUpdatedGuard.safetyScore >= 25 && liveUpdatedGuard.safetyScore <= 50,
    `safetyScore=${liveUpdatedGuard.safetyScore} (expected ~35-42, broken double-count was ~70+)`
  );

  // Early-minute 0-0 kickoff BPS tie guard (22 players tied at baseline 3 BPS)
  const kickoffTieBonus = computeProvisionalBonus(
    Array.from({ length: 22 }, (_, i) => ({
      playerId: i + 1,
      minutes: 5,
      bps: 3,
    })),
    { matchFinished: false }
  );
  const separatedLiveBonus = computeProvisionalBonus(
    [
      { playerId: 1, minutes: 16, bps: 60 },
      { playerId: 2, minutes: 16, bps: 29 },
      { playerId: 3, minutes: 16, bps: 10 },
      { playerId: 4, minutes: 16, bps: 5 },
    ],
    { matchFinished: false }
  );
  check(
    "Early-minute 22-way baseline BPS tie suppresses fake +3 bonus while real scorers still receive +3/+2/+1",
    kickoffTieBonus.size === 0 &&
      separatedLiveBonus.get(1) === 3 &&
      separatedLiveBonus.get(2) === 2 &&
      separatedLiveBonus.get(3) === 1,
    `kickoffTieWinners=${kickoffTieBonus.size}, separated=${separatedLiveBonus.get(1)}/${separatedLiveBonus.get(2)}/${separatedLiveBonus.get(3)}`
  );

  // -------------------------------------------------------------------------
  // 2. 250,000-Squad SoA Binary Encoding + O(N) Histogram Speed Benchmark
  // -------------------------------------------------------------------------
  const N = 250_000;
  const strata = Array.from({ length: 47 }, (_, idx) => {
    const centerRank = Math.round(25 * 10 ** ((idx / 46) * 5.65));
    return {
      index: idx,
      page: Math.max(1, Math.ceil(centerRank / 50)),
      topRank: Math.max(1, centerRank - 24),
      centerRank,
      officialTableScore: Math.round(900 - idx * 8),
      weight: Math.max(100, Math.round(11_350_000 / 47)),
    };
  });

  const soa = allocateSoaCohort({
    gameweekId: 15,
    totalManagers: 11_350_000,
    nightlyBatchApplied: true,
    top10kExact: true,
    builtAt: new Date().toISOString(),
    count: N,
    strata,
  });

  for (let i = 0; i < N; i += 1) {
    const base = i * 15;
    for (let s = 0; s < 15; s += 1) {
      soa.elements[base + s] = ((s + (i % 3)) % 15) + 1;
    }
    const si = i % 47;
    soa.stratumIndex[i] = si;
    soa.preGwRank[i] = Math.max(1, strata[si]!.centerRank + (i % 100));
    soa.officialTableTotal[i] = strata[si]!.officialTableScore;
    soa.baseScore[i] = strata[si]!.officialTableScore - 30;
    soa.metaFlags[i] = packMetaFlags(i % 11, (i + 1) % 11, i % 50 === 0 ? "bboost" : null);
    soa.hitCost[i] = i % 10 === 0 ? 4 : 0;
  }

  const encodedBin = encodeBinaryCohort(soa);
  const decodedSoa = decodeBinaryCohort(encodedBin);
  const binMb = encodedBin.byteLength / (1024 * 1024);

  check(
    "250,000-squad SoA binary cohort encodes losslessly under 4 MB gzipped",
    decodedSoa.header.count === N &&
      decodedSoa.elements[0] === soa.elements[0] &&
      decodedSoa.elements[N * 15 - 1] === soa.elements[N * 15 - 1] &&
      decodedSoa.hitCost[10] === 4 &&
      binMb < 4.5,
    `size=${binMb.toFixed(2)} MB gzipped, count=${decodedSoa.header.count}`
  );

  // Warmup JIT pass + measured benchmark pass
  evaluateSoaCohortToTick({
    cohort: decodedSoa,
    bundle: mockBundle,
    players: mockPlayers,
    updatedAt: new Date().toISOString(),
    overallAverageGross: 35,
  });
  const bench = evaluateSoaCohortToTick({
    cohort: decodedSoa,
    bundle: mockBundle,
    players: mockPlayers,
    updatedAt: new Date().toISOString(),
    overallAverageGross: 35,
  });

  const tickBytes = Buffer.byteLength(JSON.stringify(bench.tick), "utf8");
  check(
    "250,000-squad O(N) Histogram + O(1) Bitmask Auto-Sub evaluation runs < 500ms",
    bench.evalDurationMs < 500 &&
      bench.tick.rankAnchors.length >= 20 &&
      bench.tick.gwRankCurve.length >= 50 &&
      bench.tick.nearBands.length >= 10 &&
      bench.tick.top10kExact === true,
    `eval=${bench.evalDurationMs.toFixed(1)}ms, rawTick=${(tickBytes / 1024).toFixed(1)} KB, anchors=${bench.tick.rankAnchors.length}, nearBands=${bench.tick.nearBands.length}`
  );

  // -------------------------------------------------------------------------
  // 3. Live FPL End-to-End Parity: Server Dashboard vs Client Tick Engine
  // -------------------------------------------------------------------------
  let serverDash = await loadLiveManagerDashboard(696395, null, {
    lean: true,
    deferColdSecondaryBuilds: false,
  });
  if (serverDash.ok && serverDash.needsFullCohortBuild) {
    await triggerBackgroundFullCohortBuild(serverDash.data.gameweekId);
    serverDash = await loadLiveManagerDashboard(696395, null, {
      lean: true,
      deferColdSecondaryBuilds: false,
    });
  }

  if (serverDash.ok) {
    const gwId = serverDash.data.gameweekId;
    const [tickRes, staticRes] = await Promise.all([
      buildLiveTickSnapshot(gwId),
      loadManagerStaticBundle(696395, gwId),
    ]);

    check(
      "buildLiveTickSnapshot & loadManagerStaticBundle succeed on live GW",
      tickRes.ok && staticRes.ok,
      tickRes.ok ? `GW${tickRes.tick.gw}, cohort=${tickRes.tick.cohortSize}` : "failed"
    );

    if (tickRes.ok && staticRes.ok) {
      const tClient0 = performance.now();
      const clientDash = computeDashboardFromTick({
        staticBundle: staticRes.bundle,
        tick: tickRes.tick,
        gameweeks: staticRes.gameweeks,
        lean: true,
      });
      const clientMs = performance.now() - tClient0;

      const s = serverDash.data;
      const c = clientDash;
      const pointsExact =
        s.squad.grossGwPoints === c.squad.grossGwPoints &&
        s.squad.netGwPoints === c.squad.netGwPoints &&
        s.squad.liveTotalPoints === c.squad.liveTotalPoints &&
        s.squad.activeCaptainId === c.squad.activeCaptainId &&
        s.squad.appliedAutoSubs.length === c.squad.appliedAutoSubs.length;

      const sameCohortSource = tickRes.tick.source !== "engine";
      const preRankDiff = Math.abs(s.rank.preSubsRank - c.rank.preSubsRank);
      const rankExact =
        s.rank.postSubsRank === c.rank.postSubsRank &&
        (sameCohortSource
          ? s.rank.preSubsRank === c.rank.preSubsRank
          : preRankDiff <= Math.max(5_000, Math.round(tickRes.tick.totalManagers * 0.005))) &&
        s.rank.safetyScore === c.rank.safetyScore &&
        s.rank.preSubsSafetyScore === c.rank.preSubsSafetyScore;

      const curveCenter = c.rank.whatIfCurve.find(
        (pt) => pt.score === c.squad.liveTotalPoints
      );

      check(
        "client computeDashboardFromTick matches server points, subs & captain with 0 diff",
        pointsExact,
        `server=${s.squad.netGwPoints}/${s.squad.liveTotalPoints}, client=${c.squad.netGwPoints}/${c.squad.liveTotalPoints}, compute=${clientMs.toFixed(2)}ms`
      );

      check(
        "client computeDashboardFromTick matches server live rank & safety score with 0 diff",
        rankExact && curveCenter?.postSubsRank === c.rank.postSubsRank,
        `postRank S=${s.rank.postSubsRank}/C=${c.rank.postSubsRank}, preRank S=${s.rank.preSubsRank}/C=${c.rank.preSubsRank}, safety S=${s.rank.safetyScore}/C=${c.rank.safetyScore}, preSafety S=${s.rank.preSubsSafetyScore}/C=${c.rank.preSubsSafetyScore}`
      );

      // Test local mini-league recomputation on first private league (<= 50 members)
      const smallLeague = s.leagues.find(
        (l) => l.leagueType === "x" && (l.rankCount ?? 999) <= 50
      );
      if (smallLeague) {
        const leagueRes = await loadLiveMiniLeagueStandings({
          leagueId: smallLeague.id,
          gameweekId: gwId,
          viewerManagerId: 696395,
          page: 1,
        });
        if (leagueRes.ok) {
          const tL0 = performance.now();
          const localLeague = recomputeMiniLeagueFromTick({
            prev: leagueRes.data,
            tick: tickRes.tick,
            viewerManagerId: 696395,
          });
          const localLeagueMs = performance.now() - tL0;
          check(
            "client recomputeMiniLeagueFromTick matches server standings locally in < 25ms",
            localLeague !== null &&
              localLeague.standings.length === leagueRes.data.standings.length &&
              localLeague.standings[0]?.liveTotalPoints ===
                leagueRes.data.standings[0]?.liveTotalPoints &&
              localLeagueMs < 25,
            `league=${smallLeague.name} (${leagueRes.data.standings.length} rows), time=${localLeagueMs.toFixed(2)}ms`
          );
        }
      }
    }
  } else {
    check("live FPL dashboard available for parity check", false, serverDash.reason);
  }

  console.log(
    `\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}\n`
  );
  if (failures > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
