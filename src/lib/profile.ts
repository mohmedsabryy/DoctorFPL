import { format } from "@/i18n/dictionaries/en";

export const MAX_NAME_LENGTH = 60;

/** The subset of settings.profile copy this module needs. */
export type NameCopy = { nameRequired: string; nameTooLong: string };

export type NameValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * First letters of the first and last words, or the first letter of the email
 * when there is no name. Never returns an empty string, so the avatar always
 * has something to render.
 */
export function initialsFrom(name: string, email?: string): string {
  const source = name.trim();
  if (source) {
    const words = source.split(/\s+/);
    const first = words[0]?.[0] ?? "";
    const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
    return (first + last).toUpperCase();
  }
  return (email?.trim()[0] ?? "?").toUpperCase();
}

/**
 * Pure so it can be exercised directly, the same way `verifyManager` was split
 * out of the FPL Manager ID action. The action stays a thin session + write
 * layer around this.
 */
export function validateDisplayName(
  raw: string,
  copy: NameCopy
): NameValidation {
  const value = raw.trim();

  if (value.length === 0) {
    return { ok: false, error: copy.nameRequired };
  }
  if (value.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: format(copy.nameTooLong, { max: MAX_NAME_LENGTH }),
    };
  }

  return { ok: true, value };
}
