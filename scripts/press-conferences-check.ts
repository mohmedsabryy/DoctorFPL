import assert from "node:assert/strict";
import "./load-env";
import { getClubManagerVisual } from "../src/lib/sections-managers";
import { formatPressConferenceTelegramMessage } from "../src/lib/telegram-formatters";
import {
  getAdminPressConferenceEditorData,
  getAdminPressConferencesBoard,
  getLivePressReactionSummary,
  queryPublicPressConferences,
  resolveDefaultPressGameweekId,
  resolvePublicActivePressGameweekId,
} from "../src/server/services/press-conferences";

const ALL_20_CLUBS = [
  "ARS",
  "AVL",
  "BHA",
  "BOU",
  "BRE",
  "CHE",
  "COV",
  "CRY",
  "EVE",
  "FUL",
  "HUL",
  "IPS",
  "LEE",
  "LIV",
  "MCI",
  "MUN",
  "NEW",
  "NFO",
  "SUN",
  "TOT",
] as const;

async function main() {
  // 1. Club manager visual mapping for all 20 PL clubs (including MUN & CRY)
  for (const code of ALL_20_CLUBS) {
    const visual = getClubManagerVisual(code);
    const slug = code.toLowerCase();
    assert.equal(visual.slug, slug, `Expected slug ${slug} for ${code}`);
    assert.equal(
      visual.imageSrc,
      `/images/managers/${slug}.webp`,
      `Expected manager path for ${code}`
    );
    assert.equal(
      visual.gradientClass,
      `sections-mgr-${slug}`,
      `Expected gradient class for ${code}`
    );
  }

  // 2. Default & public auto-GW resolution logic
  const now = Date.now();
  const futureDate = new Date(now + 86_400_000);
  const laterFutureDate = new Date(now + 7 * 86_400_000);
  const pastDate = new Date(now - 86_400_000);
  const olderPastDate = new Date(now - 8 * 86_400_000);

  const sampleGws = [
    { id: 14, deadlineTime: olderPastDate, isCurrent: false, isNext: false, finished: true },
    { id: 15, deadlineTime: pastDate, isCurrent: true, isNext: false, finished: false },
    { id: 16, deadlineTime: futureDate, isCurrent: false, isNext: true, finished: false },
    { id: 17, deadlineTime: laterFutureDate, isCurrent: false, isNext: false, finished: false },
  ];

  assert.equal(
    resolveDefaultPressGameweekId(sampleGws, now),
    16,
    "Should prefer earliest open pre-deadline GW for upcoming press conferences"
  );

  // 2a. Upcoming GW16 has 0 published -> stays on previous GW15
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map([[14, 18], [15, 20]]), now),
    { gameweekId: 15, upcomingGameweekId: 16, isShowingPreviousGw: true },
    "When upcoming GW has 0 published clubs, public hub must stay on previous GW"
  );

  // 2b. Even 1 club published for upcoming GW16 -> immediately switches to GW16
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map([[15, 20], [16, 1]]), now),
    { gameweekId: 16, upcomingGameweekId: 16, isShowingPreviousGw: false },
    "When even 1 club is published for upcoming GW, public hub must switch to upcoming GW"
  );

  // 2c. Gap fallback (GW16=0, GW15=0, GW14=5) -> falls back to latest prior GW with content (GW14)
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map([[14, 5]]), now),
    { gameweekId: 14, upcomingGameweekId: 16, isShowingPreviousGw: true },
    "Should fall back to latest prior GW with published clubs if immediate previous GW is empty"
  );

  // 2d. Stale `isNext` right after GW16 deadline passes -> rolls to GW17 as upcoming,
  // stays on GW16 while GW17 has 0 clubs, and flips to GW17 on first GW17 club.
  const afterGw16Deadline = futureDate.getTime() + 60_000;
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map([[15, 20], [16, 19]]), afterGw16Deadline),
    { gameweekId: 16, upcomingGameweekId: 17, isShowingPreviousGw: true },
    "Right after GW16 deadline, should keep showing GW16 until GW17 has at least 1 club"
  );
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map([[16, 19], [17, 1]]), afterGw16Deadline),
    { gameweekId: 17, upcomingGameweekId: 17, isShowingPreviousGw: false },
    "Right after GW16 deadline, 1 published GW17 club switches immediately to GW17"
  );

  // 2e. Fresh season with 0 published clubs anywhere -> shows upcoming GW empty state
  assert.deepEqual(
    resolvePublicActivePressGameweekId(sampleGws, new Map(), now),
    { gameweekId: 16, upcomingGameweekId: 16, isShowingPreviousGw: false },
    "With 0 published clubs anywhere, should target upcoming GW"
  );

  // 3. Telegram formatter (AR + EN + bullet lists + emoji-safe truncation)
  const tgAr = formatPressConferenceTelegramMessage({
    locale: "ar",
    gameweekId: 16,
    clubLabel: "أرسنال",
    clubShort: "ARS",
    bodyHtml:
      '<h2><strong>🚨⚽️| ميكيل ارتيتا [ارسنال]:</strong></h2><ul><li><p>إستمرار غياب <strong>ساكا</strong>. ❌</p><p>🗣 عن ساكا: "سيعود للتدريبات خلال أسبوع."</p></li><li><p>جاهزية باقي اللاعبين. ✅</p></li></ul>',
  });
  assert(
    tgAr.html.includes("أرسنال") &&
      tgAr.html.includes("● إستمرار غياب ساكا. ❌") &&
      tgAr.html.includes("● جاهزية باقي اللاعبين. ✅") &&
      !tgAr.html.includes("\n ") &&
      tgAr.postUrl.includes("/ar/press-conferences?club=ARS") &&
      !tgAr.postUrl.includes("gw="),
    `AR Telegram payload mismatch:\n${tgAr.html}\n${tgAr.postUrl}`
  );

  const tgEn = formatPressConferenceTelegramMessage({
    locale: "en",
    gameweekId: 16,
    clubLabel: "Arsenal",
    clubShort: "ARS",
    bodyHtml:
      "<ul><li><p>• Arteta confirmed Saka trained fully. ✅</p></li></ul>",
  });
  assert(
    tgEn.html.includes("Arsenal") &&
      tgEn.html.includes("• Arteta confirmed Saka trained fully. ✅") &&
      !tgEn.html.includes("● •") &&
      tgEn.postUrl.includes("/en/press-conferences?club=ARS") &&
      !tgEn.postUrl.includes("gw="),
    `EN Telegram payload mismatch:\n${tgEn.html}\n${tgEn.postUrl}`
  );

  const longEmojiBody = `<p>${"تحديث هام للإصابات 🚨✅ ".repeat(55)}</p>`;
  const tgLong = formatPressConferenceTelegramMessage({
    locale: "ar",
    gameweekId: 16,
    clubLabel: "تشيلسي",
    clubShort: "CHE",
    bodyHtml: longEmojiBody,
  });
  assert(
    tgLong.html.endsWith("…") && !/[\uD800-\uDBFF]$/.test(tgLong.html.slice(0, -1)),
    "Long press conference truncation must never leave a broken UTF-16 surrogate"
  );

  // 4. Live Neon DB queries
  const [hub, board] = await Promise.all([
    queryPublicPressConferences(),
    getAdminPressConferencesBoard(),
  ]);

  assert(
    hub.gameweekId >= 1 && hub.upcomingGameweekId >= 1,
    "Expected valid active & upcoming gameweek"
  );
  assert.equal(board.clubs.length, 20, `Expected 20 clubs on admin board, got ${board.clubs.length}`);
  assert.equal(
    board.kpis.published + board.kpis.drafts + board.kpis.remaining,
    20,
    "KPI counts must sum to 20 clubs"
  );

  const firstTeamId = board.clubs[0]?.team.id ?? 1;
  const editorData = await getAdminPressConferenceEditorData(
    board.gameweekId,
    firstTeamId
  );
  assert.equal(editorData.teamId, firstTeamId);
  assert.equal(editorData.gameweekId, board.gameweekId);
  assert.equal(editorData.bootstrap.clubs.length, 20);

  const emptyReaction = await getLivePressReactionSummary("nonexistent-id", null);
  assert.equal(emptyReaction.total, 0);
  assert.equal(emptyReaction.viewerReaction, null);

  console.log(
    `press:check OK — active GW ${hub.gameweekId} (upcoming GW ${hub.upcomingGameweekId}, fallback=${hub.isShowingPreviousGw}), 20 clubs ready, ${hub.items.length} published, all 20 manager visuals mapped.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
