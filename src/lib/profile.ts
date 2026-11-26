import { format } from "@/i18n/dictionaries/en";

export const MAX_NAME_LENGTH = 60;
const FPL_ID_MIN = 1;
const FPL_ID_MAX = 100_000_000;

export type FavouriteClubInfo = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
  shortNameAr: string | null;
};

export type FplInputParseResult =
  | { ok: true; id: number; extractedFromUrl: boolean }
  | {
      ok: false;
      reason: "empty" | "my_team_url" | "invalid_format" | "out_of_range";
    };

export type FplChipCode = "wildcard" | "freehit" | "bboost" | "3xc";

export type FplChipUsage = {
  code: FplChipCode;
  /** Gameweek numbers in which this chip was activated (empty if still available). */
  events: number[];
};

export type FplManagerGwPoint = {
  event: number;
  points: number;
  totalPoints: number;
  rank: number | null;
  overallRank: number | null;
  overallRankPercent: number | null;
  bank: number;
  value: number;
  transfers: number;
  transfersCost: number;
  pointsOnBench: number;
  chipUsed: FplChipCode | null;
};

export type FplPastSeason = {
  seasonName: string;
  totalPoints: number;
  rank: number;
  rankPercent: number | null;
};

export type FplManagerHistory = {
  current: FplManagerGwPoint[];
  chips: FplChipUsage[];
  past: FplPastSeason[];
};

/** The subset of settings.profile copy this module needs. */
export type NameCopy = { nameRequired: string; nameTooLong: string };

export type NameValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * First letters of the first and last words, or the first letter of the email
 * when there is no name. Never returns an empty string, so the avatar always
 * has something to render.
 */
export function initialsFrom(name: string, email?: string): string {
  const source = name.trim();
  if (source) {
    const words = source.split(/\s+/);
    const first = words[0]?.[0] ?? "";
    const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
    return (first + last).toUpperCase();
  }
  return (email?.trim()[0] ?? "?").toUpperCase();
}

/**
 * Pure so it can be exercised directly, the same way `verifyManager` was split
 * out of the FPL Manager ID action. The action stays a thin session + write
 * layer around this.
 */
export function validateDisplayName(
  raw: string,
  copy: NameCopy
): NameValidation {
  const value = raw.trim();

  if (value.length === 0) {
    return { ok: false, error: copy.nameRequired };
  }
  if (value.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: format(copy.nameTooLong, { max: MAX_NAME_LENGTH }),
    };
  }

  return { ok: true, value };
}

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Parses either a plain numeric FPL Manager ID (with optional leading # and
 * Eastern/Extended Arabic numerals) or an official FPL entry URL.
 */
export function parseFplManagerInput(raw: string): FplInputParseResult {
  const normalized = normalizeArabicDigits(raw).trim();
  if (!normalized) {
    return { ok: false, reason: "empty" };
  }

  const urlMatch = normalized.match(/\/entry\/(\d+)(?:\/|\?|#|$)/i);
  if (urlMatch) {
    const id = Number(urlMatch[1]);
    if (Number.isInteger(id) && id >= FPL_ID_MIN && id <= FPL_ID_MAX) {
      return { ok: true, id, extractedFromUrl: true };
    }
    return { ok: false, reason: "out_of_range" };
  }

  if (/premierleague\.com/i.test(normalized) || /\/my-team/i.test(normalized)) {
    return { ok: false, reason: "my_team_url" };
  }

  const cleaned = normalized.replace(/^#/, "").replace(/[\s,]+/g, "");
  if (/^\d+$/.test(cleaned)) {
    const id = Number(cleaned);
    if (Number.isInteger(id) && id >= FPL_ID_MIN && id <= FPL_ID_MAX) {
      return { ok: true, id, extractedFromUrl: false };
    }
    return { ok: false, reason: "out_of_range" };
  }

  return { ok: false, reason: "invalid_format" };
}

export function getChipImageSrc(code: FplChipCode): string {
  switch (code) {
    case "wildcard":
      return "/images/wildcard-480.png";
    case "freehit":
      return "/images/freehit-480.png";
    case "bboost":
      return "/images/bboost-480.png";
    case "3xc":
      return "/images/3xc-480.png";
  }
}

/**
 * Official FPL `/entry/{id}/` reports `last_deadline_value` as Total Value
 * (15-player Squad Value + Bank Balance combined). Subtracting `bank` yields
 * pure Squad Value so Squad Value and Bank are never double-counted.
 */
export function getSquadValueTenths(
  totalValueTenths: number | null | undefined,
  bankTenths: number | null | undefined
): number | null {
  if (typeof totalValueTenths !== "number" || totalValueTenths <= 0) {
    return null;
  }
  const bank =
    typeof bankTenths === "number" && bankTenths > 0 ? bankTenths : 0;
  return Math.max(0, totalValueTenths - bank);
}
