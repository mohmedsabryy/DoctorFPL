import type { ContentStatus, ReactionType } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import {
  extractPlainTextFromHtml,
  normalizeSocialPastedHtml,
  sanitizeEditorialHtml,
} from "@/lib/content-html";
import {
  emptyReactionCounts,
  type EditorialClubBadge,
  type EditorialReactionType,
  type ReactionCountsMap,
} from "@/lib/content-types";
import { normalizeLegacyLocalMediaUrl } from "@/lib/media-storage";
import type {
  AdminPressBoardData,
  PressConferenceFixtureChip,
  PressConferenceItem,
  PressConferencesHubData,
  PressGameweekOption,
} from "@/lib/press-conferences-types";
import { prisma } from "@/lib/prisma";
import {
  hasTelegramBotToken,
  sendTelegramBatch,
  sendTelegramPhotoAlbum,
  sendTelegramRichDetailed,
} from "@/lib/telegram";
import { formatPressConferenceTelegramMessage } from "@/lib/telegram-formatters";
import { cachedRead, TAGS } from "./cache";
import {
  extractInlinePlayerIdsFromRows,
  getAdminEditorBootstrap,
  loadInlinePlayerHydrationMap,
  renderHydratedPlayerCardsInHtml,
  type AdminEditorBootstrap,
  type InlinePlayerHydrationData,
} from "./content";
import { recordSocialBroadcastLog } from "./social-notifications";
import { querySocialSettings } from "./social-settings";

const VALID_REACTIONS_SET = new Set<EditorialReactionType>([
  "LIKE",
  "LOVE",
  "FIRE",
  "HAHA",
  "WOW",
  "SAD",
  "ANGRY",
]);

function clampFdr(val: number | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (!val || !Number.isFinite(val)) return 3;
  if (val <= 1) return 1;
  if (val >= 5) return 5;
  return Math.round(val) as 1 | 2 | 3 | 4 | 5;
}

type GwRowLite = {
  id: number;
  deadlineTime: Date;
  isCurrent: boolean;
  isNext: boolean;
  finished: boolean;
};

/**
 * Picks the upcoming open Gameweek for Press Conferences (pre-deadline week).
 * Prefers the earliest GW whose deadline is still ahead (`deadlineTime > now`)
 * so rollover happens the instant a deadline locks even before `isNext` syncs,
 * then falls back to `isNext`, `isCurrent`, the first unfinished GW, and
 * finally the latest GW.
 */
export function resolveDefaultPressGameweekId(
  gameweeks: ReadonlyArray<GwRowLite>,
  nowMs: number = Date.now()
): number {
  const openDeadline = gameweeks.find((g) => g.deadlineTime.getTime() > nowMs);
  if (openDeadline) return openDeadline.id;
  const nextFlag = gameweeks.find((g) => g.isNext);
  if (nextFlag) return nextFlag.id;
  const current = gameweeks.find((g) => g.isCurrent);
  if (current) return current.id;
  const unfinished = gameweeks.find((g) => !g.finished);
  if (unfinished) return unfinished.id;
  return gameweeks[gameweeks.length - 1]?.id ?? 1;
}

/**
 * Resolves the active Gameweek displayed on public `/press-conferences`:
 * - Switches to the upcoming open GW as soon as even 1 club is `PUBLISHED`.
 * - While the upcoming GW has 0 published clubs, stays on the most recent
 *   previous GW (`id < upcomingGameweekId`) that has at least 1 published club.
 * - Falls back to `upcomingGameweekId` only when no published conferences exist
 *   yet in the season.
 */
export function resolvePublicActivePressGameweekId(
  gameweeks: ReadonlyArray<GwRowLite>,
  publishedCountByGw: ReadonlyMap<number, number>,
  nowMs: number = Date.now()
): {
  gameweekId: number;
  upcomingGameweekId: number;
  isShowingPreviousGw: boolean;
} {
  const upcomingGameweekId = resolveDefaultPressGameweekId(gameweeks, nowMs);

  if ((publishedCountByGw.get(upcomingGameweekId) ?? 0) >= 1) {
    return {
      gameweekId: upcomingGameweekId,
      upcomingGameweekId,
      isShowingPreviousGw: false,
    };
  }

  let previousWithContent: number | null = null;
  for (const gw of gameweeks) {
    if (
      gw.id < upcomingGameweekId &&
      (publishedCountByGw.get(gw.id) ?? 0) >= 1
    ) {
      if (previousWithContent === null || gw.id > previousWithContent) {
        previousWithContent = gw.id;
      }
    }
  }

  if (previousWithContent !== null) {
    return {
      gameweekId: previousWithContent,
      upcomingGameweekId,
      isShowingPreviousGw: true,
    };
  }

  return {
    gameweekId: upcomingGameweekId,
    upcomingGameweekId,
    isShowingPreviousGw: false,
  };
}

type RawTeamRow = {
  id: number;
  code: number;
  shortName: string;
  name: string;
  nameAr: string | null;
};

type RawPressRow = {
  id: string;
  gameweekId: number;
  teamId: number;
  status: ContentStatus;
  coverImageUrl: string | null;
  bodyAr: string | null;
  bodyEn: string | null;
  quotesAr: string | null;
  quotesEn: string | null;
  publishedAt: Date | null;
  telegramNotifiedAt: Date | null;
  updatedAt: Date;
  team: RawTeamRow;
};

const PRESS_SELECT = {
  id: true,
  gameweekId: true,
  teamId: true,
  status: true,
  coverImageUrl: true,
  bodyAr: true,
  bodyEn: true,
  quotesAr: true,
  quotesEn: true,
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
} as const;

function toClubBadge(team: RawTeamRow): EditorialClubBadge {
  return {
    id: team.id,
    code: team.code,
    shortName: team.shortName,
    nameEn: team.name,
    nameAr: team.nameAr,
  };
}

async function loadGwFixturesByTeam(
  gameweekId: number,
  teams: ReadonlyArray<RawTeamRow>
): Promise<Map<number, PressConferenceFixtureChip[]>> {
  const byTeam = new Map<number, PressConferenceFixtureChip[]>();
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const rows = await prisma.fixture.findMany({
    where: { gameweekId },
    orderBy: [{ kickoffTime: "asc" }, { id: "asc" }],
    select: {
      homeTeamId: true,
      awayTeamId: true,
      teamHDifficulty: true,
      teamADifficulty: true,
      kickoffTime: true,
    },
  });

  for (const fx of rows) {
    const home = teamById.get(fx.homeTeamId);
    const away = teamById.get(fx.awayTeamId);
    const kickoffIso = fx.kickoffTime ? fx.kickoffTime.toISOString() : null;

    if (home && away) {
      const homeList = byTeam.get(home.id) ?? [];
      homeList.push({
        opponentCode: away.code,
        opponentShort: away.shortName,
        opponentNameEn: away.name,
        opponentNameAr: away.nameAr,
        isHome: true,
        difficulty: clampFdr(fx.teamHDifficulty),
        kickoffTime: kickoffIso,
      });
      byTeam.set(home.id, homeList);

      const awayList = byTeam.get(away.id) ?? [];
      awayList.push({
        opponentCode: home.code,
        opponentShort: home.shortName,
        opponentNameEn: home.name,
        opponentNameAr: home.nameAr,
        isHome: false,
        difficulty: clampFdr(fx.teamADifficulty),
        kickoffTime: kickoffIso,
      });
      byTeam.set(away.id, awayList);
    }
  }

  return byTeam;
}

async function loadReactionCountsForPressConferences(
  ids: string[]
): Promise<Map<string, { total: number; counts: ReactionCountsMap }>> {
  const result = new Map<string, { total: number; counts: ReactionCountsMap }>();
  if (ids.length === 0) return result;

  const grouped = await prisma.contentReaction.groupBy({
    by: ["pressConferenceId", "type"],
    where: { pressConferenceId: { in: ids } },
    _count: { _all: true },
  });

  for (const row of grouped) {
    if (!row.pressConferenceId) continue;
    const rType = row.type as EditorialReactionType;
    if (!VALID_REACTIONS_SET.has(rType)) continue;
    let entry = result.get(row.pressConferenceId);
    if (!entry) {
      entry = { total: 0, counts: emptyReactionCounts() };
      result.set(row.pressConferenceId, entry);
    }
    const count = row._count._all;
    entry.counts[rType] = count;
    entry.total += count;
  }

  return result;
}

function hasUsableBody(html: string | null): boolean {
  if (!html) return false;
  if (extractPlainTextFromHtml(html).length > 0) return true;
  return /<img\b|data-player-card=|data-inline-player-banner=/i.test(html);
}

function mapPressRow(
  row: RawPressRow,
  fixturesByTeam: Map<number, PressConferenceFixtureChip[]>,
  reactionsMap: Map<string, { total: number; counts: ReactionCountsMap }>,
  inlinePlayersMap?: Map<number, InlinePlayerHydrationData>
): PressConferenceItem {
  const rawAr = row.bodyAr ?? row.quotesAr ?? null;
  const rawEn = row.bodyEn ?? row.quotesEn ?? null;

  const cleanAr = rawAr
    ? sanitizeEditorialHtml(normalizeSocialPastedHtml(rawAr))
    : null;
  const cleanEn = rawEn
    ? sanitizeEditorialHtml(normalizeSocialPastedHtml(rawEn))
    : null;

  const hydratedAr =
    inlinePlayersMap && cleanAr
      ? renderHydratedPlayerCardsInHtml(cleanAr, "ar", inlinePlayersMap)
      : cleanAr;
  const hydratedEn =
    inlinePlayersMap && cleanEn
      ? renderHydratedPlayerCardsInHtml(cleanEn, "en", inlinePlayersMap)
      : cleanEn;

  const reactionSummary = reactionsMap.get(row.id) ?? {
    total: 0,
    counts: emptyReactionCounts(),
  };

  return {
    id: row.id,
    gameweekId: row.gameweekId,
    team: toClubBadge(row.team),
    status: row.status,
    coverImageUrl: normalizeLegacyLocalMediaUrl(row.coverImageUrl),
    bodyAr: hydratedAr,
    bodyEn: hydratedEn,
    hasAr: hasUsableBody(hydratedAr),
    hasEn: hasUsableBody(hydratedEn),
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    telegramNotifiedAt: row.telegramNotifiedAt
      ? row.telegramNotifiedAt.toISOString()
      : null,
    fixtures: fixturesByTeam.get(row.teamId) ?? [],
    reactions: reactionSummary,
  };
}

// ---------------------------------------------------------------------------
// Public Press Conferences Feed (Auto-Resolved Active GW)
// ---------------------------------------------------------------------------

export async function queryPublicPressConferences(): Promise<PressConferencesHubData> {
  const [gameweeks, teams, publishedCounts] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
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
    prisma.pressConference.groupBy({
      by: ["gameweekId"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);

  const countByGw = new Map<number, number>();
  for (const row of publishedCounts) {
    countByGw.set(row.gameweekId, row._count._all);
  }

  const { gameweekId, upcomingGameweekId, isShowingPreviousGw } =
    resolvePublicActivePressGameweekId(gameweeks, countByGw);

  const [rows, fixturesByTeam] = await Promise.all([
    prisma.pressConference.findMany({
      where: {
        gameweekId,
        status: "PUBLISHED",
      },
      orderBy: [{ updatedAt: "desc" }, { publishedAt: "desc" }],
      select: PRESS_SELECT,
    }),
    loadGwFixturesByTeam(gameweekId, teams),
  ]);

  const inlineIds = extractInlinePlayerIdsFromRows(
    rows.map((r) => ({
      bodyAr: r.bodyAr ?? r.quotesAr,
      bodyEn: r.bodyEn ?? r.quotesEn,
    }))
  );

  const [reactionsMap, inlinePlayersMap] = await Promise.all([
    loadReactionCountsForPressConferences(rows.map((r) => r.id)),
    loadInlinePlayerHydrationMap(inlineIds),
  ]);

  const items = rows.map((row) =>
    mapPressRow(row, fixturesByTeam, reactionsMap, inlinePlayersMap)
  );

  return {
    gameweekId,
    upcomingGameweekId,
    isShowingPreviousGw,
    items,
  };
}

export const getPublicPressConferences = cachedRead(
  queryPublicPressConferences,
  ["press-conferences-public-v2"],
  { revalidate: 60, tags: [TAGS.content, TAGS.bootstrap, TAGS.fixtures] }
);

// ---------------------------------------------------------------------------
// Press Conference Reactions Helpers (used by `/api/reactions`)
// ---------------------------------------------------------------------------

export async function getViewerReactionForPressConference(
  pressConferenceId: string,
  visitorKey: string | null
): Promise<EditorialReactionType | null> {
  if (!visitorKey) return null;
  const hit = await prisma.contentReaction.findUnique({
    where: {
      pressConferenceId_visitorKey: {
        pressConferenceId,
        visitorKey,
      },
    },
    select: { type: true },
  });
  const t = hit?.type as EditorialReactionType | undefined;
  return t && VALID_REACTIONS_SET.has(t) ? t : null;
}

export async function getLivePressReactionSummary(
  pressConferenceId: string,
  visitorKey: string | null
): Promise<{
  total: number;
  counts: ReactionCountsMap;
  viewerReaction: EditorialReactionType | null;
}> {
  const [map, viewerReaction] = await Promise.all([
    loadReactionCountsForPressConferences([pressConferenceId]),
    getViewerReactionForPressConference(pressConferenceId, visitorKey),
  ]);

  const entry = map.get(pressConferenceId) ?? {
    total: 0,
    counts: emptyReactionCounts(),
  };

  return {
    total: entry.total,
    counts: entry.counts,
    viewerReaction,
  };
}

export async function getBatchPressReactionSummaries(
  ids: string[],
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
  const uniqueIds = [...new Set(ids.filter(Boolean))].slice(0, 40);
  if (uniqueIds.length === 0) return {};

  const [countsMap, viewerRows] = await Promise.all([
    loadReactionCountsForPressConferences(uniqueIds),
    visitorKey
      ? prisma.contentReaction.findMany({
          where: {
            pressConferenceId: { in: uniqueIds },
            visitorKey,
          },
          select: { pressConferenceId: true, type: true },
        })
      : Promise.resolve([]),
  ]);

  const viewerById = new Map<string, EditorialReactionType>();
  for (const vr of viewerRows) {
    const t = vr.type as EditorialReactionType;
    if (vr.pressConferenceId && VALID_REACTIONS_SET.has(t)) {
      viewerById.set(vr.pressConferenceId, t);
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
      viewerReaction: viewerById.get(id) ?? null,
    };
  }

  return out;
}

// ---------------------------------------------------------------------------
// Admin Press Conferences Studio Queries (Live Uncached)
// ---------------------------------------------------------------------------

export async function getAdminPressConferencesBoard(
  requestedGwId?: number | null
): Promise<AdminPressBoardData> {
  const [gameweeks, teams, publishedCounts] = await Promise.all([
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    prisma.team.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
    prisma.pressConference.groupBy({
      by: ["gameweekId"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
  ]);

  const countByGw = new Map<number, number>();
  for (const row of publishedCounts) {
    countByGw.set(row.gameweekId, row._count._all);
  }

  const defaultGameweekId = resolveDefaultPressGameweekId(gameweeks);
  const validGwSet = new Set(gameweeks.map((g) => g.id));
  const gameweekId =
    requestedGwId && validGwSet.has(requestedGwId)
      ? requestedGwId
      : defaultGameweekId;

  const [entries, fixturesByTeam] = await Promise.all([
    prisma.pressConference.findMany({
      where: { gameweekId },
      select: PRESS_SELECT,
    }),
    loadGwFixturesByTeam(gameweekId, teams),
  ]);

  const reactionsMap = await loadReactionCountsForPressConferences(
    entries.map((e) => e.id)
  );
  const entryByTeamId = new Map<number, PressConferenceItem>();
  for (const row of entries) {
    entryByTeamId.set(
      row.teamId,
      mapPressRow(row, fixturesByTeam, reactionsMap)
    );
  }

  let published = 0;
  let drafts = 0;
  const clubs = teams.map((team) => {
    const entry = entryByTeamId.get(team.id) ?? null;
    if (entry?.status === "PUBLISHED") published += 1;
    else if (entry) drafts += 1;
    return {
      team: toClubBadge(team),
      fixtures: fixturesByTeam.get(team.id) ?? [],
      entry,
    };
  });

  const gwOptions: PressGameweekOption[] = gameweeks.map((g) => ({
    id: g.id,
    isCurrent: g.isCurrent,
    isNext: g.isNext,
    finished: g.finished,
    publishedCount: countByGw.get(g.id) ?? 0,
  }));

  return {
    gameweekId,
    defaultGameweekId,
    gameweeks: gwOptions,
    clubs,
    kpis: {
      published,
      drafts,
      remaining: Math.max(0, teams.length - published - drafts),
    },
  };
}

export async function getAdminPressConferenceEditorData(
  requestedGwId: number | null,
  requestedTeamId: number | null
): Promise<{
  gameweekId: number;
  teamId: number;
  fixturesByTeam: Record<number, PressConferenceFixtureChip[]>;
  existing: PressConferenceItem | null;
  bootstrap: AdminEditorBootstrap;
}> {
  const [bootstrap, gameweeks, teams] = await Promise.all([
    getAdminEditorBootstrap(),
    prisma.gameweek.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        deadlineTime: true,
        isCurrent: true,
        isNext: true,
        finished: true,
      },
    }),
    prisma.team.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        code: true,
        shortName: true,
        name: true,
        nameAr: true,
      },
    }),
  ]);

  const defaultGwId = resolveDefaultPressGameweekId(gameweeks);
  const validGwSet = new Set(gameweeks.map((g) => g.id));
  const gameweekId =
    requestedGwId && validGwSet.has(requestedGwId)
      ? requestedGwId
      : defaultGwId;

  const validTeamSet = new Set(teams.map((t) => t.id));
  const teamId =
    requestedTeamId && validTeamSet.has(requestedTeamId)
      ? requestedTeamId
      : (teams[0]?.id ?? 1);

  const [existingRow, fixturesMap] = await Promise.all([
    prisma.pressConference.findUnique({
      where: {
        teamId_gameweekId: {
          teamId,
          gameweekId,
        },
      },
      select: PRESS_SELECT,
    }),
    loadGwFixturesByTeam(gameweekId, teams),
  ]);

  const reactionsMap = existingRow
    ? await loadReactionCountsForPressConferences([existingRow.id])
    : new Map<string, { total: number; counts: ReactionCountsMap }>();

  const existing = existingRow
    ? mapPressRow(existingRow, fixturesMap, reactionsMap)
    : null;

  const fixturesByTeam: Record<number, PressConferenceFixtureChip[]> = {};
  for (const [tid, list] of fixturesMap.entries()) {
    fixturesByTeam[tid] = list;
  }

  return {
    gameweekId,
    teamId,
    fixturesByTeam,
    existing,
    bootstrap,
  };
}

// ---------------------------------------------------------------------------
// Telegram Broadcast Helper (AR/EN Channels + Personal Bot `notifyPressConf`)
// ---------------------------------------------------------------------------

function extractAllImagesFromHtml(html: string | null | undefined): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const re = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  for (const m of html.matchAll(re)) {
    const raw = m[1]?.trim();
    if (!raw) continue;
    const normalized = normalizeLegacyLocalMediaUrl(raw) ?? raw;
    if (!urls.includes(normalized)) urls.push(normalized);
  }
  return urls;
}

export async function dispatchPressConferenceTelegramNotification(
  pressConferenceId: string,
  options?: { force?: boolean }
): Promise<number> {
  if (!hasTelegramBotToken()) return 0;

  const force = Boolean(options?.force);

  const entry = await prisma.pressConference.findUnique({
    where: { id: pressConferenceId },
    select: {
      id: true,
      gameweekId: true,
      status: true,
      coverImageUrl: true,
      bodyAr: true,
      bodyEn: true,
      team: {
        select: {
          name: true,
          nameAr: true,
          shortName: true,
        },
      },
    },
  });

  if (!entry || entry.status !== "PUBLISHED") return 0;

  const settings = await querySocialSettings();
  const normalizedCover = normalizeLegacyLocalMediaUrl(entry.coverImageUrl);
  const arBodyImgs = extractAllImagesFromHtml(entry.bodyAr);
  const enBodyImgs = extractAllImagesFromHtml(entry.bodyEn);

  const resolveImagesForLocale = (targetLocale: Locale): string[] => {
    const bodyImgs =
      targetLocale === "en" && enBodyImgs.length > 0 ? enBodyImgs : arBodyImgs;
    if (normalizedCover) {
      return [
        normalizedCover,
        ...bodyImgs.filter((url) => url !== normalizedCover),
      ];
    }
    return bodyImgs;
  };

  const sendPayloadToChat = async (
    chatId: bigint | number | string,
    targetLocale: Locale
  ) => {
    const targetDict = getDictionary(targetLocale);
    const clubLabel = clubDisplayName(
      {
        name: entry.team.name,
        shortName: entry.team.shortName,
        nameAr: entry.team.nameAr,
      },
      targetLocale,
      targetDict
    );
    const bodyHtml =
      targetLocale === "en"
        ? entry.bodyEn || entry.bodyAr
        : entry.bodyAr || entry.bodyEn;

    const formatted = formatPressConferenceTelegramMessage({
      locale: targetLocale,
      gameweekId: entry.gameweekId,
      clubLabel,
      clubShort: entry.team.shortName,
      bodyHtml,
    });

    const localeImages = resolveImagesForLocale(targetLocale);

    if (localeImages.length >= 2) {
      return sendTelegramPhotoAlbum({
        chatId,
        imageUrls: localeImages,
        captionHtml: formatted.html,
        button: formatted.button,
      });
    }

    return sendTelegramRichDetailed({
      chatId,
      html: formatted.html,
      imageUrl: localeImages[0] ?? null,
      button: formatted.button,
    });
  };

  let totalDelivered = 0;
  const arClubLabel = clubDisplayName(
    {
      name: entry.team.name,
      shortName: entry.team.shortName,
      nameAr: entry.team.nameAr,
    },
    "ar",
    getDictionary("ar")
  );
  const enClubLabel = clubDisplayName(
    {
      name: entry.team.name,
      shortName: entry.team.shortName,
      nameAr: entry.team.nameAr,
    },
    "en",
    getDictionary("en")
  );
  const auditTitleAr = `${arClubLabel} — GW${entry.gameweekId}`;
  const auditTitleEn = `${enClubLabel} — GW${entry.gameweekId}`;
  const summaryRef = `gw${entry.gameweekId}-${entry.team.shortName.toLowerCase()}`;

  // 1. Arabic Public Channel
  if (settings.telegramChannelArId) {
    const dedupKey = `press:${entry.id}:CHANNEL_AR`;
    const exists =
      !force &&
      Boolean(
        await prisma.socialBroadcastLog.findUnique({
          where: { dedupKey },
          select: { id: true },
        })
      );
    if (!exists) {
      const res = await sendPayloadToChat(settings.telegramChannelArId, "ar");
      if (res.ok) totalDelivered += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRESS_CONFERENCE",
        target: "CHANNEL_AR",
        locale: "ar",
        title: auditTitleAr,
        summary: summaryRef,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
        metadata: {
          pressConferenceId: entry.id,
          gameweekId: entry.gameweekId,
          club: entry.team.shortName,
        },
      });
    }
  }

  // 2. English Public Channel
  if (settings.telegramChannelEnId) {
    const dedupKey = `press:${entry.id}:CHANNEL_EN`;
    const exists =
      !force &&
      Boolean(
        await prisma.socialBroadcastLog.findUnique({
          where: { dedupKey },
          select: { id: true },
        })
      );
    if (!exists) {
      const res = await sendPayloadToChat(settings.telegramChannelEnId, "en");
      if (res.ok) totalDelivered += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRESS_CONFERENCE",
        target: "CHANNEL_EN",
        locale: "en",
        title: auditTitleEn,
        summary: summaryRef,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
        metadata: {
          pressConferenceId: entry.id,
          gameweekId: entry.gameweekId,
          club: entry.team.shortName,
        },
      });
    }
  }

  // 3. Personal Bot Subscribers (`notifyPressConf: true`)
  if (settings.enableBotPersonalAlerts) {
    const botDedupKey = `press:${entry.id}:BOT_USERS`;
    const botAlreadySent =
      !force &&
      Boolean(
        await prisma.socialBroadcastLog.findUnique({
          where: { dedupKey: botDedupKey },
          select: { id: true },
        })
      );

    if (!botAlreadySent) {
      const links = await prisma.telegramLink.findMany({
        where: {
          active: true,
          user: {
            OR: [
              { preferences: null },
              { preferences: { notifyPressConf: true } },
            ],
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

      if (links.length > 0) {
        const batch = await sendTelegramBatch(links, async (sub) => {
          const targetLocale: Locale =
            (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
              ? "en"
              : "ar";
          return sendPayloadToChat(sub.chatId, targetLocale);
        });

        totalDelivered += batch.sentCount;

        await prisma.notificationLog
          .createMany({
            data: batch.results.map(({ recipient, result }) => ({
              userId: recipient.userId,
              type: "PRESS_CONFERENCE",
              payload: {
                pressConferenceId: entry.id,
                gameweekId: entry.gameweekId,
                club: entry.team.shortName,
              },
              sentAt: result.ok ? new Date() : null,
              status: result.ok ? "SENT" : "FAILED",
              error: result.description ?? null,
            })),
          })
          .catch(() => {
            // Non-fatal
          });

        await recordSocialBroadcastLog({
          dedupKey: force ? null : botDedupKey,
          type: "PRESS_CONFERENCE",
          target: "BOT_USERS",
          locale: "ar",
          title: auditTitleAr,
          summary: summaryRef,
          sentCount: batch.sentCount,
          failedCount: batch.failedCount,
          metadata: {
            pressConferenceId: entry.id,
            gameweekId: entry.gameweekId,
            club: entry.team.shortName,
            blockedCount: batch.blockedUserIds.length,
          },
        });
      }
    }
  }

  if (totalDelivered > 0) {
    await prisma.pressConference.update({
      where: { id: entry.id },
      data: { telegramNotifiedAt: new Date() },
      select: { id: true },
    });
  }

  return totalDelivered;
}

export function isValidPressReactionType(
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
