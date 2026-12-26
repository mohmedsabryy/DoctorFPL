/**
 * DoctorFPL Dynamic Homepage Configuration & Serializable Payload DTOs.
 *
 * Stored in `SiteSetting` under key `"homepage_config_v1"`.
 * Strictly JSON-safe and fully normalized so malformed or partial DB rows
 * always fall back gracefully to clean defaults.
 */

import type {
  CardRiskTier,
  InjuryStatusCategory,
} from "./injuries-types";
import type { PriceTimingBucket } from "./price-changes-types";

export const HOMEPAGE_CONFIG_KEY = "homepage_config_v1";

export const HOME_SECTION_IDS = [
  "hero",
  "planner",
  "matchday",
  "intelligence",
  "insider",
  "toolkit",
] as const;

export type HomeSectionId = (typeof HOME_SECTION_IDS)[number];

export type HomeLayoutMode =
  | "auto"
  | "pre_deadline"
  | "live_matchday"
  | "custom";

export type HomeAccentTone = "pitch" | "sky" | "gold" | "danger";

export type HomeSectionItemConfig = {
  id: HomeSectionId;
  enabled: boolean;
};

export type HomeTickerConfig = {
  enabled: boolean;
  mode: "auto" | "custom";
  tone: HomeAccentTone;
  textAr: string;
  textEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  href: string;
};

export type HomeCustomSlide = {
  id: string;
  enabled: boolean;
  badgeAr: string;
  badgeEn: string;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  href: string;
  imageUrl: string | null;
  accent: HomeAccentTone;
};

export type HomeCarouselConfig = {
  source: "auto" | "manual" | "hybrid";
  maxSlides: number;
  autoPlaySeconds: number;
  includeQuickPosts: boolean;
  pinnedArticleIds: string[];
  customSlides: HomeCustomSlide[];
};

export type HomeLiveWidgetConfig = {
  enabled: boolean;
  showGlobalStats: boolean;
  allowQuickLookup: boolean;
};

export type HomePlannerCardConfig = {
  pitchMode: "auto_xpts" | "auto_form";
  pinnedCaptainId: number | null;
  pinnedDifferentialId: number | null;
  badgeAr: string;
  badgeEn: string;
};

export type HomeMatchdayConfig = {
  defaultTab: "fixtures" | "fdr";
  maxFixtures: number;
  fdrHorizon: 3 | 5;
};

export type HomeIntelligenceConfig = {
  defaultExpectedTab: "cleanSheet" | "goalProb" | "differentials";
  defaultPriceTab: "risers" | "fallers";
  defaultPlayersTab: "form" | "dreamTeam";
  rowsPerCard: number;
};

export type HomeInsiderConfig = {
  exclusiveMode: "auto_mix" | "top_gw" | "manual";
  pinnedExclusiveSlugs: string[];
  showLineups: boolean;
  showPress: boolean;
  showInjuries: boolean;
};

export type HomeAskQuickPrompt = {
  id: string;
  labelAr: string;
  labelEn: string;
};

export type HomeToolkitConfig = {
  showStudio: boolean;
  showAsk: boolean;
  showTelegram: boolean;
  askPrompts: HomeAskQuickPrompt[];
};

export type HomepageConfig = {
  mode: HomeLayoutMode;
  sections: HomeSectionItemConfig[];
  ticker: HomeTickerConfig;
  carousel: HomeCarouselConfig;
  liveWidget: HomeLiveWidgetConfig;
  plannerCard: HomePlannerCardConfig;
  matchday: HomeMatchdayConfig;
  intelligence: HomeIntelligenceConfig;
  insider: HomeInsiderConfig;
  toolkit: HomeToolkitConfig;
};

export const DEFAULT_ASK_PROMPTS: readonly HomeAskQuickPrompt[] = [];

export const DEFAULT_HOMEPAGE_CONFIG: HomepageConfig = {
  mode: "auto",
  sections: [
    { id: "hero", enabled: true },
    { id: "planner", enabled: true },
    { id: "matchday", enabled: true },
    { id: "intelligence", enabled: true },
    { id: "insider", enabled: true },
    { id: "toolkit", enabled: true },
  ],
  ticker: {
    enabled: true,
    mode: "auto",
    tone: "pitch",
    textAr: "",
    textEn: "",
    ctaLabelAr: "",
    ctaLabelEn: "",
    href: "/news",
  },
  carousel: {
    source: "auto",
    maxSlides: 5,
    autoPlaySeconds: 6,
    includeQuickPosts: true,
    pinnedArticleIds: [],
    customSlides: [],
  },
  liveWidget: {
    enabled: true,
    showGlobalStats: true,
    allowQuickLookup: true,
  },
  plannerCard: {
    pitchMode: "auto_xpts",
    pinnedCaptainId: null,
    pinnedDifferentialId: null,
    badgeAr: "",
    badgeEn: "",
  },
  matchday: {
    defaultTab: "fixtures",
    maxFixtures: 6,
    fdrHorizon: 5,
  },
  intelligence: {
    defaultExpectedTab: "cleanSheet",
    defaultPriceTab: "risers",
    defaultPlayersTab: "form",
    rowsPerCard: 4,
  },
  insider: {
    exclusiveMode: "auto_mix",
    pinnedExclusiveSlugs: [],
    showLineups: true,
    showPress: true,
    showInjuries: true,
  },
  toolkit: {
    showStudio: true,
    showAsk: true,
    showTelegram: true,
    askPrompts: [...DEFAULT_ASK_PROMPTS],
  },
};

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

function cleanBool(val: unknown, fallback: boolean): boolean {
  return typeof val === "boolean" ? val : fallback;
}

function cleanInt(
  val: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanTone(val: unknown, fallback: HomeAccentTone): HomeAccentTone {
  return val === "pitch" || val === "sky" || val === "gold" || val === "danger"
    ? val
    : fallback;
}

/**
 * Accepts safe internal paths (`/planner`, `/news/slug`) or `https://` URLs.
 * Rejects `javascript:` / `data:` / protocol-relative `//` URLs.
 */
export function normalizeHomeHref(val: unknown, fallback = "/"): string {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed.slice(0, 260);
  }
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed.slice(0, 320);
  }
  return fallback;
}

export function normalizeHomeImageUrl(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed.slice(0, 320);
  }
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed.slice(0, 420);
  }
  return null;
}

export function isHomeSectionId(val: unknown): val is HomeSectionId {
  return (
    typeof val === "string" &&
    (HOME_SECTION_IDS as readonly string[]).includes(val)
  );
}

export function normalizeHomepageConfig(raw: unknown): HomepageConfig {
  const root = asRecord(raw);
  if (!root) {
    return {
      ...DEFAULT_HOMEPAGE_CONFIG,
      sections: DEFAULT_HOMEPAGE_CONFIG.sections.map((s) => ({ ...s })),
      ticker: { ...DEFAULT_HOMEPAGE_CONFIG.ticker },
      carousel: {
        ...DEFAULT_HOMEPAGE_CONFIG.carousel,
        pinnedArticleIds: [],
        customSlides: [],
      },
      liveWidget: { ...DEFAULT_HOMEPAGE_CONFIG.liveWidget },
      plannerCard: { ...DEFAULT_HOMEPAGE_CONFIG.plannerCard },
      matchday: { ...DEFAULT_HOMEPAGE_CONFIG.matchday },
      intelligence: { ...DEFAULT_HOMEPAGE_CONFIG.intelligence },
      insider: {
        ...DEFAULT_HOMEPAGE_CONFIG.insider,
        pinnedExclusiveSlugs: [],
      },
      toolkit: {
        ...DEFAULT_HOMEPAGE_CONFIG.toolkit,
        askPrompts: DEFAULT_ASK_PROMPTS.map((p) => ({ ...p })),
      },
    };
  }

  const mode: HomeLayoutMode =
    root.mode === "auto" ||
    root.mode === "pre_deadline" ||
    root.mode === "live_matchday" ||
    root.mode === "custom"
      ? root.mode
      : DEFAULT_HOMEPAGE_CONFIG.mode;

  // Sections: keep admin ordering while guaranteeing every canonical section exists once
  const seenSections = new Set<HomeSectionId>();
  const sections: HomeSectionItemConfig[] = [];
  if (Array.isArray(root.sections)) {
    for (const entry of root.sections) {
      const rec = asRecord(entry);
      if (!rec || !isHomeSectionId(rec.id) || seenSections.has(rec.id)) {
        continue;
      }
      seenSections.add(rec.id);
      sections.push({
        id: rec.id,
        enabled: cleanBool(rec.enabled, true),
      });
    }
  }
  for (const def of DEFAULT_HOMEPAGE_CONFIG.sections) {
    if (!seenSections.has(def.id)) {
      sections.push({ ...def });
    }
  }

  const rawTicker = asRecord(root.ticker);
  const ticker: HomeTickerConfig = {
    enabled: cleanBool(rawTicker?.enabled, DEFAULT_HOMEPAGE_CONFIG.ticker.enabled),
    mode: rawTicker?.mode === "custom" ? "custom" : "auto",
    tone: cleanTone(rawTicker?.tone, "pitch"),
    textAr: cleanStr(rawTicker?.textAr, 160),
    textEn: cleanStr(rawTicker?.textEn, 160),
    ctaLabelAr: cleanStr(rawTicker?.ctaLabelAr, 40),
    ctaLabelEn: cleanStr(rawTicker?.ctaLabelEn, 40),
    href: normalizeHomeHref(rawTicker?.href, "/news"),
  };

  const rawCarousel = asRecord(root.carousel);
  const pinnedArticleIds: string[] = [];
  if (Array.isArray(rawCarousel?.pinnedArticleIds)) {
    const seen = new Set<string>();
    for (const id of rawCarousel.pinnedArticleIds) {
      if (typeof id === "string" && id.trim() && !seen.has(id.trim())) {
        seen.add(id.trim());
        pinnedArticleIds.push(id.trim().slice(0, 64));
        if (pinnedArticleIds.length >= 8) break;
      }
    }
  }

  const customSlides: HomeCustomSlide[] = [];
  if (Array.isArray(rawCarousel?.customSlides)) {
    const seenSlideIds = new Set<string>();
    for (let i = 0; i < rawCarousel.customSlides.length; i += 1) {
      const rec = asRecord(rawCarousel.customSlides[i]);
      if (!rec) continue;
      const id = cleanStr(rec.id, 48) || `custom-${i + 1}`;
      if (seenSlideIds.has(id)) continue;
      seenSlideIds.add(id);
      const titleAr = cleanStr(rec.titleAr, 110);
      const titleEn = cleanStr(rec.titleEn, 110);
      if (!titleAr && !titleEn) continue;
      customSlides.push({
        id,
        enabled: cleanBool(rec.enabled, true),
        badgeAr: cleanStr(rec.badgeAr, 36),
        badgeEn: cleanStr(rec.badgeEn, 36),
        titleAr,
        titleEn,
        subtitleAr: cleanStr(rec.subtitleAr, 200),
        subtitleEn: cleanStr(rec.subtitleEn, 200),
        ctaLabelAr: cleanStr(rec.ctaLabelAr, 40),
        ctaLabelEn: cleanStr(rec.ctaLabelEn, 40),
        href: normalizeHomeHref(rec.href, "/"),
        imageUrl: normalizeHomeImageUrl(rec.imageUrl),
        accent: cleanTone(rec.accent, "pitch"),
      });
      if (customSlides.length >= 6) break;
    }
  }

  const carousel: HomeCarouselConfig = {
    source:
      rawCarousel?.source === "manual" || rawCarousel?.source === "hybrid"
        ? rawCarousel.source
        : "auto",
    maxSlides: cleanInt(rawCarousel?.maxSlides, 3, 8, 5),
    autoPlaySeconds:
      Number(rawCarousel?.autoPlaySeconds) === 0
        ? 0
        : cleanInt(rawCarousel?.autoPlaySeconds, 4, 15, 6),
    includeQuickPosts: cleanBool(rawCarousel?.includeQuickPosts, true),
    pinnedArticleIds,
    customSlides,
  };

  const rawLive = asRecord(root.liveWidget);
  const liveWidget: HomeLiveWidgetConfig = {
    enabled: cleanBool(rawLive?.enabled, true),
    showGlobalStats: cleanBool(rawLive?.showGlobalStats, true),
    allowQuickLookup: cleanBool(rawLive?.allowQuickLookup, true),
  };

  const rawPlanner = asRecord(root.plannerCard);
  const parseOptionalId = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const plannerCard: HomePlannerCardConfig = {
    pitchMode: rawPlanner?.pitchMode === "auto_form" ? "auto_form" : "auto_xpts",
    pinnedCaptainId: parseOptionalId(rawPlanner?.pinnedCaptainId),
    pinnedDifferentialId: parseOptionalId(rawPlanner?.pinnedDifferentialId),
    badgeAr: cleanStr(rawPlanner?.badgeAr, 48),
    badgeEn: cleanStr(rawPlanner?.badgeEn, 48),
  };

  const rawMatchday = asRecord(root.matchday);
  const matchday: HomeMatchdayConfig = {
    defaultTab: rawMatchday?.defaultTab === "fdr" ? "fdr" : "fixtures",
    maxFixtures: cleanInt(rawMatchday?.maxFixtures, 4, 10, 6),
    fdrHorizon: Number(rawMatchday?.fdrHorizon) === 3 ? 3 : 5,
  };

  const rawIntel = asRecord(root.intelligence);
  const intelligence: HomeIntelligenceConfig = {
    defaultExpectedTab:
      rawIntel?.defaultExpectedTab === "goalProb" ||
      rawIntel?.defaultExpectedTab === "differentials"
        ? rawIntel.defaultExpectedTab
        : "cleanSheet",
    defaultPriceTab: rawIntel?.defaultPriceTab === "fallers" ? "fallers" : "risers",
    defaultPlayersTab:
      rawIntel?.defaultPlayersTab === "dreamTeam" ? "dreamTeam" : "form",
    rowsPerCard: cleanInt(rawIntel?.rowsPerCard, 3, 6, 4),
  };

  const rawInsider = asRecord(root.insider);
  const pinnedExclusiveSlugs: string[] = [];
  if (Array.isArray(rawInsider?.pinnedExclusiveSlugs)) {
    const seen = new Set<string>();
    for (const slug of rawInsider.pinnedExclusiveSlugs) {
      if (typeof slug === "string" && slug.trim() && !seen.has(slug.trim())) {
        seen.add(slug.trim());
        pinnedExclusiveSlugs.push(slug.trim().slice(0, 80));
        if (pinnedExclusiveSlugs.length >= 4) break;
      }
    }
  }
  const insider: HomeInsiderConfig = {
    exclusiveMode:
      rawInsider?.exclusiveMode === "top_gw" ||
      rawInsider?.exclusiveMode === "manual"
        ? rawInsider.exclusiveMode
        : "auto_mix",
    pinnedExclusiveSlugs,
    showLineups: cleanBool(rawInsider?.showLineups, true),
    showPress: cleanBool(rawInsider?.showPress, true),
    showInjuries: cleanBool(rawInsider?.showInjuries, true),
  };

  const rawToolkit = asRecord(root.toolkit);
  const askPrompts: HomeAskQuickPrompt[] = [];
  if (Array.isArray(rawToolkit?.askPrompts)) {
    for (let i = 0; i < rawToolkit.askPrompts.length; i += 1) {
      const rec = asRecord(rawToolkit.askPrompts[i]);
      if (!rec) continue;
      const labelAr = cleanStr(rec.labelAr, 90);
      const labelEn = cleanStr(rec.labelEn, 90);
      if (!labelAr && !labelEn) continue;
      askPrompts.push({
        id: cleanStr(rec.id, 32) || `prompt-${i + 1}`,
        labelAr: labelAr || labelEn,
        labelEn: labelEn || labelAr,
      });
      if (askPrompts.length >= 4) break;
    }
  }

  const toolkit: HomeToolkitConfig = {
    showStudio: cleanBool(rawToolkit?.showStudio, true),
    showAsk: cleanBool(rawToolkit?.showAsk, true),
    showTelegram: cleanBool(rawToolkit?.showTelegram, true),
    askPrompts:
      askPrompts.length > 0
        ? askPrompts
        : DEFAULT_ASK_PROMPTS.map((p) => ({ ...p })),
  };

  return {
    mode,
    sections,
    ticker,
    carousel,
    liveWidget,
    plannerCard,
    matchday,
    intelligence,
    insider,
    toolkit,
  };
}

/**
 * Resolves the effective ordered list of enabled sections based on the active
 * homepage mode (`auto`, `pre_deadline`, `live_matchday`, `custom`) and live
 * matchday status.
 */
export function resolveOrderedHomeSections(
  config: HomepageConfig,
  isLiveMatchday: boolean
): HomeSectionId[] {
  const enabledMap = new Map<HomeSectionId, boolean>(
    config.sections.map((s) => [s.id, s.enabled])
  );

  if (config.mode === "custom") {
    return config.sections.filter((s) => s.enabled).map((s) => s.id);
  }

  const effectiveLive =
    config.mode === "live_matchday" ||
    (config.mode === "auto" && isLiveMatchday);

  const presetOrder: readonly HomeSectionId[] = effectiveLive
    ? ["hero", "matchday", "intelligence", "planner", "insider", "toolkit"]
    : ["hero", "planner", "matchday", "intelligence", "insider", "toolkit"];

  return presetOrder.filter((id) => enabledMap.get(id) !== false);
}

// ---------------------------------------------------------------------------
// Compact Homepage Data Payload DTOs (SSR -> HomeView)
// ---------------------------------------------------------------------------

export type HomeCarouselSlide = {
  id: string;
  source: "editorial" | "custom";
  kind: "ARTICLE" | "QUICK_POST" | "LEAK" | "PRESS_CONFERENCE" | "TIP" | "CUSTOM";
  credibility: "CONFIRMED" | "STRONG" | "RUMOUR" | "SPECULATION" | null;
  isPinned: boolean;
  gameweekId: number | null;
  badgeAr: string | null;
  badgeEn: string | null;
  titleAr: string;
  titleEn: string;
  subtitleAr: string | null;
  subtitleEn: string | null;
  ctaLabelAr: string | null;
  ctaLabelEn: string | null;
  href: string;
  imageUrl: string | null;
  accent: HomeAccentTone;
  publishedAt: string | null;
  reactionsTotal: number;
  team: {
    code: number;
    shortName: string;
    nameAr: string | null;
    nameEn: string;
  } | null;
  featuredPlayer: {
    code: number;
    webName: string;
    webNameAr: string | null;
  } | null;
};

export type HomeLiveGlobalSnapshot = {
  gw: number;
  isLiveMatchday: boolean;
  allFinished: boolean;
  overallAverage: number | null;
  top10kAverage: number | null;
  eliteAverage: number | null;
  totalManagers: number;
  liveMatchesCount: number;
};

export type HomePlannerHighlightPlayer = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  positionId: number;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  gwXpts: number;
  form: number;
  nextOpponentShort: string | null;
  nextOpponentVenue: "H" | "A" | null;
  nextDifficulty: number | null;
};

export type HomeFixtureCardItem = {
  id: number;
  gameweekId: number;
  kickoffTime: string | null;
  finished: boolean;
  started: boolean;
  homeScore: number | null;
  awayScore: number | null;
  homeDifficulty: number | null;
  awayDifficulty: number | null;
  home: {
    id?: number;
    code: number;
    shortName: string;
    shortNameAr: string | null;
    nameEn?: string;
  };
  away: {
    id?: number;
    code: number;
    shortName: string;
    shortNameAr: string | null;
    nameEn?: string;
  };
};

export type HomeFdrSwingClub = {
  teamId: number;
  code: number;
  shortName: string;
  shortNameAr: string | null;
  nameEn: string;
  nameAr: string | null;
  scheduleRank: number;
  fixtures: Array<{
    gw: number;
    opponentShort: string;
    isHome: boolean;
    difficulty: number;
    isBlank: boolean;
    isDouble: boolean;
  }>;
};

export type HomeExpectedCleanSheetItem = {
  teamId: number;
  code: number;
  shortName: string;
  shortNameAr: string | null;
  nameEn: string;
  nameAr: string | null;
  cleanSheetPct: number;
  expectedGoals: number;
  opponentShort: string | null;
  isHome: boolean;
  difficulty: number | null;
  isDouble: boolean;
};

export type HomeExpectedPlayerItem = {
  playerId: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  positionId: number;
  positionShort: string;
  nowCost: number;
  selectedByPercent: number;
  goalPct: number;
  xPts: number | null;
  opponentShort: string | null;
  isHome: boolean;
  difficulty: number | null;
};

export type HomePriceMoverItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  positionId: number;
  positionShort: string;
  nowCost: number;
  priceChangePercent: number;
  tonightLikelihood: number;
};

export type HomePlayerSpotlightItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  positionId: number;
  positionShort: string;
  nowCost: number;
  form: number;
  totalPoints: number;
  gwPoints: number;
  gwXpts: number;
  nextOpponentShort: string | null;
  nextOpponentVenue: "H" | "A" | null;
  nextDifficulty: number | null;
};

export type HomeExclusiveStarItem = {
  slug: string;
  category: "FOOTBALLERS" | "ALL_TIME" | "ARAB_CREATORS" | "FPL_CREATORS";
  categorySlug: "footballers" | "all-time" | "arab-creators" | "fpl-creators";
  nameAr: string;
  nameEn: string;
  bioAr: string | null;
  bioEn: string | null;
  photoUrl: string | null;
  avatarKey: string;
  clubCode: number | null;
  latestGwId: number | null;
  gwPoints: number | null;
  isLivePoints?: boolean;
  overallRank: number | null;
  privacyShield: boolean;
};

export type HomeInjuryAlertItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  chanceOfPlaying: number | null;
  status: string;
  selectedByPercent: number;
  news: string | null;
  newsAr: string | null;
};

export type HomePressPreviewItem = {
  id: string;
  gameweekId: number;
  teamCode: number;
  teamShort: string;
  teamNameEn: string;
  teamNameAr: string | null;
  excerptAr: string | null;
  excerptEn: string | null;
  nextOpponentShort: string | null;
  nextIsHome: boolean;
  nextDifficulty: number | null;
  reactionsTotal: number;
  publishedAt: string | null;
};

export type HomeLineupStarterSlot = {
  slot: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  status: string;
  chanceOfPlaying: number | null;
  startProbability: number | null;
};

export type HomeLineupClubPreview = {
  teamId: number;
  teamCode: number;
  shortName: string;
  nameEn: string;
  nameAr: string | null;
  formation: string;
  updatedAt: string;
  nextOpponentShort: string | null;
  nextIsHome: boolean;
  nextDifficulty: number | null;
  starters: HomeLineupStarterSlot[];
};

export type HomeQuickPostItem = {
  id: string;
  slug: string;
  kind: "QUICK_POST" | "LEAK" | "TIP" | "ARTICLE";
  credibility: "CONFIRMED" | "STRONG" | "RUMOUR" | "SPECULATION" | null;
  textAr: string;
  textEn: string;
  imageUrl: string | null;
  publishedAt: string | null;
  reactionsTotal: number;
  team: {
    code: number;
    shortName: string;
    nameAr: string | null;
    nameEn: string;
  } | null;
  taggedPlayers: Array<{
    id: number;
    code: number;
    webName: string;
    webNameAr: string | null;
  }>;
};

export type HomeSideStoryItem = {
  id: string;
  slug: string;
  kind: "ARTICLE" | "QUICK_POST" | "LEAK" | "PRESS_CONFERENCE" | "TIP";
  titleAr: string;
  titleEn: string;
  excerptAr: string | null;
  excerptEn: string | null;
  imageUrl: string | null;
  teamCode: number | null;
  teamShort: string | null;
  publishedAt: string | null;
  readingMinutes: number;
  reactionsTotal: number;
};

export type HomePlStandingRow = {
  rank: number;
  teamId: number;
  teamCode: number;
  shortName: string;
  shortNameAr: string | null;
  nameEn: string;
  nameAr: string | null;
  played: number;
  goalDiff: number;
  points: number;
};

export type HomeHeroStarCutout = {
  code: number;
  webName: string;
  teamShort: string;
};

export type HomePriceMoverPulseItem = HomePriceMoverItem & {
  selectedByPercent: number;
  timingBucket: PriceTimingBucket;
};

export type HomeDataPulsePayload = {
  expectedData: {
    gameweekId: number | null;
    playerPropsGameweekId: number | null;
    cleanSheets: HomeExpectedCleanSheetItem[];
    topScorers: HomeExpectedPlayerItem[];
    differentials: HomeExpectedPlayerItem[];
  };
  priceChanges: {
    nextDeadlineIso: string | null;
    likelyRisersCount: number;
    likelyFallersCount: number;
    risers: HomePriceMoverPulseItem[];
    fallers: HomePriceMoverPulseItem[];
  };
};

export type HomePreDeadlineInjuryItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  nowCost: number;
  selectedByPercent: number;
  status: string;
  category: InjuryStatusCategory;
  chanceOfPlaying: number | null;
  news: string | null;
  newsAr: string | null;
  expectedReturnGw: number | null;
};

export type HomePreDeadlineCardRiskItem = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  selectedByPercent: number;
  yellowCards: number;
  redCards: number;
  activeThreshold: 5 | 10 | 15 | 20;
  cardsRemainingToBan: number;
  matchesUntilReset: number;
  nextBanLength: 1 | 2 | 3;
  riskTier: CardRiskTier;
};

export type HomePreDeadlinePayload = {
  lineups: {
    gameweekId: number | null;
    publishedCount: number;
    totalClubs: number;
    clubPreviews: HomeLineupClubPreview[];
  };
  injuries: {
    flaggedCount: number;
    oneAwayCount: number;
    flaggedPlayers: HomePreDeadlineInjuryItem[];
    cardRiskPlayers: HomePreDeadlineCardRiskItem[];
  };
};

export type HomeClosingShowcasePayload = {
  upcomingGwId: number | null;
  exclusiveTotal: number;
  exclusiveCounts: {
    FOOTBALLERS: number;
    ALL_TIME: number;
    ARAB_CREATORS: number;
    FPL_CREATORS: number;
  };
  featuredStars: HomeExclusiveStarItem[];
  starsByCategory: {
    FOOTBALLERS: HomeExclusiveStarItem[];
    ALL_TIME: HomeExclusiveStarItem[];
    ARAB_CREATORS: HomeExclusiveStarItem[];
    FPL_CREATORS: HomeExclusiveStarItem[];
  };
  studioStars: HomeHeroStarCutout[];
};

export type HomeInitialPayload = {
  deadlineGw: { id: number; deadlineTime: string } | null;
  matchdayGwId: number | null;
  upcomingGwId: number | null;
  exclusiveTotal: number;
  heroStars: HomeHeroStarCutout[];
  gwFixtures: HomeFixtureCardItem[];
  latestStories: HomeSideStoryItem[];
  quickPosts: HomeQuickPostItem[];
  pressItems: HomePressPreviewItem[];
  fdrClubs: HomeFdrSwingClub[];
  social: {
    telegramChannelArUrl: string | null;
    telegramChannelEnUrl: string | null;
    telegramBotUrl: string | null;
  };
};

export type HomepageDataPayload = {
  config: HomepageConfig;
  isLiveMatchday: boolean;
  deadlineGw: { id: number; deadlineTime: string } | null;
  activeGwId: number | null;
  upcomingGwId: number | null;
  carouselSlides: HomeCarouselSlide[];
  latestStories: HomeSideStoryItem[];
  quickPosts: HomeQuickPostItem[];
  plStandings: HomePlStandingRow[];
  autoTicker: {
    kind: "live" | "deadline" | "breaking" | null;
    textAr: string;
    textEn: string;
    href: string;
    tone: HomeAccentTone;
  } | null;
  liveGlobal: HomeLiveGlobalSnapshot | null;
  plannerHighlight: {
    captain: HomePlannerHighlightPlayer | null;
    differential: HomePlannerHighlightPlayer | null;
    topXi: HomePlannerHighlightPlayer[];
    targetGwId: number | null;
  };
  fixtures: HomeFixtureCardItem[];
  fdrClubs: HomeFdrSwingClub[];
  expectedData: {
    gameweekId: number | null;
    cleanSheets: HomeExpectedCleanSheetItem[];
    topScorers: HomeExpectedPlayerItem[];
    differentials: HomeExpectedPlayerItem[];
  };
  priceChanges: {
    nextDeadlineIso: string | null;
    likelyRisersCount: number;
    likelyFallersCount: number;
    risers: HomePriceMoverItem[];
    fallers: HomePriceMoverItem[];
  };
  playersRadar: {
    hotForm: HomePlayerSpotlightItem[];
    dreamTeamGwId: number | null;
    dreamTeam: HomePlayerSpotlightItem[];
  };
  insider: {
    exclusiveTotal: number;
    exclusiveCounts: {
      FOOTBALLERS: number;
      ALL_TIME: number;
      ARAB_CREATORS: number;
      FPL_CREATORS: number;
    };
    exclusiveStars: HomeExclusiveStarItem[];
    exclusiveByCategory: {
      FOOTBALLERS: HomeExclusiveStarItem[];
      ALL_TIME: HomeExclusiveStarItem[];
      ARAB_CREATORS: HomeExclusiveStarItem[];
      FPL_CREATORS: HomeExclusiveStarItem[];
    };
    lineups: {
      gameweekId: number | null;
      publishedCount: number;
      totalClubs: number;
      clubCodes: Array<{ code: number; shortName: string }>;
      clubPreviews: HomeLineupClubPreview[];
    };
    press: {
      gameweekId: number | null;
      publishedCount: number;
      latest: HomePressPreviewItem[];
    };
    injuries: {
      flaggedCount: number;
      highlights: HomeInjuryAlertItem[];
    };
  };
  social: {
    telegramChannelArUrl: string | null;
    telegramChannelEnUrl: string | null;
    telegramBotUrl: string | null;
  };
};
