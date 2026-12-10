/**
 * Arabic Presentation Forms-B reshaper & visual-LTR bidi converter for Satori.
 *
 * Satori (`next/og`) lays out Arabic codepoints (`U+0600..U+06FF`) using
 * unshaped advance widths while drawing GSUB-connected glyphs, leaving huge
 * whitespace gaps between words and mis-ordering multi-word RTL phrases.
 *
 * By converting Arabic words into their exact Unicode Presentation Forms-B
 * codepoints (`U+FE80..U+FEFC`, including mandatory Lam-Alif ligatures) and
 * reversing RTL runs into visual left-to-right order, Satori measures every
 * connected glyph accurately and renders tight, publication-grade Arabic.
 */

type ArabicForms = readonly [
  isolated: number,
  final: number,
  initial: number | null,
  medial: number | null,
];

/**
 * Standard Unicode Arabic Presentation Forms-B table:
 * [isolated, final, initial (or null if right-joining only), medial (or null)]
 */
const ARABIC_FORMS: Record<number, ArabicForms> = {
  0x0621: [0xfe80, 0xfe80, null, null], // ء HAMZA
  0x0622: [0xfe81, 0xfe82, null, null], // آ ALEF WITH MADDA
  0x0623: [0xfe83, 0xfe84, null, null], // أ ALEF WITH HAMZA ABOVE
  0x0624: [0xfe85, 0xfe86, null, null], // ؤ WAW WITH HAMZA
  0x0625: [0xfe87, 0xfe88, null, null], // إ ALEF WITH HAMZA BELOW
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ YEH WITH HAMZA
  0x0627: [0xfe8d, 0xfe8e, null, null], // ا ALEF
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب BEH
  0x0629: [0xfe93, 0xfe94, null, null], // ة TEH MARBUTA
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت TEH
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث THEH
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج JEEM
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح HAH
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ KHAH
  0x062f: [0xfea9, 0xfeaa, null, null], // د DAL
  0x0630: [0xfeab, 0xfeac, null, null], // ذ THAL
  0x0631: [0xfead, 0xfeae, null, null], // ر REH
  0x0632: [0xfeaf, 0xfeb0, null, null], // ز ZAIN
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س SEEN
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش SHEEN
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص SAD
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض DAD
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط TAH
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ ZAH
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع AIN
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ GHAIN
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // ـ TATWEEL
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف FEH
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق QAF
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك KAF
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل LAM
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م MEEM
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن NOON
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه HEH
  0x0648: [0xfeed, 0xfeee, null, null], // و WAW
  0x0649: [0xfeef, 0xfef0, null, null], // ى ALEF MAKSURA
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي YEH
};

/** Mandatory Lam + Alef ligatures: [isolated, final] */
const LAM_ALEF_LIGATURES: Record<number, readonly [number, number]> = {
  0x0622: [0xfef5, 0xfef6], // لآ
  0x0623: [0xfef7, 0xfef8], // لأ
  0x0625: [0xfef9, 0xfefa], // لإ
  0x0627: [0xfefb, 0xfefc], // لا
};

function isCombiningDiacritic(cp: number): boolean {
  return (cp >= 0x064b && cp <= 0x065f) || cp === 0x0670;
}

function isArabicLetter(cp: number): boolean {
  return Object.prototype.hasOwnProperty.call(ARABIC_FORMS, cp);
}

function connectsLeft(cp: number): boolean {
  const forms = ARABIC_FORMS[cp];
  return Boolean(forms && forms[2] !== null);
}

function connectsRight(cp: number): boolean {
  return cp !== 0x0621 && isArabicLetter(cp);
}

/**
 * Shapes a single Arabic string into Presentation Forms-B codepoints,
 * preserving logical reading order and stripping combining tashkeel marks
 * (e.g., shadda) that mis-advance in Satori's font shaper.
 */
export function shapeArabicWord(word: string): string {
  // Strip combining diacritics (such as shadda) so Satori never adds phantom
  // advance widths or detaches glyphs; letters remain 100% natural Arabic.
  const chars: number[] = [];
  for (const ch of word) {
    const cp = ch.codePointAt(0)!;
    if (!isCombiningDiacritic(cp)) {
      chars.push(cp);
    }
  }

  const shaped: number[] = [];

  for (let i = 0; i < chars.length; i += 1) {
    const curr = chars[i]!;
    if (!isArabicLetter(curr)) {
      shaped.push(curr);
      continue;
    }

    const prev = i > 0 ? chars[i - 1]! : 0;
    const prevJoinsNext = prev !== 0 && connectsLeft(prev);

    // Check mandatory Lam + Alef ligature
    const next = i + 1 < chars.length ? chars[i + 1]! : 0;
    if (curr === 0x0644 && next !== 0 && LAM_ALEF_LIGATURES[next]) {
      const [iso, fin] = LAM_ALEF_LIGATURES[next]!;
      shaped.push(prevJoinsNext ? fin : iso);
      i += 1; // Consume Alef
      continue;
    }

    const forms = ARABIC_FORMS[curr]!;
    const nextJoinsPrev = next !== 0 && connectsRight(next);
    const joinPrev = prevJoinsNext && connectsRight(curr);
    const joinNext = nextJoinsPrev && connectsLeft(curr);

    if (joinPrev && joinNext && forms[3] !== null) {
      shaped.push(forms[3]);
    } else if (joinPrev) {
      shaped.push(forms[1]);
    } else if (joinNext && forms[2] !== null) {
      shaped.push(forms[2]);
    } else {
      shaped.push(forms[0]);
    }
  }

  return String.fromCodePoint(...shaped);
}

function hasArabicScript(str: string): boolean {
  for (const ch of str) {
    const cp = ch.codePointAt(0)!;
    if (
      (cp >= 0x0600 && cp <= 0x06ff) ||
      (cp >= 0xfe70 && cp <= 0xfeff)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Converts a logical Arabic (or mixed Arabic + Latin/digits) string into a
 * single Satori-safe visual left-to-right string using Arabic Presentation
 * Forms-B so word order AND kerning/word-spacing render identically to a
 * native HarfBuzz browser engine.
 */
export function prepareArabicForSatori(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || !hasArabicScript(trimmed)) return trimmed;

  // Tokenize into words while preserving exact single spaces
  const rawTokens = trimmed.split(/\s+/).filter(Boolean);

  // Group consecutive LTR tokens (e.g., "GW 14" or "doctorfpl.com" or "+3")
  // so multi-word English fragments stay in natural LTR order within RTL prose.
  type Run = { kind: "ar" | "ltr"; value: string };
  const runs: Run[] = [];

  for (const token of rawTokens) {
    if (hasArabicScript(token)) {
      const shaped = shapeArabicWord(token);
      // Reverse codepoints so Satori draws rightmost-first in visual LTR order,
      // mirroring paired parentheses if present.
      const visualWord = [...shaped]
        .reverse()
        .map((ch) => (ch === "(" ? ")" : ch === ")" ? "(" : ch))
        .join("");
      runs.push({ kind: "ar", value: visualWord });
    } else {
      const prev = runs[runs.length - 1];
      if (prev && prev.kind === "ltr") {
        prev.value = `${prev.value} ${token}`;
      } else {
        runs.push({ kind: "ltr", value: token });
      }
    }
  }

  // Reverse run order so the first logical RTL run sits on the far RIGHT
  return runs
    .reverse()
    .map((r) => r.value)
    .join(" ");
}
