import type { Locale } from "@/i18n/config";
import { format, type Dictionary } from "@/i18n/dictionaries";
import type { AvailabilityKind } from "@/lib/player-badges";

export type ParsedPlayerInjury = {
  severity: "doubt" | "out";
  statusLabel: string;
  chanceText: string | null;
  reasonText: string;
  returnText: string | null;
};

type InjuryCopy = Dictionary["players"]["dialog"]["injury"];
type MonthKey = keyof InjuryCopy["months"];
type ReasonKey = keyof InjuryCopy["reasons"];

const MONTH_KEYS: readonly MonthKey[] = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

const REASON_MATCHERS: ReadonlyArray<{ token: string; key: ReasonKey }> = [
  { token: "hamstring", key: "hamstring" },
  { token: "cruciate", key: "cruciate" },
  { token: "acl", key: "cruciate" },
  { token: "achilles", key: "achilles" },
  { token: "concussion", key: "concussion" },
  { token: "knee", key: "knee" },
  { token: "ankle", key: "ankle" },
  { token: "calf", key: "calf" },
  { token: "groin", key: "groin" },
  { token: "thigh", key: "thigh" },
  { token: "shoulder", key: "shoulder" },
  { token: "shin", key: "shin" },
  { token: "pelvic", key: "pelvic" },
  { token: "abdominal", key: "pelvic" },
  { token: "wrist", key: "wrist" },
  { token: "hand", key: "wrist" },
  { token: "rib", key: "rib" },
  { token: "neck", key: "neck" },
  { token: "back", key: "back" },
  { token: "hip", key: "hip" },
  { token: "foot", key: "foot" },
  { token: "toe", key: "foot" },
  { token: "heel", key: "foot" },
  { token: "head", key: "head" },
  { token: "leg", key: "leg" },
  { token: "muscle", key: "muscle" },
  { token: "knock", key: "knock" },
  { token: "illness", key: "illness" },
  { token: "virus", key: "illness" },
  { token: "fitness", key: "fitness" },
  { token: "red card", key: "redCard" },
  { token: "two yellow", key: "yellowCards" },
  { token: "yellow card", key: "yellowCards" },
  { token: "suspended", key: "suspended" },
  { token: "personal", key: "personal" },
  { token: "family", key: "personal" },
  { token: "international", key: "international" },
  { token: "not included", key: "squadExclusion" },
  { token: "injury", key: "genericInjury" },
];

function formatDayMonthToken(rawDate: string, copy: InjuryCopy): string | null {
  const match = rawDate.trim().match(/^(\d{1,2})\s+([a-z]{3})/i);
  if (!match) return null;
  const day = String(Number(match[1]));
  const monLower = (match[2] ?? "").toLowerCase() as MonthKey;
  if (!MONTH_KEYS.includes(monLower)) return null;
  return format(copy.dateDayMonth, {
    day,
    month: copy.months[monLower],
  });
}

function translateReason(rawReason: string, copy: InjuryCopy, locale: Locale): string {
  const trimmed = rawReason.trim();
  const lower = trimmed.toLowerCase();

  if (lower.includes("parent club") || lower.includes("ineligible")) {
    return copy.parentClub;
  }

  if (
    lower.includes("joined ") ||
    lower.includes("transferred") ||
    lower.includes("left the club") ||
    lower.includes("permanent deal") ||
    lower.includes("contract") ||
    lower.includes("loan")
  ) {
    return locale === "ar" ? copy.departedClub : trimmed;
  }

  const untilMatch = lower.match(/suspended until\s+(.+)$/i);
  if (untilMatch?.[1]) {
    const formattedDate = formatDayMonthToken(untilMatch[1], copy);
    if (formattedDate) {
      return format(copy.suspendedUntil, { date: formattedDate });
    }
  }

  if (lower.includes("suspended indefinitely")) {
    return copy.suspendedIndefinitely;
  }

  if (locale === "en") {
    return trimmed;
  }

  for (const matcher of REASON_MATCHERS) {
    if (lower.includes(matcher.token)) {
      return copy.reasons[matcher.key];
    }
  }

  return trimmed;
}

function translateOutcome(
  rawOutcome: string,
  copy: InjuryCopy,
  locale: Locale
): { returnText: string | null; extractedChance: number | null } {
  const trimmed = rawOutcome.trim();
  const lower = trimmed.toLowerCase();

  const chanceMatch = lower.match(/(\d{1,3})%\s*chance/i);
  if (chanceMatch?.[1]) {
    const pct = Number(chanceMatch[1]);
    return {
      returnText: null,
      extractedChance: Number.isFinite(pct) ? pct : null,
    };
  }

  if (lower.includes("unknown return date")) {
    return { returnText: copy.unknownReturn, extractedChance: null };
  }

  const expectedMatch = lower.match(/expected back\s+(.+)$/i);
  if (expectedMatch?.[1]) {
    const formattedDate = formatDayMonthToken(expectedMatch[1], copy);
    if (formattedDate) {
      return {
        returnText: format(copy.expectedBack, { date: formattedDate }),
        extractedChance: null,
      };
    }
  }

  const untilMatch = lower.match(/suspended until\s+(.+)$/i);
  if (untilMatch?.[1]) {
    const formattedDate = formatDayMonthToken(untilMatch[1], copy);
    if (formattedDate) {
      return {
        returnText: format(copy.suspendedUntil, { date: formattedDate }),
        extractedChance: 0,
      };
    }
  }

  return {
    returnText: locale === "en" ? trimmed : trimmed,
    extractedChance: null,
  };
}

/**
 * Parses and translates official FPL injury / suspension / team news into
 * structured, scannable Arabic & English components for `PlayerDialog`.
 */
export function parsePlayerInjury(params: {
  news: string | null | undefined;
  newsAr: string | null | undefined;
  availability: AvailabilityKind | null;
  chanceOfPlaying: number | null;
  locale: Locale;
  dictionary: Dictionary;
}): ParsedPlayerInjury | null {
  const { news, newsAr, availability, chanceOfPlaying, locale, dictionary } =
    params;

  const cleanNews = news?.trim() ?? "";
  const cleanNewsAr = newsAr?.trim() ?? "";

  if (!availability && cleanNews.length === 0 && cleanNewsAr.length === 0) {
    return null;
  }

  const playersCopy = dictionary.players;
  const copy = playersCopy.dialog.injury;
  const severity: "doubt" | "out" =
    availability === "doubtful" ||
    (availability === null &&
      chanceOfPlaying !== null &&
      chanceOfPlaying > 0 &&
      chanceOfPlaying < 100)
      ? "doubt"
      : "out";

  const statusLabel = availability
    ? playersCopy.badges.availability[availability]
    : playersCopy.badges.availability.doubtful;

  if (locale === "ar" && cleanNewsAr.length > 0) {
    const pct = chanceOfPlaying;
    const chanceText =
      pct !== null && pct > 0 && pct < 100
        ? format(copy.chanceBadge, { percent: pct })
        : severity === "out"
          ? copy.outBadge
          : null;

    return {
      severity,
      statusLabel,
      chanceText,
      reasonText: cleanNewsAr,
      returnText: null,
    };
  }

  if (cleanNews.length === 0) {
    const pct = chanceOfPlaying;
    return {
      severity,
      statusLabel,
      chanceText:
        pct !== null && pct > 0 && pct < 100
          ? format(copy.chanceBadge, { percent: pct })
          : severity === "out"
            ? copy.outBadge
            : null,
      reasonText: copy.title,
      returnText: null,
    };
  }

  const separatorIdx = cleanNews.indexOf(" - ");
  let reasonPart = cleanNews;
  let outcomePart = "";

  if (separatorIdx !== -1) {
    reasonPart = cleanNews.slice(0, separatorIdx);
    outcomePart = cleanNews.slice(separatorIdx + 3);
  }

  const reasonText = translateReason(reasonPart, copy, locale);
  const parsedOutcome = outcomePart
    ? translateOutcome(outcomePart, copy, locale)
    : { returnText: null, extractedChance: null };

  const effectiveChance = chanceOfPlaying ?? parsedOutcome.extractedChance;
  const chanceText =
    effectiveChance !== null && effectiveChance > 0 && effectiveChance < 100
      ? format(copy.chanceBadge, { percent: effectiveChance })
      : severity === "out"
        ? copy.outBadge
        : null;

  return {
    severity,
    statusLabel,
    chanceText,
    reasonText,
    returnText: parsedOutcome.returnText,
  };
}
