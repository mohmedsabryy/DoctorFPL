import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { InjuriesHub } from "@/components/injuries/injuries-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import {
  loadInjuriesBoard,
  loadManagerInjurySquad,
  triggerBackgroundInjuriesRefresh,
} from "@/server/services/injuries";

export const dynamic = "force-dynamic";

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
    title: dictionary.injuries.metaTitle,
    description: dictionary.injuries.metaDescription,
    alternates: alternatesFor("/injuries", locale),
    openGraph: {
      title: dictionary.injuries.metaTitle,
      description: dictionary.injuries.metaDescription,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: dictionary.injuries.metaTitle,
      description: dictionary.injuries.metaDescription,
    },
  };
}

async function resolveLinkedManagerId(userId: string): Promise<number | null> {
  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { fplManagerId: true },
  });
  return dbUser?.fplManagerId ?? null;
}

async function InjuriesStreamedContent({ locale }: { locale: Locale }) {
  const [{ board, needsRefresh }, session] = await Promise.all([
    loadInjuriesBoard(),
    getSession(),
  ]);

  if (needsRefresh) {
    after(async () => {
      await triggerBackgroundInjuriesRefresh();
    });
  }

  let initialSquad = null;
  const userId = session?.user?.id ?? null;
  if (userId) {
    const linkedId = await resolveLinkedManagerId(userId);
    if (linkedId !== null) {
      const res = await loadManagerInjurySquad(linkedId, board.players, {
        activeGw: board.activeGw,
      });
      if (res.ok) {
        initialSquad = res.squad;
      }
    }
  }

  return (
    <InjuriesHub
      locale={locale}
      initialBoard={board}
      initialSquad={initialSquad}
    />
  );
}

export default async function InjuriesPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const dictionary = getDictionary(raw);

  return (
    <>
      <ToolJsonLd
        locale={raw}
        path="/injuries"
        name={dictionary.injuries.metaTitle}
        description={dictionary.injuries.metaDescription}
        breadcrumbName={dictionary.nav.injuriesFull}
      />
      <Suspense fallback={<DoctorFplPageLoader scene="injuries" />}>
        <InjuriesStreamedContent locale={raw} />
      </Suspense>
    </>
  );
}
