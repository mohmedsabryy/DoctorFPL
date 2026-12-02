/**
 * Brand and third-party vector marks.
 *
 * - `DoctorFplLogoMark`: Custom 60-degree Hex-Shield Lion topped with an
 *   Electric Pitch Mint Royal Crown carrying a negative-space FPL Rank-Up
 *   Chevron (`▲`). Freestanding without outer circles or background boxes.
 * - `DoctorFplWordmark`: Matched full-height athletic display lockup
 *   (`DOCTOR` + `FPL`).
 * - Google's four-colour "G" and Meta's blue "f" remain unmodified per
 *   third-party brand guidelines.
 */

export const LION_CROWN_D =
  "M 126.7 9.6 Q 128.0 8.0 129.3 9.6 L 152.7 38.4 Q 154.0 40.0 155.8 39.1 L 188.2 22.9 Q 190.0 22.0 189.4 23.9 L 179.0 54.2 Q 178.0 57.0 175.0 56.5 L 133.9 49.1 Q 128.0 48.0 122.1 49.1 L 81.0 56.5 Q 78.0 57.0 77.0 54.2 L 66.6 23.9 Q 66.0 22.0 67.8 22.9 L 100.2 39.1 Q 102.0 40.0 103.3 38.4 Z M 127.4 26.8 Q 128.0 26.0 128.6 26.8 L 142.4 44.2 Q 143.0 45.0 142.1 44.7 L 128.9 40.3 Q 128.0 40.0 127.1 40.3 L 113.9 44.7 Q 113.0 45.0 113.6 44.2 Z";

export const LION_HEX_BODY_D =
  "M 125.1 66.9 Q 128.0 66.0 130.9 66.9 L 174.3 80.2 Q 180.0 82.0 182.7 87.4 L 192.4 106.8 Q 196.0 114.0 191.6 120.7 L 178.2 140.7 Q 176.0 144.0 177.0 147.9 L 180.1 160.2 Q 182.0 168.0 175.4 172.6 L 160.9 182.6 Q 156.0 186.0 150.9 182.8 L 135.7 173.1 Q 134.0 172.0 134.0 170.0 L 134.0 157.0 Q 134.0 155.0 135.7 154.0 L 159.4 139.6 Q 162.0 138.0 160.8 135.3 L 153.7 119.6 Q 152.0 116.0 155.7 114.5 L 183.1 103.4 Q 184.0 103.0 183.0 102.7 L 160.9 96.8 Q 158.0 96.0 155.5 97.7 L 141.7 106.9 Q 140.0 108.0 140.1 110.0 L 141.9 140.0 Q 142.0 142.0 140.2 142.8 L 129.8 147.2 Q 128.0 148.0 126.2 147.2 L 115.8 142.8 Q 114.0 142.0 114.1 140.0 L 115.9 110.0 Q 116.0 108.0 114.3 106.9 L 100.5 97.7 Q 98.0 96.0 95.1 96.8 L 73.0 102.7 Q 72.0 103.0 72.9 103.4 L 100.3 114.5 Q 104.0 116.0 102.3 119.6 L 95.2 135.3 Q 94.0 138.0 96.6 139.6 L 120.3 154.0 Q 122.0 155.0 122.0 157.0 L 122.0 170.0 Q 122.0 172.0 120.3 173.1 L 105.1 182.8 Q 100.0 186.0 95.1 182.6 L 80.6 172.6 Q 74.0 168.0 75.9 160.2 L 79.0 147.9 Q 80.0 144.0 77.8 140.7 L 64.4 120.7 Q 60.0 114.0 63.6 106.8 L 73.3 87.4 Q 76.0 82.0 81.7 80.2 Z M 125.3 185.3 Q 128.0 184.0 130.7 185.3 L 153.5 195.9 Q 158.0 198.0 154.0 201.0 L 131.2 217.6 Q 128.0 220.0 124.8 217.6 L 102.0 201.0 Q 98.0 198.0 102.5 195.9 Z M 125.4 230.5 Q 128.0 232.0 130.6 230.5 L 201.1 188.1 Q 208.0 184.0 208.8 176.0 L 213.4 128.0 Q 214.0 122.0 211.1 116.7 L 193.4 84.6 Q 192.0 82.0 192.4 79.0 L 193.8 68.0 Q 194.0 66.0 195.7 67.1 L 229.0 88.7 Q 234.0 92.0 231.8 97.6 L 222.7 120.1 Q 222.0 122.0 223.4 123.4 L 231.2 131.2 Q 234.0 134.0 233.5 138.0 L 227.3 184.1 Q 226.0 194.0 217.2 198.8 L 130.6 246.6 Q 128.0 248.0 125.4 246.6 L 38.8 198.8 Q 30.0 194.0 28.7 184.1 L 22.5 138.0 Q 22.0 134.0 24.8 131.2 L 32.6 123.4 Q 34.0 122.0 33.3 120.1 L 24.2 97.6 Q 22.0 92.0 27.0 88.7 L 60.3 67.1 Q 62.0 66.0 62.2 68.0 L 63.6 79.0 Q 64.0 82.0 62.6 84.6 L 44.9 116.7 Q 42.0 122.0 42.6 128.0 L 47.2 176.0 Q 48.0 184.0 54.9 188.1 Z";

export function DoctorFplLogoMark({
  className,
  tone = "light",
}: {
  className?: string;
  /** `light` renders white + electric mint (for dark surfaces); `dark` renders navy + emerald (for light surfaces). */
  tone?: "light" | "dark";
}) {
  const crownFill = tone === "light" ? "#00E676" : "#047857";
  const bodyFill = tone === "light" ? "#FFFFFF" : "#0C1E44";

  return (
    <svg
      viewBox="16 4 224 248"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path fill={crownFill} fillRule="evenodd" d={LION_CROWN_D} />
      <path fill={bodyFill} d={LION_HEX_BODY_D} />
    </svg>
  );
}

const WORDMARK_SIZE = {
  sm: "text-lg sm:text-xl",
  md: "text-xl sm:text-2xl",
  lg: "text-2xl sm:text-3xl",
} as const;

export function DoctorFplWordmark({
  tone = "light",
  size = "md",
}: {
  tone?: "light" | "dark";
  size?: keyof typeof WORDMARK_SIZE;
}) {
  const sizeClass = WORDMARK_SIZE[size];

  return (
    <span
      className={`font-lang-wordmark inline-flex items-baseline gap-1 leading-none font-extrabold tracking-tight ${sizeClass}`}
      dir="ltr"
      aria-hidden="true"
    >
      <span className={tone === "light" ? "text-white" : "text-navy"}>
        {/* i18n-exempt: brand wordmark, identical in English and Arabic. */}
        DOCTOR
      </span>
      <span className={tone === "light" ? "text-pitch" : "text-pitch-strong"}>
        {/* i18n-exempt: brand acronym, identical in English and Arabic. */}
        FPL
      </span>
    </span>
  );
}

export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export const FACEBOOK_BRAND_BLUE = "#0866FF";
export const FACEBOOK_MARK_D =
  "M36 18C36 8.059 27.941 0 18 0S0 8.059 0 18c0 8.988 6.585 16.44 15.193 17.796V23.236h-4.54V18h4.54v-3.964c0-4.51 2.686-7.002 6.796-7.002 1.968 0 4.028.351 4.028.351v4.427h-2.269c-2.234 0-2.932 1.386-2.932 2.809V18h4.992l-.798 5.236h-4.194v12.56C29.415 34.44 36 26.988 36 18z";

export function FacebookMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={className}>
      <path fill={FACEBOOK_BRAND_BLUE} d={FACEBOOK_MARK_D} />
    </svg>
  );
}
