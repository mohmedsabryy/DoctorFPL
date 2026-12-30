import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ExclusiveStarDetail } from "@/components/exclusive/exclusive-star-detail";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  categoryFromSlug,
  type ExclusiveCategoryKey,
} from "@/lib/exclusive-teams-types";
import {
  buildExclusiveStarStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import { getExclusiveStarDetail } from "@/server/services/exclusive-teams";

export const dynamic = "force-dynamic";

function resolveCategoryLabel(
  category: ExclusiveCategoryKey,
  copy: ReturnType<typeof getDictionary>["exclusiveTeams"]
): string {
  switch (category) {
    case "FOOTBALLERS":
      return copy.categories.footballers;
    case "ALL_TIME":
      return copy.categories.allTime;
    case "ARAB_CREATORS":
      return copy.categories.arabCreators;
    case "FPL_CREATORS":
      return copy.categories.fplCreators;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; category: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  const copy = dict.exclusiveTeams;

  const detail = await getExclusiveStarDetail(slug);
  if (!detail) {
    return { title: copy.metaTitle };
  }

  const starName = locale === "ar" ? detail.star.nameAr : detail.star.nameEn;
  const starBio = locale === "ar" ? detail.star.bioAr : detail.star.bioEn;
  const description =
    starBio && starBio.trim().length > 20
      ? `${starBio.trim()} — ${format(copy.starMetaDescription, { name: starName })}`
      : format(copy.starMetaDescription, { name: starName });

  return {
    title: format(copy.starMetaTitle, { name: starName }),
    description,
    alternates: alternatesFor(
      `/exclusive-teams/${detail.star.categorySlug}/${detail.star.slug}`,
      locale
    ),
  };
}

async function ExclusiveStarStream({
  locale,
  categorySlug,
  slug,
  requestedGw,
}: {
  locale: Locale;
  categorySlug: string;
  slug: string;
  requestedGw: number | null;
}) {
  const detail = await getExclusiveStarDetail(slug, requestedGw);
  if (!detail) notFound();

  // Keep canonical category slug aligned if a star moved categories in Admin
  if (detail.star.categorySlug !== categorySlug) {
    redirect(
      localePath(
        locale,
        `/exclusive-teams/${detail.star.categorySlug}/${detail.star.slug}`
      )
    );
  }

  const dict = getDictionary(locale);
  const starName = locale === "ar" ? detail.star.nameAr : detail.star.nameEn;
  const starBio = locale === "ar" ? detail.star.bioAr : detail.star.bioEn;
  const jsonLd = serializeJsonLd(
    buildExclusiveStarStructuredData({
      locale,
      baseUrl: resolvePublicSiteBaseUrl(),
      categorySlug: detail.star.categorySlug,
      categoryLabel: resolveCategoryLabel(
        detail.star.category,
        dict.exclusiveTeams
      ),
      starSlug: detail.star.slug,
      starName,
      description:
        starBio ?? format(dict.exclusiveTeams.starMetaDescription, { name: starName }),
      photoUrl: detail.star.photoUrl,
    })
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <ExclusiveStarDetail initialLocale={locale} detail={detail} />
    </>
  );
}

export default async function ExclusiveStarPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; category: string; slug: string }>;
  searchParams: Promise<{ gw?: string }>;
}) {
  const [{ locale: raw, category: rawCat, slug }, sp] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!isLocale(raw)) notFound();
  if (!categoryFromSlug(rawCat)) notFound();

  const parsedGw = sp.gw ? Number.parseInt(sp.gw, 10) : NaN;
  const requestedGw =
    Number.isInteger(parsedGw) && parsedGw >= 1 && parsedGw <= 38
      ? parsedGw
      : null;

  return (
    <Suspense fallback={<DoctorFplPageLoader />}>
      <ExclusiveStarStream
        locale={raw}
        categorySlug={rawCat}
        slug={slug}
        requestedGw={requestedGw}
      />
    </Suspense>
  );
}
