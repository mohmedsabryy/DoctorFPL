import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Color-coded FPL Position Pill (`GKP / DEF / MID / FWD` in English,
 * `حارس / مدافع / وسط / مهاجم` in Arabic).
 */

const POSITION_STYLES: Record<number, string> = {
  1: "pos-pill-gkp",
  2: "pos-pill-def",
  3: "pos-pill-mid",
  4: "pos-pill-fwd",
};

export function PositionBadge({
  positionId,
  label,
  locale,
  className,
}: {
  positionId: number;
  label: string;
  locale?: Locale;
  className?: string;
}) {
  const tone =
    POSITION_STYLES[positionId] ??
    "border border-border bg-muted text-navy";

  const localizedLabel = locale
    ? ((getDictionary(locale).players.positions as Record<number, string>)[
        positionId
      ] ?? label)
    : label;

  return (
    <span
      dir="auto"
      className={cn(
        "inline-flex items-center justify-center rounded-md px-2 py-0.5 font-sans text-chart-axis font-extrabold whitespace-nowrap",
        tone,
        className
      )}
    >
      {localizedLabel}
    </span>
  );
}
