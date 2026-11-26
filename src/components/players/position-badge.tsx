import { cn } from "@/lib/utils";

/**
 * Color-coded FPL Position Pill (GKP / DEF / MID / FWD).
 *
 * Uses dedicated position tokens in globals.css so goalkeepers, defenders,
 * midfielders, and forwards are distinguishable at a glance across cards,
 * tables, and modals.
 */

const POSITION_STYLES: Record<number, string> = {
  1: "border-[var(--color-pos-gkp-border)] bg-[var(--color-pos-gkp-bg)] text-[var(--color-pos-gkp-ink)]",
  2: "border-[var(--color-pos-def-border)] bg-[var(--color-pos-def-bg)] text-[var(--color-pos-def-ink)]",
  3: "border-[var(--color-pos-mid-border)] bg-[var(--color-pos-mid-bg)] text-[var(--color-pos-mid-ink)]",
  4: "border-[var(--color-pos-fwd-border)] bg-[var(--color-pos-fwd-bg)] text-[var(--color-pos-fwd-ink)]",
};

export function PositionBadge({
  positionId,
  label,
  className,
}: {
  positionId: number;
  label: string;
  className?: string;
}) {
  const tone =
    POSITION_STYLES[positionId] ??
    "border-border bg-muted text-navy";

  return (
    <span
      dir="auto"
      className={cn(
        "inline-flex items-center justify-center rounded-md border px-2 py-0.5 font-heading text-xs font-extrabold tracking-wide whitespace-nowrap",
        tone,
        className
      )}
    >
      {label}
    </span>
  );
}
