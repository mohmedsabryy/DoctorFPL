import { Container } from "@/components/container";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Site footer — one quiet legal line.
 *
 * The non-affiliation disclaimer is a legal requirement (AdSense and Premier
 * League trademark risk), so it appears on EVERY page including the auth routes,
 * where it must not compete with a focused form.
 *
 * Layout:
 * - Desktop: a single centred row. `justify-between` was wrong here — two short
 *   strings stretched across a 1152px container manufacture a void between them.
 * - Mobile: stacked and centred.
 * - `flex-wrap` is what makes longer text safe: Arabic legal copy runs
 *   materially longer than English, and when the pair no longer fits one line
 *   both items wrap into two centred lines with no structural change. A grid
 *   would force a column split that Arabic length would break.
 * - Nothing sets truncate/overflow-hidden/fixed heights, so no text can clip.
 *
 * Bottom padding is 48px on mobile so a floating bottom overlay (today the
 * Next.js dev badge, later the mobile ad anchor and consent banner) does not sit
 * on top of the text. `env(safe-area-inset-bottom)` is deliberately NOT used:
 * the viewport does not set `viewport-fit=cover`, so iOS already keeps the
 * layout inside the safe area. Add the inset at the moment we opt into
 * `viewport-fit=cover` for a full-bleed layout.
 *
 * Still no privacy-policy or consent-settings link: those pages belong to the
 * launch-hardening work, and linking to a route that does not exist would be
 * worse than omitting it.
 */
export function SiteFooter({ locale }: { locale: Locale }) {
  const dictionary = getDictionary(locale);
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border bg-background">
      <Container className="flex flex-col items-center gap-2 pt-6 pb-12 text-center text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:justify-center sm:gap-x-6 sm:pb-6">
        <p>{dictionary.footer.disclaimer}</p>
        <p>{dictionary.footer.copyright.replace("{year}", String(year))}</p>
      </Container>
    </footer>
  );
}
