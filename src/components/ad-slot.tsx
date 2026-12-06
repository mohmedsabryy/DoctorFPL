import {
  AdSlotFrame,
  NETWORK_CONFIGURED,
  type AdFormat,
} from "@/components/ad-slot-frame";

/**
 * True only when real ad serving is enabled (or explicit layout preview mode
 * `NEXT_PUBLIC_ADS_PREVIEW="true"` is requested locally). Prevents developer
 * dashed placeholder boxes from appearing on the live site before AdSense/GAM
 * is connected.
 */
export function areAdsRenderable(): boolean {
  if (process.env.NEXT_PUBLIC_ADS_ENABLED !== "true") return false;
  return NETWORK_CONFIGURED || process.env.NEXT_PUBLIC_ADS_PREVIEW === "true";
}

/**
 * The single abstraction every ad placement goes through, so the network can be
 * swapped (AdSense now, Ezoic or Mediavine later) without touching page code.
 */
export function AdSlot({
  desktop,
  mobile,
  label,
}: {
  desktop: AdFormat;
  mobile: AdFormat;
  label?: string;
}) {
  if (!areAdsRenderable()) return null;

  return <AdSlotFrame desktop={desktop} mobile={mobile} label={label} />;
}
