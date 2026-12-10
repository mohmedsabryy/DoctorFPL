import {
  SiteHeaderView,
  type HeaderUserSummary,
} from "@/components/site-header-view";
import type { Locale } from "@/i18n/config";
import { getSession } from "@/lib/session";
import {
  getSectionsPreviewData,
  type SectionsPreviewData,
} from "@/server/services/sections-preview";

/**
 * Broadcast SiteHeader:
 * - Mobile (`< lg`): Brand Lockup on start + compact `EN`/`عربي` pill + Avatar on end.
 * - Desktop (`lg+`): Sticky top bar with the 4 flagship pillars (`Home · Live Rank
 *   · Planner · Doctor Content`) + scroll-revealed `Sections` quick popover, paired
 *   with a non-sticky split-horizontal 6-card Broadcast Sections strip underneath.
 */
export async function SiteHeader({
  locale,
  variant = "full",
  userSummary: providedUserSummary,
  sectionsPreview: providedSectionsPreview,
}: {
  locale: Locale;
  variant?: "full" | "minimal";
  userSummary?: HeaderUserSummary | null;
  sectionsPreview?: SectionsPreviewData | null;
}) {
  const minimal = variant === "minimal";

  let userSummary: HeaderUserSummary | null = null;
  let sectionsPreview: SectionsPreviewData | null = null;

  if (!minimal) {
    const [resolvedSession, resolvedPreview] = await Promise.all([
      providedUserSummary === undefined ? getSession() : Promise.resolve(null),
      providedSectionsPreview === undefined
        ? getSectionsPreviewData()
        : Promise.resolve(providedSectionsPreview),
    ]);

    sectionsPreview = resolvedPreview;

    if (providedUserSummary !== undefined) {
      userSummary = providedUserSummary;
    } else if (resolvedSession) {
      const sessionRole =
        "role" in resolvedSession.user
          ? String((resolvedSession.user as { role?: unknown }).role ?? "")
          : "";
      userSummary = {
        name: resolvedSession.user.name,
        email: resolvedSession.user.email,
        image: resolvedSession.user.image ?? null,
        isStaff: sessionRole === "ADMIN" || sessionRole === "EDITOR",
      };
    }
  }

  return (
    <SiteHeaderView
      initialLocale={locale}
      minimal={minimal}
      userSummary={userSummary}
      sectionsPreview={sectionsPreview}
    />
  );
}
