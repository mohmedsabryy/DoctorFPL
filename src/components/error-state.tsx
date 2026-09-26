"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Shared error boundary surface, used by both route groups so the chrome stays
 * correct (site header vs auth header) while the message stays identical.
 *
 * `reset()` re-renders the failed segment. For the failure this exists for - a
 * cold database connection - retrying is exactly the right affordance, which is
 * why the primary action is "Try again" rather than a link away.
 *
 * The digest is shown as plain text, never as markup, and only when Next
 * provides one (production builds). It is the same support-reference pattern the
 * auth error page uses.
 */
export function ErrorState({
  digest,
  onRetry,
}: {
  digest?: string;
  onRetry: () => void;
}) {
  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <div className="rounded-xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">
          <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
            Something went wrong
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            This is usually a temporary connection problem, and nothing on your
            account has changed. Try again in a moment.
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <Button
              type="button"
              size="lg"
              onClick={onRetry}
              className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
            >
              Try again
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 w-full">
              <Link href="/">Go to the home page</Link>
            </Button>
          </div>

          {digest ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">
              Reference: <span className="font-mono">{digest}</span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
