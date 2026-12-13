"use server";

import { revalidatePath } from "next/cache";
import type { DeadlineTier } from "@prisma/client";
import { getDictionary } from "@/i18n/dictionaries";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import { actionLocale, getSession } from "@/lib/session";
import {
  getTelegramBotInfo,
  mintTelegramLinkCode,
  pollPendingTelegramUpdates,
  sendTestAlertToUser,
} from "@/lib/telegram";

const VALID_TIERS: readonly DeadlineTier[] = [
  "T24H",
  "T6H",
  "T2H",
  "T1H",
  "T30M",
  "T10M",
];

export type StartTelegramResult =
  | {
      ok: true;
      botUsername: string;
      code: string;
      deepLink: string;
    }
  | { ok: false; error: string };

export type TelegramStatusResult =
  | {
      ok: true;
      linked: boolean;
      username: string | null;
      active: boolean;
    }
  | { ok: false; error: string };

export type NotificationActionResult =
  | { ok: true }
  | { ok: false; error: string };

export type PreferencesInput = {
  deadlineTiers: DeadlineTier[];
  notifyLeak: boolean;
  notifyExpert: boolean;
  notifyCaptaincy: boolean;
  notifyPressConf: boolean;
  notifyArticle: boolean;
  notifyPriceChanges: boolean;
  notifyPricePredictions: boolean;
  notifyLiveMatchAlerts: boolean;
  notifyDoctorNotes: boolean;
  locale: "AR" | "EN";
};

export async function startTelegramLinkAction(): Promise<StartTelegramResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const copy = dictionary.settings.notifications;

  const limit = await consumeRateLimit(`tg-link-init:${session.user.id}`, {
    window: 60,
    max: 8,
  });
  if (!limit.allowed) {
    return { ok: false, error: copy.rateLimited };
  }

  const bot = await getTelegramBotInfo();
  if (!bot) {
    return { ok: false, error: copy.botUnavailable };
  }

  const code = await mintTelegramLinkCode(session.user.id);
  return {
    ok: true,
    botUsername: bot.username,
    code,
    deepLink: `https://t.me/${bot.username}?start=${code}`,
  };
}

export async function checkTelegramLinkStatusAction(): Promise<TelegramStatusResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  let row = await prisma.telegramLink.findUnique({
    where: { userId: session.user.id },
    select: { username: true, active: true },
  });

  if (!row) {
    await pollPendingTelegramUpdates();
    row = await prisma.telegramLink.findUnique({
      where: { userId: session.user.id },
      select: { username: true, active: true },
    });
    if (row) {
      revalidatePath("/", "layout");
    }
  }

  return {
    ok: true,
    linked: Boolean(row),
    username: row?.username ?? null,
    active: row?.active ?? false,
  };
}

export async function toggleTelegramActiveAction(
  active: boolean
): Promise<NotificationActionResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  await prisma.telegramLink.updateMany({
    where: { userId: session.user.id },
    data: { active },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function unlinkTelegramAction(): Promise<NotificationActionResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  await prisma.telegramLink.deleteMany({
    where: { userId: session.user.id },
  });

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function sendTestTelegramAlertAction(): Promise<NotificationActionResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const copy = dictionary.settings.notifications;

  const limit = await consumeRateLimit(`tg-test:${session.user.id}`, {
    window: 60,
    max: 3,
  });
  if (!limit.allowed) {
    return { ok: false, error: copy.rateLimited };
  }

  const link = await prisma.telegramLink.findUnique({
    where: { userId: session.user.id },
    select: { chatId: true },
  });
  if (!link) {
    return { ok: false, error: copy.testFailedError };
  }

  const prefs = await prisma.userPreferences.findUnique({
    where: { userId: session.user.id },
    select: { locale: true },
  });
  const targetLocale = prefs?.locale ?? (locale === "ar" ? "AR" : "EN");

  const sent = await sendTestAlertToUser(link.chatId, targetLocale);
  if (!sent) {
    return { ok: false, error: copy.testFailedError };
  }

  return { ok: true };
}

export async function updateNotificationPreferencesAction(
  input: PreferencesInput
): Promise<NotificationActionResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session) return { ok: false, error: dictionary.errors.notSignedIn };

  const cleanTiers = VALID_TIERS.filter((tier) =>
    input.deadlineTiers.includes(tier)
  );
  const cleanLocale: "AR" | "EN" = input.locale === "EN" ? "EN" : "AR";

  const data = {
    locale: cleanLocale,
    deadlineTiers: cleanTiers,
    notifyLeak: Boolean(input.notifyLeak),
    notifyExpert: Boolean(input.notifyExpert),
    notifyCaptaincy: Boolean(input.notifyCaptaincy),
    notifyPressConf: Boolean(input.notifyPressConf),
    notifyArticle: Boolean(input.notifyArticle),
    notifyPriceChanges: Boolean(input.notifyPriceChanges),
    notifyPricePredictions: Boolean(input.notifyPricePredictions),
    notifyLiveMatchAlerts: Boolean(input.notifyLiveMatchAlerts),
    notifyDoctorNotes: Boolean(input.notifyDoctorNotes),
  };

  await prisma.$transaction([
    prisma.userPreferences.upsert({
      where: { userId: session.user.id },
      create: {
        userId: session.user.id,
        ...data,
      },
      update: data,
    }),
    prisma.user.update({
      where: { id: session.user.id },
      data: { locale: cleanLocale },
    }),
  ]);

  revalidatePath("/", "layout");
  return { ok: true };
}
