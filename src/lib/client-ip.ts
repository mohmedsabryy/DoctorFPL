/**
 * The client IP a browser-facing route can rate-limit on.
 *
 * `cf-connecting-ip` first — the same header Better Auth is configured to
 * trust (src/lib/auth.ts `ipAddressHeaders`) — because the PRD's ingress plan
 * puts Cloudflare in front of Vercel. `x-real-ip` is the platform-added
 * fallback while the site is still reached directly. `x-forwarded-for` is
 * deliberately never parsed: the leftmost token is client-controlled unless
 * every hop is trusted (docs/01-prd.md §6.5).
 *
 * Returning null when neither header exists is the point: the caller should
 * SKIP the limit rather than lump every anonymous caller into one bucket,
 * which would throttle the whole site instead of an abuser.
 */
export function clientIp(request: Request): string | null {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;

  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;

  return null;
}
