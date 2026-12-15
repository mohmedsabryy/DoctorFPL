import assert from "node:assert/strict";
import "./load-env";
import {
  buildAutoExcerpt,
  classifyShortEditorialPost,
  sanitizeEditorialHtml,
  slugifyEditorialTitle,
  splitEditorialHtmlForMidAd,
} from "../src/lib/content-html";
import {
  computeBalancedPairFractions,
  extractMediaStructureFromHtml,
  injectBalancedPairStyles,
  splitQuickPostTextAndMedia,
} from "../src/lib/editorial-split";
import { translateEditorialArabicToEnglish } from "../src/lib/fpl-translator";
import { emptyReactionCounts } from "../src/lib/content-types";
import { prisma } from "../src/lib/prisma";
import {
  getAdminEditorBootstrap,
  getAdminQuickPostsDashboard,
  isValidEditorialKind,
  isValidReactionType,
  queryEditorialClubsList,
  queryPublicEditorialFeed,
  queryPublicPressConferencesFeed,
} from "../src/server/services/content";
import {
  getAdminPressConferenceEditorData,
  getAdminPressConferencesBoard,
  queryPublicPressConferences,
} from "../src/server/services/press-conferences";

async function main() {
  // 1. XSS stripping while preserving formatting & static pitch attributes
  const dirtyHtml = `
    <h2>تصريحات أرتيتا</h2>
    <p>موقف <strong>ساكا</strong> ممتاز قبل الجولة.</p>
    <script>alert('xss')</script>
    <img src="https://example.public.blob.vercel-storage.com/pitches/test.webp" width="1080" height="1120" data-pitch-snapshot="true" data-pitch-config='{"version":1,"mode":"xi","formation":"3-4-3","lens":"fixtures","players":[]}' onerror="alert(1)" />
  `;
  const clean = sanitizeEditorialHtml(dirtyHtml);
  assert(clean, "sanitized HTML should not be null");
  assert(!clean.includes("<script"), "script tag must be stripped");
  assert(!clean.includes("onerror"), "onerror handler must be stripped");
  assert(
    clean.includes('data-pitch-snapshot="true"'),
    "static pitch snapshot marker must survive sanitization"
  );
  assert(
    clean.includes("data-pitch-config="),
    "static pitch JSON config must survive sanitization"
  );

  // 1b. Local /api/media/ and legacy /uploads/ paths must survive sanitization
  const localImgHtml = `<p>اختبار</p><img src="/uploads/pitches/2026-12/test.webp" data-pitch-snapshot="true" />`;
  const cleanLocal = sanitizeEditorialHtml(localImgHtml);
  assert(
    cleanLocal?.includes('src="/api/media/pitches/2026-12/test.webp"'),
    "legacy /uploads/ image paths must normalize to /api/media/ and survive sanitization"
  );

  // 1c. Facebook inline emoji sprites convert to inline Unicode without splitting words
  const fbPasteHtml = `<p>ومتنساش تسيب ريأك<span><img height="16" width="16" alt="❤️" src="https://static.xx.fbcdn.net/images/emoji.php/v9/t6c/1/16/2764.png" /></span>ت لو مهتم!</p>`;
  const cleanFb = sanitizeEditorialHtml(fbPasteHtml);
  assert.equal(
    cleanFb,
    "<p>ومتنساش تسيب ريأك❤️ت لو مهتم!</p>",
    "Facebook emoji img tags must convert cleanly to inline Unicode text"
  );

  // 1d. Image resize/align attributes and side-by-side 2-image / 2-pitch grids survive sanitization
  const pairHtml = `<img src="/api/media/editorial/a.webp" width="1080" height="1350" data-size="sm" data-align="start" /><div data-image-pair="true"><img src="/api/media/pitches/1.webp" alt="Pitch 1" width="1080" height="1350" data-pitch-snapshot="true" data-pitch-config='{"version":1}' /><img src="/api/media/pitches/2.webp" alt="Pitch 2" width="1080" height="1080" data-pitch-snapshot="true" data-pitch-config='{"version":1}' /></div>`;
  const cleanPair = sanitizeEditorialHtml(pairHtml);
  assert(
    cleanPair?.includes('data-size="sm"') &&
      cleanPair?.includes('data-align="start"') &&
      cleanPair?.includes('data-image-pair="true"') &&
      cleanPair?.includes('width="1080"') &&
      cleanPair?.includes('height="1350"') &&
      (cleanPair.match(/data-pitch-snapshot="true"/g) ?? []).length === 2,
    "image size/align, intrinsic dimensions, and side-by-side 2-pitch pair attributes must survive sanitization"
  );

  // 1d-2. Balanced side-by-side pair ratio math (zero-crop equal-height alignment)
  assert.deepEqual(
    computeBalancedPairFractions(1080, 1350, 1080, 1350),
    { frA: "1fr", frB: "1fr" },
    "equal-ratio pairs must use clean 1fr/1fr tracks"
  );
  assert.deepEqual(
    computeBalancedPairFractions(1080, 1350, 1080, 1080),
    { frA: "0.8000fr", frB: "1.0000fr" },
    "4:5 beside 1:1 must compute exact proportional tracks for flush equal height"
  );
  assert.equal(
    computeBalancedPairFractions(0, 1080, 1080, 1080),
    null,
    "invalid dimensions must return null"
  );
  const skewedPair = computeBalancedPairFractions(3000, 1000, 500, 1000);
  assert(
    skewedPair && Number.parseFloat(skewedPair.frA) / Number.parseFloat(skewedPair.frB) <= 2.2501,
    "extreme aspect-ratio mismatch must cap skew so neither photo collapses"
  );
  const styledPairHtml = injectBalancedPairStyles(cleanPair);
  assert(
    styledPairHtml.includes("--pair-ratio-a:0.8000fr;--pair-ratio-b:1.0000fr"),
    "injectBalancedPairStyles must attach proportional grid ratios for mixed-aspect pairs"
  );
  const legacyPairHtml =
    '<div data-image-pair="true"><img src="/api/media/editorial/a.webp" alt="" /><img src="/api/media/editorial/b.webp" alt="" /></div>';
  assert.equal(
    injectBalancedPairStyles(legacyPairHtml),
    legacyPairHtml,
    "legacy pairs without saved dimensions must stay untouched for client natural-ratio balancing"
  );

  // 1e. Short Facebook-style post vs long-form article classification
  const shortRes = classifyShortEditorialPost(
    "<p>Manzambi and Okafor were both subbed off at half-time! 🤕</p>",
    true
  );
  assert.equal(shortRes.isShortPost, true, "short post should classify as inline short post");
  assert(
    shortRes.shortText?.includes("Manzambi"),
    "short post should preserve full inline text"
  );

  const longRes = classifyShortEditorialPost(
    "<h2>التحليل التكتيكي</h2><p>تفاصيل الجولة كاملة.</p>",
    true
  );
  assert.equal(
    longRes.isShortPost,
    false,
    "post with subheadings should classify as full article"
  );

  // 1f. Quick post kind, 7 Facebook reactions (including HAHA & ANGRY), and smart mid-article HTML splitter
  assert.equal(isValidEditorialKind("QUICK_POST"), true, "QUICK_POST must be a valid editorial kind");
  assert.equal(isValidReactionType("HAHA"), true, "HAHA must be a valid reaction type");
  assert.equal(isValidReactionType("ANGRY"), true, "ANGRY must be a valid reaction type");
  assert.equal(emptyReactionCounts().HAHA, 0, "emptyReactionCounts must initialize HAHA to 0");
  assert.equal(emptyReactionCounts().ANGRY, 0, "emptyReactionCounts must initialize ANGRY to 0");

  const briefSplit = splitEditorialHtmlForMidAd("<p>1</p><p>2</p><p>3</p>", 5, 3);
  assert.equal(briefSplit.after, null, "short articles must not split for mid-article ads");

  const longSplit = splitEditorialHtmlForMidAd(
    "<p>1</p><p>2</p><p>3</p><p>4</p><p>5</p>",
    5,
    3
  );
  assert.equal(longSplit.before, "<p>1</p><p>2</p><p>3</p>", "long articles split after paragraph 3");
  assert.equal(longSplit.after, "<p>4</p><p>5</p>", "remaining paragraphs preserved cleanly");

  // 1g. Facebook-style Quick Post text + media splitter & inline Read more detection
  const quickBrief = splitQuickPostTextAndMedia(
    '<p>تحديث سريع عن الكابتن 🔥</p><img src="/api/media/pitches/1.webp" alt="" />'
  );
  assert.equal(quickBrief.isExpandableText, false, "short quick post must not show Read more");
  assert(!quickBrief.textHtml.includes("<img"), "images must move into mediaHtml below text");
  assert(quickBrief.mediaHtml.includes("<img"), "mediaHtml must preserve quick post image");

  const quickLong = splitQuickPostTextAndMedia(
    `<p>${"تفاصيل طويلة جداً عن الجولة القادمة واللاعبين المرشحين ".repeat(6)}</p><div data-image-pair="true"><img src="/api/media/pitches/a.webp" /><img src="/api/media/pitches/b.webp" /></div>`
  );
  assert.equal(quickLong.isExpandableText, true, "long quick post must trigger inline Read more");
  assert(
    quickLong.mediaHtml.includes('data-image-pair="true"'),
    "mediaHtml must preserve 2-up pitch pairs cleanly below clamped text"
  );

  // 1h. Inline FPL player card sanitization, media-only extractor, and FPL auto-translator preservation
  const playerCardHtml = `<p>اختيار ممتاز قبل الديدلاين</p><div data-player-card="true" data-player-id="328"></div><img src="/api/media/pitches/1.webp" data-size="md" data-align="center" />`;
  const cleanPlayerCard = sanitizeEditorialHtml(playerCardHtml);
  assert(
    cleanPlayerCard?.includes('data-player-card="true"') &&
      cleanPlayerCard.includes('data-player-id="328"'),
    "inline FPL player card block must survive sanitization"
  );

  const mediaStructure = extractMediaStructureFromHtml(cleanPlayerCard);
  assert(
    mediaStructure.includes('data-player-card="true"') &&
      mediaStructure.includes('src="/api/media/pitches/1.webp"') &&
      !mediaStructure.includes("اختيار ممتاز"),
    "extractMediaStructureFromHtml must copy media & player cards without Arabic text"
  );

  const translatedSample = await translateEditorialArabicToEnglish({
    titleAr: "أفضل كابتن قبل الديدلاين في الجولة 15",
    bodyAr: cleanPlayerCard,
  });
  assert(
    translatedSample.bodyEn.includes('data-player-card="true"') &&
      translatedSample.bodyEn.includes('src="/api/media/pitches/1.webp"') &&
      translatedSample.bodyEn.includes('data-size="md"'),
    "Auto-translated English HTML must preserve 100% of inline player cards, images, and size attributes"
  );

  // 1i. Arab FPL idioms & slang regression check (must never produce literal 'charlatans', 'Malak', 'coaches', or 'this round')
  const idiomSample = await translateEditorialArabicToEnglish({
    titleAr: "",
    bodyAr:
      "<p>0.1% من إجمالي المدربين فعلوا التريبل كابتن على برونو فيرنانديز هذه الجولة، بينهم 226 مدرب عربي بالأول مليون 🇵🇹🤩</p><p>هل أنت أحد الدجالين ملاك برونو🤯🤯!؟</p>",
  });
  const lowerIdiomEn = idiomSample.bodyEn.toLowerCase();
  assert(
    !lowerIdiomEn.includes("charlatan") &&
      !lowerIdiomEn.includes("malak") &&
      !lowerIdiomEn.includes("coaches") &&
      !lowerIdiomEn.includes("this round") &&
      lowerIdiomEn.includes("triple captain") &&
      lowerIdiomEn.includes("bruno"),
    `Arab FPL idiom translation regressed: ${idiomSample.bodyEn}`
  );
  console.log(`translator-idiom OK (${idiomSample.provider}): ${idiomSample.bodyEn}`);

  // 2. Excerpt extraction & Arabic slug romanization
  const autoExcerpt = buildAutoExcerpt(null, clean, 120);
  assert(
    autoExcerpt?.includes("تصريحات أرتيتا"),
    "auto-excerpt should extract clean plain text"
  );

  const arSlug = slugifyEditorialTitle(
    "تسريب عاجل: موقف هالاند قبل الجولة ١٤",
    "leak"
  );
  assert(
    /^[a-z0-9-]+$/.test(arSlug) && arSlug.length >= 5,
    `Arabic title should romanize to clean ASCII slug, got: ${arSlug}`
  );

  // 3. Live DB query verification
  const [
    feed,
    pressFeed,
    clubs,
    bootstrap,
    quickPosts,
    cloudMediaSample,
    neonInlineMediaCount,
    pressHub,
    adminPressBoard,
  ] = await Promise.all([
    queryPublicEditorialFeed(),
    queryPublicPressConferencesFeed(),
    queryEditorialClubsList(),
    getAdminEditorBootstrap(),
    getAdminQuickPostsDashboard(),
    prisma.media.findFirst({
      where: { url: { startsWith: "https://" } },
      select: { key: true, url: true, sizeBytes: true },
    }),
    prisma.media.count({
      where: { data: { not: null } },
    }),
    queryPublicPressConferences(),
    getAdminPressConferencesBoard(),
  ]);

  assert(
    pressHub.gameweekId >= 1 && pressHub.upcomingGameweekId >= 1,
    "Press Conferences hub should resolve a valid gameweek"
  );
  assert(
    adminPressBoard.clubs.length === 20,
    `Admin Press Conferences board should list all 20 clubs, got ${adminPressBoard.clubs.length}`
  );
  const firstClubId = adminPressBoard.clubs[0]?.team.id ?? 1;
  const pressEditorData = await getAdminPressConferenceEditorData(
    adminPressBoard.gameweekId,
    firstClubId
  );
  assert(
    pressEditorData.teamId === firstClubId &&
      pressEditorData.bootstrap.clubs.length === 20,
    "Admin Press Conference editor data should hydrate club & bootstrap"
  );

  assert(
    Array.isArray(quickPosts),
    "Admin quick posts dashboard query should return array"
  );

  assert(
    cloudMediaSample &&
      cloudMediaSample.sizeBytes > 0 &&
      cloudMediaSample.url.startsWith("https://"),
    "Cloudflare R2 media catalog should hold synced HTTPS image rows"
  );
  assert.equal(
    neonInlineMediaCount,
    0,
    "Neon media table must hold zero inline binary image payloads when R2 is active"
  );

  assert(Array.isArray(feed), "Doctor Content feed should return array");
  assert(
    feed.every((item) => item.kind !== "PRESS_CONFERENCE"),
    "Doctor Content feed must only include ARTICLE, LEAK, and TIP"
  );
  assert(
    Array.isArray(pressFeed) &&
      pressFeed.every((item) => item.kind === "PRESS_CONFERENCE"),
    "Press Conferences feed must only include PRESS_CONFERENCE"
  );
  assert.equal(clubs.length, 20, "Premier League clubs list should contain 20 clubs");
  assert(
    bootstrap.players.length > 400 &&
      Array.isArray(bootstrap.players[0]?.nextThreeFixtures) &&
      typeof bootstrap.players[0]?.epNext === "number",
    "admin editor bootstrap should load active PL player pool with Next 3 fixtures & xPts"
  );

  const spotHtml = `<img src="/api/media/players/spot.webp" data-size="md" data-align="center" data-player-spot="true" data-player-spot-config='{"version":1,"playerId":328,"lens":"own_fixture","badge":"captain"}' />`;
  const cleanSpot = sanitizeEditorialHtml(spotHtml);
  assert(
    cleanSpot?.includes('data-player-spot="true"') &&
      cleanSpot.includes("data-player-spot-config="),
    "Spotlight player card attributes must survive sanitization"
  );

  console.log(
    `content-check OK — clubs=${clubs.length}, players=${bootstrap.players.length}, publishedPosts=${feed.length}, defaultGw=${bootstrap.defaultGameweekId}`
  );
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
