import type { Metadata } from "next";
import { Link2Off, LockKeyhole } from "lucide-react";
import { AuthArena, type AuthArenaCopyKey } from "@/components/auth-arena";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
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

  const token = typeof query.token === "string" ? query.token : "";
  const copyKey: AuthArenaCopyKey = token
    ? "resetPassword"
    : "resetPasswordInvalid";

  return (
    <AuthArena
      locale={locale}
      mode="security"
      copyKey={copyKey}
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
    >
      {token ? <ResetPasswordForm token={token} /> : null}
    </AuthArena>
  );
}
