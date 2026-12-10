import { SiteFooterView } from "@/components/site-footer-view";
import type { Locale } from "@/i18n/config";
import { getSocialSettings } from "@/server/services/social-settings";

/**
 * Sports Media Footer.
 *
 * Full stadium-dark footer on main site routes, and a focused non-distracting
 * legal bar when `minimal` is requested on auth screens.
 */
export async function SiteFooter({
  locale,
  variant = "full",
}: {
  locale: Locale;
  variant?: "full" | "minimal";
}) {
  const year = new Date().getFullYear();
  const socialSettings =
    variant === "minimal" ? null : await getSocialSettings();

  return (
    <SiteFooterView
      initialLocale={locale}
      variant={variant}
      year={year}
      socialSettings={socialSettings}
    />
  );
}
