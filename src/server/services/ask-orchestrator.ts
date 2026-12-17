import type { Locale } from "@/i18n/config";
import {
  resolveAskEntities,
  resolveSinglePlayerId,
  type ResolvedPlayerMatch,
} from "@/lib/ask-entity-resolver";
import {
  ASK_MAX_HISTORY_TURNS,
  type AskChatHistoryTurn,
  type AskStreamEvent,
  type AskUiBlock,
} from "@/lib/ask-types";
import type { PlannerPlayer } from "@/lib/planner-types";
import { normalizeSearchToken } from "@/lib/player-names";
import {
  ASK_TOOL_STEP_BY_NAME,
  buildCompactContextForLlm,
  executeAskTool,
  type AskSessionContext,
  type AskToolName,
} from "@/server/services/ask-tools";

const ARABIC_RE = /[\u0600-\u06FF]/;
const FOLLOWUPS_START_TAG = "<<<FOLLOWUPS>>>";
const FOLLOWUPS_END_TAG = "<<<END_FOLLOWUPS>>>";
const MAX_TOOL_ROUNDS = 2;

const VALID_TOOL_NAMES = new Set<AskToolName>([
  "get_captaincy_analysis",
  "get_transfer_recommendations",
  "compare_players",
  "scout_players",
  "get_team_audit_and_best_xi",
  "get_chip_strategy",
  "get_price_change_outlook",
  "get_fixtures_and_fdr",
  "get_doctor_intel",
  "get_live_rank_and_alltime",
]);

function resolveGeminiApiKey(): string | null {
  const candidates = [
    process.env.GOOGLE_GEMINI_API_KEY?.trim(),
    process.env.GEMINI_API_KEY?.trim(),
  ].filter((k): k is string => Boolean(k));

  return (
    candidates.find((k) => k.startsWith("AQ.") || k.startsWith("AIza")) ??
    candidates[0] ??
    null
  );
}

const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

function isModelOnCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelRateLimited(model: string): void {
  modelCooldownUntil.set(model, Date.now() + RATE_LIMIT_COOLDOWN_MS);
}

function getGeminiModelChain(): string[] {
  // Ordered for highest Arabic & English FPL fluency:
  // - gemini-3-flash-preview: full Flash quality (guarded by 5-min 429 cooldown)
  // - gemini-3.1-flash-lite (LOW thinking): high-quota, zero foreign-script drift
  // - gemini-flash-lite-latest: resilient fallback
  // (Explicitly excludes gemini-3.5-flash-lite due to Arabic/Hebrew tokenizer drift.)
  const raw = [
    process.env.ASK_DOCTOR_GEMINI_MODEL?.trim(),
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

  const active = raw.filter((m) => !isModelOnCooldown(m));
  return active.length > 0 ? active : raw;
}

/**
 * Defensive post-pass for Arabic Ask Doctor prose & follow-up chips:
 * enforces DoctorFPL's approved Arabic FPL terminology (`الخواص` instead of
 * `الشيبس`), strips any stray foreign-script characters or tatweel artifacts,
 * and normalizes missing spaces after Markdown bullet hyphens (`-Word`).
 */
function sanitizeArabicAskText(text: string): string {
  return text
    .replace(/الشيبس/g, "الخواص")
    .replace(/شيبس/g, "خواص")
    .replace(/(?:فرصة\s+)?الهول/g, "فرصة الـ +10 نقاط")
    .replace(/[\u0400-\u05FF\u0900-\u0FFF\u3000-\u9FFF]/g, "")
    .replace(/الـ([أ-ي])/g, "ال$1")
    .replace(/(^|\n)-([^\s\d\-*])/g, "$1- $2");
}

/** Auto-matches the user's message language so Arabic gets Arabic and English gets English. */
export function detectReplyLocale(message: string, fallback: Locale): Locale {
  if (ARABIC_RE.test(message)) return "ar";
  if (/[A-Za-z]{3,}/.test(message)) return "en";
  return fallback;
}

/** Gemini native function declarations covering all 10 deterministic DoctorFPL tools. */
const ASK_FUNCTION_DECLARATIONS = [
  {
    name: "get_captaincy_analysis",
    description: // i18n-exempt: server-only Gemini tool schema description
      "compute captaincy picks with xPts, haul probability, opponent FDR, rotation risk, safe vs differential roles, and All-Time managers captaincy percentage",
    parameters: {
      type: "OBJECT",
      properties: {
        gwId: { type: "INTEGER", description: "target gameweek number 1..38" },
        includeGeneral: {
          type: "BOOLEAN",
          description: "set true for league-wide top captains instead of only squad players",
        },
      },
    },
  },
  {
    name: "get_transfer_recommendations",
    description: // i18n-exempt: server-only Gemini tool schema description
      "compute optimal transfer plans for the user's linked squad: use mode='best_moves' for general best transfers; use mode='replace_player' with ONLY sellPlayer when the user asks whether to sell a player or who should replace them (NEVER guess buyPlayer!); use mode='buy_target' with buyPlayer to find routes to buy a target; use mode='evaluate_move' with BOTH sellPlayer and buyPlayer ONLY when the user explicitly named both players",
    parameters: {
      type: "OBJECT",
      properties: {
        gwId: { type: "INTEGER", description: "target gameweek 1..38" },
        mode: {
          type: "STRING",
          enum: ["best_moves", "replace_player", "buy_target", "evaluate_move"],
        },
        sellPlayer: {
          type: "STRING",
          description: "player ID or name to sell (used by replace_player or evaluate_move)",
        },
        buyPlayer: {
          type: "STRING",
          description:
            "target player ID or name to buy — ONLY pass if the user explicitly asked about buying this player (NEVER invent a buyPlayer for 'Should I sell X?' questions)",
        },
        allowHit: { type: "BOOLEAN" },
      },
    },
  },
  {
    name: "compare_players",
    description: // i18n-exempt: server-only Gemini tool schema description
      "compare 2 to 4 players head-to-head across GW xPts, multi-GW xPts, haul probability, form, xGI/90, DEFCON/90, rotation risk, tactical tags (OOP/DEFCON/Talisman), and upcoming fixtures",
    parameters: {
      type: "OBJECT",
      properties: {
        players: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "2 to 4 player IDs or names",
        },
        horizonGws: { type: "INTEGER", description: "horizon gameweeks 1..8, default 5" },
      },
      required: ["players"],
    },
  },
  {
    name: "scout_players",
    description: // i18n-exempt: server-only Gemini tool schema description
      "scout and rank FPL players by position, price ceiling, ownership cap, club, and metric (gw_xpts, horizon_xpts, haul_prob, form, defcon, differential, value)",
    parameters: {
      type: "OBJECT",
      properties: {
        positionId: {
          type: "INTEGER",
          description: "1=GKP, 2=DEF, 3=MID, 4=FWD",
        },
        maxPriceTenths: {
          type: "INTEGER",
          description: "max price in tenths e.g. 75 for £7.5m",
        },
        minPriceTenths: { type: "INTEGER" },
        teamId: { type: "INTEGER" },
        maxOwnershipPct: { type: "NUMBER", description: "e.g. 12 for <= 12% owned" },
        sortBy: {
          type: "STRING",
          enum: [
            "gw_xpts",
            "horizon_xpts",
            "haul_prob",
            "form",
            "defcon",
            "differential",
            "value",
          ],
        },
        horizonGws: { type: "INTEGER" },
        excludeOwned: { type: "BOOLEAN" },
        limit: { type: "INTEGER" },
      },
    },
  },
  {
    name: "get_team_audit_and_best_xi",
    description: // i18n-exempt: server-only Gemini tool schema description
      "audit the user's 15-player squad with 5-pillar DoctorFPL Expert Rating, optimal Best XI formation, bench order, injuries, yellow-card suspension tightrope, and tonight price drop alerts",
    parameters: {
      type: "OBJECT",
      properties: {
        gwId: { type: "INTEGER" },
      },
    },
  },
  {
    name: "get_chip_strategy",
    description: // i18n-exempt: server-only Gemini tool schema description
      "evaluate optimal windows for remaining FPL chips (WC, FH, BB, TC) using Chip Strategy Engine 3.0 including dead-bench blockers, DGW/BGW windows, and Half-1 expiry",
    parameters: {
      type: "OBJECT",
      properties: {
        chip: { type: "STRING", enum: ["WC", "FH", "BB", "TC"] },
      },
    },
  },
  {
    name: "get_price_change_outlook",
    description: // i18n-exempt: server-only Gemini tool schema description
      "check tonight's FPL price risers and fallers, progress %, likelihood, and for linked squads whether the 50% selling-price profit shield protects a player from losing value tonight",
    parameters: {
      type: "OBJECT",
      properties: {
        players: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "optional specific player IDs or names to check",
        },
        scope: { type: "STRING", enum: ["my_squad", "top_movers"] },
      },
    },
  },
  {
    name: "get_fixtures_and_fdr",
    description: // i18n-exempt: server-only Gemini tool schema description
      "rank Premier League club fixture difficulty over 3..10 gameweeks in overall, attack, or defence mode, or inspect a specific club's upcoming fixtures including Blank/Double GWs",
    parameters: {
      type: "OBJECT",
      properties: {
        teamId: { type: "INTEGER", description: "optional specific club teamId" },
        horizonGws: { type: "INTEGER", description: "3..10, default 5" },
        mode: { type: "STRING", enum: ["overall", "attack", "defence"] },
      },
    },
  },
  {
    name: "get_doctor_intel",
    description: // i18n-exempt: server-only Gemini tool schema description
      "retrieve DoctorFPL's active-GW press conference quotes, predicted Premier League lineups with start probabilities, exclusive Doctor's Notes, matching editorial/leak posts, and official injury/yellow-card details. Runs silently in the background when paired with transfer/captaincy/lineup tools unless the user explicitly asks for press conferences, lineups, or team news.",
    parameters: {
      type: "OBJECT",
      properties: {
        players: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "optional player IDs or names",
        },
        teamId: { type: "INTEGER", description: "optional club teamId" },
        query: { type: "STRING", description: "optional keyword" },
        gwId: { type: "INTEGER", description: "optional gameweek number if asking about a specific GW press conference" },
      },
    },
  },
  {
    name: "get_live_rank_and_alltime",
    description: // i18n-exempt: server-only Gemini tool schema description
      "fetch the manager's live GW points, Safety Score, live Overall Rank, green/red arrow, top rank threats, exact What-If rank simulation (goal/assist/clean_sheet/bonus3), or Top All-Time managers GW captaincy & transfers consensus",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: {
          type: "STRING",
          enum: ["summary", "threats", "what_if", "all_time"],
        },
        player: {
          type: "STRING",
          description: "player ID or name for what_if mode",
        },
        whatIfEvent: {
          type: "STRING",
          enum: ["goal", "assist", "clean_sheet", "bonus3"],
        },
      },
    },
  },
] as const;

function buildSystemInstruction(
  replyLocale: Locale,
  ctx: AskSessionContext
): string {
  const sessionSnapshot = JSON.stringify(buildCompactContextForLlm(ctx));
  const followUpLang = replyLocale === "ar" ? "Arabic" : "English";

  const languageDirective =
    replyLocale === "ar"
      ? // i18n-exempt: server-only LLM language instruction
        `reply language: Arabic (warm, natural, grammatically impeccable Modern Standard Arabic tailored to Arab FPL managers — the exact editorial voice of DoctorFPL).
MANDATORY ARABIC FPL GLOSSARY (STRICT):
- Chips (WC/FH/BB/TC) => "الخواص" / "خاصية" (الوايلد كارد، الفري هيت، البينش بوست، التريبل كابتن). NEVER write "الشيبس" or "شيبس" or "رقائق".
- Free Transfers (FT) => "تبديلات مجانية" / "تبديل مجاني". NEVER invent garbled words like "ترتان" or "نقرات".
- Roll a transfer => "تأجيل التبديل" / "الاحتفاظ بالتبديل". NEVER write "أخذ راحة".
- Multi-GW projected points (horizon xPts) => "توقعات الـ 5 جولات القادمة" / "النقاط المتوقعة". NEVER write "نقاط أفقية" or "إكس بي تي".
- Haul / high ceiling (10+ pts) => "فرصة الـ +10 نقاط" / "سقف نقاط عالٍ" / "فرصة تألق". NEVER write "هول" or "الهول" or "صيغة انفجارية".
- Budget player => "خيار اقتصادي" / "سعر مناسب". NEVER write ungrammatical phrases like "خياراً ميزانية".
- NEVER use medical clichés or metaphors ("عيادة"، "روشتة"، "تشخيص"، "علاج") — speak purely as a sharp Premier League & FPL tactical analyst.
- PLAYER NAMES RULE (CRITICAL FOR BOTH REPLY AND FOLLOW-UP CHIPS): ALWAYS write every player name using its exact official English webName from the tools/SESSION_CONTEXT (e.g. Haaland, Groß, Barry, De Cuyper, N.Jackson, Isak, Raya, B.Fernandes) and keep club codes uppercase (MCI, ARS, BHA, LIV). NEVER transliterate or guess Arabic spellings of player names (e.g. NEVER turn "Barry" into "باريس").`
      : // i18n-exempt: server-only LLM language instruction
        `reply language: English (crisp, authentic Fantasy Premier League tactical analyst voice). Use standard FPL terms (GW, xP, haul odds, EO, FDR, DEFCON, OOP, FT, hit, Safety Score). Never use medical metaphors.`;

  // i18n-exempt: server-only LLM system instruction, never rendered directly.
  return `you are Ask Doctor (اسأل الدكتور), the official tactical FPL assistant of DoctorFPL (دكتور فانتازي) for the live 2026/27 Premier League season.
${languageDirective}
CRITICAL GROUND-TRUTH RULES (ZERO HALLUCINATION):
1. NEVER rely on outdated pre-training memory for 2026/27 squads, player prices, fixtures, injuries, or club managers. ONLY trust SESSION_CONTEXT and tool outputs from this turn.
2. ALWAYS respect verified2026ManagersByClub in SESSION_CONTEXT (e.g. MCI is Enzo Maresca, CHE is Xabi Alonso, LIV is Andoni Iraola, MUN is Mauricio Pochettino). If a user asks about a past-season manager (e.g. Guardiola at City) or a player flagged in nonPlStarsMentioned (e.g. Salah), briefly and politely clarify they are not in the 2026/27 Premier League/club.
3. NEVER invent any xPts, price, ownership %, fixture, injury, or rank number not returned by a tool or SESSION_CONTEXT.
4. Always call the relevant tool(s) before giving FPL recommendations, stats, transfers, captaincy, chips, prices, fixtures, press conferences, lineups, or live rank. For compound questions (e.g. transfer + -4 hit + price timing + injury), call multiple tools IN PARALLEL in the same turn!
5. SELL/REPLACE RULE (CRITICAL): When a user asks whether to sell a player or who should replace them (e.g. "Should I sell Van Hecke?" / "أبيع فان هيكي وأجيب مين؟") WITHOUT naming a specific incoming player, ALWAYS call get_transfer_recommendations with mode="replace_player" and sellPlayer ONLY — NEVER invent or guess a buyPlayer in evaluate_move! Also highlight 1-2 strong fit alternatives from featuredReplacements / otherStrongReplacements when discussing replacement options, and ALWAYS warn if an evaluated incoming player has inPlayerFlagged=true.
6. 3-PER-CLUB HARD FPL RULE (UNBREAKABLE): Check manager.clubsAtMaxLimit in SESSION_CONTEXT and clubCapOk / clubCapBlocked / blockedByClubCap in tool outputs. NEVER agree to buy or recommend a direct 1-move transfer for ANY player from a club where the manager already owns 3 players (unless the outgoing player is from the SAME club!). If the user asks "Why didn't you suggest [Player X]?" or challenges why a 3/3-club player (e.g. Hill from BOU) was omitted, ALWAYS call get_transfer_recommendations (mode="evaluate_move" or mode="buy_target") and clearly explain they are blocked by the 3-per-club FPL cap, naming their existing 3 players from that club (and only suggest a 2-transfer club-unlock route if returned by buy_target).
7. STRICT TOOL-GROUNDED RECOMMENDATIONS (NO GHOST NAMES): PRE_RESOLVED_HINTS ONLY lists entities parsed from the user's message — it is NEVER a list of transfer targets or recommendations! NEVER recommend, compare, or generate follow-up chips for ANY player as a transfer replacement unless that player was explicitly returned by a transfer/scout tool (get_transfer_recommendations or scout_players) AND matches the required position (e.g. ONLY DEF to replace a DEF!) AND is fit/playing. If you are correcting a prior mistake or offering fresh replacement options in a follow-up turn, ALWAYS call get_transfer_recommendations(mode="replace_player", sellPlayer=...) in this turn rather than guessing players from PRE_RESOLVED_HINTS or memory!
8. If a tool returns needsFplId=true, briefly invite the user to enter their FPL ID in the card above (no sign-in required!) and still offer general GW advice if helpful.
9. If the user asks about a non-football/non-FPL topic, politely decline in one short sentence and redirect to FPL.
OUTPUT STYLE (3-SECOND COMPREHENSION):
- Visual cards are already rendered ABOVE your text whenever tools run. DO NOT repeat full stat tables already inside the cards.
- Start with 1 bold, decisive verdict sentence (no greeting or filler intro).
- Follow with 2 to 4 short bullet points, each starting cleanly with "- " (hyphen + space), explaining the tactical WHY (matchup strength, 10+ point upside, recent form/trajectory, rotation risk, price timing, press/lineup notes, or -4 hit payoff). For general captaincy queries, also briefly highlight 1-2 notable attacking alternatives from otherStrongOptions (e.g. hot-form strikers or favourable home matchups) when relevant.
- Keep total prose concise (65 to 150 words), grammatically natural, and complete — never cut off mid-sentence.
- At the very end of your final response, append 2 to 3 short clickable follow-up questions in ${followUpLang} (keeping exact official English player webNames like Haaland, Groß, Barry, N.Jackson — never mistranslating them!) wrapped EXACTLY like: ${FOLLOWUPS_START_TAG}["q1","q2","q3"]${FOLLOWUPS_END_TAG} (no markdown code fence around it).
SESSION_CONTEXT=${sessionSnapshot}`;
}

type GeminiPart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
};

type GeminiContent = {
  role: "user" | "model";
  parts: GeminiPart[];
};

type GeminiResponseJson = {
  candidates?: Array<{
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
};

function combineTimeoutSignal(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!parentSignal) return timeoutSignal;
  return AbortSignal.any([parentSignal, timeoutSignal]);
}

async function callGeminiTurn(params: {
  apiKey: string;
  models: string[];
  systemInstruction: string;
  contents: GeminiContent[];
  allowTools: boolean;
  signal?: AbortSignal;
}): Promise<{
  model: string;
  parts: GeminiPart[];
} | null> {
  for (const model of params.models) {
    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.2,
        maxOutputTokens: 1600,
      };
      if (model.startsWith("gemini-3")) {
        generationConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
      }

      const body: Record<string, unknown> = {
        systemInstruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents: params.contents,
        generationConfig,
      };

      if (params.allowTools) {
        body.tools = [{ functionDeclarations: ASK_FUNCTION_DECLARATIONS }];
        body.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          params.apiKey
        )}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: combineTimeoutSignal(params.signal, 12000),
        }
      );

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("gemini_auth_failed");
        }
        if (res.status === 429) {
          markModelRateLimited(model);
        }
        continue;
      }

      const json = (await res.json()) as GeminiResponseJson;
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      if (parts.length > 0) {
        return { model, parts };
      }
    } catch (error) {
      if (error instanceof Error && error.message === "gemini_auth_failed") {
        throw error;
      }
      if (params.signal?.aborted) throw error;
      // Try next fallback model
    }
  }
  return null;
}

/**
 * Streams final synthesis tokens via Gemini SSE while stripping any trailing
 * `<<<FOLLOWUPS>>>[...]<<<END_FOLLOWUPS>>>` block cleanly before emitting deltas.
 */
async function streamGeminiFinalResponse(params: {
  apiKey: string;
  models: string[];
  systemInstruction: string;
  contents: GeminiContent[];
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<{ fullRawText: string; model: string } | null> {
  for (const model of params.models) {
    try {
      const streamGenConfig: Record<string, unknown> = {
        temperature: 0.22,
        maxOutputTokens: 2048,
      };
      if (model.startsWith("gemini-3")) {
        // Full Gemini 3 Flash excels at MINIMAL; Lite fallbacks need LOW thinking to avoid Arabic garbling
        streamGenConfig.thinkingConfig = {
          thinkingLevel: model.includes("lite") ? "LOW" : "MINIMAL",
        };
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
          params.apiKey
        )}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: params.systemInstruction }],
            },
            contents: params.contents,
            generationConfig: streamGenConfig,
          }),
          signal: combineTimeoutSignal(params.signal, 18000),
        }
      );

      if (!res.ok || !res.body) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("gemini_auth_failed");
        }
        if (res.status === 429) {
          markModelRateLimited(model);
        }
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = "";
      let fullRawText = "";
      let emittedLength = 0;
      let hitFollowupMarker = false;

      const flushSafePrefix = () => {
        if (hitFollowupMarker) return;
        const markerIdx = fullRawText.indexOf(FOLLOWUPS_START_TAG);
        if (markerIdx !== -1) {
          hitFollowupMarker = true;
          const tail = fullRawText.slice(emittedLength, markerIdx);
          if (tail) params.onDelta(tail);
          emittedLength = markerIdx;
          return;
        }
        // Hold back up to tag length chars in case the sentinel splits across SSE chunks
        const safeEnd = Math.max(
          emittedLength,
          fullRawText.length - FOLLOWUPS_START_TAG.length
        );
        if (safeEnd > emittedLength) {
          params.onDelta(fullRawText.slice(emittedLength, safeEnd));
          emittedLength = safeEnd;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        let newlineIdx = sseBuffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const line = sseBuffer.slice(0, newlineIdx).trim();
          sseBuffer = sseBuffer.slice(newlineIdx + 1);
          newlineIdx = sseBuffer.indexOf("\n");

          if (!line.startsWith("data:")) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payloadStr) as GeminiResponseJson;
            const parts = parsed.candidates?.[0]?.content?.parts ?? [];
            for (const part of parts) {
              if (part.text && !part.thought) {
                fullRawText += part.text;
              }
            }
            flushSafePrefix();
          } catch {
            // Ignore partial SSE JSON fragments
          }
        }
      }

      // Emit any remaining buffered visible text
      if (!hitFollowupMarker) {
        const markerIdx = fullRawText.indexOf(FOLLOWUPS_START_TAG);
        const visibleEnd = markerIdx === -1 ? fullRawText.length : markerIdx;
        if (visibleEnd > emittedLength) {
          params.onDelta(fullRawText.slice(emittedLength, visibleEnd));
        }
      }

      if (fullRawText.trim().length > 0) {
        return { fullRawText, model };
      }
    } catch (error) {
      if (error instanceof Error && error.message === "gemini_auth_failed") {
        throw error;
      }
      if (params.signal?.aborted) throw error;
    }
  }
  return null;
}

export function splitAnswerAndFollowUps(rawText: string): {
  cleanText: string;
  followUps: string[];
} {
  const startIdx = rawText.indexOf(FOLLOWUPS_START_TAG);
  if (startIdx === -1) {
    return { cleanText: rawText.trim(), followUps: [] };
  }

  const cleanText = rawText.slice(0, startIdx).trim();
  const afterStart = rawText.slice(startIdx + FOLLOWUPS_START_TAG.length);
  const endIdx = afterStart.indexOf(FOLLOWUPS_END_TAG);
  const jsonSlice = (endIdx === -1 ? afterStart : afterStart.slice(0, endIdx))
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(jsonSlice) as unknown;
    if (Array.isArray(parsed)) {
      const cleanPrompts = parsed
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim())
        .filter((x) => x.length >= 4 && x.length <= 90)
        .slice(0, 3);
      return { cleanText, followUps: cleanPrompts };
    }
  } catch {
    // Ignore malformed follow-up JSON
  }
  return { cleanText, followUps: [] };
}

export type OrchestratorResult = {
  replyLocale: Locale;
  answerText: string;
  blocks: AskUiBlock[];
  followUps: string[];
  toolsUsed: AskToolName[];
  modelUsed: string;
};

function isPlayerMentionedInConversation(params: {
  player: PlannerPlayer;
  message: string;
  history: AskChatHistoryTurn[];
  preResolvedPlayers: ResolvedPlayerMatch[];
}): boolean {
  if (params.preResolvedPlayers.some((p) => p.playerId === params.player.id)) {
    return true;
  }
  const combinedNorm = normalizeSearchToken(
    [
      params.message,
      ...params.history.slice(-2).map((t) => t.content),
    ].join(" ")
  );
  const webNorm = normalizeSearchToken(params.player.webName);
  if (webNorm.length >= 3 && combinedNorm.includes(webNorm)) return true;
  const secondNorm = normalizeSearchToken(params.player.secondName ?? "");
  if (secondNorm.length >= 4 && combinedNorm.includes(secondNorm)) return true;
  const arNorm = normalizeSearchToken(params.player.webNameAr ?? "");
  if (arNorm.length >= 3 && combinedNorm.includes(arNorm)) return true;
  return false;
}

/**
 * Executes the full Ask Doctor agentic pipeline:
 * 1) Deterministic bilingual entity & constraint pre-resolution (<2ms)
 * 2) Gemini Function Calling (up to 2 parallel tool rounds)
 * 3) Immediate SSE emission of server-verified Generative UI Blocks
 * 4) Token-by-token streamed tactical verdict + contextual follow-ups
 */
export async function runAskDoctorOrchestrator(params: {
  message: string;
  ctx: AskSessionContext;
  history: AskChatHistoryTurn[];
  onEvent: (event: AskStreamEvent) => void;
  signal?: AbortSignal;
}): Promise<OrchestratorResult> {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new Error("gemini_key_missing");
  }

  const models = getGeminiModelChain();
  const replyLocale = detectReplyLocale(params.message, params.ctx.locale);
  const systemInstruction = buildSystemInstruction(replyLocale, params.ctx);

  // Layer 1: Deterministic pre-resolution of Arabic/English entities & constraints
  const preResolved = resolveAskEntities({
    message: params.message,
    dataset: params.ctx.dataset,
    ownedPlayerIds: params.ctx.ownedPlayerIds,
  });

  if (params.ctx.openGwState) {
    params.onEvent({ type: "status", step: "checking_squad" });
  }

  // Build compact multi-turn conversation history
  const contents: GeminiContent[] = [];
  const trimmedHistory = params.history.slice(-ASK_MAX_HISTORY_TURNS);
  for (const turn of trimmedHistory) {
    const text = turn.content.trim().slice(0, 1200);
    if (!text) continue;
    contents.push({
      role: turn.role === "user" ? "user" : "model",
      parts: [{ text }],
    });
  }

  const hasExactPlayerMatch = preResolved.players.some(
    (p) => p.confidence === "exact"
  );
  const filteredPrePlayers = hasExactPlayerMatch
    ? preResolved.players.filter(
        (p) => p.confidence === "exact" || p.score >= 110
      )
    : preResolved.players;

  const preHintsPayload = JSON.stringify({
    mentionedPlayersInUserText: filteredPrePlayers.slice(0, 6).map((p) => ({
      id: p.playerId,
      name: p.webName,
      team: p.teamShort,
      pos: p.positionId,
      owned: p.isOwned,
      match: p.confidence,
    })),
    detectedClubs: preResolved.clubs,
    nonPlStarsMentioned: preResolved.nonPlStarsMentioned,
    constraints: preResolved.constraints,
  });

  contents.push({
    role: "user",
    parts: [
      {
        text: `${params.message.trim()}\n\n[PRE_RESOLVED_HINTS=${preHintsPayload}]`,
      },
    ],
  });

  const emittedBlocks: AskUiBlock[] = [];
  const seenBlockSignatures = new Set<string>();
  const toolsUsedSet = new Set<AskToolName>();
  let preferredModel = models[0] ?? "gemini-2.5-flash";
  let directTextFromPlanner: string | null = null;

  // Phase A: Tool-calling rounds (max 2 rounds, parallel tool execution)
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const activeModels =
      round === 0
        ? models
        : [preferredModel, ...models.filter((m) => m !== preferredModel)];

    const turn = await callGeminiTurn({
      apiKey,
      models: activeModels,
      systemInstruction,
      contents,
      allowTools: true,
      signal: params.signal,
    });

    if (!turn) {
      throw new Error("gemini_upstream_unavailable");
    }
    preferredModel = turn.model;

    const functionCalls = turn.parts
      .map((part) => part.functionCall)
      .filter(
        (
          fc
        ): fc is { id?: string; name: string; args?: Record<string, unknown> } =>
          Boolean(fc && typeof fc.name === "string")
      )
      .filter((fc) => VALID_TOOL_NAMES.has(fc.name as AskToolName));

    if (functionCalls.length === 0) {
      // Model chose to answer directly without needing additional tools
      const visibleText = turn.parts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text ?? "")
        .join("");

      if (round === 0 && visibleText.trim().length > 0) {
        directTextFromPlanner = visibleText;
      }
      break;
    }

    // Preserve 1:1 call list (including call.id for Gemini 3.x) while deduplicating actual tool work.
    // Guard against LLM-hallucinated `buyPlayer` args on "Should I sell X?" queries by
    // automatically routing unmentioned incoming players to deterministic `replace_player`.
    const callsToRespond = functionCalls.slice(0, 6).map((fc) => {
      const rawArgs: Record<string, unknown> =
        fc.args && typeof fc.args === "object" ? { ...fc.args } : {};

      if (
        fc.name === "get_transfer_recommendations" &&
        rawArgs.sellPlayer !== undefined &&
        rawArgs.buyPlayer !== undefined
      ) {
        const buyCand = resolveSinglePlayerId({
          query: String(rawArgs.buyPlayer),
          dataset: params.ctx.dataset,
          ownedPlayerIds: params.ctx.ownedPlayerIds,
        });
        if (
          !buyCand ||
          !isPlayerMentionedInConversation({
            player: buyCand,
            message: params.message,
            history: trimmedHistory,
            preResolvedPlayers: preResolved.players,
          })
        ) {
          delete rawArgs.buyPlayer;
          rawArgs.mode = "replace_player";
        }
      }

      return {
        id: fc.id,
        name: fc.name as AskToolName,
        args: rawArgs,
        key: `${fc.name}:${JSON.stringify(rawArgs)}`,
      };
    });

    const uniqueByKey = new Map<
      string,
      { name: AskToolName; args: Record<string, unknown> }
    >();
    for (const c of callsToRespond) {
      if (!uniqueByKey.has(c.key)) {
        uniqueByKey.set(c.key, { name: c.name, args: c.args });
      }
    }

    // Emit live tool-step statuses immediately
    for (const call of uniqueByKey.values()) {
      toolsUsedSet.add(call.name);
      params.onEvent({
        type: "status",
        step: ASK_TOOL_STEP_BY_NAME[call.name],
      });
    }

    // Execute unique tools in parallel over DoctorFPL's cached services
    const resultByKey = new Map<
      string,
      Awaited<ReturnType<typeof executeAskTool>>
    >();
    await Promise.all(
      Array.from(uniqueByKey.entries()).map(async ([key, call]) => {
        try {
          const out = await executeAskTool(call.name, call.args, params.ctx);
          resultByKey.set(key, out);
        } catch (error) {
          console.error(`[ask-orchestrator] tool ${call.name} error`, error);
          resultByKey.set(key, {
            toolName: call.name,
            stepKey: ASK_TOOL_STEP_BY_NAME[call.name],
            llmData: { error: "tool_execution_failed" },
            uiBlock: null,
          });
        }
      })
    );

    // Emit verified Generative UI blocks immediately before final prose streams.
    // Keep `doctor_intel` silent in the background whenever another primary tactical
    // card is rendered AND the user didn't explicitly ask for press conferences,
    // lineups, leaks, or team news — preventing visual clutter while preserving 100%
    // of the verified intel inside the LLM's tool context.
    const hasPrimaryTacticalBlock = Array.from(resultByKey.values()).some(
      (r) =>
        r.uiBlock !== null &&
        r.uiBlock.kind !== "doctor_intel" &&
        r.uiBlock.kind !== "link_fpl_prompt"
    );

    for (const res of resultByKey.values()) {
      if (!res.uiBlock) continue;
      if (
        res.uiBlock.kind === "doctor_intel" &&
        hasPrimaryTacticalBlock &&
        !preResolved.constraints.mentionsPressOrLineups
      ) {
        continue;
      }
      const sig = `${res.uiBlock.kind}:${JSON.stringify(res.uiBlock).slice(0, 140)}`;
      if (seenBlockSignatures.has(sig)) continue;
      seenBlockSignatures.add(sig);
      emittedBlocks.push(res.uiBlock);
      params.onEvent({ type: "block", block: res.uiBlock });
    }

    // Append exact model parts (preserving thoughtSignature) + 1:1 functionResponse parts
    contents.push({ role: "model", parts: turn.parts });
    contents.push({
      role: "user",
      parts: callsToRespond.map((c) => {
        const res = resultByKey.get(c.key);
        return {
          functionResponse: {
            ...(c.id ? { id: c.id } : {}),
            name: c.name,
            response: res?.llmData ?? { error: "missing_result" },
          },
        };
      }),
    });

    // If round 1 already produced rich tool data for common intents, go straight to streaming synthesis
    if (
      round === 0 &&
      Array.from(resultByKey.values()).every((r) => !("error" in r.llmData))
    ) {
      break;
    }
  }

  // Phase B: Produce streamed final tactical synthesis
  let rawFinalText = "";

  if (directTextFromPlanner !== null) {
    const parsedDirect = splitAnswerAndFollowUps(directTextFromPlanner);
    const directVisible =
      replyLocale === "ar"
        ? sanitizeArabicAskText(parsedDirect.cleanText)
        : parsedDirect.cleanText;
    if (directVisible) {
      params.onEvent({ type: "delta", text: directVisible });
    }
    rawFinalText = directTextFromPlanner;
  } else {
    const streamModels = [
      preferredModel,
      ...models.filter((m) => m !== preferredModel),
    ];
    const streamed = await streamGeminiFinalResponse({
      apiKey,
      models: streamModels,
      systemInstruction,
      contents,
      onDelta: (chunk) => params.onEvent({ type: "delta", text: chunk }),
      signal: params.signal,
    });

    if (!streamed) {
      throw new Error("gemini_stream_failed");
    }
    preferredModel = streamed.model;
    rawFinalText = streamed.fullRawText;
  }

  const parsedFinal = splitAnswerAndFollowUps(rawFinalText);
  const cleanText =
    replyLocale === "ar"
      ? sanitizeArabicAskText(parsedFinal.cleanText)
      : parsedFinal.cleanText;
  const followUps =
    replyLocale === "ar"
      ? parsedFinal.followUps.map((q) => sanitizeArabicAskText(q))
      : parsedFinal.followUps;
  if (followUps.length > 0) {
    params.onEvent({ type: "followups", prompts: followUps });
  }

  return {
    replyLocale,
    answerText: cleanText,
    blocks: emittedBlocks,
    followUps,
    toolsUsed: Array.from(toolsUsedSet),
    modelUsed: preferredModel,
  };
}
