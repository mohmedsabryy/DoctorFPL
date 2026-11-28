import type { ReactNode } from "react";
import { MobileBottomNav } from "@/components/mobile-nav";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { getSession } from "@/lib/session";

/**
 * The outer chrome every route shares: header, growing middle, footer, and
 * FotMob-grade mobile bottom navigation on full site routes.
 */
export async function SiteShell({
  locale,
  variant = "full",
  children,
}: {
  locale: Locale;
  variant?: "full" | "minimal";
  children: ReactNode;
}) {
  const session = variant === "minimal" ? null : await getSession();
  const userSummary = session
    ? {
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
      }
    : null;

  return (
    <>
      <SiteHeader locale={locale} variant={variant} />
      <div className="flex min-w-0 w-full flex-1 flex-col">{children}</div>
      <SiteFooter locale={locale} variant={variant} />
      {variant === "minimal" ? null : <MobileBottomNav user={userSummary} />}
    </>
  );
}
