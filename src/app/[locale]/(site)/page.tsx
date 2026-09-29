import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { getSession } from "@/lib/session";

/**
 * Placeholder home page. Deliberately not designed beyond consistency: there is
 * no FPL data yet (Phase 1 builds the pipeline), so anything richer would be an
 * invented surface. In particular the fixture-difficulty preview is NOT used
 * here — its data is a frozen snapshot, and the landing page is the worst
 * possible place to show stale fixtures.
 *
 * Phase 2 replaces this with Fixtures of the Gameweek.
 */

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;

  // Each page declares its own canonical + hreflang. The layout cannot: its
  // metadata applies to everything beneath it, so a canonical there would claim
  // every page canonicalises to the locale root.
  return { alternates: alternatesFor("/", locale) };
}

export default async function HomePage({ params }: LocaleParams) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const session = await getSession();
  const dictionary = getDictionary(locale);
  const copy = dictionary.home;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-6 md:py-12">
      <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
        {dictionary.common.siteName}
      </h1>

      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        {copy.tagline}
      </p>

      {session ? null : (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button
            asChild
            size="lg"
            className="h-12 px-6 font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
          >
            <Link href={localePath(locale, "/signup")}>{copy.createAccount}</Link>
          </Button>
          <Link
            href={localePath(locale, "/signin")}
            className="text-sm font-medium text-sky-strong underline underline-offset-4"
          >
            {copy.signIn}
          </Link>
        </div>
      )}
    </div>
  );
}
