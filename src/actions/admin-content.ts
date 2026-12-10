"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { format, getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import {
  buildAutoExcerpt,
  extractPlainTextFromHtml,
  sanitizeEditorialHtml,
  slugifyEditorialTitle,
} from "@/lib/content-html";
import type {
  EditorialCredibility,
  EditorialKind,
  EditorialStatus,
} from "@/lib/content-types";
import { prisma } from "@/lib/prisma";
import { actionLocale } from "@/lib/session";
import { TAGS } from "@/server/services/cache";
import {
  dispatchEditorialTelegramNotification,
  isValidEditorialKind,
} from "@/server/services/content";

export type SaveEditorialPostInput = {
  id?: string | null;
  kind: EditorialKind;
  intent: "draft" | "publish";
  slug?: string | null;
  teamId?: number | null;
  gameweekId?: number | null;
  credibility?: EditorialCredibility | null;
  isPinned?: boolean;
  showFullInFeed?: boolean;
  titleAr?: string | null;
  excerptAr?: string | null;
  bodyAr?: string | null;
  titleEn?: string | null;
  excerptEn?: string | null;
  bodyEn?: string | null;
  coverImageUrl?: string | null;
  taggedPlayerIds?: number[];
  sendTelegram?: boolean;
};

const VALID_CREDIBILITY = new Set<EditorialCredibility>([
  "CONFIRMED",
  "STRONG",
  "RUMOUR",
  "SPECULATION",
]);

async function resolveUniqueArticleSlug(
  desiredBase: string,
  excludeId?: string | null
): Promise<string> {
  let candidate = desiredBase;
  let counter = 2;

  while (true) {
    const existing = await prisma.article.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing || existing.id === excludeId) {
      return candidate;
    }
    candidate = `${desiredBase}-${counter}`;
    counter += 1;
  }
}

export async function saveEditorialPostAction(
  input: SaveEditorialPostInput
): Promise<
  | { ok: true; id: string; slug: string; status: EditorialStatus; message: string }
  | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const copy = getDictionary(locale).admin.editor;

  const actor = await getStaffActor();
  if (!actor) {
    return { ok: false, error: getDictionary(locale).admin.forbiddenBody };
  }

  const wantsPublish = input.intent === "publish";
  if (wantsPublish && !canPublishContent(actor.role)) {
    return { ok: false, error: copy.validationEditorCannotPublish };
  }

  const kind: EditorialKind = isValidEditorialKind(input.kind)
    ? input.kind
    : "ARTICLE";

  const titleAr = input.titleAr?.trim() || null;
  const titleEn = input.titleEn?.trim() || null;
  const bodyAr = sanitizeEditorialHtml(input.bodyAr);
  const bodyEn = sanitizeEditorialHtml(input.bodyEn);

  if (!titleAr && !titleEn && !bodyAr && !bodyEn) {
    return { ok: false, error: copy.validationMissingTitle };
  }
  if (wantsPublish) {
    const arBodyPlain = extractPlainTextFromHtml(bodyAr);
    const enBodyPlain = extractPlainTextFromHtml(bodyEn);

    if (kind === "QUICK_POST") {
      const quickPostHasBothLangs =
        Boolean(titleAr || bodyAr) &&
        Boolean(titleEn || bodyEn) &&
        Boolean(titleAr) === Boolean(titleEn) &&
        Boolean(bodyAr) === Boolean(bodyEn) &&
        Boolean(arBodyPlain) === Boolean(enBodyPlain);
      if (!quickPostHasBothLangs) {
        return { ok: false, error: copy.validationBothLangsQuickPost };
      }
    } else if (
      !titleAr ||
      !bodyAr ||
      !arBodyPlain ||
      !titleEn ||
      !bodyEn ||
      !enBodyPlain
    ) {
      return { ok: false, error: copy.validationBothLangsArticle };
    }
  }

  const excerptAr = buildAutoExcerpt(input.excerptAr, bodyAr);
  const excerptEn = buildAutoExcerpt(input.excerptEn, bodyEn);

  const prefixByKind: Record<EditorialKind, string> = {
    QUICK_POST: "post",
    ARTICLE: "article",
    LEAK: "leak",
    PRESS_CONFERENCE: "press",
    TIP: "tip",
  };
  const fallbackSlugSnippet =
    extractPlainTextFromHtml(bodyEn).slice(0, 60) ||
    extractPlainTextFromHtml(bodyAr).slice(0, 60);
  const rawSlugSource =
    input.slug?.trim() ||
    titleEn ||
    titleAr ||
    fallbackSlugSnippet ||
    prefixByKind[kind];
  const cleanBaseSlug = slugifyEditorialTitle(rawSlugSource, prefixByKind[kind]);
  const uniqueSlug = await resolveUniqueArticleSlug(cleanBaseSlug, input.id);

  const credibility =
    kind === "LEAK" && input.credibility && VALID_CREDIBILITY.has(input.credibility)
      ? input.credibility
      : null;

  const teamId =
    typeof input.teamId === "number" && Number.isInteger(input.teamId) && input.teamId > 0
      ? input.teamId
      : null;

  const gameweekId =
    kind === "QUICK_POST"
      ? null
      : typeof input.gameweekId === "number" &&
          Number.isInteger(input.gameweekId) &&
          input.gameweekId >= 1 &&
          input.gameweekId <= 38
        ? input.gameweekId
        : null;

  const showFullInFeed =
    kind === "QUICK_POST" ? true : Boolean(input.showFullInFeed);

  const coverImageUrl = input.coverImageUrl?.trim() || null;
  const uniquePlayerIds = [
    ...new Set(
      (input.taggedPlayerIds ?? []).filter(
        (pid) => typeof pid === "number" && Number.isInteger(pid) && pid > 0
      )
    ),
  ].slice(0, 18);

  const nextStatus: EditorialStatus = wantsPublish ? "PUBLISHED" : "DRAFT";

  let existingPost: {
    id: string;
    status: EditorialStatus;
    publishedAt: Date | null;
    telegramNotifiedAt: Date | null;
  } | null = null;

  if (input.id) {
    existingPost = await prisma.article.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        status: true,
        publishedAt: true,
        telegramNotifiedAt: true,
      },
    });
  }

  const publishedAt =
    nextStatus === "PUBLISHED"
      ? existingPost?.publishedAt ?? new Date()
      : existingPost?.publishedAt ?? null;

  const saved = await prisma.$transaction(async (tx) => {
    const article = existingPost
      ? await tx.article.update({
          where: { id: existingPost.id },
          data: {
            slug: uniqueSlug,
            kind,
            status: nextStatus,
            teamId,
            gameweekId,
            credibility,
            isPinned: Boolean(input.isPinned),
            showFullInFeed,
            titleAr,
            excerptAr,
            bodyAr,
            titleEn,
            excerptEn,
            bodyEn,
            coverImageUrl,
            coverAltAr: titleAr,
            coverAltEn: titleEn,
            publishedAt,
          },
          select: { id: true, slug: true, status: true },
        })
      : await tx.article.create({
          data: {
            slug: uniqueSlug,
            kind,
            status: nextStatus,
            teamId,
            gameweekId,
            credibility,
            isPinned: Boolean(input.isPinned),
            showFullInFeed,
            authorId: actor.id,
            titleAr,
            excerptAr,
            bodyAr,
            titleEn,
            excerptEn,
            bodyEn,
            coverImageUrl,
            coverAltAr: titleAr,
            coverAltEn: titleEn,
            publishedAt,
          },
          select: { id: true, slug: true, status: true },
        });

    await tx.articlePlayer.deleteMany({
      where: { articleId: article.id },
    });

    if (uniquePlayerIds.length > 0) {
      await tx.articlePlayer.createMany({
        data: uniquePlayerIds.map((playerId) => ({
          articleId: article.id,
          playerId,
        })),
        skipDuplicates: true,
      });
    }

    return article;
  });

  revalidateTag(TAGS.content);
  revalidatePath("/ar/news");
  revalidatePath("/en/news");
  revalidatePath("/ar/press-conferences");
  revalidatePath("/en/press-conferences");
  revalidatePath(`/ar/news/${saved.slug}`);
  revalidatePath(`/en/news/${saved.slug}`);
  revalidatePath("/ar/admin");
  revalidatePath("/en/admin");
  revalidatePath("/ar/admin/quick-posts");
  revalidatePath("/en/admin/quick-posts");

  if (
    nextStatus === "PUBLISHED" &&
    input.sendTelegram &&
    !existingPost?.telegramNotifiedAt
  ) {
    after(async () => {
      try {
        await dispatchEditorialTelegramNotification(saved.id);
      } catch (err) {
        console.error("[telegram-editorial] dispatch failed:", err);
      }
    });
  }

  const message =
    nextStatus === "DRAFT"
      ? copy.savedDraftToast
      : existingPost?.status === "PUBLISHED"
        ? copy.updatedToast
        : copy.publishedToast;

  return {
    ok: true,
    id: saved.id,
    slug: saved.slug,
    status: saved.status,
    message,
  };
}

export async function deleteEditorialPostAction(
  postId: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const actor = await getStaffActor();

  if (!actor || !canPublishContent(actor.role)) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const existing = await prisma.article.findUnique({
    where: { id: postId },
    select: { id: true, slug: true },
  });
  if (!existing) {
    return { ok: true, message: dict.admin.dashboard.deletedToast };
  }

  await prisma.article.delete({ where: { id: postId } });

  revalidateTag(TAGS.content);
  revalidatePath("/ar/news");
  revalidatePath("/en/news");
  revalidatePath("/ar/admin");
  revalidatePath("/en/admin");
  revalidatePath("/ar/admin/quick-posts");
  revalidatePath("/en/admin/quick-posts");

  return { ok: true, message: dict.admin.dashboard.deletedToast };
}

export async function pushEditorialTelegramAction(
  postId: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const actor = await getStaffActor();

  if (!actor || !canPublishContent(actor.role)) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const count = await dispatchEditorialTelegramNotification(postId, {
    force: true,
  });
  revalidatePath(`/ar/admin/posts/${postId}`);
  revalidatePath(`/en/admin/posts/${postId}`);
  revalidatePath("/ar/admin/social");
  revalidatePath("/en/admin/social");

  return {
    ok: true,
    message: format(dict.admin.editor.telegramSentToast, { count }),
  };
}

export async function updateStaffRoleAction({
  email,
  userId,
  role,
}: {
  email?: string;
  userId?: string;
  role: "ADMIN" | "EDITOR" | "USER";
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const copy = getDictionary(locale).admin.staff;
  const actor = await getStaffActor();

  if (!actor || actor.role !== "ADMIN") {
    return { ok: false, error: getDictionary(locale).admin.forbiddenBody };
  }

  const target = userId
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      })
    : email?.trim()
      ? await prisma.user.findFirst({
          where: { email: { equals: email.trim(), mode: "insensitive" } },
          select: { id: true, name: true, email: true },
        })
      : null;

  if (!target) {
    return { ok: false, error: copy.userNotFound };
  }

  if (target.id === actor.id && role !== "ADMIN") {
    return { ok: false, error: copy.cannotDemoteSelf };
  }

  await prisma.user.update({
    where: { id: target.id },
    data: { role },
  });

  revalidatePath("/ar/admin/staff");
  revalidatePath("/en/admin/staff");

  return {
    ok: true,
    message: format(copy.roleUpdatedToast, { name: target.name }),
  };
}
