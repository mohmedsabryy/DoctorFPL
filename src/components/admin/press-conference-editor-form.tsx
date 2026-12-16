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
  Save,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  pushPressConferenceTelegramAction,
  savePressConferenceAction,
} from "@/actions/admin-press-conferences";
import { CoverCropDialog } from "@/components/admin/cover-crop-dialog";
import { RichEditorialEditor } from "@/components/admin/rich-editorial-editor";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { LocalTime } from "@/components/local-time";
import { PressConferenceCard } from "@/components/news/press-conference-card";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { emptyReactionCounts } from "@/lib/content-types";
import { extractMediaStructureFromHtml } from "@/lib/editorial-split";
import type {
  PressConferenceFixtureChip,
  PressConferenceItem,
} from "@/lib/press-conferences-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AdminEditorBootstrap } from "@/server/services/content";

type SavedLocalPressDraft = {
  coverImageUrl: string | null;
  bodyAr: string;
  bodyEn: string;
  savedAt: number;
};

function getBodyState(html: string) {
  const plain = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .trim();
  const hasMedia = /<img\b|data-player-card=/i.test(html);
  return {
    hasPlain: Boolean(plain),
    hasAny: Boolean(plain || hasMedia),
  };
}

export function PressConferenceEditorForm({
  canPublish,
  gameweekId,
  teamId,
  fixturesByTeam,
  initialEntry,
  bootstrap,
  defaultSendTelegram = true,
}: {
  canPublish: boolean;
  gameweekId: number;
  teamId: number;
  fixturesByTeam: Record<number, PressConferenceFixtureChip[]>;
  initialEntry: PressConferenceItem | null;
  bootstrap: AdminEditorBootstrap;
  defaultSendTelegram?: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.press;
  const editorCopy = dict.admin.editor;
  const pressCopy = dict.pressConferences;

  const draftStorageKey = `doctorfpl_press_draft_gw${gameweekId}_t${teamId}`;

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [isSaving, startSave] = useTransition();
  const [isSwitching, startSwitch] = useTransition();
  const [isSendingTg, startTg] = useTransition();
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLang, setPreviewLang] = useState<"ar" | "en">("ar");
  const [managerImgFailed, setManagerImgFailed] = useState(false);

  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(
    initialEntry?.coverImageUrl ?? null
  );
  const [rawCropSourceUrl, setRawCropSourceUrl] = useState<string | null>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);

  const [activeLangTab, setActiveLangTab] = useState<"ar" | "en">("ar");
  const [bodyAr, setBodyAr] = useState<string>(initialEntry?.bodyAr ?? "");
  const [arInitialHtml, setArInitialHtml] = useState<string>(
    initialEntry?.bodyAr ?? ""
  );
  const [arEditorKey, setArEditorKey] = useState<number>(0);

  const [bodyEn, setBodyEn] = useState<string>(initialEntry?.bodyEn ?? "");
  const [enInitialHtml, setEnInitialHtml] = useState<string>(
    initialEntry?.bodyEn ?? ""
  );
  const [enEditorKey, setEnEditorKey] = useState<number>(0);

  const isInitiallyPublished = initialEntry?.status === "PUBLISHED";
  const [sendTelegram, setSendTelegram] = useState<boolean>(
    initialEntry?.telegramNotifiedAt || isInitiallyPublished
      ? false
      : defaultSendTelegram
  );
  const [telegramQueued, setTelegramQueued] = useState<boolean>(false);

  const [recoverableDraft, setRecoverableDraft] =
    useState<SavedLocalPressDraft | null>(null);
  const readyForAutoSaveRef = useRef(false);

  const selectedClub = useMemo(
    () =>
      bootstrap.clubs.find((c) => c.id === teamId) ?? bootstrap.clubs[0] ?? null,
    [bootstrap.clubs, teamId]
  );
  const clubFixtures = fixturesByTeam[teamId] ?? [];
  const clubNameAr = selectedClub
    ? clubDisplayName(
        {
          name: selectedClub.nameEn,
          shortName: selectedClub.shortName,
          nameAr: selectedClub.nameAr,
        },
        "ar",
        dict
      )
    : "";
  const visual = getClubManagerVisual(selectedClub?.shortName);

  // Check localStorage for unsaved draft on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedLocalPressDraft;
        const hasSavedText = Boolean(
          parsed.bodyAr?.trim() ||
            parsed.bodyEn?.trim() ||
            parsed.coverImageUrl
        );
        const differsFromInitial =
          parsed.bodyAr !== (initialEntry?.bodyAr ?? "") ||
          parsed.bodyEn !== (initialEntry?.bodyEn ?? "") ||
          parsed.coverImageUrl !== (initialEntry?.coverImageUrl ?? null);

        if (hasSavedText && differsFromInitial) {
          setRecoverableDraft(parsed);
        }
      }
    } catch {
      // Ignore storage access errors
    } finally {
      readyForAutoSaveRef.current = true;
    }
  }, [draftStorageKey, initialEntry]);

  // Debounced localStorage auto-save
  useEffect(() => {
    if (!readyForAutoSaveRef.current || recoverableDraft) return;
    if (!bodyAr.trim() && !bodyEn.trim() && !coverImageUrl) return;

    const timer = window.setTimeout(() => {
      try {
        const payload: SavedLocalPressDraft = {
          coverImageUrl,
          bodyAr,
          bodyEn,
          savedAt: Date.now(),
        };
        window.localStorage.setItem(draftStorageKey, JSON.stringify(payload));
      } catch {
        // Ignore quota errors
      }
    }, 900);

    return () => window.clearTimeout(timer);
  }, [bodyAr, bodyEn, coverImageUrl, draftStorageKey, recoverableDraft]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft) return;
    setCoverImageUrl(recoverableDraft.coverImageUrl);
    setBodyAr(recoverableDraft.bodyAr);
    setArInitialHtml(recoverableDraft.bodyAr);
    setArEditorKey((k) => k + 1);
    setBodyEn(recoverableDraft.bodyEn);
    setEnInitialHtml(recoverableDraft.bodyEn);
    setEnEditorKey((k) => k + 1);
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

  const handleNavigateTarget = (nextGw: number, nextTeam: number) => {
    if (nextGw === gameweekId && nextTeam === teamId) return;
    startSwitch(() => {
      router.push(
        localePath(
          "ar",
          `/admin/press-conferences/edit?gw=${nextGw}&team=${nextTeam}`
        )
      );
    });
  };

  const handleUploadCoverFile = async (file: File) => {
    setIsUploadingCover(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "covers");

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        media?: { url?: string };
      };
      if (!res.ok || !json.ok || !json.media?.url) {
        toastError("press-cover-upload-err", editorCopy.uploadErrorGeneric);
        return;
      }
      setCoverImageUrl(json.media.url);
    } catch {
      toastError("press-cover-upload-err", editorCopy.uploadErrorGeneric);
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleAutoTranslateToEnglish = async () => {
    const arState = getBodyState(bodyAr);
    if (!arState.hasAny) {
      toastError("press-translate-empty", editorCopy.autoTranslateEmptyError);
      return;
    }

    setIsTranslating(true);
    try {
      const res = await fetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ titleAr: "", bodyAr }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        bodyEn?: string;
        message?: string;
      };

      if (!res.ok || !json.ok) {
        toastError(
          "press-translate-failed",
          json.message || editorCopy.autoTranslateFailedError
        );
        return;
      }

      const nextBodyEn = json.bodyEn ?? "";
      setBodyEn(nextBodyEn);
      setEnInitialHtml(nextBodyEn);
      setEnEditorKey((k) => k + 1);
      setActiveLangTab("en");
      toastSuccess("press-translate-done", editorCopy.autoTranslateDoneToast);
    } catch {
      toastError("press-translate-failed", editorCopy.autoTranslateFailedError);
    } finally {
      setIsTranslating(false);
    }
  };

  const handleCopyMediaOnlyToEnglish = () => {
    const mediaHtml = extractMediaStructureFromHtml(bodyAr);
    if (!mediaHtml) {
      toastError("press-copy-media-empty", editorCopy.autoTranslateEmptyError);
      return;
    }
    const merged = bodyEn.trim() ? `${bodyEn}${mediaHtml}` : mediaHtml;
    setBodyEn(merged);
    setEnInitialHtml(merged);
    setEnEditorKey((k) => k + 1);
    setActiveLangTab("en");
    toastSuccess("press-copy-media-done", editorCopy.copyMediaDoneToast);
  };

  const arState = getBodyState(bodyAr);
  const enState = getBodyState(bodyEn);
  const isPublished = initialEntry?.status === "PUBLISHED";

  const handleSubmit = (intent: "draft" | "publish") => {
    if (intent === "publish") {
      if (!arState.hasPlain) {
        setActiveLangTab("ar");
        toastError("press-publish-ar", copy.validationBothLangs);
        return;
      }
      if (!enState.hasPlain) {
        setActiveLangTab("en");
        toastError("press-publish-en", copy.validationBothLangs);
        return;
      }
    } else if (!arState.hasAny && !enState.hasAny && !coverImageUrl) {
      toastError("press-draft-empty", copy.validationEmptyDraft);
      return;
    }

    startSave(async () => {
      const res = await savePressConferenceAction({
        gameweekId,
        teamId,
        intent,
        bodyAr,
        bodyEn,
        coverImageUrl,
        sendTelegram: intent === "publish" ? sendTelegram : false,
      });

      if (!res.ok) {
        toastError("press-save-error", res.error);
        return;
      }

      try {
        window.localStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore storage errors
      }

      if (res.telegramScheduled) {
        setSendTelegram(false);
        setTelegramQueued(true);
      }

      toastSuccess("press-saved", res.message);
      router.refresh();
    });
  };

  const handleManualTelegramPush = () => {
    if (!initialEntry) return;
    startTg(async () => {
      const res = await pushPressConferenceTelegramAction(initialEntry.id);
      if (!res.ok) {
        toastError("press-tg-err", res.error);
        return;
      }
      toastSuccess("press-tg-sent", res.message);
      router.refresh();
    });
  };

  const previewItem: PressConferenceItem | null = selectedClub
    ? {
        id: initialEntry?.id ?? "preview",
        gameweekId,
        team: selectedClub,
        status: isPublished ? "PUBLISHED" : "DRAFT",
        coverImageUrl,
        bodyAr,
        bodyEn,
        hasAr: arState.hasAny,
        hasEn: enState.hasAny,
        publishedAt: initialEntry?.publishedAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        telegramNotifiedAt: initialEntry?.telegramNotifiedAt ?? null,
        fixtures: clubFixtures,
        reactions: { total: 0, counts: emptyReactionCounts() },
      }
    : null;

  const boardHref = localePath("ar", `/admin/press-conferences?gw=${gameweekId}`);
  const liveClubHref = selectedClub
    ? localePath(
        "ar",
        `/press-conferences?club=${encodeURIComponent(selectedClub.shortName)}`
      )
    : localePath("ar", "/press-conferences");

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:space-y-5">
      {/* Sticky Top Action Bar */}
      <div className="fdr-toolbar-card sticky top-1.5 z-30 space-y-2.5 rounded-2xl p-3 sm:flex sm:items-center sm:justify-between sm:space-y-0 sm:p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {selectedClub ? (
              <TeamBadge
                code={selectedClub.code}
                shortName={selectedClub.shortName}
                className="size-6 shrink-0 object-contain"
              />
            ) : null}
            <h1 className="truncate font-heading text-base font-extrabold text-navy sm:text-lg">
              {format(
                initialEntry ? copy.editorTitleEdit : copy.editorTitleNew,
                { club: clubNameAr }
              )}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {initialEntry && isPublished ? (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 gap-1 rounded-xl px-2 text-xs text-action"
              >
                <Link href={liveClubHref} target="_blank">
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
              <Link href={boardHref}>
                <span>{copy.backToBoard}</span>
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
            <span>{editorCopy.previewAction}</span>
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
              {isPublished ? editorCopy.unpublishToDraft : editorCopy.saveDraft}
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
                {isPublished
                  ? editorCopy.updatePublished
                  : editorCopy.publishNow}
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
            <span>{editorCopy.autoSaveFoundText}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={handleRestoreDraft}
              className="h-8 rounded-xl bg-navy px-3 text-xs font-extrabold text-pitch hover:bg-navy-light"
            >
              {editorCopy.autoSaveRestore}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDiscardDraft}
              className="h-8 rounded-xl px-2.5 text-xs font-bold text-slate-600"
            >
              {editorCopy.autoSaveDiscard}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Club + Gameweek Selector & Live Header Preview */}
      <div className="fdr-toolbar-card overflow-hidden rounded-2xl">
        {selectedClub ? (
          <div
            className={cn(
              "press-card-banner flex items-center text-white",
              visual.gradientClass
            )}
          >
            <div aria-hidden="true" className="press-card-banner-scrim" />
            {visual.imageSrc && !managerImgFailed ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={visual.imageSrc}
                alt={format(pressCopy.managerAlt, { club: clubNameAr })}
                width={200}
                height={200}
                onError={() => setManagerImgFailed(true)}
                className="press-card-manager z-10"
              />
            ) : null}
            <div className="relative z-20 flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 pe-24 sm:px-5 sm:pe-28">
              <div className="press-card-crest-halo flex size-11 shrink-0 items-center justify-center rounded-full p-1.5">
                <TeamBadge
                  code={selectedClub.code}
                  shortName={selectedClub.shortName}
                  className="size-8 object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-heading text-base font-extrabold text-white sm:text-lg">
                  {clubNameAr}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-white/85">
                  <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-chip-gw font-bold">
                    {format(copy.gwLabel, { gw: gameweekId })}
                  </span>
                  {clubFixtures.length > 0 ? (
                    clubFixtures.map((fx, idx) => {
                      const colour = isDifficulty(fx.difficulty)
                        ? fdrColour(fx.difficulty)
                        : null;
                      const ink = isDifficulty(fx.difficulty)
                        ? fdrInk(fx.difficulty)
                        : "--color-navy";
                      return (
                        <span
                          key={`${fx.opponentShort}-${idx}`}
                          dir="ltr"
                          className="inline-flex items-center rounded-md px-1.5 py-0.5 font-sans text-chip-gw font-extrabold"
                          style={
                            colour
                              ? {
                                  backgroundColor: `var(${colour})`,
                                  color: `var(${ink})`,
                                }
                              : undefined
                          }
                        >
                          {fx.opponentShort} (
                          {fx.isHome
                            ? pressCopy.homeShort
                            : pressCopy.awayShort}
                          )
                        </span>
                      );
                    })
                  ) : (
                    <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-chip-gw font-bold">
                      {pressCopy.blankGwBadge}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 p-3.5 sm:p-4">
          <div className="space-y-1.5">
            <Label
              htmlFor="press-club-select"
              className="text-xs font-extrabold text-navy"
            >
              {copy.clubFieldLabel}
            </Label>
            <select
              id="press-club-select"
              value={teamId}
              disabled={isSwitching}
              onChange={(e) =>
                handleNavigateTarget(gameweekId, Number(e.target.value))
              }
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy focus-visible:border-navy focus-visible:outline-none sm:text-sm"
            >
              {bootstrap.clubs.map((club) => (
                <option key={club.id} value={club.id}>
                  {clubDisplayName(
                    {
                      name: club.nameEn,
                      shortName: club.shortName,
                      nameAr: club.nameAr,
                    },
                    "ar",
                    dict
                  )}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor="press-gw-select"
              className="text-xs font-extrabold text-navy"
            >
              {copy.gameweekFieldLabel}
            </Label>
            <select
              id="press-gw-select"
              value={gameweekId}
              disabled={isSwitching}
              onChange={(e) =>
                handleNavigateTarget(Number(e.target.value), teamId)
              }
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy focus-visible:border-navy focus-visible:outline-none sm:text-sm"
            >
              {bootstrap.gameweeks.map((gw) => (
                <option key={gw.id} value={gw.id}>
                  {format(copy.gwLabel, { gw: gw.id })}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isSwitching ? (
          <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs font-bold text-navy">
            <Spinner className="size-3.5 text-action" />
            <span>{copy.switchingClubHint}</span>
          </div>
        ) : null}
      </div>

      {/* Optional Featured Image Above Text */}
      <div className="fdr-toolbar-card space-y-3 rounded-2xl p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label className="text-xs font-extrabold text-navy sm:text-sm">
              {copy.coverOptionalLabel}
            </Label>
            <p className="mt-0.5 text-micro text-slate-500">{copy.coverHint}</p>
          </div>

          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void handleUploadCoverFile(file);
            }}
          />

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUploadingCover}
              onClick={() => coverInputRef.current?.click()}
              className="h-8.5 gap-1.5 rounded-xl text-xs font-extrabold text-navy"
            >
              {isUploadingCover ? (
                <Spinner className="size-3.5" />
              ) : (
                <ImagePlus aria-hidden="true" className="size-3.5 text-action" />
              )}
              <span>{copy.coverUploadButton}</span>
            </Button>

            {coverImageUrl ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRawCropSourceUrl(coverImageUrl);
                    setCropDialogOpen(true);
                  }}
                  className="h-8.5 gap-1 rounded-xl text-xs font-bold text-navy"
                >
                  <Crop aria-hidden="true" className="size-3.5" />
                  <span>{copy.coverCropButton}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCoverImageUrl(null)}
                  className="h-8.5 gap-1 rounded-xl text-xs font-bold text-danger hover:bg-danger/5"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  <span>{copy.coverRemoveButton}</span>
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {coverImageUrl ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coverImageUrl}
              alt={format(pressCopy.coverImageAlt, { club: clubNameAr })}
              className="press-cover-frame mx-auto h-auto w-full object-contain"
            />
          </div>
        ) : null}
      </div>

      {/* Bilingual Rich Editor (AR Primary + EN Required on Publish) */}
      <div className="fdr-toolbar-card space-y-4 rounded-2xl p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveLangTab("ar")}
              className={cn(
                "inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-xs font-extrabold transition-colors",
                activeLangTab === "ar"
                  ? "bg-navy text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:text-navy"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full",
                  arState.hasPlain ? "bg-pitch" : "bg-amber-400"
                )}
              />
              <span>{editorCopy.langTabAr}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveLangTab("en")}
              className={cn(
                "inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-xs font-extrabold transition-colors",
                activeLangTab === "en"
                  ? "bg-navy text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:text-navy"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 rounded-full",
                  enState.hasPlain ? "bg-pitch" : "bg-amber-400"
                )}
              />
              <span>{editorCopy.langTabEn}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isTranslating}
              onClick={() => void handleAutoTranslateToEnglish()}
              className="h-9 gap-1.5 rounded-xl border-action/30 bg-sky-soft/40 px-3 text-xs font-extrabold text-navy hover:bg-sky-soft"
            >
              {isTranslating ? (
                <Spinner className="size-3.5 text-action" />
              ) : (
                <Sparkles aria-hidden="true" className="size-3.5 text-action" />
              )}
              <span>{editorCopy.autoTranslateAction}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyMediaOnlyToEnglish}
              className="h-9 gap-1.5 rounded-xl px-2.5 text-xs font-bold text-slate-600 hover:text-navy"
            >
              <Copy aria-hidden="true" className="size-3.5" />
              <span>{editorCopy.copyMediaOnlyAction}</span>
            </Button>
          </div>
        </div>

        {/* Arabic Editor */}
        <div className={cn("space-y-2", activeLangTab !== "ar" && "hidden")}>
          <Label className="text-xs font-extrabold text-navy">
            {copy.bodyArLabel}
          </Label>
          <RichEditorialEditor
            key={`press-ar-${gameweekId}-${teamId}-${arEditorKey}`}
            locale="ar"
            contentDir="rtl"
            initialHtml={arInitialHtml}
            placeholder={copy.bodyArPlaceholder}
            defaultGameweekId={gameweekId}
            players={bootstrap.players}
            onChange={setBodyAr}
          />
        </div>

        {/* English Editor */}
        <div className={cn("space-y-2", activeLangTab !== "en" && "hidden")}>
          <Label className="text-xs font-extrabold text-navy">
            {copy.bodyEnLabel}
          </Label>
          <RichEditorialEditor
            key={`press-en-${gameweekId}-${teamId}-${enEditorKey}`}
            locale="ar"
            contentDir="ltr"
            initialHtml={enInitialHtml}
            placeholder={copy.bodyEnPlaceholder}
            defaultGameweekId={gameweekId}
            players={bootstrap.players}
            onChange={setBodyEn}
          />
        </div>
      </div>

      {/* Simple Telegram Broadcast Option */}
      {canPublish ? (
        <div className="fdr-toolbar-card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          {!isPublished && !initialEntry?.telegramNotifiedAt ? (
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={sendTelegram}
                onChange={(e) => setSendTelegram(e.target.checked)}
                className="mt-0.5 size-4 rounded border-slate-300 accent-navy"
              />
              <div>
                <p className="text-xs font-extrabold text-navy sm:text-sm">
                  {copy.telegramCheckboxLabel}
                </p>
                <p className="mt-0.5 text-micro text-slate-500">
                  {copy.telegramCheckboxHint}
                </p>
              </div>
            </label>
          ) : (
            <div className="space-y-1">
              <p className="text-xs font-extrabold text-navy sm:text-sm">
                {copy.telegramHeading}
              </p>
              {initialEntry?.telegramNotifiedAt ? (
                <p className="inline-flex flex-wrap items-center gap-1.5 text-micro font-bold text-pitch-strong">
                  <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{copy.telegramAlreadySent}</span>
                  <span>·</span>
                  <LocalTime
                    iso={initialEntry.telegramNotifiedAt}
                    locale="ar"
                    variant="editorialDateTime"
                  />
                </p>
              ) : telegramQueued ? (
                <p className="inline-flex items-center gap-1.5 text-micro font-bold text-pitch-strong">
                  <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>{copy.telegramSendingQueued}</span>
                </p>
              ) : (
                <p className="text-micro text-slate-500">
                  {copy.telegramNotSentYet}
                </p>
              )}
            </div>
          )}

          {initialEntry && isPublished ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSendingTg}
              onClick={handleManualTelegramPush}
              className="h-9 shrink-0 gap-1.5 rounded-xl border-action/30 px-3 text-xs font-extrabold text-navy hover:bg-sky-soft/50"
            >
              {isSendingTg ? (
                <Spinner className="size-3.5 text-action" />
              ) : (
                <Send aria-hidden="true" className="size-3.5 text-action" />
              )}
              <span>
                {initialEntry.telegramNotifiedAt || telegramQueued
                  ? copy.telegramResendNow
                  : copy.telegramSendNow}
              </span>
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Optional Cover Cropper */}
      <CoverCropDialog
        open={cropDialogOpen}
        onOpenChange={setCropDialogOpen}
        sourceUrl={rawCropSourceUrl}
        onCropped={(uploadedUrl) => {
          setCoverImageUrl(uploadedUrl);
          setCropDialogOpen(false);
        }}
      />

      {/* Live Preview Modal */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent
          dir="rtl"
          className="max-h-[90dvh] grid-cols-1 overflow-y-auto overflow-x-hidden sm:max-w-2xl"
        >
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pe-8">
              <div>
                <DialogTitle>{copy.previewTitle}</DialogTitle>
                <DialogDescription>
                  {format(copy.previewSubtitle, { club: clubNameAr })}
                </DialogDescription>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPreviewLang("ar")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-extrabold transition-colors",
                    previewLang === "ar"
                      ? "bg-navy text-white"
                      : "text-slate-600"
                  )}
                >
                  {dict.news.langPillAr}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang("en")}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-xs font-extrabold transition-colors",
                    previewLang === "en"
                      ? "bg-navy text-white"
                      : "text-slate-600"
                  )}
                >
                  {dict.news.langPillEn}
                </button>
              </div>
            </div>
          </DialogHeader>

          {previewItem ? (
            <PressConferenceCard
              item={previewItem}
              locale={previewLang}
              preferredPostLang={previewLang}
              onTogglePostLang={setPreviewLang}
              previewMode
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
