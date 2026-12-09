import assert from "node:assert/strict";
import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

import {
  buildManagerSquadPriceShield,
  computeDoctorPriceVerdict,
  computeHourlyPercentSpeed,
  estimateRemainingTransfersToTrigger,
  resolvePriceTimingBucket,
  simulatePriceOutGuard,
} from "../src/lib/price-changes-engine";
import type { PriceChangePlayerItem } from "../src/lib/price-changes-types";
import { prisma } from "../src/lib/prisma";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
} from "../src/server/services/price-changes";

function makePlayer(
  overrides: Partial<PriceChangePlayerItem>
): PriceChangePlayerItem {
  return {
    id: 1,
    code: 100,
    webName: "TestPlayer",
    webNameAr: null,
    fullName: "Test Player",
    teamId: 1,
    teamCode: 3,
    teamShort: "ARS",
    teamName: "Arsenal",
    teamNameAr: null,
    positionId: 3,
    positionShort: "MID",
    nowCost: 60,
    startCost: 60,
    costChangeEvent: 0,
    costChangeStart: 0,
    priceChangePercent: 0,
    hourlyTransferRate: 0,
    hourlyPercentSpeed: 0,
    estimatedTransfersLeft: null,
    projections: [
      {
        offset: 0,
        deadlineIso: "2026-12-10T00:00:00Z",
        projectedPercent: 0,
        likelihood: 0,
      },
      {
        offset: 1,
        deadlineIso: "2026-12-11T00:00:00Z",
        projectedPercent: 0,
        likelihood: 0,
      },
      {
        offset: 2,
        deadlineIso: "2026-12-12T00:00:00Z",
        projectedPercent: 0,
        likelihood: 0,
      },
    ],
    tonightLikelihood: 0,
    peakLikelihood: 0,
    timingBucket: "stable",
    lockedUntilIso: null,
    isCalibrating: false,
    transfersInEvent: 0,
    transfersOutEvent: 0,
    netTransfersEvent: 0,
    selectedByPercent: 10,
    status: "a",
    chanceOfPlaying: 100,
    news: null,
    totalPoints: 50,
    form: 5,
    gwXpts: 5,
    xptsGwId: 15,
    next3Fixtures: [],
    next3AvgFdr: 2.5,
    verdict: "neutral",
    verdictReasonKey: "quiet_market",
    tacticalTag: null,
    ...overrides,
  };
}

async function main() {
  console.log("1) Testing pure 50% Profit Cushion & Squad Shield math...");
  const oddCushionFaller = makePlayer({
    id: 10,
    nowCost: 63, // bought at 60 -> +3 odd profit -> sell = 61; drops to 62 -> sell STILL 61!
    priceChangePercent: -98.5,
    peakLikelihood: -4,
    timingBucket: "tonight",
    projections: [
      {
        offset: 0,
        deadlineIso: "2026-12-10T00:00:00Z",
        projectedPercent: -98.9,
        likelihood: -4,
      },
      {
        offset: 1,
        deadlineIso: "2026-12-11T00:00:00Z",
        projectedPercent: -101.2,
        likelihood: -5,
      },
      {
        offset: 2,
        deadlineIso: "2026-12-12T00:00:00Z",
        projectedPercent: -103.5,
        likelihood: -5,
      },
    ],
  });
  const exposedFaller = makePlayer({
    id: 11,
    nowCost: 62, // bought at 60 -> +2 even profit -> sell = 61; drops to 61 -> sell drops to 60!
    priceChangePercent: -99.1,
    peakLikelihood: -5,
    timingBucket: "tonight",
  });
  const profitUnlocker = makePlayer({
    id: 12,
    nowCost: 61, // bought at 60 -> +1 odd -> rises to 62 -> sell jumps 60 -> 61!
    priceChangePercent: 96.4,
    peakLikelihood: 4,
    timingBucket: "tonight",
  });

  const shield = buildManagerSquadPriceShield({
    managerId: 123,
    managerName: "Tester",
    teamName: "FC Test",
    overallRank: 50000,
    sourceGw: 14,
    bankTenths: 5,
    freeTransfers: 2,
    starterIds: new Set([10, 11, 12]),
    squadPurchaseList: [
      { playerId: 10, purchasePrice: 60 },
      { playerId: 11, purchasePrice: 60 },
      { playerId: 12, purchasePrice: 60 },
    ],
    playerById: new Map([
      [10, oddCushionFaller],
      [11, exposedFaller],
      [12, profitUnlocker],
    ]),
  });

  const s10 = shield.players.find((p) => p.playerId === 10)!;
  const s11 = shield.players.find((p) => p.playerId === 11)!;
  const s12 = shield.players.find((p) => p.playerId === 12)!;

  assert.equal(s10.sellingPrice, 61);
  assert.equal(s10.sellingDeltaIfDropsOne, 0);
  assert.equal(s10.shieldStatus, "cushion_safe");

  assert.equal(s11.sellingPrice, 61);
  assert.equal(s11.sellingDeltaIfDropsOne, -1);
  assert.equal(s11.shieldStatus, "danger_drop");

  assert.equal(s12.sellingPrice, 60);
  assert.equal(s12.sellingDeltaIfRisesOne, 1);
  assert.equal(s12.shieldStatus, "profit_unlock");

  assert.equal(shield.atRiskCount, 1);
  assert.equal(shield.cushionProtectedCount, 1);
  assert.equal(shield.profitUnlockCount, 1);

  console.log("2) Testing Price-Out Guard 3-night simulator...");
  const buyTarget = makePlayer({
    id: 20,
    nowCost: 66,
    priceChangePercent: 98.2,
    projections: [
      {
        offset: 0,
        deadlineIso: "2026-12-10T00:00:00Z",
        projectedPercent: 100.4,
        likelihood: 5,
      },
      {
        offset: 1,
        deadlineIso: "2026-12-11T00:00:00Z",
        projectedPercent: 104.2,
        likelihood: 5,
      },
      {
        offset: 2,
        deadlineIso: "2026-12-12T00:00:00Z",
        projectedPercent: 108.0,
        likelihood: 5,
      },
    ],
  });

  // Bank 5 + sell 61 = 66 -> exact match NOW, priced out TONIGHT when buy rises to 67!
  const sim = simulatePriceOutGuard({
    sellPlayer: oddCushionFaller,
    buyPlayer: buyTarget,
    bankTenths: 5,
    ownedPurchasePrice: 60,
    deadlinesIso: [
      "2026-12-10T00:00:00Z",
      "2026-12-11T00:00:00Z",
      "2026-12-12T00:00:00Z",
    ],
  });
  assert.equal(sim.decision, "act_tonight");
  assert.equal(sim.steps[0]!.marginTenths, 0);
  assert.equal(sim.steps[1]!.marginTenths, -1);
  assert.equal(sim.steps[1]!.sellCushionSaved, true);

  console.log("3) Testing hourly speed, remaining transfer estimation & Doctor verdicts...");
  const speed = computeHourlyPercentSpeed([
    {
      offset: 0,
      deadlineIso: "2026-12-10T00:00:00Z",
      projectedPercent: 91.7,
      likelihood: 3,
    },
    {
      offset: 1,
      deadlineIso: "2026-12-11T00:00:00Z",
      projectedPercent: 96.0,
      likelihood: 4,
    },
    {
      offset: 2,
      deadlineIso: "2026-12-12T00:00:00Z",
      projectedPercent: 100.4,
      likelihood: 5,
    },
  ]);
  assert.ok(speed > 0.15 && speed < 0.22);

  const estLeft = estimateRemainingTransfersToTrigger({
    priceChangePercent: 90.9,
    hourlyTransferRate: 218,
    hourlyPercentSpeed: speed,
    lockedUntilIso: null,
  });
  assert.ok(estLeft !== null && estLeft > 8000 && estLeft < 15000);

  const bucket = resolvePriceTimingBucket({
    priceChangePercent: 90.9,
    projections: [
      {
        offset: 0,
        deadlineIso: "2026-12-10T00:00:00Z",
        projectedPercent: 91.7,
        likelihood: 3,
      },
      {
        offset: 1,
        deadlineIso: "2026-12-11T00:00:00Z",
        projectedPercent: 96.0,
        likelihood: 4,
      },
      {
        offset: 2,
        deadlineIso: "2026-12-12T00:00:00Z",
        projectedPercent: 100.4,
        likelihood: 5,
      },
    ],
    lockedUntilIso: null,
  });
  assert.equal(bucket, "tomorrow");

  const trapVerdict = computeDoctorPriceVerdict({
    priceChangePercent: 85,
    peakLikelihood: 4,
    lockedUntilIso: null,
    gwXpts: 2.5,
    next3AvgFdr: 4.0,
    status: "a",
    chanceOfPlaying: 100,
    positionId: 3,
    tacticalTag: null,
  });
  assert.equal(trapVerdict.verdict, "bandwagon_trap");

  const holdVerdict = computeDoctorPriceVerdict({
    priceChangePercent: -82,
    peakLikelihood: -4,
    lockedUntilIso: null,
    gwXpts: 5.8,
    next3AvgFdr: 2.3,
    status: "a",
    chanceOfPlaying: 100,
    positionId: 3,
    tacticalTag: "due_haul",
  });
  assert.equal(holdVerdict.verdict, "hold_shield");

  console.log("4) Testing live server board + live manager shield (#696395)...");
  const { board } = await loadPriceChangesBoard({ forceRefresh: true });
  assert.ok(board.players.length >= 500, "Expected 500+ players on board");
  assert.equal(board.deadlinesIso.length, 3);
  for (const p of board.players) {
    assert.ok(Number.isFinite(p.priceChangePercent), `NaN pct on ${p.webName}`);
    assert.ok(Number.isFinite(p.gwXpts), `NaN xPts on ${p.webName}`);
  }
  console.log(
    `   Board OK: ${board.players.length} players | Source: ${board.source} | GW ${board.activeGw} | Tonight Risers: ${board.summary.likelyRisersTonight} | Fallers: ${board.summary.likelyFallersTonight} | Locked: ${board.summary.lockedCount}`
  );

  const squadRes = await loadManagerSquadPriceShield(696395, board.players, {
    activeGw: board.activeGw,
  });
  assert.equal(squadRes.ok, true, "Expected live squad #696395 to load");
  if (squadRes.ok) {
    assert.equal(squadRes.shield.players.length, 15);
    console.log(
      `   Squad Shield OK: ${squadRes.shield.teamName} | Value £${(squadRes.shield.squadValueTenths / 10).toFixed(1)}m | Sell £${(squadRes.shield.totalSellingValueTenths / 10).toFixed(1)}m | AtRisk=${squadRes.shield.atRiskCount} | CushionSafe=${squadRes.shield.cushionProtectedCount} | ProfitUnlock=${squadRes.shield.profitUnlockCount}`
    );
  }

  console.log("ALL PRICE-CHANGES CHECKS PASSED!");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
