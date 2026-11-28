import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { AvailabilityKind, PlayerBadgeKind } from "@/lib/player-badges";
import { cn } from "@/lib/utils";

/**
 * Clean, icon-free factual FPL tags (Availability status, In-Squad ownership,
 * and #1 Penalty Taker). Zero subjective stickers, zero medical symbols.
 */

export type PlayerBadgeTone = "default" | "navy";

export function PlayerBadges({
  availability,
  chanceOfPlaying,
  inSquad = false,
  penaltiesOrder = null,
  showPenaltyTag = false,
  locale,
  tone = "default",
  className,
}: {
  kinds?: PlayerBadgeKind[];
  availability: AvailabilityKind | null;
  chanceOfPlaying: number | null;
  inSquad?: boolean;
  penaltiesOrder?: number | null;
  showPenaltyTag?: boolean;
  locale: Locale;
  limit?: number;
  tone?: PlayerBadgeTone;
  className?: string;
}) {
  const copy = getDictionary(locale).players;

  const availabilityLabel = availability
    ? availability === "doubtful" && chanceOfPlaying !== null
      ? `${copy.badges.availability[availability]} ${chanceOfPlaying}%`
      : copy.badges.availability[availability]
    : null;

  const isDoubt = availability === "doubtful";
  const isPenaltyOne = showPenaltyTag && penaltiesOrder === 1;

  if (!inSquad && !availabilityLabel && !isPenaltyOne) {
    return null;
  }

  const squadClass =
    tone === "navy"
      ? "border-pitch/45 bg-pitch/18 text-pitch"
      : "border-pitch-strong/25 bg-pitch-soft text-pitch-strong";

  const availabilityClass = isDoubt
    ? tone === "navy"
      ? "border-gold/50 bg-gold/20 text-gold"
      : "border-gold-strong/30 bg-gold-soft text-gold-strong"
    : tone === "navy"
      ? "border-danger/55 bg-danger/22 text-white"
      : "border-danger/25 bg-danger/10 text-danger";

  const penaltyClass =
    tone === "navy"
      ? "border-sky-bright/40 bg-sky-bright/16 text-sky-bright"
      : "border-sky-strong/25 bg-sky/10 text-sky-strong";

  return (
    <span
      className={cn(
        "inline-flex flex-wrap items-center gap-1 text-chart-axis leading-none",
        className
      )}
    >
      {inSquad ? (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-sans font-bold whitespace-nowrap",
            squadClass
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              tone === "navy" ? "bg-pitch" : "bg-pitch-strong"
            )}
          />
          <span>{copy.tags.inSquad}</span>
        </span>
      ) : null}

      {availabilityLabel ? (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-sans font-bold whitespace-nowrap",
            availabilityClass
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              isDoubt
                ? tone === "navy"
                  ? "bg-gold"
                  : "bg-gold-strong"
                : "bg-danger"
            )}
          />
          <span>{availabilityLabel}</span>
        </span>
      ) : null}

      {isPenaltyOne ? (
        <span
          className={cn(
            "inline-flex items-center rounded-md border px-1.5 py-0.5 font-sans font-bold whitespace-nowrap",
            penaltyClass
          )}
        >
          {copy.tags.penaltiesFirst}
        </span>
      ) : null}
    </span>
  );
}
