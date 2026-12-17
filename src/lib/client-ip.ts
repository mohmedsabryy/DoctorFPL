import { isIPv4, isIPv6 } from "node:net";

/**
 * Normalizes an IP address into a canonical, rate-limit-safe key:
 * - Strips optional brackets/ports (e.g. `1.2.3.4:51234`, `[2001:db8::1]:443`).
 * - Unwraps IPv4-mapped IPv6 addresses (`::ffff:203.0.113.7` -> `203.0.113.7`).
 * - Normalizes IPv6 addresses to their `/64` network prefix (`h0:h1:h2:h3::/64`)
 *   so an attacker on a residential IPv6 `/64` block cannot rotate the lower
 *   64 host bits to bypass per-IP rate limits or daily Ask Doctor quotas.
 * - Returns `null` for malformed or oversized header values.
 */
export function normalizeRateLimitIp(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value || value.length > 64) return null;

  // Strip surrounding brackets and optional port: `[2001:db8::1]:443`
  if (value.startsWith("[")) {
    const closeIdx = value.indexOf("]");
    if (closeIdx === -1) return null;
    value = value.slice(1, closeIdx);
  } else if (value.includes(".") && value.includes(":")) {
    // Could be IPv4:port (`203.0.113.7:54321`) or IPv4-mapped IPv6 (`::ffff:203.0.113.7`)
    const lastColon = value.lastIndexOf(":");
    const maybeHost = value.slice(0, lastColon);
    if (isIPv4(maybeHost)) {
      value = maybeHost;
    }
  }

  // Strip IPv6 zone index (`fe80::1%eth0`)
  const zoneIdx = value.indexOf("%");
  if (zoneIdx !== -1) {
    value = value.slice(0, zoneIdx);
  }

  if (isIPv4(value)) {
    return value;
  }

  if (!isIPv6(value)) {
    return null;
  }

  const lower = value.toLowerCase();

  // Unwrap IPv4-mapped IPv6 (`::ffff:a.b.c.d`)
  if (lower.startsWith("::ffff:")) {
    const mappedV4 = lower.slice(7);
    if (isIPv4(mappedV4)) {
      return mappedV4;
    }
  }

  // Expand compressed IPv6 into 8 16-bit hextets and take the `/64` prefix
  const parts = lower.split("::");
  if (parts.length > 2) return null;

  const parseSide = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(":");
    const out: number[] = [];
    for (const tok of tokens) {
      if (tok.includes(".") && isIPv4(tok)) {
        const octets = tok.split(".").map(Number);
        out.push(((octets[0]! << 8) | octets[1]!) >>> 0);
        out.push(((octets[2]! << 8) | octets[3]!) >>> 0);
      } else {
        const parsed = Number.parseInt(tok, 16);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0xffff) {
          return null;
        }
        out.push(parsed);
      }
    }
    return out;
  };

  const left = parseSide(parts[0] ?? "");
  const right = parts.length === 2 ? parseSide(parts[1] ?? "") : [];
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;

  const full =
    parts.length === 2
      ? [...left, ...new Array<number>(missing).fill(0), ...right]
      : left;
  if (full.length !== 8) return null;

  const prefix64 = full
    .slice(0, 4)
    .map((h) => h.toString(16).padStart(4, "0"))
    .join(":");
  return `${prefix64}::/64`;
}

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
    const cf = normalizeRateLimitIp(getHeader("cf-connecting-ip"));
    if (cf) return cf;
  }

  const real = normalizeRateLimitIp(getHeader("x-real-ip"));
  if (real) return real;

  return null;
}

export function clientIp(request: Request): string | null {
  return resolveClientIpFromHeaders((name) => request.headers.get(name));
}
