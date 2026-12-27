import { notifyGeminiKeyFailoverAlert } from "@/lib/ask-alerts";
import { sanitizeEditorialHtml } from "@/lib/content-html";
import {
  buildGeminiRequestHeaders,
  getOrderedGeminiKeys,
  markGeminiKeyUnhealthy,
} from "@/lib/gemini-keys";
import { playerArabicFallback } from "@/lib/player-names";
import { prisma } from "@/lib/prisma";

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

export type TranslationProvider = "gemini" | "groq" | "openai" | "builtin";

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
  [/الوايلد كارد|الوايلدكارد|وايلد كارد|وايلدكارد/g, "Wildcard"],
  [/الفري هيت|الفريهيت|فري هيت|فريهيت/g, "Free Hit"], // i18n-exempt: AR->EN glossary target
  [/البينش بوست|البنش بوست|بينش بوست|بنش بوست/g, "Bench Boost"], // i18n-exempt: AR->EN glossary target
  [/التريبل كابتن|التربل كابتن|تريبل كابتن|تربل كابتن/g, "Triple Captain"], // i18n-exempt: AR->EN glossary target
  [/فعلوا\s+(?=Triple Captain|Wildcard|Bench Boost|Free Hit)/g, "activated "],
  [/نقاط البونص|البونص|بونص/g, "bonus points"],
  [/الديفكون|ديفكون/g, "DEFCON"],
  [/الروتيشن|روتيشن/g, "rotation"],
  [/الفورمة|فورمة/g, "form"],
  [/أسيست|اسيست/g, "assist"],
  [/هاتريك/g, "hat-trick"],
  [/الكابتنة|كابتنة/g, "captaincy"],
  [/نسبة الملكية|نسبة الامتلاك/g, "ownership"],
  [/الترتيب العام/g, "overall rank"],
  [/التبديلات المجانية|تبديلات مجانية/g, "free transfers"],
  [/التبديل المجاني|تبديل مجاني/g, "free transfer"],
  [/سالب\s*4|ماينص\s*4/g, "-4 hit"],
  [/سالب\s*8|ماينص\s*8/g, "-8 hit"],
  [/الدكة|البينش/g, "the bench"],
  [/السهم الأخضر|أسهم خضراء/g, "green arrow"],
  [/السهم الأحمر|أسهم حمراء/g, "red arrow"],
  [/الشيبس|شيبس|الخواص/g, "FPL chips"], // i18n-exempt: AR->EN glossary target
  [/بلانك/g, "blank"],
  [/انفجر|ولعها/g, "hauled"],
  [/خازوق/g, "FPL trap"], // i18n-exempt: AR->EN glossary target
  [/خوازيق/g, "FPL traps"], // i18n-exempt: AR->EN glossary target
  [/بالأول مليون|في الأول مليون|الأول مليون|أول مليون|التوب مليون|توب مليون/g, "in the Top 1M"],
  [/بالأول 100 ألف|الأول 100 ألف|أول 100 ألف|التوب 100 ألف/g, "in the Top 100k"],
  [/بالأول 50 ألف|الأول 50 ألف|أول 50 ألف|التوب 50 ألف/g, "in the Top 50k"],
  [/بالأول 10 آلاف|الأول 10 آلاف|أول 10 آلاف|التوب 10 آلاف/g, "in the Top 10k"],
  [/من إجمالي المدربين/g, "of all FPL managers"],
  [/المدربين العرب/g, "Arab FPL managers"], // i18n-exempt: AR->EN glossary target
  [/مدربين عرب/g, "Arab FPL managers"], // i18n-exempt: AR->EN glossary target
  [/مدرب عربي/g, "Arab FPL manager"], // i18n-exempt: AR->EN glossary target
  [/المدربين|مدربين/g, "FPL managers"], // i18n-exempt: AR->EN glossary target
  [/مدرب/g, "FPL manager"], // i18n-exempt: AR->EN glossary target
  [/الدجالين/g, "lucky FPL managers"], // i18n-exempt: AR->EN glossary target
  [/دجالين/g, "lucky FPL managers"],
  [/هذه الجولة|الجولة دي|هالجولة|الجولة الحالية/g, "this Gameweek"],
  [/الجولة الماضية|الجولة اللي فاتت/g, "last Gameweek"],
  [/الجولة القادمة|الجولة الجاية|الجولة المقبلة/g, "next Gameweek"],
  [/الجولة\s+(\d{1,2})/g, "Gameweek $1"], // i18n-exempt: AR->EN glossary target
  [/جولة\s+(\d{1,2})/g, "Gameweek $1"], // i18n-exempt: AR->EN glossary target
];

/** Common Arabic phonetic spellings of football players & managers. */
const COMMON_FOOTBALL_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["مانزامبي", "Manzambi"],
  ["أوكافور", "Okafor"],
  ["اوكافور", "Okafor"],
  ["محرموفيتش", "Muharemović"],
  ["موهاريموفيتش", "Muharemović"],
  ["هالاند", "Haaland"],
  ["محمد صلاح", "Mohamed Salah"], // i18n-exempt: AR->EN proper noun
  ["صلاح", "Salah"],
  ["ساكا", "Saka"],
  ["كول بالمر", "Cole Palmer"], // i18n-exempt: AR->EN proper noun
  ["بالمر", "Palmer"],
  ["برونو فيرنانديز", "Bruno Fernandes"], // i18n-exempt: AR->EN proper noun
  ["برونو فرنانديز", "Bruno Fernandes"], // i18n-exempt: AR->EN proper noun
  ["برونو", "Bruno"],
  ["واتكينز", "Watkins"],
  ["إيزاك", "Isak"],
  ["ايزاك", "Isak"],
  ["مرموش", "Marmoush"],
  ["إيكيتيكي", "Ekitike"],
  ["ايكيتيكي", "Ekitike"],
  ["جوكيريس", "Gyökeres"],
  ["غيوكيريس", "Gyökeres"],
  ["جوردون", "Gordon"],
  ["بارنز", "Barnes"],
  ["دي كويبر", "De Cuyper"], // i18n-exempt: AR->EN proper noun
  ["كالافيوري", "Calafiori"],
  ["جابرييل", "Gabriel"],
  ["صاليبا", "Saliba"],
  ["ساليبا", "Saliba"],
  ["رايا", "Raya"],
  ["رايس", "Rice"],
  ["فودين", "Foden"],
  ["جفارديول", "Gvardiol"],
  ["مبيومو", "Mbeumo"],
  ["كونيا", "Cunha"],
  ["سيمينيو", "Semenyo"],
  ["سمنيو", "Semenyo"],
  ["روجرز", "Rogers"],
  ["جواو بيدرو", "João Pedro"], // i18n-exempt: AR->EN proper noun
  ["إيزي", "Eze"],
  ["ايزي", "Eze"],
  ["ماتيتا", "Mateta"],
  ["فيرتز", "Wirtz"],
  ["فريمبونج", "Frimpong"],
  ["كيركيز", "Kerkez"],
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

const FPL_LLM_SYSTEM_PROMPT = [
  "You are a senior English Fantasy Premier League (FPL) editor at DoctorFPL.", // i18n-exempt: server LLM system prompt
  "Translate each Arabic string in the provided JSON array into natural, punchy, authentic English FPL editorial copy.", // i18n-exempt: server LLM system prompt
  "Respect Arab FPL community idioms accurately:", // i18n-exempt: server LLM system prompt
  "- 'ملاك <لاعب>' / 'مُلّاك <لاعب>' means '<Player> owners' (NEVER 'Malak' or 'angel').", // i18n-exempt: server LLM system prompt
  "- 'الدجالين' in FPL banter means 'lucky FPL managers' / 'jammy managers' (NEVER 'charlatans').", // i18n-exempt: server LLM system prompt
  "- 'المدربين' means 'FPL managers' (NEVER 'coaches').", // i18n-exempt: server LLM system prompt
  "- 'الجولة' means 'Gameweek' (or 'GW').", // i18n-exempt: server LLM system prompt
  "- 'الأول مليون' / 'التوب مليون' means 'the Top 1M'; 'أول 10 آلاف' means 'the Top 10k'; 'أول 100 ألف' means 'the Top 100k'.", // i18n-exempt: server LLM system prompt
  "- 'بلانك' means 'blank' / 'blanked'; 'انفجر' means 'hauled'; 'سالب 4' means '-4 hit'; 'خازوق' means 'FPL trap'.", // i18n-exempt: server LLM system prompt
  "- Never transliterate or invent spellings for Premier League players, managers, or clubs: ALWAYS use official Premier League spellings (and strictly honor any Glossary entries provided in the prompt).", // i18n-exempt: server LLM system prompt
  "- Keep all emojis, numbers, percentages, punctuation style, and official Premier League club/player names intact.", // i18n-exempt: server LLM system prompt
  "- Return ONLY a valid JSON array of translated strings with the EXACT same length and order as the input array.", // i18n-exempt: server LLM system prompt
].join("\n");

const AMBIGUOUS_SHORT_ARABIC_NAMES = new Set<string>([
  "علي",
  "هيل",
  "كاش",
  "وايت",
  "بيرن",
  "بون",
  "صالح",
  "عمر",
  "سعد",
  "فهد",
  "آدم",
  "ادم",
  "جيمس",
  "جورج",
  "مارك",
  "لويس",
  "بيدرو",
  "كارلوس",
  "جواو",
  "غراي",
  "جراي",
  "جون",
  "بن",
  "توم",
  "جاك",
  "ماكس",
  "أليكس",
  "اليكس",
  "ديفيد",
  "مارتن",
  "روبن",
  "أولي",
  "اولي",
  "ريان",
  "رايان",
  "لوقا",
  "لوك",
  "مات",
  "سام",
  "ويل",
  "دان",
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildArabicWordBoundaryRe(phrase: string, global = true): RegExp {
  const escaped = escapeRegExp(phrase);
  return new RegExp(
    `(?<![\\u0600-\\u06FF])([وبفل]?)(${escaped})(?![\\u0600-\\u06FF])`,
    global ? "g" : ""
  );
}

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
          select: {
            firstName: true,
            secondName: true,
            webName: true,
            webNameAr: true,
            fullNameAr: true,
          },
        }),
      ]);

      const map = new Map<string, string>();
      for (const [ar, en] of COMMON_FOOTBALL_NAMES) {
        map.set(ar, en);
      }

      for (const t of teams) {
        const cleanAr = t.nameAr?.trim();
        if (cleanAr && cleanAr.length >= 3 && !AMBIGUOUS_SHORT_ARABIC_NAMES.has(cleanAr)) {
          map.set(cleanAr, t.name);
        }
      }

      for (const p of players) {
        const fullEn = `${p.firstName} ${p.secondName}`.trim() || p.webName;
        const cleanFullAr = p.fullNameAr?.trim();
        if (cleanFullAr && cleanFullAr.length >= 5) {
          map.set(cleanFullAr, fullEn);
        }
        const cleanWebAr = p.webNameAr?.trim();
        if (
          cleanWebAr &&
          cleanWebAr.length >= 4 &&
          !AMBIGUOUS_SHORT_ARABIC_NAMES.has(cleanWebAr) &&
          !map.has(cleanWebAr)
        ) {
          map.set(cleanWebAr, p.webName);
        }
        const fb = playerArabicFallback(p.webName, p.webNameAr)?.trim();
        if (
          fb &&
          fb.length >= 4 &&
          !AMBIGUOUS_SHORT_ARABIC_NAMES.has(fb) &&
          !map.has(fb)
        ) {
          map.set(fb, p.webName);
        }
      }

      // Longest Arabic phrases first so multi-word names match before substrings
      return [...map.entries()].sort((a, b) => b[0].length - a[0].length);
    })().catch(() => COMMON_FOOTBALL_NAMES);
  }
  return cachedNamePairsPromise;
}

function extractRelevantGlossaryForSegments(
  segments: ReadonlyArray<string>,
  glossary: ReadonlyArray<readonly [string, string]>
): Array<readonly [string, string]> {
  if (segments.length === 0 || glossary.length === 0) return [];
  const combined = segments.join("\n");
  const matched: Array<readonly [string, string]> = [];
  const seen = new Set<string>();

  for (const [arName, enName] of glossary) {
    if (!combined.includes(arName)) continue;
    const re = buildArabicWordBoundaryRe(arName, false);
    if (!re.test(combined)) continue;
    const dedupKey = `${arName}=>${enName}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    matched.push([arName, enName]);
    if (matched.length >= 45) break;
  }
  return matched;
}

function buildGroundedSystemPrompt(
  relevantGlossary: ReadonlyArray<readonly [string, string]>
): string {
  if (relevantGlossary.length === 0) return FPL_LLM_SYSTEM_PROMPT;
  const lines = relevantGlossary.map(([ar, en]) => `- ${ar} => ${en}`);
  return [
    FPL_LLM_SYSTEM_PROMPT,
    "",
    "Official Premier League Entity Glossary (use these exact spellings when these names appear):", // i18n-exempt: server LLM system prompt
    ...lines,
  ].join("\n");
}

function preprocessArabicFplSegment(
  input: string,
  glossary: ReadonlyArray<readonly [string, string]>
): string {
  let out = input;

  // Normalize Arabic question marks & mid-sentence double dots cleanly before neural splitting
  out = out
    .replace(/!؟|؟!/g, "!?")
    .replace(/؟/g, "?")
    .replace(/\.{2,}(?=\s*[\u0600-\u06FF])/g, " — ");

  for (const [arName, enName] of glossary) {
    if (out.includes(arName)) {
      const re = buildArabicWordBoundaryRe(arName, true);
      out = out.replace(re, (_full, prefix: string) =>
        prefix ? `${prefix} ${enName}` : enName
      );
    }
  }

  for (const [pattern, replacement] of FPL_TERM_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }

  // Handle "ملاك <EnglishName>" / "مُلّاك <EnglishName>" AFTER glossary mapped player names
  out = out.replace(
    /(?:^|\s)(?:مُلّاك|ملاك)\s+(?:الـ\s*)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.-]*)?)/g,
    (full, name: string) => {
      const leadSpace = full.startsWith(" ") ? " " : "";
      return `${leadSpace}${name} owners`;
    }
  );
  out = out.replace(/(?:^|\s)(?:مُلّاك|ملاك)(?=\s|[.,!?]|$)/g, (full) =>
    full.startsWith(" ") ? " owners" : "owners"
  );

  // Clean up duplicate "in in the Top" if user already typed "بـ" or "في"
  out = out
    .replace(/(?:\b|(?<=[\u0600-\u06FF]))(?:في|ب)\s+in the Top/gi, "in the Top")
    .replace(/\b(?:بـ|ب)(?=in the Top)/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  return out;
}

function postprocessEnglishFplSegment(input: string): string {
  return input
    .replace(/\bthis round\b/gi, "this Gameweek")
    .replace(/\blast round\b/gi, "last Gameweek")
    .replace(/\bnext round\b/gi, "next Gameweek")
    .replace(/\btotal coaches\b/gi, "all FPL managers")
    .replace(/\bArab coaches\b/gi, "Arab FPL managers") // i18n-exempt: post-translation idiom fix
    .replace(/\bcoaches\b/gi, "FPL managers") // i18n-exempt: post-translation idiom fix
    .replace(/\bcoach\b/gi, "FPL manager") // i18n-exempt: post-translation idiom fix
    .replace(/\b(?:with|in)\s+the\s+first\s+million\b/gi, "in the Top 1M")
    .replace(/\bthe\s+first\s+million\b/gi, "the Top 1M")
    .replace(
      /\blucky FPL managers\s+([A-Z][a-zA-ZÀ-ÿ'.-]*(?:\s+[A-Z][a-zA-ZÀ-ÿ'.-]*)?)\s+owners\b/g, // i18n-exempt: post-translation idiom fix
      "lucky $1 owners"
    )
    .replace(/\bcharlatans\b/gi, "lucky FPL managers") // i18n-exempt: post-translation idiom fix
    .replace(/\bcharlatan\b/gi, "lucky FPL manager") // i18n-exempt: post-translation idiom fix
    .replace(/\bMalak\s+([A-Z][a-zA-Z'.-]*)/g, "$1 owners") // i18n-exempt: post-translation idiom fix
    .replace(/\bin\s+in\s+the\s+Top\b/gi, "in the Top")
    .replace(/\bAre you\.\s+One of/gi, "Are you one of") // i18n-exempt: punctuation cleanup
    .replace(/!؟/g, "!?")
    .replace(/\s{2,}/g, " ")
    .trim();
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
    .replace(/>/g, ">");
}

function parseJsonTranslationArray(
  rawText: string,
  expectedLength: number
): string[] | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === expectedLength &&
      parsed.every((item) => typeof item === "string")
    ) {
      return parsed as string[];
    }
  } catch {
    // Also check if wrapped inside { translations: [...] }
    try {
      const obj = JSON.parse(cleaned) as Record<string, unknown>;
      for (const val of Object.values(obj)) {
        if (
          Array.isArray(val) &&
          val.length === expectedLength &&
          val.every((item) => typeof item === "string")
        ) {
          return val as string[];
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

const GEMINI_SEGMENT_BATCH_SIZE = 24;

async function callGeminiTranslateChunk({
  segments,
  systemPrompt,
  models,
  customBaseUrl,
}: {
  segments: string[];
  systemPrompt: string;
  models: string[];
  customBaseUrl: string | undefined;
}): Promise<{ outputs: string[] | null; invalidKey: boolean }> {
  const keys = getOrderedGeminiKeys();
  if (keys.length === 0) {
    return { outputs: null, invalidKey: false };
  }

  if (customBaseUrl) {
    const endpointUrl = customBaseUrl.endsWith("/chat/completions")
      ? customBaseUrl
      : `${customBaseUrl.replace(/\/+$/, "")}/chat/completions`;
    const customModel =
      process.env.GEMINI_MODEL?.trim() || "gemini-3-flash-preview";
    for (const keySlot of keys) {
      const out = await translateViaOpenAiCompatible({
        segments,
        apiKey: keySlot.value,
        endpointUrl,
        model: customModel,
        systemPrompt,
      });
      if (out) return { outputs: out, invalidKey: false };
    }
    return { outputs: null, invalidKey: true };
  }

  const userPayload = JSON.stringify(segments);
  let sawInvalidKey = false;
  let sawNonAuthFailure = false;

  for (const model of models) {
    const activeKeys = getOrderedGeminiKeys(Date.now(), model);
    if (activeKeys.length === 0) continue;

    for (const keySlot of activeKeys) {
      try {
        const generationConfig: Record<string, unknown> = {
          temperature: 0.15,
          responseMimeType: "application/json",
        };
        if (model.startsWith("gemini-3")) {
          generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
        }

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            headers: buildGeminiRequestHeaders(keySlot.value),
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: systemPrompt }],
              },
              contents: [{ parts: [{ text: userPayload }] }],
              generationConfig,
            }),
            signal: AbortSignal.timeout(45000),
          }
        );

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          if (
            res.status === 401 ||
            res.status === 403 ||
            (res.status === 400 && errBody.includes("API_KEY_INVALID"))
          ) {
            sawInvalidKey = true;
            const health = markGeminiKeyUnhealthy({
              key: keySlot,
              reason: "auth",
            });
            void notifyGeminiKeyFailoverAlert({
              slot: keySlot.slot,
              masked: keySlot.masked,
              reason: "auth",
              remainingHealthyKeys: health.remainingHealthyKeys,
              totalKeys: health.totalKeys,
            });
            console.warn("[fpl-translator] gemini_key_auth_failover", {
              model,
              keySlot: keySlot.slot,
              status: res.status,
              remainingHealthyKeys: health.remainingHealthyKeys,
            });
            continue;
          }

          sawNonAuthFailure = true;
          if (res.status === 429) {
            const health = markGeminiKeyUnhealthy({
              key: keySlot,
              reason: "quota",
              model,
              isDailyQuotaExhausted: /RESOURCE_EXHAUSTED|quota|daily/i.test(
                errBody
              ),
            });
            if (health.shouldAlertAdmin && activeKeys.length > 1) {
              void notifyGeminiKeyFailoverAlert({
                slot: keySlot.slot,
                masked: keySlot.masked,
                reason: "quota",
                remainingHealthyKeys: health.remainingHealthyKeys,
                totalKeys: health.totalKeys,
              });
            }
            console.warn("[fpl-translator] gemini_model_quota_fallback", {
              model,
              keySlot: keySlot.slot,
              status: res.status,
            });
            if (activeKeys.length > 1) {
              continue;
            }
            break;
          }

          console.warn("[fpl-translator] gemini_model_fallback", {
            model,
            keySlot: keySlot.slot,
            status: res.status,
          });
          break;
        }

        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ text?: string; thought?: boolean }>;
            };
          }>;
        };
        const rawText = (json.candidates?.[0]?.content?.parts ?? [])
          .filter((part) => typeof part.text === "string" && !part.thought)
          .map((part) => part.text ?? "")
          .join("");
        const parsed = parseJsonTranslationArray(rawText, segments.length);
        if (parsed) {
          return { outputs: parsed, invalidKey: false };
        }
        sawNonAuthFailure = true;
        console.warn("[fpl-translator] gemini_parse_mismatch", {
          model,
          expectedSegments: segments.length,
        });
        break;
      } catch (error) {
        sawNonAuthFailure = true;
        console.warn("[fpl-translator] gemini_fetch_error", {
          model,
          message: error instanceof Error ? error.message : String(error),
        });
        break;
      }
    }
  }
  return { outputs: null, invalidKey: sawInvalidKey && !sawNonAuthFailure };
}

async function translateViaGemini(
  segments: string[],
  systemPrompt: string
): Promise<{ outputs: string[] | null; invalidKey: boolean }> {
  const keys = getOrderedGeminiKeys();
  if (keys.length === 0) {
    return { outputs: null, invalidKey: false };
  }

  // Support optional OpenAI-compatible Gemini gateway when GEMINI_BASE_URL is explicitly set
  const customBaseUrl = process.env.GEMINI_BASE_URL?.trim();

  // Live-verified 2026 Gemini 3 model chain (gemini-2.5-pro & gemini-2.5-flash return 404).
  const models = [
    process.env.GEMINI_MODEL?.trim(),
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

  if (segments.length <= GEMINI_SEGMENT_BATCH_SIZE) {
    return callGeminiTranslateChunk({
      segments,
      systemPrompt,
      models,
      customBaseUrl,
    });
  }

  const combined: string[] = [];
  for (let i = 0; i < segments.length; i += GEMINI_SEGMENT_BATCH_SIZE) {
    const slice = segments.slice(i, i + GEMINI_SEGMENT_BATCH_SIZE);
    const res = await callGeminiTranslateChunk({
      segments: slice,
      systemPrompt,
      models,
      customBaseUrl,
    });
    if (!res.outputs) {
      return { outputs: null, invalidKey: res.invalidKey };
    }
    combined.push(...res.outputs);
  }

  return { outputs: combined, invalidKey: false };
}

async function translateViaOpenAiCompatible({
  segments,
  apiKey,
  endpointUrl,
  model,
  systemPrompt,
}: {
  segments: string[];
  apiKey: string;
  endpointUrl: string;
  model: string;
  systemPrompt: string;
}): Promise<string[] | null> {
  try {
    const res = await fetch(endpointUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`, // i18n-exempt: HTTP Authorization header
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(segments) },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = json.choices?.[0]?.message?.content ?? "";
    return parseJsonTranslationArray(rawText, segments.length);
  } catch {
    return null;
  }
}

async function translateViaNeuralEndpoint(text: string): Promise<string> {
  if (!text.trim() || !ARABIC_CHAR_RE.test(text)) {
    return postprocessEnglishFplSegment(text);
  }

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

  return postprocessEnglishFplSegment(combined || text);
}

async function translateBatchSegments(
  segments: string[],
  glossary: ReadonlyArray<readonly [string, string]>,
  requireGemini: boolean
): Promise<{ outputs: string[]; provider: TranslationProvider }> {
  if (segments.length === 0) {
    return {
      outputs: [],
      provider: requireGemini ? "gemini" : "builtin",
    };
  }

  const relevantGlossary = extractRelevantGlossaryForSegments(segments, glossary);
  const groundedPrompt = buildGroundedSystemPrompt(relevantGlossary);

  const hasGeminiKey = getOrderedGeminiKeys().length > 0;
  if (requireGemini) {
    if (!hasGeminiKey) {
      throw new Error("GEMINI_KEY_MISSING");
    }
    const geminiAttempt = await translateViaGemini(segments, groundedPrompt);
    if (geminiAttempt.invalidKey) {
      throw new Error("GEMINI_KEY_INVALID");
    }
    if (!geminiAttempt.outputs) {
      throw new Error("GEMINI_UPSTREAM_FAILED");
    }
    return {
      outputs: geminiAttempt.outputs.map((item) =>
        postprocessEnglishFplSegment(item)
      ),
      provider: "gemini",
    };
  }

  // 1. Optional Gemini AI FPL Editor (Pro-first + Header auth + multi-key failover)
  if (hasGeminiKey) {
    const geminiAttempt = await translateViaGemini(segments, groundedPrompt);
    if (geminiAttempt.outputs) {
      return {
        outputs: geminiAttempt.outputs.map((item) =>
          postprocessEnglishFplSegment(item)
        ),
        provider: "gemini",
      };
    }
  }

  // 2. Optional Groq Llama 3.3 70B (ultra-fast free tier via Groq Cloud)
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const groqResult = await translateViaOpenAiCompatible({
      segments,
      apiKey: groqKey,
      endpointUrl: "https://api.groq.com/openai/v1/chat/completions",
      model: "llama-3.3-70b-versatile",
      systemPrompt: groundedPrompt,
    });
    if (groqResult) {
      return {
        outputs: groqResult.map((item) => postprocessEnglishFplSegment(item)),
        provider: "groq",
      };
    }
  }

  // 3. Optional OpenAI GPT-4o-mini
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (openAiKey) {
    const openAiResult = await translateViaOpenAiCompatible({
      segments,
      apiKey: openAiKey,
      endpointUrl: "https://api.openai.com/v1/chat/completions",
      model: "gpt-4o-mini",
      systemPrompt: groundedPrompt,
    });
    if (openAiResult) {
      return {
        outputs: openAiResult.map((item) => postprocessEnglishFplSegment(item)),
        provider: "openai",
      };
    }
  }

  // 4. Built-in zero-config neural batch translation with Arab FPL idiom pre/post-mapping
  const prepared = segments.map((seg) =>
    preprocessArabicFplSegment(seg, glossary)
  );

  const results: string[] = [];
  const BATCH_SIZE = 12;

  for (let i = 0; i < prepared.length; i += BATCH_SIZE) {
    const slice = prepared.slice(i, i + BATCH_SIZE);
    const translatedSlice = await Promise.all(
      slice.map((item) => translateViaNeuralEndpoint(item))
    );
    results.push(...translatedSlice);
  }

  return { outputs: results, provider: "builtin" };
}

/**
 * Translates an Arabic editorial headline & rich Tiptap HTML body into crisp
 * FPL English while preserving 100% of images, side-by-side pitch grids,
 * spotlight/inline player cards, sizes, alignments, headings, lists, and emojis.
 */
export async function translateEditorialArabicToEnglish({
  titleAr,
  bodyAr,
  requireGemini = false,
}: {
  titleAr?: string | null;
  bodyAr?: string | null;
  requireGemini?: boolean;
}): Promise<{
  titleEn: string;
  bodyEn: string;
  provider: TranslationProvider;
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

  const { outputs: batchOutputs, provider } = await translateBatchSegments(
    batchInputs,
    glossary,
    requireGemini
  );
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
    provider,
  };
}

/**
 * Translates plain multi-line Arabic notes (e.g. Predicted Lineups Doctor Notes)
 * into crisp FPL English while preserving exact line breaks, bullets, quotes,
 * and emojis with zero HTML escaping artifacts.
 */
export async function translatePlainArabicToEnglish({
  textAr,
  requireGemini = false,
}: {
  textAr?: string | null;
  requireGemini?: boolean;
}): Promise<{
  textEn: string;
  provider: TranslationProvider;
}> {
  const normalized = (textAr ?? "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) {
    return { textEn: "", provider: requireGemini ? "gemini" : "builtin" };
  }

  const glossary = await getDynamicFootballGlossary();
  const lines = normalized.split("\n");
  const segments: string[] = [];
  const lineMeta = lines.map((rawLine) => {
    const leadWs = rawLine.match(/^\s*/)?.[0] ?? "";
    const core = rawLine.trim();
    const needsTranslation = core.length > 0 && ARABIC_CHAR_RE.test(core);
    if (needsTranslation) {
      segments.push(core);
    }
    return { leadWs, core, needsTranslation };
  });

  if (segments.length === 0) {
    return { textEn: normalized, provider: requireGemini ? "gemini" : "builtin" };
  }

  const { outputs, provider } = await translateBatchSegments(
    segments,
    glossary,
    requireGemini
  );

  let cursor = 0;
  const translatedLines = lineMeta.map((meta) => {
    if (!meta.core) return "";
    if (!meta.needsTranslation) return `${meta.leadWs}${meta.core}`;
    const translated = (outputs[cursor++] ?? meta.core).trim();
    return `${meta.leadWs}${translated}`;
  });

  return {
    textEn: translatedLines.join("\n").trim(),
    provider,
  };
}
