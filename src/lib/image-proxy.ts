/**
 * Same-origin proxy URL for Canvas2D PNG exporters.
 *
 * `next.config.ts` sets `images: { unoptimized: true }` on Hetzner VPS, which
 * disables Next.js's built-in `/_next/image` endpoint (returning 404). Because
 * Premier League CDN assets (`resources.premierleague.com`) do not send CORS
 * headers for `<canvas>` drawing, all client Canvas2D exporters route remote
 * PL cutouts, club crests, and country flags through `/api/image-proxy`.
 */
export function proxyRemoteImageUrl(url: string): string {
  return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}
