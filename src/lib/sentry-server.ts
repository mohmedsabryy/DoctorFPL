function generateEventId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID().replace(/-/g, "");
  }
  return Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join("");
}

type ParsedDsn = {
  publicKey: string;
  envelopeUrl: string;
  dsn: string;
};

type SentryFrame = {
  filename: string;
  function: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
};

export type SentryCaptureInput = {
  name?: string;
  message: string;
  stack?: string;
  platform: "javascript" | "node";
  source: string;
  url?: string;
  method?: string;
  userAgent?: string;
  locale?: string;
  digest?: string;
  routePath?: string;
  extra?: Record<string, unknown>;
};

let cachedDsnKey: string | null = null;
let cachedDsn: ParsedDsn | null = null;

function parseSentryDsn(raw: string): ParsedDsn | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (cachedDsnKey === trimmed) return cachedDsn;

  try {
    const parsed = new URL(trimmed);
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    if (!publicKey || !projectId || !parsed.host) {
      cachedDsnKey = trimmed;
      cachedDsn = null;
      return null;
    }
    const envelopeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`;
    cachedDsnKey = trimmed;
    cachedDsn = { publicKey, envelopeUrl, dsn: trimmed };
    return cachedDsn;
  } catch {
    cachedDsnKey = trimmed;
    cachedDsn = null;
    return null;
  }
}

const NOISE_MESSAGE_RE =
  /^(?:Script error\.?|ResizeObserver loop(?: completed with undelivered notifications| limit exceeded)\.?|Non-Error promise rejection captured|AbortError|The operation was aborted\.?|Load failed|cancelled)$/i;

const EXTENSION_STACK_RE =
  /(?:chrome-extension|moz-extension|safari-extension|safari-web-extension):\/\//i;

export function isBenignNoiseError(message: string, stack?: string): boolean {
  const cleanMsg = message.trim();
  if (!cleanMsg) return true;
  if (NOISE_MESSAGE_RE.test(cleanMsg)) return true;
  if (
    cleanMsg.includes("NEXT_REDIRECT") ||
    cleanMsg.includes("NEXT_NOT_FOUND")
  ) {
    return true;
  }
  if (stack && EXTENSION_STACK_RE.test(stack)) {
    return true;
  }
  return false;
}

function parseStackFrames(stack?: string): SentryFrame[] {
  if (!stack) return [];
  const frames: SentryFrame[] = [];
  const lines = stack.split("\n").slice(0, 30);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // V8 / Chrome / Node: "at fnName (file:line:col)" or "at file:line:col"
    const v8Match =
      /^at\s+(?:(.+?)\s+\()?((?:https?:\/\/|webpack-internal:\/\/\/|file:\/\/\/|\/)[^)\s]+?):(\d+):(\d+)\)?$/.exec(
        line
      );
    if (v8Match) {
      const fnName = (v8Match[1] || "<anonymous>").trim();
      const filename = v8Match[2];
      frames.push({
        function: fnName,
        filename,
        lineno: Number(v8Match[3]),
        colno: Number(v8Match[4]),
        in_app: !filename.includes("node_modules"),
      });
      continue;
    }

    // Safari / Firefox: "fnName@https://host/file.js:12:34"
    const geckoMatch =
      /^(.*?)@((?:https?:\/\/|\/)[^\s]+?):(\d+):(\d+)$/.exec(line);
    if (geckoMatch) {
      const fnName = (geckoMatch[1] || "<anonymous>").trim();
      const filename = geckoMatch[2];
      frames.push({
        function: fnName,
        filename,
        lineno: Number(geckoMatch[3]),
        colno: Number(geckoMatch[4]),
        in_app: !filename.includes("node_modules"),
      });
    }
  }

  // Sentry expects frames ordered oldest-caller -> innermost-thrower
  return frames.reverse();
}

/**
 * Sends a single error event to Sentry via the official Envelope API using zero
 * third-party runtime packages. Strictly non-throwing with a 4s timeout.
 */
export async function sendErrorToSentry(
  input: SentryCaptureInput
): Promise<string | null> {
  if (process.env.NODE_ENV !== "production") return null;

  const dsn = parseSentryDsn(process.env.SENTRY_DSN ?? "");
  if (!dsn) return null;

  const message = (input.message || "").trim().slice(0, 1000);
  const stack = input.stack?.slice(0, 8000);
  if (isBenignNoiseError(message, stack)) return null;

  const eventId = generateEventId();
  const nowSec = Date.now() / 1000;
  const sentAt = new Date().toISOString();
  const frames = parseStackFrames(stack);

  const errorType = (input.name || "Error").trim().slice(0, 120) || "Error";

  const tags: Record<string, string> = {
    source: input.source,
    runtime: input.platform,
  };
  if (input.locale) tags.locale = input.locale.slice(0, 16);
  if (input.digest) tags.digest = input.digest.slice(0, 64);
  if (input.routePath) tags.route = input.routePath.slice(0, 160);

  const requestObj: Record<string, unknown> = {};
  if (input.url) requestObj.url = input.url.slice(0, 500);
  if (input.method) requestObj.method = input.method.slice(0, 16);
  if (input.userAgent) {
    requestObj.headers = { "User-Agent": input.userAgent.slice(0, 300) };
  }

  const eventPayload: Record<string, unknown> = {
    event_id: eventId,
    timestamp: nowSec,
    platform: input.platform,
    level: "error",
    environment: "production",
    server_name: "doctorfpl-prod",
    sdk: {
      name: "doctorfpl.sentry.envelope",
      version: "1.0.0",
    },
    exception: {
      values: [
        {
          type: errorType,
          value: message,
          ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
          mechanism: {
            type: input.source,
            handled: input.source === "react_error_boundary",
          },
        },
      ],
    },
    tags,
    ...(Object.keys(requestObj).length > 0 ? { request: requestObj } : {}),
    ...(input.extra ? { extra: input.extra } : {}),
  };

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
    dsn: dsn.dsn,
    sdk: { name: "doctorfpl.sentry.envelope", version: "1.0.0" },
  });
  const itemHeader = JSON.stringify({ type: "event" });
  const itemBody = JSON.stringify(eventPayload);
  const envelope = `${envelopeHeader}\n${itemHeader}\n${itemBody}`;

  // i18n-exempt: Sentry HTTP authentication protocol header, never rendered.
  const authHeader = `Sentry sentry_version=7, sentry_client=doctorfpl/1.0.0, sentry_key=${dsn.publicKey}`;

  try {
    const res = await fetch(dsn.envelopeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": authHeader,
      },
      body: envelope,
      signal: AbortSignal.timeout(4000),
    });
    return res.ok ? eventId : null;
  } catch {
    return null;
  }
}
