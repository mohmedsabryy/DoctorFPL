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
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          Create your account
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          An account lets you save unlimited squads, vote in the captaincy poll,
          and get Telegram alerts before the deadline. Browsing stays open to
          everyone — no account needed.
        </p>
      </div>

      <SocialButtons callbackURL="/" />

      <SignUpForm />

      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/signin" className="text-sky underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </main>
  );
}
