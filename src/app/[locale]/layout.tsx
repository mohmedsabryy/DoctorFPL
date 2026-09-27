import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Barlow_Condensed, IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { LOCALES, dirFor, htmlLang, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import "../globals.css";

/**
 * This IS the root layout.
 *
 * `<html>` has to carry `lang` and `dir`, and those are per-locale — so the
 * layout that renders `<html>` must be the one that can read the locale, which
 * means it lives at `app/[locale]/` and there is no `app/layout.tsx`. That only
 * works because every page is under this segment; the API route handler is not,
 * and route handlers need no layout.
 */

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/**
 * Arabic text face.
 *
 * Applied through the `[dir="rtl"]` rebind in globals.css, which is live now
 * that `dir` follows the locale (10C-3): on /ar, --font-sans and --font-heading
 * both resolve to IBM Plex Sans Arabic, because Barlow Condensed has no Arabic
 * glyphs at all.
 *
 * Weights stop at 700 — IBM Plex Sans Arabic has no 800, and our headings use
 * font-extrabold. In Arabic the browser resolves 800 to the closest face, which
 * is 700, and that is the intended outcome rather than a fallback to accept:
 * there is no heavier real weight to ask for. 700 is included for exactly that.
 */
const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic",
  display: "swap",
});

/**
 * Absolute URLs (OG images, canonical links) resolve against this. It must be
 * set in production — `NEXT_PUBLIC_APP_URL` on Vercel — or social previews will
 * point at localhost. The fallback keeps local development correct.
 */
const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // White, matching the header. Navy here would tint the browser chrome for
  // every visitor, including on the pages that are not navy.
  themeColor: "#FFFFFF",
  colorScheme: "light",
  // Deliberately NOT setting viewport-fit=cover: the layout stays inside the
  // iOS safe area, which is why the footer needs no env(safe-area-inset-*).
  // Add it — and the inset — together, when a full-bleed layout needs it.
};

/**
 * Both locales are prerendered at build time. This is the line that keeps the
 * SEO foundation intact: without it, a dynamic segment makes every page render
 * on demand and ISR silently stops applying.
 */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

/** Only the two locales exist; /fr/... is a 404, not an on-demand render. */
export const dynamicParams = false;

type LocaleParams = { params: Promise<{ locale: string }> };

export async function generateMetadata({
  params,
}: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};

  const dictionary = getDictionary(locale);

  return {
    metadataBase: new URL(appUrl),
    title: dictionary.metadata.title,
    description: dictionary.metadata.description,
  };
}

export default async function LocaleLayout({
  children,
  params,
}: LocaleParams & { children: ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  /**
   * 10C-3 — the flip. Both attributes now follow the locale.
   *
   * `lang` and `dir` describe the text that is actually on the page, and until
   * this session that text was English on both locales: English copy in a
   * right-to-left box is "inverted English", and `lang="ar"` on English text
   * makes screen readers pick an Arabic voice for it. The Arabic strings landed
   * in 10C-1, so the attributes can finally tell the truth.
   *
   * This is also what activates the `[dir="rtl"]` font rebind in globals.css —
   * `htmlLang` and `dirFor` already returned the right values in 10A; this was
   * the one boolean, not unfinished work.
   */
  const direction = dirFor(locale);
  const language = htmlLang(locale);

  return (
    <html
      lang={language}
      dir={direction}
      className={`${barlowCondensed.variable} ${inter.variable} ${ibmPlexSansArabic.variable}`}
    >
      <body className="flex min-h-dvh flex-col">
        {children}
        {/* Mounted once at the root so both route groups share one toast host,
            and so it survives the /[locale] move without being duplicated. */}
        <Toaster />
      </body>
    </html>
  );
}
