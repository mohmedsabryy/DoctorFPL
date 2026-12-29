/**
 * Official 2026/27 Premier League manager portrait catalog for the mobile
 * Sections `Press Conferences` broadcast card.
 *
 * Uses verified locally optimized transparent WebP cutouts under
 * `public/images/managers/`.
 */

export type SectionManagerSlug =
  | "ars"
  | "avl"
  | "bha"
  | "bou"
  | "bre"
  | "che"
  | "cov"
  | "cry"
  | "eve"
  | "ful"
  | "hul"
  | "ips"
  | "lee"
  | "liv"
  | "mci"
  | "new"
  | "nfo"
  | "sun"
  | "tot";

export type SectionManagerEntry = {
  slug: SectionManagerSlug;
  /** Local optimized transparent cutout path under `/images/managers/`. */
  imageSrc: string;
  /** Official Premier League club crest code (for subtle background watermark). */
  clubCode: number;
  /** Club-matched broadcast gradient class defined in `globals.css`. */
  gradientClass: string;
};

export const SECTION_MANAGERS: readonly SectionManagerEntry[] = [
  {
    slug: "ars",
    imageSrc: "/images/managers/ars.webp",
    clubCode: 3,
    gradientClass: "sections-mgr-ars",
  },
  {
    slug: "avl",
    imageSrc: "/images/managers/avl.webp",
    clubCode: 7,
    gradientClass: "sections-mgr-avl",
  },
  {
    slug: "bha",
    imageSrc: "/images/managers/bha.webp",
    clubCode: 36,
    gradientClass: "sections-mgr-bha",
  },
  {
    slug: "bou",
    imageSrc: "/images/managers/bou.webp",
    clubCode: 91,
    gradientClass: "sections-mgr-bou",
  },
  {
    slug: "bre",
    imageSrc: "/images/managers/bre.webp",
    clubCode: 94,
    gradientClass: "sections-mgr-bre",
  },
  {
    slug: "che",
    imageSrc: "/images/managers/che.webp",
    clubCode: 8,
    gradientClass: "sections-mgr-che",
  },
  {
    slug: "cov",
    imageSrc: "/images/managers/cov.webp",
    clubCode: 9,
    gradientClass: "sections-mgr-cov",
  },
  {
    slug: "cry",
    imageSrc: "/images/managers/cry.webp?v=2",
    clubCode: 31,
    gradientClass: "sections-mgr-cry",
  },
  {
    slug: "eve",
    imageSrc: "/images/managers/eve.webp",
    clubCode: 11,
    gradientClass: "sections-mgr-eve",
  },
  {
    slug: "ful",
    imageSrc: "/images/managers/ful.webp",
    clubCode: 54,
    gradientClass: "sections-mgr-ful",
  },
  {
    slug: "hul",
    imageSrc: "/images/managers/hul.webp",
    clubCode: 88,
    gradientClass: "sections-mgr-hul",
  },
  {
    slug: "ips",
    imageSrc: "/images/managers/ips.webp?v=2",
    clubCode: 40,
    gradientClass: "sections-mgr-ips",
  },
  {
    slug: "lee",
    imageSrc: "/images/managers/lee.webp",
    clubCode: 2,
    gradientClass: "sections-mgr-lee",
  },
  {
    slug: "liv",
    imageSrc: "/images/managers/liv.webp",
    clubCode: 14,
    gradientClass: "sections-mgr-liv",
  },
  {
    slug: "mci",
    imageSrc: "/images/managers/mci.webp",
    clubCode: 43,
    gradientClass: "sections-mgr-mci",
  },
  {
    slug: "new",
    imageSrc: "/images/managers/new.webp",
    clubCode: 4,
    gradientClass: "sections-mgr-new",
  },
  {
    slug: "nfo",
    imageSrc: "/images/managers/nfo.webp",
    clubCode: 17,
    gradientClass: "sections-mgr-nfo",
  },
  {
    slug: "sun",
    imageSrc: "/images/managers/sun.webp",
    clubCode: 56,
    gradientClass: "sections-mgr-sun",
  },
  {
    slug: "tot",
    imageSrc: "/images/managers/tot.webp",
    clubCode: 6,
    gradientClass: "sections-mgr-tot",
  },
] as const;

export type ClubManagerSlug = SectionManagerSlug | "mun";

export type ClubManagerVisual = {
  slug: ClubManagerSlug | null;
  /** Local optimized transparent cutout path under `/images/managers/{slug}.webp`. */
  imageSrc: string | null;
  /** Club-matched broadcast gradient class defined in `globals.css`. */
  gradientClass: string;
};

const ALL_CLUB_MANAGER_SLUGS = new Set<string>([
  "ars",
  "avl",
  "bha",
  "bou",
  "bre",
  "che",
  "cov",
  "cry",
  "eve",
  "ful",
  "hul",
  "ips",
  "lee",
  "liv",
  "mci",
  "mun",
  "new",
  "nfo",
  "sun",
  "tot",
]);

/** Bump per-club version whenever a manager cutout is replaced so immutable CDN/browser caches refresh immediately. */
const MANAGER_ASSET_VERSION: Partial<Record<ClubManagerSlug, number>> = {
  cry: 2,
  ips: 2,
};

/**
 * Resolves the club-matched broadcast gradient and manager cutout path
 * (`/images/managers/{slug}.webp`) for any of the 20 Premier League clubs
 * (including `MUN` & `CRY` so manually dropped portraits light up immediately
 * while gracefully falling back when not yet present).
 */
export function getClubManagerVisual(
  shortName: string | null | undefined
): ClubManagerVisual {
  const normalized = shortName?.trim().toLowerCase() ?? "";
  if (ALL_CLUB_MANAGER_SLUGS.has(normalized)) {
    const slug = normalized as ClubManagerSlug;
    const version = MANAGER_ASSET_VERSION[slug];
    return {
      slug,
      imageSrc: version
        ? `/images/managers/${slug}.webp?v=${version}`
        : `/images/managers/${slug}.webp`,
      gradientClass: `sections-mgr-${slug}`,
    };
  }
  return {
    slug: null,
    imageSrc: null,
    gradientClass: "bg-navy-deep",
  };
}

/**
 * Picks a fresh random index from `SECTION_MANAGERS`, avoiding repeating the
 * immediately preceding manager when more than one entry is available.
 */
export function pickNextRandomManagerIndex(previousIndex: number): number {
  const count = SECTION_MANAGERS.length;
  if (count <= 1) return 0;
  let next = Math.floor(Math.random() * count);
  if (next === previousIndex) {
    next = (next + 1 + Math.floor(Math.random() * (count - 1))) % count;
  }
  return next;
}
