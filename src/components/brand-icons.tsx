/**
 * Brand and third-party vector marks.
 *
 * Google's four-colour "G" and Meta's blue "f" must not be recoloured or
 * restyled, and DoctorFPL's tactical shield crest uses its fixed brand colours
 * so it stays sharp on both dark and light surfaces. Each mark is aria-hidden
 * when paired with visible wordmark or button text.
 */

export function DoctorFplLogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path
        d="M16 1.5L28.5 6.8V16.6C28.5 23.4 23.2 28.4 16 30.5C8.8 28.4 3.5 23.4 3.5 16.6V6.8L16 1.5Z"
        fill="#0B1E42"
      />
      <path
        d="M16 3L27 7.7V16.5C27 22.4 22.3 26.8 16 28.7C9.7 26.8 5 22.4 5 16.5V7.7L16 3Z"
        stroke="#38BDF8"
        strokeOpacity="0.55"
        strokeWidth="1.2"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9 10H14.6C18.5 10 21 12.4 21 16.6C21 20.8 18.5 23.2 14.6 23.2H9V10ZM12.2 12.9V20.3H14.4C16.8 20.3 18.1 18.9 18.1 16.6C18.1 14.3 16.8 12.9 14.4 12.9H12.2Z"
        fill="#FFFFFF"
      />
      <path
        d="M18.2 9.4L24.6 8.8L24 15.2L21.9 13.1L15.6 19.4L13.9 17.7L20.2 11.4L18.2 9.4Z"
        fill="#38BDF8"
        stroke="#0B1E42"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function DoctorFplWordmark({
  tone = "light",
}: {
  tone?: "light" | "dark";
}) {
  return (
    <span className="inline-flex items-center gap-1.5" dir="ltr" aria-hidden="true">
      <span
        className={
          tone === "light"
            ? "font-heading text-xl font-extrabold tracking-tight text-white"
            : "font-heading text-xl font-extrabold tracking-tight text-navy"
        }
      >
        {/* i18n-exempt: brand wordmark, identical in English and Arabic. */}
        DOCTOR
      </span>
      <span className="rounded-sm bg-sky-bright px-1.5 py-0.5 font-heading text-xs font-extrabold tracking-wider text-navy">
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

export function FacebookMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={className}>
      {/* Meta's logo file: the disc and the f as one path, with the letter cut
          out of the disc, and the current brand blue rather than the pre-2023
          #1877F2. Proportions are the file's own - the f occupies just under
          half the width, which is what makes it read as the mark. */}
      <path
        fill="#0866FF"
        d="M36 18C36 8.059 27.941 0 18 0S0 8.059 0 18c0 8.988 6.585 16.44 15.193 17.796V23.236h-4.54V18h4.54v-3.964c0-4.51 2.686-7.002 6.796-7.002 1.968 0 4.028.351 4.028.351v4.427h-2.269c-2.234 0-2.932 1.386-2.932 2.809V18h4.992l-.798 5.236h-4.194v12.56C29.415 34.44 36 26.988 36 18z"
      />
    </svg>
  );
}
