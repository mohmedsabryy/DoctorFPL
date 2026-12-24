import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExclusiveCategoryHub } from "@/components/exclusive/exclusive-category-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  categoryFromSlug,
  type ExclusiveCategoryKey,
} from "@/lib/exclusive-teams-types";
import { getExclusiveCategoryBoard } from "@/server/services/exclusive-teams";

export const dynamic = "force-dynamic";

function resolveCategoryTitle(
  category: ExclusiveCategoryKey,
  locale: Locale
): { title: string; description: string } {
  const dict = getDictionary(locale);
  const copy = dict.exclusiveTeams;
  switch (category) {
    case "FOOTBALLERS":
      return {
        title: `${copy.categories.footballers} — ${copy.title} | ${dict.common.siteName}`,
        description: copy.categorySubtitles.footballers,
      };
    case "ALL_TIME":
      return {
        title: `${copy.categories.allTime} — ${copy.title} | ${dict.common.siteName}`,
        description: copy.categorySubtitles.allTime,
      };
    case "ARAB_CREATORS":
      return {
        title: `${copy.categories.arabCreators} — ${copy.title} | ${dict.common.siteName}`,
        description: copy.categorySubtitles.arabCreators,
      };
    case "FPL_CREATORS":
      return {
        title: `${copy.categories.fplCreators} — ${copy.title} | ${dict.common.siteName}`,
        description: copy.categorySubtitles.fplCreators,
      };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; category: string }>;
}): Promise<Metadata> {
  const { locale: raw, category: rawCat } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const category = categoryFromSlug(rawCat);
  if (!category) {
    const copy = getDictionary(locale).exclusiveTeams;
    return { title: copy.metaTitle };
  }
  return {
    ...resolveCategoryTitle(category, locale),
    alternates: alternatesFor(`/exclusive-teams/${rawCat}`, locale),
  };
}

async function ExclusiveCategoryStream({
  locale,
  category,
}: {
  locale: Locale;
  category: ExclusiveCategoryKey;
}) {
  const board = await getExclusiveCategoryBoard(category);
  return <ExclusiveCategoryHub initialLocale={locale} board={board} />;
}

export default async function ExclusiveCategoryPage({
  params,
}: {
  params: Promise<{ locale: string; category: string }>;
}) {
  const { locale: raw, category: rawCat } = await params;
  if (!isLocale(raw)) notFound();
  const category = categoryFromSlug(rawCat);
  if (!category) notFound();

  return (
    <Suspense fallback={<DoctorFplPageLoader />}>
      <ExclusiveCategoryStream locale={raw} category={category} />
    </Suspense>
  );
}
