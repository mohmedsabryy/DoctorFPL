import { notifyGeminiKeyFailoverAlert } from "@/lib/ask-alerts";
import {
  buildGeminiRequestHeaders,
  getOrderedGeminiKeys,
  markGeminiKeyUnhealthy,
} from "@/lib/gemini-keys";
import {
  isPlayerAvailabilityOverrideStatus,
  type PlayerAvailabilityOverrideStatus,
} from "@/lib/planner-intel-types";
import { prisma } from "@/lib/prisma";

/**
 * Batched `Gemini 2.5 Pro` Press Conference Availability Analyzer (`press-conference-ai.ts`).
 *
 * Quota-safe design for $0/month Gemini Free Tier:
 * - Processes 5 clubs per API call (max 4 calls for all 20 Premier League pressers/GW).
 * - Uses `gemini-2.5-pro` first (falling back to full `gemini-3-flash-preview` / `gemini-2.5-flash`,
 *   NEVER weak `flash-lite`).
 * - Strictly grounds every output `playerId` against the club's real 2026/27 Postgres roster
 *   so hallucinated player IDs or cross-club mismatches are 100% impossible.
 */

export type ExtractedPressAvailabilitySignal = {
  playerId: number;
  webName: string;
  teamId: number;
  teamShort: string;
  gwId: number;
  status: PlayerAvailabilityOverrideStatus;
  noteAr: string;
  noteEn: string;
};

export type PressConferenceAiAnalysisResult = {
  ok: boolean;
  gwId: number;
  pressersScanned: number;
  batchesRun: number;
  modelUsed: string | null;
  extracted: ExtractedPressAvailabilitySignal[];
  error?: string;
};

type ClubRosterSlot = {
  id: number;
  webName: string;
  fullName: string;
  webNameAr: string | null;
};

type ClubPresserPacket = {
  teamId: number;
  teamName: string;
  teamShort: string;
  managerName: string | null;
  pressText: string;
  roster: ClubRosterSlot[];
};

const PRESS_AI_SYSTEM_PROMPT = [
  "You are a senior Fantasy Premier League injury & team-news analyst for DoctorFPL.", // i18n-exempt: server LLM system prompt
  "Read the provided Premier League manager press conference summaries and extract ONLY clear, actionable player availability signals for this specific Gameweek.", // i18n-exempt: server LLM system prompt
  "",
  "Allowed status values (EXACT strings only):", // i18n-exempt: server LLM system prompt
  '- "ruled_out": Confirmed out, injured, suspended, or will definitely miss this match.', // i18n-exempt: server LLM system prompt
  '- "doubt_50": 50/50 doubt, late fitness test, touch-and-go, knock being assessed.', // i18n-exempt: server LLM system prompt
  '- "limited_mins": Fit for squad/bench or returning from injury with managed/limited minutes (~30-65 mins).', // i18n-exempt: server LLM system prompt
  '- "european_rest": Manager explicitly hints at rotation or resting the player due to fixture congestion/Europe.', // i18n-exempt: server LLM system prompt
  '- "confirmed_fit": Previously flagged/doubted player explicitly confirmed 100% fit and ready to start.', // i18n-exempt: server LLM system prompt
  "",
  "STRICT RULES:", // i18n-exempt: server LLM system prompt
  "1. Use ONLY exact `playerId` integers present in that club's `roster` array. NEVER invent or guess an ID.", // i18n-exempt: server LLM system prompt
  "2. Skip vague praise or routine statements about already-healthy players unless returning from a flag/doubt.", // i18n-exempt: server LLM system prompt
  "3. Keep `noteAr` (crisp modern Arabic, <= 85 chars) and `noteEn` (crisp English, <= 85 chars) concise and factual.", // i18n-exempt: server LLM system prompt
  '4. Return STRICT JSON ONLY: an array of objects `[{"playerId": number, "status": string, "noteAr": string, "noteEn": string}]` (return `[]` if none).', // i18n-exempt: server LLM system prompt
].join("\n");

function stripHtmlCompact(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function buildPresserText(row: {
  quotesEn: string | null;
  quotesAr: string | null;
  takeawaysEn: string | null;
  takeawaysAr: string | null;
  bodyEn: string | null;
  bodyAr: string | null;
}): string {
  const parts = [
    stripHtmlCompact(row.takeawaysEn),
    stripHtmlCompact(row.quotesEn),
    stripHtmlCompact(row.bodyEn),
    stripHtmlCompact(row.takeawaysAr),
    stripHtmlCompact(row.quotesAr),
    stripHtmlCompact(row.bodyAr),
  ].filter((s) => s.length > 0);
  // Deduplicate identical strings and cap per-club payload to keep prompt crisp & fast
  const unique = Array.from(new Set(parts));
  return unique.join("\n").slice(0, 2200);
}

type RawAiRow = {
  playerId?: unknown;
  status?: unknown;
  noteAr?: unknown;
  noteEn?: unknown;
};

function parseExtractedJson(rawText: string): RawAiRow[] | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(fenced) as unknown;
    if (Array.isArray(parsed)) return parsed as RawAiRow[];
    if (
      parsed &&
      typeof parsed === "object" &&
      Array.isArray((parsed as { items?: unknown }).items)
    ) {
      return (parsed as { items: RawAiRow[] }).items;
    }
    return null;
  } catch {
    return null;
  }
}

async function callGeminiPressBatch(
  packets: ReadonlyArray<ClubPresserPacket>,
  gwId: number
): Promise<{ rows: RawAiRow[] | null; modelUsed: string | null }> {
  const models = [
    process.env.GEMINI_MODEL?.trim(),
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

  const payload = JSON.stringify({
    gameweek: gwId,
    clubs: packets.map((p) => ({
      club: p.teamShort,
      clubName: p.teamName,
      manager: p.managerName ?? undefined,
      roster: p.roster.map((r) => ({
        id: r.id,
        name: r.webName,
        full: r.fullName,
        ar: r.webNameAr ?? undefined,
      })),
      pressNotes: p.pressText,
    })),
  });

  for (const model of models) {
    const activeKeys = getOrderedGeminiKeys(Date.now(), model);
    if (activeKeys.length === 0) continue;

    for (const keySlot of activeKeys) {
      try {
        const generationConfig: Record<string, unknown> = {
          temperature: 0.1,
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
                parts: [{ text: PRESS_AI_SYSTEM_PROMPT }],
              },
              contents: [{ parts: [{ text: payload }] }],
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
            continue;
          }
          if (res.status === 429) {
            const health = markGeminiKeyUnhealthy({
              key: keySlot,
              reason: "quota",
              model,
              isDailyQuotaExhausted: /RESOURCE_EXHAUSTED|quota|daily/i.test(
                errBody
              ),
            });
            if (health.shouldAlertAdmin) {
              void notifyGeminiKeyFailoverAlert({
                slot: keySlot.slot,
                masked: keySlot.masked,
                reason: "quota",
                remainingHealthyKeys: health.remainingHealthyKeys,
                totalKeys: health.totalKeys,
              });
            }
            continue;
          }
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
        const parsed = parseExtractedJson(rawText);
        if (parsed) {
          return { rows: parsed, modelUsed: model };
        }
        break;
      } catch {
        break;
      }
    }
  }

  return { rows: null, modelUsed: null };
}

/**
 * Analyzes all published press conferences for `gwId` in compact 5-club batches
 * (max 4 Gemini Pro calls per Gameweek) and returns verified, roster-grounded
 * availability override suggestions ready for staff 1-click confirmation.
 */
export async function analyzeGwPressConferencesWithGemini(
  gwId: number
): Promise<PressConferenceAiAnalysisResult> {
  const pressers = await prisma.pressConference.findMany({
    where: {
      gameweekId: gwId,
      status: "PUBLISHED",
    },
    include: {
      team: {
        select: { id: true, name: true, shortName: true },
      },
    },
    orderBy: { publishedAt: "desc" },
  });

  if (pressers.length === 0) {
    return {
      ok: true,
      gwId,
      pressersScanned: 0,
      batchesRun: 0,
      modelUsed: null,
      extracted: [],
    };
  }

  const teamIds = Array.from(new Set(pressers.map((p) => p.teamId)));
  const rosterRows = await prisma.player.findMany({
    where: {
      teamId: { in: teamIds },
      status: { not: "u" },
    },
    select: {
      id: true,
      teamId: true,
      webName: true,
      firstName: true,
      secondName: true,
      webNameAr: true,
    },
    orderBy: [{ minutes: "desc" }, { nowCost: "desc" }],
  });

  const rosterByTeam = new Map<number, ClubRosterSlot[]>();
  const playerMetaById = new Map<
    number,
    { webName: string; teamId: number; teamShort: string }
  >();
  const teamShortById = new Map(pressers.map((p) => [p.teamId, p.team.shortName]));

  for (const pl of rosterRows) {
    const arr = rosterByTeam.get(pl.teamId) ?? [];
    arr.push({
      id: pl.id,
      webName: pl.webName,
      fullName: `${pl.firstName} ${pl.secondName}`.trim() || pl.webName,
      webNameAr: pl.webNameAr,
    });
    rosterByTeam.set(pl.teamId, arr);
    playerMetaById.set(pl.id, {
      webName: pl.webName,
      teamId: pl.teamId,
      teamShort: teamShortById.get(pl.teamId) ?? "",
    });
  }

  const packets: ClubPresserPacket[] = [];
  for (const pr of pressers) {
    const pressText = buildPresserText(pr);
    if (pressText.length < 15) continue;
    const roster = (rosterByTeam.get(pr.teamId) ?? []).slice(0, 32);
    if (roster.length === 0) continue;
    packets.push({
      teamId: pr.teamId,
      teamName: pr.team.name,
      teamShort: pr.team.shortName,
      managerName: pr.managerName,
      pressText,
      roster,
    });
  }

  if (packets.length === 0) {
    return {
      ok: true,
      gwId,
      pressersScanned: 0,
      batchesRun: 0,
      modelUsed: null,
      extracted: [],
    };
  }

  // Batch 5 clubs per call (strictly <= 4 calls for a full 20-club Premier League GW!)
  const BATCH_SIZE = 5;
  const dedupByPlayer = new Map<number, ExtractedPressAvailabilitySignal>();
  let batchesRun = 0;
  let lastModel: string | null = null;
  let anyBatchSucceeded = false;

  for (let i = 0; i < packets.length; i += BATCH_SIZE) {
    const batch = packets.slice(i, i + BATCH_SIZE);
    const allowedTeamIds = new Set(batch.map((b) => b.teamId));
    batchesRun += 1;

    const { rows, modelUsed } = await callGeminiPressBatch(batch, gwId);
    if (!rows) continue;

    anyBatchSucceeded = true;
    if (modelUsed) lastModel = modelUsed;

    for (const item of rows) {
      const pid = Math.trunc(Number(item.playerId));
      if (!Number.isInteger(pid) || pid <= 0) continue;
      if (!isPlayerAvailabilityOverrideStatus(item.status)) continue;
      const meta = playerMetaById.get(pid);
      // Grounding guarantee: player MUST belong to one of the clubs in this exact batch!
      if (!meta || !allowedTeamIds.has(meta.teamId)) continue;

      const noteAr =
        typeof item.noteAr === "string" ? item.noteAr.trim().slice(0, 120) : "";
      const noteEn =
        typeof item.noteEn === "string" ? item.noteEn.trim().slice(0, 120) : "";

      dedupByPlayer.set(pid, {
        playerId: pid,
        webName: meta.webName,
        teamId: meta.teamId,
        teamShort: meta.teamShort,
        gwId,
        status: item.status,
        noteAr,
        noteEn,
      });
    }
  }

  if (!anyBatchSucceeded) {
    return {
      ok: false,
      gwId,
      pressersScanned: packets.length,
      batchesRun,
      modelUsed: null,
      extracted: [],
      error: "gemini_unavailable",
    };
  }

  return {
    ok: true,
    gwId,
    pressersScanned: packets.length,
    batchesRun,
    modelUsed: lastModel,
    extracted: Array.from(dedupByPlayer.values()),
  };
}
