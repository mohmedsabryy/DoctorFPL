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
 * Tactile FPL Status & Signal Pills (Hot Form, Differential, Nailed, Injury/Doubt).
 *
 * Uses soft tinted semantic pills on light cards and luminous translucent pills
 * on dark navy headers so key scouting signals pop immediately.
 */

export type PlayerBadgeTone = "default" | "navy";

type BadgeEntry = {
  kind: PlayerBadgeKind;
  label: string;
  aria: string;
  Icon: LucideIcon;
  pillClass: string;
};

function badgeEntry(
  kind: PlayerBadgeKind,
  copy: Dictionary["players"],
  availability: AvailabilityKind | null,
  chanceOfPlaying: number | null,
  tone: PlayerBadgeTone
): BadgeEntry | null {
  const outPill =
    tone === "navy"
      ? "border-danger/50 bg-danger/20 text-white"
      : "border-danger/25 bg-danger/10 text-danger";
  const doubtfulPill =
    tone === "navy"
      ? "border-gold/45 bg-gold/20 text-gold"
      : "border-gold-strong/30 bg-gold-soft text-gold-strong";
  const hotFormPill =
    tone === "navy"
      ? "border-status-highrisk/45 bg-status-highrisk/20 text-white"
      : "border-danger/25 bg-danger/10 text-danger";
  const nailedPill =
    tone === "navy"
      ? "border-pitch/40 bg-pitch/15 text-pitch"
      : "border-pitch-strong/25 bg-pitch-soft text-pitch-strong";
  const differentialPill =
    tone === "navy"
      ? "border-sky-bright/45 bg-sky-bright/15 text-sky-bright"
      : "border-sky-strong/25 bg-sky/10 text-sky-strong";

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
            pillClass: outPill,
          };
        case "suspended":
          return {
            kind,
            label,
            aria: label,
            Icon: Ban,
            pillClass: outPill,
          };
        case "unavailable":
          return {
            kind,
            label,
            aria: label,
            Icon: CircleAlert,
            pillClass: outPill,
          };
        case "doubtful":
          return {
            kind,
            label,
            aria: label,
            Icon: CircleHelp,
            pillClass: doubtfulPill,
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
        pillClass: hotFormPill,
      };
    case "differential":
      return {
        kind,
        label: copy.badges.differential,
        aria: copy.badges.differentialAria,
        Icon: Zap,
        pillClass: differentialPill,
      };
    case "nailed":
      return {
        kind,
        label: copy.badges.nailed,
        aria: copy.badges.nailedAria,
        Icon: ShieldCheck,
        pillClass: nailedPill,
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
  const { visible, hidden } = visibleBadgeKinds(kinds, limit);
  const entries = visible
    .map((kind) =>
      badgeEntry(kind, copy, availability, chanceOfPlaying, tone)
    )
    .filter((entry): entry is BadgeEntry => entry !== null);

  if (entries.length === 0 && hidden === 0) return null;

  return (
    <span
      className={cn(
        "flex flex-wrap items-center gap-1.5 text-xs leading-none",
        className
      )}
    >
      {entries.map((entry) => {
        const { Icon } = entry;
        return (
          <span
            key={entry.kind}
            aria-label={entry.aria}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold whitespace-nowrap",
              entry.pillClass
            )}
          >
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            <span>{entry.label}</span>
          </span>
        );
      })}
      {hidden > 0 ? (
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 font-semibold tabular-nums",
            tone === "navy"
              ? "bg-white/10 text-white/75"
              : "bg-muted text-muted-foreground"
          )}
        >
          {format(copy.badges.more, { count: hidden })}
        </span>
      ) : null}
    </span>
  );
}
