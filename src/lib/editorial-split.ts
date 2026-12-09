/**
 * Pure zero-dependency HTML helpers safe for both Server & Client bundles.
 */

/**
 * Splits sanitized HTML into `{ before, after }` right after the Nth paragraph
 * ONLY when the article is genuinely long (`>= minParagraphs`). Short/medium
 * updates return `{ before: html, after: null }` so mid-article ads never
 * interrupt brief reads.
 */
export function splitEditorialHtmlForMidAd(
  html: string | null | undefined,
  minParagraphs = 5,
  insertAfterParagraph = 3
): { before: string; after: string | null } {
  const safe = html?.trim() ?? "";
  if (!safe) return { before: "", after: null };

  const closingMatches = [...safe.matchAll(/<\/p>/gi)];
  if (
    closingMatches.length < minParagraphs ||
    insertAfterParagraph < 1 ||
    insertAfterParagraph >= closingMatches.length
  ) {
    return { before: safe, after: null };
  }

  const targetMatch = closingMatches[insertAfterParagraph - 1];
  if (!targetMatch || targetMatch.index === undefined) {
    return { before: safe, after: null };
  }

  const cutIndex = targetMatch.index + targetMatch[0].length;
  const before = safe.slice(0, cutIndex).trim();
  const after = safe.slice(cutIndex).trim();
  if (!after) return { before: safe, after: null };

  return { before, after };
}

/**
 * Separates a Quick Post's sanitized HTML into:
 * 1. `textHtml`: narrative text above the media (clamped with inline "Read more" if long).
 * 2. `mediaHtml`: standalone images and side-by-side 2-image / 2-pitch blocks rendered
 *    cleanly below the text at full brightness with zero black fade.
 */
export function splitQuickPostTextAndMedia(
  html: string | null | undefined,
  coverImageUrl?: string | null
): {
  textHtml: string;
  mediaHtml: string;
  isExpandableText: boolean;
} {
  const safe = html?.trim() ?? "";
  const mediaSnippets: string[] = [];

  // 1. Extract 2-up image/pitch pairs and inline player banners first so inner <img> tags stay intact
  let remaining = safe.replace(
    /<div\b[^>]*\bdata-image-pair=["']true["'][^>]*>[\s\S]*?<\/div>|<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>|<a\b[^>]*\bdata-inline-player-banner=["']true["'][^>]*>[\s\S]*?<\/a>/gi,
    (richBlock) => {
      mediaSnippets.push(richBlock);
      return "";
    }
  );

  // 2. Extract standalone <figure> wrapping an <img> or standalone <img> tags
  remaining = remaining.replace(
    /<figure\b[^>]*>[\s\S]*?<\/figure>|<img\b[^>]*\/?>/gi,
    (imgBlock) => {
      if (/<img\b/i.test(imgBlock)) {
        mediaSnippets.push(imgBlock);
        return "";
      }
      return imgBlock;
    }
  );

  // 3. Remove empty paragraphs left behind where standalone images sat
  const textHtml = remaining
    .replace(/<p\b[^>]*>\s*(?:<br\s*\/?>\s*)*<\/p>/gi, "")
    .trim();

  // 4. Include optional coverImageUrl if uploaded separately and not already present
  const joinedMedia = mediaSnippets.join("");
  if (coverImageUrl && !joinedMedia.includes(coverImageUrl)) {
    const escapedSrc = coverImageUrl.replace(/"/g, "&quot;");
    mediaSnippets.unshift(
      `<img src="${escapedSrc}" alt="" loading="lazy" decoding="async" />`
    );
  }

  // 5. Measure plain text length & visual line breaks to decide inline "Read more"
  const plainWithLines = textHtml
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h2|h3|h4|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .trim();

  const nonEmptyLines = plainWithLines
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean).length;

  const isExpandableText = plainWithLines.length > 210 || nonEmptyLines > 4;

  return {
    textHtml,
    mediaHtml: mediaSnippets.join(""),
    isExpandableText,
  };
}

/**
 * Extracts all embedded media blocks (single images, pitches, 2-up image/pitch pairs,
 * and inline FPL player cards) in exact document order with editable paragraphs
 * between them so an Admin can write fresh English prose without re-inserting media.
 */
export function extractMediaStructureFromHtml(
  html: string | null | undefined
): string {
  const safe = html?.trim() ?? "";
  if (!safe) return "";

  const blocks: string[] = [];
  const blockPattern =
    /<div\b[^>]*\bdata-image-pair=["']true["'][^>]*>[\s\S]*?<\/div>|<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>|<img\b[^>]*\/?>/gi;

  for (const match of safe.matchAll(blockPattern)) {
    if (match[0]) {
      blocks.push(match[0]);
    }
  }

  if (blocks.length === 0) return "";
  return `<p></p>${blocks.map((b) => `${b}<p></p>`).join("")}`;
}

const MAX_PAIR_RATIO_SKEW = 2.25;

/**
 * Computes balanced CSS Grid `fr` weights for two side-by-side images so both
 * render at the exact same height with zero cropping and zero letterboxing.
 * Caps extreme skew so neither photo ever collapses into an unreadable strip.
 */
export function computeBalancedPairFractions(
  wA: number,
  hA: number,
  wB: number,
  hB: number
): { frA: string; frB: string } | null {
  if (
    !Number.isFinite(wA) ||
    !Number.isFinite(hA) ||
    !Number.isFinite(wB) ||
    !Number.isFinite(hB) ||
    wA <= 0 ||
    hA <= 0 ||
    wB <= 0 ||
    hB <= 0
  ) {
    return null;
  }

  const rA = wA / hA;
  const rB = wB / hB;

  let weightA = rA;
  let weightB = rB;
  if (rA / rB > MAX_PAIR_RATIO_SKEW) {
    weightA = rB * MAX_PAIR_RATIO_SKEW;
  } else if (rB / rA > MAX_PAIR_RATIO_SKEW) {
    weightB = rA * MAX_PAIR_RATIO_SKEW;
  }

  if (Math.abs(weightA - weightB) / Math.max(weightA, weightB) < 0.02) {
    return { frA: "1fr", frB: "1fr" };
  }

  return {
    frA: `${weightA.toFixed(4)}fr`,
    frB: `${weightB.toFixed(4)}fr`,
  };
}

function readImgTagDims(imgTag: string): { w: number; h: number } | null {
  const wMatch = imgTag.match(/\bwidth=["'](\d{1,5})["']/i);
  const hMatch = imgTag.match(/\bheight=["'](\d{1,5})["']/i);
  if (wMatch && hMatch) {
    const w = Number.parseInt(wMatch[1]!, 10);
    const h = Number.parseInt(hMatch[1]!, 10);
    if (w > 0 && h > 0) return { w, h };
  }
  if (/\bdata-player-spot=["']true["']/i.test(imgTag)) {
    return { w: 1080, h: 1080 };
  }
  if (/\bdata-pitch-snapshot=["']true["']/i.test(imgTag)) {
    return { w: 1080, h: 1120 };
  }
  return null;
}

/**
 * Deterministic SSR-safe transform that attaches proportional `--pair-ratio-a`
 * and `--pair-ratio-b` grid weights onto `div[data-image-pair="true"]` blocks
 * whenever both child `<img>` tags carry intrinsic dimensions, preventing layout
 * shift on first paint while keeping stored DB HTML spotless.
 */
export function injectBalancedPairStyles(
  html: string | null | undefined
): string {
  const safe = html ?? "";
  if (!safe || !/data-image-pair=["']true["']/i.test(safe)) return safe;

  return safe.replace(
    /<div\b([^>]*\bdata-image-pair=["']true["'][^>]*)>([\s\S]*?)<\/div>/gi,
    (fullMatch, rawAttrs: string, innerHtml: string) => {
      const imgs = innerHtml.match(/<img\b[^>]*>/gi);
      if (!imgs || imgs.length < 2) return fullMatch;

      const dimsA = readImgTagDims(imgs[0]!);
      const dimsB = readImgTagDims(imgs[1]!);
      if (!dimsA || !dimsB) return fullMatch;

      const fractions = computeBalancedPairFractions(
        dimsA.w,
        dimsA.h,
        dimsB.w,
        dimsB.h
      );
      if (!fractions || (fractions.frA === "1fr" && fractions.frB === "1fr")) {
        return fullMatch;
      }

      const ratioDecl = `--pair-ratio-a:${fractions.frA};--pair-ratio-b:${fractions.frB}`;
      const cleanedAttrs = rawAttrs.replace(/\sstyle=["'][^"']*["']/gi, "");
      return `<div${cleanedAttrs} style="${ratioDecl}">${innerHtml}</div>`;
    }
  );
}
