"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { Prisma } from "@prisma/client";
import { format, getDictionary } from "@/i18n/dictionaries";
import { resolveUpcomingOpenGameweekId } from "@/lib/fdr-model";
import { isValidManagerId } from "@/lib/fpl-api";
import { CACHE_KEYS, cacheGet } from "@/lib/fpl-cache";
import {
  collectDraftPlayerIds,
  parsePlannerDraftPayload,
} from "@/lib/planner-engine";
import type {
  PlannerDraftPayload,
  PlannerManagerSeed,
  SavedPlannerDraftDto,
} from "@/lib/planner-types";
import { prisma } from "@/lib/prisma";
import { allowFplLookup } from "@/lib/rate-limit";
import { actionLocale, getSession } from "@/lib/session";
import {
  getPlannerDataset,
  listUserPlannerDrafts,
  loadManagerPlannerSeed,
} from "@/server/services/planner";

const MAX_DRAFT_NAME_LENGTH = 60;

async function resolveRateLimitBucket(userId: string | null): Promise<string | null> {
  if (userId) return userId;
  const reqHeaders = await headers();
  const trustCf =
    process.env.TRUST_CLOUDFLARE_PROXY?.trim().toLowerCase() === "true";
  const rawIp =
    (trustCf ? reqHeaders.get("cf-connecting-ip")?.trim() : null) ||
    reqHeaders.get("x-real-ip")?.trim() ||
    null;
  if (!rawIp) return null;
  return `ip:${createHash("sha256").update(rawIp).digest("hex").slice(0, 24)}`;
}

export type PlannerImportResult =
  | {
      ok: true;
      seed: PlannerManagerSeed;
      payload: PlannerDraftPayload;
    }
  | { ok: false; error: string };

export async function importManagerForPlannerAction(
  managerId: number,
  forceRefresh = false
): Promise<PlannerImportResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const fplCopy = dictionary.settings.fplId;

  if (!isValidManagerId(managerId)) {
    return { ok: false, error: fplCopy.invalidId };
  }

  const session = await getSession();
  const cachedEntry = !forceRefresh
    ? await cacheGet(CACHE_KEYS.entry(managerId))
    : null;

  if (!cachedEntry) {
    const bucket = await resolveRateLimitBucket(session?.user.id ?? null);
    if (bucket && !(await allowFplLookup(bucket))) {
      return { ok: false, error: fplCopy.rateLimited };
    }
  }

  const datasetRes = await getPlannerDataset();
  const dataset = datasetRes.data;
  if (!dataset || dataset.players.length === 0) {
    return { ok: false, error: fplCopy.unavailable };
  }

  const baseGw = resolveUpcomingOpenGameweekId(dataset.gameweeks);

  let linkedId: number | null = null;
  if (session?.user) {
    const dbUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { fplManagerId: true },
    });
    linkedId = dbUser?.fplManagerId ?? null;
  }

  const origin = linkedId === managerId ? "linked" : "imported";

  const loaded = await loadManagerPlannerSeed({
    managerId,
    baseGw,
    dataset,
    origin,
    forceRefresh,
  });

  if (!loaded.ok) {
    if (loaded.reason === "not_found") {
      return { ok: false, error: fplCopy.notFound };
    }
    if (loaded.reason === "invalid_id") {
      return { ok: false, error: fplCopy.invalidId };
    }
    return { ok: false, error: fplCopy.unavailable };
  }

  return {
    ok: true,
    seed: loaded.seed,
    payload: loaded.payload,
  };
}

export type PlannerDraftMutationResult =
  | { ok: true; draft: SavedPlannerDraftDto; drafts: SavedPlannerDraftDto[] }
  | { ok: false; error: string };

export async function savePlannerDraftAction({
  id,
  name,
  formation,
  payload,
  makeActive = true,
}: {
  id: string | null;
  name: string;
  formation: string;
  payload: unknown;
  makeActive?: boolean;
}): Promise<PlannerDraftMutationResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const trimmedName = name.trim().slice(0, MAX_DRAFT_NAME_LENGTH);
  if (!trimmedName) {
    return { ok: false, error: dictionary.planner.errors.nameRequired };
  }

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;

  const validated = parsePlannerDraftPayload(payload, fallbackBaseGw);
  if (!validated) {
    return { ok: false, error: dictionary.planner.errors.saveFailed };
  }

  const safeFormation = /^[1-5]-[1-5]-[1-3]$/.test(formation.trim())
    ? formation.trim()
    : "3-4-3";
  const playerIds = collectDraftPlayerIds(validated);
  const squadJson = validated as unknown as Prisma.InputJsonValue;

  try {
    const savedRow = await prisma.$transaction(async (tx) => {
      if (makeActive) {
        await tx.savedSquad.updateMany({
          where: { userId: session.user.id, isActive: true },
          data: { isActive: false },
        });
      }

      if (id) {
        const existing = await tx.savedSquad.findFirst({
          where: { id, userId: session.user.id },
          select: { id: true },
        });
        if (existing) {
          return tx.savedSquad.update({
            where: { id: existing.id },
            data: {
              name: trimmedName,
              formation: safeFormation,
              squad: squadJson,
              playerIds,
              isActive: makeActive ? true : undefined,
            },
          });
        }
      }

      return tx.savedSquad.create({
        data: {
          userId: session.user.id,
          name: trimmedName,
          formation: safeFormation,
          squad: squadJson,
          playerIds,
          isActive: makeActive,
        },
      });
    });

    const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
    const savedDto: SavedPlannerDraftDto = {
      id: savedRow.id,
      name: savedRow.name,
      formation: savedRow.formation,
      isActive: savedRow.isActive,
      updatedAt: savedRow.updatedAt.toISOString(),
      payload: validated,
    };

    return { ok: true, draft: savedDto, drafts };
  } catch {
    return { ok: false, error: dictionary.planner.errors.saveFailed };
  }
}

export async function renamePlannerDraftAction(
  id: string,
  name: string
): Promise<{ ok: true; drafts: SavedPlannerDraftDto[] } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const trimmed = name.trim().slice(0, MAX_DRAFT_NAME_LENGTH);
  if (!trimmed) {
    return { ok: false, error: dictionary.planner.errors.nameRequired };
  }

  const existing = await prisma.savedSquad.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, error: dictionary.planner.errors.notFound };
  }

  await prisma.savedSquad.update({
    where: { id: existing.id },
    data: { name: trimmed },
  });

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;
  const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
  return { ok: true, drafts };
}

export async function duplicatePlannerDraftAction(
  id: string
): Promise<PlannerDraftMutationResult> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const source = await prisma.savedSquad.findFirst({
    where: { id, userId: session.user.id },
  });
  if (!source) {
    return { ok: false, error: dictionary.planner.errors.notFound };
  }

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;
  const parsed = parsePlannerDraftPayload(source.squad, fallbackBaseGw);
  if (!parsed) {
    return { ok: false, error: dictionary.planner.errors.saveFailed };
  }

  const dupName = format(dictionary.planner.drafts.copySuffix, {
    name: source.name,
  }).slice(0, MAX_DRAFT_NAME_LENGTH);

  const created = await prisma.$transaction(async (tx) => {
    await tx.savedSquad.updateMany({
      where: { userId: session.user.id, isActive: true },
      data: { isActive: false },
    });
    return tx.savedSquad.create({
      data: {
        userId: session.user.id,
        name: dupName,
        formation: source.formation,
        squad: source.squad as Prisma.InputJsonValue,
        playerIds: source.playerIds,
        isActive: true,
      },
    });
  });

  const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
  return {
    ok: true,
    draft: {
      id: created.id,
      name: created.name,
      formation: created.formation,
      isActive: created.isActive,
      updatedAt: created.updatedAt.toISOString(),
      payload: parsed,
    },
    drafts,
  };
}

export async function deletePlannerDraftAction(
  id: string
): Promise<{ ok: true; drafts: SavedPlannerDraftDto[] } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const existing = await prisma.savedSquad.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, isActive: true },
  });
  if (!existing) {
    return { ok: false, error: dictionary.planner.errors.notFound };
  }

  await prisma.$transaction(async (tx) => {
    await tx.savedSquad.delete({ where: { id: existing.id } });
    if (existing.isActive) {
      const nextLatest = await tx.savedSquad.findFirst({
        where: { userId: session.user.id },
        orderBy: { updatedAt: "desc" },
        select: { id: true },
      });
      if (nextLatest) {
        await tx.savedSquad.update({
          where: { id: nextLatest.id },
          data: { isActive: true },
        });
      }
    }
  });

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;
  const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
  return { ok: true, drafts };
}

export async function setActivePlannerDraftAction(
  id: string
): Promise<{ ok: true; drafts: SavedPlannerDraftDto[] } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const existing = await prisma.savedSquad.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, error: dictionary.planner.errors.notFound };
  }

  await prisma.$transaction([
    prisma.savedSquad.updateMany({
      where: { userId: session.user.id, isActive: true },
      data: { isActive: false },
    }),
    prisma.savedSquad.update({
      where: { id: existing.id },
      data: { isActive: true },
    }),
  ]);

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;
  const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
  return { ok: true, drafts };
}

export async function syncGuestDraftsAction(
  guestItems: ReadonlyArray<{
    name: string;
    formation: string;
    payload: unknown;
  }>
): Promise<{ ok: true; drafts: SavedPlannerDraftDto[] } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dictionary = getDictionary(locale);
  const session = await getSession();
  if (!session?.user) {
    return { ok: false, error: dictionary.settings.fplId.noSession };
  }

  const datasetRes = await getPlannerDataset();
  const fallbackBaseGw = datasetRes.data
    ? resolveUpcomingOpenGameweekId(datasetRes.data.gameweeks)
    : 13;

  const existingCount = await prisma.savedSquad.count({
    where: { userId: session.user.id },
  });

  const capped = guestItems.slice(0, 10);
  for (let idx = 0; idx < capped.length; idx += 1) {
    const item = capped[idx]!;
    const parsed = parsePlannerDraftPayload(item.payload, fallbackBaseGw);
    if (!parsed) continue;
    const safeName =
      item.name.trim().slice(0, MAX_DRAFT_NAME_LENGTH) ||
      dictionary.planner.drafts.defaultDraftName;
    const safeFormation = /^[1-5]-[1-5]-[1-3]$/.test(item.formation.trim())
      ? item.formation.trim()
      : "3-4-3";

    await prisma.savedSquad.create({
      data: {
        userId: session.user.id,
        name: safeName,
        formation: safeFormation,
        squad: parsed as unknown as Prisma.InputJsonValue,
        playerIds: collectDraftPlayerIds(parsed),
        isActive: existingCount === 0 && idx === 0,
      },
    });
  }

  const drafts = await listUserPlannerDrafts(session.user.id, fallbackBaseGw);
  return { ok: true, drafts };
}
