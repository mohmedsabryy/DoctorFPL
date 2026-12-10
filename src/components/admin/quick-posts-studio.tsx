"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Flame,
  Pencil,
  Pin,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  deleteEditorialPostAction,
  pushEditorialTelegramAction,
  saveEditorialPostAction,
} from "@/actions/admin-content";
import { PostPreviewDialog } from "@/components/admin/post-preview-dialog";
import { RichEditorialEditor } from "@/components/admin/rich-editorial-editor";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialDetailItem } from "@/lib/content-types";
import { extractMediaStructureFromHtml } from "@/lib/editorial-split";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AdminEditorBootstrap } from "@/server/services/content";

export function QuickPostsStudio({
  canPublish,
  bootstrap,
  items,
  initialEditId,
  defaultSendTelegram = true,
}: {
  canPublish: boolean;
  bootstrap: AdminEditorBootstrap;
  items: EditorialDetailItem[];
  initialEditId?: string | null;
  defaultSendTelegram?: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.quickPosts;
  const editorCopy = dict.admin.editor;
  const dashCopy = dict.admin.dashboard;
  const newsCopy = dict.news;

  const [isSaving, startSave] = useTransition();
  const [isDeleting, startDelete] = useTransition();
  const [isSendingTg, startTg] = useTransition();

  const initialEditTarget = useMemo(
    () =>
      initialEditId
        ? (items.find((it) => it.id === initialEditId) ?? null)
        : null,
    [initialEditId, items]
  );

  const [editingPost, setEditingPost] = useState<EditorialDetailItem | null>(
    initialEditTarget
  );
  const [editorSessionKey, setEditorSessionKey] = useState<string>(
    initialEditTarget ? `edit-${initialEditTarget.id}` : "new-0"
  );
  const [activeLangTab, setActiveLangTab] = useState<"ar" | "en">("ar");

  const [titleAr, setTitleAr] = useState<string>(
    initialEditTarget?.titleAr ?? ""
  );
  const [bodyAr, setBodyAr] = useState<string>(initialEditTarget?.bodyAr ?? "");
  const [titleEn, setTitleEn] = useState<string>(
    initialEditTarget?.titleEn ?? ""
  );
  const [bodyEn, setBodyEn] = useState<string>(initialEditTarget?.bodyEn ?? "");
  const [enInitialHtml, setEnInitialHtml] = useState<string>(
    initialEditTarget?.bodyEn ?? ""
  );
  const [enSyncTick, setEnSyncTick] = useState<number>(0);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [teamId, setTeamId] = useState<number | null>(
    initialEditTarget?.team?.id ?? null
  );
  const [taggedPlayerIds, setTaggedPlayerIds] = useState<number[]>(
    () => initialEditTarget?.taggedPlayers.map((p) => p.id) ?? []
  );
  const [playerSearch, setPlayerSearch] = useState<string>("");
  const [isPinned, setIsPinned] = useState<boolean>(
    initialEditTarget?.isPinned ?? false
  );
  const [sendTelegram, setSendTelegram] = useState<boolean>(
    initialEditTarget?.telegramNotifiedAt ? false : defaultSendTelegram
  );
  const [deleteTarget, setDeleteTarget] = useState<EditorialDetailItem | null>(
    null
  );

  useEffect(() => {
    if (!initialEditTarget) return;
    setEditingPost(initialEditTarget);
    setTitleAr(initialEditTarget.titleAr ?? "");
    setBodyAr(initialEditTarget.bodyAr ?? "");
    setTitleEn(initialEditTarget.titleEn ?? "");
    setBodyEn(initialEditTarget.bodyEn ?? "");
    setEnInitialHtml(initialEditTarget.bodyEn ?? "");
    setTeamId(initialEditTarget.team?.id ?? null);
    setTaggedPlayerIds(initialEditTarget.taggedPlayers.map((p) => p.id));
    setIsPinned(initialEditTarget.isPinned);
    setSendTelegram(false);
    setEditorSessionKey(`edit-${initialEditTarget.id}`);
  }, [initialEditTarget]);

  const resetComposer = () => {
    setEditingPost(null);
    setTitleAr("");
    setBodyAr("");
    setTitleEn("");
    setBodyEn("");
    setEnInitialHtml("");
    setTeamId(null);
    setTaggedPlayerIds([]);
    setPlayerSearch("");
    setIsPinned(false);
    setSendTelegram(defaultSendTelegram);
    setActiveLangTab("ar");
    setEditorSessionKey(`new-${Date.now()}`);
  };

  const handleLoadForEdit = (item: EditorialDetailItem) => {
    setEditingPost(item);
    setTitleAr(item.titleAr ?? "");
    setBodyAr(item.bodyAr ?? "");
    setTitleEn(item.titleEn ?? "");
    setBodyEn(item.bodyEn ?? "");
    setEnInitialHtml(item.bodyEn ?? "");
    setTeamId(item.team?.id ?? null);
    setTaggedPlayerIds(item.taggedPlayers.map((p) => p.id));
    setPlayerSearch("");
    setIsPinned(item.isPinned);
    setSendTelegram(false);
    setEditorSessionKey(`edit-${item.id}-${item.updatedAt}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const playerById = useMemo(
    () => new Map(bootstrap.players.map((p) => [p.id, p])),
    [bootstrap.players]
  );

  const selectedPlayers = useMemo(
    () =>
      taggedPlayerIds
        .map((pid) => playerById.get(pid))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [taggedPlayerIds, playerById]
  );

  const matchingPlayerPool = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (!q || taggedPlayerIds.length >= 4) return [];
    const chosenSet = new Set(taggedPlayerIds);
    return bootstrap.players
      .filter((p) => {
        if (chosenSet.has(p.id)) return false;
        return (
          p.webName.toLowerCase().includes(q) ||
          (p.webNameAr ?? "").toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
        );
      })
      .slice(0, 6);
  }, [bootstrap.players, playerSearch, taggedPlayerIds]);

  const selectedClub = useMemo(
    () => bootstrap.clubs.find((c) => c.id === teamId) ?? null,
    [bootstrap.clubs, teamId]
  );

  const getEditorBodyState = (html: string) => {
    const plain = html
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .trim();
    const hasMedia = /<img\b|data-player-card=/i.test(html);
    return {
      hasPlain: Boolean(plain),
      hasAny: Boolean(plain || hasMedia),
    };
  };

  const arBodyState = getEditorBodyState(bodyAr);
  const enBodyState = getEditorBodyState(bodyEn);
  const hasArReady = Boolean(
    (titleAr.trim() || arBodyState.hasAny) &&
      (!enBodyState.hasPlain || arBodyState.hasPlain) &&
      (!titleEn.trim() || Boolean(titleAr.trim()))
  );
  const hasEnReady = Boolean(
    (titleEn.trim() || enBodyState.hasAny) &&
      (!arBodyState.hasPlain || enBodyState.hasPlain) &&
      (!titleAr.trim() || Boolean(titleEn.trim()))
  );
  const isEditingPublished = editingPost?.status === "PUBLISHED";
  const isArTab = activeLangTab === "ar";
  const isEnTab = activeLangTab === "en";
  const arStatusLabel = hasArReady
    ? editorCopy.langReadyDot
    : editorCopy.langEmptyDot;
  const enStatusLabel = hasEnReady
    ? editorCopy.langReadyDot
    : editorCopy.langEmptyDot;

  const handleAutoTranslateToEnglish = async () => {
    const plainCheck = bodyAr.replace(/<[^>]+>/g, "").trim();
    const hasMedia = /<img\b|data-player-card=/i.test(bodyAr);
    if (!titleAr.trim() && !plainCheck && !hasMedia) {
      toastError("qp-translate-empty", editorCopy.autoTranslateEmptyError);
      return;
    }

    setIsTranslating(true);
    try {
      const res = await fetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ titleAr, bodyAr }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        titleEn?: string;
        bodyEn?: string;
        message?: string;
      };
      if (!res.ok || !json.ok) {
        toastError(
          "qp-translate-failed",
          json.message || editorCopy.autoTranslateFailedError
        );
        return;
      }
      const nextTitle = json.titleEn ?? "";
      const nextBody = json.bodyEn ?? "";
      setTitleEn(nextTitle);
      setBodyEn(nextBody);
      setEnInitialHtml(nextBody);
      setEnSyncTick((t) => t + 1);
      setActiveLangTab("en");
      toastSuccess("qp-translate-done", editorCopy.autoTranslateDoneToast);
    } catch {
      toastError("qp-translate-failed", editorCopy.autoTranslateFailedError);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleCopyMediaOnlyToEnglish = () => {
    const mediaHtml = extractMediaStructureFromHtml(bodyAr);
    if (!mediaHtml) {
      toastError("qp-copy-media-empty", editorCopy.autoTranslateEmptyError);
      return;
    }
    const merged = bodyEn.trim() ? `${bodyEn}${mediaHtml}` : mediaHtml;
    setBodyEn(merged);
    setEnInitialHtml(merged);
    setEnSyncTick((t) => t + 1);
    setActiveLangTab("en");
    toastSuccess("qp-copy-media-done", editorCopy.copyMediaDoneToast);
  };

  const handleSubmit = (intent: "draft" | "publish") => {
    if (intent === "publish") {
      const arTitle = titleAr.trim();
      const enTitle = titleEn.trim();
      const arHasBody = arBodyState.hasAny;
      const enHasBody = enBodyState.hasAny;
      const arHasPlain = arBodyState.hasPlain;
      const enHasPlain = enBodyState.hasPlain;

      if (
        (!arTitle && !arHasBody) ||
        (enTitle && !arTitle) ||
        (enHasBody && !arHasBody) ||
        (enHasPlain && !arHasPlain)
      ) {
        setActiveLangTab("ar");
        toastError(
          "quick-post-publish-bilingual",
          editorCopy.validationBothLangsQuickPost
        );
        return;
      }
      if (
        (!enTitle && !enHasBody) ||
        (arTitle && !enTitle) ||
        (arHasBody && !enHasBody) ||
        (arHasPlain && !enHasPlain)
      ) {
        setActiveLangTab("en");
        toastError(
          "quick-post-publish-bilingual",
          editorCopy.validationBothLangsQuickPost
        );
        return;
      }
    }

    startSave(async () => {
      const res = await saveEditorialPostAction({
        id: editingPost?.id ?? null,
        kind: "QUICK_POST",
        intent,
        slug: editingPost?.slug ?? null,
        teamId,
        gameweekId: null,
        credibility: null,
        isPinned,
        showFullInFeed: true,
        titleAr,
        bodyAr,
        titleEn,
        bodyEn,
        coverImageUrl: editingPost?.coverImageUrl ?? null,
        taggedPlayerIds,
        sendTelegram: intent === "publish" ? sendTelegram : false,
      });

      if (!res.ok) {
        toastError("quick-post-save-error", res.error);
        return;
      }

      toastSuccess("quick-post-saved", res.message);
      resetComposer();
      router.replace(localePath("ar", "/admin/quick-posts"));
      router.refresh();
    });
  };

  const handleManualTelegramPush = () => {
    if (!editingPost) return;
    startTg(async () => {
      const res = await pushEditorialTelegramAction(editingPost.id);
      if (!res.ok) {
        toastError("quick-post-tg-error", res.error);
        return;
      }
      toastSuccess("quick-post-tg-sent", res.message);
      router.refresh();
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    startDelete(async () => {
      const res = await deleteEditorialPostAction(deleteTarget.id);
      if (!res.ok) {
        toastError("quick-post-delete-error", res.error);
        return;
      }
      toastSuccess("quick-post-deleted", res.message);
      if (editingPost?.id === deleteTarget.id) {
        resetComposer();
      }
      setDeleteTarget(null);
      router.refresh();
    });
  };

  const resolveDisplaySnippet = (item: EditorialDetailItem) =>
    item.titleAr ||
    item.shortTextAr?.slice(0, 90) ||
    item.excerptAr?.slice(0, 90) ||
    item.titleEn ||
    item.shortTextEn?.slice(0, 90) ||
    item.slug;
  const isItemPublished = (item: EditorialDetailItem) =>
    item.status === "PUBLISHED";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Studio Banner */}
      <div className="bg-hero-arena rounded-2xl p-5 text-white md:p-6">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-pitch/18 text-pitch">
            <Zap aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h1 className="font-heading text-2xl font-extrabold text-white md:text-3xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-sm text-white/75">{copy.subtitle}</p>
          </div>
        </div>
      </div>

      {/* Fast Quick-Post Composer */}
      <div className="news-card-shell space-y-4 rounded-2xl p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-lg font-extrabold text-navy">
            {editingPost ? copy.editingHeading : copy.composerHeading}
          </h2>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPreviewOpen(true)}
              className="gap-1.5 rounded-xl text-xs font-extrabold text-navy"
            >
              <Eye aria-hidden="true" className="size-3.5 text-action" />
              <span>{editorCopy.previewAction}</span>
            </Button>

            {editingPost ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetComposer}
                className="gap-1.5 rounded-xl text-xs font-bold"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                <span>{copy.cancelEdit}</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Distinct Separated Language Cards */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => setActiveLangTab("ar")}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 px-2.5 py-2.5 text-center transition-all sm:flex-row sm:justify-between sm:px-4",
              isArTab
                ? "border-navy bg-navy text-white shadow-sm"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
            )}
          >
            <span className="text-xs font-extrabold sm:text-sm">
              {editorCopy.langTabAr}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-micro font-extrabold",
                hasArReady
                  ? isArTab
                    ? "bg-pitch text-navy-deep"
                    : "bg-pitch-soft text-pitch-strong"
                  : isArTab
                    ? "bg-white/15 text-white/75"
                    : "bg-slate-200/80 text-slate-500"
              )}
            >
              {arStatusLabel}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveLangTab("en")}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 px-2.5 py-2.5 text-center transition-all sm:flex-row sm:justify-between sm:px-4",
              isEnTab
                ? "border-navy bg-navy text-white shadow-sm"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
            )}
          >
            <span className="text-xs font-extrabold sm:text-sm">
              {editorCopy.langTabEn}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-micro font-extrabold",
                hasEnReady
                  ? isEnTab
                    ? "bg-pitch text-navy-deep"
                    : "bg-pitch-soft text-pitch-strong"
                  : isEnTab
                    ? "bg-white/15 text-white/75"
                    : "bg-slate-200/80 text-slate-500"
              )}
            >
              {enStatusLabel}
            </span>
          </button>
        </div>

        {/* 1-Click Auto-Translate & Media Sync Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pitch-strong/25 bg-pitch-soft/65 px-3 py-2">
          <button
            type="button"
            disabled={isTranslating}
            onClick={() => void handleAutoTranslateToEnglish()}
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3 py-2 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light disabled:cursor-not-allowed disabled:opacity-60 sm:flex-initial"
          >
            {isTranslating ? (
              <Spinner className="size-3.5" />
            ) : (
              <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            <span>
              {isTranslating
                ? editorCopy.autoTranslating
                : editorCopy.autoTranslateAction}
            </span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={handleCopyMediaOnlyToEnglish}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-chip-gw font-extrabold text-navy transition-colors hover:bg-slate-100 sm:text-xs"
          >
            <Copy aria-hidden="true" className="size-3.5 shrink-0 text-action" />
            <span>{editorCopy.copyMediaOnlyAction}</span>
          </button>
        </div>

        {/* Arabic Composer */}
        <div
          dir="rtl"
          className={cn("space-y-3.5", isArTab ? "block" : "hidden")}
        >
          <div>
            <Label className="text-xs font-bold text-slate-700">
              {copy.titleOptionalAr}
            </Label>
            <Input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder={copy.titlePlaceholderAr}
              className="mt-1.5 h-10 font-bold"
            />
          </div>

          <RichEditorialEditor
            key={`${editorSessionKey}-ar`}
            locale="ar"
            contentDir="rtl"
            initialHtml={editingPost?.bodyAr ?? ""}
            placeholder={copy.bodyPlaceholderAr}
            defaultGameweekId={bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyAr}
          />
        </div>

        {/* Optional English Composer */}
        <div
          dir="ltr"
          className={cn("space-y-3.5", isEnTab ? "block" : "hidden")}
        >
          <div>
            <Label className="text-xs font-bold text-slate-700">
              {copy.titleOptionalEn}
            </Label>
            <Input
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder={editorCopy.titleEnPlaceholder}
              className="mt-1.5 h-10 font-bold"
            />
          </div>

          <RichEditorialEditor
            key={`${editorSessionKey}-en-${enSyncTick}`}
            locale="ar"
            contentDir="ltr"
            initialHtml={enInitialHtml}
            placeholder={copy.bodyPlaceholderEn}
            defaultGameweekId={bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyEn}
          />
        </div>

        {/* Optional Club & Quick FPL Player Tagger */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-4 sm:grid-cols-2">
          <div>
            <Label className="text-xs font-bold text-slate-700">
              {editorCopy.clubLabel}
            </Label>
            <div className="mt-1.5 flex items-center gap-2">
              {selectedClub ? (
                <TeamBadge
                  code={selectedClub.code}
                  shortName={selectedClub.shortName}
                  className="size-7 shrink-0"
                />
              ) : null}
              <select
                aria-label={editorCopy.clubLabel}
                value={teamId ?? ""}
                onChange={(e) =>
                  setTeamId(
                    e.target.value ? Number.parseInt(e.target.value, 10) : null
                  )
                }
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-navy"
              >
                <option value="">{editorCopy.clubNone}</option>
                {bootstrap.clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr ? `${c.nameAr} (${c.shortName})` : c.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <Label className="text-xs font-bold text-slate-700">
              {editorCopy.taggedPlayersLabel}
            </Label>
            {taggedPlayerIds.length < 4 ? (
              <div className="relative mt-1.5">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder={editorCopy.taggedPlayersSearch}
                  className="h-10 ps-9"
                />
                {matchingPlayerPool.length > 0 ? (
                  <div className="mt-1.5 grid grid-cols-1 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-md">
                    {matchingPlayerPool.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setTaggedPlayerIds((prev) =>
                            prev.includes(p.id) || prev.length >= 4
                              ? prev
                              : [...prev, p.id]
                          );
                          setPlayerSearch("");
                        }}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 text-start transition-colors hover:border-action hover:bg-sky-soft/40"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <PlayerImage
                            code={p.code}
                            alt=""
                            size={40}
                            className="size-6.5 shrink-0 rounded-md bg-slate-50 object-cover"
                          />
                          <span
                            dir="ltr"
                            className="truncate text-xs font-extrabold text-navy"
                          >
                            {p.webName}
                          </span>
                        </div>
                        <TeamBadge
                          code={p.teamCode}
                          shortName={p.teamShort}
                          className="size-4 shrink-0"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {selectedPlayers.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {selectedPlayers.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1 ps-1.5 pe-2.5 text-xs font-bold text-navy"
              >
                <PlayerImage
                  code={p.code}
                  alt=""
                  size={40}
                  className="size-6.5 rounded-lg bg-white object-cover"
                />
                <span dir="ltr" className="font-extrabold">
                  {p.webName}
                </span>
                <button
                  type="button"
                  aria-label={format(editorCopy.removePlayerTag, {
                    name: p.webName,
                  })}
                  onClick={() =>
                    setTaggedPlayerIds((prev) =>
                      prev.filter((id) => id !== p.id)
                    )
                  }
                  className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {/* Pin + Telegram + Action Buttons */}
        <div className="flex flex-col gap-3 border-t border-slate-200/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="size-4 accent-navy"
              />
              <Pin aria-hidden="true" className="size-4 text-gold-strong" />
              <span className="text-xs font-bold text-navy">
                {editorCopy.pinnedLabel}
              </span>
            </label>

            {canPublish ? (
              editingPost?.telegramNotifiedAt ? (
                <span className="text-xs font-semibold text-pitch-strong">
                  {format(editorCopy.telegramAlreadySent, { time: "" })}{" "}
                  <LocalTime
                    iso={editingPost.telegramNotifiedAt}
                    locale="ar"
                    variant="datetime"
                  />
                </span>
              ) : isEditingPublished && editingPost ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSendingTg}
                  onClick={handleManualTelegramPush}
                  className="gap-1.5 rounded-xl text-xs font-extrabold"
                >
                  {isSendingTg ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Send aria-hidden="true" className="size-3.5 text-action" />
                  )}
                  <span>{editorCopy.sendTelegramNow}</span>
                </Button>
              ) : (
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={sendTelegram}
                    onChange={(e) => setSendTelegram(e.target.checked)}
                    className="size-4 accent-navy"
                  />
                  <span className="text-xs font-bold text-navy">
                    {editorCopy.sendTelegramLabel}
                  </span>
                </label>
              )
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => handleSubmit("draft")}
              className="gap-1.5 rounded-xl font-bold"
            >
              <Save aria-hidden="true" className="size-4" />
              <span>
                {isEditingPublished
                  ? editorCopy.unpublishToDraft
                  : editorCopy.saveDraft}
              </span>
            </Button>

            {canPublish ? (
              <Button
                type="button"
                variant="pitch"
                disabled={isSaving}
                onClick={() => handleSubmit("publish")}
                className="gap-1.5 rounded-xl font-extrabold"
              >
                {isSaving ? (
                  <Spinner className="size-4" />
                ) : (
                  <CheckCircle2 aria-hidden="true" className="size-4" />
                )}
                <span>
                  {isEditingPublished
                    ? copy.updateQuickAction
                    : copy.publishQuickAction}
                </span>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Recent Quick Posts List */}
      <div className="news-card-shell overflow-hidden rounded-2xl">
        <div className="border-b border-slate-200 bg-slate-50/75 px-4 py-3.5 sm:px-5">
          <h2 className="font-heading text-base font-extrabold text-navy">
            {copy.recentHeading}
          </h2>
        </div>

        {items.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {copy.emptyQuickPosts}
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80">
            {items.map((item) => {
              const snippet = resolveDisplaySnippet(item);
              const published = isItemPublished(item);
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/65 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-chip-gw font-extrabold",
                          published
                            ? "bg-pitch-soft text-pitch-strong"
                            : "bg-slate-100 text-slate-700"
                        )}
                      >
                        {published
                          ? dashCopy.statusPublished
                          : dashCopy.statusDraft}
                      </span>

                      {item.isPinned ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-gold-soft px-1.5 py-0.5 text-chip-gw font-extrabold text-gold-strong">
                          <Pin aria-hidden="true" className="size-3" />
                          {newsCopy.pinnedBadge}
                        </span>
                      ) : null}

                      <LocalTime
                        iso={item.updatedAt}
                        locale="ar"
                        variant="datetime"
                      />

                      <span className="inline-flex items-center gap-1 font-bold tabular-nums text-navy">
                        <Flame
                          aria-hidden="true"
                          className="size-3.5 text-gold-strong"
                        />
                        {item.reactions.total}
                      </span>
                    </div>

                    <p className="mt-1 line-clamp-2 text-sm font-bold text-navy">
                      {snippet}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleLoadForEdit(item)}
                      className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                      <span>{dashCopy.editAction}</span>
                    </Button>

                    {published ? (
                      <Button
                        asChild
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1 rounded-lg px-2 text-xs text-action"
                      >
                        <Link
                          href={`${localePath("ar", "/news")}#${item.slug}`}
                          target="_blank"
                        >
                          <ExternalLink
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{dashCopy.viewAction}</span>
                        </Link>
                      </Button>
                    ) : null}

                    {canPublish ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={dashCopy.deleteAction}
                        onClick={() => setDeleteTarget(item)}
                        className="h-8 rounded-lg px-2 text-danger hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PostPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        kind="QUICK_POST"
        showFullInFeed={true}
        gameweekId={null}
        team={selectedClub}
        coverImageUrl={editingPost?.coverImageUrl ?? null}
        titleAr={titleAr}
        bodyAr={bodyAr}
        titleEn={titleEn}
        bodyEn={bodyEn}
        players={bootstrap.players}
        taggedPlayerIds={taggedPlayerIds}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="grid-cols-1 overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dashCopy.deleteConfirmTitle}</DialogTitle>
            <DialogDescription>
              {format(dashCopy.deleteConfirmBody, {
                title: deleteTarget ? resolveDisplaySnippet(deleteTarget) : "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              {dict.common.cancel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {dashCopy.deleteConfirmButton}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
