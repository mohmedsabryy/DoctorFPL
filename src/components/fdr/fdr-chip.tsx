import {
  fdrColour,
  fdrInk,
  isDifficulty,
} from "@/components/fdr/palette";
import { DataBadge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/**
 * One fixture-difficulty square: the signature element of the players ledger.
 *
 * The colour is the official FDR ramp; the opponent code and the tiny H/A
 * carry the meaning in text as well, so colour is never the only signal. The
 * chip is deliberately a 26x22 square rather than a pill: squares read as data
 * cells, pills read as filters and would compete with the preset tabs.
 *
 * Purely presentational and i18n-free: the caller passes the localized H/A
 * suffix and the screen-reader label, so no English literal can leak into an
 * Arabic row.
 */

export type FdrChipProps = {
  /** Opponent short code, kept Latin and wrapped LTR so it never mirrors. */
  opponent: string;
  /** Localized home/away marker. */
  suffix: string;
  difficulty: number | null;
  /** Localized "Difficulty {level}" label for the screen reader. */
  label: string;
  className?: string;
};

export function FdrChip({
  opponent,
  suffix,
  difficulty,
  label,
  className,
}: FdrChipProps) {
  const known = isDifficulty(difficulty);
  const colour = known ? fdrColour(difficulty) : null;
  const ink = known ? fdrInk(difficulty) : null;

  const content = (
    <>
      <span dir="ltr" className="leading-none">
        {opponent}
      </span>
      <span
        className="absolute end-0.5 top-0.5 text-[var(--fdr-chip-suffix)] leading-none opacity-70"
      >
        {suffix}
      </span>
      <span className="sr-only">{label}</span>
    </>
  );

  if (!colour || !ink) {
    return (
      <span
        className={cn(
          "relative inline-flex h-[var(--fdr-chip-height)] w-[var(--fdr-chip-width)] items-center justify-center rounded-[var(--fdr-chip-radius)] bg-muted font-heading text-xs font-bold text-muted-foreground",
          className
        )}
      >
        {content}
      </span>
    );
  }

  return (
    <DataBadge
      colour={colour}
      ink={ink}
      className={cn(
        "relative h-[var(--fdr-chip-height)] w-[var(--fdr-chip-width)] min-w-0 justify-center rounded-[var(--fdr-chip-radius)] p-0 font-heading text-xs font-bold",
        className
      )}
    >
      {content}
    </DataBadge>
  );
}
