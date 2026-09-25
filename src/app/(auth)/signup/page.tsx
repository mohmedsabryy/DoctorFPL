import Link from "next/link";
import { redirect } from "next/navigation";
import { SocialButtons } from "@/components/social-buttons";
import { getSession } from "@/lib/session";
import { SignUpForm } from "./signup-form";

export const metadata = {
  title: "Create your account — DoctorFPL",
};

export default async function SignUpPage() {
  if (await getSession()) redirect("/");

  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              Create your account
            </h1>
            <p className="text-sm text-muted-foreground">
              Save unlimited squads, vote in the captaincy poll and get Telegram
              alerts before the deadline. Browsing stays open to everyone.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-6">
            <SocialButtons callbackURL="/" />
            <SignUpForm />
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href="/signin"
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
