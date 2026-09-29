"use client";

import { useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, ChevronDown, Globe } from "lucide-react";
import { switchLocaleAction } from "@/actions/locale";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  LOCALES,
  localeName,
  localeShortName,
  type Locale,
} from "@/i18n/config";

/**
 * Language switcher.
 *
 * The trigger shows the language you are READING as its two-letter code — "EN"
 * on /en, "AR" on /ar — with a globe and a chevron, the pattern Google, YouTube
 * and Stripe use. The code keeps the bar compact; the menu rows keep the full
 * names, because a language names itself.
 *
 * Three shapes, one mechanism:
 * - dropdown (default): globe + current language + chevron — the desktop header.
 * - dropdown + `compact`: globe only in a 44px square — reserved for the auth
 *   pages' phone header, the one bar with no drawer to hold the list.
 * - `menu`: a full-width list for the mobile drawer. A popover inside a modal
 *   drawer is a second layer to open on a small screen, and the rows want full
 *   labels and touch-sized targets instead.
 *
 * Still a client component, and still for the same reason: a server-side
 * switcher would need the current pathname, which means reading `headers()` in
 * the layout, and that makes every page dynamic. The mechanism is unchanged —
 * `switchLocaleAction` validates the path, writes the cookie and User.locale,
 * then redirects — so the middleware still decides language on the way in with
 * no JS involved. This only overrides it for someone who wants to.
 *
 * The menu lists both locales with the current one checked. Names come from
 * `localeName`, never from the dictionary: a language names itself.
 */
export function LanguageSwitcher({
  locale,
  label,
  compact = false,
  variant = "dropdown",
}: {
  locale: Locale;
  /** The word for "Language" in the current locale, for the accessible name. */
  label: string;
  /** Icon-only trigger, for the mobile header. */
  compact?: boolean;
  /** `menu` renders the drawer's inline list instead of a dropdown. */
  variant?: "dropdown" | "menu";
}) {
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function switchTo(next: Locale) {
    if (next === locale || pending) return;
    startTransition(() => {
      void switchLocaleAction(next, pathname);
    });
  }

  if (variant === "menu") {
    return (
      <div className="flex flex-col gap-1">
        {LOCALES.map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => switchTo(code)}
            disabled={pending}
            aria-current={code === locale ? "true" : undefined}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-md px-3 text-sm font-medium text-navy transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed"
          >
            {localeName(code)}
            {code === locale ? (
              <Check aria-hidden="true" className="size-4 text-sky-strong" />
            ) : null}
          </button>
        ))}
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          aria-label={`${label}: ${localeShortName(locale)}`}
          className={
            compact
              ? "flex size-11 cursor-pointer items-center justify-center rounded-md border border-white/25 text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              : "flex cursor-pointer items-center gap-1.5 rounded-md border border-white/25 px-2.5 py-1.5 text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          }
        >
          <Globe aria-hidden="true" className="size-5" />
          {compact ? null : <span>{localeShortName(locale)}</span>}
          {compact ? null : (
            <ChevronDown aria-hidden="true" className="size-4 opacity-70" />
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-36">
        {LOCALES.map((code) => (
          <DropdownMenuItem
            key={code}
            onSelect={() => switchTo(code)}
            className="justify-between"
          >
            {localeName(code)}
            {code === locale ? (
              <Check aria-hidden="true" className="size-4 text-sky-strong" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
