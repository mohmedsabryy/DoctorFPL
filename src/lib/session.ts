import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";

const RETRY_ATTEMPTS = 2;
const RETRY_DELAY_MS = 150;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readSession() {
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
    try {
      return await auth.api.getSession({ headers: await headers() });
    } catch (error) {
      // Any throw is retried, not just connection errors, and that is a
      // concession to better-auth rather than a preference: its session route
      // catches every non-APIError and re-throws a generic
      // INTERNAL_SERVER_ERROR "Failed to get session", so the underlying
      // PrismaClientInitializationError / P1001 / P1002 / P1017 never reaches
      // this catch and cannot be inspected. Retrying cannot hide a real bug
      // either way - the final attempt still throws unchanged.
      if (attempt === RETRY_ATTEMPTS) throw error;
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }

  // Unreachable: the loop either returns or throws on the last attempt.
  throw new Error("Unreachable");
}

/**
 * Memoised per request via React's cache(), which collapses the duplicate read
 * that /settings used to perform: the header and the page body each called this,
 * so a single page load hit the database twice for the same session. React only
 * dedupes fetch(), not arbitrary async calls, so without cache() this stayed
 * two round trips - and doubled the exposure to a cold connection.
 *
 * The retry above turns a cold Neon start into a slightly slower page load
 * instead of a 500.
 */
export const getSession = cache(readSession);

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/signin");
  return session.user;
}
