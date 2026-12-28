"use client";

import { ErrorState } from "@/components/error-state";

/**
 * Root error boundary — the one that actually catches the failure this exists
 * for.
 *
 * The session is read in `SiteShell` via `SiteHeader`, which lives in the GROUP
 * layouts. A Next error boundary catches errors in the segments BELOW it, not in
 * the layout that renders it, so an error thrown while rendering the header
 * escapes `(site)/error.tsx` and lands here. Verified by breaking the database:
 * without this file the request still returned a raw 500.
 *
 * The group-level boundaries are kept as well: an error raised inside a page
 * body (for example a query failing after the session read succeeded) is caught
 * there, where the header and footer still render.
 *
 * No chrome here by design — the root layout is html/body/fonts only, so there
 * is no shell to draw. The surface carries its own way back.
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      digest={error.digest}
      errorMessage={error.message}
      onRetry={reset}
    />
  );
}
