"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Move, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { getDictionary } from "@/i18n/dictionaries";
import { toastError } from "@/lib/toast";

const PRESETS = {
  article: {
    aspect: 16 / 10,
    width: 1200,
    height: 750,
    mime: "image/webp" as const,
    ext: "webp",
    folder: "covers",
    aspectClass: "aspect-16/10",
  },
  social: {
    aspect: 1200 / 630,
    width: 1200,
    height: 630,
    mime: "image/jpeg" as const,
    ext: "jpg",
    folder: "covers",
    aspectClass: "aspect-[1200/630]",
  },
} as const;

type CoverCropPreset = keyof typeof PRESETS;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Interactive Cover Image Drag-to-Position & Zoom Cropper.
 * Supports `article` (16:10 WebP) and `social` (1200×630 JPEG for X/Facebook/WhatsApp cards).
 */
export function CoverCropDialog({
  open,
  onOpenChange,
  sourceUrl,
  onCropped,
  preset = "article",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceUrl: string | null;
  onCropped: (uploadedUrl: string) => void;
  preset?: CoverCropPreset;
}) {
  const cfg = PRESETS[preset];
  const TARGET_ASPECT = cfg.aspect;
  const EXPORT_W = cfg.width;
  const EXPORT_H = cfg.height;
  const dict = getDictionary("ar");
  const copy = dict.admin.editor;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imgObjRef = useRef<HTMLImageElement | null>(null);

  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  // Normalized center offset in [-1, 1] where (0, 0) = dead center
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open || !sourceUrl) return;
    let cancelled = false;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setImgDims(null);

    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      imgObjRef.current = img;
      setImgDims({
        w: img.naturalWidth || 1200,
        h: img.naturalHeight || 750,
      });
    };
    img.onerror = () => {
      if (!cancelled) {
        toastError("crop-load-error", copy.uploadErrorGeneric);
      }
    };
    img.src = sourceUrl;

    return () => {
      cancelled = true;
    };
  }, [open, sourceUrl, copy.uploadErrorGeneric]);

  // Compute rendered cover scale & maximum pan travel in viewport pixels
  const computeLayout = (boxW: number, boxH: number) => {
    if (!imgDims) {
      return { drawW: boxW, drawH: boxH, maxShiftX: 0, maxShiftY: 0 };
    }
    const imgAspect = imgDims.w / imgDims.h;
    let baseW = boxW;
    let baseH = boxH;
    if (imgAspect > TARGET_ASPECT) {
      baseH = boxH;
      baseW = boxH * imgAspect;
    } else {
      baseW = boxW;
      baseH = boxW / imgAspect;
    }
    const drawW = baseW * zoom;
    const drawH = baseH * zoom;
    const maxShiftX = Math.max(0, (drawW - boxW) / 2);
    const maxShiftY = Math.max(0, (drawH - boxH) / 2);
    return { drawW, drawH, maxShiftX, maxShiftY };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgDims) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const { maxShiftX, maxShiftY } = computeLayout(rect.width, rect.height);

    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;

    const nextPanX =
      maxShiftX > 0
        ? clamp(dragStartRef.current.startPanX + dx / maxShiftX, -1, 1)
        : 0;
    const nextPanY =
      maxShiftY > 0
        ? clamp(dragStartRef.current.startPanY + dy / maxShiftY, -1, 1)
        : 0;

    setPan({ x: nextPanX, y: nextPanY });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleSaveCrop = async () => {
    const img = imgObjRef.current;
    if (!img || !imgDims) return;
    setIsSaving(true);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = EXPORT_W;
      canvas.height = EXPORT_H;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        toastError("crop-ctx-error", copy.uploadErrorGeneric);
        return;
      }

      const { drawW, drawH, maxShiftX, maxShiftY } = computeLayout(
        EXPORT_W,
        EXPORT_H
      );
      const offsetX = (EXPORT_W - drawW) / 2 + pan.x * maxShiftX;
      const offsetY = (EXPORT_H - drawH) / 2 + pan.y * maxShiftY;

      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), cfg.mime, 0.9)
      );
      if (!blob) {
        toastError("crop-blob-error", copy.uploadErrorGeneric);
        return;
      }

      const file = new File([blob], `cover-${Date.now()}.${cfg.ext}`, {
        type: cfg.mime,
      });
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", cfg.folder);
      formData.append("width", String(EXPORT_W));
      formData.append("height", String(EXPORT_H));

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        media?: { url: string };
      };

      if (!res.ok || !json.ok || !json.media?.url) {
        toastError("crop-upload-error", copy.uploadErrorGeneric);
        return;
      }

      onCropped(json.media.url);
      onOpenChange(false);
    } catch {
      toastError("crop-upload-error", copy.uploadErrorGeneric);
    } finally {
      setIsSaving(false);
    }
  };

  // Compute CSS percentage transform for smooth 60fps preview
  const previewStyle = (() => {
    if (!imgDims) return {};
    const imgAspect = imgDims.w / imgDims.h;
    const widthPct =
      imgAspect > TARGET_ASPECT ? (imgAspect / TARGET_ASPECT) * 100 : 100;
    const heightPct =
      imgAspect > TARGET_ASPECT ? 100 : (TARGET_ASPECT / imgAspect) * 100;

    const scaledW = widthPct * zoom;
    const scaledH = heightPct * zoom;
    const extraW = Math.max(0, (scaledW - 100) / 2);
    const extraH = Math.max(0, (scaledH - 100) / 2);

    const leftPct = 50 - scaledW / 2 + pan.x * extraW;
    const topPct = 50 - scaledH / 2 + pan.y * extraH;

    return {
      width: `${scaledW}%`,
      height: `${scaledH}%`,
      left: `${leftPct}%`,
      top: `${topPct}%`,
    };
  })();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir="rtl"
        className="grid-cols-1 overflow-x-hidden sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-extrabold text-navy">
            {copy.cropModalTitle}
          </DialogTitle>
          <DialogDescription>{copy.cropModalHint}</DialogDescription>
        </DialogHeader>

        {/* Interactive 16:10 Crop Frame */}
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`post-media-stage relative ${cfg.aspectClass} w-full cursor-grab touch-none overflow-hidden rounded-2xl border border-slate-300 select-none active:cursor-grabbing`}
        >
          {sourceUrl && imgDims ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={sourceUrl}
              alt={copy.coverFallbackAlt}
              draggable={false}
              style={previewStyle}
              className="pointer-events-none absolute max-w-none object-fill"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white">
              <Spinner className="size-6" />
            </div>
          )}

          {/* Bottom Fade Guide showing where post headline sits */}
          <div
            aria-hidden="true"
            className="post-media-fade pointer-events-none absolute inset-x-0 bottom-0 h-2/5 opacity-75"
          />

          <div className="pointer-events-none absolute start-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-navy-deep/80 px-2.5 py-1 text-micro font-bold text-white backdrop-blur-xs">
            <Move aria-hidden="true" className="size-3 text-pitch" />
            <span>{copy.repositionCover}</span>
          </div>
        </div>

        {/* Zoom Slider */}
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <ZoomIn aria-hidden="true" className="size-4 shrink-0 text-navy" />
          <span className="text-xs font-extrabold text-navy">
            {copy.cropZoomLabel}
          </span>
          <input
            type="range"
            min="1"
            max="2.4"
            step="0.02"
            value={zoom}
            aria-label={copy.cropZoomLabel}
            onChange={(e) => setZoom(Number.parseFloat(e.target.value))}
            className="players-price-slider flex-1 cursor-pointer"
          />
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={() => onOpenChange(false)}
          >
            {dict.common.cancel}
          </Button>
          <Button
            type="button"
            variant="pitch"
            disabled={isSaving || !imgDims}
            onClick={handleSaveCrop}
            className="gap-1.5 rounded-xl font-extrabold"
          >
            {isSaving ? (
              <Spinner className="size-4" />
            ) : (
              <Check aria-hidden="true" className="size-4" />
            )}
            <span>{copy.cropApply}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
