/**
 * Third-party brand marks.
 *
 * These are the ONLY place in the app with colour literals outside the token
 * layer, and the reason is that the colours are not ours to choose: Google's
 * four-colour "G" and Meta's blue "f" must not be recoloured or restyled, which
 * is exactly what mapping them to our tokens would do. The file contains
 * nothing but those marks, so the exemption cannot hide anything else.
 *
 * Both are drawn at 20px in use. Google's guidelines put the minimum height of
 * the G at 18px, so 20px clears it with the clear space the button padding
 * provides. Each is aria-hidden: the button's own text already names the
 * provider, and announcing the logo too would just repeat it.
 */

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
