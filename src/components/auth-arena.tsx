import type { ReactNode } from "react";
import Link from "next/link";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Clerk / Vercel-inspired Double-Bezel Pedestal Card for all 5 Auth screens.
 *
 * - Subtle outer pedestal frame (`.auth-pedestal`) houses a crisp inner white
 *   card (`.auth-surface`) with centered Brand Mark, balanced `font-sans`
 *   heading, and a recessed pedestal footer tray for Sign in <-> Sign up switching.
 */
export function AuthArena({
  locale,
  mode = "signin",
  nextPath = null,
  heading,
  subtitle,
  statusIcon,
  children,
  footer,
}: {
  locale: Locale;
  mode?: "signin" | "signup" | "security";
  nextPath?: string | null;
  heading: string;
  subtitle: string;
  statusIcon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const auth = getDictionary(locale).auth;
  const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : "";

  return (
    <div className="m-auto w-full px-4 py-8 sm:px-6 md:py-12">
      <div className="auth-pedestal animate-auth-enter mx-auto w-full max-w-[var(--auth-card-width)] rounded-2xl p-1.5">
        <div className="auth-surface rounded-xl p-6 sm:p-7">
          {/* Centered Brand / Status Header */}
          <div className="flex flex-col items-center text-center">
            {statusIcon ? (
              <div className="mb-3">{statusIcon}</div>
            ) : (
              <div className="mb-3 inline-flex size-12 items-center justify-center rounded-2xl bg-navy shadow-sm ring-1 ring-navy-surface">
                <DoctorFplLogoMark className="size-7" tone="light" />
              </div>
            )}

            <h1 className="font-sans text-xl font-bold tracking-tight text-navy sm:text-2xl">
              {heading}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {subtitle}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-4">{children}</div>
        </div>

        {/* Recessed Pedestal Footer */}
        {mode === "signin" ? (
          <div className="px-4 py-3 text-center text-xs text-muted-foreground sm:text-sm">
            <span>{auth.signIn.noAccount} </span>
            <Link
              href={localePath(locale, `/signup${nextQuery}`)}
              className="font-semibold text-navy underline-offset-4 hover:underline"
            >
              {auth.signIn.createAccount}
            </Link>
          </div>
        ) : mode === "signup" ? (
          <div className="px-4 py-3 text-center text-xs text-muted-foreground sm:text-sm">
            <span>{auth.signUp.haveAccount} </span>
            <Link
              href={localePath(locale, `/signin${nextQuery}`)}
              className="font-semibold text-navy underline-offset-4 hover:underline"
            >
              {auth.signUp.signIn}
            </Link>
          </div>
        ) : footer ? (
          <div className="px-4 py-3 text-center text-xs text-muted-foreground sm:text-sm">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
