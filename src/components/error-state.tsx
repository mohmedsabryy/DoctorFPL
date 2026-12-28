"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RefreshCw, ArrowRight } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Shared error boundary surface, used across site, auth, locale, and global
 * boundaries so every failure stays branded, calm, and actionable in <3s.
 */
const STALE_DEPLOY_ERROR_RE =
  /Failed to find Server Action|ChunkLoadError|Loading chunk|Importing a module script failed/i;

export function ErrorState({
  digest,
  errorMessage,
  onRetry,
}: {
  digest?: string;
  errorMessage?: string;
  onRetry: () => void;
}) {
  const pathname = usePathname() ?? "";
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const dictionary = getDictionary(locale);

  const handleRetry = () => {
    if (
      typeof window !== "undefined" &&
      errorMessage &&
      STALE_DEPLOY_ERROR_RE.test(errorMessage)
    ) {
      window.location.reload();
      return;
    }
    onRetry();
  };

  return (
    <section className="flex min-h-[65dvh] w-full flex-1 items-center justify-center bg-slate-50 px-4 py-12 md:px-6 md:py-16">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-navy/10 bg-white shadow-sm">
        <div className="bg-hero-arena px-6 py-6 text-center text-white">
          <div className="flex items-center justify-center gap-2.5">
            <DoctorFplLogoMark tone="light" className="size-7" />
            <span className="inline-flex items-center rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-xs font-bold tracking-wide text-gold">
              {dictionary.errors.badge}
            </span>
          </div>

          <svg
            viewBox="0 0 180 64"
            fill="none"
            aria-hidden="true"
            className="mx-auto mt-4 h-14 w-40 text-gold"
          >
            <rect
              x="8"
              y="8"
              width="164"
              height="48"
              rx="10"
              stroke="currentColor"
              strokeOpacity="0.24"
              strokeWidth="1.5"
            />
            <line
              x1="90"
              y1="8"
              x2="90"
              y2="56"
              stroke="currentColor"
              strokeOpacity="0.2"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <circle
              cx="90"
              cy="32"
              r="14"
              stroke="currentColor"
              strokeOpacity="0.7"
              strokeWidth="2"
            />
            <path
              d="M90 25 V33 M90 38 H90.01"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div className="px-6 py-7 text-center sm:px-8">
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-navy sm:text-3xl">
            {dictionary.errors.heading}
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            {dictionary.errors.body}
          </p>

          <div className="mt-6 flex flex-col gap-3">
            <Button
              type="button"
              variant="pitch"
              size="lg"
              onClick={handleRetry}
              className="h-12 w-full rounded-xl font-bold"
            >
              <RefreshCw className="size-4" />
              <span>{dictionary.errors.retry}</span>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="group h-11 w-full rounded-xl font-semibold text-navy"
            >
              <Link href={localePath(locale, "/")}>
                <span>{dictionary.errors.home}</span>
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
              </Link>
            </Button>
          </div>

          {digest ? (
            <p className="mt-5 text-center text-xs text-muted-foreground">
              {dictionary.auth.error.reference}{" "}
              <span className="font-mono">{digest}</span>
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
