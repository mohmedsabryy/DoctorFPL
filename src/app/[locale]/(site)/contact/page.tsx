import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContactPageView } from "@/components/legal/contact-page-view";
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
    title: dictionary.metadata.titles.contact,
    description: dictionary.metadata.descriptions.contact,
    alternates: alternatesFor("/contact", locale),
  };
}

export default async function ContactPage({ params }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return <ContactPageView locale={locale} />;
}
