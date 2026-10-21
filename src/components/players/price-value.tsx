import { ArrowDown, ArrowUp } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { priceChangeDirection } from "@/lib/player-badges";
import { cn } from "@/lib/utils";

/**
 * Price plus the current gameweek's movement.
 *
 * The arrow slot is always reserved so a row with no movement does not make
 * the price column jitter. Up/down is also announced in words, so the tiny
 * colour cue is never the only signal.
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
      className={cn("inline-flex items-center gap-1 tabular-nums", className)}
    >
      <span>{value}</span>
      <span
        aria-hidden="true"
        className="inline-flex w-2.5 justify-center"
      >
        {direction === "up" ? (
          <ArrowUp className="size-2.5 text-fdr-1" />
        ) : direction === "down" ? (
          <ArrowDown className="size-2.5 text-danger" />
        ) : null}
      </span>
      {changeLabel ? <span className="sr-only">{changeLabel}</span> : null}
    </span>
  );
}
