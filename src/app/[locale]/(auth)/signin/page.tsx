import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { redirect } from "next/navigation";
import { SocialButtons } from "@/components/social-buttons";
import { getSession } from "@/lib/session";
import { SignInForm } from "./signin-form";
import { Card } from "@/components/ui/card";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.signIn };
}

export default async function SignInPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  if (await getSession()) redirect(localePath(locale, "/"));

  const copy = getDictionary(locale).auth.signIn;

  return (
    // `m-auto` centres the card in whatever height the shell has left, and
    // degrades safely: when the form is taller than the viewport the auto
    // margins collapse and the top stays reachable (align-items:center would
    // clip it).
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <Card>
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              {copy.heading}
            </h1>
            <p className="text-sm text-muted-foreground">{copy.subtitle}</p>
          </div>

          <div className="mt-6 flex flex-col gap-6">
            <SocialButtons callbackURL="/" />
            <SignInForm />
          </div>
        </Card>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {copy.noAccount}{" "}
          <Link
            href={localePath(locale, "/signup")}
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            {copy.createAccount}
          </Link>
        </p>
      </div>
    </div>
  );
}
