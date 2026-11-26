import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AuthArena } from "@/components/auth-arena";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { getSession } from "@/lib/session";

type LocaleParams = { params: Promise<{ locale: string }> };

type ErrorCopy = Dictionary["auth"]["error"];

type Explanation = {
  heading: keyof ErrorCopy;
  body: keyof ErrorCopy;
  signedInBody?: keyof ErrorCopy;
  signupAlternative?: boolean;
};

const EXPLANATIONS: Record<string, Explanation> = {
  account_not_linked: {
    heading: "accountNotLinkedHeading",
    body: "accountNotLinkedBody",
    signedInBody: "accountNotLinkedSignedInBody",
    signupAlternative: true,
  },
  state_mismatch: {
    heading: "stateMismatchHeading",
    body: "stateMismatchBody",
  },
  invalid_state: {
    heading: "invalidStateHeading",
    body: "invalidStateBody",
  },
  access_denied: {
    heading: "accessDeniedHeading",
    body: "accessDeniedBody",
  },
  email_not_found: {
    heading: "emailNotFoundHeading",
    body: "emailNotFoundBody",
  },
  email_not_verified: {
    heading: "emailNotVerifiedHeading",
    body: "emailNotVerifiedBody",
  },
  invalid_code: {
    heading: "invalidCodeHeading",
    body: "invalidCodeBody",
  },
  account_already_linked_to_different_user: {
    heading: "alreadyLinkedHeading",
    body: "alreadyLinkedBody",
  },
  unable_to_link_account: {
    heading: "unableToLinkHeading",
    body: "unableToLinkBody",
  },
};

const FALLBACK: Explanation = {
  heading: "fallbackHeading",
  body: "fallbackBody",
};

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

  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  if (!isLocale(raw)) notFound();

  const dictionary = getDictionary(locale);
  const errors = dictionary.auth.error;

  const code = typeof query.error === "string" ? query.error : "";
  const explanation = EXPLANATIONS[code] ?? FALLBACK;
  const signedIn = Boolean(session);

  const body =
    signedIn && explanation.signedInBody
      ? errors[explanation.signedInBody]
      : errors[explanation.body];

  return (
    <AuthArena
      locale={locale}
      mode="security"
      heading={errors[explanation.heading]}
      subtitle={body}
      statusIcon={
        <span className="inline-flex size-10 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <ShieldAlert aria-hidden="true" className="size-5" />
        </span>
      }
      footer={
        code ? (
          <p className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
            <span>{errors.reference}</span>
            <span dir="ltr" className="font-mono font-semibold text-navy">
              {code}
            </span>
          </p>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <Button asChild size="lg" className="w-full">
          <Link href={localePath(locale, signedIn ? "/profile" : "/signin")}>
            {signedIn ? errors.backToProfile : errors.backToSignIn}
          </Link>
        </Button>

        {!signedIn && explanation.signupAlternative ? (
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href={localePath(locale, "/signup")}>
              {errors.signUpWithDifferentEmail}
            </Link>
          </Button>
        ) : null}
      </div>
    </AuthArena>
  );
}
