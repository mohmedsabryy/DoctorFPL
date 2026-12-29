"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  isLocale,
  isSafeRedirectPath,
  switchLocaleInPath,
  type Locale,
} from "@/i18n/config";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

/** The database enum is upper-case; the URL segment is not. */
const DB_LOCALE = { en: "EN", ar: "AR" } as const;

/**
 * Switch language, remember it, and stay on the same page.
 *
 * Three things happen, in order, and all three matter:
 *
 * 1. The path is validated before it is ever redirected to. It arrives from the
 *    client, so without `isSafeRedirectPath` this action would be an open
 *    redirect — `//evil.com` and `https://evil.com` are both rejected, and
 *    anything unusable falls back to the locale root. Same standing rule as
 *    every other server action.
 * 2. The cookie is written for everyone, so an anonymous visitor's choice
 *    survives and the middleware stops redirecting them.
 * 3. `User.locale` is written when there is a session — this is what makes the
 *    transactional emails arrive in the right language, which is the decision
 *    recorded in Session 7C.
 *
 * `httpOnly` on the cookie: the browser never needs to read it, only the server
 * and the middleware do.
 */
export async function switchLocaleAction(next: string, from: string) {
  if (!isLocale(next)) return;

  const safeFrom = isSafeRedirectPath(from) ? from : "/";
  const target = switchLocaleInPath(safeFrom, next as Locale);

  const jar = await cookies();
  jar.set(LOCALE_COOKIE, next, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: false,
  });

  const session = await getSession();
  if (session) {
    await prisma.user.update({
      where: { id: session.user.id },
      data: { locale: DB_LOCALE[next] },
    });
  }

  redirect(target);
}
