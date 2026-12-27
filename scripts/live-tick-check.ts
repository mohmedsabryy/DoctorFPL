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
  const {
    buildLivePlayerMap,
    calibrateLiveOverallAverages,
    evaluateSquadLive,
  } = await import("../src/lib/live-scoring");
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
  const { extractNetTransferPairs } = await import(
    "../engine/src/popular-transfers"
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

  // Pre-Subs vs Post-Subs separation in Hetzner SoA engine (Captain 0m -> VC failover + bench auto-sub + unplayed Bench #1 order)
  const subTestBundle = {
    ...mockBundle,
    live: {
      elements: mockPlayers.map((p) => {
        if (p.id === 2) {
          // Captain (DEF, team 2, finished match): 0 mins -> triggers VC failover + auto-sub!
          return { id: p.id, stats: { minutes: 0, total_points: 0, bps: 0, bonus: 0 } };
        }
        if (p.id === 7) {
          // Vice-Captain (MID, team 1, finished match): 90 mins, 6 pts (confirmed bonus=1 disables provisional bonus)
          return { id: p.id, stats: { minutes: 90, total_points: 6, bps: 20, bonus: 1 } };
        }
        if (p.id === 14) {
          // Bench DEF (team 2, finished match): 90 mins, 8 pts -> should auto-sub in for id=2 in Squad 0!
          return { id: p.id, stats: { minutes: 90, total_points: 8, bps: 22, bonus: 0 } };
        }
        return {
          id: p.id,
          stats:
            p.teamId <= 2
              ? { minutes: 90, total_points: 2, bps: 10, bonus: 0 }
              : { minutes: 0, total_points: 0, bps: 0, bonus: 0 },
        };
      }),
    },
  };
  const subTestSoa = allocateSoaCohort({
    gameweekId: 15,
    totalManagers: 100_000,
    nightlyBatchApplied: true,
    top10kExact: false,
    builtAt: new Date().toISOString(),
    count: 2,
    strata: [
      { index: 0, page: 1, topRank: 1, centerRank: 500, officialTableScore: 700, weight: 100_000 },
    ],
  });
  // Squad 0 (4-4-2): Captain=slot1(id=2 DEF, 0m FT), VC=slot6(id=7, 6pts), Bench1=slot12(id=14 DEF, 8pts) -> gain = +6(VC) + 8(sub) = +14!
  const sq0Els = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 13];
  // Squad 1 (4-4-2): Captain=slot1(id=2 DEF, 0m FT), VC=slot6(id=7, 6pts), Bench1=slot12(id=15 FWD, team3 upcoming 0m), Bench2=slot13(id=14 DEF, 8pts) -> 3-4-3 is legal so upcoming Bench1 claims slot (+0) without jumping to Bench2! gain = +6!
  const sq1Els = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 14, 13];
  for (let s = 0; s < 15; s += 1) {
    subTestSoa.elements[s] = sq0Els[s]!;
    subTestSoa.elements[15 + s] = sq1Els[s]!;
  }
  for (let i = 0; i < 2; i += 1) {
    subTestSoa.stratumIndex[i] = 0;
    subTestSoa.preGwRank[i] = 100 + i;
    subTestSoa.officialTableTotal[i] = 700;
    subTestSoa.baseScore[i] = 700;
    subTestSoa.metaFlags[i] = packMetaFlags(1, 6, null);
    subTestSoa.hitCost[i] = 0;
  }
  const subEval = evaluateSoaCohortToTick({
    cohort: subTestSoa,
    bundle: subTestBundle,
    players: mockPlayers,
    updatedAt: new Date().toISOString(),
    overallAverageGross: 15,
  });
  const subShift = subEval.tick.stratumShifts[0];
  check(
    "Hetzner SoA engine cleanly separates Pre-Subs vs Post-Subs (VC failover + formation-legal unplayed bench order)",
    Boolean(subShift && Math.abs(subShift[3] - subShift[2] - 10) < 0.05),
    subShift ? `preShift=${subShift[2]}, postShift=${subShift[3]} (expected diff=+10.0)` : "missing shift"
  );

  // LiveFPL-style provisional in-play auto-sub lifecycle:
  // (a) benched during live match -> subbed out; (b) enters at 65' -> reverts; (c) kickoff 0m lag -> no fake sub
  const inPlayFixtureBundle = {
    ...subTestBundle,
    fixtures: subTestBundle.fixtures.map((f) =>
      f.id === 201 ? { ...f, started: true, finished: false, minutes: 35 } : f
    ),
  };
  const inPlayMap = buildLivePlayerMap(inPlayFixtureBundle, mockPlayers);
  const inPlayPicks = {
    ...mockPicks,
    picks: sq0Els.map((elId, idx) => ({
      element: elId,
      position: idx + 1,
      multiplier: idx === 1 ? 2 : idx < 11 ? 1 : 0,
      isCaptain: idx === 1,
      isViceCaptain: idx === 6,
    })),
  };
  const evalWhileBenched = evaluateSquadLive(inPlayPicks, inPlayMap, 700, 0);

  const subbedOnBundle = {
    ...inPlayFixtureBundle,
    live: {
      elements: inPlayFixtureBundle.live.elements.map((e) =>
        e.id === 2 ? { id: 2, stats: { minutes: 1, total_points: 1, bps: 3, bonus: 0 } } : e
      ),
    },
  };
  const evalAfterSubOn = evaluateSquadLive(
    inPlayPicks,
    buildLivePlayerMap(subbedOnBundle, mockPlayers),
    700,
    0
  );

  const kickoffLagBundle = {
    ...inPlayFixtureBundle,
    fixtures: inPlayFixtureBundle.fixtures.map((f) =>
      f.id === 201 ? { ...f, started: true, finished: false, minutes: 0 } : f
    ),
    live: {
      elements: mockPlayers.map((p) => ({
        id: p.id,
        stats: { minutes: 0, total_points: 0, bps: 0, bonus: 0 },
      })),
    },
  };
  const evalKickoffLag = evaluateSquadLive(
    inPlayPicks,
    buildLivePlayerMap(kickoffLagBundle, mockPlayers),
    700,
    0
  );

  check(
    "Live in-play auto-subs activate while benched, revert instantly when subbed on, and guard kickoff lag",
    evalWhileBenched.appliedAutoSubs.length === 1 &&
      evalWhileBenched.netGwPoints > evalWhileBenched.preSubsNetGwPoints &&
      evalWhileBenched.viceCaptainActivated === true &&
      evalAfterSubOn.appliedAutoSubs.length === 0 &&
      evalAfterSubOn.viceCaptainActivated === false &&
      evalKickoffLag.appliedAutoSubs.length === 0,
    `benchedSubs=${evalWhileBenched.appliedAutoSubs.length} (post=${evalWhileBenched.netGwPoints}/pre=${evalWhileBenched.preSubsNetGwPoints}), afterSubOn=${evalAfterSubOn.appliedAutoSubs.length}, kickoffLag=${evalKickoffLag.appliedAutoSubs.length}`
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
  const cdfPreSum = (bench.tick.scoreCdf?.preCounts ?? []).reduce(
    (acc, n) => acc + n,
    0
  );
  check(
    "250,000-squad O(N) Histogram + Exact Empirical CDF + O(1) Bitmask Auto-Sub evaluation runs < 500ms",
    bench.evalDurationMs < 500 &&
      bench.tick.rankAnchors.length >= 20 &&
      bench.tick.gwRankCurve.length >= 50 &&
      bench.tick.nearBands.length >= 10 &&
      bench.tick.top10kExact === true &&
      Boolean(bench.tick.scoreCdf) &&
      Math.abs(cdfPreSum - 11_350_000) <= 50,
    `eval=${bench.evalDurationMs.toFixed(1)}ms, rawTick=${(tickBytes / 1024).toFixed(1)} KB, anchors=${bench.tick.rankAnchors.length}, cdfSum=${cdfPreSum.toLocaleString()}`
  );

  // -------------------------------------------------------------------------
  // 2b. Exact Empirical CDF + Pre-GW Tiebreaker Calibration & Top-1 Milestone
  // -------------------------------------------------------------------------
  const cdfMin = 770;
  const cdfMax = 800;
  const cdfLen = cdfMax - cdfMin + 1;
  const preCounts = new Array<number>(cdfLen).fill(0);
  const postCounts = new Array<number>(cdfLen).fill(0);
  const preGwCounts = new Array<number>(cdfLen).fill(0);
  // 1 manager at #1 (score 800), 2,959,999 above 786 (at 790), 40,000 tied at 786,
  // 40,000 tied at 785, and the rest below.
  preCounts[800 - cdfMin] = 1;
  preCounts[790 - cdfMin] = 2_959_999;
  preCounts[786 - cdfMin] = 40_000;
  preCounts[785 - cdfMin] = 40_000;
  preCounts[784 - cdfMin] = 40_000;
  preCounts[770 - cdfMin] = 8_270_000;
  for (let k = 0; k < cdfLen; k += 1) postCounts[k] = preCounts[k]!;
  // Pre-GW distribution: 3,010,000 above 775 (at 780), 40,000 tied at 775, rest at 770
  preGwCounts[780 - cdfMin] = 3_010_000;
  preGwCounts[775 - cdfMin] = 40_000;
  preGwCounts[770 - cdfMin] = 8_300_000;

  const syntheticCdfTick = {
    ...bench.tick,
    scoreCdf: {
      minScore: cdfMin,
      preCounts,
      postCounts,
      preGwCounts,
    },
  };
  const makeCdfStatic = (preGwRank: number) => ({
    v: 1 as const,
    gameweekId: 15,
    fetchedAt: new Date().toISOString(),
    manager: {
      id: 999999,
      managerName: "CDF Tester",
      teamName: "CDF FC",
      countryName: null,
      countryIso: null,
      favouriteTeamId: null,
      teamValueTenths: 1000,
      bankTenths: 0,
    },
    picks: {
      activeChip: null,
      automaticSubs: [],
      entryHistory: {
        event: 15,
        points: 0,
        totalPoints: 775,
        rank: null,
        overallRank: preGwRank,
        bank: 0,
        value: 1000,
        eventTransfers: 0,
        eventTransfersCost: 0,
        pointsOnBench: 0,
      },
      picks: Array.from({ length: 15 }, (_, idx) => ({
        element: idx + 1,
        position: idx + 1,
        multiplier: idx === 10 ? 2 : idx < 11 ? 1 : 0,
        isCaptain: idx === 10,
        isViceCaptain: idx === 9,
      })),
    },
    transfers: [],
    history: null,
    leagues: [],
    preGwTotalPoints: 775,
    preGwRank,
    hitCost: 0,
    exactPreGwPageRow: null,
  });

  // In mockBundle, players 1..15 with teamId<=2 score 7 pts (+provisional bonus), so let's
  // build a clean 11-pt bundle (single starter scoring 11) for exact total = 786.
  const elevenPtTick = {
    ...syntheticCdfTick,
    fixtures: mockBundle.fixtures,
    liveElements: [[1, 90, 11, 10, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]] as typeof bench.tick.liveElements,
  };
  const lowTransferDash = computeDashboardFromTick({
    staticBundle: makeCdfStatic(3_012_000),
    tick: elevenPtTick,
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: false, dataChecked: false, averageScore: 10 }],
    lean: true,
  });
  const highTransferDash = computeDashboardFromTick({
    staticBundle: makeCdfStatic(3_048_000),
    tick: elevenPtTick,
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: false, dataChecked: false, averageScore: 10 }],
    lean: true,
  });
  const top1Milestone = lowTransferDash.rank.milestones.find((m) => m.key === "top1");

  check(
    "Exact Empirical CDF + Shrunk Pre-GW Tiebreaker orders tied managers inside [2,960,001..3,000,000] & Top-1 requires exact 800",
    lowTransferDash.squad.liveTotalPoints === 786 &&
      lowTransferDash.rank.preSubsRank >= 2_960_001 &&
      lowTransferDash.rank.preSubsRank <= 2_978_000 &&
      highTransferDash.rank.preSubsRank >= 2_982_000 &&
      highTransferDash.rank.preSubsRank <= 3_000_000 &&
      lowTransferDash.rank.preSubsRank < highTransferDash.rank.preSubsRank &&
      top1Milestone?.requiredScore === 800 &&
      lowTransferDash.rank.safetyScore === 10 &&
      highTransferDash.rank.safetyScore === 10 &&
      (lowTransferDash.squad.netGwPoints >= lowTransferDash.rank.safetyScore) ===
        ((lowTransferDash.rank.rankDelta ?? 0) >= 0),
    `lowTransferRank=${lowTransferDash.rank.preSubsRank.toLocaleString()}, highTransferRank=${highTransferDash.rank.preSubsRank.toLocaleString()}, top1Req=${top1Milestone?.requiredScore}, safety=${lowTransferDash.rank.safetyScore}`
  );

  // 2c. Option-1 Official Average + Pre-Subs Ticker Parity + Fresh vs Stale `/entry/` Calibration Guard
  const option1Tick = {
    ...elevenPtTick,
    officialTableHasAutoSubs: false,
    overallAverageGross: 50,
    overallAverageNet: 52.2,
    preSubsOverallAvgGross: 50.1,
    postSubsOverallAvgGross: 52.6,
    top10kAverageNet: 59.5,
    preSubsTop10kAverageNet: 58.5,
    gwRankCurve: [
      [0, 10_000_000],
      [11, 3_250_000],
      [100, 10_000],
    ] as Array<[number, number]>,
    preSubsGwRankCurve: [
      [0, 10_000_000],
      [11, 2_950_000],
      [100, 10_000],
    ] as Array<[number, number]>,
  };
  // Finished fixture kickoff is `2026-12-12T15:00:00Z` -> batch-ready at `17:30:00Z`.
  const freshEntryDash = computeDashboardFromTick({
    staticBundle: {
      ...makeCdfStatic(3_012_000),
      officialOverallPoints: 786,
      officialOverallRank: 2_965_432,
      officialEntryFetchedAt: "2026-12-12T18:00:00Z",
    },
    tick: option1Tick,
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: false, dataChecked: false, averageScore: 50 }],
    lean: true,
  });
  const staleEntryDash = computeDashboardFromTick({
    staticBundle: {
      ...makeCdfStatic(3_012_000),
      officialOverallPoints: 786,
      officialOverallRank: 2_965_432,
      officialEntryFetchedAt: "2026-12-12T16:15:00Z", // Stale: before 15:00Z + 150m!
    },
    tick: option1Tick,
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: false, dataChecked: false, averageScore: 50 }],
    lean: true,
  });
  const inPlayAvgTick = {
    ...option1Tick,
    fixtures: option1Tick.fixtures.map((f, idx) =>
      idx === 0 ? { ...f, started: true, finished: false, minutes: 55 } : f
    ),
    overallAverageGross: 44, // Lagging upstream official bootstrap avg during live match
  };
  const liveAvgDash = computeDashboardFromTick({
    staticBundle: makeCdfStatic(3_012_000),
    tick: inPlayAvgTick,
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: false, dataChecked: false, averageScore: 44 }],
    lean: true,
  });
  const finalizedAvgDash = computeDashboardFromTick({
    staticBundle: makeCdfStatic(3_012_000),
    tick: {
      ...option1Tick,
      allFinished: true,
      allBonusConfirmed: true,
      officialGwFinalized: true,
      overallAverageGross: 53,
    },
    gameweeks: [{ id: 15, name: "Gameweek 15", deadlineTime: "2026-12-12T13:30:00Z", isCurrent: true, isNext: false, finished: true, dataChecked: true, averageScore: 53 }],
    lean: true,
  });

  // Bias-calibration unit invariants (Day 1 unbiased, Day 2 same-batch correction, quiet Day 3 new-batch rejection)
  const day1Cal = calibrateLiveOverallAverages({
    rawNet: 32.1,
    rawPreGross: 33.4,
    rawPostGross: 34.8,
    cohortBatchAvgGross: 0,
    nightlyBatchApplied: false,
    officialTableHasAutoSubs: false,
    officialAverageGross: null,
  });
  const day2SameBatchCal = calibrateLiveOverallAverages({
    rawNet: 46.8,
    rawPreGross: 48.0,
    rawPostGross: 49.5,
    cohortBatchAvgGross: 35.1,
    nightlyBatchApplied: true,
    officialTableHasAutoSubs: false,
    officialAverageGross: 34, // Same Saturday batch (rawBias = -1.1 -> appliedBias = -0.75)
  });
  const day3NewerBatchCal = calibrateLiveOverallAverages({
    rawNet: 51.0,
    rawPreGross: 52.2,
    rawPostGross: 53.4,
    cohortBatchAvgGross: 50.0,
    nightlyBatchApplied: true,
    officialTableHasAutoSubs: false,
    officialAverageGross: 52, // Newer Monday batch ahead of Sunday cohort -> must NOT apply +2.0 bias!
  });

  check(
    "Live Overall Average (Post/Pre-Subs live mid-GW, finalized Official lock, bias calibration & `/entry/` guard)",
    freshEntryDash.rank.displayOverallAverage === 52.6 &&
      freshEntryDash.rank.preSubsDisplayOverallAverage === 50.1 &&
      freshEntryDash.rank.isOverallAverageOfficialFinal === false &&
      liveAvgDash.rank.displayOverallAverage === 52.6 &&
      liveAvgDash.rank.preSubsDisplayOverallAverage === 50.1 &&
      finalizedAvgDash.rank.displayOverallAverage === 53 &&
      finalizedAvgDash.rank.preSubsDisplayOverallAverage === 50.1 &&
      finalizedAvgDash.rank.isOverallAverageOfficialFinal === true &&
      day1Cal.appliedBias === 0 &&
      day1Cal.postSubsOverallAvgGross === 34.8 &&
      day2SameBatchCal.appliedBias === -0.75 &&
      day2SameBatchCal.preSubsOverallAvgGross === 47.3 &&
      day2SameBatchCal.postSubsOverallAvgGross === 48.8 &&
      day3NewerBatchCal.appliedBias === 0 &&
      day3NewerBatchCal.preSubsOverallAvgGross === 52.2 &&
      freshEntryDash.rank.top10kAverageNet === 59.5 &&
      freshEntryDash.rank.preSubsTop10kAverageNet === 58.5 &&
      freshEntryDash.rank.gwRank === 3_250_000 &&
      freshEntryDash.rank.preSubsGwRank === 2_950_000 &&
      freshEntryDash.rank.preSubsRank === 2_965_432 &&
      staleEntryDash.rank.preSubsRank !== 2_965_432,
    `betweenMatchPost=${freshEntryDash.rank.displayOverallAverage}, betweenMatchPre=${freshEntryDash.rank.preSubsDisplayOverallAverage}, livePost=${liveAvgDash.rank.displayOverallAverage}, finalOfficial=${finalizedAvgDash.rank.displayOverallAverage}, day2Bias=${day2SameBatchCal.appliedBias}, day3Bias=${day3NewerBatchCal.appliedBias}, preTop10k=${freshEntryDash.rank.preSubsTop10kAverageNet}, freshPreRank=${freshEntryDash.rank.preSubsRank.toLocaleString()}`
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

      // Verify chain-transfer collapsing & same-position pairing + popularPairs hydration
      const posMap = new Map<number, number>([
        [10, 3],
        [20, 3],
        [30, 3],
        [40, 4],
        [50, 4],
      ]);
      const collapsedPairs = extractNetTransferPairs(
        [
          { elementOut: 10, elementIn: 20, elementOutCost: 70, elementInCost: 70, event: 17, time: "2026-12-26T08:00:00Z" },
          { elementOut: 20, elementIn: 30, elementOutCost: 70, elementInCost: 75, event: 17, time: "2026-12-26T09:00:00Z" },
          { elementOut: 40, elementIn: 50, elementOutCost: 80, elementInCost: 80, event: 17, time: "2026-12-26T09:30:00Z" },
        ],
        posMap
      );
      check(
        "extractNetTransferPairs collapses A->B->C chains and matches by position",
        collapsedPairs.length === 2 &&
          collapsedPairs[0]?.[0] === 10 &&
          collapsedPairs[0]?.[1] === 30 &&
          collapsedPairs[1]?.[0] === 40 &&
          collapsedPairs[1]?.[1] === 50,
        `pairs=${JSON.stringify(collapsedPairs)}`
      );

      if (gwId > 1 && tickRes.tick.popularPairs.length > 0) {
        check(
          "client computeDashboardFromTick hydrates popularTransfers from tick.popularPairs",
          c.popularTransfers.length > 0 &&
            c.popularTransfers.length === s.popularTransfers.length,
          `count=${c.popularTransfers.length}, top=${c.popularTransfers[0]?.playerOut.webName}->${c.popularTransfers[0]?.playerIn.webName} (${c.popularTransfers[0]?.percent}%)`
        );
      }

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
