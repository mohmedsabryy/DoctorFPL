import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { notifyAskQuotaThresholdAlert } from "@/lib/ask-alerts";
import {
  hasJsonContentType,
  isAllowedSameOriginRequest,
} from "@/lib/ask-origin";
import {
  acquireAskInFlightLock,
  getAskServiceStatus,
  peekAskQuota,
  refundAskQuota,
  releaseAskInFlightLock,
  reserveAskQuota,
  reserveGlobalAskBudget,
} from "@/lib/ask-quota";
import { resolveAskActor } from "@/lib/ask-request";
import {
  recordAskSecurityMetric,
  sanitizeUntrustedText,
} from "@/lib/ask-security";
import {
  ASK_MAX_HISTORY_TURNS,
  ASK_MAX_MESSAGE_CHARS,
  ASK_MAX_REQUEST_BODY_BYTES,
  ASK_VISITOR_COOKIE,
  type AskChatHistoryTurn,
  type AskChatRequest,
  type AskDraftMode,
  type AskStreamEvent,
} from "@/lib/ask-types";
import { clientIp } from "@/lib/client-ip";
import { isValidManagerId } from "@/lib/fpl-api";
import { redactSecretsFromLog } from "@/lib/gemini-keys";
import { allowAskBootstrapLookup } from "@/lib/rate-limit";
import { runAskDoctorOrchestrator } from "@/server/services/ask-orchestrator";
import {
  appendGuestAskHistory,
  getUserAskThreadWithMessages,
  loadGuestAskHistory,
  persistAskTurn,
  summarizeUiBlocksForHistory,
} from "@/server/services/ask-threads";
import { loadAskSessionContext } from "@/server/services/ask-tools";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VALID_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function encodeSseEvent(event: AskStreamEvent): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
}

export async function POST(request: Request) {
  // 0) Same-Origin + JSON Content-Type guard (blocks cross-site no-cors botnet quota drain)
  if (!isAllowedSameOriginRequest(request)) {
    void recordAskSecurityMetric("blockedOriginCsrf");
    return NextResponse.json({ error: "forbidden_origin" }, { status: 403 });
  }
  if (!hasJsonContentType(request)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 415 });
  }

  // 0B) Hard Service Pause Check (90% auto-pause OR manual admin pause — $0 Gemini spend!)
  const preStatus = await getAskServiceStatus();
  if (preStatus.paused) {
    return NextResponse.json(
      {
        error: "service_paused",
        serviceStatus: preStatus,
      },
      { status: 503 }
    );
  }

  // 1) Strict payload size ceiling (<= 16 KB) protecting server RAM from JSON DoS
  const contentLen = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLen) && contentLen > ASK_MAX_REQUEST_BODY_BYTES) {
    return NextResponse.json({ error: "invalid_input" }, { status: 413 });
  }

  let body: Partial<AskChatRequest>;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, "utf8") > ASK_MAX_REQUEST_BODY_BYTES) {
      return NextResponse.json({ error: "invalid_input" }, { status: 413 });
    }
    body = JSON.parse(rawBody) as Partial<AskChatRequest>;
  } catch {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const rawMessage =
    typeof body.message === "string"
      ? sanitizeUntrustedText(body.message)
      : "";
  if (!rawMessage || rawMessage.length > ASK_MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  const locale = isLocale(body.locale) ? body.locale : DEFAULT_LOCALE;
  const threadId =
    typeof body.threadId === "string" && VALID_ID_RE.test(body.threadId.trim())
      ? body.threadId.trim()
      : null;
  const guestSessionId =
    typeof body.guestSessionId === "string" &&
    VALID_ID_RE.test(body.guestSessionId.trim())
      ? body.guestSessionId.trim()
      : null;

  const overrideFplId =
    typeof body.fplManagerId === "number" && isValidManagerId(body.fplManagerId)
      ? body.fplManagerId
      : undefined;
  const draftMode: AskDraftMode =
    body.draftMode === "draft" || body.draftMode === "official"
      ? body.draftMode
      : "auto";

  const actor = await resolveAskActor(request, overrideFplId);

  // Hard AI Experience Lock: when Ask Doctor is published in zero-AI `guided` mode,
  // block ALL public/non-admin calls to the Gemini endpoint ($0 spend) while keeping
  // `/admin/ask/lab` fully functional for ADMIN testing and iteration.
  if (preStatus.experienceMode === "guided" && actor.role !== "ADMIN") {
    return NextResponse.json(
      {
        error: "ai_mode_disabled",
        serviceStatus: preStatus,
      },
      { status: 403 }
    );
  }

  // Guard against using POST /api/ask/chat to scrape arbitrary FPL IDs via override/cookie
  if (actor.fplManagerId !== null && actor.managerSource !== "account") {
    const callerKey = actor.userId
      ? `u:${actor.userId}`
      : `g:${clientIp(request) ?? actor.visitorId}`;
    const allowedFpl = await allowAskBootstrapLookup(
      callerKey,
      actor.fplManagerId
    );
    if (!allowedFpl) {
      void recordAskSecurityMetric("blockedBootstrapScrape");
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
  }

  // 2) Single-stream concurrency guard BEFORE consuming quota (locks BOTH subject & guest IP
  //    so anonymous callers cannot stack parallel 50s streams via cookie rotation!)
  const guestIpInFlightKey =
    actor.quotaIdentity.tier === "guest" ? actor.quotaIdentity.ipBucketKey : null;
  const inFlight = await acquireAskInFlightLock(
    actor.quotaIdentity.subjectKey,
    undefined,
    guestIpInFlightKey
  );
  if (!inFlight.acquired) {
    const currentQuota = await peekAskQuota(actor.quotaIdentity);
    void recordAskSecurityMetric("blockedQuota");
    return NextResponse.json(
      {
        error: "burst_limit",
        quota: {
          ...currentQuota,
          allowed: false,
          reason: "burst_limit" as const,
          retryAfterSeconds: 3,
        },
      },
      { status: 429 }
    );
  }

  const quota = await reserveAskQuota(actor.quotaIdentity);
  if (!quota.allowed) {
    await releaseAskInFlightLock(
      actor.quotaIdentity.subjectKey,
      inFlight.token,
      guestIpInFlightKey
    );
    void recordAskSecurityMetric("blockedQuota");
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

  // 3) Site-wide emergency spend circuit breaker & 90% auto-pause shield
  const globalBudget = await reserveGlobalAskBudget();
  if (globalBudget.crossedPause) {
    void notifyAskQuotaThresholdAlert({
      kind: "pause",
      dayKey: globalBudget.dayKey,
      usedToday: globalBudget.usedToday,
      dailyLimit: globalBudget.dailyLimit,
      usagePct: globalBudget.usagePct,
      thresholdPct: globalBudget.pausePct,
    });
  } else if (globalBudget.crossedWarn) {
    void notifyAskQuotaThresholdAlert({
      kind: "warn",
      dayKey: globalBudget.dayKey,
      usedToday: globalBudget.usedToday,
      dailyLimit: globalBudget.dailyLimit,
      usagePct: globalBudget.usagePct,
      thresholdPct: globalBudget.warnPct,
    });
  }

  if (!globalBudget.allowed) {
    await releaseAskInFlightLock(
      actor.quotaIdentity.subjectKey,
      inFlight.token,
      guestIpInFlightKey
    );
    const refunded = await refundAskQuota(actor.quotaIdentity).catch(() => quota);
    if (globalBudget.paused) {
      return NextResponse.json(
        {
          error: "service_paused",
          serviceStatus: globalBudget.serviceStatus,
          quota: {
            ...refunded,
            allowed: false,
            reason: "service_paused" as const,
            retryAfterSeconds: globalBudget.retryAfterSeconds,
          },
        },
        { status: 503 }
      );
    }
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

  void recordAskSecurityMetric("totalRequests");
  void recordAskSecurityMetric(
    actor.userId ? "userRequests" : "guestRequests"
  );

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
        .map((m) => {
          const cardSummary =
            m.role === "assistant" && m.blocks.length > 0
              ? summarizeUiBlocksForHistory(m.blocks)
              : "";
          return cardSummary
            ? { role: m.role, content: m.content, cardSummary }
            : { role: m.role, content: m.content };
        });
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
      let disallowRefund = false;
      try {
        const ctx = await loadAskSessionContext({
          locale,
          fplManagerId: actor.fplManagerId,
          managerSource: actor.managerSource,
          userId: actor.userId,
          draftMode,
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

        // Record granular security & reliability telemetry (non-blocking)
        if (
          result.securityAction === "prompt_injection" ||
          result.securityAction === "system_exfiltration"
        ) {
          disallowRefund = true;
          void recordAskSecurityMetric("blockedInjection");
        } else if (result.securityAction === "off_topic") {
          disallowRefund = true;
          void recordAskSecurityMetric("blockedOffTopic");
        }
        if (result.safetyBlocked) {
          disallowRefund = true;
          void recordAskSecurityMetric("blockedSafety");
        }
        if (result.leakBlocked) {
          disallowRefund = true;
          void recordAskSecurityMetric("blockedOutputLeak");
        }
        if (result.fallbackModelUsed) {
          void recordAskSecurityMetric("fallbackModelUsed");
        }
        if (result.groundingWarnings.length > 0) {
          void recordAskSecurityMetric("groundingWarnings");
        }
        if (result.toolErrorCount > 0) {
          void recordAskSecurityMetric("toolErrors", result.toolErrorCount);
        }

        deliveredAnswer =
          deliveredAnswer ||
          result.answerText.trim().length > 0 ||
          result.blocks.length > 0;

        // Synchronize final sanitized text so any streamed slips/leaks are overwritten in-place
        if (result.answerText.trim().length > 0) {
          send({ type: "final_text", text: result.answerText });
        }

        // Persist clean turns ONLY (blocked attacks / safety stops / leaks NEVER pollute history!)
        if (deliveredAnswer && !result.skipHistoryPersist) {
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
              blocks: result.blocks,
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
          console.error(
            "[ask/chat] orchestration error",
            redactSecretsFromLog(
              error instanceof Error ? error.message : String(error)
            )
          );
        }
        // Only refund quota on genuine server/upstream errors — NEVER on client abort,
        // safety blocks, or blocked adversarial inputs!
        let finalQuota = quota;
        if (!deliveredAnswer && !aborted && !disallowRefund) {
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
        await releaseAskInFlightLock(
          actor.quotaIdentity.subjectKey,
          inFlight.token,
          guestIpInFlightKey
        );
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
