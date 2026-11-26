"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";
import { format } from "@/i18n/dictionaries";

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

  const buttonClass =
    "min-h-11 shrink-0 gap-1.5 border-white/25 bg-white/10 px-3 text-white hover:bg-white/20 hover:text-white focus-visible:ring-white/70 disabled:opacity-40";

  if (target === null) {
    return (
      <Button
        variant="outline"
        className={buttonClass}
        disabled
        aria-label={label}
      >
        {direction === "previous" ? icon : null}
        <span className="hidden sm:inline">{label}</span>
        {direction === "next" ? icon : null}
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      className={buttonClass}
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
      <span className="hidden sm:inline">{label}</span>
      {direction === "next" ? icon : null}
    </Button>
  );
}

/**
 * Direct jump selector across all season gameweeks. Uses compact option labels
 * (`GW 1` / `ج 1`) so SSR HTML keeps the full gameweek title unique to the
 * selected week.
 */
export function GameweekSelect({
  locale,
  gameweekId,
  gameweekIds,
  label,
  optionTemplate,
}: {
  locale: Locale;
  gameweekId: number;
  gameweekIds: number[];
  label: string;
  optionTemplate: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <select
      aria-label={label}
      aria-busy={pending}
      disabled={pending}
      value={gameweekId}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (!Number.isInteger(next) || next === gameweekId) return;
        startTransition(() => {
          router.push(localePath(locale, `/fixtures?gw=${next}`));
        });
      }}
      className="h-11 min-w-28 cursor-pointer rounded-lg border border-white/25 bg-navy-light px-3 font-heading text-sm font-bold text-white outline-none transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-60"
    >
      {gameweekIds.map((id) => (
        <option key={id} value={id} className="bg-navy text-white">
          {format(optionTemplate, { gw: id })}
        </option>
      ))}
    </select>
  );
}
