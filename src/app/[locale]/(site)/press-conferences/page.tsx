import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PressConferencesHub } from "@/components/news/press-conferences-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getPublicPressConferencesByGw } from "@/server/services/press-conferences";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string; club?: string }>;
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
  requestedGw,
  clubShort,
}: {
  locale: Locale;
  requestedGw: number | null;
  clubShort: string | null;
}) {
  const data = await getPublicPressConferencesByGw(requestedGw);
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

  const parsedGw = sp.gw ? Number.parseInt(sp.gw, 10) : null;
  const requestedGw =
    parsedGw && Number.isInteger(parsedGw) && parsedGw >= 1 ? parsedGw : null;
  const clubShort = sp.club?.trim() || null;

  return (
    <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="press" />}>
      <PressConferencesStreamed
        locale={locale}
        requestedGw={requestedGw}
        clubShort={clubShort}
      />
    </Suspense>
  );
}
