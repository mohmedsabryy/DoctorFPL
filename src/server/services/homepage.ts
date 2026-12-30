import "server-only";

import type { Prisma } from "@prisma/client";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  extractMultilineTextFromHtml,
  extractPlainTextFromHtml,
} from "@/lib/content-html";
import type { EditorialCardItem } from "@/lib/content-types";
import {
  resolveExclusiveAvatarKey,
} from "@/lib/exclusive-avatars";
import { resolveExclusiveLiveRanks } from "@/lib/exclusive-live-rank";
import {
  slugFromCategory,
  type ExclusiveCategoryKey,
} from "@/lib/exclusive-teams-types";
import {
  buildFdrMatrixRows,
  resolveUpcomingOpenGameweekId,
} from "@/lib/fdr-model";
import {
  DEFAULT_HOMEPAGE_CONFIG,
  HOMEPAGE_CONFIG_KEY,
  normalizeHomepageConfig,
  type HomeAccentTone,
  type HomeCarouselSlide,
  type HomeClosingShowcasePayload,
  type HomeDataPulsePayload,
  type HomeExclusiveStarItem,
  type HomeExpectedCleanSheetItem,
  type HomeExpectedPlayerItem,
  type HomeFdrSwingClub,
  type HomeFixtureCardItem,
  type HomeHeroStarCutout,
  type HomeInitialPayload,
  type HomeInjuryAlertItem,
  type HomeLineupClubPreview,
  type HomeLiveGlobalSnapshot,
  type HomePlStandingRow,
  type HomePreDeadlineCardRiskItem,
  type HomePreDeadlineInjuryItem,
  type HomePreDeadlinePayload,
  type HomepageConfig,
  type HomepageDataPayload,
  type HomePlannerHighlightPlayer,
  type HomePlayerSpotlightItem,
  type HomePressPreviewItem,
  type HomePriceMoverItem,
  type HomePriceMoverPulseItem,
  type HomeQuickPostItem,
  type HomeSideStoryItem,
} from "@/lib/homepage-config";
import { resolveLiveOverallAverageDisplay } from "@/lib/live-scoring";
import { isDifferentialBadge } from "@/lib/player-badges";
import { MemoryLruCache } from "@/lib/memory-cache";
import type { PlayerBoardItem } from "@/lib/player-types";
import { prisma } from "@/lib/prisma";
import { resolveTelegramChannelJoinUrl } from "@/lib/social-settings";
import { getTelegramBotInfo } from "@/lib/telegram";
import { cachedRead, revalidateTagAllWorkers, TAGS } from "./cache";
import {
  getPublicEditorialFeed,
  queryPublicEditorialFeed,
} from "./content";
import { loadDreamTeamBoard } from "./dream-team";
import {
  getExclusiveCategoryCounts,
  loadExclusiveLivePointsContext,
} from "./exclusive-teams";
import { getExpectedDataDataset } from "./expected-data";
import { getFdrDataset } from "./fdr";
import {
  getGameweekContext,
  listGameweeks,
  listGameweekFixtures,
  resolveDefaultGameweekId,
} from "./fixtures";
import {
  loadInjuriesBoard,
  triggerBackgroundInjuriesRefresh,
} from "./injuries";
import {
  getPublicLineupsByGw,
  queryPublicLineupsByGw,
} from "./lineups";
import { getSmartLiveBundle } from "./live-matchday";
import { buildLiveTickSnapshot } from "./live-rank";
import { getPlayerBoard } from "./players";
import { getPublicPressConferences } from "./press-conferences";
import {
  loadPriceChangesBoard,
  triggerBackgroundPriceChangesRefresh,
} from "./price-changes";
import { getSectionsPreviewData } from "./sections-preview";
import { getSocialSettings } from "./social-settings";

// ---------------------------------------------------------------------------
// Bounded Single-Flight L1 Cache for Public Homepage Payloads
// ---------------------------------------------------------------------------
// Prevents thundering-herd DB/CPU stampedes when hundreds of visitors land on
// `/` simultaneously (e.g. WhatsApp/Telegram launch bursts): concurrent callers
// share one in-flight promise and warm visitors read from RAM in <1ms.

const HOMEPAGE_L1_KEYS = [
  "initial",
  "data-pulse",
  "pre-deadline",
  "closing",
] as const;
type HomepageL1Key = (typeof HOMEPAGE_L1_KEYS)[number];

const homepagePayloadL1 = new MemoryLruCache<unknown>(
  "homepage:payloads:v1",
  8
);
const homepagePayloadInflight = new Map<HomepageL1Key, Promise<unknown>>();

export function clearHomepagePayloadL1(): void {
  for (const key of HOMEPAGE_L1_KEYS) {
    homepagePayloadL1.delete(key);
  }
}

async function withHomepageL1Cache<T>(
  key: HomepageL1Key,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const cached = homepagePayloadL1.get(key) as T | undefined;
  if (cached !== undefined) return cached;

  const inflight = homepagePayloadInflight.get(key) as Promise<T> | undefined;
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const value = await loader();
      homepagePayloadL1.set(key, value, ttlMs);
      return value;
    } finally {
      homepagePayloadInflight.delete(key);
    }
  })();

  homepagePayloadInflight.set(key, task);
  return task;
}

// ---------------------------------------------------------------------------
// SiteSetting Persistence & Caching
// ---------------------------------------------------------------------------

export async function queryHomepageConfig(): Promise<HomepageConfig> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: HOMEPAGE_CONFIG_KEY },
      select: { value: true },
    });
    if (!row) return normalizeHomepageConfig(DEFAULT_HOMEPAGE_CONFIG);
    return normalizeHomepageConfig(row.value);
  } catch (error) {
    console.error("[homepage] queryHomepageConfig failed:", error);
    return normalizeHomepageConfig(DEFAULT_HOMEPAGE_CONFIG);
  }
}

export const getHomepageConfig = cachedRead(
  queryHomepageConfig,
  ["homepage-config-v1"],
  { revalidate: 300, tags: [TAGS.homepage] }
);

export async function saveHomepageConfig(
  input: unknown
): Promise<HomepageConfig> {
  const normalized = normalizeHomepageConfig(input);

  await prisma.siteSetting.upsert({
    where: { key: HOMEPAGE_CONFIG_KEY },
    create: {
      key: HOMEPAGE_CONFIG_KEY,
      value: normalized as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: normalized as unknown as Prisma.InputJsonValue,
    },
    select: { key: true },
  });

  clearHomepagePayloadL1();
  revalidateTagAllWorkers(TAGS.homepage);

  return normalized;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function playerXpts(row: PlayerBoardItem): number {
  const v = row.xPtsBreakdown?.total ?? row.epNext ?? row.form ?? 0;
  return Number.isFinite(v) ? Number(v) : 0;
}

function toPlannerHighlight(row: PlayerBoardItem): HomePlannerHighlightPlayer {
  const nextFix = row.nextFixtures[0] ?? null;
  return {
    id: row.id,
    code: row.code,
    webName: row.webName,
    webNameAr: row.webNameAr,
    teamCode: row.team.code,
    teamShort: row.team.shortName,
    teamShortAr: row.team.shortNameAr,
    positionId: row.position.id,
    positionShort: row.position.shortName,
    nowCost: row.nowCost,
    selectedByPercent: Number(row.selectedByPercent ?? 0),
    gwXpts: Number(playerXpts(row).toFixed(1)),
    form: Number((row.form ?? 0).toFixed(1)),
    nextOpponentShort: nextFix?.opponent.shortName ?? null,
    nextOpponentVenue: nextFix ? (nextFix.isHome ? "H" : "A") : null,
    nextDifficulty: nextFix?.difficulty ?? null,
  };
}

function toPlayerSpotlight(row: PlayerBoardItem): HomePlayerSpotlightItem {
  const nextFix = row.nextFixtures[0] ?? null;
  return {
    id: row.id,
    code: row.code,
    webName: row.webName,
    webNameAr: row.webNameAr,
    teamCode: row.team.code,
    teamShort: row.team.shortName,
    teamShortAr: row.team.shortNameAr,
    positionId: row.position.id,
    positionShort: row.position.shortName,
    nowCost: row.nowCost,
    form: Number((row.form ?? 0).toFixed(1)),
    totalPoints: row.totalPoints,
    gwPoints: row.eventPoints ?? 0,
    gwXpts: Number(playerXpts(row).toFixed(1)),
    nextOpponentShort: nextFix?.opponent.shortName ?? null,
    nextOpponentVenue: nextFix ? (nextFix.isHome ? "H" : "A") : null,
    nextDifficulty: nextFix?.difficulty ?? null,
  };
}

function accentForEditorialKind(kind: EditorialCardItem["kind"]): HomeAccentTone {
  switch (kind) {
    case "LEAK":
      return "danger";
    case "TIP":
      return "gold";
    case "PRESS_CONFERENCE":
      return "sky";
    case "QUICK_POST":
      return "sky";
    default:
      return "pitch";
  }
}

function decodeHtmlEntities(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function trimAtWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen).replace(/\s+\S*$/, "").trim();
  return cut ? `${cut}…` : `${text.slice(0, maxLen).trim()}…`;
}

/**
 * Formats rich HTML press-conference copy into a clean, readable single-block
 * excerpt while preserving natural spacing around line breaks and `•` bullets.
 */
function trimPressExcerpt(
  html: string | null | undefined,
  maxLen = 205
): string | null {
  if (!html) return null;
  const blockSeparated = html.replace(/<\/(li|p|div|h[1-6])>/gi, "\n");
  const raw =
    extractMultilineTextFromHtml(blockSeparated) ||
    extractPlainTextFromHtml(blockSeparated);
  const plain = decodeHtmlEntities(
    raw
      .replace(/\r?\n+/g, " ")
      .replace(/\s*([•●])\s*/g, " $1 ")
      .replace(/:\s*([•●])/g, ": $1")
  )
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return null;
  return trimAtWordBoundary(plain, maxLen);
}

function editorialToSlide(item: EditorialCardItem): HomeCarouselSlide {
  const titleAr =
    decodeHtmlEntities(item.titleAr) ||
    trimAtWordBoundary(decodeHtmlEntities(item.shortTextAr), 96) ||
    trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 96) ||
    decodeHtmlEntities(item.titleEn) ||
    trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 96) ||
    "";
  const titleEn =
    decodeHtmlEntities(item.titleEn) ||
    trimAtWordBoundary(decodeHtmlEntities(item.shortTextEn), 96) ||
    trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 96) ||
    decodeHtmlEntities(item.titleAr) ||
    trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 96) ||
    "";

  const rawSubAr =
    decodeHtmlEntities(item.excerptAr) ||
    trimAtWordBoundary(decodeHtmlEntities(item.shortTextAr), 150) ||
    "";
  const rawSubEn =
    decodeHtmlEntities(item.excerptEn) ||
    trimAtWordBoundary(decodeHtmlEntities(item.shortTextEn), 150) ||
    "";

  const normalizeCompare = (s: string) =>
    s
      .replace(/[^\p{L}\p{N}]+/gu, "")
      .toLowerCase()
      .slice(0, 28);

  const isDupText = (title: string, sub: string) => {
    if (!sub) return true;
    const normT = normalizeCompare(title);
    const normS = normalizeCompare(sub);
    return Boolean(normT) && (normS.startsWith(normT) || normT.startsWith(normS));
  };

  const subtitleAr = isDupText(titleAr, rawSubAr) ? null : rawSubAr;
  const subtitleEn = isDupText(titleEn, rawSubEn) ? null : rawSubEn;
  const imageUrl = item.coverImageUrl || item.heroImageUrl || null;
  const firstPlayer = item.taggedPlayers[0] ?? null;

  return {
    id: `editorial-${item.id}`,
    source: "editorial",
    kind: item.kind,
    credibility: item.credibility,
    isPinned: item.isPinned,
    gameweekId: item.gameweekId,
    badgeAr: null,
    badgeEn: null,
    titleAr,
    titleEn,
    subtitleAr,
    subtitleEn,
    ctaLabelAr: null,
    ctaLabelEn: null,
    href: `/news/${item.slug}`,
    imageUrl,
    accent: accentForEditorialKind(item.kind),
    publishedAt: item.publishedAt,
    reactionsTotal: item.reactions.total,
    team: item.team
      ? {
          code: item.team.code,
          shortName: item.team.shortName,
          nameAr: item.team.nameAr,
          nameEn: item.team.nameEn,
        }
      : null,
    featuredPlayer: firstPlayer
      ? {
          code: firstPlayer.code,
          webName: firstPlayer.webName,
          webNameAr: firstPlayer.webNameAr,
        }
      : null,
  };
}

function buildCarouselSlides(
  config: HomepageConfig,
  editorialFeed: EditorialCardItem[]
): HomeCarouselSlide[] {
  const { carousel } = config;
  const filteredEditorial = carousel.includeQuickPosts
    ? editorialFeed
    : editorialFeed.filter((item) => item.kind !== "QUICK_POST");

  const editorialById = new Map<string, EditorialCardItem>(
    editorialFeed.map((item) => [item.id, item])
  );

  const enabledCustomSlides: HomeCarouselSlide[] = carousel.customSlides
    .filter((s) => s.enabled && (s.titleAr || s.titleEn))
    .map((s) => ({
      id: `custom-${s.id}`,
      source: "custom" as const,
      kind: "CUSTOM" as const,
      credibility: null,
      isPinned: true,
      gameweekId: null,
      badgeAr: s.badgeAr || null,
      badgeEn: s.badgeEn || null,
      titleAr: s.titleAr || s.titleEn,
      titleEn: s.titleEn || s.titleAr,
      subtitleAr: s.subtitleAr || null,
      subtitleEn: s.subtitleEn || null,
      ctaLabelAr: s.ctaLabelAr || null,
      ctaLabelEn: s.ctaLabelEn || null,
      href: s.href,
      imageUrl: s.imageUrl,
      accent: s.accent,
      publishedAt: null,
      reactionsTotal: 0,
      team: null,
      featuredPlayer: null,
    }));

  const pinnedEditorialSlides: HomeCarouselSlide[] = [];
  const usedIds = new Set<string>();
  for (const id of carousel.pinnedArticleIds) {
    const found = editorialById.get(id);
    if (found) {
      usedIds.add(found.id);
      pinnedEditorialSlides.push(editorialToSlide(found));
    }
  }

  const autoEditorialSlides: HomeCarouselSlide[] = [];
  // Prefer items with cover images or pinned first, while preserving freshness
  const sortedAuto = [...filteredEditorial].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    const aImg = a.coverImageUrl || a.heroImageUrl ? 1 : 0;
    const bImg = b.coverImageUrl || b.heroImageUrl ? 1 : 0;
    if (aImg !== bImg) return bImg - aImg;
    const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return bTime - aTime;
  });

  for (const item of sortedAuto) {
    if (usedIds.has(item.id)) continue;
    autoEditorialSlides.push(editorialToSlide(item));
  }

  let combined: HomeCarouselSlide[];
  if (carousel.source === "manual") {
    combined = [...enabledCustomSlides, ...pinnedEditorialSlides];
    if (combined.length === 0) {
      combined = autoEditorialSlides;
    }
  } else if (carousel.source === "hybrid") {
    combined = [
      ...enabledCustomSlides,
      ...pinnedEditorialSlides,
      ...autoEditorialSlides,
    ];
  } else {
    combined = [
      ...enabledCustomSlides,
      ...autoEditorialSlides,
    ];
  }

  return combined.slice(0, carousel.maxSlides);
}

type ExclusiveSpotlightBundle = {
  featured: HomeExclusiveStarItem[];
  byCategory: {
    FOOTBALLERS: HomeExclusiveStarItem[];
    ALL_TIME: HomeExclusiveStarItem[];
    ARAB_CREATORS: HomeExclusiveStarItem[];
    FPL_CREATORS: HomeExclusiveStarItem[];
  };
};

const EMPTY_EXCLUSIVE_BUNDLE: ExclusiveSpotlightBundle = {
  featured: [],
  byCategory: {
    FOOTBALLERS: [],
    ALL_TIME: [],
    ARAB_CREATORS: [],
    FPL_CREATORS: [],
  },
};

const HOMEPAGE_MARQUEE_CLUB_PRIORITY: Record<string, number> = {
  ARS: 1,
  LIV: 2,
  MCI: 3,
  CHE: 4,
  MUN: 5,
  TOT: 6,
  NEW: 7,
  AVL: 8,
  BHA: 9,
  BRE: 10,
  FUL: 11,
  EVE: 12,
};

const CURATED_HOME_FEATURED_SLUGS: readonly string[] = [
  "ben-crellin",
  "lets-talk-fpl",
  "marwan-serry",
  "harvey-barnes",
  "world-no-1",
  "emad-tornado",
  "mohamed-hany",
];

const CURATED_HOME_CATEGORY_SLUGS: Readonly<
  Record<ExclusiveCategoryKey, readonly string[]>
> = {
  ARAB_CREATORS: [
    "emad-tornado",
    "marwan-serry",
    "youssef-osman",
    "dr-mohamed-abdou",
    "ahmed-essam-erza3",
    "tareq-aljalahmah",
    "dr-sameh-fantastic-fantasy",
  ],
  ALL_TIME: [
    "ben-crellin",
    "fabio-borges",
    "tom-dollimore",
    "ahmed-shaheen",
    "jovan-popovic",
    "john-walsh",
  ],
  FOOTBALLERS: [
    "mohamed-hany",
    "harvey-barnes",
    "morgan-rogers",
    "alfie-haaland",
    "tammy-abraham",
    "mcginn",
    "amr-el-solia",
  ],
  FPL_CREATORS: [
    "world-no-1",
    "lets-talk-fpl",
    "fpl-harry",
    "big-man-bakar",
    "fpl-focal",
    "fpl-mate",
  ],
};

async function queryHomepageExclusiveRawStars() {
  return prisma.exclusiveStar.findMany({
    where: { active: true },
    select: {
      slug: true,
      category: true,
      nameAr: true,
      nameEn: true,
      bioAr: true,
      bioEn: true,
      photoUrl: true,
      avatarKey: true,
      clubCode: true,
      allTimeRank: true,
      sortOrder: true,
      privacyShield: true,
      gws: {
        orderBy: { gameweekId: "desc" },
        take: 2,
        select: {
          gameweekId: true,
          gwPoints: true,
          transferCost: true,
          totalPoints: true,
          overallRank: true,
          activeChip: true,
          isFinalized: true,
          picks: true,
        },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

const getHomepageExclusiveRawStars = cachedRead(
  queryHomepageExclusiveRawStars,
  ["homepage-exclusive-raw-stars-v2"],
  { revalidate: 120, tags: [TAGS.exclusiveTeams, TAGS.homepage] }
);

/**
 * Picks spotlight Exclusive Teams stars (curated high-pull Featured 4 +
 * curated Top 4 per category) with ZERO manager-ID exposure.
 */
async function loadHomepageExclusiveSpotlight(
  config: HomepageConfig
): Promise<ExclusiveSpotlightBundle> {
  try {
    const [raw, liveCtx] = await Promise.all([
      getHomepageExclusiveRawStars(),
      loadExclusiveLivePointsContext().catch(() => ({
        currentGwId: null,
        isLiveGw: false,
        liveMap: null,
        liveRankCtx: null,
      })),
    ]);

    if (raw.length === 0) return EMPTY_EXCLUSIVE_BUNDLE;

    const bySlug = new Map(raw.map((r) => [r.slug, r]));

    const computeLiveStarGwPoints = (
      latest: (typeof raw)[number]["gws"][number] | null
    ): { gwPoints: number | null; isLivePoints: boolean } => {
      if (!latest) return { gwPoints: null, isLivePoints: false };

      const useLive =
        liveCtx.isLiveGw &&
        liveCtx.liveMap !== null &&
        liveCtx.currentGwId === latest.gameweekId &&
        !latest.isFinalized;

      if (useLive && Array.isArray(latest.picks) && latest.picks.length > 0) {
        let gross = 0;
        const isBenchBoost = latest.activeChip === "BB";
        for (const item of latest.picks) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const elementId = Number(rec.e);
          const pos = Number(rec.p);
          const multRaw = Number(rec.m);
          if (!Number.isInteger(elementId)) continue;
          const isStarter = Number.isFinite(pos) ? pos <= 11 : true;
          const baseMult = Number.isFinite(multRaw)
            ? multRaw
            : isStarter
              ? 1
              : 0;
          const effMult =
            isBenchBoost && !isStarter ? Math.max(1, baseMult) : baseMult;
          if (effMult <= 0) continue;
          const liveEntry = liveCtx.liveMap!.get(elementId);
          const pts = liveEntry
            ? liveEntry.points
            : typeof rec.pts === "number" && Number.isFinite(rec.pts)
              ? rec.pts
              : 0;
          gross += pts * effMult;
        }
        return { gwPoints: gross, isLivePoints: true };
      }

      return { gwPoints: latest.gwPoints, isLivePoints: false };
    };

    const toDto = (row: (typeof raw)[number]): HomeExclusiveStarItem => {
      const latest = row.gws[0] ?? null;
      const prevGw = row.gws[1] ?? null;
      const cat = row.category as ExclusiveCategoryKey;
      const { gwPoints, isLivePoints } = computeLiveStarGwPoints(latest);
      const liveTotalPoints =
        latest !== null
          ? isLivePoints && gwPoints !== null
            ? prevGw !== null
              ? prevGw.totalPoints + gwPoints - latest.transferCost
              : latest.totalPoints + (gwPoints - latest.gwPoints)
            : latest.totalPoints
          : 0;
      const resolvedRank =
        latest !== null
          ? resolveExclusiveLiveRanks({
              isFinalized: latest.isFinalized,
              useLive: isLivePoints,
              storedGwPoints: latest.gwPoints,
              storedTotalPoints: latest.totalPoints,
              storedOverallRank: latest.overallRank,
              storedGwRank: null,
              liveGwGross: gwPoints ?? latest.gwPoints,
              liveTotalPoints,
              transferCost: latest.transferCost,
              previousOverallRank: prevGw?.overallRank ?? null,
              previousTotalPoints: prevGw?.totalPoints ?? null,
              liveRankCtx: liveCtx.liveRankCtx,
            }).overallRank
          : null;
      return {
        slug: row.slug,
        category: cat,
        categorySlug: slugFromCategory(cat),
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        bioAr: row.bioAr,
        bioEn: row.bioEn,
        photoUrl: row.photoUrl,
        avatarKey: resolveExclusiveAvatarKey(row.avatarKey ?? "", row.slug),
        clubCode: row.clubCode,
        latestGwId: latest?.gameweekId ?? null,
        gwPoints,
        isLivePoints,
        overallRank: row.privacyShield ? null : resolvedRank,
        privacyShield: row.privacyShield,
      };
    };

    const pickForCategory = (cat: ExclusiveCategoryKey): HomeExclusiveStarItem[] => {
      const chosen: (typeof raw)[number][] = [];
      const used = new Set<string>();

      for (const slug of CURATED_HOME_CATEGORY_SLUGS[cat]) {
        const hit = bySlug.get(slug);
        if (hit && hit.category === cat && !used.has(hit.slug)) {
          used.add(hit.slug);
          chosen.push(hit);
          if (chosen.length >= 4) break;
        }
      }

      if (chosen.length < 4) {
        const remaining = raw
          .filter((r) => r.category === cat && !used.has(r.slug))
          .sort((a, b) => {
            if (cat === "ALL_TIME") {
              return (a.allTimeRank ?? 999) - (b.allTimeRank ?? 999);
            }
            const aPhoto = a.photoUrl ? 1 : 0;
            const bPhoto = b.photoUrl ? 1 : 0;
            return bPhoto - aPhoto || a.sortOrder - b.sortOrder;
          });
        for (const r of remaining) {
          used.add(r.slug);
          chosen.push(r);
          if (chosen.length >= 4) break;
        }
      }

      return chosen.slice(0, 4).map(toDto);
    };

    const byCategory = {
      FOOTBALLERS: pickForCategory("FOOTBALLERS"),
      ALL_TIME: pickForCategory("ALL_TIME"),
      ARAB_CREATORS: pickForCategory("ARAB_CREATORS"),
      FPL_CREATORS: pickForCategory("FPL_CREATORS"),
    };

    let featured: HomeExclusiveStarItem[] = [];

    if (
      config.insider.exclusiveMode === "manual" &&
      config.insider.pinnedExclusiveSlugs.length > 0
    ) {
      featured = config.insider.pinnedExclusiveSlugs
        .map((s) => bySlug.get(s))
        .filter((r): r is (typeof raw)[number] => Boolean(r))
        .map(toDto)
        .slice(0, 4);
    } else if (config.insider.exclusiveMode === "top_gw") {
      featured = [...raw]
        .sort((a, b) => (b.gws[0]?.gwPoints ?? -1) - (a.gws[0]?.gwPoints ?? -1))
        .slice(0, 4)
        .map(toDto);
    }

    if (featured.length === 0) {
      const used = new Set<string>();
      for (const slug of CURATED_HOME_FEATURED_SLUGS) {
        const hit = bySlug.get(slug);
        if (hit && !used.has(hit.slug)) {
          used.add(hit.slug);
          featured.push(toDto(hit));
          if (featured.length >= 4) break;
        }
      }
      if (featured.length < 4) {
        const fallbackOrder: ExclusiveCategoryKey[] = [
          "FPL_CREATORS",
          "ARAB_CREATORS",
          "FOOTBALLERS",
          "ALL_TIME",
        ];
        for (const cat of fallbackOrder) {
          for (const star of byCategory[cat]) {
            if (used.has(star.slug)) continue;
            used.add(star.slug);
            featured.push(star);
            if (featured.length >= 4) break;
          }
          if (featured.length >= 4) break;
        }
      }
    }

    return { featured: featured.slice(0, 4), byCategory };
  } catch (error) {
    console.error("[homepage] loadHomepageExclusiveSpotlight failed:", error);
    return EMPTY_EXCLUSIVE_BUNDLE;
  }
}

/**
 * Picks a balanced 5-man tactical attack/mid/def showcase (`1 GK, 1 DEF, 2 MID, 1 FWD`)
 * or top-xPts mini XI for the Planner Spotlight card.
 */
function buildPlannerMiniXi(
  players: PlayerBoardItem[],
  mode: "auto_xpts" | "auto_form",
  pinnedCaptainId: number | null
): HomePlannerHighlightPlayer[] {
  const fit = players.filter(
    (p) => p.status === "a" && (p.chanceOfPlaying === null || p.chanceOfPlaying >= 75)
  );
  const scorer = (p: PlayerBoardItem) =>
    mode === "auto_form" ? (p.form ?? 0) : playerXpts(p);

  const byPos = (posId: number, limit: number) =>
    fit
      .filter((p) => p.position.id === posId)
      .sort((a, b) => scorer(b) - scorer(a) || b.totalPoints - a.totalPoints)
      .slice(0, limit);

  const gk = byPos(1, 1);
  const defs = byPos(2, 3);
  const mids = byPos(3, 4);
  const fwds = byPos(4, 3);

  const list = [...gk, ...defs, ...mids, ...fwds].map(toPlannerHighlight);
  if (pinnedCaptainId && !list.some((p) => p.id === pinnedCaptainId)) {
    const pinned = players.find((p) => p.id === pinnedCaptainId);
    if (pinned) {
      const idx = list.findIndex((p) => p.positionId === pinned.position.id);
      if (idx >= 0) list[idx] = toPlannerHighlight(pinned);
    }
  }
  return list;
}

async function loadPlStandings(): Promise<HomePlStandingRow[]> {
  try {
    const [teams, finishedFixtures] = await Promise.all([
      prisma.team.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          nameAr: true,
          shortName: true,
          shortNameAr: true,
        },
      }),
      prisma.fixture.findMany({
        where: {
          finished: true,
          homeScore: { not: null },
          awayScore: { not: null },
        },
        select: {
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
        },
      }),
    ]);

    const table = new Map<
      number,
      {
        teamId: number;
        teamCode: number;
        shortName: string;
        shortNameAr: string | null;
        nameEn: string;
        nameAr: string | null;
        played: number;
        gf: number;
        ga: number;
        points: number;
      }
    >();

    for (const t of teams) {
      table.set(t.id, {
        teamId: t.id,
        teamCode: t.code,
        shortName: t.shortName,
        shortNameAr: t.shortNameAr,
        nameEn: t.name,
        nameAr: t.nameAr,
        played: 0,
        gf: 0,
        ga: 0,
        points: 0,
      });
    }

    for (const fx of finishedFixtures) {
      const hs = fx.homeScore ?? 0;
      const as = fx.awayScore ?? 0;
      const home = table.get(fx.homeTeamId);
      const away = table.get(fx.awayTeamId);
      if (home) {
        home.played += 1;
        home.gf += hs;
        home.ga += as;
        home.points += hs > as ? 3 : hs === as ? 1 : 0;
      }
      if (away) {
        away.played += 1;
        away.gf += as;
        away.ga += hs;
        away.points += as > hs ? 3 : as === hs ? 1 : 0;
      }
    }

    return [...table.values()]
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.gf - b.ga - (a.gf - a.ga) ||
          b.gf - a.gf ||
          a.nameEn.localeCompare(b.nameEn)
      )
      .map((row, idx) => ({
        rank: idx + 1,
        teamId: row.teamId,
        teamCode: row.teamCode,
        shortName: row.shortName,
        shortNameAr: row.shortNameAr,
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        played: row.played,
        goalDiff: row.gf - row.ga,
        points: row.points,
      }));
  } catch (error) {
    console.error("[homepage] loadPlStandings failed:", error);
    return [];
  }
}

/**
 * Lean, high-speed homepage data loader for Sections 1 & 2 only.
 * Runs only the 6 lightweight queries actually displayed above & just below the
 * fold (~300ms vs full multi-engine hydration), keeping TTFB and LCP snappy.
 */
export async function loadHomeInitialPayload(): Promise<HomeInitialPayload> {
  return withHomepageL1Cache("initial", 15_000, async () => {
    const [
      gwListRes,
      editorialRes,
      pressRes,
      fdrRes,
      exclCountsRes,
      sectionsPreviewRes,
      socialRes,
      botInfoRes,
    ] = await Promise.allSettled([
      listGameweeks(),
      getPublicEditorialFeed(),
      getPublicPressConferences(),
      getFdrDataset(),
      getExclusiveCategoryCounts(),
      getSectionsPreviewData(),
      getSocialSettings(),
      getTelegramBotInfo(),
    ]);

  const allGameweeks =
    gwListRes.status === "fulfilled" ? (gwListRes.value.data ?? []) : [];
  const currentGw = allGameweeks.find((g) => g.isCurrent) ?? null;
  const nextGw = allGameweeks.find((g) => g.isNext) ?? null;
  const deadlineGw = nextGw ?? currentGw ?? null;
  // Matchday Fixtures & FDR stay automatically on the active unfinished GW
  // (e.g. GW 17 while matches are live/remaining) and roll to GW 18 once
  // `finished && dataChecked` — identical to `/fixtures`.
  const matchdayGwId =
    resolveDefaultGameweekId(allGameweeks) ??
    currentGw?.id ??
    nextGw?.id ??
    null;
  const upcomingGwId = nextGw?.id ?? matchdayGwId;

  const [gwFixturesRes, liveBundleRes] = matchdayGwId
    ? await Promise.all([
        listGameweekFixtures(matchdayGwId).catch(() => null),
        getSmartLiveBundle(matchdayGwId).catch(() => null),
      ])
    : [null, null];

  const liveFixtureById = new Map(
    (liveBundleRes?.bundle.data?.fixtures ?? []).map((f) => [f.id, f])
  );

  const editorialFeed =
    editorialRes.status === "fulfilled" ? editorialRes.value : [];

  const latestStories: HomeSideStoryItem[] = editorialFeed
    .slice(0, 16)
    .map((item) => {
      const cleanTitleAr =
        decodeHtmlEntities(item.titleAr) ||
        trimAtWordBoundary(decodeHtmlEntities(item.shortTextAr), 92) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 92) ||
        decodeHtmlEntities(item.titleEn) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 92) ||
        "";
      const cleanTitleEn =
        decodeHtmlEntities(item.titleEn) ||
        trimAtWordBoundary(decodeHtmlEntities(item.shortTextEn), 92) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 92) ||
        decodeHtmlEntities(item.titleAr) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 92) ||
        "";
      return {
        id: item.id,
        slug: item.slug,
        kind: item.kind,
        titleAr: cleanTitleAr,
        titleEn: cleanTitleEn,
        excerptAr:
          decodeHtmlEntities(item.excerptAr || item.shortTextAr?.slice(0, 140)) ||
          null,
        excerptEn:
          decodeHtmlEntities(item.excerptEn || item.shortTextEn?.slice(0, 140)) ||
          null,
        imageUrl: item.coverImageUrl || item.heroImageUrl || null,
        teamCode: item.team?.code ?? null,
        teamShort: item.team?.shortName ?? null,
        publishedAt: item.publishedAt,
        readingMinutes: item.readingMinutes,
        reactionsTotal: item.reactions.total,
      };
    });

  const quickPostsRaw = editorialFeed.filter(
    (item) =>
      item.kind === "QUICK_POST" ||
      item.kind === "LEAK" ||
      item.kind === "TIP"
  );
  const quickPostPool =
    quickPostsRaw.length > 0 ? quickPostsRaw : editorialFeed;

  const quickPosts: HomeQuickPostItem[] = quickPostPool
    .slice(0, 6)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      kind:
        item.kind === "QUICK_POST" ||
        item.kind === "LEAK" ||
        item.kind === "TIP"
          ? item.kind
          : "ARTICLE",
      credibility: item.credibility,
      textAr:
        decodeHtmlEntities(item.shortTextAr) ||
        decodeHtmlEntities(item.titleAr) ||
        decodeHtmlEntities(item.excerptAr) ||
        decodeHtmlEntities(item.shortTextEn) ||
        decodeHtmlEntities(item.titleEn) ||
        decodeHtmlEntities(item.excerptEn) ||
        "",
      textEn:
        decodeHtmlEntities(item.shortTextEn) ||
        decodeHtmlEntities(item.titleEn) ||
        decodeHtmlEntities(item.excerptEn) ||
        decodeHtmlEntities(item.shortTextAr) ||
        decodeHtmlEntities(item.titleAr) ||
        decodeHtmlEntities(item.excerptAr) ||
        "",
      imageUrl: item.coverImageUrl || item.heroImageUrl || null,
      publishedAt: item.publishedAt,
      reactionsTotal: item.reactions.total,
      team: item.team
        ? {
            code: item.team.code,
            shortName: item.team.shortName,
            nameAr: item.team.nameAr,
            nameEn: item.team.nameEn,
          }
        : null,
      taggedPlayers: item.taggedPlayers.slice(0, 2).map((p) => ({
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
      })),
    }));

  const pressData = pressRes.status === "fulfilled" ? pressRes.value : null;
  const pressItems: HomePressPreviewItem[] = [...(pressData?.items ?? [])]
    .sort((a, b) => {
      const pa = HOMEPAGE_MARQUEE_CLUB_PRIORITY[a.team.shortName] ?? 99;
      const pb = HOMEPAGE_MARQUEE_CLUB_PRIORITY[b.team.shortName] ?? 99;
      if (pa !== pb) return pa - pb;
      const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tb - ta;
    })
    .slice(0, 8)
    .map((item) => {
      const nextFx = item.fixtures[0] ?? null;
      return {
        id: item.id,
        gameweekId: item.gameweekId,
        teamCode: item.team.code,
        teamShort: item.team.shortName,
        teamNameEn: item.team.nameEn,
        teamNameAr: item.team.nameAr,
        excerptAr: trimPressExcerpt(item.bodyAr),
        excerptEn: trimPressExcerpt(item.bodyEn),
        nextOpponentShort: nextFx?.opponentShort ?? null,
        nextIsHome: nextFx?.isHome ?? true,
        nextDifficulty: nextFx?.difficulty ?? null,
        reactionsTotal: item.reactions.total,
        publishedAt: item.publishedAt,
      };
    });

  let fdrClubs: HomeFdrSwingClub[] = [];
  if (fdrRes.status === "fulfilled" && fdrRes.value.data) {
    const fdrData = fdrRes.value.data;
    const startGw =
      matchdayGwId ?? resolveUpcomingOpenGameweekId(fdrData.gameweeks);
    const endGw = Math.min(38, startGw + 2);
    const windowGameweeks = fdrData.gameweeks.filter(
      (g) => g.id >= startGw && g.id <= endGw
    );
    const matrixRows = buildFdrMatrixRows({
      dataset: fdrData,
      mode: "overall",
      windowGameweeks,
      sort: "easiest",
    });

    fdrClubs = matrixRows.slice(0, 12).map((row) => ({
      teamId: row.team.id,
      code: row.team.code,
      shortName: row.team.shortName,
      shortNameAr: row.team.shortNameAr,
      nameEn: row.team.name,
      nameAr: row.team.nameAr,
      scheduleRank: row.scheduleRank,
      fixtures: row.cells.map((cell) => {
        const first = cell.fixtures[0] ?? null;
        return {
          gw: cell.gameweekId,
          opponentShort: first?.opponent.shortName ?? "BGW",
          isHome: first?.isHome ?? true,
          difficulty: first?.difficulty ?? 5,
          isBlank: cell.kind === "blank",
          isDouble: cell.kind === "double",
        };
      }),
    }));
  }

  const rawGwFixtures = gwFixturesRes?.data ?? [];
  const gwFixtures: HomeFixtureCardItem[] = rawGwFixtures.map((fx) => {
    const liveFx = liveFixtureById.get(fx.id);
    return {
      id: fx.id,
      gameweekId: fx.gameweekId ?? matchdayGwId ?? 1,
      kickoffTime: fx.kickoffTime,
      started: liveFx?.started ?? fx.started ?? false,
      finished: liveFx?.finished ?? fx.finished,
      homeScore: liveFx?.team_h_score ?? fx.homeScore,
      awayScore: liveFx?.team_a_score ?? fx.awayScore,
      homeDifficulty: fx.homeDifficulty,
      awayDifficulty: fx.awayDifficulty,
      home: {
        id: fx.home.id,
        code: fx.home.code,
        shortName: fx.home.shortName,
        shortNameAr: null,
        nameEn: fx.home.name,
      },
      away: {
        id: fx.away.id,
        code: fx.away.code,
        shortName: fx.away.shortName,
        shortNameAr: null,
        nameEn: fx.away.name,
      },
    };
  });

  const socialSettings =
    socialRes.status === "fulfilled" ? socialRes.value : null;
  const botInfo =
    botInfoRes.status === "fulfilled" ? botInfoRes.value : null;
  const telegramChannelArUrl = socialSettings
    ? resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelArUrl,
        socialSettings.telegramChannelArId
      ) || null
    : null;
  const telegramChannelEnUrl = socialSettings
    ? resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelEnUrl,
        socialSettings.telegramChannelEnId
      ) || null
    : null;
  const telegramBotUrl = botInfo?.username
    ? `https://t.me/${botInfo.username}`
    : null;

  const exclusiveCounts =
    exclCountsRes.status === "fulfilled"
      ? exclCountsRes.value
      : { FOOTBALLERS: 0, ALL_TIME: 0, ARAB_CREATORS: 0, FPL_CREATORS: 0 };
  const exclusiveTotal =
    exclusiveCounts.FOOTBALLERS +
    exclusiveCounts.ALL_TIME +
    exclusiveCounts.ARAB_CREATORS +
    exclusiveCounts.FPL_CREATORS;

  // Pick a fresh random trio of 3 distinct-club 2026/27 marquee PL superstars
  // directly from the live DB-backed top stars pool (prioritizing marquee clubs
  // so only the biggest 2026/27 FPL stars appear — never stale retired players).
  const HERO_MARQUEE_CLUBS = new Set([
    "MCI",
    "ARS",
    "LIV",
    "CHE",
    "MUN",
    "NEW",
    "AVL",
    "BHA",
    "TOT",
    "NFO",
  ]);
  const liveFeatured: HomeHeroStarCutout[] =
    sectionsPreviewRes.status === "fulfilled"
      ? sectionsPreviewRes.value.featuredPlayers
      : [];
  const marqueeLive = liveFeatured.filter((p) =>
    HERO_MARQUEE_CLUBS.has(p.teamShort)
  );
  const starPool: HomeHeroStarCutout[] =
    marqueeLive.length >= 6
      ? marqueeLive.slice(0, 10)
      : liveFeatured.length >= 3
        ? liveFeatured.slice(0, 10)
        : [
            { code: 223094, webName: "Haaland", teamShort: "MCI" },
            { code: 494595, webName: "Wirtz", teamShort: "LIV" },
            { code: 226597, webName: "Gabriel", teamShort: "ARS" },
            { code: 141746, webName: "B.Fernandes", teamShort: "MUN" },
            { code: 201666, webName: "Barnes", teamShort: "NEW" },
            { code: 244850, webName: "Rogers", teamShort: "CHE" },
            { code: 517052, webName: "N.Jackson", teamShort: "AVL" },
            {
              code: 465730,
              // i18n-exempt: Premier League player proper name (fallback only, never rendered)
              webName: "De Cuyper",
              teamShort: "BHA",
            },
          ];
  for (let i = 0; i < Math.min(3, starPool.length); i++) {
    const j = i + Math.floor(Math.random() * (starPool.length - i));
    const tmp = starPool[i]!;
    starPool[i] = starPool[j]!;
    starPool[j] = tmp;
  }
  const heroStars = starPool.slice(0, 3);

  return {
    deadlineGw: deadlineGw
      ? { id: deadlineGw.id, deadlineTime: deadlineGw.deadlineTime }
      : null,
    matchdayGwId,
    upcomingGwId,
    exclusiveTotal,
    heroStars,
    gwFixtures,
    latestStories,
    quickPosts,
    pressItems,
    fdrClubs,
    social: {
      telegramChannelArUrl,
      telegramChannelEnUrl,
      telegramBotUrl,
    },
  };
  });
}

/**
 * Streamed Stage-1 lower homepage loader (`Expected Data` + `Price Changes`).
 * Backed 100% by cached services (`getExpectedDataDataset` 300s cache +
 * `loadPriceChangesBoard` L1 RAM / Redis SWR) so it streams with zero Odds API
 * cost and zero TTFB impact on the above-the-fold Hero & Editorial Desk.
 */
export async function loadHomeDataPulsePayload(): Promise<HomeDataPulsePayload> {
  return withHomepageL1Cache("data-pulse", 30_000, async () => {
    const [expectedRes, priceRes, gwListRes] = await Promise.allSettled([
      getExpectedDataDataset(),
      loadPriceChangesBoard(),
      listGameweeks(),
    ]);

  const expectedDataset =
    expectedRes.status === "fulfilled" ? expectedRes.value.data : null;
  const allGameweeks =
    gwListRes.status === "fulfilled" ? (gwListRes.value.data ?? []) : [];
  const activeMatchdayGwId = resolveDefaultGameweekId(allGameweeks);

  // Stay on the active live GW (showing all 10/10 full-GW fixtures across Day 1/2/3)
  // as long as it still has at least one unfinished match, then roll automatically
  // to the next upcoming GW (`defaultGameweekId`) once all matches finish.
  const activeMatchdayOption =
    expectedDataset && activeMatchdayGwId !== null
      ? (expectedDataset.gameweeks.find(
          (g) => g.id === activeMatchdayGwId && g.unfinishedFixtureCount > 0
        ) ?? null)
      : null;
  const expGwId =
    activeMatchdayOption !== null &&
    (expectedDataset?.clubsByGw[activeMatchdayOption.id]?.length ?? 0) > 0
      ? activeMatchdayOption.id
      : (expectedDataset?.defaultGameweekId ?? null);
  const expClubsRaw =
    expectedDataset && expGwId !== null
      ? (expectedDataset.clubsByGw[expGwId] ?? [])
      : [];

  const propsGwId =
    expectedDataset &&
    expGwId !== null &&
    (expectedDataset.playersByGw[expGwId]?.length ?? 0) > 0
      ? expGwId
      : (expectedDataset?.playerPropsGameweekId ?? expGwId);

  const expPlayersRaw =
    expectedDataset && propsGwId !== null
      ? (expectedDataset.playersByGw[propsGwId] ?? [])
      : [];
  const expDiffsRaw =
    expectedDataset && propsGwId !== null
      ? (expectedDataset.differentialsByGw[propsGwId] ?? [])
      : [];

  const cleanSheets: HomeExpectedCleanSheetItem[] = [...expClubsRaw]
    .sort((a, b) => b.cleanSheetProb - a.cleanSheetProb)
    .slice(0, 5)
    .map((c) => {
      const first = c.fixtures[0] ?? null;
      return {
        teamId: c.team.id,
        code: c.team.code,
        shortName: c.team.shortName,
        shortNameAr: c.team.shortNameAr,
        nameEn: c.team.name,
        nameAr: c.team.nameAr,
        cleanSheetPct: Math.round(c.cleanSheetProb * 100),
        expectedGoals: Number(c.expectedGoals.toFixed(2)),
        opponentShort: first?.opponent.shortName ?? null,
        isHome: first?.isHome ?? true,
        difficulty: first?.difficulty ?? null,
        isDouble: c.isDouble,
      };
    });

  const mapExpPlayer = (
    p: (typeof expPlayersRaw)[number]
  ): HomeExpectedPlayerItem => {
    const first = p.fixtures[0] ?? null;
    return {
      playerId: p.playerId,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamCode: p.team.code,
      teamShort: p.team.shortName,
      teamShortAr: p.team.shortNameAr,
      positionId: p.positionId,
      positionShort: p.positionShort,
      nowCost: p.nowCost,
      selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
      goalPct: Math.round(p.anytimeGoalProb * 100),
      xPts: p.xPts !== null ? Number(p.xPts.toFixed(1)) : null,
      opponentShort: first?.opponent.shortName ?? null,
      isHome: first?.isHome ?? true,
      difficulty: first?.difficulty ?? null,
    };
  };

  const topScorers: HomeExpectedPlayerItem[] = [...expPlayersRaw]
    .filter((p) => p.isLikelyStarter && p.anytimeGoalProb > 0)
    .sort(
      (a, b) =>
        b.anytimeGoalProb - a.anytimeGoalProb ||
        (b.xPts ?? 0) - (a.xPts ?? 0)
    )
    .slice(0, 5)
    .map(mapExpPlayer);

  const differentials: HomeExpectedPlayerItem[] = [...expDiffsRaw]
    .slice(0, 5)
    .map(mapExpPlayer);

  const priceResult =
    priceRes.status === "fulfilled" ? priceRes.value : null;
  if (priceResult?.needsRefresh) {
    void triggerBackgroundPriceChangesRefresh().catch(() => {});
  }
  const priceBoard = priceResult?.board ?? null;

  const mapPulseMover = (
    p: NonNullable<typeof priceBoard>["players"][number]
  ): HomePriceMoverPulseItem => ({
    id: p.id,
    code: p.code,
    webName: p.webName,
    webNameAr: p.webNameAr,
    teamCode: p.teamCode,
    teamShort: p.teamShort,
    teamShortAr: p.teamNameAr ? p.teamShort : null,
    positionId: p.positionId,
    positionShort: p.positionShort,
    nowCost: p.nowCost,
    priceChangePercent: Math.round(p.priceChangePercent),
    tonightLikelihood: p.tonightLikelihood,
    selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
    timingBucket: p.timingBucket,
  });

  const risers: HomePriceMoverPulseItem[] = (priceBoard?.players ?? [])
    .filter((p) => p.priceChangePercent > 0 && p.timingBucket !== "locked")
    .sort(
      (a, b) =>
        b.priceChangePercent - a.priceChangePercent ||
        b.hourlyTransferRate - a.hourlyTransferRate
    )
    .slice(0, 5)
    .map(mapPulseMover);

  const fallers: HomePriceMoverPulseItem[] = (priceBoard?.players ?? [])
    .filter((p) => p.priceChangePercent < 0 && p.timingBucket !== "locked")
    .sort(
      (a, b) =>
        a.priceChangePercent - b.priceChangePercent ||
        a.hourlyTransferRate - b.hourlyTransferRate
    )
    .slice(0, 5)
    .map(mapPulseMover);

  return {
    expectedData: {
      gameweekId: expGwId,
      playerPropsGameweekId: propsGwId,
      cleanSheets,
      topScorers,
      differentials,
    },
    priceChanges: {
      nextDeadlineIso: priceBoard?.nextDeadlineIso ?? null,
      likelyRisersCount: priceBoard?.summary.likelyRisersTonight ?? 0,
      likelyFallersCount: priceBoard?.summary.likelyFallersTonight ?? 0,
      risers,
      fallers,
    },
  };
  });
}

const PREDEADLINE_MARQUEE_CLUB_PRIORITY: Record<string, number> = {
  ARS: 1,
  LIV: 2,
  MCI: 3,
  CHE: 4,
  MUN: 5,
  TOT: 6,
  NEW: 7,
  AVL: 8,
  BHA: 9,
  BRE: 10,
  FUL: 11,
  EVE: 12,
};

/**
 * Streamed Stage-2 lower homepage loader (`Predicted Lineups` + `Injuries & Cards`).
 * Backed 100% by cached services (`getPublicLineupsByGw` 60s cache +
 * `loadInjuriesBoard` L1 RAM / Redis SWR) so it streams independently with zero
 * TTFB impact on above-the-fold sections.
 */
export async function loadHomePreDeadlinePayload(): Promise<HomePreDeadlinePayload> {
  return withHomepageL1Cache("pre-deadline", 30_000, async () => {
    const [lineupsRes, injuriesRes] = await Promise.allSettled([
      getPublicLineupsByGw(),
      loadInjuriesBoard(),
    ]);

  let lineupsData =
    lineupsRes.status === "fulfilled" ? lineupsRes.value : null;

  // If the brand-new upcoming GW has no published lineups yet, fall back cleanly
  // to the latest GW that has published club lineups so the pitch stays live.
  if (
    lineupsData &&
    lineupsData.clubLineups.length === 0 &&
    lineupsData.latestWithContentGwId !== null &&
    lineupsData.latestWithContentGwId !== lineupsData.gameweekId
  ) {
    const fallback = await getPublicLineupsByGw(
      lineupsData.latestWithContentGwId
    ).catch(() => null);
    if (fallback && fallback.clubLineups.length > 0) {
      lineupsData = fallback;
    }
  }

  const clubPreviews: HomeLineupClubPreview[] = [
    ...(lineupsData?.clubLineups ?? []),
  ]
    .sort((a, b) => {
      const pa = PREDEADLINE_MARQUEE_CLUB_PRIORITY[a.team.shortName] ?? 99;
      const pb = PREDEADLINE_MARQUEE_CLUB_PRIORITY[b.team.shortName] ?? 99;
      return pa - pb || a.team.shortName.localeCompare(b.team.shortName);
    })
    .slice(0, 12)
    .map((c) => {
      const nextFx = c.fixtures[0] ?? null;
      return {
        teamId: c.team.id,
        teamCode: c.team.code,
        shortName: c.team.shortName,
        nameEn: c.team.nameEn,
        nameAr: c.team.nameAr,
        formation: c.lineup.formation,
        updatedAt: c.lineup.updatedAt,
        nextOpponentShort: nextFx?.opponentShort ?? null,
        nextIsHome: nextFx?.isHome ?? true,
        nextDifficulty: nextFx?.difficulty ?? null,
        starters: c.lineup.players.slice(0, 11).map((s) => ({
          slot: s.slot,
          code: s.player.code,
          webName: s.player.webName,
          webNameAr: s.player.webNameAr,
          status: s.player.status,
          chanceOfPlaying: s.player.chanceOfPlaying,
          startProbability: s.startProbability ?? null,
        })),
      };
    });

  const injuriesResult =
    injuriesRes.status === "fulfilled" ? injuriesRes.value : null;
  if (injuriesResult?.needsRefresh) {
    void triggerBackgroundInjuriesRefresh().catch(() => {});
  }
  const injuriesBoard = injuriesResult?.board ?? null;
  const allInjuryPlayers = injuriesBoard?.players ?? [];

  const flaggedPlayers: HomePreDeadlineInjuryItem[] = allInjuryPlayers
    .filter(
      (p) =>
        !p.isDepartedOrLoaned &&
        (p.category === "injured" ||
          p.category === "doubtful" ||
          p.category === "suspended")
    )
    .sort((a, b) => b.selectedByPercent - a.selectedByPercent)
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamCode: p.teamCode,
      teamShort: p.teamShort,
      nowCost: p.nowCost,
      selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
      status: p.status,
      category: p.category,
      chanceOfPlaying: p.chanceOfPlaying,
      news: p.news,
      newsAr: p.newsAr,
      expectedReturnGw: p.expectedReturnGw,
    }));

  const riskPriority = (tier: HomePreDeadlineCardRiskItem["riskTier"]): number => {
    switch (tier) {
      case "one_away":
        return 0;
      case "suspended":
        return 1;
      case "two_away":
        return 2;
      default:
        return 3;
    }
  };

  const cardRiskPlayers: HomePreDeadlineCardRiskItem[] = allInjuryPlayers
    .filter(
      (p) =>
        !p.isDepartedOrLoaned &&
        (p.riskTier === "one_away" ||
          p.riskTier === "suspended" ||
          p.riskTier === "two_away")
    )
    .sort(
      (a, b) =>
        riskPriority(a.riskTier) - riskPriority(b.riskTier) ||
        b.selectedByPercent - a.selectedByPercent ||
        b.yellowCards - a.yellowCards
    )
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamCode: p.teamCode,
      teamShort: p.teamShort,
      selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
      yellowCards: p.yellowCards,
      redCards: p.redCards,
      activeThreshold: p.activeThreshold,
      cardsRemainingToBan: p.cardsRemainingToBan,
      matchesUntilReset: p.matchesUntilReset,
      nextBanLength: p.nextBanLength,
      riskTier: p.riskTier,
    }));

  return {
    lineups: {
      gameweekId: lineupsData?.gameweekId ?? null,
      publishedCount: lineupsData?.publishedTeamCount ?? clubPreviews.length,
      totalClubs: lineupsData?.totalTeamCount ?? 20,
      clubPreviews,
    },
    injuries: {
      flaggedCount: injuriesBoard?.counts.flaggedCore ?? flaggedPlayers.length,
      oneAwayCount: injuriesBoard?.counts.oneAway ?? 0,
      flaggedPlayers,
      cardRiskPlayers,
    },
  };
  });
}

/**
 * Streamed Stage-3 closing showcase loader (`Exclusive Teams` + `Doctor Studio`).
 * Zero-leak by design: `loadHomepageExclusiveSpotlight` never selects
 * `fplManagerId` and respects `privacyShield` on every star.
 */
export async function loadHomeClosingPayload(): Promise<HomeClosingShowcasePayload> {
  return withHomepageL1Cache("closing", 30_000, async () => {
    const [countsRes, spotlightRes, sectionsRes, gwCtxRes] =
      await Promise.allSettled([
        getExclusiveCategoryCounts(),
        loadHomepageExclusiveSpotlight(DEFAULT_HOMEPAGE_CONFIG),
        getSectionsPreviewData(),
        getGameweekContext(),
      ]);

  const exclusiveCounts =
    countsRes.status === "fulfilled"
      ? countsRes.value
      : { FOOTBALLERS: 0, ALL_TIME: 0, ARAB_CREATORS: 0, FPL_CREATORS: 0 };
  const exclusiveTotal =
    exclusiveCounts.FOOTBALLERS +
    exclusiveCounts.ALL_TIME +
    exclusiveCounts.ARAB_CREATORS +
    exclusiveCounts.FPL_CREATORS;

  const bundle =
    spotlightRes.status === "fulfilled"
      ? spotlightRes.value
      : EMPTY_EXCLUSIVE_BUNDLE;

  const gwContext =
    gwCtxRes.status === "fulfilled" ? gwCtxRes.value.data : null;
  // Exclusive Teams squads unlock ONLY after a GW deadline passes — never show
  // the upcoming un-locked `next` GW! Prefer the stars' own synced `latestGwId`,
  // falling back strictly to `current` (the latest locked/live GW).
  const syncedFromStars =
    bundle.featured.find((s) => s.latestGwId !== null)?.latestGwId ?? null;
  const upcomingGwId = syncedFromStars ?? gwContext?.current?.id ?? null;

  const liveFeatured: HomeHeroStarCutout[] =
    sectionsRes.status === "fulfilled"
      ? sectionsRes.value.featuredPlayers
      : [];
  const studioStars: HomeHeroStarCutout[] =
    liveFeatured.length >= 2
      ? liveFeatured.slice(0, 2)
      : [
          { code: 223094, webName: "Haaland", teamShort: "MCI" },
          { code: 494595, webName: "Wirtz", teamShort: "LIV" },
        ];

  return {
    upcomingGwId,
    exclusiveTotal,
    exclusiveCounts,
    featuredStars: bundle.featured,
    starsByCategory: bundle.byCategory,
    studioStars,
  };
  });
}

// ---------------------------------------------------------------------------
// Main Homepage Aggregator
// ---------------------------------------------------------------------------

export async function loadHomepagePayload(): Promise<HomepageDataPayload> {
  const [
    configRes,
    gwCtxRes,
    boardRes,
    editorialRes,
    expectedRes,
    priceRes,
    dreamTeamRes,
    fdrRes,
    exclCountsRes,
    pressRes,
    injuriesRes,
    socialRes,
    liveTickRes,
    botInfoRes,
    plStandingsRes,
  ] = await Promise.allSettled([
    getHomepageConfig(),
    getGameweekContext(),
    getPlayerBoard(),
    getPublicEditorialFeed(),
    getExpectedDataDataset(),
    loadPriceChangesBoard(),
    loadDreamTeamBoard({ mode: "gw" }),
    getFdrDataset(),
    getExclusiveCategoryCounts(),
    getPublicPressConferences(),
    loadInjuriesBoard(),
    getSocialSettings(),
    buildLiveTickSnapshot(null),
    getTelegramBotInfo(),
    loadPlStandings(),
  ]);

  const config =
    configRes.status === "fulfilled"
      ? configRes.value
      : normalizeHomepageConfig(DEFAULT_HOMEPAGE_CONFIG);

  const gwContext = gwCtxRes.status === "fulfilled" ? gwCtxRes.value.data : null;
  const deadlineGw = gwContext?.next ?? gwContext?.current ?? null;
  const currentGw = gwContext?.current ?? null;
  const activeGwId =
    currentGw && !currentGw.finished
      ? currentGw.id
      : (gwContext?.next?.id ?? currentGw?.id ?? null);
  const upcomingGwId = gwContext?.next?.id ?? activeGwId;

  const [fixturesRes, lineupsRes, exclusiveStarsRes] = await Promise.allSettled([
    activeGwId !== null ? listGameweekFixtures(activeGwId) : Promise.resolve(null),
    queryPublicLineupsByGw(upcomingGwId),
    loadHomepageExclusiveSpotlight(config),
  ]);

  const rawFixtures =
    fixturesRes.status === "fulfilled" ? (fixturesRes.value?.data ?? []) : [];

  const liveMatchesCount = rawFixtures.filter(
    (f) => Boolean(f.started) && !f.finished
  ).length;

  const liveTick =
    liveTickRes.status === "fulfilled" && liveTickRes.value.ok
      ? liveTickRes.value.tick
      : null;

  const isLiveMatchday =
    liveMatchesCount > 0 ||
    Boolean(currentGw && !currentGw.finished && liveTick && !liveTick.allFinished);

  const fixtures: HomeFixtureCardItem[] = rawFixtures
    .slice(0, Math.max(10, config.matchday.maxFixtures))
    .map((f) => ({
      id: f.id,
      gameweekId: activeGwId ?? f.gameweekId ?? 1,
      kickoffTime: f.kickoffTime,
      finished: f.finished,
      started: Boolean(f.started),
      homeScore: f.homeScore,
      awayScore: f.awayScore,
      homeDifficulty: f.homeDifficulty,
      awayDifficulty: f.awayDifficulty,
      home: {
        code: f.home.code,
        shortName: f.home.shortName,
        shortNameAr: null,
        nameEn: f.home.name,
      },
      away: {
        code: f.away.code,
        shortName: f.away.shortName,
        shortNameAr: null,
        nameEn: f.away.name,
      },
    }));

  // Live global summary
  let liveGlobal: HomeLiveGlobalSnapshot | null = null;
  if (liveTick) {
    const anyFixtureStarted = liveTick.fixtures.some(
      (f) => f.started || f.finished
    );
    const anyMatchInPlay = liveTick.fixtures.some(
      (f) => f.started && !f.finished
    );
    const anyProvisionalBonusInGw =
      anyFixtureStarted && !liveTick.allBonusConfirmed;
    const resolvedAvg = resolveLiveOverallAverageDisplay({
      anyFixtureStarted,
      allFinished: liveTick.allFinished,
      allBonusConfirmed: liveTick.allBonusConfirmed,
      anyMatchInPlay,
      anyProvisionalBonusInGw,
      officialGwFinalized: Boolean(liveTick.officialGwFinalized),
      officialTableHasAutoSubs: liveTick.officialTableHasAutoSubs,
      officialAverageGross: liveTick.overallAverageGross,
      preSubsOverallAvgGross: liveTick.preSubsOverallAvgGross,
      postSubsOverallAvgGross: liveTick.postSubsOverallAvgGross,
      overallAverageNet: liveTick.overallAverageNet,
    });
    liveGlobal = {
      gw: liveTick.gw,
      isLiveMatchday,
      allFinished: liveTick.allFinished,
      overallAverage: resolvedAvg.displayOverallAverage,
      top10kAverage: Number.isFinite(liveTick.top10kAverageNet)
        ? Number(liveTick.top10kAverageNet.toFixed(1))
        : null,
      eliteAverage: Number.isFinite(liveTick.eliteAverageNet)
        ? Number(liveTick.eliteAverageNet.toFixed(1))
        : null,
      totalManagers: liveTick.totalManagers,
      liveMatchesCount,
    };
  }

  // Editorial carousel + side stories + auto ticker
  const editorialFeed =
    editorialRes.status === "fulfilled" ? editorialRes.value : [];
  const carouselSlides = buildCarouselSlides(config, editorialFeed);

  const latestStories: HomeSideStoryItem[] = editorialFeed
    .slice(0, 16)
    .map((item) => {
      const cleanTitleAr =
        decodeHtmlEntities(item.titleAr) ||
        trimAtWordBoundary(decodeHtmlEntities(item.shortTextAr), 92) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 92) ||
        decodeHtmlEntities(item.titleEn) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 92) ||
        "";
      const cleanTitleEn =
        decodeHtmlEntities(item.titleEn) ||
        trimAtWordBoundary(decodeHtmlEntities(item.shortTextEn), 92) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptEn), 92) ||
        decodeHtmlEntities(item.titleAr) ||
        trimAtWordBoundary(decodeHtmlEntities(item.excerptAr), 92) ||
        "";
      return {
        id: item.id,
        slug: item.slug,
        kind: item.kind,
        titleAr: cleanTitleAr,
        titleEn: cleanTitleEn,
        excerptAr:
          decodeHtmlEntities(item.excerptAr || item.shortTextAr?.slice(0, 140)) ||
          null,
        excerptEn:
          decodeHtmlEntities(item.excerptEn || item.shortTextEn?.slice(0, 140)) ||
          null,
        imageUrl: item.coverImageUrl || item.heroImageUrl || null,
        teamCode: item.team?.code ?? null,
        teamShort: item.team?.shortName ?? null,
        publishedAt: item.publishedAt,
        readingMinutes: item.readingMinutes,
        reactionsTotal: item.reactions.total,
      };
    });

  const quickPostsRaw = editorialFeed.filter(
    (item) =>
      item.kind === "QUICK_POST" ||
      item.kind === "LEAK" ||
      item.kind === "TIP"
  );
  const quickPostPool =
    quickPostsRaw.length > 0 ? quickPostsRaw : editorialFeed;

  const quickPosts: HomeQuickPostItem[] = quickPostPool
    .slice(0, 6)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      kind:
        item.kind === "QUICK_POST" ||
        item.kind === "LEAK" ||
        item.kind === "TIP"
          ? item.kind
          : "ARTICLE",
      credibility: item.credibility,
      textAr:
        decodeHtmlEntities(item.shortTextAr) ||
        decodeHtmlEntities(item.titleAr) ||
        decodeHtmlEntities(item.excerptAr) ||
        decodeHtmlEntities(item.shortTextEn) ||
        decodeHtmlEntities(item.titleEn) ||
        decodeHtmlEntities(item.excerptEn) ||
        "",
      textEn:
        decodeHtmlEntities(item.shortTextEn) ||
        decodeHtmlEntities(item.titleEn) ||
        decodeHtmlEntities(item.excerptEn) ||
        decodeHtmlEntities(item.shortTextAr) ||
        decodeHtmlEntities(item.titleAr) ||
        decodeHtmlEntities(item.excerptAr) ||
        "",
      imageUrl: item.coverImageUrl || item.heroImageUrl || null,
      publishedAt: item.publishedAt,
      reactionsTotal: item.reactions.total,
      team: item.team
        ? {
            code: item.team.code,
            shortName: item.team.shortName,
            nameAr: item.team.nameAr,
            nameEn: item.team.nameEn,
          }
        : null,
      taggedPlayers: item.taggedPlayers.slice(0, 2).map((p) => ({
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: p.webNameAr,
      })),
    }));

  let autoTicker: HomepageDataPayload["autoTicker"] = null;
  const deadlineMs = deadlineGw ? Date.parse(deadlineGw.deadlineTime) - Date.now() : null;
  const breakingLeak = editorialFeed.find(
    (item) => item.kind === "LEAK" || item.isPinned
  );

  const arHomeV2 = getDictionary("ar").home.v2;
  const enHomeV2 = getDictionary("en").home.v2;

  if (liveMatchesCount > 0 && activeGwId !== null) {
    autoTicker = {
      kind: "live",
      textAr: format(arHomeV2.autoTickerLive, { gw: activeGwId }),
      textEn: format(enHomeV2.autoTickerLive, { gw: activeGwId }),
      href: "/live",
      tone: "pitch",
    };
  } else if (deadlineMs !== null && deadlineMs > 0 && deadlineMs <= 24 * 3600 * 1000 && deadlineGw) {
    const hrs = Math.max(1, Math.ceil(deadlineMs / 3600_000));
    autoTicker = {
      kind: "deadline",
      textAr: format(arHomeV2.autoTickerDeadline, {
        hours: hrs,
        gw: deadlineGw.id,
      }),
      textEn: format(enHomeV2.autoTickerDeadline, {
        hours: hrs,
        gw: deadlineGw.id,
      }),
      href: "/planner",
      tone: hrs <= 6 ? "danger" : "gold",
    };
  } else if (breakingLeak) {
    autoTicker = {
      kind: "breaking",
      textAr: breakingLeak.titleAr || breakingLeak.titleEn || "",
      textEn: breakingLeak.titleEn || breakingLeak.titleAr || "",
      href: `/news/${breakingLeak.slug}`,
      tone: breakingLeak.kind === "LEAK" ? "danger" : "sky",
    };
  }

  // Player board -> Planner Spotlight + Hot Form
  const allPlayers = boardRes.status === "fulfilled" ? (boardRes.value.data ?? []) : [];
  const fitPlayers = allPlayers.filter(
    (p) => p.status === "a" && (p.chanceOfPlaying === null || p.chanceOfPlaying >= 75)
  );

  const pinnedCap = config.plannerCard.pinnedCaptainId
    ? allPlayers.find((p) => p.id === config.plannerCard.pinnedCaptainId) ?? null
    : null;
  const autoCap =
    [...fitPlayers].sort(
      (a, b) => playerXpts(b) - playerXpts(a) || b.totalPoints - a.totalPoints
    )[0] ?? null;
  const captainPlayer = pinnedCap ?? autoCap;

  const pinnedDiff = config.plannerCard.pinnedDifferentialId
    ? allPlayers.find((p) => p.id === config.plannerCard.pinnedDifferentialId) ?? null
    : null;
  const autoDiff =
    [...fitPlayers]
      .filter(
        (p) =>
          p.id !== captainPlayer?.id &&
          (p.selectedByPercent ?? 100) <= 10 &&
          (isDifferentialBadge(p) || playerXpts(p) >= 4.2)
      )
      .sort((a, b) => playerXpts(b) - playerXpts(a) || (b.form ?? 0) - (a.form ?? 0))[0] ??
    null;
  const diffPlayer = pinnedDiff ?? autoDiff;

  const topXi = buildPlannerMiniXi(
    allPlayers,
    config.plannerCard.pitchMode,
    captainPlayer?.id ?? null
  );

  const rowsLimit = Math.max(5, config.intelligence.rowsPerCard);

  const hotForm: HomePlayerSpotlightItem[] = [...fitPlayers]
    .filter((p) => (p.form ?? 0) > 0)
    .sort((a, b) => (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints)
    .slice(0, rowsLimit)
    .map(toPlayerSpotlight);

  // Dream Team (keep full XI so the pitch showcase renders a complete formation)
  const dtBoard =
    dreamTeamRes.status === "fulfilled" ? dreamTeamRes.value : null;
  const dreamTeam: HomePlayerSpotlightItem[] = (dtBoard?.players ?? [])
    .slice()
    .sort((a, b) => b.points - a.points)
    .slice(0, 11)
    .map((p) => {
      const boardMatch = allPlayers.find((bp) => bp.id === p.id);
      return {
        id: p.id,
        code: p.code,
        webName: p.webName,
        webNameAr: boardMatch?.webNameAr ?? null,
        teamCode: p.team.code,
        teamShort: p.team.shortName,
        teamShortAr: boardMatch?.team.shortNameAr ?? null,
        positionId: p.positionId,
        positionShort:
          p.positionId === 1
            ? "GKP"
            : p.positionId === 2
              ? "DEF"
              : p.positionId === 3
                ? "MID"
                : "FWD",
        nowCost: p.nowCost,
        form: Number((boardMatch?.form ?? 0).toFixed(1)),
        totalPoints: p.totalSeasonPoints,
        gwPoints: p.points,
        gwXpts: boardMatch ? Number(playerXpts(boardMatch).toFixed(1)) : 0,
        nextOpponentShort: boardMatch?.nextFixtures[0]?.opponent.shortName ?? null,
        nextOpponentVenue: boardMatch?.nextFixtures[0]
          ? boardMatch.nextFixtures[0].isHome
            ? "H"
            : "A"
          : null,
        nextDifficulty: boardMatch?.nextFixtures[0]?.difficulty ?? null,
      };
    });

  // FDR Top 4 Easiest Swing Clubs
  let fdrClubs: HomeFdrSwingClub[] = [];
  if (fdrRes.status === "fulfilled" && fdrRes.value.data) {
    const fdrData = fdrRes.value.data;
    const startGw = resolveUpcomingOpenGameweekId(fdrData.gameweeks);
    const horizonLen = config.matchday.fdrHorizon;
    const endGw = Math.min(38, startGw + horizonLen - 1);
    const windowGameweeks = fdrData.gameweeks.filter(
      (g) => g.id >= startGw && g.id <= endGw
    );

    const matrixRows = buildFdrMatrixRows({
      dataset: fdrData,
      mode: "overall",
      windowGameweeks,
      sort: "easiest",
    });

    fdrClubs = matrixRows.slice(0, 12).map((row) => ({
      teamId: row.team.id,
      code: row.team.code,
      shortName: row.team.shortName,
      shortNameAr: row.team.shortNameAr,
      nameEn: row.team.name,
      nameAr: row.team.nameAr,
      scheduleRank: row.scheduleRank,
      fixtures: row.cells.map((cell) => {
        const first = cell.fixtures[0] ?? null;
        return {
          gw: cell.gameweekId,
          opponentShort: first?.opponent.shortName ?? "BGW",
          isHome: first?.isHome ?? true,
          difficulty: first?.difficulty ?? 5,
          isBlank: cell.kind === "blank",
          isDouble: cell.kind === "double",
        };
      }),
    }));
  }

  // Expected Data (0 Odds API credits — cached snapshot)
  const expectedDataset =
    expectedRes.status === "fulfilled" ? expectedRes.value.data : null;
  const expGwId = expectedDataset?.defaultGameweekId ?? null;
  const expClubsRaw =
    expectedDataset && expGwId !== null
      ? (expectedDataset.clubsByGw[expGwId] ?? [])
      : [];
  const expPlayersRaw =
    expectedDataset && expGwId !== null
      ? (expectedDataset.playersByGw[expGwId] ?? [])
      : [];
  const expDiffsRaw =
    expectedDataset && expGwId !== null
      ? (expectedDataset.differentialsByGw[expGwId] ?? [])
      : [];

  const cleanSheets: HomeExpectedCleanSheetItem[] = [...expClubsRaw]
    .sort((a, b) => b.cleanSheetProb - a.cleanSheetProb)
    .slice(0, rowsLimit)
    .map((c) => {
      const first = c.fixtures[0] ?? null;
      return {
        teamId: c.team.id,
        code: c.team.code,
        shortName: c.team.shortName,
        shortNameAr: c.team.shortNameAr,
        nameEn: c.team.name,
        nameAr: c.team.nameAr,
        cleanSheetPct: Math.round(c.cleanSheetProb * 100),
        expectedGoals: Number(c.expectedGoals.toFixed(2)),
        opponentShort: first?.opponent.shortName ?? null,
        isHome: first?.isHome ?? true,
        difficulty: first?.difficulty ?? null,
        isDouble: c.isDouble,
      };
    });

  const mapExpPlayer = (p: (typeof expPlayersRaw)[number]): HomeExpectedPlayerItem => {
    const first = p.fixtures[0] ?? null;
    return {
      playerId: p.playerId,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamCode: p.team.code,
      teamShort: p.team.shortName,
      teamShortAr: p.team.shortNameAr,
      positionId: p.positionId,
      positionShort: p.positionShort,
      nowCost: p.nowCost,
      selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
      goalPct: Math.round(p.anytimeGoalProb * 100),
      xPts: p.xPts !== null ? Number(p.xPts.toFixed(1)) : null,
      opponentShort: first?.opponent.shortName ?? null,
      isHome: first?.isHome ?? true,
      difficulty: first?.difficulty ?? null,
    };
  };

  const topScorers = [...expPlayersRaw]
    .filter((p) => p.isLikelyStarter)
    .sort((a, b) => b.anytimeGoalProb - a.anytimeGoalProb)
    .slice(0, rowsLimit)
    .map(mapExpPlayer);

  const differentials = [...expDiffsRaw]
    .slice(0, rowsLimit)
    .map(mapExpPlayer);

  // Price Changes Radar
  const priceBoard =
    priceRes.status === "fulfilled" ? priceRes.value.board : null;
  const mapPriceMover = (
    p: NonNullable<typeof priceBoard>["players"][number]
  ): HomePriceMoverItem => ({
    id: p.id,
    code: p.code,
    webName: p.webName,
    webNameAr: p.webNameAr,
    teamCode: p.teamCode,
    teamShort: p.teamShort,
    teamShortAr: p.teamNameAr ? p.teamShort : null,
    positionId: p.positionId,
    positionShort: p.positionShort,
    nowCost: p.nowCost,
    priceChangePercent: Math.round(p.priceChangePercent),
    tonightLikelihood: p.tonightLikelihood,
  });

  const risers: HomePriceMoverItem[] = (priceBoard?.players ?? [])
    .filter((p) => p.priceChangePercent > 0 && p.timingBucket !== "locked")
    .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
    .slice(0, rowsLimit)
    .map(mapPriceMover);

  const fallers: HomePriceMoverItem[] = (priceBoard?.players ?? [])
    .filter((p) => p.priceChangePercent < 0 && p.timingBucket !== "locked")
    .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
    .slice(0, rowsLimit)
    .map(mapPriceMover);

  // Insider Hub (Exclusive Teams + Lineups + Press + Injuries)
  const exclusiveCounts =
    exclCountsRes.status === "fulfilled"
      ? exclCountsRes.value
      : { FOOTBALLERS: 0, ALL_TIME: 0, ARAB_CREATORS: 0, FPL_CREATORS: 0 };
  const exclusiveTotal =
    exclusiveCounts.FOOTBALLERS +
    exclusiveCounts.ALL_TIME +
    exclusiveCounts.ARAB_CREATORS +
    exclusiveCounts.FPL_CREATORS;
  const exclusiveBundle =
    exclusiveStarsRes.status === "fulfilled"
      ? exclusiveStarsRes.value
      : EMPTY_EXCLUSIVE_BUNDLE;
  const exclusiveStars = exclusiveBundle.featured;
  const exclusiveByCategory = exclusiveBundle.byCategory;

  const lineupsData =
    lineupsRes.status === "fulfilled" ? lineupsRes.value : null;
  const publishedLineupClubs = (lineupsData?.clubLineups ?? []).map((c) => ({
    code: c.team.code,
    shortName: c.team.shortName,
  }));

  const MARQUEE_CLUB_PRIORITY: Record<string, number> = {
    ARS: 1,
    LIV: 2,
    MCI: 3,
    CHE: 4,
    MUN: 5,
    TOT: 6,
    NEW: 7,
    AVL: 8,
    BHA: 9,
    BRE: 10,
    FUL: 11,
    EVE: 12,
  };

  const lineupClubPreviews: HomeLineupClubPreview[] = [
    ...(lineupsData?.clubLineups ?? []),
  ]
    .sort((a, b) => {
      const pa = MARQUEE_CLUB_PRIORITY[a.team.shortName] ?? 99;
      const pb = MARQUEE_CLUB_PRIORITY[b.team.shortName] ?? 99;
      return pa - pb || a.team.shortName.localeCompare(b.team.shortName);
    })
    .slice(0, 12)
    .map((c) => {
      const nextFx = c.fixtures[0] ?? null;
      return {
        teamId: c.team.id,
        teamCode: c.team.code,
        shortName: c.team.shortName,
        nameEn: c.team.nameEn,
        nameAr: c.team.nameAr,
        formation: c.lineup.formation,
        updatedAt: c.lineup.updatedAt,
        nextOpponentShort: nextFx?.opponentShort ?? null,
        nextIsHome: nextFx?.isHome ?? true,
        nextDifficulty: nextFx?.difficulty ?? null,
        starters: c.lineup.players.slice(0, 11).map((s) => ({
          slot: s.slot,
          code: s.player.code,
          webName: s.player.webName,
          webNameAr: s.player.webNameAr,
          status: s.player.status,
          chanceOfPlaying: s.player.chanceOfPlaying,
          startProbability: s.startProbability ?? null,
        })),
      };
    });

  const pressData = pressRes.status === "fulfilled" ? pressRes.value : null;
  const pressLatest: HomePressPreviewItem[] = (pressData?.items ?? [])
    .slice(0, 8)
    .map((item) => {
      const nextFx = item.fixtures[0] ?? null;
      return {
        id: item.id,
        gameweekId: item.gameweekId,
        teamCode: item.team.code,
        teamShort: item.team.shortName,
        teamNameEn: item.team.nameEn,
        teamNameAr: item.team.nameAr,
        excerptAr: trimPressExcerpt(item.bodyAr),
        excerptEn: trimPressExcerpt(item.bodyEn),
        nextOpponentShort: nextFx?.opponentShort ?? null,
        nextIsHome: nextFx?.isHome ?? true,
        nextDifficulty: nextFx?.difficulty ?? null,
        reactionsTotal: item.reactions.total,
        publishedAt: item.publishedAt,
      };
    });

  const injuriesBoard =
    injuriesRes.status === "fulfilled" ? injuriesRes.value.board : null;
  const flaggedInjuries = (injuriesBoard?.players ?? []).filter(
    (p) =>
      p.category === "injured" ||
      p.category === "doubtful" ||
      p.category === "suspended"
  );
  const injuryHighlights: HomeInjuryAlertItem[] = [...flaggedInjuries]
    .sort((a, b) => b.selectedByPercent - a.selectedByPercent)
    .slice(0, 6)
    .map((p) => ({
      id: p.id,
      code: p.code,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamCode: p.teamCode,
      teamShort: p.teamShort,
      teamShortAr: null,
      chanceOfPlaying: p.chanceOfPlaying,
      status: p.status,
      selectedByPercent: Number(p.selectedByPercent.toFixed(1)),
      news: p.news,
      newsAr: p.newsAr,
    }));

  // Social / Telegram URLs
  const socialSettings =
    socialRes.status === "fulfilled" ? socialRes.value : null;
  const botInfo = botInfoRes.status === "fulfilled" ? botInfoRes.value : null;
  const telegramChannelArUrl = socialSettings
    ? resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelArUrl,
        socialSettings.telegramChannelArId
      ) || null
    : null;
  const telegramChannelEnUrl = socialSettings
    ? resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelEnUrl,
        socialSettings.telegramChannelEnId
      ) || null
    : null;
  const telegramBotUrl = botInfo?.username
    ? `https://t.me/${botInfo.username}`
    : null;

  const plStandings: HomePlStandingRow[] =
    plStandingsRes.status === "fulfilled" ? plStandingsRes.value : [];

  return {
    config,
    isLiveMatchday,
    deadlineGw: deadlineGw
      ? { id: deadlineGw.id, deadlineTime: deadlineGw.deadlineTime }
      : null,
    activeGwId,
    upcomingGwId,
    carouselSlides,
    latestStories,
    quickPosts,
    plStandings,
    autoTicker,
    liveGlobal,
    plannerHighlight: {
      captain: captainPlayer ? toPlannerHighlight(captainPlayer) : null,
      differential: diffPlayer ? toPlannerHighlight(diffPlayer) : null,
      topXi,
      targetGwId: upcomingGwId,
    },
    fixtures,
    fdrClubs,
    expectedData: {
      gameweekId: expGwId,
      cleanSheets,
      topScorers,
      differentials,
    },
    priceChanges: {
      nextDeadlineIso: priceBoard?.nextDeadlineIso ?? null,
      likelyRisersCount: priceBoard?.summary.likelyRisersTonight ?? 0,
      likelyFallersCount: priceBoard?.summary.likelyFallersTonight ?? 0,
      risers,
      fallers,
    },
    playersRadar: {
      hotForm,
      dreamTeamGwId: dtBoard?.gameweekId ?? null,
      dreamTeam,
    },
    insider: {
      exclusiveTotal,
      exclusiveCounts,
      exclusiveStars,
      exclusiveByCategory,
      lineups: {
        gameweekId: lineupsData?.gameweekId ?? upcomingGwId,
        publishedCount: publishedLineupClubs.length,
        totalClubs: lineupsData?.clubs.length ?? 20,
        clubCodes: publishedLineupClubs.slice(0, 12),
        clubPreviews: lineupClubPreviews,
      },
      press: {
        gameweekId: pressData?.gameweekId ?? upcomingGwId,
        publishedCount: pressData?.items.length ?? 0,
        latest: pressLatest,
      },
      injuries: {
        flaggedCount: flaggedInjuries.length,
        highlights: injuryHighlights,
      },
    },
    social: {
      telegramChannelArUrl,
      telegramChannelEnUrl,
      telegramBotUrl,
    },
  };
}

// ---------------------------------------------------------------------------
// Admin Homepage Studio Data Loader
// ---------------------------------------------------------------------------

export type AdminHomepageEditorBootstrap = {
  config: HomepageConfig;
  articles: Array<{
    id: string;
    slug: string;
    kind: string;
    titleAr: string;
    titleEn: string;
    coverImageUrl: string | null;
    isPinned: boolean;
    publishedAt: string | null;
  }>;
  topPlayers: Array<{
    id: number;
    webName: string;
    webNameAr: string | null;
    teamShort: string;
    positionShort: string;
    gwXpts: number;
    selectedByPercent: number;
  }>;
  exclusiveStars: Array<{
    slug: string;
    nameAr: string;
    nameEn: string;
    category: string;
    photoUrl: string | null;
  }>;
};

export async function getAdminHomepageEditorData(): Promise<AdminHomepageEditorBootstrap> {
  const [config, editorialFeed, boardRes, starsRaw] = await Promise.all([
    queryHomepageConfig(),
    queryPublicEditorialFeed().catch(() => []),
    getPlayerBoard().catch(() => ({ data: [] as PlayerBoardItem[] })),
    prisma.exclusiveStar
      .findMany({
        where: { active: true },
        select: {
          slug: true,
          nameAr: true,
          nameEn: true,
          category: true,
          photoUrl: true,
        },
        orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
        take: 160,
      })
      .catch(() => []),
  ]);

  const articles = editorialFeed.slice(0, 40).map((item) => ({
    id: item.id,
    slug: item.slug,
    kind: item.kind,
    titleAr: item.titleAr || item.shortTextAr?.slice(0, 80) || item.titleEn || item.slug,
    titleEn: item.titleEn || item.shortTextEn?.slice(0, 80) || item.titleAr || item.slug,
    coverImageUrl: item.coverImageUrl || item.heroImageUrl || null,
    isPinned: item.isPinned,
    publishedAt: item.publishedAt,
  }));

  const topPlayers = [...(boardRes.data ?? [])]
    .filter((p) => p.status === "a")
    .sort((a, b) => playerXpts(b) - playerXpts(a) || b.totalPoints - a.totalPoints)
    .slice(0, 60)
    .map((p) => ({
      id: p.id,
      webName: p.webName,
      webNameAr: p.webNameAr,
      teamShort: p.team.shortName,
      positionShort: p.position.shortName,
      gwXpts: Number(playerXpts(p).toFixed(1)),
      selectedByPercent: Number((p.selectedByPercent ?? 0).toFixed(1)),
    }));

  return {
    config,
    articles,
    topPlayers,
    exclusiveStars: starsRaw,
  };
}
