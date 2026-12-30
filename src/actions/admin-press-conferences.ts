"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { format, getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import {
  extractPlainTextFromHtml,
  sanitizeEditorialHtml,
} from "@/lib/content-html";
import type { EditorialStatus } from "@/lib/content-types";
import { prisma } from "@/lib/prisma";
import { actionLocale } from "@/lib/session";
import { revalidateTagAllWorkers, TAGS } from "@/server/services/cache";
import { dispatchPressConferenceTelegramNotification } from "@/server/services/press-conferences";

export type SavePressConferenceInput = {
  gameweekId: number;
  teamId: number;
  intent: "draft" | "publish";
  bodyAr?: string | null;
  bodyEn?: string | null;
  coverImageUrl?: string | null;
  sendTelegram?: boolean;
};

function revalidatePressPaths() {
  revalidateTagAllWorkers([TAGS.content, TAGS.homepage], {
    paths: [
      "/ar/press-conferences",
      "/en/press-conferences",
      "/ar/admin/press-conferences",
      "/en/admin/press-conferences",
    ],
  });
}

export async function savePressConferenceAction(
  input: SavePressConferenceInput
): Promise<
  | {
      ok: true;
      id: string;
      status: EditorialStatus;
      gameweekId: number;
      teamId: number;
      telegramScheduled: boolean;
      message: string;
    }
  | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.press;
  const editorCopy = dict.admin.editor;

  const actor = await getStaffActor();
  if (!actor) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const wantsPublish = input.intent === "publish";
  if (wantsPublish && !canPublishContent(actor.role)) {
    return { ok: false, error: editorCopy.validationEditorCannotPublish };
  }

  const gameweekId = Math.trunc(Number(input.gameweekId));
  const teamId = Math.trunc(Number(input.teamId));
  if (
    !Number.isInteger(gameweekId) ||
    gameweekId < 1 ||
    !Number.isInteger(teamId) ||
    teamId < 1
  ) {
    return { ok: false, error: copy.validationMissingClubGw };
  }

  const bodyAr = sanitizeEditorialHtml(input.bodyAr);
  const bodyEn = sanitizeEditorialHtml(input.bodyEn);
  const arPlain = extractPlainTextFromHtml(bodyAr);
  const enPlain = extractPlainTextFromHtml(bodyEn);
  const arHasMedia = Boolean(
    bodyAr && /<img\b|data-player-card=/i.test(bodyAr)
  );
  const enHasMedia = Boolean(
    bodyEn && /<img\b|data-player-card=/i.test(bodyEn)
  );
  const coverImageUrl = input.coverImageUrl?.trim() || null;

  if (!arPlain && !enPlain && !arHasMedia && !enHasMedia && !coverImageUrl) {
    return { ok: false, error: copy.validationEmptyDraft };
  }

  if (wantsPublish && (!arPlain || !enPlain)) {
    return { ok: false, error: copy.validationBothLangs };
  }

  const existing = await prisma.pressConference.findUnique({
    where: {
      teamId_gameweekId: {
        teamId,
        gameweekId,
      },
    },
    select: {
      id: true,
      status: true,
      publishedAt: true,
      telegramNotifiedAt: true,
    },
  });

  const nextStatus: EditorialStatus = wantsPublish ? "PUBLISHED" : "DRAFT";
  const nextPublishedAt = wantsPublish
    ? (existing?.publishedAt ?? new Date())
    : existing?.publishedAt ?? null;

  const saved = await prisma.pressConference.upsert({
    where: {
      teamId_gameweekId: {
        teamId,
        gameweekId,
      },
    },
    create: {
      gameweekId,
      teamId,
      status: nextStatus,
      authorId: actor.id,
      bodyAr,
      bodyEn,
      coverImageUrl,
      publishedAt: nextPublishedAt,
    },
    update: {
      status: nextStatus,
      bodyAr,
      bodyEn,
      coverImageUrl,
      publishedAt: nextPublishedAt,
    },
    select: {
      id: true,
      status: true,
      gameweekId: true,
      teamId: true,
    },
  });

  revalidatePressPaths();

  const telegramScheduled = Boolean(
    wantsPublish && input.sendTelegram && !existing?.telegramNotifiedAt
  );

  if (telegramScheduled) {
    const savedId = saved.id;
    after(async () => {
      try {
        await dispatchPressConferenceTelegramNotification(savedId);
      } catch (err) {
        console.error("[admin-press] Telegram notify failed:", err);
      }
    });
  }

  const message = !wantsPublish
    ? copy.savedDraftToast
    : telegramScheduled
      ? copy.publishedWithTelegramToast
      : existing?.status === "PUBLISHED"
        ? editorCopy.updatedToast
        : copy.publishedToast;

  return {
    ok: true,
    id: saved.id,
    status: saved.status,
    gameweekId: saved.gameweekId,
    teamId: saved.teamId,
    telegramScheduled,
    message,
  };
}

export async function deletePressConferenceAction(
  id: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.press;

  const actor = await getStaffActor();
  if (!actor) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  if (!canPublishContent(actor.role)) {
    return { ok: false, error: dict.admin.editor.validationEditorCannotPublish };
  }

  const trimmed = id.trim();
  if (!trimmed) {
    return { ok: false, error: copy.notFoundError };
  }

  const exists = await prisma.pressConference.findUnique({
    where: { id: trimmed },
    select: { id: true },
  });
  if (!exists) {
    return { ok: false, error: copy.notFoundError };
  }

  await prisma.pressConference.delete({
    where: { id: trimmed },
  });

  revalidatePressPaths();
  return { ok: true, message: copy.deletedToast };
}

export async function pushPressConferenceTelegramAction(
  id: string
): Promise<
  { ok: true; delivered: number; message: string } | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.editor;

  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const trimmed = id.trim();
  if (!trimmed) {
    return { ok: false, error: dict.admin.press.notFoundError };
  }

  const delivered = await dispatchPressConferenceTelegramNotification(trimmed, {
    force: true,
  });

  revalidatePressPaths();
  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");

  return {
    ok: true,
    delivered,
    message: format(copy.telegramSentToast, { count: delivered }),
  };
}
