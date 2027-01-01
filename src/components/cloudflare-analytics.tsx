import Script from "next/script";

const CF_TOKEN_PATTERN = /^[a-f0-9]{16,64}$/i;

/**
 * Lightweight Cloudflare Web Analytics beacon (`afterInteractive` so LCP and
 * initial hydration are never blocked). Required when the domain runs in
 * Cloudflare `DNS only` mode (where edge auto-injection does not apply).
 * Strictly active in production with a valid `NEXT_PUBLIC_CF_WEB_ANALYTICS_TOKEN`,
 * and mounted only on public site routes (never in `/admin`).
 */
export function CloudflareAnalytics() {
  if (process.env.NODE_ENV !== "production") return null;

  const token = process.env.NEXT_PUBLIC_CF_WEB_ANALYTICS_TOKEN?.trim() ?? "";
  if (!CF_TOKEN_PATTERN.test(token)) return null;

  return (
    <Script
      id="doctorfpl-cf-web-analytics"
      src="https://static.cloudflareinsights.com/beacon.min.js"
      strategy="afterInteractive"
      data-cf-beacon={JSON.stringify({ token })}
    />
  );
}
