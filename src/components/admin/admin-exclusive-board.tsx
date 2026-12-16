"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteExclusiveStarAction,
  saveExclusiveStarAction,
  syncAllExclusiveStarsAction,
  syncSingleExclusiveStarAction,
  toggleExclusiveActiveAction,
  toggleExclusivePrivacyShieldAction,
} from "@/actions/admin-exclusive-teams";
import {
  ExclusiveAvatarSvg,
  ExclusiveStarAvatar,
} from "@/components/exclusive/exclusive-avatar";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  EXCLUSIVE_AVATAR_PRESETS,
  resolveExclusiveAvatarKey,
} from "@/lib/exclusive-avatars";
import {
  EXCLUSIVE_CATEGORIES,
  slugFromCategory,
  type AdminExclusiveStarRow,
  type ExclusiveCategoryCounts,
  type ExclusiveCategoryKey,
} from "@/lib/exclusive-teams-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const ALL_FILTER = "ALL" as const;

type ClubOption = {
  id: number;
  code: number;
  name: string;
  nameAr: string | null;
  shortName: string;
};

type FormState = {
  id?: string;
  fplIdInput: string;
  category: ExclusiveCategoryKey;
  nameAr: string;
  nameEn: string;
  bioAr: string;
  bioEn: string;
  photoUrl: string;
  avatarKey: string;
  clubCode: string;
  clubLabelAr: string;
  clubLabelEn: string;
  allTimeRank: string;
  sortOrder: string;
  privacyShield: boolean;
  active: boolean;
};

function makeEmptyForm(category: ExclusiveCategoryKey = "FOOTBALLERS"): FormState {
  return {
    fplIdInput: "",
    category,
    nameAr: "",
    nameEn: "",
    bioAr: "",
    bioEn: "",
    photoUrl: "",
    avatarKey: "",
    clubCode: "",
    clubLabelAr: "",
    clubLabelEn: "",
    allTimeRank: "",
    sortOrder: "0",
    privacyShield: category === "FOOTBALLERS",
    active: true,
  };
}

function rowToForm(row: AdminExclusiveStarRow): FormState {
  return {
    id: row.id,
    fplIdInput: "",
    category: row.category,
    nameAr: row.nameAr,
    nameEn: row.nameEn,
    bioAr: row.bioAr ?? "",
    bioEn: row.bioEn ?? "",
    photoUrl: row.photoUrl ?? "",
    avatarKey: row.avatarKey ?? "",
    clubCode: row.clubCode ? String(row.clubCode) : "",
    clubLabelAr: row.clubLabelAr ?? "",
    clubLabelEn: row.clubLabelEn ?? "",
    allTimeRank: row.allTimeRank ? String(row.allTimeRank) : "",
    sortOrder: String(row.sortOrder ?? 0),
    privacyShield: row.privacyShield,
    active: row.active,
  };
}

export function AdminExclusiveBoard({
  initialStars,
  clubs,
  initialCounts,
  isAdmin,
}: {
  initialStars: AdminExclusiveStarRow[];
  clubs: ClubOption[];
  initialCounts: ExclusiveCategoryCounts;
  isAdmin: boolean;
}) {
  const dict = getDictionary("ar");
  const copy = dict.admin.exclusive;
  const exCopy = dict.exclusiveTeams;

  const [stars, setStars] = useState<AdminExclusiveStarRow[]>(initialStars);
  const [filterCat, setFilterCat] = useState<ExclusiveCategoryKey | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => makeEmptyForm("FOOTBALLERS"));
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminExclusiveStarRow | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [syncingStarId, setSyncingStarId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryLabels: Record<ExclusiveCategoryKey, string> = useMemo(
    () => ({
      FOOTBALLERS: exCopy.categories.footballers,
      ALL_TIME: exCopy.categories.allTime,
      ARAB_CREATORS: exCopy.categories.arabCreators,
      FPL_CREATORS: exCopy.categories.fplCreators,
    }),
    [exCopy.categories]
  );

  const counts = useMemo<ExclusiveCategoryCounts>(() => {
    const map: ExclusiveCategoryCounts = {
      FOOTBALLERS: 0,
      ALL_TIME: 0,
      ARAB_CREATORS: 0,
      FPL_CREATORS: 0,
    };
    for (const s of stars) {
      map[s.category] = (map[s.category] ?? 0) + 1;
    }
    return map;
  }, [stars]);

  const filteredStars = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stars.filter((s) => {
      if (filterCat !== "ALL" && s.category !== filterCat) return false;
      if (!q) return true;
      return (
        s.nameAr.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        (s.bioAr?.toLowerCase().includes(q) ?? false) ||
        (s.bioEn?.toLowerCase().includes(q) ?? false) ||
        (s.clubLabelAr?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [stars, filterCat, search]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-navy/10 text-navy">
          <Lock aria-hidden="true" className="size-6" />
        </div>
        <h1 className="text-lg font-extrabold text-navy-deep">
          {copy.adminOnlyTitle}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{copy.adminOnlyDesc}</p>
      </div>
    );
  }

  const openCreateModal = () => {
    const defaultCat: ExclusiveCategoryKey =
      filterCat === "ALL" ? "FOOTBALLERS" : filterCat;
    setForm(makeEmptyForm(defaultCat));
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (row: AdminExclusiveStarRow) => {
    setForm(rowToForm(row));
    setFormError(null);
    setFormOpen(true);
  };

  const mapSaveError = (code: string): string => {
    switch (code) {
      case "missing_name":
        return copy.errors.missingName;
      case "missing_fpl_id":
        return copy.errors.missingFplId;
      case "invalid_fpl_id":
        return copy.errors.invalidFplId;
      case "fpl_id_not_found":
        return copy.errors.fplIdNotFound;
      case "fpl_unavailable":
        return copy.errors.fplUnavailable;
      case "duplicate_fpl_id":
        return copy.errors.duplicateFplId;
      case "invalid_rank":
        return copy.errors.invalidRank;
      default:
        return copy.errors.generic;
    }
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "avatars");
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok: boolean;
        media?: { url: string };
      };
      if (!res.ok || !json.ok || !json.media?.url) {
        toastError("exclusive-upload-err", copy.errors.uploadFailed);
        return;
      }
      setForm((prev) => ({ ...prev, photoUrl: json.media!.url }));
      toastSuccess("exclusive-upload-ok", copy.photoUploaded);
    } catch {
      toastError("exclusive-upload-err", copy.errors.uploadFailed);
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAutoTranslate = async () => {
    const srcText = [form.nameAr.trim(), form.bioAr.trim(), form.clubLabelAr.trim()]
      .filter(Boolean)
      .join("\n");
    if (!srcText) return;
    setTranslating(true);
    try {
      const res = await fetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plainTextAr: srcText,
        }),
      });
      const json = (await res.json()) as { ok: boolean; textEn?: string };
      if (res.ok && json.ok && json.textEn) {
        const lines = json.textEn
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        let idx = 0;
        const nextNameEn = form.nameAr.trim() ? (lines[idx++] ?? form.nameEn) : form.nameEn;
        const nextBioEn = form.bioAr.trim() ? (lines[idx++] ?? form.bioEn) : form.bioEn;
        const nextClubEn = form.clubLabelAr.trim()
          ? (lines[idx++] ?? form.clubLabelEn)
          : form.clubLabelEn;
        setForm((prev) => ({
          ...prev,
          nameEn: nextNameEn,
          bioEn: nextBioEn,
          clubLabelEn: nextClubEn,
        }));
        toastSuccess("exclusive-translate-ok", copy.translatedOk);
      } else {
        toastError("exclusive-translate-err", copy.errors.translateFailed);
      }
    } catch {
      toastError("exclusive-translate-err", copy.errors.translateFailed);
    } finally {
      setTranslating(false);
    }
  };

  const submitForm = (keepOpenForNext: boolean) => {
    setFormError(null);
    startTransition(async () => {
      const result = await saveExclusiveStarAction({
        id: form.id,
        fplIdInput: form.fplIdInput,
        category: form.category,
        nameAr: form.nameAr,
        nameEn: form.nameEn,
        bioAr: form.bioAr || null,
        bioEn: form.bioEn || null,
        photoUrl: form.photoUrl || null,
        avatarKey: form.avatarKey || null,
        clubCode: form.clubCode ? Number(form.clubCode) : null,
        clubLabelAr: form.clubLabelAr || null,
        clubLabelEn: form.clubLabelEn || null,
        allTimeRank: form.allTimeRank ? Number(form.allTimeRank) : null,
        sortOrder: form.sortOrder ? Number(form.sortOrder) : 0,
        privacyShield: form.privacyShield,
        active: form.active,
      });

      if (!result.ok) {
        setFormError(mapSaveError(result.errorCode));
        return;
      }

      setStars((prev) => {
        const exists = prev.some((s) => s.id === result.star.id);
        if (exists) {
          return prev.map((s) => (s.id === result.star.id ? result.star : s));
        }
        return [result.star, ...prev];
      });

      toastSuccess(
        "exclusive-save-ok",
        result.syncedGwsCount > 0
          ? format(copy.savedWithSync, { count: result.syncedGwsCount })
          : copy.savedOk
      );

      if (keepOpenForNext && !form.id) {
        const nextRank =
          form.category === "ALL_TIME" && form.allTimeRank
            ? String(Math.min(25, Number(form.allTimeRank) + 1))
            : "";
        setForm({
          ...makeEmptyForm(form.category),
          allTimeRank: nextRank,
        });
      } else {
        setFormOpen(false);
      }
    });
  };

  const handleToggleShield = (row: AdminExclusiveStarRow) => {
    const next = !row.privacyShield;
    setStars((prev) =>
      prev.map((s) => (s.id === row.id ? { ...s, privacyShield: next } : s))
    );
    startTransition(async () => {
      const res = await toggleExclusivePrivacyShieldAction(row.id, next);
      if (!res.ok) {
        setStars((prev) =>
          prev.map((s) =>
            s.id === row.id ? { ...s, privacyShield: !next } : s
          )
        );
        toastError("exclusive-shield-err", copy.errors.generic);
        return;
      }
      toastSuccess(
        "exclusive-shield-ok",
        next ? copy.shieldEnabledToast : copy.shieldDisabledToast
      );
    });
  };

  const handleToggleActive = (row: AdminExclusiveStarRow) => {
    const next = !row.active;
    setStars((prev) =>
      prev.map((s) => (s.id === row.id ? { ...s, active: next } : s))
    );
    startTransition(async () => {
      const res = await toggleExclusiveActiveAction(row.id, next);
      if (!res.ok) {
        setStars((prev) =>
          prev.map((s) => (s.id === row.id ? { ...s, active: !next } : s))
        );
        toastError("exclusive-active-err", copy.errors.generic);
      }
    });
  };

  const handleSyncSingle = async (row: AdminExclusiveStarRow) => {
    setSyncingStarId(row.id);
    try {
      const res = await syncSingleExclusiveStarAction(row.id, false);
      if (!res.ok) {
        toastError("exclusive-sync-err", copy.errors.syncFailed);
        return;
      }
      setStars((prev) =>
        prev.map((s) =>
          s.id === row.id
            ? {
                ...s,
                lastSyncedGw: res.latestGwId ?? s.lastSyncedGw,
                lastSyncedAt: new Date().toISOString(),
                syncError: null,
                syncedGwCount: Math.max(s.syncedGwCount, res.syncedGwsCount),
              }
            : s
        )
      );
      toastSuccess(
        "exclusive-sync-ok",
        res.latestGwId
          ? format(copy.syncedSingleOk, { gw: res.latestGwId })
          : copy.savedOk
      );
    } finally {
      setSyncingStarId(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await syncAllExclusiveStarsAction();
      if (res.skipped) {
        toastError("exclusive-sync-all-skip", copy.syncAllBusy);
        return;
      }
      toastSuccess(
        "exclusive-sync-all-ok",
        format(copy.syncAllDone, {
          synced: res.syncedStars,
          total: res.totalStars,
        })
      );
      window.location.reload();
    } finally {
      setSyncingAll(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const targetId = deleteTarget.id;
    startTransition(async () => {
      const res = await deleteExclusiveStarAction(targetId);
      if (!res.ok) {
        toastError("exclusive-del-err", copy.errors.generic);
        return;
      }
      setStars((prev) => prev.filter((s) => s.id !== targetId));
      setDeleteTarget(null);
      toastSuccess("exclusive-del-ok", copy.deletedOk);
    });
  };

  const previewAvatarKey = resolveExclusiveAvatarKey(
    form.nameEn || form.nameAr || "preview",
    form.avatarKey || null
  );

  const totalCount =
    initialCounts.FOOTBALLERS +
    initialCounts.ALL_TIME +
    initialCounts.ARAB_CREATORS +
    initialCounts.FPL_CREATORS;

  const isFilterAll = filterCat === ALL_FILTER;
  const isFormAllTime = form.category === "ALL_TIME";
  const isFormFootballers = form.category === "FOOTBALLERS";

  return (
    <div className="space-y-5">
      {/* Executive Header Banner */}
      <div className="bg-hero-arena rounded-2xl px-5 py-5 text-white shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-2.5 py-0.5 text-micro font-extrabold text-gold ring-1 ring-gold/35">
                <ShieldCheck aria-hidden="true" className="size-3.5" />
                {copy.zeroLeakBadge}
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-micro font-bold text-white/85 tabular-nums">
                {format(copy.totalStarsCount, {
                  count: stars.length || totalCount,
                })}
              </span>
            </div>
            <h1 className="mt-2 font-heading text-xl font-black text-white sm:text-2xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-xs text-white/75 sm:text-sm">
              {copy.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingAll || stars.length === 0}
              onClick={handleSyncAll}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-bold text-white transition-colors hover:bg-white/18 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {syncingAll ? (
                <Spinner className="size-3.5" />
              ) : (
                <RefreshCw aria-hidden="true" className="size-3.5 text-pitch" />
              )}
              <span>{copy.syncAllBtn}</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold text-navy-deep"
            >
              <Plus aria-hidden="true" className="size-4" />
              <span>{copy.addNewBtn}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Category Filter Tabs + Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterCat(ALL_FILTER)}
            className={cn(
              "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors",
              isFilterAll
                ? "bg-navy text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy"
            )}
          >
            <span>{copy.filterAll}</span>
            <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-micro tabular-nums">
              {stars.length}
            </span>
          </button>

          {EXCLUSIVE_CATEGORIES.map((cat) => {
            const active = filterCat === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setFilterCat(cat.key)}
                className={cn(
                  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors",
                  active
                    ? "bg-navy text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy"
                )}
              >
                <span>{categoryLabels[cat.key]}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-micro tabular-nums",
                    active ? "bg-white/15 text-white" : "bg-white text-slate-600"
                  )}
                >
                  {counts[cat.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={copy.searchPlaceholder}
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 ps-9 pe-3 text-xs font-medium text-navy-deep placeholder:text-slate-400 focus:border-navy focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Stars Directory Grid */}
      {filteredStars.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-sm font-extrabold text-navy-deep">
            {copy.emptyTitle}
          </p>
          <p className="mt-1 text-xs text-slate-500">{copy.emptySubtitle}</p>
          <button
            type="button"
            onClick={openCreateModal}
            className="btn-tactile-pitch mt-4 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold text-navy-deep"
          >
            <Plus aria-hidden="true" className="size-4" />
            <span>{copy.addNewBtn}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredStars.map((row) => {
            const publicHref = localePath(
              "ar",
              `/exclusive-teams/${slugFromCategory(row.category)}/${row.slug}`
            );
            const isSyncingThis = syncingStarId === row.id;

            return (
              <div
                key={row.id}
                className={cn(
                  "flex flex-col justify-between gap-3 rounded-2xl border bg-white p-4 shadow-xs transition-all",
                  row.active
                    ? "border-slate-200/90"
                    : "border-slate-200/70 bg-slate-50/80 opacity-75"
                )}
              >
                <div className="flex items-start gap-3">
                  <ExclusiveStarAvatar
                    photoUrl={row.photoUrl}
                    avatarKey={row.resolvedAvatarKey}
                    alt={row.nameAr}
                    className="size-14 shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-navy/8 px-2 py-0.5 text-chip-gw font-bold text-navy">
                        {categoryLabels[row.category]}
                      </span>
                      {row.allTimeRank ? (
                        <span
                          dir="ltr"
                          className="rounded-md bg-gold/20 px-1.5 py-0.5 font-heading text-chip-gw font-black text-navy-deep"
                        >
                          {`#${row.allTimeRank}`}
                        </span>
                      ) : null}
                      {!row.active ? (
                        <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-chip-gw font-bold text-slate-600">
                          {copy.hiddenBadge}
                        </span>
                      ) : null}
                    </div>

                    <h2 className="mt-1 truncate text-sm font-extrabold text-navy-deep">
                      {row.nameAr}
                    </h2>
                    {row.nameEn !== row.nameAr ? (
                      <p dir="ltr" className="truncate text-start text-micro font-medium text-slate-500">
                        {row.nameEn}
                      </p>
                    ) : null}
                    {row.bioAr ? (
                      <p className="mt-0.5 line-clamp-1 text-micro text-slate-600">
                        {row.bioAr}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Security + Sync Metadata Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-micro">
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 font-mono font-bold text-navy"
                  >
                    <Lock aria-hidden="true" className="size-3 text-pitch-strong" />
                    <span>{row.maskedFplId}</span>
                  </span>

                  <span className="font-bold text-slate-600 tabular-nums">
                    {row.lastSyncedGw
                      ? format(copy.syncedGwSummary, {
                          gw: row.lastSyncedGw,
                          count: row.syncedGwCount,
                        })
                      : copy.notSyncedYet}
                  </span>
                </div>

                {/* Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => handleToggleShield(row)}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-micro font-extrabold transition-colors",
                      row.privacyShield
                        ? "border-pitch-strong/30 bg-pitch/12 text-pitch-strong hover:bg-pitch/20"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {row.privacyShield ? (
                      <ShieldCheck aria-hidden="true" className="size-3.5" />
                    ) : (
                      <ShieldOff aria-hidden="true" className="size-3.5" />
                    )}
                    <span>
                      {row.privacyShield ? copy.shieldOn : copy.shieldOff}
                    </span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isSyncingThis}
                      onClick={() => handleSyncSingle(row)}
                      title={copy.syncNowBtn}
                      aria-label={copy.syncNowBtn}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy transition-colors hover:border-pitch-strong hover:text-pitch-strong disabled:opacity-50"
                    >
                      {isSyncingThis ? (
                        <Spinner className="size-3.5" />
                      ) : (
                        <RefreshCw aria-hidden="true" className="size-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(row)}
                      title={row.active ? copy.hideBtn : copy.showBtn}
                      aria-label={row.active ? copy.hideBtn : copy.showBtn}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-navy"
                    >
                      {row.active ? (
                        <Eye aria-hidden="true" className="size-3.5" />
                      ) : (
                        <EyeOff aria-hidden="true" className="size-3.5" />
                      )}
                    </button>

                    <Link
                      href={publicHref}
                      target="_blank"
                      title={copy.viewPublicBtn}
                      aria-label={copy.viewPublicBtn}
                      className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-navy"
                    >
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                    </Link>

                    <button
                      type="button"
                      onClick={() => openEditModal(row)}
                      title={copy.editBtn}
                      aria-label={copy.editBtn}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy transition-colors hover:bg-navy hover:text-white"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(row)}
                      title={copy.deleteBtn}
                      aria-label={copy.deleteBtn}
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-white text-danger transition-colors hover:bg-danger hover:text-white"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Exclusive Star Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent
          dir="rtl"
          className="grid-cols-1 gap-4 overflow-x-hidden overflow-y-auto p-5 sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {form.id ? copy.editModalTitle : copy.createModalTitle}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {copy.modalSubtitle}
            </DialogDescription>
          </DialogHeader>

          {formError ? (
            <div className="rounded-xl border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-xs font-bold text-danger">
              {formError}
            </div>
          ) : null}

          <div className="space-y-4">
            {/* 1. Category Selector */}
            <div>
              <label className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.fields.category}
              </label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {EXCLUSIVE_CATEGORIES.map((cat) => {
                  const selected = form.category === cat.key;
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          category: cat.key,
                          privacyShield: prev.id
                            ? prev.privacyShield
                            : cat.defaultPrivacyShield,
                        }))
                      }
                      className={cn(
                        "cursor-pointer rounded-xl border px-2.5 py-2 text-center text-xs font-extrabold transition-all",
                        selected
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-navy/35 hover:bg-white"
                      )}
                    >
                      {categoryLabels[cat.key]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Secret FPL Manager ID Input */}
            <div className="rounded-xl border border-navy/15 bg-navy/4 p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-extrabold text-navy-deep">
                  <Lock aria-hidden="true" className="size-3.5 text-pitch-strong" />
                  <span>{copy.fields.fplId}</span>
                </label>
                <span className="text-micro font-bold text-pitch-strong">
                  {copy.fields.fplIdSecretBadge}
                </span>
              </div>
              <input
                type="text"
                dir="ltr"
                value={form.fplIdInput}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, fplIdInput: e.target.value }))
                }
                placeholder={
                  form.id
                    ? copy.fields.fplIdEditPlaceholder
                    : copy.fields.fplIdPlaceholder
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start font-mono text-sm font-bold text-navy-deep placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-slate-400 focus:border-navy focus:outline-none"
              />
              <p className="mt-1 text-micro text-slate-500">
                {copy.fields.fplIdHelp}
              </p>
            </div>

            {/* 3. Names & Bios (AR + EN + 1-Click Translate) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-navy-deep">
                  {copy.fields.identitySection}
                </span>
                <button
                  type="button"
                  disabled={translating || !form.nameAr.trim()}
                  onClick={handleAutoTranslate}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-navy/20 bg-white px-2.5 text-micro font-extrabold text-navy transition-colors hover:bg-navy/5 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {translating ? (
                    <Spinner className="size-3" />
                  ) : (
                    <Sparkles aria-hidden="true" className="size-3 text-pitch-strong" />
                  )}
                  <span>{copy.autoTranslateBtn}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.nameAr}
                  </label>
                  <input
                    type="text"
                    value={form.nameAr}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, nameAr: e.target.value }))
                    }
                    placeholder={copy.fields.nameArPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.nameEn}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.nameEn}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, nameEn: e.target.value }))
                    }
                    placeholder={copy.fields.nameEnPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start text-sm font-semibold text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.bioAr}
                  </label>
                  <input
                    type="text"
                    value={form.bioAr}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, bioAr: e.target.value }))
                    }
                    placeholder={copy.fields.bioArPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.bioEn}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.bioEn}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, bioEn: e.target.value }))
                    }
                    placeholder={copy.fields.bioEnPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start text-xs font-medium text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 4. Conditional Category Details (All-Time Rank OR Footballer Club) */}
            {isFormAllTime ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.allTimeRank}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    dir="ltr"
                    value={form.allTimeRank}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        allTimeRank: e.target.value,
                      }))
                    }
                    placeholder={copy.fields.allTimeRankPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start text-sm font-bold text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.sortOrder}
                  </label>
                  <input
                    type="number"
                    min={0}
                    dir="ltr"
                    value={form.sortOrder}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        sortOrder: e.target.value,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start text-sm font-bold text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
              </div>
            ) : null}

            {isFormFootballers ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.plClub}
                  </label>
                  <div className="flex items-center gap-2">
                    {form.clubCode ? (
                      <TeamBadge
                        code={Number(form.clubCode)}
                        shortName=""
                        className="size-7 shrink-0"
                      />
                    ) : null}
                    <select
                      value={form.clubCode}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          clubCode: e.target.value,
                        }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-navy-deep focus:border-navy focus:outline-none"
                    >
                      <option value="">{copy.fields.noPlClub}</option>
                      {clubs.map((c) => (
                        <option key={c.code} value={String(c.code)}>
                          {c.nameAr ? `${c.nameAr} (${c.shortName})` : c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.customClubAr}
                  </label>
                  <input
                    type="text"
                    value={form.clubLabelAr}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        clubLabelAr: e.target.value,
                      }))
                    }
                    placeholder={copy.fields.customClubArPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.fields.customClubEn}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.clubLabelEn}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        clubLabelEn: e.target.value,
                      }))
                    }
                    placeholder={copy.fields.customClubEnPlaceholder}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-start text-xs font-medium text-navy-deep focus:border-navy focus:outline-none"
                  />
                </div>
              </div>
            ) : null}

            {/* 5. Photo Upload (Cloudflare R2) + Bespoke Varied Avatar Picker */}
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <ExclusiveStarAvatar
                    photoUrl={form.photoUrl || null}
                    avatarKey={previewAvatarKey}
                    alt={form.nameAr || copy.fields.photoSection}
                    className="size-14 shrink-0 shadow-xs"
                  />
                  <div>
                    <p className="text-xs font-extrabold text-navy-deep">
                      {copy.fields.photoSection}
                    </p>
                    <p className="text-micro text-slate-500">
                      {copy.fields.photoHelp}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/avif"
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-navy/20 bg-white px-3 text-xs font-extrabold text-navy transition-colors hover:bg-navy hover:text-white disabled:opacity-50"
                  >
                    {uploadingPhoto ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <Upload aria-hidden="true" className="size-3.5" />
                    )}
                    <span>{copy.uploadPhotoBtn}</span>
                  </button>

                  {form.photoUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, photoUrl: "" }))
                      }
                      aria-label={copy.removePhotoBtn}
                      className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-danger/25 bg-white text-danger hover:bg-danger hover:text-white"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Varied Avatar Picker (Shown cleanly when no photo uploaded) */}
              {!form.photoUrl ? (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-micro font-bold text-slate-600">
                      {copy.fields.avatarPickerLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, avatarKey: "" }))
                      }
                      className={cn(
                        "cursor-pointer rounded-lg px-2 py-0.5 text-micro font-bold transition-colors",
                        !form.avatarKey
                          ? "bg-navy text-white"
                          : "bg-white text-slate-600 hover:bg-slate-200"
                      )}
                    >
                      {copy.fields.avatarAutoBtn}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                    {EXCLUSIVE_AVATAR_PRESETS.map((preset) => {
                      const picked = form.avatarKey === preset.key;
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              avatarKey: preset.key,
                            }))
                          }
                          aria-label={preset.key}
                          className={cn(
                            "relative aspect-square cursor-pointer overflow-hidden rounded-xl transition-transform hover:scale-105",
                            picked
                              ? "ring-2 ring-pitch-strong ring-offset-1"
                              : "ring-1 ring-slate-200"
                          )}
                        >
                          <ExclusiveAvatarSvg avatarKey={preset.key} />
                          {picked ? (
                            <span className="absolute end-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-pitch text-navy-deep">
                              <Check className="size-2.5" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {/* 6. Privacy Shield & Active Toggles */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    privacyShield: !prev.privacyShield,
                  }))
                }
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-start transition-colors",
                  form.privacyShield
                    ? "border-pitch-strong/35 bg-pitch/10"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <div className="flex items-start gap-2">
                  <Shield
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      form.privacyShield ? "text-pitch-strong" : "text-slate-400"
                    )}
                  />
                  <div>
                    <p className="text-xs font-extrabold text-navy-deep">
                      {copy.fields.privacyShield}
                    </p>
                    <p className="text-micro text-slate-500">
                      {copy.fields.privacyShieldHelp}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-micro font-extrabold",
                    form.privacyShield
                      ? "bg-pitch-strong text-white"
                      : "bg-slate-200 text-slate-600"
                  )}
                >
                  {form.privacyShield ? copy.toggleOn : copy.toggleOff}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({ ...prev, active: !prev.active }))
                }
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-start transition-colors",
                  form.active
                    ? "border-navy/25 bg-navy/5"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                )}
              >
                <div className="flex items-start gap-2">
                  {form.active ? (
                    <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy" />
                  ) : (
                    <EyeOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-400" />
                  )}
                  <div>
                    <p className="text-xs font-extrabold text-navy-deep">
                      {copy.fields.activeLabel}
                    </p>
                    <p className="text-micro text-slate-500">
                      {copy.fields.activeHelp}
                    </p>
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-micro font-extrabold",
                    form.active
                      ? "bg-navy text-white"
                      : "bg-slate-200 text-slate-600"
                  )}
                >
                  {form.active ? copy.toggleOn : copy.toggleOff}
                </span>
              </button>
            </div>
          </div>

          {/* Modal Footer Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setFormOpen(false)}
              className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              {dict.common.cancel}
            </button>

            {!form.id ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => submitForm(true)}
                className="btn-tactile-navy inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {isPending ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                <span>{copy.saveAndAddNextBtn}</span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={isPending}
              onClick={() => submitForm(false)}
              className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-5 text-xs font-extrabold text-navy-deep disabled:opacity-50"
            >
              {isPending ? <Spinner className="size-3.5" /> : <Check className="size-3.5" />}
              <span>{form.id ? copy.saveChangesBtn : copy.saveAndSyncBtn}</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="grid-cols-1 gap-4 overflow-x-hidden p-5 sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {copy.deleteConfirmTitle}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              {deleteTarget
                ? format(copy.deleteConfirmBody, { name: deleteTarget.nameAr })
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setDeleteTarget(null)}
              className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              {dict.common.cancel}
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={handleConfirmDelete}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-danger px-4 text-xs font-extrabold text-white hover:opacity-90 disabled:opacity-50"
            >
              {isPending ? <Spinner className="size-3.5" /> : <Trash2 className="size-3.5" />}
              <span>{copy.deleteBtn}</span>
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
