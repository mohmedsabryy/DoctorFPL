"use client";

import { useEffect } from "react";

const REPORT_ENDPOINT = "/api/monitoring/report";
const MAX_REPORTS_PER_SESSION = 5;

const IGNORED_RE =
  /^(?:Script error\.?|ResizeObserver loop(?: completed with undelivered notifications| limit exceeded)\.?|AbortError|Load failed|cancelled)$/i;

const sentSignatures = new Set<string>();
let reportsSentCount = 0;

export type ClientErrorReport = {
  name?: string;
  message: string;
  stack?: string;
  source: "window_error" | "unhandled_rejection" | "react_error_boundary";
  digest?: string;
  locale?: string;
};

/**
 * Reports a real client-side JS/React error to our same-origin Sentry relay
 * using `sendBeacon` (non-blocking, adblocker-proof, deduplicated per tab).
 */
export function reportClientError(report: ClientErrorReport): void {
  if (typeof window === "undefined") return;
  if (process.env.NODE_ENV !== "production") return;
  if (reportsSentCount >= MAX_REPORTS_PER_SESSION) return;

  if (
    report.digest &&
    (report.digest.startsWith("NEXT_REDIRECT") ||
      report.digest.startsWith("NEXT_NOT_FOUND"))
  ) {
    return;
  }

  const message = (report.message || "").trim().slice(0, 800);
  if (!message || IGNORED_RE.test(message)) return;

  const signature = `${report.source}:${report.name || "Error"}:${message.slice(0, 140)}`;
  if (sentSignatures.has(signature)) return;
  sentSignatures.add(signature);
  reportsSentCount += 1;

  const payload = JSON.stringify({
    name: (report.name || "Error").slice(0, 100),
    message,
    stack: report.stack ? report.stack.slice(0, 5000) : undefined,
    url: window.location.href.slice(0, 400),
    source: report.source,
    digest: report.digest,
    locale: report.locale || document.documentElement.lang || undefined,
  });

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon(REPORT_ENDPOINT, blob)) return;
    }
    void fetch(REPORT_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Never cascade errors
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Zero-UI production client error listener mounted once in root layout.
 * Captures uncaught browser exceptions and unhandled promise rejections
 * across all mobile & desktop visitors and relays them to Sentry.
 */
function extractErrorDigest(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const candidate = (err as Record<string, unknown>).digest;
  return typeof candidate === "string" ? candidate : undefined;
}

export function SentryClientMonitor() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;

    const handleError = (event: ErrorEvent) => {
      // Ignore third-party cross-origin script noise without stack info
      if (
        event.filename &&
        !event.filename.startsWith(window.location.origin)
      ) {
        return;
      }
      const err = event.error instanceof Error ? event.error : null;
      const digest = extractErrorDigest(err ?? event.error);
      reportClientError({
        name: err?.name || "WindowError",
        // i18n-exempt: internal Sentry telemetry fallback, never rendered.
        message: err?.message || event.message || "uncaught_window_error",
        stack: err?.stack,
        source: "window_error",
        digest,
      });
    };

    const handleRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      if (reason instanceof Error) {
        if (reason.name === "AbortError") return;
        const digest = extractErrorDigest(reason);
        reportClientError({
          name: reason.name || "UnhandledRejection",
          // i18n-exempt: internal Sentry telemetry fallback, never rendered.
          message: reason.message || "unhandled_promise_rejection",
          stack: reason.stack,
          source: "unhandled_rejection",
          digest,
        });
      } else if (typeof reason === "string" && reason.trim()) {
        reportClientError({
          name: "UnhandledRejection",
          message: reason,
          source: "unhandled_rejection",
        });
      }
    };

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleRejection);
    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleRejection);
    };
  }, []);

  return null;
}
