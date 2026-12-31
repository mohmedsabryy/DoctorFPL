import type {
  PlannerDraftMutationResult,
  PlannerImportResult,
} from "@/actions/planner";
import type { SavedPlannerDraftDto } from "@/lib/planner-types";

type PlannerDraftListResult =
  | { ok: true; drafts: SavedPlannerDraftDto[] }
  | { ok: false; error: string };

const MACHINE_FALLBACK_CODES = new Set([
  "IMPORT_FAILED",
  "DRAFT_OP_FAILED",
  "FORBIDDEN_ORIGIN",
  "UNSUPPORTED_MEDIA_TYPE",
  "INVALID_JSON",
  "MISSING_OPERATION",
  "UNKNOWN_OPERATION",
]);

async function postPlannerJson<T extends { ok: boolean; error?: string }>(
  url: string,
  body: unknown,
  fallbackError: string
): Promise<T> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });

    const parsed = (await response.json().catch(() => null)) as T | null;
    if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
      if (
        !parsed.ok &&
        (!parsed.error || MACHINE_FALLBACK_CODES.has(parsed.error))
      ) {
        return { ok: false, error: fallbackError } as T;
      }
      return parsed;
    }
    return { ok: false, error: fallbackError } as T;
  } catch {
    return { ok: false, error: fallbackError } as T;
  }
}

export function importManagerForPlanner(
  managerId: number,
  forceRefresh: boolean,
  fallbackError: string
): Promise<PlannerImportResult> {
  return postPlannerJson<PlannerImportResult>(
    "/api/planner/import",
    { managerId, forceRefresh },
    fallbackError
  );
}

export function savePlannerDraft(
  input: {
    id: string | null;
    name: string;
    formation: string;
    payload: unknown;
    makeActive?: boolean;
  },
  fallbackError: string
): Promise<PlannerDraftMutationResult> {
  return postPlannerJson<PlannerDraftMutationResult>(
    "/api/planner/drafts",
    { op: "save", ...input },
    fallbackError
  );
}

export function renamePlannerDraft(
  id: string,
  name: string,
  fallbackError: string
): Promise<PlannerDraftListResult> {
  return postPlannerJson<PlannerDraftListResult>(
    "/api/planner/drafts",
    { op: "rename", id, name },
    fallbackError
  );
}

export function duplicatePlannerDraft(
  id: string,
  fallbackError: string
): Promise<PlannerDraftMutationResult> {
  return postPlannerJson<PlannerDraftMutationResult>(
    "/api/planner/drafts",
    { op: "duplicate", id },
    fallbackError
  );
}

export function deletePlannerDraft(
  id: string,
  fallbackError: string
): Promise<PlannerDraftListResult> {
  return postPlannerJson<PlannerDraftListResult>(
    "/api/planner/drafts",
    { op: "delete", id },
    fallbackError
  );
}

export function setActivePlannerDraft(
  id: string,
  fallbackError: string
): Promise<PlannerDraftListResult> {
  return postPlannerJson<PlannerDraftListResult>(
    "/api/planner/drafts",
    { op: "setActive", id },
    fallbackError
  );
}

export function syncGuestDrafts(
  guestItems: ReadonlyArray<{
    name: string;
    formation: string;
    payload: unknown;
  }>,
  fallbackError: string
): Promise<PlannerDraftListResult> {
  return postPlannerJson<PlannerDraftListResult>(
    "/api/planner/drafts",
    { op: "syncGuest", guestItems },
    fallbackError
  );
}
