"use client";

import { Globe } from "lucide-react";
import { useLocaleContext } from "@/components/locale-provider";
import {
  LOCALES,
  dirFor,
  localeName,
  localeShortName,
  otherLocale,
  type Locale,
} from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Instant Zero-Refresh 1-Tap Language Switcher.
 *
 * - Default (`dropdown` / button): 1-tap stadium button showing the target
 *   language in its native script (`English` on `/ar`, `العربية` on `/en`).
 * - `menu`: Tactile two-segment pill control inside drawers.
 * - Delegates to `LocaleProvider.switchLocale`, which flips `RTL <-> LTR`,
 *   copy, and URL cleanly in a single frame with zero page reload, zero
 *   component unmount, zero network stall, and exact scroll-anchor preservation.
 */
export function LanguageSwitcher({
  locale: propLocale,
  label,
  compact = false,
  variant = "dropdown",
  onNavigate,
}: {
  locale: Locale;
  label?: string;
  compact?: boolean;
  variant?: "dropdown" | "menu";
  onNavigate?: () => void;
}) {
  const { locale: ctxLocale, switchLocale } = useLocaleContext();
  const locale = ctxLocale ?? propLocale;
  const targetLocale = otherLocale(locale);
  const dictionary = getDictionary(locale);
  const resolvedLabel = label ?? dictionary.common.language;

  function handleSwitch(next: Locale) {
    if (next === locale) return;
    onNavigate?.();
    switchLocale(next);
  }

  if (variant === "menu") {
    return (
      <div
        role="group"
        aria-label={resolvedLabel}
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/70 p-1"
      >
        {LOCALES.map((code) => {
          const active = code === locale;
          const itemLabel = localeName(code);
          const itemAria = active
            ? `${resolvedLabel}: ${itemLabel}`
            : format(dictionary.common.switchLanguage, { language: itemLabel });

          return (
            <button
              key={code}
              type="button"
              dir={dirFor(code)}
              onClick={() => handleSwitch(code)}
              aria-pressed={active}
              aria-label={itemAria}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
                code === "ar" ? "font-lang-ar" : "font-lang-en",
                active
                  ? "bg-navy text-white shadow-xs"
                  : "text-navy/75 hover:bg-card hover:text-navy active:scale-[0.985]"
              )}
            >
              <span>{itemLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const targetFullName = localeName(targetLocale);
  const targetShortPill =
    targetLocale === "ar" ? dictionary.news.langPillAr : localeShortName(targetLocale);
  const accessibleAction = format(dictionary.common.switchLanguage, {
    language: targetFullName,
  });

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => handleSwitch(targetLocale)}
        aria-label={accessibleAction}
        title={accessibleAction}
        className={cn(
          "btn-lang-toggle inline-flex h-8.5 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg px-2.5 text-xs font-bold whitespace-nowrap text-white/90 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none",
          targetLocale === "ar" ? "font-lang-ar" : "font-lang-en"
        )}
      >
        <span dir={dirFor(targetLocale)} className="leading-none">
          {targetShortPill}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => handleSwitch(targetLocale)}
      aria-label={accessibleAction}
      title={accessibleAction}
      className="btn-lang-toggle group inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none"
    >
      <Globe
        aria-hidden="true"
        className="size-4 shrink-0 text-pitch transition-transform duration-200 group-hover:rotate-12 motion-reduce:group-hover:rotate-0"
      />
      <span
        dir={dirFor(targetLocale)}
        className={cn(
          "leading-none font-semibold text-white",
          targetLocale === "ar" ? "font-lang-ar" : "font-lang-en"
        )}
      >
        {targetFullName}
      </span>
    </button>
  );
}
