import { NextResponse, type NextRequest } from "next/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  processTelegramCallbackQuery,
  processTelegramWebhookMessage,
} from "@/server/services/telegram-bot";

type WebhookPayload = {
  message?: {
    text?: string;
    chat?: {
      id?: number;
      username?: string;
    };
    from?: {
      username?: string;
      language_code?: string;
    };
  };
  callback_query?: {
    id?: string;
    data?: string;
    message?: {
      message_id?: number;
      chat?: {
        id?: number;
      };
    };
  };
};

/**
 * Production Telegram Bot Webhook (`/api/telegram/webhook`).
 *
 * Processes:
 * - `/start <code>` linking handshakes, `/start`, `/stop`
 * - Interactive commands: `/prices`, `/deadline`, `/myteam`, `/settings`, `/help`
 * - Inline button `callback_query` toggles inside `/settings`
 *
 * Verified via `TELEGRAM_WEBHOOK_SECRET` when configured, and throttled at
 * 15 actions/minute per chat.
 */
export async function POST(request: NextRequest) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret) {
    const incomingSecret = request.headers.get(
      "x-telegram-bot-api-secret-token"
    );
    if (incomingSecret !== expectedSecret) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  let payload: WebhookPayload;
  try {
    payload = (await request.json()) as WebhookPayload;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // 1. Inline keyboard callback query (`/settings` toggles)
  const cb = payload.callback_query;
  if (
    cb?.id &&
    typeof cb.data === "string" &&
    typeof cb.message?.chat?.id === "number" &&
    typeof cb.message?.message_id === "number"
  ) {
    const limit = await consumeRateLimit(`tg-webhook:${cb.message.chat.id}`, {
      window: 60,
      max: 20,
    });
    if (limit.allowed) {
      await processTelegramCallbackQuery({
        callbackQueryId: cb.id,
        chatId: BigInt(cb.message.chat.id),
        messageId: cb.message.message_id,
        data: cb.data,
      });
    }
    return NextResponse.json({ ok: true });
  }

  // 2. Text messages & bot commands
  const msg = payload.message;
  const rawChatId = msg?.chat?.id;
  const text = msg?.text;

  if (typeof rawChatId !== "number" || typeof text !== "string") {
    return NextResponse.json({ ok: true });
  }

  const limit = await consumeRateLimit(`tg-webhook:${rawChatId}`, {
    window: 60,
    max: 15,
  });
  if (!limit.allowed) {
    return NextResponse.json({ ok: true });
  }

  const username = msg?.from?.username ?? msg?.chat?.username ?? null;
  await processTelegramWebhookMessage({
    chatId: BigInt(rawChatId),
    username,
    text,
    languageCode: msg?.from?.language_code ?? null,
  });

  return NextResponse.json({ ok: true });
}
