import type { ReactNode } from "react";
import { requireUser } from "@/lib/session";

/**
 * The auth guard for everything under /settings.
 *
 * It lives in the layout rather than the page because the page has a
 * `loading.tsx`, which wraps it in a Suspense boundary: a redirect thrown inside
 * a boundary fires AFTER the response has started streaming, so the status is
 * already sent as 200 and the redirect happens client-side. Verified - moving
 * the guard here restores the honest 307 for anonymous visitors.
 *
 * The page still calls requireUser() for the user object; React's cache()
 * collapses the two reads into one, so this costs nothing extra.
 */
export default async function SettingsLayout({
  children,
}: {
  children: ReactNode;
}) {
  await requireUser();

  return children;
}
