/**
 * Shared types & pure validators for Phase 4 DoctorFPL Intelligence Overrides:
 * 1. Projected DGW / BGW Calendar (`SiteSetting: planner_projected_schedule`)
 * 2. Instant Press Conference Availability Overrides (`SiteSetting: player_availability_overrides`)
 */

export const PLANNER_PROJECTED_SCHEDULE_KEY = "planner_projected_schedule";
export const PLAYER_AVAILABILITY_OVERRIDES_KEY = "player_availability_overrides";
export const PLANNER_MATCH_CONTEXT_KEY = "planner_match_context";

export type ClubLateSeasonMotivation =
  | "title_push"
  | "euro_push"
  | "relegation_fight"
  | "beach_mode"
  | "neutral";

export type MatchContextTag =
  | "heavy_favorite"
  | "high_scoring_game"
  | "tight_low_scoring"
  | "european_sandwich"
  | "must_win_motivation"
  | "rotated_dead_rubber";

export type MatchContextEntry = {
  teamId: number;
  /** Strictly scoped to one Gameweek so match-context overrides auto-expire cleanly. */
  gwId: number;
  tag: MatchContextTag;
  noteAr?: string;
  noteEn?: string;
  updatedAt: string;
};

export type ProjectedSpecialGwKind = "dgw" | "bgw" | "mixed";

export type ProjectedSpecialGwEntry = {
  gwId: number;
  kind: ProjectedSpecialGwKind;
  /** Estimated likelihood percentage (`20..95`) before FPL officially schedules fixtures. */
  probabilityPct: number;
  /** Projected PL club IDs expected to double or blank in `gwId`. */
  teamIds: number[];
  /** Concise Arabic advisory explanation (e.g. cup clash / rescheduling reason). */
  noteAr: string;
  /** Concise English advisory explanation. */
  noteEn: string;
  updatedAt: string;
};

export type PlayerAvailabilityOverrideStatus =
  | "ruled_out"
  | "doubt_50"
  | "limited_mins"
  | "european_rest"
  | "confirmed_fit";

export type PlayerAvailabilityOverrideEntry = {
  playerId: number;
  /** Strictly scoped to a single Gameweek so press overrides auto-expire after the GW passes. */
  gwId: number;
  status: PlayerAvailabilityOverrideStatus;
  noteAr?: string;
  noteEn?: string;
  updatedAt: string;
};

export type ProjectedChipAdvisory = {
  gwId: number;
  kind: ProjectedSpecialGwKind;
  probabilityPct: number;
  teamCount: number;
  noteAr: string;
  noteEn: string;
};

const VALID_PROJECTED_KINDS = new Set<ProjectedSpecialGwKind>([
  "dgw",
  "bgw",
  "mixed",
]);

const VALID_OVERRIDE_STATUSES = new Set<PlayerAvailabilityOverrideStatus>([
  "ruled_out",
  "doubt_50",
  "limited_mins",
  "european_rest",
  "confirmed_fit",
]);

const VALID_MATCH_CONTEXT_TAGS = new Set<MatchContextTag>([
  "heavy_favorite",
  "high_scoring_game",
  "tight_low_scoring",
  "european_sandwich",
  "must_win_motivation",
  "rotated_dead_rubber",
]);

export function isMatchContextTag(val: unknown): val is MatchContextTag {
  return (
    typeof val === "string" &&
    VALID_MATCH_CONTEXT_TAGS.has(val as MatchContextTag)
  );
}

export function isProjectedSpecialGwKind(
  val: unknown
): val is ProjectedSpecialGwKind {
  return (
    typeof val === "string" &&
    VALID_PROJECTED_KINDS.has(val as ProjectedSpecialGwKind)
  );
}

export function isPlayerAvailabilityOverrideStatus(
  val: unknown
): val is PlayerAvailabilityOverrideStatus {
  return (
    typeof val === "string" &&
    VALID_OVERRIDE_STATUSES.has(val as PlayerAvailabilityOverrideStatus)
  );
}

function cleanShortNote(val: unknown, maxLen = 140): string {
  if (typeof val !== "string") return "";
  return val.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function parseProjectedScheduleSetting(
  raw: unknown
): ProjectedSpecialGwEntry[] {
  if (!Array.isArray(raw)) return [];
  const byGw = new Map<number, ProjectedSpecialGwEntry>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const gwId = Math.trunc(Number(rec.gwId));
    if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) continue;
    if (!isProjectedSpecialGwKind(rec.kind)) continue;
    const probRaw = Math.round(Number(rec.probabilityPct));
    const probabilityPct = Number.isFinite(probRaw)
      ? Math.min(95, Math.max(20, probRaw))
      : 60;
    const teamIds = Array.isArray(rec.teamIds)
      ? Array.from(
          new Set(
            rec.teamIds
              .map((v) => Math.trunc(Number(v)))
              .filter((n) => Number.isInteger(n) && n > 0 && n <= 100)
          )
        ).slice(0, 20)
      : [];
    const updatedAt =
      typeof rec.updatedAt === "string" && rec.updatedAt.trim().length > 0
        ? rec.updatedAt
        : new Date().toISOString();
    byGw.set(gwId, {
      gwId,
      kind: rec.kind,
      probabilityPct,
      teamIds,
      noteAr: cleanShortNote(rec.noteAr),
      noteEn: cleanShortNote(rec.noteEn),
      updatedAt,
    });
  }
  return Array.from(byGw.values()).sort((a, b) => a.gwId - b.gwId);
}

export function parseAvailabilityOverridesSetting(
  raw: unknown
): PlayerAvailabilityOverrideEntry[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, PlayerAvailabilityOverrideEntry>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const playerId = Math.trunc(Number(rec.playerId));
    const gwId = Math.trunc(Number(rec.gwId));
    if (!Number.isInteger(playerId) || playerId <= 0) continue;
    if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) continue;
    if (!isPlayerAvailabilityOverrideStatus(rec.status)) continue;
    const noteAr = cleanShortNote(rec.noteAr);
    const noteEn = cleanShortNote(rec.noteEn);
    const updatedAt =
      typeof rec.updatedAt === "string" && rec.updatedAt.trim().length > 0
        ? rec.updatedAt
        : new Date().toISOString();
    byKey.set(`${playerId}:${gwId}`, {
      playerId,
      gwId,
      status: rec.status,
      ...(noteAr ? { noteAr } : {}),
      ...(noteEn ? { noteEn } : {}),
      updatedAt,
    });
  }
  return Array.from(byKey.values()).sort(
    (a, b) => b.gwId - a.gwId || a.playerId - b.playerId
  );
}

export function parseMatchContextSetting(raw: unknown): MatchContextEntry[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, MatchContextEntry>();
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const teamId = Math.trunc(Number(rec.teamId));
    const gwId = Math.trunc(Number(rec.gwId));
    if (!Number.isInteger(teamId) || teamId <= 0 || teamId > 100) continue;
    if (!Number.isInteger(gwId) || gwId < 1 || gwId > 38) continue;
    if (!isMatchContextTag(rec.tag)) continue;
    const noteAr = cleanShortNote(rec.noteAr);
    const noteEn = cleanShortNote(rec.noteEn);
    const updatedAt =
      typeof rec.updatedAt === "string" && rec.updatedAt.trim().length > 0
        ? rec.updatedAt
        : new Date().toISOString();
    byKey.set(`${teamId}:${gwId}`, {
      teamId,
      gwId,
      tag: rec.tag,
      ...(noteAr ? { noteAr } : {}),
      ...(noteEn ? { noteEn } : {}),
      updatedAt,
    });
  }
  return Array.from(byKey.values()).sort(
    (a, b) => a.gwId - b.gwId || a.teamId - b.teamId
  );
}

/**
 * Resolves effective `(status, chanceOfPlaying)` for an open Gameweek when an
 * Admin Press Availability Override is active for that exact GW.
 */
export function resolveEffectiveStatusWithOverride(params: {
  status: string;
  chanceOfPlaying: number | null;
  override: PlayerAvailabilityOverrideEntry | null | undefined;
  openGwId: number;
}): { status: string; chanceOfPlaying: number | null } {
  const { status, chanceOfPlaying, override, openGwId } = params;
  if (!override || override.gwId !== openGwId) {
    return { status, chanceOfPlaying };
  }
  switch (override.status) {
    case "ruled_out":
      return { status: "i", chanceOfPlaying: 0 };
    case "doubt_50":
      if (status === "i" || status === "s" || status === "u") {
        return { status, chanceOfPlaying };
      }
      return {
        status: "d",
        chanceOfPlaying:
          chanceOfPlaying !== null ? Math.min(chanceOfPlaying, 50) : 50,
      };
    case "confirmed_fit":
      if (status === "s" || status === "u") {
        return { status, chanceOfPlaying };
      }
      return { status: "a", chanceOfPlaying: 100 };
    case "limited_mins":
    case "european_rest":
    default:
      return { status, chanceOfPlaying };
  }
}
