"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Globe } from "lucide-react";
import { triggerNavigationProgress } from "@/components/navigation-progress";
import {
  LOCALES,
  dirFor,
  isSafeRedirectPath,
  localeName,
  localeShortName,
  otherLocale,
  switchLocaleInPath,
  type Locale,
} from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

type ViewTransitionDocument = Document & {
  startViewTransition?: (updateCallback: () => Promise<void> | void) => unknown;
};

let pendingTransitionTarget: Locale | null = null;
let pendingTransitionResolver: (() => void) | null = null;
let pendingTransitionTimer: number | null = null;

function finishPendingViewTransition() {
  pendingTransitionTarget = null;
  if (pendingTransitionTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(pendingTransitionTimer);
    pendingTransitionTimer = null;
  }
  if (pendingTransitionResolver) {
    const resolve = pendingTransitionResolver;
    pendingTransitionResolver = null;
    resolve();
  }
}

/**
 * Instant 1-tap Language Switcher.
 *
 * - Default (`dropdown` / button): 1-tap stadium button showing the target
 *   language in its native script (`English` on `/ar`, `العربية` on `/en`) so
 *   switching takes a single click instead of opening a two-item menu.
 * - `menu`: Tactile two-segment pill control inside the mobile drawer.
 * - Zero hard refresh & zero lost context: prefetches the twin locale route,
 *   preserves live query params (`?gw=`, `?match=`, `/players` filters, `?token=`,
 *   localized `?next=`) and scroll position (`scroll: false`), syncs cookie +
 *   `User.locale` asynchronously via `/api/locale`, and wraps the `RTL <-> LTR`
 *   flip in the View Transitions API when supported.
 */
export function LanguageSwitcher({
  locale,
  label,
  compact = false,
  variant = "dropdown",
  onNavigate,
}: {
  locale: Locale;
  label: string;
  compact?: boolean;
  variant?: "dropdown" | "menu";
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [showBusyCue, setShowBusyCue] = useState(false);
  const prefetchedRef = useRef<string | null>(null);

  const targetLocale = otherLocale(locale);
  const dictionary = getDictionary(locale);

  const resolveTargetHref = useCallback(
    (next: Locale) => {
      if (typeof window === "undefined") {
        return switchLocaleInPath(pathname || "/", next);
      }
      const livePath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      const safeCurrent = isSafeRedirectPath(livePath) ? livePath : pathname || "/";
      return switchLocaleInPath(safeCurrent, next);
    },
    [pathname]
  );

  const warmTargetRoute = useCallback(
    (next: Locale) => {
      const href = resolveTargetHref(next);
      if (prefetchedRef.current === href) return;
      prefetchedRef.current = href;
      router.prefetch(href);
    },
    [resolveTargetHref, router]
  );

  // Proactively prefetch the opposite locale whenever the current pathname changes.
  useEffect(() => {
    prefetchedRef.current = null;
    const baseHref = switchLocaleInPath(pathname || "/", targetLocale);
    prefetchedRef.current = baseHref;
    router.prefetch(baseHref);
  }, [pathname, router, targetLocale]);

  // Resolve any active View Transition right as the target `[locale]` tree mounts into the DOM.
  useLayoutEffect(() => {
    if (pendingTransitionTarget === locale) {
      finishPendingViewTransition();
    }
  }, [locale]);

  // Avoid flashing a busy state on sub-150ms prefetched switches; show subtle cue only on slow networks.
  useEffect(() => {
    if (!pending) {
      setShowBusyCue(false);
      return;
    }
    const timer = window.setTimeout(() => setShowBusyCue(true), 150);
    return () => window.clearTimeout(timer);
  }, [pending]);

  function switchTo(next: Locale) {
    if (next === locale || pending) return;

    const destination = resolveTargetHref(next);
    triggerNavigationProgress();
    onNavigate?.();

    // Persist cookie + signed-in User.locale off the critical navigation path.
    void fetch("/api/locale", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: next }),
      keepalive: true,
    }).catch(() => {
      // Navigation still succeeds; middleware & referer fallback keep state coherent.
    });

    const doc =
      typeof document !== "undefined"
        ? (document as ViewTransitionDocument)
        : null;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (doc && typeof doc.startViewTransition === "function" && !prefersReducedMotion) {
      finishPendingViewTransition();
      pendingTransitionTarget = next;
      doc.startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            pendingTransitionResolver = resolve;
            pendingTransitionTimer = window.setTimeout(() => {
              finishPendingViewTransition();
            }, 280);

            startTransition(() => {
              router.replace(destination, { scroll: false });
            });
          })
      );
      return;
    }

    startTransition(() => {
      router.replace(destination, { scroll: false });
    });
  }

  if (variant === "menu") {
    return (
      <div
        role="group"
        aria-label={label}
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/70 p-1"
      >
        {LOCALES.map((code) => {
          const active = code === locale;
          const itemLabel = localeName(code);
          const itemAria = active
            ? `${label}: ${itemLabel}`
            : format(dictionary.common.switchLanguage, { language: itemLabel });

          return (
            <button
              key={code}
              type="button"
              dir={dirFor(code)}
              onClick={() => switchTo(code)}
              onPointerEnter={() => {
                if (!active) warmTargetRoute(code);
              }}
              onFocus={() => {
                if (!active) warmTargetRoute(code);
              }}
              disabled={pending}
              aria-pressed={active}
              aria-label={itemAria}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-all focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none disabled:cursor-wait",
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
        onClick={() => switchTo(targetLocale)}
        onPointerEnter={() => warmTargetRoute(targetLocale)}
        onFocus={() => warmTargetRoute(targetLocale)}
        disabled={pending}
        aria-label={accessibleAction}
        title={accessibleAction}
        className={cn(
          "btn-lang-toggle inline-flex h-8.5 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg px-2.5 text-xs font-bold whitespace-nowrap text-white/90 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none disabled:cursor-wait",
          targetLocale === "ar" ? "font-lang-ar" : "font-lang-en",
          showBusyCue && "opacity-60"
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
      onClick={() => switchTo(targetLocale)}
      onPointerEnter={() => warmTargetRoute(targetLocale)}
      onFocus={() => warmTargetRoute(targetLocale)}
      disabled={pending}
      aria-label={accessibleAction}
      title={accessibleAction}
      className="btn-lang-toggle group inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none disabled:cursor-wait"
    >
      <Globe
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-pitch transition-transform duration-200 group-hover:rotate-12 motion-reduce:group-hover:rotate-0",
          showBusyCue && "animate-spin"
        )}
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
