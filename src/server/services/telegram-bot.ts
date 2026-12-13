import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatLiveMatchAlertTelegram } from "@/lib/live-alert-events";
import { computeDashboardFromTick } from "@/lib/live-client-engine";
import { formatTenthsPrice } from "@/lib/price-changes-engine";
import { prisma } from "@/lib/prisma";
import {
  answerTelegramCallbackQuery,
  editTelegramMessageInlineKeyboard,
  escapeTelegramHtml,
  handleTelegramIncomingText,
  sendTelegramRichDetailed,
  type TelegramInlineButton,
} from "@/lib/telegram";
import {
  formatDeadlineLocalTime,
  resolvePublicSiteBaseUrl,
} from "@/lib/telegram-formatters";
import { renderLiveAlertCardBuffer } from "./live-alert-card-image";
import {
  buildLiveTickSnapshot,
  loadManagerStaticBundle,
} from "./live-rank";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
} from "./price-changes";

type LinkedUserRecord = {
  userId: string;
  locale: Locale;
  fplManagerId: number | null;
  notifyLiveMatchAlerts: boolean;
  notifyDoctorNotes: boolean;
  notifyPriceChanges: boolean;
  notifyArticle: boolean;
};

async function resolveChatUser(
  chatId: bigint,
  telegramLangCode?: string | null
): Promise<{ locale: Locale; linked: LinkedUserRecord | null }> {
  const row = await prisma.telegramLink.findUnique({
    where: { chatId },
    select: {
      userId: true,
      user: {
        select: {
          locale: true,
          fplManagerId: true,
          preferences: {
            select: {
              locale: true,
              notifyLiveMatchAlerts: true,
              notifyDoctorNotes: true,
              notifyPriceChanges: true,
              notifyArticle: true,
            },
          },
        },
      },
    },
  });

  if (row) {
    const rawLoc = row.user.preferences?.locale ?? row.user.locale;
    const locale: Locale = rawLoc === "EN" ? "en" : "ar";
    return {
      locale,
      linked: {
        userId: row.userId,
        locale,
        fplManagerId: row.user.fplManagerId ?? null,
        notifyLiveMatchAlerts:
          row.user.preferences?.notifyLiveMatchAlerts ?? true,
        notifyDoctorNotes: row.user.preferences?.notifyDoctorNotes ?? true,
        notifyPriceChanges: row.user.preferences?.notifyPriceChanges ?? true,
        notifyArticle: row.user.preferences?.notifyArticle ?? true,
      },
    };
  }

  const fallbackLocale: Locale =
    telegramLangCode?.toLowerCase().startsWith("en") ? "en" : "ar";
  return { locale: fallbackLocale, linked: null };
}

function buildSettingsButtons(
  linked: LinkedUserRecord
): TelegramInlineButton[][] {
  const dict = getDictionary(linked.locale);
  const tg = dict.social.tg;
  const langLabel =
    linked.locale === "ar"
      ? dict.settings.notifications.langAr
      : dict.settings.notifications.langEn;
  const baseUrl = resolvePublicSiteBaseUrl();

  return [
    [
      {
        text: linked.notifyLiveMatchAlerts
          ? tg.cmdSettingsBtnLiveOn
          : tg.cmdSettingsBtnLiveOff,
        callback_data: "dfpl:toggle:live",
      },
    ],
    [
      {
        text: linked.notifyDoctorNotes
          ? tg.cmdSettingsBtnNotesOn
          : tg.cmdSettingsBtnNotesOff,
        callback_data: "dfpl:toggle:notes",
      },
    ],
    [
      {
        text: linked.notifyPriceChanges
          ? tg.cmdSettingsBtnPriceOn
          : tg.cmdSettingsBtnPriceOff,
        callback_data: "dfpl:toggle:prices",
      },
    ],
    [
      {
        text: linked.notifyArticle
          ? tg.cmdSettingsBtnContentOn
          : tg.cmdSettingsBtnContentOff,
        callback_data: "dfpl:toggle:content",
      },
    ],
    [
      {
        text: format(tg.cmdSettingsBtnLang, { lang: langLabel }),
        callback_data: "dfpl:toggle:lang",
      },
    ],
    [
      {
        text: tg.cmdMyTeamUnlinkedBtn,
        url: `${baseUrl}${localePath(linked.locale, "/profile")}`,
      },
    ],
  ];
}

function formatDurationHuman(locale: Locale, diffMs: number): string {
  const totalMins = Math.max(1, Math.round(diffMs / 60_000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (locale === "ar") {
    const parts: string[] = [];
    if (days > 0) parts.push(`${days} يوم`);
    if (hours > 0) parts.push(`${hours} ساعة`);
    if (days === 0 && mins > 0) parts.push(`${mins} دقيقة`);
    return parts.join(" و ") || "أقل من دقيقة";
  }

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (days === 0 && mins > 0) parts.push(`${mins}m`);
  return parts.join(" ") || "<1m";
}

async function handlePricesCommand(chatId: bigint, locale: Locale) {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const pageUrl = `${baseUrl}${localePath(locale, "/price-changes")}`;

  const { board } = await loadPriceChangesBoard();
  const risers = board.players
    .filter(
      (p) =>
        !p.lockedUntilIso &&
        (p.priceChangePercent >= 75 || p.tonightLikelihood >= 4)
    )
    .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
    .slice(0, 6);

  const fallers = board.players
    .filter(
      (p) =>
        !p.lockedUntilIso &&
        (p.priceChangePercent <= -75 || p.tonightLikelihood <= -4)
    )
    .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
    .slice(0, 6);

  const title = format(tg.cmdPricesTitle, { gw: board.activeGw });
  const sections: string[] = [`<b>${escapeTelegramHtml(title)}</b>`];

  if (risers.length === 0 && fallers.length === 0) {
    sections.push(escapeTelegramHtml(tg.cmdPricesEmpty));
  } else {
    if (risers.length > 0) {
      sections.push(
        [
          `<b>${escapeTelegramHtml(tg.pricePredictRisersHeader)}</b>`,
          ...risers.map(
            (p) =>
              `🟢 <b>▲ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)} • ${escapeTelegramHtml(formatTenthsPrice(p.nowCost))}) — <b>+${Math.round(p.priceChangePercent)}%</b>`
          ),
        ].join("\n")
      );
    }
    if (fallers.length > 0) {
      sections.push(
        [
          `<b>${escapeTelegramHtml(tg.pricePredictFallersHeader)}</b>`,
          ...fallers.map(
            (p) =>
              `🔴 <b>▼ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)} • ${escapeTelegramHtml(formatTenthsPrice(p.nowCost))}) — <b>${Math.round(p.priceChangePercent)}%</b>`
          ),
        ].join("\n")
      );
    }
  }

  await sendTelegramRichDetailed({
    chatId,
    html: sections.join("\n\n"),
    button: { text: tg.priceOpenButton, url: pageUrl },
  });
}

async function handleDeadlineCommand(chatId: bigint, locale: Locale) {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const now = new Date();

  const nextGw = await prisma.gameweek.findFirst({
    where: { deadlineTime: { gt: now } },
    orderBy: { deadlineTime: "asc" },
    select: { id: true, deadlineTime: true },
  });

  if (!nextGw) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdDeadlineNone),
    });
    return;
  }

  const firstFixture = await prisma.fixture.findFirst({
    where: { gameweekId: nextGw.id, kickoffTime: { not: null } },
    orderBy: { kickoffTime: "asc" },
    select: {
      homeTeam: { select: { shortName: true } },
      awayTeam: { select: { shortName: true } },
    },
  });

  const remaining = formatDurationHuman(
    locale,
    nextGw.deadlineTime.getTime() - now.getTime()
  );
  const formattedDeadline = formatDeadlineLocalTime(
    locale,
    nextGw.deadlineTime.toISOString()
  );

  const lines = [
    `<b>${escapeTelegramHtml(format(tg.cmdDeadlineTitle, { gw: nextGw.id }))}</b>`,
    escapeTelegramHtml(format(tg.deadlineCountdown, { remaining })),
    escapeTelegramHtml(format(tg.deadlineTimeLabel, { time: formattedDeadline })),
  ];
  if (firstFixture) {
    const matchLabel = `${firstFixture.homeTeam.shortName} vs ${firstFixture.awayTeam.shortName}`;
    lines.push(
      escapeTelegramHtml(format(tg.deadlineFirstMatchLabel, { match: matchLabel }))
    );
  }

  await sendTelegramRichDetailed({
    chatId,
    html: lines.join("\n\n"),
    buttons: [
      [
        {
          text: tg.deadlinePlannerBtn,
          url: `${baseUrl}${localePath(locale, "/planner")}`,
        },
        {
          text: tg.deadlineNewsBtn,
          url: `${baseUrl}${localePath(locale, "/news")}`,
        },
      ],
    ],
  });
}

async function handleMyTeamCommand(
  chatId: bigint,
  locale: Locale,
  linked: LinkedUserRecord | null
) {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const profileUrl = `${baseUrl}${localePath(locale, "/profile")}`;

  if (!linked) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdMyTeamUnlinked),
      button: { text: tg.cmdMyTeamUnlinkedBtn, url: profileUrl },
    });
    return;
  }

  if (!linked.fplManagerId) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdMyTeamNoFplId),
      button: { text: tg.cmdMyTeamUnlinkedBtn, url: profileUrl },
    });
    return;
  }

  const { board } = await loadPriceChangesBoard();
  const shieldRes = await loadManagerSquadPriceShield(
    linked.fplManagerId,
    board.players,
    { activeGw: board.activeGw }
  );

  if (!shieldRes.ok) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdMyTeamNoFplId),
      button: { text: tg.cmdMyTeamUnlinkedBtn, url: profileUrl },
    });
    return;
  }

  const { shield } = shieldRes;
  const playerById = new Map(board.players.map((p) => [p.id, p]));
  const squadPlayers = shield.players
    .map((sp) => ({ sp, full: playerById.get(sp.playerId) }))
    .filter(
      (x): x is { sp: (typeof shield.players)[number]; full: NonNullable<typeof x.full> } =>
        Boolean(x.full)
    );

  const flagged = squadPlayers.filter(
    ({ full }) =>
      full.status !== "a" ||
      (typeof full.chanceOfPlaying === "number" && full.chanceOfPlaying < 100)
  );

  const movers = squadPlayers
    .filter(
      ({ full }) =>
        !full.lockedUntilIso && Math.abs(full.priceChangePercent) >= 75
    )
    .sort(
      (a, b) =>
        Math.abs(b.full.priceChangePercent) -
        Math.abs(a.full.priceChangePercent)
    );

  const title = format(tg.cmdMyTeamTitle, {
    team: shield.teamName,
    gw: board.activeGw,
  });

  const sections: string[] = [`<b>${escapeTelegramHtml(title)}</b>`];

  if (flagged.length === 0) {
    sections.push(escapeTelegramHtml(tg.cmdMyTeamAllFit));
  } else {
    sections.push(
      [
        `<b>${escapeTelegramHtml(tg.cmdMyTeamFlagsHeader)}</b>`,
        ...flagged.map(({ full }) => {
          const pct =
            typeof full.chanceOfPlaying === "number"
              ? `${full.chanceOfPlaying}%`
              : full.status.toUpperCase();
          return `• <b>${escapeTelegramHtml(full.webName)}</b> (${escapeTelegramHtml(full.teamShort)}) — ${escapeTelegramHtml(pct)}`;
        }),
      ].join("\n")
    );
  }

  if (movers.length === 0) {
    sections.push(escapeTelegramHtml(tg.cmdMyTeamNoMovers));
  } else {
    sections.push(
      [
        `<b>${escapeTelegramHtml(tg.cmdMyTeamPricesHeader)}</b>`,
        ...movers.map(({ full }) => {
          const isRise = full.priceChangePercent >= 0;
          const icon = isRise ? "🟢 ▲" : "🔴 ▼";
          const pct = `${isRise ? "+" : ""}${Math.round(full.priceChangePercent)}%`;
          return `${icon} <b>${escapeTelegramHtml(full.webName)}</b> (${escapeTelegramHtml(formatTenthsPrice(full.nowCost))}) — <b>${pct}</b>`;
        }),
      ].join("\n")
    );
  }

  await sendTelegramRichDetailed({
    chatId,
    html: sections.join("\n\n"),
    buttons: [
      [
        {
          text: tg.deadlinePlannerBtn,
          url: `${baseUrl}${localePath(locale, "/planner")}`,
        },
        {
          text: tg.deadlinePricesBtn,
          url: `${baseUrl}${localePath(locale, "/price-changes")}`,
        },
      ],
    ],
  });
}

async function handleLiveCommand(
  chatId: bigint,
  locale: Locale,
  linked: LinkedUserRecord | null
) {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const profileUrl = `${baseUrl}${localePath(locale, "/profile")}`;

  if (!linked) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdMyTeamUnlinked),
      button: { text: tg.cmdMyTeamUnlinkedBtn, url: profileUrl },
    });
    return;
  }

  if (!linked.fplManagerId) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdLiveNoFplId),
      button: { text: tg.cmdMyTeamUnlinkedBtn, url: profileUrl },
    });
    return;
  }

  const [staticRes, tickRes] = await Promise.all([
    loadManagerStaticBundle(linked.fplManagerId),
    buildLiveTickSnapshot(),
  ]);

  if (!staticRes.ok) {
    if (staticRes.reason === "gameweek_updating") {
      await sendTelegramRichDetailed({
        chatId,
        html: escapeTelegramHtml(
          format(tg.cmdLiveUpdating, { gw: staticRes.gameweekId })
        ),
        button: {
          text: tg.liveAlertRevealBtn,
          url: `${baseUrl}${localePath(locale, `/live?id=${linked.fplManagerId}`)}`,
        },
      });
      return;
    }
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdLiveUnavailable),
      button: {
        text: tg.liveAlertRevealBtn,
        url: `${baseUrl}${localePath(locale, `/live?id=${linked.fplManagerId}`)}`,
      },
    });
    return;
  }

  if (!tickRes.ok) {
    if (tickRes.reason === "gameweek_updating") {
      await sendTelegramRichDetailed({
        chatId,
        html: escapeTelegramHtml(
          format(tg.cmdLiveUpdating, { gw: tickRes.gameweekId })
        ),
      });
      return;
    }
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdLiveUnavailable),
      button: {
        text: tg.liveAlertRevealBtn,
        url: `${baseUrl}${localePath(locale, `/live?id=${linked.fplManagerId}`)}`,
      },
    });
    return;
  }

  const dashboard = computeDashboardFromTick({
    staticBundle: staticRes.bundle,
    tick: tickRes.tick,
    gameweeks: staticRes.gameweeks,
    lean: true,
  });

  const formatted = formatLiveMatchAlertTelegram({
    locale,
    dashboard,
    events: [],
  });

  let photoBuffer: Uint8Array | null = null;
  try {
    photoBuffer = await renderLiveAlertCardBuffer(formatted.card);
  } catch {
    photoBuffer = null;
  }

  await sendTelegramRichDetailed({
    chatId,
    html: formatted.html,
    photoBuffer,
    photoFilename: `doctorfpl-live-gw${dashboard.gameweekId}.png`,
    button: formatted.button,
  });
}

async function handleSettingsCommand(
  chatId: bigint,
  locale: Locale,
  linked: LinkedUserRecord | null
) {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();

  if (!linked) {
    await sendTelegramRichDetailed({
      chatId,
      html: escapeTelegramHtml(tg.cmdMyTeamUnlinked),
      button: {
        text: tg.cmdMyTeamUnlinkedBtn,
        url: `${baseUrl}${localePath(locale, "/profile")}`,
      },
    });
    return;
  }

  await sendTelegramRichDetailed({
    chatId,
    html: `<b>${escapeTelegramHtml(tg.cmdSettingsTitle)}</b>`,
    buttons: buildSettingsButtons(linked),
  });
}

export async function processTelegramWebhookMessage({
  chatId,
  username,
  text,
  languageCode,
}: {
  chatId: bigint;
  username: string | null;
  text: string;
  languageCode?: string | null;
}): Promise<void> {
  // Handle /start <code>, /start, /stop first
  const core = await handleTelegramIncomingText({ chatId, username, text });
  if (core.handled) return;

  const cmd = text.trim().split(/\s+/)[0]?.toLowerCase().split("@")[0] ?? "";
  const { locale, linked } = await resolveChatUser(chatId, languageCode);

  switch (cmd) {
    case "/live":
      await handleLiveCommand(chatId, locale, linked);
      return;
    case "/prices":
      await handlePricesCommand(chatId, locale);
      return;
    case "/deadline":
      await handleDeadlineCommand(chatId, locale);
      return;
    case "/myteam":
      await handleMyTeamCommand(chatId, locale, linked);
      return;
    case "/settings":
      await handleSettingsCommand(chatId, locale, linked);
      return;
    case "/help": {
      const helpHtml = getDictionary(locale).social.tg.cmdHelpBody;
      await sendTelegramRichDetailed({ chatId, html: helpHtml });
      return;
    }
    default:
      return;
  }
}

export async function processTelegramCallbackQuery({
  callbackQueryId,
  chatId,
  messageId,
  data,
}: {
  callbackQueryId: string;
  chatId: bigint;
  messageId: number;
  data: string;
}): Promise<void> {
  if (!data.startsWith("dfpl:toggle:")) {
    await answerTelegramCallbackQuery(callbackQueryId);
    return;
  }

  const { linked } = await resolveChatUser(chatId);
  if (!linked) {
    await answerTelegramCallbackQuery(callbackQueryId);
    return;
  }

  const action = data.slice("dfpl:toggle:".length);
  let nextLinked = { ...linked };

  if (action === "live") {
    const nextVal = !linked.notifyLiveMatchAlerts;
    await prisma.userPreferences.upsert({
      where: { userId: linked.userId },
      create: {
        userId: linked.userId,
        locale: linked.locale === "en" ? "EN" : "AR",
        notifyLiveMatchAlerts: nextVal,
      },
      update: {
        notifyLiveMatchAlerts: nextVal,
      },
    });
    nextLinked = { ...linked, notifyLiveMatchAlerts: nextVal };
  } else if (action === "notes") {
    const nextVal = !linked.notifyDoctorNotes;
    await prisma.userPreferences.upsert({
      where: { userId: linked.userId },
      create: {
        userId: linked.userId,
        locale: linked.locale === "en" ? "EN" : "AR",
        notifyDoctorNotes: nextVal,
      },
      update: {
        notifyDoctorNotes: nextVal,
      },
    });
    nextLinked = { ...linked, notifyDoctorNotes: nextVal };
  } else if (action === "prices") {
    const nextVal = !linked.notifyPriceChanges;
    await prisma.userPreferences.upsert({
      where: { userId: linked.userId },
      create: {
        userId: linked.userId,
        locale: linked.locale === "en" ? "EN" : "AR",
        notifyPriceChanges: nextVal,
        notifyPricePredictions: nextVal,
      },
      update: {
        notifyPriceChanges: nextVal,
        notifyPricePredictions: nextVal,
      },
    });
    nextLinked = { ...linked, notifyPriceChanges: nextVal };
  } else if (action === "content") {
    const nextVal = !linked.notifyArticle;
    await prisma.userPreferences.upsert({
      where: { userId: linked.userId },
      create: {
        userId: linked.userId,
        locale: linked.locale === "en" ? "EN" : "AR",
        notifyArticle: nextVal,
        notifyLeak: nextVal,
        notifyPressConf: nextVal,
      },
      update: {
        notifyArticle: nextVal,
        notifyLeak: nextVal,
        notifyPressConf: nextVal,
      },
    });
    nextLinked = { ...linked, notifyArticle: nextVal };
  } else if (action === "lang") {
    const nextLoc: Locale = linked.locale === "ar" ? "en" : "ar";
    const dbLoc = nextLoc === "en" ? "EN" : "AR";
    await prisma.$transaction([
      prisma.userPreferences.upsert({
        where: { userId: linked.userId },
        create: { userId: linked.userId, locale: dbLoc },
        update: { locale: dbLoc },
      }),
      prisma.user.update({
        where: { id: linked.userId },
        data: { locale: dbLoc },
      }),
    ]);
    nextLinked = { ...linked, locale: nextLoc };
  }

  const dict = getDictionary(nextLinked.locale);
  await Promise.all([
    answerTelegramCallbackQuery(
      callbackQueryId,
      dict.social.tg.cmdSettingsUpdated
    ),
    editTelegramMessageInlineKeyboard({
      chatId,
      messageId,
      buttons: buildSettingsButtons(nextLinked),
    }),
  ]);
}
