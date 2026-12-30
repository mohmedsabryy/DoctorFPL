import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PressConferencesHub } from "@/components/news/press-conferences-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getPublicPressConferences } from "@/server/services/press-conferences";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ club?: string }>;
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

async function PressConferencesStreamed({
  locale,
  clubShort,
}: {
  locale: Locale;
  clubShort: string | null;
}) {
  const data = await getPublicPressConferences();
  return (
    <PressConferencesHub
      locale={locale}
      data={data}
      initialClubShort={clubShort}
    />
  );
}

export default async function PressConferencesPage({
  params,
  searchParams,
}: PageProps) {
  const [{ locale: raw }, sp] = await Promise.all([params, searchParams]);
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const dictionary = getDictionary(locale);

  const clubShort = sp.club?.trim() || null;

  return (
    <>
      <ToolJsonLd
        locale={locale}
        path="/press-conferences"
        name={dictionary.pressConferences.metaTitle}
        description={dictionary.pressConferences.metaDescription}
        breadcrumbName={dictionary.nav.pressConferences}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="press" />}>
        <PressConferencesStreamed locale={locale} clubShort={clubShort} />
      </Suspense>
    </>
  );
}
