import type { TeamRevealFormation } from "@/lib/studio-team-types";

export type ExclusiveCategoryKey =
  | "FOOTBALLERS"
  | "ALL_TIME"
  | "ARAB_CREATORS"
  | "FPL_CREATORS";

export type ExclusiveCategorySlug =
  | "footballers"
  | "all-time"
  | "arab-creators"
  | "fpl-creators";

export type ExclusiveChipCode = "WC" | "FH" | "BB" | "TC";

export type ExclusiveCategoryMeta = {
  key: ExclusiveCategoryKey;
  slug: ExclusiveCategorySlug;
  defaultPrivacyShield: boolean;
};

export const EXCLUSIVE_CATEGORIES: readonly ExclusiveCategoryMeta[] = [
  {
    key: "FOOTBALLERS",
    slug: "footballers",
    defaultPrivacyShield: true,
  },
  {
    key: "ALL_TIME",
    slug: "all-time",
    defaultPrivacyShield: false,
  },
  {
    key: "ARAB_CREATORS",
    slug: "arab-creators",
    defaultPrivacyShield: false,
  },
  {
    key: "FPL_CREATORS",
    slug: "fpl-creators",
    defaultPrivacyShield: false,
  },
] as const;

export const EXCLUSIVE_CATEGORY_BY_SLUG: Record<
  ExclusiveCategorySlug,
  ExclusiveCategoryKey
> = {
  footballers: "FOOTBALLERS",
  "all-time": "ALL_TIME",
  "arab-creators": "ARAB_CREATORS",
  "fpl-creators": "FPL_CREATORS",
};

export const EXCLUSIVE_SLUG_BY_CATEGORY: Record<
  ExclusiveCategoryKey,
  ExclusiveCategorySlug
> = {
  FOOTBALLERS: "footballers",
  ALL_TIME: "all-time",
  ARAB_CREATORS: "arab-creators",
  FPL_CREATORS: "fpl-creators",
};

export function isExclusiveCategorySlug(
  value: string
): value is ExclusiveCategorySlug {
  return value in EXCLUSIVE_CATEGORY_BY_SLUG;
}

export function isExclusiveCategoryKey(
  value: string
): value is ExclusiveCategoryKey {
  return value in EXCLUSIVE_SLUG_BY_CATEGORY;
}

export function categoryFromSlug(slug: string): ExclusiveCategoryKey | null {
  return isExclusiveCategorySlug(slug) ? EXCLUSIVE_CATEGORY_BY_SLUG[slug] : null;
}

export function slugFromCategory(
  category: ExclusiveCategoryKey
): ExclusiveCategorySlug {
  return EXCLUSIVE_SLUG_BY_CATEGORY[category];
}

/** Compact JSON structures stored inside `exclusive_star_gws`. */
export type ExclusiveCompactPick = {
  /** Player element ID */
  e: number;
  /** Squad slot position (1..11 starters, 12..15 bench) */
  p: number;
  /** Official multiplier (0 bench, 1 starter, 2 captain, 3 triple captain) */
  m: number;
  /** Captain flag */
  c: boolean;
  /** Vice-captain flag */
  v: boolean;
  /** Cached official raw GW points for this player (overlaid live when active) */
  pts?: number;
};

export type ExclusiveCompactTransfer = {
  in: number;
  out: number;
};

export type ExclusiveCompactAutoSub = {
  in: number;
  out: number;
};

export type ExclusiveCareerSeason = {
  seasonName: string;
  rank: number;
  totalPoints: number;
};

export type ExclusiveCareerSummary = {
  seasonsCount: number;
  bestRank: number;
  bestSeasonName: string;
  top10kCount: number;
  top100kCount: number;
  seasons: ExclusiveCareerSeason[];
};

export type ExclusiveChipSeasonEntry = {
  code: ExclusiveChipCode;
  events: number[];
};

export type ExclusiveSparkPoint = {
  gw: number;
  points: number;
  rank: number | null;
};

/**
 * Public Star Card DTO.
 * SECURITY: Strictly omits `fplManagerId`, raw FPL `teamName`, `managerName`,
 * and `syncError`. When `privacyShield === true`, `overallRank` is ALWAYS null.
 */
export type ExclusiveStarCardItem = {
  id: string;
  slug: string;
  category: ExclusiveCategoryKey;
  categorySlug: ExclusiveCategorySlug;
  nameAr: string;
  nameEn: string;
  bioAr: string | null;
  bioEn: string | null;
  photoUrl: string | null;
  avatarKey: string;
  clubCode: number | null;
  clubLabelAr: string | null;
  clubLabelEn: string | null;
  allTimeRank: number | null;
  privacyShield: boolean;
  countryIso: string | null;
  latestGwId: number | null;
  latestGwPoints: number | null;
  latestTransferCost: number;
  latestActiveChip: ExclusiveChipCode | null;
  latestCaptain: {
    id: number;
    code: number;
    webName: string;
    teamCode: number;
    points: number | null;
  } | null;
  totalPoints: number | null;
  overallRank: number | null;
  previousOverallRank: number | null;
  rankDelta: number | null;
  teamValueTenths: number | null;
  bankTenths: number | null;
  sparkline: ExclusiveSparkPoint[];
  isLiveGw: boolean;
};

export type ExclusiveAllTimeStatsMode = "gw" | "season";

export type ExclusiveStatPlayerEntry = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  count: number;
  denominator: number;
  percent: number;
};

export type ExclusiveChipUsageStat = {
  chip: ExclusiveChipCode;
  usedCount: number;
  usedPercent: number;
};

export type ExclusiveAllTimeStatsSnapshot = {
  mode: ExclusiveAllTimeStatsMode;
  gameweekId: number | null;
  managersCount: number;
  mostCaptained: ExclusiveStatPlayerEntry[];
  mostSelected: ExclusiveStatPlayerEntry[];
  mostTransferredIn: ExclusiveStatPlayerEntry[];
  mostTransferredOut: ExclusiveStatPlayerEntry[];
  chipsUsage: ExclusiveChipUsageStat[];
};

export type ExclusiveAllTimeStatsBundle = {
  availableGameweeks: number[];
  latestGwStats: ExclusiveAllTimeStatsSnapshot;
  seasonStats: ExclusiveAllTimeStatsSnapshot;
};

export type ExclusiveCategoryCounts = Record<ExclusiveCategoryKey, number>;

export type ExclusiveCategoryBoard = {
  category: ExclusiveCategoryKey;
  categorySlug: ExclusiveCategorySlug;
  activeGwId: number | null;
  isLiveGw: boolean;
  categoryCounts: ExclusiveCategoryCounts;
  stars: ExclusiveStarCardItem[];
  allTimeStats: ExclusiveAllTimeStatsBundle | null;
};

export type ExclusivePitchMatchState = "upcoming" | "live" | "finished";

export type ExclusivePitchPlayer = {
  id: number;
  code: number;
  webName: string;
  teamId: number;
  teamCode: number;
  teamShortName: string;
  positionId: number;
  slotPosition: number;
  multiplier: number;
  isCaptain: boolean;
  isVice: boolean;
  rawPoints: number;
  displayPoints: number;
  autoSubState: "in" | "out" | null;
  status: string;
  chanceOfPlaying: number | null;
  isPlayingNow: boolean;
  matchState?: ExclusivePitchMatchState;
  fixtureLabel?: string | null;
  fixtureDifficulty?: number | null;
};

export type ExclusiveGwTransferPlayer = {
  id: number;
  code: number;
  webName: string;
  teamCode: number;
  positionId: number;
};

export type ExclusiveGwTransferItem = {
  outPlayer: ExclusiveGwTransferPlayer;
  inPlayer: ExclusiveGwTransferPlayer;
};

export type ExclusiveGwHistoryChip = {
  gameweekId: number;
  gwPoints: number;
  transferCost: number;
  activeChip: ExclusiveChipCode | null;
  overallRank: number | null;
  isLive: boolean;
};

export type ExclusiveStarGwView = {
  gameweekId: number;
  formation: TeamRevealFormation;
  activeChip: ExclusiveChipCode | null;
  gwPoints: number;
  transferCost: number;
  transfersCount: number;
  pointsOnBench: number;
  totalPoints: number;
  teamValueTenths: number | null;
  bankTenths: number | null;
  overallRank: number | null;
  previousOverallRank: number | null;
  rankDelta: number | null;
  gwRank: number | null;
  isLive: boolean;
  isFinalized: boolean;
  starters: ExclusivePitchPlayer[];
  bench: ExclusivePitchPlayer[];
  captain: ExclusivePitchPlayer | null;
  vice: ExclusivePitchPlayer | null;
  transfers: ExclusiveGwTransferItem[];
};

export type ExclusiveStarPublicProfile = {
  id: string;
  slug: string;
  category: ExclusiveCategoryKey;
  categorySlug: ExclusiveCategorySlug;
  nameAr: string;
  nameEn: string;
  bioAr: string | null;
  bioEn: string | null;
  photoUrl: string | null;
  avatarKey: string;
  clubCode: number | null;
  clubLabelAr: string | null;
  clubLabelEn: string | null;
  allTimeRank: number | null;
  privacyShield: boolean;
  countryIso: string | null;
  chipsHistory: ExclusiveChipSeasonEntry[];
  career: ExclusiveCareerSummary | null;
  bestGwPoints: number | null;
  bestGwId: number | null;
  totalSeasonTransfers: number;
  totalSeasonHits: number;
};

export type ExclusiveStarDetailData = {
  star: ExclusiveStarPublicProfile;
  activeGw: ExclusiveStarGwView | null;
  history: ExclusiveGwHistoryChip[];
  categoryCounts: ExclusiveCategoryCounts;
};

/**
 * Admin table row DTO.
 * SECURITY: Even inside the Admin list, raw `fplManagerId` is NEVER serialized —
 * only a masked representation (`••••482`) is returned.
 */
export type AdminExclusiveStarRow = {
  id: string;
  slug: string;
  category: ExclusiveCategoryKey;
  nameAr: string;
  nameEn: string;
  bioAr: string | null;
  bioEn: string | null;
  photoUrl: string | null;
  avatarKey: string | null;
  resolvedAvatarKey: string;
  clubCode: number | null;
  clubLabelAr: string | null;
  clubLabelEn: string | null;
  allTimeRank: number | null;
  sortOrder: number;
  privacyShield: boolean;
  active: boolean;
  maskedFplId: string;
  lastSyncedGw: number | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  syncedGwCount: number;
};

export const VALID_FORMATIONS: readonly TeamRevealFormation[] = [
  "3-4-3",
  "3-5-2",
  "4-3-3",
  "4-4-2",
  "4-5-1",
  "5-3-2",
  "5-4-1",
  "5-2-3",
] as const;

export function resolveSafeFormation(
  defCount: number,
  midCount: number,
  fwdCount: number
): TeamRevealFormation {
  const candidate = `${defCount}-${midCount}-${fwdCount}` as TeamRevealFormation;
  if ((VALID_FORMATIONS as readonly string[]).includes(candidate)) {
    return candidate;
  }
  return "3-4-3";
}

export function mapFplChipToEnum(
  chip: string | null | undefined
): ExclusiveChipCode | null {
  switch (chip) {
    case "wildcard":
    case "WC":
      return "WC";
    case "freehit":
    case "FH":
      return "FH";
    case "bboost":
    case "BB":
      return "BB";
    case "3xc":
    case "TC":
      return "TC";
    default:
      return null;
  }
}

/**
 * Masks an FPL Manager ID for safe display inside Admin tables (`••••482`).
 * Guarantees at least 3 leading digits are always concealed (short 1–3 digit
 * IDs conceal all digits so the raw ID can never appear inside the mask).
 */
export function maskFplManagerId(fplManagerId: number): string {
  const str = String(Math.abs(Math.trunc(fplManagerId)));
  if (str.length <= 3) return "••••";
  const visibleCount = str.length === 4 ? 1 : str.length === 5 ? 2 : 3;
  const tail = str.slice(-visibleCount);
  return `••••${tail}`;
}

/**
 * Formats a star's overall rank in compact notation identical to the Exclusive
 * Star profile page (`1.20M`, `75K`, `4.2K`, `850`).
 */
export function formatExclusiveCompactRank(rank: number): string {
  if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(2)}M`;
  if (rank >= 10_000) return `${Math.round(rank / 1_000)}K`;
  if (rank >= 1_000) return `${(rank / 1_000).toFixed(1)}K`;
  return String(rank);
}

/**
 * Formats a star's GW rank delta in compact notation identical to the Exclusive
 * Star profile page (`1.2M`, `75K`, `4.2K`, `850`).
 */
export function formatExclusiveCompactDelta(delta: number): string {
  const abs = Math.abs(delta);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${Math.round(abs / 1_000)}K`;
  if (abs >= 1_000) return `${(abs / 1_000).toFixed(1)}K`;
  return abs.toLocaleString("en-US");
}

export type ExclusiveStarSocialPlatform = "facebook" | "instagram" | "tiktok";

export type ExclusiveStarSocialLink = {
  platform: ExclusiveStarSocialPlatform;
  url: string;
};

const FEATURED_STAR_SOCIALS: Readonly<
  Record<string, readonly ExclusiveStarSocialLink[]>
> = {
  "emad-tornado": [
    {
      platform: "facebook",
      url: "https://www.facebook.com/share/19AR9zqwrN/",
    },
    {
      platform: "instagram",
      url: "https://www.instagram.com/emad.znaimat?bqrl=MTQ4azlnYnd0cXJuNg==",
    },
    {
      platform: "tiktok",
      url: "https://www.tiktok.com/@eatornado?_r=1&_t=ZS-9CdR92XVAHg",
    },
  ],
};

export function getExclusiveStarSocialLinks(
  slug: string
): readonly ExclusiveStarSocialLink[] | null {
  return FEATURED_STAR_SOCIALS[slug] ?? null;
}

/**
 * Generates an SEO-friendly slug from English or Arabic name.
 * SECURITY: Never accepts or embeds `fplManagerId`.
 */
export function buildExclusiveSlug(nameEn: string, nameAr: string): string {
  const base = (nameEn || nameAr)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  return base || "star";
}
