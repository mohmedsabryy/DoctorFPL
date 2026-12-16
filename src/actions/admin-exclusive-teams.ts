"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { getStaffActor } from "@/lib/admin-auth";
import {
  isValidExclusiveAvatarKey,
  resolveExclusiveAvatarKey,
} from "@/lib/exclusive-avatars";
import {
  buildExclusiveSlug,
  isExclusiveCategoryKey,
  maskFplManagerId,
  type AdminExclusiveStarRow,
  type ExclusiveCategoryKey,
} from "@/lib/exclusive-teams-types";
import { fetchManagerEntry } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { parseFplManagerInput } from "@/lib/profile";
import { TAGS } from "@/server/services/cache";
import {
  syncAllExclusiveStars,
  syncExclusiveStarById,
} from "@/server/sync/exclusive-teams";

/**
 * STRICT ADMIN-ONLY Server Actions for Exclusive Teams (`/admin/exclusive-teams`).
 *
 * SECURITY INVARIANT:
 * - Only `role === "ADMIN"` can create, edit, sync, or delete Exclusive Stars.
 * - Raw `fplManagerId` is NEVER returned in create/update/list responses (only
 *   `maskedFplId` is returned).
 * - Public routes and slugs NEVER include `fplManagerId`.
 */

async function requireAdminActor() {
  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return null;
  }
  return actor;
}

export type SaveExclusiveStarInput = {
  id?: string;
  fplIdInput?: string;
  category: ExclusiveCategoryKey;
  nameAr: string;
  nameEn: string;
  bioAr?: string | null;
  bioEn?: string | null;
  photoUrl?: string | null;
  avatarKey?: string | null;
  clubCode?: number | null;
  clubLabelAr?: string | null;
  clubLabelEn?: string | null;
  allTimeRank?: number | null;
  sortOrder?: number;
  privacyShield: boolean;
  active: boolean;
};

export type SaveExclusiveStarResult =
  | {
      ok: true;
      star: AdminExclusiveStarRow;
      syncedGwsCount: number;
      syncWarning: string | null;
    }
  | {
      ok: false;
      errorCode:
        | "forbidden"
        | "invalid_category"
        | "missing_name"
        | "missing_fpl_id"
        | "invalid_fpl_id"
        | "fpl_id_not_found"
        | "fpl_unavailable"
        | "duplicate_fpl_id"
        | "invalid_rank"
        | "not_found"
        | "unknown";
    };

function cleanOptionalText(
  value: string | null | undefined,
  maxLen: number
): string | null {
  if (!value) return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

function cleanPhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return trimmed.slice(0, 500);
  }
  return null;
}

async function allocateUniqueSlug(
  nameEn: string,
  nameAr: string,
  excludeId?: string
): Promise<string> {
  const base = buildExclusiveSlug(nameEn, nameAr);
  for (let suffix = 0; suffix < 40; suffix++) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const existing = await prisma.exclusiveStar.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing || existing.id === excludeId) {
      return candidate;
    }
  }
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return `${base}-${randomSuffix}`;
}

function revalidateExclusivePaths() {
  revalidateTag(TAGS.exclusiveTeams);
  revalidatePath("/ar/admin/exclusive-teams");
  revalidatePath("/ar/exclusive-teams");
  revalidatePath("/en/exclusive-teams");
}

function toAdminRow(
  row: {
    id: string;
    slug: string;
    category: string;
    nameAr: string;
    nameEn: string;
    bioAr: string | null;
    bioEn: string | null;
    photoUrl: string | null;
    avatarKey: string | null;
    clubCode: number | null;
    clubLabelAr: string | null;
    clubLabelEn: string | null;
    allTimeRank: number | null;
    sortOrder: number;
    privacyShield: boolean;
    active: boolean;
    fplManagerId: number;
    lastSyncedGw: number | null;
    lastSyncedAt: Date | null;
    syncError: string | null;
  },
  syncedGwCount: number
): AdminExclusiveStarRow {
  return {
    id: row.id,
    slug: row.slug,
    category: row.category as ExclusiveCategoryKey,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    bioAr: row.bioAr,
    bioEn: row.bioEn,
    photoUrl: row.photoUrl,
    avatarKey: row.avatarKey,
    resolvedAvatarKey: resolveExclusiveAvatarKey(row.slug, row.avatarKey),
    clubCode: row.clubCode,
    clubLabelAr: row.clubLabelAr,
    clubLabelEn: row.clubLabelEn,
    allTimeRank: row.allTimeRank,
    sortOrder: row.sortOrder,
    privacyShield: row.privacyShield,
    active: row.active,
    maskedFplId: maskFplManagerId(row.fplManagerId),
    lastSyncedGw: row.lastSyncedGw,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    syncError: row.syncError,
    syncedGwCount,
  };
}

export async function saveExclusiveStarAction(
  input: SaveExclusiveStarInput
): Promise<SaveExclusiveStarResult> {
  const actor = await requireAdminActor();
  if (!actor) return { ok: false, errorCode: "forbidden" };

  if (!isExclusiveCategoryKey(input.category)) {
    return { ok: false, errorCode: "invalid_category" };
  }

  const nameAr = input.nameAr.trim().slice(0, 90);
  const nameEn = (input.nameEn.trim() || nameAr).slice(0, 90);
  if (!nameAr && !nameEn) {
    return { ok: false, errorCode: "missing_name" };
  }

  const finalNameAr = nameAr || nameEn;
  const finalNameEn = nameEn || nameAr;

  const bioAr = cleanOptionalText(input.bioAr, 140);
  const bioEn = cleanOptionalText(input.bioEn, 140);
  const photoUrl = cleanPhotoUrl(input.photoUrl);
  const avatarKey = isValidExclusiveAvatarKey(input.avatarKey)
    ? (input.avatarKey ?? null)
    : null;
  const clubCode =
    typeof input.clubCode === "number" &&
    Number.isInteger(input.clubCode) &&
    input.clubCode > 0
      ? input.clubCode
      : null;
  const clubLabelAr = cleanOptionalText(input.clubLabelAr, 50);
  const clubLabelEn = cleanOptionalText(input.clubLabelEn, 50);

  let allTimeRank: number | null = null;
  if (input.category === "ALL_TIME" && input.allTimeRank != null) {
    const parsedRank = Math.trunc(Number(input.allTimeRank));
    if (!Number.isInteger(parsedRank) || parsedRank < 1 || parsedRank > 100) {
      return { ok: false, errorCode: "invalid_rank" };
    }
    allTimeRank = parsedRank;
  }

  const sortOrder =
    typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder)
      ? Math.max(0, Math.min(9999, Math.trunc(input.sortOrder)))
      : 0;

  const isEdit = Boolean(input.id);
  let parsedNewFplId: number | null = null;
  const rawFpl = (input.fplIdInput ?? "").trim();

  if (!isEdit) {
    if (!rawFpl) return { ok: false, errorCode: "missing_fpl_id" };
    const parsed = parseFplManagerInput(rawFpl);
    if (!parsed.ok) return { ok: false, errorCode: "invalid_fpl_id" };
    parsedNewFplId = parsed.id;
  } else if (rawFpl.length > 0) {
    const parsed = parseFplManagerInput(rawFpl);
    if (!parsed.ok) return { ok: false, errorCode: "invalid_fpl_id" };
    parsedNewFplId = parsed.id;
  }

  // Validate new FPL Manager ID against FPL API & duplicate check before saving
  if (parsedNewFplId !== null) {
    const dup = await prisma.exclusiveStar.findUnique({
      where: { fplManagerId: parsedNewFplId },
      select: { id: true },
    });
    if (dup && dup.id !== input.id) {
      return { ok: false, errorCode: "duplicate_fpl_id" };
    }

    const verify = await fetchManagerEntry(parsedNewFplId);
    if (!verify.ok) {
      return {
        ok: false,
        errorCode:
          verify.reason === "not_found"
            ? "fpl_id_not_found"
            : verify.reason === "invalid_id"
              ? "invalid_fpl_id"
              : "fpl_unavailable",
      };
    }
  }

  try {
    if (!isEdit) {
      const slug = await allocateUniqueSlug(finalNameEn, finalNameAr);
      const created = await prisma.exclusiveStar.create({
        data: {
          slug,
          category: input.category,
          nameAr: finalNameAr,
          nameEn: finalNameEn,
          bioAr,
          bioEn,
          photoUrl,
          avatarKey,
          clubCode,
          clubLabelAr,
          clubLabelEn,
          allTimeRank,
          sortOrder,
          privacyShield: Boolean(input.privacyShield),
          active: Boolean(input.active),
          fplManagerId: parsedNewFplId!,
        },
      });

      // Immediately backfill all played GWs (GW 1..current) so the star is live right away!
      const syncResult = await syncExclusiveStarById(created.id, {
        backfillAll: true,
        skipRevalidate: true,
      });

      const refreshed = await prisma.exclusiveStar.findUnique({
        where: { id: created.id },
        include: { _count: { select: { gws: true } } },
      });

      revalidateExclusivePaths();

      const row = refreshed ?? { ...created, _count: { gws: syncResult.syncedGws.length } };
      return {
        ok: true,
        star: toAdminRow(row, row._count.gws),
        syncedGwsCount: syncResult.syncedGws.length,
        syncWarning: syncResult.ok ? null : syncResult.errorCode,
      };
    }

    // Update existing star
    const existing = await prisma.exclusiveStar.findUnique({
      where: { id: input.id! },
      select: {
        id: true,
        fplManagerId: true,
      },
    });
    if (!existing) {
      return { ok: false, errorCode: "not_found" };
    }

    const idChanged =
      parsedNewFplId !== null && parsedNewFplId !== existing.fplManagerId;

    if (idChanged) {
      // Purge stale GW snapshots belonging to the previous ID before re-syncing
      await prisma.exclusiveStarGw.deleteMany({
        where: { starId: existing.id },
      });
    }

    const updated = await prisma.exclusiveStar.update({
      where: { id: existing.id },
      data: {
        category: input.category,
        nameAr: finalNameAr,
        nameEn: finalNameEn,
        bioAr,
        bioEn,
        photoUrl,
        avatarKey,
        clubCode,
        clubLabelAr,
        clubLabelEn,
        allTimeRank,
        sortOrder,
        privacyShield: Boolean(input.privacyShield),
        active: Boolean(input.active),
        ...(idChanged ? { fplManagerId: parsedNewFplId!, lastSyncedGw: null, syncError: null } : {}),
      },
    });

    let syncedGwsCount = 0;
    let syncWarning: string | null = null;
    if (idChanged) {
      const syncResult = await syncExclusiveStarById(updated.id, {
        backfillAll: true,
        skipRevalidate: true,
      });
      syncedGwsCount = syncResult.syncedGws.length;
      syncWarning = syncResult.ok ? null : syncResult.errorCode;
    }

    const refreshed = await prisma.exclusiveStar.findUnique({
      where: { id: updated.id },
      include: { _count: { select: { gws: true } } },
    });

    revalidateExclusivePaths();

    const row = refreshed ?? { ...updated, _count: { gws: syncedGwsCount } };
    return {
      ok: true,
      star: toAdminRow(row, row._count.gws),
      syncedGwsCount,
      syncWarning,
    };
  } catch {
    return { ok: false, errorCode: "unknown" };
  }
}

export async function toggleExclusivePrivacyShieldAction(
  starId: string,
  privacyShield: boolean
): Promise<{ ok: boolean }> {
  const actor = await requireAdminActor();
  if (!actor) return { ok: false };

  await prisma.exclusiveStar.update({
    where: { id: starId },
    data: { privacyShield: Boolean(privacyShield) },
    select: { id: true },
  });

  revalidateExclusivePaths();
  return { ok: true };
}

export async function toggleExclusiveActiveAction(
  starId: string,
  active: boolean
): Promise<{ ok: boolean }> {
  const actor = await requireAdminActor();
  if (!actor) return { ok: false };

  await prisma.exclusiveStar.update({
    where: { id: starId },
    data: { active: Boolean(active) },
    select: { id: true },
  });

  revalidateExclusivePaths();
  return { ok: true };
}

export async function syncSingleExclusiveStarAction(
  starId: string,
  backfillAll = false
): Promise<{
  ok: boolean;
  syncedGwsCount: number;
  latestGwId: number | null;
  errorCode: string | null;
}> {
  const actor = await requireAdminActor();
  if (!actor) {
    return {
      ok: false,
      syncedGwsCount: 0,
      latestGwId: null,
      errorCode: "forbidden",
    };
  }

  const res = await syncExclusiveStarById(starId, { backfillAll });
  revalidateExclusivePaths();
  return {
    ok: res.ok,
    syncedGwsCount: res.syncedGws.length,
    latestGwId: res.latestGwId,
    errorCode: res.errorCode,
  };
}

export async function syncAllExclusiveStarsAction(): Promise<{
  ok: boolean;
  totalStars: number;
  syncedStars: number;
  failedStars: number;
  targetGwId: number | null;
  skipped: boolean;
}> {
  const actor = await requireAdminActor();
  if (!actor) {
    return {
      ok: false,
      totalStars: 0,
      syncedStars: 0,
      failedStars: 0,
      targetGwId: null,
      skipped: true,
    };
  }

  const res = await syncAllExclusiveStars({ force: true });
  revalidateExclusivePaths();
  return {
    ok: res.ok,
    totalStars: res.totalStars,
    syncedStars: res.syncedStars,
    failedStars: res.failedStars,
    targetGwId: res.targetGwId,
    skipped: res.skipped,
  };
}

export async function deleteExclusiveStarAction(
  starId: string
): Promise<{ ok: boolean }> {
  const actor = await requireAdminActor();
  if (!actor) return { ok: false };

  await prisma.exclusiveStar.delete({
    where: { id: starId },
    select: { id: true },
  });

  revalidateExclusivePaths();
  return { ok: true };
}
