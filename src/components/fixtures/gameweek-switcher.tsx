"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";

/**
 * One gameweek step button.
 *
 * A client button, not a Link (30 Sep review): `router.push` runs inside a
 * transition, so the arrow disables instantly and swaps its chevron for a
 * spinner (aria-busy) while the next gameweek's RSC response is in flight —
 * the current list stays visible until the new one arrives. `loading.tsx`
 * still covers cold loads and deep links. Ends disable at the season's
 * edges rather than wrapping.
 */
export function GameweekStepButton({
  locale,
  gameweekId,
  gameweekIds,
  direction,
  label,
}: {
  locale: Locale;
  gameweekId: number;
  gameweekIds: number[];
  direction: "previous" | "next";
  label: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const index = gameweekIds.indexOf(gameweekId);
  const target =
    direction === "previous"
      ? index > 0
        ? gameweekIds[index - 1]
        : null
      : index >= 0 && index < gameweekIds.length - 1
        ? gameweekIds[index + 1]
        : null;
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;

  const icon = pending ? (
    <Loader2
      aria-hidden="true"
      className="size-4 animate-spin motion-reduce:animate-none"
    />
  ) : (
    <Icon aria-hidden="true" className="size-4 rtl:rotate-180" />
  );

  if (target === null) {
    return (
      <Button
        variant="outline"
        className="shrink-0 gap-1.5 border-sky px-3 text-sky"
        disabled
        aria-label={label}
      >
        {direction === "previous" ? icon : null}
        {label}
        {direction === "next" ? icon : null}
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      className="shrink-0 gap-1.5 border-sky px-3 text-sky"
      aria-label={label}
      aria-busy={pending}
      disabled={pending}
      onClick={() =>
        startTransition(() => {
          router.push(localePath(locale, `/fixtures?gw=${target}`));
        })
      }
    >
      {direction === "previous" ? icon : null}
      {label}
      {direction === "next" ? icon : null}
    </Button>
  );
}
