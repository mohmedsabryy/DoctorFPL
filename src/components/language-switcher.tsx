"use client";

import { useTransition } from "react";
import { usePathname } from "next/navigation";
import { switchLocaleAction } from "@/actions/locale";
import { otherLocale, type Locale } from "@/i18n/config";

/**
 * Language switcher.
 *
 * A client component on purpose. A server-side switcher would need the current
 * pathname, which means reading `headers()` in the layout — and that makes the
 * whole layout dynamic, which would cost the static rendering every page in the
 * site depends on. `usePathname()` gives the same information for free after
 * hydration.
 *
 * The trade is that this control needs JavaScript. That is acceptable because it
 * is not the mechanism that decides anyone's language: the middleware does that
 * from a cookie or Accept-Language on the way in, with no JS involved. This only
 * exists for someone who wants to override it.
 *
 * The label names the language you would switch TO, written in that language —
 * "العربية" on the English site, "English" on the Arabic one — so it is legible
 * to the person who needs it.
 */
export function LanguageSwitcher({
  locale,
  label,
  nextLabel,
}: {
  locale: Locale;
  label: string;
  nextLabel: string;
}) {
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const next = otherLocale(locale);

  return (
    <button
      type="button"
      disabled={pending}
      aria-label={label}
      onClick={() => {
        startTransition(() => {
          void switchLocaleAction(next, pathname);
        });
      }}
      className="cursor-pointer rounded-md px-2 py-1 text-navy underline-offset-4 transition-colors hover:bg-muted hover:underline disabled:cursor-not-allowed disabled:opacity-60"
    >
      {nextLabel}
    </button>
  );
}
