import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/container";
import { NewsHub } from "@/components/news/news-hub";
import { TelegramChannelBanner } from "@/components/social/telegram-channel-banner";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import {
  resolveLocaleTelegramChannels,
  resolveTelegramChannelJoinUrl,
} from "@/lib/social-settings";
import { getPublicEditorialFeed } from "@/server/services/content";
import { getSocialSettings } from "@/server/services/social-settings";

export const revalidate = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).news;

  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: alternatesFor("/news", locale),
  };
}

async function DoctorContentStreamed({ locale }: { locale: Locale }) {
  const [items, socialSettings] = await Promise.all([
    getPublicEditorialFeed(),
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
  return (
    <>
      <NewsHub locale={locale} items={items} />
      {tgChannels.primary ? (
        <div className="bg-canvas pb-6">
          <Container className="max-w-5xl">
            <TelegramChannelBanner
              locale={locale}
              variant="news"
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

export default async function DoctorContentPage({ params }: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  return (
    <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="news" />}>
      <DoctorContentStreamed locale={locale} />
    </Suspense>
  );
}
