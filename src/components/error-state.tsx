"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Shared error boundary surface, used by both route groups so the chrome stays
 * correct (site header vs auth header) while the message stays identical.
 *
 * `reset()` re-renders the failed segment. For the failure this exists for - a
 * cold database connection - retrying is exactly the right affordance, which is
 * why the primary action is "Try again" rather than a link away.
 *
 * The locale comes from the pathname rather than a prop, because error
 * boundaries receive only `error` and `reset` — Next does not pass route params
 * to them. This is the same approach the language switcher uses, and it is the
 * only way to read the locale from inside a boundary.
 *
 * The digest is shown as plain text, never as markup, and only when Next
 * provides one (production builds). Same support-reference pattern as the auth
 * error page.
 */
export function ErrorState({
  digest,
  onRetry,
}: {
  digest?: string;
  onRetry: () => void;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const dictionary = getDictionary(locale);

  return (
    <div className="m-auto w-full px-4 py-8 md:px-6 md:py-12">
      <div className="mx-auto w-full max-w-[var(--auth-card-width)]">
        <Card className="text-center">
          <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
            {dictionary.errors.heading}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {dictionary.errors.body}
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <Button
              type="button"
              size="lg"
              onClick={onRetry}
              className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
            >
              {dictionary.errors.retry}
            </Button>
            <Button asChild variant="outline" size="lg" className="h-11 w-full">
              <Link href={localePath(locale, "/")}>
                {dictionary.errors.home}
              </Link>
            </Button>
          </div>

          {digest ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">
              {dictionary.auth.error.reference}{" "}
              <span className="font-mono">{digest}</span>
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
