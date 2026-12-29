/**
 * Verified 2026/27 Premier League head coaches catalog for Doctor Studio.
 *
 * Maps every Premier League club short code to its verified manager name
 * (English & Arabic) and local same-origin transparent WebP cutout under
 * `public/images/managers/{slug}.webp` (all 20 clubs verified).
 */

export type PlManagerCatalogEntry = {
  clubShort: string;
  /** Short nameplate display name (e.g. `Arteta`, `Xabi Alonso`). */
  displayName: string;
  /** Full manager name for search & picker subtitle. */
  fullName: string;
  /** Natural Pan-Arab FPL Arabic display name. */
  nameAr: string;
  /** Local verified cutout path when present under `public/images/managers/`. */
  imageSrc: string | null;
};

export const PL_2026_MANAGERS_BY_CLUB: Record<string, PlManagerCatalogEntry> = {
  ARS: {
    clubShort: "ARS",
    displayName: "Arteta", // i18n-exempt: Premier League manager proper name
    fullName: "Mikel Arteta", // i18n-exempt: Premier League manager proper name
    nameAr: "ميكيل أرتيتا",
    imageSrc: "/images/managers/ars.webp",
  },
  AVL: {
    clubShort: "AVL",
    displayName: "Emery", // i18n-exempt: Premier League manager proper name
    fullName: "Unai Emery", // i18n-exempt: Premier League manager proper name
    nameAr: "أوناي إيمري",
    imageSrc: "/images/managers/avl.webp",
  },
  BHA: {
    clubShort: "BHA",
    displayName: "Hürzeler", // i18n-exempt: Premier League manager proper name
    fullName: "Fabian Hürzeler", // i18n-exempt: Premier League manager proper name
    nameAr: "فابيان هورتسيلر",
    imageSrc: "/images/managers/bha.webp",
  },
  BOU: {
    clubShort: "BOU",
    displayName: "Marco Rose", // i18n-exempt: Premier League manager proper name
    fullName: "Marco Rose", // i18n-exempt: Premier League manager proper name
    nameAr: "ماركو روزه",
    imageSrc: "/images/managers/bou.webp",
  },
  BRE: {
    clubShort: "BRE",
    displayName: "Andrews", // i18n-exempt: Premier League manager proper name
    fullName: "Keith Andrews", // i18n-exempt: Premier League manager proper name
    nameAr: "كيث أندروز",
    imageSrc: "/images/managers/bre.webp",
  },
  CHE: {
    clubShort: "CHE",
    displayName: "Xabi Alonso", // i18n-exempt: Premier League manager proper name
    fullName: "Xabi Alonso", // i18n-exempt: Premier League manager proper name
    nameAr: "تشابي ألونسو",
    imageSrc: "/images/managers/che.webp",
  },
  COV: {
    clubShort: "COV",
    displayName: "Lampard", // i18n-exempt: Premier League manager proper name
    fullName: "Frank Lampard", // i18n-exempt: Premier League manager proper name
    nameAr: "فرانك لامبارد",
    imageSrc: "/images/managers/cov.webp",
  },
  CRY: {
    clubShort: "CRY",
    displayName: "Thomas Frank", // i18n-exempt: Premier League manager proper name
    fullName: "Thomas Frank", // i18n-exempt: Premier League manager proper name
    nameAr: "توماس فرانك",
    imageSrc: "/images/managers/cry.webp?v=2",
  },
  EVE: {
    clubShort: "EVE",
    displayName: "Moyes", // i18n-exempt: Premier League manager proper name
    fullName: "David Moyes", // i18n-exempt: Premier League manager proper name
    nameAr: "ديفيد مويس",
    imageSrc: "/images/managers/eve.webp",
  },
  FUL: {
    clubShort: "FUL",
    displayName: "Arbeloa", // i18n-exempt: Premier League manager proper name
    fullName: "Álvaro Arbeloa", // i18n-exempt: Premier League manager proper name
    nameAr: "ألفارو أربيلوا",
    imageSrc: "/images/managers/ful.webp",
  },
  HUL: {
    clubShort: "HUL",
    displayName: "Jakirović", // i18n-exempt: Premier League manager proper name
    fullName: "Sergej Jakirović", // i18n-exempt: Premier League manager proper name
    nameAr: "سيرجي ياكيروفيتش",
    imageSrc: "/images/managers/hul.webp",
  },
  IPS: {
    clubShort: "IPS",
    displayName: "Aluko", // i18n-exempt: Premier League manager proper name
    fullName: "Sone Aluko", // i18n-exempt: Premier League manager proper name
    nameAr: "سوني ألوكو",
    imageSrc: "/images/managers/ips.webp?v=2",
  },
  LEE: {
    clubShort: "LEE",
    displayName: "Farke", // i18n-exempt: Premier League manager proper name
    fullName: "Daniel Farke", // i18n-exempt: Premier League manager proper name
    nameAr: "دانييل فاركه",
    imageSrc: "/images/managers/lee.webp",
  },
  LIV: {
    clubShort: "LIV",
    displayName: "Iraola", // i18n-exempt: Premier League manager proper name
    fullName: "Andoni Iraola", // i18n-exempt: Premier League manager proper name
    nameAr: "أندوني إيرولا",
    imageSrc: "/images/managers/liv.webp",
  },
  MCI: {
    clubShort: "MCI",
    displayName: "Maresca", // i18n-exempt: Premier League manager proper name
    fullName: "Enzo Maresca", // i18n-exempt: Premier League manager proper name
    nameAr: "إنزو ماريسكا",
    imageSrc: "/images/managers/mci.webp",
  },
  MUN: {
    clubShort: "MUN",
    displayName: "Pochettino", // i18n-exempt: Premier League manager proper name
    fullName: "Mauricio Pochettino", // i18n-exempt: Premier League manager proper name
    nameAr: "ماوريسيو بوتشيتينو",
    imageSrc: "/images/managers/mun.webp",
  },
  NEW: {
    clubShort: "NEW",
    displayName: "Jaissle", // i18n-exempt: Premier League manager proper name
    fullName: "Matthias Jaissle", // i18n-exempt: Premier League manager proper name
    nameAr: "ماتياس يايسله",
    imageSrc: "/images/managers/new.webp",
  },
  NFO: {
    clubShort: "NFO",
    displayName: "Glasner", // i18n-exempt: Premier League manager proper name
    fullName: "Oliver Glasner", // i18n-exempt: Premier League manager proper name
    nameAr: "أوليفر غلاسنر",
    imageSrc: "/images/managers/nfo.webp",
  },
  SUN: {
    clubShort: "SUN",
    displayName: "Le Bris", // i18n-exempt: Premier League manager proper name
    fullName: "Régis Le Bris", // i18n-exempt: Premier League manager proper name
    nameAr: "ريجيس لو بريس",
    imageSrc: "/images/managers/sun.webp",
  },
  TOT: {
    clubShort: "TOT",
    displayName: "De Zerbi", // i18n-exempt: Premier League manager proper name
    fullName: "Roberto De Zerbi", // i18n-exempt: Premier League manager proper name
    nameAr: "روبرتو دي زيربي",
    imageSrc: "/images/managers/tot.webp",
  },
};

export function resolveClubManagerMeta(
  shortName: string
): PlManagerCatalogEntry | null {
  return PL_2026_MANAGERS_BY_CLUB[shortName.toUpperCase()] ?? null;
}
