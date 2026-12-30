import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LineupsHub } from "@/components/lineups/lineups-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getPublicLineupsByGw } from "@/server/services/lineups";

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
  const copy = getDictionary(locale).lineups;

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/lineups", locale),
  };
}

async function LineupsStreamed({
  locale,
  clubShort,
}: {
  locale: Locale;
  clubShort: string | null;
}) {
  const data = await getPublicLineupsByGw();
  return (
    <LineupsHub
      locale={locale}
      data={data}
      initialClubShort={clubShort}
    />
  );
}

export default async function PredictedLineupsPage({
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
        path="/lineups"
        name={dictionary.lineups.metaTitle}
        description={dictionary.lineups.metaDescription}
        breadcrumbName={dictionary.nav.predictedLineups}
      />
      <Suspense
        fallback={<DoctorFplPageLoader locale={locale} scene="lineups" />}
      >
        <LineupsStreamed locale={locale} clubShort={clubShort} />
      </Suspense>
    </>
  );
}
