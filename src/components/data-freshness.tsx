import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { formatDateTime } from "@/lib/datetime";
import type { FreshMeta } from "@/server/services/freshness";

/**
 * The freshness surface every data page renders from its Fresh<T> meta.
 *
 * `stale` is informational, not an error: the Phase 1 fallback chain
 * deliberately serves older last-known-good data and says so. The stale marker
 * is therefore a quiet muted chip, never red — red belongs to failures, and a
 * user who sees red on a working page learns to ignore red.
 *
 * The time is absolute (formatted in the site timezone), not relative:
 * relative text freezes into a lie the moment a page comes from a cache.
 */
export function DataFreshness({
  meta,
  locale,
  className,
}: {
  meta: FreshMeta;
  locale: Locale;
  className?: string;
}) {
  if (!meta.updatedAt) return null;

  const dictionary = getDictionary(locale);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground",
        className
      )}
    >
      <Clock aria-hidden="true" className="size-3.5" />
      <span>
        {format(dictionary.common.updated, {
          time: formatDateTime(meta.updatedAt, locale),
        })}
      </span>
      {meta.stale ? (
        <span className="rounded-sm bg-muted px-1.5 py-0.5">
          {dictionary.common.stale}
        </span>
      ) : null}
    </div>
  );
}
