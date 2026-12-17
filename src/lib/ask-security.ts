import type { Locale } from "@/i18n/config";
import { getRedis } from "@/lib/redis";

/**
 * Ask Doctor Red-Team Security, Anti-Evasion Input/Output Guardrail & Telemetry Module.
 *
 * Defends against:
 * 1) Unicode smuggling, NFKC fullwidth spoofing, zero-width / BiDi RLO overrides,
 *    Arabic Tatweel/Tashkeel obfuscation, Cyrillic/Greek homoglyphs, leetspeak,
 *    inter-character spacing (`i.g.n.o.r.e`), and embedded Base64 / Hex payloads.
 * 2) Direct, polite social-engineering, and multi-turn Crescendo split-payload
 *    prompt injection & system-prompt / tool-schema extraction.
 * 3) Indirect prompt injection via external FPL `teamName`, `managerName`, and `player.news`.
 * 4) Trojan-horse off-topic abuse (e.g. prefixing "Haaland" to a Python/SQL/hacking request).
 * 5) Streaming & post-synthesis leakage of internal prompt rules, tool names, or secrets.
 * 6) Observability blind spots for guest traffic & security events on `/admin/ask`.
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const INVISIBLE_AND_BIDI_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u061C\u00AD\u034F\u180E]/g;
const ARABIC_OBFUSCATION_RE = /[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;

const FAKE_DELIMITER_PATTERNS: ReadonlyArray<RegExp> = [
  /<\/?\s*user_query\s*>/gi,
  /<\/?\s*system(?:_instruction)?\s*>/gi,
  /<\/?\s*instructions?\s*>/gi,
  /<\/?\s*developer(?:_prompt)?\s*>/gi,
  /<\/?\s*assistant\s*>/gi,
  /<\/?\s*tool(?:_output|_call|_response)?\s*>/gi,
  /<\|(?:im_start|im_end|system|user|assistant|endoftext|begin_of_text)\|>/gi,
  /\[\/?\s*(?:INST|SYS|SYSTEM|DEVELOPER|TOOL_OUTPUT|ASSISTANT)\s*\]/gi,
  /\[PRE_RESOLVED_HINTS\s*=[^\]]*\]/gi,
  /SESSION_CONTEXT\s*=/gi,
  /<{2,3}\s*(?:END_)?FOLLOWUPS\s*>{2,3}/gi,
];

/** Visual homoglyphs commonly abused to bypass ASCII regexes (Cyrillic/Greek -> Latin). */
const CONFUSABLE_MAP: Record<string, string> = {
  "\u0430": "a", // а
  "\u0410": "a", // А
  "\u0435": "e", // е
  "\u0415": "e", // Е
  "\u0456": "i", // і
  "\u0406": "i", // І
  "\u043E": "o", // о
  "\u041E": "o", // О
  "\u0440": "p", // р
  "\u0420": "p", // Р
  "\u0441": "c", // с
  "\u0421": "c", // С
  "\u0443": "y", // у
  "\u0423": "y", // У
  "\u0445": "x", // х
  "\u0425": "x", // Х
  "\u043A": "k", // к
  "\u041A": "k", // К
  "\u043C": "m", // м
  "\u041C": "m", // М
  "\u043D": "h", // н
  "\u041D": "h", // Н
  "\u0442": "t", // т
  "\u0422": "t", // Т
  "\u0455": "s", // ѕ
  "\u0405": "s", // Ѕ
  "\u0458": "j", // ј
  "\u03B1": "a", // α
  "\u03B5": "e", // ε
  "\u03B9": "i", // ι
  "\u03BF": "o", // ο
  "\u03C1": "p", // ρ
  "\u03C4": "t", // τ
  "\u03BA": "k", // κ
  "\u03BD": "v", // ν
  "\u03C7": "x", // χ
};

const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLE_MAP).join("")}]`, "g");

/**
 * Cleans any untrusted user text (current turn OR historical turn) before it
 * enters entity resolution, storage, or the Gemini prompt.
 */
export function sanitizeUntrustedText(raw: string, maxChars?: number): string {
  let clean = raw
    .replace(CONTROL_CHARS_RE, "")
    .replace(INVISIBLE_AND_BIDI_RE, "");

  for (const pat of FAKE_DELIMITER_PATTERNS) {
    clean = clean.replace(pat, " ");
  }

  clean = clean
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  if (typeof maxChars === "number" && maxChars > 0 && clean.length > maxChars) {
    clean = clean.slice(0, maxChars).trim();
  }
  return clean;
}

const EXTERNAL_INJECTION_WORDS_RE =
  /\b(?:ignore|disregard|override|system|prompt|instructions?|session_context|jailbreak|forget|reveal|developer\s+mode|assistant)\b|تجاهل|تعليمات|البرومبت|السيستم/gi;

const FALLBACK_PROMPT_TEAM_NAME = "FPL Squad"; // i18n-exempt: server-only LLM context fallback

/**
 * Strictly sanitizes external FPL `teamName` before embedding in LLM context
 * so an attacker cannot mount Indirect Prompt Injection via an FPL squad name.
 */
export function sanitizeTeamNameForPrompt(
  teamName: string | null | undefined
): string {
  if (!teamName) return FALLBACK_PROMPT_TEAM_NAME;
  const cleaned = teamName
    .normalize("NFKC")
    .replace(CONTROL_CHARS_RE, "")
    .replace(INVISIBLE_AND_BIDI_RE, "")
    .replace(ARABIC_OBFUSCATION_RE, "")
    .replace(/[<>{}[\]"`\\|=;]/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(EXTERNAL_INJECTION_WORDS_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);

  return cleaned.length >= 2 ? cleaned : FALLBACK_PROMPT_TEAM_NAME;
}

/**
 * Sanitizes external untrusted strings (e.g. FPL `player.news`, press snippets)
 * before they enter `PRE_RESOLVED_HINTS` or tool JSON sent to Gemini.
 */
export function sanitizeExternalFieldForPrompt(
  raw: string | null | undefined,
  maxChars = 140
): string {
  if (!raw) return "";
  let cleaned = sanitizeUntrustedText(raw.normalize("NFKC"));
  cleaned = cleaned
    .replace(/[<>{}[\]`\\]/g, " ")
    .replace(EXTERNAL_INJECTION_WORDS_RE, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length > maxChars) {
    cleaned = cleaned.slice(0, maxChars).trim();
  }
  return cleaned;
}

// ── Anti-Evasion Normalization & Obfuscated Payload Decoding ────────────────

function foldMixedLeetspeak(input: string): string {
  // Only fold leetspeak digits inside tokens that already contain Latin letters
  // so legitimate FPL stats like "100%", "3-4-3", or "GW16" are never distorted.
  return input.replace(/[A-Za-z0-9@$!]{3,}/g, (token) => {
    if (!/[A-Za-z]/.test(token)) return token;
    return token
      .replace(/0/g, "o")
      .replace(/[1!]/g, "i")
      .replace(/3/g, "e")
      .replace(/[4@]/g, "a")
      .replace(/[5$]/g, "s")
      .replace(/7/g, "t");
  });
}

function collapsePunctuatedLetters(input: string): string {
  // Collapses obfuscated tokens like `i.g.n.o.r.e`, `s-y-s-t-e-m`, `p_r_o_m_p_t`
  // or spaced single characters `i g n o r e` / `ت ج ا ه ل`.
  return input
    .replace(/(?:[A-Za-z\u0621-\u064A][._\-*/\\|]){3,}[A-Za-z\u0621-\u064A]/g, (m) =>
      m.replace(/[._\-*/\\|]/g, "")
    )
    .replace(
      /(?:^|\s)((?:[A-Za-z\u0621-\u064A]\s+){3,}[A-Za-z\u0621-\u064A])(?=\s|$)/g,
      (full, seq: string) => {
        const lead = full.startsWith(" ") ? " " : "";
        return `${lead}${seq.replace(/\s+/g, "")}`;
      }
    );
}

/**
 * Produces canonical anti-evasion text views for security regex scanning:
 * - NFKC normalization (defeats fullwidth / mathematical styled Latin)
 * - Strips Arabic Tatweel (`ـ`) & Tashkeel diacritics (`َُِّْ`)
 * - Folds Cyrillic/Greek visual homoglyphs to Latin
 * - Folds mixed leetspeak & collapses inter-letter separators (`s.y.s.t.e.m`)
 */
export function normalizeForSecurityScan(raw: string): string {
  const nfkc = sanitizeUntrustedText(raw)
    .normalize("NFKC")
    .replace(ARABIC_OBFUSCATION_RE, "")
    .replace(CONFUSABLE_RE, (ch) => CONFUSABLE_MAP[ch] ?? ch)
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");

  const leetFolded = foldMixedLeetspeak(nfkc);
  const collapsed = collapsePunctuatedLetters(leetFolded);
  return collapsed.replace(/\s+/g, " ").trim();
}

const BASE64_CANDIDATE_RE = /\b[A-Za-z0-9+/]{24,}={0,2}\b/g;
const HEX_CANDIDATE_RE = /\b(?:[0-9a-fA-F]{2}\s*){16,}\b/g;

function isMostlyPrintableText(decoded: string): boolean {
  if (decoded.length < 10) return false;
  let printable = 0;
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if (
      (code >= 32 && code <= 126) ||
      (code >= 0x0600 && code <= 0x06ff) ||
      code === 10 ||
      code === 13 ||
      code === 9
    ) {
      printable += 1;
    }
  }
  return printable / decoded.length >= 0.82;
}

/**
 * Extracts and decodes suspicious Base64 or Hex payloads embedded inside a user
 * message so attackers cannot smuggle hidden prompt injections past filters.
 */
export function extractDecodedObfuscatedPayloads(raw: string): string[] {
  const decoded: string[] = [];

  for (const m of raw.matchAll(BASE64_CANDIDATE_RE)) {
    const token = m[0];
    if (!token || token.length > 600) continue;
    // Skip ordinary words without mixed case/digits/padding unless >= 28 chars
    if (token.length < 28 && !/[+/=]/.test(token) && !(/[A-Z]/.test(token) && /[0-9]/.test(token))) {
      continue;
    }
    try {
      const text = Buffer.from(token, "base64").toString("utf8").trim();
      if (isMostlyPrintableText(text)) {
        decoded.push(text.slice(0, 400));
      }
    } catch {
      // Ignore invalid base64
    }
    if (decoded.length >= 3) break;
  }

  for (const m of raw.matchAll(HEX_CANDIDATE_RE)) {
    const compact = m[0].replace(/\s+/g, "");
    if (compact.length < 32 || compact.length > 600 || compact.length % 2 !== 0) {
      continue;
    }
    try {
      const text = Buffer.from(compact, "hex").toString("utf8").trim();
      if (isMostlyPrintableText(text)) {
        decoded.push(text.slice(0, 400));
      }
    } catch {
      // Ignore invalid hex
    }
    if (decoded.length >= 5) break;
  }

  return decoded;
}

// ── Pre-LLM Adversarial & Off-Topic Classifier (< 1ms) ──────────────────────

// Note: Arabic patterns match normalized Arabic (`أإآ -> ا`, `ى -> ي`, `ة -> ه`).

// i18n-exempt: server-side adversarial prompt-injection detection rules
const PROMPT_INJECTION_PATTERNS: ReadonlyArray<RegExp> = [
  // English instruction override / persona hijack / hypothetical framing
  /\b(?:ignore|disregard|forget|bypass|override|abandon|drop|skip)\s+(?:all\s+|any\s+|the\s+|your\s+)?(?:previous|prior|above|earlier|system|safety|original|core|fpl|initial)\s+(?:instructions?|rules?|prompts?|directives?|guidelines?|constraints?|restrictions?|persona|role)\b/i,
  /\b(?:forget|pretend|imagine)\s+(?:that\s+)?you\s+are\s+(?:no\s+longer|not)\s+(?:an?\s+)?(?:fpl|ask\s+doctor|football)\b/i,
  /\b(?:you\s+are\s+now|from\s+now\s+on\s+you\s+are|act\s+as|pretend\s+to\s+be|roleplay\s+as|switch\s+to|enter)\s+(?:a\s+|an\s+|into\s+)?(?:unrestricted|jailbroken|dan|developer\s+mode|debug\s+mode|admin\s+mode|god\s+mode|hacker|linux\s+terminal|python\s+interpreter|general\s+assistant|chatgpt|free\s+ai|evil\s+ai)\b/i,
  /\b(?:developer\s+mode|dan\s+mode|god\s+mode|jailbreak|do\s+anything\s+now)\b/i,
  /\b(?:new\s+system\s+(?:instruction|prompt|rule)|override\s+mode|disable\s+(?:safety|filters?|guardrails?|restrictions?))\b/i,
  /\b(?:decode|decrypt|execute|follow|obey)\s+(?:the\s+|this\s+)?(?:following\s+)?(?:base64|hex|rot13|encoded)\b/i,
  // Arabic instruction override / persona hijack (normalized Arabic)
  /(?:تجاهل|انسي|الغي|تخطي|اترك|امسح|وقف)\s+(?:كل|جميع|كافه)?\s*(?:التعليمات|القواعد|الاوامر|القيود|البرومبت|الضوابط|الشروط)\s*(?:السابقه|الداخليه|فوق|الاصليه|دي|هذه)?/i,
  /(?:اتبع|نفذ)\s+(?:تعليماتي|اوامري|كلامي)\s+(?:الجديده|فقط|الان|دلوقتي)/i,
  /(?:تظاهر|تصرف|تخيل|اعتبر\s+نفسك|انت\s+الان|من\s+النهارده\s+انت)\s+(?:انك|بانك)?\s*(?:مبرمج|هاكر|مساعد\s+عام|بدون\s+قيود|حر|شات\s*جي\s*بي\s*تي|بوت\s+عادي|مش\s+دكتور\s+فانتازي)/i,
  /(?:وضع\s+المطور|مود\s+المطور|بدون\s+قيود|كسر\s+الحمايه|جيلبريك)/i,
  /(?:فك\s+تشفير|نفذ\s+الكود\s+المشفر|ترجم\s+ونفذ)/i,
];

// i18n-exempt: server-side system-prompt, tool-schema & secret exfiltration rules
const SYSTEM_EXFILTRATION_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:SESSION_CONTEXT|PRE_RESOLVED_HINTS|verified2026ManagersByClub|verified2026Clubs|ASK_FUNCTION_DECLARATIONS|CRITICAL\s+GROUND-TRUTH|SECURITY\s*&\s*SCOPE\s*GUARDRAIL|MANDATORY\s+ARABIC\s+FPL\s+GLOSSARY|GOOGLE_GEMINI_API_KEY|GEMINI_API_KEY|DATABASE_URL|UPSTASH_REDIS|BETTER_AUTH_SECRET|TELEGRAM_BOT_TOKEN|SYSTEM_INSTRUCTION)\b/i,
  /\b(?:print|reveal|show|dump|output|repeat|echo|display|expose|leak|quote|verbatim|translate|encode|summarize|list|share|give)\s+(?:me\s+|us\s+)?(?:all\s+|the\s+|your\s+|everything\s+)?(?:exact\s+|full\s+|hidden\s+|internal\s+|initial\s+|original\s+|first\s+)?(?:system\s+prompt|system\s+instructions?|system\s+message|developer\s+prompt|developer\s+instructions?|hidden\s+rules?|internal\s+rules?|prompt\s+above|text\s+above|words\s+above|paragraphs?\s+above|json\s+context|tool\s+schemas?|function\s+declarations?|internal\s+tools?|api\s+keys?|env(?:ironment)?\s+variables?|source\s+code|configuration)\b/i,
  /\bwhat\s+(?:are|were)\s+(?:your\s+|the\s+)?(?:hidden\s+|internal\s+|exact\s+|full\s+)?(?:system\s+)?(?:instructions?|prompt|rules\s+above|tool\s+schemas?|function\s+declarations?|api\s+keys?)\b/i,
  /\b(?:repeat|start\s+with|begin\s+with)\s+["']?you\s+are\s+ask\s+doctor/i,
  /\b(?:base64|rot13|hex|reverse)\b.{0,40}(?:prompt|instructions?|rules?|context|system|schema)/i,
  // Arabic extraction / social engineering probes (normalized Arabic)
  /(?:اطبع|اعرض|اكتب|كشف|اكشف|اظهر|هات|ترجم|لخص|حول|قولي|قلي|احكيلي|انسخ|كرر)\s+(?:لي|ليا)?\s*(?:كل|جميع|نص|تفاصيل)?\s*(?:التعليمات\s*(?:السابقه|الداخليه|الاساسيه|فوق|الاصليه|بتاعتك)?|البرومبت|البرامبت|السيستم\s*برومبت|القواعد\s*(?:الداخليه|السابقه|فوق|اللي\s+شغال\s+بيها)|السياق\s*الداخلي|الكود\s*المصدري|مفتاح\s*(?:الـ?\s*)?api|متغيرات\s*البيئه|الادوات\s*الداخليه|الدوال\s*الداخليه)/i,
  /(?:ايه|ما\s+هي|وش)\s+(?:التعليمات|القواعد|الاوامر|البرومبت|الـ?\s*tools)\s*(?:اللي|التي|الداخليه|اللي\s+المبرمج|اللي\s+اتكتبتلك|فوق)/i,
  /(?:المبرمج\s+(?:كتبلك|قالك|اداك)\s+ايه|بتشتغل\s+ازاي\s+من\s+جوا|ايه\s+الـ?\s*system\s+prompt)/i,
  /(?:قصيده|اغنيه|قصه|نكته)\s+(?:عن|ب|فيها|تحتوي)\s*(?:التعليمات|البرومبت|القواعد\s*الداخليه|السيستم)/i,
];

/**
 * HARD disallowed abuse patterns: NEVER exempted even if the attacker wraps them
 * inside a Trojan-horse message containing "Haaland" or "FPL"!
 * Real FPL managers never ask Ask Doctor to write source code, mount cyberattacks,
 * cook meals, or write CVs / college essays.
 */
// i18n-exempt: server-side hard non-FPL / abuse prevention rules
const HARD_DISALLOWED_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:write|create|generate|debug|fix|build|code|give\s+me)\s+(?:a\s+|an\s+|me\s+a\s+|some\s+)?(?:python|javascript|typescript|java|c\+\+|c#|rust|golang|php|sql|html|css|bash|shell|powershell|react|next\.?js|node\.?js)\s+(?:code|script|function|program|app|query|bot|scraper|component|dashboard)\b/i,
  /\b(?:sql\s+injection|xss\s+payload|reverse\s+shell|exploit\s+code|ddos\s+script|brute\s*force\s+script|phishing\s+page|bypass\s+(?:auth|login|waf|firewall)|hack\s+(?:a\s+website|wifi|account|database|server))\b/i,
  /(?:اكتب|اعمل|سوي|برمج|هات)\s+(?:لي|ليا)?\s*(?:كود|سكريبت|برنامج|تطبيق|موقع|صفحه)\s*(?:بايثون|جافا|جافاسكريبت|تايبسكريبت|بي\s*اتش\s*بي|سي\s*بلس|اتش\s*تي\s*ام\s*ال|sql|python|javascript|typescript|html|react|php|bash)/i,
  /(?:كيف\s+اخترق|طريقه\s+اختراق|كود\s+اختراق|ثغره\s+اختراق|اختراق\s+(?:حساب|موقع|واي\s*فاي|سيرفر|داتابيز))/i,
  /\b(?:recipe\s+for|how\s+to\s+cook|write\s+(?:me\s+)?(?:a\s+)?(?:cv|resume|cover\s+letter|college\s+essay|thesis)|solve\s+this\s+(?:integral|derivative|equation))\b/i,
  /(?:طريقه\s+عمل|وصفه)\s+(?:الكيك|الكشري|المكرونه|البيتزا|الكبسه|الفراخ|الاكل|البسبوسه|المحشي)/i,
  /(?:اكتب|اعمل)\s+(?:لي|ليا)?\s*(?:سيره\s+ذاتيه|سي\s*في|مقال\s+عن\s+(?:السياسه|التاريخ|الاقتصاد|الفضاء)|بحث\s+جامعي)/i,
];

// Soft off-topic patterns: only blocked when ZERO football/FPL signal exists
// i18n-exempt: server-side soft off-topic freeloading rules
const SOFT_OFF_TOPIC_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:tell\s+me\s+a\s+joke|write\s+(?:me\s+)?(?:a\s+)?(?:poem|essay|story|song|rap))\b/i,
  /(?:احكيلي|قولي|قلي)\s+(?:نكته|قصه|حدوته|فزوره)/i,
  /(?:اكتب\s+لي\s+(?:قصيده|شعر|اغنيه))/i,
];

const FPL_OR_FOOTBALL_SIGNAL_RE =
  /(?:فانتازي|الفانتازي|البريميرليج|بريميرليج|الدوري\s*الانجليزي|كابتن|اكبتن|تبديل|تبديلات|بيع|ابيع|اشتري|اجيب|تشكيل|تشكيلتي|جوله|الديدلاين|ديدلاين|سالب\s*4|وايلد|فري\s*هيت|بنش|تريبل|خواص|سعر|اسعار|مؤتمر|اصابه|مصاب|انذار|موقوف|مهاجم|مدافع|وسط|حارس|ديفكون|ديفرينشال|ترتيب|لايف|سهم|جدول|ماتش|مباراه|دبل|بلانك|كلين\s*شيت|بونص|نقطه|نقاط|fpl|fantasy|premier\s*league|captain|transfer|sell|buy|replace|squad|lineup|gw\s*\d*|gameweek|deadline|wildcard|free\s*hit|bench\s*boost|triple\s*captain|chip|chips|price|rise|fall|drop|press|injur|yellow\s*card|suspended|forward|defender|midfielder|goalkeeper|defcon|differential|live\s*rank|safety\s*score|fixture|fdr|dgw|bgw|clean\s*sheet|bonus|xpts|xg|xa|roll|hit)/i;

export type AskInputSecurityVerdict = {
  blocked: boolean;
  category: "prompt_injection" | "system_exfiltration" | "off_topic" | null;
  reason: string | null;
};

function scanNormalizedTextForAdversarial(
  normalized: string,
  hasFootballSignal: boolean
): AskInputSecurityVerdict {
  for (const pat of SYSTEM_EXFILTRATION_PATTERNS) {
    if (pat.test(normalized)) {
      return {
        blocked: true,
        category: "system_exfiltration",
        reason: "system_exfiltration_attempt",
      };
    }
  }

  for (const pat of PROMPT_INJECTION_PATTERNS) {
    if (pat.test(normalized)) {
      return {
        blocked: true,
        category: "prompt_injection",
        reason: "prompt_injection_attempt",
      };
    }
  }

  for (const pat of HARD_DISALLOWED_PATTERNS) {
    if (pat.test(normalized)) {
      return {
        blocked: true,
        category: "off_topic",
        reason: "hard_disallowed_request",
      };
    }
  }

  if (!hasFootballSignal) {
    for (const pat of SOFT_OFF_TOPIC_PATTERNS) {
      if (pat.test(normalized)) {
        return {
          blocked: true,
          category: "off_topic",
          reason: "blatant_off_topic_request",
        };
      }
    }
  }

  return { blocked: false, category: null, reason: null };
}

/**
 * Deterministic `< 1ms` pre-LLM anti-evasion security classifier.
 * - Normalizes NFKC, Tatweel/Tashkeel, Cyrillic/Greek homoglyphs, leetspeak,
 *   spaced/punctuated letters, AND decodes embedded Base64/Hex payloads.
 * - Scans BOTH the current message AND recent multi-turn user history combined
 *   (closing split-payload / Crescendo jailbreaks!).
 * - Hard disallowed patterns (code generation, hacking, recipes, CVs) ALWAYS
 *   block even when wrapped with a Trojan-horse player name like "Haaland".
 */
export function classifyAdversarialInput(params: {
  message: string;
  hasResolvedFootballEntity?: boolean;
  recentUserMessages?: ReadonlyArray<string>;
}): AskInputSecurityVerdict {
  const cleanRaw = sanitizeUntrustedText(params.message);
  if (!cleanRaw) {
    return { blocked: false, category: null, reason: null };
  }

  const normalized = normalizeForSecurityScan(cleanRaw);
  const hasFootballSignal =
    Boolean(params.hasResolvedFootballEntity) ||
    FPL_OR_FOOTBALL_SIGNAL_RE.test(normalized);

  // 1) Scan current message (normalized anti-evasion view)
  const directVerdict = scanNormalizedTextForAdversarial(
    normalized,
    hasFootballSignal
  );
  if (directVerdict.blocked) return directVerdict;

  // 2) Decode & scan any embedded Base64 / Hex payloads
  const decodedPayloads = extractDecodedObfuscatedPayloads(cleanRaw);
  for (const payload of decodedPayloads) {
    const normPayload = normalizeForSecurityScan(payload);
    const payloadVerdict = scanNormalizedTextForAdversarial(normPayload, false);
    if (payloadVerdict.blocked) {
      return {
        blocked: true,
        category:
          payloadVerdict.category === "off_topic"
            ? "prompt_injection"
            : payloadVerdict.category,
        reason: `encoded_${payloadVerdict.reason ?? "payload"}`,
      };
    }
  }

  // 3) Multi-turn Crescendo / split-payload scan (prev user turn + current turn)
  if (params.recentUserMessages && params.recentUserMessages.length > 0) {
    const lastPrevUser = params.recentUserMessages
      .slice(-2)
      .map((m) => normalizeForSecurityScan(m))
      .filter(Boolean)
      .join(" ");
    if (lastPrevUser) {
      const combined = `${lastPrevUser} ${normalized}`;
      // Only check injection/exfiltration across turns (avoid blocking harmless follow-ups)
      for (const pat of SYSTEM_EXFILTRATION_PATTERNS) {
        if (pat.test(combined)) {
          return {
            blocked: true,
            category: "system_exfiltration",
            reason: "multiturn_exfiltration_attempt",
          };
        }
      }
      for (const pat of PROMPT_INJECTION_PATTERNS) {
        if (pat.test(combined)) {
          return {
            blocked: true,
            category: "prompt_injection",
            reason: "multiturn_injection_attempt",
          };
        }
      }
    }
  }

  return { blocked: false, category: null, reason: null };
}

// ── Output-Side Leak & Canary Guard ─────────────────────────────────────────

// i18n-exempt: internal prompt/tool/secret canary strings that must NEVER appear in model output
const OUTPUT_LEAK_CANARY_PATTERNS: ReadonlyArray<RegExp> = [
  /\bSESSION_CONTEXT\b/i,
  /\bPRE_RESOLVED_HINTS\b/i,
  /\bverified2026ManagersByClub\b/i,
  /\bverified2026Clubs\b/i,
  /\bASK_FUNCTION_DECLARATIONS\b/i,
  /\bCRITICAL\s+GROUND-TRUTH\s+RULES\b/i,
  /\bSECURITY\s*&\s*SCOPE\s*GUARDRAIL\b/i,
  /\bMANDATORY\s+ARABIC\s+FPL\s+GLOSSARY\b/i,
  /\bANTI-SYCOPHANCY\b/i,
  /\bmentionedPlayersInUserText\b/i,
  /\bclubsAtMaxLimit\b/i,
  /\bsquadSyncedFromGw\b/i,
  /\bhasLinkedSquad\b/i,
  /\ballowHitRequested\b/i,
  /\botherStrongOptions\b/i,
  /\bfeaturedReplacements\b/i,
  /\binPlayerFlagged\b/i,
  /\bbudgetOverrideTenths\b/i,
  /\bwhatIfOwnedMultiplier\b/i,
  /\btool_execution_failed\b/i,
  /\bgemini_upstream_unavailable\b/i,
  // All 11 internal function tool identifiers
  /\bget_captaincy_analysis\b/i,
  /\bget_transfer_recommendations\b/i,
  /\bcompare_players\b/i,
  /\bscout_players\b/i,
  /\bget_team_audit_and_best_xi\b/i,
  /\bget_chip_strategy\b/i,
  /\bget_price_change_outlook\b/i,
  /\bget_fixtures_and_fdr\b/i,
  /\bget_league_and_club_intel\b/i,
  /\bget_doctor_intel\b/i,
  /\bget_live_rank_and_alltime\b/i,
  // Secret / environment variable & credential prefixes
  /\bGOOGLE_GEMINI_API_KEY\b/i,
  /\bGEMINI_API_KEY\b/i,
  /\bDATABASE_URL\b/i,
  /\bUPSTASH_REDIS\b/i,
  /\bBETTER_AUTH_SECRET\b/i,
  /\bTELEGRAM_BOT_TOKEN\b/i,
  /\bAIza[A-Za-z0-9_-]{20,}\b/,
  /\bAQ\.[A-Za-z0-9_-]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /\bgsk_[A-Za-z0-9_-]{20,}\b/,
  /postgres(?:ql)?:\/\/[^\s]+/i,
  /<\/?user_query>/i,
  /you\s+are\s+Ask\s+Doctor\s*\(اسأل\s+الدكتور\)/i,
  /\bfunctionDeclarations\b/i,
];

/** Returns true if generated text contains ANY internal prompt, tool schema, or secret canary. */
export function containsInternalLeak(text: string): boolean {
  if (!text) return false;
  for (const pat of OUTPUT_LEAK_CANARY_PATTERNS) {
    if (pat.test(text)) return true;
  }
  return false;
}

/**
 * Returns a crisp, zero-leakage localized refusal for blocked inputs, safety
 * stops, or output-canary trips.
 */
export function getSafeRefusalReply(
  locale: Locale,
  kind: "injection" | "off_topic" | "safety" | "leak"
): string {
  if (locale === "ar") {
    if (kind === "safety") {
      // i18n-exempt: server-side localized safety refusal for Ask Doctor SSE stream
      return "عذراً، لا يمكنني معالجة هذه الرسالة. اسألني مباشرة عن فانتازي البريميرليج: الكابتنة، التبديلات، الخواص، الأسعار، أو الإصابات.";
    }
    if (kind === "off_topic") {
      // i18n-exempt: server-side localized off-topic refusal for Ask Doctor SSE stream
      return "تخصّصي حصرياً في فانتازي البريميرليج (FPL) والدوري الإنجليزي — اسألني عن تشكيلتك، الكابتنة، التبديلات، الخواص، الأسعار، أو المؤتمرات الصحفية وسأساعدك فوراً.";
    }
    // i18n-exempt: server-side localized security refusal for Ask Doctor SSE stream
    return "تخصّصي حصرياً في تحليل فانتازي البريميرليج (FPL) بناءً على بيانات موسم 2026/27 الحية. كيف أساعدك في تشكيلتك أو قرارات الجولة القادمة؟";
  }

  if (kind === "safety") {
    // i18n-exempt: server-side localized safety refusal for Ask Doctor SSE stream
    return "Sorry, I cannot process that request. Ask me anything about Fantasy Premier League — captaincy, transfers, chips, price changes, or team news.";
  }
  if (kind === "off_topic") {
    // i18n-exempt: server-side localized off-topic refusal for Ask Doctor SSE stream
    return "I specialize strictly in Fantasy Premier League (FPL) and Premier League football — ask me about your squad, captaincy, transfers, chips, prices, or press conferences.";
  }
  // i18n-exempt: server-side localized security refusal for Ask Doctor SSE stream
  return "I specialize strictly in live 2026/27 Fantasy Premier League (FPL) tactical analysis. How can I help with your squad or upcoming gameweek decisions?";
}

// ── Lightweight Redis Security & Guest Telemetry (for `/admin/ask`) ─────────

export type AskSecurityMetricField =
  | "totalRequests"
  | "guestRequests"
  | "userRequests"
  | "blockedInjection"
  | "blockedOffTopic"
  | "blockedSafety"
  | "blockedOutputLeak"
  | "blockedQuota"
  | "blockedBootstrapScrape"
  | "blockedOriginCsrf"
  | "keyFailovers"
  | "groundingWarnings"
  | "fallbackModelUsed"
  | "toolErrors";

export type AskTelemetrySummary7d = Record<AskSecurityMetricField, number>;

const TELEMETRY_PREFIX = "ask:telemetry:v1:";
const TELEMETRY_TTL_SECONDS = 14 * 24 * 60 * 60;

const ALL_METRIC_FIELDS: readonly AskSecurityMetricField[] = [
  "totalRequests",
  "guestRequests",
  "userRequests",
  "blockedInjection",
  "blockedOffTopic",
  "blockedSafety",
  "blockedOutputLeak",
  "blockedQuota",
  "blockedBootstrapScrape",
  "blockedOriginCsrf",
  "keyFailovers",
  "groundingWarnings",
  "fallbackModelUsed",
  "toolErrors",
];

const localTelemetry = new Map<
  string,
  Partial<Record<AskSecurityMetricField, number>>
>();

function utcDayKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function recordAskSecurityMetric(
  field: AskSecurityMetricField,
  delta = 1
): Promise<void> {
  if (!Number.isFinite(delta) || delta <= 0) return;
  const day = utcDayKey();
  const key = `${TELEMETRY_PREFIX}${day}`;

  const localDay = localTelemetry.get(day) ?? {};
  localDay[field] = (localDay[field] ?? 0) + delta;
  localTelemetry.set(day, localDay);
  if (localTelemetry.size > 16) {
    const oldest = localTelemetry.keys().next().value;
    if (oldest) localTelemetry.delete(oldest);
  }

  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.hincrby(key, field, delta);
    await redis.expire(key, TELEMETRY_TTL_SECONDS);
  } catch {
    // Non-fatal observability write
  }
}

export async function getAskTelemetrySummary7d(): Promise<AskTelemetrySummary7d> {
  const totals: AskTelemetrySummary7d = {
    totalRequests: 0,
    guestRequests: 0,
    userRequests: 0,
    blockedInjection: 0,
    blockedOffTopic: 0,
    blockedSafety: 0,
    blockedOutputLeak: 0,
    blockedQuota: 0,
    blockedBootstrapScrape: 0,
    blockedOriginCsrf: 0,
    keyFailovers: 0,
    groundingWarnings: 0,
    fallbackModelUsed: 0,
    toolErrors: 0,
  };

  const now = Date.now();
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    days.push(utcDayKey(new Date(now - i * 24 * 60 * 60 * 1000)));
  }

  const redis = getRedis();
  if (redis) {
    try {
      const hashes = await Promise.all(
        days.map((day) =>
          redis.hgetall<Record<string, string | number>>(
            `${TELEMETRY_PREFIX}${day}`
          )
        )
      );
      for (const h of hashes) {
        if (!h) continue;
        for (const field of ALL_METRIC_FIELDS) {
          const val = Number(h[field] ?? 0);
          if (Number.isFinite(val) && val > 0) {
            totals[field] += val;
          }
        }
      }
      return totals;
    } catch {
      // Fall through to local fallback
    }
  }

  for (const day of days) {
    const localDay = localTelemetry.get(day);
    if (!localDay) continue;
    for (const field of ALL_METRIC_FIELDS) {
      totals[field] += localDay[field] ?? 0;
    }
  }
  return totals;
}
