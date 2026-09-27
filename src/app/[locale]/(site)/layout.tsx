import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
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
      {children}
    </SiteShell>
  );
}
