import { format, type Dictionary } from "@/i18n/dictionaries";
import type { FplChipCode } from "@/lib/profile";

/**
 * Plural-accurate points formatting in both Arabic and English, with zero
 * abbreviated `ن` tokens (`1 نقطة / نقطتان / 8 نقاط / 13 نقطة`, `1 pt / 8 pts`).
 */
export function formatPointsText(
  pts: number,
  copy: Dictionary["live"]
): string {
  const abs = Math.abs(pts);
  if (abs === 1) return pts < 0 ? `-1 ${copy.unitPointSingle}` : copy.ptsSingleFormatted;
  if (abs === 2) return pts < 0 ? `-2 ${copy.unitPointsFew}` : copy.ptsDualFormatted;
  if (abs >= 3 && abs <= 10) {
    return `${pts} ${copy.unitPointsFew}`;
  }
  return `${pts} ${copy.unitPointsMany}`;
}

export function pointUnitForCount(
  pts: number,
  copy: Dictionary["live"]
): string {
  const abs = Math.abs(pts);
  if (abs === 1) return copy.unitPointSingle;
  if (abs >= 3 && abs <= 10) return copy.unitPointsFew;
  return copy.unitPointsMany;
}

export function formatSignedPointsText(
  pts: number,
  copy: Dictionary["live"]
): string {
  const abs = Math.abs(pts);
  const sign = pts > 0 ? "+" : pts < 0 ? "-" : "";
  const unit = pointUnitForCount(abs, copy);
  return `\u200E${sign}${abs} ${unit}`;
}

export function formatMinutesText(
  mins: number,
  copy: Dictionary["live"]
): string {
  const abs = Math.abs(Math.round(mins));
  if (abs === 1) return copy.minsSingleFormatted;
  if (abs === 2) return copy.minsDualFormatted;
  if (abs >= 3 && abs <= 10) {
    return format(copy.minsFewFormatted, { mins: abs });
  }
  return format(copy.minsFormatted, { mins: abs });
}

const plainIntFmt = new Intl.NumberFormat("en-US");

/**
 * Universal compact rank swing symbol (`131k`, `49.8k`, `1.2M`, `850`) rendered
 * identically across Arabic and English on compact pitch cards and spotlight
 * badges to avoid cramped Arabic unit words (`ألف` / `مليون`).
 */
export function formatCompactRankSymbol(ranks: number): string {
  const abs = Math.abs(Math.round(ranks));
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `${val}M`;
  }
  if (abs >= 1_000) {
    const val =
      abs >= 100_000
        ? Math.round(abs / 1_000).toString()
        : (abs / 1_000).toFixed(1).replace(/\.0$/, "");
    return `${val}k`;
  }
  return plainIntFmt.format(abs);
}

export function splitCompactRankParts(
  ranks: number,
  copy: Dictionary["live"]
): { numStr: string; unitStr: string } {
  const abs = Math.abs(Math.round(ranks));
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return copy.unitMillionShort === "M"
      ? { numStr: `${val}M`, unitStr: "" }
      : { numStr: val, unitStr: copy.unitMillionShort };
  }
  if (abs >= 1_000) {
    const val =
      abs >= 100_000
        ? Math.round(abs / 1_000).toString()
        : (abs / 1_000).toFixed(1).replace(/\.0$/, "");
    return copy.unitThousandShort === "k"
      ? { numStr: `${val}k`, unitStr: "" }
      : { numStr: val, unitStr: copy.unitThousandShort };
  }
  return { numStr: plainIntFmt.format(abs), unitStr: "" };
}

export function formatCompactRankPlaces(
  ranks: number,
  copy: Dictionary["live"]
): string {
  const abs = Math.abs(Math.round(ranks));
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2).replace(/\.00$/, "");
    return copy.unitMillionShort === "M"
      ? `${val}M`
      : `${val} ${copy.unitMillionShort}`;
  }
  if (abs >= 1_000) {
    const val =
      abs >= 100_000
        ? Math.round(abs / 1_000).toString()
        : (abs / 1_000).toFixed(1).replace(/\.0$/, "");
    return copy.unitThousandShort === "k"
      ? `${val}k`
      : `${val} ${copy.unitThousandShort}`;
  }
  return abs.toLocaleString("en-US");
}

export function formatTierLabel(
  tierKey: string,
  copy: Dictionary["live"]
): string {
  switch (tierKey.toLowerCase()) {
    case "top1":
      return copy.tierNameTop1;
    case "100":
      return copy.tierName100;
    case "1k":
      return copy.tierName1k;
    case "5k":
      return copy.tierName5k;
    case "10k":
      return copy.tierName10k;
    case "25k":
      return copy.tierName25k;
    case "50k":
      return copy.tierName50k;
    case "100k":
      return copy.tierName100k;
    case "250k":
      return copy.tierName250k;
    case "500k":
      return copy.tierName500k;
    case "1m":
      return copy.tierName1m;
    case "2m":
      return copy.tierName2m;
    case "3m":
      return copy.tierName3m;
    case "5m":
      return copy.tierName5m;
    default:
      return format(copy.milestoneTopLabel, { tier: tierKey.toUpperCase() });
  }
}

export function formatChipName(
  chip: FplChipCode | null,
  copy: Dictionary["live"]
): string | null {
  switch (chip) {
    case "wildcard":
      return copy.chipWildcard;
    case "freehit":
      return copy.chipFreeHit;
    case "bboost":
      return copy.chipBenchBoost;
    case "3xc":
      return copy.chipTripleCaptain;
    default:
      return null;
  }
}
