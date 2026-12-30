import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { FdrHub } from "@/components/fdr/fdr-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  parseFdrQuery,
  resolveUpcomingOpenGameweekId,
} from "@/lib/fdr-model";
import { getFdrDataset } from "@/server/services/fdr";
import { syncGameweekFlagsInBackground } from "@/server/services/live-matchday";

export const revalidate = 300;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.metadata.titles.fdr,
    description: dictionary.metadata.descriptions.fdr,
    alternates: alternatesFor("/fdr", locale),
  };
}

async function FdrStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps["searchParams"];
}) {
  const dictionary = getDictionary(locale);
  const [datasetResult, rawSearch] = await Promise.all([
    getFdrDataset(),
    searchParams,
  ]);

  if (datasetResult.meta.stale) {
    after(async () => {
      await syncGameweekFlagsInBackground();
    });
  }

  const dataset = datasetResult.data;
  const unavailable =
    dataset === null ||
    datasetResult.meta.source === "none" ||
    dataset.teams.length === 0 ||
    dataset.gameweeks.length === 0;

  if (unavailable) {
    return (
      <div>
        <section className="bg-hero-arena border-b border-white/10 text-white">
          <Container className="py-4 md:py-6">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
              {dictionary.fdr.title}
            </h1>
          </Container>
        </section>

        <Container className="py-6 md:py-8">
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        </Container>
      </div>
    );
  }

  const defaultOpenGwId = resolveUpcomingOpenGameweekId(dataset.gameweeks);
  const initialQuery = parseFdrQuery(
    rawSearch,
    dataset.gameweeks,
    defaultOpenGwId,
    dataset.teams
  );

  return (
    <FdrHub
      dataset={dataset}
      initialQuery={initialQuery}
      defaultOpenGwId={defaultOpenGwId}
      locale={locale}
    />
  );
}

export default async function FdrPage({ params, searchParams }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const dictionary = getDictionary(locale);

  return (
    <>
      <ToolJsonLd
        locale={locale}
        path="/fdr"
        name={dictionary.metadata.titles.fdr}
        description={dictionary.metadata.descriptions.fdr}
        breadcrumbName={dictionary.nav.fdrCard}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="fdr" />}>
        <FdrStreamedContent locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
