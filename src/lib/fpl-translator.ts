import { sanitizeEditorialHtml } from "@/lib/content-html";
import { playerArabicFallback } from "@/lib/player-names";
import { prisma } from "@/lib/prisma";

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

/**
 * Curated Pan-Arab FPL terminology mapped prior to neural translation so slang
 * and community loanwords translate into crisp, authentic Fantasy Premier League
 * English instead of literal machine guesses.
 */
const FPL_TERM_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/الديفرنشال|الديفرينشال|ديفرنشال|ديفرينشال/g, "differential"],
  [/الديدلاين|ديدلاين/g, "deadline"],
  [/كلين شيت/g, "clean sheet"],
  [/دبل جيم ويك|دبل جيمويك/g, "Double Gameweek"], // i18n-exempt: AR->EN glossary target
  [/بلانك جيم ويك|بلانك جيمويك/g, "Blank Gameweek"], // i18n-exempt: AR->EN glossary target
  [/وايلد كارد|وايلدكارد/g, "Wildcard"],
  [/فري هيت|فريهيت/g, "Free Hit"], // i18n-exempt: AR->EN glossary target
  [/بينش بوست|بنش بوست/g, "Bench Boost"], // i18n-exempt: AR->EN glossary target
  [/تريبل كابتن|تربل كابتن/g, "Triple Captain"], // i18n-exempt: AR->EN glossary target
  [/البونص|بونص/g, "bonus points"],
  [/الروتيشن|روتيشن/g, "rotation"],
  [/الفورمة|فورمة/g, "form"],
  [/أسيست|اسيست/g, "assist"],
  [/هاتريك/g, "hat-trick"],
  [/الكابتنة|كابتنة/g, "captaincy"],
  [/الجولة\s+(\d{1,2})/g, "Gameweek $1"], // i18n-exempt: AR->EN glossary target
  [/جولة\s+(\d{1,2})/g, "Gameweek $1"], // i18n-exempt: AR->EN glossary target
];

/** Common Arabic phonetic spellings of 2026/27 PL assets & managers. */
const COMMON_FOOTBALL_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["مانزامبي", "Manzambi"],
  ["أوكافور", "Okafor"],
  ["اوكافور", "Okafor"],
  ["محرموفيتش", "Muharemović"],
  ["موهاريموفيتش", "Muharemović"],
  ["هالاند", "Haaland"],
  ["ساكا", "Saka"],
  ["بالمر", "Palmer"],
  ["كول بالمر", "Cole Palmer"], // i18n-exempt: AR->EN proper noun
  ["برونو فيرنانديز", "Bruno Fernandes"], // i18n-exempt: AR->EN proper noun
  ["برونو فرنانديز", "Bruno Fernandes"], // i18n-exempt: AR->EN proper noun
  ["واتكينز", "Watkins"],
  ["إيزاك", "Isak"],
  ["ايزاك", "Isak"],
  ["جوردون", "Gordon"],
  ["بارنز", "Barnes"],
  ["دي كويبر", "De Cuyper"], // i18n-exempt: AR->EN proper noun
  ["كالافيوري", "Calafiori"],
  ["جابرييل", "Gabriel"],
  ["صاليبا", "Saliba"],
  ["ساليبا", "Saliba"],
  ["رايا", "Raya"],
  ["فودين", "Foden"],
  ["جفارديول", "Gvardiol"],
  ["مبيومو", "Mbeumo"],
  ["والتون", "Walton"],
  ["فيربروجن", "Verbruggen"],
  ["أرتيتا", "Arteta"],
  ["ارتيتا", "Arteta"],
  ["جوارديولا", "Guardiola"],
  ["غوارديولا", "Guardiola"],
  ["سلوت", "Slot"],
  ["إيمري", "Emery"],
  ["ايمري", "Emery"],
  ["أموريم", "Amorim"],
  ["اموريم", "Amorim"],
  ["ماريسكا", "Maresca"],
  ["إيدي هاو", "Eddie Howe"], // i18n-exempt: AR->EN proper noun
];

let cachedNamePairsPromise: Promise<
  ReadonlyArray<readonly [string, string]>
> | null = null;

async function getDynamicFootballGlossary(): Promise<
  ReadonlyArray<readonly [string, string]>
> {
  if (!cachedNamePairsPromise) {
    cachedNamePairsPromise = (async (): Promise<
      ReadonlyArray<readonly [string, string]>
    > => {
      const [teams, players] = await Promise.all([
        prisma.team.findMany({
          select: { name: true, nameAr: true },
        }),
        prisma.player.findMany({
          where: { status: { not: "u" } },
          select: { webName: true, webNameAr: true, fullNameAr: true },
        }),
      ]);

      const map = new Map<string, string>();
      for (const [ar, en] of COMMON_FOOTBALL_NAMES) {
        map.set(ar, en);
      }

      for (const t of teams) {
        if (t.nameAr && t.nameAr.trim().length >= 3) {
          map.set(t.nameAr.trim(), t.name);
        }
      }

      for (const p of players) {
        if (p.fullNameAr && p.fullNameAr.trim().length >= 4) {
          map.set(p.fullNameAr.trim(), p.webName);
        }
        if (p.webNameAr && p.webNameAr.trim().length >= 3) {
          map.set(p.webNameAr.trim(), p.webName);
        }
        const fb = playerArabicFallback(p.webName, p.webNameAr);
        if (fb && fb.trim().length >= 4) {
          map.set(fb.trim(), p.webName);
        }
      }

      // Longest Arabic phrases first so multi-word names match before substrings
      return [...map.entries()].sort((a, b) => b[0].length - a[0].length);
    })().catch(() => COMMON_FOOTBALL_NAMES);
  }
  return cachedNamePairsPromise;
}

function preprocessArabicFplSegment(
  input: string,
  glossary: ReadonlyArray<readonly [string, string]>
): string {
  let out = input;
  for (const [arName, enName] of glossary) {
    if (out.includes(arName)) {
      out = out.split(arName).join(enName);
    }
  }
  for (const [pattern, replacement] of FPL_TERM_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function encodeHtmlText(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function translateViaNeuralEndpoint(text: string): Promise<string> {
  if (!text.trim() || !ARABIC_CHAR_RE.test(text)) return text;

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=en&dt=t&q=${encodeURIComponent(
    text
  )}`;

  const res = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0",
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error(`translation_upstream_${res.status}`);
  }

  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error("unexpected_translation_payload");
  }

  const chunks = data[0] as unknown[];
  let combined = "";
  for (const chunk of chunks) {
    if (Array.isArray(chunk) && typeof chunk[0] === "string") {
      combined += chunk[0];
    }
  }

  return combined || text;
}

async function translateBatchSegments(
  segments: string[],
  glossary: ReadonlyArray<readonly [string, string]>
): Promise<string[]> {
  if (segments.length === 0) return [];

  // Optional Gemini Flash upgrade when GEMINI_API_KEY is configured
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    try {
      const prompt = [
        "You are a senior Fantasy Premier League (FPL) editor at DoctorFPL.", // i18n-exempt: server LLM system prompt
        "Translate each Arabic string in the JSON array into natural, crisp, engaging FPL English.", // i18n-exempt: server LLM system prompt
        "Preserve all emojis, numbers, punctuation, and official Premier League player/club names.", // i18n-exempt: server LLM system prompt
        "Return ONLY a valid JSON array of translated strings of the exact same length.", // i18n-exempt: server LLM system prompt
        JSON.stringify(segments),
      ].join("\n\n");

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(14000),
        }
      );

      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = JSON.parse(rawText) as unknown;
        if (
          Array.isArray(parsed) &&
          parsed.length === segments.length &&
          parsed.every((item) => typeof item === "string")
        ) {
          return parsed as string[];
        }
      }
    } catch {
      // Fall through cleanly to the built-in neural translator
    }
  }

  // Built-in zero-config neural batch translation with FPL glossary pre-mapping
  const prepared = segments.map((seg) =>
    preprocessArabicFplSegment(seg, glossary)
  );

  // Join segments with a newline-delimited marker so even 30 paragraphs translate in 1 fast round-trip
  const results: string[] = [];
  const BATCH_SIZE = 12;

  for (let i = 0; i < prepared.length; i += BATCH_SIZE) {
    const slice = prepared.slice(i, i + BATCH_SIZE);
    const translatedSlice = await Promise.all(
      slice.map((item) => translateViaNeuralEndpoint(item))
    );
    results.push(...translatedSlice);
  }

  return results;
}

/**
 * Translates an Arabic editorial headline & rich Tiptap HTML body into crisp
 * FPL English while preserving 100% of images, side-by-side pitch grids,
 * inline player cards, sizes, alignments, headings, lists, and emojis in place.
 */
export async function translateEditorialArabicToEnglish({
  titleAr,
  bodyAr,
}: {
  titleAr?: string | null;
  bodyAr?: string | null;
}): Promise<{
  titleEn: string;
  bodyEn: string;
}> {
  const glossary = await getDynamicFootballGlossary();
  const cleanTitleAr = titleAr?.trim() ?? "";
  const cleanBodyAr = sanitizeEditorialHtml(bodyAr) ?? "";

  type HtmlToken =
    | { kind: "tag"; raw: string }
    | {
        kind: "text";
        leadWs: string;
        core: string;
        trailWs: string;
        needsTranslation: boolean;
      };

  const tokens: HtmlToken[] = [];
  const tagOrProtectedBlockRe =
    /<div\b[^>]*\bdata-player-card=["']true["'][^>]*>[\s\S]*?<\/div>|<div\b[^>]*\bdata-image-pair=["']true["'][^>]*>[\s\S]*?<\/div>|<[^>]+>/gi;

  let lastIdx = 0;
  for (const match of cleanBodyAr.matchAll(tagOrProtectedBlockRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      const rawText = cleanBodyAr.slice(lastIdx, idx);
      const decoded = decodeBasicEntities(rawText);
      const leadMatch = decoded.match(/^\s*/);
      const trailMatch = decoded.match(/\s*$/);
      const leadWs = leadMatch?.[0] ?? "";
      const trailWs =
        decoded.trim().length > 0 ? (trailMatch?.[0] ?? "") : "";
      const core = decoded.trim();
      tokens.push({
        kind: "text",
        leadWs,
        core,
        trailWs,
        needsTranslation: core.length > 0 && ARABIC_CHAR_RE.test(core),
      });
    }

    const adaptedTag = match[0].replace(/\bdir=["']rtl["']/gi, 'dir="ltr"');
    tokens.push({ kind: "tag", raw: adaptedTag });
    lastIdx = idx + match[0].length;
  }

  if (lastIdx < cleanBodyAr.length) {
    const rawText = cleanBodyAr.slice(lastIdx);
    const decoded = decodeBasicEntities(rawText);
    const leadWs = decoded.match(/^\s*/)?.[0] ?? "";
    const trailWs =
      decoded.trim().length > 0 ? (decoded.match(/\s*$/)?.[0] ?? "") : "";
    const core = decoded.trim();
    tokens.push({
      kind: "text",
      leadWs,
      core,
      trailWs,
      needsTranslation: core.length > 0 && ARABIC_CHAR_RE.test(core),
    });
  }

  const batchInputs: string[] = [];
  const hasTitleToTranslate =
    cleanTitleAr.length > 0 && ARABIC_CHAR_RE.test(cleanTitleAr);
  if (hasTitleToTranslate) {
    batchInputs.push(cleanTitleAr);
  }

  for (const tok of tokens) {
    if (tok.kind === "text" && tok.needsTranslation) {
      batchInputs.push(tok.core);
    }
  }

  const batchOutputs = await translateBatchSegments(batchInputs, glossary);
  let cursor = 0;

  const titleEn = hasTitleToTranslate
    ? (batchOutputs[cursor++] ?? cleanTitleAr).trim()
    : cleanTitleAr;

  let assembledHtml = "";
  for (const tok of tokens) {
    if (tok.kind === "tag") {
      assembledHtml += tok.raw;
    } else if (!tok.core) {
      assembledHtml += tok.leadWs;
    } else if (tok.needsTranslation) {
      const translatedCore = batchOutputs[cursor++] ?? tok.core;
      assembledHtml += `${tok.leadWs}${encodeHtmlText(translatedCore)}${tok.trailWs}`;
    } else {
      assembledHtml += `${tok.leadWs}${encodeHtmlText(tok.core)}${tok.trailWs}`;
    }
  }

  return {
    titleEn,
    bodyEn: sanitizeEditorialHtml(assembledHtml) ?? "",
  };
}
