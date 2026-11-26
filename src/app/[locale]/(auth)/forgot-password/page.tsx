import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import { AuthArena } from "@/components/auth-arena";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { ForgotPasswordForm } from "./forgot-password-form";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.forgotPassword };
}

export default async function ForgotPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.forgotPassword;

  return (
    <AuthArena
      locale={locale}
      mode="security"
      heading={copy.heading}
      subtitle={copy.subtitle}
      statusIcon={
        <span className="inline-flex size-10 items-center justify-center rounded-xl border border-sky-strong/20 bg-sky/10 text-sky-strong">
          <KeyRound aria-hidden="true" className="size-5" />
        </span>
      }
      footer={
        <p className="inline-flex flex-wrap items-center justify-center gap-1.5">
          <span>{copy.remembered}</span>
          <Link
            href={localePath(locale, "/signin")}
            className="inline-flex items-center gap-1 font-bold text-sky-strong underline underline-offset-4 hover:text-navy"
          >
            <ArrowLeft
              aria-hidden="true"
              className="size-3.5 rtl:rotate-180"
            />
            {copy.backToSignIn}
          </Link>
        </p>
      }
    >
      <ForgotPasswordForm />
    </AuthArena>
  );
}
