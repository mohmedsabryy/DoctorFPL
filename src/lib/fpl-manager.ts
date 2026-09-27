import { fetchManagerEntry, isValidManagerId, type FplManagerSummary } from "./fpl-api";
import { allowFplLookup } from "./rate-limit";

/** The `settings.fplId` strings verification can fail with. */
export type FplManagerCopy = {
  invalidId: string;
  rateLimited: string;
  notFound: string;
  unavailable: string;
};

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
 * The caller always passes a userId taken from the session, never from a
 * client, and the copy to fail with, so this module stays locale-free.
 */
export async function verifyManager(
  userId: string,
  managerId: number,
  copy: FplManagerCopy
): Promise<FplManagerResult> {
  if (!isValidManagerId(managerId)) {
    return { ok: false, error: copy.invalidId };
  }

  if (!(await allowFplLookup(userId))) {
    return { ok: false, error: copy.rateLimited };
  }

  const result = await fetchManagerEntry(managerId);
  if (result.ok) return { ok: true, manager: result.manager };

  if (result.reason === "not_found") {
    return { ok: false, error: copy.notFound };
  }
  if (result.reason === "invalid_id") {
    return { ok: false, error: copy.invalidId };
  }
  return { ok: false, error: copy.unavailable };
}
