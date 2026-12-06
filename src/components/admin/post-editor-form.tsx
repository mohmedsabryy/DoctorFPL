"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Crop,
  ExternalLink,
  ImagePlus,
  Pin,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  pushEditorialTelegramAction,
  saveEditorialPostAction,
} from "@/actions/admin-content";
import { CoverCropDialog } from "@/components/admin/cover-crop-dialog";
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
import {
  EDITORIAL_ARTICLE_KINDS,
  type EditorialCredibility,
  type EditorialDetailItem,
  type EditorialKind,
} from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AdminEditorBootstrap } from "@/server/services/content";

const CREDIBILITY_LEVELS: readonly EditorialCredibility[] = [
  "CONFIRMED",
  "STRONG",
  "RUMOUR",
  "SPECULATION",
] as const;

/**
 * Clean, single-flow Arabic Admin Post Editor designed so any co-admin can
 * publish a Post, Leak, Press Conference, or Tip in seconds without technical
 * clutter (no slugs, no manual excerpts, no complicated side widgets).
 */
export function PostEditorForm({
  locale: _locale,
  canPublish,
  bootstrap,
  initialPost,
}: {
  locale: Locale;
  canPublish: boolean;
  bootstrap: AdminEditorBootstrap;
  initialPost: EditorialDetailItem | null;
}) {
  void _locale;
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.editor;
  const newsCopy = dict.news;

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [isSaving, startSave] = useTransition();
  const [isSendingTg, startTg] = useTransition();
  const [isUploadingCover, setIsUploadingCover] = useState(false);

  const [kind, setKind] = useState<EditorialKind>(
    initialPost?.kind ?? "ARTICLE"
  );
  const [teamId, setTeamId] = useState<number | null>(
    initialPost?.team?.id ?? null
  );
  const [gameweekId, setGameweekId] = useState<number | null>(
    initialPost ? initialPost.gameweekId : null
  );
  const [credibility, setCredibility] = useState<EditorialCredibility>(
    initialPost?.credibility ?? "CONFIRMED"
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

  const [titleEn, setTitleEn] = useState<string>(initialPost?.titleEn ?? "");
  const [bodyEn, setBodyEn] = useState<string>(initialPost?.bodyEn ?? "");

  const [taggedPlayerIds, setTaggedPlayerIds] = useState<number[]>(
    () => initialPost?.taggedPlayers.map((p) => p.id) ?? []
  );
  const [playerSearch, setPlayerSearch] = useState<string>("");

  const [sendTelegram, setSendTelegram] = useState<boolean>(false);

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

  const hasArReady = Boolean(titleAr.trim() || bodyAr.trim());
  const hasEnReady = Boolean(titleEn.trim() || bodyEn.trim());
  const isPublished = initialPost?.status === "PUBLISHED";
  const isLeakKind = kind === "LEAK";
  const isQuickPostKind = kind === "QUICK_POST";
  const availableKinds: readonly EditorialKind[] =
    initialPost?.kind === "QUICK_POST"
      ? (["QUICK_POST", ...EDITORIAL_ARTICLE_KINDS] as const)
      : EDITORIAL_ARTICLE_KINDS;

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
    const leakCheck: EditorialKind = "LEAK";
    startSave(async () => {
      const res = await saveEditorialPostAction({
        id: initialPost?.id ?? null,
        kind,
        intent,
        slug: initialPost?.slug ?? null,
        teamId,
        gameweekId,
        credibility: kind === leakCheck ? credibility : null,
        isPinned,
        showFullInFeed: isQuickPostKind ? true : showFullInFeed,
        titleAr,
        bodyAr,
        titleEn,
        bodyEn,
        coverImageUrl,
        taggedPlayerIds,
        sendTelegram: intent === "publish" ? sendTelegram : false,
      });

      if (!res.ok) {
        toastError("post-save-error", res.error);
        return;
      }

      toastSuccess("post-saved", res.message);
      if (!initialPost) {
        router.replace(localePath("ar", `/admin/posts/${res.id}`));
      } else {
        router.refresh();
      }
    });
  };

  const handleManualTelegramPush = () => {
    if (!initialPost) return;
    startTg(async () => {
      const res = await pushEditorialTelegramAction(initialPost.id);
      if (!res.ok) {
        toastError("post-telegram-error", res.error);
        return;
      }
      toastSuccess("post-telegram-sent", res.message);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Sticky Top Studio Action Bar */}
      <div className="fdr-toolbar-card sticky top-2 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5">
        <div className="flex items-center gap-2.5">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="gap-1.5 rounded-xl"
          >
            <Link href={localePath("ar", "/admin")}>
              <ArrowLeft
                aria-hidden="true"
                className="size-4 rtl:rotate-180"
              />
              <span>{copy.backToList}</span>
            </Link>
          </Button>
          <h1 className="font-heading text-lg font-extrabold text-navy md:text-xl">
            {initialPost ? copy.editTitle : copy.createTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {initialPost && isPublished ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1.5 rounded-xl text-action"
            >
              <Link
                href={localePath("ar", `/news/${initialPost.slug}`)}
                target="_blank"
              >
                <ExternalLink aria-hidden="true" className="size-4" />
                <span>{dict.admin.dashboard.viewAction}</span>
              </Link>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={() => handleSubmit("draft")}
            className="gap-1.5 rounded-xl font-bold"
          >
            <Save aria-hidden="true" className="size-4" />
            <span>
              {isPublished ? copy.unpublishToDraft : copy.saveDraft}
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
                {isPublished ? copy.updatePublished : copy.publishNow}
              </span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Step 1: Clear Section & Optional Club/GW Strip */}
      <div className="news-card-shell space-y-4 rounded-2xl p-4 md:p-5">
        <div>
          <Label className="text-xs font-extrabold text-navy">
            {copy.kindLabel}
          </Label>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {availableKinds.map((itemKind) => {
              const active = kind === itemKind;
              return (
                <button
                  key={itemKind}
                  type="button"
                  onClick={() => setKind(itemKind)}
                  className={cn(
                    "cursor-pointer rounded-xl border px-3 py-2.5 text-center text-sm font-extrabold transition-all",
                    active
                      ? "border-navy bg-navy text-pitch shadow-xs"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"
                  )}
                >
                  {newsCopy.kinds[itemKind]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Club & Gameweek inline row */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-4 sm:grid-cols-2">
          <div>
            <Label className="text-xs font-bold text-slate-700">
              {copy.clubLabel}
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
                aria-label={copy.clubLabel}
                value={teamId ?? ""}
                onChange={(e) =>
                  setTeamId(
                    e.target.value ? Number.parseInt(e.target.value, 10) : null
                  )
                }
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-navy"
              >
                <option value="">{copy.clubNone}</option>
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
              {copy.gwLabel}
            </Label>
            <select
              aria-label={copy.gwLabel}
              value={gameweekId ?? ""}
              onChange={(e) =>
                setGameweekId(
                  e.target.value ? Number.parseInt(e.target.value, 10) : null
                )
              }
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-navy"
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

        {/* Leak Credibility Pills (only when LEAK is selected) */}
        {isLeakKind ? (
          <div className="border-t border-slate-200/80 pt-3.5">
            <Label className="text-xs font-extrabold text-navy">
              {copy.credibilityLabel}
            </Label>
            <div className="mt-2 flex flex-wrap gap-2">
              {CREDIBILITY_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setCredibility(level)}
                  className={cn(
                    "cursor-pointer rounded-full border px-3.5 py-1 text-xs font-extrabold transition-all",
                    credibility === level
                      ? "border-pitch-strong bg-pitch-soft text-pitch-strong"
                      : "border-slate-200 bg-white text-slate-700"
                  )}
                >
                  {newsCopy.credibility[level]}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Step 2: Post Cover Photo (Appears at top of timeline post with title fade) */}
      <div className="news-card-shell rounded-2xl p-4 md:p-5">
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

      {/* Step 3: Write Post (Arabic Primary + Optional English Tab) */}
      <div className="news-card-shell rounded-2xl p-4 md:p-5">
        <div className="fdr-segmented-track mb-4 flex rounded-xl p-1">
          <button
            type="button"
            onClick={() => setActiveLangTab("ar")}
            className={cn(
              "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-xs font-extrabold transition-all",
              activeLangTab === "ar"
                ? "fdr-pill-active"
                : "text-slate-700 hover:text-navy"
            )}
          >
            <span>{copy.langTabAr}</span>
            <span
              className={cn(
                "size-2 rounded-full",
                hasArReady ? "bg-pitch" : "bg-slate-300"
              )}
            />
          </button>

          <button
            type="button"
            onClick={() => setActiveLangTab("en")}
            className={cn(
              "flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-xs font-extrabold transition-all",
              activeLangTab === "en"
                ? "fdr-pill-active"
                : "text-slate-700 hover:text-navy"
            )}
          >
            <span>{copy.langTabEn}</span>
            <span
              className={cn(
                "size-2 rounded-full",
                hasEnReady ? "bg-pitch" : "bg-slate-300"
              )}
            />
          </button>
        </div>

        {/* Arabic Editor Pane */}
        <div
          className={cn(
            "space-y-4",
            activeLangTab === "ar" ? "block" : "hidden"
          )}
          dir="rtl"
        >
          <div>
            <Label className="text-xs font-extrabold text-navy">
              {copy.titleArLabel}
            </Label>
            <Input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              placeholder={copy.titleArPlaceholder}
              className="mt-1.5 h-11 text-base font-bold"
            />
          </div>

          <RichEditorialEditor
            locale="ar"
            contentDir="rtl"
            initialHtml={initialPost?.bodyAr ?? ""}
            placeholder={copy.bodyArPlaceholder}
            defaultGameweekId={gameweekId ?? bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyAr}
          />
        </div>

        {/* Optional English Editor Pane */}
        <div
          className={cn(
            "space-y-4",
            activeLangTab === "en" ? "block" : "hidden"
          )}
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
            locale="ar"
            contentDir="ltr"
            initialHtml={initialPost?.bodyEn ?? ""}
            placeholder={copy.bodyEnPlaceholder}
            defaultGameweekId={gameweekId ?? bootstrap.defaultGameweekId}
            players={bootstrap.players}
            onChange={setBodyEn}
          />
        </div>
      </div>

      {/* Optional Quick FPL Player Strip Tagger (1–4 players) */}
      <div className="news-card-shell space-y-3 rounded-2xl p-4 md:p-5">
        <div>
          <Label className="text-xs font-extrabold text-navy">
            {copy.taggedPlayersLabel}
          </Label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {copy.taggedPlayersHint}
          </p>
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
                  className="size-7 rounded-lg bg-white object-cover"
                />
                <span dir="ltr" className="font-extrabold">
                  {p.webName}
                </span>
                <span dir="ltr" className="text-muted-foreground">
                  {format(newsCopy.playerStripPrice, {
                    price: (p.nowCost / 10).toFixed(1),
                  })}
                </span>
                <button
                  type="button"
                  aria-label={format(copy.removePlayerTag, { name: p.webName })}
                  onClick={() => handleRemoveTaggedPlayer(p.id)}
                  className="ms-0.5 inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </span>
            ))}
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

      {/* Step 4: Display Mode, Pin & Telegram Options */}
      <div className="news-card-shell space-y-3.5 rounded-2xl p-4 md:p-5">
        {!isQuickPostKind ? (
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
            <div>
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
