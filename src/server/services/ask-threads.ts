import { createHash } from "node:crypto";
import { AskMessageRole, Locale as PrismaLocale, Prisma } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import {
  ASK_GUEST_HISTORY_TTL_SECONDS,
  ASK_MAX_HISTORY_TURNS,
  ASK_MAX_THREAD_TITLE_CHARS,
  ASK_THREAD_RETENTION_DAYS,
  parseAskFollowUps,
  parseAskUiBlocks,
  type AskChatHistoryTurn,
  type AskMessageDto,
  type AskThreadSummary,
  type AskUiBlock,
} from "@/lib/ask-types";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";

function toPrismaLocale(locale: Locale): PrismaLocale {
  return locale === "ar" ? PrismaLocale.AR : PrismaLocale.EN;
}

function fromPrismaLocale(locale: PrismaLocale): Locale {
  return locale === PrismaLocale.AR ? "ar" : "en";
}

export function buildAskThreadTitle(message: string): string {
  const collapsed = message.replace(/\s+/g, " ").trim();
  if (!collapsed) return "ask-doctor";
  if (collapsed.length <= ASK_MAX_THREAD_TITLE_CHARS) return collapsed;
  return `${collapsed.slice(0, ASK_MAX_THREAD_TITLE_CHARS - 1).trimEnd()}…`;
}

function cutoffDate(retentionDays = ASK_THREAD_RETENTION_DAYS): Date {
  return new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
}

export async function listUserAskThreads(
  userId: string,
  limit = 25
): Promise<AskThreadSummary[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const rows = await prisma.askThread.findMany({
    where: {
      userId,
      lastActiveAt: { gte: cutoffDate() },
    },
    orderBy: { lastActiveAt: "desc" },
    take: safeLimit,
    select: {
      id: true,
      title: true,
      locale: true,
      fplManagerId: true,
      lastActiveAt: true,
      createdAt: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    locale: fromPrismaLocale(row.locale),
    fplManagerId: row.fplManagerId,
    lastActiveAt: row.lastActiveAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getUserAskThreadWithMessages(
  userId: string,
  threadId: string
): Promise<{
  thread: AskThreadSummary;
  messages: AskMessageDto[];
} | null> {
  const row = await prisma.askThread.findFirst({
    where: {
      id: threadId,
      userId,
    },
    select: {
      id: true,
      title: true,
      locale: true,
      fplManagerId: true,
      lastActiveAt: true,
      createdAt: true,
      messages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          role: true,
          content: true,
          blocksJson: true,
          followUpsJson: true,
          toolsUsed: true,
          locale: true,
          createdAt: true,
          feedbacks: {
            where: { userId },
            take: 1,
            select: { helpful: true },
          },
        },
      },
    },
  });

  if (!row) return null;

  return {
    thread: {
      id: row.id,
      title: row.title,
      locale: fromPrismaLocale(row.locale),
      fplManagerId: row.fplManagerId,
      lastActiveAt: row.lastActiveAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    },
    messages: row.messages.map((msg) => ({
      id: msg.id,
      role: msg.role === AskMessageRole.USER ? "user" : "assistant",
      content: msg.content,
      blocks: parseAskUiBlocks(msg.blocksJson),
      followUps: parseAskFollowUps(msg.followUpsJson),
      toolsUsed: msg.toolsUsed,
      locale: fromPrismaLocale(msg.locale),
      createdAt: msg.createdAt.toISOString(),
      feedbackHelpful: msg.feedbacks[0]?.helpful ?? null,
    })),
  };
}

export async function persistAskTurn(params: {
  userId: string;
  threadId?: string | null;
  userMessage: string;
  assistantMessage: string;
  blocks: AskUiBlock[];
  followUps: string[];
  toolsUsed: string[];
  locale: Locale;
  fplManagerId?: number | null;
}): Promise<{
  threadId: string;
  title: string;
  userMessageId: string;
  assistantMessageId: string;
}> {
  const prismaLocale = toPrismaLocale(params.locale);
  const now = new Date();
  const nextTitle = buildAskThreadTitle(params.userMessage);

  return prisma.$transaction(async (tx) => {
    let resolvedThreadId: string | null = null;
    let resolvedTitle = nextTitle;

    if (params.threadId) {
      const existing = await tx.askThread.findFirst({
        where: { id: params.threadId, userId: params.userId },
        select: { id: true, title: true },
      });
      if (existing) {
        resolvedThreadId = existing.id;
        resolvedTitle = existing.title;
      }
    }

    if (!resolvedThreadId) {
      const created = await tx.askThread.create({
        data: {
          userId: params.userId,
          title: nextTitle,
          locale: prismaLocale,
          fplManagerId: params.fplManagerId ?? null,
          lastActiveAt: now,
        },
        select: { id: true, title: true },
      });
      resolvedThreadId = created.id;
      resolvedTitle = created.title;
    } else {
      await tx.askThread.update({
        where: { id: resolvedThreadId },
        data: {
          lastActiveAt: now,
          ...(params.fplManagerId !== undefined
            ? { fplManagerId: params.fplManagerId }
            : {}),
        },
        select: { id: true },
      });
    }

    const userRow = await tx.askMessage.create({
      data: {
        threadId: resolvedThreadId,
        role: AskMessageRole.USER,
        content: params.userMessage,
        locale: prismaLocale,
        createdAt: now,
      },
      select: { id: true },
    });

    const assistantTime = new Date(now.getTime() + 1);
    const assistantRow = await tx.askMessage.create({
      data: {
        threadId: resolvedThreadId,
        role: AskMessageRole.ASSISTANT,
        content: params.assistantMessage,
        blocksJson:
          params.blocks.length > 0
            ? (params.blocks as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        followUpsJson:
          params.followUps.length > 0
            ? (params.followUps as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        toolsUsed: params.toolsUsed,
        locale: prismaLocale,
        createdAt: assistantTime,
      },
      select: { id: true },
    });

    return {
      threadId: resolvedThreadId,
      title: resolvedTitle,
      userMessageId: userRow.id,
      assistantMessageId: assistantRow.id,
    };
  });
}

export async function deleteUserAskThread(
  userId: string,
  threadId: string
): Promise<boolean> {
  const result = await prisma.askThread.deleteMany({
    where: { id: threadId, userId },
  });
  return result.count > 0;
}

export async function saveAskFeedback(params: {
  messageId: string;
  userId: string;
  helpful: boolean;
  note?: string | null;
}): Promise<{ ok: boolean }> {
  const message = await prisma.askMessage.findFirst({
    where: {
      id: params.messageId,
      role: AskMessageRole.ASSISTANT,
      thread: { userId: params.userId },
    },
    select: { id: true },
  });

  if (!message) {
    return { ok: false };
  }

  const trimmedNote = params.note?.trim().slice(0, 400) || null;

  await prisma.askFeedback.upsert({
    where: {
      messageId_userId: {
        messageId: params.messageId,
        userId: params.userId,
      },
    },
    create: {
      messageId: params.messageId,
      userId: params.userId,
      helpful: params.helpful,
      note: trimmedNote,
    },
    update: {
      helpful: params.helpful,
      note: trimmedNote,
    },
    select: { id: true },
  });

  return { ok: true };
}

export async function pruneExpiredAskThreads(
  retentionDays = ASK_THREAD_RETENTION_DAYS
): Promise<{ deletedThreads: number }> {
  const cutoff = cutoffDate(retentionDays);
  const res = await prisma.askThread.deleteMany({
    where: { lastActiveAt: { lt: cutoff } },
  });
  return { deletedThreads: res.count };
}

// ── Server-Side Guest Conversation History (Anti-Spoofing) ──────────────────

const GUEST_HIST_PREFIX = "ask:guest-hist:v1:";
const LOCAL_GUEST_HIST_MAX_ENTRIES = 500;
const localGuestHistory = new Map<
  string,
  { turns: AskChatHistoryTurn[]; expiresAtMs: number }
>();

function buildGuestHistoryKey(params: {
  visitorId: string;
  sessionId?: string | null;
  fplManagerId?: number | null;
}): string {
  const safeSession =
    params.sessionId && /^[A-Za-z0-9_-]{8,64}$/.test(params.sessionId)
      ? params.sessionId
      : "default";
  const digest = createHash("sha256")
    .update(
      `gh:${params.visitorId}|s:${safeSession}|fpl:${params.fplManagerId ?? "none"}`
    )
    .digest("hex")
    .slice(0, 32);
  return `${GUEST_HIST_PREFIX}${digest}`;
}

function normalizeStoredTurns(raw: unknown): AskChatHistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: AskChatHistoryTurn[] = [];
  for (const item of raw.slice(-ASK_MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { role?: unknown; content?: unknown };
    if (rec.role !== "user" && rec.role !== "assistant") continue;
    if (typeof rec.content !== "string") continue;
    const text = rec.content.trim().slice(0, 1200);
    if (!text) continue;
    out.push({ role: rec.role, content: text });
  }
  return out;
}

/**
 * Loads server-authoritative multi-turn history for guest visitors from Redis
 * (with bounded in-memory fallback), eliminating client-forged `assistant` turns.
 */
export async function loadGuestAskHistory(params: {
  visitorId: string;
  sessionId?: string | null;
  fplManagerId?: number | null;
}): Promise<AskChatHistoryTurn[]> {
  const key = buildGuestHistoryKey(params);
  const redis = getRedis();

  if (redis) {
    try {
      const raw = await redis.get<unknown>(key);
      if (raw) {
        const parsed =
          typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
        return normalizeStoredTurns(parsed);
      }
      return [];
    } catch (error) {
      console.error("[ask-threads] loadGuestAskHistory failed", error);
    }
  }

  const local = localGuestHistory.get(key);
  if (!local || local.expiresAtMs <= Date.now()) {
    localGuestHistory.delete(key);
    return [];
  }
  return local.turns;
}

/** Appends a completed server-verified user+assistant turn to the guest's Redis history. */
export async function appendGuestAskHistory(params: {
  visitorId: string;
  sessionId?: string | null;
  fplManagerId?: number | null;
  userMessage: string;
  assistantMessage: string;
}): Promise<void> {
  const key = buildGuestHistoryKey(params);
  const existing = await loadGuestAskHistory(params);
  const nextTurns: AskChatHistoryTurn[] = [
    ...existing,
    { role: "user" as const, content: params.userMessage.trim().slice(0, 800) },
    {
      role: "assistant" as const,
      content: params.assistantMessage.trim().slice(0, 1200),
    },
  ].slice(-ASK_MAX_HISTORY_TURNS);

  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(key, JSON.stringify(nextTurns), {
        ex: ASK_GUEST_HISTORY_TTL_SECONDS,
      });
      return;
    } catch (error) {
      console.error("[ask-threads] appendGuestAskHistory failed", error);
    }
  }

  if (localGuestHistory.size >= LOCAL_GUEST_HIST_MAX_ENTRIES) {
    const oldestKey = localGuestHistory.keys().next().value;
    if (oldestKey) localGuestHistory.delete(oldestKey);
  }
  localGuestHistory.set(key, {
    turns: nextTurns,
    expiresAtMs: Date.now() + ASK_GUEST_HISTORY_TTL_SECONDS * 1000,
  });
}

// ── Admin Quality & Feedback Observability Snapshot ─────────────────────────

export type AdminAskReplyRow = {
  id: string;
  threadId: string;
  threadTitle: string;
  fplManagerId: number | null;
  locale: Locale;
  userQuestion: string;
  assistantReply: string;
  toolsUsed: string[];
  createdAt: string;
  feedbackHelpful: boolean | null;
  feedbackNote: string | null;
};

export type AdminAskQualitySnapshot = {
  totalReplies7d: number;
  helpfulCount7d: number;
  unhelpfulCount7d: number;
  satisfactionPct: number | null;
  rows: AdminAskReplyRow[];
};

export async function getAdminAskQualitySnapshot(
  filter: "all" | "dislikes" | "helpful" = "all",
  limit = 40
): Promise<AdminAskQualitySnapshot> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const safeLimit = Math.max(10, Math.min(80, Math.floor(limit)));

  const [totalReplies7d, helpfulCount7d, unhelpfulCount7d, assistantMsgs] =
    await Promise.all([
      prisma.askMessage.count({
        where: { role: AskMessageRole.ASSISTANT, createdAt: { gte: since7d } },
      }),
      prisma.askFeedback.count({
        where: { helpful: true, createdAt: { gte: since7d } },
      }),
      prisma.askFeedback.count({
        where: { helpful: false, createdAt: { gte: since7d } },
      }),
      prisma.askMessage.findMany({
        where: {
          role: AskMessageRole.ASSISTANT,
          ...(filter === "dislikes"
            ? { feedbacks: { some: { helpful: false } } }
            : filter === "helpful"
              ? { feedbacks: { some: { helpful: true } } }
              : {}),
        },
        orderBy: { createdAt: "desc" },
        take: safeLimit,
        select: {
          id: true,
          threadId: true,
          content: true,
          toolsUsed: true,
          locale: true,
          createdAt: true,
          thread: {
            select: {
              title: true,
              fplManagerId: true,
            },
          },
          feedbacks: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              helpful: true,
              note: true,
            },
          },
        },
      }),
    ]);

  // Fetch preceding user questions for these threads in 1 batched query
  const threadIds = Array.from(new Set(assistantMsgs.map((m) => m.threadId)));
  const userMsgs =
    threadIds.length > 0
      ? await prisma.askMessage.findMany({
          where: {
            threadId: { in: threadIds },
            role: AskMessageRole.USER,
          },
          orderBy: { createdAt: "asc" },
          select: {
            threadId: true,
            content: true,
            createdAt: true,
          },
        })
      : [];

  const usersByThread = new Map<
    string,
    Array<{ content: string; createdAtMs: number }>
  >();
  for (const um of userMsgs) {
    const list = usersByThread.get(um.threadId) ?? [];
    list.push({ content: um.content, createdAtMs: um.createdAt.getTime() });
    usersByThread.set(um.threadId, list);
  }

  const rows: AdminAskReplyRow[] = assistantMsgs.map((msg) => {
    const candidates = usersByThread.get(msg.threadId) ?? [];
    const msgMs = msg.createdAt.getTime();
    let matchedQuestion = msg.thread.title;
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (candidates[i]!.createdAtMs <= msgMs) {
        matchedQuestion = candidates[i]!.content;
        break;
      }
    }

    return {
      id: msg.id,
      threadId: msg.threadId,
      threadTitle: msg.thread.title,
      fplManagerId: msg.thread.fplManagerId,
      locale: fromPrismaLocale(msg.locale),
      userQuestion: matchedQuestion,
      assistantReply: msg.content,
      toolsUsed: msg.toolsUsed,
      createdAt: msg.createdAt.toISOString(),
      feedbackHelpful: msg.feedbacks[0]?.helpful ?? null,
      feedbackNote: msg.feedbacks[0]?.note ?? null,
    };
  });

  const ratedTotal = helpfulCount7d + unhelpfulCount7d;
  const satisfactionPct =
    ratedTotal > 0 ? Math.round((helpfulCount7d / ratedTotal) * 100) : null;

  return {
    totalReplies7d,
    helpfulCount7d,
    unhelpfulCount7d,
    satisfactionPct,
    rows,
  };
}
