import Link from "next/link";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata = {
  title: "Choose a new password — DoctorFPL",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  // Only the presence of the token is inspected. Query values are never
  // rendered as markup.
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          {token ? (
            <div className="flex flex-col gap-3 text-center">
              <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
                Choose a new password
              </h1>
              <p className="text-sm text-muted-foreground">
                Setting a new password signs you out everywhere else, so anyone
                using your old password loses access.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-center">
              <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
                That link isn&apos;t valid
              </h1>
              <p className="text-sm text-muted-foreground">
                Reset links expire after one hour and can only be used once.
                Request a fresh one and it will work.
              </p>
            </div>
          )}

          <div className="mt-6">
            {token ? (
              <ResetPasswordForm token={token} />
            ) : (
              <Link
                href="/forgot-password"
                className="font-medium text-sky-strong underline underline-offset-4"
              >
                Request a new reset link
              </Link>
            )}
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Back to{" "}
          <Link
            href="/signin"
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
