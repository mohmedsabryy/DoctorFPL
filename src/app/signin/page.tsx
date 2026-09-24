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
    <main className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <div>
        <h1 className="font-heading text-3xl font-extrabold tracking-tight text-navy">
          Sign in
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your saved squads, captaincy votes and Telegram alerts are waiting.
        </p>
      </div>

      <SocialButtons callbackURL="/" />

      <SignInForm />

      <p className="text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="text-sky underline underline-offset-2">
          Create an account
        </Link>
      </p>
    </main>
  );
}
