import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExclusiveCategoryHub } from "@/components/exclusive/exclusive-category-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getExclusiveCategoryBoard } from "@/server/services/exclusive-teams";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).exclusiveTeams;
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/exclusive-teams", locale),
  };
}

async function ExclusiveDefaultStream({ locale }: { locale: Locale }) {
  const board = await getExclusiveCategoryBoard("FOOTBALLERS");
  return <ExclusiveCategoryHub initialLocale={locale} board={board} />;
}

export default async function ExclusiveTeamsIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  return (
    <Suspense fallback={<DoctorFplPageLoader />}>
      <ExclusiveDefaultStream locale={raw} />
    </Suspense>
  );
}
