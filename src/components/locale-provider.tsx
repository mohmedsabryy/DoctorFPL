"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  dirFor,
  htmlLang,
  isLocale,
  isSafeRedirectPath,
  switchLocaleInPath,
  type Locale,
} from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

/** Written only when the user explicitly toggles the site language switcher. */
const PREFERRED_LOCALE_STORAGE_KEY = "doctorfpl:preferred-locale";
/** Locks the active tab's language across Back/Forward & bfcache transitions. */
const SESSION_LOCALE_STORAGE_KEY = "doctorfpl:session-locale";
/** Matches `CONTENT_LANG_STORAGE_KEY` in `news-hub.tsx` so articles stay synced. */
const CONTENT_LANG_STORAGE_KEY = "doctorfpl_content_lang";

function readStorageLocale(
  kind: "local" | "session",
  key: string
): Locale | null {
  if (typeof window === "undefined") return null;
  try {
    const store = kind === "local" ? window.localStorage : window.sessionStorage;
    const raw = store.getItem(key);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStorageLocale(
  kind: "local" | "session",
  key: string,
  locale: Locale
) {
  if (typeof window === "undefined") return;
  try {
    const store = kind === "local" ? window.localStorage : window.sessionStorage;
    store.setItem(key, locale);
  } catch {
    // Ignore restricted/private storage errors.
  }
}

function readPreferredLocale(): Locale | null {
  return (
    readStorageLocale("local", PREFERRED_LOCALE_STORAGE_KEY) ??
    readStorageLocale("session", SESSION_LOCALE_STORAGE_KEY)
  );
}

function writeLocaleCookieClient(locale: Locale) {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie write errors (e.g. legacy httpOnly cookie until /api/locale responds).
  }
}

function isAdminPathname(pathname: string): boolean {
  const parts = pathname.split("/").filter(Boolean);
  const routeFirst = parts.length > 0 && isLocale(parts[0]) ? parts[1] : parts[0];
  return routeFirst === "admin";
}

type ScrollAnchor = {
  el: Element | null;
  top: number;
  scrollY: number;
};

type LocaleContextValue = {
  locale: Locale;
  /** Increments only when the user explicitly toggles the site language switcher. */
  switchSeq: number;
  switchLocale: (next: Locale) => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const SKIP_ANCHOR_TAGS = new Set([
  "HTML",
  "BODY",
  "HEADER",
  "NAV",
  "FOOTER",
  "SCRIPT",
  "STYLE",
  "SVG",
  "PATH",
]);

function isAnchorCandidate(el: Element, maxBlockHeight: number): boolean {
  if (SKIP_ANCHOR_TAGS.has(el.tagName)) return false;
  if (el.closest("header, nav, [role='dialog']")) return false;

  const rect = el.getBoundingClientRect();
  if (rect.height < 20 || rect.height > maxBlockHeight) return false;
  if (rect.width < 80) return false;

  const style = window.getComputedStyle(el);
  if (
    style.position === "fixed" ||
    style.position === "sticky" ||
    style.visibility === "hidden" ||
    style.display === "none"
  ) {
    return false;
  }

  return true;
}

/**
 * Captures the primary visible block just below the sticky site header so that
 * after flipping `RTL <-> LTR` we can keep the exact card, table row, or
 * paragraph locked right under the reader's eyes.
 */
function captureScrollAnchor(): ScrollAnchor {
  const scrollY = window.scrollY;
  if (scrollY <= 8) {
    return { el: null, top: 0, scrollY: 0 };
  }

  const header = document.querySelector("header");
  const headerBottom = header
    ? Math.max(0, header.getBoundingClientRect().bottom)
    : 0;
  const probeY = Math.min(window.innerHeight - 16, Math.max(16, headerBottom + 24));
  const maxBlockHeight = Math.max(window.innerHeight * 2.2, 1200);
  const probeXs = [
    Math.round(window.innerWidth * 0.5),
    Math.round(window.innerWidth * 0.28),
    Math.round(window.innerWidth * 0.72),
  ];

  for (const x of probeXs) {
    const hits = document.elementsFromPoint(x, Math.round(probeY));
    for (const hit of hits) {
      // Prefer semantic row/card/section ancestors when hitting inner text spans.
      const preferred =
        hit.closest("tr, article, section, li") ?? hit;
      if (isAnchorCandidate(preferred, maxBlockHeight)) {
        return {
          el: preferred,
          top: preferred.getBoundingClientRect().top,
          scrollY,
        };
      }
      if (preferred !== hit && isAnchorCandidate(hit, maxBlockHeight)) {
        return {
          el: hit,
          top: hit.getBoundingClientRect().top,
          scrollY,
        };
      }
    }
  }

  return { el: null, top: 0, scrollY };
}

function resolveDocumentTitle(destination: string, locale: Locale): string | null {
  const dictionary = getDictionary(locale);
  const withoutHash = destination.split("#")[0] ?? destination;
  const [rawPath = "/", rawQuery = ""] = withoutHash.split("?");
  const parts = rawPath.split("/").filter(Boolean);
  const route = parts.length > 0 && isLocale(parts[0])
    ? `/${parts.slice(1).join("/")}`
    : rawPath || "/";

  if (route === "/" || route === "") return dictionary.metadata.title;
  if (route === "/ask") return dictionary.ask.metaTitle;
  if (route === "/live") return dictionary.live.metaTitle;
  if (route === "/planner") return dictionary.metadata.titles.planner;
  if (route === "/players") return dictionary.metadata.titles.players;
  if (route === "/fdr") return dictionary.metadata.titles.fdr;
  if (route === "/expected-data") return dictionary.metadata.titles.expectedData;
  if (route === "/price-changes") return dictionary.priceChanges.metaTitle;
  if (route === "/injuries") return dictionary.injuries.metaTitle;
  if (route === "/news") return dictionary.news.metaTitle;
  if (route === "/press-conferences") return dictionary.pressConferences.metaTitle;
  if (route === "/lineups") return dictionary.lineups.metaTitle;
  if (route === "/studio") return dictionary.studio.metaTitle;
  if (route === "/dream-team") return dictionary.dreamTeam.metaTitle;
  if (route === "/exclusive-teams") return dictionary.exclusiveTeams.metaTitle;
  if (route === "/exclusive-teams/footballers") {
    return `${dictionary.exclusiveTeams.categories.footballers} — ${dictionary.exclusiveTeams.title} | ${dictionary.common.siteName}`;
  }
  if (route === "/exclusive-teams/all-time") {
    return `${dictionary.exclusiveTeams.categories.allTime} — ${dictionary.exclusiveTeams.title} | ${dictionary.common.siteName}`;
  }
  if (route === "/exclusive-teams/arab-creators") {
    return `${dictionary.exclusiveTeams.categories.arabCreators} — ${dictionary.exclusiveTeams.title} | ${dictionary.common.siteName}`;
  }
  if (route === "/exclusive-teams/fpl-creators") {
    return `${dictionary.exclusiveTeams.categories.fplCreators} — ${dictionary.exclusiveTeams.title} | ${dictionary.common.siteName}`;
  }
  if (route === "/profile") return dictionary.metadata.titles.profile;
  if (route === "/signin") return dictionary.metadata.titles.signIn;
  if (route === "/signup") return dictionary.metadata.titles.signUp;
  if (route === "/forgot-password") return dictionary.metadata.titles.forgotPassword;
  if (route === "/reset-password") return dictionary.metadata.titles.resetPassword;
  if (route === "/auth-error") return dictionary.metadata.titles.error;
  if (route === "/privacy") return dictionary.metadata.titles.privacy;
  if (route === "/terms") return dictionary.metadata.titles.terms;
  if (route === "/about") return dictionary.metadata.titles.about;
  if (route === "/contact") return dictionary.metadata.titles.contact;

  if (route === "/fixtures") {
    const gwParam = new URLSearchParams(rawQuery).get("gw");
    const gwNum = gwParam ? Number(gwParam) : NaN;
    if (Number.isInteger(gwNum) && gwNum > 0) {
      return format(dictionary.metadata.titles.fixtures, { gw: gwNum });
    }
    return dictionary.metadata.title;
  }

  // `/news/[slug]` updates its own article title inside `ArticleReaderCard`.
  return null;
}

function applyDocumentLocaleAttributes(next: Locale) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const nextLang = htmlLang(next);
  const nextDir = dirFor(next);
  if (root.lang !== nextLang) root.lang = nextLang;
  if (root.dir !== nextDir) root.dir = nextDir;
}

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const pathSegment = pathname?.split("/")[1] ?? "";
  const pathLocale: Locale | null = isLocale(pathSegment) ? pathSegment : null;

  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [switchSeq, setSwitchSeq] = useState(0);

  const localeRef = useRef<Locale>(initialLocale);
  localeRef.current = locale;

  const pendingAnchorRef = useRef<ScrollAnchor | null>(null);
  const persistAbortRef = useRef<AbortController | null>(null);

  /**
   * Reconciles the active locale and URL against the user's sticky preference
   * (explicit switcher choice in `localStorage`, or this tab's locked session
   * locale in `sessionStorage`).
   *
   * This prevents browser Back/Forward (`popstate`), iOS/Android bfcache
   * (`pageshow`), or Next.js restoring a pre-switch `[locale]` layout segment
   * from ever silently flipping Arabic <-> English behind the user's back.
   */
  const reconcileLocale = useCallback(() => {
    if (typeof window === "undefined") return;

    const currentPathname = window.location.pathname;
    if (isAdminPathname(currentPathname)) {
      if (localeRef.current !== "ar") {
        applyDocumentLocaleAttributes("ar");
        setLocale("ar");
      }
      return;
    }

    const preferred = readPreferredLocale();
    if (!preferred) {
      writeStorageLocale("session", SESSION_LOCALE_STORAGE_KEY, initialLocale);
      applyDocumentLocaleAttributes(initialLocale);
      if (localeRef.current !== initialLocale) {
        setLocale(initialLocale);
      }
      return;
    }

    if (localeRef.current !== preferred) {
      applyDocumentLocaleAttributes(preferred);
      setLocale(preferred);
    } else {
      applyDocumentLocaleAttributes(preferred);
    }

    const liveSegment = currentPathname.split("/")[1] ?? "";
    if (isLocale(liveSegment) && liveSegment !== preferred) {
      const livePath = `${currentPathname}${window.location.search}${window.location.hash}`;
      if (isSafeRedirectPath(livePath)) {
        const alignedUrl = switchLocaleInPath(livePath, preferred);
        window.history.replaceState(window.history.state, "", alignedUrl);
        const alignedTitle = resolveDocumentTitle(alignedUrl, preferred);
        if (alignedTitle) {
          document.title = alignedTitle;
        }
      }
    }
  }, [initialLocale]);

  // Reconcile before first browser paint on mount, real `[locale]` layout
  // swaps, and route/Back-Forward transitions (zero hydration mismatch & zero flash).
  useIsomorphicLayoutEffect(() => {
    reconcileLocale();
  }, [reconcileLocale, pathLocale, pathname]);

  // Keep locked across browser Back/Forward (`popstate`), mobile bfcache
  // restores (`pageshow`), and cross-tab language toggles (`storage`).
  useEffect(() => {
    const handlePopOrPageShow = () => {
      reconcileLocale();
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === PREFERRED_LOCALE_STORAGE_KEY) {
        reconcileLocale();
      }
    };

    window.addEventListener("popstate", handlePopOrPageShow);
    window.addEventListener("pageshow", handlePopOrPageShow);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("popstate", handlePopOrPageShow);
      window.removeEventListener("pageshow", handlePopOrPageShow);
      window.removeEventListener("storage", handleStorage);
    };
  }, [reconcileLocale]);

  // Synchronously preserve reading position before browser paint after an in-place locale flip.
  useIsomorphicLayoutEffect(() => {
    applyDocumentLocaleAttributes(locale);

    const anchor = pendingAnchorRef.current;
    if (!anchor) return;
    pendingAnchorRef.current = null;

    if (anchor.scrollY <= 8) return;

    if (anchor.el && anchor.el.isConnected) {
      const rect = anchor.el.getBoundingClientRect();
      if (rect.height > 0) {
        const delta = rect.top - anchor.top;
        if (Math.abs(delta) > 1) {
          window.scrollBy({ top: delta, behavior: "instant" });
        }
        return;
      }
    }

    if (Math.abs(window.scrollY - anchor.scrollY) > 1) {
      window.scrollTo({ top: anchor.scrollY, behavior: "instant" });
    }
  }, [locale]);

  const switchLocale = useCallback((next: Locale) => {
    if (next === localeRef.current) return;
    if (typeof window === "undefined") return;

    const livePath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const safeCurrent = isSafeRedirectPath(livePath) ? livePath : "/";
    const destination = switchLocaleInPath(safeCurrent, next);

    // 0. Lock explicit choice synchronously before any navigation or Back button can race.
    writeStorageLocale("local", PREFERRED_LOCALE_STORAGE_KEY, next);
    writeStorageLocale("session", SESSION_LOCALE_STORAGE_KEY, next);
    writeStorageLocale("local", CONTENT_LANG_STORAGE_KEY, next);
    writeLocaleCookieClient(next);

    // 1. Capture exact visual scroll anchor before flipping text & direction.
    pendingAnchorRef.current = captureScrollAnchor();

    // 2. Flip `<html lang dir>` synchronously so CSS logical properties & fonts switch in the same frame.
    applyDocumentLocaleAttributes(next);

    // 3. Shallow-sync the browser URL while preserving Next.js history state cleanly.
    window.history.replaceState(window.history.state, "", destination);

    // 4. Update tab title cleanly to match the new locale.
    const nextTitle = resolveDocumentTitle(destination, next);
    if (nextTitle) {
      document.title = nextTitle;
    }

    // 5. Commit reactive locale state in place (triggers pre-paint scroll-anchor lock in `useLayoutEffect`).
    setLocale(next);
    setSwitchSeq((seq) => seq + 1);

    // 6. Persist cookie + signed-in User.locale asynchronously off the UI thread.
    persistAbortRef.current?.abort();
    const controller = new AbortController();
    persistAbortRef.current = controller;

    void fetch("/api/locale", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: next }),
      keepalive: true,
      signal: controller.signal,
    }).catch(() => {
      // Non-fatal: URL, storage, and DOM already reflect the chosen locale.
    });
  }, []);

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, switchSeq, switchLocale }),
    [locale, switchSeq, switchLocale]
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocaleContext(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      locale: DEFAULT_LOCALE,
      switchSeq: 0,
      switchLocale: () => {},
    };
  }
  return ctx;
}

export function useActiveLocale(fallback?: Locale): Locale {
  const ctx = useContext(LocaleContext);
  return ctx?.locale ?? fallback ?? DEFAULT_LOCALE;
}
