import Link from "next/link";
import { redirect } from "next/navigation";
import { SocialButtons } from "@/components/social-buttons";
import { getSession } from "@/lib/session";
import { SignInForm } from "./signin-form";

export const metadata = {
  title: "Sign in — DoctorFPL",
};

export default async function SignInPage() {
  if (await getSession()) redirect("/");

  return (
    // `m-auto` centres the card in whatever height the shell has left, and
    // degrades safely: when the form is taller than the viewport the auto
    // margins collapse and the top stays reachable (align-items:center would
    // clip it).
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              Welcome back
            </h1>
            <p className="text-sm text-muted-foreground">
              Sign in to reach your saved squads, captaincy votes and Telegram
              alerts.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-6">
            <SocialButtons callbackURL="/" />
            <SignInForm />
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          New here?{" "}
          <Link
            href="/signup"
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
