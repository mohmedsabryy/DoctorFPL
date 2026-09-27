import { AdSlotFrame, type AdFormat } from "@/components/ad-slot-frame";

/**
 * The single abstraction every ad placement goes through, so the network can be
 * swapped (AdSense now, Ezoic or Mediavine later) without touching page code.
 *
 * There is no network integration yet — that is launch hardening. What exists
 * here is the frame, the reserved dimensions and the switch.
 *
 * The kill-switch:
 * - Default OFF. The variable must be exactly "true", so a missing value in a
 *   new environment keeps ads off rather than switching them on.
 * - When off, this renders NOTHING rather than an empty reserved box. A
 *   rectangle held open for an ad that will never arrive is a hole in the page.
 * - It is a NEXT_PUBLIC_ variable because the value must be identical on a
 *   statically rendered page and a dynamically rendered one. A plain server
 *   variable is baked at BUILD time into static pages but read at REQUEST time
 *   on dynamic pages, and `next start` does not expose .env values to that
 *   request-time lookup — measured, not assumed: the gate read `undefined` on a
 *   dynamic page while a static page rendered its slots, so half the site would
 *   have shown ads and half would not. NEXT_PUBLIC_ is inlined at build time
 *   everywhere, which makes the two agree. The cost is that flipping it needs a
 *   rebuild, which was already true of the static pages.
 *
 * On Vercel an environment change still needs a redeploy to take effect. The
 * version that flips without one needs SiteSetting plus Redis, which arrives
 * with the Phase 8 hardening work — the PRD requires that ads CAN be disabled,
 * not that it is instantaneous.
 */
export function AdSlot({
  desktop,
  mobile,
}: {
  desktop: AdFormat;
  mobile: AdFormat;
}) {
  if (process.env.NEXT_PUBLIC_ADS_ENABLED !== "true") return null;

  return <AdSlotFrame desktop={desktop} mobile={mobile} />;
}
