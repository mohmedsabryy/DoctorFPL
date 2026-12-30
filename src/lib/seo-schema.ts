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
  "https://www.tiktok.com/@doctor.fantasy7",
  "https://t.me/DoctorFPL_AR",
  "https://t.me/DoctorFPL_EN",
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
    ...arMeta.brandAliases,
    enMeta.siteName,
    enMeta.alternateBrand,
    ...enMeta.brandAliases,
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
        description: dict.metadata.description,
        foundingDate: "2026",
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
        "@id": `${origin}${localePath(locale, "/")}#website`,
        url: `${origin}${localePath(locale, "/")}`,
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

type ClubStadium = {
  readonly name: string;
  readonly city: string;
};

/**
 * Official home grounds for Premier League clubs (2026/27 + recent seasons)
 * used strictly inside `SportsEvent.location` JSON-LD so Google Search Console
 * validates every fixture on `/[locale]/fixtures` with zero missing-location
 * errors.
 */
const CLUB_STADIUMS: Readonly<Record<string, ClubStadium>> = {
  ARS: { name: "Emirates Stadium", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  AVL: { name: "Villa Park", city: "Birmingham" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  BOU: { name: "Vitality Stadium", city: "Bournemouth" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  BRE: { name: "Gtech Community Stadium", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  BHA: { name: "Amex Stadium", city: "Brighton" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  BUR: { name: "Turf Moor", city: "Burnley" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  CHE: { name: "Stamford Bridge", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  COV: { name: "Coventry Building Society Arena", city: "Coventry" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  CRY: { name: "Selhurst Park", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  EVE: { name: "Hill Dickinson Stadium", city: "Liverpool" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  FUL: { name: "Craven Cottage", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  HUL: { name: "MKM Stadium", city: "Hull" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  IPS: { name: "Portman Road", city: "Ipswich" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  LEE: { name: "Elland Road", city: "Leeds" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  LEI: { name: "King Power Stadium", city: "Leicester" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  LIV: { name: "Anfield", city: "Liverpool" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  MCI: { name: "Etihad Stadium", city: "Manchester" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  MUN: { name: "Old Trafford", city: "Manchester" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  NEW: { name: "St. James' Park", city: "Newcastle upon Tyne" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  NFO: { name: "The City Ground", city: "Nottingham" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  SHU: { name: "Bramall Lane", city: "Sheffield" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  SOU: { name: "St Mary's Stadium", city: "Southampton" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  SUN: { name: "Stadium of Light", city: "Sunderland" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  TOT: { name: "Tottenham Hotspur Stadium", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  WHU: { name: "London Stadium", city: "London" }, // i18n-exempt: Schema.org SportsEvent venue metadata
  WOL: { name: "Molineux Stadium", city: "Wolverhampton" }, // i18n-exempt: Schema.org SportsEvent venue metadata
};

const MATCH_DURATION_MS = 2 * 60 * 60 * 1000;

export function resolveClubStadiumLocation(
  homeShortName: string,
  homeDisplayName: string
) {
  const key = homeShortName.trim().toUpperCase();
  const known = CLUB_STADIUMS[key];
  return {
    "@type": "Place",
    name: known ? known.name : homeDisplayName,
    address: {
      "@type": "PostalAddress",
      ...(known ? { addressLocality: known.city } : {}),
      addressCountry: "GB",
    },
  };
}

export function computeFixtureEndDate(kickoffTime: string | null): string | null {
  if (!kickoffTime) return null;
  const parsed = Date.parse(kickoffTime);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed + MATCH_DURATION_MS).toISOString();
}

/**
 * Reusable JSON-LD graph (`WebApplication` + `BreadcrumbList`) for flagship
 * public FPL tool pages (`/live`, `/planner`, `/fdr`, `/expected-data`,
 * `/price-changes`, `/lineups`, `/press-conferences`, `/studio`, `/injuries`,
 * `/players`, `/exclusive-teams`), reinforcing Google Search rich context and
 * AI Overview citations across both Arabic and English.
 */
export function buildToolPageStructuredData(params: {
  locale: Locale;
  baseUrl: string;
  path: string;
  name: string;
  description: string;
  breadcrumbName: string;
}) {
  const origin = normalizeOrigin(params.baseUrl);
  const dict = getDictionary(params.locale);
  const homeUrl = `${origin}${localePath(params.locale, "/")}`;
  const pageUrl = `${origin}${localePath(params.locale, params.path)}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${pageUrl}#app`,
        name: params.name,
        description: params.description,
        url: pageUrl,
        applicationCategory: "SportsApplication", // i18n-exempt: Schema.org WebApplication enum
        operatingSystem: "Any", // i18n-exempt: Schema.org WebApplication enum
        inLanguage: params.locale === "ar" ? "ar" : "en",
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        publisher: { "@id": `${origin}/#organization` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${pageUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: dict.nav.home,
            item: homeUrl,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: params.breadcrumbName,
            item: pageUrl,
          },
        ],
      },
    ],
  };
}

/**
 * JSON-LD graph (`ProfilePage` + `Person` + 4-level `BreadcrumbList`) for
 * Exclusive Teams star pages (`/exclusive-teams/[category]/[slug]`).
 */
export function buildExclusiveStarStructuredData(params: {
  locale: Locale;
  baseUrl: string;
  categorySlug: string;
  categoryLabel: string;
  starSlug: string;
  starName: string;
  description: string;
  photoUrl: string | null;
}) {
  const origin = normalizeOrigin(params.baseUrl);
  const dict = getDictionary(params.locale);
  const homeUrl = `${origin}${localePath(params.locale, "/")}`;
  const hubUrl = `${origin}${localePath(params.locale, "/exclusive-teams")}`;
  const categoryUrl = `${origin}${localePath(params.locale, `/exclusive-teams/${params.categorySlug}`)}`;
  const starUrl = `${origin}${localePath(params.locale, `/exclusive-teams/${params.categorySlug}/${params.starSlug}`)}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ProfilePage",
        "@id": `${starUrl}#profile`,
        url: starUrl,
        name: params.starName,
        description: params.description,
        inLanguage: params.locale === "ar" ? "ar" : "en",
        isPartOf: { "@id": `${homeUrl}#website` },
        mainEntity: {
          "@type": "Person",
          "@id": `${starUrl}#person`,
          name: params.starName,
          description: params.description,
          url: starUrl,
          ...(params.photoUrl ? { image: params.photoUrl } : {}),
        },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${starUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: dict.nav.home,
            item: homeUrl,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: dict.nav.exclusiveTeams,
            item: hubUrl,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: params.categoryLabel,
            item: categoryUrl,
          },
          {
            "@type": "ListItem",
            position: 4,
            name: params.starName,
            item: starUrl,
          },
        ],
      },
    ],
  };
}

