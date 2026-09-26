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
 * - Read on the server, so it is not inlined into the client bundle.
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
  if (process.env.ADS_ENABLED !== "true") return null;

  return <AdSlotFrame desktop={desktop} mobile={mobile} />;
}
