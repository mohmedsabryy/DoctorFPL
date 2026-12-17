/**
 * The client IP a browser-facing route can rate-limit on.
 *
 * Only trusts `cf-connecting-ip` when `TRUST_CLOUDFLARE_PROXY === "true"`
 * (meaning Cloudflare is the sole verified ingress in front of the server).
 * On direct Hetzner/Caddy deployments where Cloudflare is NOT in front,
 * trusting `cf-connecting-ip` would allow any client to spoof arbitrary IPs
 * and bypass rate limits. In that mode we strictly read `x-real-ip` set by
 * Caddy (`header_up X-Real-IP {remote_host}`). `x-forwarded-for` is never
 * parsed because its leftmost token is client-controlled.
 *
 * Returning null when neither trusted header exists prevents lumping all
 * anonymous callers into one shared bucket in local dev.
 */
export function isCloudflareProxyTrusted(): boolean {
  return process.env.TRUST_CLOUDFLARE_PROXY?.trim().toLowerCase() === "true";
}

export function resolveClientIpFromHeaders(
  getHeader: (name: string) => string | null
): string | null {
  if (isCloudflareProxyTrusted()) {
    const cf = getHeader("cf-connecting-ip")?.trim();
    if (cf) return cf;
  }

  const real = getHeader("x-real-ip")?.trim();
  if (real) return real;

  return null;
}

export function clientIp(request: Request): string | null {
  return resolveClientIpFromHeaders((name) => request.headers.get(name));
}
