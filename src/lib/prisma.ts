import { PrismaClient } from "@prisma/client";

/**
 * Connection-class failures, and only those.
 *
 * The narrow predicate matters twice over:
 *
 * 1. It is SAFE for writes. Every error here happens while ESTABLISHING a
 *    connection, before any statement is sent, so a retry cannot double-apply a
 *    write that already succeeded. Retrying a general query failure could.
 * 2. It cannot mask a real bug. A malformed query, a constraint violation or a
 *    coding mistake is not connection-class and still throws on the first try.
 *
 * P1001 can't reach the server · P1002 timed out · P1017 server closed the
 * connection · P2024 pool exhaustion. PrismaClientInitializationError arrives
 * with no code at all, which is the shape a Neon cold start takes.
 */
const RETRYABLE_CODES = new Set(["P1001", "P1002", "P1017", "P2024"]);

function isConnectionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const { name, code, message } = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
  };

  if (typeof code === "string" && RETRYABLE_CODES.has(code)) return true;

  if (name === "PrismaClientInitializationError") return true;

  // Belt and braces: the Rust engine phrases this one as a message.
  return (
    // i18n-exempt: Prisma's own error wording — matched here, never rendered.
    typeof message === "string" && message.includes("Can't reach database server")
  );
}

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 250;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createClient>;
};

function createClient() {
  const base = new PrismaClient();

  /**
   * One cold start should cost a slower response, not a 500.
   *
   * This is the same fix as the session retry added in 8C-0, moved to the layer
   * where it can actually be selective: better-auth swallows the underlying
   * error and re-throws a generic session failure, so the narrow predicate was
   * impossible there. Prisma hands us the real error, so here it is exact.
   *
   * It covers everything the session retry did not — the password-reset lookup,
   * account lookups during sign-in, and every future page query. Neon suspends
   * an idle database and the first connection takes seconds to wake it; this
   * turns that into latency instead of an error.
   */
  return base.$extends({
    query: {
      async $allOperations({ args, query }) {
        for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt += 1) {
          try {
            return await query(args);
          } catch (error) {
            if (attempt === RETRY_ATTEMPTS || !isConnectionError(error)) {
              throw error;
            }
            await sleep(RETRY_DELAY_MS * attempt);
          }
        }

        // Unreachable: the loop either returns or throws on the last attempt.
        throw new Error("prisma retry loop exited without a result");
      },
    },
  });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
