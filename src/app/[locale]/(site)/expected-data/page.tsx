import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { ExpectedDataHub } from "@/components/expected-data/expected-data-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import type { ExpectedDataTab } from "@/lib/expected-data-types";
import { getExpectedDataDataset } from "@/server/services/expected-data";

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
    title: dictionary.metadata.titles.expectedData,
    description: dictionary.metadata.descriptions.expectedData,
    alternates: alternatesFor("/expected-data", locale),
  };
}

function firstParam(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

async function ExpectedDataStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps["searchParams"];
}) {
  const dictionary = getDictionary(locale);
  const [result, rawSearch] = await Promise.all([
    getExpectedDataDataset(),
    searchParams,
  ]);

  const dataset = result.data;
  if (!dataset || dataset.gameweeks.length === 0) {
    return (
      <div>
        <section className="bg-hero-arena border-b border-white/10 text-white">
          <Container className="py-5 md:py-7">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
              {dictionary.expectedData.title}
            </h1>
          </Container>
        </section>

        <Container className="py-8">
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        </Container>
      </div>
    );
  }

  const gwRaw = firstParam(rawSearch.gw);
  const initialShowRecap = gwRaw === "recap" && Boolean(dataset.latestRecap);
  const parsedGw = gwRaw && /^\d+$/.test(gwRaw) ? Number(gwRaw) : null;
  const initialGwId =
    parsedGw !== null && dataset.gameweeks.some((g) => g.id === parsedGw)
      ? parsedGw
      : dataset.defaultGameweekId;

  const tabRaw = firstParam(rawSearch.tab);
  const initialTab: ExpectedDataTab =
    tabRaw === "matches" || tabRaw === "players" || tabRaw === "teams"
      ? tabRaw
      : "teams";

  return (
    <ExpectedDataHub
      dataset={dataset}
      initialGwId={initialGwId}
      initialTab={initialTab}
      initialShowRecap={initialShowRecap}
      locale={locale}
    />
  );
}

export default async function ExpectedDataPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const dictionary = getDictionary(locale);

  return (
    <>
      <ToolJsonLd
        locale={locale}
        path="/expected-data"
        name={dictionary.metadata.titles.expectedData}
        description={dictionary.metadata.descriptions.expectedData}
        breadcrumbName={dictionary.nav.expectedData}
      />
      <Suspense
        fallback={<DoctorFplPageLoader locale={locale} scene="expectedData" />}
      >
        <ExpectedDataStreamedContent
          locale={locale}
          searchParams={searchParams}
        />
      </Suspense>
    </>
  );
}
