import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { FplIdField } from "./fpl-id-field";
import { LinkedAccounts } from "./linked-accounts";
import { ProfileCard } from "./profile-card";

export const metadata = {
  title: "Settings — DoctorFPL",
};

const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
};

function linkFailureMessage(
  errorCode: string | undefined,
  providerLabel: string
): string {
  switch (errorCode) {
    case "unable_to_link_account":
    case "account_already_linked_to_different_user":
      return `That ${providerLabel} account is already connected to a different DoctorFPL account. Try again and choose the ${providerLabel} account you want to use.`;
    case "access_denied":
      return "You cancelled the connection, so nothing changed.";
    default:
      return `We couldn't connect that ${providerLabel} account. Please try again.`;
  }
}

/**
 * Settings is a section page, not an auth moment: independent tasks on a page
 * reached from the header while browsing, so it uses the site layout at a
 * readable width and applies the card surface per section rather than centring
 * one narrow card the way /signin does.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ linkError?: string; error?: string }>;
}) {
  // Redirects to /signin when there is no session, and the id comes from the
  // session rather than the URL - so there is no way to view another account.
  const user = await requireUser();

  const params = await searchParams;
  const failedProviderId =
    typeof params.linkError === "string" ? params.linkError : "";
  const failedProviderLabel = PROVIDER_LABELS[failedProviderId] ?? "provider";
  const failureMessage = failedProviderId
    ? linkFailureMessage(
        typeof params.error === "string" ? params.error : undefined,
        failedProviderLabel
      )
    : null;

  const accounts = await prisma.account.findMany({
    where: { userId: user.id },
    select: { providerId: true },
  });

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-12">
      <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
        Settings
      </h1>

      <div className="mt-8 flex flex-col gap-6">
        {/* Profile replaces the old read-only "Account" card: it shows the same
            two fields, but the name is editable and the email explains why it is
            not. Keeping both would have duplicated the same information twice on
            one screen. */}
        <section className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-heading text-lg font-bold text-navy">Profile</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            How your name appears across DoctorFPL.
          </p>

          <div className="mt-6">
            <ProfileCard
              name={user.name}
              email={user.email}
              image={user.image ?? null}
            />
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-heading text-lg font-bold text-navy">
            FPL Manager ID
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Used to import your real squad into the Team Planner. We check the ID
            with the FPL site before saving it.
          </p>

          <div className="mt-6">
            <FplIdField initialValue={user.fplManagerId ?? null} />
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-heading text-lg font-bold text-navy">
            Connected accounts
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with any connected account. We never link a new sign-in
            automatically, so connecting one here is the only way it happens.
          </p>

          {failureMessage ? (
            <div
              role="alert"
              className="mt-6 flex flex-col gap-2 rounded-md border border-danger/40 bg-danger/5 px-4 py-3"
            >
              <p className="text-sm text-danger">{failureMessage}</p>
              <Link
                href="/settings"
                className="w-fit text-xs text-danger underline underline-offset-2"
              >
                Dismiss
              </Link>
            </div>
          ) : null}

          <div className="mt-6">
            <LinkedAccounts
              linked={accounts.map((account) => account.providerId)}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
