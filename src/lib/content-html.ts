import sanitizeHtml from "sanitize-html";
import { normalizeLegacyLocalMediaUrl } from "./media-storage";
import { normalizeSocialPastedHtml } from "./social-paste";
import { splitEditorialHtmlForMidAd } from "./editorial-split";

export { normalizeSocialPastedHtml, splitEditorialHtmlForMidAd };

const ALLOWED_TAGS = [
  "p",
  "br",
  "hr",
  "h2",
  "h3",
  "h4",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "blockquote",
  "a",
  "img",
  "figure",
  "figcaption",
  "div",
  "span",
];

const SAFE_ALIGN_VALUES = [/^start$/, /^end$/, /^center$/, /^justify$/];

function isSafeEditorialImageSrc(src: string): boolean {
  if (/^https?:\/\//i.test(src)) return true;
  if (src.startsWith("/api/media/")) return true;
  if (src.startsWith("/uploads/")) return true;
  if (src.startsWith("/images/")) return true;
  return false;
}

/**
 * Sanitizes Admin-authored rich HTML before persisting or rendering so inline
 * images (both Vercel Blob `https://` and local `/api/media/` paths), static
 * pitch snapshots (`data-pitch-config`), formatting, lists, and quotes stay
 * intact while script injection or unsafe attributes are stripped.
 */
export function sanitizeEditorialHtml(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = normalizeSocialPastedHtml(raw).trim();
  if (!trimmed) return null;

  const cleaned = sanitizeHtml(trimmed, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: [
        "src",
        "alt",
        "title",
        "width",
        "height",
        "loading",
        "decoding",
        "data-size",
        "data-align",
        "data-pitch-snapshot",
        "data-pitch-config",
        "data-player-spot",
        "data-player-spot-config",
      ],
      figure: ["data-pitch-figure", "class"],
      figcaption: ["class"],
      p: ["dir", "style"],
      h2: ["dir", "style"],
      h3: ["dir", "style"],
      h4: ["dir", "style"],
      blockquote: ["dir", "style"],
      ul: ["dir"],
      ol: ["dir"],
      li: ["dir"],
      div: ["dir", "data-callout", "data-image-pair", "data-player-card", "data-player-id"],
      span: ["dir"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    allowedStyles: {
      "*": {
        "text-align": SAFE_ALIGN_VALUES,
      },
    },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        const isExternal = /^https?:\/\//i.test(href);
        return {
          tagName,
          attribs: {
            href,
            ...(isExternal
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {}),
          },
        };
      },
      img: (tagName, attribs) => {
        const normalizedSrc =
          normalizeLegacyLocalMediaUrl(attribs.src?.trim()) ?? "";
        if (!normalizedSrc || !isSafeEditorialImageSrc(normalizedSrc)) {
          return { tagName: "span", attribs: {} };
        }

        const nextAttribs: Record<string, string> = {
          src: normalizedSrc,
          alt: attribs.alt ?? "",
          loading: "lazy",
          decoding: "async",
        };
        if (attribs.width && /^\d{1,4}$/.test(attribs.width)) {
          nextAttribs.width = attribs.width;
        }
        if (attribs.height && /^\d{1,4}$/.test(attribs.height)) {
          nextAttribs.height = attribs.height;
        }
        if (
          attribs["data-size"] === "sm" ||
          attribs["data-size"] === "md" ||
          attribs["data-size"] === "full"
        ) {
          nextAttribs["data-size"] = attribs["data-size"];
        }
        if (
          attribs["data-align"] === "start" ||
          attribs["data-align"] === "center" ||
          attribs["data-align"] === "end"
        ) {
          nextAttribs["data-align"] = attribs["data-align"];
        }
        if (attribs["data-pitch-snapshot"] === "true") {
          nextAttribs["data-pitch-snapshot"] = "true";
        }
        if (
          attribs["data-pitch-config"] &&
          attribs["data-pitch-config"].length <= 12000
        ) {
          nextAttribs["data-pitch-config"] = attribs["data-pitch-config"];
        }
        if (attribs["data-player-spot"] === "true") {
          nextAttribs["data-player-spot"] = "true";
        }
        if (
          attribs["data-player-spot-config"] &&
          attribs["data-player-spot-config"].length <= 4000
        ) {
          nextAttribs["data-player-spot-config"] =
            attribs["data-player-spot-config"];
        }
        return { tagName, attribs: nextAttribs };
      },
    },
  }).trim();

  if (!cleaned) return null;
  const plainCheck = extractPlainTextFromHtml(cleaned);
  const hasImage = /<img\b/i.test(cleaned);
  const hasPlayerCard = /data-player-card=["']true["']/i.test(cleaned);
  if (!plainCheck && !hasImage && !hasPlayerCard) return null;
  return cleaned;
}

export function extractFirstImageFromHtml(
  html: string | null | undefined
): string | null {
  return extractFirstImageMetaFromHtml(html)?.url ?? null;
}

export function extractFirstImageMetaFromHtml(
  html: string | null | undefined
): { url: string; isPitchSnapshot: boolean } | null {
  if (!html) return null;
  const cleaned = normalizeSocialPastedHtml(html).replace(
    /<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>/gi,
    ""
  );
  const tagMatch = cleaned.match(/<img\b[^>]*>/i);
  if (!tagMatch) return null;
  const imgTag = tagMatch[0];
  const srcMatch = imgTag.match(/\bsrc=["']([^"']+)["']/i);
  const rawSrc = srcMatch?.[1]?.trim();
  if (!rawSrc) return null;
  const normalized = normalizeLegacyLocalMediaUrl(rawSrc);
  if (!normalized || !isSafeEditorialImageSrc(normalized)) return null;
  const isPitchSnapshot = /data-pitch-snapshot=["']true["']/i.test(imgTag);
  return { url: normalized, isPitchSnapshot };
}

export function extractMultilineTextFromHtml(
  html: string | null | undefined
): string {
  if (!html) return "";
  const cleaned = normalizeSocialPastedHtml(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/div>\s*<div[^>]*>/gi, "\n");

  return sanitizeHtml(cleaned, { allowedTags: [], allowedAttributes: {} })
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Classifies whether a post in a given language is a compact Facebook/X-style
 * quick post (whose entire message & single image are already 100% visible in
 * the timeline card, so no truncation or "Read full post" link is needed) vs a
 * multi-paragraph/multi-image long-form article.
 */
export function classifyShortEditorialPost(
  bodyHtml: string | null | undefined,
  hasCoverImage: boolean
): { isShortPost: boolean; shortText: string | null } {
  if (!bodyHtml) {
    return { isShortPost: true, shortText: null };
  }

  const cleaned = normalizeSocialPastedHtml(bodyHtml);
  if (
    /<(h2|h3|h4|blockquote|ul|ol|hr)\b/i.test(cleaned) ||
    /data-image-pair=["']true["']/i.test(cleaned) ||
    /data-player-card=["']true["']/i.test(cleaned)
  ) {
    return { isShortPost: false, shortText: null };
  }

  const inlineImages = cleaned.match(/<img\b[^>]*>/gi) ?? [];
  const maxInlineImagesForFeed = hasCoverImage ? 0 : 1;
  if (inlineImages.length > maxInlineImagesForFeed) {
    return { isShortPost: false, shortText: null };
  }

  const multiline = extractMultilineTextFromHtml(cleaned);
  if (multiline.length > 420) {
    return { isShortPost: false, shortText: null };
  }

  return {
    isShortPost: true,
    shortText: multiline || null,
  };
}

export function extractPlainTextFromHtml(
  html: string | null | undefined
): string {
  if (!html) return "";
  const cleaned = normalizeSocialPastedHtml(html);
  return sanitizeHtml(cleaned, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, " ")
    .trim();
}

export function buildAutoExcerpt(
  explicitExcerpt: string | null | undefined,
  bodyHtml: string | null | undefined,
  maxChars = 190
): string | null {
  const manual = explicitExcerpt?.replace(/\s+/g, " ").trim();
  if (manual) return manual.slice(0, 280);

  const plain = extractPlainTextFromHtml(bodyHtml);
  if (!plain) return null;
  if (plain.length <= maxChars) return plain;

  const sliced = plain.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(" ");
  const cleanCut =
    lastSpace > maxChars * 0.65 ? sliced.slice(0, lastSpace) : sliced;
  return `${cleanCut}…`;
}

export function estimateReadingMinutes(
  bodyAr: string | null | undefined,
  bodyEn: string | null | undefined
): number {
  const text = extractPlainTextFromHtml(bodyAr || bodyEn);
  if (!text) return 1;
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 185));
}

const ARABIC_TO_LATIN_MAP: Record<string, string> = {
  ا: "a",
  أ: "a",
  إ: "i",
  آ: "aa",
  ب: "b",
  ت: "t",
  ث: "th",
  ج: "g",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "z",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  ة: "a",
  و: "w",
  ؤ: "o",
  ي: "y",
  ى: "a",
  ئ: "y",
  ء: "",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

function romanizeArabic(input: string): string {
  let out = "";
  for (const ch of input) {
    if (ch in ARABIC_TO_LATIN_MAP) {
      out += ARABIC_TO_LATIN_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

export function slugifyEditorialTitle(
  rawInput: string,
  fallbackPrefix = "post"
): string {
  const normalized = romanizeArabic(rawInput.toLowerCase().trim())
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 72)
    .replace(/-+$/g, "");

  if (normalized.length >= 3) return normalized;
  const stamp = Date.now().toString(36);
  return `${fallbackPrefix}-${stamp}`;
}
