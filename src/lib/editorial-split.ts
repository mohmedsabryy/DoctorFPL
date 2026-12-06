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

  // 1. Extract 2-up image / pitch pairs first so their inner <img> tags stay paired
  let remaining = safe.replace(
    /<div\b[^>]*\bdata-image-pair=["']true["'][^>]*>[\s\S]*?<\/div>/gi,
    (pairBlock) => {
      mediaSnippets.push(pairBlock);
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
