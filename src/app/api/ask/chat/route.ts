import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { refundAskQuota, reserveAskQuota } from "@/lib/ask-quota";
import { resolveAskActor } from "@/lib/ask-request";
import {
  ASK_MAX_HISTORY_TURNS,
  ASK_MAX_MESSAGE_CHARS,
  ASK_VISITOR_COOKIE,
  type AskChatHistoryTurn,
  type AskChatRequest,
  type AskStreamEvent,
} from "@/lib/ask-types";
import { isValidManagerId } from "@/lib/fpl-api";
import { runAskDoctorOrchestrator } from "@/server/services/ask-orchestrator";
import {
  getUserAskThreadWithMessages,
  persistAskTurn,
} from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sanitizeGuestHistory(raw: unknown): AskChatHistoryTurn[] {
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

function encodeSseEvent(event: AskStreamEvent): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
}

export async function POST(request: Request) {
  let body: Partial<AskChatRequest>;
  try {
    body = (await request.json()) as Partial<AskChatRequest>;
  } catch {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!rawMessage || rawMessage.length > ASK_MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const locale = isLocale(body.locale) ? body.locale : DEFAULT_LOCALE;
  const threadId =
    typeof body.threadId === "string" && body.threadId.trim().length > 0
      ? body.threadId.trim()
      : null;

  const overrideFplId =
    typeof body.fplManagerId === "number" && isValidManagerId(body.fplManagerId)
      ? body.fplManagerId
      : undefined;

  const actor = await resolveAskActor(request, overrideFplId);
  const quota = await reserveAskQuota(actor.quotaIdentity);

  if (!quota.allowed) {
    const res = NextResponse.json(
      {
        error: quota.reason,
        quota,
      },
      { status: 429 }
    );
    if (actor.needsVisitorCookie) {
      res.cookies.set(ASK_VISITOR_COOKIE, actor.visitorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return res;
  }

  // Load multi-turn history (DB for signed-in thread, or sanitized client history for guests)
  let history: AskChatHistoryTurn[] = [];
  if (actor.userId && threadId) {
    const existingThread = await getUserAskThreadWithMessages(
      actor.userId,
      threadId
    );
    if (existingThread) {
      history = existingThread.messages
        .slice(-ASK_MAX_HISTORY_TURNS)
        .map((m) => ({ role: m.role, content: m.content }));
    }
  } else if (!actor.userId) {
    history = sanitizeGuestHistory(body.guestHistory);
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: AskStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encodeSseEvent(event));
        } catch {
          closed = true;
        }
      };

      let deliveredAnswer = false;
      try {
        const ctx = await loadAskSessionContext({
          locale,
          fplManagerId: actor.fplManagerId,
          managerSource: actor.managerSource,
        });

        const result = await runAskDoctorOrchestrator({
          message: rawMessage,
          ctx,
          history,
          onEvent: (event) => {
            if (event.type === "delta" && event.text.trim().length > 0) {
              deliveredAnswer = true;
            }
            send(event);
          },
          signal: request.signal,
        });

        deliveredAnswer =
          deliveredAnswer ||
          result.answerText.trim().length > 0 ||
          result.blocks.length > 0;

        // Persist 30-day thread history for signed-in users
        if (actor.userId && deliveredAnswer) {
          try {
            const saved = await persistAskTurn({
              userId: actor.userId,
              threadId,
              userMessage: rawMessage,
              assistantMessage: result.answerText,
              blocks: result.blocks,
              followUps: result.followUps,
              toolsUsed: result.toolsUsed,
              locale: result.replyLocale,
              fplManagerId: actor.fplManagerId,
            });
            send({
              type: "thread",
              threadId: saved.threadId,
              messageId: saved.assistantMessageId,
              title: saved.title,
            });
          } catch (persistErr) {
            console.error("[ask/chat] persist turn failed", persistErr);
          }
        }

        send({ type: "quota", quota });
        send({ type: "done" });
      } catch (error) {
        console.error("[ask/chat] orchestration error", error);
        let finalQuota = quota;
        if (!deliveredAnswer) {
          finalQuota = await refundAskQuota(actor.quotaIdentity).catch(
            () => quota
          );
        }
        send({
          type: "error",
          code: "upstream_unavailable",
          quota: finalQuota,
        });
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
  });

  const headers = new Headers({
    // i18n-exempt: HTTP SSE protocol headers, never rendered.
    "Content-Type": "text/event-stream; charset=utf-8",
    // i18n-exempt: HTTP SSE protocol headers, never rendered.
    "Cache-Control": "no-cache, no-transform",
    // i18n-exempt: HTTP SSE protocol headers, never rendered.
    Connection: "keep-alive",
    // i18n-exempt: HTTP reverse-proxy SSE streaming directive, never rendered.
    "X-Accel-Buffering": "no",
  });

  if (actor.needsVisitorCookie) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    // i18n-exempt: HTTP Set-Cookie header, never rendered.
    headers.append(
      "Set-Cookie",
      `${ASK_VISITOR_COOKIE}=${actor.visitorId}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`
    );
  }

  return new Response(stream, { status: 200, headers });
}
