import Script from "next/script";

const GA_ID_PATTERN = /^G-[A-Z0-9]+$/i;

/**
 * Lightweight Google Analytics 4 tag (`afterInteractive` so LCP and initial
 * hydration are never blocked). Strictly active in production with a valid
 * `NEXT_PUBLIC_GA_MEASUREMENT_ID`, and mounted only on public site routes
 * (never in `/admin`).
 */
export function GoogleAnalytics() {
  if (process.env.NODE_ENV !== "production") return null;

  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ?? "";
  if (!GA_ID_PATTERN.test(measurementId)) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
        strategy="afterInteractive"
      />
      <Script id="doctorfpl-ga4-init" strategy="afterInteractive">
        {
          // i18n-exempt: inline Google Analytics gtag bootstrap script
          `window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${measurementId}');`
        }
      </Script>
    </>
  );
}
