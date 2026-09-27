import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { ResetPasswordForm } from "./reset-password-form";
import { Card } from "@/components/ui/card";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.resetPassword };
}

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ locale: raw }, query] = await Promise.all([params, searchParams]);
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.resetPassword;

  // Only the presence of the token is inspected. Query values are never
  // rendered as markup.
  const token = typeof query.token === "string" ? query.token : "";

  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <Card>
          {token ? (
            <div className="flex flex-col gap-3 text-center">
              <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
                {copy.heading}
              </h1>
              <p className="text-sm text-muted-foreground">{copy.subtitle}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-center">
              <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
                {copy.invalidHeading}
              </h1>
              <p className="text-sm text-muted-foreground">{copy.invalidBody}</p>
            </div>
          )}

          <div className="mt-6">
            {token ? (
              <ResetPasswordForm token={token} />
            ) : (
              <Link
                href={localePath(locale, "/forgot-password")}
                className="font-medium text-sky-strong underline underline-offset-4"
              >
                {copy.requestNew}
              </Link>
            )}
          </div>
        </Card>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          <Link
            href={localePath(locale, "/signin")}
            className="font-medium text-sky-strong underline underline-offset-4"
          >
            {copy.backToSignIn}
          </Link>
        </p>
      </div>
    </div>
  );
}
