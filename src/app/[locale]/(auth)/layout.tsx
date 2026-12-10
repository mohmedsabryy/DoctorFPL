import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { AuthHeader } from "@/components/auth-header";
import { SiteFooter } from "@/components/site-footer";
import { isLocale } from "@/i18n/config";

/**
 * Dedicated distraction-free Auth Shell:
 * - Sleek dark stadium top bar with Brand Mark + concise "Explore Hub" + Language Switcher
 *   (eliminates duplicate logos between the header and the AuthArena panel).
 * - Focused centered stage + quiet minimal legal footer.
 */
export default async function AuthLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <>
      <AuthHeader initialLocale={locale} />

      <main className="bg-auth-blueprint relative isolate flex flex-1 flex-col overflow-hidden">
        {/* Quiet Architectural Grid + Subtle Technical Pitch Blueprint Lines */}
        <div
          aria-hidden="true"
          className="bg-auth-grid pointer-events-none absolute inset-0"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 720"
          fill="none"
          className="pointer-events-none absolute inset-0 m-auto h-full w-full max-w-6xl opacity-75"
        >
          <rect
            x="80"
            y="50"
            width="1040"
            height="620"
            rx="24"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <line
            x1="600"
            y1="50"
            x2="600"
            y2="670"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <circle
            cx="600"
            cy="360"
            r="118"
            className="stroke-navy/6"
            strokeWidth="1"
          />
          <circle cx="600" cy="360" r="3" className="fill-navy/10" />
          <rect
            x="80"
            y="200"
            width="135"
            height="320"
            className="stroke-navy/5"
            strokeWidth="1"
          />
          <rect
            x="985"
            y="200"
            width="135"
            height="320"
            className="stroke-navy/5"
            strokeWidth="1"
          />
          {/* Vercel-style precision crosshairs */}
          <path
            d="M72 50 H88 M80 42 V58 M1112 50 H1128 M1120 42 V58 M72 670 H88 M80 662 V678 M1112 670 H1128 M1120 662 V678"
            className="stroke-navy/15"
            strokeWidth="1"
          />
        </svg>

        <div className="relative z-10 flex flex-1 flex-col">{children}</div>
      </main>

      <SiteFooter locale={locale} variant="minimal" />
    </>
  );
}
