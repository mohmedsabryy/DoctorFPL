import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NewsHub } from "@/components/news/news-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getPublicEditorialFeed } from "@/server/services/content";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).news;

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/news", locale),
  };
}

async function DoctorContentStreamed({ locale }: { locale: Locale }) {
  const items = await getPublicEditorialFeed();
  return <NewsHub locale={locale} items={items} />;
}

export default async function DoctorContentPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  return (
    <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="news" />}>
      <DoctorContentStreamed locale={locale} />
    </Suspense>
  );
}
