import { localePath } from "@/i18n/config";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import {
  escapeTelegramHtml,
  hasTelegramBotToken,
  sendTelegramRichDetailed,
} from "@/lib/telegram";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";

/**
 * Deduplicated Founder / Admin Telegram Operational Alerts for Ask Doctor.
 *
 * Delivers high-signal alerts to:
 * 1) Explicit env chat IDs (`ASK_ALERT_TELEGRAM_CHAT_ID`, `TELEGRAM_ADMIN_CHAT_ID`,
 *    or `ENGINE_TELEGRAM_CHAT_ID`), AND/OR
 * 2) Linked Telegram chats of `ADMIN` users in PostgreSQL (`User.role === "ADMIN"`).
 *
 * Strictly deduplicated via atomic Redis `SET NX EX` locks so quota thresholds
 * alert at most once per UTC day and API key failovers alert at most once per hour.
 */

const ALERT_DEDUP_PREFIX = "ask:alert:sent:v1:";
const localSentLocks = new Map<string, number>();

async function acquireAlertDedupLock(
  dedupKey: string,
  ttlSeconds: number
): Promise<boolean> {
  const fullKey = `${ALERT_DEDUP_PREFIX}${dedupKey}`;
  const now = Date.now();
  const localUntil = localSentLocks.get(fullKey);
  if (localUntil && localUntil > now) {
    return false;
  }

  const redis = getRedis();
  if (redis) {
    try {
      const res = await redis.set(fullKey, "1", { nx: true, ex: ttlSeconds });
      if (res !== "OK") {
        return false;
      }
      localSentLocks.set(fullKey, now + ttlSeconds * 1000);
      return true;
    } catch {
      // Fall back to local deduplication map
    }
  }

  localSentLocks.set(fullKey, now + ttlSeconds * 1000);
  if (localSentLocks.size > 200) {
    const oldest = localSentLocks.keys().next().value;
    if (oldest) localSentLocks.delete(oldest);
  }
  return true;
}

/** Resolves unique Telegram chat IDs belonging to site admins / founder ops. */
export async function resolveAdminAlertChatIds(): Promise<string[]> {
  const chatIds = new Set<string>();

  for (const rawEnv of [
    process.env.ASK_ALERT_TELEGRAM_CHAT_ID,
    process.env.TELEGRAM_ADMIN_CHAT_ID,
    process.env.ENGINE_TELEGRAM_CHAT_ID,
  ]) {
    if (!rawEnv) continue;
    for (const part of rawEnv.split(/[,\s]+/)) {
      const trimmed = part.trim();
      if (/^-?\d{5,20}$/.test(trimmed)) {
        chatIds.add(trimmed);
      }
    }
  }

  try {
    const admins = await prisma.user.findMany({
      where: {
        role: "ADMIN",
        telegram: { isNot: null },
      },
      select: {
        telegram: { select: { chatId: true } },
      },
    });
    for (const row of admins) {
      if (row.telegram?.chatId) {
        chatIds.add(row.telegram.chatId.toString());
      }
    }
  } catch (error) {
    console.error("[ask-alerts] failed to resolve admin telegram chats", error);
  }

  return Array.from(chatIds);
}

async function deliverAdminTelegramAlert(params: {
  html: string;
  buttonLabel: string;
  buttonPath?: string;
}): Promise<{ sent: number; recipients: number; error?: string }> {
  if (!hasTelegramBotToken()) {
    return { sent: 0, recipients: 0, error: "missing_bot_token" };
  }

  const chatIds = await resolveAdminAlertChatIds();
  if (chatIds.length === 0) {
    return { sent: 0, recipients: 0, error: "no_admin_telegram_linked" };
  }

  const baseUrl = resolvePublicSiteBaseUrl();
  const targetUrl = `${baseUrl}${localePath("ar", params.buttonPath ?? "/admin/ask")}`;

  const results = await Promise.all(
    chatIds.map((chatId) =>
      sendTelegramRichDetailed({
        chatId,
        html: params.html,
        button: {
          text: params.buttonLabel,
          url: targetUrl,
        },
      })
    )
  );

  const sent = results.filter((r) => r.ok).length;
  return {
    sent,
    recipients: chatIds.length,
    ...(sent === 0
      ? { error: results[0]?.description ?? "telegram_send_failed" }
      : {}),
  };
}

/**
 * Sends a deduplicated Telegram warning (e.g. 75%) or urgent Auto-Pause alert (90%)
 * once per UTC day to all linked Admin Telegram chats.
 */
export async function notifyAskQuotaThresholdAlert(params: {
  kind: "warn" | "pause";
  dayKey: string;
  usedToday: number;
  dailyLimit: number;
  usagePct: number;
  thresholdPct: number;
}): Promise<{ sent: number; deduplicated: boolean }> {
  const locked = await acquireAlertDedupLock(
    `quota:${params.dayKey}:${params.kind}`,
    36 * 60 * 60
  );
  if (!locked) {
    return { sent: 0, deduplicated: true };
  }

  const isPause = params.kind === "pause";
  const html = isPause
    ? [
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `🚨 <b>تنبيه عاجل — كوتا اسأل الدكتور وصلت ${params.usagePct}%</b>`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `الاستهلاك اليومي: <b>${params.usedToday.toLocaleString("en-US")} / ${params.dailyLimit.toLocaleString("en-US")}</b> سؤال (حد الإيقاف التلقائي: ${params.thresholdPct}%).`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `تم إيقاف صفحة <b>اسأل الدكتور</b> تلقائياً وإخفاء الأسئلة لحماية الرصيد لحين ضبط الكوتا أو تجديد اليوم الجديد (00:00 UTC) ✅️`,
      ].join("\n")
    : [
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `⚠️ <b>تنبيه مبكر — كوتا اسأل الدكتور وصلت ${params.usagePct}%</b>`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `الاستهلاك اليومي الحالي: <b>${params.usedToday.toLocaleString("en-US")} / ${params.dailyLimit.toLocaleString("en-US")}</b> سؤال.`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `سيتم الإيقاف التلقائي للصفحة فور الوصول لحد الإيقاف المحدد لحماية الكوتا 👀👇`,
      ].join("\n");

  const res = await deliverAdminTelegramAlert({
    html,
    // i18n-exempt: operational Arabic Telegram CTA button for site admin
    buttonLabel: "فتح لوحة التحكم وضبط الكوتا ⚙️",
  });

  return { sent: res.sent, deduplicated: false };
}

/**
 * Sends a deduplicated Telegram alert when a Gemini API key fails over to a backup key
 * or when all configured Gemini keys are currently exhausted/cooling down.
 */
export async function notifyGeminiKeyFailoverAlert(params: {
  slot: number;
  masked: string;
  reason: "quota" | "auth";
  remainingHealthyKeys: number;
  totalKeys: number;
}): Promise<{ sent: number; deduplicated: boolean }> {
  const allExhausted = params.remainingHealthyKeys === 0;
  const dedupKey = allExhausted
    ? `key:all_exhausted`
    : params.reason === "auth"
      ? `key:failover:${params.slot}:${params.masked}:auth`
      : `key:failover:${params.slot}:${params.reason}`;

  // Auth errors (401/403) won't self-heal in 1h — notify at most once per 24h while backups work.
  const dedupTtlSeconds = allExhausted
    ? 2 * 60 * 60
    : params.reason === "auth"
      ? 24 * 60 * 60
      : 6 * 60 * 60;

  const locked = await acquireAlertDedupLock(dedupKey, dedupTtlSeconds);
  if (!locked) {
    return { sent: 0, deduplicated: true };
  }

  const reasonLabel =
    params.reason === "auth"
      ? "مفتاح غير صالح أو مرفوض (401/403)"
      : "انتهاء الكوتا أو حد الضغط (429)";
  const safeMasked = escapeTelegramHtml(params.masked);

  const html = allExhausted
    ? [
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `🚨 <b>تنبيه عاجل — جميع مفاتيح Gemini API وصلت للحد الأقصى!</b>`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `المفتاح رقم <b>#${params.slot}</b> (<code>${safeMasked}</code>) توقف بسبب: ${reasonLabel}.`,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `عدد المفاتيح السليمة المتبقية: <b>0 / ${params.totalKeys}</b>.`,
        ``,
        // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
        `راجع مفاتيح الـ API أو أوقف الخدمة مؤقتاً من لوحة التحكم 👇`,
      ].join("\n")
    : params.reason === "auth"
      ? [
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `⚠️ <b>تنبيه مفتاح Gemini API غير صالح</b>`,
          ``,
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `المفتاح رقم <b>#${params.slot}</b> (<code>${safeMasked}</code>) مرفوض (${reasonLabel}) وتم استبعاده مؤقتاً لمدة 24 ساعة.`,
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `تم التحويل تلقائياً للمفتاح السليم — المتبقي: <b>${params.remainingHealthyKeys} / ${params.totalKeys}</b> ✅️`,
          ``,
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `احذف هذا المفتاح أو استبدله من ملف البيئة على السيرفر (/etc/doctorfpl/web.env) لمنع تكرار الخطأ 👇`,
        ].join("\n")
      : [
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `⚠️ <b>تبديل تلقائي لمفتاح Gemini API</b>`,
          ``,
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `المفتاح رقم <b>#${params.slot}</b> (<code>${safeMasked}</code>) دخل التبريد بسبب: ${reasonLabel}.`,
          // i18n-exempt: server-side Arabic Telegram alert sent strictly to site admin
          `تم التحويل تلقائياً للمفتاح الاحتياطي — المتبقي السليم: <b>${params.remainingHealthyKeys} / ${params.totalKeys}</b> ✅️`,
        ].join("\n");

  const res = await deliverAdminTelegramAlert({
    html,
    // i18n-exempt: operational Arabic Telegram CTA button for site admin
    buttonLabel: "مراقبة المفاتيح والكوتا 🕵‍♂️",
  });

  return { sent: res.sent, deduplicated: false };
}

/** Sends an on-demand test alert from `/admin/ask` so the founder can verify Telegram delivery. */
export async function sendAdminAskTestAlert(params: {
  usedToday: number;
  dailyLimit: number;
  usagePct: number;
  pausePct: number;
  healthyKeys: number;
  totalKeys: number;
}): Promise<{ ok: boolean; sent: number; recipients: number; error?: string }> {
  const html = [
    // i18n-exempt: server-side Arabic Telegram test alert for site admin
    `✅️ <b>اختبار تنبيهات كوتا اسأل الدكتور ناجح!</b>`,
    ``,
    // i18n-exempt: server-side Arabic Telegram test alert for site admin
    `الاستهلاك اليومي الحالي: <b>${params.usedToday.toLocaleString("en-US")} / ${params.dailyLimit.toLocaleString("en-US")}</b> (${params.usagePct}%).`,
    // i18n-exempt: server-side Arabic Telegram test alert for site admin
    `حد الإيقاف التلقائي: <b>${params.pausePct}%</b> · مفاتيح Gemini السليمة: <b>${params.healthyKeys}/${params.totalKeys}</b>.`,
    ``,
    // i18n-exempt: server-side Arabic Telegram test alert for site admin
    `ستصلك رسالة تلقائية فور الوصول لحد التحذير أو الإيقاف التلقائي 🕵‍♂️`,
  ].join("\n");

  const res = await deliverAdminTelegramAlert({
    html,
    // i18n-exempt: operational Arabic Telegram CTA button for site admin
    buttonLabel: "لوحة مراقبة اسأل الدكتور ⚙️",
  });

  return {
    ok: res.sent > 0,
    sent: res.sent,
    recipients: res.recipients,
    error: res.error,
  };
}
