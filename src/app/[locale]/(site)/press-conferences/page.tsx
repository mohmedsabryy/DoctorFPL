import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PressConferencesHub } from "@/components/news/press-conferences-hub";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getPublicPressConferencesFeed } from "@/server/services/content";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).pressConferences;

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/press-conferences", locale),
  };
}

export default async function PressConferencesPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const items = await getPublicPressConferencesFeed();

  return <PressConferencesHub locale={locale} items={items} />;
}
