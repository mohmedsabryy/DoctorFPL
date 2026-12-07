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

export function formatTierLabel(
  tierKey: string,
  copy: Dictionary["live"]
): string {
  switch (tierKey.toLowerCase()) {
    case "1k":
      return copy.tierName1k;
    case "10k":
      return copy.tierName10k;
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
