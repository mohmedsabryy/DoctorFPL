import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  isLocale,
  localePath,
  type Locale,
} from "@/i18n/config";

const RETRY_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Read the session, with one retry.
 *
 * `cache()` collapses the duplicate read: the header and the page body both ask
 * for the session, and this makes that one database round trip instead of two.
 * It also narrows the window in which a cold connection can fail.
 *
 * Retrying ANY throw is a concession to better-auth rather than a preference.
 * Its session route catches every non-APIError and re-throws a generic
 * INTERNAL_SERVER_ERROR "Failed to get session", so the underlying
 * PrismaClientInitializationError / P1001 / P1002 / P1017 is NOT attached to the
 * error and cannot be inspected here. Retrying cannot mask anything either way:
 * the final attempt still throws.
 */
export const getSession = cache(async () => {
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt += 1) {
    try {
      return await auth.api.getSession({ headers: await headers() });
    } catch (error) {
      if (attempt === RETRY_ATTEMPTS) throw error;
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }
  return null;
});

/**
 * Where a locale-less caller should be sent.
 *
 * Falls back to the cookie, which is what the middleware writes. Deliberately
 * NOT used by pages: reading cookies makes a route dynamic, so a page must pass
 * the locale it already has from its route params.
 */
async function localeFromCookie(): Promise<Locale> {
  const remembered = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(remembered) ? remembered : DEFAULT_LOCALE;
}

/**
 * The auth guard for pages.
 *
 * `locale` is REQUIRED, and that is not ceremony: a page that omitted it would
 * have to read cookies to find out where to send an anonymous visitor, and
 * reading cookies in a page or layout opts the whole route out of static
 * rendering. Passing the route parameter keeps it free.
 *
 * Server actions call `getSession()` directly instead — they are dynamic by
 * nature, and they report failure rather than redirecting.
 */
export async function requireUser(locale: Locale, returnTo?: string) {
  const session = await getSession();
  if (!session) {
    const suffix = returnTo ? `?next=${encodeURIComponent(returnTo)}` : "";
    redirect(localePath(locale, `/signin${suffix}`));
  }
  return session.user;
}

/**
 * For actions: resolve the active locale from the calling page's Referer path
 * first, then fall back to `LOCALE_COOKIE` and `DEFAULT_LOCALE`.
 *
 * Checking `referer` first ensures immediate consistency after a client-side
 * language switch (even before `/api/locale` finishes setting the cookie) and
 * handles direct visits to `/en/...` before any cookie exists.
 */
export async function actionLocale(): Promise<Locale> {
  const referer = (await headers()).get("referer");
  if (referer) {
    try {
      const segment = new URL(referer).pathname.split("/")[1] ?? "";
      if (isLocale(segment)) return segment;
    } catch {
      // Malformed referer header; fall through to cookie lookup.
    }
  }
  return localeFromCookie();
}
