import type { Locale } from "@/i18n/config";
import { resolveAskEntities } from "@/lib/ask-entity-resolver";
import {
  ASK_MAX_HISTORY_TURNS,
  type AskChatHistoryTurn,
  type AskStreamEvent,
  type AskUiBlock,
} from "@/lib/ask-types";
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

function getGeminiModelChain(): string[] {
  return [
    process.env.ASK_DOCTOR_GEMINI_MODEL?.trim(),
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.5-flash",
    "gemini-flash-latest",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);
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
      "compute optimal transfer plans for the user's linked squad, solve how to buy a specific target player (1-move or 2-move legal routes), or evaluate a specific sellPlayer -> buyPlayer swap with -4 hit math and tonight price urgency",
    parameters: {
      type: "OBJECT",
      properties: {
        gwId: { type: "INTEGER", description: "target gameweek 1..38" },
        mode: {
          type: "STRING",
          enum: ["best_moves", "buy_target", "evaluate_move"],
        },
        sellPlayer: {
          type: "STRING",
          description: "player ID or name to sell (required for evaluate_move)",
        },
        buyPlayer: {
          type: "STRING",
          description: "target player ID or name to buy (for buy_target or evaluate_move)",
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
      "retrieve DoctorFPL's live press conference quotes, predicted Premier League lineups with start probabilities, exclusive Doctor's Notes, recent editorial/leak posts, and official injury/yellow-card details",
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
        `reply language: Arabic (warm, crisp Pan-Arab FPL voice used by DoctorFPL). Use natural FPL terms (الجولة، الديدلاين، الكابتنة، ديفرينشال، كلين شيت، ديفكون، بونص، سالب 4، الدكة) — never stiff literal translations and never heavy regional slang. Always write player names in crisp official English webName (e.g. Haaland, Palmer, Saka, B.Fernandes) or clean Arabic+English when natural, and keep club codes uppercase (MCI, ARS, LIV).`
      : // i18n-exempt: server-only LLM language instruction
        `reply language: English (crisp, authentic Fantasy Premier League tactical analyst voice). Use standard FPL terms (GW, xP, haul odds, EO, FDR, DEFCON, OOP, FT, hit, Safety Score).`;

  // i18n-exempt: server-only LLM system instruction, never rendered directly.
  return `you are Ask Doctor (اسأل الدكتور), the official tactical FPL assistant of DoctorFPL (دكتور فانتازي) for the live 2026/27 Premier League season.
${languageDirective}
CRITICAL GROUND-TRUTH RULES (ZERO HALLUCINATION):
1. NEVER rely on outdated pre-training memory for 2026/27 squads, player prices, fixtures, injuries, or club managers. ONLY trust SESSION_CONTEXT and tool outputs from this turn.
2. ALWAYS respect verified2026ManagersByClub in SESSION_CONTEXT (e.g. MCI is Enzo Maresca, CHE is Xabi Alonso, LIV is Andoni Iraola, MUN is Mauricio Pochettino). If a user asks about a past-season manager (e.g. Guardiola at City) or a player flagged in nonPlStarsMentioned (e.g. Salah), briefly and politely clarify they are not in the 2026/27 Premier League/club.
3. NEVER invent any xPts, price, ownership %, fixture, injury, or rank number not returned by a tool or SESSION_CONTEXT.
4. Always call the relevant tool(s) before giving FPL recommendations, stats, transfers, captaincy, chips, prices, fixtures, press conferences, lineups, or live rank. For compound questions (e.g. transfer + -4 hit + price timing + injury), call multiple tools IN PARALLEL in the same turn!
5. If a tool returns needsFplId=true, briefly invite the user to enter their FPL ID in the card above (no sign-in required!) and still offer general GW advice if helpful.
6. If the user asks about a non-football/non-FPL topic, politely decline in one short sentence and redirect to FPL.
OUTPUT STYLE (3-SECOND COMPREHENSION):
- Visual cards are already rendered ABOVE your text whenever tools run. DO NOT repeat full stat tables already inside the cards.
- Start with 1 bold, decisive verdict sentence.
- Follow with 2 to 4 short bullet points explaining the tactical WHY (matchup leakiness, haul odds, rotation risk, price timing, press/lineup notes, or -4 hit payoff).
- Keep total prose concise (65 to 160 words). No emojis spam, no filler intros.
- At the very end of your final response, append 2 to 3 short clickable follow-up questions in ${followUpLang} wrapped EXACTLY like: ${FOLLOWUPS_START_TAG}["q1","q2","q3"]${FOLLOWUPS_END_TAG} (no markdown code fence around it).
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
        temperature: 0.25,
        maxOutputTokens: 700,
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
          signal: params.signal ?? AbortSignal.timeout(25000),
        }
      );

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("gemini_auth_failed");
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
        temperature: 0.3,
        maxOutputTokens: 850,
      };
      if (model.startsWith("gemini-3")) {
        streamGenConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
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
          signal: params.signal ?? AbortSignal.timeout(30000),
        }
      );

      if (!res.ok || !res.body) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("gemini_auth_failed");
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

  const preHintsPayload = JSON.stringify({
    detectedPlayers: preResolved.players.slice(0, 6).map((p) => ({
      id: p.playerId,
      name: p.webName,
      team: p.teamShort,
      pos: p.positionId,
      owned: p.isOwned,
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

    // Preserve 1:1 call list (including call.id for Gemini 3.x) while deduplicating actual tool work
    const callsToRespond = functionCalls.slice(0, 6).map((fc) => ({
      id: fc.id,
      name: fc.name as AskToolName,
      args: fc.args && typeof fc.args === "object" ? fc.args : {},
      key: `${fc.name}:${JSON.stringify(
        fc.args && typeof fc.args === "object" ? fc.args : {}
      )}`,
    }));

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

    // Emit verified Generative UI blocks immediately before final prose streams
    for (const res of resultByKey.values()) {
      if (!res.uiBlock) continue;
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
    if (parsedDirect.cleanText) {
      params.onEvent({ type: "delta", text: parsedDirect.cleanText });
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

  const { cleanText, followUps } = splitAnswerAndFollowUps(rawFinalText);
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
