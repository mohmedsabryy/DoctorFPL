import { LION_CROWN_D, LION_HEX_BODY_D } from "@/components/brand-icons";
import { cn } from "@/lib/utils";

/**
 * Bespoke DoctorFPL Hex-Shield Tactical Emblem for Ask Doctor.
 * Uses the signature Hex-Shield Lion with subtle broadcast signal rings —
 * zero generic robots, zero medical icons, 100% tokenized colours.
 */
export function AskDoctorEmblem({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-24 -24 304 304"
      fill="none"
      aria-hidden="true"
      className={cn("size-12 shrink-0", className)}
    >
      <circle
        cx="128"
        cy="128"
        r="140"
        fill="var(--color-navy-deep)"
      />
      <circle
        cx="128"
        cy="128"
        r="134"
        stroke="var(--color-pitch)"
        strokeOpacity="0.45"
        strokeWidth="3"
        strokeDasharray="16 10"
      />
      <path d={LION_HEX_BODY_D} fill="var(--color-white)" />
      <path d={LION_CROWN_D} fill="var(--color-pitch)" />
    </svg>
  );
}

/**
 * Compact vector icon used in the SiteHeader Ask Doctor CTA pill and message
 * avatar chips (Hex-Shield badge + signal pulse dot).
 */
export function AskDoctorIcon({
  className,
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
    >
      <path
        d="M12 2.5L20 7.1V16.3L12 20.9L4 16.3V7.1L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 13.6L12 9.4L15.2 13.6"
        // i18n-exempt: SVG CSS colour keyword
        stroke={inverted ? "currentColor" : "var(--color-pitch)"}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="12"
        cy="15.8"
        r="1.35"
        // i18n-exempt: SVG CSS colour keyword
        fill={inverted ? "currentColor" : "var(--color-sky-bright)"}
      />
    </svg>
  );
}
