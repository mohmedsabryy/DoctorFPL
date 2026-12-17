import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import {
  refundAskQuota,
  reserveAskQuota,
  reserveGlobalAskBudget,
} from "@/lib/ask-quota";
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
  appendGuestAskHistory,
  getUserAskThreadWithMessages,
  loadGuestAskHistory,
  persistAskTurn,
} from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Strips ASCII control characters while preserving tabs/newlines. */
function cleanUserMessage(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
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

  const rawMessage =
    typeof body.message === "string" ? cleanUserMessage(body.message) : "";
  if (!rawMessage || rawMessage.length > ASK_MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const locale = isLocale(body.locale) ? body.locale : DEFAULT_LOCALE;
  const threadId =
    typeof body.threadId === "string" && body.threadId.trim().length > 0
      ? body.threadId.trim()
      : null;
  const guestSessionId =
    typeof body.guestSessionId === "string" &&
    /^[A-Za-z0-9_-]{8,64}$/.test(body.guestSessionId.trim())
      ? body.guestSessionId.trim()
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

  // Site-wide spend circuit breaker (if tripped, immediately refund the user's slot).
  const globalBudget = await reserveGlobalAskBudget();
  if (!globalBudget.allowed) {
    const refunded = await refundAskQuota(actor.quotaIdentity).catch(() => quota);
    return NextResponse.json(
      {
        error: "global_limit",
        quota: {
          ...refunded,
          allowed: false,
          reason: "global_limit" as const,
          retryAfterSeconds: globalBudget.retryAfterSeconds,
        },
      },
      { status: 503 }
    );
  }

  // Load multi-turn history STRICTLY from server-authoritative storage:
  // - Signed-in users: PostgreSQL thread rows
  // - Guests: server-side Redis history (never trusting client-forged `guestHistory`)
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
    history = await loadGuestAskHistory({
      visitorId: actor.visitorId,
      sessionId: guestSessionId,
      fplManagerId: actor.fplManagerId,
    });
  }

  let clientAborted = request.signal.aborted;
  request.signal.addEventListener(
    "abort",
    () => {
      clientAborted = true;
    },
    { once: true }
  );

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

        // Synchronize final sanitized text so any streamed slips are cleaned in-place
        if (result.answerText.trim().length > 0) {
          send({ type: "final_text", text: result.answerText });
        }

        // Persist 30-day thread history for signed-in users OR 2h Redis history for guests
        if (deliveredAnswer) {
          if (actor.userId) {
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
          } else {
            await appendGuestAskHistory({
              visitorId: actor.visitorId,
              sessionId: guestSessionId,
              fplManagerId: actor.fplManagerId,
              userMessage: rawMessage,
              assistantMessage: result.answerText,
            }).catch((histErr) => {
              console.error("[ask/chat] append guest history failed", histErr);
            });
          }
        }

        send({ type: "quota", quota });
        send({ type: "done" });
      } catch (error) {
        const aborted = clientAborted || request.signal.aborted;
        if (!aborted) {
          console.error("[ask/chat] orchestration error", error);
        }
        // Only refund quota on genuine server/upstream errors — NEVER on client abort
        // (prevents attackers from burning Gemini tool/inference tokens for free by disconnecting).
        let finalQuota = quota;
        if (!deliveredAnswer && !aborted) {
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
