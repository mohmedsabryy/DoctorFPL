import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { AuthArena } from "@/components/auth-arena";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { ForgotPasswordForm } from "./forgot-password-form";

// Matches sibling `(auth)` routes so Next.js 15 never serves a stale
// route-group `NoFallbackError` (404) under `[locale]` (`dynamicParams = false`).
export const dynamic = "force-dynamic";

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

  return (
    <AuthArena
      locale={locale}
      mode="security"
      copyKey="forgotPassword"
      statusIcon={
        <span className="inline-flex size-10 items-center justify-center rounded-xl border border-sky-strong/20 bg-sky/10 text-sky-strong">
          <KeyRound aria-hidden="true" className="size-5" />
        </span>
      }
    >
      <ForgotPasswordForm />
    </AuthArena>
  );
}
