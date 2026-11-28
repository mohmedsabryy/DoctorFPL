import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { cn } from "@/lib/utils";

/**
 * Official Fantasy Premier League Rectangular Fixture Tile: `ARS (H)`.
 *
 * Scales down subtly on mobile (`--fdr-chip-mobile-w` / `--fdr-chip-mobile-h`)
 * so all 3 upcoming fixtures fit cleanly inside the mobile table viewport, and
 * steps up to `--fdr-chip-min-w` / `--fdr-chip-height` on `sm+` screens.
 */

export type FdrChipProps = {
  opponent: string;
  suffix: string;
  difficulty: number | null;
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
          "text-chip-gw sm:text-chart-axis lg:text-chip-name relative inline-flex h-[var(--fdr-chip-mobile-h)] min-w-[var(--fdr-chip-mobile-w)] items-center justify-center rounded-sm border border-dashed border-border bg-muted/60 px-1 font-sans font-bold whitespace-nowrap text-muted-foreground sm:h-[var(--fdr-chip-height)] sm:min-w-[var(--fdr-chip-min-w)] sm:px-1.5",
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
        "text-chip-gw sm:text-chart-axis lg:text-chip-name relative inline-flex h-[var(--fdr-chip-mobile-h)] min-w-[var(--fdr-chip-mobile-w)] items-center justify-center rounded-sm border px-1 font-sans font-extrabold whitespace-nowrap sm:h-[var(--fdr-chip-height)] sm:min-w-[var(--fdr-chip-min-w)] sm:px-1.5",
        difficulty === 3 ? "border-slate-300/90" : "border-black/10",
        className
      )}
      style={{
        backgroundColor: `var(${colour})`,
        color: `var(${ink})`,
      }}
    >
      <span className="leading-none">
        {opponent}{" "}
        <span className="font-bold opacity-85">({suffix})</span>
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
