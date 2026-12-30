import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Container } from "@/components/container";
import { PriceChangesHub } from "@/components/price-changes/price-changes-hub";
import { TelegramChannelBanner } from "@/components/social/telegram-channel-banner";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import {
  resolveLocaleTelegramChannels,
  resolveTelegramChannelJoinUrl,
} from "@/lib/social-settings";
import {
  loadManagerSquadPriceShield,
  loadPriceChangesBoard,
  triggerBackgroundPriceChangesRefresh,
} from "@/server/services/price-changes";
import { getSocialSettings } from "@/server/services/social-settings";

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

  const ogImageUrl = `/api/social/price-card?locale=${locale}&mode=official&aspect=og&fallback=1`;

  return {
    title: dictionary.priceChanges.metaTitle,
    description: dictionary.priceChanges.metaDescription,
    alternates: alternatesFor("/price-changes", locale),
    openGraph: {
      title: dictionary.priceChanges.metaTitle,
      description: dictionary.priceChanges.metaDescription,
      type: "website",
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: dictionary.priceChanges.metaTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: dictionary.priceChanges.metaTitle,
      description: dictionary.priceChanges.metaDescription,
      images: [ogImageUrl],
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

async function PriceChangesStreamedContent({ locale }: { locale: Locale }) {
  const [{ board, needsRefresh }, session, socialSettings] = await Promise.all([
    loadPriceChangesBoard(),
    getSession(),
    getSocialSettings(),
  ]);

  const tgChannels = resolveLocaleTelegramChannels(socialSettings, locale);
  const arChannelUrl =
    resolveTelegramChannelJoinUrl(
      socialSettings.telegramChannelArUrl,
      socialSettings.telegramChannelArId
    ) || null;
  const enChannelUrl =
    resolveTelegramChannelJoinUrl(
      socialSettings.telegramChannelEnUrl,
      socialSettings.telegramChannelEnId
    ) || null;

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
    <>
      <PriceChangesHub
        locale={locale}
        initialBoard={board}
        initialShield={initialShield}
      />
      {tgChannels.primary ? (
        <div className="bg-canvas pb-6">
          <Container>
            <TelegramChannelBanner
              locale={locale}
              variant="prices"
              primaryChannelUrl={tgChannels.primary.url}
              secondaryChannelUrl={tgChannels.secondary?.url ?? null}
              arChannelUrl={arChannelUrl}
              enChannelUrl={enChannelUrl}
            />
          </Container>
        </div>
      ) : null}
    </>
  );
}

export default async function PriceChangesPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const dictionary = getDictionary(raw);

  return (
    <>
      <ToolJsonLd
        locale={raw}
        path="/price-changes"
        name={dictionary.priceChanges.metaTitle}
        description={dictionary.priceChanges.metaDescription}
        breadcrumbName={dictionary.nav.priceChangesFull}
      />
      <Suspense fallback={<DoctorFplPageLoader scene="priceChanges" />}>
        <PriceChangesStreamedContent locale={raw} />
      </Suspense>
    </>
  );
}
