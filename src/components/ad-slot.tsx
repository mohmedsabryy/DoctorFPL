import { AdSlotFrame, type AdFormat } from "@/components/ad-slot-frame";

/**
 * The single abstraction every ad placement goes through, so the network can be
 * swapped (AdSense now, Ezoic or Mediavine later) without touching page code.
 *
 * Default OFF unless `NEXT_PUBLIC_ADS_ENABLED === "true"`. When off, renders
 * nothing (`null`) so zero empty reserved boxes appear before launch.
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
  if (process.env.NEXT_PUBLIC_ADS_ENABLED !== "true") return null;

  return <AdSlotFrame desktop={desktop} mobile={mobile} label={label} />;
}
