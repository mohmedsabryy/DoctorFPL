import "server-only";

import { revalidateTag } from "next/cache";
import type { Prisma } from "@prisma/client";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialCardItem } from "@/lib/content-types";
import {
  resolveExclusiveAvatarKey,
} from "@/lib/exclusive-avatars";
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
  type HomeExclusiveStarItem,
  type HomeExpectedCleanSheetItem,
  type HomeExpectedPlayerItem,
  type HomeFdrSwingClub,
  type HomeFixtureCardItem,
  type HomeInjuryAlertItem,
  type HomeLiveGlobalSnapshot,
  type HomepageConfig,
  type HomepageDataPayload,
  type HomePlannerHighlightPlayer,
  type HomePlayerSpotlightItem,
  type HomePressPreviewItem,
  type HomePriceMoverItem,
} from "@/lib/homepage-config";
import { resolveLiveOverallAverageDisplay } from "@/lib/live-scoring";
import { isDifferentialBadge } from "@/lib/player-badges";
import type { PlayerBoardItem } from "@/lib/player-types";
import { prisma } from "@/lib/prisma";
import { resolveTelegramChannelJoinUrl } from "@/lib/social-settings";
import { getTelegramBotInfo } from "@/lib/telegram";
import { cachedRead, TAGS } from "./cache";
import { queryPublicEditorialFeed } from "./content";
import { loadDreamTeamBoard } from "./dream-team";
import { queryExclusiveCategoryCounts } from "./exclusive-teams";
import { queryExpectedDataDataset } from "./expected-data";
import { queryFdrDataset } from "./fdr";
import { getGameweekContext, listGameweekFixtures } from "./fixtures";
import { loadInjuriesBoard } from "./injuries";
import { queryPublicLineupsByGw } from "./lineups";
import { buildLiveTickSnapshot } from "./live-rank";
import { getPlayerBoard } from "./players";
import { queryPublicPressConferences } from "./press-conferences";
import { loadPriceChangesBoard } from "./price-changes";
import { getSocialSettings } from "./social-settings";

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

  try {
    revalidateTag(TAGS.homepage);
  } catch {
    // Safe outside Next request context.
  }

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

function editorialToSlide(item: EditorialCardItem): HomeCarouselSlide {
  const titleAr =
    item.titleAr?.trim() ||
    item.shortTextAr?.slice(0, 96) ||
    item.titleEn?.trim() ||
    "";
  const titleEn =
    item.titleEn?.trim() ||
    item.shortTextEn?.slice(0, 96) ||
    item.titleAr?.trim() ||
    "";
  const subtitleAr = item.excerptAr?.trim() || item.shortTextAr?.slice(0, 150) || null;
  const subtitleEn = item.excerptEn?.trim() || item.shortTextEn?.slice(0, 150) || null;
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

/**
 * Picks 4 spotlight Exclusive Teams stars with ZERO manager-ID exposure.
 */
async function loadHomepageExclusiveSpotlight(
  config: HomepageConfig
): Promise<HomeExclusiveStarItem[]> {
  try {
    const raw = await prisma.exclusiveStar.findMany({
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
          take: 1,
          select: {
            gwPoints: true,
            overallRank: true,
          },
        },
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });

    if (raw.length === 0) return [];

    const toDto = (row: (typeof raw)[number]): HomeExclusiveStarItem => {
      const latest = row.gws[0] ?? null;
      const cat = row.category as ExclusiveCategoryKey;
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
        gwPoints: latest?.gwPoints ?? null,
        overallRank: row.privacyShield ? null : (latest?.overallRank ?? null),
        privacyShield: row.privacyShield,
      };
    };

    if (
      config.insider.exclusiveMode === "manual" &&
      config.insider.pinnedExclusiveSlugs.length > 0
    ) {
      const bySlug = new Map(raw.map((r) => [r.slug, r]));
      const pinned = config.insider.pinnedExclusiveSlugs
        .map((s) => bySlug.get(s))
        .filter((r): r is (typeof raw)[number] => Boolean(r))
        .map(toDto);
      if (pinned.length > 0) return pinned.slice(0, 4);
    }

    if (config.insider.exclusiveMode === "top_gw") {
      return [...raw]
        .sort((a, b) => (b.gws[0]?.gwPoints ?? -1) - (a.gws[0]?.gwPoints ?? -1))
        .slice(0, 4)
        .map(toDto);
    }

    // Default `auto_mix`: pick top star (preferring real photo) from each of the 4 categories
    const order: ExclusiveCategoryKey[] = [
      "ARAB_CREATORS",
      "ALL_TIME",
      "FOOTBALLERS",
      "FPL_CREATORS",
    ];
    const picked: HomeExclusiveStarItem[] = [];
    const used = new Set<string>();

    for (const cat of order) {
      const candidates = raw.filter((r) => r.category === cat);
      const best =
        candidates.find((c) => Boolean(c.photoUrl)) ?? candidates[0] ?? null;
      if (best) {
        used.add(best.slug);
        picked.push(toDto(best));
      }
    }

    if (picked.length < 4) {
      for (const r of raw) {
        if (used.has(r.slug)) continue;
        used.add(r.slug);
        picked.push(toDto(r));
        if (picked.length >= 4) break;
      }
    }

    return picked.slice(0, 4);
  } catch (error) {
    console.error("[homepage] loadHomepageExclusiveSpotlight failed:", error);
    return [];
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
  ] = await Promise.allSettled([
    getHomepageConfig(),
    getGameweekContext(),
    getPlayerBoard(),
    queryPublicEditorialFeed(),
    queryExpectedDataDataset(),
    loadPriceChangesBoard(),
    loadDreamTeamBoard({ mode: "gw" }),
    queryFdrDataset(),
    queryExclusiveCategoryCounts(),
    queryPublicPressConferences(),
    loadInjuriesBoard(),
    getSocialSettings(),
    buildLiveTickSnapshot(null),
    getTelegramBotInfo(),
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
    .slice(0, config.matchday.maxFixtures)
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
      },
      away: {
        code: f.away.code,
        shortName: f.away.shortName,
        shortNameAr: null,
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

  // Editorial carousel + auto ticker
  const editorialFeed =
    editorialRes.status === "fulfilled" ? editorialRes.value : [];
  const carouselSlides = buildCarouselSlides(config, editorialFeed);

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

  const rowsLimit = config.intelligence.rowsPerCard;

  const hotForm: HomePlayerSpotlightItem[] = [...fitPlayers]
    .filter((p) => (p.form ?? 0) > 0)
    .sort((a, b) => (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints)
    .slice(0, rowsLimit)
    .map(toPlayerSpotlight);

  // Dream Team
  const dtBoard =
    dreamTeamRes.status === "fulfilled" ? dreamTeamRes.value : null;
  const dreamTeam: HomePlayerSpotlightItem[] = (dtBoard?.players ?? [])
    .slice()
    .sort((a, b) => b.points - a.points)
    .slice(0, rowsLimit)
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

    fdrClubs = matrixRows.slice(0, 4).map((row) => ({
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
  const exclusiveStars =
    exclusiveStarsRes.status === "fulfilled" ? exclusiveStarsRes.value : [];

  const lineupsData =
    lineupsRes.status === "fulfilled" ? lineupsRes.value : null;
  const publishedLineupClubs = (lineupsData?.clubLineups ?? []).map((c) => ({
    code: c.team.code,
    shortName: c.team.shortName,
  }));

  const pressData = pressRes.status === "fulfilled" ? pressRes.value : null;
  const pressLatest: HomePressPreviewItem[] = (pressData?.items ?? [])
    .slice(0, 3)
    .map((item) => ({
      id: item.id,
      teamCode: item.team.code,
      teamShort: item.team.shortName,
      teamNameEn: item.team.nameEn,
      teamNameAr: item.team.nameAr,
      publishedAt: item.publishedAt,
    }));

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
    .slice(0, 3)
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

  return {
    config,
    isLiveMatchday,
    deadlineGw: deadlineGw
      ? { id: deadlineGw.id, deadlineTime: deadlineGw.deadlineTime }
      : null,
    activeGwId,
    upcomingGwId,
    carouselSlides,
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
      lineups: {
        gameweekId: lineupsData?.gameweekId ?? upcomingGwId,
        publishedCount: publishedLineupClubs.length,
        totalClubs: lineupsData?.clubs.length ?? 20,
        clubCodes: publishedLineupClubs.slice(0, 6),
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
