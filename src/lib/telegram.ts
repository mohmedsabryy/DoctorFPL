import { randomBytes } from "node:crypto";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { readLocalEditorialMediaBytes } from "./media-storage";
import { prisma } from "./prisma";
import { getRedis } from "./redis";

const LINK_KEY_PREFIX = "tg:link:";
const BOT_INFO_KEY = "tg:bot:info";
const LINK_TTL_SECONDS = 10 * 60;

type BotInfo = {
  username: string;
  firstName: string;
};

type LocalLinkEntry = {
  userId: string;
  expiresAt: number;
};

const localLinkStore = new Map<string, LocalLinkEntry>();

let cachedBotInfo: { value: BotInfo; expiresAt: number } | null = null;
let cachedWebhookCheck: { hasWebhook: boolean; expiresAt: number } | null = null;

function botToken(): string | null {
  const raw = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return raw ? raw : null;
}

async function callTelegramApi<T>(
  method: string,
  body?: Record<string, unknown>
): Promise<{ ok: true; result: T } | { ok: false }> {
  const token = botToken();
  if (!token) return { ok: false };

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

    if (!response.ok) return { ok: false };
    const json = (await response.json()) as { ok?: boolean; result?: T };
    if (!json.ok || json.result === undefined) return { ok: false };
    return { ok: true, result: json.result };
  } catch {
    return { ok: false };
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

  const res = await callTelegramApi<{ username?: string; first_name?: string }>(
    "getMe"
  );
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

export async function isTelegramWebhookActive(): Promise<boolean> {
  const now = Date.now();
  if (cachedWebhookCheck && cachedWebhookCheck.expiresAt > now) {
    return cachedWebhookCheck.hasWebhook;
  }

  const res = await callTelegramApi<{ url?: string }>("getWebhookInfo");
  const hasWebhook = Boolean(res.ok && res.result.url && res.result.url.trim());
  cachedWebhookCheck = { hasWebhook, expiresAt: now + 5 * 60 * 1000 };
  return hasWebhook;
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

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function resolvePublicSiteBaseUrl(): string {
  const pub = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (pub) return pub.replace(/\/+$/, "");
  const authUrl = process.env.BETTER_AUTH_URL?.trim();
  if (authUrl) return authUrl.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

function isValidTelegramInlineUrl(url: string): boolean {
  return /^https:\/\/(?!localhost\b)/i.test(url);
}

export async function sendTelegramMessage(
  chatId: bigint | number | string,
  text: string
): Promise<boolean> {
  const res = await callTelegramApi("sendMessage", {
    chat_id: String(chatId),
    text,
    disable_web_page_preview: true,
  });
  return res.ok;
}

export async function sendTelegramRichNotification({
  chatId,
  html,
  imageUrl,
  button,
}: {
  chatId: bigint | number | string;
  html: string;
  imageUrl?: string | null;
  button?: { text: string; url: string } | null;
}): Promise<boolean> {
  const token = botToken();
  if (!token) return false;

  const canUseInlineBtn = Boolean(
    button && isValidTelegramInlineUrl(button.url)
  );
  const replyMarkup =
    canUseInlineBtn && button
      ? { inline_keyboard: [[{ text: button.text, url: button.url }]] }
      : undefined;

  const finalHtml =
    !canUseInlineBtn && button
      ? `${html}\n\n${escapeTelegramHtml(button.url)}`
      : html;

  // 1. Attempt `sendPhoto` whenever a cover/inline image exists
  if (imageUrl) {
    const caption = finalHtml.slice(0, 1020);

    // Local `/api/media/...` upload -> stream multipart binary directly to Telegram
    if (imageUrl.startsWith("/api/media/") || imageUrl.startsWith("/uploads/")) {
      const localFile = await readLocalEditorialMediaBytes(imageUrl);
      // Telegram sendPhoto supports PNG/JPEG/WEBP/GIF natively via multipart FormData
      if (localFile && localFile.mimeType !== "image/avif") {
        try {
          const form = new FormData();
          form.append("chat_id", String(chatId));
          form.append(
            "photo",
            new Blob([new Uint8Array(localFile.bytes)], {
              type: localFile.mimeType,
            }),
            localFile.filename
          );
          form.append("caption", caption);
          form.append("parse_mode", "HTML");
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
          if (resp.ok) {
            const json = (await resp.json()) as { ok?: boolean };
            if (json.ok) return true;
          }
        } catch {
          // Fall through to text sendMessage
        }
      }
    } else if (/^https:\/\//i.test(imageUrl)) {
      const photoRes = await callTelegramApi("sendPhoto", {
        chat_id: String(chatId),
        photo: imageUrl,
        caption,
        parse_mode: "HTML",
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
      if (photoRes.ok) return true;
    }
  }

  // 2. Fallback or text-only rich HTML message with Inline CTA Button
  const msgRes = await callTelegramApi("sendMessage", {
    chat_id: String(chatId),
    text: finalHtml,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  return msgRes.ok;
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
}): Promise<{ matchedUserId: string | null }> {
  const trimmed = text.trim();

  if (trimmed.startsWith("/start ")) {
    const code = trimmed.slice(7).trim();
    const userId = await resolveTelegramLinkCode(code, true);
    if (!userId) return { matchedUserId: null };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, locale: true },
    });
    if (!user) return { matchedUserId: null };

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
    return { matchedUserId: user.id };
  }

  if (trimmed === "/stop") {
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
    return { matchedUserId: null };
  }

  if (trimmed === "/start") {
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
    }
    return { matchedUserId: null };
  }

  return { matchedUserId: null };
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

  const updatesRes = await callTelegramApi<TelegramRawUpdate[]>("getUpdates", {
    timeout: 0,
    allowed_updates: ["message"],
  });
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
    await callTelegramApi("getUpdates", {
      offset: highestUpdateId + 1,
      limit: 1,
      timeout: 0,
    });
  }
}
