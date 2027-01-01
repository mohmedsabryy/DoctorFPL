import Script from "next/script";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * First-party self-hosted Umami Web Analytics tag (`afterInteractive` so LCP
 * and initial hydration are never blocked). Served strictly same-origin via
 * Caddy (`/m/s.js` -> `/script.js`, `/m/api/send` -> `/api/send`) so neither
 * adblockers nor regional ISPs interfere, and mounted only on public site
 * routes in production (never in `/admin`).
 */
export function UmamiAnalytics() {
  if (process.env.NODE_ENV !== "production") return null;

  const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim() ?? "";
  if (!UUID_PATTERN.test(websiteId)) return null;

  return (
    <Script
      id="doctorfpl-umami-analytics"
      src="/m/s.js"
      strategy="afterInteractive"
      data-website-id={websiteId}
      data-host-url="/m"
      data-domains="doctorfpl.com"
    />
  );
}
