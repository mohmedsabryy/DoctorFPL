import type { DeadlineTier } from "@prisma/client";
import type { Locale } from "@/i18n/config";

export const ALL_DEADLINE_TIERS: readonly DeadlineTier[] = [
  "T24H",
  "T6H",
  "T2H",
  "T1H",
  "T30M",
  "T10M",
] as const;

export const DEFAULT_CHANNEL_DEADLINE_TIERS: readonly DeadlineTier[] = [
  "T24H",
  "T2H",
  "T30M",
  "T10M",
] as const;

export type SocialLinksConfig = {
  facebookUrl: string;
  xUrl: string;
  instagramUrl: string;
  youtubeUrl: string;
  whatsappUrl: string;
  tiktokUrl: string;
};

export type SocialSettings = {
  telegramChannelArId: string;
  telegramChannelArUrl: string;
  telegramChannelEnId: string;
  telegramChannelEnUrl: string;
  autoSendArticlesToTelegram: boolean;
  autoSendOfficialPrices: boolean;
  autoSendPreMidnightPrices: boolean;
  preMidnightLeadHours: number;
  channelDeadlineTiers: DeadlineTier[];
  autoSendPostDeadlineUpdates: boolean;
  enableBotPersonalAlerts: boolean;
  enableBotLiveAlerts: boolean;
  enableBotDoctorNotes: boolean;
  socialLinks: SocialLinksConfig;
};

export const DEFAULT_SOCIAL_SETTINGS: SocialSettings = {
  telegramChannelArId: "",
  telegramChannelArUrl: "",
  telegramChannelEnId: "",
  telegramChannelEnUrl: "",
  autoSendArticlesToTelegram: true,
  autoSendOfficialPrices: true,
  autoSendPreMidnightPrices: true,
  preMidnightLeadHours: 2,
  channelDeadlineTiers: [...DEFAULT_CHANNEL_DEADLINE_TIERS],
  autoSendPostDeadlineUpdates: true,
  enableBotPersonalAlerts: true,
  enableBotLiveAlerts: true,
  enableBotDoctorNotes: true,
  socialLinks: {
    facebookUrl: "",
    xUrl: "",
    instagramUrl: "",
    youtubeUrl: "",
    whatsappUrl: "",
    tiktokUrl: "",
  },
};

const VALID_TIER_SET = new Set<string>(ALL_DEADLINE_TIERS);

/**
 * Normalizes a Telegram channel chat identifier (`@handle`, `https://t.me/handle`,
 * or numeric supergroup/channel ID `-1001234567890`).
 */
export function normalizeTelegramChannelId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (/^-?\d{6,20}$/.test(trimmed)) {
    return trimmed;
  }

  const tmeMatch = trimmed.match(
    /^https?:\/\/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{4,64})\/?$/i
  );
  if (tmeMatch?.[1]) {
    return `@${tmeMatch[1]}`;
  }

  const handle = trimmed.replace(/^@+/, "");
  if (/^[a-zA-Z0-9_]{4,64}$/.test(handle)) {
    return `@${handle}`;
  }

  return "";
}

/**
 * Sanitizes an external HTTPS social URL (rejects `javascript:`, `data:`, etc.).
 */
export function normalizeSocialUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return "";
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/**
 * Derives a public `https://t.me/...` join URL from either an explicit URL or
 * an `@channel_username` identifier.
 */
export function resolveTelegramChannelJoinUrl(
  explicitUrl: string,
  channelId: string
): string {
  const cleanUrl = normalizeSocialUrl(explicitUrl);
  if (cleanUrl) return cleanUrl;

  const cleanId = normalizeTelegramChannelId(channelId);
  if (cleanId.startsWith("@")) {
    return `https://t.me/${cleanId.slice(1)}`;
  }

  return "";
}

export function normalizeSocialSettings(raw: unknown): SocialSettings {
  const rec =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const linksRec =
    typeof rec.socialLinks === "object" &&
    rec.socialLinks !== null &&
    !Array.isArray(rec.socialLinks)
      ? (rec.socialLinks as Record<string, unknown>)
      : {};

  const arId = normalizeTelegramChannelId(rec.telegramChannelArId);
  const enId = normalizeTelegramChannelId(rec.telegramChannelEnId);
  const arUrl = resolveTelegramChannelJoinUrl(
    typeof rec.telegramChannelArUrl === "string"
      ? rec.telegramChannelArUrl
      : "",
    arId
  );
  const enUrl = resolveTelegramChannelJoinUrl(
    typeof rec.telegramChannelEnUrl === "string"
      ? rec.telegramChannelEnUrl
      : "",
    enId
  );

  const rawTiers = Array.isArray(rec.channelDeadlineTiers)
    ? rec.channelDeadlineTiers.filter(
        (t): t is DeadlineTier => typeof t === "string" && VALID_TIER_SET.has(t)
      )
    : DEFAULT_SOCIAL_SETTINGS.channelDeadlineTiers;

  const orderedTiers = ALL_DEADLINE_TIERS.filter((tier) =>
    rawTiers.includes(tier)
  );

  const rawLead =
    typeof rec.preMidnightLeadHours === "number" &&
    Number.isFinite(rec.preMidnightLeadHours)
      ? Math.round(rec.preMidnightLeadHours)
      : DEFAULT_SOCIAL_SETTINGS.preMidnightLeadHours;

  return {
    telegramChannelArId: arId,
    telegramChannelArUrl: arUrl,
    telegramChannelEnId: enId,
    telegramChannelEnUrl: enUrl,
    autoSendArticlesToTelegram:
      typeof rec.autoSendArticlesToTelegram === "boolean"
        ? rec.autoSendArticlesToTelegram
        : DEFAULT_SOCIAL_SETTINGS.autoSendArticlesToTelegram,
    autoSendOfficialPrices:
      typeof rec.autoSendOfficialPrices === "boolean"
        ? rec.autoSendOfficialPrices
        : DEFAULT_SOCIAL_SETTINGS.autoSendOfficialPrices,
    autoSendPreMidnightPrices:
      typeof rec.autoSendPreMidnightPrices === "boolean"
        ? rec.autoSendPreMidnightPrices
        : DEFAULT_SOCIAL_SETTINGS.autoSendPreMidnightPrices,
    preMidnightLeadHours: Math.max(1, Math.min(6, rawLead)),
    channelDeadlineTiers: orderedTiers,
    autoSendPostDeadlineUpdates:
      typeof rec.autoSendPostDeadlineUpdates === "boolean"
        ? rec.autoSendPostDeadlineUpdates
        : DEFAULT_SOCIAL_SETTINGS.autoSendPostDeadlineUpdates,
    enableBotPersonalAlerts:
      typeof rec.enableBotPersonalAlerts === "boolean"
        ? rec.enableBotPersonalAlerts
        : DEFAULT_SOCIAL_SETTINGS.enableBotPersonalAlerts,
    enableBotLiveAlerts:
      typeof rec.enableBotLiveAlerts === "boolean"
        ? rec.enableBotLiveAlerts
        : DEFAULT_SOCIAL_SETTINGS.enableBotLiveAlerts,
    enableBotDoctorNotes:
      typeof rec.enableBotDoctorNotes === "boolean"
        ? rec.enableBotDoctorNotes
        : DEFAULT_SOCIAL_SETTINGS.enableBotDoctorNotes,
    socialLinks: {
      facebookUrl: normalizeSocialUrl(linksRec.facebookUrl),
      xUrl: normalizeSocialUrl(linksRec.xUrl),
      instagramUrl: normalizeSocialUrl(linksRec.instagramUrl),
      youtubeUrl: normalizeSocialUrl(linksRec.youtubeUrl),
      whatsappUrl: normalizeSocialUrl(linksRec.whatsappUrl),
      tiktokUrl: normalizeSocialUrl(linksRec.tiktokUrl),
    },
  };
}

/**
 * Resolves the primary and optional secondary Telegram channel join URLs for a
 * given site locale (`ar` -> Arabic channel first, `en` -> English channel first).
 */
export function resolveLocaleTelegramChannels(
  settings: SocialSettings,
  locale: Locale
): {
  primary: { locale: Locale; url: string } | null;
  secondary: { locale: Locale; url: string } | null;
} {
  const arUrl = resolveTelegramChannelJoinUrl(
    settings.telegramChannelArUrl,
    settings.telegramChannelArId
  );
  const enUrl = resolveTelegramChannelJoinUrl(
    settings.telegramChannelEnUrl,
    settings.telegramChannelEnId
  );

  const first =
    locale === "ar"
      ? arUrl
        ? { locale: "ar" as Locale, url: arUrl }
        : null
      : enUrl
        ? { locale: "en" as Locale, url: enUrl }
        : null;

  const second =
    locale === "ar"
      ? enUrl
        ? { locale: "en" as Locale, url: enUrl }
        : null
      : arUrl
        ? { locale: "ar" as Locale, url: arUrl }
        : null;

  if (first) {
    return { primary: first, secondary: second };
  }
  return { primary: second, secondary: null };
}
