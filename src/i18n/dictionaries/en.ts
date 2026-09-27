/**
 * The English dictionary — the source of truth for the shape.
 *
 * `Dictionary` is derived from this object, and the Arabic dictionary is
 * annotated with it, so a missing or misspelled key in Arabic is a COMPILE
 * error rather than a string that silently renders in the wrong language. Same
 * discipline as the closed union on DataBadge's colour: make the mistake
 * impossible rather than detectable.
 *
 * Values are plain `string` (not `as const`) so the Arabic file is not forced to
 * repeat English literals — only the shape.
 *
 * Session 10C moves the remaining hardcoded UI strings in here. What exists now
 * is what the frames need — the header, the footer, the switcher and the
 * document metadata — so the pattern is proven before it is applied wholesale.
 */

export const en = {
  common: {
    siteName: "DoctorFPL",
    language: "Language",
    switchLanguage: "العربية",
    signingIn: "Signing in",
  },
  nav: {
    signIn: "Sign in",
    signUp: "Create account",
    signOut: "Sign out",
    settings: "Settings",
  },
  footer: {
    disclaimer:
      "Independent fan site, not affiliated with or endorsed by the Premier League or Fantasy Premier League.",
    copyright: "© {year} DoctorFPL",
  },
  metadata: {
    title: "DoctorFPL",
    description:
      "FPL fixtures, stats, leaks, expert picks and a full team planner — in English and Arabic.",
  },
};

export type Dictionary = typeof en;

/**
 * Every leaf key, as a dotted path.
 *
 * The `Dictionary` annotation already makes a missing Arabic key a compile
 * error; this exists so the verification script can report WHICH key is missing
 * rather than printing a wall of type text. It takes `object` rather than
 * `Dictionary` because it recurses into nested groups, which are not
 * themselves a whole dictionary.
 */
export function dictionaryKeys(dictionary: object, prefix = ""): string[] {
  return Object.entries(dictionary).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "object" && value !== null
      ? dictionaryKeys(value, path)
      : [path];
  });
}
