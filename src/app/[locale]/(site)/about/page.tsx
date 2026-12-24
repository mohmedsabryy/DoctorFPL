import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AboutPageView } from "@/components/legal/about-page-view";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.metadata.titles.about,
    description: dictionary.metadata.descriptions.about,
    alternates: alternatesFor("/about", locale),
  };
}

export default async function AboutPage({ params }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return <AboutPageView locale={locale} />;
}
