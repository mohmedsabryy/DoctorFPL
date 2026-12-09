import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { PriceChangesHub } from "@/components/price-changes/price-changes-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
  triggerBackgroundPriceChangesRefresh,
} from "@/server/services/price-changes";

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
    title: dictionary.priceChanges.metaTitle,
    description: dictionary.priceChanges.metaDescription,
    alternates: alternatesFor("/price-changes", locale),
  };
}

async function resolveLinkedManagerId(userId: string): Promise<number | null> {
  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { fplManagerId: true },
  });
  return dbUser?.fplManagerId ?? null;
}

async function PriceChangesStreamedContent({ locale }: { locale: Locale }) {
  const [{ board, needsRefresh }, session] = await Promise.all([
    loadPriceChangesBoard(),
    getSession(),
  ]);

  if (needsRefresh) {
    after(async () => {
      await triggerBackgroundPriceChangesRefresh();
    });
  }

  let initialShield = null;
  const userId = session?.user?.id ?? null;
  if (userId) {
    const linkedId = await resolveLinkedManagerId(userId);
    if (linkedId !== null) {
      const res = await loadManagerSquadPriceShield(linkedId, board.players, {
        activeGw: board.activeGw,
      });
      if (res.ok) {
        initialShield = res.shield;
      }
    }
  }

  return (
    <PriceChangesHub
      locale={locale}
      initialBoard={board}
      initialShield={initialShield}
    />
  );
}

export default async function PriceChangesPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  return (
    <Suspense fallback={<DoctorFplPageLoader scene="priceChanges" />}>
      <PriceChangesStreamedContent locale={raw} />
    </Suspense>
  );
}
