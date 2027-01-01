import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import {
  Barlow_Condensed,
  Cairo,
  IBM_Plex_Sans_Arabic,
  Inter,
  Plus_Jakarta_Sans,
} from "next/font/google";
import { ActionFeedbackDialog } from "@/components/action-feedback-dialog";
import { LocaleProvider } from "@/components/locale-provider";
import { NavigationProgressBar } from "@/components/navigation-progress";
import { SentryClientMonitor } from "@/components/sentry-client-monitor";
import { Toaster } from "@/components/ui/sonner";
import { LOCALES, dirFor, htmlLang, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  buildRootStructuredData,
  serializeJsonLd,
} from "@/lib/seo-schema";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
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

/**
 * English display & heading typography.
 *
 * `Plus Jakarta Sans` delivers the crisp, geometric, wide-proportioned sports
 * editorial presence used by premier football platforms (PremierLeague.com,
 * FotMob, Fantasy Football Hub), paired with `Inter` for razor-sharp UI & data.
 */
const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

/**
 * Arabic editorial & UI typography.
 *
 * `IBM Plex Sans Arabic` carries both long-form editorial articles and data-dense
 * FPL interfaces with balanced proportions, zero letter fragmentation, and
 * optically matched Latin digits inside Arabic sentences.
 */
const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic-sans",
  display: "swap",
});

const cairoVerdict = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["700", "800", "900"],
  variable: "--font-verdict-display",
  display: "swap",
});

/**
 * Absolute URLs (OG images, canonical links) resolve against this. It must be
 * set in production — `NEXT_PUBLIC_APP_URL` on Hetzner/Vercel — or social
 * previews will point at localhost. In production we fall back safely to the
 * canonical custom domain; locally we keep localhost.
 */
const appUrl =
  process.env.NEXT_PUBLIC_APP_URL?.trim() ||
  (process.env.NODE_ENV === "production"
    ? "https://doctorfpl.com"
    : "http://localhost:3000");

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

  const ogImageUrl = `/api/og?locale=${locale}`;

  return {
    metadataBase: new URL(appUrl),
    applicationName: dictionary.metadata.siteName,
    title: dictionary.metadata.title,
    description: dictionary.metadata.description,
    keywords: [...dictionary.metadata.keywords],
    authors: [{ name: dictionary.metadata.siteName, url: appUrl }],
    creator: dictionary.metadata.siteName,
    publisher: dictionary.metadata.siteName,
    formatDetection: {
      telephone: false,
      date: false,
      address: false,
      email: false,
    },
    other: {
      google: "notranslate",
    },
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
        { url: "/icon-48.png", sizes: "48x48", type: "image/png" },
        { url: "/icon-96.png", sizes: "96x96", type: "image/png" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
        { url: "/icon.svg", type: "image/svg+xml" },
      ],
      shortcut: [{ url: "/favicon.ico" }],
      apple: [
        { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      ],
    },
    openGraph: {
      type: "website",
      siteName: dictionary.metadata.siteName,
      locale: locale === "ar" ? "ar_EG" : "en_GB",
      title: dictionary.metadata.title,
      description: dictionary.metadata.description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: dictionary.metadata.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: dictionary.metadata.title,
      description: dictionary.metadata.description,
      images: [ogImageUrl],
    },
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
  const structuredData = serializeJsonLd(
    buildRootStructuredData(locale, resolvePublicSiteBaseUrl())
  );

  return (
    <html
      lang={language}
      dir={direction}
      translate="no"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${inter.variable} ${barlowCondensed.variable} ${ibmPlexArabic.variable} ${cairoVerdict.variable}`}
    >
      <head>
        <link
          rel="preconnect"
          href="https://resources.premierleague.com"
          crossOrigin="anonymous"
        />
        <link
          rel="dns-prefetch"
          href="https://resources.premierleague.com"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: structuredData }}
        />
      </head>
      <body className="flex min-h-dvh flex-col">
        <LocaleProvider initialLocale={locale}>
          <Suspense fallback={null}>
            <NavigationProgressBar />
          </Suspense>
          <SentryClientMonitor />
          {children}
          {/* Mounted once at the root so both route groups share one feedback host,
              and so it survives the /[locale] move without being duplicated. */}
          <ActionFeedbackDialog locale={locale} />
          <Toaster />
        </LocaleProvider>
      </body>
    </html>
  );
}
