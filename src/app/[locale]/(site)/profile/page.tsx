import type { Metadata } from "next";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { FplIdField } from "./fpl-id-field";
import { LinkedAccounts } from "./linked-accounts";
import { ProfileCard } from "./profile-card";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.profile };
}

/** Brand names are never translated — they stay Latin in both dictionaries. */
const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
};

type LinkCopy = Dictionary["settings"]["linkedAccounts"];

function linkFailureMessage(
  providerId: string,
  errorCode: string | undefined,
  copy: LinkCopy
): string | null {
  if (!providerId) return null;

  const providerLabel = PROVIDER_LABELS[providerId];
  // An unrecognised linkError means a hand-built URL; the generic message is
  // the honest answer, and a {provider} placeholder would render literally.
  if (!providerLabel) return copy.connectError;

  switch (errorCode) {
    case "unable_to_link_account":
    case "account_already_linked_to_different_user":
      return format(copy.alreadyLinked, { provider: providerLabel });
    case "access_denied":
      return copy.cancelled;
    default:
      return format(copy.failed, { provider: providerLabel });
  }
}

/**
 * The profile page is a section page, not an auth moment: independent tasks on
 * a page reached from the header while browsing, so it uses the site layout at
 * a readable width and applies the card surface per section rather than
 * centring one narrow card the way /signin does.
 */
export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ linkError?: string; error?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;

  // Redirects to the localised /signin when there is no session, and the id
  // comes from the session rather than the URL - so there is no way to view
  // another account. The locale is passed rather than looked up, because
  // reading cookies here would opt the page out of static rendering.
  const user = await requireUser(locale);

  const dictionary = getDictionary(locale);
  const copy = dictionary.settings;

  const query = await searchParams;
  const failedProviderId =
    typeof query.linkError === "string" ? query.linkError : "";
  const failureMessage = linkFailureMessage(
    failedProviderId,
    typeof query.error === "string" ? query.error : undefined,
    copy.linkedAccounts
  );

  const accounts = await prisma.account.findMany({
    where: { userId: user.id },
    select: { providerId: true },
  });

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-6 md:py-12">
      <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
        {copy.title}
      </h1>

      <div className="mt-8 flex flex-col gap-6">
        {/* Profile replaces the old read-only "Account" card: it shows the same
            two fields, but the name is editable and the email explains why it is
            not. Keeping both would have duplicated the same information twice on
            one screen. */}
        <Card>
          <CardTitle>{copy.profile.title}</CardTitle>
          <CardDescription>{copy.profile.description}</CardDescription>

          <CardContent>
            <ProfileCard
              name={user.name}
              email={user.email}
              image={user.image ?? null}
            />
          </CardContent>
        </Card>

        <Card>
          <CardTitle>{copy.fplId.title}</CardTitle>
          <CardDescription>{copy.fplId.description}</CardDescription>

          <CardContent>
            <FplIdField initialValue={user.fplManagerId ?? null} />
          </CardContent>
        </Card>

        <Card>
          <CardTitle>{copy.linkedAccounts.title}</CardTitle>
          <CardDescription>{copy.linkedAccounts.description}</CardDescription>

          {failureMessage ? (
            <div
              role="alert"
              className="mt-6 flex flex-col gap-2 rounded-md border border-danger/40 bg-danger/5 px-4 py-3"
            >
              <p className="text-sm text-danger">{failureMessage}</p>
              <Link
                href={localePath(locale, "/profile")}
                className="w-fit text-xs text-danger underline underline-offset-2"
              >
                {copy.linkedAccounts.dismiss}
              </Link>
            </div>
          ) : null}

          <CardContent>
            <LinkedAccounts
              linked={accounts.map((account) => account.providerId)}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
