import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Official social profile URLs linked to the DoctorFPL / دكتور فانتازي entity
 * in Organization JSON-LD (`sameAs`), helping Google Knowledge Graph & AI
 * Overview connect the website directly to the brand's official channels.
 */
export const SITE_SOCIAL_URLS = [
  "https://www.facebook.com/share/1ATuBqX5TL/",
  "https://x.com/FPLFantasyDoc",
] as const;

const CONTACT_EMAIL = "mailto:contact@doctorfpl.com";

function normalizeOrigin(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function buildAlternateNames(primaryName: string): string[] {
  const arMeta = getDictionary("ar").metadata;
  const enMeta = getDictionary("en").metadata;
  const candidates = [
    arMeta.siteName,
    enMeta.siteName,
    enMeta.alternateBrand,
  ];
  return Array.from(new Set(candidates.filter((name) => name !== primaryName)));
}

/**
 * Root-level JSON-LD graph (`Organization` + `WebSite`) emitted on every page
 * so Google Search picks up the exact localized Site Name (`دكتور فانتازي` in
 * Arabic, `DoctorFPL` in English), the 512x512 square PNG brand logo, social
 * identity (`sameAs`), and the live player search endpoint.
 */
export function buildRootStructuredData(locale: Locale, baseUrl: string) {
  const origin = normalizeOrigin(baseUrl);
  const dict = getDictionary(locale);
  const siteName = dict.metadata.siteName;
  const alternateName = buildAlternateNames(siteName);
  const logoUrl = `${origin}/icon-512.png`;
  const searchUrlTemplate = `${origin}${localePath(locale, "/players")}?q={search_term_string}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: siteName,
        alternateName,
        url: `${origin}/`,
        logo: {
          "@type": "ImageObject",
          "@id": `${origin}/#logo`,
          url: logoUrl,
          contentUrl: logoUrl,
          width: 512,
          height: 512,
          caption: siteName,
        },
        image: { "@id": `${origin}/#logo` },
        email: CONTACT_EMAIL,
        sameAs: [...SITE_SOCIAL_URLS],
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: `${origin}/`,
        name: siteName,
        alternateName,
        description: dict.metadata.description,
        inLanguage: locale === "ar" ? "ar" : "en",
        publisher: { "@id": `${origin}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: searchUrlTemplate,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

/**
 * Homepage primary navigation graph (`ItemList` of `SiteNavigationElement`)
 * exposing DoctorFPL's flagship public hubs cleanly to Googlebot to reinforce
 * Sitelinks eligibility alongside the XML sitemap and header navigation.
 */
export function buildHomeNavigationStructuredData(
  locale: Locale,
  baseUrl: string
) {
  const origin = normalizeOrigin(baseUrl);
  const dict = getDictionary(locale);

  const items: ReadonlyArray<{ path: string; name: string }> = [
    { path: "/live", name: dict.nav.live },
    { path: "/planner", name: dict.nav.planner },
    { path: "/expected-data", name: dict.nav.expectedData },
    { path: "/price-changes", name: dict.nav.priceChangesFull },
    { path: "/players", name: dict.nav.players },
    { path: "/fixtures", name: dict.nav.fixtures },
    { path: "/ask", name: dict.nav.askDoctor },
    { path: "/exclusive-teams", name: dict.nav.exclusiveTeams },
  ];

  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${origin}${localePath(locale, "/")}#main-navigation`,
    name: dict.nav.moreMenuTitle,
    itemListElement: items.map((item, index) => ({
      "@type": "SiteNavigationElement",
      position: index + 1,
      name: item.name,
      url: `${origin}${localePath(locale, item.path)}`,
    })),
  };
}

/** Safely serializes JSON-LD for `<script type="application/ld+json">`. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
