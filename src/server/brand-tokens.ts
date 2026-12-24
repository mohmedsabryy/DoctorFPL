import fs from "node:fs";
import path from "node:path";

let cachedTokens: Map<string, string> | null = null;

/**
 * Reads Layer-1 primitive hex tokens from `src/app/globals.css` once on the
 * server so non-DOM renderers (Satori OpenGraph cards, Web App Manifest) stay
 * 100% single-sourced with the design system with zero hardcoded hex literals.
 */
export function loadCssColorTokens(): Map<string, string> {
  if (cachedTokens) return cachedTokens;

  const cssPath = path.join(process.cwd(), "src", "app", "globals.css");
  const css = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, "utf8") : "";
  const map = new Map<string, string>();
  const re = /(--color-[a-z0-9-]+)\s*:\s*([^;\n]+);/gi;
  for (const match of css.matchAll(re)) {
    const key = match[1]?.trim();
    const value = match[2]?.trim();
    if (key && value && value.startsWith("#")) {
      map.set(key, value);
    }
  }
  cachedTokens = map;
  return map;
}

export function getBrandColor(tokenName: string): string {
  return loadCssColorTokens().get(tokenName) ?? "transparent";
}

export function hexWithAlpha(hex: string, opacity: number): string {
  if (!hex.startsWith("#") || hex.length !== 7) return hex;
  const byte = Math.max(0, Math.min(255, Math.round(opacity * 255)))
    .toString(16)
    .padStart(2, "0");
  return `${hex}${byte}`;
}
