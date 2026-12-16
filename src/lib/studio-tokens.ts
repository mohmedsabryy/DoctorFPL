import { STUDIO_CLUB_TOKEN_KEYS } from "@/lib/studio-types";

export type ResolvedStudioTokens = {
  navyDeep: string;
  navy: string;
  navyLight: string;
  navySurface: string;
  fplViolet: string;
  pitch: string;
  pitchStrong: string;
  skyBright: string;
  action: string;
  gold: string;
  fplWarnYellow: string;
  dreamStarFill: string;
  dreamStarEdge: string;
  danger: string;
  white: string;
  canvas: string;
  slate100: string;
  slate200: string;
  slate300: string;
  slate500: string;
  slate700: string;
  slate900: string;
  turfA: string;
  turfB: string;
  dugout: string;
  fplCyan: string;
  fplBlue: string;
  fplIndigo: string;
  fplBannerViolet: string;
  fplInk: string;
  fplBar: string;
  fplBarDeep: string;
  fplIndigoDeep: string;
  fplMagenta: string;
  fplMint: string;
  plPlum: string;
  plPlumDark: string;
  plPlumMid: string;
  plViolet: string;
  plVioletBright: string;
  plCyan: string;
  plOrange: string;
  plPink: string;
  plRose: string;
  plCrimson: string;
  plPurple: string;
  plLime: string;
  plGreen: string;
  plTeal: string;
  plTealDeep: string;
  pearl: string;
  carbon: string;
  carbonMid: string;
  fdr1: string;
  fdr2: string;
  fdr3: string;
  fdr4: string;
  fdr5: string;
  clubs: Record<string, string>;
};

function readVar(styles: CSSStyleDeclaration, name: string): string {
  return styles.getPropertyValue(name).trim();
}

/**
 * Reads all Doctor Studio colors directly from Layer-1 CSS custom properties
 * in `globals.css` so the Canvas2D exporter stays 100% synced with design tokens.
 */
export function readStudioTokens(): ResolvedStudioTokens {
  const styles = window.getComputedStyle(document.documentElement);

  const clubs: Record<string, string> = {};
  for (const [shortName, cssVar] of Object.entries(STUDIO_CLUB_TOKEN_KEYS)) {
    const val = readVar(styles, cssVar);
    if (val) clubs[shortName] = val;
  }

  return {
    navyDeep: readVar(styles, "--color-navy-deep"),
    navy: readVar(styles, "--color-navy"),
    navyLight: readVar(styles, "--color-navy-light"),
    navySurface: readVar(styles, "--color-navy-surface"),
    fplViolet: readVar(styles, "--color-fpl-violet"),
    pitch: readVar(styles, "--color-pitch"),
    pitchStrong: readVar(styles, "--color-pitch-strong"),
    skyBright: readVar(styles, "--color-sky-bright"),
    action: readVar(styles, "--color-action"),
    gold: readVar(styles, "--color-gold"),
    fplWarnYellow: readVar(styles, "--color-fpl-warn-yellow"),
    dreamStarFill: readVar(styles, "--color-dream-star-fill"),
    dreamStarEdge: readVar(styles, "--color-dream-star-edge"),
    danger: readVar(styles, "--color-danger"),
    white: readVar(styles, "--color-white"),
    canvas: readVar(styles, "--color-canvas"),
    slate100: readVar(styles, "--color-slate-100"),
    slate200: readVar(styles, "--color-slate-200"),
    slate300: readVar(styles, "--color-slate-300"),
    slate500: readVar(styles, "--color-slate-500"),
    slate700: readVar(styles, "--color-slate-700"),
    slate900: readVar(styles, "--color-slate-900"),
    turfA: readVar(styles, "--color-turf-stripe-a"),
    turfB: readVar(styles, "--color-turf-stripe-b"),
    dugout: readVar(styles, "--color-dugout"),
    fplCyan: readVar(styles, "--color-fpl-banner-cyan"),
    fplBlue: readVar(styles, "--color-fpl-banner-blue"),
    fplIndigo: readVar(styles, "--color-fpl-banner-indigo"),
    fplBannerViolet: readVar(styles, "--color-fpl-banner-violet"),
    fplInk: readVar(styles, "--color-fpl-banner-ink"),
    fplBar: readVar(styles, "--color-studio-fpl-bar"),
    fplBarDeep: readVar(styles, "--color-studio-fpl-bar-deep"),
    fplIndigoDeep: readVar(styles, "--color-studio-fpl-indigo-deep"),
    fplMagenta: readVar(styles, "--color-studio-fpl-magenta"),
    fplMint: readVar(styles, "--color-studio-fpl-mint"),
    plPlum: readVar(styles, "--color-studio-pl-plum"),
    plPlumDark: readVar(styles, "--color-studio-pl-plum-dark"),
    plPlumMid: readVar(styles, "--color-studio-pl-plum-mid"),
    plViolet: readVar(styles, "--color-studio-pl-violet"),
    plVioletBright: readVar(styles, "--color-studio-pl-violet-bright"),
    plCyan: readVar(styles, "--color-studio-pl-cyan"),
    plOrange: readVar(styles, "--color-studio-pl-orange"),
    plPink: readVar(styles, "--color-studio-pl-pink"),
    plRose: readVar(styles, "--color-studio-pl-rose"),
    plCrimson: readVar(styles, "--color-studio-pl-crimson"),
    plPurple: readVar(styles, "--color-studio-pl-purple"),
    plLime: readVar(styles, "--color-studio-pl-lime"),
    plGreen: readVar(styles, "--color-studio-pl-green"),
    plTeal: readVar(styles, "--color-studio-pl-teal"),
    plTealDeep: readVar(styles, "--color-studio-pl-teal-deep"),
    pearl: readVar(styles, "--color-studio-pearl"),
    carbon: readVar(styles, "--color-studio-carbon"),
    carbonMid: readVar(styles, "--color-studio-carbon-mid"),
    fdr1: readVar(styles, "--color-fdr-1"),
    fdr2: readVar(styles, "--color-fdr-2"),
    fdr3: readVar(styles, "--color-fdr-3"),
    fdr4: readVar(styles, "--color-fdr-4"),
    fdr5: readVar(styles, "--color-fdr-5"),
    clubs,
  };
}

/**
 * Converts a resolved CSS color token (`#RGB`, `#RRGGBB`, or `rgb(...)`) into
 * an alpha-adjusted CSS color string for Canvas2D without hardcoded literals.
 *
 * Crucially handles Tailwind v4's minified 3-digit shorthand hex output so
 * translucent frosted-glass cards never fall back to opaque white during PNG export.
 */
export function tokenWithAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const trimmed = color.trim();

  // Handle `rgb(r, g, b)` or `rgba(r, g, b, a)` from computed styles
  const rgbMatch = trimmed.match(/(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/);
  if (rgbMatch && !trimmed.startsWith("#")) {
    return ["rgba(", rgbMatch[1], ",", rgbMatch[2], ",", rgbMatch[3], ",", a, ")"].join("");
  }

  let hex = trimmed.replace(/[^0-9a-fA-F]/g, "");
  if (hex.length === 3) {
    hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  if (hex.length !== 6) return trimmed;

  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return ["rgba(", r, ",", g, ",", b, ",", a, ")"].join("");
}

export function resolveFdrColors(
  difficulty: number | null,
  tokens: ResolvedStudioTokens
): { bg: string; ink: string } {
  switch (difficulty) {
    case 1:
      return { bg: tokens.fdr1, ink: tokens.white };
    case 2:
      return { bg: tokens.fdr2, ink: tokens.navyDeep };
    case 4:
      return { bg: tokens.fdr4, ink: tokens.white };
    case 5:
      return { bg: tokens.fdr5, ink: tokens.white };
    case 3:
    default:
      return { bg: tokens.fdr3, ink: tokens.navyDeep };
  }
}

export function resolveClubPrimaryColor(
  shortName: string,
  tokens: ResolvedStudioTokens
): string {
  return tokens.clubs[shortName.toUpperCase()] || tokens.navy;
}
