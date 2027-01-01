import { Suspense } from "react";
import type { Metadata } from "next";
import type { DeadlineTier } from "@prisma/client";
import { Container } from "@/components/container";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { getFavouriteClub } from "@/lib/favourite-club";
import { fetchManagerEntry, type FplManagerSummary } from "@/lib/fpl-api";
import { CACHE_KEYS, CACHE_TTL_SECONDS, cacheGet, cacheSet } from "@/lib/fpl-cache";
import { loadManagerHistory } from "@/lib/fpl-manager";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { resolveTelegramChannelJoinUrl } from "@/lib/social-settings";
import { getSocialSettings } from "@/server/services/social-settings";
import { FplManagerHub } from "./fpl-manager-hub";
import { LinkedAccounts, type OauthReturnFeedback } from "./linked-accounts";
import { NotificationsCard } from "./notifications-card";
import { ProfileCard } from "./profile-card";
import { ProfileHeading } from "./profile-headings";
import { SecurityControls } from "./security-controls";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.profile };
}

const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
};

const DEFAULT_DEADLINE_TIERS: DeadlineTier[] = ["T24H", "T2H", "T10M"];

type LinkCopy = Dictionary["settings"]["linkedAccounts"];

function linkFailureMessage(
  providerId: string,
  errorCode: string | undefined,
  copy: LinkCopy
): string | null {
  if (!providerId) return null;

  const providerLabel = PROVIDER_LABELS[providerId];
  if (!providerLabel) return copy.connectError;

  switch (errorCode) {
    case "account_already_linked_to_different_user":
    case "account_ownership_conflict":
      return format(copy.alreadyLinked, { provider: providerLabel });
    case "email_does_not_match":
      return format(copy.emailMismatch, { provider: providerLabel });
    case "state_mismatch":
    case "invalid_state":
    case "state_not_found":
      return format(copy.sessionExpired, { provider: providerLabel });
    case "access_denied":
      return copy.cancelled;
    default:
      return format(copy.failed, { provider: providerLabel });
  }
}

async function loadManagerSummary(
  managerId: number | null | undefined
): Promise<FplManagerSummary | null> {
  if (!managerId) return null;

  const cached = await cacheGet<FplManagerSummary>(CACHE_KEYS.entry(managerId));
  if (cached) return cached.value;

  const result = await fetchManagerEntry(managerId);
  if (!result.ok) return null;

  await cacheSet(
    CACHE_KEYS.entry(managerId),
    result.manager,
    CACHE_TTL_SECONDS.entry
  );
  return result.manager;
}

/**
 * Manager Profile — clean Broadcast Stadium header banner + full-width Container
 * workspace (`7 cols` FPL Manager Hub + `5 cols` calm account & alert controls).
 */
type ProfileSearchParams = Promise<{
  linked?: string;
  linkError?: string;
  error?: string;
}>;

type ProfileUser = Awaited<ReturnType<typeof requireUser>>;

async function ProfileStreamedContent({
  locale,
  user,
  searchParams,
}: {
  locale: Locale;
  user: ProfileUser;
  searchParams: ProfileSearchParams;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings;
  const navCopy = dictionary.nav;

  const query = await searchParams;
  const linkedProviderParam =
    query.linked === "google" || query.linked === "facebook"
      ? query.linked
      : null;
  const failedProviderId =
    query.linkError === "google" || query.linkError === "facebook"
      ? query.linkError
      : typeof query.linkError === "string"
        ? query.linkError
        : "";
  const failureMessage = linkFailureMessage(
    failedProviderId,
    typeof query.error === "string" ? query.error : undefined,
    copy.linkedAccounts
  );

  const [
    accounts,
    activeSessionsCount,
    telegramRow,
    preferencesRow,
    initialSummary,
    initialHistory,
    socialSettings,
  ] = await Promise.all([
    prisma.account.findMany({
      where: { userId: user.id },
      select: { providerId: true, password: true },
    }),
    prisma.session.count({
      where: {
        userId: user.id,
        expiresAt: { gt: new Date() },
      },
    }),
    prisma.telegramLink.findUnique({
      where: { userId: user.id },
      select: { username: true, active: true },
    }),
    prisma.userPreferences.findUnique({
      where: { userId: user.id },
      select: {
        locale: true,
        deadlineTiers: true,
        notifyLeak: true,
        notifyExpert: true,
        notifyCaptaincy: true,
        notifyPressConf: true,
        notifyArticle: true,
        notifyPriceChanges: true,
        notifyPricePredictions: true,
        notifyLiveMatchAlerts: true,
        notifyDoctorNotes: true,
      },
    }),
    loadManagerSummary(user.fplManagerId),
    loadManagerHistory(user.fplManagerId),
    getSocialSettings(),
  ]);

  const telegramChannels = {
    arUrl:
      resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelArUrl,
        socialSettings.telegramChannelArId
      ) || null,
    enUrl:
      resolveTelegramChannelJoinUrl(
        socialSettings.telegramChannelEnUrl,
        socialSettings.telegramChannelEnId
      ) || null,
  };

  const initialClub = await getFavouriteClub(initialSummary?.favouriteTeamId);

  const hasPassword = accounts.some(
    (account) => account.providerId === "credential" && Boolean(account.password)
  );
  const linkedSocialIds = accounts
    .filter((account) => account.providerId !== "credential")
    .map((account) => account.providerId);
  const otherSessionsCount = Math.max(0, activeSessionsCount - 1);

  let oauthFeedback: OauthReturnFeedback | null = null;
  if (linkedProviderParam && linkedSocialIds.includes(linkedProviderParam)) {
    const providerLabel = PROVIDER_LABELS[linkedProviderParam]!;
    oauthFeedback = {
      kind: "success",
      provider: linkedProviderParam,
      title: format(copy.linkedAccounts.connectedTitle, {
        provider: providerLabel,
      }),
      message: format(copy.linkedAccounts.connectedBody, {
        provider: providerLabel,
      }),
    };
  } else if (failureMessage) {
    const validFailedProvider: "google" | "facebook" =
      failedProviderId === "facebook" ? "facebook" : "google";
    const providerLabel =
      PROVIDER_LABELS[failedProviderId] ?? PROVIDER_LABELS[validFailedProvider]!;
    oauthFeedback = {
      kind: "error",
      provider: validFailedProvider,
      title: format(copy.linkedAccounts.failedTitle, {
        provider: providerLabel,
      }),
      message: failureMessage,
    };
  }

  const defaultPrefLocale: "AR" | "EN" =
    user.locale === "EN" ? "EN" : locale === "en" ? "EN" : "AR";

  const initialPreferences = {
    locale: preferencesRow?.locale ?? defaultPrefLocale,
    deadlineTiers: preferencesRow?.deadlineTiers ?? DEFAULT_DEADLINE_TIERS,
    notifyLeak: preferencesRow?.notifyLeak ?? true,
    notifyExpert: preferencesRow?.notifyExpert ?? true,
    notifyCaptaincy: preferencesRow?.notifyCaptaincy ?? true,
    notifyPressConf: preferencesRow?.notifyPressConf ?? true,
    notifyArticle: preferencesRow?.notifyArticle ?? true,
    notifyPriceChanges: preferencesRow?.notifyPriceChanges ?? true,
    notifyPricePredictions: preferencesRow?.notifyPricePredictions ?? true,
    notifyLiveMatchAlerts: preferencesRow?.notifyLiveMatchAlerts ?? true,
    notifyDoctorNotes: preferencesRow?.notifyDoctorNotes ?? true,
  };

  return (
    <div>
      {/* Clean Typographic Stadium Banner */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-4 md:py-6">
          <ProfileHeading
            initialLocale={locale}
            section="pageTitle"
            as="h1"
            className="font-heading text-display font-extrabold tracking-tight text-white"
          />
        </Container>
      </section>

      <Container className="py-5 md:py-8">
        <div className="flex flex-col gap-5 md:gap-6 lg:grid lg:grid-cols-12 lg:items-start">
          {/* Primary Column (7 cols on lg+; #1 Team Card + #2 Telegram Channels & Bot on mobile & desktop) */}
          <div className="flex flex-col gap-5 md:gap-6 lg:col-span-7">
            <FplManagerHub
              initialValue={user.fplManagerId ?? null}
              initialSummary={initialSummary}
              initialClub={initialClub}
              initialHistory={initialHistory}
            />

            <section className="profile-surface rounded-2xl p-4 md:p-6">
              <ProfileHeading
                initialLocale={locale}
                section="notifications"
                className="font-sans text-lg font-bold tracking-tight text-navy"
              />
              <div className="mt-4">
                <NotificationsCard
                  initialTelegram={{
                    linked: Boolean(telegramRow),
                    username: telegramRow?.username ?? null,
                    active: telegramRow?.active ?? false,
                  }}
                  initialPreferences={initialPreferences}
                  telegramChannels={telegramChannels}
                />
              </div>
            </section>
          </div>

          {/* Secondary Column (5 cols on lg+): Account Details, Linked Accounts & Security */}
          <div className="flex flex-col gap-5 md:gap-6 lg:col-span-5">
            <section className="profile-surface rounded-2xl p-4 md:p-6">
              <ProfileHeading
                initialLocale={locale}
                section="profile"
                className="font-sans text-lg font-bold tracking-tight text-navy"
              />
              <div className="mt-4">
                <ProfileCard
                  name={user.name}
                  email={user.email}
                  image={user.image ?? null}
                />
              </div>
            </section>

            <section className="profile-surface rounded-2xl p-4 md:p-6">
              <ProfileHeading
                initialLocale={locale}
                section="linkedAccounts"
                className="font-sans text-lg font-bold tracking-tight text-navy"
              />

              <div className="mt-4">
                <LinkedAccounts
                  linked={linkedSocialIds}
                  hasPassword={hasPassword}
                  oauthFeedback={oauthFeedback}
                />
              </div>
            </section>

            <section className="profile-surface rounded-2xl p-4 md:p-6">
              <ProfileHeading
                initialLocale={locale}
                section="security"
                className="font-sans text-lg font-bold tracking-tight text-navy"
              />

              <div className="mt-4">
                <SecurityControls
                  email={user.email}
                  hasPassword={hasPassword}
                  otherSessionsCount={otherSessionsCount}
                  signOutLabels={{
                    title: navCopy.signOutConfirmTitle,
                    cancel: dictionary.common.cancel,
                    confirm: navCopy.signOut,
                  }}
                />
              </div>
            </section>
          </div>
        </div>
      </Container>
    </div>
  );
}

export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: ProfileSearchParams;
}) {
  const { locale: rawLocale } = await params;
  const locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const user = await requireUser(locale, "/profile");

  return (
    <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="profile" />}>
      <ProfileStreamedContent
        locale={locale}
        user={user}
        searchParams={searchParams}
      />
    </Suspense>
  );
}
