import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";
import { AuthErrorView } from "./auth-error-view";

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return { title: getDictionary(locale).metadata.titles.error };
}

export default async function AuthErrorPage({
  params,
  searchParams,
}: LocaleParams & {
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ locale: raw }, query, session] = await Promise.all([
    params,
    searchParams,
    getSession(),
  ]);

  if (!isLocale(raw)) notFound();

  const code = typeof query.error === "string" ? query.error : "";

  return (
    <AuthErrorView
      initialLocale={raw}
      code={code}
      signedIn={Boolean(session)}
    />
  );
}
