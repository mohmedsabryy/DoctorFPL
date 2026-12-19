import type { Prisma } from "@prisma/client";
import {
  PLANNER_MATCH_CONTEXT_KEY,
  PLANNER_PROJECTED_SCHEDULE_KEY,
  PLAYER_AVAILABILITY_OVERRIDES_KEY,
  parseAvailabilityOverridesSetting,
  parseMatchContextSetting,
  parseProjectedScheduleSetting,
  type MatchContextEntry,
  type MatchContextTag,
  type PlayerAvailabilityOverrideEntry,
  type PlayerAvailabilityOverrideStatus,
  type ProjectedSpecialGwEntry,
  type ProjectedSpecialGwKind,
} from "@/lib/planner-intel-types";
import { prisma } from "@/lib/prisma";

export type PlannerIntelConfig = {
  projectedSchedule: ProjectedSpecialGwEntry[];
  availabilityOverrides: PlayerAvailabilityOverrideEntry[];
  matchContexts: MatchContextEntry[];
};

export async function loadPlannerIntelConfig(): Promise<PlannerIntelConfig> {
  try {
    const rows = await prisma.siteSetting.findMany({
      where: {
        key: {
          in: [
            PLANNER_PROJECTED_SCHEDULE_KEY,
            PLAYER_AVAILABILITY_OVERRIDES_KEY,
            PLANNER_MATCH_CONTEXT_KEY,
          ],
        },
      },
      select: { key: true, value: true },
    });

    let projectedSchedule: ProjectedSpecialGwEntry[] = [];
    let availabilityOverrides: PlayerAvailabilityOverrideEntry[] = [];
    let matchContexts: MatchContextEntry[] = [];

    for (const row of rows) {
      if (row.key === PLANNER_PROJECTED_SCHEDULE_KEY) {
        projectedSchedule = parseProjectedScheduleSetting(row.value);
      } else if (row.key === PLAYER_AVAILABILITY_OVERRIDES_KEY) {
        availabilityOverrides = parseAvailabilityOverridesSetting(row.value);
      } else if (row.key === PLANNER_MATCH_CONTEXT_KEY) {
        matchContexts = parseMatchContextSetting(row.value);
      }
    }

    return { projectedSchedule, availabilityOverrides, matchContexts };
  } catch {
    return {
      projectedSchedule: [],
      availabilityOverrides: [],
      matchContexts: [],
    };
  }
}

export async function saveProjectedSchedule(
  entries: ReadonlyArray<ProjectedSpecialGwEntry>
): Promise<ProjectedSpecialGwEntry[]> {
  const sanitized = parseProjectedScheduleSetting(entries);
  await prisma.siteSetting.upsert({
    where: { key: PLANNER_PROJECTED_SCHEDULE_KEY },
    create: {
      key: PLANNER_PROJECTED_SCHEDULE_KEY,
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
  });
  return sanitized;
}

export async function upsertProjectedScheduleEntry(input: {
  gwId: number;
  kind: ProjectedSpecialGwKind;
  probabilityPct: number;
  teamIds: number[];
  noteAr: string;
  noteEn: string;
}): Promise<ProjectedSpecialGwEntry[]> {
  const current = (await loadPlannerIntelConfig()).projectedSchedule;
  const next = current.filter((e) => e.gwId !== input.gwId);
  next.push({
    gwId: input.gwId,
    kind: input.kind,
    probabilityPct: input.probabilityPct,
    teamIds: input.teamIds,
    noteAr: input.noteAr,
    noteEn: input.noteEn,
    updatedAt: new Date().toISOString(),
  });
  return saveProjectedSchedule(next);
}

export async function deleteProjectedScheduleEntry(
  gwId: number
): Promise<ProjectedSpecialGwEntry[]> {
  const current = (await loadPlannerIntelConfig()).projectedSchedule;
  const next = current.filter((e) => e.gwId !== gwId);
  return saveProjectedSchedule(next);
}

export async function savePlayerAvailabilityOverrides(
  entries: ReadonlyArray<PlayerAvailabilityOverrideEntry>
): Promise<PlayerAvailabilityOverrideEntry[]> {
  const sanitized = parseAvailabilityOverridesSetting(entries);
  await prisma.siteSetting.upsert({
    where: { key: PLAYER_AVAILABILITY_OVERRIDES_KEY },
    create: {
      key: PLAYER_AVAILABILITY_OVERRIDES_KEY,
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
  });
  return sanitized;
}

export async function upsertPlayerAvailabilityOverride(input: {
  playerId: number;
  gwId: number;
  status: PlayerAvailabilityOverrideStatus;
  noteAr?: string;
  noteEn?: string;
}): Promise<PlayerAvailabilityOverrideEntry[]> {
  const current = (await loadPlannerIntelConfig()).availabilityOverrides;
  const next = current.filter(
    (e) => !(e.playerId === input.playerId && e.gwId === input.gwId)
  );
  next.push({
    playerId: input.playerId,
    gwId: input.gwId,
    status: input.status,
    noteAr: input.noteAr,
    noteEn: input.noteEn,
    updatedAt: new Date().toISOString(),
  });
  return savePlayerAvailabilityOverrides(next);
}

export async function deletePlayerAvailabilityOverride(
  playerId: number,
  gwId: number
): Promise<PlayerAvailabilityOverrideEntry[]> {
  const current = (await loadPlannerIntelConfig()).availabilityOverrides;
  const next = current.filter(
    (e) => !(e.playerId === playerId && e.gwId === gwId)
  );
  return savePlayerAvailabilityOverrides(next);
}

export async function clearExpiredAvailabilityOverrides(
  openGwId: number
): Promise<PlayerAvailabilityOverrideEntry[]> {
  const current = (await loadPlannerIntelConfig()).availabilityOverrides;
  const next = current.filter((e) => e.gwId >= openGwId);
  return savePlayerAvailabilityOverrides(next);
}

export async function saveMatchContexts(
  entries: ReadonlyArray<MatchContextEntry>
): Promise<MatchContextEntry[]> {
  const sanitized = parseMatchContextSetting(entries);
  await prisma.siteSetting.upsert({
    where: { key: PLANNER_MATCH_CONTEXT_KEY },
    create: {
      key: PLANNER_MATCH_CONTEXT_KEY,
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: sanitized as unknown as Prisma.InputJsonValue,
    },
  });
  return sanitized;
}

export async function upsertMatchContextEntry(input: {
  teamId: number;
  gwId: number;
  tag: MatchContextTag;
  noteAr?: string;
  noteEn?: string;
}): Promise<MatchContextEntry[]> {
  const current = (await loadPlannerIntelConfig()).matchContexts;
  const next = current.filter(
    (e) => !(e.teamId === input.teamId && e.gwId === input.gwId)
  );
  next.push({
    teamId: input.teamId,
    gwId: input.gwId,
    tag: input.tag,
    noteAr: input.noteAr,
    noteEn: input.noteEn,
    updatedAt: new Date().toISOString(),
  });
  return saveMatchContexts(next);
}

export async function deleteMatchContextEntry(
  teamId: number,
  gwId: number
): Promise<MatchContextEntry[]> {
  const current = (await loadPlannerIntelConfig()).matchContexts;
  const next = current.filter(
    (e) => !(e.teamId === teamId && e.gwId === gwId)
  );
  return saveMatchContexts(next);
}
