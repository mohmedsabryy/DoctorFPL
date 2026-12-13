import { createHash, randomBytes } from "node:crypto";
import { revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { TAGS } from "@/server/services/cache";
import {
  getBatchArticleReactionSummaries,
  getLiveArticleReactionSummary,
  isValidReactionType,
} from "@/server/services/content";
import {
  getBatchPressReactionSummaries,
  getLivePressReactionSummary,
} from "@/server/services/press-conferences";

const VISITOR_COOKIE = "doctorfpl_vid";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function hashVisitorToken(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 28);
}

async function resolveVisitorIdentity(mintIfMissing: boolean): Promise<{
  visitorKey: string | null;
  userId: string | null;
  newCookieToken: string | null;
}> {
  const session = await getSession().catch(() => null);
  if (session?.user?.id) {
    return {
      visitorKey: `u:${session.user.id}`,
      userId: session.user.id,
      newCookieToken: null,
    };
  }

  const jar = await cookies();
  const existing = jar.get(VISITOR_COOKIE)?.value?.trim();
  if (existing && /^[a-f0-9]{24,64}$/i.test(existing)) {
    return {
      visitorKey: `v:${hashVisitorToken(existing)}`,
      userId: null,
      newCookieToken: null,
    };
  }

  if (!mintIfMissing) {
    return { visitorKey: null, userId: null, newCookieToken: null };
  }

  const minted = randomBytes(18).toString("hex");
  return {
    visitorKey: `v:${hashVisitorToken(minted)}`,
    userId: null,
    newCookieToken: minted,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const { visitorKey } = await resolveVisitorIdentity(false);

  const batchRaw = searchParams.get("articleIds")?.trim();
  if (batchRaw) {
    const ids = batchRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const summaries = await getBatchArticleReactionSummaries(ids, visitorKey);
    return NextResponse.json({ ok: true, summaries });
  }

  const pressBatchRaw = searchParams.get("pressConferenceIds")?.trim();
  if (pressBatchRaw) {
    const ids = pressBatchRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const summaries = await getBatchPressReactionSummaries(ids, visitorKey);
    return NextResponse.json({ ok: true, summaries });
  }

  const pressConferenceId = searchParams.get("pressConferenceId")?.trim();
  if (pressConferenceId) {
    const summary = await getLivePressReactionSummary(
      pressConferenceId,
      visitorKey
    );
    return NextResponse.json({ ok: true, summary });
  }

  const articleId = searchParams.get("articleId")?.trim();
  if (!articleId) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const summary = await getLiveArticleReactionSummary(articleId, visitorKey);
  return NextResponse.json({ ok: true, summary });
}

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (ip) {
    const rl = await consumeRateLimit(`reaction:${ip}`, {
      window: 60,
      max: 30,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: "rate_limited" },
        { status: 429 }
      );
    }
  }

  let body: { articleId?: string; pressConferenceId?: string; type?: string };
  try {
    body = (await request.json()) as {
      articleId?: string;
      pressConferenceId?: string;
      type?: string;
    };
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const articleId = body.articleId?.trim();
  const pressConferenceId = body.pressConferenceId?.trim();
  const rawType = body.type?.trim();
  if ((!articleId && !pressConferenceId) || !isValidReactionType(rawType)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const { visitorKey, userId, newCookieToken } =
    await resolveVisitorIdentity(true);
  if (!visitorKey) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  let summary;
  if (pressConferenceId) {
    const pressExists = await prisma.pressConference.findFirst({
      where: { id: pressConferenceId, status: "PUBLISHED" },
      select: { id: true },
    });
    if (!pressExists) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }

    const existing = await prisma.contentReaction.findUnique({
      where: {
        pressConferenceId_visitorKey: {
          pressConferenceId,
          visitorKey,
        },
      },
      select: { id: true, type: true },
    });

    if (existing && existing.type === rawType) {
      await prisma.contentReaction.delete({
        where: { id: existing.id },
      });
    } else {
      await prisma.contentReaction.upsert({
        where: {
          pressConferenceId_visitorKey: {
            pressConferenceId,
            visitorKey,
          },
        },
        create: {
          pressConferenceId,
          visitorKey,
          userId,
          type: rawType,
        },
        update: {
          type: rawType,
          userId,
        },
      });
    }

    revalidateTag(TAGS.content);
    summary = await getLivePressReactionSummary(pressConferenceId, visitorKey);
  } else {
    const targetArticleId = articleId!;
    const articleExists = await prisma.article.findFirst({
      where: { id: targetArticleId, status: "PUBLISHED" },
      select: { id: true },
    });
    if (!articleExists) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }

    const existing = await prisma.contentReaction.findUnique({
      where: {
        articleId_visitorKey: {
          articleId: targetArticleId,
          visitorKey,
        },
      },
      select: { id: true, type: true },
    });

    if (existing && existing.type === rawType) {
      await prisma.contentReaction.delete({
        where: { id: existing.id },
      });
    } else {
      await prisma.contentReaction.upsert({
        where: {
          articleId_visitorKey: {
            articleId: targetArticleId,
            visitorKey,
          },
        },
        create: {
          articleId: targetArticleId,
          visitorKey,
          userId,
          type: rawType,
        },
        update: {
          type: rawType,
          userId,
        },
      });
    }

    revalidateTag(TAGS.content);
    summary = await getLiveArticleReactionSummary(targetArticleId, visitorKey);
  }

  const res = NextResponse.json({ ok: true, summary });
  if (newCookieToken) {
    res.cookies.set(VISITOR_COOKIE, newCookieToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    });
  }
  return res;
}
