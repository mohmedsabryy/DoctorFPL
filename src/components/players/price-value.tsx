import { ArrowDown, ArrowUp } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { priceChangeDirection } from "@/lib/player-badges";
import { cn } from "@/lib/utils";

/**
 * Price plus the current gameweek's movement, dead-center friendly.
 */
export function PriceValue({
  cost,
  change,
  locale,
  className,
}: {
  cost: number;
  change: number;
  locale: Locale;
  className?: string;
}) {
  const copy = getDictionary(locale).players;
  const direction = priceChangeDirection(change);
  const value = format(copy.priceFormat, {
    value: (cost / 10).toFixed(1),
  });
  const amount = format(copy.priceFormat, {
    value: (Math.abs(change) / 10).toFixed(1),
  });
  const changeLabel =
    direction === "up"
      ? format(copy.priceChange.rose, { amount })
      : direction === "down"
        ? format(copy.priceChange.fell, { amount })
        : null;

  return (
    <span
      dir="ltr"
      className={cn(
        "relative inline-flex items-center justify-center gap-0.5 tabular-nums",
        className
      )}
    >
      <span>{value}</span>
      {direction === "up" ? (
        <ArrowUp
          aria-hidden="true"
          className="size-2.5 shrink-0 text-fdr-1 sm:size-3 lg:size-3.5"
        />
      ) : direction === "down" ? (
        <ArrowDown
          aria-hidden="true"
          className="size-2.5 shrink-0 text-danger sm:size-3 lg:size-3.5"
        />
      ) : null}
      {changeLabel ? <span className="sr-only">{changeLabel}</span> : null}
    </span>
  );
}
