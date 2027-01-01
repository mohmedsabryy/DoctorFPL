"use client";

export type AnalyticsEventName =
  | "live_rank_search"
  | "live_rank_export_png"
  | "exclusive_export_png"
  | "quirks_export_png"
  | "studio_export_png"
  | "planner_import_team"
  | "planner_doctor_suggest"
  | "ask_doctor_submit"
  | "price_changes_squad_check";

export type AnalyticsEventData = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track: (
        eventName: string,
        eventData?: Record<string, string | number | boolean>
      ) => void;
    };
    gtag?: (
      command: string,
      eventName: string,
      params?: Record<string, string | number | boolean>
    ) => void;
  }
}

/**
 * Lightweight, zero-throw custom event tracker for first-party Umami (and GA4
 * when loaded). Strictly no-op on SSR or when analytics scripts are absent,
 * and never transmits personal identifiers (emails, manager names, etc.).
 */
export function trackEvent(
  eventName: AnalyticsEventName,
  data?: AnalyticsEventData
): void {
  if (typeof window === "undefined") return;

  try {
    if (typeof window.umami?.track === "function") {
      if (data && Object.keys(data).length > 0) {
        window.umami.track(eventName, data);
      } else {
        window.umami.track(eventName);
      }
    }
  } catch {
    // Non-fatal: analytics must never disrupt user flows
  }

  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", eventName, data);
    }
  } catch {
    // Non-fatal
  }
}
