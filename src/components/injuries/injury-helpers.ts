import type { Locale } from "@/i18n/config";
import { format, type Dictionary } from "@/i18n/dictionaries";
import type { InjuryPlayerItem } from "@/lib/injuries-types";
import { availabilityKind } from "@/lib/player-badges";
import { parsePlayerInjury, type ParsedPlayerInjury } from "@/lib/player-news";

export function parseInjuryDetails(
  player: InjuryPlayerItem,
  locale: Locale,
  dictionary: Dictionary
): ParsedPlayerInjury | null {
  return parsePlayerInjury({
    news: player.news,
    newsAr: player.newsAr,
    availability: availabilityKind(player.status),
    chanceOfPlaying: player.chanceOfPlaying,
    locale,
    dictionary,
  });
}

export function resolveStatusChip(
  player: InjuryPlayerItem,
  copy: Dictionary["injuries"]
): { label: string; className: string } {
  if (player.category === "suspended") {
    return {
      label: copy.statusSuspended,
      className: "inj-pill-suspended",
    };
  }
  if (player.category === "injured") {
    return {
      label: copy.statusInjured,
      className: "inj-pill-injured",
    };
  }
  if (player.category === "doubtful") {
    return {
      label:
        player.chanceOfPlaying !== null &&
        player.chanceOfPlaying > 0 &&
        player.chanceOfPlaying < 100
          ? format(copy.chancePill, { pct: player.chanceOfPlaying })
          : copy.statusDoubtful,
      className: "inj-pill-doubtful",
    };
  }
  return {
    label: copy.statusAvailable,
    className: "inj-pill-owned",
  };
}

/**
 * Short, unclipped status badge for the Cards table (`Banned`, `1 Away`, `2 Away`, `5+ YC`).
 * Returns `null` for low-risk 1–2 yellow players so the table stays calm and clean.
 */
export function resolveRiskPill(
  player: InjuryPlayerItem,
  copy: Dictionary["injuries"]
): { label: string; className: string } | null {
  switch (player.riskTier) {
    case "suspended":
      return { label: copy.riskSuspended, className: "inj-pill-suspended" };
    case "one_away":
      return { label: copy.riskOneAway, className: "inj-pill-one-away" };
    case "two_away":
      return { label: copy.riskTwoAway, className: "inj-pill-two-away" };
    case "past_threshold":
      return { label: copy.riskPastThreshold, className: "inj-pill-served" };
    default:
      return null;
  }
}

export function formatNewsAgeLabel(
  newsAddedIso: string | null,
  copy: Dictionary["injuries"]
): string | null {
  if (!newsAddedIso) return null;
  const ts = Date.parse(newsAddedIso);
  if (!Number.isFinite(ts)) return null;
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return copy.updatedToday;
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  if (hours < 1) return copy.updatedToday;
  if (hours < 24) return format(copy.updatedHoursAgo, { hours });
  const days = Math.floor(hours / 24);
  if (days <= 14) return format(copy.updatedDaysAgo, { days });
  return null;
}
