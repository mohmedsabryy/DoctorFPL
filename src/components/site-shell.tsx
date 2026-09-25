import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

/**
 * The outer chrome every route shares: header, growing middle, footer.
 *
 * `minimal` is the auth variant — the wordmark only. Sign-in, sign-up and the
 * recovery pages are focused, single-task screens, and their visitors are
 * already where the header's buttons would send them. (Those pages also
 * redirect away when a session exists, so the account area is unreachable
 * there in both states.)
 */
export function SiteShell({
  variant = "full",
  children,
}: {
  variant?: "full" | "minimal";
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader variant={variant} />
      <div className="flex flex-1 flex-col">{children}</div>
      <SiteFooter />
    </>
  );
}
