"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export type AuthArenaCopyKey =
  | "signIn"
  | "signUp"
  | "forgotPassword"
  | "resetPassword"
  | "resetPasswordInvalid";

/**
 * Clerk / Vercel-inspired Double-Bezel Pedestal Card for all 5 Auth screens.
 *
 * - Subtle outer pedestal frame (`.auth-pedestal`) houses a crisp inner white
 *   card (`.auth-surface`) with centered Brand Mark, balanced `font-sans`
 *   heading, and a recessed pedestal footer tray for Sign in <-> Sign up switching.
 */
export function AuthArena({
  locale: propLocale,
  mode = "signin",
  copyKey,
  nextPath = null,
  heading,
  subtitle,
  statusIcon,
  children,
  footer,
}: {
  locale: Locale;
  mode?: "signin" | "signup" | "security";
  copyKey?: AuthArenaCopyKey;
  nextPath?: string | null;
  heading?: string;
  subtitle?: string;
  statusIcon?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const locale = useActiveLocale(propLocale);
  const auth = getDictionary(locale).auth;
  const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : "";

  let resolvedHeading = heading ?? "";
  let resolvedSubtitle = subtitle ?? "";
  let resolvedFooter = footer;

  if (copyKey === "signIn") {
    resolvedHeading = auth.signIn.heading;
    resolvedSubtitle = auth.signIn.subtitle;
  } else if (copyKey === "signUp") {
    resolvedHeading = auth.signUp.heading;
    resolvedSubtitle = auth.signUp.subtitle;
  } else if (copyKey === "forgotPassword") {
    resolvedHeading = auth.forgotPassword.heading;
    resolvedSubtitle = auth.forgotPassword.subtitle;
    resolvedFooter = (
      <p className="inline-flex flex-wrap items-center justify-center gap-1.5">
        <span>{auth.forgotPassword.remembered}</span>
        <Link
          href={localePath(locale, "/signin")}
          className="inline-flex items-center gap-1 font-bold text-sky-strong underline underline-offset-4 hover:text-navy"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
          {auth.forgotPassword.backToSignIn}
        </Link>
      </p>
    );
  } else if (copyKey === "resetPassword") {
    resolvedHeading = auth.resetPassword.heading;
    resolvedSubtitle = auth.resetPassword.subtitle;
    resolvedFooter = (
      <Link
        href={localePath(locale, "/signin")}
        className="inline-flex items-center gap-1.5 font-bold text-sky-strong underline underline-offset-4 hover:text-navy"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
        {auth.resetPassword.backToSignIn}
      </Link>
    );
  } else if (copyKey === "resetPasswordInvalid") {
    resolvedHeading = auth.resetPassword.invalidHeading;
    resolvedSubtitle = auth.resetPassword.invalidBody;
    resolvedFooter = (
      <Link
        href={localePath(locale, "/signin")}
        className="inline-flex items-center gap-1.5 font-bold text-sky-strong underline underline-offset-4 hover:text-navy"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
        {auth.resetPassword.backToSignIn}
      </Link>
    );
  }

  const resolvedChildren =
    copyKey === "resetPasswordInvalid" ? (
      <Button asChild size="lg" className="w-full">
        <Link href={localePath(locale, "/forgot-password")}>
          {auth.resetPassword.requestNew}
        </Link>
      </Button>
    ) : (
      children
    );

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
              {resolvedHeading}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {resolvedSubtitle}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-4">{resolvedChildren}</div>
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
        ) : resolvedFooter ? (
          <div className="px-4 py-3 text-center text-xs text-muted-foreground sm:text-sm">
            {resolvedFooter}
          </div>
        ) : null}
      </div>
    </div>
  );
}
