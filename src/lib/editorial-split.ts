/**
 * Pure zero-dependency HTML paragraph splitter safe for both Server & Client.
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
