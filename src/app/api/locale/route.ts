import { after, NextResponse, type NextRequest } from "next/server";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  isLocale,
  type Locale,
} from "@/i18n/config";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const DB_LOCALE: Record<Locale, "EN" | "AR"> = {
  en: "EN",
  ar: "AR",
};

/**
 * Non-blocking locale persistence endpoint.
 *
 * Unlike a Server Action, setting `LOCALE_COOKIE` inside a Route Handler does
 * NOT trigger Next.js's `x-action-revalidated` router-cache purge, allowing the
 * client to swap `/ar/...` <-> `/en/...` instantaneously from prefetched RSC
 * payloads while `after()` syncs `User.locale` in PostgreSQL off the critical path.
 */
export async function POST(request: NextRequest) {
  let rawLocale: unknown = null;
  try {
    const body = (await request.json()) as { locale?: unknown };
    rawLocale = body?.locale;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  if (!isLocale(rawLocale)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const nextLocale: Locale = rawLocale;
  const requestHeaders = new Headers(request.headers);

  const response = NextResponse.json({ ok: true });
  response.cookies.set(LOCALE_COOKIE, nextLocale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: false,
  });

  after(async () => {
    try {
      const session = await auth.api.getSession({ headers: requestHeaders });
      if (session?.user?.id) {
        await prisma.user.update({
          where: { id: session.user.id },
          data: { locale: DB_LOCALE[nextLocale] },
        });
      }
    } catch {
      // Cookie is already persisted; ignore transient DB errors in background sync.
    }
  });

  return response;
}
