import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { isLocale } from "@/i18n/config";

/**
 * Auth routes share a stripped header — wordmark only, no account actions.
 * See `SiteShell` for the reasoning.
 */
export default async function AuthLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <SiteShell locale={locale} variant="minimal">
      {children}
    </SiteShell>
  );
}
