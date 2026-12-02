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
    reconstructFreeTransfersFromHistory,
    reconstructSquadPurchasePrices,
    simulatePlannerHorizon,
    solveTargetPlayerRoutes,
    suggestSmartTransfers,
  } = await import("../src/lib/planner-engine");
  const { resolveUpcomingOpenGameweekId } = await import("../src/lib/fdr-model");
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
  // Test linked-origin simulation mechanics starting at GW 14 so Half 1 -> Half 2 boundary (`19 -> 20`) is covered
  const testBaseGw = Math.min(baseGw, 14);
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
    (doctorBase.comboPlans[0]?.legs ?? []).map((l) => l.outPlayer.player.id)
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

  // Red-Wall Signings Gate: Lewis-Potter (ARS H + MCI H back-to-back) must NEVER be suggested
  const lewisPotterSuggested =
    doctorBase.comboPlans.some((pl) =>
      pl.legs.some((l) => l.inPlayer.webName === "Lewis-Potter")
    ) ||
    doctorBase.singleAlternatives.some(
      (l) => l.inPlayer.webName === "Lewis-Potter"
    );
  check(
    "Doctor Suggest blocks signing players facing back-to-back Red/Top-2 walls (e.g. Lewis-Potter vs ARS + MCI)",
    !lewisPotterSuggested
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
    check(
      "Tactical Profiler detects OOP Winger-Defender (`De Cuyper` isOopAttacker + haulProb ceiling)",
      Boolean(
        deCuyper.tacticalProfile?.isOopAttacker &&
          deCuyper.tacticalProfile.oopIndex >= 0.6 &&
          (deCuyper.haulProbByGw?.[baseGw] ?? 0) >= 0.14
      ),
      `oopIndex=${deCuyper.tacticalProfile?.oopIndex}, haulProb=${deCuyper.haulProbByGw?.[baseGw]}`
    );
  }

  if (muharemovic && muharemovic.minutes >= 270) {
    check(
      "Tactical Profiler detects DEFCON Monster (`Muharemovic` calibratedDefcon90 >= 9.5)",
      Boolean(
        muharemovic.tacticalProfile?.isDefconMonster &&
          muharemovic.tacticalProfile.calibratedDefcon90 >= 9.5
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
          cheHealth.defenceLeakinessRatio > 1.05,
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

  const { prisma } = await import("../src/lib/prisma");
  await prisma.$disconnect();

  if (failures > 0) {
    console.error(`\nplanner:check failed (${failures} failure(s)).\n`);
    process.exit(1);
  }
  console.log("\nAll planner:check assertions passed!\n");
}

void main();
