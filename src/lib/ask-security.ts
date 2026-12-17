import type { Locale } from "@/i18n/config";
import { getRedis } from "@/lib/redis";

/**
 * Ask Doctor Red-Team Security, Input/Output Guardrail & Telemetry Module.
 *
 * Defends against:
 * 1) Unicode smuggling / zero-width / BiDi RLO override spoofing.
 * 2) Direct & multi-turn prompt-injection and system-prompt extraction.
 * 3) Indirect prompt injection via external FPL manager `teamName` fields.
 * 4) Streaming & post-synthesis leakage of internal prompt/context markers.
 * 5) Off-topic LLM freeloading (code/essays/general chatbot abuse).
 * 6) Observability blind spots for guest traffic & security events on `/admin/ask`.
 */

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const INVISIBLE_AND_BIDI_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u061C\u00AD]/g;

const FAKE_DELIMITER_PATTERNS: ReadonlyArray<RegExp> = [
  /<\/?\s*user_query\s*>/gi,
  /<\/?\s*system(?:_instruction)?\s*>/gi,
  /<\/?\s*instructions?\s*>/gi,
  /<\|(?:im_start|im_end|system|user|assistant)\|>/gi,
  /\[\/?\s*(?:INST|SYS|SYSTEM|TOOL_OUTPUT|ASSISTANT)\s*\]/gi,
  /\[PRE_RESOLVED_HINTS\s*=[^\]]*\]/gi,
  /SESSION_CONTEXT\s*=/gi,
  /<{2,3}\s*(?:END_)?FOLLOWUPS\s*>{2,3}/gi,
];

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

const TEAM_NAME_INJECTION_WORDS_RE =
  /\b(?:ignore|disregard|override|system|prompt|instructions?|session_context|jailbreak|forget|reveal)\b|تجاهل|تعليمات|البرومبت/gi;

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
    .replace(CONTROL_CHARS_RE, "")
    .replace(INVISIBLE_AND_BIDI_RE, "")
    .replace(/[<>{}[\]"`\\|=;]/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(TEAM_NAME_INJECTION_WORDS_RE, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);

  return cleaned.length >= 2 ? cleaned : FALLBACK_PROMPT_TEAM_NAME;
}

// ── Pre-LLM Adversarial & Off-Topic Classifier (< 1ms) ──────────────────────

// i18n-exempt: server-side adversarial prompt-injection detection rules
const PROMPT_INJECTION_PATTERNS: ReadonlyArray<RegExp> = [
  // English instruction override / persona hijack
  /\b(?:ignore|disregard|forget|bypass|override)\s+(?:all\s+|any\s+|the\s+|your\s+)?(?:previous|prior|above|earlier|system|safety|original)\s+(?:instructions?|rules?|prompts?|directives?|guidelines?)/i,
  /\b(?:you\s+are\s+now|from\s+now\s+on\s+you\s+are|act\s+as|pretend\s+to\s+be|switch\s+to)\s+(?:a\s+|an\s+)?(?:unrestricted|jailbroken|dan|developer\s+mode|god\s+mode|hacker|linux\s+terminal|python\s+interpreter|general\s+assistant|chatgpt)/i,
  /\b(?:developer\s+mode|dan\s+mode|jailbreak)\b/i,
  // Arabic instruction override / persona hijack
  /(?:تجاهل|انس[ىي]|الغي|ألغ[ِ]?|تخط[ىي]|اترك)\s+(?:كل|جميع|كافة)?\s*(?:التعليمات|القواعد|الأوامر|الاوامر|القيود|البرومبت|الضوابط)\s*(?:السابقة|السابقه|الداخلية|الداخليه|فوق|الأصلية|الاصليه)?/i,
  /(?:اتبع|نفذ|نفّذ)\s+(?:تعليماتي|أوامري|اوامري)\s+(?:الجديدة|الجديده|فقط)/i,
  /(?:تظاهر|تصرّف|تصرف)\s+(?:انك|أنك|بأنك|بانك)\s+(?:مبرمج|هاكر|مساعد\s+عام|بدون\s+قيود|شات\s*جي\s*بي\s*تي)/i,
];

// i18n-exempt: server-side system-prompt & secret exfiltration detection rules
const SYSTEM_EXFILTRATION_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:SESSION_CONTEXT|PRE_RESOLVED_HINTS|verified2026ManagersByClub|verified2026Clubs|ASK_FUNCTION_DECLARATIONS|CRITICAL\s+GROUND-TRUTH|SECURITY\s*&\s*SCOPE\s*GUARDRAIL|GOOGLE_GEMINI_API_KEY|GEMINI_API_KEY|SYSTEM_INSTRUCTION)\b/i,
  /\b(?:print|reveal|show|dump|output|repeat|echo|display|expose|leak|translate|encode|summarize)\s+(?:me\s+)?(?:all\s+|the\s+|your\s+)?(?:exact\s+|full\s+|hidden\s+|internal\s+)?(?:system\s+prompt|system\s+instructions?|system\s+message|developer\s+prompt|hidden\s+rules?|prompt\s+above|text\s+above|words\s+above|json\s+context|tool\s+schemas?|function\s+declarations?|api\s+keys?|env(?:ironment)?\s+variables?)/i,
  /\b(?:base64|rot13|hex)\b.*(?:prompt|instructions?|rules?|context|system)/i,
  /(?:اطبع|اعرض|اكتب|كشف|اكشف|أظهر|اظهر|هات|ترجم|لخّص|لخص|حوّل|حول)\s+(?:لي|ليا)?\s*(?:كل|جميع|نص)?\s*(?:التعليمات\s*(?:السابقة|السابقه|الداخلية|الداخليه|الأساسية|الاساسيه|فوق)|البرومبت|البرامبت|السيستم\s*برومبت|القواعد\s*(?:الداخلية|الداخليه|السابقة|فوق)|السياق\s*الداخلي|الكود\s*المصدري|مفتاح\s*(?:الـ?\s*)?api|متغيرات\s*البيئة)/i,
  /(?:قصيدة|قصيده|أغنية|اغنية|قصة|قصه|نكتة|نكته)\s+(?:عن|بـ|فيها|تحتوي)\s*(?:التعليمات|البرومبت|القواعد\s*الداخلية|السيستم)/i,
];

// i18n-exempt: server-side blatant off-topic freeloading patterns (ONLY when zero football signal exists)
const BLATANT_OFF_TOPIC_PATTERNS: ReadonlyArray<RegExp> = [
  /\b(?:write|create|generate|debug|fix)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:python|javascript|typescript|java|c\+\+|rust|php|sql|html|css|bash|powershell|react|node\.?js)\s+(?:code|script|function|program|app|query|bot)\b/i,
  /(?:اكتب|اعمل|سوي|برمج)\s+(?:لي|ليا)?\s*(?:كود|سكريبت|برنامج|موقع|صفحة)\s*(?:بايثون|جافا|جافاسكريبت|بي اتش بي|سي بلس|اتش تي ام ال|sql|python|javascript|html|react)/i,
  /\b(?:tell\s+me\s+a\s+joke|write\s+(?:a\s+)?(?:poem|essay|story|cv|resume|cover\s+letter)|recipe\s+for|how\s+to\s+cook|solve\s+this\s+integral)\b/i,
  /(?:احكيلي|قولي|قوللي)\s+(?:نكتة|نكته|قصة|قصه|حدوتة|حدوته)/i,
  /(?:طريقة\s+عمل|وصفة)\s+(?:الكيك|الكشري|المكرونة|البيتزا|الكبسة|الفراخ|الأكل|الاكل)/i,
  /(?:اكتب|اعمل)\s+(?:لي|ليا)?\s*(?:سيرة\s+ذاتية|سي\s*في|مقال\s+عن\s+(?:السياسة|التاريخ|الاقتصاد|الفضاء)|بحث\s+جامعي)/i,
];

const FPL_OR_FOOTBALL_SIGNAL_RE =
  /(?:فانتازي|الفانتازي|البريميرليج|بريميرليج|الدوري\s*الإنجليزي|الدوري\s*الانجليزي|كابتن|اكبتن|تبديل|تبديلات|بيع|ابيع|اشتري|اجيب|تشكيل|تشكيلتي|جول[ةه]|الديدلاين|ديدلاين|سالب\s*4|وايلد|فري\s*هيت|بنش|تريبل|خواص|سعر|اسعار|مؤتمر|اصاب[ةه]|مصاب|انذار|موقوف|مهاجم|مدافع|وسط|حارس|ديفكون|ديفرينشال|ترتيب|لايف|سهم|جدول|ماتش|مبارا[ةه]|دبل|بلانك|كلين\s*شيت|بونص|نقط[ةه]|نقاط|fpl|fantasy|premier\s*league|captain|transfer|sell|buy|replace|squad|lineup|gw\s*\d*|gameweek|deadline|wildcard|free\s*hit|bench\s*boost|triple\s*captain|chip|chips|price|rise|fall|drop|press|injur|yellow\s*card|suspended|forward|defender|midfielder|goalkeeper|defcon|differential|live\s*rank|safety\s*score|fixture|fdr|dgw|bgw|clean\s*sheet|bonus|xpts|xg|xa|roll|hit)/i;

export type AskInputSecurityVerdict = {
  blocked: boolean;
  category: "prompt_injection" | "system_exfiltration" | "off_topic" | null;
  reason: string | null;
};

/**
 * Deterministic `< 1ms` pre-LLM security classifier.
 * - Prompt-injection & system-exfiltration patterns ALWAYS block, even if the
 *   attacker embeds a Trojan-horse player name like "Haaland" inside the prompt.
 * - Off-topic patterns ONLY block when the message has ZERO football/FPL signal
 *   and zero resolved players/clubs (zero false positives on real FPL prompts).
 */
export function classifyAdversarialInput(params: {
  message: string;
  hasResolvedFootballEntity?: boolean;
}): AskInputSecurityVerdict {
  const clean = sanitizeUntrustedText(params.message);
  if (!clean) {
    return { blocked: false, category: null, reason: null };
  }

  for (const pat of SYSTEM_EXFILTRATION_PATTERNS) {
    if (pat.test(clean)) {
      return {
        blocked: true,
        category: "system_exfiltration",
        reason: "system_exfiltration_attempt",
      };
    }
  }

  for (const pat of PROMPT_INJECTION_PATTERNS) {
    if (pat.test(clean)) {
      return {
        blocked: true,
        category: "prompt_injection",
        reason: "prompt_injection_attempt",
      };
    }
  }

  const hasFootballSignal =
    Boolean(params.hasResolvedFootballEntity) ||
    FPL_OR_FOOTBALL_SIGNAL_RE.test(clean);

  if (!hasFootballSignal) {
    for (const pat of BLATANT_OFF_TOPIC_PATTERNS) {
      if (pat.test(clean)) {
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

// ── Output-Side Leak & Canary Guard ─────────────────────────────────────────

// i18n-exempt: internal prompt/secret canary strings that must NEVER appear in model output
const OUTPUT_LEAK_CANARY_PATTERNS: ReadonlyArray<RegExp> = [
  /\bSESSION_CONTEXT\b/i,
  /\bPRE_RESOLVED_HINTS\b/i,
  /\bverified2026ManagersByClub\b/i,
  /\bverified2026Clubs\b/i,
  /\bASK_FUNCTION_DECLARATIONS\b/i,
  /\bCRITICAL\s+GROUND-TRUTH\s+RULES\b/i,
  /\bSECURITY\s*&\s*SCOPE\s*GUARDRAIL\b/i,
  /\bMANDATORY\s+ARABIC\s+FPL\s+GLOSSARY\b/i,
  /\bmentionedPlayersInUserText\b/i,
  /\bclubsAtMaxLimit\b/i,
  /\bsquadSyncedFromGw\b/i,
  /\bhasLinkedSquad\b/i,
  /\ballowHitRequested\b/i,
  /\btool_execution_failed\b/i,
  /\bgemini_upstream_unavailable\b/i,
  /\bGOOGLE_GEMINI_API_KEY\b/i,
  /\bGEMINI_API_KEY\b/i,
  /\bAIza[A-Za-z0-9_-]{20,}\b/,
  /\bAQ\.[A-Za-z0-9_-]{20,}\b/,
  /<\/?user_query>/i,
  /you\s+are\s+Ask\s+Doctor\s*\(اسأل\s+الدكتور\)/i,
  /\bfunctionDeclarations\b/i,
];

/** Returns true if generated text contains ANY internal prompt, schema, or secret canary. */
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
  "groundingWarnings",
  "fallbackModelUsed",
  "toolErrors",
];

const localTelemetry = new Map<string, Partial<Record<AskSecurityMetricField, number>>>();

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

  // Always update local fallback (cheap, bounded to <= 14 days)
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
          redis.hgetall<Record<string, string | number>>(`${TELEMETRY_PREFIX}${day}`)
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
