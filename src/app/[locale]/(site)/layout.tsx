import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { CloudflareAnalytics } from "@/components/cloudflare-analytics";
import { GoogleAnalytics } from "@/components/google-analytics";
import { SiteShell } from "@/components/site-shell";
import { UmamiAnalytics } from "@/components/umami-analytics";
import { isLocale } from "@/i18n/config";

export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <SiteShell locale={locale} variant="full">
      <GoogleAnalytics />
      <CloudflareAnalytics />
      <UmamiAnalytics />
      {children}
    </SiteShell>
  );
}
