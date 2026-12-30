"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Check,
  Copy,
  Download,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Move,
  Palette,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Swords,
  Type,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { removePortraitBackground } from "@/lib/admin-thumbnail-bg-remove";
import {
  exportAdminThumbnailPng,
  preloadThumbnailAssets,
  renderThumbnailToCanvas,
  type ResolvedThumbnailAssets,
} from "@/lib/admin-thumbnail-renderer";
import {
  createDefaultThumbnailState,
  THUMBNAIL_BACKGROUND_PRESETS,
  THUMBNAIL_CARD_THEMES,
  THUMBNAIL_FORMATS,
  THUMBNAIL_HEADLINE_STYLES,
  THUMBNAIL_KICKER_STYLES,
  type ThumbnailBackgroundId,
  type ThumbnailCardThemeId,
  type ThumbnailFormatId,
  type ThumbnailHeadlineStyleId,
  type ThumbnailHeroSlot,
  type ThumbnailKickerStyleId,
  type ThumbnailMiniCardSlot,
  type ThumbnailStudioState,
  type ThumbnailTemplateId,
} from "@/lib/admin-thumbnail-types";
import { getPlayerImage } from "@/lib/player-image";
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  STUDIO_IMAGE_BACKGROUND_URLS,
  type StudioPlayerItem,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { cn } from "@/lib/utils";

type InspectorTab = "players" | "text" | "backdrop";

type PickerTarget =
  | { kind: "heroA" }
  | { kind: "heroB" }
  | { kind: "card"; index: 0 | 1 | 2 };

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Invalid file data")); // i18n-exempt: internal error
    };
    reader.onerror = () => reject(new Error("File read failed")); // i18n-exempt: internal error
    reader.readAsDataURL(file);
  });
}

function bgSwatchClass(bgId: Exclude<ThumbnailBackgroundId, "custom">): string {
  switch (bgId) {
    case "fpl_podcast_blur":
      return "bg-gradient-to-br from-studio-pl-green via-studio-pl-cyan to-studio-pl-violet";
    case "doctor_broadcast_blur":
      return "bg-gradient-to-br from-navy-deep via-navy to-pitch-strong";
    case "pl_blue_violet":
      return "bg-gradient-to-br from-studio-pl-cyan via-fpl-banner-blue to-studio-pl-violet";
    case "pl_pink_plum_bold":
      return "bg-gradient-to-br from-studio-pl-rose via-studio-pl-purple to-studio-pl-plum-dark";
    case "pl_sunset_coral":
      return "bg-gradient-to-br from-studio-pl-orange via-studio-pl-pink to-studio-pl-purple";
    case "fpl_cyber_wave":
      return "bg-gradient-to-br from-studio-pl-violet via-fpl-banner-blue to-pitch";
    case "doctor_navy":
    default:
      return "bg-gradient-to-br from-navy-deep via-navy to-navy-deep";
  }
}

function headlineSwatchMeta(style: ThumbnailHeadlineStyleId): {
  bg: string;
  text: string;
  ring: string;
} {
  switch (style) {
    case "doctor_navy_white":
      return { bg: "bg-navy-deep", text: "text-white", ring: "border-white" };
    case "pitch_mint_navy":
      return { bg: "bg-pitch", text: "text-navy-deep", ring: "border-navy-deep" };
    case "gold_navy":
      return { bg: "bg-gold", text: "text-navy-deep", ring: "border-navy-deep" };
    case "white_dark":
      return {
        bg: "bg-white",
        text: "text-studio-pl-plum-dark",
        ring: "border-studio-pl-plum-dark",
      };
    case "pl_plum_white":
    default:
      return {
        bg: "bg-studio-pl-plum-dark",
        text: "text-white",
        ring: "border-white",
      };
  }
}

function cardThemeSwatchClass(theme: ThumbnailCardThemeId): string {
  switch (theme) {
    case "doctor_mint":
      return "bg-gradient-to-b from-pitch to-navy";
    case "pl_violet":
      return "bg-gradient-to-b from-studio-pl-pink to-studio-pl-violet";
    case "fpl_green":
    default:
      return "bg-gradient-to-b from-studio-pl-green to-studio-pl-teal";
  }
}

function kickerSwatchClass(style: ThumbnailKickerStyleId): string {
  switch (style) {
    case "gold":
      return "bg-gold text-navy-deep";
    case "danger":
      return "bg-danger text-white";
    case "plum":
      return "bg-studio-pl-plum-dark text-white";
    case "pitch":
    default:
      return "bg-pitch text-navy-deep";
  }
}

export function AdminThumbnailStudio({
  locale,
  players,
  currentGwId,
}: {
  locale: Locale;
  players: StudioPlayerItem[];
  currentGwId: number | null;
}) {
  const dict = getDictionary(locale);
  const copy = dict.admin.thumbnails;
  const studioCopy = dict.studio;

  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const [state, setState] = useState<ThumbnailStudioState>(() =>
    createDefaultThumbnailState(players, currentGwId)
  );
  const [activeTab, setActiveTab] = useState<InspectorTab>("players");
  const [assets, setAssets] = useState<ResolvedThumbnailAssets>({
    bgImg: null,
    heroAImg: null,
    heroBImg: null,
    cardImgs: [null, null, null],
  });
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [removingBgKey, setRemovingBgKey] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [draggingHero, setDraggingHero] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const updateState = useCallback((patch: Partial<ThumbnailStudioState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateHero = useCallback(
    (which: "heroA" | "heroB", patch: Partial<ThumbnailHeroSlot>) => {
      setState((prev) => ({
        ...prev,
        [which]: { ...prev[which], ...patch },
      }));
    },
    []
  );

  const updateCard = useCallback(
    (index: 0 | 1 | 2, patch: Partial<ThumbnailMiniCardSlot>) => {
      setState((prev) => {
        const nextCards: [
          ThumbnailMiniCardSlot,
          ThumbnailMiniCardSlot,
          ThumbnailMiniCardSlot,
        ] = [prev.cards[0], prev.cards[1], prev.cards[2]];
        nextCards[index] = { ...nextCards[index], ...patch };
        return { ...prev, cards: nextCards };
      });
    },
    []
  );

  // Dependency signature for asset preloading (avoids re-fetching images on text/slider changes)
  const assetKey = useMemo(
    () =>
      JSON.stringify([
        state.template,
        state.backgroundId,
        state.customBgUrl,
        state.heroA.playerId,
        state.heroA.customPhotoUrl,
        state.heroB.playerId,
        state.heroB.customPhotoUrl,
        state.cardsCount,
        state.cards[0].playerId,
        state.cards[0].customPhotoUrl,
        state.cards[1].playerId,
        state.cards[1].customPhotoUrl,
        state.cards[2].playerId,
        state.cards[2].customPhotoUrl,
      ]),
    [
      state.template,
      state.backgroundId,
      state.customBgUrl,
      state.heroA.playerId,
      state.heroA.customPhotoUrl,
      state.heroB.playerId,
      state.heroB.customPhotoUrl,
      state.cardsCount,
      state.cards,
    ]
  );

  // Preload active images whenever selected players / uploaded photos / backdrop change
  useEffect(() => {
    let cancelled = false;
    setLoadingAssets(true);
    void preloadThumbnailAssets(state, playerMap).then((loaded) => {
      if (!cancelled) {
        setAssets(loaded);
        setLoadingAssets(false);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetKey, playerMap]);

  // Real-time 1:1 WYSIWYG Canvas render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;

    const paint = () => {
      const fmt = THUMBNAIL_FORMATS[state.format];
      if (canvas.width !== fmt.width || canvas.height !== fmt.height) {
        canvas.width = fmt.width;
        canvas.height = fmt.height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      renderThumbnailToCanvas({ ctx, state, playerMap, assets });
    };

    rafId = window.requestAnimationFrame(paint);
    // Re-paint once fonts finish loading on cold visit
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        rafId = window.requestAnimationFrame(paint);
      });
    }

    return () => window.cancelAnimationFrame(rafId);
  }, [state, playerMap, assets]);

  // Direct Canvas drag to reposition Hero A effortlessly
  const handleCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingHero(true);
      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: state.heroA.offsetX,
        origY: state.heroA.offsetY,
      };
    },
    [state.heroA.offsetX, state.heroA.offsetY]
  );

  const handleCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = dragRef.current;
      const canvas = canvasRef.current;
      if (!drag || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
      const nextX = Math.max(-35, Math.min(35, Math.round(drag.origX + dxPct)));
      const nextY = Math.max(-30, Math.min(35, Math.round(drag.origY + dyPct)));
      updateHero("heroA", { offsetX: nextX, offsetY: nextY });
    },
    [updateHero]
  );

  const handleCanvasPointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
        dragRef.current = null;
        setDraggingHero(false);
      }
    },
    []
  );

  const handleUploadSlotPhoto = useCallback(
    async (
      target: PickerTarget,
      file: File
    ) => {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        if (target.kind === "heroA") {
          updateHero("heroA", { customPhotoUrl: dataUrl });
        } else if (target.kind === "heroB") {
          updateHero("heroB", { customPhotoUrl: dataUrl });
        } else {
          updateCard(target.index, { customPhotoUrl: dataUrl });
        }
        toast.success(copy.photoUploadedToast);
      } catch {
        toast.error(copy.photoUploadFailedToast);
      }
    },
    [copy.photoUploadFailedToast, copy.photoUploadedToast, updateCard, updateHero]
  );

  const handleRemoveSlotBg = useCallback(
    async (target: PickerTarget, src: string | null) => {
      if (!src) return;
      const key =
        target.kind === "card" ? `card-${target.index}` : target.kind;
      setRemovingBgKey(key);
      try {
        const cutoutUrl = await removePortraitBackground(src);
        if (target.kind === "heroA") {
          updateHero("heroA", { customPhotoUrl: cutoutUrl, stickerOutline: true });
        } else if (target.kind === "heroB") {
          updateHero("heroB", { customPhotoUrl: cutoutUrl, stickerOutline: true });
        } else {
          updateCard(target.index, { customPhotoUrl: cutoutUrl });
        }
        toast.success(copy.bgRemovedToast);
      } catch {
        toast.error(copy.bgRemoveFailedToast);
      } finally {
        setRemovingBgKey(null);
      }
    },
    [copy.bgRemoveFailedToast, copy.bgRemovedToast, updateCard, updateHero]
  );

  const handleUploadCustomBg = useCallback(
    async (file: File) => {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        updateState({ backgroundId: "custom", customBgUrl: dataUrl });
      } catch {
        toast.error(copy.photoUploadFailedToast);
      }
    },
    [copy.photoUploadFailedToast, updateState]
  );

  const handleDownload = useCallback(async () => {
    setExporting(true);
    try {
      const result = await exportAdminThumbnailPng({ state, playerMap });
      const a = document.createElement("a");
      a.href = result.dataUrl;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success(copy.downloadReadyToast);
    } catch {
      toast.error(copy.exportFailedToast);
    } finally {
      setExporting(false);
    }
  }, [copy.downloadReadyToast, copy.exportFailedToast, playerMap, state]);

  const handleCopyPng = useCallback(async () => {
    setCopying(true);
    try {
      const result = await exportAdminThumbnailPng({ state, playerMap });
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        "ClipboardItem" in window
      ) {
        const item = new window.ClipboardItem({ "image/png": result.blob });
        await navigator.clipboard.write([item]);
        toast.success(copy.copyReadyToast);
      } else {
        throw new Error("Clipboard image unsupported"); // i18n-exempt: internal check
      }
    } catch {
      toast.error(copy.copyFailedToast);
    } finally {
      setCopying(false);
    }
  }, [copy.copyFailedToast, copy.copyReadyToast, playerMap, state]);

  const handleSelectTemplate = useCallback(
    (template: ThumbnailTemplateId) => {
      setState((prev) => {
        if (template === "vs_duel") {
          return {
            ...prev,
            template,
            headlineLine1:
              prev.graphicLocale === "ar" ? copy.presetVsLine1Ar : copy.presetVsLine1En,
            headlineLine2:
              prev.graphicLocale === "ar" ? copy.presetVsLine2Ar : copy.presetVsLine2En,
            showKicker: true,
          };
        }
        if (template === "solo_spotlight") {
          return {
            ...prev,
            template,
            headlineLine1:
              prev.graphicLocale === "ar"
                ? copy.presetSoloLine1Ar
                : copy.presetSoloLine1En,
            headlineLine2:
              prev.graphicLocale === "ar"
                ? copy.presetSoloLine2Ar
                : copy.presetSoloLine2En,
            showKicker: true,
          };
        }
        return {
          ...prev,
          template,
          headlineLine1:
            prev.graphicLocale === "ar"
              ? copy.presetPodcastLine1Ar
              : copy.presetPodcastLine1En,
          headlineLine2:
            prev.graphicLocale === "ar"
              ? copy.presetPodcastLine2Ar
              : copy.presetPodcastLine2En,
          showKicker: false,
        };
      });
    },
    [copy]
  );

  const handleReset = useCallback(() => {
    setState(createDefaultThumbnailState(players, currentGwId));
    toast.success(copy.resetToast);
  }, [copy.resetToast, currentGwId, players]);

  // Searchable Player Picker filtering
  const filteredPlayers = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const list = q
      ? players.filter(
          (p) =>
            p.webName.toLowerCase().includes(q) ||
            (p.webNameAr && p.webNameAr.toLowerCase().includes(q)) ||
            `${p.firstName} ${p.secondName}`.toLowerCase().includes(q) ||
            p.team.shortName.toLowerCase().includes(q) ||
            p.team.name.toLowerCase().includes(q) ||
            (p.team.nameAr && p.team.nameAr.toLowerCase().includes(q))
        )
      : [...players].sort(
          (a, b) =>
            (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0) ||
            b.totalPoints - a.totalPoints
        );
    return list.slice(0, 60);
  }, [pickerQuery, players]);

  const handlePickPlayer = useCallback(
    (player: StudioPlayerItem) => {
      if (!pickerTarget) return;
      if (pickerTarget.kind === "heroA") {
        updateHero("heroA", { playerId: player.id, customPhotoUrl: null });
      } else if (pickerTarget.kind === "heroB") {
        updateHero("heroB", { playerId: player.id, customPhotoUrl: null });
      } else {
        updateCard(pickerTarget.index, {
          playerId: player.id,
          customPhotoUrl: null,
          customName: "",
        });
      }
      setPickerTarget(null);
      setPickerQuery("");
    },
    [pickerTarget, updateCard, updateHero]
  );

  const bgLabel = (bgId: Exclude<ThumbnailBackgroundId, "custom">): string => {
    switch (bgId) {
      case "fpl_podcast_blur":
        return copy.bgFplPodcast;
      case "doctor_broadcast_blur":
        return copy.bgDoctorArena;
      case "doctor_silk_teal":
        return studioCopy.bgDoctorSilkTeal;
      case "doctor_lion_shadow":
        return studioCopy.bgDoctorLionShadow;
      case "fpl_festive_frost":
        return studioCopy.bgFplFestiveFrost;
      case "pl_blue_violet":
        return studioCopy.bgPlBlueViolet;
      case "pl_pink_plum_bold":
        return studioCopy.bgPlPinkPlumBold;
      case "pl_sunset_coral":
        return studioCopy.bgPlSunsetCoral;
      case "fpl_cyber_wave":
        return studioCopy.bgFplCyberWave;
      case "doctor_navy":
      default:
        return studioCopy.bgDoctorNavy;
    }
  };

  const renderHeroControlCard = (
    which: "heroA" | "heroB",
    title: string,
    slot: ThumbnailHeroSlot
  ) => {
    const player =
      slot.playerId !== null ? playerMap.get(slot.playerId) : undefined;
    const previewSrc =
      slot.customPhotoUrl ?? (player ? getPlayerImage(player.code, 110) : null);
    const removing = removingBgKey === which;
    const fileInputId = `thumb-upload-${which}`;

    return (
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-navy-deep">
              {previewSrc ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewSrc}
                  alt=""
                  className="size-full object-contain"
                />
              ) : (
                <UserRound className="size-5 text-white/50" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-micro font-extrabold text-slate-500">
                {title}
              </p>
              <p className="truncate text-xs font-extrabold text-navy-deep">
                {slot.customPhotoUrl
                  ? copy.customPhotoActive
                  : player
                    ? resolveStudioPlayerName(player, locale)
                    : copy.noPlayerSelected}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => updateHero(which, { flipX: !slot.flipX })}
            title={copy.flipHorizontal}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2 text-micro font-bold transition-colors",
              slot.flipX
                ? "border-navy bg-navy text-white"
                : "border-slate-200 bg-white text-slate-700 hover:border-navy"
            )}
          >
            <FlipHorizontal2 className="size-3.5" />
          </button>
        </div>

        {/* Pick Player OR Upload Custom Photo */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setPickerTarget({ kind: which })}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-navy/20 bg-white px-2.5 text-xs font-bold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white"
          >
            <Search className="size-3.5" />
            <span className="truncate">{copy.pickPlayerBtn}</span>
          </button>

          <label
            htmlFor={fileInputId}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 transition-colors hover:border-navy hover:text-navy"
          >
            <ImagePlus className="size-3.5 text-action" />
            <span className="truncate">{copy.uploadPhotoBtn}</span>
            <input
              id={fileInputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadSlotPhoto({ kind: which }, file);
                e.target.value = "";
              }}
            />
          </label>
        </div>

        {/* 1-Click AI Background Removal for custom uploaded photos */}
        {slot.customPhotoUrl ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={removing}
              onClick={() =>
                void handleRemoveSlotBg({ kind: which }, slot.customPhotoUrl)
              }
              className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3 text-xs font-extrabold text-pitch transition-opacity hover:opacity-95 disabled:cursor-wait disabled:opacity-60"
            >
              {removing ? (
                <>
                  <Spinner className="size-3.5 text-pitch" />
                  <span>{copy.removingBgProgress}</span>
                </>
              ) : (
                <>
                  <Scissors className="size-3.5" />
                  <span>{copy.autoRemoveBgBtn}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => updateHero(which, { customPhotoUrl: null })}
              aria-label={copy.clearCustomPhoto}
              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-danger/25 bg-danger/5 text-danger hover:bg-danger/15"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : null}

        {/* Zoom + Sticker Outline Controls */}
        <div className="space-y-2 border-t border-slate-200/80 pt-2.5">
          <div className="flex items-center justify-between text-micro font-bold text-slate-600">
            <span>{copy.zoomLabel}</span>
            <span className="tabular-nums">{Math.round(slot.scale * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.65}
            max={1.9}
            step={0.05}
            value={slot.scale}
            onChange={(e) =>
              updateHero(which, { scale: Number(e.target.value) })
            }
            className="w-full cursor-pointer accent-navy"
          />

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex items-center justify-between text-chip-gw font-bold text-slate-500">
                <span>{copy.posXLabel}</span>
                <span className="tabular-nums">{slot.offsetX}%</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={slot.offsetX}
                onChange={(e) =>
                  updateHero(which, { offsetX: Number(e.target.value) })
                }
                className="w-full cursor-pointer accent-navy"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-chip-gw font-bold text-slate-500">
                <span>{copy.posYLabel}</span>
                <span className="tabular-nums">{slot.offsetY}%</span>
              </div>
              <input
                type="range"
                min={-25}
                max={30}
                step={1}
                value={slot.offsetY}
                onChange={(e) =>
                  updateHero(which, { offsetY: Number(e.target.value) })
                }
                className="w-full cursor-pointer accent-navy"
              />
            </div>
          </div>

          {/* White Sticker Outline Switch & Thickness */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs font-bold text-navy-deep">
              {copy.stickerOutlineLabel}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={slot.stickerOutline}
              onClick={() =>
                updateHero(which, { stickerOutline: !slot.stickerOutline })
              }
              className={cn(
                "relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                slot.stickerOutline ? "bg-pitch" : "bg-slate-300"
              )}
            >
              <span
                className={cn(
                  "block size-4.5 rounded-full bg-white shadow-sm transition-transform",
                  slot.stickerOutline
                    ? "translate-x-4.5 rtl:-translate-x-4.5"
                    : "translate-x-0"
                )}
              />
            </button>
          </div>

          {slot.stickerOutline ? (
            <div>
              <div className="flex items-center justify-between text-chip-gw font-bold text-slate-500">
                <span>{copy.outlineWidthLabel}</span>
                <span className="tabular-nums">{slot.outlineWidth}</span>
              </div>
              <input
                type="range"
                min={6}
                max={22}
                step={1}
                value={slot.outlineWidth}
                onChange={(e) =>
                  updateHero(which, { outlineWidth: Number(e.target.value) })
                }
                className="w-full cursor-pointer accent-navy"
              />
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const fmtMeta = THUMBNAIL_FORMATS[state.format];

  return (
    <div className="space-y-5 py-6">
      {/* Page Header + Primary Export Actions */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-xl bg-navy text-pitch">
              <Sparkles className="size-4" />
            </span>
            <h1 className="font-heading text-xl font-black tracking-tight text-navy-deep sm:text-2xl">
              {copy.title}
            </h1>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-600 sm:text-sm">
            {copy.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:border-navy hover:text-navy"
          >
            <RotateCcw className="size-3.5" />
            <span>{copy.resetBtn}</span>
          </button>

          <button
            type="button"
            disabled={copying}
            onClick={() => void handleCopyPng()}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-navy/20 bg-navy/5 px-3.5 text-xs font-extrabold text-navy transition-colors hover:bg-navy hover:text-white disabled:opacity-60"
          >
            {copying ? (
              <Spinner className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
            <span>{copy.copyImageBtn}</span>
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleDownload()}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-pitch px-4 text-xs font-black text-navy-deep shadow-sm transition-all hover:bg-pitch-hover active:scale-98 disabled:opacity-60"
          >
            {exporting ? (
              <Spinner className="size-4 text-navy-deep" />
            ) : (
              <Download className="size-4" />
            )}
            <span>{copy.downloadPngBtn}</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Live Interactive Canvas + Focused Inspector */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
        {/* LEFT/MAIN: Sticky Live 1:1 WYSIWYG Canvas Preview */}
        <div className="space-y-3 xl:sticky xl:top-4">
          {/* Quick Template + Format + Side Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
            {/* 3 Templates */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "podcast_cards", label: copy.tplPodcastCards, icon: LayoutTemplate },
                  { id: "vs_duel", label: copy.tplVsDuel, icon: Swords },
                  { id: "solo_spotlight", label: copy.tplSoloSpotlight, icon: Sparkles },
                ] as const
              ).map((tpl) => {
                const Icon = tpl.icon;
                const active = state.template === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl.id)}
                    className={cn(
                      "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-colors",
                      active
                        ? "bg-navy text-pitch shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200/70 hover:text-navy"
                    )}
                  >
                    <Icon className="size-3.5" />
                    <span>{tpl.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Format + Language + Flip Hero */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
                {(Object.keys(THUMBNAIL_FORMATS) as ThumbnailFormatId[]).map(
                  (fmt) => {
                    const active = state.format === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => updateState({ format: fmt })}
                        className={cn(
                          "cursor-pointer rounded-lg px-2.5 py-1.5 text-micro font-extrabold tabular-nums transition-colors",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "text-slate-600 hover:text-navy"
                        )}
                      >
                        {THUMBNAIL_FORMATS[fmt].ratioLabel}
                      </button>
                    );
                  }
                )}
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
                {(["ar", "en"] as Locale[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => updateState({ graphicLocale: lang })}
                    className={cn(
                      "cursor-pointer rounded-lg px-2.5 py-1.5 text-micro font-extrabold transition-colors",
                      state.graphicLocale === lang
                        ? "bg-navy text-white shadow-xs"
                        : "text-slate-600 hover:text-navy"
                    )}
                  >
                    {lang === "ar"
                      ? copy.langAr
                      : "EN" /* i18n-exempt: language code */}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  updateState({
                    heroSide: state.heroSide === "right" ? "left" : "right",
                  })
                }
                title={copy.flipSideBtn}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-micro font-bold text-navy transition-colors hover:border-navy"
              >
                <FlipHorizontal2 className="size-3.5" />
                <span className="hidden sm:inline">{copy.flipSideBtn}</span>
              </button>
            </div>
          </div>

          {/* Interactive Live Canvas Stage */}
          <div className="relative flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-navy-deep/95 p-3 shadow-md sm:p-5">
            <div
              style={{
                aspectRatio: `${fmtMeta.width} / ${fmtMeta.height}`,
              }}
              className={cn(
                "relative w-full overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/15",
                state.format === "youtube_16_9"
                  ? "max-w-4xl"
                  : state.format === "square_1_1"
                    ? "max-w-xl"
                    : "max-w-md"
              )}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerEnd}
                onPointerCancel={handleCanvasPointerEnd}
                className={cn(
                  "block size-full touch-none select-none",
                  draggingHero ? "cursor-grabbing" : "cursor-grab"
                )}
              />

              {loadingAssets ? (
                <div className="pointer-events-none absolute top-3 end-3 inline-flex items-center gap-1.5 rounded-full bg-navy-deep/80 px-3 py-1 text-micro font-bold text-white backdrop-blur-xs">
                  <Spinner className="size-3 text-pitch" />
                  <span>{copy.renderingPreview}</span>
                </div>
              ) : null}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-micro font-semibold text-white/70">
              <span className="inline-flex items-center gap-1.5">
                <Move className="size-3.5 text-pitch" />
                <span>{copy.dragHeroHint}</span>
              </span>
              <span className="text-white/30">•</span>
              <span className="tabular-nums text-white/80">
                {`${fmtMeta.width * 2} × ${fmtMeta.height * 2} PNG` /* i18n-exempt: pixel dimensions */}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT: Focused 3-Tab Studio Inspector */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {/* Inspector Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 p-1.5">
            {(
              [
                { id: "players", label: copy.tabPlayers, icon: UserRound },
                { id: "text", label: copy.tabText, icon: Type },
                { id: "backdrop", label: copy.tabBackdrop, icon: Palette },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition-colors",
                    active
                      ? "bg-navy text-white shadow-xs"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="max-h-[72vh] space-y-4 overflow-y-auto p-4">
            {/* TAB 1: PLAYERS & PHOTOS */}
            {activeTab === "players" ? (
              <div className="space-y-4">
                {renderHeroControlCard(
                  "heroA", // i18n-exempt: internal slot id
                  copy.heroMainLabel,
                  state.heroA
                )}

                {state.template === "vs_duel"
                  ? renderHeroControlCard(
                      "heroB", // i18n-exempt: internal slot id
                      copy.heroSecondLabel,
                      state.heroB
                    )
                  : null}

                {/* Mini FPL Cards Section (Template 1: Podcast Cards) */}
                {state.template === "podcast_cards" ? (
                  <div className="space-y-3 border-t border-slate-200 pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-navy-deep">
                        <Layers className="size-3.5 text-pitch-strong" />
                        <span>{copy.cardsSectionLabel}</span>
                      </span>

                      <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                        {([1, 2, 3] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => updateState({ cardsCount: cnt })}
                            className={cn(
                              "cursor-pointer rounded-md px-2.5 py-1 text-micro font-extrabold tabular-nums transition-colors",
                              state.cardsCount === cnt
                                ? "bg-navy text-white"
                                : "text-slate-600 hover:text-navy"
                            )}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Card Color Theme */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {THUMBNAIL_CARD_THEMES.map((theme) => {
                        const active = state.cardTheme === theme;
                        const label =
                          theme === "doctor_mint"
                            ? copy.cardThemeDoctorMint
                            : theme === "pl_violet"
                              ? copy.cardThemePlViolet
                              : copy.cardThemeFplGreen;
                        return (
                          <button
                            key={theme}
                            type="button"
                            onClick={() => updateState({ cardTheme: theme })}
                            className={cn(
                              "flex cursor-pointer items-center gap-1.5 rounded-xl border p-2 text-start text-chip-gw font-extrabold transition-all",
                              active
                                ? "border-navy bg-navy/5 text-navy-deep ring-1 ring-navy"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            )}
                          >
                            <span
                              className={cn(
                                "size-4 shrink-0 rounded-md",
                                cardThemeSwatchClass(theme)
                              )}
                            />
                            <span className="truncate">{label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Individual Mini Cards */}
                    {([0, 1, 2] as const)
                      .slice(0, state.cardsCount)
                      .map((idx) => {
                        const card = state.cards[idx];
                        const player =
                          card.playerId !== null
                            ? playerMap.get(card.playerId)
                            : undefined;
                        const previewSrc =
                          card.customPhotoUrl ??
                          (player ? getPlayerImage(player.code, 110) : null);
                        const cardUploadId = `thumb-card-upload-${idx}`;
                        const removingCard = removingBgKey === `card-${idx}`;

                        return (
                          <div
                            key={card.uid}
                            className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-studio-pl-teal/20">
                                  {previewSrc ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                      src={previewSrc}
                                      alt=""
                                      className="size-full object-contain"
                                    />
                                  ) : (
                                    <UserRound className="size-4 text-slate-400" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-chip-gw font-extrabold text-slate-400">
                                    {copy.cardItemLabel} #{idx + 1}
                                  </p>
                                  <p className="truncate text-xs font-extrabold text-navy-deep">
                                    {card.customName.trim() ||
                                      (player
                                        ? resolveStudioPlayerName(player, locale)
                                        : copy.noPlayerSelected)}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPickerTarget({ kind: "card", index: idx })
                                  }
                                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-chip-gw font-bold text-navy hover:border-navy hover:bg-navy hover:text-white"
                                >
                                  <Search className="size-3" />
                                  <span>{copy.changePlayerShort}</span>
                                </button>

                                <label
                                  htmlFor={cardUploadId}
                                  title={copy.uploadPhotoBtn}
                                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-action hover:border-navy"
                                >
                                  <ImagePlus className="size-3.5" />
                                  <input
                                    id={cardUploadId}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="hidden"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      if (file)
                                        void handleUploadSlotPhoto(
                                          { kind: "card", index: idx },
                                          file
                                        );
                                      e.target.value = "";
                                    }}
                                  />
                                </label>
                              </div>
                            </div>

                            {card.customPhotoUrl ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={removingCard}
                                  onClick={() =>
                                    void handleRemoveSlotBg(
                                      { kind: "card", index: idx },
                                      card.customPhotoUrl
                                    )
                                  }
                                  className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-navy px-2 text-chip-gw font-extrabold text-pitch disabled:opacity-60"
                                >
                                  {removingCard ? (
                                    <Spinner className="size-3 text-pitch" />
                                  ) : (
                                    <Scissors className="size-3" />
                                  )}
                                  <span>{copy.autoRemoveBgBtn}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCard(idx, { customPhotoUrl: null })
                                  }
                                  aria-label={copy.clearCustomPhoto}
                                  className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-danger/20 bg-danger/5 text-danger"
                                >
                                  <X className="size-3.5" />
                                </button>
                              </div>
                            ) : null}

                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                maxLength={22}
                                value={card.customName}
                                onChange={(e) =>
                                  updateCard(idx, { customName: e.target.value })
                                }
                                placeholder={
                                  player
                                    ? resolveStudioPlayerName(
                                        player,
                                        state.graphicLocale
                                      )
                                    : copy.cardNamePlaceholder
                                }
                                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:bg-white focus:outline-none"
                              />
                              <input
                                type="text"
                                maxLength={16}
                                value={card.subText}
                                onChange={(e) =>
                                  updateCard(idx, { subText: e.target.value })
                                }
                                placeholder={copy.cardSubtextPlaceholder}
                                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:bg-white focus:outline-none"
                              />
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* TAB 2: HEADLINES & BADGES */}
            {activeTab === "text" ? (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-navy-deep">
                      {copy.headlineLine1Label}
                    </label>
                    <input
                      type="text"
                      maxLength={28}
                      value={state.headlineLine1}
                      onChange={(e) =>
                        updateState({ headlineLine1: e.target.value })
                      }
                      placeholder={copy.headlineLine1Placeholder}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-extrabold text-navy-deep focus:border-navy focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-navy-deep">
                      {copy.headlineLine2Label}
                    </label>
                    <input
                      type="text"
                      maxLength={28}
                      value={state.headlineLine2}
                      onChange={(e) =>
                        updateState({ headlineLine2: e.target.value })
                      }
                      placeholder={copy.headlineLine2Placeholder}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-black text-navy-deep focus:border-navy focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Headline Sticker Style Presets */}
                <div>
                  <p className="mb-1.5 text-xs font-extrabold text-navy-deep">
                    {copy.headlineStyleLabel}
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {THUMBNAIL_HEADLINE_STYLES.map((st) => {
                      const active = state.headlineStyle === st;
                      const sw = headlineSwatchMeta(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => updateState({ headlineStyle: st })}
                          className={cn(
                            "flex h-11 cursor-pointer items-center justify-center rounded-xl border-2 font-black text-sm transition-transform active:scale-95",
                            sw.bg,
                            sw.text,
                            active
                              ? "border-pitch ring-2 ring-navy"
                              : "border-slate-200 opacity-85 hover:opacity-100"
                          )}
                        >
                          {"Aa" /* i18n-exempt: typography sample glyph */}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Headline Size, Tilt & Vertical Position */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <div>
                    <div className="flex items-center justify-between text-micro font-bold text-slate-600">
                      <span>{copy.headlineSizeLabel}</span>
                      <span className="tabular-nums">
                        {Math.round(state.headlineScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.7}
                      max={1.35}
                      step={0.05}
                      value={state.headlineScale}
                      onChange={(e) =>
                        updateState({ headlineScale: Number(e.target.value) })
                      }
                      className="w-full cursor-pointer accent-navy"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-micro font-bold text-slate-600">
                      <span>{copy.headlineTiltLabel}</span>
                      <span className="tabular-nums">{state.headlineTilt}°</span>
                    </div>
                    <input
                      type="range"
                      min={-6}
                      max={6}
                      step={0.5}
                      value={state.headlineTilt}
                      onChange={(e) =>
                        updateState({ headlineTilt: Number(e.target.value) })
                      }
                      className="w-full cursor-pointer accent-navy"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-micro font-bold text-slate-600">
                      <span>{copy.headlinePosYLabel}</span>
                      <span className="tabular-nums">
                        {state.headlineOffsetY}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-20}
                      max={16}
                      step={1}
                      value={state.headlineOffsetY}
                      onChange={(e) =>
                        updateState({ headlineOffsetY: Number(e.target.value) })
                      }
                      className="w-full cursor-pointer accent-navy"
                    />
                  </div>
                </div>

                {/* Optional Kicker Badge + VS Badge */}
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-navy-deep">
                      {copy.kickerToggleLabel}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.showKicker}
                      onClick={() =>
                        updateState({ showKicker: !state.showKicker })
                      }
                      className={cn(
                        "relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                        state.showKicker ? "bg-pitch" : "bg-slate-300"
                      )}
                    >
                      <span
                        className={cn(
                          "block size-4.5 rounded-full bg-white shadow-sm transition-transform",
                          state.showKicker
                            ? "translate-x-4.5 rtl:-translate-x-4.5"
                            : "translate-x-0"
                        )}
                      />
                    </button>
                  </div>

                  {state.showKicker ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        maxLength={24}
                        value={state.kickerText}
                        onChange={(e) =>
                          updateState({ kickerText: e.target.value })
                        }
                        placeholder={copy.kickerPlaceholder}
                        className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-extrabold text-navy-deep focus:border-navy focus:outline-none"
                      />
                      <div className="grid grid-cols-4 gap-1.5">
                        {THUMBNAIL_KICKER_STYLES.map((ks) => (
                          <button
                            key={ks}
                            type="button"
                            onClick={() => updateState({ kickerStyle: ks })}
                            className={cn(
                              "h-7 cursor-pointer rounded-lg text-chip-gw font-black transition-all",
                              kickerSwatchClass(ks),
                              state.kickerStyle === ks
                                ? "ring-2 ring-navy ring-offset-1"
                                : "opacity-75 hover:opacity-100"
                            )}
                          >
                            {state.kickerText.slice(0, 6) ||
                              "GW" /* i18n-exempt: short badge sample */}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {state.template === "vs_duel" ? (
                    <div className="border-t border-slate-200/80 pt-2.5">
                      <label className="mb-1 block text-xs font-extrabold text-navy-deep">
                        {copy.vsBadgeLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={5}
                        value={state.vsBadgeText}
                        onChange={(e) =>
                          updateState({ vsBadgeText: e.target.value })
                        }
                        className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-navy-deep focus:border-navy focus:outline-none"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* TAB 3: BACKDROP & BRANDING */}
            {activeTab === "backdrop" ? (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-xs font-extrabold text-navy-deep">
                    {copy.backdropPresetsLabel}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {THUMBNAIL_BACKGROUND_PRESETS.map((bg) => {
                      const active = state.backgroundId === bg.id;
                      const staticImg = bg.studioBgId
                        ? STUDIO_IMAGE_BACKGROUND_URLS[bg.studioBgId]
                        : undefined;
                      return (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() => updateState({ backgroundId: bg.id })}
                          className={cn(
                            "group relative h-16 cursor-pointer overflow-hidden rounded-xl border-2 text-start transition-transform active:scale-98",
                            active
                              ? "border-pitch ring-2 ring-navy"
                              : "border-slate-200 hover:border-navy/40"
                          )}
                        >
                          {staticImg ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={staticImg}
                              alt=""
                              className="absolute inset-0 size-full object-cover"
                            />
                          ) : (
                            <span
                              className={cn(
                                "absolute inset-0",
                                bgSwatchClass(bg.id)
                              )}
                            />
                          )}
                          <span className="absolute inset-x-1.5 bottom-1 truncate rounded-md bg-navy-deep/70 px-1.5 py-0.5 text-chip-gw font-bold text-white backdrop-blur-xs">
                            {bgLabel(bg.id)}
                          </span>
                          {active ? (
                            <span className="absolute top-1 end-1 flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs">
                              <Check className="size-3 stroke-[3]" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Background Upload + Blur Slider */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs font-extrabold text-navy-deep">
                    {copy.customBgLabel}
                  </p>
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadCustomBg(file);
                      e.target.value = "";
                    }}
                  />
                  {state.customBgUrl ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateState({ backgroundId: "custom" })
                          }
                          className={cn(
                            "h-10 w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2",
                            state.backgroundId === "custom"
                              ? "border-pitch ring-1 ring-navy"
                              : "border-slate-200"
                          )}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={state.customBgUrl}
                            alt=""
                            className="size-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => bgFileInputRef.current?.click()}
                          className="h-9 flex-1 cursor-pointer rounded-xl border border-slate-200 bg-white text-xs font-bold text-navy hover:border-navy"
                        >
                          {copy.changeBgBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateState({
                              customBgUrl: null,
                              backgroundId:
                                state.backgroundId === "custom"
                                  ? "fpl_podcast_blur"
                                  : state.backgroundId,
                            })
                          }
                          aria-label={copy.clearCustomPhoto}
                          className="flex size-9 cursor-pointer items-center justify-center rounded-xl border border-danger/20 bg-danger/5 text-danger"
                        >
                          <X className="size-4" />
                        </button>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-micro font-bold text-slate-600">
                          <span>{copy.customBgBlurLabel}</span>
                          <span className="tabular-nums">
                            {state.customBgBlur}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={24}
                          step={1}
                          value={state.customBgBlur}
                          onChange={(e) =>
                            updateState({
                              customBgBlur: Number(e.target.value),
                            })
                          }
                          className="w-full cursor-pointer accent-navy"
                        />
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => bgFileInputRef.current?.click()}
                      className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white text-xs font-bold text-navy hover:border-navy"
                    >
                      <ImagePlus className="size-4 text-action" />
                      <span>{copy.uploadBgBtn}</span>
                    </button>
                  )}
                </div>

                {/* Brand Badge Controls */}
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-navy-deep">
                      {copy.brandBadgeToggle}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.showBrandBadge}
                      onClick={() =>
                        updateState({ showBrandBadge: !state.showBrandBadge })
                      }
                      className={cn(
                        "relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                        state.showBrandBadge ? "bg-pitch" : "bg-slate-300"
                      )}
                    >
                      <span
                        className={cn(
                          "block size-4.5 rounded-full bg-white shadow-sm transition-transform",
                          state.showBrandBadge
                            ? "translate-x-4.5 rtl:-translate-x-4.5"
                            : "translate-x-0"
                        )}
                      />
                    </button>
                  </div>

                  {state.showBrandBadge ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: "top_left", label: copy.cornerTopLeft },
                          { id: "top_right", label: copy.cornerTopRight },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => updateState({ brandCorner: c.id })}
                          className={cn(
                            "cursor-pointer rounded-xl border py-2 text-xs font-bold transition-colors",
                            state.brandCorner === c.id
                              ? "border-navy bg-navy text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:border-navy"
                          )}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Searchable 600+ PL Player Picker Dialog */}
      <Dialog
        open={pickerTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPickerTarget(null);
            setPickerQuery("");
          }
        }}
      >
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <DialogHeader className="border-b border-slate-200 px-4 py-3">
            <DialogTitle className="text-base font-extrabold text-navy-deep">
              {copy.pickerModalTitle}
            </DialogTitle>
          </DialogHeader>

          <div className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder={copy.pickerSearchPlaceholder}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 ps-9 pe-3 text-sm font-semibold text-navy-deep focus:border-navy focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-3 max-h-80 space-y-1 overflow-y-auto overscroll-contain pe-1">
              {filteredPlayers.map((p) => {
                const photo = getPlayerImage(p.code, 110);
                const badge = getTeamBadge(p.team.code);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handlePickPlayer(p)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-transparent px-2.5 py-2 text-start transition-colors hover:border-slate-200 hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                        {photo ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={photo}
                            alt=""
                            className="size-full object-contain"
                          />
                        ) : (
                          <UserRound className="size-4 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-navy-deep">
                          {resolveStudioPlayerName(p, locale)}
                        </p>
                        <div className="flex items-center gap-1.5 text-micro font-semibold text-slate-500">
                          {badge ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={badge}
                              alt=""
                              className="size-3.5 object-contain"
                            />
                          ) : null}
                          <span>{p.team.shortName}</span>
                          <span>•</span>
                          <span>{p.positionShort}</span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-navy/6 px-2 py-1 text-micro font-extrabold tabular-nums text-navy">
                      {p.totalPoints}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
