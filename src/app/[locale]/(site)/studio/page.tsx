import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { StudioHub } from "@/components/studio/studio-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { triggerPlayersBackgroundSync } from "@/server/services/players-sync";
import { getStudioBoardData } from "@/server/services/studio";

export const revalidate = 300;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.studio.metaTitle,
    description: dictionary.studio.metaDescription,
    alternates: alternatesFor("/studio", locale),
  };
}

async function StudioStreamedContent({ locale }: { locale: Locale }) {
  const dictionary = getDictionary(locale);
  const { data, stale } = await getStudioBoardData();

  if (stale) {
    after(async () => {
      await triggerPlayersBackgroundSync();
    });
  }

  if (!data || data.players.length === 0) {
    return (
      <div>
        <section className="bg-hero-arena border-b border-white/10 text-white">
          <Container className="py-4 md:py-5">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {dictionary.studio.title}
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

  return <StudioHub initialLocale={locale} board={data} />;
}

export default async function StudioPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) {
    notFound();
  }
  const dictionary = getDictionary(raw);

  return (
    <>
      <ToolJsonLd
        locale={raw}
        path="/studio"
        name={dictionary.studio.metaTitle}
        description={dictionary.studio.metaDescription}
        breadcrumbName={dictionary.nav.doctorStudio}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={raw} scene="studio" />}>
        <StudioStreamedContent locale={raw} />
      </Suspense>
    </>
  );
}
