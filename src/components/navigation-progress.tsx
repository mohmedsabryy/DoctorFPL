"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const NAV_START_EVENT = "doctorfpl:nav-start";

/**
 * Triggers the top broadcast progress bar immediately for programmatic
 * `router.push` / `router.replace` navigations (e.g. gameweek or locale switches).
 */
export function triggerNavigationProgress(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NAV_START_EVENT));
}

function isInternalNavigationAnchor(anchor: HTMLAnchorElement): boolean {
  if (anchor.hasAttribute("download")) return false;
  if (anchor.hasAttribute("data-no-progress")) return false;

  const target = anchor.getAttribute("target");
  if (target && target !== "_self") return false;

  const rawHref = anchor.getAttribute("href");
  if (
    !rawHref ||
    rawHref.startsWith("#") ||
    rawHref.startsWith("mailto:") ||
    rawHref.startsWith("tel:") ||
    rawHref.startsWith("javascript:")
  ) {
    return false;
  }

  let nextUrl: URL;
  try {
    nextUrl = new URL(anchor.href, window.location.href);
  } catch {
    return false;
  }

  if (nextUrl.origin !== window.location.origin) return false;

  // Same route + query string (or pure hash jump) needs no navigation loader.
  if (
    nextUrl.pathname === window.location.pathname &&
    nextUrl.search === window.location.search
  ) {
    return false;
  }

  return true;
}

/**
 * Instant top broadcast progress ribbon.
 *
 * Starts at the exact moment a user clicks an internal link or triggers a route
 * transition so there is never an unresponsive pause before Next.js renders the
 * target route or its `loading.tsx` boundary.
 */
export function NavigationProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname ?? ""}?${searchParams?.toString() ?? ""}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const activeRef = useRef(false);
  const prevRouteRef = useRef(routeKey);
  const trickleRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (trickleRef.current !== null) {
      window.clearInterval(trickleRef.current);
      trickleRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const complete = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    setProgress(1);

    fadeTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      fadeTimerRef.current = window.setTimeout(() => {
        setProgress(0);
      }, 220);
    }, 140);
  }, [clearTimers]);

  const start = useCallback(() => {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setProgress(0.18);

    trickleRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 0.88) return prev;
        const step = prev < 0.45 ? 0.14 : prev < 0.7 ? 0.06 : 0.02;
        return Math.min(0.88, prev + step);
      });
    }, 260);

    // Guard against cancelled/aborted transitions ever leaving the bar stuck.
    safetyTimerRef.current = window.setTimeout(() => {
      complete();
    }, 10000);
  }, [clearTimers, complete]);

  // Finish cleanly as soon as the App Router commits the new pathname/query.
  useEffect(() => {
    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      complete();
    }
  }, [routeKey, complete]);

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (!isInternalNavigationAnchor(anchor)) return;

      start();
    };

    const onCustomStart = () => start();

    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener(NAV_START_EVENT, onCustomStart);

    return () => {
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener(NAV_START_EVENT, onCustomStart);
      clearTimers();
    };
  }, [start, clearTimers]);

  if (!visible && progress === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="dfpl-nav-progress-track"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        className="dfpl-nav-progress-fill"
        // i18n-exempt: CSS transform value.
        style={{ transform: `scaleX(${progress})` }}
      />
    </div>
  );
}
