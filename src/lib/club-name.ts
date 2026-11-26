import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";

type ClubNameSource = {
  name: string;
  shortName: string;
  nameAr?: string | null;
  shortNameAr?: string | null;
};

/**
 * Full localized club name (`Arsenal` / `أرسنال`, `Man City` / `مانشستر سيتي`).
 */
export function clubDisplayName(
  team: ClubNameSource,
  locale: Locale,
  dictionary: Dictionary
): string {
  const clubs = dictionary.settings.clubs as Record<string, string>;
  if (locale === "ar") {
    return team.nameAr ?? clubs[team.shortName] ?? team.name;
  }
  return clubs[team.shortName] ?? team.name;
}

/**
 * Compact localized club label for narrow mobile scoreboards (`MCI` / `مان سيتي`).
 */
export function clubCompactName(
  team: ClubNameSource,
  locale: Locale,
  dictionary: Dictionary
): string {
  const clubsShort = dictionary.settings.clubsShort as Record<string, string>;
  if (locale === "ar") {
    return (
      team.shortNameAr ??
      clubsShort[team.shortName] ??
      clubDisplayName(team, locale, dictionary)
    );
  }
  return clubsShort[team.shortName] ?? team.shortName;
}
