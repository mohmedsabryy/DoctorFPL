import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";

/**
 * The outer chrome every route shares: header, growing middle, footer.
 *
 * `locale` is threaded through rather than read from a cookie or header, because
 * reading either would make every page dynamic. The locale is already a route
 * parameter, so passing it costs nothing and keeps static rendering intact.
 *
 * `minimal` is the auth variant — the wordmark only. Sign-in, sign-up and the
 * recovery pages are focused, single-task screens, and their visitors are
 * already where the header's buttons would send them. (Those pages also
 * redirect away when a session exists, so the account area is unreachable
 * there in both states.)
 */
export function SiteShell({
  locale,
  variant = "full",
  children,
}: {
  locale: Locale;
  variant?: "full" | "minimal";
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader locale={locale} variant={variant} />
      <div className="flex min-w-0 w-full flex-1 flex-col">{children}</div>
      <SiteFooter locale={locale} variant={variant} />
    </>
  );
}
