import assert from "node:assert/strict";
import "./load-env";
import { getClubManagerVisual } from "../src/lib/sections-managers";
import { formatPressConferenceTelegramMessage } from "../src/lib/telegram-formatters";
import {
  getAdminPressConferenceEditorData,
  getAdminPressConferencesBoard,
  getLivePressReactionSummary,
  queryPublicPressConferencesByGw,
  resolveDefaultPressGameweekId,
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

  // 2. Default GW resolution logic
  const futureDate = new Date(Date.now() + 86_400_000);
  const pastDate = new Date(Date.now() - 86_400_000);
  assert.equal(
    resolveDefaultPressGameweekId([
      { id: 15, deadlineTime: pastDate, isCurrent: true, isNext: false, finished: false },
      { id: 16, deadlineTime: futureDate, isCurrent: false, isNext: true, finished: false },
    ]),
    16,
    "Should prefer isNext GW for upcoming press conferences"
  );

  // 3. Telegram formatter (AR + EN)
  const tgAr = formatPressConferenceTelegramMessage({
    locale: "ar",
    gameweekId: 16,
    clubLabel: "أرسنال",
    clubShort: "ARS",
    bodyHtml: "<p>أرتيتا أكد جاهزية <strong>ساكا</strong> للمباراة.</p>",
  });
  assert(
    tgAr.html.includes("أرسنال") &&
      tgAr.postUrl.includes("/ar/press-conferences?gw=16&club=ARS"),
    `AR Telegram payload mismatch: ${tgAr.postUrl}`
  );

  const tgEn = formatPressConferenceTelegramMessage({
    locale: "en",
    gameweekId: 16,
    clubLabel: "Arsenal",
    clubShort: "ARS",
    bodyHtml: "<p>Arteta confirmed Saka trained fully.</p>",
  });
  assert(
    tgEn.html.includes("Arsenal") &&
      tgEn.postUrl.includes("/en/press-conferences?gw=16&club=ARS"),
    `EN Telegram payload mismatch: ${tgEn.postUrl}`
  );

  // 4. Live Neon DB queries
  const [hub, board] = await Promise.all([
    queryPublicPressConferencesByGw(),
    getAdminPressConferencesBoard(),
  ]);

  assert(hub.gameweekId >= 1 && hub.gameweeks.length >= 38, "Expected 38 gameweeks");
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
    `press:check OK — GW ${hub.gameweekId}, 20 clubs ready, ${hub.items.length} published, all 20 manager visuals mapped.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
