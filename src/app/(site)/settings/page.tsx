import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { FplIdField } from "./fpl-id-field";
import { LinkedAccounts } from "./linked-accounts";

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
    <main className="mx-auto flex w-full max-w-lg flex-col gap-8 px-4 py-16">
      <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
        Settings
      </h1>

      <section className="flex flex-col gap-1">
        <h2 className="font-heading text-lg font-bold text-navy">Account</h2>
        <p className="text-sm text-muted-foreground">
          {user.name} · {user.email}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold text-navy">
          FPL Manager ID
        </h2>
        <p className="text-sm text-muted-foreground">
          Used to import your real squad into the Team Planner. We check the ID
          with the FPL site before saving it.
        </p>

        <FplIdField initialValue={user.fplManagerId ?? null} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold text-navy">
          Connected accounts
        </h2>
        <p className="text-sm text-muted-foreground">
          Sign in with any connected account. We never link a new sign-in
          automatically, so connecting one here is the only way it happens.
        </p>

        {failureMessage ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-md border border-danger/40 bg-danger/5 px-4 py-3"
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

        <LinkedAccounts linked={accounts.map((account) => account.providerId)} />
      </section>
    </main>
  );
}
