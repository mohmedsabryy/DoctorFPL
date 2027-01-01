import type { Instrumentation } from "next";
import { sendErrorToSentry } from "@/lib/sentry-server";

export async function register() {
  // No-op: server error capture is wired via `onRequestError` below.
}

/**
 * Next.js 15 built-in server error hook. Captures unhandled errors across RSC
 * pages, Route Handlers, Server Actions, and Middleware and forwards them to
 * Sentry asynchronously with zero response latency overhead.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context
) => {
  if (process.env.NODE_ENV !== "production") return;

  const errorObj = err instanceof Error ? err : new Error(String(err));
  const digest =
    typeof (err as { digest?: unknown })?.digest === "string"
      ? (err as { digest: string }).digest
      : undefined;

  const rawUa = request.headers["user-agent"];
  const userAgent = Array.isArray(rawUa) ? rawUa[0] : rawUa;
  const rawHost = request.headers["x-forwarded-host"] ?? request.headers.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  const url = host
    ? `https://${host}${request.path}`
    : `https://doctorfpl.com${request.path}`;

  await sendErrorToSentry({
    name: errorObj.name || "ServerError",
    // i18n-exempt: internal Sentry telemetry fallback, never rendered.
    message: errorObj.message || "unhandled_server_error",
    stack: errorObj.stack,
    platform: "node",
    source: `next_${context.routeType || "server"}`,
    url,
    method: request.method,
    userAgent,
    digest,
    routePath: context.routePath,
    extra: {
      routerKind: context.routerKind,
      routeType: context.routeType,
      renderSource: context.renderSource,
    },
  });
};
