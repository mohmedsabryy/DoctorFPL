import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GwQuirksHub } from "@/components/gw-quirks/gw-quirks-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  isGwQuirkCategoryKey,
  type GwQuirkCategoryKey,
} from "@/lib/gw-quirks-types";
import { loadGwQuirksPagePayload } from "@/server/services/gw-quirks";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string; tab?: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.gwQuirks.metaTitle,
    description: dictionary.gwQuirks.metaDescription,
    alternates: alternatesFor("/gw-quirks", locale),
    openGraph: {
      title: dictionary.gwQuirks.metaTitle,
      description: dictionary.gwQuirks.metaDescription,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: dictionary.gwQuirks.metaTitle,
      description: dictionary.gwQuirks.metaDescription,
    },
  };
}

async function GwQuirksStreamedContent({
  locale,
  gameweekId,
  initialTab,
}: {
  locale: Locale;
  gameweekId: number | null;
  initialTab: GwQuirkCategoryKey;
}) {
  const initialPayload = await loadGwQuirksPagePayload(gameweekId);
  return (
    <GwQuirksHub
      initialLocale={locale}
      initialPayload={initialPayload}
      initialTab={initialTab}
    />
  );
}

export default async function GwQuirksPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const resolvedSearch = await searchParams;
  let gameweekId: number | null = null;
  if (resolvedSearch.gw) {
    const parsed = Number.parseInt(resolvedSearch.gw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 38) {
      gameweekId = parsed;
    }
  }
  const initialTab: GwQuirkCategoryKey = isGwQuirkCategoryKey(
    resolvedSearch.tab
  )
    ? resolvedSearch.tab
    : "worst_team";

  const dictionary = getDictionary(raw);

  return (
    <>
      <ToolJsonLd
        locale={raw}
        path="/gw-quirks"
        name={dictionary.gwQuirks.title}
        description={dictionary.gwQuirks.metaDescription}
        breadcrumbName={dictionary.gwQuirks.title}
      />
      <Suspense fallback={<DoctorFplPageLoader scene="gwQuirks" />}>
        <GwQuirksStreamedContent
          locale={raw}
          gameweekId={gameweekId}
          initialTab={initialTab}
        />
      </Suspense>
    </>
  );
}
