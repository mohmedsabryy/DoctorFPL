import { revalidateTag } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SOCIAL_SETTINGS,
  normalizeSocialSettings,
  type SocialSettings,
} from "@/lib/social-settings";
import { cachedRead, TAGS } from "./cache";

const SOCIAL_SETTINGS_KEY = "social_config";

export async function querySocialSettings(): Promise<SocialSettings> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: SOCIAL_SETTINGS_KEY },
      select: { value: true },
    });
    if (!row) return { ...DEFAULT_SOCIAL_SETTINGS };
    return normalizeSocialSettings(row.value);
  } catch (error) {
    console.error("[social-settings] query failed:", error);
    return { ...DEFAULT_SOCIAL_SETTINGS };
  }
}

export const getSocialSettings = cachedRead(
  querySocialSettings,
  ["social-settings-v1"],
  { revalidate: 300, tags: [TAGS.social] }
);

export async function saveSocialSettings(
  input: Partial<SocialSettings>
): Promise<SocialSettings> {
  const normalized = normalizeSocialSettings(input);

  await prisma.siteSetting.upsert({
    where: { key: SOCIAL_SETTINGS_KEY },
    create: {
      key: SOCIAL_SETTINGS_KEY,
      value: normalized as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: normalized as unknown as Prisma.InputJsonValue,
    },
    select: { key: true },
  });

  try {
    revalidateTag(TAGS.social);
  } catch {
    // Safe outside Next request context.
  }

  return normalized;
}
