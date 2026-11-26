import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthArena } from "@/components/auth-arena";
import { SocialButtons } from "@/components/social-buttons";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { sanitizeNextPath } from "@/lib/safe-next";
import { getSession } from "@/lib/session";
import { SignInForm } from "./signin-form";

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
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [{ locale: raw }, query] = await Promise.all([params, searchParams]);
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const rawNext = Array.isArray(query.next) ? query.next[0] : query.next;
  const nextPath = sanitizeNextPath(rawNext);

  if (await getSession()) {
    redirect(localePath(locale, nextPath ?? "/"));
  }

  const copy = getDictionary(locale).auth.signIn;

  return (
    <AuthArena
      locale={locale}
      mode="signin"
      nextPath={nextPath}
      heading={copy.heading}
      subtitle={copy.subtitle}
    >
      <SocialButtons callbackURL={localePath(locale, nextPath ?? "/")} />
      <SignInForm nextPath={nextPath} />
    </AuthArena>
  );
}
