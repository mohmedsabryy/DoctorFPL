import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeView } from "@/components/home/home-view";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { alternatesFor } from "@/i18n/metadata";
import { prisma } from "@/lib/prisma";
import {
  buildHomeNavigationStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { getSession } from "@/lib/session";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import { loadHomepagePayload } from "@/server/services/homepage";

export const dynamic = "force-dynamic";

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { alternates: alternatesFor("/", locale) };
}

async function HomeStreamedContent({ locale }: { locale: Locale }) {
  const [session, payload] = await Promise.all([
    getSession().catch(() => null),
    loadHomepagePayload(),
  ]);

  let linkedManagerId: number | null = null;
  if (session?.user?.id) {
    const rawFromSession =
      "fplManagerId" in session.user &&
      typeof session.user.fplManagerId === "number"
        ? session.user.fplManagerId
        : null;
    if (rawFromSession) {
      linkedManagerId = rawFromSession;
    } else {
      const dbUser = await prisma.user
        .findUnique({
          where: { id: session.user.id },
          select: { fplManagerId: true },
        })
        .catch(() => null);
      linkedManagerId = dbUser?.fplManagerId ?? null;
    }
  }

  return (
    <HomeView
      initialLocale={locale}
      payload={payload}
      initialManagerId={linkedManagerId}
    />
  );
}

export default async function HomePage({ params }: LocaleParams) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const navStructuredData = serializeJsonLd(
    buildHomeNavigationStructuredData(locale, resolvePublicSiteBaseUrl())
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: navStructuredData }}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="home" />}>
        <HomeStreamedContent locale={locale} />
      </Suspense>
    </>
  );
}
