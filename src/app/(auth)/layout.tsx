import type { ReactNode } from "react";
import { SiteShell } from "@/components/site-shell";

/**
 * Auth routes share a stripped header — wordmark only, no account actions.
 * See `SiteShell` for the reasoning.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <SiteShell variant="minimal">{children}</SiteShell>;
}
