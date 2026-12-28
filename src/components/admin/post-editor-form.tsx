"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Crop,
  ExternalLink,
  Eye,
  History,
  ImagePlus,
  Newspaper,
  Pin,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { CoverCropDialog } from "@/components/admin/cover-crop-dialog";
import { PostPreviewDialog } from "@/components/admin/post-preview-dialog";
import { RichEditorialEditor } from "@/components/admin/rich-editorial-editor";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialDetailItem, EditorialKind } from "@/lib/content-types";
import { extractMediaStructureFromHtml } from "@/lib/editorial-split";
import { formatEditorialTelegramMessage } from "@/lib/telegram-formatters";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AdminEditorBootstrap } from "@/server/services/content";

type StudioMode = "ARTICLE" | "QUICK_POST";

type SavedLocalDraft = {
  mode: StudioMode;
  teamId: number | null;
  gameweekId: number | null;
  isPinned: boolean;
  showFullInFeed: boolean;
  coverImageUrl: string | null;
  titleAr: string;
  bodyAr: string;
  titleEn: string;
  bodyEn: string;
  taggedPlayerIds: number[];
  savedAt: number;
};

/**
 * Streamlined Admin Studio Editor:
 * - Clean 2-mode switcher: Article vs Quick Post
 * - Side-by-side Club & Gameweek row on mobile & desktop
 * - Separated Arabic & English language cards + 1-click FPL Auto-Translation
 * - Local draft auto-save recovery & Live Preview modal
 */
export function PostEditorForm({
  locale: _locale,
  canPublish,
  bootstrap,
  initialPost,
  defaultSendTelegram = true,
}: {
  locale: Locale;
  canPublish: boolean;
  bootstrap: AdminEditorBootstrap;
  initialPost: EditorialDetailItem | null;
  defaultSendTelegram?: boolean;
}) {
  void _locale;
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.editor;
  const newsCopy = dict.news;

  const draftStorageKey = initialPost
    ? `doctorfpl_post_draft_${initialPost.id}`
    : "doctorfpl_post_draft_new";

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [isSaving, startSave] = useTransition();
  const [isSendingTg, startTg] = useTransition();
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const initialStudioMode: StudioMode =
    initialPost?.kind === "QUICK_POST" ? "QUICK_POST" : "ARTICLE";

  const [mode, setMode] = useState<StudioMode>(initialStudioMode);
  const [teamId, setTeamId] = useState<number | null>(
    initialPost?.team?.id ?? null
  );
  const [gameweekId, setGameweekId] = useState<number | null>(
    initialPost ? initialPost.gameweekId : null
  );
  const [isPinned, setIsPinned] = useState<boolean>(
    initialPost?.isPinned ?? false
  );
  const [showFullInFeed, setShowFullInFeed] = useState<boolean>(
    initialPost?.showFullInFeed ?? false
  );
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    initialPost?.coverImageUrl ?? null
  );
  const [rawCropSourceUrl, setRawCropSourceUrl] = useState<string | null>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);

  const [activeLangTab, setActiveLangTab] = useState<"ar" | "en">("ar");
  const [titleAr, setTitleAr] = useState<string>(initialPost?.titleAr ?? "");
  const [bodyAr, setBodyAr] = useState<string>(initialPost?.bodyAr ?? "");
  const [arInitialHtml, setArInitialHtml] = useState<string>(
    initialPost?.bodyAr ?? ""
  );
  const [arEditorKey, setArEditorKey] = useState<number>(0);

  const [titleEn, setTitleEn] = useState<string>(initialPost?.titleEn ?? "");
  const [bodyEn, setBodyEn] = useState<string>(initialPost?.bodyEn ?? "");
  const [enInitialHtml, setEnInitialHtml] = useState<string>(
    initialPost?.bodyEn ?? ""
  );
  const [enEditorKey, setEnEditorKey] = useState<number>(0);

  const [taggedPlayerIds, setTaggedPlayerIds] = useState<number[]>(
    () => initialPost?.taggedPlayers.map((p) => p.id) ?? []
  );
  const [playerSearch, setPlayerSearch] = useState<string>("");
  const [sendTelegram, setSendTelegram] = useState<boolean>(
    initialPost?.telegramNotifiedAt ? false : defaultSendTelegram
  );

  const [recoverableDraft, setRecoverableDraft] =
    useState<SavedLocalDraft | null>(null);
  const readyForAutoSaveRef = useRef(false);

  // Check localStorage for unsaved draft on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedLocalDraft;
        const hasSavedText = Boolean(
          parsed.titleAr?.trim() ||
            parsed.bodyAr?.trim() ||
            parsed.titleEn?.trim() ||
            parsed.bodyEn?.trim()
        );
        const differsFromInitial =
          parsed.titleAr !== (initialPost?.titleAr ?? "") ||
          parsed.bodyAr !== (initialPost?.bodyAr ?? "") ||
          parsed.titleEn !== (initialPost?.titleEn ?? "") ||
          parsed.bodyEn !== (initialPost?.bodyEn ?? "");

        if (hasSavedText && differsFromInitial) {
          setRecoverableDraft(parsed);
        }
      }
    } catch {
      // Ignore storage access errors in private browsing
    } finally {
      readyForAutoSaveRef.current = true;
    }
  }, [draftStorageKey, initialPost]);

  // Debounced auto-save to localStorage while writing
  useEffect(() => {
    if (!readyForAutoSaveRef.current || recoverableDraft) return;
    const hasAnyContent = Boolean(
      titleAr.trim() || bodyAr.trim() || titleEn.trim() || bodyEn.trim()
    );
    if (!hasAnyContent) return;

    const timer = window.setTimeout(() => {
      try {
        const payload: SavedLocalDraft = {
          mode,
          teamId,
          gameweekId,
          isPinned,
          showFullInFeed,
          coverImageUrl,
          titleAr,
          bodyAr,
          titleEn,
          bodyEn,
          taggedPlayerIds,
          savedAt: Date.now(),
        };
        window.localStorage.setItem(draftStorageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [
    bodyAr,
    bodyEn,
    coverImageUrl,
    draftStorageKey,
    gameweekId,
    isPinned,
    mode,
    recoverableDraft,
    showFullInFeed,
    taggedPlayerIds,
    teamId,
    titleAr,
    titleEn,
  ]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft) return;
    setMode(recoverableDraft.mode);
    setTeamId(recoverableDraft.teamId);
    setGameweekId(recoverableDraft.gameweekId);
    setIsPinned(recoverableDraft.isPinned);
    setShowFullInFeed(recoverableDraft.showFullInFeed);
    setCoverImageUrl(recoverableDraft.coverImageUrl);
    setTitleAr(recoverableDraft.titleAr);
    setBodyAr(recoverableDraft.bodyAr);
    setArInitialHtml(recoverableDraft.bodyAr);
    setArEditorKey((k) => k + 1);
    setTitleEn(recoverableDraft.titleEn);
    setBodyEn(recoverableDraft.bodyEn);
    setEnInitialHtml(recoverableDraft.bodyEn);
    setEnEditorKey((k) => k + 1);
    setTaggedPlayerIds(recoverableDraft.taggedPlayerIds ?? []);
    setRecoverableDraft(null);
  };

  const handleDiscardDraft = () => {
    try {
      window.localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors
    }
    setRecoverableDraft(null);
  };

  const handleAutoTranslateToEnglish = async () => {
    const plainCheck = bodyAr.replace(/<[^>]+>/g, "").trim();
    const hasMedia = /<img\b|data-player-card=/i.test(bodyAr);
    if (!titleAr.trim() && !plainCheck && !hasMedia) {
      toastError("translate-empty", copy.autoTranslateEmptyError);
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
          "translate-failed",
          json.message || copy.autoTranslateFailedError
        );
        return;
      }

      const nextTitleEn = json.titleEn ?? "";
      const nextBodyEn = json.bodyEn ?? "";
      setTitleEn(nextTitleEn);
      setBodyEn(nextBodyEn);
      setEnInitialHtml(nextBodyEn);
      setEnEditorKey((k) => k + 1);
      setActiveLangTab("en");
      toastSuccess("translate-done", copy.autoTranslateDoneToast);
    } catch {
      toastError("translate-failed", copy.autoTranslateFailedError);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleCopyMediaOnlyToEnglish = () => {
    const mediaHtml = extractMediaStructureFromHtml(bodyAr);
    if (!mediaHtml) {
      toastError("copy-media-empty", copy.autoTranslateEmptyError);
      return;
    }
    const merged = bodyEn.trim() ? `${bodyEn}${mediaHtml}` : mediaHtml;
    setBodyEn(merged);
    setEnInitialHtml(merged);
    setEnEditorKey((k) => k + 1);
    setActiveLangTab("en");
    toastSuccess("copy-media-done", copy.copyMediaDoneToast);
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

  const handleAddTaggedPlayer = (playerId: number) => {
    setTaggedPlayerIds((prev) =>
      prev.includes(playerId) || prev.length >= 4 ? prev : [...prev, playerId]
    );
    setPlayerSearch("");
  };

  const handleRemoveTaggedPlayer = (playerId: number) => {
    setTaggedPlayerIds((prev) => prev.filter((id) => id !== playerId));
  };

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
  const isPublished = initialPost?.status === "PUBLISHED";
  const isQuickMode = mode === "QUICK_POST";
  const isArticleMode = mode === "ARTICLE";
  const hasArReady = isQuickMode
    ? Boolean(
        (titleAr.trim() || arBodyState.hasAny) &&
          (!enBodyState.hasPlain || arBodyState.hasPlain) &&
          (!titleEn.trim() || Boolean(titleAr.trim()))
      )
    : Boolean(titleAr.trim() && arBodyState.hasPlain);
  const hasEnReady = isQuickMode
    ? Boolean(
        (titleEn.trim() || enBodyState.hasAny) &&
          (!arBodyState.hasPlain || enBodyState.hasPlain) &&
          (!titleAr.trim() || Boolean(titleEn.trim()))
      )
    : Boolean(titleEn.trim() && enBodyState.hasPlain);
  const isArTab = activeLangTab === "ar";
  const isEnTab = activeLangTab === "en";
  const handleSelectArticleMode = () => setMode("ARTICLE");
  const handleSelectQuickMode = () => setMode("QUICK_POST");

  const resolvedSaveKind: EditorialKind = isQuickMode
    ? "QUICK_POST"
    : initialPost && initialPost.kind !== "QUICK_POST"
      ? initialPost.kind
      : "ARTICLE";

  const handleSelectCoverFile = (file: File) => {
    setIsUploadingCover(true);
    try {
      const localPreview = URL.createObjectURL(file);
      setRawCropSourceUrl(localPreview);
      setCropDialogOpen(true);
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleSubmit = (intent: "draft" | "publish") => {
    if (intent === "publish") {
      const arTitle = titleAr.trim();
      const enTitle = titleEn.trim();
      const arHasBody = arBodyState.hasAny;
      const enHasBody = enBodyState.hasAny;
      const arHasPlain = arBodyState.hasPlain;
      const enHasPlain = enBodyState.hasPlain;

      if (isQuickMode) {
        if (
          (!arTitle && !arHasBody) ||
          (enTitle && !arTitle) ||
          (enHasBody && !arHasBody) ||
          (enHasPlain && !arHasPlain)
        ) {
          setActiveLangTab("ar");
          toastError("post-publish-bilingual", copy.validationBothLangsQuickPost);
          return;
        }
        if (
          (!enTitle && !enHasBody) ||
          (arTitle && !enTitle) ||
          (arHasBody && !enHasBody) ||
          (arHasPlain && !enHasPlain)
        ) {
          setActiveLangTab("en");
          toastError("post-publish-bilingual", copy.validationBothLangsQuickPost);
          return;
        }
      } else {
        if (!arTitle || !arHasBody || !arHasPlain) {
          setActiveLangTab("ar");
          toastError("post-publish-bilingual", copy.validationBothLangsArticle);
          return;
        }
        if (!enTitle || !enHasBody || !enHasPlain) {
          setActiveLangTab("en");
          toastError("post-publish-bilingual", copy.validationBothLangsArticle);
          return;
        }
      }
    }

    const leakRef: EditorialKind = "LEAK";

    // Immediately persist the latest draft locally BEFORE sending so no work can ever be lost
    try {
      const backup: SavedLocalDraft = {
        mode,
        teamId,
        gameweekId,
        isPinned,
        showFullInFeed,
        coverImageUrl,
        titleAr,
        bodyAr,
        titleEn,
        bodyEn,
        taggedPlayerIds,
        savedAt: Date.now(),
      };
      window.localStorage.setItem(draftStorageKey, JSON.stringify(backup));
    } catch {
      // Ignore storage quota errors
    }

    startSave(async () => {
      try {
        const response = await fetch("/api/admin/posts/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: initialPost?.id ?? null,
            kind: resolvedSaveKind,
            intent,
            slug: initialPost?.slug ?? null,
            teamId,
            gameweekId: isQuickMode ? null : gameweekId,
            credibility:
              resolvedSaveKind === leakRef
                ? (initialPost?.credibility ?? "CONFIRMED")
                : null,
            isPinned,
            showFullInFeed: isQuickMode ? true : showFullInFeed,
            titleAr,
            bodyAr,
            titleEn,
            bodyEn,
            coverImageUrl: isQuickMode ? null : coverImageUrl,
            taggedPlayerIds,
            sendTelegram: intent === "publish" ? sendTelegram : false,
          }),
        });

        const res = (await response.json().catch(() => null)) as
          | { ok: true; id: string; slug: string; message: string }
          | { ok: false; error: string }
          | null;

        if (!response.ok || !res || !res.ok) {
          const msg =
            res && !res.ok && res.error && res.error !== "SAVE_FAILED"
              ? res.error
              : copy.saveNetworkError;
          toastError("post-save-error", msg);
          return;
        }

        try {
          window.localStorage.removeItem(draftStorageKey);
        } catch {
          // Ignore storage errors
        }

        toastSuccess("post-saved", res.message);
        if (!initialPost) {
          router.replace(localePath("ar", `/admin/posts/${res.id}`));
        } else {
          router.refresh();
        }
      } catch {
        toastError("post-save-error", copy.saveNetworkError);
      }
    });
  };

  const handleManualTelegramPush = () => {
    if (!initialPost) return;
    startTg(async () => {
      try {
        const response = await fetch("/api/admin/posts/telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ postId: initialPost.id }),
        });
        const res = (await response.json().catch(() => null)) as
          | { ok: true; message: string }
          | { ok: false; error: string }
          | null;

        if (!response.ok || !res || !res.ok) {
          const msg =
            res && !res.ok && res.error && res.error !== "TELEGRAM_PUSH_FAILED"
              ? res.error
              : copy.telegramNetworkError;
          toastError("post-telegram-error", msg);
          return;
        }
        toastSuccess("post-telegram-sent", res.message);
        router.refresh();
      } catch {
        toastError("post-telegram-error", copy.telegramNetworkError);
      }
    });
  };

  const arStatusLabel = hasArReady ? copy.langReadyDot : copy.langEmptyDot;
  const enStatusLabel = hasEnReady ? copy.langReadyDot : copy.langEmptyDot;

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:space-y-5">
      {/* Sticky Top Studio Action Bar: Row 1 (Title Right, All Posts Left) + Row 2 (Preview + Draft + Publish in 1 row) */}
      <div className="fdr-toolbar-card sticky top-1.5 z-30 space-y-2.5 rounded-2xl p-3 sm:flex sm:items-center sm:justify-between sm:space-y-0 sm:p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-heading text-base font-extrabold text-navy sm:text-lg">
            {initialPost ? copy.editTitle : copy.createTitle}
          </h1>

          <div className="flex items-center gap-1.5">
            {initialPost && isPublished ? (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 gap-1 rounded-xl px-2 text-xs text-action"
              >
                <Link
                  href={localePath("ar", `/news/${initialPost.slug}`)}
                  target="_blank"
                >
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span>{dict.admin.dashboard.viewAction}</span>
                </Link>
              </Button>
            ) : null}

            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 gap-1 rounded-xl px-2.5 text-xs font-bold"
            >
              <Link href={localePath("ar", "/admin")}>
                <span>{copy.backToList}</span>
                <ArrowLeft aria-hidden="true" className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPreviewOpen(true)}
            className="h-9 gap-1 rounded-xl px-2.5 text-chip-gw font-extrabold text-navy sm:px-3 sm:text-xs"
          >
            <Eye aria-hidden="true" className="size-3.5 shrink-0 text-action" />
            <span>{copy.previewAction}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSaving}
            onClick={() => handleSubmit("draft")}
            className="h-9 flex-1 gap-1 rounded-xl px-2.5 text-chip-gw font-bold sm:flex-initial sm:px-3 sm:text-xs"
          >
            <Save aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">
              {isPublished ? copy.unpublishToDraft : copy.saveDraft}
            </span>
          </Button>

          {canPublish ? (
            <Button
              type="button"
              variant="pitch"
              size="sm"
              disabled={isSaving}
              onClick={() => handleSubmit("publish")}
              className="h-9 flex-1 gap-1.5 rounded-xl px-3 text-chip-gw font-extrabold sm:flex-initial sm:text-xs"
            >
              {isSaving ? (
                <Spinner className="size-3.5 shrink-0" />
              ) : (
                <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
              )}
              <span className="truncate">
                {isPublished ? copy.updatePublished : copy.publishNow}
              </span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Auto-Save Recovery Banner */}
      {recoverableDraft ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-action/30 bg-sky-soft/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-navy">
            <History aria-hidden="true" className="size-4 shrink-0 text-action" />
            <span>{copy.autoSaveFoundText}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={handleRestoreDraft}
              className="h-8 rounded-xl bg-navy px-3 text-xs font-extrabold text-pitch hover:bg-navy-light"
            >
              {copy.autoSaveRestore}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDiscardDraft}
              className="h-8 rounded-xl px-2.5 text-xs font-bold text-slate-600"
            >
              {copy.autoSaveDiscard}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Card 1: Clean 2-Option Mode Switcher (Article | Quick Post) + Side-by-Side Club & Gameweek */}
      <div className="news-card-shell space-y-4 rounded-2xl p-3.5 sm:p-5">
        {/* Clean 2-Button Switcher (No cluttering 4-icon category strip) */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleSelectArticleMode}
            className={cn(
              "flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-extrabold transition-all",
              isArticleMode
                ? "border-navy bg-navy text-pitch shadow-xs"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
            )}
          >
            <Newspaper aria-hidden="true" className="size-4 shrink-0" />
            <span>{copy.modeArticle}</span>
          </button>

          <button
            type="button"
            onClick={handleSelectQuickMode}
            className={cn(
              "flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-extrabold transition-all",
              isQuickMode
                ? "border-navy bg-navy text-pitch shadow-xs"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
            )}
          >
            <Zap aria-hidden="true" className="size-4 shrink-0" />
            <span>{copy.modeQuickPost}</span>
          </button>
        </div>

        {/* Club & Gameweek Strictly Side-by-Side on Mobile & Desktop */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-200/80 pt-3.5 sm:gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {selectedClub ? (
                <TeamBadge
                  code={selectedClub.code}
                  shortName={selectedClub.shortName}
                  className="size-4 shrink-0"
                />
              ) : null}
              <Label className="truncate text-chip-gw font-bold text-slate-700 sm:text-xs">
                {copy.clubLabel}
              </Label>
            </div>
            <select
              aria-label={copy.clubLabel}
              value={teamId ?? ""}
              onChange={(e) =>
                setTeamId(
                  e.target.value ? Number.parseInt(e.target.value, 10) : null
                )
              }
              className="mt-1.5 h-10 w-full truncate rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-navy focus:border-action focus:outline-none sm:px-3 sm:text-sm"
            >
              <option value="">{copy.clubNone}</option>
              {bootstrap.clubs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameAr ? `${c.nameAr} (${c.shortName})` : c.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <Label className="block truncate text-chip-gw font-bold text-slate-700 sm:text-xs">
              {copy.gwLabel}
            </Label>
            <select
              aria-label={copy.gwLabel}
              disabled={isQuickMode}
              value={isQuickMode ? "" : (gameweekId ?? "")}
              onChange={(e) =>
                setGameweekId(
                  e.target.value ? Number.parseInt(e.target.value, 10) : null
                )
              }
              className="mt-1.5 h-10 w-full truncate rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-navy focus:border-action focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-50 sm:px-3 sm:text-sm"
            >
              <option value="">{copy.gwNone}</option>
              {bootstrap.gameweeks.map((g) => (
                <option key={g.id} value={g.id}>
                  {format(copy.gwOption, { gw: g.id })}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Card 2: Post Cover Photo (Shown for Articles) */}
      {isArticleMode ? (
        <div className="news-card-shell rounded-2xl p-3.5 sm:p-5">
          <Label className="text-xs font-extrabold text-navy">
            {copy.coverLabel}
          </Label>

          <input
            ref={coverInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.currentTarget.value = "";
              if (file) handleSelectCoverFile(file);
            }}
          />

          {coverImageUrl ? (
            <div className="mt-2.5 space-y-2.5">
              <div className="relative aspect-16/10 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={coverImageUrl}
                  alt={titleAr || titleEn || copy.coverFallbackAlt}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={isUploadingCover}
                  className="rounded-lg text-xs"
                >
                  {copy.uploadCover}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRawCropSourceUrl(coverImageUrl);
                    setCropDialogOpen(true);
                  }}
                  className="gap-1.5 rounded-lg text-xs"
                >
                  <Crop aria-hidden="true" className="size-3.5 text-action" />
                  <span>{copy.repositionCover}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCoverImageUrl(null)}
                  className="rounded-lg text-xs text-danger hover:bg-danger/10 hover:text-danger"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  <span>{copy.removeCover}</span>
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={isUploadingCover}
              onClick={() => coverInputRef.current?.click()}
              className="mt-2.5 flex h-24 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 transition-colors hover:border-action hover:bg-sky-soft/30"
            >
              {isUploadingCover ? (
                <Spinner className="size-4.5" />
              ) : (
                <ImagePlus aria-hidden="true" className="size-5 text-action" />
              )}
              <span>
                {isUploadingCover ? copy.uploadingImage : copy.uploadCover}
              </span>
            </button>
          )}
        </div>
      ) : null}

      {/* Card 3: Separated Language Tabs + Smart 1-Click Auto-Translation + Rich Editor */}
      <div className="news-card-shell space-y-4 rounded-2xl p-3.5 sm:p-5">
        {/* Distinct, Well-Separated Language Cards */}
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
              {copy.langTabAr}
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
              {copy.langTabEn}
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

        {/* Smart 1-Click Arabic -> English Auto-Translation & Media Sync Strip */}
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
              {isTranslating ? copy.autoTranslating : copy.autoTranslateAction}
            </span>
          </button>

          <button
            type="button"
            disabled={isTranslating}
            onClick={handleCopyMediaOnlyToEnglish}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-chip-gw font-extrabold text-navy transition-colors hover:bg-slate-100 sm:text-xs"
          >
            <Copy aria-hidden="true" className="size-3.5 shrink-0 text-action" />
            <span>{copy.copyMediaOnlyAction}</span>
          </button>
        </div>

        {/* Arabic Editor Pane */}
        <div
          className={cn("space-y-3.5", isArTab ? "block" : "hidden")}
          dir="rtl"
        >
          <div>
            <Label className="text-xs font-extrabold text-navy">
              {isQuickMode ? copy.titleArQuickLabel : copy.titleArLabel}
            </Label>
            <Input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder={copy.titleArPlaceholder}
              className="mt-1.5 h-11 text-base font-bold"
            />
          </div>

          <RichEditorialEditor
            key={`post-ar-${arEditorKey}`}
            locale="ar"
            contentDir="rtl"
            initialHtml={arInitialHtml}
            placeholder={copy.bodyArPlaceholder}
            defaultGameweekId={gameweekId ?? bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyAr}
          />
        </div>

        {/* Optional English Editor Pane */}
        <div
          className={cn("space-y-3.5", isEnTab ? "block" : "hidden")}
          dir="ltr"
        >
          <div>
            <Label className="text-xs font-extrabold text-navy">
              {copy.titleEnLabel}
            </Label>
            <Input
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder={copy.titleEnPlaceholder}
              className="mt-1.5 h-11 text-base font-bold"
            />
          </div>

          <RichEditorialEditor
            key={`post-en-${enEditorKey}`}
            locale="ar"
            contentDir="ltr"
            initialHtml={enInitialHtml}
            placeholder={copy.bodyEnPlaceholder}
            defaultGameweekId={gameweekId ?? bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyEn}
          />
        </div>
      </div>

      {/* Card 4: Optional Quick FPL Player Strip Tagger (1–4 players) */}
      <div className="news-card-shell space-y-3 rounded-2xl p-3.5 sm:p-5">
        <div>
          <Label className="text-xs font-extrabold text-navy">
            {copy.taggedPlayersLabel}
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {copy.taggedPlayersHint}
          </p>
        </div>

        {selectedPlayers.length > 0 ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {selectedPlayers.map((p) => {
              const priceText = format(newsCopy.playerStripPrice, {
                price: (p.nowCost / 10).toFixed(1),
              });
              const ownText = format(newsCopy.playerStripOwn, {
                own: p.selectedByPercent.toFixed(1),
              });
              const ptsText = format(newsCopy.inlinePlayerPtsLabel, {
                pts: p.totalPoints,
              });
              const teamPosMeta = `${p.teamShort} · ${p.positionShort}`;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2.5 rounded-2xl border border-slate-200/95 bg-slate-50/75 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="relative shrink-0">
                      <PlayerImage
                        code={p.code}
                        alt=""
                        size={110}
                        className="size-11 rounded-xl border border-slate-200 bg-white object-cover object-top"
                      />
                      <span className="absolute -end-1 -bottom-1 rounded-full bg-white p-0.5 shadow-xs">
                        <TeamBadge
                          code={p.teamCode}
                          shortName={p.teamShort}
                          className="size-3.5"
                        />
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          dir="ltr"
                          className="truncate text-sm font-extrabold text-navy"
                        >
                          {p.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="text-micro font-extrabold text-slate-500"
                        >
                          {teamPosMeta}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-micro font-bold tabular-nums text-slate-600 sm:text-chip-gw">
                        <span
                          dir="ltr"
                          className="font-extrabold text-pitch-strong"
                        >
                          {priceText}
                        </span>
                        <span>·</span>
                        <span>{ownText}</span>
                        <span>·</span>
                        <span>{ptsText}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.nextOpponentLabel ? (
                      <span
                        dir="ltr"
                        className="rounded-lg bg-navy px-2 py-1 text-micro font-extrabold text-pitch"
                      >
                        {p.nextOpponentLabel}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      aria-label={format(copy.removePlayerTag, {
                        name: p.webName,
                      })}
                      onClick={() => handleRemoveTaggedPlayer(p.id)}
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-danger/10 text-danger transition-colors hover:bg-danger hover:text-white"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {taggedPlayerIds.length < 4 ? (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={playerSearch}
              onChange={(e) => setPlayerSearch(e.target.value)}
              placeholder={copy.taggedPlayersSearch}
              className="ps-9"
            />

            {matchingPlayerPool.length > 0 ? (
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-md sm:grid-cols-2">
                {matchingPlayerPool.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddTaggedPlayer(p.id)}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 text-start transition-colors hover:border-action hover:bg-sky-soft/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <PlayerImage
                        code={p.code}
                        alt=""
                        size={40}
                        className="size-7 shrink-0 rounded-md bg-slate-50 object-cover"
                      />
                      <div className="min-w-0">
                        <p
                          dir="ltr"
                          className="truncate text-xs font-extrabold text-navy"
                        >
                          {p.webName}
                        </p>
                        <p
                          dir="ltr"
                          className="text-micro font-semibold text-muted-foreground"
                        >
                          {format(newsCopy.playerPriceMeta, {
                            team: p.teamShort,
                            pos: p.positionShort,
                            price: (p.nowCost / 10).toFixed(1),
                          })}
                        </p>
                      </div>
                    </div>
                    <TeamBadge
                      code={p.teamCode}
                      shortName={p.teamShort}
                      className="size-4.5 shrink-0"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Card 5: Display Mode, Pin & Telegram Options */}
      <div className="news-card-shell space-y-3.5 rounded-2xl p-3.5 sm:p-5">
        {isArticleMode ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3">
            <input
              type="checkbox"
              checked={showFullInFeed}
              onChange={(e) => setShowFullInFeed(e.target.checked)}
              className="mt-0.5 size-4 accent-navy"
            />
            <div>
              <span className="block text-xs font-extrabold text-navy">
                {copy.showFullInFeedLabel}
              </span>
              <span className="mt-0.5 block text-micro text-muted-foreground">
                {copy.showFullInFeedHint}
              </span>
            </div>
          </label>
        ) : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="size-4 accent-navy"
            />
            <Pin aria-hidden="true" className="size-4 text-gold-strong" />
            <span className="text-xs font-bold text-navy">{copy.pinnedLabel}</span>
          </label>

          {canPublish ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  const formatted = formatEditorialTelegramMessage({
                    locale: "ar",
                    kind: resolvedSaveKind,
                    slug: initialPost?.slug ?? "news",
                    gameweekId: isQuickMode ? null : gameweekId,
                    clubLabel: selectedClub
                      ? selectedClub.nameAr || selectedClub.nameEn
                      : null,
                    headline: titleAr || titleEn,
                    excerpt: null,
                    bodyHtml: bodyAr || bodyEn,
                    taggedPlayers: selectedPlayers.map((p) => ({
                      webName: p.webName,
                      nowCost: p.nowCost,
                    })),
                  });
                  try {
                    await navigator.clipboard.writeText(formatted.facebookText);
                    toastSuccess(
                      "fb-copy-post",
                      dict.social.copiedForFacebookToast
                    );
                  } catch {
                    // Clipboard ignored
                  }
                }}
                className="gap-1.5 rounded-xl text-xs font-extrabold"
              >
                <Copy aria-hidden="true" className="size-3.5 text-action" />
                <span>{dict.social.copyForFacebookAction}</span>
              </Button>

              {initialPost?.telegramNotifiedAt ? (
                <div className="text-xs font-semibold text-pitch-strong">
                  <span>
                    {format(copy.telegramAlreadySent, {
                      time: "",
                    })}
                  </span>{" "}
                  <LocalTime
                    iso={initialPost.telegramNotifiedAt}
                    locale="ar"
                    variant="datetime"
                  />
                </div>
              ) : isPublished && initialPost ? (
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
                  <span>{copy.sendTelegramNow}</span>
                </Button>
              ) : (
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={sendTelegram}
                    onChange={(e) => setSendTelegram(e.target.checked)}
                    className="size-4 accent-navy"
                  />
                  <span className="text-xs font-bold text-navy">
                    {copy.sendTelegramLabel}
                  </span>
                </label>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <PostPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        kind={resolvedSaveKind}
        showFullInFeed={isQuickMode ? true : showFullInFeed}
        gameweekId={isQuickMode ? null : gameweekId}
        team={selectedClub}
        coverImageUrl={isQuickMode ? null : coverImageUrl}
        titleAr={titleAr}
        bodyAr={bodyAr}
        titleEn={titleEn}
        bodyEn={bodyEn}
        players={bootstrap.players}
        taggedPlayerIds={taggedPlayerIds}
      />

      <CoverCropDialog
        open={cropDialogOpen}
        onOpenChange={(nextOpen) => {
          setCropDialogOpen(nextOpen);
          if (!nextOpen && rawCropSourceUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(rawCropSourceUrl);
          }
        }}
        sourceUrl={rawCropSourceUrl}
        onCropped={(uploadedUrl) => {
          if (rawCropSourceUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(rawCropSourceUrl);
          }
          setRawCropSourceUrl(null);
          setCoverImageUrl(uploadedUrl);
        }}
      />
    </div>
  );
}
