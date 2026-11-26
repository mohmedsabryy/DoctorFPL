import { NextResponse, type NextRequest } from "next/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { handleTelegramIncomingText } from "@/lib/telegram";

type WebhookPayload = {
  message?: {
    text?: string;
    chat?: {
      id?: number;
      username?: string;
    };
    from?: {
      username?: string;
    };
  };
};

/**
 * Production Telegram Bot Webhook (`/api/telegram/webhook`).
 *
 * Processes `/start <code>` account-linking handshakes as well as `/stop` and
 * `/start` subscription controls. Verified via `TELEGRAM_WEBHOOK_SECRET` when
 * configured, and throttled at 10 commands/minute per chat per docs/02b §9.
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

  const msg = payload.message;
  const rawChatId = msg?.chat?.id;
  const text = msg?.text;

  if (typeof rawChatId !== "number" || typeof text !== "string") {
    return NextResponse.json({ ok: true });
  }

  const limit = await consumeRateLimit(`tg-webhook:${rawChatId}`, {
    window: 60,
    max: 10,
  });
  if (!limit.allowed) {
    return NextResponse.json({ ok: true });
  }

  const username = msg?.from?.username ?? msg?.chat?.username ?? null;
  await handleTelegramIncomingText({
    chatId: BigInt(rawChatId),
    username,
    text,
  });

  return NextResponse.json({ ok: true });
}
