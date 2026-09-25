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

  if (!token) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-16">
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          That link isn&apos;t valid
        </h1>
        <p className="text-sm text-muted-foreground">
          Reset links expire after one hour and can only be used once. Request a
          fresh one and it will work.
        </p>
        <Link
          href="/forgot-password"
          className="text-sm text-sky-strong underline underline-offset-2"
        >
          Request a new reset link
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          Choose a new password
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Setting a new password signs you out everywhere else, so anyone using
          your old password loses access.
        </p>
      </div>

      <ResetPasswordForm token={token} />
    </main>
  );
}
