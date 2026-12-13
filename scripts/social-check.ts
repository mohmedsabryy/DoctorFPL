import assert from "node:assert/strict";
import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

import { prisma } from "../src/lib/prisma";
import { prepareArabicForSatori, shapeArabicWord } from "../src/lib/arabic-satori";
import {
  normalizeSocialSettings,
  normalizeSocialUrl,
  normalizeTelegramChannelId,
  resolveLocaleTelegramChannels,
} from "../src/lib/social-settings";
import {
  formatDeadlineLockedMessage,
  formatDeadlineReminderMessage,
  formatEditorialTelegramMessage,
  formatGameweekUpdatedMessage,
  formatOfficialPriceChangesMessage,
  formatPreMidnightPriceWarningMessage,
  truncateTelegramHtml,
} from "../src/lib/telegram-formatters";
import {
  planOfficialPosterLayout,
  renderPriceChangesCardBuffer,
} from "../src/server/services/price-card-image";
import { querySocialSettings } from "../src/server/services/social-settings";

async function main() {
  console.log("1. Checking social settings normalization & sanitization...");
  assert.equal(normalizeTelegramChannelId("DoctorFPL_AR"), "@DoctorFPL_AR");
  assert.equal(
    normalizeTelegramChannelId("https://t.me/DoctorFPL_EN/"),
    "@DoctorFPL_EN"
  );
  assert.equal(normalizeTelegramChannelId("-1001987654321"), "-1001987654321");
  assert.equal(normalizeTelegramChannelId("javascript:alert(1)"), "");
  assert.equal(normalizeSocialUrl("javascript:alert(1)"), "");
  assert.equal(
    normalizeSocialUrl("facebook.com/DoctorFantasy/"),
    "https://facebook.com/DoctorFantasy"
  );

  const normalized = normalizeSocialSettings({
    telegramChannelArId: "https://t.me/DoctorFPL_AR",
    telegramChannelEnId: "@DoctorFPL_EN",
    preMidnightLeadHours: 99,
    channelDeadlineTiers: ["T10M", "INVALID", "T24H"],
  });
  assert.equal(normalized.telegramChannelArUrl, "https://t.me/DoctorFPL_AR");
  assert.equal(normalized.telegramChannelEnUrl, "https://t.me/DoctorFPL_EN");
  assert.equal(normalized.preMidnightLeadHours, 6);
  assert.deepEqual(normalized.channelDeadlineTiers, ["T24H", "T10M"]);

  const arChannels = resolveLocaleTelegramChannels(normalized, "ar");
  assert.equal(arChannels.primary?.locale, "ar");
  assert.equal(arChannels.secondary?.locale, "en");
  const enChannels = resolveLocaleTelegramChannels(normalized, "en");
  assert.equal(enChannels.primary?.locale, "en");
  assert.equal(enChannels.secondary?.locale, "ar");

  console.log("2. Checking safe Telegram HTML truncation...");
  const longHtml = `<b>${"Hello &amp; ".repeat(60)}<i>nested text</i></b>`;
  const truncated = truncateTelegramHtml(longHtml, 120);
  assert.ok(truncated.length <= 125, "Truncated length within safe ceiling");
  assert.ok(truncated.endsWith("</b>"), "Closes open <b> tag cleanly");
  assert.ok(!truncated.includes("<b\0") && !truncated.endsWith("&amp"), "No broken entity or tag");

  console.log("3. Checking emoji-rich AR & EN Telegram formatters...");
  const officialAr = formatOfficialPriceChangesMessage({
    locale: "ar",
    gameweekId: 15,
    changeDate: "2026-12-10",
    risers: [
      {
        playerId: 1,
        webName: "Haaland",
        teamShort: "MCI",
        oldCost: 150,
        newCost: 151,
        delta: 1,
        selectedByPercent: 64.2,
      },
    ],
    fallers: [
      {
        playerId: 2,
        webName: "Saka",
        teamShort: "ARS",
        oldCost: 101,
        newCost: 100,
        delta: -1,
        selectedByPercent: 31.4,
      },
    ],
    ownedPlayerIds: new Set([1]),
  });
  assert.ok(officialAr.html.includes("🚨"), "Official AR has Doctor Fantasy siren header");
  assert.ok(officialAr.html.includes("انظروا من ارتفع سعرهم اليوم"), "Official AR uses Doctor Fantasy risers copy");
  assert.ok(officialAr.html.includes("انظروا من انخفض سعرهم اليوم"), "Official AR uses Doctor Fantasy fallers copy");
  assert.ok(officialAr.html.includes("من تشكيلتك اليوم"), "Official AR includes squad highlight");
  assert.ok(officialAr.html.includes("Haaland"), "Official AR includes riser");
  assert.ok(officialAr.html.includes("Saka"), "Official AR includes faller");

  const predictAr = formatPreMidnightPriceWarningMessage({
    locale: "ar",
    gameweekId: 15,
    leadHours: 2,
    risers: [
      {
        playerId: 1,
        webName: "Palmer",
        teamShort: "CHE",
        nowCost: 108,
        priceChangePercent: 103.2,
        tonightLikelihood: 5,
      },
    ],
    fallers: [
      {
        playerId: 2,
        webName: "Watkins",
        teamShort: "AVL",
        nowCost: 89,
        priceChangePercent: -98.4,
        tonightLikelihood: -5,
      },
    ],
    ownedPlayerIds: new Set([2]),
  });
  assert.ok(predictAr.html.includes("متبقي ساعتين فقط"), "Prediction AR uses natural 2h dual form");
  assert.ok(predictAr.photoCaption.includes("ساعتان فقط"), "Prediction AR overflow caption uses dual form");

  const predictEn = formatPreMidnightPriceWarningMessage({
    locale: "en",
    gameweekId: 15,
    leadHours: 2,
    risers: [
      {
        playerId: 1,
        webName: "Palmer",
        teamShort: "CHE",
        nowCost: 108,
        priceChangePercent: 103.2,
        tonightLikelihood: 5,
      },
    ],
    fallers: [
      {
        playerId: 2,
        webName: "Watkins",
        teamShort: "AVL",
        nowCost: 89,
        priceChangePercent: -98.4,
        tonightLikelihood: -5,
      },
    ],
    ownedPlayerIds: new Set([2]),
  });
  assert.ok(predictEn.html.includes("⚠️"), "Prediction EN has warning emoji");
  assert.ok(predictEn.html.includes("Watkins"), "Prediction EN includes squad risk");

  const deadline24Ar = formatDeadlineReminderMessage({
    locale: "ar",
    gameweekId: 15,
    tier: "T24H",
    deadlineIso: "2026-12-12T11:30:00.000Z",
    firstMatchLabel: "FUL vs BRE",
  });
  assert.ok(deadline24Ar.html.includes("اربطوا الأحزمة"), "T24H AR uses Doctor Fantasy header");
  assert.ok(deadline24Ar.html.includes("القاهرة"), "T24H AR formats deadline in Cairo/Mecca time");
  assert.ok(deadline24Ar.buttons[0]?.[0]?.url.endsWith("/ar/planner"), "T24H primary button links straight to Planner");

  const deadline2hAr = formatDeadlineReminderMessage({
    locale: "ar",
    gameweekId: 15,
    tier: "T2H",
    deadlineIso: "2026-12-12T11:30:00.000Z",
    firstMatchLabel: "FUL vs BRE",
  });
  assert.ok(deadline2hAr.html.includes("وجهة نظر الدوك"), "T2H AR uses Doctor Fantasy copy");
  assert.ok(deadline2hAr.buttons[0]?.[0]?.url.endsWith("/ar/planner"), "T2H primary button links straight to Planner");

  const deadline30mAr = formatDeadlineReminderMessage({
    locale: "ar",
    gameweekId: 15,
    tier: "T30M",
    deadlineIso: new Date(Date.now() + 30 * 60_000).toISOString(),
    firstMatchLabel: "FUL vs BRE",
  });
  assert.ok(deadline30mAr.html.includes("النداء الأخير"), "T30M AR uses Final Call copy");
  assert.ok(deadline30mAr.html.includes("FUL vs BRE"), "T30M AR includes first kickoff match");

  const deadlineAr = formatDeadlineReminderMessage({
    locale: "ar",
    gameweekId: 15,
    tier: "T10M",
    deadlineIso: new Date(Date.now() + 10 * 60_000).toISOString(),
    firstMatchLabel: "ARS vs CHE",
    squadCheck: {
      flaggedPlayers: [
        { webName: "Saka", teamShort: "ARS", status: "d", chanceOfPlaying: 75 },
      ],
      captainName: "Haaland",
    },
  });
  assert.ok(deadlineAr.html.includes("الوقت ينفددددد"), "Urgent T10M AR uses Doctor Fantasy countdown");
  assert.ok(deadlineAr.html.includes("Haaland"), "Includes captain name");
  assert.ok(deadlineAr.buttons.length === 2, "Includes 2 rows of quick action buttons");

  const lockedAr = formatDeadlineLockedMessage({ locale: "ar", gameweekId: 15 });
  assert.ok(lockedAr.html.includes("لا مزيد من الوقت"), "Deadline locked AR copy");
  assert.ok(lockedAr.html.includes("(15)"), "Deadline locked includes GW");

  const updatedAr = formatGameweekUpdatedMessage({ locale: "ar", gameweekId: 15 });
  assert.ok(updatedAr.html.includes("تم تحديث جميع البيانات الخاصة بالجولة"), "GW updated AR copy");
  assert.ok(updatedAr.button.url.endsWith("/ar/live"), "GW updated CTA links directly to /live");

  const editorialAr = formatEditorialTelegramMessage({
    locale: "ar",
    kind: "QUICK_POST",
    slug: "test-post",
    gameweekId: 15,
    clubLabel: "أرسنال",
    headline: "تحديث عاجل قبل الجولة",
    excerpt: null,
    bodyHtml: "<p>تفاصيل مهمة جداً لملاك ساكا قبل الديدلاين!</p>",
    taggedPlayers: [{ webName: "Saka", nowCost: 100 }],
  });
  assert.ok(editorialAr.html.includes("⚡"), "Quick post includes flash emoji");
  assert.ok(editorialAr.facebookText.includes("Saka"), "Facebook copy includes tagged player");

  console.log("4. Checking Arabic Satori reshaper & PNG card generator (AR official + AR predictions + EN OG)...");
  const shapedLamAlef = shapeArabicWord("اللاعبين");
  assert.ok(
    shapedLamAlef.includes("\uFEFC") || shapedLamAlef.includes("\uFEFB"),
    "Lam-Alef ligature applied in Presentation Forms-B"
  );
  const visualGw = prepareArabicForSatori("الجولة 14");
  assert.ok(visualGw.startsWith("14 "), "Mixed Arabic + number keeps LTR number at visual left");
  const visualMixed = prepareArabicForSatori("+3 لاعبين آخرين على doctorfpl.com");
  assert.ok(
    visualMixed.startsWith("doctorfpl.com ") && visualMixed.endsWith(" +3"),
    "Mixed Arabic + domain + count preserves RTL visual order"
  );
  const sampleRisers = [
    {
      id: 1,
      code: 223094,
      webName: "Haaland",
      teamCode: 43,
      teamShort: "MCI",
      positionShort: "FWD",
      oldCost: 150,
      newCost: 151,
      delta: 1,
      priceChangePercent: 104,
      selectedByPercent: 64.2,
    },
  ];
  const sampleFallers = [
    {
      id: 2,
      code: 223340,
      webName: "Saka",
      teamCode: 3,
      teamShort: "ARS",
      positionShort: "MID",
      oldCost: 101,
      newCost: 100,
      delta: -1,
      priceChangePercent: -98,
      selectedByPercent: 31.4,
    },
  ];
  const [arOfficialPng, arPredPng, ogPng] = await Promise.all([
    renderPriceChangesCardBuffer({
      locale: "ar",
      mode: "official",
      aspect: "portrait",
      gameweekId: 15,
      dateLabel: "2026-12-10",
      risers: sampleRisers,
      fallers: sampleFallers,
    }),
    renderPriceChangesCardBuffer({
      locale: "ar",
      mode: "predictions",
      aspect: "portrait",
      gameweekId: 15,
      dateLabel: "2026-12-10",
      risers: sampleRisers,
      fallers: sampleFallers,
    }),
    renderPriceChangesCardBuffer({
      locale: "en",
      mode: "predictions",
      aspect: "og",
      gameweekId: 15,
      dateLabel: "2026-12-10",
      risers: sampleRisers,
      fallers: sampleFallers,
    }),
  ]);

  assert.equal(arOfficialPng[0], 0x89, "AR Official PNG magic byte 0");
  assert.equal(arOfficialPng[1], 0x50, "AR Official PNG magic byte 1");
  assert.ok(arOfficialPng.byteLength > 20_000, "AR Official PNG non-trivial size");
  assert.equal(arPredPng[0], 0x89, "AR Predictions PNG magic byte 0");
  assert.ok(arPredPng.byteLength > 20_000, "AR Predictions PNG non-trivial size");
  assert.equal(ogPng[0], 0x89, "OG PNG magic byte 0");
  assert.ok(ogPng.byteLength > 20_000, "OG PNG non-trivial size");

  console.log("4b. Verifying zero-overlap layout invariants across 0..30 x 0..30 player counts...");
  for (let r = 0; r <= 30; r += 1) {
    for (let f = 0; f <= 30; f += 1) {
      const risers = Array.from({ length: r }, (_, idx) => idx + 1);
      const fallers = Array.from({ length: f }, (_, idx) => idx + 100);
      const plan = planOfficialPosterLayout(risers, fallers);

      assert.ok(
        plan.height >= plan.requiredPosterHeight,
        `height (${plan.height}) must be >= required (${plan.requiredPosterHeight}) for ${r}R+${f}F`
      );
      assert.ok(
        plan.totalGridRows <= 5,
        `totalGridRows (${plan.totalGridRows}) must be <= 5 for ${r}R+${f}F`
      );
      assert.equal(
        plan.shownRisers.length + plan.shownFallers.length + plan.overflowCount,
        r + f,
        `accounted count matches total for ${r}R+${f}F`
      );

      const innerW = plan.width - plan.tier.bodyPadX * 2;
      for (const row of plan.riserRows) {
        const rowW = row.length * plan.riserCardWidth + Math.max(0, row.length - 1) * plan.tier.colGap;
        assert.ok(rowW <= innerW, `riser row width (${rowW}) <= innerW (${innerW}) for ${r}R+${f}F`);
        if (plan.shownRisers.length >= 2) {
          assert.ok(row.length >= 2, `no 1-card orphan riser row for ${r}R+${f}F`);
        }
      }
      for (const row of plan.fallerRows) {
        const rowW = row.length * plan.fallerCardWidth + Math.max(0, row.length - 1) * plan.tier.colGap;
        assert.ok(rowW <= innerW, `faller row width (${rowW}) <= innerW (${innerW}) for ${r}R+${f}F`);
        if (plan.shownFallers.length >= 2) {
          assert.ok(row.length >= 2, `no 1-card orphan faller row for ${r}R+${f}F`);
        }
      }
    }
  }
  const exactBusy = planOfficialPosterLayout(
    Array.from({ length: 3 }, (_, i) => i),
    Array.from({ length: 14 }, (_, i) => i)
  );
  assert.equal(exactBusy.tier.key, "dense", "3R+14F selects dense 5-col tier");
  assert.equal(exactBusy.overflowCount, 0, "3R+14F shows all 17 players without truncation");
  assert.deepEqual(
    exactBusy.fallerRows.map((row) => row.length),
    [5, 5, 4],
    "14 fallers balance evenly into 5+5+4 rows"
  );

  console.log("5. Checking DB schema tables (SocialSettings, SocialBroadcastLog, UserPreferences)...");
  const settingsFromDb = await querySocialSettings();
  assert.equal(typeof settingsFromDb.autoSendArticlesToTelegram, "boolean");
  const logCount = await prisma.socialBroadcastLog.count();
  assert.ok(logCount >= 0, "SocialBroadcastLog table accessible");
  const prefSample = await prisma.userPreferences.findFirst({
    select: { notifyPriceChanges: true, notifyPricePredictions: true },
  });
  if (prefSample) {
    assert.equal(typeof prefSample.notifyPriceChanges, "boolean");
    assert.equal(typeof prefSample.notifyPricePredictions, "boolean");
  }

  console.log(
    `\nAll social & Telegram checks passed! (AR Official: ${arOfficialPng.byteLength}B, AR Pred: ${arPredPng.byteLength}B, OG: ${ogPng.byteLength}B, logs: ${logCount})`
  );
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("social-check FAILED:", err);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
