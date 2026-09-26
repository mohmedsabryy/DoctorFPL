import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getSession } from "@/lib/session";

export const metadata = {
  title: "Something went wrong — DoctorFPL",
};

type Explanation = {
  heading: string;
  /** Shown to a signed-out user, which is the common case (a sign-in attempt). */
  body: string;
  /** Overrides `body` when the visitor already has a session. */
  signedInBody?: string;
  /** Offers "create an account with a different email" — only meaningful for conflicts. */
  signupAlternative?: boolean;
};

/**
 * Codes are mapped to our own copy. Nothing from the query string is rendered
 * as markup — the raw code is shown only as plain text for support.
 */
const EXPLANATIONS: Record<string, Explanation> = {
  account_not_linked: {
    heading: "That email already has an account",
    body: "You already have a DoctorFPL account with this email address, and we don't link accounts automatically — that would let someone take over an account just by knowing your email. Sign in with your password instead, or create an account with a different email.",
    signedInBody:
      "You already have a DoctorFPL account with this email address, and we don't link accounts automatically — that would let someone take over an account just by knowing your email. Connect this provider from settings instead if you want them linked.",
    signupAlternative: true,
  },
  state_mismatch: {
    heading: "Your sign-in session expired",
    body: "This can happen if the sign-in page was open for a long time, or if cookies were cleared. Please start again.",
  },
  invalid_state: {
    heading: "Your sign-in session expired",
    body: "Please start the sign-in again.",
  },
  access_denied: {
    heading: "Sign-in was cancelled",
    body: "You cancelled the sign-in, or the provider didn't grant access. Nothing changed on your account.",
  },
  email_not_found: {
    heading: "No email address was shared",
    body: "The provider didn't give us an email address, and we need one to create your account. Try a different sign-in method.",
  },
  email_not_verified: {
    heading: "That email isn't verified",
    body: "The provider says the email address on that account isn't verified. Verify it with the provider, or sign in another way.",
  },
  invalid_code: {
    heading: "That sign-in link has expired",
    body: "The link was already used or is too old. Please start again.",
  },
  account_already_linked_to_different_user: {
    heading: "That account is already connected",
    body: "This Google or Facebook account is already connected to a different DoctorFPL account.",
  },
  unable_to_link_account: {
    heading: "We couldn't connect that account",
    body: "Something went wrong while connecting it. Please try again, or sign in with your password.",
  },
};

const FALLBACK: Explanation = {
  heading: "Sign-in didn't complete",
  body: "Something went wrong during sign-in and nothing was changed on your account. Please try again.",
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [params, session] = await Promise.all([searchParams, getSession()]);

  const code = typeof params.error === "string" ? params.error : "";
  const explanation = EXPLANATIONS[code] ?? FALLBACK;
  const signedIn = Boolean(session);

  const body =
    signedIn && explanation.signedInBody
      ? explanation.signedInBody
      : explanation.body;

  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-3 text-center">
            <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
              {explanation.heading}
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
              <Link href={signedIn ? "/settings" : "/signin"}>
                {signedIn ? "Back to settings" : "Back to sign in"}
              </Link>
            </Button>

            {!signedIn && explanation.signupAlternative ? (
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 w-full"
              >
                <Link href="/signup">Sign up with a different email</Link>
              </Button>
            ) : null}
          </div>

          {code ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Reference: <span className="font-mono">{code}</span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
