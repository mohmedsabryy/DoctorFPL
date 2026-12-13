import { randomBytes } from "node:crypto";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { readLocalEditorialMediaBytes } from "./media-storage";
import { prisma } from "./prisma";
import { getRedis } from "./redis";
import {
  escapeTelegramHtml,
  resolvePublicSiteBaseUrl,
  truncateTelegramHtml,
} from "./telegram-formatters";

export { escapeTelegramHtml, truncateTelegramHtml } from "./telegram-formatters";

const LINK_KEY_PREFIX = "tg:link:";
const BOT_INFO_KEY = "tg:bot:info";
const LINK_TTL_SECONDS = 10 * 60;
const PHOTO_CAPTION_LIMIT = 1020;
const MESSAGE_TEXT_LIMIT = 4090;

export type BotInfo = {
  username: string;
  firstName: string;
};

export type TelegramInlineButton =
  | { text: string; url: string }
  | { text: string; callback_data: string };

export type TelegramSendResult = {
  ok: boolean;
  errorCode?: number;
  description?: string;
  retryAfter?: number;
  messageId?: number;
  blocked?: boolean;
};

export type TelegramWebhookStatus = {
  configured: boolean;
  url: string;
  pendingUpdateCount: number;
  lastErrorMessage: string | null;
};

type LocalLinkEntry = {
  userId: string;
  expiresAt: number;
};

const localLinkStore = new Map<string, LocalLinkEntry>();

let cachedBotInfo: { value: BotInfo; expiresAt: number } | null = null;
let cachedWebhookCheck: { hasWebhook: boolean; expiresAt: number } | null = null;

export function hasTelegramBotToken(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
}

function botToken(): string | null {
  const raw = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return raw ? raw : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isBlockedError(errorCode?: number, description?: string): boolean {
  if (errorCode === 403) return true;
  if (
    errorCode === 400 &&
    description &&
    /chat not found|user is deactivated|bot was blocked/i.test(description)
  ) {
    return true;
  }
  return false;
}

async function callTelegramApiDetailed<T>(
  method: string,
  body?: Record<string, unknown>,
  allowRetryOn429 = true
): Promise<
  | { ok: true; result: T }
  | {
      ok: false;
      errorCode?: number;
      description?: string;
      retryAfter?: number;
      blocked?: boolean;
    }
> {
  const token = botToken();
  if (!token) {
    return { ok: false, errorCode: 0, description: "missing_bot_token" };
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/${method}`,
      {
        method: body ? "POST" : "GET",
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      }
    );

    const json = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    };

    if (json.ok && json.result !== undefined) {
      return { ok: true, result: json.result };
    }

    const errorCode = json.error_code ?? response.status;
    const retryAfter = json.parameters?.retry_after;

    if (
      errorCode === 429 &&
      allowRetryOn429 &&
      typeof retryAfter === "number" &&
      retryAfter > 0 &&
      retryAfter <= 6
    ) {
      await sleep((retryAfter + 0.25) * 1000);
      return callTelegramApiDetailed<T>(method, body, false);
    }

    return {
      ok: false,
      errorCode,
      description: json.description,
      retryAfter,
      blocked: isBlockedError(errorCode, json.description),
    };
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message : "network_error",
    };
  }
}

export async function getTelegramBotInfo(): Promise<BotInfo | null> {
  if (!botToken()) return null;

  const now = Date.now();
  if (cachedBotInfo && cachedBotInfo.expiresAt > now) {
    return cachedBotInfo.value;
  }

  const redis = getRedis();
  if (redis) {
    try {
      const hit = await redis.get<BotInfo>(BOT_INFO_KEY);
      if (hit?.username) {
        cachedBotInfo = { value: hit, expiresAt: now + 30 * 60 * 1000 };
        return hit;
      }
    } catch {
      // Fall through to live getMe lookup
    }
  }

  const res = await callTelegramApiDetailed<{
    username?: string;
    first_name?: string;
  }>("getMe");
  if (!res.ok || !res.result.username) return null;

  const info: BotInfo = {
    username: res.result.username,
    firstName: res.result.first_name ?? "DoctorFPL",
  };
  cachedBotInfo = { value: info, expiresAt: now + 30 * 60 * 1000 };

  if (redis) {
    try {
      await redis.set(BOT_INFO_KEY, info, { ex: 3600 });
    } catch {
      // Non-fatal
    }
  }

  return info;
}

export async function getTelegramWebhookStatus(): Promise<TelegramWebhookStatus> {
  const res = await callTelegramApiDetailed<{
    url?: string;
    pending_update_count?: number;
    last_error_message?: string;
  }>("getWebhookInfo");

  if (!res.ok) {
    return {
      configured: false,
      url: "",
      pendingUpdateCount: 0,
      lastErrorMessage: res.description ?? null,
    };
  }

  const url = (res.result.url ?? "").trim();
  return {
    configured: Boolean(url),
    url,
    pendingUpdateCount: res.result.pending_update_count ?? 0,
    lastErrorMessage: res.result.last_error_message ?? null,
  };
}

export async function isTelegramWebhookActive(): Promise<boolean> {
  const now = Date.now();
  if (cachedWebhookCheck && cachedWebhookCheck.expiresAt > now) {
    return cachedWebhookCheck.hasWebhook;
  }

  const status = await getTelegramWebhookStatus();
  cachedWebhookCheck = {
    hasWebhook: status.configured,
    expiresAt: now + 5 * 60 * 1000,
  };
  return status.configured;
}

/**
 * Registers the production HTTPS webhook and installs the bilingual `/`
 * command menu in Telegram so users see `/prices`, `/deadline`, `/myteam`,
 * `/settings`, and `/help` directly in the bot menu.
 */
export async function registerTelegramWebhookAndCommands(
  webhookUrl: string,
  secretToken?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const payload: Record<string, unknown> = {
    url: webhookUrl,
    allowed_updates: ["message", "callback_query"],
  };
  if (secretToken && secretToken.trim()) {
    payload.secret_token = secretToken.trim();
  }

  const res = await callTelegramApiDetailed<boolean>("setWebhook", payload);
  if (!res.ok) {
    return { ok: false, error: res.description ?? "setWebhook_failed" };
  }

  cachedWebhookCheck = {
    hasWebhook: true,
    expiresAt: Date.now() + 5 * 60 * 1000,
  };

  // Install default English + Arabic bot command menus (best-effort)
  await Promise.all([
    callTelegramApiDetailed("setMyCommands", {
      commands: [
        { command: "live", description: "Live arrow & GW points card for your team" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "prices", description: "Tonight's FPL price risers & fallers" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "deadline", description: "Countdown to next FPL GW deadline" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "myteam", description: "Check squad injuries & price risks" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "settings", description: "Manage your alerts & language" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "help", description: "List all DoctorFPL bot commands" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "stop", description: "Pause notifications" }, // i18n-exempt: Telegram Bot API command menu metadata
      ],
    }),
    callTelegramApiDetailed("setMyCommands", {
      language_code: "ar",
      commands: [
        { command: "live", description: "بطاقة السهم الأخضر/الأحمر ونقاط فريقك المباشرة" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "prices", description: "توقعات تغيّر أسعار اللاعبين الليلة" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "deadline", description: "العد التنازلي للديدلاين القادم" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "myteam", description: "فحص إصابات وأسعار لاعبي تشكيلتك" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "settings", description: "تعديل الإشعارات ولغة البوت" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "help", description: "عرض جميع أوامر البوت" }, // i18n-exempt: Telegram Bot API command menu metadata
        { command: "stop", description: "إيقاف الإشعارات مؤقتًا" }, // i18n-exempt: Telegram Bot API command menu metadata
      ],
    }),
  ]);

  return { ok: true };
}

export async function mintTelegramLinkCode(userId: string): Promise<string> {
  const code = randomBytes(12).toString("hex");
  const expiresAt = Date.now() + LINK_TTL_SECONDS * 1000;
  localLinkStore.set(code, { userId, expiresAt });

  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(`${LINK_KEY_PREFIX}${code}`, userId, {
        ex: LINK_TTL_SECONDS,
      });
    } catch {
      // Local store still holds the code on this instance
    }
  }

  return code;
}

export async function resolveTelegramLinkCode(
  code: string,
  consume = true
): Promise<string | null> {
  if (!/^[a-f0-9]{16,40}$/i.test(code)) return null;

  const redis = getRedis();
  if (redis) {
    try {
      const key = `${LINK_KEY_PREFIX}${code}`;
      const userId = await redis.get<string>(key);
      if (userId) {
        if (consume) {
          await redis.del(key);
          localLinkStore.delete(code);
        }
        return userId;
      }
    } catch {
      // Fall back to in-memory store
    }
  }

  const local = localLinkStore.get(code);
  if (!local) return null;
  if (local.expiresAt <= Date.now()) {
    localLinkStore.delete(code);
    return null;
  }
  if (consume) {
    localLinkStore.delete(code);
  }
  return local.userId;
}

function isValidTelegramInlineUrl(url: string): boolean {
  return /^https:\/\/(?!localhost\b)/i.test(url);
}

function buildInlineKeyboard(
  button?: { text: string; url: string } | null,
  buttons?: TelegramInlineButton[][] | null
): {
  replyMarkup?: { inline_keyboard: TelegramInlineButton[][] };
  fallbackUrls: string[];
} {
  const fallbackUrls: string[] = [];
  const rows: TelegramInlineButton[][] = [];

  const sourceRows: TelegramInlineButton[][] = buttons
    ? buttons
    : button
      ? [[button]]
      : [];

  for (const row of sourceRows) {
    const cleanRow: TelegramInlineButton[] = [];
    for (const btn of row) {
      if ("callback_data" in btn) {
        cleanRow.push(btn);
      } else if (isValidTelegramInlineUrl(btn.url)) {
        cleanRow.push(btn);
      } else if (btn.url) {
        fallbackUrls.push(btn.url);
      }
    }
    if (cleanRow.length > 0) rows.push(cleanRow);
  }

  return {
    replyMarkup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
    fallbackUrls,
  };
}

export async function sendTelegramMessage(
  chatId: bigint | number | string,
  text: string
): Promise<boolean> {
  const res = await callTelegramApiDetailed<{ message_id?: number }>(
    "sendMessage",
    {
      chat_id: String(chatId),
      text: text.slice(0, MESSAGE_TEXT_LIMIT),
      disable_web_page_preview: true,
    }
  );
  return res.ok;
}

async function sendPhotoMultipart({
  chatId,
  bytes,
  mimeType,
  filename,
  caption,
  replyMarkup,
}: {
  chatId: bigint | number | string;
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
  caption: string;
  replyMarkup?: { inline_keyboard: TelegramInlineButton[][] };
}): Promise<TelegramSendResult> {
  const token = botToken();
  if (!token) return { ok: false, description: "missing_bot_token" };

  try {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    form.append(
      "photo",
      new Blob([new Uint8Array(bytes)], { type: mimeType }),
      filename
    );
    if (caption) {
      form.append("caption", truncateTelegramHtml(caption, PHOTO_CAPTION_LIMIT));
      form.append("parse_mode", "HTML");
    }
    if (replyMarkup) {
      form.append("reply_markup", JSON.stringify(replyMarkup));
    }

    const resp = await fetch(
      `https://api.telegram.org/bot${token}/sendPhoto`,
      {
        method: "POST",
        body: form,
        cache: "no-store",
      }
    );
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { message_id?: number };
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    };
    if (json.ok) {
      return { ok: true, messageId: json.result?.message_id };
    }
    return {
      ok: false,
      errorCode: json.error_code ?? resp.status,
      description: json.description,
      retryAfter: json.parameters?.retry_after,
      blocked: isBlockedError(json.error_code ?? resp.status, json.description),
    };
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message : "photo_upload_error",
    };
  }
}

/**
 * Rich Telegram sender supporting:
 * - Binary PNG buffer (`photoBuffer`) — ideal for auto-generated price cards
 * - Local `/api/media/...` or HTTPS image URL (`imageUrl`)
 * - Multi-row inline buttons (`buttons`) or single `button`
 * - Automatic caption-length overflow split (sends photo + full text message
 *   when HTML exceeds Telegram's 1024-char photo caption limit so nothing is lost)
 * - Safe HTML truncation & 429 retry + 403 block detection
 */
export async function sendTelegramRichDetailed({
  chatId,
  html,
  imageUrl,
  photoBuffer,
  photoFilename = "doctorfpl-card.png",
  photoCaptionOverride,
  overflowPhotoCaption,
  button,
  buttons,
  disableWebPagePreview = true,
}: {
  chatId: bigint | number | string;
  html: string;
  imageUrl?: string | null;
  photoBuffer?: Uint8Array | null;
  photoFilename?: string;
  photoCaptionOverride?: string | null;
  overflowPhotoCaption?: string | null;
  button?: { text: string; url: string } | null;
  buttons?: TelegramInlineButton[][] | null;
  disableWebPagePreview?: boolean;
}): Promise<TelegramSendResult> {
  const token = botToken();
  if (!token) return { ok: false, description: "missing_bot_token" };

  const { replyMarkup, fallbackUrls } = buildInlineKeyboard(button, buttons);
  const finalHtml =
    fallbackUrls.length > 0
      ? `${html}\n\n${fallbackUrls.map((u) => escapeTelegramHtml(u)).join("\n")}`
      : html;

  const captionFitsPhoto = finalHtml.length <= PHOTO_CAPTION_LIMIT;
  const captionToAttach = photoCaptionOverride
    ? truncateTelegramHtml(photoCaptionOverride, PHOTO_CAPTION_LIMIT)
    : captionFitsPhoto
      ? finalHtml
      : overflowPhotoCaption
        ? truncateTelegramHtml(overflowPhotoCaption, PHOTO_CAPTION_LIMIT)
        : truncateTelegramHtml(finalHtml.split("\n\n")[0] ?? finalHtml, 220);

  // 1. Binary PNG buffer upload (highest fidelity, works from localhost & Vercel)
  if (photoBuffer && photoBuffer.byteLength > 0) {
    const photoRes = await sendPhotoMultipart({
      chatId,
      bytes: photoBuffer,
      mimeType: "image/png",
      filename: photoFilename,
      caption: captionToAttach,
      replyMarkup: captionFitsPhoto && !photoCaptionOverride ? replyMarkup : undefined,
    });
    if (photoRes.ok) {
      if (captionFitsPhoto && !photoCaptionOverride) {
        return photoRes;
      }
      // Send full text message + CTA button right below the graphic card
      const followUp = await callTelegramApiDetailed<{ message_id?: number }>(
        "sendMessage",
        {
          chat_id: String(chatId),
          text: truncateTelegramHtml(finalHtml, MESSAGE_TEXT_LIMIT),
          parse_mode: "HTML",
          disable_web_page_preview: disableWebPagePreview,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }
      );
      return followUp.ok
        ? { ok: true, messageId: followUp.result.message_id }
        : {
            ok: true,
            messageId: photoRes.messageId,
            description: followUp.description,
          };
    }
    if (photoRes.blocked) return photoRes;
  }

  // 2. Local or HTTPS imageUrl
  if (imageUrl) {
    let photoSent: TelegramSendResult | null = null;

    if (imageUrl.startsWith("/api/media/") || imageUrl.startsWith("/uploads/")) {
      const localFile = await readLocalEditorialMediaBytes(imageUrl);
      if (localFile && localFile.mimeType !== "image/avif") {
        photoSent = await sendPhotoMultipart({
          chatId,
          bytes: localFile.bytes,
          mimeType: localFile.mimeType,
          filename: localFile.filename,
          caption: captionToAttach,
          replyMarkup: captionFitsPhoto ? replyMarkup : undefined,
        });
      }
    } else if (/^https:\/\//i.test(imageUrl)) {
      const remoteRes = await callTelegramApiDetailed<{ message_id?: number }>(
        "sendPhoto",
        {
          chat_id: String(chatId),
          photo: imageUrl,
          caption: captionToAttach,
          parse_mode: "HTML",
          ...(captionFitsPhoto && replyMarkup
            ? { reply_markup: replyMarkup }
            : {}),
        }
      );
      photoSent = remoteRes.ok
        ? { ok: true, messageId: remoteRes.result.message_id }
        : {
            ok: false,
            errorCode: remoteRes.errorCode,
            description: remoteRes.description,
            blocked: remoteRes.blocked,
          };
    }

    if (photoSent?.ok) {
      if (captionFitsPhoto) return photoSent;
      const followUp = await callTelegramApiDetailed<{ message_id?: number }>(
        "sendMessage",
        {
          chat_id: String(chatId),
          text: truncateTelegramHtml(finalHtml, MESSAGE_TEXT_LIMIT),
          parse_mode: "HTML",
          disable_web_page_preview: disableWebPagePreview,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }
      );
      return followUp.ok
        ? { ok: true, messageId: followUp.result.message_id }
        : photoSent;
    }
    if (photoSent?.blocked) return photoSent;
  }

  // 3. Text-only rich HTML message with Inline CTA buttons
  const msgRes = await callTelegramApiDetailed<{ message_id?: number }>(
    "sendMessage",
    {
      chat_id: String(chatId),
      text: truncateTelegramHtml(finalHtml, MESSAGE_TEXT_LIMIT),
      parse_mode: "HTML",
      disable_web_page_preview: disableWebPagePreview,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }
  );

  if (msgRes.ok) {
    return { ok: true, messageId: msgRes.result.message_id };
  }
  return {
    ok: false,
    errorCode: msgRes.errorCode,
    description: msgRes.description,
    retryAfter: msgRes.retryAfter,
    blocked: msgRes.blocked,
  };
}

export async function sendTelegramRichNotification(args: {
  chatId: bigint | number | string;
  html: string;
  imageUrl?: string | null;
  photoBuffer?: Uint8Array | null;
  button?: { text: string; url: string } | null;
  buttons?: TelegramInlineButton[][] | null;
}): Promise<boolean> {
  const res = await sendTelegramRichDetailed(args);
  return res.ok;
}

/**
 * Sends a 2+ photo album (`sendMediaGroup`) followed by an optional full HTML
 * message/button when needed (great for 2-up side-by-side pitch snapshots).
 */
export async function sendTelegramPhotoAlbum({
  chatId,
  imageUrls,
  captionHtml,
  button,
}: {
  chatId: bigint | number | string;
  imageUrls: ReadonlyArray<string>;
  captionHtml: string;
  button?: { text: string; url: string } | null;
}): Promise<TelegramSendResult> {
  const token = botToken();
  if (!token) return { ok: false, description: "missing_bot_token" };

  const cleanUrls = imageUrls.filter(Boolean).slice(0, 4);
  if (cleanUrls.length < 2) {
    return sendTelegramRichDetailed({
      chatId,
      html: captionHtml,
      imageUrl: cleanUrls[0] ?? null,
      button,
    });
  }

  const form = new FormData();
  form.append("chat_id", String(chatId));

  const mediaItems: Array<{
    type: "photo";
    media: string;
    caption?: string;
    parse_mode?: "HTML";
  }> = [];

  let attachedCount = 0;
  for (let idx = 0; idx < cleanUrls.length; idx += 1) {
    const u = cleanUrls[idx]!;
    if (u.startsWith("/api/media/") || u.startsWith("/uploads/")) {
      const local = await readLocalEditorialMediaBytes(u);
      if (local && local.mimeType !== "image/avif") {
        const attachKey = `file_${idx}`;
        form.append(
          attachKey,
          new Blob([new Uint8Array(local.bytes)], { type: local.mimeType }),
          local.filename
        );
        mediaItems.push({
          type: "photo",
          media: `attach://${attachKey}`,
        });
        attachedCount += 1;
      }
    } else if (/^https:\/\//i.test(u)) {
      mediaItems.push({ type: "photo", media: u });
      attachedCount += 1;
    }
  }

  if (attachedCount < 2) {
    return sendTelegramRichDetailed({
      chatId,
      html: captionHtml,
      imageUrl: cleanUrls[0] ?? null,
      button,
    });
  }

  form.append("media", JSON.stringify(mediaItems));

  try {
    const resp = await fetch(
      `https://api.telegram.org/bot${token}/sendMediaGroup`,
      {
        method: "POST",
        body: form,
        cache: "no-store",
      }
    );
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
    };
    if (!json.ok) {
      return sendTelegramRichDetailed({
        chatId,
        html: captionHtml,
        imageUrl: cleanUrls[0] ?? null,
        button,
      });
    }

    // Send clean formatted text + inline CTA button right below the photo pair
    return sendTelegramRichDetailed({
      chatId,
      html: captionHtml,
      button,
    });
  } catch {
    return sendTelegramRichDetailed({
      chatId,
      html: captionHtml,
      imageUrl: cleanUrls[0] ?? null,
      button,
    });
  }
}

export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<boolean> {
  const res = await callTelegramApiDetailed<boolean>("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 190) } : {}),
  });
  return res.ok;
}

export async function editTelegramMessageInlineKeyboard({
  chatId,
  messageId,
  buttons,
}: {
  chatId: bigint | number | string;
  messageId: number;
  buttons: TelegramInlineButton[][];
}): Promise<boolean> {
  const res = await callTelegramApiDetailed("editMessageReplyMarkup", {
    chat_id: String(chatId),
    message_id: messageId,
    reply_markup: { inline_keyboard: buttons },
  });
  return res.ok;
}

/**
 * Rate-limit-safe wave broadcaster for Personal Bot subscribers.
 * Sends up to 12 messages per wave (~20 msg/s max, safely below Telegram's
 * 30 msg/s ceiling) and automatically marks blocked (`403`) chats inactive.
 */
export async function sendTelegramBatch<
  T extends { chatId: bigint; userId: string },
>(
  recipients: ReadonlyArray<T>,
  sendOne: (recipient: T) => Promise<TelegramSendResult>,
  waveSize = 12
): Promise<{
  sentCount: number;
  failedCount: number;
  blockedUserIds: string[];
  results: Array<{ recipient: T; result: TelegramSendResult }>;
}> {
  const results: Array<{ recipient: T; result: TelegramSendResult }> = [];
  const blockedUserIds: string[] = [];
  let sentCount = 0;
  let failedCount = 0;

  for (let i = 0; i < recipients.length; i += waveSize) {
    const wave = recipients.slice(i, i + waveSize);
    const waveResults = await Promise.all(
      wave.map(async (recipient) => {
        const result = await sendOne(recipient);
        return { recipient, result };
      })
    );

    for (const item of waveResults) {
      results.push(item);
      if (item.result.ok) {
        sentCount += 1;
      } else {
        failedCount += 1;
        if (item.result.blocked) {
          blockedUserIds.push(item.recipient.userId);
        }
      }
    }

    if (i + waveSize < recipients.length) {
      await sleep(550);
    }
  }

  if (blockedUserIds.length > 0) {
    await prisma.telegramLink
      .updateMany({
        where: { userId: { in: blockedUserIds } },
        data: { active: false },
      })
      .catch(() => {
        // Non-fatal cleanup
      });
  }

  return { sentCount, failedCount, blockedUserIds, results };
}

function buildBotWelcomePayload(
  locale: "AR" | "EN",
  name: string
): { html: string; button: { text: string; url: string } } {
  const targetLocale = locale === "EN" ? "en" : "ar";
  const copy = getDictionary(targetLocale).settings.notifications;
  const safeName = `<b>${escapeTelegramHtml(name)}</b>`;
  const title = format(copy.botWelcomeTitle, { name: safeName });
  const features = escapeTelegramHtml(copy.botWelcomeFeatures);
  const footer = escapeTelegramHtml(copy.botWelcomeFooter);
  const baseUrl = resolvePublicSiteBaseUrl();

  return {
    html: `${title}\n\n${features}\n\n<i>${footer}</i>`,
    button: {
      text: copy.botOpenSiteButton,
      url: `${baseUrl}${localePath(targetLocale, "/")}`,
    },
  };
}

function buildBotStatusMessage(
  locale: "AR" | "EN",
  kind: "paused" | "resumed" | "test"
): string {
  const copy = getDictionary(locale === "AR" ? "ar" : "en").settings
    .notifications;
  switch (kind) {
    case "paused":
      return copy.botPaused;
    case "resumed":
      return copy.botResumed;
    case "test":
      return copy.botTestAlert;
  }
}

export async function sendTestAlertToUser(
  chatId: bigint,
  locale: "AR" | "EN"
): Promise<boolean> {
  return sendTelegramMessage(chatId, buildBotStatusMessage(locale, "test"));
}

export async function handleTelegramIncomingText({
  chatId,
  username,
  text,
}: {
  chatId: bigint;
  username: string | null;
  text: string;
}): Promise<{ matchedUserId: string | null; handled: boolean }> {
  const trimmed = text.trim();

  if (trimmed.startsWith("/start ")) {
    const code = trimmed.slice(7).trim();
    const userId = await resolveTelegramLinkCode(code, true);
    if (!userId) return { matchedUserId: null, handled: true };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, locale: true },
    });
    if (!user) return { matchedUserId: null, handled: true };

    await prisma.$transaction([
      prisma.telegramLink.deleteMany({
        where: { OR: [{ userId: user.id }, { chatId }] },
      }),
      prisma.telegramLink.create({
        data: {
          userId: user.id,
          chatId,
          username,
          active: true,
        },
      }),
      prisma.userPreferences.upsert({
        where: { userId: user.id },
        create: { userId: user.id, locale: user.locale },
        update: {},
      }),
    ]);

    const welcome = buildBotWelcomePayload(user.locale, user.name);
    await sendTelegramRichNotification({
      chatId,
      html: welcome.html,
      button: welcome.button,
    });
    return { matchedUserId: user.id, handled: true };
  }

  if (trimmed === "/stop" || trimmed.startsWith("/stop@")) {
    const existing = await prisma.telegramLink.findUnique({
      where: { chatId },
      include: { user: { select: { locale: true } } },
    });
    if (existing) {
      await prisma.telegramLink.update({
        where: { id: existing.id },
        data: { active: false },
      });
      await sendTelegramMessage(
        chatId,
        buildBotStatusMessage(existing.user.locale, "paused")
      );
    }
    return { matchedUserId: null, handled: true };
  }

  if (trimmed === "/start" || trimmed.startsWith("/start@")) {
    const existing = await prisma.telegramLink.findUnique({
      where: { chatId },
      include: { user: { select: { locale: true } } },
    });
    if (existing) {
      await prisma.telegramLink.update({
        where: { id: existing.id },
        data: { active: true },
      });
      await sendTelegramMessage(
        chatId,
        buildBotStatusMessage(existing.user.locale, "resumed")
      );
    } else {
      const help = getDictionary("ar").social.tg.cmdHelpBody;
      await sendTelegramRichNotification({ chatId, html: help });
    }
    return { matchedUserId: null, handled: true };
  }

  return { matchedUserId: null, handled: false };
}

type TelegramRawUpdate = {
  update_id: number;
  message?: {
    text?: string;
    chat?: {
      id?: number;
      type?: string;
      username?: string;
    };
    from?: {
      username?: string;
    };
  };
};

/**
 * Local-development fallback when no HTTPS webhook is registered on the bot:
 * safely inspects pending `getUpdates` messages so `/start <code>` links work
 * seamlessly on `localhost` without requiring an external tunnel. Never called
 * when a production webhook URL is active.
 */
export async function pollPendingTelegramUpdates(): Promise<void> {
  if (await isTelegramWebhookActive()) return;

  const updatesRes = await callTelegramApiDetailed<TelegramRawUpdate[]>(
    "getUpdates",
    {
      timeout: 0,
      allowed_updates: ["message"],
    }
  );
  if (!updatesRes.ok || updatesRes.result.length === 0) return;

  let highestUpdateId = 0;
  for (const update of updatesRes.result) {
    if (update.update_id > highestUpdateId) {
      highestUpdateId = update.update_id;
    }

    const msg = update.message;
    const rawChatId = msg?.chat?.id;
    const text = msg?.text;
    if (typeof rawChatId !== "number" || typeof text !== "string") continue;

    const uname = msg?.from?.username ?? msg?.chat?.username ?? null;
    await handleTelegramIncomingText({
      chatId: BigInt(rawChatId),
      username: uname,
      text,
    });
  }

  if (highestUpdateId > 0) {
    await callTelegramApiDetailed("getUpdates", {
      offset: highestUpdateId + 1,
      limit: 1,
      timeout: 0,
    });
  }
}
