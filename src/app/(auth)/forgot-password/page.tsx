import Link from "next/link";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata = {
  title: "Reset your password — DoctorFPL",
};

export default function ForgotPasswordPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          Reset your password
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Enter the email you signed up with and we&apos;ll send you a link to
          choose a new password.
        </p>
      </div>

      <ForgotPasswordForm />

      <p className="text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link href="/signin" className="text-sky-strong underline underline-offset-2">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}
