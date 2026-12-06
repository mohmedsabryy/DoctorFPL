import type {
  ContentKind,
  ContentStatus,
  LeakCredibility,
  ReactionType,
} from "@prisma/client";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  buildAutoExcerpt,
  classifyShortEditorialPost,
  estimateReadingMinutes,
  extractFirstImageFromHtml,
  extractFirstImageMetaFromHtml,
  extractPlainTextFromHtml,
  normalizeSocialPastedHtml,
  sanitizeEditorialHtml,
} from "@/lib/content-html";
import {
  emptyReactionCounts,
  type EditorialCardItem,
  type EditorialClubBadge,
  type EditorialDetailItem,
  type EditorialKind,
  type EditorialReactionType,
  type EditorialTaggedPlayer,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { normalizeLegacyLocalMediaUrl } from "@/lib/media-storage";
import { getPlayerImage } from "@/lib/player-image";
import { prisma } from "@/lib/prisma";
import { getTeamBadge } from "@/lib/team-badge";
import {
  escapeTelegramHtml,
  sendTelegramRichNotification,
} from "@/lib/telegram";
import { cachedRead, TAGS } from "./cache";
import { getPlayerBoard, queryPlayerBoard } from "./players";

type RawArticleWithRelations = {
  id: string;
  slug: string;
  kind: ContentKind;
  status: ContentStatus;
  credibility: LeakCredibility | null;
  isPinned: boolean;
  showFullInFeed: boolean;
  gameweekId: number | null;
  titleEn: string | null;
  titleAr: string | null;
  excerptEn: string | null;
  excerptAr: string | null;
  bodyEn: string | null;
  bodyAr: string | null;
  coverImageUrl: string | null;
  publishedAt: Date | null;
  telegramNotifiedAt: Date | null;
  updatedAt: Date;
  team: {
    id: number;
    code: number;
    shortName: string;
    name: string;
    nameAr: string | null;
  } | null;
  players: Array<{
    player: {
      id: number;
      code: number;
      webName: string;
      webNameAr: string | null;
      positionId: number;
      nowCost: number;
      totalPoints: number;
      selectedByPercent: unknown;
      teamId: number;
      position: { shortName: string };
      team: { code: number; shortName: string };
    };
  }>;
};

const VALID_REACTIONS_SET = new Set<EditorialReactionType>([
  "LIKE",
  "LOVE",
  "FIRE",
  "HAHA",
  "WOW",
  "SAD",
  "ANGRY",
]);

async function loadReactionCountsForArticles(
  articleIds: string[]
): Promise<Map<string, { total: number; counts: ReactionCountsMap }>> {
  const result = new Map<string, { total: number; counts: ReactionCountsMap }>();
  if (articleIds.length === 0) return result;

  const grouped = await prisma.contentReaction.groupBy({
    by: ["articleId", "type"],
    where: { articleId: { in: articleIds } },
    _count: { _all: true },
  });

  for (const row of grouped) {
    if (!row.articleId) continue;
    const rType = row.type as EditorialReactionType;
    if (!VALID_REACTIONS_SET.has(rType)) continue;
    let entry = result.get(row.articleId);
    if (!entry) {
      entry = { total: 0, counts: emptyReactionCounts() };
      result.set(row.articleId, entry);
    }
    const count = row._count._all;
    entry.counts[rType] = count;
    entry.total += count;
  }

  return result;
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export type InlinePlayerHydrationData = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  teamShort: string;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  nowCost: number;
  totalPoints: number;
  selectedByPercent: number;
  nextLabel: string | null;
  nextDifficulty: 1 | 2 | 3 | 4 | 5;
};

function extractInlinePlayerIdsFromRows(
  rows: Array<{ bodyAr: string | null; bodyEn: string | null }>
): number[] {
  const ids = new Set<number>();
  const re = /data-player-id=["'](\d{1,6})["']/gi;
  for (const r of rows) {
    for (const src of [r.bodyAr, r.bodyEn]) {
      if (!src) continue;
      for (const m of src.matchAll(re)) {
        const parsed = Number.parseInt(m[1] ?? "", 10);
        if (Number.isInteger(parsed) && parsed > 0) ids.add(parsed);
      }
    }
  }
  return [...ids];
}

async function loadInlinePlayerHydrationMap(
  playerIds: number[]
): Promise<Map<number, InlinePlayerHydrationData>> {
  const map = new Map<number, InlinePlayerHydrationData>();
  if (playerIds.length === 0) return map;

  const [players, teams, gameweeks] = await Promise.all([
    prisma.player.findMany({
      where: { id: { in: playerIds } },
      select: {
        id: true,
        code: true,
        webName: true,
        positionId: true,
        nowCost: true,
        totalPoints: true,
        selectedByPercent: true,
        teamId: true,
        position: { select: { shortName: true } },
        team: { select: { code: true, shortName: true } },
      },
    }),
    prisma.team.findMany({ select: { id: true, shortName: true } }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: { id: true, isCurrent: true, isNext: true, finished: true },
    }),
  ]);

  const nextGw =
    gameweeks.find((g) => g.isNext) ??
    gameweeks.find((g) => g.isCurrent && !g.finished) ??
    gameweeks.find((g) => !g.finished) ??
    null;

  const nextFxByTeam = new Map<
    number,
    { label: string; difficulty: 1 | 2 | 3 | 4 | 5 }
  >();
  if (nextGw) {
    const shortById = new Map(teams.map((t) => [t.id, t.shortName]));
    const gwFixtures = await prisma.fixture.findMany({
      where: { gameweekId: nextGw.id },
      orderBy: { kickoffTime: "asc" },
      select: {
        homeTeamId: true,
        awayTeamId: true,
        teamHDifficulty: true,
        teamADifficulty: true,
      },
    });
    for (const fx of gwFixtures) {
      const h = shortById.get(fx.homeTeamId) ?? "";
      const a = shortById.get(fx.awayTeamId) ?? "";
      if (!nextFxByTeam.has(fx.homeTeamId) && a) {
        nextFxByTeam.set(fx.homeTeamId, {
          label: `${a} (H)`,
          difficulty: clampFdr(fx.teamHDifficulty),
        });
      }
      if (!nextFxByTeam.has(fx.awayTeamId) && h) {
        nextFxByTeam.set(fx.awayTeamId, {
          label: `${h} (A)`,
          difficulty: clampFdr(fx.teamADifficulty),
        });
      }
    }
  }

  for (const p of players) {
    const fx = nextFxByTeam.get(p.teamId);
    const rawOwn =
      p.selectedByPercent !== null && p.selectedByPercent !== undefined
        ? Number(p.selectedByPercent)
        : 0;
    map.set(p.id, {
      id: p.id,
      code: p.code,
      webName: p.webName,
      teamCode: p.team.code,
      teamShort: p.team.shortName,
      positionShort: mapPositionShort(p.positionId, p.position.shortName),
      nowCost: p.nowCost,
      totalPoints: p.totalPoints,
      selectedByPercent: Number.isFinite(rawOwn) ? rawOwn : 0,
      nextLabel: fx?.label ?? null,
      nextDifficulty: fx?.difficulty ?? 3,
    });
  }

  return map;
}

export function renderHydratedPlayerCardsInHtml(
  sanitizedHtml: string | null,
  locale: Locale,
  playerMap: Map<number, InlinePlayerHydrationData>
): string | null {
  if (!sanitizedHtml) return null;
  if (!/data-player-card=["']true["']/i.test(sanitizedHtml)) {
    return sanitizedHtml;
  }

  const newsCopy = getDictionary(locale).news;
  const dir = locale === "ar" ? "rtl" : "ltr";

  return sanitizedHtml.replace(
    /<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>/gi,
    (block) => {
      const idMatch = block.match(/\bdata-player-id=["'](\d{1,6})["']/i);
      const pid = idMatch ? Number.parseInt(idMatch[1] ?? "", 10) : 0;
      const p = playerMap.get(pid);
      if (!p) return "";

      const portraitSrc = getPlayerImage(p.code, 110) ?? "";
      const crestSrc = getTeamBadge(p.teamCode) ?? "";
      const href = `${localePath(locale, "/players")}?player=${p.id}`;
      const priceStr = format(newsCopy.playerStripPrice, {
        price: (p.nowCost / 10).toFixed(1),
      });
      const ownStr = format(newsCopy.playerStripOwn, {
        own: p.selectedByPercent.toFixed(1),
      });
      const ptsStr = format(newsCopy.inlinePlayerPtsLabel, {
        pts: p.totalPoints,
      });

      const nextHtml = p.nextLabel
        ? `<span data-inline-fdr="${p.nextDifficulty}" dir="ltr">${escapeAttr(p.nextLabel)}</span>`
        : "";

      return `<a href="${escapeAttr(href)}" dir="${dir}" data-inline-player-banner="true"><span data-ipb-avatar="true">${portraitSrc ? `<img src="${escapeAttr(portraitSrc)}" alt="${escapeAttr(p.webName)}" loading="lazy" decoding="async" />` : ""}${crestSrc ? `<span data-ipb-crest="true"><img src="${escapeAttr(crestSrc)}" alt="${escapeAttr(p.teamShort)}" loading="lazy" decoding="async" /></span>` : ""}</span><span data-ipb-info="true"><span data-ipb-top="true"><strong dir="ltr">${escapeAttr(p.webName)}</strong><span data-ipb-pos="${p.positionShort}" dir="ltr">${p.teamShort} · ${p.positionShort}</span></span><span data-ipb-stats="true"><span data-ipb-price="true" dir="ltr">${escapeAttr(priceStr)}</span><span>·</span><span>${escapeAttr(ownStr)}</span><span>·</span><span>${escapeAttr(ptsStr)}</span></span></span>${nextHtml}</a>`;
    }
  );
}

export async function hydrateEditorialHtmlPair(
  rawAr: string | null,
  rawEn: string | null
): Promise<{ safeBodyAr: string; safeBodyEn: string }> {
  const cleanAr = sanitizeEditorialHtml(rawAr);
  const cleanEn = sanitizeEditorialHtml(rawEn);
  const ids = extractInlinePlayerIdsFromRows([{ bodyAr: cleanAr, bodyEn: cleanEn }]);
  if (ids.length === 0) {
    return { safeBodyAr: cleanAr ?? "", safeBodyEn: cleanEn ?? "" };
  }
  const playerMap = await loadInlinePlayerHydrationMap(ids);
  return {
    safeBodyAr: renderHydratedPlayerCardsInHtml(cleanAr, "ar", playerMap) ?? "",
    safeBodyEn: renderHydratedPlayerCardsInHtml(cleanEn, "en", playerMap) ?? "",
  };
}

type NextTeamFixtureMeta = {
  opponentShort: string;
  venue: "H" | "A";
  label: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
};

async function loadNextFixtureByTeamForArticles(
  rows: RawArticleWithRelations[]
): Promise<Map<number, NextTeamFixtureMeta>> {
  const result = new Map<number, NextTeamFixtureMeta>();
  const hasAnyTaggedPlayer = rows.some((r) => r.players.length > 0);
  if (!hasAnyTaggedPlayer) return result;

  const [teams, gameweeks] = await Promise.all([
    prisma.team.findMany({
      select: { id: true, shortName: true },
    }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: { id: true, isCurrent: true, isNext: true, finished: true },
    }),
  ]);

  const nextGw =
    gameweeks.find((g) => g.isNext) ??
    gameweeks.find((g) => g.isCurrent && !g.finished) ??
    gameweeks.find((g) => !g.finished) ??
    gameweeks[gameweeks.length - 1] ??
    null;

  if (!nextGw) return result;

  const teamShortById = new Map(teams.map((t) => [t.id, t.shortName]));
  const gwFixtures = await prisma.fixture.findMany({
    where: { gameweekId: nextGw.id },
    orderBy: { kickoffTime: "asc" },
    select: {
      homeTeamId: true,
      awayTeamId: true,
      teamHDifficulty: true,
      teamADifficulty: true,
    },
  });

  for (const fx of gwFixtures) {
    const homeCode = teamShortById.get(fx.homeTeamId) ?? "";
    const awayCode = teamShortById.get(fx.awayTeamId) ?? "";
    if (!result.has(fx.homeTeamId) && awayCode) {
      result.set(fx.homeTeamId, {
        opponentShort: awayCode,
        venue: "H",
        label: `${awayCode} (H)`,
        difficulty: clampFdr(fx.teamHDifficulty),
      });
    }
    if (!result.has(fx.awayTeamId) && homeCode) {
      result.set(fx.awayTeamId, {
        opponentShort: homeCode,
        venue: "A",
        label: `${homeCode} (A)`,
        difficulty: clampFdr(fx.teamADifficulty),
      });
    }
  }

  return result;
}

function mapArticleCard(
  row: RawArticleWithRelations,
  reactionsMap: Map<string, { total: number; counts: ReactionCountsMap }>,
  nextFxMap: Map<number, NextTeamFixtureMeta>,
  inlinePlayersMap?: Map<number, InlinePlayerHydrationData>
): EditorialCardItem {
  const hasAr = Boolean(
    row.titleAr?.trim() ||
      extractPlainTextFromHtml(row.bodyAr) ||
      /<img\b/i.test(row.bodyAr ?? "")
  );
  const hasEn = Boolean(
    row.titleEn?.trim() ||
      extractPlainTextFromHtml(row.bodyEn) ||
      /<img\b/i.test(row.bodyEn ?? "")
  );

  const team: EditorialClubBadge | null = row.team
    ? {
        id: row.team.id,
        code: row.team.code,
        shortName: row.team.shortName,
        nameEn: row.team.name,
        nameAr: row.team.nameAr,
      }
    : null;

  const normalizedCover = normalizeLegacyLocalMediaUrl(row.coverImageUrl);
  const firstBodyMeta =
    extractFirstImageMetaFromHtml(row.bodyAr) ??
    extractFirstImageMetaFromHtml(row.bodyEn);
  const heroImageUrl = normalizedCover ?? firstBodyMeta?.url ?? null;
  const isHeroPitchSnapshot = Boolean(
    !normalizedCover && firstBodyMeta?.isPitchSnapshot
  );

  const shortAr = classifyShortEditorialPost(
    row.bodyAr,
    Boolean(normalizedCover)
  );
  const shortEn = classifyShortEditorialPost(
    row.bodyEn,
    Boolean(normalizedCover)
  );

  const showFullInFeed =
    row.kind === "QUICK_POST" || Boolean(row.showFullInFeed);
  const rawCleanAr = showFullInFeed ? sanitizeEditorialHtml(row.bodyAr) : null;
  const rawCleanEn = showFullInFeed ? sanitizeEditorialHtml(row.bodyEn) : null;
  const inlineBodyAr =
    rawCleanAr && inlinePlayersMap
      ? renderHydratedPlayerCardsInHtml(rawCleanAr, "ar", inlinePlayersMap)
      : rawCleanAr;
  const inlineBodyEn =
    rawCleanEn && inlinePlayersMap
      ? renderHydratedPlayerCardsInHtml(rawCleanEn, "en", inlinePlayersMap)
      : rawCleanEn;

  const teaserAr = buildAutoExcerpt(row.excerptAr, row.bodyAr, 190);
  const teaserEn = buildAutoExcerpt(row.excerptEn, row.bodyEn, 190);

  const taggedPlayers: EditorialTaggedPlayer[] = row.players.map(({ player }) => {
    const fx = nextFxMap.get(player.teamId);
    const rawOwn =
      player.selectedByPercent !== null && player.selectedByPercent !== undefined
        ? Number(player.selectedByPercent)
        : 0;
    return {
      id: player.id,
      code: player.code,
      webName: player.webName,
      webNameAr: player.webNameAr,
      teamCode: player.team.code,
      teamShort: player.team.shortName,
      positionShort: mapPositionShort(
        player.positionId,
        player.position.shortName
      ),
      nowCost: player.nowCost,
      totalPoints: player.totalPoints,
      selectedByPercent: Number.isFinite(rawOwn) ? rawOwn : 0,
      nextOpponentShort: fx?.opponentShort ?? null,
      nextOpponentVenue: fx?.venue ?? null,
      nextDifficulty: fx?.difficulty ?? 3,
    };
  });

  const reactionSummary = reactionsMap.get(row.id) ?? {
    total: 0,
    counts: emptyReactionCounts(),
  };

  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind,
    status: row.status,
    credibility: row.credibility,
    isPinned: row.isPinned,
    showFullInFeed,
    gameweekId: row.gameweekId,
    team,
    titleEn: row.titleEn,
    titleAr: row.titleAr,
    excerptEn: teaserEn,
    excerptAr: teaserAr,
    coverImageUrl: normalizedCover,
    heroImageUrl,
    isHeroPitchSnapshot,
    isShortPostAr: shortAr.isShortPost,
    isShortPostEn: shortEn.isShortPost,
    shortTextAr: shortAr.shortText,
    shortTextEn: shortEn.shortText,
    inlineBodyAr,
    inlineBodyEn,
    taggedPlayers,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    readingMinutes: estimateReadingMinutes(row.bodyAr, row.bodyEn),
    hasAr,
    hasEn,
    reactions: reactionSummary,
  };
}

const ARTICLE_SELECT = {
  id: true,
  slug: true,
  kind: true,
  status: true,
  credibility: true,
  isPinned: true,
  showFullInFeed: true,
  gameweekId: true,
  titleEn: true,
  titleAr: true,
  excerptEn: true,
  excerptAr: true,
  bodyEn: true,
  bodyAr: true,
  coverImageUrl: true,
  publishedAt: true,
  telegramNotifiedAt: true,
  updatedAt: true,
  team: {
    select: {
      id: true,
      code: true,
      shortName: true,
      name: true,
      nameAr: true,
    },
  },
  players: {
    select: {
      player: {
        select: {
          id: true,
          code: true,
          webName: true,
          webNameAr: true,
          positionId: true,
          nowCost: true,
          totalPoints: true,
          selectedByPercent: true,
          teamId: true,
          position: { select: { shortName: true } },
          team: { select: { code: true, shortName: true } },
        },
      },
    },
  },
} as const;

export async function queryPublicEditorialFeed(): Promise<EditorialCardItem[]> {
  const rows = await prisma.article.findMany({
    where: {
      status: "PUBLISHED",
      kind: { in: ["QUICK_POST", "ARTICLE", "LEAK", "TIP"] },
    },
    orderBy: [
      { isPinned: "desc" },
      { publishedAt: "desc" },
      { updatedAt: "desc" },
    ],
    take: 80,
    select: ARTICLE_SELECT,
  });

  const inlineIds = extractInlinePlayerIdsFromRows(rows);
  const [reactionsMap, nextFxMap, inlinePlayersMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
    loadInlinePlayerHydrationMap(inlineIds),
  ]);
  return rows.map((row) =>
    mapArticleCard(row, reactionsMap, nextFxMap, inlinePlayersMap)
  );
}

export const getPublicEditorialFeed = cachedRead(
  queryPublicEditorialFeed,
  ["editorial-doctor-content-v8"],
  { revalidate: 60, tags: [TAGS.content] }
);

export async function queryPublicPressConferencesFeed(): Promise<
  EditorialCardItem[]
> {
  const rows = await prisma.article.findMany({
    where: {
      status: "PUBLISHED",
      kind: "PRESS_CONFERENCE",
    },
    orderBy: [
      { isPinned: "desc" },
      { publishedAt: "desc" },
      { updatedAt: "desc" },
    ],
    take: 80,
    select: ARTICLE_SELECT,
  });

  const inlineIds = extractInlinePlayerIdsFromRows(rows);
  const [reactionsMap, nextFxMap, inlinePlayersMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
    loadInlinePlayerHydrationMap(inlineIds),
  ]);
  return rows.map((row) =>
    mapArticleCard(row, reactionsMap, nextFxMap, inlinePlayersMap)
  );
}

export const getPublicPressConferencesFeed = cachedRead(
  queryPublicPressConferencesFeed,
  ["editorial-press-conferences-v5"],
  { revalidate: 60, tags: [TAGS.content] }
);

export async function queryEditorialClubsList(): Promise<EditorialClubBadge[]> {
  const teams = await prisma.team.findMany({
    orderBy: { shortName: "asc" },
    select: {
      id: true,
      code: true,
      shortName: true,
      name: true,
      nameAr: true,
    },
  });

  return teams.map((t) => ({
    id: t.id,
    code: t.code,
    shortName: t.shortName,
    nameEn: t.name,
    nameAr: t.nameAr,
  }));
}

export const getEditorialClubsList = cachedRead(
  queryEditorialClubsList,
  ["editorial-clubs-v1"],
  { revalidate: 3600, tags: [TAGS.bootstrap] }
);

export async function queryPublicEditorialBySlug(
  slug: string
): Promise<{
  post: EditorialDetailItem;
  related: EditorialCardItem[];
} | null> {
  const row = await prisma.article.findFirst({
    where: {
      slug,
      status: "PUBLISHED",
    },
    select: ARTICLE_SELECT,
  });

  if (!row) return null;

  const isPress = row.kind === "PRESS_CONFERENCE";
  const sameBucketRows = await prisma.article.findMany({
    where: {
      status: "PUBLISHED",
      id: { not: row.id },
      kind: isPress
        ? "PRESS_CONFERENCE"
        : { in: ["ARTICLE", "LEAK", "TIP"] },
    },
    orderBy: [
      { isPinned: "desc" },
      { publishedAt: "desc" },
      { updatedAt: "desc" },
    ],
    take: 4,
    select: ARTICLE_SELECT,
  });

  const relatedRows =
    sameBucketRows.length >= 2
      ? sameBucketRows
      : await prisma.article.findMany({
          where: {
            status: "PUBLISHED",
            id: { not: row.id },
            kind: { not: "QUICK_POST" },
          },
          orderBy: [
            { isPinned: "desc" },
            { publishedAt: "desc" },
            { updatedAt: "desc" },
          ],
          take: 4,
          select: ARTICLE_SELECT,
        });

  const allRows = [row, ...relatedRows];
  const allIds = allRows.map((r) => r.id);
  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles(allIds),
    loadNextFixtureByTeamForArticles(allRows),
  ]);

  const baseCard = mapArticleCard(row, reactionsMap, nextFxMap);
  const post: EditorialDetailItem = {
    ...baseCard,
    bodyEn: row.bodyEn ? normalizeSocialPastedHtml(row.bodyEn) : null,
    bodyAr: row.bodyAr ? normalizeSocialPastedHtml(row.bodyAr) : null,
    telegramNotifiedAt: row.telegramNotifiedAt
      ? row.telegramNotifiedAt.toISOString()
      : null,
  };

  const related = relatedRows.map((r) =>
    mapArticleCard(r, reactionsMap, nextFxMap)
  );
  return { post, related };
}

export const getPublicEditorialBySlug = cachedRead(
  queryPublicEditorialBySlug,
  ["editorial-by-slug-v7"],
  { revalidate: 60, tags: [TAGS.content] }
);

export async function getViewerReactionForArticle(
  articleId: string,
  visitorKey: string | null
): Promise<EditorialReactionType | null> {
  if (!visitorKey) return null;
  const hit = await prisma.contentReaction.findUnique({
    where: {
      articleId_visitorKey: {
        articleId,
        visitorKey,
      },
    },
    select: { type: true },
  });
  const t = hit?.type as EditorialReactionType | undefined;
  return t && VALID_REACTIONS_SET.has(t) ? t : null;
}

export async function getLiveArticleReactionSummary(
  articleId: string,
  visitorKey: string | null
): Promise<{
  total: number;
  counts: ReactionCountsMap;
  viewerReaction: EditorialReactionType | null;
}> {
  const [map, viewerReaction] = await Promise.all([
    loadReactionCountsForArticles([articleId]),
    getViewerReactionForArticle(articleId, visitorKey),
  ]);

  const entry = map.get(articleId) ?? {
    total: 0,
    counts: emptyReactionCounts(),
  };

  return {
    total: entry.total,
    counts: entry.counts,
    viewerReaction,
  };
}

export async function getBatchArticleReactionSummaries(
  articleIds: string[],
  visitorKey: string | null
): Promise<
  Record<
    string,
    {
      total: number;
      counts: ReactionCountsMap;
      viewerReaction: EditorialReactionType | null;
    }
  >
> {
  const uniqueIds = [...new Set(articleIds.filter(Boolean))].slice(0, 60);
  if (uniqueIds.length === 0) return {};

  const [countsMap, viewerRows] = await Promise.all([
    loadReactionCountsForArticles(uniqueIds),
    visitorKey
      ? prisma.contentReaction.findMany({
          where: {
            articleId: { in: uniqueIds },
            visitorKey,
          },
          select: { articleId: true, type: true },
        })
      : Promise.resolve([]),
  ]);

  const viewerByArticle = new Map<string, EditorialReactionType>();
  for (const vr of viewerRows) {
    const t = vr.type as EditorialReactionType;
    if (vr.articleId && VALID_REACTIONS_SET.has(t)) {
      viewerByArticle.set(vr.articleId, t);
    }
  }

  const out: Record<
    string,
    {
      total: number;
      counts: ReactionCountsMap;
      viewerReaction: EditorialReactionType | null;
    }
  > = {};

  for (const id of uniqueIds) {
    const entry = countsMap.get(id) ?? {
      total: 0,
      counts: emptyReactionCounts(),
    };
    out[id] = {
      total: entry.total,
      counts: entry.counts,
      viewerReaction: viewerByArticle.get(id) ?? null,
    };
  }

  return out;
}

// ---------------------------------------------------------------------------
// Admin Studio Queries (Live Uncached)
// ---------------------------------------------------------------------------

export async function getAdminPostsDashboard() {
  const rows = await prisma.article.findMany({
    orderBy: [{ updatedAt: "desc" }],
    take: 150,
    select: ARTICLE_SELECT,
  });

  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
  ]);
  const items = rows.map((row) => mapArticleCard(row, reactionsMap, nextFxMap));

  let published = 0;
  let drafts = 0;
  let totalReactions = 0;
  for (const item of items) {
    if (item.status === "PUBLISHED") published += 1;
    else drafts += 1;
    totalReactions += item.reactions.total;
  }

  return {
    kpis: {
      total: items.length,
      published,
      drafts,
      totalReactions,
    },
    items,
  };
}

export async function getAdminQuickPostsDashboard(): Promise<
  EditorialDetailItem[]
> {
  const rows = await prisma.article.findMany({
    where: { kind: "QUICK_POST" },
    orderBy: [{ updatedAt: "desc" }],
    take: 80,
    select: ARTICLE_SELECT,
  });

  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
  ]);

  return rows.map((row) => ({
    ...mapArticleCard(row, reactionsMap, nextFxMap),
    bodyEn: row.bodyEn,
    bodyAr: row.bodyAr,
    telegramNotifiedAt: row.telegramNotifiedAt
      ? row.telegramNotifiedAt.toISOString()
      : null,
  }));
}

export async function getAdminPostById(
  id: string
): Promise<EditorialDetailItem | null> {
  const row = await prisma.article.findUnique({
    where: { id },
    select: ARTICLE_SELECT,
  });
  if (!row) return null;

  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles([row.id]),
    loadNextFixtureByTeamForArticles([row]),
  ]);
  const card = mapArticleCard(row, reactionsMap, nextFxMap);
  return {
    ...card,
    bodyEn: row.bodyEn,
    bodyAr: row.bodyAr,
    telegramNotifiedAt: row.telegramNotifiedAt
      ? row.telegramNotifiedAt.toISOString()
      : null,
  };
}

export type PitchBuilderPlayerOption = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  positionId: number;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  teamId: number;
  teamCode: number;
  teamShort: string;
  nowCost: number;
  totalPoints: number;
  eventPoints: number;
  lastGwId: number | null;
  lastGwOpponentCode: number | null;
  lastGwOpponentLabel: string | null;
  selectedByPercent: number;
  formScore: number;
  epNext: number;
  nextGwId: number | null;
  nextOpponentLabel: string | null;
  nextDifficulty: 1 | 2 | 3 | 4 | 5;
  nextThreeFixtures: Array<{
    gameweekId: number | null;
    label: string;
    difficulty: 1 | 2 | 3 | 4 | 5;
  }>;
};

export type AdminEditorBootstrap = {
  clubs: EditorialClubBadge[];
  gameweeks: Array<{ id: number; isCurrent: boolean; isNext: boolean }>;
  defaultGameweekId: number | null;
  players: PitchBuilderPlayerOption[];
};

function mapPositionShort(
  posId: number,
  rawShort: string
): "GKP" | "DEF" | "MID" | "FWD" {
  if (posId === 1 || rawShort === "GKP" || rawShort === "GK") return "GKP";
  if (posId === 2 || rawShort === "DEF") return "DEF";
  if (posId === 3 || rawShort === "MID") return "MID";
  return "FWD";
}

function clampFdr(val: number | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (val === 1 || val === 2 || val === 3 || val === 4 || val === 5) return val;
  return 3;
}

export async function getAdminEditorBootstrap(): Promise<AdminEditorBootstrap> {
  const [teams, gameweeks, boardRes] = await Promise.all([
    prisma.team.findMany({
      orderBy: { shortName: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    getPlayerBoard().catch(() => queryPlayerBoard()),
  ]);

  const nextGw =
    gameweeks.find((g) => g.isNext) ??
    gameweeks.find((g) => g.isCurrent && !g.finished) ??
    gameweeks.find((g) => !g.finished) ??
    gameweeks[gameweeks.length - 1] ??
    null;

  const lastPlayedGw =
    [...gameweeks].reverse().find((g) => g.isCurrent || g.finished) ?? null;

  const targetGwId = nextGw?.id ?? null;

  const lastGwOpponentByTeam = new Map<
    number,
    { code: number; label: string }
  >();

  if (lastPlayedGw) {
    const teamMetaById = new Map(
      teams.map((t) => [t.id, { code: t.code, shortName: t.shortName }])
    );
    const prevFixtures = await prisma.fixture.findMany({
      where: { gameweekId: lastPlayedGw.id },
      orderBy: { kickoffTime: "asc" },
      select: {
        homeTeamId: true,
        awayTeamId: true,
      },
    });
    for (const fx of prevFixtures) {
      const homeMeta = teamMetaById.get(fx.homeTeamId);
      const awayMeta = teamMetaById.get(fx.awayTeamId);
      if (awayMeta && !lastGwOpponentByTeam.has(fx.homeTeamId)) {
        lastGwOpponentByTeam.set(fx.homeTeamId, {
          code: awayMeta.code,
          label: `${awayMeta.shortName} (H)`,
        });
      }
      if (homeMeta && !lastGwOpponentByTeam.has(fx.awayTeamId)) {
        lastGwOpponentByTeam.set(fx.awayTeamId, {
          code: homeMeta.code,
          label: `${homeMeta.shortName} (A)`,
        });
      }
    }
  }

  const sortedBoard = [...(boardRes.data ?? [])]
    .filter((p) => p.status !== "u")
    .sort((a, b) => b.totalPoints - a.totalPoints || b.nowCost - a.nowCost);

  return {
    clubs: teams.map((t) => ({
      id: t.id,
      code: t.code,
      shortName: t.shortName,
      nameEn: t.name,
      nameAr: t.nameAr,
    })),
    gameweeks: gameweeks.map((g) => ({
      id: g.id,
      isCurrent: g.isCurrent,
      isNext: g.isNext,
    })),
    defaultGameweekId: targetGwId,
    players: sortedBoard.map((p) => {
      const nextThree = p.nextFixtures.slice(0, 3).map((fx) => ({
        gameweekId: fx.gameweekId,
        label: `${fx.opponent.shortName} (${fx.isHome ? "H" : "A"})`,
        difficulty: clampFdr(fx.difficulty),
      }));
      const firstFx = nextThree[0] ?? null;
      const lastOpp = lastGwOpponentByTeam.get(p.team.id) ?? null;
      return {
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
        positionId: p.position.id,
        positionShort: mapPositionShort(p.position.id, p.position.shortName),
        teamId: p.team.id,
        teamCode: p.team.code,
        teamShort: p.team.shortName,
        nowCost: p.nowCost,
        totalPoints: p.totalPoints,
        eventPoints: p.eventPoints ?? 0,
        lastGwId: lastPlayedGw?.id ?? null,
        lastGwOpponentCode: lastOpp?.code ?? null,
        lastGwOpponentLabel: lastOpp?.label ?? null,
        selectedByPercent: p.selectedByPercent ?? 0,
        formScore: p.form ?? 0,
        epNext: typeof p.epNext === "number" && Number.isFinite(p.epNext) ? p.epNext : 0,
        nextGwId: firstFx?.gameweekId ?? targetGwId,
        nextOpponentLabel: firstFx?.label ?? null,
        nextDifficulty: firstFx?.difficulty ?? 3,
        nextThreeFixtures: nextThree,
      };
    }),
  };
}

export async function getAdminStaffMembers() {
  return prisma.user.findMany({
    where: {
      role: { in: ["ADMIN", "EDITOR"] },
    },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      role: true,
      createdAt: true,
    },
  });
}

// ---------------------------------------------------------------------------
// Telegram Broadcast Helper for Editorial Content
// ---------------------------------------------------------------------------

function resolveSiteBaseUrl(): string {
  const pub = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (pub) return pub.replace(/\/+$/, "");
  const authUrl = process.env.BETTER_AUTH_URL?.trim();
  if (authUrl) return authUrl.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export async function dispatchEditorialTelegramNotification(
  articleId: string
): Promise<number> {
  const post = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      id: true,
      slug: true,
      kind: true,
      status: true,
      gameweekId: true,
      coverImageUrl: true,
      titleAr: true,
      titleEn: true,
      excerptAr: true,
      excerptEn: true,
      bodyAr: true,
      bodyEn: true,
      team: {
        select: {
          name: true,
          nameAr: true,
        },
      },
    },
  });

  if (!post || post.status !== "PUBLISHED") return 0;

  const prefFilter =
    post.kind === "LEAK"
      ? { notifyLeak: true }
      : post.kind === "PRESS_CONFERENCE"
        ? { notifyPressConf: true }
        : { notifyArticle: true };

  const links = await prisma.telegramLink.findMany({
    where: {
      active: true,
      user: {
        preferences: prefFilter,
      },
    },
    select: {
      chatId: true,
      userId: true,
      user: {
        select: {
          locale: true,
          preferences: { select: { locale: true } },
        },
      },
    },
  });

  if (links.length === 0) {
    await prisma.article.update({
      where: { id: post.id },
      data: { telegramNotifiedAt: new Date() },
    });
    return 0;
  }

  const baseUrl = resolveSiteBaseUrl();
  const notifyType =
    post.kind === "LEAK"
      ? "LEAK"
      : post.kind === "PRESS_CONFERENCE"
        ? "PRESS_CONFERENCE"
        : "ARTICLE";

  const heroImage =
    normalizeLegacyLocalMediaUrl(post.coverImageUrl) ??
    extractFirstImageFromHtml(post.bodyAr) ??
    extractFirstImageFromHtml(post.bodyEn);

  let delivered = 0;

  for (const sub of links) {
    const targetLocale =
      (sub.user.preferences?.locale ?? sub.user.locale) === "EN" ? "en" : "ar";
    const copy = getDictionary(targetLocale).news.telegramAlert;

    const prefix =
      post.kind === "QUICK_POST"
        ? copy.quickPostPrefix
        : post.kind === "LEAK"
          ? copy.leakPrefix
          : post.kind === "PRESS_CONFERENCE"
            ? copy.pressPrefix
            : post.kind === "TIP"
              ? copy.tipPrefix
              : copy.articlePrefix;

    const clubLabel = post.team
      ? targetLocale === "ar"
        ? post.team.nameAr || post.team.name
        : post.team.name
      : null;

    const gwLabel = post.gameweekId
      ? format(copy.gwTag, { gw: post.gameweekId })
      : null;

    const badgeParts = [prefix, clubLabel, gwLabel].filter(
      (part): part is string => Boolean(part)
    );
    const headerHtml = badgeParts
      .map((part) => `<b>${escapeTelegramHtml(part)}</b>`)
      .join(" • ");

    const headline =
      targetLocale === "en"
        ? post.titleEn?.trim() || post.titleAr?.trim() || ""
        : post.titleAr?.trim() || post.titleEn?.trim() || "";

    const teaser =
      targetLocale === "en"
        ? buildAutoExcerpt(post.excerptEn, post.bodyEn, 210) ||
          buildAutoExcerpt(post.excerptAr, post.bodyAr, 210) ||
          ""
        : buildAutoExcerpt(post.excerptAr, post.bodyAr, 210) ||
          buildAutoExcerpt(post.excerptEn, post.bodyEn, 210) ||
          "";

    const postUrl =
      post.kind === "QUICK_POST"
        ? `${baseUrl}${localePath(targetLocale, "/news")}#${post.slug}`
        : `${baseUrl}${localePath(targetLocale, `/news/${post.slug}`)}`;
    const htmlSections = [
      headerHtml,
      headline ? `<b>${escapeTelegramHtml(headline)}</b>` : "",
      teaser ? escapeTelegramHtml(teaser) : "",
    ].filter(Boolean);

    const ok = await sendTelegramRichNotification({
      chatId: sub.chatId,
      html: htmlSections.join("\n\n"),
      imageUrl: heroImage,
      button: {
        text: copy.openButton,
        url: postUrl,
      },
    });
    if (ok) delivered += 1;

    await prisma.notificationLog.create({
      data: {
        userId: sub.userId,
        type: notifyType,
        payload: { articleId: post.id, slug: post.slug, kind: post.kind },
        sentAt: ok ? new Date() : null,
        status: ok ? "SENT" : "FAILED",
      },
    });
  }

  await prisma.article.update({
    where: { id: post.id },
    data: { telegramNotifiedAt: new Date() },
  });

  return delivered;
}

export function isValidEditorialKind(
  value: string | undefined
): value is EditorialKind {
  return (
    value === "QUICK_POST" ||
    value === "ARTICLE" ||
    value === "LEAK" ||
    value === "PRESS_CONFERENCE" ||
    value === "TIP"
  );
}

export function isValidReactionType(
  value: string | undefined
): value is ReactionType {
  return (
    value === "LIKE" ||
    value === "LOVE" ||
    value === "FIRE" ||
    value === "HAHA" ||
    value === "WOW" ||
    value === "SAD" ||
    value === "ANGRY"
  );
}
