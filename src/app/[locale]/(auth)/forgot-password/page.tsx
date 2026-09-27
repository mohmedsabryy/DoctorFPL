import Link from "next/link";
import { ForgotPasswordForm } from "./forgot-password-form";
import { Card } from "@/components/ui/card";

export const metadata = {
  title: "Reset your password — DoctorFPL",
};

export default function ForgotPasswordPage() {
  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <Card>
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              Reset your password
            </h1>
            <p className="text-sm text-muted-foreground">
              Enter the email you signed up with and we&apos;ll send you a link
              to choose a new password.
            </p>
          </div>

          <div className="mt-6">
            <ForgotPasswordForm />
          </div>
        </Card>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Remembered it?{" "}
          <Link
            href="/signin"
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
