import { AskMessageRole, Locale as PrismaLocale, Prisma } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import {
  ASK_MAX_THREAD_TITLE_CHARS,
  ASK_THREAD_RETENTION_DAYS,
  parseAskFollowUps,
  parseAskUiBlocks,
  type AskMessageDto,
  type AskThreadSummary,
  type AskUiBlock,
} from "@/lib/ask-types";
import { prisma } from "@/lib/prisma";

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
