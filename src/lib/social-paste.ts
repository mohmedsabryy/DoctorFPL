const EMOJI_CDN_PATTERN =
  /fbcdn\.net\/images\/emoji|emoji\.php|twimg\.com\/emoji|twemoji|discordapp\.com\/assets/i;

function looksLikeEmojiAlt(alt: string): boolean {
  const trimmed = alt.trim();
  if (!trimmed || trimmed.length > 14) return false;
  return /\p{Extended_Pictographic}|\p{Emoji_Presentation}/u.test(trimmed);
}

function decodeFacebookEmojiHex(src: string): string {
  const m = src.match(/\/([0-9a-f]{4,6}(?:_[0-9a-f]{4,6})*)\.(?:png|webp|svg)/i);
  if (!m?.[1]) return "";
  try {
    const codePoints = m[1]
      .split("_")
      .map((hex) => Number.parseInt(hex, 16))
      .filter((cp) => Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff);
    return codePoints.length > 0 ? String.fromCodePoint(...codePoints) : "";
  } catch {
    return "";
  }
}

/**
 * Pure isomorphic helper (zero Node/DOM dependencies) that converts social-platform
 * inline emoji `<img>` tags (such as Facebook Web's `fbcdn.net/images/emoji.php`
 * or X/Twemoji sprites) back into genuine inline Unicode emoji characters before
 * ProseMirror or `sanitize-html` parses the markup, preventing block `<img>`
 * nodes from splitting words onto new lines.
 */
export function normalizeSocialPastedHtml(rawHtml: string): string {
  if (!rawHtml) return "";

  const withInlineEmojis = rawHtml.replace(
    /<img\b([^>]*)>/gi,
    (fullTag, attrs: string) => {
      const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']*)["']/i);
      const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
      const wMatch = attrs.match(/\bwidth\s*=\s*["']?(\d{1,3})["']?/i);
      const hMatch = attrs.match(/\bheight\s*=\s*["']?(\d{1,3})["']?/i);

      const src = srcMatch?.[1] ?? "";
      const alt = altMatch?.[1] ?? "";
      const w = wMatch ? Number.parseInt(wMatch[1]!, 10) : null;
      const h = hMatch ? Number.parseInt(hMatch[1]!, 10) : null;

      const isKnownEmojiCdn = EMOJI_CDN_PATTERN.test(src);
      const isTinyEmojiSprite =
        w !== null && h !== null && w <= 36 && h <= 36 && looksLikeEmojiAlt(alt);

      if (isKnownEmojiCdn || isTinyEmojiSprite) {
        return alt || decodeFacebookEmojiHex(src);
      }

      return fullTag;
    }
  );

  return withInlineEmojis
    .replace(
      /<span[^>]*>\s*([\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]+)\s*<\/span>/gu,
      "$1"
    )
    .replace(
      /<\/p>\s*([\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]+)(?=\s*(?:<|$))/gu,
      "$1</p>"
    );
}
