import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Link2Off, LockKeyhole } from "lucide-react";
import { AuthArena } from "@/components/auth-arena";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { ResetPasswordForm } from "./reset-password-form";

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

  const token = typeof query.token === "string" ? query.token : "";

  return (
    <AuthArena
      locale={locale}
      mode="security"
      heading={token ? copy.heading : copy.invalidHeading}
      subtitle={token ? copy.subtitle : copy.invalidBody}
      statusIcon={
        token ? (
          <span className="inline-flex size-10 items-center justify-center rounded-xl border border-pitch-strong/25 bg-pitch-soft text-pitch-strong">
            <LockKeyhole aria-hidden="true" className="size-5" />
          </span>
        ) : (
          <span className="inline-flex size-10 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
            <Link2Off aria-hidden="true" className="size-5" />
          </span>
        )
      }
      footer={
        <Link
          href={localePath(locale, "/signin")}
          className="inline-flex items-center gap-1.5 font-bold text-sky-strong underline underline-offset-4 hover:text-navy"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
          {copy.backToSignIn}
        </Link>
      }
    >
      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Button asChild size="lg" className="w-full">
          <Link href={localePath(locale, "/forgot-password")}>
            {copy.requestNew}
          </Link>
        </Button>
      )}
    </AuthArena>
  );
}
