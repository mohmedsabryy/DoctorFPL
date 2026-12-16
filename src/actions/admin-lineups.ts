"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { format, getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import type { EditorialStatus } from "@/lib/content-types";
import {
  getRealFormationSpec,
  isRealFormationId,
} from "@/lib/lineups-formations";
import type { RealFormationId } from "@/lib/lineups-types";
import { prisma } from "@/lib/prisma";
import { actionLocale } from "@/lib/session";
import { TAGS } from "@/server/services/cache";
import { computeBatchAutoDraftForGw } from "@/server/services/lineups";

export type SavePredictedLineupInput = {
  gameweekId: number;
  teamId: number;
  formation: string;
  /** Map of slot (0..10) -> playerId. */
  slots: Record<number, number>;
  notesAr?: string | null;
  notesEn?: string | null;
  intent: "draft" | "publish";
};

function normalizeLineupNote(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\r\n?/g, "\n").trim();
  return cleaned.length > 0 ? cleaned.slice(0, 1500) : null;
}

function revalidateLineupsPaths() {
  revalidateTag(TAGS.content);
  revalidatePath("/ar/lineups");
  revalidatePath("/en/lineups");
  revalidatePath("/ar/fixtures");
  revalidatePath("/en/fixtures");
  revalidatePath("/ar/admin/lineups");
  revalidatePath("/en/admin/lineups");
}

export async function savePredictedLineupAction(
  input: SavePredictedLineupInput
): Promise<
  | {
      ok: true;
      id: string;
      status: EditorialStatus;
      gameweekId: number;
      teamId: number;
      formation: RealFormationId;
      message: string;
    }
  | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.lineups;
  const editorCopy = dict.admin.editor;

  const actor = await getStaffActor();
  if (!actor) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const wantsPublish = input.intent === "publish";
  if (wantsPublish && !canPublishContent(actor.role)) {
    return { ok: false, error: editorCopy.validationEditorCannotPublish };
  }

  const gameweekId = Math.trunc(Number(input.gameweekId));
  const teamId = Math.trunc(Number(input.teamId));
  if (
    !Number.isInteger(gameweekId) ||
    gameweekId < 1 ||
    !Number.isInteger(teamId) ||
    teamId < 1
  ) {
    return { ok: false, error: copy.validationMissingClubGw };
  }

  if (!isRealFormationId(input.formation)) {
    return { ok: false, error: copy.validationInvalidFormation };
  }

  const formation = input.formation;
  const spec = getRealFormationSpec(formation);

  // Extract valid unique slot -> playerId entries (0..10)
  const normalizedEntries: Array<{ slot: number; playerId: number }> = [];
  const seenPlayers = new Set<number>();

  for (let slot = 0; slot <= 10; slot += 1) {
    const rawId = input.slots[slot];
    const playerId = Math.trunc(Number(rawId));
    if (!Number.isInteger(playerId) || playerId <= 0) continue;
    if (seenPlayers.has(playerId)) continue;
    seenPlayers.add(playerId);
    normalizedEntries.push({ slot, playerId });
  }

  if (normalizedEntries.length === 0) {
    return { ok: false, error: copy.validationEmptyLineup };
  }

  if (wantsPublish && normalizedEntries.length < 11) {
    return {
      ok: false,
      error: format(copy.validationNeedEleven, {
        count: normalizedEntries.length,
      }),
    };
  }

  const notesAr = normalizeLineupNote(input.notesAr);
  const notesEn = normalizeLineupNote(input.notesEn);
  if (Boolean(notesAr) !== Boolean(notesEn)) {
    return {
      ok: false,
      error: copy.validationNotesBothLangs,
    };
  }

  // Verify every assigned player actually belongs to this Premier League club
  const validClubPlayers = await prisma.player.findMany({
    where: {
      teamId,
      id: { in: normalizedEntries.map((e) => e.playerId) },
    },
    select: { id: true },
  });
  const validSet = new Set(validClubPlayers.map((p) => p.id));
  const invalidFound = normalizedEntries.some((e) => !validSet.has(e.playerId));
  if (invalidFound) {
    return { ok: false, error: copy.validationInvalidPlayers };
  }

  const nextStatus: EditorialStatus = wantsPublish ? "PUBLISHED" : "DRAFT";
  const slotMetaByIndex = new Map(spec.slots.map((s) => [s.slot, s]));

  const saved = await prisma.$transaction(async (tx) => {
    const lineup = await tx.predictedLineup.upsert({
      where: {
        teamId_gameweekId: {
          teamId,
          gameweekId,
        },
      },
      create: {
        gameweekId,
        teamId,
        formation,
        status: nextStatus,
        notesAr,
        notesEn,
      },
      update: {
        formation,
        status: nextStatus,
        notesAr,
        notesEn,
      },
      select: {
        id: true,
        status: true,
        gameweekId: true,
        teamId: true,
      },
    });

    await tx.predictedLineupPlayer.deleteMany({
      where: { lineupId: lineup.id },
    });

    await tx.predictedLineupPlayer.createMany({
      data: normalizedEntries.map((entry) => {
        const meta = slotMetaByIndex.get(entry.slot);
        return {
          lineupId: lineup.id,
          playerId: entry.playerId,
          slot: entry.slot,
          isStarting: true,
          x: meta ? meta.x : null,
          y: meta ? meta.y : null,
        };
      }),
    });

    return lineup;
  });

  revalidateLineupsPaths();

  return {
    ok: true,
    id: saved.id,
    status: saved.status,
    gameweekId: saved.gameweekId,
    teamId: saved.teamId,
    formation,
    message: wantsPublish ? copy.savedPublishedToast : copy.savedDraftToast,
  };
}

export async function autoDraftAllLineupsAction(gameweekIdRaw: number): Promise<
  | {
      ok: true;
      createdCount: number;
      carriedOverCount: number;
      swappedCount: number;
      message: string;
    }
  | { ok: false; error: string }
> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.lineups;

  const actor = await getStaffActor();
  if (!actor) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const gameweekId = Math.trunc(Number(gameweekIdRaw));
  if (!Number.isInteger(gameweekId) || gameweekId < 1) {
    return { ok: false, error: copy.validationMissingClubGw };
  }

  const proposals = await computeBatchAutoDraftForGw(gameweekId);
  if (proposals.length === 0) {
    return {
      ok: true,
      createdCount: 0,
      carriedOverCount: 0,
      swappedCount: 0,
      message: copy.batchAutoFillNoneLeft,
    };
  }

  let createdCount = 0;
  let carriedOverCount = 0;
  let swappedCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const item of proposals) {
      const entries = Object.entries(item.result.slots)
        .map(([slotKey, playerId]) => ({
          slot: Number(slotKey),
          playerId,
        }))
        .filter((e) => Number.isInteger(e.slot) && e.playerId > 0);

      if (entries.length === 0) continue;

      const spec = getRealFormationSpec(item.result.formation);
      const slotMetaByIndex = new Map(spec.slots.map((s) => [s.slot, s]));

      const created = await tx.predictedLineup.create({
        data: {
          gameweekId,
          teamId: item.teamId,
          formation: item.result.formation,
          status: "DRAFT",
        },
        select: { id: true },
      });

      await tx.predictedLineupPlayer.createMany({
        data: entries.map((entry) => {
          const meta = slotMetaByIndex.get(entry.slot);
          return {
            lineupId: created.id,
            playerId: entry.playerId,
            slot: entry.slot,
            isStarting: true,
            x: meta ? meta.x : null,
            y: meta ? meta.y : null,
          };
        }),
      });

      createdCount += 1;
      if (item.result.source === "previous_gw") carriedOverCount += 1;
      swappedCount += item.result.swaps.length;
    }
  });

  revalidateLineupsPaths();

  return {
    ok: true,
    createdCount,
    carriedOverCount,
    swappedCount,
    message: format(copy.batchAutoFillSuccess, { count: createdCount }),
  };
}

export async function deletePredictedLineupAction(
  lineupId: string
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const copy = dict.admin.lineups;

  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    return { ok: false, error: dict.admin.forbiddenBody };
  }

  const trimmed = lineupId.trim();
  if (!trimmed) {
    return { ok: false, error: copy.validationMissingClubGw };
  }

  await prisma.predictedLineup.delete({
    where: { id: trimmed },
    select: { id: true },
  });

  revalidateLineupsPaths();

  return {
    ok: true,
    message: copy.deletedToast,
  };
}
