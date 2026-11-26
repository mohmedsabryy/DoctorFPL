import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { cn } from "@/lib/utils";

/**
 * Official FPL-inspired Solid Fixture Difficulty Rating (FDR) Chip: "ARS (H)".
 *
 * Uses solid saturated difficulty fills (1 Deep Turf -> 2 Electric Mint ->
 * 3 Cool Silver-Slate -> 4 Vivid Crimson -> 5 Deep Claret) paired with their
 * measured high-contrast foreground ink so managers can scan easy vs tough
 * runs from across the screen, just like Fantasy Premier League.
 */

export type FdrChipProps = {
  /** Opponent short code, kept Latin and wrapped LTR so it never mirrors. */
  opponent: string;
  /** "H" or "A"; a data code, not translated. */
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
  const colour = isDifficulty(difficulty) ? fdrColour(difficulty) : null;
  const ink = isDifficulty(difficulty) ? fdrInk(difficulty) : "--color-navy";

  if (!colour) {
    return (
      <span
        dir="ltr"
        className={cn(
          "inline-flex h-[var(--fdr-chip-height)] items-center justify-center rounded-md border border-dashed border-border bg-muted/60 px-2 font-heading text-xs font-bold tracking-tight text-muted-foreground",
          className
        )}
      >
        <span className="leading-none">
          {opponent} ({suffix})
        </span>
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex h-[var(--fdr-chip-height)] items-center justify-center rounded-md border px-2 font-heading text-xs font-extrabold tracking-tight shadow-2xs",
        difficulty === 3 ? "border-slate-300" : "border-black/10",
        className
      )}
      style={{
        backgroundColor: `var(${colour})`,
        color: `var(${ink})`,
      }}
    >
      <span className="leading-none">
        {opponent}{" "}
        <span className="font-sans font-bold opacity-80">
          ({suffix})
        </span>
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
