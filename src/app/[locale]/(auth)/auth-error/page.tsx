import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { getSession } from "@/lib/session";

type LocaleParams = { params: Promise<{ locale: string }> };

type ErrorCopy = Dictionary["auth"]["error"];

/**
 * Maps a code to KEYS, not to strings.
 *
 * `keyof ErrorCopy` is the whole safety net: a renamed or misspelled key is a
 * compile error, and a code with no entry falls through to FALLBACK rather than
 * rendering nothing. The copy itself lives in the dictionary so it can be
 * translated — which is why this map holds names rather than sentences.
 */
type Explanation = {
  heading: keyof ErrorCopy;
  /** Shown to a signed-out user, which is the common case. */
  body: keyof ErrorCopy;
  /** Overrides `body` when the visitor already has a session. */
  signedInBody?: keyof ErrorCopy;
  /** Only meaningful for conflicts, where a different email is the way out. */
  signupAlternative?: boolean;
};

/**
 * Codes are mapped to our own copy. Nothing from the query string is rendered
 * as markup — the raw code is shown only as plain text for support.
 */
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
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <Card>
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              {errors[explanation.heading]}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {body}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3">
            <Button
              asChild
              size="lg"
              className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
            >
              <Link
                href={localePath(locale, signedIn ? "/settings" : "/signin")}
              >
                {signedIn ? errors.backToSettings : errors.backToSignIn}
              </Link>
            </Button>

            {!signedIn && explanation.signupAlternative ? (
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 w-full"
              >
                <Link href={localePath(locale, "/signup")}>
                  {errors.signUpWithDifferentEmail}
                </Link>
              </Button>
            ) : null}
          </div>

          {code ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">
              {errors.reference} <span className="font-mono">{code}</span>
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
