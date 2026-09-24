import { fetchManagerEntry, isValidManagerId, type FplManagerSummary } from "./fpl-api";
import { allowFplLookup } from "./rate-limit";

export const RATE_LIMITED_MESSAGE =
  "Too many checks in a row. Please wait a few minutes and try again.";
export const UNAVAILABLE_MESSAGE =
  "The FPL site didn't respond. Please try again in a moment.";
export const NOT_FOUND_MESSAGE =
  "No FPL manager exists with that ID. Check the number and try again.";
export const INVALID_MESSAGE = "Enter a valid Manager ID (numbers only).";
export const NO_SESSION_MESSAGE = "You need to be signed in.";

export type FplManagerResult =
  | { ok: true; manager: FplManagerSummary }
  | { ok: false; error: string };

/**
 * The single verification path, shared by the settings field and the signup
 * form. Deliberately one function rather than two call sites of similar logic:
 * duplicated checks drift, and one of them eventually stops checking.
 *
 * Lives here rather than in the "use server" module so it can be exercised
 * directly - session resolution and persistence stay in the thin action layer.
 * The caller always passes a userId taken from the session, never from a client.
 */
export async function verifyManager(
  userId: string,
  managerId: number
): Promise<FplManagerResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, error: INVALID_MESSAGE };
  }

  if (!(await allowFplLookup(userId))) {
    return { ok: false, error: RATE_LIMITED_MESSAGE };
  }

  const result = await fetchManagerEntry(managerId);
  if (result.ok) return { ok: true, manager: result.manager };

  if (result.reason === "not_found") {
    return { ok: false, error: NOT_FOUND_MESSAGE };
  }
  if (result.reason === "invalid_id") {
    return { ok: false, error: INVALID_MESSAGE };
  }
  return { ok: false, error: UNAVAILABLE_MESSAGE };
}
