import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { FormSpark } from "@/lib/player-types";
import { cn } from "@/lib/utils";

/**
 * Five gameweeks of actual points, oldest -> newest.
 *
 * Fixed 0-15 scale: a 20-point haul caps rather than making every other bar
 * look like a blank. The latest bar is solid navy; earlier bars are quieter.
 * With no stats yet (the Gate 4 sync has not run), the five slots are null and
 * render as neutral baseline bars rather than an invented trend.
 */

const SPARK_MAX_POINTS = 15;

export function FormSparkline({
  values,
  locale,
  className,
}: {
  values: FormSpark;
  locale: Locale;
  className?: string;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const hasData = values.some((value) => value !== null);
  const points = values
    .map((value) =>
      value === null ? dictionary.common.notAvailable : value
    )
    .join(", ");

  const label = hasData
    ? format(copy.formSpark.aria, { points })
    : copy.formSpark.unavailable;

  return (
    <span
      role="img"
      aria-label={label}
      className={cn("inline-flex h-4 items-end gap-0.5", className)}
    >
      {values.map((value, index) => {
        const latest = index === values.length - 1;

        if (value === null) {
          return (
            <span
              key={index}
              aria-hidden="true"
              className="h-0.5 w-[var(--form-spark-bar)] bg-border"
            />
          );
        }

        const height = Math.max(
          12.5,
          Math.min(100, (value / SPARK_MAX_POINTS) * 100)
        );

        return (
          <span
            key={index}
            aria-hidden="true"
            className={cn(
              "w-[var(--form-spark-bar)]",
              latest ? "bg-navy" : "bg-navy/30"
            )}
            style={{ height: `${height}%` }}
          />
        );
      })}
    </span>
  );
}
