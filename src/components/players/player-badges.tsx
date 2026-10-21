import {
  Ban,
  CircleAlert,
  CircleHelp,
  Flame,
  HeartPulse,
  ShieldCheck,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { Locale } from "@/i18n/config";
import {
  format,
  getDictionary,
  type Dictionary,
} from "@/i18n/dictionaries";
import {
  visibleBadgeKinds,
  type AvailabilityKind,
  type PlayerBadgeKind,
} from "@/lib/player-badges";
import { cn } from "@/lib/utils";

/**
 * The quiet status line under a player's name.
 *
 * No filled pills and no background: a 12px coloured Lucide icon plus a
 * 12px slate label. The FDR chips remain the only saturated color in the row.
 * The list shows at most `limit` labels (two by default) and a muted `+n`;
 * the dossier passes a larger limit to show everything.
 */

export type PlayerBadgeTone = "default" | "navy";

type BadgeEntry = {
  kind: PlayerBadgeKind;
  label: string;
  aria: string;
  Icon: LucideIcon;
  tone: string;
};

function badgeEntry(
  kind: PlayerBadgeKind,
  copy: Dictionary["players"],
  availability: AvailabilityKind | null,
  chanceOfPlaying: number | null,
  tone: PlayerBadgeTone
): BadgeEntry | null {
  const outTone =
    tone === "navy" ? "text-status-highrisk" : "text-danger";
  const doubtfulTone =
    tone === "navy" ? "text-status-doubtful" : "text-status-highrisk";
  const nailedTone =
    tone === "navy" ? "text-status-available" : "text-fdr-1";
  const differentialTone =
    tone === "navy" ? "text-sky" : "text-sky-strong";

  switch (kind) {
    case "availability": {
      if (!availability) return null;
      const baseLabel = copy.badges.availability[availability];
      const label =
        availability === "doubtful" && chanceOfPlaying !== null
          ? `${baseLabel} ${chanceOfPlaying}%`
          : baseLabel;

      switch (availability) {
        case "injured":
          return {
            kind,
            label,
            aria: label,
            Icon: HeartPulse,
            tone: outTone,
          };
        case "suspended":
          return {
            kind,
            label,
            aria: label,
            Icon: Ban,
            tone: outTone,
          };
        case "unavailable":
          return {
            kind,
            label,
            aria: label,
            Icon: CircleAlert,
            tone: outTone,
          };
        case "doubtful":
          return {
            kind,
            label,
            aria: label,
            Icon: CircleHelp,
            tone: doubtfulTone,
          };
      }
      return null;
    }
    case "hot-form":
      return {
        kind,
        label: copy.badges.hotForm,
        aria: copy.badges.hotFormAria,
        Icon: Flame,
        tone: "text-status-highrisk",
      };
    case "differential":
      return {
        kind,
        label: copy.badges.differential,
        aria: copy.badges.differentialAria,
        Icon: Zap,
        tone: differentialTone,
      };
    case "nailed":
      return {
        kind,
        label: copy.badges.nailed,
        aria: copy.badges.nailedAria,
        Icon: ShieldCheck,
        tone: nailedTone,
      };
  }
}

export function PlayerBadges({
  kinds,
  availability,
  chanceOfPlaying,
  locale,
  limit = 2,
  tone = "default",
  className,
}: {
  kinds: PlayerBadgeKind[];
  availability: AvailabilityKind | null;
  chanceOfPlaying: number | null;
  locale: Locale;
  limit?: number;
  tone?: PlayerBadgeTone;
  className?: string;
}) {
  const copy = getDictionary(locale).players;
  const { visible } = visibleBadgeKinds(kinds, limit);

  const visibleEntries = visible
    .map((kind) =>
      badgeEntry(kind, copy, availability, chanceOfPlaying, tone)
    )
    .filter((entry): entry is BadgeEntry => entry !== null);

  const hiddenEntries = kinds
    .slice(visible.length)
    .map((kind) =>
      badgeEntry(kind, copy, availability, chanceOfPlaying, tone)
    )
    .filter((entry): entry is BadgeEntry => entry !== null);

  if (visibleEntries.length === 0) return null;

  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-medium",
        tone === "navy" ? "text-white/80" : "text-muted-foreground",
        className
      )}
    >
      {visibleEntries.map((entry) => (
        <li key={entry.kind} className="inline-flex items-center gap-1">
          <entry.Icon
            aria-hidden="true"
            className={cn("size-3 shrink-0", entry.tone)}
          />
          <span aria-label={entry.aria}>{entry.label}</span>
        </li>
      ))}

      {hiddenEntries.length > 0 ? (
        <li className="inline-flex items-center">
          <span
            aria-label={hiddenEntries
              .map((entry) => entry.label)
              .join(", ")}
            className={
              tone === "navy"
                ? "text-white/60"
                : "text-muted-foreground/70"
            }
          >
            {format(copy.badges.more, {
              count: hiddenEntries.length,
            })}
          </span>
        </li>
      ) : null}
    </ul>
  );
}
