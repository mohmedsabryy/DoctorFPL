export type EditorialKind =
  | "QUICK_POST"
  | "ARTICLE"
  | "LEAK"
  | "PRESS_CONFERENCE"
  | "TIP";

export type EditorialStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

export type EditorialCredibility =
  | "CONFIRMED"
  | "STRONG"
  | "RUMOUR"
  | "SPECULATION";

export type EditorialReactionType =
  | "LIKE"
  | "LOVE"
  | "FIRE"
  | "HAHA"
  | "WOW"
  | "SAD"
  | "ANGRY";

export const EDITORIAL_KINDS: readonly EditorialKind[] = [
  "QUICK_POST",
  "ARTICLE",
  "LEAK",
  "PRESS_CONFERENCE",
  "TIP",
] as const;

export const EDITORIAL_ARTICLE_KINDS: readonly EditorialKind[] = [
  "ARTICLE",
  "LEAK",
  "PRESS_CONFERENCE",
  "TIP",
] as const;

export const EDITORIAL_REACTIONS: readonly EditorialReactionType[] = [
  "LIKE",
  "LOVE",
  "FIRE",
  "HAHA",
  "WOW",
  "SAD",
  "ANGRY",
] as const;

export type PitchSnapshotDisplayLens =
  | "names"
  | "fixtures"
  | "prices"
  | "points";

export type PitchSnapshotPlayerEntry = {
  playerId: number;
  isStarting: boolean;
  benchOrder: number | null;
  isCaptain: boolean;
  isVice: boolean;
};

/**
 * Serialized behind `data-pitch-config` on static pitch `<img>` elements inside
 * rich editorial HTML so the Admin can re-open and tweak any embedded pitch
 * image in seconds without rebuilding 11–15 slots from scratch, while public
 * readers receive a pure zero-JS static `<img>`.
 */
export type StaticPitchSnapshotConfig = {
  version: 1;
  mode: "xi" | "squad";
  formation: string;
  lens: PitchSnapshotDisplayLens;
  caption?: string;
  gameweekId?: number | null;
  players: PitchSnapshotPlayerEntry[];
};

export type ReactionCountsMap = Record<EditorialReactionType, number>;

export type ReactionSummary = {
  total: number;
  counts: ReactionCountsMap;
  viewerReaction: EditorialReactionType | null;
};

export type PlayerSpotlightLens =
  | "own_fixture"
  | "next3"
  | "xpts_fixture"
  | "last_gw"
  | "price_own"
  | "pts_form";

export type PlayerSpotlightBadge = "none" | "captain" | "vice" | "triple";

export type SpotlightFixtureOverride = {
  gwTag: string;
  label: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
};

export type PlayerSpotlightOverrides = {
  displayName?: string;
  leftText?: string;
  rightText?: string;
  singleFixture?: SpotlightFixtureOverride;
  next3Fixtures?: SpotlightFixtureOverride[];
  lastGwTag?: string;
  lastOppTeamCode?: number | null;
  lastOppLabel?: string;
  lastPtsText?: string;
};

export type PlayerSpotlightCardConfig = {
  version: 1;
  playerId: number;
  lens: PlayerSpotlightLens;
  badge: PlayerSpotlightBadge;
  overrides?: PlayerSpotlightOverrides;
};

export type EditorialClubBadge = {
  id: number;
  code: number;
  shortName: string;
  nameEn: string;
  nameAr: string | null;
};

export type EditorialTaggedPlayer = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamCode: number;
  teamShort: string;
  positionShort: "GKP" | "DEF" | "MID" | "FWD";
  nowCost: number;
  totalPoints: number;
  selectedByPercent: number;
  nextOpponentShort: string | null;
  nextOpponentVenue: "H" | "A" | null;
  nextDifficulty: 1 | 2 | 3 | 4 | 5;
};

export type EditorialCardItem = {
  id: string;
  slug: string;
  kind: EditorialKind;
  status: EditorialStatus;
  credibility: EditorialCredibility | null;
  isPinned: boolean;
  showFullInFeed: boolean;
  gameweekId: number | null;
  team: EditorialClubBadge | null;
  titleEn: string | null;
  titleAr: string | null;
  excerptEn: string | null;
  excerptAr: string | null;
  coverImageUrl: string | null;
  heroImageUrl: string | null;
  isHeroPitchSnapshot: boolean;
  isShortPostAr: boolean;
  isShortPostEn: boolean;
  shortTextAr: string | null;
  shortTextEn: string | null;
  inlineBodyAr: string | null;
  inlineBodyEn: string | null;
  taggedPlayers: EditorialTaggedPlayer[];
  publishedAt: string | null;
  updatedAt: string;
  readingMinutes: number;
  hasAr: boolean;
  hasEn: boolean;
  reactions: {
    total: number;
    counts: ReactionCountsMap;
  };
};

export type EditorialDetailItem = EditorialCardItem & {
  bodyEn: string | null;
  bodyAr: string | null;
  telegramNotifiedAt: string | null;
};

export function emptyReactionCounts(): ReactionCountsMap {
  return {
    LIKE: 0,
    LOVE: 0,
    FIRE: 0,
    HAHA: 0,
    WOW: 0,
    SAD: 0,
    ANGRY: 0,
  };
}
