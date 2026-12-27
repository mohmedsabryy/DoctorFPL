"use client";

import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";

/**
 * Canonical client-side persistence for a guest's remembered FPL Team ID.
 * Shared across Homepage, Live Rank, Team Planner, Ask Doctor, Price Changes,
 * Injuries, and Fixtures so entering an FPL ID anywhere works everywhere
 * without requiring sign-in.
 */
export const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
export const HERO_MANAGER_META_KEY = "doctorfpl:home:managerMeta";
const LEGACY_PRICE_MANAGER_KEY = "dfpl:price-manager-id:v1";
const LEGACY_INJURIES_MANAGER_KEY = "dfpl:injuries-manager-id:v1";
const LIVE_MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function parseNumericId(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return isValidManagerId(n) ? n : null;
}

function readCookieManagerId(): number | null {
  if (typeof document === "undefined") return null;
  const prefix = `${LIVE_MANAGER_COOKIE}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const val = decodeURIComponent(trimmed.slice(prefix.length));
    const parsed = parseNumericId(val);
    if (parsed !== null) return parsed;
  }
  return null;
}

/**
 * Reads the remembered guest FPL Team ID from the canonical localStorage key,
 * falling back to the shared site-wide cookie and legacy per-page keys.
 */
export function readGuestManagerId(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const primary = parseNumericId(
      window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY)
    );
    if (primary !== null) return primary;
  } catch {
    // Ignore storage read errors.
  }

  const fromCookie = readCookieManagerId();
  if (fromCookie !== null) return fromCookie;

  try {
    for (const legacyKey of [
      LEGACY_PRICE_MANAGER_KEY,
      LEGACY_INJURIES_MANAGER_KEY,
    ]) {
      const legacy = parseNumericId(window.localStorage.getItem(legacyKey));
      if (legacy !== null) return legacy;
    }
  } catch {
    // Ignore storage read errors.
  }

  return null;
}

/**
 * Persists a valid guest FPL Team ID into both the canonical localStorage key
 * and the 1-year site-wide cookie so SSR and client pages stay in sync.
 */
export function persistGuestManagerId(
  id: number,
  teamName?: string | null
): void {
  if (typeof window === "undefined" || !isValidManagerId(id)) return;
  try {
    window.localStorage.setItem(GUEST_MANAGER_STORAGE_KEY, String(id));
    if (teamName !== undefined) {
      window.localStorage.setItem(
        HERO_MANAGER_META_KEY,
        JSON.stringify({ id, teamName: teamName?.trim() || null })
      );
    } else {
      const rawMeta = window.localStorage.getItem(HERO_MANAGER_META_KEY);
      if (rawMeta) {
        try {
          const parsed = JSON.parse(rawMeta) as { id?: unknown };
          if (parsed.id !== id) {
            window.localStorage.removeItem(HERO_MANAGER_META_KEY);
          }
        } catch {
          window.localStorage.removeItem(HERO_MANAGER_META_KEY);
        }
      }
    }
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // i18n-exempt: HTTP browser cookie attribute header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=${id}; Path=/; Max-Age=${LIVE_MANAGER_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Ignore restricted storage/cookie contexts.
  }
}

/**
 * Clears the remembered guest FPL Team ID across canonical storage, legacy
 * per-page keys, and the shared site-wide cookie.
 */
export function clearGuestManagerId(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_MANAGER_STORAGE_KEY);
    window.localStorage.removeItem(HERO_MANAGER_META_KEY);
    window.localStorage.removeItem(LEGACY_PRICE_MANAGER_KEY);
    window.localStorage.removeItem(LEGACY_INJURIES_MANAGER_KEY);
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // i18n-exempt: HTTP browser cookie expiry header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  } catch {
    // Ignore restricted storage/cookie contexts.
  }
}
