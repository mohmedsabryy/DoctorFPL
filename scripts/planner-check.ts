import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Page #6 (`/planner`) verification suite:
 * 1. Official FPL selling-price 50%-profit math, Free-Hit transfer filtering,
 *    and 5-FT accumulation with Wildcard/Free-Hit banked-FT preservation.
 * 2. Live 2026/27 Postgres mirror integrity via `queryPlannerDataset()` (`674`
 *    players, `20` clubs, `38` GWs, `0` NaN across all multi-GW `xPts` cells).
 * 3. Full multi-Gameweek simulation invariants (`simulatePlannerHorizon`):
 *    - Same-GW sell + re-buy preserves stored profit (`0` bank loss, `0` moves)
 *    - Chain transfers (`A -> B -> C`) collapse to `1` net transfer
 *    - Extra transfers charge `-4` hits and reset next GW to `1 FT`
 *    - Free Hit reverts squad & bank in `GW + 1` and preserves banked FTs
 *    - Half-1 chips (`GW 1..19`) expire at `GW 19` and renew automatically at `GW 20`
 *    - Consecutive Free Hit (`GW 19 -> GW 20`) is blocked
 *    - Triple Captain (`3x`) & Bench Boost (`15-player xPts`) math
 *
 * Run with `npm run planner:check`.
 */

let failures = 0;

function check(name: string, ok: boolean, detail = ""): void {
  console.log(
    `${ok ? "  ok  " : " FAIL "} ${name}${detail ? ` (${detail})` : ""}`
  );
  if (!ok) failures += 1;
}

async function main(): Promise<void> {
  const {
    buildDefaultStarterDraft,
    buildEmptyScratchDraft,
    calculateSellingPrice,
    computeChipWindowRadar,
    computeDoctorSuggest,
    evaluateSquadGwProjection,
    extractPlannedChipsByGw,
    getPlayerHorizonXpts,
    isIncomingScheduleTrap,
    reconstructFreeTransfersFromHistory,
    reconstructSquadPurchasePrices,
    resolveTransferPriceUrgency,
    simulatePlannerHorizon,
    solveTargetPlayerRoutes,
    suggestSmartTransfers,
  } = await import("../src/lib/planner-engine");
  const {
    buildFdrMatrixRows,
    resolveUpcomingOpenGameweekId,
  } = await import("../src/lib/fdr-model");
  const {
    dehydratePlannerDataset,
    hydratePlannerDataset,
  } = await import("../src/lib/planner-wire");
  const {
    calculatePlayerNextGwXpts,
    computeClubAbsenceProfiles,
    computeLeagueStrengthAverages,
    computePlayerTacticalProfile,
    parseFplNewsReturnInfo,
    resolvePlayerGwRotationRisk,
    resolvePlayerPersonalStartThreshold,
    resolvePlayerReturnFromGw,
    resolveRecentMatchRoles,
    synthesizeCalibratedClubStrength,
  } = await import("../src/lib/xpts");
  const { isValidFullSquad, isValidStartingXi } = await import(
    "../src/lib/fpl-rules"
  );
  const { queryPlannerDataset } = await import("../src/server/services/planner");

  console.log("\nplanner:check — official FPL rules engine & live 2026/27 simulation\n");

  // ── 1. Selling Price & Purchase Price Reconstruction ─────────────────────
  check(
    "Selling price keeps 50% profit rounded down (60 -> 65 => 62)",
    calculateSellingPrice(60, 65) === 62,
    `got ${calculateSellingPrice(60, 65)}`
  );
  check(
    "Selling price keeps exact 50% on even profit (60 -> 64 => 62)",
    calculateSellingPrice(60, 64) === 62
  );
  check(
    "Selling price absorbs 100% of price drop (60 -> 57 => 57)",
    calculateSellingPrice(60, 57) === 57
  );

  const mockPurchase = reconstructSquadPurchasePrices({
    squadIds: [10, 20],
    transfers: [
      {
        elementIn: 10,
        elementInCost: 75,
        elementOut: 99,
        elementOutCost: 70,
        event: 4,
        time: "2026-09-12T10:00:00Z",
      },
      // Free Hit transfer in GW 8 must be ignored!
      {
        elementIn: 10,
        elementInCost: 82,
        elementOut: 88,
        elementOutCost: 80,
        event: 8,
        time: "2026-10-18T10:00:00Z",
      },
    ],
    historicalChips: [{ code: "freehit", event: 8 }],
    firstEvent: 1,
    playerPriceMap: new Map([
      [10, { nowCost: 83, costChangeStart: 8 }],
      [20, { nowCost: 59, costChangeStart: 4 }],
    ]),
  });

  check(
    "Purchase price ignores temporary Free Hit GW transfers (75 instead of 82)",
    mockPurchase.find((m) => m.id === 10)?.purchasePrice === 75
  );
  check(
    "Purchase price derives GW1 cost (nowCost - costChangeStart = 55) when never transferred",
    mockPurchase.find((m) => m.id === 20)?.purchasePrice === 55
  );

  // ── 2. Free Transfer Accumulation & WC/FH Preservation ───────────────────
  const mkHistRow = (
    event: number,
    transfers: number,
    chipUsed: "wildcard" | "freehit" | "bboost" | "3xc" | null = null
  ) => ({
    event,
    points: 60,
    totalPoints: event * 60,
    rank: 1000,
    overallRank: 1000,
    overallRankPercent: 1,
    bank: 10,
    value: 1005,
    transfers,
    transfersCost: 0,
    pointsOnBench: 6,
    chipUsed,
  });

  // GW1 init -> GW2(0)=>2FT -> GW3(0)=>3FT -> GW4(WC, 9 moves)=>still 3FT! -> GW5(0)=>4FT -> GW6(0)=>5FT -> GW7(0)=>capped at 5FT
  const ftCapped = reconstructFreeTransfersFromHistory([
    mkHistRow(1, 0),
    mkHistRow(2, 0),
    mkHistRow(3, 0),
    mkHistRow(4, 9, "wildcard"),
    mkHistRow(5, 0),
    mkHistRow(6, 0),
    mkHistRow(7, 0),
  ]);
  check(
    "Free transfers preserve banked count across Wildcard and cap at 5 FT",
    ftCapped === 5,
    `got ${ftCapped}`
  );

  const ftAfterHit = reconstructFreeTransfersFromHistory([
    mkHistRow(1, 0),
    mkHistRow(2, 0), // -> 2 FT entering GW3
    mkHistRow(3, 4), // 2 extra (-8 hit) -> resets to 1 FT entering GW4
  ]);
  check(
    "Taking a transfer hit resets next Gameweek Free Transfers to 1 FT",
    ftAfterHit === 1,
    `got ${ftAfterHit}`
  );

  // ── 3. Live 2026/27 Database & Multi-GW Simulation ───────────────────────
  const datasetRes = await queryPlannerDataset();
  const dataset = datasetRes.data;
  if (!dataset) {
    check("queryPlannerDataset returned non-null dataset", false);
    process.exit(1);
  }
  check(
    "queryPlannerDataset loaded 20 clubs, 38 GWs, and 600+ PL players",
    dataset.teams.length === 20 &&
      dataset.gameweeks.length === 38 &&
      dataset.players.length >= 600,
    `players=${dataset.players.length}`
  );

  const baseGw = resolveUpcomingOpenGameweekId(dataset.gameweeks);
  check(`Upcoming open GW resolved (GW ${baseGw})`, baseGw >= 1 && baseGw <= 38);

  let nanCells = 0;
  for (const p of dataset.players) {
    for (let gw = baseGw; gw <= 38; gw += 1) {
      const val = p.xptsByGw[gw];
      if (typeof val !== "number" || !Number.isFinite(val)) {
        nanCells += 1;
      }
    }
  }
  check("Zero NaN xPts values across all players × remaining GWs", nanCells === 0);

  const starterDraft = buildDefaultStarterDraft(dataset.players, baseGw);
  // Always anchor linked-origin simulation at the live upcoming open GW (`baseGw`),
  // because finished past GWs (`< baseGw`) intentionally carry 0 future xPts.
  const testBaseGw = baseGw;
  const simDraft = {
    ...starterDraft,
    origin: "linked" as const,
    baseGw: testBaseGw,
    initialFreeTransfers: 2,
    initialBank: 25,
    initialSquad: starterDraft.initialSquad.map((m, idx) =>
      idx === 0 ? { id: m.id, purchasePrice: Math.max(35, m.purchasePrice - 10) } : m
    ),
    historicalChips: [{ code: "3xc" as const, event: 5 }],
  };

  const baseSim = simulatePlannerHorizon(simDraft, dataset);
  const baseState = baseSim.get(testBaseGw)!;

  check(
    "Default 15-man squad satisfies official 2/5/5/3 & <=3/club rules",
    isValidFullSquad(
      baseState.squad.map((s) => ({
        positionId: s.player.position.id as 1 | 2 | 3 | 4,
        teamId: s.player.team.id,
      }))
    ) &&
      isValidStartingXi(
        baseState.starters.map((s) => ({
          positionId: s.player.position.id as 1 | 2 | 3 | 4,
        }))
      )
  );
  check(
    "Default £100m squad picks a real starting GKP (gwXpts > 0)",
    (baseState.starters[0]?.gwXpts ?? 0) > 0,
    `${baseState.starters[0]?.player.webName}: ${baseState.starters[0]?.gwXpts} xP`
  );

  // Removing a starter forward keeps `+ FWD` in-place on the pitch without moving bench players
  const starterFwdToSell = baseState.starters.find(
    (s) => s.player.position.id === 4
  )!;
  const sellStarterSim = simulatePlannerHorizon(
    {
      ...simDraft,
      decisions: {
        [String(testBaseGw)]: {
          transfers: [{ outId: starterFwdToSell.player.id, inId: 0 }],
          chip: null,
          lineup: null,
        },
      },
    },
    dataset
  );
  const sellStarterState = sellStarterSim.get(testBaseGw)!;
  const hasEmptyFwdOnPitch = sellStarterState.starterSlots.some(
    (slot) => slot.kind === "empty" && slot.posId === 4
  );
  const hasAnyEmptyOnBench = sellStarterState.benchSlots.some(
    (slot) => slot.kind === "empty"
  );
  check(
    "Selling a starter keeps `+ POS` empty slot in-place on the pitch & all 4 bench players on bench",
    hasEmptyFwdOnPitch &&
      !hasAnyEmptyOnBench &&
      sellStarterState.bench.length === 4 &&
      sellStarterState.starters.length === 10
  );

  // Same-GW sell + re-buy preserves stored profit
  const profitMember = simDraft.initialSquad[0]!;
  const profitPlayer = dataset.players.find((p) => p.id === profitMember.id)!;
  const samePosOther = dataset.players.find(
    (p) =>
      p.position.id === profitPlayer.position.id &&
      !simDraft.initialSquad.some((m) => m.id === p.id) &&
      simDraft.initialSquad.filter(
        (m) =>
          dataset.players.find((x) => x.id === m.id)?.team.id === p.team.id
      ).length < 2
  )!;

  const roundTripSim = simulatePlannerHorizon(
    {
      ...simDraft,
      decisions: {
        [String(testBaseGw)]: {
          transfers: [
            { outId: profitPlayer.id, inId: samePosOther.id },
            { outId: samePosOther.id, inId: profitPlayer.id },
          ],
          chip: null,
          lineup: null,
        },
      },
    },
    dataset
  );
  const roundTripState = roundTripSim.get(testBaseGw)!;
  const restoredNode = roundTripState.squad.find(
    (s) => s.player.id === profitPlayer.id
  );
  check(
    "Same-GW sell + re-buy restores original purchasePrice & zero bank loss",
    roundTripState.transfersCount === 0 &&
      roundTripState.bankTenths === simDraft.initialBank &&
      restoredNode?.purchasePrice === profitMember.purchasePrice
  );

  // Chain transfer A -> B -> C = 1 net transfer, and Free Hit reverts in GW+1 + Half 2 Chip Renewal at GW 20
  const thirdSamePos = dataset.players.find(
    (p) =>
      p.position.id === profitPlayer.position.id &&
      p.id !== samePosOther.id &&
      !simDraft.initialSquad.some((m) => m.id === p.id) &&
      simDraft.initialSquad.filter(
        (m) =>
          dataset.players.find((x) => x.id === m.id)?.team.id === p.team.id
      ).length < 2
  )!;

  const multiGwSim = simulatePlannerHorizon(
    {
      ...simDraft,
      decisions: {
        [String(testBaseGw)]: {
          transfers: [
            { outId: profitPlayer.id, inId: samePosOther.id },
            { outId: samePosOther.id, inId: thirdSamePos.id },
          ],
          chip: null,
          lineup: null,
        },
        "19": {
          transfers: [{ outId: thirdSamePos.id, inId: samePosOther.id }],
          chip: "freehit",
          lineup: null,
        },
      },
    },
    dataset
  );

  const gwBaseAfterChain = multiGwSim.get(testBaseGw)!;
  check(
    "Chain transfer (A -> B -> C) counts as 1 net transfer (2 FT -> 2 FT next GW)",
    gwBaseAfterChain.transfersCount === 1 &&
      gwBaseAfterChain.hitCost === 0 &&
      gwBaseAfterChain.freeTransfersNextGw === 2
  );

  const gw19State = multiGwSim.get(19)!;
  const gw20State = multiGwSim.get(20)!;

  check(
    "Half-1 chip used officially in GW 5 is locked in GW 19 and renews automatically in GW 20",
    gw19State.chips["3xc"].status === "used_official" &&
      gw20State.chips["3xc"].status === "available" &&
      gw20State.half === 2
  );

  check(
    "Free Hit in GW 19 reverts squad in GW 20 AND blocks consecutive Free Hit in GW 20",
    gw19State.squad.some((s) => s.player.id === samePosOther.id) &&
      gw20State.squad.some((s) => s.player.id === thirdSamePos.id) &&
      !gw20State.squad.some((s) => s.player.id === samePosOther.id) &&
      gw20State.chips.freehit.status === "blocked_consecutive_fh"
  );

  // Triple Captain (3x) & Bench Boost (15-man xPts)
  const tcSim = simulatePlannerHorizon(
    {
      ...simDraft,
      decisions: {
        "20": { transfers: [], chip: "3xc", lineup: null },
        "21": { transfers: [], chip: "bboost", lineup: null },
      },
    },
    dataset
  );
  const normalGw20 = baseSim.get(20)!;
  const tcGw20 = tcSim.get(20)!;
  const bbGw21 = tcSim.get(21)!;
  const normalGw21 = baseSim.get(21)!;

  check(
    "Triple Captain adds 3x multiplier & Bench Boost adds all 4 bench xPts",
    tcGw20.rawGwXpts >= normalGw20.rawGwXpts &&
      Math.abs(
        bbGw21.rawGwXpts - (normalGw21.rawGwXpts + normalGw21.benchXpts)
      ) <= 0.11
  );

  const suggestions = suggestSmartTransfers({
    gwState: baseState,
    dataset,
    limit: 5,
  });
  const radar = computeChipWindowRadar(
    multiGwSim,
    testBaseGw,
    dataset.optimalXiXptsByGw,
    dataset.teamFixtures
  );
  const playableRadarTips = radar.tips.filter((t) => !t.blockedReason);
  const distinctRadarGws = new Set(playableRadarTips.map((t) => t.gameweekId));

  const allHalf1UsedSim = simulatePlannerHorizon(
    {
      ...simDraft,
      historicalChips: [
        { code: "3xc", event: 3 },
        { code: "freehit", event: 4 },
        { code: "wildcard", event: 6 },
        { code: "bboost", event: 10 },
      ],
    },
    dataset
  );
  const half2Radar = computeChipWindowRadar(
    allHalf1UsedSim,
    testBaseGw,
    dataset.optimalXiXptsByGw,
    dataset.teamFixtures
  );
  const playableHalf2Tips = half2Radar.tips.filter((t) => !t.blockedReason);
  const distinctHalf2Gws = new Set(playableHalf2Tips.map((t) => t.gameweekId));

  check(
    "Smart Transfer Suggester & Non-Overlapping 4-Chip Radar execute without GW collisions",
    Array.isArray(suggestions) &&
      suggestions.every((s) => Boolean(s.reasonKind)) &&
      radar.tips.length > 0 &&
      distinctRadarGws.size === playableRadarTips.length &&
      half2Radar.tips.length === 4 &&
      distinctHalf2Gws.size === playableHalf2Tips.length &&
      playableHalf2Tips.every((t) => t.gameweekId >= 20)
  );

  // Verify dead-bench Bench Boost is blocked with bench_not_ready & dead GK upgrade surfaces
  const zeroStartGk = dataset.players.find(
    (p) =>
      p.position.id === 1 &&
      (p.starts ?? 0) === 0 &&
      p.minutes === 0 &&
      !simDraft.initialSquad.some((m) => m.id === p.id)
  );
  const zeroStartMid = dataset.players.find(
    (p) =>
      p.position.id === 3 &&
      (p.starts ?? 0) === 0 &&
      p.minutes === 0 &&
      !simDraft.initialSquad.some((m) => m.id === p.id)
  );
  const zeroStartFwd = dataset.players.find(
    (p) =>
      p.position.id === 4 &&
      (p.starts ?? 0) === 0 &&
      p.minutes <= 25 &&
      !simDraft.initialSquad.some((m) => m.id === p.id)
  );
  if (zeroStartGk && zeroStartMid && zeroStartFwd) {
    const deadBenchSquad = [...simDraft.initialSquad];
    const gkBenchIdx = deadBenchSquad.findIndex(
      (m) => dataset.players.find((p) => p.id === m.id)?.position.id === 1
    );
    const midBenchIdx = deadBenchSquad.findIndex(
      (m) => dataset.players.find((p) => p.id === m.id)?.position.id === 3
    );
    const fwdBenchIdx = deadBenchSquad.findIndex(
      (m) => dataset.players.find((p) => p.id === m.id)?.position.id === 4
    );
    if (gkBenchIdx >= 0 && midBenchIdx >= 0 && fwdBenchIdx >= 0) {
      deadBenchSquad[gkBenchIdx] = {
        id: zeroStartGk.id,
        purchasePrice: zeroStartGk.nowCost,
      };
      deadBenchSquad[midBenchIdx] = {
        id: zeroStartMid.id,
        purchasePrice: zeroStartMid.nowCost,
      };
      deadBenchSquad[fwdBenchIdx] = {
        id: zeroStartFwd.id,
        purchasePrice: zeroStartFwd.nowCost,
      };
      const deadBenchSim = simulatePlannerHorizon(
        {
          ...simDraft,
          initialBank: 30,
          initialSquad: deadBenchSquad,
          initialLineup: {
            starterIds: [],
            benchIds: [],
            captainId: null,
            viceCaptainId: null,
          },
        },
        dataset
      );
      const deadRadar = computeChipWindowRadar(
        deadBenchSim,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        dataset.teamFixtures
      );
      const bbBlockedTip = deadRadar.tips.find((t) => t.code === "bboost");
      const deadUpgrades = suggestSmartTransfers({
        gwState: deadBenchSim.get(testBaseGw)!,
        dataset,
        limit: 6,
      });
      check(
        "Bench Boost blocks GW recommendation when 2+ bench players don't play & Upgrades surfaces non-playing GK fix",
        bbBlockedTip?.blockedReason === "bench_not_ready" &&
          (bbBlockedTip.nonPlayingBenchCount ?? 0) >= 3 &&
          deadUpgrades.some(
            (u) =>
              u.outPlayer.player.id === zeroStartGk.id &&
              u.reasonKind === "fix_non_playing"
          ),
        `bbBlocked=${bbBlockedTip?.blockedReason} (${bbBlockedTip?.nonPlayingBenchCount} non-playing)`
      );
    }
  }

  const tcTip = radar.tips.find((t) => t.code === "3xc");
  const tcGwState = tcTip ? multiGwSim.get(tcTip.gameweekId) : null;
  const tcCap = tcGwState
    ? tcGwState.starters.find(
        (s) =>
          (tcTip?.playerWebName && s.player.webName === tcTip.playerWebName) ||
          s.player.id === tcGwState.captainId
      )?.player ?? tcGwState.starters[0]?.player
    : null;
  const tcFxs =
    tcTip && tcCap
      ? dataset.teamFixtures[tcCap.team.id]?.[tcTip.gameweekId] ?? []
      : [];
  check(
    "Triple Captain Radar rejects single tough Away (FDR >= 4) & single FDR 5 traps",
    !tcTip ||
      (tcFxs.length > 0 &&
        !(tcFxs.length === 1 && !tcFxs[0]!.isHome && tcFxs[0]!.difficulty >= 4) &&
        !(tcFxs.length === 1 && tcFxs[0]!.difficulty >= 5)),
    tcTip && tcCap
      ? `GW${tcTip.gameweekId} ${tcCap.webName} (${tcFxs.map((f) => `${f.opponentShort}${f.isHome ? "(H)" : "(A)"}:${f.difficulty}`).join(", ")})`
      : "no TC tip"
  );

  const emptyScratch = buildEmptyScratchDraft(testBaseGw);
  const emptySim = simulatePlannerHorizon(emptyScratch, dataset).get(
    testBaseGw
  )!;
  check(
    "Empty scratch default starts with 0/15 players, 11 pitch + 4 bench empty slots, and £100.0m bank",
    emptySim.squad.length === 0 &&
      emptySim.starterSlots.length === 11 &&
      emptySim.starterSlots.every((s) => s.kind === "empty") &&
      emptySim.benchSlots.length === 4 &&
      emptySim.benchSlots.every((s) => s.kind === "empty") &&
      emptySim.bankTenths === 1000 &&
      emptySim.expertRating === 0
  );

  // ── 4. Strict Expert Rating, Fixture-Smart Auto-Fill & Manual Bank Override ─
  const templateState = simulatePlannerHorizon(starterDraft, dataset).get(
    baseGw
  )!;
  const templateStarterBlankOrBrutalCount = templateState.starters.filter(
    (s) => {
      const fxs = dataset.teamFixtures[s.player.team.id]?.[baseGw] ?? [];
      return (
        fxs.length === 0 ||
        (fxs.length === 1 && !fxs[0]!.isHome && fxs[0]!.difficulty >= 5)
      );
    }
  ).length;
  check(
    "Fixture-smart Template XI avoids Blank GW & single Away FDR 5 starters in baseGw",
    templateState.starters.length === 11 &&
      templateStarterBlankOrBrutalCount === 0,
    `blankOrAwayFdr5Starters=${templateStarterBlankOrBrutalCount}`
  );

  const worstStarter = [...templateState.starters].sort(
    (a, b) => a.gwXpts - b.gwXpts
  )[0]!;
  const suboptCaptainSim = simulatePlannerHorizon(
    {
      ...starterDraft,
      initialLineup: {
        ...starterDraft.initialLineup,
        captainId: worstStarter.player.id,
      },
    },
    dataset
  ).get(baseGw)!;
  const idleBankSim = simulatePlannerHorizon(
    {
      ...starterDraft,
      initialBank: 65,
    },
    dataset
  ).get(baseGw)!;

  check(
    "Strict Expert Rating caps unchipped £100m Template Squad realistically in 78%..93.2% range (never 95%+)",
    templateState.expertRating >= 78 &&
      templateState.expertRating <= 93.2 &&
      templateState.expertBreakdown.lineupScore >= 76,
    `template=${templateState.expertRating}%`
  );
  check(
    "Expert Rating penalizes suboptimal Captaincy & surfaces suboptimal_captain insight",
    suboptCaptainSim.expertRating < templateState.expertRating &&
      suboptCaptainSim.expertBreakdown.captaincyScore <
        templateState.expertBreakdown.captaincyScore,
    `opt=${templateState.expertRating}% vs suboptCap=${suboptCaptainSim.expertRating}%`
  );
  check(
    "Expert Rating penalizes excessive idle bank cash when XI is below ceiling",
    idleBankSim.expertBreakdown.efficiencyScore <=
      templateState.expertBreakdown.efficiencyScore
  );

  // Manual Bank Override deducts subsequent transfer spend accurately
  const profitOutNode = baseState.squad.find(
    (s) => s.player.id === profitPlayer.id
  )!;
  const expectedPostOverrideBank =
    150 + profitOutNode.sellingPrice - samePosOther.nowCost;
  const manualOverrideSim = simulatePlannerHorizon(
    {
      ...simDraft,
      bankOverride: 150,
      decisions: {
        [String(testBaseGw)]: {
          transfers: [{ outId: profitPlayer.id, inId: samePosOther.id }],
          chip: null,
          lineup: null,
        },
      },
    },
    dataset
  ).get(testBaseGw)!;
  check(
    "Manual Bank Override deducts subsequent transfer spend accurately",
    manualOverrideSim.preGwBankTenths === 150 &&
      manualOverrideSim.bankTenths === expectedPostOverrideBank,
    `preGwBank=${manualOverrideSim.preGwBankTenths}, postTransferBank=${manualOverrideSim.bankTenths}, expected=${expectedPostOverrideBank}`
  );

  const sampleNode = templateState.starters[0]!;
  check(
    "Next 3 GW slots resolve exact consecutive Gameweeks (gw, gw+1, gw+2)",
    sampleNode.next3GwSlots.length === Math.min(3, 38 - baseGw + 1) &&
      sampleNode.next3GwSlots[0]?.gameweekId === baseGw &&
      (baseGw >= 38 || sampleNode.next3GwSlots[1]?.gameweekId === baseGw + 1)
  );

  // Venue & Club-Class Sanity + Best XI Captaincy Realism
  const gvardiol = dataset.players.find((p) => p.webName === "Gvardiol");
  const muharemovic = dataset.players.find((p) =>
    p.webName.includes("Muharemovi")
  );
  if (
    baseGw === 13 &&
    gvardiol &&
    muharemovic &&
    gvardiol.availability === null
  ) {
    const gvXp = gvardiol.xptsByGw[13] ?? 0;
    const muXp = muharemovic.xptsByGw[13] ?? 0;
    check(
      "xPts 2.0 projects Home fortress defender (Gvardiol vs LEE H) strictly above Away underdog (Muharemovic at MCI A)",
      gvXp > muXp + 0.8,
      `Gvardiol=${gvXp} vs Muharemovic=${muXp}`
    );
  }

  const maxStarterXpts = Math.max(
    ...templateState.starters.map((s) => s.gwXpts)
  );
  const pickedCaptainNode = templateState.starters.find(
    (s) => s.player.id === templateState.captainId
  );
  check(
    "Best XI Captain aligns realistically with top expected-points fit starter",
    Boolean(
      pickedCaptainNode &&
        !pickedCaptainNode.isFlaggedOut &&
        pickedCaptainNode.gwXpts >= maxStarterXpts - 0.1
    ),
    pickedCaptainNode
      ? `${pickedCaptainNode.player.webName} (${pickedCaptainNode.gwXpts} xP vs max ${maxStarterXpts} xP)`
      : "missing captain"
  );

  // ── 6. Doctor Suggest (`computeDoctorSuggest` & `solveTargetPlayerRoutes`) ──
  const doctorBase = computeDoctorSuggest({
    gwState: baseState,
    dataset,
    isFreeSetupGw: false,
  });

  check(
    "Doctor Suggest never suggests > 2 moves in a combo and keeps bank >= 0",
    doctorBase.comboPlans.length <= 2 &&
      doctorBase.comboPlans.every(
        (p) => p.movesCount >= 1 && p.movesCount <= 2 && p.bankAfterTenths >= 0
      ),
    `plans=${doctorBase.comboPlans.length}, moves=[${doctorBase.comboPlans.map((p) => p.movesCount).join(",")}]`
  );

  if (doctorBase.comboPlans.length === 2) {
    const p1Key = doctorBase.comboPlans[0]!.legs
      .map((l) => l.inPlayer.id)
      .sort()
      .join(",");
    const p2Key = doctorBase.comboPlans[1]!.legs
      .map((l) => l.inPlayer.id)
      .sort()
      .join(",");
    check(
      "Doctor Suggest Option 1 and Option 2 recommend genuinely distinct player sets",
      p1Key !== p2Key,
      `opt1=[${p1Key}] vs opt2=[${p2Key}]`
    );
  }

  // Verify every Doctor Suggest combo executes cleanly through `simulatePlannerHorizon`
  let allCombosExecutable = true;
  for (const plan of doctorBase.comboPlans) {
    const postSim = simulatePlannerHorizon(
      {
        ...simDraft,
        decisions: {
          [String(testBaseGw)]: {
            transfers: plan.legs.map((l) => ({
              outId: l.outPlayer.player.id,
              inId: l.inPlayer.id,
            })),
            chip: null,
            lineup: null,
          },
        },
      },
      dataset
    ).get(testBaseGw)!;
    const postIds = new Set(postSim.squad.map((s) => s.player.id));
    if (
      postSim.bankTenths < 0 ||
      !plan.legs.every((l) => postIds.has(l.inPlayer.id))
    ) {
      allCombosExecutable = false;
    }
  }
  check(
    "All Doctor Suggest combo plans execute sequentially in simulatePlannerHorizon with legal clubs & budget",
    allCombosExecutable
  );

  const opt1SoldIds = new Set(
    doctorBase.verdictKind !== "roll_ft" && doctorBase.verdictKind !== "avoid_hit"
      ? (doctorBase.comboPlans[0]?.legs ?? []).map((l) => l.outPlayer.player.id)
      : []
  );
  const aggPick = doctorBase.captaincy.aggressive;
  check(
    "Doctor Suggest Captaincy enforces strict Differential standards & zero contradiction with Option 1",
    Boolean(
      doctorBase.captaincy.normal &&
        !opt1SoldIds.has(doctorBase.captaincy.normal.node.player.id) &&
        (aggPick === null ||
          (aggPick.node.player.id !== doctorBase.captaincy.normal.node.player.id &&
            aggPick.node.player.position.id > 1 &&
            (aggPick.ownershipPct < 25 ||
              aggPick.ownershipPct <=
                doctorBase.captaincy.normal.ownershipPct - 12) &&
            !opt1SoldIds.has(aggPick.node.player.id)))
    ),
    doctorBase.captaincy.normal
      ? `Normal=${doctorBase.captaincy.normal.node.player.webName} (${doctorBase.captaincy.normal.ownershipPct}%), Diff=${aggPick ? `${aggPick.node.player.webName} (${aggPick.ownershipPct}%, ${aggPick.reasonKind})` : "none (strict gate)"}`
      : "missing normal captain"
  );

  // Real-world Football Sanity: Barnes (NEW vs 19th-place MUN H) > Mbeumo (MUN at NEW A)
  const barnes = dataset.players.find(
    (p) => p.webName === "Barnes" && p.team.shortName === "NEW"
  );
  const mbeumo = dataset.players.find(
    (p) => p.webName === "Mbeumo" && p.team.shortName === "MUN"
  );
  if (baseGw === 13 && barnes && mbeumo) {
    const barnes13 = barnes.xptsByGw[13] ?? 0;
    const mbeumo13 = mbeumo.xptsByGw[13] ?? 0;
    check(
      "Club-form calibrated xPts projects Barnes (MUN H) strictly above crisis-hit Mbeumo (NEW A) in GW 13",
      barnes13 > mbeumo13 + 0.5,
      `Barnes=${barnes13} vs Mbeumo=${mbeumo13}`
    );
  }

  // Red-Wall Signings Gate: never suggest signing a player walking straight into a single Top-2 wall or back-to-back FDR>=4 walls
  const allSuggestedIns = [
    ...doctorBase.comboPlans.flatMap((pl) => pl.legs.map((l) => l.inPlayer)),
    ...doctorBase.singleAlternatives.map((l) => l.inPlayer),
  ];
  const badWallSigning = allSuggestedIns.find((p) => {
    const f0 = dataset.teamFixtures[p.team.id]?.[testBaseGw] ?? [];
    const f1 = dataset.teamFixtures[p.team.id]?.[testBaseGw + 1] ?? [];
    if (f0.length === 0) return true;
    if (f0.length === 1) {
      const opp0Rank =
        dataset.clubHealthByTeamId?.[f0[0]!.opponentId]?.leagueRank ?? 99;
      if (opp0Rank <= 2) return true;
      if (
        f1.length === 1 &&
        f0[0]!.difficulty >= 4 &&
        f1[0]!.difficulty >= 4
      ) {
        return true;
      }
    }
    return false;
  });
  check(
    "Doctor Suggest blocks signing players walking into an immediate Top-2 wall or back-to-back FDR>=4 walls",
    !badWallSigning,
    badWallSigning
      ? `suggested ${badWallSigning.webName}`
      : `checked ${allSuggestedIns.length} incoming suggestions`
  );

  // 5 FT Cap detection
  const fiveFtState = simulatePlannerHorizon(
    { ...simDraft, initialFreeTransfers: 5 },
    dataset
  ).get(testBaseGw)!;
  const fiveFtReport = computeDoctorSuggest({
    gwState: fiveFtState,
    dataset,
  });
  check(
    "Doctor Suggest detects 5 FT cap (`max_ft_use`) so a banked transfer is never wasted",
    fiveFtReport.verdictKind === "max_ft_use",
    `got ${fiveFtReport.verdictKind}`
  );

  // Free Hit switches Doctor Suggest to 1-GW shootout mode
  const fhStateForDoctor = simulatePlannerHorizon(
    {
      ...simDraft,
      decisions: {
        [String(testBaseGw)]: { transfers: [], chip: "freehit", lineup: null },
      },
    },
    dataset
  ).get(testBaseGw)!;
  const fhDoctorReport = computeDoctorSuggest({
    gwState: fhStateForDoctor,
    dataset,
  });
  check(
    "Doctor Suggest switches to 1-GW horizon (`horizonGwsCount = 1`) when Free Hit is active",
    fhDoctorReport.verdictKind === "chip_active" &&
      fhDoctorReport.horizonGwsCount === 1
  );

  // Bench Cover Tip detection when a zero-xP benchwarmer is started ahead of a fit starter on the bench
  const starterMidNode = baseState.starters.find(
    (s) => s.player.position.id === 3 && s.gwXpts >= 3.5
  );
  const benchMidSwap = dataset.players.find(
    (p) =>
      p.position.id === 3 &&
      (p.starts ?? 0) === 0 &&
      p.minutes === 0 &&
      !baseState.squad.some((s) => s.player.id === p.id) &&
      baseState.squad.filter((s) => s.player.team.id === p.team.id).length < 3
  );
  const existingBenchOutfield = baseState.bench.find(
    (b) => b.player.position.id === 3
  );
  if (starterMidNode && benchMidSwap && existingBenchOutfield) {
    const customSquad = simDraft.initialSquad.map((m) =>
      m.id === existingBenchOutfield.player.id
        ? { id: benchMidSwap.id, purchasePrice: benchMidSwap.nowCost }
        : m
    );
    const benchTestLineup = {
      starterIds: baseState.starters.map((s) =>
        s.player.id === starterMidNode.player.id
          ? benchMidSwap.id
          : s.player.id
      ),
      benchIds: baseState.bench.map((b) =>
        b.player.id === existingBenchOutfield.player.id
          ? starterMidNode.player.id
          : b.player.id
      ),
      captainId:
        baseState.captainId === starterMidNode.player.id
          ? baseState.viceCaptainId
          : baseState.captainId,
      viceCaptainId: baseState.viceCaptainId,
    };
    const benchTestState = simulatePlannerHorizon(
      {
        ...simDraft,
        initialSquad: customSquad,
        initialLineup: benchTestLineup,
      },
      dataset
    ).get(testBaseGw)!;
    const benchReport = computeDoctorSuggest({
      gwState: benchTestState,
      dataset,
    });
    check(
      "Doctor Suggest detects free Bench Cover fix before spending a transfer on a non-playing starter",
      benchReport.benchCoverTip !== null &&
        benchReport.benchCoverTip.benchIn.player.id ===
          starterMidNode.player.id,
      benchReport.benchCoverTip
        ? `${benchReport.benchCoverTip.benchIn.player.webName} (${benchReport.benchCoverTip.benchIn.gwXpts} xP) -> ${benchReport.benchCoverTip.starterOut.player.webName} (${benchReport.benchCoverTip.starterOut.gwXpts} xP)`
        : "null"
    );
  }

  // Target Player Route Solver: 2-Move Funding for an expensive unowned premium
  const zeroBankState = simulatePlannerHorizon(
    { ...simDraft, initialBank: 0 },
    dataset
  ).get(testBaseGw)!;
  const zeroSquadIds = new Set(zeroBankState.squad.map((s) => s.player.id));
  const expensiveTarget = dataset.players
    .filter((p) => !zeroSquadIds.has(p.id) && p.status === "a")
    .find((cand) => {
      const maxSameSell = Math.max(
        0,
        ...zeroBankState.squad
          .filter((s) => s.player.position.id === cand.position.id)
          .map((s) => s.sellingPrice)
      );
      return cand.nowCost >= maxSameSell + 8;
    });

  if (expensiveTarget) {
    const solved = solveTargetPlayerRoutes({
      targetPlayerId: expensiveTarget.id,
      gwState: zeroBankState,
      dataset,
    });
    const firstRoute = solved?.routes[0] ?? null;
    let routeExecOk = false;
    if (firstRoute) {
      const routeSim = simulatePlannerHorizon(
        {
          ...simDraft,
          initialBank: 0,
          decisions: {
            [String(testBaseGw)]: {
              transfers: firstRoute.legs.map((l) => ({
                outId: l.outPlayer.player.id,
                inId: l.inPlayer.id,
              })),
              chip: null,
              lineup: null,
            },
          },
        },
        dataset
      ).get(testBaseGw)!;
      routeExecOk =
        routeSim.bankTenths >= 0 &&
        routeSim.squad.some((s) => s.player.id === expensiveTarget.id);
    }
    check(
      "Target Player Solver finds legal multi-move funding route for expensive star & executes cleanly",
      Boolean(
        solved &&
          solved.minDirectDeficitTenths >= 8 &&
          firstRoute &&
          firstRoute.movesCount >= 2 &&
          routeExecOk
      ),
      firstRoute
        ? `${expensiveTarget.webName} via ${firstRoute.movesCount} moves (bankAfter=${firstRoute.bankAfterTenths})`
        : "no route"
    );
  }

  // Target Player Route Solver: 3/3 Club-Slot Unlocker (`club_unlock_2`)
  const clubCountsInZero = new Map<number, number>();
  for (const s of zeroBankState.squad) {
    clubCountsInZero.set(
      s.player.team.id,
      (clubCountsInZero.get(s.player.team.id) ?? 0) + 1
    );
  }
  const cappedClubId = Array.from(clubCountsInZero.entries()).find(
    ([, c]) => c === 3
  )?.[0];
  if (cappedClubId !== undefined) {
    const ownedPositionsOfCapped = new Set(
      zeroBankState.squad
        .filter((s) => s.player.team.id === cappedClubId)
        .map((s) => s.player.position.id)
    );
    const clubBlockedTarget = dataset.players.find(
      (p) =>
        p.team.id === cappedClubId &&
        !ownedPositionsOfCapped.has(p.position.id) &&
        !zeroSquadIds.has(p.id) &&
        p.status === "a"
    );
    if (clubBlockedTarget) {
      const clubSolved = solveTargetPlayerRoutes({
        targetPlayerId: clubBlockedTarget.id,
        gwState: zeroBankState,
        dataset,
      });
      const unlockRoute = clubSolved?.routes[0] ?? null;
      let clubRouteExecOk = false;
      if (unlockRoute) {
        const unlockSim = simulatePlannerHorizon(
          {
            ...simDraft,
            initialBank: 0,
            decisions: {
              [String(testBaseGw)]: {
                transfers: unlockRoute.legs.map((l) => ({
                  outId: l.outPlayer.player.id,
                  inId: l.inPlayer.id,
                })),
                chip: null,
                lineup: null,
              },
            },
          },
          dataset
        ).get(testBaseGw)!;
        clubRouteExecOk =
          unlockSim.bankTenths >= 0 &&
          unlockSim.squad.some((s) => s.player.id === clubBlockedTarget.id);
      }
      check(
        "Target Player Solver unlocks 3/3 capped club via ordered 2-move transfer sequence",
        Boolean(
          clubSolved &&
            clubSolved.clubCapBlockedDirect &&
            unlockRoute &&
            clubRouteExecOk
        ),
        unlockRoute
          ? `${clubBlockedTarget.webName} (${clubBlockedTarget.team.shortName}) unlocked via ${unlockRoute.routeKind}`
          : "no club unlock route"
      );
    }
  }

  // ── 7. Self-Learning Tactical Profiler & Live GW 14 Scenario Verification ──
  const deCuyper = dataset.players.find((p) => p.webName === "De Cuyper");
  if (deCuyper && deCuyper.minutes >= 240) {
    const dcBaseHaul = deCuyper.haulProbByGw?.[baseGw] ?? 0;
    const dcPeak3Haul = Math.max(
      dcBaseHaul,
      deCuyper.haulProbByGw?.[baseGw + 1] ?? 0,
      deCuyper.haulProbByGw?.[baseGw + 2] ?? 0
    );
    check(
      "Tactical Profiler detects OOP Winger-Defender (`De Cuyper` isOopAttacker + haulProb ceiling)",
      Boolean(
        deCuyper.tacticalProfile?.isOopAttacker &&
          deCuyper.tacticalProfile.oopIndex >= 0.6 &&
          dcBaseHaul >= 0.075 &&
          dcPeak3Haul >= 0.15
      ),
      `oopIndex=${deCuyper.tacticalProfile?.oopIndex}, baseHaul=${dcBaseHaul}, peak3Haul=${dcPeak3Haul}`
    );
  }

  if (muharemovic && muharemovic.minutes >= 270) {
    check(
      "Tactical Profiler detects DEFCON Monster (`Muharemovic` calibratedDefcon90 >= 9.2)",
      Boolean(
        muharemovic.tacticalProfile?.isDefconMonster &&
          muharemovic.tacticalProfile.calibratedDefcon90 >= 9.2
      ),
      `defcon90=${muharemovic.tacticalProfile?.calibratedDefcon90}`
    );
  }

  const bruno = dataset.players.find(
    (p) => p.webName === "B.Fernandes" && p.team.shortName === "MUN"
  );
  if (bruno && bruno.minutes >= 360) {
    check(
      "Tactical Profiler detects Club Talisman (`B.Fernandes` xGI share + penalties)",
      Boolean(
        bruno.tacticalProfile?.isClubTalisman &&
          bruno.tacticalProfile.clubXgiShare >= 0.19
      ),
      `xgiShare=${bruno.tacticalProfile?.clubXgiShare}`
    );
  }

  const arsTeam = dataset.teams.find((t) => t.shortName === "ARS");
  const cheTeam = dataset.teams.find((t) => t.shortName === "CHE");
  if (arsTeam && cheTeam && dataset.clubHealthByTeamId) {
    const arsHealth = dataset.clubHealthByTeamId[arsTeam.id];
    const cheHealth = dataset.clubHealthByTeamId[cheTeam.id];
    if (arsHealth && cheHealth && arsHealth.played >= 8 && cheHealth.played >= 8) {
      check(
        "True Matchup Vulnerability distinguishes Iron-Fortress Arsenal from leaky red-FDR Chelsea",
        arsHealth.defenceLeakinessRatio < 0.85 &&
          cheHealth.defenceLeakinessRatio >= 1.03 &&
          cheHealth.defenceLeakinessRatio - arsHealth.defenceLeakinessRatio >= 0.25,
        `ARS leak=${arsHealth.defenceLeakinessRatio} vs CHE leak=${cheHealth.defenceLeakinessRatio}`
      );
    }
  }

  // Exact User Screenshot Scenario (GW 14): XI with Raya, Calafiori, Van Hecke, Konsa, De Cuyper,
  // Rogers, B.Fernandes, Barnes, Calvert-Lewin, Haaland, N.Jackson + 1 injured bench mid
  const pickByName = (name: string, posId?: number) =>
    dataset.players.find(
      (p) =>
        p.webName === name && (posId === undefined || p.position.id === posId)
    );
  const xiNames: Array<[string, number]> = [
    ["Raya", 1],
    ["Calafiori", 2],
    ["Van Hecke", 2],
    ["Konsa", 2],
    ["De Cuyper", 2],
    ["Rogers", 3],
    ["B.Fernandes", 3],
    ["Barnes", 3],
    ["Calvert-Lewin", 4],
    ["Haaland", 4],
  ];
  const resolvedXi = xiNames
    .map(([nm, pos]) => pickByName(nm, pos))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const thirdFwd =
    pickByName("N.Jackson", 4) ??
    dataset.players.find(
      (p) =>
        p.position.id === 4 &&
        p.status === "a" &&
        !resolvedXi.some((x) => x.id === p.id) &&
        (p.xptsByGw[baseGw] ?? 0) >= 4.5
    );
  if (resolvedXi.length === 10 && thirdFwd && baseGw === 14) {
    const core11 = [...resolvedXi, thirdFwd];
    const usedIds11 = new Set(core11.map((p) => p.id));
    const clubCnt = new Map<number, number>();
    for (const p of core11) {
      clubCnt.set(p.team.id, (clubCnt.get(p.team.id) ?? 0) + 1);
    }
    const pickBenchFiller = (pos: number, wantInjured = false) =>
      dataset.players.find(
        (p) =>
          p.position.id === pos &&
          !usedIds11.has(p.id) &&
          (clubCnt.get(p.team.id) ?? 0) < 3 &&
          (wantInjured ? p.status === "i" : p.status === "a" && p.nowCost <= 46)
      );
    const bGk = pickBenchFiller(1);
    const bDef = pickBenchFiller(2);
    const bMidInj = pickBenchFiller(3, true);
    if (bGk) {
      usedIds11.add(bGk.id);
      clubCnt.set(bGk.team.id, (clubCnt.get(bGk.team.id) ?? 0) + 1);
    }
    if (bDef) {
      usedIds11.add(bDef.id);
      clubCnt.set(bDef.team.id, (clubCnt.get(bDef.team.id) ?? 0) + 1);
    }
    if (bMidInj) {
      usedIds11.add(bMidInj.id);
      clubCnt.set(bMidInj.team.id, (clubCnt.get(bMidInj.team.id) ?? 0) + 1);
    }
    const bMid2 = pickBenchFiller(3);

    if (bGk && bDef && bMidInj && bMid2) {
      const full15 = [...core11, bGk, bDef, bMidInj, bMid2];
      const gw14Draft = {
        ...simDraft,
        baseGw: 14,
        initialBank: 5,
        initialFreeTransfers: 1,
        initialSquad: full15.map((p) => ({ id: p.id, purchasePrice: p.nowCost })),
        initialLineup: {
          starterIds: core11.map((p) => p.id),
          benchIds: [bGk.id, bDef.id, bMidInj.id, bMid2.id],
          captainId: pickByName("Rogers", 3)!.id,
          viceCaptainId: pickByName("Haaland", 4)!.id,
        },
        decisions: {},
      };
      const gw14State = simulatePlannerHorizon(gw14Draft, dataset).get(14)!;
      const gw14Report = computeDoctorSuggest({
        gwState: gw14State,
        dataset,
      });
      const brunoHitSold = gw14Report.comboPlans.some(
        (pl) =>
          pl.extraHitCost > 0 &&
          pl.legs.some((l) => l.outPlayer.player.webName === "B.Fernandes")
      );
      const verdictHarmonious =
        gw14Report.verdictKind === "take_hit" ||
        gw14Report.comboPlans.every((pl) => pl.extraHitCost === 0);

      check(
        "GW 14 User Scenario: Haaland anchors Safe Captain (EO shield), surfaces real Differential, protects Bruno from -4 sell, and keeps Verdict/Plan harmonious",
        gw14Report.captaincy.normal?.node.player.webName === "Haaland" &&
          gw14Report.captaincy.aggressive !== null &&
          !brunoHitSold &&
          verdictHarmonious,
        `verdict=${gw14Report.verdictKind}, Safe=${gw14Report.captaincy.normal?.node.player.webName} (${gw14Report.captaincy.normal?.reasonKind}), Diff=${gw14Report.captaincy.aggressive?.node.player.webName} (${gw14Report.captaincy.aggressive?.reasonKind}), plans=${gw14Report.comboPlans.length}`
      );
    }
  }

  const longstaff = dataset.players.find(
    (p) => p.webName === "Longstaff" && p.team.shortName === "LEE"
  );
  if (longstaff && (longstaff.starts ?? 0) <= 4 && baseGw === 14) {
    const longstaffSuggested =
      doctorBase.comboPlans.some((pl) =>
        pl.legs.some((l) => l.inPlayer.id === longstaff.id)
      ) ||
      doctorBase.singleAlternatives.some((l) => l.inPlayer.id === longstaff.id);
    check(
      "Anti-fluke & >=50% starts gate caps 3/12-starts Longstaff realistically (<= 4.2 xP) & blocks transfer recommendation",
      (longstaff.xptsByGw[14] ?? 0) <= 4.2 && !longstaffSuggested,
      `Longstaff gw14=${longstaff.xptsByGw[14]}, suggested=${longstaffSuggested}`
    );
  }

  // --- DoctorFPL xPts 3.1 Regression Checks ---
  // 1. Club-Attack De-duplication & Smooth Bayesian Penalty Prior (zero cliff at 4 nineties)
  const eliteClub = synthesizeCalibratedClubStrength({
    id: 901,
    strength: 5,
    strengthAttackHome: 0,
    strengthAttackAway: 0,
    strengthDefHome: 0,
    strengthDefAway: 0,
    rawOverallHome: 5,
    rawOverallAway: 5,
    homePlayed: 6,
    homeGoalsFor: 15,
    homeGoalsAgainst: 4,
    awayPlayed: 6,
    awayGoalsFor: 11,
    awayGoalsAgainst: 6,
    teamTotalXg: 25,
    teamTotalXgc: 10,
    seasonPoints: 28,
    recent5Played: 5,
    recent5GoalsFor: 11,
    recent5GoalsAgainst: 4,
    recent5Points: 12,
  });
  const solidOpp = synthesizeCalibratedClubStrength({
    id: 902,
    strength: 4,
    strengthAttackHome: 0,
    strengthAttackAway: 0,
    strengthDefHome: 0,
    strengthDefAway: 0,
    rawOverallHome: 4,
    rawOverallAway: 4,
    homePlayed: 6,
    homeGoalsFor: 10,
    homeGoalsAgainst: 6,
    awayPlayed: 6,
    awayGoalsFor: 8,
    awayGoalsAgainst: 8,
    teamTotalXg: 18,
    teamTotalXgc: 14,
    seasonPoints: 20,
    recent5Played: 5,
    recent5GoalsFor: 8,
    recent5GoalsAgainst: 6,
    recent5Points: 9,
  });
  const weakClub = synthesizeCalibratedClubStrength({
    id: 903,
    strength: 2,
    strengthAttackHome: 0,
    strengthAttackAway: 0,
    strengthDefHome: 0,
    strengthDefAway: 0,
    rawOverallHome: 2,
    rawOverallAway: 2,
    homePlayed: 6,
    homeGoalsFor: 7,
    homeGoalsAgainst: 11,
    awayPlayed: 6,
    awayGoalsFor: 5,
    awayGoalsAgainst: 13,
    teamTotalXg: 12,
    teamTotalXgc: 24,
    seasonPoints: 10,
    recent5Played: 5,
    recent5GoalsFor: 4,
    recent5GoalsAgainst: 10,
    recent5Points: 4,
  });
  const synMap = new Map([
    [eliteClub.id, eliteClub],
    [solidOpp.id, solidOpp],
    [weakClub.id, weakClub],
  ]);
  const synAvgs = computeLeagueStrengthAverages(synMap.values());
  const synOppRef = {
    id: solidOpp.id,
    code: 1,
    name: "Solid",
    nameAr: null,
    shortName: "SOL",
    shortNameAr: null,
  };
  const synWeakRef = {
    id: weakClub.id,
    code: 2,
    name: "Weak",
    nameAr: null,
    shortName: "WEA",
    shortNameAr: null,
  };
  const eliteAwayAtt = calculatePlayerNextGwXpts(
    {
      positionId: 4,
      teamId: eliteClub.id,
      status: "a",
      chanceOfPlaying: 100,
      minutes: 990,
      starts: 11,
      teamFinishedFixtures: 12,
      form: 5.5,
      formSpark: [6, 5, 2, 8, 5],
      goalsScored: 6,
      assists: 2,
      expectedGoals: 6.2,
      expectedAssists: 1.8,
      defcon: 28,
      saves: 0,
      bonus: 8,
      yellowCards: 1,
      redCards: 0,
      penaltiesOrder: null,
      nextFixtures: [
        {
          fixtureId: 9001,
          gameweekId: 14,
          kickoffTime: "2026-12-05T15:00:00.000Z",
          opponent: synOppRef,
          isHome: false,
          difficulty: 4,
        },
      ],
    },
    14,
    synMap,
    synAvgs
  );
  const eliteHomeAtt = calculatePlayerNextGwXpts(
    {
      positionId: 4,
      teamId: eliteClub.id,
      status: "a",
      chanceOfPlaying: 100,
      minutes: 990,
      starts: 11,
      teamFinishedFixtures: 12,
      form: 5.5,
      formSpark: [6, 5, 2, 8, 5],
      goalsScored: 6,
      assists: 2,
      expectedGoals: 6.2,
      expectedAssists: 1.8,
      defcon: 28,
      saves: 0,
      bonus: 8,
      yellowCards: 1,
      redCards: 0,
      penaltiesOrder: null,
      nextFixtures: [
        {
          fixtureId: 9002,
          gameweekId: 14,
          kickoffTime: "2026-12-05T15:00:00.000Z",
          opponent: synWeakRef,
          isHome: true,
          difficulty: 2,
        },
      ],
    },
    14,
    synMap,
    synAvgs
  );
  const penBelow4 = calculatePlayerNextGwXpts(
    {
      positionId: 3,
      teamId: solidOpp.id,
      status: "a",
      chanceOfPlaying: 100,
      minutes: 351,
      starts: 4,
      teamFinishedFixtures: 5,
      form: 5.0,
      formSpark: [5, 6, 4, 5, null],
      goalsScored: 2,
      assists: 1,
      expectedGoals: 2.0,
      expectedAssists: 1.0,
      defcon: 24,
      saves: 0,
      bonus: 4,
      yellowCards: 1,
      redCards: 0,
      penaltiesOrder: 1,
      nextFixtures: [
        {
          fixtureId: 9003,
          gameweekId: 14,
          kickoffTime: "2026-12-05T15:00:00.000Z",
          opponent: synWeakRef,
          isHome: true,
          difficulty: 2,
        },
      ],
    },
    14,
    synMap,
    synAvgs
  );
  const penAbove4 = calculatePlayerNextGwXpts(
    {
      positionId: 3,
      teamId: solidOpp.id,
      status: "a",
      chanceOfPlaying: 100,
      minutes: 369,
      starts: 4,
      teamFinishedFixtures: 5,
      form: 5.0,
      formSpark: [5, 6, 4, 5, null],
      goalsScored: 2,
      assists: 1,
      expectedGoals: 2.1,
      expectedAssists: 1.05,
      defcon: 25,
      saves: 0,
      bonus: 4,
      yellowCards: 1,
      redCards: 0,
      penaltiesOrder: 1,
      nextFixtures: [
        {
          fixtureId: 9003,
          gameweekId: 14,
          kickoffTime: "2026-12-05T15:00:00.000Z",
          opponent: synWeakRef,
          isHome: true,
          difficulty: 2,
        },
      ],
    },
    14,
    synMap,
    synAvgs
  );
  check(
    "xPts 3.1 Club-Attack De-duplication & Smooth Penalty Prior (no 4-ninety cliff)",
    eliteHomeAtt.total > eliteAwayAtt.total + 1.0 &&
      Math.abs(penAbove4.total - penBelow4.total) <= 0.25,
    `eliteAway=${eliteAwayAtt.total}, eliteHome=${eliteHomeAtt.total}, pen3.9=${penBelow4.total}, pen4.1=${penAbove4.total}`
  );

  // 2. Official FPL Return-Date Parsing, Mid-GW Ban Expiry & 75% Knock Horizon Recovery
  const parsedDec5 = parseFplNewsReturnInfo(
    "Suspended until 5 Dec",
    Date.UTC(2026, 11, 2)
  );
  const parsedJan4 = parseFplNewsReturnInfo(
    "Suspended until 4 Jan",
    Date.UTC(2026, 11, 28)
  );
  check(
    "FPL news return-date parser resolves Dec & cross-year Jan dates accurately",
    parsedDec5.kind === "suspended_until" &&
      parsedDec5.returnUtcMs === Date.UTC(2026, 11, 5) &&
      parsedJan4.kind === "suspended_until" &&
      parsedJan4.returnUtcMs === Date.UTC(2027, 0, 4),
    `dec5=${parsedDec5.returnUtcMs}, jan4=${parsedJan4.returnUtcMs}`
  );

  const thiagoLive = dataset.players.find(
    (p) =>
      p.webName === "Thiago" &&
      p.status === "s" &&
      (p.news ?? "").toLowerCase().includes("suspended until 5 dec")
  );
  if (thiagoLive && baseGw === 14) {
    check(
      "Midweek GW 13 ban expiring 5 Dec restores full GW 14 eligibility & xPts (Thiago)",
      thiagoLive.returnFromGw === 14 && (thiagoLive.xptsByGw[14] ?? 0) >= 3.2,
      `Thiago returnFromGw=${thiagoLive.returnFromGw}, gw14=${thiagoLive.xptsByGw[14]}`
    );
  }

  const riceLive = dataset.players.find(
    (p) => p.webName === "Rice" && p.status === "d" && p.chanceOfPlaying === 75
  );
  if (riceLive && baseGw === 14) {
    const gw15Rice = riceLive.xptsByGw[15] ?? 0;
    const gw16Rice = riceLive.xptsByGw[16] ?? 0;
    check(
      "75% doubtful starter (Rice) recovers availability across GW 15..16 instead of freezing at 75%",
      gw15Rice >= 2.8 && gw16Rice >= 2.8,
      `Rice gw14=${riceLive.xptsByGw[14]}, gw15=${gw15Rice}, gw16=${gw16Rice}`
    );
  }

  // 3. Synthetic 1-GW Suspended Star in GW 14 (returning GW 15) -> Bench Cover, NOT -4 panic sell!
  const haalandLive = dataset.players.find(
    (p) => p.webName === "Haaland" && p.position.id === 4
  );
  if (haalandLive && baseGw === 14) {
    const haaland1GwBan = {
      ...haalandLive,
      status: "s",
      chanceOfPlaying: 0,
      news: "Suspended until 12 Dec",
      returnFromGw: 15,
      xptsByGw: {
        ...haalandLive.xptsByGw,
        14: 0,
        15: Math.max(5.5, haalandLive.xptsByGw[15] ?? 5.5),
        16: Math.max(5.5, haalandLive.xptsByGw[16] ?? 5.5),
      },
    };
    const bannedDataset = {
      ...dataset,
      players: dataset.players.map((p) =>
        p.id === haalandLive.id ? haaland1GwBan : p
      ),
    };
    const banBenchFwd = bannedDataset.players.find(
      (p) =>
        p.position.id === 4 &&
        p.status === "a" &&
        (p.xptsByGw[14] ?? 0) >= 3.8 &&
        !simDraft.initialSquad.some((m) => m.id === p.id)
    );
    if (banBenchFwd) {
      const banSquad = [...simDraft.initialSquad];
      const fwdIndices = banSquad
        .map((m, idx) => ({
          idx,
          pos: bannedDataset.players.find((p) => p.id === m.id)?.position.id,
        }))
        .filter((x) => x.pos === 4)
        .map((x) => x.idx);
      if (fwdIndices.length >= 2) {
        banSquad[fwdIndices[0]!] = {
          id: haaland1GwBan.id,
          purchasePrice: haaland1GwBan.nowCost,
        };
        banSquad[fwdIndices[1]!] = {
          id: banBenchFwd.id,
          purchasePrice: banBenchFwd.nowCost,
        };
        const banDraft = {
          ...simDraft,
          baseGw: 14,
          initialBank: 5,
          initialFreeTransfers: 1,
          initialSquad: banSquad,
          initialLineup: {
            starterIds: [
              ...simDraft.initialLineup.starterIds.filter(
                (id) =>
                  id !== simDraft.initialSquad[fwdIndices[0]!]!.id &&
                  id !== simDraft.initialSquad[fwdIndices[1]!]!.id
              ),
              haaland1GwBan.id,
            ].slice(0, 11),
            benchIds: [
              ...simDraft.initialLineup.benchIds.filter(
                (id) =>
                  id !== simDraft.initialSquad[fwdIndices[0]!]!.id &&
                  id !== simDraft.initialSquad[fwdIndices[1]!]!.id
              ),
              banBenchFwd.id,
            ].slice(0, 4),
            captainId: null,
            viceCaptainId: null,
          },
          decisions: {},
        };
        const banSim = simulatePlannerHorizon(banDraft, bannedDataset);
        const banGw14 = banSim.get(14)!;
        const banGw15 = banSim.get(15)!;
        const banNode14 = banGw14.squad.find((s) => s.player.id === haaland1GwBan.id);
        const banNode15 = banGw15.squad.find((s) => s.player.id === haaland1GwBan.id);
        const banReport = computeDoctorSuggest({
          gwState: banGw14,
          dataset: bannedDataset,
        });
        const soldHaalandForHit = banReport.comboPlans.some(
          (pl) =>
            pl.extraHitCost > 0 &&
            pl.legs.some((l) => l.outPlayer.player.id === haaland1GwBan.id)
        );
        check(
          "1-GW suspended star is flagged only in GW 14, recovers in GW 15, and is never panic-sold for -4 when bench cover exists",
          banNode14?.isFlaggedOut === true &&
            banNode15?.isFlaggedOut === false &&
            !soldHaalandForHit &&
            resolvePlayerReturnFromGw(
              {
                positionId: 4,
                teamId: haalandLive.team.id,
                status: "s",
                chanceOfPlaying: 0,
                minutes: 900,
                starts: 10,
                teamFinishedFixtures: 12,
                form: 6,
                formSpark: [6, 6, 6, 6, 6],
                goalsScored: 10,
                assists: 2,
                expectedGoals: 9,
                expectedAssists: 2,
                defcon: 20,
                saves: 0,
                bonus: 12,
                yellowCards: 5,
                redCards: 0,
                penaltiesOrder: 1,
                news: "Suspended until 12 Dec",
                openGameweekId: 14,
                referenceTimeMs: Date.UTC(2026, 11, 2),
                nextFixtures: haalandLive.nextFixtures,
              },
              14
            ) === 15,
          `gw14Out=${banNode14?.isFlaggedOut}, gw15Out=${banNode15?.isFlaggedOut}, hitSold=${soldHaalandForHit}`
        );
      }
    }
  }

  // 4. January Intra-PL Transfer Protection (stitched recentClubMinutes avoids false dropped_risk)
  const janIntraPlProfile = computePlayerTacticalProfile({
    positionId: 3,
    teamId: eliteClub.id,
    status: "a",
    chanceOfPlaying: 100,
    minutes: 1800,
    starts: 20,
    teamFinishedFixtures: 21,
    form: 5.2,
    formSpark: [5, 7, 3, 6, 5],
    goalsScored: 8,
    assists: 5,
    expectedGoals: 7.4,
    expectedAssists: 4.8,
    defcon: 110,
    saves: 0,
    bonus: 12,
    yellowCards: 2,
    redCards: 0,
    penaltiesOrder: null,
    nextFixtures: [],
    recentClubMinutes: [90, 90, 88, 90, 90, 90],
  });
  check(
    "January intra-PL transfer with stitched prior-club minutes is not misclassified as dropped_risk",
    janIntraPlProfile.trajectory !== "dropped_risk",
    `trajectory=${janIntraPlProfile.trajectory}`
  );

  // --- Chip Strategy 3.0, Smart Rotation Lens & Below-Pitch FDR/Fixtures Checks ---
  const radarWithHealth = computeChipWindowRadar(
    multiGwSim,
    testBaseGw,
    dataset.optimalXiXptsByGw,
    dataset.teamFixtures,
    dataset.clubHealthByTeamId
  );
  const bbTip3 = radarWithHealth.tips.find(
    (t) => t.code === "bboost" && !t.blockedReason
  );
  const bbState3 = bbTip3 ? multiGwSim.get(bbTip3.gameweekId) : null;
  check(
    "Chip Strategy 3.0 keeps Bench Boost gainPts strictly honest to actual benchXpts & TC avoids GKPs",
    (!bbTip3 ||
      !bbState3 ||
      Math.abs(bbTip3.gainPts - bbState3.benchXpts) <= 0.11) &&
      (!radarWithHealth.bestTripleCaptainGw ||
        radarWithHealth.bestTripleCaptainGw.player.position.id !== 1),
    bbTip3 && bbState3
      ? `bbGain=${bbTip3.gainPts} vs benchXpts=${bbState3.benchXpts}, tc=${radarWithHealth.bestTripleCaptainGw?.player.webName}`
      : "bb blocked / no tc"
  );

  // Banked 5 FT with 3 flagged players must NOT trigger premature Crisis Wildcard
  const flaggedPool = dataset.players
    .filter(
      (p) =>
        p.status === "i" && !simDraft.initialSquad.some((m) => m.id === p.id)
    )
    .slice(0, 3);
  if (flaggedPool.length === 3) {
    const crisisSquad = [...simDraft.initialSquad];
    let replaced = 0;
    for (const fl of flaggedPool) {
      const idx = crisisSquad.findIndex(
        (m) =>
          dataset.players.find((p) => p.id === m.id)?.position.id ===
            fl.position.id && !flaggedPool.some((f) => f.id === m.id)
      );
      if (idx >= 0) {
        crisisSquad[idx] = { id: fl.id, purchasePrice: fl.nowCost };
        replaced += 1;
      }
    }
    if (replaced === 3) {
      const sim5Ft = simulatePlannerHorizon(
        {
          ...simDraft,
          initialFreeTransfers: 5,
          initialSquad: crisisSquad,
          initialLineup: {
            starterIds: [],
            benchIds: [],
            captainId: null,
            viceCaptainId: null,
          },
        },
        dataset
      );
      const radar5Ft = computeChipWindowRadar(
        sim5Ft,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        dataset.teamFixtures,
        dataset.clubHealthByTeamId
      );
      const wc5Ft = radar5Ft.tips.find((t) => t.code === "wildcard");
      check(
        "Chip Strategy 3.0 respects 5 banked Free Transfers & avoids premature Crisis Wildcard",
        wc5Ft?.wcReason !== "crisis",
        `wcGw=${wc5Ft?.gameweekId}, reason=${wc5Ft?.wcReason}`
      );
    }
  }

  // Free Hit detects unowned League Double GW surge (`fhReason === "dgw_surge"`) when FH is the active chip left
  const syntheticDgwFixtures: typeof dataset.teamFixtures = {};
  const fhOnlySim = simulatePlannerHorizon(
    {
      ...simDraft,
      historicalChips: [
        { code: "wildcard", event: 6 },
        { code: "bboost", event: 9 },
        { code: "3xc", event: 11 },
      ],
    },
    dataset
  );
  const ownedTeamIds = new Set(
    (fhOnlySim.get(testBaseGw)?.starters ?? []).map((s) => s.player.team.id)
  );
  const nonOwnedTeams = dataset.teams
    .filter((t) => !ownedTeamIds.has(t.id))
    .slice(0, 6);
  const dgwTestGw = Math.min(18, testBaseGw + 2);
  for (const [tidStr, byGw] of Object.entries(dataset.teamFixtures)) {
    const tid = Number(tidStr);
    syntheticDgwFixtures[tid] = { ...byGw };
    if (nonOwnedTeams.some((nt) => nt.id === tid)) {
      const existing = byGw[dgwTestGw] ?? [];
      if (existing.length === 1) {
        syntheticDgwFixtures[tid]![dgwTestGw] = [
          existing[0]!,
          { ...existing[0]!, fixtureId: existing[0]!.fixtureId + 90_000 },
        ];
      }
    }
  }
  const dgwOptimalXi = {
    ...dataset.optimalXiXptsByGw,
    [dgwTestGw]: (dataset.optimalXiXptsByGw[dgwTestGw] ?? 68) + 26,
  };
  const dgwFhRadar = computeChipWindowRadar(
    fhOnlySim,
    testBaseGw,
    dgwOptimalXi,
    syntheticDgwFixtures,
    dataset.clubHealthByTeamId
  );
  const fhDgwTip = dgwFhRadar.tips.find((t) => t.code === "freehit");
  check(
    "Chip Strategy 3.0 Free Hit detects unowned League Double GW surge (`fhReason === dgw_surge`)",
    nonOwnedTeams.length < 4 ||
      (fhDgwTip?.gameweekId === dgwTestGw && fhDgwTip?.fhReason === "dgw_surge"),
    `fhGw=${fhDgwTip?.gameweekId}, reason=${fhDgwTip?.fhReason}, dgwTeams=${fhDgwTip?.dgwTeamsCount}`
  );

  // Chip Strategy 4.0 invariants:
  // (a) Single-GW TC rejects Defenders (even OOP) & prevents weak 4.8 xP punts from beating elite 6.9 xP striker.
  // (b) Future-GW 4-yellow tightrope risk: prefers confirmed-available `activeGw` over gambling 3 GWs ahead.
  // (c) Fortress / Gritty-Away protection: 6.5 xP attacker vs bottom-4 leaking defence (`IPS H`) beats
  //     6.7 xP striker vs Iron Fortress (`HUL H`, 0.79) & 6.9 xP gritty Away FDR-3 (`EVE A`).
  // (d) Double-GW Defender unlock: elite Defender with 2 weak DGW opponents qualifies & wins TC cleanly.
  // (e) `WC -> BB (DGW)` pre-DGW chain: unlocks DGW Bench Boost paired with preceding Wildcard even
  //     when the manager's current pre-WC bench has 2 dead fodder players!
  const tcBaseState = multiGwSim.get(testBaseGw);
  if (tcBaseState && testBaseGw <= 16) {
    const tcFwd = tcBaseState.starters.find((s) => s.player.position.id === 4);
    const tcMid = tcBaseState.starters.find((s) => s.player.position.id === 3);
    const tcDef = tcBaseState.starters.find((s) => s.player.position.id === 2);
    if (tcFwd && tcMid && tcDef) {
      const makeTcTile = (
        gwId: number,
        isHome: boolean,
        difficulty: 2 | 3,
        oppShort: string,
        oppIdOverride?: number,
        fxSalt = 0
      ) => ({
        fixtureId: 910_000 + gwId * 10 + fxSalt,
        gameweekId: gwId,
        opponentId: oppIdOverride ?? 99_900 + difficulty,
        opponentCode: 1,
        opponentShort: oppShort,
        isHome,
        difficulty,
        kickoffTime: null,
      });
      const syntheticHealth: Record<number, NonNullable<typeof dataset.clubHealthByTeamId>[number]> = {
        // Bottom-tier leaking defence (`IPS`/`MUN`/`CRY`, 1.49)
        99_902: {
          leagueRank: 19,
          played: 15,
          seasonPoints: 11,
          seasonPpg: 0.73,
          recent5Played: 5,
          recent5Points: 2,
          recent5Gf: 4,
          recent5Ga: 13,
          defenceLeakinessRatio: 1.49,
          attackStrengthRatio: 0.9,
          defTrend: "leaking",
          attTrend: "steady",
        },
        // Gritty neutral/mid-table defence (`EVE`, 1.06)
        99_903: {
          leagueRank: 13,
          played: 15,
          seasonPoints: 18,
          seasonPpg: 1.2,
          recent5Played: 5,
          recent5Points: 5,
          recent5Gf: 6,
          recent5Ga: 11,
          defenceLeakinessRatio: 1.06,
          attackStrengthRatio: 0.92,
          defTrend: "leaking",
          attTrend: "steady",
        },
        // Iron-Fortress top-6 defence (`HUL`, 0.79)
        99_904: {
          leagueRank: 6,
          played: 15,
          seasonPoints: 24,
          seasonPpg: 1.6,
          recent5Played: 5,
          recent5Points: 11,
          recent5Gf: 7,
          recent5Ga: 3,
          defenceLeakinessRatio: 0.79,
          attackStrengthRatio: 0.89,
          defTrend: "fortress",
          attTrend: "steady",
          no2PlusStreak: 3,
        },
      };
      const tcOnlyChips = {
        wildcard: { code: "wildcard" as const, half: 1 as const, status: "used_official" as const, usedInGw: 4, expiresAfterGw: 19 },
        bboost: { code: "bboost" as const, half: 1 as const, status: "used_official" as const, usedInGw: 8, expiresAfterGw: 19 },
        freehit: { code: "freehit" as const, half: 1 as const, status: "used_official" as const, usedInGw: 10, expiresAfterGw: 19 },
        "3xc": { code: "3xc" as const, half: 1 as const, status: "available" as const, usedInGw: null, expiresAfterGw: 19 },
      };
      const makeQuietBench = (g: number) =>
        tcBaseState.bench.map((b) => ({
          ...b,
          gwXpts: 2.5,
          gwFixtures: [makeTcTile(g, true, 3, "EVE", 99_903)],
        }));

      // (a) Single-GW TC rejects OOP DEF & weak 4.8 xP punt vs elite 6.9 xP striker
      const synthHorizonNoDouble = new Map<number, typeof tcBaseState>();
      for (let g = testBaseGw; g <= 19; g += 1) {
        const isPeakFwdGw = g === testBaseGw + 2;
        const starters = tcBaseState.starters.map((s) => {
          if (s.player.id === tcFwd.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: isPeakFwdGw ? 6.9 : 5.4,
              gwFixtures: [makeTcTile(g, false, 3, "EVE", 99_903)],
              player: {
                ...s.player,
                form: 6.2,
                formSpark: [8, 7, 9, 6, 8] as typeof s.player.formSpark,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: isPeakFwdGw ? 0.3 : 0.16 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  isClubTalisman: true,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          if (s.player.id === tcDef.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: 6.3,
              gwFixtures: [makeTcTile(g, true, 2, "MUN", 99_902)],
              player: {
                ...s.player,
                form: 5.0,
                formSpark: [6, 5, 6, 5, 6] as typeof s.player.formSpark,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: 0.2 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  isOopAttacker: true,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          if (s.player.id === tcMid.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: 4.8,
              gwFixtures: [makeTcTile(g, true, 2, "CRY", 99_902)],
              player: {
                ...s.player,
                form: 4.5,
                formSpark: [5, 5, 5, 5, 5] as typeof s.player.formSpark,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: 0.15 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          return { ...s, gwXpts: 3.0, gwFixtures: [makeTcTile(g, true, 3, "EVE", 99_903)] };
        });
        const bench = makeQuietBench(g);
        synthHorizonNoDouble.set(g, {
          ...tcBaseState,
          gameweekId: g,
          activeChip: null,
          starters,
          bench,
          squad: [...starters, ...bench],
          chips: tcOnlyChips,
        });
      }
      const noDoubleRadar = computeChipWindowRadar(
        synthHorizonNoDouble,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        undefined,
        syntheticHealth
      );
      check(
        "Chip Strategy 4.0 TC rejects Single-GW Defenders & keeps 6.9 xP striker above 4.8 xP Home F2 punt",
        noDoubleRadar.bestTripleCaptainGw?.player.id === tcFwd.player.id &&
          noDoubleRadar.bestTripleCaptainGw?.gameweekId === testBaseGw + 2,
        `picked=${noDoubleRadar.bestTripleCaptainGw?.player.webName}@GW${noDoubleRadar.bestTripleCaptainGw?.gameweekId}`
      );

      // (b) 4-yellow tightrope attacker with equal 6.5 xP / 27% Home F2 in `testBaseGw` vs `testBaseGw + 3`
      const synthHorizonTightrope = new Map<number, typeof tcBaseState>();
      for (let g = testBaseGw; g <= 19; g += 1) {
        const isHomePlumGw = g === testBaseGw || g === testBaseGw + 3;
        const starters = tcBaseState.starters.map((s) => {
          if (s.player.id === tcMid.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: isHomePlumGw ? 6.5 : 4.3,
              gwFixtures: [makeTcTile(g, true, 2, g === testBaseGw ? "IPS" : "MUN", 99_902)],
              player: {
                ...s.player,
                form: 5.0,
                formSpark: [5, 5, 5, 5, 5] as typeof s.player.formSpark,
                yellowCards: 4,
                penaltiesOrder: 1,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: isHomePlumGw ? 0.27 : 0.12 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  onSuspensionTightrope: true,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          return { ...s, gwXpts: 3.2, gwFixtures: [makeTcTile(g, true, 3, "EVE", 99_903)] };
        });
        const bench = makeQuietBench(g);
        synthHorizonTightrope.set(g, {
          ...tcBaseState,
          gameweekId: g,
          activeChip: null,
          starters,
          bench,
          squad: [...starters, ...bench],
          chips: tcOnlyChips,
        });
      }
      const tightropeRadar = computeChipWindowRadar(
        synthHorizonTightrope,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        undefined,
        syntheticHealth
      );
      check(
        "Chip Strategy 4.0 TC discounts future-GW 4-yellow tightrope risk before GW19 cutoff (prefers confirmed GW now)",
        tightropeRadar.bestTripleCaptainGw?.player.id === tcMid.player.id &&
          tightropeRadar.bestTripleCaptainGw?.gameweekId === testBaseGw,
        `picked=${tightropeRadar.bestTripleCaptainGw?.player.webName}@GW${tightropeRadar.bestTripleCaptainGw?.gameweekId}`
      );

      // (c) Fortress & Gritty-Away protection: 6.5 xP Home attacker vs leaking bottom-4 (`IPS H`)
      // beats 6.7 xP striker vs Iron Fortress (`HUL H`, 0.79) AND 6.9 xP gritty Away FDR-3 (`EVE A`).
      const synthHorizonExploit = new Map<number, typeof tcBaseState>();
      for (let g = testBaseGw; g <= 19; g += 1) {
        const isHomeFortressGw = g === testBaseGw;
        const isAwayGrittyGw = g === testBaseGw + 2;
        const starters = tcBaseState.starters.map((s) => {
          if (s.player.id === tcFwd.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: isHomeFortressGw ? 6.7 : isAwayGrittyGw ? 6.9 : 5.5,
              gwFixtures: [
                isHomeFortressGw
                  ? makeTcTile(g, true, 3, "HUL", 99_904)
                  : makeTcTile(g, false, 3, "EVE", 99_903),
              ],
              player: {
                ...s.player,
                form: 6.2,
                formSpark: [8, 7, 9, 6, 8] as typeof s.player.formSpark,
                haulProbByGw: {
                  ...(s.player.haulProbByGw ?? {}),
                  [g]: isHomeFortressGw ? 0.26 : isAwayGrittyGw ? 0.3 : 0.18,
                },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  isClubTalisman: true,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          if (s.player.id === tcMid.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: isHomeFortressGw ? 6.5 : 4.3,
              gwFixtures: [makeTcTile(g, true, 2, "IPS", 99_902)],
              player: {
                ...s.player,
                form: 5.0,
                formSpark: [6, 5, 7, 5, 6] as typeof s.player.formSpark,
                penaltiesOrder: 1,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: isHomeFortressGw ? 0.27 : 0.12 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          return { ...s, gwXpts: 3.2, gwFixtures: [makeTcTile(g, true, 3, "EVE", 99_903)] };
        });
        const bench = makeQuietBench(g);
        synthHorizonExploit.set(g, {
          ...tcBaseState,
          gameweekId: g,
          activeChip: null,
          starters,
          bench,
          squad: [...starters, ...bench],
          chips: tcOnlyChips,
        });
      }
      const exploitRadar = computeChipWindowRadar(
        synthHorizonExploit,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        undefined,
        syntheticHealth
      );
      check(
        "Chip Strategy 4.0 TC targets leaking bottom-4 Home attacker (6.5 xP IPS H) over Fortress (HUL H) & gritty Away (EVE A)",
        exploitRadar.bestTripleCaptainGw?.player.id === tcMid.player.id &&
          exploitRadar.bestTripleCaptainGw?.gameweekId === testBaseGw,
        `picked=${exploitRadar.bestTripleCaptainGw?.player.webName}@GW${exploitRadar.bestTripleCaptainGw?.gameweekId}`
      );

      // (d) Double-GW Defender unlock: elite DEF facing 2 weak teams (`IPS(H)+MUN(H)`, 11.4 xP) wins DGW TC
      const synthHorizonDgwDef = new Map<number, typeof tcBaseState>();
      const dgwDefGw = testBaseGw + 1;
      for (let g = testBaseGw; g <= 19; g += 1) {
        const starters = tcBaseState.starters.map((s) => {
          if (s.player.id === tcDef.player.id && g === dgwDefGw) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: 11.4,
              gwFixtures: [
                makeTcTile(g, true, 2, "IPS", 99_902, 1),
                makeTcTile(g, true, 2, "MUN", 99_902, 2),
              ],
              player: {
                ...s.player,
                form: 6.0,
                formSpark: [6, 7, 6, 8, 6] as typeof s.player.formSpark,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: 0.54 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  isOopAttacker: false,
                  onSuspensionTightrope: false,
                  trajectory: "steady" as const,
                  formState: "steady" as const,
                },
              },
            };
          }
          if (s.player.id === tcMid.player.id) {
            return {
              ...s,
              isFlaggedOut: false,
              isDoubtful: false,
              gwXpts: 6.2,
              gwFixtures: [makeTcTile(g, true, 2, "IPS", 99_902)],
              player: {
                ...s.player,
                haulProbByGw: { ...(s.player.haulProbByGw ?? {}), [g]: 0.24 },
                rotationRiskByGw: { ...(s.player.rotationRiskByGw ?? {}), [g]: "low" as const },
                tacticalProfile: {
                  ...s.player.tacticalProfile!,
                  onSuspensionTightrope: false,
                },
              },
            };
          }
          return { ...s, gwXpts: 3.2, gwFixtures: [makeTcTile(g, true, 3, "EVE", 99_903)] };
        });
        const bench = makeQuietBench(g);
        synthHorizonDgwDef.set(g, {
          ...tcBaseState,
          gameweekId: g,
          activeChip: null,
          starters,
          bench,
          squad: [...starters, ...bench],
          chips: tcOnlyChips,
        });
      }
      const dgwDefRadar = computeChipWindowRadar(
        synthHorizonDgwDef,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        undefined,
        syntheticHealth
      );
      check(
        "Chip Strategy 4.0 TC unlocks elite Defenders in Double Gameweeks (2 easy fixtures beats 6.2 xP SGW MID)",
        dgwDefRadar.bestTripleCaptainGw?.player.id === tcDef.player.id &&
          dgwDefRadar.bestTripleCaptainGw?.gameweekId === dgwDefGw,
        `picked=${dgwDefRadar.bestTripleCaptainGw?.player.webName}@GW${dgwDefRadar.bestTripleCaptainGw?.gameweekId}`
      );

      // (e) `WC -> BB (DGW)` chain unlocks even when current pre-WC bench has 2 dead 0-xP fodder players!
      const synthHorizonWcBbDgw = new Map<number, typeof tcBaseState>();
      const dgwBbGw = testBaseGw + 2;
      for (let g = testBaseGw; g <= 19; g += 1) {
        const deadPreWcBench = tcBaseState.bench.map((b, idx) =>
          idx < 2
            ? { ...b, isFlaggedOut: true, gwXpts: 0 }
            : { ...b, isFlaggedOut: false, isDoubtful: false, gwXpts: 3.0 }
        );
        synthHorizonWcBbDgw.set(g, {
          ...tcBaseState,
          gameweekId: g,
          activeChip: null,
          bench: deadPreWcBench,
          benchXpts: 6.0,
          squad: [...tcBaseState.starters, ...deadPreWcBench],
          chips: {
            wildcard: { code: "wildcard", half: 1, status: "available", usedInGw: null, expiresAfterGw: 19 },
            bboost: { code: "bboost", half: 1, status: "available", usedInGw: null, expiresAfterGw: 19 },
            freehit: { code: "freehit", half: 1, status: "used_official", usedInGw: 10, expiresAfterGw: 19 },
            "3xc": { code: "3xc", half: 1, status: "used_official", usedInGw: 11, expiresAfterGw: 19 },
          },
        });
      }
      const wcBbDgwFixtures: typeof dataset.teamFixtures = {};
      for (const [tidStr, byGw] of Object.entries(dataset.teamFixtures)) {
        const tid = Number(tidStr);
        wcBbDgwFixtures[tid] = { ...byGw };
        if (tid <= 6) {
          const ex = byGw[dgwBbGw] ?? [];
          if (ex.length === 1) {
            wcBbDgwFixtures[tid]![dgwBbGw] = [
              ex[0]!,
              { ...ex[0]!, fixtureId: ex[0]!.fixtureId + 95_000 },
            ];
          }
        }
      }
      const wcBbDgwRadar = computeChipWindowRadar(
        synthHorizonWcBbDgw,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        wcBbDgwFixtures,
        dataset.clubHealthByTeamId
      );
      const wcTipDgw = wcBbDgwRadar.tips.find((t) => t.code === "wildcard" && !t.blockedReason);
      const bbTipDgw = wcBbDgwRadar.tips.find((t) => t.code === "bboost" && !t.blockedReason);
      check(
        "Chip Strategy 4.0 unlocks `WC (DGW-1) -> BB (DGW)` pre-DGW chain even when pre-WC bench has 2 dead players",
        Boolean(
          wcTipDgw &&
            bbTipDgw &&
            bbTipDgw.gameweekId === dgwBbGw &&
            bbTipDgw.isDgwChip &&
            bbTipDgw.requiresPrecedingWc === true &&
            wcTipDgw.gameweekId >= dgwBbGw - 2 &&
            wcTipDgw.gameweekId < dgwBbGw
        ),
        `wc=GW${wcTipDgw?.gameweekId}(${wcTipDgw?.wcReason}), bb=GW${bbTipDgw?.gameweekId}(dgw=${bbTipDgw?.isDgwChip}, reqWc=${bbTipDgw?.requiresPrecedingWc})`
      );
    }
  }

  // Smart Rotation Risk & Last-5 Match Roles populated across all 675 players
  const allHaveRotationData = dataset.players.every(
    (p) =>
      Array.isArray(p.recent5Roles) &&
      p.recent5Roles.length <= 5 &&
      (p.rotationRiskByGw?.[baseGw] === "low" ||
        p.rotationRiskByGw?.[baseGw] === "medium" ||
        p.rotationRiskByGw?.[baseGw] === "high")
  );
  const nailedCheckPlayer = dataset.players.find(
    (p) => p.webName === "Haaland" && p.position.id === 4
  );
  const deadBenchCheckPlayer = dataset.players.find(
    (p) => p.minutes === 0 && (p.starts ?? 0) === 0 && p.teamFinishedFixtures >= 4
  );
  check(
    "Smart Rotation Risk & recent5Roles populate cleanly for all 675 players (nailed=low, unused=high)",
    allHaveRotationData &&
      (!nailedCheckPlayer || nailedCheckPlayer.rotationRiskByGw?.[baseGw] === "low") &&
      (!deadBenchCheckPlayer || deadBenchCheckPlayer.rotationRiskByGw?.[baseGw] === "high"),
    `haaland=${nailedCheckPlayer?.rotationRiskByGw?.[baseGw]}, unused=${deadBenchCheckPlayer?.rotationRiskByGw?.[baseGw]}`
  );

  // Rotation Risk Model 2.0 — Live Player & Synthetic Tier Verification
  const manzambiLive = dataset.players.find((p) => p.webName === "Manzambi");
  const mbeumoLive = dataset.players.find((p) => p.webName === "Mbeumo");
  const schadeLive = dataset.players.find((p) => p.webName === "Schade");
  const riceRotLive = dataset.players.find((p) => p.webName === "Rice");

  const manzambiRoles = manzambiLive?.recent5Roles ?? [];
  const manzambiStartsIn5 = manzambiRoles.filter((r) => r === "start").length;
  check(
    "Rotation Risk 2.0 recognizes Manzambi's sub-60 start threshold & low risk when starting regularly (not false high)",
    !manzambiLive ||
      manzambiStartsIn5 < 4 ||
      manzambiRoles[manzambiRoles.length - 1] !== "start" ||
      (manzambiRoles.length === 5 &&
        manzambiLive.rotationRiskByGw?.[baseGw] === "low"),
    manzambiLive
      ? `roles=[${manzambiRoles.join(",")}], risk=${manzambiLive.rotationRiskByGw?.[baseGw]}`
      : "Manzambi not found"
  );

  const mbeumoSubLast2 =
    mbeumoLive &&
    (mbeumoLive.recent5Roles ?? []).slice(-2).every((r) => r === "sub");
  const schadeSubLast2 =
    schadeLive &&
    (schadeLive.recent5Roles ?? []).slice(-2).every((r) => r === "sub");
  check(
    "Rotation Risk 2.0 flags consecutive-sub players (Mbeumo & Schade) as high risk",
    (!mbeumoSubLast2 || mbeumoLive!.rotationRiskByGw?.[baseGw] === "high") &&
      (!schadeSubLast2 || schadeLive!.rotationRiskByGw?.[baseGw] === "high"),
    `mbeumo=${mbeumoLive?.rotationRiskByGw?.[baseGw]}, schade=${schadeLive?.rotationRiskByGw?.[baseGw]}`
  );

  const riceIs75Doubt =
    riceRotLive &&
    riceRotLive.status === "d" &&
    riceRotLive.chanceOfPlaying === 75;
  check(
    "Rotation Risk 2.0 marks 75% knock starter (Rice) as medium in baseGw and low once recovered",
    !riceIs75Doubt ||
      (riceRotLive!.rotationRiskByGw?.[baseGw] === "medium" &&
        riceRotLive!.rotationRiskByGw?.[Math.min(38, baseGw + 2)] === "low"),
    riceRotLive
      ? `gw${baseGw}=${riceRotLive.rotationRiskByGw?.[baseGw]}, gw${Math.min(38, baseGw + 2)}=${riceRotLive.rotationRiskByGw?.[Math.min(38, baseGw + 2)]}`
      : "Rice not found"
  );

  // Synthetic deterministic tier assertions for Rotation Risk Model 2.0
  const rotMidClub = synthesizeCalibratedClubStrength({
    id: 99,
    strength: 3,
    rawOverallHome: 3,
    rawOverallAway: 3,
    strengthAttackHome: 1120,
    strengthAttackAway: 1080,
    strengthDefHome: 1120,
    strengthDefAway: 1080,
    homePlayed: 6,
    awayPlayed: 6,
    homeGoalsFor: 9,
    awayGoalsFor: 7,
    homeGoalsAgainst: 7,
    awayGoalsAgainst: 9,
    teamTotalXg: 16,
    teamTotalXgc: 16,
  });
  const rotTeamMap = new Map([[rotMidClub.id, rotMidClub]]);
  const rotAvg = computeLeagueStrengthAverages([rotMidClub]);
  const sampleFx = [
    {
      fixtureId: 9001,
      gameweekId: baseGw,
      kickoffTime: "2026-12-05T15:00:00.000Z",
      opponent: {
        id: rotMidClub.id,
        code: 1,
        name: "Test FC",
        nameAr: null,
        shortName: "TST",
        shortNameAr: null,
      },
      isHome: true,
      difficulty: 3,
    },
  ];
  const makeRotInput = (
    recentClubMinutes: number[],
    overrides: Partial<{
      starts: number;
      minutes: number;
      status: string;
      chanceOfPlaying: number | null;
    }> = {}
  ) => ({
    positionId: 3,
    teamId: rotMidClub.id,
    status: overrides.status ?? "a",
    chanceOfPlaying:
      overrides.chanceOfPlaying !== undefined ? overrides.chanceOfPlaying : 100,
    minutes: overrides.minutes ?? 850,
    starts: overrides.starts ?? 10,
    teamFinishedFixtures: 12,
    form: 4.5,
    formSpark: [4, 5, 4, 5, 4] as [number, number, number, number, number],
    goalsScored: 3,
    assists: 2,
    expectedGoals: 2.8,
    expectedAssists: 2.1,
    defcon: 60,
    saves: 0,
    bonus: 5,
    yellowCards: 1,
    redCards: 0,
    penaltiesOrder: null,
    nextFixtures: sampleFx,
    recentClubMinutes,
  });

  const risk4of5StartedLast = resolvePlayerGwRotationRisk(
    makeRotInput([90, 88, 25, 85, 90]),
    baseGw,
    rotTeamMap,
    rotAvg
  );
  const risk4of5BenchedLast = resolvePlayerGwRotationRisk(
    makeRotInput([90, 88, 90, 85, 18]),
    baseGw,
    rotTeamMap,
    rotAvg
  );
  const risk3of5Alternating = resolvePlayerGwRotationRisk(
    makeRotInput([85, 20, 82, 0, 88], { starts: 8, minutes: 680 }),
    baseGw,
    rotTeamMap,
    rotAvg
  );
  const risk3of5Last2Subs = resolvePlayerGwRotationRisk(
    makeRotInput([90, 90, 82, 21, 45], { starts: 11, minutes: 940 }),
    baseGw,
    rotTeamMap,
    rotAvg
  );
  const riskReturningStar = resolvePlayerGwRotationRisk(
    makeRotInput([90, 90, 90, 0, 0], { starts: 9, minutes: 810, status: "a" }),
    baseGw,
    rotTeamMap,
    rotAvg
  );
  const manzambiSynthHist = [
    { gameweekId: 4, minutes: 27 },
    { gameweekId: 5, minutes: 71 },
    { gameweekId: 6, minutes: 85 },
    { gameweekId: 7, minutes: 71 },
    { gameweekId: 8, minutes: 65 },
    { gameweekId: 9, minutes: 65 },
    { gameweekId: 10, minutes: 77 },
    { gameweekId: 11, minutes: 59 },
    { gameweekId: 12, minutes: 90 },
  ].map((row, idx) => ({
    gameweekId: row.gameweekId,
    fixtureId: 9100 + idx,
    minutes: row.minutes,
    points: row.minutes >= 60 ? 2 : 1,
    goals: 0,
    assists: 0,
    cleanSheet: false,
    defcon: 0,
    expectedGoals: 0,
    expectedAssists: 0,
    bps: 10,
    bonus: 0,
  }));
  const personalCut = resolvePlayerPersonalStartThreshold(8, manzambiSynthHist);
  const inferredRoles = resolveRecentMatchRoles(
    [65, 65, 77, 59, 90],
    8,
    manzambiSynthHist
  );

  check(
    "Rotation Risk 2.0 synthetic tiers classify 4/5-started=low, 4/5-benched-last=medium, 3/5-alt=medium, 3/5-last2-subs=high, returning_star=medium",
    personalCut === 59 &&
      inferredRoles.every((r) => r === "start") &&
      risk4of5StartedLast === "low" &&
      risk4of5BenchedLast === "medium" &&
      risk3of5Alternating === "medium" &&
      risk3of5Last2Subs === "high" &&
      riskReturningStar === "medium",
    `cut=${personalCut}, 4/5start=${risk4of5StartedLast}, 4/5benchLast=${risk4of5BenchedLast}, 3/5alt=${risk3of5Alternating}, 3/5sub2=${risk3of5Last2Subs}, retStar=${riskReturningStar}`
  );

  // League-wide fit regular starter distribution balance (fixes old high-skew)
  const fitRegularStarters = dataset.players.filter(
    (p) => (p.starts ?? 0) >= 6 && p.status === "a"
  );
  const rotDist = { low: 0, medium: 0, high: 0 };
  for (const p of fitRegularStarters) {
    const lvl = p.rotationRiskByGw?.[baseGw] ?? "high";
    rotDist[lvl] += 1;
  }
  const starterTotal = Math.max(1, fitRegularStarters.length);
  check(
    "Rotation Risk 2.0 league distribution across fit regular starters (>=6 starts) is balanced (low>=55%, medium>=8, high<=25%)",
    rotDist.low / starterTotal >= 0.55 &&
      rotDist.medium >= 8 &&
      rotDist.high / starterTotal <= 0.25,
    `total=${fitRegularStarters.length}, low=${rotDist.low}, medium=${rotDist.medium}, high=${rotDist.high}`
  );

  // Embedded FDR & GW Fixtures dataset inside PlannerDataset
  const embeddedFdr = dataset.fdrDataset;
  const embeddedFdrRows = embeddedFdr
    ? buildFdrMatrixRows({
        dataset: embeddedFdr,
        windowGameweeks: embeddedFdr.gameweeks.filter((g) => g.id >= baseGw),
        mode: "overall",
        sort: "easiest",
      })
    : [];
  check(
    "Embedded Planner FDR & Fixtures dataset provides 20 clubs, 380 fixtures & ranked FDR rows from baseGw",
    Boolean(
      embeddedFdr &&
        embeddedFdr.teams.length === 20 &&
        embeddedFdr.fixtures.length >= 380 &&
        embeddedFdrRows.length === 20
    ),
    `teams=${embeddedFdr?.teams.length}, fixtures=${embeddedFdr?.fixtures.length}, rows=${embeddedFdrRows.length}`
  );

  // Lossless Wire & Cache Codec (`planner-wire.ts`): < 1,450 KB (safely under 2 MB unstable_cache ceiling)
  const rawKb = Math.round(JSON.stringify(dataset).length / 1024);
  const wireJson = JSON.stringify(dehydratePlannerDataset(dataset));
  const wireKb = Math.round(wireJson.length / 1024);
  const hydratedRoundTrip = hydratePlannerDataset(JSON.parse(wireJson));
  const spotCheckIds = [
    nailedCheckPlayer?.id,
    manzambiLive?.id,
    deadBenchCheckPlayer?.id,
  ].filter((id): id is number => typeof id === "number");
  const roundTripExact =
    hydratedRoundTrip.players.length === dataset.players.length &&
    spotCheckIds.every((id) => {
      const orig = dataset.players.find((p) => p.id === id)!;
      const rt = hydratedRoundTrip.players.find((p) => p.id === id);
      return Boolean(
        rt &&
          rt.team.shortName === orig.team.shortName &&
          rt.position.shortName === orig.position.shortName &&
          rt.nextFixtures.length === orig.nextFixtures.length &&
          rt.xptsByGw[baseGw] === orig.xptsByGw[baseGw] &&
          (rt.haulProbByGw?.[baseGw] ?? 0) === (orig.haulProbByGw?.[baseGw] ?? 0) &&
          rt.rotationRiskByGw?.[baseGw] === orig.rotationRiskByGw?.[baseGw] &&
          rt.tacticalProfile?.trajectory === orig.tacticalProfile?.trajectory &&
          (rt.xPtsBreakdown?.total ?? null) === (orig.xPtsBreakdown?.total ?? null)
      );
    });
  check(
    "Lossless Planner wire codec shrinks payload well below 2 MB cache ceiling with 100% round-trip parity",
    wireKb <= 1450 && wireKb < rawKb && roundTripExact,
    `raw=${rawKb}KB -> wire=${wireKb}KB (-${Math.round(((rawKb - wireKb) / Math.max(1, rawKb)) * 100)}%)`
  );

  // ── Transfer Intelligence 3.0: Universal Asset Retention, Franchise Anchor Shield & Over-Budget Balancing ──
  {
    const anchorCandidate = [...dataset.players]
      .filter(
        (p) =>
          p.status === "a" &&
          p.nowCost >= 130 &&
          (p.selectedByPercent ?? 0) >= 50 &&
          (dataset.teamFixtures[p.team.id]?.[testBaseGw]?.length ?? 0) > 0 &&
          (dataset.teamFixtures[p.team.id]?.[Math.min(38, testBaseGw + 1)]?.length ?? 0) > 0
      )
      .sort((a, b) => (b.xptsByGw[testBaseGw] ?? 0) - (a.xptsByGw[testBaseGw] ?? 0))[0];

    const ironmanDefconDef = [...dataset.players]
      .filter(
        (p) =>
          p.position.id === 2 &&
          p.status === "a" &&
          p.nowCost >= 54 &&
          p.nowCost <= 65 &&
          p.tacticalProfile?.participationTier === "ironman" &&
          p.tacticalProfile?.isDefconMonster === true &&
          p.rotationRiskByGw?.[testBaseGw] === "low"
      )
      .sort((a, b) => (b.xptsByGw[testBaseGw] ?? 0) - (a.xptsByGw[testBaseGw] ?? 0))[0];

    const rotRiskDef = [...dataset.players]
      .filter(
        (p) =>
          p.position.id === 2 &&
          p.status === "a" &&
          p.nowCost >= 52 &&
          p.nowCost <= 65 &&
          p.id !== ironmanDefconDef?.id &&
          p.team.id !== ironmanDefconDef?.team.id &&
          (p.rotationRiskByGw?.[testBaseGw] === "medium" ||
            p.rotationRiskByGw?.[testBaseGw] === "high" ||
            p.tacticalProfile?.participationTier === "rotation")
      )
      .sort((a, b) => b.nowCost - a.nowCost)[0];

    if (anchorCandidate && ironmanDefconDef && rotRiskDef) {
      // Build a legal 15-man squad containing the Franchise Anchor, Ironman DEFCON DEF, and Rotation-Risk DEF
      const tiSquadMembers = [...simDraft.initialSquad];
      const replacePosSlot = (target: typeof anchorCandidate, avoidIds: Set<number>) => {
        if (tiSquadMembers.some((m) => m.id === target.id)) return;
        const idx = tiSquadMembers.findIndex((m) => {
          const pl = dataset.players.find((x) => x.id === m.id);
          return pl && pl.position.id === target.position.id && !avoidIds.has(m.id);
        });
        if (idx !== -1) {
          tiSquadMembers[idx] = { id: target.id, purchasePrice: target.nowCost };
        }
      };
      const protectedIds = new Set<number>([anchorCandidate.id, ironmanDefconDef.id, rotRiskDef.id]);
      replacePosSlot(anchorCandidate, protectedIds);
      replacePosSlot(ironmanDefconDef, protectedIds);
      replacePosSlot(rotRiskDef, protectedIds);

      // Ensure club counts <= 3
      const tiClubCounts = new Map<number, number>();
      for (let idx = 0; idx < tiSquadMembers.length; idx += 1) {
        const m = tiSquadMembers[idx]!;
        const pl = dataset.players.find((x) => x.id === m.id)!;
        const c = (tiClubCounts.get(pl.team.id) ?? 0) + 1;
        if (c > 3 && !protectedIds.has(m.id)) {
          const usedSet = new Set(tiSquadMembers.map((x) => x.id));
          const sub = dataset.players.find(
            (x) =>
              x.position.id === pl.position.id &&
              x.status === "a" &&
              !usedSet.has(x.id) &&
              (tiClubCounts.get(x.team.id) ?? 0) < 2
          );
          if (sub) {
            tiSquadMembers[idx] = { id: sub.id, purchasePrice: sub.nowCost };
            tiClubCounts.set(sub.team.id, (tiClubCounts.get(sub.team.id) ?? 0) + 1);
            continue;
          }
        }
        tiClubCounts.set(pl.team.id, c);
      }

      const tiDraftBase = {
        ...simDraft,
        initialBank: 0,
        initialFreeTransfers: 2,
        initialSquad: tiSquadMembers,
        initialLineup: { starterIds: [], benchIds: [], captainId: null, viceCaptainId: null },
        decisions: {},
      };

      // (a) Positive bank (2 FT): Franchise Anchor must NEVER be recommended for sale
      const tiPosState = simulatePlannerHorizon(tiDraftBase, dataset).get(testBaseGw)!;
      const tiPosReport = computeDoctorSuggest({ gwState: tiPosState, dataset });
      const soldAnchorPos =
        tiPosReport.comboPlans.some((pl) =>
          pl.legs.some((l) => l.outPlayer.player.id === anchorCandidate.id)
        ) ||
        tiPosReport.singleAlternatives.some(
          (l) => l.outPlayer.player.id === anchorCandidate.id
        );
      check(
        "Transfer Intelligence 3.0: Healthy Franchise Anchor is never auto-sold at positive bank (2 FT)",
        !soldAnchorPos,
        `anchor=${anchorCandidate.webName}, plans=${tiPosReport.comboPlans.length}`
      );

      // (b) Over-budget (-£1.5m, 0 FT left): must return `balance_budget`, protect Franchise Anchor,
      // avoid -8 bench-fodder looting, and NEVER sacrifice Ironman DEFCON DEF ahead of Rotation DEF
      const overBudgetDeficit = Math.min(15, Math.max(10, rotRiskDef.nowCost - 40));
      const tiNegState = simulatePlannerHorizon(
        {
          ...tiDraftBase,
          initialBank: -overBudgetDeficit,
          initialFreeTransfers: 0,
        },
        dataset
      ).get(testBaseGw)!;
      const tiNegReport = computeDoctorSuggest({ gwState: tiNegState, dataset });
      const soldAnchorNeg =
        tiNegReport.comboPlans.some((pl) =>
          pl.legs.some((l) => l.outPlayer.player.id === anchorCandidate.id)
        ) ||
        tiNegReport.singleAlternatives.some(
          (l) => l.outPlayer.player.id === anchorCandidate.id
        );
      const topNegPlan = tiNegReport.comboPlans[0] ?? null;
      const topSoldIronmanDefcon =
        topNegPlan?.legs.some((l) => l.outPlayer.player.id === ironmanDefconDef.id) ??
        false;
      check(
        "Transfer Intelligence 3.0: Over-budget emits `balance_budget`, keeps Franchise Anchor & Ironman DEFCON DEF, and balances legally",
        tiNegReport.verdictKind === "balance_budget" &&
          topNegPlan !== null &&
          topNegPlan.bankAfterTenths >= 0 &&
          topNegPlan.extraHitCost <= 4 &&
          !soldAnchorNeg &&
          !topSoldIronmanDefcon,
        `verdict=${tiNegReport.verdictKind}, top=${topNegPlan?.legs.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`).join("+") ?? "none"} (hit=-${topNegPlan?.extraHitCost ?? 0}, bank=${topNegPlan?.bankAfterTenths ?? -1})`
      );

      // (c) Injured Franchise Anchor (status="i", 0 xP): anchor lock automatically releases!
      const injAnchorDataset = {
        ...dataset,
        players: dataset.players.map((p) =>
          p.id === anchorCandidate.id
            ? {
                ...p,
                status: "i" as const,
                chanceOfPlaying: 0,
                returnFromGw: null,
                xptsByGw: Object.fromEntries(
                  Object.entries(p.xptsByGw).map(([k, v]) => [
                    k,
                    Number(k) >= testBaseGw ? 0 : v,
                  ])
                ),
              }
            : p
        ),
      };
      const tiInjState = simulatePlannerHorizon(tiDraftBase, injAnchorDataset).get(testBaseGw)!;
      const tiInjReport = computeDoctorSuggest({
        gwState: tiInjState,
        dataset: injAnchorDataset,
      });
      const releasedInjuredAnchor = tiInjReport.comboPlans.some((pl) =>
        pl.legs.some((l) => l.outPlayer.player.id === anchorCandidate.id)
      );
      check(
        "Transfer Intelligence 3.0: Injured Franchise Anchor automatically releases lock and is recommended to sell",
        releasedInjuredAnchor,
        `anchor=${anchorCandidate.webName}, opt1=${tiInjReport.comboPlans[0]?.legs.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`).join("+") ?? "none"}`
      );

      // (d) Target Player Route Solver keeps Franchise Anchor as Route #1 when signing another expensive same-pos star
      const altExpensiveSamePos = dataset.players.find(
        (p) =>
          p.position.id === anchorCandidate.position.id &&
          p.id !== anchorCandidate.id &&
          !tiSquadMembers.some((m) => m.id === p.id) &&
          p.status === "a" &&
          p.nowCost >= 85 &&
          p.nowCost <= 110
      );
      if (altExpensiveSamePos) {
        const routeRes = solveTargetPlayerRoutes({
          targetPlayerId: altExpensiveSamePos.id,
          gwState: tiPosState,
          dataset,
        });
        const r0 = routeRes?.routes[0] ?? null;
        const r0KeepsAnchor =
          r0 !== null &&
          r0.legs.every((l) => l.outPlayer.player.id !== anchorCandidate.id);
        check(
          "Transfer Intelligence 3.0: Target Route Solver leads with a route that keeps the Franchise Anchor",
          r0KeepsAnchor,
          `target=${altExpensiveSamePos.webName}, r0=${r0?.legs.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`).join("+") ?? "none"}`
        );
      }

      // (e) Goalkeeper Transfer Discipline & Same-Club `fixture_swing` Guard:
      // With a fit regular-starting GK already in XI, Doctor Suggest never wastes a free transfer
      // swapping a backup GK outside BB/WC/FH, and never labels a same-club swap `fixture_swing`.
      const healthyStartGk = tiPosState.starters.find(
        (s) => s.player.position.id === 1 && !s.isFlaggedOut && s.gwXpts >= 2.8
      );
      const gkMoveSuggested =
        tiPosReport.comboPlans.some((pl) =>
          pl.legs.some((l) => l.outPlayer.player.position.id === 1)
        ) ||
        tiPosReport.singleAlternatives.some(
          (l) => l.outPlayer.player.position.id === 1
        );
      const sameClubBadSwing = [
        ...tiPosReport.comboPlans.flatMap((pl) => pl.legs),
        ...tiPosReport.singleAlternatives,
      ].some(
        (l) =>
          l.outPlayer.player.team.id === l.inPlayer.team.id &&
          l.reasonKind === "fixture_swing"
      );
      check(
        "Transfer Intelligence 3.0: Blocks wasteful GK swaps when starting GK is healthy & never labels same-club moves `fixture_swing`",
        Boolean(healthyStartGk) && !gkMoveSuggested && !sameClubBadSwing,
        `startGk=${healthyStartGk?.player.webName ?? "none"}, gkSuggested=${gkMoveSuggested}, sameClubSwing=${sameClubBadSwing}`
      );

      // (f) Phase 1 Unified Horizon & Auto-Pick Captaincy Parity:
      // Default Doctor Suggest horizon is unified at 5 GWs (matching Ask Doctor), and
      // `optimizeLineupForSquad` with `clubHealthByTeamId` picks the same Safe Captain as `computeCaptaincyAdvice`.
      const {
        computeCaptaincyAdvice,
        DEFAULT_DOCTOR_HORIZON_GWS,
        optimizeLineupForSquad,
        resolveTransferPriceUrgency,
      } = await import("../src/lib/planner-engine");
      const tiPlayerMap = new Map(dataset.players.map((p) => [p.id, p]));
      const autoOpt = optimizeLineupForSquad(
        tiPosState.squad.map((s) => ({
          id: s.player.id,
          purchasePrice: s.purchasePrice,
        })),
        tiPlayerMap,
        testBaseGw,
        dataset.teamFixtures,
        dataset.clubHealthByTeamId
      );
      const capAdviceBench = computeCaptaincyAdvice(
        tiPosState,
        dataset.clubHealthByTeamId,
        new Set(),
        { includeBench: true }
      );
      const expectedUnifiedHorizon = Math.min(
        DEFAULT_DOCTOR_HORIZON_GWS,
        38 - testBaseGw + 1
      );
      const priceUrgencyRecord = resolveTransferPriceUrgency(
        [101],
        [202],
        {
          202: { webName: "RisingStar", tonightLikelihood: 4 },
          101: { webName: "FallingStar", tonightLikelihood: -4 },
        }
      );
      const priceUrgencyMap = resolveTransferPriceUrgency(
        [101],
        [202],
        new Map([
          [202, { webName: "RisingStar", tonightLikelihood: 4 }],
          [101, { webName: "FallingStar", tonightLikelihood: -4 }],
        ])
      );
      check(
        "Phase 1 Parity: Default horizon is unified at 5 GWs, Auto-Pick matches Safe Captain (EO shield), and shared price urgency matches across Map/Record",
        tiPosReport.horizonGwsCount === expectedUnifiedHorizon &&
          autoOpt.captainId === (capAdviceBench.normal?.node.player.id ?? null) &&
          priceUrgencyRecord?.urgency === "buy_tonight" &&
          priceUrgencyRecord?.playerName === "RisingStar" &&
          priceUrgencyMap?.urgency === priceUrgencyRecord?.urgency &&
          priceUrgencyMap?.playerName === priceUrgencyRecord?.playerName,
        `horizon=${tiPosReport.horizonGwsCount}/${expectedUnifiedHorizon}, autoCap=${autoOpt.captainId}, adviceCap=${capAdviceBench.normal?.node.player.id ?? "none"}`
      );

      // (g) Phase 2 DGW/BGW Bulletproofing:
      // 1. `DGW -> BGW` must NOT be hard-blocked by `isIncomingScheduleTrap`, while `SGW -> BGW` MUST be blocked.
      const { autoCompleteSquadWithinBudget } =
        await import("../src/lib/planner-engine");
      const sampleAtt = dataset.players.find(
        (p) =>
          p.position.id >= 3 &&
          p.status === "a" &&
          (dataset.teamFixtures[p.team.id]?.[testBaseGw]?.length ?? 0) === 1
      );
      if (sampleAtt) {
        const baseFx = dataset.teamFixtures[sampleAtt.team.id]![testBaseGw]![0]!;
        const dgwThenBgwFixtures: typeof dataset.teamFixtures = {
          ...dataset.teamFixtures,
          [sampleAtt.team.id]: {
            ...dataset.teamFixtures[sampleAtt.team.id],
            [testBaseGw]: [
              { ...baseFx, difficulty: 2 },
              { ...baseFx, fixtureId: baseFx.fixtureId + 88_000, difficulty: 2 },
            ],
            [testBaseGw + 1]: [],
          },
        };
        const sgwThenBgwFixtures: typeof dataset.teamFixtures = {
          ...dataset.teamFixtures,
          [sampleAtt.team.id]: {
            ...dataset.teamFixtures[sampleAtt.team.id],
            [testBaseGw]: [{ ...baseFx, difficulty: 2 }],
            [testBaseGw + 1]: [],
          },
        };
        const dgwBgwBlocked = isIncomingScheduleTrap({
          player: sampleAtt,
          gw: testBaseGw,
          isFreeHit: false,
          teamFixtures: dgwThenBgwFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
        });
        const sgwBgwBlocked = isIncomingScheduleTrap({
          player: sampleAtt,
          gw: testBaseGw,
          isFreeHit: false,
          teamFixtures: sgwThenBgwFixtures,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
        });
        check(
          "Phase 2 DGW->BGW Guard: Unlocks active DGW player before a GW+1 blank while still blocking SGW->BGW",
          dgwBgwBlocked === false && sgwBgwBlocked === true,
          `player=${sampleAtt.webName}, dgwBgwBlocked=${dgwBgwBlocked}, sgwBgwBlocked=${sgwBgwBlocked}`
        );
      }

      // 2. Free Hit Auto-Complete on a future GW (GW 29 > openGw+5) must pick 0 blank starters,
      //    load DGW stars, and keep the 4-man bench ultra-lean (<= £18.5m).
      const fhGw = Math.min(35, Math.max(testBaseGw + 8, 29));
      const allTeamIds = dataset.teams.map((t) => t.id);
      const fhBlankIds = new Set(allTeamIds.slice(0, 6));
      const fhDgwIds = new Set(allTeamIds.slice(6, 10));
      const fhSynthFixtures: typeof dataset.teamFixtures = {};
      for (const [tidStr, byGw] of Object.entries(dataset.teamFixtures)) {
        const tid = Number(tidStr);
        fhSynthFixtures[tid] = { ...byGw };
        if (fhBlankIds.has(tid)) {
          fhSynthFixtures[tid]![fhGw] = [];
        } else if (fhDgwIds.has(tid)) {
          const ex = byGw[fhGw]?.[0] ?? byGw[testBaseGw]?.[0];
          if (ex) {
            fhSynthFixtures[tid]![fhGw] = [
              { ...ex, gameweekId: fhGw, difficulty: 2, isHome: true },
              {
                ...ex,
                fixtureId: ex.fixtureId + 77_000,
                gameweekId: fhGw,
                difficulty: 2,
                isHome: false,
              },
            ];
          }
        }
      }
      const fhSynthPlayers = dataset.players.map((p) => {
        if (fhBlankIds.has(p.team.id)) {
          return { ...p, xptsByGw: { ...p.xptsByGw, [fhGw]: 0 } };
        }
        if (fhDgwIds.has(p.team.id)) {
          const baseXp = Math.max(3.8, p.xptsByGw[fhGw] ?? p.xptsByGw[testBaseGw] ?? 4.0);
          return {
            ...p,
            xptsByGw: {
              ...p.xptsByGw,
              [fhGw]: Math.round(baseXp * 1.9 * 10) / 10,
            },
          };
        }
        return p;
      });
      const fhBuilt = autoCompleteSquadWithinBudget({
        currentSquad: [],
        availableBankTenths: 1000,
        players: fhSynthPlayers,
        baseGw: fhGw,
        isFreeHit: true,
        teamFixtures: fhSynthFixtures,
      });
      const fhPlayerMap = new Map(fhSynthPlayers.map((p) => [p.id, p]));
      const fhOptLineup = optimizeLineupForSquad(
        fhBuilt.squad,
        fhPlayerMap,
        fhGw,
        fhSynthFixtures,
        dataset.clubHealthByTeamId
      );
      const fhBlankStarters = fhOptLineup.starterIds.filter((id) => {
        const p = fhPlayerMap.get(id);
        return !p || (fhSynthFixtures[p.team.id]?.[fhGw]?.length ?? 0) === 0;
      }).length;
      const fhDgwStarters = fhOptLineup.starterIds.filter((id) => {
        const p = fhPlayerMap.get(id);
        return Boolean(p && fhDgwIds.has(p.team.id));
      }).length;
      const fhBenchCost = fhOptLineup.benchIds.reduce(
        (sum, id) => sum + (fhPlayerMap.get(id)?.nowCost ?? 45),
        0
      );
      check(
        "Phase 2 Free Hit Auto-Complete: Builds legal GW 29 XI with 0 blank starters, >=3 DGW stars & lean bench (<=£18.5m)",
        fhBuilt.squad.length === 15 &&
          fhBuilt.remainingBankTenths >= 0 &&
          fhBlankStarters === 0 &&
          fhDgwStarters >= 3 &&
          fhBenchCost <= 185,
        `size=${fhBuilt.squad.length}, bank=${fhBuilt.remainingBankTenths}, blanks=${fhBlankStarters}, dgwStarters=${fhDgwStarters}, benchCost=£${(fhBenchCost / 10).toFixed(1)}m`
      );

      // 3. DGW 2nd-Leg Ironman Minutes Management in `xpts.ts`:
      // Outfield deep-European ironman gets realistic mild 2nd-leg fatigue (<2.0x naive sum),
      // while GKP stays full 90 in both legs.
      const { calculatePlayerNextGwXpts } = await import("../src/lib/xpts");
      const mockTeamMap = new Map([
        [
          1,
          {
            id: 1,
            strengthAttackHome: 1350,
            strengthAttackAway: 1300,
            strengthDefHome: 1320,
            strengthDefAway: 1280,
          },
        ],
        [
          2,
          {
            id: 2,
            strengthAttackHome: 1020,
            strengthAttackAway: 980,
            strengthDefHome: 1010,
            strengthDefAway: 970,
          },
        ],
      ]);
      const mockAvg = {
        attackHome: 1150,
        attackAway: 1120,
        defHome: 1150,
        defAway: 1120,
      };
      const fx1 = {
        fixtureId: 9001,
        gameweekId: 33,
        kickoffTime: "2027-04-17T14:00:00Z",
        opponent: { id: 2, code: 2, shortName: "OPP" },
        isHome: true,
        difficulty: 2,
      };
      const fx2 = {
        ...fx1,
        fixtureId: 9002,
        kickoffTime: "2027-04-20T19:00:00Z",
      };
      const baseIronInput = {
        positionId: 4,
        teamId: 1,
        nowCost: 130,
        status: "a",
        chanceOfPlaying: 100,
        minutes: 1300,
        starts: 15,
        teamFinishedFixtures: 15,
        eligibleClubFixtures: 15,
        form: 7.5,
        eventPoints: 8,
        formSpark: [6, 8, 5, 9, 8] as [number, number, number, number, number],
        goalsScored: 13,
        assists: 4,
        expectedGoals: 11.5,
        expectedAssists: 3.1,
        defcon: 40,
        saves: 0,
        penaltiesSaved: 0,
        bonus: 20,
        yellowCards: 1,
        redCards: 0,
        penaltiesOrder: 1,
        news: null,
        openGameweekId: 33,
      };
      const singleAttBd = calculatePlayerNextGwXpts(
        { ...baseIronInput, nextFixtures: [fx1] },
        33,
        mockTeamMap,
        mockAvg
      );
      const dgwAttBd = calculatePlayerNextGwXpts(
        { ...baseIronInput, nextFixtures: [fx1, fx2] },
        33,
        mockTeamMap,
        mockAvg
      );
      const singleGkBd = calculatePlayerNextGwXpts(
        { ...baseIronInput, positionId: 1, nowCost: 55, goalsScored: 0, assists: 0, expectedGoals: 0, expectedAssists: 0, saves: 45, penaltiesOrder: null, nextFixtures: [fx1] },
        33,
        mockTeamMap,
        mockAvg
      );
      const dgwGkBd = calculatePlayerNextGwXpts(
        { ...baseIronInput, positionId: 1, nowCost: 55, goalsScored: 0, assists: 0, expectedGoals: 0, expectedAssists: 0, saves: 45, penaltiesOrder: null, nextFixtures: [fx1, fx2] },
        33,
        mockTeamMap,
        mockAvg
      );
      check(
        "Phase 2 DGW Fatigue: Outfield ironman gets mild 2nd-leg minutes management (1.75x..1.98x) while GKP stays ~2.0x",
        dgwAttBd.total > singleAttBd.total * 1.75 &&
          dgwAttBd.total < singleAttBd.total * 1.98 &&
          dgwGkBd.total >= singleGkBd.total * 1.95,
        `att=${singleAttBd.total}->${dgwAttBd.total} (${(dgwAttBd.total / Math.max(0.1, singleAttBd.total)).toFixed(2)}x), gk=${singleGkBd.total}->${dgwGkBd.total} (${(dgwGkBd.total / Math.max(0.1, singleGkBd.total)).toFixed(2)}x)`
      );

      // --- Phase 3: Planned-Chip-Aware Lookahead (Dead-End WC / Skip FH / Prep BB) & Roll->2FT ---
      const p3Gw = testBaseGw;
      const p3NextGw = Math.min(38, p3Gw + 1);
      const p3WcGw = Math.min(38, p3Gw + 2);
      if (p3WcGw > p3NextGw) {
        // 1. Dead-End before planned GW+2 Wildcard
        const wcDraft = {
          ...simDraft,
          decisions: {
            ...simDraft.decisions,
            [p3WcGw]: {
              transfers: [],
              chip: "wildcard" as const,
            },
          },
        };
        const wcHorizon = simulatePlannerHorizon(wcDraft, dataset);
        const wcChipsMap = extractPlannedChipsByGw(wcHorizon);
        const wcBaseState = wcHorizon.get(p3Gw)!;
        const wcReport = computeDoctorSuggest({
          gwState: wcBaseState,
          dataset,
          plannedChipsByGw: wcChipsMap,
        });
        check(
          "Phase 3 Dead-End WC: Planned GW+2 Wildcard trims evaluation horizon to 2 GWs & flags dead_end_wc",
          wcChipsMap[p3WcGw] === "wildcard" &&
            wcReport.horizonGwsCount === 2 &&
            wcReport.plannedChipContext?.kind === "dead_end_wc" &&
            wcReport.plannedChipContext?.chipGw === p3WcGw,
          `horizon=${wcReport.horizonGwsCount}, ctx=${JSON.stringify(wcReport.plannedChipContext)}`
        );

        // 2. Planned GW+1 Wildcard & Planned GW+1 Free Hit bypass GW+1 Blank trap
        const sgwBlankPlayer = dataset.players.find(
          (p) => p.status === "a" && p.position.id === 3 && p.nowCost >= 60
        );
        if (sgwBlankPlayer) {
          const singleTile = dataset.teamFixtures[sgwBlankPlayer.team.id]?.[p3Gw]?.[0];
          if (singleTile) {
            const p3BlankFixtures: typeof dataset.teamFixtures = {
              ...dataset.teamFixtures,
              [sgwBlankPlayer.team.id]: {
                ...dataset.teamFixtures[sgwBlankPlayer.team.id],
                [p3Gw]: [singleTile],
                [p3NextGw]: [],
              },
            };
            const trapWithoutChip = isIncomingScheduleTrap({
              player: sgwBlankPlayer,
              gw: p3Gw,
              isFreeHit: false,
              teamFixtures: p3BlankFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
            });
            const trapWithWcNext = isIncomingScheduleTrap({
              player: sgwBlankPlayer,
              gw: p3Gw,
              isFreeHit: false,
              teamFixtures: p3BlankFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
              plannedChipsByGw: { [p3NextGw]: "wildcard" },
            });
            const trapWithFhNext = isIncomingScheduleTrap({
              player: sgwBlankPlayer,
              gw: p3Gw,
              isFreeHit: false,
              teamFixtures: p3BlankFixtures,
              clubHealthByTeamId: dataset.clubHealthByTeamId,
              plannedChipsByGw: { [p3NextGw]: "freehit" },
            });
            check(
              "Phase 3 Planned Chip Trap Bypass: SGW->BGW blocked normally, but unlocked when GW+1 has planned Wildcard or Free Hit",
              trapWithoutChip === true &&
                trapWithWcNext === false &&
                trapWithFhNext === false,
              `noChip=${trapWithoutChip}, wcNext=${trapWithWcNext}, fhNext=${trapWithFhNext}`
            );
          }
        }

        // 3. Planned GW+1 Free Hit skips GW+1 in permanent horizon & flags skip_fh
        //    (collects up to 5 permanent GWs skipping GW+1, never blocking GW+1 blanks)
        const fhReport = computeDoctorSuggest({
          gwState: wcBaseState,
          dataset,
          plannedChipsByGw: { [p3NextGw]: "freehit" },
        });
        check(
          "Phase 3 Skip Planned FH: Planned GW+1 Free Hit sets skip_fh & evaluates permanent non-FH GWs cleanly",
          fhReport.plannedChipContext?.kind === "skip_fh" &&
            fhReport.plannedChipContext?.chipGw === p3NextGw &&
            fhReport.horizonGwsCount === Math.min(5, Math.max(1, 38 - p3Gw)),
          `horizon=${fhReport.horizonGwsCount}, ctx=${JSON.stringify(fhReport.plannedChipContext)}`
        );

        // 4. Planned GW+1 Bench Boost sets prep_bb
        const bbReport = computeDoctorSuggest({
          gwState: wcBaseState,
          dataset,
          plannedChipsByGw: { [p3NextGw]: "bboost" },
        });
        check(
          "Phase 3 Prep Planned BB: Planned GW+1 Bench Boost flags prep_bb",
          bbReport.plannedChipContext?.kind === "prep_bb" &&
            bbReport.plannedChipContext?.chipGw === p3NextGw,
          `ctx=${JSON.stringify(bbReport.plannedChipContext)}`
        );

        // 5. Multi-GW Roll -> Free 2-Move Next GW Lookahead (`rollIntoNextGwTip`)
        // Construct a clean 1-FT squad with 0 urgent fires and 2 affordable non-owned DGW targets surging in GW+1
        const p3SquadIds = new Set(wcBaseState.squad.map((s) => s.player.id));
        const dgwCandA = dataset.players.find(
          (p) =>
            !p3SquadIds.has(p.id) &&
            p.position.id === 3 &&
            p.status === "a" &&
            (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100) &&
            p.nowCost <= 75
        );
        const dgwCandB = dataset.players.find(
          (p) =>
            !p3SquadIds.has(p.id) &&
            p.id !== dgwCandA?.id &&
            p.position.id === 2 &&
            p.status === "a" &&
            (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100) &&
            p.team.id !== dgwCandA?.team.id &&
            p.nowCost <= 55
        );
        if (dgwCandA && dgwCandB) {
          const boostedTeamFixtures: typeof dataset.teamFixtures = {};
          for (const [tidStr, byGw] of Object.entries(dataset.teamFixtures)) {
            const tid = Number(tidStr);
            boostedTeamFixtures[tid] = { ...byGw };
            if (tid === dgwCandA.team.id || tid === dgwCandB.team.id) {
              const ex = byGw[p3NextGw]?.[0] ?? byGw[p3Gw]?.[0];
              if (ex) {
                // Blank in `p3Gw` (so buying now is blocked) followed by a huge DGW in `p3NextGw`!
                boostedTeamFixtures[tid]![p3Gw] = [];
                boostedTeamFixtures[tid]![p3NextGw] = [
                  { ...ex, gameweekId: p3NextGw, difficulty: 2 },
                  { ...ex, fixtureId: ex.fixtureId + 77_000, gameweekId: p3NextGw, difficulty: 2 },
                ];
              }
            }
          }
          const boostedPlayers = dataset.players.map((p) => {
            if (p.id === dgwCandA.id || p.id === dgwCandB.id) {
              return {
                ...p,
                xptsByGw: {
                  ...p.xptsByGw,
                  [p3Gw]: 0,
                  [p3NextGw]: 13.5,
                  [Math.min(38, p3NextGw + 1)]: 6.8,
                  [Math.min(38, p3NextGw + 2)]: 6.4,
                },
              };
            }
            if (p3SquadIds.has(p.id)) {
              // Ensure healthy 0-fire squad so Roll Lookahead is eligible
              return {
                ...p,
                status: "a" as const,
                chanceOfPlaying: 100,
              };
            }
            return p;
          });
          const rollDataset: typeof dataset = {
            ...dataset,
            players: boostedPlayers,
            teamFixtures: boostedTeamFixtures,
          };
          const rollDraft = {
            ...simDraft,
            initialFreeTransfers: 1,
            initialBank: 25,
            decisions: {},
          };
          const rollHorizon = simulatePlannerHorizon(rollDraft, rollDataset);
          const rollState = rollHorizon.get(p3Gw)!;
          const rollReport = computeDoctorSuggest({
            gwState: rollState,
            dataset: rollDataset,
          });
          const rollTip = rollReport.rollIntoNextGwTip ?? null;
          check(
            "Phase 3 Roll->2FT Lookahead: 1-FT healthy squad with GW+1 DGW surge surfaces rollIntoNextGwTip",
            rollTip !== null &&
              rollTip.nextGw === p3NextGw &&
              rollTip.nextGwFreeTransfers === 2 &&
              rollTip.legs.length === 2 &&
              rollTip.hasDgwTarget === true,
            rollTip
              ? `nextGw=${rollTip.nextGw}, ft=${rollTip.nextGwFreeTransfers}, gain=+${rollTip.nextGwHorizonGain.toFixed(1)}, dgw=${rollTip.hasDgwTarget}`
              : `rollTip=null (verdict=${rollReport.verdictKind})`
          );
        }
      }

      // --- Phase 4: New Signings (0-min) Prior, Press Availability Overrides & Projected DGW/BGW ---
      const { resolveEffectiveStatusWithOverride } = await import(
        "../src/lib/planner-intel-types"
      );
      const fx34 = {
        ...fx1,
        fixtureId: 9003,
        gameweekId: 34,
        kickoffTime: "2027-04-24T14:00:00Z",
      };
      const newSigningBase = {
        ...baseIronInput,
        nowCost: 80,
        minutes: 0,
        starts: 0,
        form: 0,
        eventPoints: 0,
        formSpark: [null, null, null, null, null] as [
          number | null,
          number | null,
          number | null,
          number | null,
          number | null,
        ],
        goalsScored: 0,
        assists: 0,
        expectedGoals: 0,
        expectedAssists: 0,
        defcon: 0,
        bonus: 0,
        penaltiesOrder: null,
        nextFixtures: [fx1, fx34],
      };
      const zeroBenchBd = calculatePlayerNextGwXpts(
        { ...newSigningBase, predictedStartProb: null },
        33,
        mockTeamMap,
        mockAvg
      );
      const confirmedSigningGw33 = calculatePlayerNextGwXpts(
        { ...newSigningBase, predictedStartProb: 0.9 },
        33,
        mockTeamMap,
        mockAvg
      );
      const confirmedSigningGw34 = calculatePlayerNextGwXpts(
        { ...newSigningBase, predictedStartProb: 0.9 },
        34,
        mockTeamMap,
        mockAvg
      );
      const confirmedSigningRisk = resolvePlayerGwRotationRisk(
        { ...newSigningBase, predictedStartProb: 0.9 },
        33,
        mockTeamMap,
        mockAvg
      );
      check(
        "Phase 4 New Signings (0 mins): Benchwarmer stays 0.0 xP, while predicted-XI new signing projects realistically across GW+0 & GW+1",
        zeroBenchBd.total === 0 &&
          confirmedSigningGw33.total >= 3.0 &&
          confirmedSigningGw34.total >= 3.0 &&
          confirmedSigningRisk === "medium",
        `bench=${zeroBenchBd.total}, newSignGW33=${confirmedSigningGw33.total}, GW34=${confirmedSigningGw34.total}, risk=${confirmedSigningRisk}`
      );

      // Press Conference Availability Overrides (GW-scoped auto-expiry + confirmed_fit rescue)
      const ovBaseline33 = calculatePlayerNextGwXpts(
        { ...baseIronInput, nextFixtures: [fx1, fx34] },
        33,
        mockTeamMap,
        mockAvg
      );
      const ovRuledOut33 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          availabilityOverride: { gwId: 33, status: "ruled_out" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const ovRuledOut34 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          availabilityOverride: { gwId: 33, status: "ruled_out" },
        },
        34,
        mockTeamMap,
        mockAvg
      );
      const ovLimited33 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          availabilityOverride: { gwId: 33, status: "limited_mins" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const staleFlag50 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          status: "d",
          chanceOfPlaying: 50,
          nextFixtures: [fx1, fx34],
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const rescuedFit33 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          status: "d",
          chanceOfPlaying: 50,
          nextFixtures: [fx1, fx34],
          availabilityOverride: { gwId: 33, status: "confirmed_fit" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const effOutStatus = resolveEffectiveStatusWithOverride({
        status: "a",
        chanceOfPlaying: 100,
        override: {
          playerId: 1,
          gwId: 33,
          status: "ruled_out",
          updatedAt: new Date().toISOString(),
        },
        openGwId: 33,
      });
      check(
        "Phase 4 Press Availability Overrides: ruled_out zeroes target GW only, limited_mins trims xPts, confirmed_fit rescues stale 50% flag",
        ovRuledOut33.total === 0 &&
          ovRuledOut34.total >= ovBaseline33.total * 0.9 &&
          ovLimited33.total > 0 &&
          ovLimited33.total < ovBaseline33.total &&
          rescuedFit33.total > staleFlag50.total * 1.4 &&
          effOutStatus.status === "i" &&
          effOutStatus.chanceOfPlaying === 0,
        `base=${ovBaseline33.total}, out33=${ovRuledOut33.total}, out34=${ovRuledOut34.total}, lim33=${ovLimited33.total}, stale50=${staleFlag50.total}->fit=${rescuedFit33.total}`
      );

      // Projected DGW/BGW Advisory in Chip Radar + Lossless Wire Codec round-trip
      const projGw = Math.min(38, testBaseGw + 4);
      const sampleProjected = [
        {
          gwId: projGw,
          kind: "dgw" as const,
          probabilityPct: 75,
          teamIds: dataset.teams.slice(0, 4).map((t) => t.id),
          noteAr: "دبل متوقع بعد ربع نهائي الكأس",
          noteEn: "Likely DGW after FA Cup QF",
          updatedAt: new Date().toISOString(),
        },
      ];
      const projRadar = computeChipWindowRadar(
        multiGwSim,
        testBaseGw,
        dataset.optimalXiXptsByGw,
        dataset.teamFixtures,
        dataset.clubHealthByTeamId,
        sampleProjected
      );
      const wireWithProj = hydratePlannerDataset(
        dehydratePlannerDataset({
          ...dataset,
          projectedSchedule: sampleProjected,
        })
      );
      check(
        "Phase 4 Projected DGW/BGW Calendar: Surfaces advisory in Chip Radar & survives lossless wire codec round-trip",
        (projRadar.projectedAdvisories ?? []).some(
          (a) => a.gwId === projGw && a.kind === "dgw" && a.probabilityPct === 75
        ) &&
          (wireWithProj.projectedSchedule ?? []).some(
            (e) => e.gwId === projGw && e.teamIds.length === 4
          ),
        `advisories=${projRadar.projectedAdvisories?.length ?? 0}, wireProj=${wireWithProj.projectedSchedule?.length ?? 0}`
      );

      // --- Phase 5: Zero-Cost Late-Season Motivation (GW 33..38) & Admin Match Context Calibration ---
      const fx17 = { ...fx1, fixtureId: 9017, gameweekId: 17 };
      const fx36 = { ...fx1, fixtureId: 9036, gameweekId: 36 };
      const motNeutralMap = new Map([
        [1, { ...mockTeamMap.get(1)!, lateSeasonMotivation: "neutral" as const }],
        [2, { ...mockTeamMap.get(2)!, lateSeasonMotivation: "neutral" as const }],
      ]);
      const motRunInMap = new Map([
        [1, { ...mockTeamMap.get(1)!, lateSeasonMotivation: "title_push" as const }],
        [2, { ...mockTeamMap.get(2)!, lateSeasonMotivation: "beach_mode" as const }],
      ]);
      const gw17Neutral = calculatePlayerNextGwXpts(
        { ...baseIronInput, openGameweekId: 17, nextFixtures: [fx17] },
        17,
        motNeutralMap,
        mockAvg
      );
      const gw17Mot = calculatePlayerNextGwXpts(
        { ...baseIronInput, openGameweekId: 17, nextFixtures: [fx17] },
        17,
        motRunInMap,
        mockAvg
      );
      const gw36Neutral = calculatePlayerNextGwXpts(
        { ...baseIronInput, openGameweekId: 36, nextFixtures: [fx36] },
        36,
        motNeutralMap,
        mockAvg
      );
      const gw36Mot = calculatePlayerNextGwXpts(
        { ...baseIronInput, openGameweekId: 36, nextFixtures: [fx36] },
        36,
        motRunInMap,
        mockAvg
      );
      check(
        "Phase 5 Late-Season Motivation: GW 17 stays identical, while GW 36 title-push vs beach-mode boosts attacking xPts cleanly",
        gw17Neutral.total === gw17Mot.total && gw36Mot.total > gw36Neutral.total,
        `gw17=${gw17Neutral.total}/${gw17Mot.total}, gw36=${gw36Neutral.total}->${gw36Mot.total}`
      );

      // Admin Match Context calibration (`heavy_favorite`, `tight_low_scoring`, `european_sandwich`, `rotated_dead_rubber`)
      const mcBase33 = calculatePlayerNextGwXpts(
        { ...baseIronInput, nextFixtures: [fx1, fx34] },
        33,
        mockTeamMap,
        mockAvg
      );
      const mcFav33 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          matchContextByTeamGw: { "1:33": "heavy_favorite" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const mcFav34 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          matchContextByTeamGw: { "1:33": "heavy_favorite" },
        },
        34,
        mockTeamMap,
        mockAvg
      );
      const mcTight33 = calculatePlayerNextGwXpts(
        {
          ...baseIronInput,
          nextFixtures: [fx1, fx34],
          matchContextByTeamGw: { "1:33": "tight_low_scoring" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const rotPlayerInput = {
        ...baseIronInput,
        positionId: 3,
        nowCost: 75,
        minutes: 720,
        starts: 10,
        teamFinishedFixtures: 15,
        goalsScored: 3,
        assists: 2,
        expectedGoals: 2.6,
        expectedAssists: 2.1,
        clubTotalXgi: 35,
        penaltiesOrder: null,
        recentClubMinutes: [72, 68, 70, 65, 71],
        nextFixtures: [fx1, fx34],
      };
      const rotEuroBase = calculatePlayerNextGwXpts(
        rotPlayerInput,
        33,
        mockTeamMap,
        mockAvg
      );
      const rotEuroSand = calculatePlayerNextGwXpts(
        {
          ...rotPlayerInput,
          matchContextByTeamGw: { "1:33": "european_sandwich" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const rotEuroRisk = resolvePlayerGwRotationRisk(
        {
          ...rotPlayerInput,
          matchContextByTeamGw: { "1:33": "european_sandwich" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      const rotDeadRubber = calculatePlayerNextGwXpts(
        {
          ...rotPlayerInput,
          matchContextByTeamGw: { "1:33": "rotated_dead_rubber" },
        },
        33,
        mockTeamMap,
        mockAvg
      );
      check(
        "Phase 5 Admin Match Context: heavy_favorite lifts GW33 only, tight_low_scoring lowers attack, european_sandwich & dead_rubber apply rotation",
        mcFav33.total > mcBase33.total &&
          mcFav34.total === mcBase33.total &&
          mcTight33.total < mcBase33.total &&
          rotEuroSand.total < rotEuroBase.total &&
          rotEuroRisk === "high" &&
          rotDeadRubber.total < rotEuroSand.total,
        `base=${mcBase33.total}, fav33=${mcFav33.total}, fav34=${mcFav34.total}, tight=${mcTight33.total}, euro=${rotEuroBase.total}->${rotEuroSand.total} (${rotEuroRisk}), dead=${rotDeadRubber.total}`
      );
    }
  }

  // ── 12. xPts 7.0 & Doctor Solver 4.0 World-Class Regression Guards ───────
  {
    // 12A. Wire round-trip & joint tail / minutesForecast monotonicity across live dataset
    const roundTripped = hydratePlannerDataset(dehydratePlannerDataset(dataset));
    const sampleActive = roundTripped.players
      .filter((p) => p.status === "a" && (p.xptsByGw[testBaseGw] ?? 0) >= 3.0)
      .slice(0, 40);
    let tailsOk = sampleActive.length >= 10;
    let minsOk = sampleActive.length >= 10;
    for (const p of sampleActive) {
      const t = p.tailsByGw?.[testBaseGw];
      const h = p.haulProbByGw?.[testBaseGw] ?? 0;
      const mList = p.minutesByGw?.[testBaseGw];
      if (!t || t[0] + 0.02 < h || h + 0.02 < t[1] || t[0] > 1.001 || t[1] < 0) {
        tailsOk = false;
      }
      if (
        !mList ||
        mList.length === 0 ||
        mList.some(
          ([startPct, sixtyPct, fullPct, subPct, expected]) =>
            startPct < 0 ||
            startPct > 100 ||
            sixtyPct < 0 ||
            sixtyPct > startPct + 1 ||
            fullPct < 0 ||
            fullPct > sixtyPct + 1 ||
            subPct < 0 ||
            startPct + subPct > 101 ||
            expected < 0 ||
            expected > 95
        )
      ) {
        minsOk = false;
      }
    }
    check(
      "xPts 7.0 wire round-trip preserves valid monotonic tailsByGw (P>=8 >= haul >= P>=15) & minutesByGw",
      tailsOk && minsOk,
      `checked ${sampleActive.length} active players`
    );

    // 12B. Club Absence Redistribution flags #1 penalty taker absence & computes bounded missingAttShare
    const mockFixGw = [
      {
        fixtureId: 99999,
        gameweekId: testBaseGw,
        kickoffTime: null,
        opponent: { id: 2, code: 2, shortName: "OPP" },
        isHome: true,
        difficulty: 3,
      },
    ];
    const absenceProfiles = computeClubAbsenceProfiles(
      [
        {
          id: 1001,
          teamId: 1,
          positionId: 3,
          status: "i",
          chanceOfPlaying: 0,
          minutes: 900,
          expectedGoals: 6.0,
          expectedAssists: 4.0,
          penaltiesOrder: 1,
          nextFixtures: mockFixGw,
        },
        {
          id: 1002,
          teamId: 1,
          positionId: 3,
          status: "a",
          chanceOfPlaying: 100,
          minutes: 900,
          expectedGoals: 3.0,
          expectedAssists: 3.5,
          penaltiesOrder: 2,
          nextFixtures: mockFixGw,
        },
        {
          id: 1003,
          teamId: 1,
          positionId: 4,
          status: "a",
          chanceOfPlaying: 100,
          minutes: 850,
          expectedGoals: 4.5,
          expectedAssists: 1.5,
          penaltiesOrder: null,
          nextFixtures: mockFixGw,
        },
      ],
      testBaseGw,
      testBaseGw
    );
    const club1Impact = absenceProfiles.get(1)?.byGw[testBaseGw];
    check(
      "xPts 7.0 Club Absence Redistribution flags #1 penalty absence (`pen1Out`) and bounds `missingAttShare` <= 0.40",
      Boolean(
        club1Impact &&
          club1Impact.pen1Out &&
          club1Impact.missingAttShare > 0.15 &&
          club1Impact.missingAttShare <= 0.4
      ),
      club1Impact
        ? `pen1Out=${club1Impact.pen1Out}, missingAttShare=${club1Impact.missingAttShare.toFixed(3)}`
        : "missing"
    );

    // 12C. Exact Auto-Sub EV strictly values a playing bench over a 0-xP dead bench when a starter carries rotation risk
    const squadPlayers15 = baseState.squad.map((s) => s.player);
    const benchOutfieldTarget = baseState.bench.find(
      (b) => b.player.position.id >= 2 && b.gwXpts >= 1.5
    );
    const starterToRisk = baseState.starters.find((s) => s.player.position.id >= 2);
    if (benchOutfieldTarget && starterToRisk) {
      const withPlayableBench = squadPlayers15.map((p) =>
        p.id === starterToRisk.player.id
          ? {
              ...p,
              minutesByGw: {
                ...p.minutesByGw,
                [testBaseGw]: [[45, 42, 30, 15, 42] as [number, number, number, number, number]],
              },
            }
          : p.id === benchOutfieldTarget.player.id
            ? {
                ...p,
                xptsByGw: { ...p.xptsByGw, [testBaseGw]: 4.8 },
                minutesByGw: {
                  ...p.minutesByGw,
                  [testBaseGw]: [[95, 92, 85, 3, 86] as [number, number, number, number, number]],
                },
              }
            : p
      );
      const withDeadBench = withPlayableBench.map((p) =>
        p.id === benchOutfieldTarget.player.id
          ? {
              ...p,
              xptsByGw: { ...p.xptsByGw, [testBaseGw]: 0 },
              minutesByGw: {
                ...p.minutesByGw,
                [testBaseGw]: [[0, 0, 0, 0, 0] as [number, number, number, number, number]],
              },
            }
          : p
      );
      const evPlayable = evaluateSquadGwProjection(
        withPlayableBench,
        dataset.teamFixtures,
        testBaseGw,
        null,
        testBaseGw
      ).xiXpts;
      const evDead = evaluateSquadGwProjection(
        withDeadBench,
        dataset.teamFixtures,
        testBaseGw,
        null,
        testBaseGw
      ).xiXpts;
      check(
        "Doctor Solver 4.0 Exact Auto-Sub EV strictly values playable bench cover over dead bench",
        evPlayable > evDead + 0.5,
        `playable=${evPlayable.toFixed(2)} vs dead=${evDead.toFixed(2)}`
      );
    }

    // 12D. Full 15-Player Wildcard & Free Hit Optimizer (`chipRebuildPlan`) legality & positive EV
    const wcDraft = {
      ...simDraft,
      decisions: {
        [String(testBaseGw)]: { transfers: [], chip: "wildcard" as const, lineup: null },
      },
    };
    const wcState = simulatePlannerHorizon(wcDraft, dataset).get(testBaseGw)!;
    const wcReport = computeDoctorSuggest({ gwState: wcState, dataset });
    let wcLegal = false;
    if (wcReport.chipRebuildPlan && wcReport.chipRebuildPlan.chip === "wildcard") {
      const wcApplied = simulatePlannerHorizon(
        {
          ...wcDraft,
          decisions: {
            [String(testBaseGw)]: {
              transfers: wcReport.chipRebuildPlan.moves,
              chip: "wildcard",
              lineup: null,
            },
          },
        },
        dataset
      ).get(testBaseGw)!;
      wcLegal =
        isValidFullSquad(
          wcApplied.squad.map((s) => ({
            positionId: s.player.position.id as 1 | 2 | 3 | 4,
            teamId: s.player.team.id,
          }))
        ) &&
        wcApplied.bankTenths >= 0 &&
        wcReport.chipRebuildPlan.horizonXiNetGain >= 0;
    }
    check(
      "Doctor Solver 4.0 Wildcard Full 15-Player Optimizer produces 100% legal +EV rebuild",
      wcLegal,
      wcReport.chipRebuildPlan
        ? `moves=${wcReport.chipRebuildPlan.movesCount}, kept=${wcReport.chipRebuildPlan.keptCount}, bank=${wcReport.chipRebuildPlan.bankAfterTenths}, +${wcReport.chipRebuildPlan.horizonXiNetGain}xP`
        : "null"
    );

    const fhRebuild = fhDoctorReport.chipRebuildPlan;
    let fhLegal = false;
    if (fhRebuild && fhRebuild.chip === "freehit" && fhRebuild.horizonGwsCount === 1) {
      const fhApplied = simulatePlannerHorizon(
        {
          ...simDraft,
          decisions: {
            [String(testBaseGw)]: {
              transfers: fhRebuild.moves,
              chip: "freehit",
              lineup: null,
            },
          },
        },
        dataset
      ).get(testBaseGw)!;
      fhLegal =
        isValidFullSquad(
          fhApplied.squad.map((s) => ({
            positionId: s.player.position.id as 1 | 2 | 3 | 4,
            teamId: s.player.team.id,
          }))
        ) &&
        fhApplied.bankTenths >= 0 &&
        fhRebuild.gwXiNetGain >= 0;
    }
    check(
      "Doctor Solver 4.0 Free Hit Full 15-Player Optimizer produces 100% legal 1-GW +EV rebuild",
      fhLegal,
      fhRebuild
        ? `moves=${fhRebuild.movesCount}, kept=${fhRebuild.keptCount}, bank=${fhRebuild.bankAfterTenths}, +${fhRebuild.gwXiNetGain}xP`
        : "null"
    );

    // 12E. GW 38 never emits `roll_ft` (uses `keep_squad` when holding)
    const gw38State = simulatePlannerHorizon(simDraft, dataset).get(38);
    if (gw38State) {
      const gw38Report = computeDoctorSuggest({ gwState: gw38State, dataset });
      check(
        "Doctor Solver 4.0 never emits `roll_ft` in GW 38 finale (uses `keep_squad` or transfer verdict)",
        gw38Report.verdictKind !== "roll_ft",
        `gw38 verdict=${gw38Report.verdictKind}`
      );
    }

    // 12F. Smart Vice-Captain populated & distinct from Safe Captain
    check(
      "Unified Captaincy populates Smart Vice-Captain distinct from Safe Captain",
      Boolean(
        doctorBase.captaincy.viceCaptain &&
          doctorBase.captaincy.normal &&
          doctorBase.captaincy.viceCaptain.player.id !==
            doctorBase.captaincy.normal.node.player.id
      ),
      doctorBase.captaincy.viceCaptain
        ? `C=${doctorBase.captaincy.normal?.node.player.webName}, VC=${doctorBase.captaincy.viceCaptain.player.webName}, sharesFix=${doctorBase.captaincy.viceSharesFixture}`
        : "missing VC"
    );

    // 12G. Multi-night price shortfall & 50%-profit resale cushion
    const nowIso = new Date().toISOString();
    const tomorrowIso = new Date(Date.now() + 20 * 3600 * 1000).toISOString();
    const deadlineIso = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const mockPriceMap = {
      101: {
        webName: "TargetRiser",
        tonightLikelihood: 4,
        market: {
          asOf: nowIso,
          cost: 80,
          nights: [
            {
              offset: 0 as const,
              deadlineIso: tomorrowIso,
              projectedPercent: 105,
              likelihood: 4,
            },
          ],
        },
      },
      202: {
        webName: "CushionSeller",
        tonightLikelihood: -4,
        market: {
          asOf: nowIso,
          cost: 65,
          nights: [
            {
              offset: 0 as const,
              deadlineIso: tomorrowIso,
              projectedPercent: -105,
              likelihood: -4,
            },
          ],
        },
      },
    };
    const riseShortfall = resolveTransferPriceUrgency([202], [101], mockPriceMap, {
      bankAfterTenths: 0,
      outSellingPrices: { 202: { purchasePrice: 60, nowCost: 65 } }, // selling 62; -0.1 -> 64 STILL sells 62!
      deadlineIso,
    });
    const cushionDropOnly = resolveTransferPriceUrgency([202], [], mockPriceMap, {
      bankAfterTenths: 0,
      outSellingPrices: { 202: { purchasePrice: 60, nowCost: 65 } },
      deadlineIso,
    });
    check(
      "Multi-night price urgency flags exact £0.1m shortfall on riser & respects 50% odd-profit resale cushion",
      riseShortfall?.urgency === "buy_tonight" &&
        riseShortfall.shortfallTenths === 1 &&
        (cushionDropOnly?.shortfallTenths ?? 0) === 0,
      `rise=${riseShortfall?.urgency}(shortfall=${riseShortfall?.shortfallTenths}), cushionShortfall=${cushionDropOnly?.shortfallTenths ?? 0}`
    );

    // 12H. Chip Radar pins explicitly scheduled chips (`scheduled: true`) without double-booking same GW
    const schedGw = Math.min(38, testBaseGw + 1);
    const schedHorizon = simulatePlannerHorizon(
      {
        ...simDraft,
        decisions: {
          [String(schedGw)]: { transfers: [], chip: "wildcard", lineup: null },
        },
      },
      dataset
    );
    const schedRadar = computeChipWindowRadar(
      schedHorizon,
      testBaseGw,
      dataset.optimalXiXptsByGw,
      dataset.teamFixtures,
      dataset.clubHealthByTeamId,
      dataset.projectedSchedule
    );
    const wcSchedTip = schedRadar.tips.find((t) => t.code === "wildcard");
    const otherSameGw = schedRadar.tips.find(
      (t) => t.code !== "wildcard" && t.gameweekId === schedGw
    );
    check(
      "Chip Radar pins explicitly scheduled Wildcard (`scheduled: true`) and never double-books another chip in that GW",
      Boolean(wcSchedTip?.scheduled && wcSchedTip.gameweekId === schedGw && !otherSameGw),
      `wc=${wcSchedTip?.gameweekId}(scheduled=${wcSchedTip?.scheduled}), conflict=${otherSameGw?.code ?? "none"}`
    );

    // ── 13. Doctor Fantasy Expert Brain 5.0 Regression Guards ────────────────
    // 13A. Live Buy-Window Gate blocks back-to-back tough away gauntlets (non-Top-2), respects FH & planned WC
    const toughAwayClubs = Object.entries(dataset.clubHealthByTeamId ?? {})
      .map(([tid, h]) => ({ teamId: Number(tid), leagueRank: h.leagueRank }))
      .sort((a, b) => a.leagueRank - b.leagueRank)
      .slice(2, 6);
    const sampleDef = dataset.players.find(
      (p) =>
        p.position.id === 2 &&
        p.status === "a" &&
        toughAwayClubs.every((c) => c.teamId !== p.team.id)
    );
    if (sampleDef && toughAwayClubs.length >= 2 && testBaseGw <= 35) {
      const oppA = toughAwayClubs[0]!;
      const oppB = toughAwayClubs[1]!;
      const oppATeam = dataset.teams.find((t) => t.id === oppA.teamId);
      const oppBTeam = dataset.teams.find((t) => t.id === oppB.teamId);
      if (oppATeam && oppBTeam) {
        const syntheticTeamFx: typeof dataset.teamFixtures = {
          ...dataset.teamFixtures,
          [sampleDef.team.id]: {
            ...(dataset.teamFixtures[sampleDef.team.id] ?? {}),
            [testBaseGw]: [
              {
                fixtureId: 990001,
                gameweekId: testBaseGw,
                opponentId: oppATeam.id,
                opponentShort: oppATeam.shortName,
                opponentCode: oppATeam.code,
                isHome: false,
                difficulty: 3,
                kickoffTime: null,
              },
            ],
            [testBaseGw + 1]: [
              {
                fixtureId: 990002,
                gameweekId: testBaseGw + 1,
                opponentId: oppBTeam.id,
                opponentShort: oppBTeam.shortName,
                opponentCode: oppBTeam.code,
                isHome: false,
                difficulty: 3,
                kickoffTime: null,
              },
            ],
          },
        };
        const blockedNormal = isIncomingScheduleTrap({
          player: sampleDef,
          gw: testBaseGw,
          isFreeHit: false,
          teamFixtures: syntheticTeamFx,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
        });
        const openOnFh = !isIncomingScheduleTrap({
          player: sampleDef,
          gw: testBaseGw,
          isFreeHit: true,
          teamFixtures: syntheticTeamFx,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
        });
        const openOnNextWc = !isIncomingScheduleTrap({
          player: sampleDef,
          gw: testBaseGw,
          isFreeHit: false,
          teamFixtures: syntheticTeamFx,
          clubHealthByTeamId: dataset.clubHealthByTeamId,
          plannedChipsByGw: { [testBaseGw + 1]: "wildcard" },
        });
        check(
          "Expert Brain 5.0 Buy-Window Gate blocks live back-to-back tough Away gauntlet (and unlocks on FH / GW+1 WC)",
          blockedNormal && openOnFh && openOnNextWc,
          `blockedNormal=${blockedNormal}, openOnFh=${openOnFh}, openOnNextWc=${openOnNextWc}`
        );
      }
    }

    // 13B. Focused Dual Club-Diverse Plan discipline (`<= 2` plans, distinct incoming clubs, zero `singleAlternatives` clutter)
    const distinctPlanClubsOk =
      doctorBase.comboPlans.length <= 1 ||
      doctorBase.comboPlans[1]!.legs.every(
        (leg) =>
          !doctorBase.comboPlans[0]!.legs.some(
            (l0) => l0.inPlayer.team.id === leg.inPlayer.team.id
          )
      );
    check(
      "Doctor Suggest 8.0 enforces focused Dual Club-Diverse Plan architecture (<=2 plans, distinct clubs) and empty singleAlternatives",
      doctorBase.comboPlans.length <= 2 &&
        distinctPlanClubsOk &&
        doctorBase.singleAlternatives.length === 0,
      `plans=${doctorBase.comboPlans.length}, distinctClubs=${distinctPlanClubsOk}, alts=${doctorBase.singleAlternatives.length}`
    );

    // 13C. 5-FT Declining Squad unlocks legal 3-Move Free Mini-Rebuild (0 hits, <= 2 plans)
    {
      const pMap13 = new Map(dataset.players.map((p) => [p.id, p]));
      const baseIdsSet = new Set(simDraft.initialSquad.map((m) => m.id));
      const weakByPos = (pos: number, minC: number, maxC: number) =>
        dataset.players.filter(
          (p) =>
            p.position.id === pos &&
            p.status === "a" &&
            p.nowCost >= minC &&
            p.nowCost <= maxC &&
            (p.xptsByGw[testBaseGw] ?? 0) <= 2.4 &&
            !baseIdsSet.has(p.id)
        );
      const declSquad = simDraft.initialSquad.map((m) => ({ ...m }));
      const declClubs = new Map<number, number>();
      for (const m of declSquad) {
        const pl = pMap13.get(m.id);
        if (pl) declClubs.set(pl.team.id, (declClubs.get(pl.team.id) ?? 0) + 1);
      }
      const injectWeak = (pos: number, pool: typeof dataset.players) => {
        for (let i = 0; i < declSquad.length; i++) {
          const cur = pMap13.get(declSquad[i]!.id);
          if (!cur || cur.position.id !== pos || cur.nowCost >= 130) continue;
          const cand = pool.find(
            (c) =>
              !declSquad.some((m) => m.id === c.id) &&
              (declClubs.get(c.team.id) ?? 0) - (c.team.id === cur.team.id ? 1 : 0) < 3
          );
          if (!cand) continue;
          declClubs.set(cur.team.id, (declClubs.get(cur.team.id) ?? 1) - 1);
          declClubs.set(cand.team.id, (declClubs.get(cand.team.id) ?? 0) + 1);
          declSquad[i] = { id: cand.id, purchasePrice: cand.nowCost };
          return true;
        }
        return false;
      };
      const wMids = weakByPos(3, 55, 75);
      const wDefs = weakByPos(2, 48, 60);
      const wFwds = weakByPos(4, 55, 75);
      if (
        injectWeak(3, wMids) &&
        injectWeak(2, wDefs) &&
        injectWeak(4, wFwds) &&
        injectWeak(3, wMids.slice(1))
      ) {
        const fiveFtDeclDraft = {
          ...simDraft,
          initialSquad: declSquad,
          initialBank: 25,
          initialFreeTransfers: 5,
        };
        const fiveFtDeclState = simulatePlannerHorizon(fiveFtDeclDraft, dataset).get(
          testBaseGw
        )!;
        const fiveFtDeclRep = computeDoctorSuggest({
          gwState: fiveFtDeclState,
          dataset,
        });
        const top3Plan = fiveFtDeclRep.comboPlans[0] ?? null;
        let exec3Legal = false;
        if (top3Plan && top3Plan.movesCount === 3 && top3Plan.extraHitCost === 0) {
          const applied3 = simulatePlannerHorizon(
            {
              ...fiveFtDeclDraft,
              decisions: {
                [String(testBaseGw)]: {
                  transfers: top3Plan.legs.map((l) => ({
                    outId: l.outPlayer.player.id,
                    inId: l.inPlayer.id,
                  })),
                  chip: null,
                  lineup: null,
                },
              },
            },
            dataset
          ).get(testBaseGw)!;
          exec3Legal =
            isValidFullSquad(
              applied3.squad.map((s) => ({
                positionId: s.player.position.id as 1 | 2 | 3 | 4,
                teamId: s.player.team.id,
              }))
            ) && applied3.bankTenths >= 0;
        }
        check(
          "Expert Brain 5.5 5-FT declining squad unlocks legal 3-Move Free Mini-Rebuild (0 hit, 1 decisive plan)",
          Boolean(
            top3Plan &&
              top3Plan.movesCount === 3 &&
              top3Plan.extraHitCost === 0 &&
              exec3Legal &&
              fiveFtDeclRep.comboPlans.length === 1 &&
              fiveFtDeclRep.singleAlternatives.length === 0
          ),
          top3Plan
            ? `moves=${top3Plan.movesCount}, hit=-${top3Plan.extraHitCost}, plans=${fiveFtDeclRep.comboPlans.length}, +${top3Plan.horizonXiNetGain}xP`
            : "none"
        );
      }
    }

    // 13D & 13E. Smart Chip Triggers (Squad Collision -> FH, Multi-GW Decay -> WC) & Strict Availability Guard
    {
      const usedHalfEvent = testBaseGw >= 20 ? 20 : 1;
      const buildBiased15 = (
        preferredTeamIds: Set<number>,
        maxGwXpts?: number,
        minGwXpts?: number
      ) => {
        const quotas: Record<number, number> = { 1: 2, 2: 5, 3: 5, 4: 3 };
        const picked: typeof dataset.players = [];
        const clubs = new Map<number, number>();
        for (const pos of [1, 2, 3, 4]) {
          const pool = dataset.players
            .filter((p) => p.position.id === pos && p.status === "a" && p.minutes >= 450)
            .sort((a, b) => {
              const ap = preferredTeamIds.has(a.team.id) ? 1 : 0;
              const bp = preferredTeamIds.has(b.team.id) ? 1 : 0;
              if (bp !== ap) return bp - ap;
              const ax = a.xptsByGw[testBaseGw] ?? 0;
              const bx = b.xptsByGw[testBaseGw] ?? 0;
              return maxGwXpts !== undefined ? ax - bx : bx - ax;
            });
          for (const p of pool) {
            if (picked.filter((x) => x.position.id === pos).length >= quotas[pos]!) break;
            if ((clubs.get(p.team.id) ?? 0) >= 3) continue;
            const gxp = p.xptsByGw[testBaseGw] ?? 0;
            if (
              maxGwXpts !== undefined &&
              gxp > maxGwXpts &&
              preferredTeamIds.has(p.team.id)
            ) {
              continue;
            }
            if (minGwXpts !== undefined && gxp < minGwXpts) {
              continue;
            }
            picked.push(p);
            clubs.set(p.team.id, (clubs.get(p.team.id) ?? 0) + 1);
          }
        }
        return picked.length === 15
          ? picked.map((p) => ({ id: p.id, purchasePrice: p.nowCost }))
          : null;
      };

      // Dynamically pick the 3 toughest head-to-head fixtures (highest FDR clash) in `testBaseGw` or next 5 GWs
      let clashTestGw = testBaseGw;
      let top3Clashes: Array<{
        a: number;
        b: number;
        combinedDiff: number;
        combinedRank: number;
      }> = [];
      for (
        let probeGw = testBaseGw;
        probeGw <= Math.min(36, testBaseGw + 5);
        probeGw += 1
      ) {
        const pairRankSeen = new Set<string>();
        const gwMatchups: Array<{
          a: number;
          b: number;
          combinedDiff: number;
          combinedRank: number;
        }> = [];
        for (const team of dataset.teams) {
          const fx = dataset.teamFixtures[team.id]?.[probeGw] ?? [];
          if (fx.length !== 1) continue;
          const oppId = fx[0]!.opponentId;
          const oppFx = dataset.teamFixtures[oppId]?.[probeGw] ?? [];
          if (oppFx.length !== 1) continue;
          const key = team.id < oppId ? `${team.id}-${oppId}` : `${oppId}-${team.id}`;
          if (pairRankSeen.has(key)) continue;
          pairRankSeen.add(key);
          const rA = dataset.clubHealthByTeamId?.[team.id]?.leagueRank ?? 10;
          const rB = dataset.clubHealthByTeamId?.[oppId]?.leagueRank ?? 10;
          const combinedDiff = (fx[0]!.difficulty ?? 3) + (oppFx[0]!.difficulty ?? 3);
          gwMatchups.push({ a: team.id, b: oppId, combinedDiff, combinedRank: rA + rB });
        }
        gwMatchups.sort(
          (x, y) => y.combinedDiff - x.combinedDiff || x.combinedRank - y.combinedRank
        );
        const top3 = gwMatchups.slice(0, 3);
        const avgDiff =
          top3.length > 0
            ? top3.reduce((s, m) => s + m.combinedDiff, 0) / (top3.length * 2)
            : 0;
        if (top3.length === 3 && avgDiff >= 3.35) {
          clashTestGw = probeGw;
          top3Clashes = top3;
          break;
        }
        if (probeGw === testBaseGw) {
          top3Clashes = top3;
        }
      }
      const clashTeams = new Set<number>(top3Clashes.flatMap((m) => [m.a, m.b]));
      const clashSquad = buildBiased15(clashTeams);
      const clashHalfEvent = clashTestGw >= 20 ? 20 : 1;
      if (clashSquad) {
        const colAvailDraft = {
          ...simDraft,
          initialSquad: clashSquad,
          initialBank: 10,
          initialFreeTransfers: 1,
          historicalChips: [],
        };
        const colAvailRep = computeDoctorSuggest({
          gwState: simulatePlannerHorizon(colAvailDraft, dataset).get(clashTestGw)!,
          dataset,
        });
        const colUsedRep = computeDoctorSuggest({
          gwState: simulatePlannerHorizon(
            {
              ...colAvailDraft,
              historicalChips: [{ code: "freehit" as const, event: clashHalfEvent }],
            },
            dataset
          ).get(clashTestGw)!,
          dataset,
        });
        check(
          "Expert Brain 5.0 Squad Collision triggers Free Hit (`squad_collision`) ONLY when FH is available",
          colAvailRep.verdictKind === "crisis_chip" &&
            colAvailRep.recommendedChipCode === "freehit" &&
            colAvailRep.recommendedChipReason === "squad_collision" &&
            (colAvailRep.collisionStartersCount ?? 0) >= 6 &&
            colUsedRep.recommendedChipCode !== "freehit",
          `gw=${clashTestGw}, avail=${colAvailRep.recommendedChipCode}(${colAvailRep.recommendedChipReason}, colliding=${colAvailRep.collisionStartersCount}), used=${colUsedRep.recommendedChipCode}`
        );
      }

      // Dynamically pick 8 bottom/low-xP clubs for Multi-GW Decay -> Wildcard
      const lowTeams = new Set<number>(
        Object.entries(dataset.clubHealthByTeamId ?? {})
          .map(([tid, h]) => ({ teamId: Number(tid), leagueRank: h.leagueRank }))
          .sort((a, b) => b.leagueRank - a.leagueRank)
          .slice(0, 8)
          .map((c) => c.teamId)
      );
      const decaySquad = buildBiased15(lowTeams, 3.5, 1.6);
      if (decaySquad && testBaseGw <= 36) {
        const decAvailDraft = {
          ...simDraft,
          initialSquad: decaySquad,
          initialBank: 20,
          initialFreeTransfers: 1,
          historicalChips: [{ code: "freehit" as const, event: usedHalfEvent }],
        };
        const decAvailRep = computeDoctorSuggest({
          gwState: simulatePlannerHorizon(decAvailDraft, dataset).get(testBaseGw)!,
          dataset,
        });
        const decUsedRep = computeDoctorSuggest({
          gwState: simulatePlannerHorizon(
            {
              ...decAvailDraft,
              historicalChips: [
                { code: "freehit" as const, event: usedHalfEvent },
                { code: "wildcard" as const, event: usedHalfEvent },
              ],
            },
            dataset
          ).get(testBaseGw)!,
          dataset,
        });
        check(
          "Expert Brain 5.0 Multi-GW Decay triggers Wildcard (`horizon_decay`) ONLY when WC is available",
          decAvailRep.verdictKind === "crisis_chip" &&
            decAvailRep.recommendedChipCode === "wildcard" &&
            decAvailRep.recommendedChipReason === "horizon_decay" &&
            decUsedRep.recommendedChipCode !== "wildcard",
          `avail=${decAvailRep.recommendedChipCode}(${decAvailRep.recommendedChipReason}, count=${decAvailRep.crisisCount}), used=${decUsedRep.recommendedChipCode}`
        );
      }
    }

    // 13F. Single Sub Cameo on Proven Season Regular (4/5 starts, >=78% season) with published XI keeps `rot = low`
    {
      const sampleAtt = dataset.players.find(
        (p) => p.position.id === 3 && (p.starts ?? 0) >= 12 && p.teamFinishedFixtures >= 14
      );
      if (sampleAtt) {
        const synthMap = new Map([
          [
            sampleAtt.team.id,
            synthesizeCalibratedClubStrength({
              id: sampleAtt.team.id,
              strength: 4,
              strengthAttackHome: 1200,
              strengthAttackAway: 1180,
              strengthDefHome: 1200,
              strengthDefAway: 1180,
              rawOverallHome: 4,
              rawOverallAway: 4,
              homePlayed: 8,
              homeGoalsFor: 14,
              homeGoalsAgainst: 7,
              awayPlayed: 8,
              awayGoalsFor: 12,
              awayGoalsAgainst: 9,
              teamTotalXg: 25,
              teamTotalXgc: 16,
            }),
          ],
        ]);
        const synthAvg = computeLeagueStrengthAverages(synthMap.values());
        const rotLow = resolvePlayerGwRotationRisk(
          {
            positionId: 3,
            teamId: sampleAtt.team.id,
            nowCost: 90,
            status: "a",
            chanceOfPlaying: 100,
            minutes: 1320,
            starts: 15,
            teamFinishedFixtures: 16,
            form: 4.5,
            formSpark: [5, 6, 4, 5, 1],
            goalsScored: 6,
            assists: 4,
            expectedGoals: 5.5,
            expectedAssists: 3.5,
            defcon: 40,
            saves: 0,
            bonus: 8,
            yellowCards: 2,
            redCards: 0,
            penaltiesOrder: 1,
            nextFixtures: sampleAtt.nextFixtures,
            openGameweekId: testBaseGw,
            recentClubMinutes: [90, 90, 88, 84, 85, 22],
            predictedStartProb: 0.9,
          },
          testBaseGw,
          synthMap,
          synthAvg
        );
        check(
          "Expert Brain 5.5 keeps proven regular (15/16 starts, 4/5 recent starts + 1 sub, predicted XI) at `low` rotation risk",
          rotLow === "low",
          `got ${rotLow}`
        );
      }
    }

    // 13G. Anti-Head-to-Head Home->Away & Calibrated Market Openness (<= 6 clubs blocked for ATT)
    {
      let attBlockedClubs = 0;
      for (const t of dataset.teams) {
        const rep = dataset.players.find(
          (p) =>
            p.team.id === t.id &&
            p.position.id === 3 &&
            p.status === "a" &&
            p.nowCost < 85
        );
        if (
          rep &&
          isIncomingScheduleTrap({
            player: rep,
            gw: testBaseGw,
            isFreeHit: false,
            teamFixtures: dataset.teamFixtures,
            clubHealthByTeamId: dataset.clubHealthByTeamId,
          })
        ) {
          attBlockedClubs += 1;
        }
      }
      check(
        "Expert Brain 5.5 calibrated Buy-Window never blacklists half the league (<= 6/20 ATT clubs trapped)",
        attBlockedClubs <= 6,
        `attBlocked=${attBlockedClubs}/20`
      );
    }

    // 14. Market Odds Vig-Removal, Dynamic Quota Pacing Governor & HiGHS Multi-GW MILP Guards
    {
      const {
        removeBookmakerVigPower,
        invertMatchOddsToExpectedGoals,
      } = await import("../src/lib/odds-math");
      const { evaluateOddsPacingBudget } = await import("../src/server/sync/odds");
      const { solveMultiGwMilp } = await import("../src/lib/milp-solver");

      // 14A. Power-method vig removal sums to 1.000 & matches favorite ordering
      const fair = removeBookmakerVigPower([1.55, 4.3, 6.0]);
      const fairSum = fair ? fair.reduce((a, b) => a + b, 0) : 0;
      check(
        "Market Odds power-method vig removal normalizes 1X2 probabilities to 1.000",
        Boolean(fair) &&
          Math.abs(fairSum - 1) < 1e-4 &&
          fair![0]! > fair![1]! &&
          fair![1]! > fair![2]!,
        `sum=${fairSum.toFixed(4)}`
      );

      // 14B. Dixon-Coles 2D inversion reproduces implied market probabilities & realistic xG
      const inv = invertMatchOddsToExpectedGoals({
        homeWinProb: fair![0]!,
        drawProb: fair![1]!,
        awayWinProb: fair![2]!,
        over25Prob: 0.58,
        bttsProb: null,
      });
      check(
        "Market Odds Dixon-Coles inversion yields realistic favorite/underdog xG and CS%",
        Boolean(inv) &&
          inv!.homeExpectedGoals > inv!.awayExpectedGoals &&
          inv!.homeExpectedGoals > 1.4 &&
          inv!.homeExpectedGoals < 3.2 &&
          inv!.homeCleanSheetProb > 0.25 &&
          inv!.homeCleanSheetProb < 0.7,
        inv
          ? `hXG=${inv.homeExpectedGoals}, aXG=${inv.awayExpectedGoals}, hCS=${inv.homeCleanSheetProb}`
          : "null"
      );

      // 14C. Dynamic Pacing Governor never exhausts free 500-credit monthly budget
      const baseLedger = {
        version: 1 as const,
        monthKey: "2026-12",
        monthlyCap: 500,
        usedThisMonth: 100,
        remainingReported: 400,
        lastSyncAt: null,
        lastMatchSyncAt: null,
        lastPropsSyncAt: null,
        lastPropsGwId: null,
        propsSyncedSlotsByGw: {},
        assistsSyncedGwIds: [] as number[],
        lastMode: "full" as const,
        lastError: null,
      };
      const fullMode = evaluateOddsPacingBudget(baseLedger, Date.UTC(2026, 11, 15));
      const leanMode = evaluateOddsPacingBudget(
        { ...baseLedger, usedThisMonth: 350, remainingReported: 150 },
        Date.UTC(2026, 11, 15)
      );
      const emergencyMode = evaluateOddsPacingBudget(
        { ...baseLedger, usedThisMonth: 420, remainingReported: 80 },
        Date.UTC(2026, 11, 15)
      );
      const haltedMode = evaluateOddsPacingBudget(
        { ...baseLedger, usedThisMonth: 485, remainingReported: 15 },
        Date.UTC(2026, 11, 15)
      );
      check(
        "Odds API Dynamic Pacing Governor scales cleanly across full -> lean -> emergency -> halted",
        fullMode.mode === "full" &&
          leanMode.mode === "lean" &&
          emergencyMode.mode === "emergency_match_only" &&
          !emergencyMode.allowPropsSync &&
          haltedMode.mode === "halted" &&
          !haltedMode.allowMatchSync,
        `modes=${fullMode.mode}/${leanMode.mode}/${emergencyMode.mode}/${haltedMode.mode}`
      );

      // 14D. HiGHS Multi-GW MILP solves to legal Optimal/Feasible roadmap & honors hard Lock + Exclude
      const lockedTargetId = baseState.squad[0]!.player.id;
      const excludedTopMid = dataset.players.find(
        (p) =>
          p.position.id === 3 &&
          !baseState.squad.some((s) => s.player.id === p.id) &&
          p.status === "a"
      );
      const milpRes = await solveMultiGwMilp({
        gwState: baseState,
        dataset,
        userConstraints: {
          lockedPlayerIds: [lockedTargetId],
          excludedPlayerIds: excludedTopMid ? [excludedTopMid.id] : [],
          style: "balanced",
          maxHitsPerGw: 1,
        },
      });
      const step0Moves = milpRes?.roadmap[0]?.moves ?? [];
      const soldLocked = step0Moves.some((m) => m.outPlayer.id === lockedTargetId);
      const boughtExcluded = excludedTopMid
        ? step0Moves.some((m) => m.inPlayer.id === excludedTopMid.id)
        : false;
      check(
        "HiGHS Multi-GW MILP produces valid multi-GW roadmap and strictly obeys Lock & Exclude constraints",
        Boolean(milpRes) &&
          milpRes!.roadmap.length >= 2 &&
          !soldLocked &&
          !boughtExcluded &&
          milpRes!.roadmap.every(
            (st) =>
              st.freeTransfersBefore >= 0 &&
              st.freeTransfersAfter >= 1 &&
              st.freeTransfersAfter <= 5 &&
              st.hitsTaken >= 0
          ),
        milpRes
          ? `status=${milpRes.status}, ms=${milpRes.solveMs}, steps=${milpRes.roadmap.length}`
          : "null"
      );

      // 14E. Untouched future Gameweeks (`gw > baseGw` with `lineup: null`) auto-optimize XI/GK
      // for that GW's fixtures instead of freezing `baseGw`'s stale lineup, while explicit
      // manual `decisions[gw].lineup` edits remain 100% preserved.
      const nextGwId = Math.min(38, testBaseGw + 1);
      const gkList = dataset.players.filter(
        (p) => p.position.id === 1 && p.status === "a" && (p.xptsByGw[nextGwId] ?? 0) >= 2.0
      );
      const gkHighNext = [...gkList].sort(
        (a, b) => (b.xptsByGw[nextGwId] ?? 0) - (a.xptsByGw[nextGwId] ?? 0)
      )[0];
      const gkLowNext = [...gkList]
        .filter((p) => gkHighNext && p.id !== gkHighNext.id && p.team.id !== gkHighNext.team.id)
        .sort((a, b) => (a.xptsByGw[nextGwId] ?? 0) - (b.xptsByGw[nextGwId] ?? 0))[0];
      if (gkHighNext && gkLowNext && (gkHighNext.xptsByGw[nextGwId] ?? 0) >= (gkLowNext.xptsByGw[nextGwId] ?? 0) + 0.6) {
        const currentGks = simDraft.initialSquad.filter(
          (m) => dataset.players.find((p) => p.id === m.id)?.position.id === 1
        );
        if (currentGks.length === 2) {
          const gkTestSquad = simDraft.initialSquad.map((m) =>
            m.id === currentGks[0]!.id
              ? { id: gkLowNext.id, purchasePrice: gkLowNext.nowCost }
              : m.id === currentGks[1]!.id
                ? { id: gkHighNext.id, purchasePrice: gkHighNext.nowCost }
                : m
          );
          const gkTestLineup = {
            starterIds: [
              gkLowNext.id,
              ...baseState.starters
                .filter((s) => s.player.position.id !== 1)
                .map((s) => s.player.id),
            ],
            benchIds: [
              gkHighNext.id,
              ...baseState.bench
                .filter((b) => b.player.position.id !== 1)
                .map((b) => b.player.id),
            ],
            captainId: baseState.captainId,
            viceCaptainId: baseState.viceCaptainId,
          };
          const autoHorizon = simulatePlannerHorizon(
            {
              ...simDraft,
              initialSquad: gkTestSquad,
              initialLineup: gkTestLineup,
              decisions: {
                [String(testBaseGw)]: {
                  transfers: [],
                  chip: null,
                  lineup: gkTestLineup,
                },
              },
            },
            dataset
          );
          const gw0Gk = autoHorizon.get(testBaseGw)?.starters.find((s) => s.player.position.id === 1);
          const gw1Gk = autoHorizon.get(nextGwId)?.starters.find((s) => s.player.position.id === 1);

          // Explicit manual override on `nextGwId` must stay preserved
          const manualHorizon = simulatePlannerHorizon(
            {
              ...simDraft,
              initialSquad: gkTestSquad,
              initialLineup: gkTestLineup,
              decisions: {
                [String(nextGwId)]: {
                  transfers: [],
                  chip: null,
                  lineup: gkTestLineup,
                },
              },
            },
            dataset
          );
          const manualGw1Gk = manualHorizon.get(nextGwId)?.starters.find((s) => s.player.position.id === 1);

          check(
            "Future untouched GWs faithfully carry over manager GK/XI without silent auto-apply while preserving explicit manual overrides",
            gw0Gk?.player.id === gkLowNext.id &&
              gw1Gk?.player.id === gkLowNext.id &&
              manualGw1Gk?.player.id === gkLowNext.id,
            `GW${testBaseGw}=${gw0Gk?.player.webName}, carryGW${nextGwId}=${gw1Gk?.player.webName}(${gw1Gk?.gwXpts}), manualGW${nextGwId}=${manualGw1Gk?.player.webName}`
          );

          // 14F. `computeBenchCoverTip` flags >= 1.0 xP healthy bench upgrades even if starter has >= 3.1 xP
          const manualGw1State = manualHorizon.get(nextGwId)!;
          if ((gkLowNext.xptsByGw[nextGwId] ?? 0) >= 2.5 && (gkHighNext.xptsByGw[nextGwId] ?? 0) - (gkLowNext.xptsByGw[nextGwId] ?? 0) >= 1.0) {
            const coverRep = computeDoctorSuggest({
              gwState: manualGw1State,
              dataset,
            });
            check(
              "Doctor Suggest benchCoverTip flags >= 1.0 xP healthy bench upgrade (even when starter >= 3.1 xP)",
              coverRep.benchCoverTip !== null && coverRep.benchCoverTip.gwGain >= 1.0,
              coverRep.benchCoverTip
                ? `${coverRep.benchCoverTip.benchIn.player.webName}(${coverRep.benchCoverTip.benchIn.gwXpts}) > ${coverRep.benchCoverTip.starterOut.player.webName}(${coverRep.benchCoverTip.starterOut.gwXpts})`
                : "null"
            );
          }
        }
      }

      // 14G. 15-Player Squad X-Ray, Bench-Fodder Shield, H2H Home->Away Block,
      // Reintegrated Ironman Rotation Guard & Post-MILP Sanity Gate
      const { analyzeSquadXray, isHeadToHeadHomeToAwaySwap } = await import(
        "../src/lib/squad-xray"
      );
      const { mergeMilpIntoDoctorReport } = await import(
        "../src/lib/milp-client-bridge"
      );
      const { isPlayerRotationVulnerable } = await import(
        "../src/lib/planner-engine"
      );

      // (a) Full 15-player Squad X-Ray returns all 15 players with valid bounds & protects £4.2m bench fodder
      const cheapBenchFodder = dataset.players.find(
        (p) =>
          p.position.id === 3 &&
          p.nowCost <= 45 &&
          (p.xptsByGw[testBaseGw] ?? 0) < 0.8 &&
          !baseState.squad.some((s) => s.player.id === p.id)
      );
      const benchMidToSwap = baseState.bench.find((b) => b.player.position.id === 3) ??
        baseState.squad.find((s) => s.player.position.id === 3);
      if (cheapBenchFodder && benchMidToSwap) {
        const fodderSquad = simDraft.initialSquad.map((m) =>
          m.id === benchMidToSwap.player.id
            ? { id: cheapBenchFodder.id, purchasePrice: cheapBenchFodder.nowCost }
            : m
        );
        const fodderLineup = {
          ...simDraft.initialLineup,
          starterIds: simDraft.initialLineup.starterIds.map((id) =>
            id === benchMidToSwap.player.id ? cheapBenchFodder.id : id
          ),
          benchIds: simDraft.initialLineup.benchIds.map((id) =>
            id === benchMidToSwap.player.id ? cheapBenchFodder.id : id
          ),
        };
        const fodderHorizon = simulatePlannerHorizon(
          {
            ...simDraft,
            initialSquad: fodderSquad,
            initialLineup: fodderLineup,
            decisions: {},
          },
          dataset
        );
        const fodderState = fodderHorizon.get(testBaseGw)!;
        const xray = analyzeSquadXray({ gwState: fodderState, dataset });
        const fodderRow = xray.players.find(
          (r) => r.node.player.id === cheapBenchFodder.id
        );
        const allBoundsValid =
          xray.players.length === 15 &&
          xray.players.every(
            (r) =>
              r.levelScore >= 0 &&
              r.levelScore <= 100 &&
              r.sellScore >= 0 &&
              r.sellScore <= 100 &&
              r.recommendedMilpSellFriction >= 0
          );
        check(
          "15-Player Squad X-Ray scores all 15 players cleanly & shields cheap bench fodder from casual sell",
          allBoundsValid &&
            fodderRow?.slotRole === "bench_fodder" &&
            fodderRow.protectedFromCasualSell === true &&
            fodderRow.replacements.length === 0,
          fodderRow
            ? `count=${xray.players.length}, fodder=${cheapBenchFodder.webName}(${fodderRow.slotRole}, fric=${fodderRow.recommendedMilpSellFriction})`
            : "missing fodderRow"
        );

        // (d) Post-MILP Sanity Gate rejects an injected bench-fodder GW0 transfer & attaches squadXray
        const upgradeMid = dataset.players.find(
          (p) =>
            p.position.id === 3 &&
            p.status === "a" &&
            !fodderState.squad.some((s) => s.player.id === p.id) &&
            p.nowCost <= cheapBenchFodder.nowCost + fodderState.bankTenths &&
            (p.xptsByGw[testBaseGw] ?? 0) >= 3.0
        );
        if (upgradeMid) {
          const baseFodderRep = computeDoctorSuggest({
            gwState: fodderState,
            dataset,
          });
          const fakeBenchFodderMilp = {
            solver: "highs_milp" as const,
            status: "Optimal" as const,
            solveMs: 5,
            horizonGws: [testBaseGw, Math.min(38, testBaseGw + 1)],
            style: "balanced" as const,
            totalHorizonXiNetGain: 3.5,
            immediateGwNetGain: 0.5,
            roadmap: [
              {
                gameweekId: testBaseGw,
                freeTransfersBefore: fodderState.freeTransfersAvailable,
                freeTransfersAfter: Math.max(1, fodderState.freeTransfersAvailable - 1),
                hitsTaken: 0,
                bankAfterTenths:
                  fodderState.bankTenths + cheapBenchFodder.nowCost - upgradeMid.nowCost,
                projectedXiXpts: fodderState.rawGwXpts + 0.5,
                captainId: fodderState.captainId,
                captainName: null,
                moves: [
                  {
                    outPlayer: cheapBenchFodder,
                    inPlayer: upgradeMid,
                    outSellingPrice: cheapBenchFodder.nowCost,
                    inCost: upgradeMid.nowCost,
                    gwXptsGain: 3.0,
                    horizonXptsGain: 15.0,
                  },
                ],
              },
            ],
          };
          const gated = mergeMilpIntoDoctorReport({
            baseReport: baseFodderRep,
            milp: fakeBenchFodderMilp,
            gwState: fodderState,
            dataset,
          });
          const leakedFodderMove = gated.comboPlans.some((plan) =>
            plan.legs.some((l) => l.outPlayer.player.id === cheapBenchFodder.id)
          );
          check(
            "Post-MILP Sanity Gate attaches 15-player squadXray & blocks wasteful bench-fodder GW0 swap",
            gated.squadXray?.players.length === 15 && !leakedFodderMove,
            `xrayCount=${gated.squadXray?.players.length ?? 0}, verdict=${gated.verdictKind}, leakedFodder=${leakedFodderMove}`
          );
        }
      }

      // (b) Head-to-Head same-match Home->Away swap guard blocks selling fit HOME player for AWAY opponent
      const h2hFixtureTeam = dataset.teams.find((t) => {
        const fxs = dataset.teamFixtures[t.id]?.[testBaseGw] ?? [];
        return fxs.length === 1 && fxs[0]!.isHome;
      });
      if (h2hFixtureTeam) {
        const homeFx = dataset.teamFixtures[h2hFixtureTeam.id]![testBaseGw]![0]!;
        const homeP = dataset.players.find(
          (p) => p.team.id === h2hFixtureTeam.id && p.status === "a" && (p.xptsByGw[testBaseGw] ?? 0) >= 3.0
        );
        const awayP = dataset.players.find(
          (p) => p.team.id === homeFx.opponentId && p.status === "a" && (p.xptsByGw[testBaseGw] ?? 0) >= 3.0
        );
        if (homeP && awayP) {
          const synthHome = { ...homeP, xptsByGw: { ...homeP.xptsByGw, [testBaseGw]: 4.7 } };
          const synthAway = { ...awayP, xptsByGw: { ...awayP.xptsByGw, [testBaseGw]: 4.5 } };
          const synthAwayElite = { ...awayP, xptsByGw: { ...awayP.xptsByGw, [testBaseGw]: 6.8 } };
          const synthHomeInj = {
            ...synthHome,
            status: "i" as const,
            chanceOfPlaying: 0,
            returnFromGw: null,
          };
          const blockedNormal = isHeadToHeadHomeToAwaySwap({
            outPlayer: synthHome,
            inPlayer: synthAway,
            gw: testBaseGw,
            teamFixtures: dataset.teamFixtures,
          });
          const allowedElite = !isHeadToHeadHomeToAwaySwap({
            outPlayer: synthHome,
            inPlayer: synthAwayElite,
            gw: testBaseGw,
            teamFixtures: dataset.teamFixtures,
          });
          const allowedInjured = !isHeadToHeadHomeToAwaySwap({
            outPlayer: synthHomeInj,
            inPlayer: synthAway,
            gw: testBaseGw,
            teamFixtures: dataset.teamFixtures,
          });
          check(
            "Head-to-Head Home->Away guard blocks sideways same-match swaps while allowing injured/elite overrides",
            blockedNormal && allowedElite && allowedInjured,
            `blockedNormal=${blockedNormal}, allowedElite=${allowedElite}, allowedInjured=${allowedInjured}`
          );
        }
      }

      // (c) Proven regular returning from brief layoff (started last 3 consecutive at 'low' risk) is NOT flagged rotation-vulnerable
      const sampleStarter = baseState.starters.find((s) => Boolean(s.player.tacticalProfile))?.player;
      if (sampleStarter && sampleStarter.tacticalProfile) {
        const reintegratedRegular = {
          ...sampleStarter,
          status: "a" as const,
          chanceOfPlaying: 100,
          rotationRiskByGw: {
            ...sampleStarter.rotationRiskByGw,
            [testBaseGw]: "low" as const,
          },
          tacticalProfile: {
            ...sampleStarter.tacticalProfile,
            participationTier: "ironman" as const,
            recent5Starts: 3,
            recent5MatchRoles: ["bench", "bench", "start", "start", "start"] as Array<
              "start" | "bench" | "dnp"
            >,
            seasonStarts: 13,
          },
        };
        const rotFlag = isPlayerRotationVulnerable(reintegratedRegular, testBaseGw);
        check(
          "Reintegrated proven regular (last 2+ consecutive starts at low rotation risk) is not falsely flagged rotation-vulnerable",
          rotFlag === false,
          `rotFlag=${rotFlag}`
        );
      }

      // (e) Doctor Suggest 6.0 Invariants: 15-player partition, positive non-urgent swaps,
      //     zero Wildcard/FH duplication, zero post-MILP captaincy contradiction, & honest differential flag
      {
        const { computeDoctorSuggestWithMilp } = await import(
          "../src/lib/milp-solver"
        );
        const wcSimState = simulatePlannerHorizon(
          {
            ...simDraft,
            decisions: {
              [String(testBaseGw)]: {
                transfers: [],
                chip: "wildcard",
                lineup: null,
              },
            },
          },
          dataset
        ).get(testBaseGw)!;
        const wcRep = await computeDoctorSuggestWithMilp({
          gwState: wcSimState,
          dataset,
        });
        const wcSoldIds = new Set(
          (wcRep.chipRebuildPlan?.moves ?? []).map((m) => m.outId)
        );
        const wcNoDup =
          !wcRep.chipRebuildPlan || wcRep.comboPlans.length === 0;
        const wcNoCapContra =
          !wcSoldIds.has(wcRep.captaincy.normal?.node.player.id ?? -1) &&
          !wcSoldIds.has(wcRep.captaincy.aggressive?.node.player.id ?? -1);
        check(
          "Doctor Suggest 6.0 Wildcard returns clean rebuild with zero duplicate transfer card & synced captaincy",
          wcNoDup && wcNoCapContra,
          `rebuildMoves=${wcRep.chipRebuildPlan?.movesCount ?? 0}, comboPlans=${wcRep.comboPlans.length}`
        );

        const obSimState = simulatePlannerHorizon(
          {
            ...simDraft,
            initialFreeTransfers: 1,
            initialBank: -15,
            decisions: {},
          },
          dataset
        ).get(testBaseGw)!;
        const obRep = await computeDoctorSuggestWithMilp({
          gwState: obSimState,
          dataset,
        });
        const obSoldIds = new Set(
          (obRep.comboPlans[0]?.legs ?? []).map((l) => l.outPlayer.player.id)
        );
        const obZeroHit = (obRep.comboPlans[0]?.extraHitCost ?? 0) === 0;
        const obNoCapContra =
          !obSoldIds.has(obRep.captaincy.normal?.node.player.id ?? -1) &&
          !obSoldIds.has(obRep.captaincy.aggressive?.node.player.id ?? -1);
        check(
          "Doctor Suggest 6.0 over-budget with 1 FT prefers 0-hit free balancer & never captains a sold player",
          obRep.verdictKind === "balance_budget" && obZeroHit && obNoCapContra,
          `hit=-${obRep.comboPlans[0]?.extraHitCost ?? -1}, sold=[${[...obSoldIds].join(",")}]`
        );

        const xrayCheck = obRep.squadXray;
        const sum15 = xrayCheck
          ? xrayCheck.urgentCount +
            xrayCheck.sellCandidateCount +
            xrayCheck.watchCount +
            xrayCheck.holdCount +
            xrayCheck.coreCount
          : 0;
        const allNonUrgentRepsPositive = Boolean(
          xrayCheck &&
            xrayCheck.players
              .filter((r) => r.verdict !== "urgent_sell")
              .every((r) => r.replacements.every((rp) => rp.horizonGain >= 0))
        );
        const aggHonest =
          !obRep.captaincy.aggressive ||
          obRep.captaincy.aggressive.ownershipPct < 20 ||
          obRep.captaincy.aggressive.isTrueDifferential === false;
        check(
          "Doctor Suggest 6.0/7.0 Squad Check always sums to 15, blocks negative non-urgent swaps, & flags differential strictly (<20%)",
          sum15 === 15 && allNonUrgentRepsPositive && aggHonest,
          `sum=${sum15}, nonUrgentPos=${allNonUrgentRepsPositive}, aggHonest=${aggHonest}`
        );

        // (f) Doctor Suggest 7.0 Invariants:
        //   1. Navigating to future GWs (`gw + 1`, `gw + 3`) faithfully preserves user's lineup without auto-optimizing
        //   2. Hard 5-FT Burn Lock: never recommends `roll_ft` at 5 FT!
        //   3. Single Unified Doctor Brain: produces identical verdict regardless of legacy style param
        const carryMap = simulatePlannerHorizon(
          { ...simDraft, decisions: {} },
          dataset
        );
        const gw0State = carryMap.get(testBaseGw)!;
        const gwNextState = carryMap.get(Math.min(38, testBaseGw + 1))!;
        const gw0StarterKey = gw0State.starters.map((s) => s.player.id).join(",");
        const gwNextStarterKey = gwNextState.starters
          .map((s) => s.player.id)
          .join(",");
        check(
          "Doctor Suggest 7.0 future-GW navigation faithfully carries over manager lineup & captain without silent auto-optimization",
          gw0StarterKey === gwNextStarterKey &&
            gw0State.captainId === gwNextState.captainId &&
            gw0State.viceCaptainId === gwNextState.viceCaptainId,
          `gw0Cap=${gw0State.captainId}, gwNextCap=${gwNextState.captainId}`
        );

        const ft5State = simulatePlannerHorizon(
          {
            ...simDraft,
            initialFreeTransfers: 5,
            ftOverride: 5,
            decisions: {},
          },
          dataset
        ).get(testBaseGw)!;
        const ft5Rep = await computeDoctorSuggestWithMilp({
          gwState: ft5State,
          dataset,
        });
        check(
          "Doctor Suggest 7.0 hard 5-FT burn lock never recommends rolling at 5 FT",
          ft5Rep.verdictKind !== "roll_ft",
          `verdict=${ft5Rep.verdictKind}, plans=${ft5Rep.comboPlans.length}`
        );

        const unifiedSafe = await computeDoctorSuggestWithMilp({
          gwState: gw0State,
          dataset,
          userConstraints: { style: "safe" },
        });
        const unifiedDiff = await computeDoctorSuggestWithMilp({
          gwState: gw0State,
          dataset,
          userConstraints: { style: "differential" },
        });
        check(
          "Doctor Suggest 7.0 single unified brain produces consistent verdict across legacy style inputs",
          unifiedSafe.verdictKind === unifiedDiff.verdictKind &&
            unifiedSafe.style === "balanced" &&
            unifiedDiff.style === "balanced",
          `safe=${unifiedSafe.verdictKind}(${unifiedSafe.style}), diff=${unifiedDiff.verdictKind}(${unifiedDiff.style})`
        );

        // (g) Doctor Suggest 7.5 Invariants:
        //   1. Wildcard rebuild solves full 8-GW long-term horizon with best-of-both quality guard
        //   2. Long-layoff returning key starters (e.g. João Pedro) are never buried as `dropped_risk` / `fringe`
        check(
          "Doctor Suggest 7.5 Wildcard rebuild uses long-term 8-GW horizon (or remaining season GWs)",
          !wcRep.chipRebuildPlan ||
            wcRep.chipRebuildPlan.horizonGwsCount >= Math.min(8, 38 - testBaseGw + 1),
          `wcHorizon=${wcRep.chipRebuildPlan?.horizonGwsCount ?? 0}`
        );

        const jpNode = dataset.players.find((p) => p.webName === "João Pedro");
        if (jpNode && jpNode.status === "a") {
          const jpH5 = getPlayerHorizonXpts(jpNode, testBaseGw, 5);
          check(
            "Doctor Suggest 7.5 long-layoff returning key starter (João Pedro) recovers out of dropped_risk/fringe across multi-GW horizon",
            jpNode.tacticalProfile?.trajectory !== "dropped_risk" && jpH5 >= 16,
            `traj=${jpNode.tacticalProfile?.trajectory}, tier=${jpNode.tacticalProfile?.participationTier}, 5gw=${jpH5}`
          );
        }

        // (h) Doctor Suggest 8.0 Invariants:
        //   1. Established 85%+ ironmen who had a single rest sub cameo (e.g. Palmer / Wirtz) stay at `low` rotation risk on GW0
        //   2. Active 1-FT & 2-FT squads with clear upgrades act cleanly instead of falsely flipping to `roll_ft`
        const ironmanSingleRest = dataset.players.filter(
          (p) =>
            p.status === "a" &&
            (p.chanceOfPlaying === null || p.chanceOfPlaying >= 100) &&
            p.teamFinishedFixtures >= 10 &&
            (p.starts ?? 0) / Math.max(1, p.teamFinishedFixtures) >= 0.85 &&
            (p.tacticalProfile?.recent5Starts ?? 0) === 4 &&
            p.tacticalProfile?.participationTier === "ironman" &&
            (p.recent5Roles?.includes("sub") ?? false) &&
            !(p.recent5Roles?.includes("bench") ?? false)
        );
        if (ironmanSingleRest.length > 0) {
          const allLowRot = ironmanSingleRest.every(
            (p) => (p.rotationRiskByGw?.[testBaseGw] ?? "low") === "low"
          );
          check(
            "Doctor Suggest 8.0 keeps established 85%+ ironmen with 1 rest cameo at `low` rotation risk on GW0",
            allLowRot,
            `checked=${ironmanSingleRest.map((p) => `${p.webName}:${p.rotationRiskByGw?.[testBaseGw]}`).join(", ")}`
          );
        }

        const starterSim1Ft = simulatePlannerHorizon(
          { ...simDraft, initialFreeTransfers: 1, initialBank: 15 },
          dataset
        );
        const starterState1Ft = starterSim1Ft.get(testBaseGw)!;
        const starterMilp1Ft = await computeDoctorSuggestWithMilp({
          gwState: starterState1Ft,
          dataset,
        });
        check(
          "Doctor Suggest 8.0 acts cleanly on 1-FT squad with clear +7 xP upgrade instead of bogus sanity-fallback roll",
          starterMilp1Ft.verdictKind === "use_ft" &&
            starterMilp1Ft.comboPlans.length >= 1 &&
            starterMilp1Ft.comboPlans.length <= 2,
          `verdict=${starterMilp1Ft.verdictKind}, plans=${starterMilp1Ft.comboPlans.length}`
        );
      }
    }
  }

  const { prisma } = await import("../src/lib/prisma");
  await prisma.$disconnect();

  if (failures > 0) {
    console.error(`\nplanner:check failed (${failures} failure(s)).\n`);
    process.exit(1);
  }
  console.log("\nAll planner:check assertions passed!\n");
}

void main();
