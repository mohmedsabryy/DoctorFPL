import type { Locale } from "@/i18n/config";
import { ar } from "@/i18n/dictionaries/ar";
import { en, format, type Dictionary } from "@/i18n/dictionaries/en";

export { format };
export type { Dictionary };

/**
 * Dictionaries are imported statically, not fetched per request.
 *
 * That keeps every page that uses them statically renderable, which is the point
 * of the whole routing arrangement: a lookup that awaited anything would make
 * the layout dynamic and quietly cost the SEO foundation.
 */
const DICTIONARIES: Record<Locale, Dictionary> = { en, ar };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
