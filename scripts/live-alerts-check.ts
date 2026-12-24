import assert from "node:assert/strict";
import {
  coalescePendingEvents,
  computeEventNetImpactPoints,
  diffLivePlayerSnapshots,
  filterEventsForManagerSquad,
  formatLiveMatchAlertTelegram,
  type LiveAlertPlayerSnapshot,
} from "../src/lib/live-alert-events";
import {
  formatEditorialTelegramMessage,
  resolvePublicSiteBaseUrl,
} from "../src/lib/telegram-formatters";
import { renderLiveAlertCardBuffer } from "../src/server/services/live-alert-card-image";
import type { LiveManagerDashboardData } from "../src/server/services/live-rank";

function makeSnap(
  overrides: Partial<LiveAlertPlayerSnapshot> & { playerId: number }
): LiveAlertPlayerSnapshot {
  return {
    code: 223094,
    webName: "Haaland",
    teamId: 13,
    teamCode: 43,
    teamShort: "MCI",
    positionId: 4,
    minutes: 65,
    goals: 0,
    assists: 0,
    penaltiesSaved: 0,
    penaltiesMissed: 0,
    redCards: 0,
    ownGoals: 0,
    csLostFixturesCount: 0,
    defconEarnedCount: 0,
    confirmedBonus: 0,
    hasAnyFinishedFixture: false,
    allFixturesFinished: false,
    ...overrides,
  };
}

function makeMockDashboard(): LiveManagerDashboardData {
  return {
    gameweekId: 15,
    gameweeks: [],
    allMatchesFinished: false,
    allBonusConfirmed: false,
    manager: {
      id: 696395,
      managerName: "Mohamed Sabry",
      teamName: "Doctor Fantasy XI",
      countryName: "Egypt",
      countryIso: "EG",
      favouriteTeamId: 1,
      teamValueTenths: 1025,
      bankTenths: 12,
    },
    squad: {
      activeChip: null,
      formation: "3-4-3",
      pitchStarters: [
        {
          element: 10,
          positionId: 4,
          originalSlot: 9,
          displaySlot: 9,
          isStarterOnPitch: true,
          isActiveScoring: true,
          isCaptain: true,
          isViceCaptain: false,
          effectiveMultiplier: 2,
          viceCaptainActivated: false,
          wasAutoSubbedIn: false,
          wasAutoSubbedOut: false,
          rawPoints: 8,
          multipliedPoints: 16,
          provisionalBonus: 3,
          confirmedBonus: 0,
          bps: 42,
          bpsGapToBonus: null,
          bpsCushion: 8,
          defconTarget: null,
          cleanSheet: false,
          minutes: 65,
          allFixturesFinished: false,
          hasInPlayFixture: true,
          hasRemainingFixture: false,
          player: null,
          fixtures: [],
          goals: 1,
          assists: 0,
          saves: 0,
          defcon: 0,
          yellowCards: 0,
          redCards: 0,
        },
        {
          element: 20,
          positionId: 2,
          originalSlot: 2,
          displaySlot: 2,
          isStarterOnPitch: true,
          isActiveScoring: true,
          isCaptain: false,
          isViceCaptain: false,
          effectiveMultiplier: 1,
          viceCaptainActivated: false,
          wasAutoSubbedIn: false,
          wasAutoSubbedOut: false,
          rawPoints: 2,
          multipliedPoints: 2,
          provisionalBonus: 0,
          confirmedBonus: 0,
          bps: 14,
          bpsGapToBonus: 12,
          bpsCushion: null,
          defconTarget: 10,
          cleanSheet: false,
          minutes: 70,
          allFixturesFinished: false,
          hasInPlayFixture: true,
          hasRemainingFixture: false,
          player: null,
          fixtures: [],
          goals: 0,
          assists: 0,
          saves: 0,
          defcon: 6,
          yellowCards: 0,
          redCards: 0,
        },
      ],
      benchSlots: [
        {
          element: 99,
          positionId: 3,
          originalSlot: 13,
          displaySlot: 13,
          isStarterOnPitch: false,
          isActiveScoring: false,
          isCaptain: false,
          isViceCaptain: false,
          effectiveMultiplier: 0,
          viceCaptainActivated: false,
          wasAutoSubbedIn: false,
          wasAutoSubbedOut: false,
          rawPoints: 7,
          multipliedPoints: 0,
          provisionalBonus: 0,
          confirmedBonus: 0,
          bps: 28,
          bpsGapToBonus: null,
          bpsCushion: null,
          defconTarget: null,
          cleanSheet: false,
          minutes: 90,
          allFixturesFinished: true,
          hasInPlayFixture: false,
          hasRemainingFixture: false,
          player: null,
          fixtures: [],
          goals: 1,
          assists: 0,
          saves: 0,
          defcon: 0,
          yellowCards: 0,
          redCards: 0,
        },
      ],
      grossGwPoints: 37,
      preSubsGrossGwPoints: 37,
      provisionalBonusTotal: 3,
      transferHitCost: 4,
      netGwPoints: 33,
      preSubsNetGwPoints: 33,
      preGwTotalPoints: 850,
      liveTotalPoints: 883,
      preSubsLiveTotalPoints: 883,
      benchPoints: 7,
      activeCaptainId: 10,
      originalCaptainId: 10,
      viceCaptainId: 20,
      viceCaptainActivated: false,
      appliedAutoSubs: [],
      playedScoringSlots: 4,
      totalScoringSlots: 11,
      inPlayScoringSlots: 2,
      toPlayScoringSlots: 7,
      remainingFixtureAppearances: 7,
      multiplierByElement: { 10: 2, 20: 1 },
    },
    rank: {
      preGwRank: 3_040_202,
      estimatedLiveRank: 2_927_752,
      preSubsRank: 2_927_752,
      postSubsRank: 2_927_752,
      rankDelta: 112_450,
      preSubsRankDelta: 112_450,
      rankDeltaPercent: 3.7,
      preSubsDeltaPercent: 3.7,
      gwRank: 1_240_000,
      overallRankPercent: 25.8,
      safetyScore: 26,
      preSubsSafetyScore: 26,
      safetyDelta: 7,
      templateRating: 72,
      eliteAverageNet: 26.1,
      top10kAverageNet: 25.4,
      nearRankAverageNet: 25.2,
      overallAverageNet: 24,
      overallAverageGross: 24,
      totalManagers: 11_390_000,
      cohortSampleSize: 100_000,
      captainComparison: {
        yourCaptainName: "Haaland",
        yourCaptainCode: 223094,
        yourCaptainPoints: 16,
        nearRankAvg: 11,
        top10kAvg: 12,
        eliteAvg: 12.5,
        overallAvg: 10.5,
        bestSquadAlternative: null,
      },
      captainLeadersNear: [],
      captainLeadersTop10k: [],
      chipUsageNear: { wildcard: 1, freehit: 1, bboost: 1, tripleCaptain: 1 },
      chipUsageTop10k: { wildcard: 1, freehit: 1, bboost: 1, tripleCaptain: 1 },
      starPlayer: null,
      flopPlayer: null,
      killerPlayer: {
        player: {
          id: 500,
          code: 111,
          webName: "Saka",
          teamId: 1,
          teamCode: 3,
          teamShort: "ARS",
          positionId: 3,
          positionShort: "MID",
          nowCost: 100,
          selectedByPercent: 45,
          status: "a",
        },
        rawPoints: 12,
        multipliedPoints: 0,
        userMultiplier: 0,
        eoPercent: 62.5,
        netImpactPoints: -7.5,
        ranksSwung: -48_200,
      },
      spotlightsTop10k: { star: null, flop: null, killer: null },
      milestones: [],
      whatIfCurve: [],
      playerEoMap: {},
      top10kEoRows: [],
      nearRankEoRows: [],
      threatSquadNear: [],
      threatSquadTop10k: [],
    },
    transfersReceipt: {
      count: 1,
      hitCost: 4,
      moves: [],
      netGainGross: 0,
      netGainAfterHits: -4,
      netRankSwing: 0,
      verdict: "neutral",
    },
    popularTransfers: [],
    seasonChips: {
      activeChip: null,
      usedHistory: [],
      remaining: [],
    },
    allPlayers: [],
    whatIfLiveStats: {},
    edgeRadar: [],
    matchdayStakes: [],
    clubImpacts: [],
    leagues: [],
    fixtures: [
      {
        id: 1,
        kickoffTime: null,
        started: true,
        finished: false,
        minutes: 65,
        homeTeamId: 13,
        homeShort: "MCI",
        homeCode: 43,
        awayTeamId: 1,
        awayShort: "ARS",
        awayCode: 3,
        homeScore: 1,
        awayScore: 0,
        ownedCount: 2,
      },
    ],
    isCohortWarming: false,
    meta: {
      updatedAt: new Date().toISOString(),
      source: "live",
      stale: false,
    },
  } as unknown as LiveManagerDashboardData;
}

async function main() {
  // 1. Test main event diffing + ignoring noise
  const prev = new Map<number, LiveAlertPlayerSnapshot>([
    [10, makeSnap({ playerId: 10, webName: "Haaland", goals: 0, assists: 0, minutes: 55 })],
    [
      20,
      makeSnap({
        playerId: 20,
        webName: "Gabriel",
        positionId: 2,
        teamShort: "ARS",
        teamCode: 3,
        csLostFixturesCount: 0,
        defconEarnedCount: 0,
        confirmedBonus: 0,
      }),
    ],
    [
      99,
      makeSnap({
        playerId: 99,
        webName: "BenchStar",
        positionId: 3,
        goals: 0,
      }),
    ],
  ]);

  const next = new Map<number, LiveAlertPlayerSnapshot>([
    [10, makeSnap({ playerId: 10, webName: "Haaland", goals: 1, assists: 0, minutes: 65 })],
    [
      20,
      makeSnap({
        playerId: 20,
        webName: "Gabriel",
        positionId: 2,
        teamShort: "ARS",
        teamCode: 3,
        csLostFixturesCount: 1,
        defconEarnedCount: 1,
        confirmedBonus: 0,
      }),
    ],
    [
      99,
      makeSnap({
        playerId: 99,
        webName: "BenchStar",
        positionId: 3,
        goals: 1,
      }),
    ],
  ]);

  const rawEvents = diffLivePlayerSnapshots(prev, next, 1000);
  assert.equal(rawEvents.length, 4, "Expected Haaland goal, Gabriel cs_lost + defcon, BenchStar goal");

  // 2. Test VAR cancellation inside debounce window
  const varCancelled = diffLivePlayerSnapshots(
    next,
    new Map([
      ...next,
      [10, makeSnap({ playerId: 10, webName: "Haaland", goals: 0, minutes: 66 })],
    ]),
    20_000
  );
  const coalescedAfterVar = coalescePendingEvents([...rawEvents, ...varCancelled]);
  assert.equal(
    coalescedAfterVar.some((e) => e.playerId === 10),
    false,
    "Fast VAR cancellation inside 40s window must cancel goal cleanly"
  );

  // 3. Test active squad filtering (benchwarmer excluded, captain 2x applied!)
  const dashboard = makeMockDashboard();
  const activeEvents = filterEventsForManagerSquad(rawEvents, dashboard);
  assert.equal(activeEvents.some((e) => e.playerId === 99), false, "Dead benchwarmer must be filtered out");
  assert.equal(activeEvents[0]?.playerId, 10, "Captain goal must rank #1");
  assert.equal(activeEvents[0]?.effectivePointsDelta, 8, "FWD goal * 2x Captain = +8");

  // 4. Test Option B AR & EN Telegram messages (high suspense — exact rank NOT leaked!)
  const arMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard,
    events: [activeEvents[0]!],
  });
  const enMsg = formatLiveMatchAlertTelegram({
    locale: "en",
    dashboard,
    events: [activeEvents[0]!],
  });

  assert.equal(arMsg.html.includes("2,927,752"), false, "Option B AR must NOT reveal exact live rank");
  assert.equal(enMsg.html.includes("2,927,752"), false, "Option B EN must NOT reveal exact live rank");
  assert.equal(arMsg.html.includes("1,240,000"), false, "Option B AR must NOT reveal GW rank");
  assert.equal(arMsg.html.includes("Saka"), false, "Option B AR must NOT spoil rival threat name");
  assert.equal(arMsg.html.includes("انظر من سجل هدف للتو"), true, "AR uses founder's exact 3-line goal voice");
  assert.equal(arMsg.html.includes("كابتنك Haaland"), true, "AR names captain cleanly");
  assert.equal(arMsg.html.includes("ترتيبك تغير بشكل ملحوظ بعد الهدف"), true, "AR ends with founder's suspense CTA");
  assert.equal(arMsg.html.includes("سهم أخضر"), false, "AR caption must NOT repeat arrow/points already shown on PNG card");
  assert.equal(arMsg.card.rankDelta, 112_450, "Rank swing lives cleanly on the PNG card");
  assert.equal(enMsg.card.rankDelta, 112_450, "EN rank swing lives cleanly on the PNG card");
  assert.equal(arMsg.button.url.includes("/ar/live?id=696395"), true, "AR button must deep-link to /ar/live?id=...");
  assert.equal(enMsg.button.url.includes("/en/live?id=696395"), true, "EN button must deep-link to /en/live?id=...");

  // 5. Render both Event card & /live Pulse card buffers
  const pulseMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard,
    events: [],
  });
  const [arCardBuf, enCardBuf, pulseCardBuf] = await Promise.all([
    renderLiveAlertCardBuffer(arMsg.card),
    renderLiveAlertCardBuffer(enMsg.card),
    renderLiveAlertCardBuffer(pulseMsg.card),
  ]);
  assert.ok(arCardBuf.byteLength > 20_000, "AR event PNG rendered cleanly");
  assert.ok(enCardBuf.byteLength > 20_000, "EN event PNG rendered cleanly");
  assert.ok(pulseCardBuf.byteLength > 20_000, "AR /live pulse PNG rendered cleanly");

  // 6. Test EO rank-drop tone flexibility (e.g. uncaptained Haaland 1x with 165% EO)
  const eoBackfireDash = makeMockDashboard();
  eoBackfireDash.rank.rankDelta = -610_767;
  eoBackfireDash.rank.safetyDelta = -16;
  eoBackfireDash.rank.playerEoMap = {
    10: { nearEo: 165.4, top10kEo: 182.0 },
    20: { nearEo: 45.0, top10kEo: 52.0 },
  };
  const haalandUncaptainedGoal = {
    ...activeEvents[0]!,
    multiplier: 1,
    isCaptain: false,
    isTripleCaptain: false,
    effectivePointsDelta: 4,
  };
  const netImpactUncap = computeEventNetImpactPoints(
    haalandUncaptainedGoal,
    eoBackfireDash
  );
  assert.ok(
    netImpactUncap !== null && netImpactUncap < -2,
    "Uncaptained Haaland 1x vs 165.4% EO must compute negative net impact"
  );

  const arRankDropMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard: eoBackfireDash,
    events: [haalandUncaptainedGoal],
  });
  assert.equal(arRankDropMsg.html.includes("🔥🤩"), false, "EO rank-drop goal must NOT show celebratory emojis");
  assert.equal(arRankDropMsg.html.includes("🥶💫"), false, "EO rank-drop goal must NOT show celebratory player emojis");
  assert.equal(
    arRankDropMsg.html.includes("لاعبك Haaland سجل هدفًا للتو"),
    true,
    "EO rank-drop goal uses calm factual headline"
  );
  assert.equal(
    arRankDropMsg.html.includes("لكن مع هذا الهدف ترتيبك إنخفض😬❌️.. لمعرفة السبب ومتابعة فريقك تابع على الموقع الآن 👀👇"),
    true,
    "EO rank-drop goal surfaces founder's exact drop curiosity hook"
  );

  const enRankDropMsg = formatLiveMatchAlertTelegram({
    locale: "en",
    dashboard: eoBackfireDash,
    events: [haalandUncaptainedGoal],
  });
  assert.equal(enRankDropMsg.html.includes("🔥🤩"), false, "EN EO rank-drop goal must NOT celebrate");
  assert.equal(
    enRankDropMsg.html.includes("Yet your rank dropped with this goal😬❌️"),
    true,
    "EN EO rank-drop goal surfaces rank-drop hook"
  );

  // Captained Haaland 2x vs 165.4% EO IS positive (+1.38 net pts) -> keeps joy!
  const arCaptainPosMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard: eoBackfireDash,
    events: [activeEvents[0]!],
  });
  assert.equal(
    arCaptainPosMsg.html.includes("انظر من سجل هدف للتو🔥🤩"),
    true,
    "Captained Haaland (2x > 1.654 EO) keeps celebratory voice"
  );

  // Negative burst & red-arrow /live pulse must NEVER celebrate
  const csEvent = activeEvents.find((e) => e.kind === "cs_lost")!;
  const negBurstMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard: eoBackfireDash,
    events: [csEvent, { ...csEvent, playerId: 21, webName: "Raya" }],
  });
  assert.equal(negBurstMsg.html.includes("🔥🤩"), false, "Negative burst must NOT celebrate");
  assert.equal(negBurstMsg.html.includes("أحداث صعبة لفريقك الآن😬❌️"), true, "Negative burst uses calm somber title");

  const redPulseMsg = formatLiveMatchAlertTelegram({
    locale: "ar",
    dashboard: eoBackfireDash,
    events: [],
  });
  assert.equal(redPulseMsg.html.includes("🔥🤩"), false, "Red-arrow /live pulse must NOT celebrate");

  // 7. Test resolvePublicSiteBaseUrl never returns localhost & QUICK_POST prefix
  const prevApp = process.env.NEXT_PUBLIC_APP_URL;
  const prevEngine = process.env.ENGINE_APP_URL;
  const prevAuth = process.env.BETTER_AUTH_URL;
  try {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.ENGINE_APP_URL;
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    assert.equal(
      resolvePublicSiteBaseUrl(),
      "https://doctorfpl.com",
      "resolvePublicSiteBaseUrl must skip localhost and fall back to https://doctorfpl.com"
    );
    process.env.ENGINE_APP_URL = "https://doctorfpl.com/";
    assert.equal(
      resolvePublicSiteBaseUrl(),
      "https://doctorfpl.com",
      "resolvePublicSiteBaseUrl must honor ENGINE_APP_URL"
    );
  } finally {
    if (prevApp === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prevApp;
    if (prevEngine === undefined) delete process.env.ENGINE_APP_URL;
    else process.env.ENGINE_APP_URL = prevEngine;
    if (prevAuth === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = prevAuth;
  }

  const quickPostMsg = formatEditorialTelegramMessage({
    locale: "ar",
    kind: "QUICK_POST",
    slug: "calafiori-shock",
    gameweekId: null,
    clubLabel: "آرسنال",
    headline: "",
    excerpt: null,
    bodyHtml: "<p>🚨 صدمة 🚨</p>",
  });
  assert.equal(quickPostMsg.html.includes("تحديث سريع"), false, "QUICK_POST must NOT say تحديث سريع");
  assert.equal(quickPostMsg.html.includes("🕵‍♂️ دكتور فانتازي"), true, "QUICK_POST uses clean Doctor Fantasy brand prefix");

  console.log("✅ live-alerts-check passed all assertions!");
  console.log("\n--- Sample AR Telegram Caption (Captain Goal +EO) ---\n" + arMsg.html);
  console.log("\n--- Sample AR Telegram Caption (Uncaptained Goal -EO) ---\n" + arRankDropMsg.html);
  console.log("\n--- Sample EN Telegram Caption ---\n" + enMsg.html);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
