import type {
  EditorialClubBadge,
  EditorialStatus,
  ReactionCountsMap,
} from "@/lib/content-types";

export type PressConferenceFixtureChip = {
  opponentCode: number;
  opponentShort: string;
  opponentNameEn: string;
  opponentNameAr: string | null;
  isHome: boolean;
  difficulty: 1 | 2 | 3 | 4 | 5;
  kickoffTime: string | null;
};

export type PressConferenceItem = {
  id: string;
  gameweekId: number;
  team: EditorialClubBadge;
  status: EditorialStatus;
  coverImageUrl: string | null;
  bodyAr: string | null;
  bodyEn: string | null;
  hasAr: boolean;
  hasEn: boolean;
  publishedAt: string | null;
  updatedAt: string;
  telegramNotifiedAt: string | null;
  fixtures: PressConferenceFixtureChip[];
  reactions: {
    total: number;
    counts: ReactionCountsMap;
  };
};

export type PressGameweekOption = {
  id: number;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
  publishedCount: number;
};

export type PressConferencesHubData = {
  /** Active displayed Gameweek (upcoming GW if >=1 club published, else latest prior GW with content). */
  gameweekId: number;
  /** Upcoming open pre-deadline Gameweek. */
  upcomingGameweekId: number;
  /** True when showing a prior Gameweek because the upcoming GW has 0 published clubs yet. */
  isShowingPreviousGw: boolean;
  items: PressConferenceItem[];
};

export type AdminPressClubRow = {
  team: EditorialClubBadge;
  fixtures: PressConferenceFixtureChip[];
  entry: PressConferenceItem | null;
};

export type AdminPressBoardData = {
  gameweekId: number;
  defaultGameweekId: number;
  gameweeks: PressGameweekOption[];
  clubs: AdminPressClubRow[];
  kpis: {
    published: number;
    drafts: number;
    remaining: number;
  };
};
