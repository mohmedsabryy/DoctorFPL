"use server";

import { revalidatePath } from "next/cache";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import {
  formatFullRankSwing,
  formatSignedInt,
  type LiveAlertCardData,
} from "@/lib/live-alert-events";
import { prisma } from "@/lib/prisma";
import { actionLocale } from "@/lib/session";
import {
  normalizeSocialUrl,
  normalizeTelegramChannelId,
  resolveTelegramChannelJoinUrl,
  type SocialSettings,
} from "@/lib/social-settings";
import {
  escapeTelegramHtml,
  getTelegramBotInfo,
  hasTelegramBotToken,
  registerTelegramWebhookAndCommands,
  sendTelegramBatch,
  sendTelegramRichDetailed,
} from "@/lib/telegram";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import {
  buildSampleLiveAlertCardData,
  type LiveAlertPreviewScenario,
} from "@/server/services/live-alert-preview";
import { renderLiveAlertCardBuffer } from "@/server/services/live-alert-card-image";
import { formatPointsText, pointUnitForCount } from "@/components/live/live-format";
import {
  dispatchOfficialPriceChangesBroadcast,
  dispatchPreMidnightPriceWarningBroadcast,
  recordSocialBroadcastLog,
} from "@/server/services/social-notifications";
import {
  querySocialSettings,
  saveSocialSettings,
} from "@/server/services/social-settings";

async function requireAdminActor() {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return {
      ok: false as const,
      error: dict.admin.forbiddenBody,
      dict,
    };
  }
  return { ok: true as const, actor, dict };
}

export async function saveSocialSettingsAction(
  input: Partial<SocialSettings>
): Promise<
  | { ok: true; settings: SocialSettings; message: string }
  | { ok: false; error: string }
> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };

  const saved = await saveSocialSettings(input);

  revalidatePath("/", "layout");
  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");
  revalidatePath("/ar/profile");
  revalidatePath("/en/profile");
  revalidatePath("/ar/price-changes");
  revalidatePath("/en/price-changes");
  revalidatePath("/ar/news");
  revalidatePath("/en/news");

  return {
    ok: true,
    settings: saved,
    message: auth.dict.social.adminHub.settingsSavedToast,
  };
}

export async function testTelegramChannelAction({
  channelLocale,
  channelIdOverride,
  channelUrlOverride,
}: {
  channelLocale: "ar" | "en";
  channelIdOverride?: string;
  channelUrlOverride?: string;
}): Promise<
  | { ok: true; message: string; settings: SocialSettings }
  | { ok: false; error: string }
> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  const hubCopy = auth.dict.social.adminHub;

  if (!hasTelegramBotToken()) {
    return { ok: false, error: hubCopy.errBotTokenMissing };
  }

  const settings = await querySocialSettings();
  const rawId =
    channelIdOverride !== undefined
      ? normalizeTelegramChannelId(channelIdOverride)
      : channelLocale === "ar"
        ? settings.telegramChannelArId
        : settings.telegramChannelEnId;

  if (!rawId) {
    return { ok: false, error: hubCopy.errChannelNotSet };
  }

  const targetDict = getDictionary(channelLocale);
  const tg = targetDict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();

  const html = `<b>${escapeTelegramHtml(tg.channelTestTitle)}</b>\n\n${escapeTelegramHtml(tg.channelTestBody)}`;
  const res = await sendTelegramRichDetailed({
    chatId: rawId,
    html,
    button: {
      text: targetDict.settings.notifications.botOpenSiteButton,
      url: `${baseUrl}${localePath(channelLocale, "/")}`,
    },
  });

  if (!res.ok) {
    const bot = await getTelegramBotInfo();
    return {
      ok: false,
      error: format(hubCopy.errChannelVerifyFailed, {
        bot: bot?.username ?? "doctorfantasy_bot",
      }),
    };
  }

  // Auto-persist the verified channel ID & resolved join URL immediately so
  // tested channels appear live on /profile, Footer, /price-changes & /news
  // without requiring a separate Save click.
  const explicitUrl =
    channelUrlOverride !== undefined
      ? channelUrlOverride
      : channelLocale === "ar"
        ? settings.telegramChannelArUrl
        : settings.telegramChannelEnUrl;
  const resolvedUrl = resolveTelegramChannelJoinUrl(explicitUrl, rawId);

  const nextSettings: SocialSettings =
    channelLocale === "ar"
      ? {
          ...settings,
          telegramChannelArId: rawId,
          telegramChannelArUrl: resolvedUrl,
        }
      : {
          ...settings,
          telegramChannelEnId: rawId,
          telegramChannelEnUrl: resolvedUrl,
        };

  const saved = await saveSocialSettings(nextSettings);
  revalidatePath("/", "layout");
  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");
  revalidatePath("/ar/profile");
  revalidatePath("/en/profile");
  revalidatePath("/ar/price-changes");
  revalidatePath("/en/price-changes");
  revalidatePath("/ar/news");
  revalidatePath("/en/news");

  return {
    ok: true,
    settings: saved,
    message: format(hubCopy.testChannelSuccess, { channel: rawId }),
  };
}

export async function registerTelegramWebhookAction(): Promise<
  { ok: true; message: string; webhookUrl: string } | { ok: false; error: string }
> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  const hubCopy = auth.dict.social.adminHub;

  if (!hasTelegramBotToken()) {
    return { ok: false, error: hubCopy.errBotTokenMissing };
  }

  const baseUrl = resolvePublicSiteBaseUrl();
  if (!/^https:\/\/(?!localhost\b)/i.test(baseUrl)) {
    return { ok: false, error: hubCopy.errWebhookLocalhost };
  }

  const webhookUrl = `${baseUrl}/api/telegram/webhook`;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || null;
  const res = await registerTelegramWebhookAndCommands(webhookUrl, secret);

  if (!res.ok) {
    return { ok: false, error: res.error ?? hubCopy.errBotTokenMissing };
  }

  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");

  return {
    ok: true,
    webhookUrl,
    message: format(hubCopy.webhookSuccess, { url: webhookUrl }),
  };
}

export async function triggerManualPriceAlertAction(
  mode: "official" | "predictions"
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  const hubCopy = auth.dict.social.adminHub;

  if (!hasTelegramBotToken()) {
    return { ok: false, error: hubCopy.errBotTokenMissing };
  }

  const res =
    mode === "official"
      ? await dispatchOfficialPriceChangesBroadcast({ force: true })
      : await dispatchPreMidnightPriceWarningBroadcast({ force: true });

  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");

  if (res.risersCount === 0 && res.fallersCount === 0) {
    return { ok: false, error: hubCopy.pricePushEmpty };
  }

  return {
    ok: true,
    message: format(hubCopy.pricePushSuccess, { sent: res.sentCount }),
  };
}

function buildSampleLiveAlertCaption(card: LiveAlertCardData): {
  html: string;
  button: { text: string; url: string };
} {
  const dict = getDictionary(card.locale);
  const tg = dict.social.tg;
  const liveCopy = dict.live;
  const baseUrl = resolvePublicSiteBaseUrl();
  const liveUrl = `${baseUrl}${localePath(card.locale, `/live?id=${card.managerId}`)}`;
  const ev = card.heroEvent;

  const signedPts = (pts: number) =>
    `${formatSignedInt(pts)} ${pointUnitForCount(pts, liveCopy)}`;

  const headline =
    ev?.kind === "cs_lost"
      ? format(tg.liveAlertCsLost, { player: ev.playerName })
      : format(tg.liveAlertGoalCaptain, { player: ev?.playerName ?? "Haaland" });

  const detailLine = ev
    ? `👕 ${escapeTelegramHtml(ev.teamShort)} • <b>${escapeTelegramHtml(signedPts(ev.effectivePointsDelta))}</b>${ev.multiplier >= 2 ? escapeTelegramHtml(` ${tg.liveAlertCapTag2x}`) : ""}`
    : "";

  const arrowLine =
    card.verdictTone === "up"
      ? format(tg.liveAlertArrowGreen, { delta: signedPts(card.safetyDelta) })
      : format(tg.liveAlertArrowRed, {
          need: formatPointsText(Math.abs(card.safetyDelta), liveCopy),
        });

  const swingStr =
    card.rankDelta !== null ? formatFullRankSwing(card.rankDelta) : "—";
  const pctStr =
    card.rankDeltaPercent !== null
      ? `${card.rankDeltaPercent > 0 ? "+" : ""}${card.rankDeltaPercent.toFixed(1)}%`
      : "";

  const summaryLine = format(tg.liveAlertSummaryLineWithPct, {
    gw: card.gameweekId,
    gwPts: card.gwPoints,
    played: card.playedCount,
    total: card.totalCount,
    swing: swingStr,
    pct: pctStr,
  });

  const hookLine =
    card.verdictTone === "up"
      ? format(tg.liveAlertHookThreat, { swing: "▼ -42k" })
      : format(tg.liveAlertHookCloseGreen, {
          pts: Math.abs(card.safetyDelta),
          left: card.remainingCount,
        });

  const suspenseFooter =
    ev?.kind === "cs_lost"
      ? tg.liveAlertSuspenseFooter
      : tg.liveAlertSuspenseGoalFooter;

  const html = [
    [`<b>${escapeTelegramHtml(headline)}</b>`, detailLine]
      .filter(Boolean)
      .join("\n"),
    `<b>${escapeTelegramHtml(arrowLine)}</b>\n${escapeTelegramHtml(summaryLine)}`,
    `${escapeTelegramHtml(hookLine)}\n<b>${escapeTelegramHtml(suspenseFooter)}</b>`,
  ].join("\n\n");

  return {
    html,
    button: { text: tg.liveAlertRevealBtn, url: liveUrl },
  };
}

export async function sendTestLiveAlertAction({
  locale,
  scenario,
}: {
  locale: Locale;
  scenario: LiveAlertPreviewScenario;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  const hubCopy = auth.dict.social.adminHub;

  if (!hasTelegramBotToken()) {
    return { ok: false, error: hubCopy.errBotTokenMissing };
  }

  const link = await prisma.telegramLink.findUnique({
    where: { userId: auth.actor.id },
    select: { chatId: true, user: { select: { fplManagerId: true } } },
  });

  if (!link) {
    return { ok: false, error: hubCopy.errAdminTelegramNotLinked };
  }

  const card = await buildSampleLiveAlertCardData(locale, scenario);
  if (link.user.fplManagerId) {
    card.managerId = link.user.fplManagerId;
  }

  const { html, button } = buildSampleLiveAlertCaption(card);
  const photoBuffer = await renderLiveAlertCardBuffer(card);

  const res = await sendTelegramRichDetailed({
    chatId: link.chatId,
    html,
    photoBuffer,
    photoFilename: `doctorfpl-live-test-${locale}.png`,
    button,
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.description ?? hubCopy.errBotTokenMissing,
    };
  }

  return {
    ok: true,
    message: hubCopy.testLiveAlertSuccess,
  };
}

export async function sendCustomSocialBroadcastAction(input: {
  textAr: string;
  textEn: string;
  buttonText?: string;
  buttonUrl?: string;
  targetAr: boolean;
  targetEn: boolean;
  targetBot: boolean;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  const hubCopy = auth.dict.social.adminHub;

  if (!hasTelegramBotToken()) {
    return { ok: false, error: hubCopy.errBotTokenMissing };
  }

  const cleanAr = input.textAr.trim();
  const cleanEn = input.textEn.trim();
  const hasTarget = input.targetAr || input.targetEn || input.targetBot;
  if ((!cleanAr && !cleanEn) || !hasTarget) {
    return { ok: false, error: hubCopy.errBroadcastEmpty };
  }

  const cleanBtnUrl = normalizeSocialUrl(input.buttonUrl);
  const cleanBtnText = input.buttonText?.trim() || "";
  const button =
    cleanBtnUrl && cleanBtnText
      ? { text: cleanBtnText, url: cleanBtnUrl }
      : null;

  const settings = await querySocialSettings();
  let totalSent = 0;
  let totalFailed = 0;

  if (input.targetAr && settings.telegramChannelArId) {
    const text = cleanAr || cleanEn;
    const res = await sendTelegramRichDetailed({
      chatId: settings.telegramChannelArId,
      html: escapeTelegramHtml(text),
      button,
    });
    if (res.ok) totalSent += 1;
    else totalFailed += 1;
    await recordSocialBroadcastLog({
      type: "CUSTOM_BROADCAST",
      target: "CHANNEL_AR",
      locale: "ar",
      title: text.slice(0, 80),
      summary: text.slice(0, 300),
      sentCount: res.ok ? 1 : 0,
      failedCount: res.ok ? 0 : 1,
      error: res.description ?? null,
    });
  }

  if (input.targetEn && settings.telegramChannelEnId) {
    const text = cleanEn || cleanAr;
    const res = await sendTelegramRichDetailed({
      chatId: settings.telegramChannelEnId,
      html: escapeTelegramHtml(text),
      button,
    });
    if (res.ok) totalSent += 1;
    else totalFailed += 1;
    await recordSocialBroadcastLog({
      type: "CUSTOM_BROADCAST",
      target: "CHANNEL_EN",
      locale: "en",
      title: text.slice(0, 80),
      summary: text.slice(0, 300),
      sentCount: res.ok ? 1 : 0,
      failedCount: res.ok ? 0 : 1,
      error: res.description ?? null,
    });
  }

  if (input.targetBot) {
    const subscribers = await prisma.telegramLink.findMany({
      where: { active: true },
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
        const loc =
          (sub.user.preferences?.locale ?? sub.user.locale) === "EN"
            ? "en"
            : "ar";
        const body = loc === "en" ? cleanEn || cleanAr : cleanAr || cleanEn;
        return sendTelegramRichDetailed({
          chatId: sub.chatId,
          html: escapeTelegramHtml(body),
          button,
        });
      });

      totalSent += batch.sentCount;
      totalFailed += batch.failedCount;

      await recordSocialBroadcastLog({
        type: "CUSTOM_BROADCAST",
        target: "BOT_USERS",
        locale: "ar",
        title: (cleanAr || cleanEn).slice(0, 80),
        summary: (cleanAr || cleanEn).slice(0, 300),
        sentCount: batch.sentCount,
        failedCount: batch.failedCount,
      });
    }
  }

  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");

  return {
    ok: true,
    message: format(hubCopy.broadcastSuccess, {
      sent: totalSent,
      failed: totalFailed,
    }),
  };
}
