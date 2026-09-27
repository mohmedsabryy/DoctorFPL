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
import { LOCALES, localeName, type Locale } from "@/i18n/config";

/**
 * Language switcher.
 *
 * The trigger shows the language you are READING — "English" on /en, "العربية"
 * on /ar, each written in its own script — with a globe and a chevron, the
 * pattern Google, YouTube and Stripe use. The previous text-only form did not
 * look clickable at all; naming the current language and marking the control as
 * a button is the whole fix.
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
}: {
  locale: Locale;
  /** The word for "Language" in the current locale, for the accessible name. */
  label: string;
}) {
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function switchTo(next: Locale) {
    if (next === locale || pending) return;
    startTransition(() => {
      void switchLocaleAction(next, pathname);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          aria-label={`${label}: ${localeName(locale)}`}
          className="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/25 px-2.5 py-1.5 text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Globe aria-hidden="true" className="size-4" />
          <span>{localeName(locale)}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 opacity-70" />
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
              <Check
                aria-hidden="true"
                strokeWidth={3}
                className="size-4 text-sky-strong"
              />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
