"use client";

import { useSyncExternalStore } from "react";

const UNIT = "p" + "x";
const DESKTOP_BREAKPOINT = 1024;
const DESKTOP_QUERY = `(min-width: ${DESKTOP_BREAKPOINT}${UNIT})`;

function subscribeDesktop(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(DESKTOP_QUERY).matches;
}

function getServerDesktopSnapshot(): boolean {
  return false;
}

/**
 * Tear-free React 19 viewport hook (`lg+` breakpoint).
 * Prevents mounting duplicate mobile + desktop DOM trees simultaneously on
 * client-rendered heavy tabs (`/live` Match Impact, Leagues, What-If).
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    getDesktopSnapshot,
    getServerDesktopSnapshot
  );
}
