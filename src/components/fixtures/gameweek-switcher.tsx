import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";

/**
 * One gameweek step as a plain link: no client state, works without
 * JavaScript, and every state is a shareable URL (?gw=n). Ends disable at the
 * season's edges rather than wrapping, so navigation can never silently jump
 * from GW38 back to GW1.
 *
 * Split into single buttons (30 Sep review) so the centred page header can
 * flank the gameweek line: [‹] Gameweek 5 · 18–20 September 2026 [›].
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

  if (target !== null) {
    return (
      <Button
        asChild
        variant="outline"
        size="icon"
        className="size-11 shrink-0 border-sky text-sky"
        aria-label={label}
      >
        <Link href={localePath(locale, `/fixtures?gw=${target}`)}>
          <Icon aria-hidden="true" className="size-4 rtl:rotate-180" />
        </Link>
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      size="icon"
      className="size-11 shrink-0 border-sky text-sky"
      disabled
      aria-label={label}
    >
      <Icon aria-hidden="true" className="size-4 rtl:rotate-180" />
    </Button>
  );
}
