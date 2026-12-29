import type { DeadlineTier, NotifyType, Prisma } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { fetchManagerPicks } from "@/lib/fpl-api";
import {
  CACHE_KEYS,
  CACHE_TTL_SECONDS,
  cacheGet,
  cacheSet,
  tryAcquireLock,
} from "@/lib/fpl-cache";
import { loadManagerGwPicks } from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import { headR2Object, isR2Configured, R2_KEYS } from "@/lib/r2-storage";
import {
  hasTelegramBotToken,
  sendTelegramBatch,
  sendTelegramRichDetailed,
} from "@/lib/telegram";
import {
  formatDeadlineLockedMessage,
  formatDeadlineReminderMessage,
  formatGameweekUpdatedMessage,
  formatOfficialPriceChangesMessage,
  formatPreMidnightPriceWarningMessage,
  type PriceMoverTelegramItem,
  type PricePredictionTelegramItem,
  type SquadAvailabilityFlag,
} from "@/lib/telegram-formatters";
import { loadPriceChangesBoard } from "./price-changes";
import {
  renderPriceChangesCardBuffer,
  type PriceCardPlayerRow,
} from "./price-card-image";
import { querySocialSettings } from "./social-settings";

const DEFAULT_USER_DEADLINE_TIERS: readonly DeadlineTier[] = [
  "T24H",
  "T2H",
  "T10M",
];

/**
 * Exact firing windows in minutes-before-deadline for each tier.
 *
 * Upper bounds sit within ~1 minute of the exact target (never 20-25 minutes
 * early), while the lower safety tail guarantees a missed cron tick still
 * catches up cleanly. Strictly deduplicated per `(gwId, tier, target)` via
 * `SocialBroadcastLog.dedupKey` + Redis locks so each tier fires AT MOST ONCE.
 */
const DEADLINE_TIER_WINDOWS: ReadonlyArray<{
  tier: DeadlineTier;
  minMinutes: number;
  maxMinutes: number;
}> = [
  { tier: "T24H", minMinutes: 1420, maxMinutes: 1441 },
  { tier: "T6H", minMinutes: 340, maxMinutes: 361 },
  { tier: "T2H", minMinutes: 105, maxMinutes: 121 },
  { tier: "T1H", minMinutes: 48, maxMinutes: 61 },
  { tier: "T30M", minMinutes: 22, maxMinutes: 31 },
  { tier: "T10M", minMinutes: 3, maxMinutes: 10.5 },
];

type NextDeadlineCacheMeta = {
  gwId: number | null;
  deadlineIso: string | null;
  firstMatchLabel: string | null;
  recentGwId: number | null;
  recentDeadlineIso: string | null;
};

function formatGwAuditTitle(
  locale: Locale,
  gw: number,
  suffix: string
): string {
  const gwTag = format(getDictionary(locale).social.cardGwBadge, { gw });
  return `${gwTag} • ${suffix}`;
}

async function hasBroadcastDedupKey(dedupKey: string): Promise<boolean> {
  const found = await prisma.socialBroadcastLog.findUnique({
    where: { dedupKey },
    select: { id: true },
  });
  return Boolean(found);
}

export async function recordSocialBroadcastLog({
  dedupKey,
  type,
  target,
  locale,
  title,
  summary,
  sentCount,
  failedCount,
  error,
  metadata,
}: {
  dedupKey?: string | null;
  type: NotifyType;
  target: "CHANNEL_AR" | "CHANNEL_EN" | "BOT_USERS";
  locale: Locale;
  title?: string | null;
  summary?: string | null;
  sentCount: number;
  failedCount: number;
  error?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const status = sentCount > 0 ? "SENT" : failedCount > 0 ? "FAILED" : "SENT";
  try {
    await prisma.socialBroadcastLog.create({
      data: {
        dedupKey: dedupKey ?? null,
        type,
        target,
        locale: locale === "en" ? "EN" : "AR",
        title: title?.slice(0, 180) ?? null,
        summary: summary?.slice(0, 600) ?? null,
        sentCount,
        failedCount,
        status,
        error: error?.slice(0, 300) ?? null,
        metadata: metadata
          ? (metadata as unknown as Prisma.InputJsonValue)
          : undefined,
      },
      select: { id: true },
    });
  } catch (err) {
    // Unique constraint conflict on dedupKey means another concurrent worker logged it
    console.warn("[social-log] create skipped:", err);
  }
}

async function resolveManagerSquadPlayerIds(
  managerId: number | null | undefined,
  activeGw: number
): Promise<Set<number> | undefined> {
  if (!managerId || managerId <= 0) return undefined;
  try {
    const picks = await loadManagerGwPicks(managerId, activeGw);
    if (!picks || picks.data.picks.length === 0) return undefined;
    return new Set(picks.data.picks.map((p) => p.element));
  } catch {
    return undefined;
  }
}

/**
 * Dispatches Official Nightly Price Changes to:
 * 1. Public Arabic Telegram Channel (with Arabic PNG Card)
 * 2. Public English Telegram Channel (with English PNG Card)
 * 3. Subscribed Personal Bot users (with personalized squad highlight!)
 */
export async function dispatchOfficialPriceChangesBroadcast(options?: {
  changeDate?: string;
  force?: boolean;
}): Promise<{
  ok: boolean;
  skipped?: string;
  changeDate: string;
  risersCount: number;
  fallersCount: number;
  sentCount: number;
  failedCount: number;
}> {
  const force = Boolean(options?.force);
  const todayUtc = new Date().toISOString().slice(0, 10);
  let changeDate = options?.changeDate ?? todayUtc;

  if (!hasTelegramBotToken()) {
    return {
      ok: false,
      skipped: "missing_bot_token",
      changeDate,
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  const settings = await querySocialSettings();
  if (!force && !settings.autoSendOfficialPrices) {
    return {
      ok: true,
      skipped: "disabled_in_settings",
      changeDate,
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  if (!force) {
    const locked = await tryAcquireLock(
      CACHE_KEYS.priceChangesNotifyLock(changeDate),
      180
    );
    if (!locked) {
      return {
        ok: true,
        skipped: "locked",
        changeDate,
        risersCount: 0,
        fallersCount: 0,
        sentCount: 0,
        failedCount: 0,
      };
    }
  }

  // Load events for changeDate (or latest available date if forced manually)
  let events = await prisma.priceChangeEvent.findMany({
    where: { changeDate },
    include: {
      player: {
        select: {
          id: true,
          code: true,
          webName: true,
          selectedByPercent: true,
          team: { select: { code: true, shortName: true } },
          position: { select: { shortName: true } },
        },
      },
    },
  });

  if (events.length === 0 && force && !options?.changeDate) {
    const latest = await prisma.priceChangeEvent.findFirst({
      orderBy: [{ changeDate: "desc" }],
      select: { changeDate: true },
    });
    if (latest) {
      changeDate = latest.changeDate;
      events = await prisma.priceChangeEvent.findMany({
        where: { changeDate },
        include: {
          player: {
            select: {
              id: true,
              code: true,
              webName: true,
              selectedByPercent: true,
              team: { select: { code: true, shortName: true } },
              position: { select: { shortName: true } },
            },
          },
        },
      });
    }
  }

  // Fallback for manual Admin push on a day with no PriceChangeEvent rows yet:
  // inspect current GW `costChangeEvent !== 0` from players mirror.
  let risers: PriceCardPlayerRow[] = [];
  let fallers: PriceCardPlayerRow[] = [];
  let gameweekId = events[0]?.gameweekId ?? 1;

  if (events.length > 0) {
    for (const ev of events) {
      const own =
        ev.player.selectedByPercent !== null &&
        ev.player.selectedByPercent !== undefined
          ? Number(ev.player.selectedByPercent)
          : 0;
      const row: PriceCardPlayerRow = {
        id: ev.player.id,
        code: ev.player.code,
        webName: ev.player.webName,
        teamCode: ev.player.team.code,
        teamShort: ev.player.team.shortName,
        positionShort: ev.player.position.shortName,
        oldCost: ev.oldCost,
        newCost: ev.newCost,
        delta: ev.delta,
        selectedByPercent: Number.isFinite(own) ? own : 0,
      };
      if (ev.delta > 0) risers.push(row);
      else if (ev.delta < 0) fallers.push(row);
    }
  } else if (force) {
    const { board } = await loadPriceChangesBoard();
    gameweekId = board.activeGw;
    for (const p of board.players) {
      if (p.costChangeEvent === 0) continue;
      const row: PriceCardPlayerRow = {
        id: p.id,
        code: p.code,
        webName: p.webName,
        teamCode: p.teamCode,
        teamShort: p.teamShort,
        positionShort: p.positionShort,
        oldCost: p.nowCost - p.costChangeEvent,
        newCost: p.nowCost,
        delta: p.costChangeEvent,
        selectedByPercent: p.selectedByPercent,
      };
      if (p.costChangeEvent > 0) risers.push(row);
      else fallers.push(row);
    }
  }

  if (risers.length === 0 && fallers.length === 0) {
    return {
      ok: true,
      skipped: "no_changes",
      changeDate,
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  if (!events[0]?.gameweekId) {
    const activeGwRow = await prisma.gameweek.findFirst({
      where: { OR: [{ isCurrent: true }, { isNext: true }] },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    gameweekId = activeGwRow?.id ?? gameweekId;
  }

  risers = risers.sort(
    (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
  );
  fallers = fallers.sort(
    (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
  );

  const toTgItem = (p: PriceCardPlayerRow): PriceMoverTelegramItem => ({
    playerId: p.id,
    webName: p.webName,
    teamShort: p.teamShort,
    positionShort: p.positionShort,
    oldCost: p.oldCost,
    newCost: p.newCost,
    delta: p.delta,
    selectedByPercent: p.selectedByPercent,
  });

  const tgRisers = risers.map(toTgItem);
  const tgFallers = fallers.map(toTgItem);

  const botSubscribers = settings.enableBotPersonalAlerts
    ? await prisma.telegramLink.findMany({
        where: {
          active: true,
          user: {
            OR: [
              { preferences: null },
              { preferences: { notifyPriceChanges: true } },
            ],
          },
        },
        select: {
          chatId: true,
          userId: true,
          user: {
            select: {
              locale: true,
              fplManagerId: true,
              preferences: { select: { locale: true } },
            },
          },
        },
      })
    : [];

  const needsArCard =
    Boolean(settings.telegramChannelArId) ||
    botSubscribers.some(
      (s) => (s.user.preferences?.locale ?? s.user.locale) !== "EN"
    );
  const needsEnCard =
    Boolean(settings.telegramChannelEnId) ||
    botSubscribers.some(
      (s) => (s.user.preferences?.locale ?? s.user.locale) === "EN"
    );

  const [arCardBuf, enCardBuf] = await Promise.all([
    needsArCard
      ? renderPriceChangesCardBuffer({
          locale: "ar",
          mode: "official",
          aspect: "portrait",
          gameweekId,
          dateLabel: changeDate,
          risers,
          fallers,
        }).catch(() => null)
      : Promise.resolve(null),
    needsEnCard
      ? renderPriceChangesCardBuffer({
          locale: "en",
          mode: "official",
          aspect: "portrait",
          gameweekId,
          dateLabel: changeDate,
          risers,
          fallers,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  let totalSent = 0;
  let totalFailed = 0;

  // 1. Arabic Public Channel
  if (settings.telegramChannelArId) {
    const dedupKey = `price-official:${changeDate}:CHANNEL_AR`;
    const alreadySent = !force && (await hasBroadcastDedupKey(dedupKey));
    if (!alreadySent) {
      const msg = formatOfficialPriceChangesMessage({
        locale: "ar",
        gameweekId,
        changeDate,
        risers: tgRisers,
        fallers: tgFallers,
      });
      const res = await sendTelegramRichDetailed({
        chatId: settings.telegramChannelArId,
        html: msg.html,
        photoBuffer: arCardBuf,
        photoFilename: `doctorfpl-prices-ar-${changeDate}.png`,
        button: msg.button,
      });
      if (res.ok) totalSent += 1;
      else totalFailed += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRICE_CHANGE",
        target: "CHANNEL_AR",
        locale: "ar",
        title: formatGwAuditTitle("ar", gameweekId, changeDate),
        summary: `▲ ${risers.length} | ▼ ${fallers.length}`,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
        metadata: { changeDate, gameweekId, risers: risers.length, fallers: fallers.length },
      });
    }
  }

  // 2. English Public Channel
  if (settings.telegramChannelEnId) {
    const dedupKey = `price-official:${changeDate}:CHANNEL_EN`;
    const alreadySent = !force && (await hasBroadcastDedupKey(dedupKey));
    if (!alreadySent) {
      const msg = formatOfficialPriceChangesMessage({
        locale: "en",
        gameweekId,
        changeDate,
        risers: tgRisers,
        fallers: tgFallers,
      });
      const res = await sendTelegramRichDetailed({
        chatId: settings.telegramChannelEnId,
        html: msg.html,
        photoBuffer: enCardBuf,
        photoFilename: `doctorfpl-prices-en-${changeDate}.png`,
        button: msg.button,
      });
      if (res.ok) totalSent += 1;
      else totalFailed += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRICE_CHANGE",
        target: "CHANNEL_EN",
        locale: "en",
        title: formatGwAuditTitle("ar", gameweekId, changeDate),
        summary: `▲ ${risers.length} | ▼ ${fallers.length}`,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
        metadata: { changeDate, gameweekId, risers: risers.length, fallers: fallers.length },
      });
    }
  }

  // 3. Personal Bot Subscribers (with personalized squad highlight!)
  if (botSubscribers.length > 0) {
    const botDedupKey = `price-official:${changeDate}:BOT_USERS`;
    const alreadySentBot = !force && (await hasBroadcastDedupKey(botDedupKey));
    if (!alreadySentBot) {
      const batch = await sendTelegramBatch(botSubscribers, async (sub) => {
        const targetLocale: Locale =
          (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
            ? "en"
            : "ar";
        const ownedIds = await resolveManagerSquadPlayerIds(
          sub.user.fplManagerId,
          gameweekId
        );
        const msg = formatOfficialPriceChangesMessage({
          locale: targetLocale,
          gameweekId,
          changeDate,
          risers: tgRisers,
          fallers: tgFallers,
          ownedPlayerIds: ownedIds,
        });
        return sendTelegramRichDetailed({
          chatId: sub.chatId,
          html: msg.html,
          photoBuffer: targetLocale === "en" ? enCardBuf : arCardBuf,
          photoFilename: `doctorfpl-prices-${targetLocale}-${changeDate}.png`,
          button: msg.button,
        });
      });

      totalSent += batch.sentCount;
      totalFailed += batch.failedCount;

      if (batch.results.length > 0) {
        await prisma.notificationLog
          .createMany({
            data: batch.results.map(({ recipient, result }) => ({
              userId: recipient.userId,
              type: "PRICE_CHANGE",
              payload: { changeDate, gameweekId },
              sentAt: result.ok ? new Date() : null,
              status: result.ok ? "SENT" : "FAILED",
              error: result.description ?? null,
            })),
          })
          .catch(() => {
            // Non-fatal
          });
      }

      await recordSocialBroadcastLog({
        dedupKey: force ? null : botDedupKey,
        type: "PRICE_CHANGE",
        target: "BOT_USERS",
        locale: "ar",
        title: formatGwAuditTitle("ar", gameweekId, changeDate),
        summary: `▲ ${risers.length} | ▼ ${fallers.length}`,
        sentCount: batch.sentCount,
        failedCount: batch.failedCount,
        metadata: { changeDate, gameweekId, blockedCount: batch.blockedUserIds.length },
      });
    }
  }

  return {
    ok: true,
    changeDate,
    risersCount: risers.length,
    fallersCount: fallers.length,
    sentCount: totalSent,
    failedCount: totalFailed,
  };
}

/**
 * Dispatches Pre-Midnight 95%+ Price Predictions Warning (`~leadHours` before
 * the daily 00:00 UTC price update) to AR Channel, EN Channel, and Personal Bot
 * subscribers (highlighting players in the user's own squad!).
 */
export async function dispatchPreMidnightPriceWarningBroadcast(options?: {
  force?: boolean;
}): Promise<{
  ok: boolean;
  skipped?: string;
  risersCount: number;
  fallersCount: number;
  sentCount: number;
  failedCount: number;
}> {
  const force = Boolean(options?.force);

  if (!hasTelegramBotToken()) {
    return {
      ok: false,
      skipped: "missing_bot_token",
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  const settings = await querySocialSettings();
  if (!force && !settings.autoSendPreMidnightPrices) {
    return {
      ok: true,
      skipped: "disabled_in_settings",
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  const { board } = await loadPriceChangesBoard();
  const nextDeadlineMs = Date.parse(board.nextDeadlineIso);
  const nowMs = Date.now();
  const hoursLeft = Number.isFinite(nextDeadlineMs)
    ? (nextDeadlineMs - nowMs) / 3_600_000
    : -1;

  if (
    !force &&
    (hoursLeft < 0.35 || hoursLeft > settings.preMidnightLeadHours + 0.65)
  ) {
    return {
      ok: true,
      skipped: "outside_lead_window",
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  const targetDate = board.nextDeadlineIso.slice(0, 10);

  if (!force) {
    const locked = await tryAcquireLock(
      CACHE_KEYS.pricePredictionNotifyLock(targetDate),
      180
    );
    if (!locked) {
      return {
        ok: true,
        skipped: "locked",
        risersCount: 0,
        fallersCount: 0,
        sentCount: 0,
        failedCount: 0,
      };
    }
  }

  const risersRaw = board.players
    .filter(
      (p) =>
        !p.lockedUntilIso &&
        (p.priceChangePercent >= 92 || p.tonightLikelihood >= 4)
    )
    .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
    .slice(0, 10);

  const fallersRaw = board.players
    .filter(
      (p) =>
        !p.lockedUntilIso &&
        (p.priceChangePercent <= -92 || p.tonightLikelihood <= -4)
    )
    .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
    .slice(0, 10);

  if (risersRaw.length === 0 && fallersRaw.length === 0) {
    return {
      ok: true,
      skipped: "no_imminent_movers",
      risersCount: 0,
      fallersCount: 0,
      sentCount: 0,
      failedCount: 0,
    };
  }

  const toCardRow = (
    p: (typeof risersRaw)[number],
    delta: number
  ): PriceCardPlayerRow => ({
    id: p.id,
    code: p.code,
    webName: p.webName,
    teamCode: p.teamCode,
    teamShort: p.teamShort,
    positionShort: p.positionShort,
    oldCost: p.nowCost,
    newCost: p.nowCost,
    delta,
    priceChangePercent: p.priceChangePercent,
    selectedByPercent: p.selectedByPercent,
  });

  const toPredictTg = (
    p: (typeof risersRaw)[number]
  ): PricePredictionTelegramItem => ({
    playerId: p.id,
    webName: p.webName,
    teamShort: p.teamShort,
    nowCost: p.nowCost,
    priceChangePercent: p.priceChangePercent,
    tonightLikelihood: p.tonightLikelihood,
    selectedByPercent: p.selectedByPercent,
  });

  const cardRisers = risersRaw.map((p) => toCardRow(p, 1));
  const cardFallers = fallersRaw.map((p) => toCardRow(p, -1));
  const tgRisers = risersRaw.map(toPredictTg);
  const tgFallers = fallersRaw.map(toPredictTg);
  const leadHoursDisplay = Math.max(
    1,
    Math.round(hoursLeft > 0 ? hoursLeft : settings.preMidnightLeadHours)
  );

  const botSubscribers = settings.enableBotPersonalAlerts
    ? await prisma.telegramLink.findMany({
        where: {
          active: true,
          user: {
            OR: [
              { preferences: null },
              { preferences: { notifyPricePredictions: true } },
            ],
          },
        },
        select: {
          chatId: true,
          userId: true,
          user: {
            select: {
              locale: true,
              fplManagerId: true,
              preferences: { select: { locale: true } },
            },
          },
        },
      })
    : [];

  const needsArCard =
    Boolean(settings.telegramChannelArId) ||
    botSubscribers.some(
      (s) => (s.user.preferences?.locale ?? s.user.locale) !== "EN"
    );
  const needsEnCard =
    Boolean(settings.telegramChannelEnId) ||
    botSubscribers.some(
      (s) => (s.user.preferences?.locale ?? s.user.locale) === "EN"
    );

  const [arCardBuf, enCardBuf] = await Promise.all([
    needsArCard
      ? renderPriceChangesCardBuffer({
          locale: "ar",
          mode: "predictions",
          aspect: "portrait",
          gameweekId: board.activeGw,
          dateLabel: targetDate,
          risers: cardRisers,
          fallers: cardFallers,
        }).catch(() => null)
      : Promise.resolve(null),
    needsEnCard
      ? renderPriceChangesCardBuffer({
          locale: "en",
          mode: "predictions",
          aspect: "portrait",
          gameweekId: board.activeGw,
          dateLabel: targetDate,
          risers: cardRisers,
          fallers: cardFallers,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  let totalSent = 0;
  let totalFailed = 0;

  if (settings.telegramChannelArId) {
    const dedupKey = `price-predict:${targetDate}:CHANNEL_AR`;
    if (force || !(await hasBroadcastDedupKey(dedupKey))) {
      const msg = formatPreMidnightPriceWarningMessage({
        locale: "ar",
        gameweekId: board.activeGw,
        leadHours: leadHoursDisplay,
        risers: tgRisers,
        fallers: tgFallers,
      });
      const res = await sendTelegramRichDetailed({
        chatId: settings.telegramChannelArId,
        html: msg.html,
        photoBuffer: arCardBuf,
        photoFilename: `doctorfpl-predictions-ar-${targetDate}.png`,
        overflowPhotoCaption: msg.photoCaption,
        button: msg.button,
      });
      if (res.ok) totalSent += 1;
      else totalFailed += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRICE_PREDICTION",
        target: "CHANNEL_AR",
        locale: "ar",
        title: formatGwAuditTitle("ar", board.activeGw, targetDate),
        summary: `🔥 ${risersRaw.length} | ❄️ ${fallersRaw.length}`,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
      });
    }
  }

  if (settings.telegramChannelEnId) {
    const dedupKey = `price-predict:${targetDate}:CHANNEL_EN`;
    if (force || !(await hasBroadcastDedupKey(dedupKey))) {
      const msg = formatPreMidnightPriceWarningMessage({
        locale: "en",
        gameweekId: board.activeGw,
        leadHours: leadHoursDisplay,
        risers: tgRisers,
        fallers: tgFallers,
      });
      const res = await sendTelegramRichDetailed({
        chatId: settings.telegramChannelEnId,
        html: msg.html,
        photoBuffer: enCardBuf,
        photoFilename: `doctorfpl-predictions-en-${targetDate}.png`,
        overflowPhotoCaption: msg.photoCaption,
        button: msg.button,
      });
      if (res.ok) totalSent += 1;
      else totalFailed += 1;
      await recordSocialBroadcastLog({
        dedupKey: force ? null : dedupKey,
        type: "PRICE_PREDICTION",
        target: "CHANNEL_EN",
        locale: "en",
        title: formatGwAuditTitle("ar", board.activeGw, targetDate),
        summary: `🔥 ${risersRaw.length} | ❄️ ${fallersRaw.length}`,
        sentCount: res.ok ? 1 : 0,
        failedCount: res.ok ? 0 : 1,
        error: res.description ?? null,
      });
    }
  }

  if (botSubscribers.length > 0) {
    const botDedupKey = `price-predict:${targetDate}:BOT_USERS`;
    if (force || !(await hasBroadcastDedupKey(botDedupKey))) {
      const batch = await sendTelegramBatch(botSubscribers, async (sub) => {
        const targetLocale: Locale =
          (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
            ? "en"
            : "ar";
        const ownedIds = await resolveManagerSquadPlayerIds(
          sub.user.fplManagerId,
          board.activeGw
        );
        const msg = formatPreMidnightPriceWarningMessage({
          locale: targetLocale,
          gameweekId: board.activeGw,
          leadHours: leadHoursDisplay,
          risers: tgRisers,
          fallers: tgFallers,
          ownedPlayerIds: ownedIds,
        });
        return sendTelegramRichDetailed({
          chatId: sub.chatId,
          html: msg.html,
          photoBuffer: targetLocale === "en" ? enCardBuf : arCardBuf,
          photoFilename: `doctorfpl-predictions-${targetLocale}-${targetDate}.png`,
          overflowPhotoCaption: msg.photoCaption,
          button: msg.button,
        });
      });

      totalSent += batch.sentCount;
      totalFailed += batch.failedCount;

      if (batch.results.length > 0) {
        await prisma.notificationLog
          .createMany({
            data: batch.results.map(({ recipient, result }) => ({
              userId: recipient.userId,
              type: "PRICE_PREDICTION",
              payload: { targetDate, gameweekId: board.activeGw },
              sentAt: result.ok ? new Date() : null,
              status: result.ok ? "SENT" : "FAILED",
              error: result.description ?? null,
            })),
          })
          .catch(() => {
            // Non-fatal
          });
      }

      await recordSocialBroadcastLog({
        dedupKey: force ? null : botDedupKey,
        type: "PRICE_PREDICTION",
        target: "BOT_USERS",
        locale: "ar",
        title: formatGwAuditTitle("ar", board.activeGw, targetDate),
        summary: `🔥 ${risersRaw.length} | ❄️ ${fallersRaw.length}`,
        sentCount: batch.sentCount,
        failedCount: batch.failedCount,
      });
    }
  }

  return {
    ok: true,
    risersCount: risersRaw.length,
    fallersCount: fallersRaw.length,
    sentCount: totalSent,
    failedCount: totalFailed,
  };
}

async function loadNextDeadlineCached(): Promise<NextDeadlineCacheMeta> {
  const cached = await cacheGet<NextDeadlineCacheMeta>(
    CACHE_KEYS.nextDeadlineMeta()
  );
  if (cached) {
    // Re-query if cached upcoming deadline just passed so recentGw captures it
    if (
      !cached.value.deadlineIso ||
      Date.parse(cached.value.deadlineIso) > Date.now()
    ) {
      return cached.value;
    }
  }

  const now = new Date();
  const recentCutoff = new Date(now.getTime() - 180 * 60_000);

  const [nextGw, recentGw] = await Promise.all([
    prisma.gameweek.findFirst({
      where: { deadlineTime: { gt: now } },
      orderBy: { deadlineTime: "asc" },
      select: { id: true, deadlineTime: true },
    }),
    prisma.gameweek.findFirst({
      where: {
        deadlineTime: {
          lte: now,
          gte: recentCutoff,
        },
      },
      orderBy: { deadlineTime: "desc" },
      select: { id: true, deadlineTime: true },
    }),
  ]);

  let firstMatchLabel: string | null = null;
  if (nextGw) {
    const firstFixture = await prisma.fixture.findFirst({
      where: { gameweekId: nextGw.id, kickoffTime: { not: null } },
      orderBy: { kickoffTime: "asc" },
      select: {
        homeTeam: { select: { shortName: true } },
        awayTeam: { select: { shortName: true } },
      },
    });
    firstMatchLabel = firstFixture
      ? `${firstFixture.homeTeam.shortName} vs ${firstFixture.awayTeam.shortName}`
      : null;
  }

  const meta: NextDeadlineCacheMeta = {
    gwId: nextGw?.id ?? null,
    deadlineIso: nextGw ? nextGw.deadlineTime.toISOString() : null,
    firstMatchLabel,
    recentGwId: recentGw?.id ?? null,
    recentDeadlineIso: recentGw ? recentGw.deadlineTime.toISOString() : null,
  };

  await cacheSet(
    CACHE_KEYS.nextDeadlineMeta(),
    meta,
    CACHE_TTL_SECONDS.nextDeadlineMeta
  );
  return meta;
}

/**
 * Post-deadline lifecycle broadcaster (zero DB queries outside the 2.5h window):
 * 1. `DEADLINE_LOCKED` (0–15 min post-deadline): "Time's up / Deadline passed"
 * 2. `GAMEWEEK_UPDATED` (8–150 min post-deadline): probes FPL entry #1 picks
 *    (+ Hetzner R2 tick when configured, with 45m fallback) and fires the
 *    moment live ownership & rank data unlocks!
 */
async function checkAndDispatchPostDeadlineLifecycleAlerts(
  meta: NextDeadlineCacheMeta
): Promise<{
  sentCount: number;
  firedPhases: Array<"DEADLINE_LOCKED" | "GAMEWEEK_UPDATED">;
}> {
  if (!meta.recentGwId || !meta.recentDeadlineIso) {
    return { sentCount: 0, firedPhases: [] };
  }

  const minutesSinceDeadline =
    (Date.now() - Date.parse(meta.recentDeadlineIso)) / 60_000;
  if (
    !Number.isFinite(minutesSinceDeadline) ||
    minutesSinceDeadline < 0 ||
    minutesSinceDeadline > 150
  ) {
    return { sentCount: 0, firedPhases: [] };
  }

  const gwId = meta.recentGwId;
  const firedPhases: Array<"DEADLINE_LOCKED" | "GAMEWEEK_UPDATED"> = [];
  let totalSent = 0;

  // Phase 1: Deadline Locked (0..15 min after deadline)
  if (minutesSinceDeadline <= 15) {
    const doneHit = await cacheGet<boolean>(
      CACHE_KEYS.deadlineLockedDone(gwId)
    );
    if (!doneHit?.value) {
      const lock = await tryAcquireLock(
        CACHE_KEYS.deadlineLockedLock(gwId),
        120
      );
      if (lock) {
        const settings = await querySocialSettings();
        if (settings.autoSendPostDeadlineUpdates) {
          let phaseSentAny = false;

          if (settings.telegramChannelArId) {
            const dedupKey = `deadline-locked:gw${gwId}:CHANNEL_AR`;
            if (!(await hasBroadcastDedupKey(dedupKey))) {
              const msg = formatDeadlineLockedMessage({
                locale: "ar",
                gameweekId: gwId,
              });
              const res = await sendTelegramRichDetailed({
                chatId: settings.telegramChannelArId,
                html: msg.html,
                button: msg.button,
              });
              if (res.ok) {
                totalSent += 1;
                phaseSentAny = true;
              }
              await recordSocialBroadcastLog({
                dedupKey,
                type: "DEADLINE_REMINDER",
                target: "CHANNEL_AR",
                locale: "ar",
                title: formatGwAuditTitle("ar", gwId, "DEADLINE_LOCKED"),
                summary: getDictionary("ar").social.tg.deadlineLockedTitle,
                sentCount: res.ok ? 1 : 0,
                failedCount: res.ok ? 0 : 1,
                error: res.description ?? null,
                metadata: { gwId, phase: "DEADLINE_LOCKED" },
              });
            }
          }

          if (settings.telegramChannelEnId) {
            const dedupKey = `deadline-locked:gw${gwId}:CHANNEL_EN`;
            if (!(await hasBroadcastDedupKey(dedupKey))) {
              const msg = formatDeadlineLockedMessage({
                locale: "en",
                gameweekId: gwId,
              });
              const res = await sendTelegramRichDetailed({
                chatId: settings.telegramChannelEnId,
                html: msg.html,
                button: msg.button,
              });
              if (res.ok) {
                totalSent += 1;
                phaseSentAny = true;
              }
              await recordSocialBroadcastLog({
                dedupKey,
                type: "DEADLINE_REMINDER",
                target: "CHANNEL_EN",
                locale: "en",
                title: formatGwAuditTitle("ar", gwId, "DEADLINE_LOCKED"),
                summary: getDictionary("en").social.tg.deadlineLockedTitle,
                sentCount: res.ok ? 1 : 0,
                failedCount: res.ok ? 0 : 1,
                error: res.description ?? null,
                metadata: { gwId, phase: "DEADLINE_LOCKED" },
              });
            }
          }

          if (settings.enableBotPersonalAlerts) {
            const botDedupKey = `deadline-locked:gw${gwId}:BOT_USERS`;
            if (!(await hasBroadcastDedupKey(botDedupKey))) {
              const subscribers = await prisma.telegramLink.findMany({
                where: {
                  active: true,
                  user: {
                    OR: [
                      { preferences: null },
                      { preferences: { NOT: { deadlineTiers: { equals: [] } } } },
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

              if (subscribers.length > 0) {
                const batch = await sendTelegramBatch(subscribers, async (sub) => {
                  const targetLocale: Locale =
                    (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
                      ? "en"
                      : "ar";
                  const msg = formatDeadlineLockedMessage({
                    locale: targetLocale,
                    gameweekId: gwId,
                  });
                  return sendTelegramRichDetailed({
                    chatId: sub.chatId,
                    html: msg.html,
                    button: msg.button,
                  });
                });

                totalSent += batch.sentCount;
                if (batch.sentCount > 0) phaseSentAny = true;

                await recordSocialBroadcastLog({
                  dedupKey: botDedupKey,
                  type: "DEADLINE_REMINDER",
                  target: "BOT_USERS",
                  locale: "ar",
                  title: formatGwAuditTitle("ar", gwId, "DEADLINE_LOCKED"),
                  summary: getDictionary("ar").social.tg.deadlineLockedTitle,
                  sentCount: batch.sentCount,
                  failedCount: batch.failedCount,
                  metadata: { gwId, phase: "DEADLINE_LOCKED" },
                });
              }
            }
          }

          if (phaseSentAny) firedPhases.push("DEADLINE_LOCKED");
          await cacheSet(CACHE_KEYS.deadlineLockedDone(gwId), true, 6 * 3600);
        }
      }
    }
  }

  // Phase 2: Gameweek Updated & Live Ownership Ready (8..150 min after deadline)
  if (minutesSinceDeadline >= 8) {
    const doneHit = await cacheGet<boolean>(CACHE_KEYS.gwUpdatedDone(gwId));
    if (!doneHit?.value) {
      // Check if FPL unlocked official picks for this GW
      const readyCache = await cacheGet<boolean>(
        CACHE_KEYS.liveGwReadyProbe(gwId)
      );
      let picksUnlocked = readyCache?.value === true;

      if (!picksUnlocked && readyCache?.value !== false) {
        const probe = await fetchManagerPicks(1, gwId);
        if (probe.ok && probe.picks.picks.length >= 15) {
          picksUnlocked = true;
          await cacheSet(
            CACHE_KEYS.liveGwReadyProbe(gwId),
            true,
            CACHE_TTL_SECONDS.gwReadyTrue
          );
        } else {
          await cacheSet(
            CACHE_KEYS.liveGwReadyProbe(gwId),
            false,
            CACHE_TTL_SECONDS.gwReadyFalse
          );
        }
      }

      if (picksUnlocked) {
        // When Hetzner R2 is configured, wait for exact Top-10k EO tick to land
        // (with a clean 45m post-deadline fallback so the alert is never delayed).
        const dataReady =
          !isR2Configured() ||
          minutesSinceDeadline >= 45 ||
          (await headR2Object(R2_KEYS.liveTick(gwId)));

        if (dataReady) {
          const lock = await tryAcquireLock(
            CACHE_KEYS.gwUpdatedLock(gwId),
            150
          );
          if (lock) {
            const settings = await querySocialSettings();
            if (settings.autoSendPostDeadlineUpdates) {
              let phaseSentAny = false;

              if (settings.telegramChannelArId) {
                const dedupKey = `gw-updated:gw${gwId}:CHANNEL_AR`;
                if (!(await hasBroadcastDedupKey(dedupKey))) {
                  const msg = formatGameweekUpdatedMessage({
                    locale: "ar",
                    gameweekId: gwId,
                  });
                  const res = await sendTelegramRichDetailed({
                    chatId: settings.telegramChannelArId,
                    html: msg.html,
                    button: msg.button,
                  });
                  if (res.ok) {
                    totalSent += 1;
                    phaseSentAny = true;
                  }
                  await recordSocialBroadcastLog({
                    dedupKey,
                    type: "DEADLINE_REMINDER",
                    target: "CHANNEL_AR",
                    locale: "ar",
                    title: formatGwAuditTitle("ar", gwId, "GW_UPDATED"),
                    summary: getDictionary("ar").social.tg.gwUpdatedTitle,
                    sentCount: res.ok ? 1 : 0,
                    failedCount: res.ok ? 0 : 1,
                    error: res.description ?? null,
                    metadata: { gwId, phase: "GAMEWEEK_UPDATED" },
                  });
                }
              }

              if (settings.telegramChannelEnId) {
                const dedupKey = `gw-updated:gw${gwId}:CHANNEL_EN`;
                if (!(await hasBroadcastDedupKey(dedupKey))) {
                  const msg = formatGameweekUpdatedMessage({
                    locale: "en",
                    gameweekId: gwId,
                  });
                  const res = await sendTelegramRichDetailed({
                    chatId: settings.telegramChannelEnId,
                    html: msg.html,
                    button: msg.button,
                  });
                  if (res.ok) {
                    totalSent += 1;
                    phaseSentAny = true;
                  }
                  await recordSocialBroadcastLog({
                    dedupKey,
                    type: "DEADLINE_REMINDER",
                    target: "CHANNEL_EN",
                    locale: "en",
                    title: formatGwAuditTitle("ar", gwId, "GW_UPDATED"),
                    summary: getDictionary("en").social.tg.gwUpdatedTitle,
                    sentCount: res.ok ? 1 : 0,
                    failedCount: res.ok ? 0 : 1,
                    error: res.description ?? null,
                    metadata: { gwId, phase: "GAMEWEEK_UPDATED" },
                  });
                }
              }

              if (settings.enableBotPersonalAlerts) {
                const botDedupKey = `gw-updated:gw${gwId}:BOT_USERS`;
                if (!(await hasBroadcastDedupKey(botDedupKey))) {
                  const subscribers = await prisma.telegramLink.findMany({
                    where: {
                      active: true,
                      user: {
                        OR: [
                          { preferences: null },
                          { preferences: { notifyLiveMatchAlerts: true } },
                          {
                            preferences: {
                              NOT: { deadlineTiers: { equals: [] } },
                            },
                          },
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

                  if (subscribers.length > 0) {
                    const batch = await sendTelegramBatch(
                      subscribers,
                      async (sub) => {
                        const targetLocale: Locale =
                          (sub.user.preferences?.locale ?? sub.user.locale) ===
                          "EN"
                            ? "en"
                            : "ar";
                        const msg = formatGameweekUpdatedMessage({
                          locale: targetLocale,
                          gameweekId: gwId,
                        });
                        return sendTelegramRichDetailed({
                          chatId: sub.chatId,
                          html: msg.html,
                          button: msg.button,
                        });
                      }
                    );

                    totalSent += batch.sentCount;
                    if (batch.sentCount > 0) phaseSentAny = true;

                    await recordSocialBroadcastLog({
                      dedupKey: botDedupKey,
                      type: "DEADLINE_REMINDER",
                      target: "BOT_USERS",
                      locale: "ar",
                      title: formatGwAuditTitle("ar", gwId, "GW_UPDATED"),
                      summary: getDictionary("ar").social.tg.gwUpdatedTitle,
                      sentCount: batch.sentCount,
                      failedCount: batch.failedCount,
                      metadata: { gwId, phase: "GAMEWEEK_UPDATED" },
                    });
                  }
                }
              }

              if (phaseSentAny) firedPhases.push("GAMEWEEK_UPDATED");
              await cacheSet(CACHE_KEYS.gwUpdatedDone(gwId), true, 6 * 3600);
            }
          }
        }
      }
    }
  }

  return { sentCount: totalSent, firedPhases };
}

/**
 * Zero-DB-off-window FPL Deadline Reminder & Post-Deadline Lifecycle dispatcher:
 * - Reads cached next & recent deadline from Redis (0 Postgres queries outside
 *   the pre-deadline / post-deadline windows!)
 * - Fires each matching tier (`T24H`, `T6H`, `T2H`, `T1H`, `T30M`, `T10M`)
 *   strictly once to AR/EN public channels (per Admin settings) AND to each
 *   subscribed Personal Bot user who selected that exact tier in `/profile`,
 *   complete with a personalized squad injury & captaincy check!
 * - Also fires `DEADLINE_LOCKED` at lock time and `GAMEWEEK_UPDATED` once FPL
 *   finishes updating and live ownership unlocks.
 */
export async function checkAndDispatchDeadlineReminders(options?: {
  throttleSeconds?: number;
}): Promise<{
  ok: boolean;
  checked: boolean;
  gwId: number | null;
  firedTiers: DeadlineTier[];
  firedPostPhases?: Array<"DEADLINE_LOCKED" | "GAMEWEEK_UPDATED">;
  sentCount: number;
}> {
  if (!hasTelegramBotToken()) {
    return { ok: false, checked: false, gwId: null, firedTiers: [], sentCount: 0 };
  }

  if (options?.throttleSeconds && options.throttleSeconds > 0) {
    const tickLock = await tryAcquireLock(
      CACHE_KEYS.deadlineCheckThrottle(),
      options.throttleSeconds
    );
    if (!tickLock) {
      return { ok: true, checked: false, gwId: null, firedTiers: [], sentCount: 0 };
    }
  }

  const meta = await loadNextDeadlineCached();
  const postRes = await checkAndDispatchPostDeadlineLifecycleAlerts(meta);

  if (!meta.gwId || !meta.deadlineIso) {
    return {
      ok: true,
      checked: true,
      gwId: meta.recentGwId,
      firedTiers: [],
      firedPostPhases: postRes.firedPhases,
      sentCount: postRes.sentCount,
    };
  }

  const minutesLeft = (Date.parse(meta.deadlineIso) - Date.now()) / 60_000;
  if (!Number.isFinite(minutesLeft) || minutesLeft <= 0 || minutesLeft > 1445) {
    return {
      ok: true,
      checked: true,
      gwId: meta.gwId,
      firedTiers: [],
      firedPostPhases: postRes.firedPhases,
      sentCount: postRes.sentCount,
    };
  }

  const matchingTiers = DEADLINE_TIER_WINDOWS.filter(
    (w) => minutesLeft >= w.minMinutes && minutesLeft <= w.maxMinutes
  ).map((w) => w.tier);

  if (matchingTiers.length === 0) {
    return {
      ok: true,
      checked: true,
      gwId: meta.gwId,
      firedTiers: [],
      firedPostPhases: postRes.firedPhases,
      sentCount: postRes.sentCount,
    };
  }

  const settings = await querySocialSettings();
  const firedTiers: DeadlineTier[] = [];
  let totalSent = postRes.sentCount;

  // Lazy-loaded player status lookup for Personal Bot squad checks
  let playerStatusMap: Map<
    number,
    {
      webName: string;
      teamShort: string;
      status: string;
      chanceOfPlaying: number | null;
    }
  > | null = null;

  const ensurePlayerStatusMap = async () => {
    if (playerStatusMap) return playerStatusMap;
    const rows = await prisma.player.findMany({
      select: {
        id: true,
        webName: true,
        status: true,
        chanceOfPlaying: true,
        team: { select: { shortName: true } },
      },
    });
    playerStatusMap = new Map(
      rows.map((r) => [
        r.id,
        {
          webName: r.webName,
          teamShort: r.team.shortName,
          status: r.status,
          chanceOfPlaying: r.chanceOfPlaying,
        },
      ])
    );
    return playerStatusMap;
  };

  for (const tier of matchingTiers) {
    const tierLock = await tryAcquireLock(
      CACHE_KEYS.deadlineTierLock(meta.gwId, tier),
      150
    );
    if (!tierLock) continue;

    let tierSentAny = false;

    // 1. Arabic Public Channel
    if (
      settings.telegramChannelArId &&
      settings.channelDeadlineTiers.includes(tier)
    ) {
      const dedupKey = `deadline:gw${meta.gwId}:${tier}:CHANNEL_AR`;
      if (!(await hasBroadcastDedupKey(dedupKey))) {
        const msg = formatDeadlineReminderMessage({
          locale: "ar",
          gameweekId: meta.gwId,
          tier,
          deadlineIso: meta.deadlineIso,
          firstMatchLabel: meta.firstMatchLabel,
        });
        const res = await sendTelegramRichDetailed({
          chatId: settings.telegramChannelArId,
          html: msg.html,
          buttons: msg.buttons,
        });
        if (res.ok) {
          totalSent += 1;
          tierSentAny = true;
        }
        await recordSocialBroadcastLog({
          dedupKey,
          type: "DEADLINE_REMINDER",
          target: "CHANNEL_AR",
          locale: "ar",
          title: formatGwAuditTitle("ar", meta.gwId, tier),
          summary: getDictionary("ar").settings.notifications.tiers[tier],
          sentCount: res.ok ? 1 : 0,
          failedCount: res.ok ? 0 : 1,
          error: res.description ?? null,
          metadata: { gwId: meta.gwId, tier },
        });
      }
    }

    // 2. English Public Channel
    if (
      settings.telegramChannelEnId &&
      settings.channelDeadlineTiers.includes(tier)
    ) {
      const dedupKey = `deadline:gw${meta.gwId}:${tier}:CHANNEL_EN`;
      if (!(await hasBroadcastDedupKey(dedupKey))) {
        const msg = formatDeadlineReminderMessage({
          locale: "en",
          gameweekId: meta.gwId,
          tier,
          deadlineIso: meta.deadlineIso,
          firstMatchLabel: meta.firstMatchLabel,
        });
        const res = await sendTelegramRichDetailed({
          chatId: settings.telegramChannelEnId,
          html: msg.html,
          buttons: msg.buttons,
        });
        if (res.ok) {
          totalSent += 1;
          tierSentAny = true;
        }
        await recordSocialBroadcastLog({
          dedupKey,
          type: "DEADLINE_REMINDER",
          target: "CHANNEL_EN",
          locale: "en",
          title: formatGwAuditTitle("ar", meta.gwId, tier),
          summary: getDictionary("en").settings.notifications.tiers[tier],
          sentCount: res.ok ? 1 : 0,
          failedCount: res.ok ? 0 : 1,
          error: res.description ?? null,
          metadata: { gwId: meta.gwId, tier },
        });
      }
    }

    // 3. Personal Bot Subscribers who selected this exact tier!
    if (settings.enableBotPersonalAlerts) {
      const botDedupKey = `deadline:gw${meta.gwId}:${tier}:BOT_USERS`;
      if (!(await hasBroadcastDedupKey(botDedupKey))) {
        const isDefaultTier = DEFAULT_USER_DEADLINE_TIERS.includes(tier);
        const candidates = await prisma.telegramLink.findMany({
          where: {
            active: true,
            user: {
              OR: [
                { preferences: { deadlineTiers: { has: tier } } },
                ...(isDefaultTier ? [{ preferences: null }] : []),
              ],
            },
          },
          select: {
            chatId: true,
            userId: true,
            user: {
              select: {
                locale: true,
                fplManagerId: true,
                preferences: { select: { locale: true } },
              },
            },
          },
        });

        if (candidates.length > 0) {
          // Deduplicate per-user in case of partial retries
          const priorLogs = await prisma.notificationLog.findMany({
            where: {
              type: "DEADLINE_REMINDER",
              status: "SENT",
              userId: { in: candidates.map((c) => c.userId) },
              sentAt: { gte: new Date(Date.now() - 48 * 3600 * 1000) },
            },
            select: { userId: true, payload: true },
          });
          const alreadySentUsers = new Set<string>();
          for (const log of priorLogs) {
            const p = log.payload as { gwId?: number; tier?: string } | null;
            if (p?.gwId === meta.gwId && p?.tier === tier) {
              alreadySentUsers.add(log.userId);
            }
          }

          const toSend = candidates.filter(
            (c) => !alreadySentUsers.has(c.userId)
          );

          if (toSend.length > 0) {
            const hasAnyFplId = toSend.some((c) => Boolean(c.user.fplManagerId));
            const statusMap = hasAnyFplId ? await ensurePlayerStatusMap() : null;
            const prevGwId = Math.max(1, meta.gwId - 1);

            const batch = await sendTelegramBatch(toSend, async (sub) => {
              const targetLocale: Locale =
                (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
                  ? "en"
                  : "ar";

              let squadCheck: {
                flaggedPlayers: SquadAvailabilityFlag[];
                captainName: string | null;
              } | null = null;

              if (sub.user.fplManagerId && statusMap) {
                const picks = await loadManagerGwPicks(
                  sub.user.fplManagerId,
                  prevGwId
                ).catch(() => null);
                if (picks && picks.data.picks.length > 0) {
                  const flagged: SquadAvailabilityFlag[] = [];
                  let captainName: string | null = null;
                  for (const pk of picks.data.picks) {
                    const info = statusMap.get(pk.element);
                    if (!info) continue;
                    if (pk.isCaptain) captainName = info.webName;
                    if (
                      info.status !== "a" ||
                      (typeof info.chanceOfPlaying === "number" &&
                        info.chanceOfPlaying < 100)
                    ) {
                      flagged.push({
                        webName: info.webName,
                        teamShort: info.teamShort,
                        status: info.status,
                        chanceOfPlaying: info.chanceOfPlaying,
                      });
                    }
                  }
                  squadCheck = { flaggedPlayers: flagged, captainName };
                }
              }

              const msg = formatDeadlineReminderMessage({
                locale: targetLocale,
                gameweekId: meta.gwId!,
                tier,
                deadlineIso: meta.deadlineIso!,
                firstMatchLabel: meta.firstMatchLabel,
                squadCheck,
              });

              return sendTelegramRichDetailed({
                chatId: sub.chatId,
                html: msg.html,
                buttons: msg.buttons,
              });
            });

            totalSent += batch.sentCount;
            if (batch.sentCount > 0) tierSentAny = true;

            await prisma.notificationLog
              .createMany({
                data: batch.results.map(({ recipient, result }) => ({
                  userId: recipient.userId,
                  type: "DEADLINE_REMINDER",
                  payload: { gwId: meta.gwId, tier },
                  sentAt: result.ok ? new Date() : null,
                  status: result.ok ? "SENT" : "FAILED",
                  error: result.description ?? null,
                })),
              })
              .catch(() => {
                // Non-fatal
              });

            await recordSocialBroadcastLog({
              dedupKey: botDedupKey,
              type: "DEADLINE_REMINDER",
              target: "BOT_USERS",
              locale: "ar",
              title: formatGwAuditTitle("ar", meta.gwId, tier),
              summary: getDictionary("ar").settings.notifications.tiers[tier],
              sentCount: batch.sentCount,
              failedCount: batch.failedCount,
              metadata: { gwId: meta.gwId, tier },
            });
          }
        }
      }
    }

    if (tierSentAny) firedTiers.push(tier);
  }

  return {
    ok: true,
    checked: true,
    gwId: meta.gwId,
    firedTiers,
    firedPostPhases: postRes.firedPhases,
    sentCount: totalSent,
  };
}
