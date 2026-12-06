import type {
  ContentKind,
  ContentStatus,
  LeakCredibility,
  ReactionType,
} from "@prisma/client";
import { localePath } from "@/i18n/config";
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
import { prisma } from "@/lib/prisma";
import {
  escapeTelegramHtml,
  sendTelegramRichNotification,
} from "@/lib/telegram";
import { cachedRead, TAGS } from "./cache";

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
  nextFxMap: Map<number, NextTeamFixtureMeta>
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
  const inlineBodyAr = showFullInFeed ? sanitizeEditorialHtml(row.bodyAr) : null;
  const inlineBodyEn = showFullInFeed ? sanitizeEditorialHtml(row.bodyEn) : null;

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

  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
  ]);
  return rows.map((row) => mapArticleCard(row, reactionsMap, nextFxMap));
}

export const getPublicEditorialFeed = cachedRead(
  queryPublicEditorialFeed,
  ["editorial-doctor-content-v7"],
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

  const [reactionsMap, nextFxMap] = await Promise.all([
    loadReactionCountsForArticles(rows.map((r) => r.id)),
    loadNextFixtureByTeamForArticles(rows),
  ]);
  return rows.map((row) => mapArticleCard(row, reactionsMap, nextFxMap));
}

export const getPublicPressConferencesFeed = cachedRead(
  queryPublicPressConferencesFeed,
  ["editorial-press-conferences-v4"],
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
  formScore: number;
  nextOpponentLabel: string | null;
  nextDifficulty: 1 | 2 | 3 | 4 | 5;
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
  const [teams, gameweeks, players] = await Promise.all([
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
    prisma.player.findMany({
      where: { status: { not: "u" } },
      orderBy: [{ totalPoints: "desc" }, { nowCost: "desc" }],
      select: {
        id: true,
        code: true,
        webName: true,
        webNameAr: true,
        positionId: true,
        nowCost: true,
        totalPoints: true,
        form: true,
        teamId: true,
        position: { select: { shortName: true } },
        team: { select: { code: true, shortName: true } },
      },
    }),
  ]);

  const nextGw =
    gameweeks.find((g) => g.isNext) ??
    gameweeks.find((g) => g.isCurrent && !g.finished) ??
    gameweeks.find((g) => !g.finished) ??
    gameweeks[gameweeks.length - 1] ??
    null;

  const targetGwId = nextGw?.id ?? null;

  const nextFixtureByTeam = new Map<
    number,
    { label: string; difficulty: 1 | 2 | 3 | 4 | 5 }
  >();

  if (targetGwId !== null) {
    const teamShortById = new Map(teams.map((t) => [t.id, t.shortName]));
    const gwFixtures = await prisma.fixture.findMany({
      where: { gameweekId: targetGwId },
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
      if (!nextFixtureByTeam.has(fx.homeTeamId)) {
        nextFixtureByTeam.set(fx.homeTeamId, {
          label: `${awayCode} (H)`,
          difficulty: clampFdr(fx.teamHDifficulty),
        });
      }
      if (!nextFixtureByTeam.has(fx.awayTeamId)) {
        nextFixtureByTeam.set(fx.awayTeamId, {
          label: `${homeCode} (A)`,
          difficulty: clampFdr(fx.teamADifficulty),
        });
      }
    }
  }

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
    players: players.map((p) => {
      const nextFx = nextFixtureByTeam.get(p.teamId);
      return {
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
        positionId: p.positionId,
        positionShort: mapPositionShort(p.positionId, p.position.shortName),
        teamId: p.teamId,
        teamCode: p.team.code,
        teamShort: p.team.shortName,
        nowCost: p.nowCost,
        totalPoints: p.totalPoints,
        formScore: p.form ? Number(p.form) : 0,
        nextOpponentLabel: nextFx?.label ?? null,
        nextDifficulty: nextFx?.difficulty ?? 3,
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
