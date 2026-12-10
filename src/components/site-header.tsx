import {
  SiteHeaderView,
  type HeaderUserSummary,
} from "@/components/site-header-view";
import type { Locale } from "@/i18n/config";
import { getSession } from "@/lib/session";

/**
 * Clean Single-Row SiteHeader (`PremierLeague.com` / `The Athletic` pattern):
 * - Zero secondary sub-bars, zero decorative nav icons, zero clutter.
 * - Mobile (`< lg`): Brand Lockup on start + compact `EN`/`عربي` pill + circular Avatar on end.
 * - Desktop (`lg+`): Brand Lockup + pure typographic links + compact Language & Account.
 */
export async function SiteHeader({
  locale,
  variant = "full",
}: {
  locale: Locale;
  variant?: "full" | "minimal";
}) {
  const minimal = variant === "minimal";
  const session = minimal ? null : await getSession();

  const sessionRole =
    session && "role" in session.user
      ? String((session.user as { role?: unknown }).role ?? "")
      : "";
  const isStaff = sessionRole === "ADMIN" || sessionRole === "EDITOR";

  const userSummary: HeaderUserSummary | null = session
    ? {
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
        isStaff,
      }
    : null;

  return (
    <SiteHeaderView
      initialLocale={locale}
      minimal={minimal}
      userSummary={userSummary}
    />
  );
}
