"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  computeBalancedPairFractions,
  injectBalancedPairStyles,
} from "@/lib/editorial-split";
import { cn } from "@/lib/utils";

type ZoomedImageState = {
  src: string;
  alt: string;
};

/**
 * Renders sanitized editorial HTML inside `.editorial-prose` with:
 * 1. Deterministic SSR-safe proportional width weighting on `data-image-pair`
 *    blocks so side-by-side images of any aspect ratio align at the exact same
 *    height with zero cropping and zero letterboxing.
 * 2. Client `naturalWidth`/`naturalHeight` fallback so legacy posts published
 *    without saved `width`/`height` attributes also balance automatically.
 * 3. Optional 1-tap full-screen lightbox zoom on editorial photos (skipping
 *    images inside links such as inline FPL player cards).
 */
export function EditorialHtmlContent({
  html,
  dir,
  className,
  locale = "ar",
  zoomable = false,
}: {
  html: string;
  dir?: "rtl" | "ltr";
  className?: string;
  locale?: Locale;
  zoomable?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoomed, setZoomed] = useState<ZoomedImageState | null>(null);

  const preparedHtml = useMemo(() => injectBalancedPairStyles(html), [html]);
  const newsCopy = getDictionary(locale).news;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const pairs = root.querySelectorAll<HTMLDivElement>(
      'div[data-image-pair="true"]'
    );
    if (pairs.length === 0) return;

    const cleanups: Array<() => void> = [];

    for (const pairEl of pairs) {
      const imgs = pairEl.querySelectorAll("img");
      const imgA = imgs[0];
      const imgB = imgs[1];
      if (!imgA || !imgB) continue;

      const applyBalance = () => {
        const wA =
          imgA.naturalWidth || Number.parseInt(imgA.getAttribute("width") ?? "", 10) || 0;
        const hA =
          imgA.naturalHeight || Number.parseInt(imgA.getAttribute("height") ?? "", 10) || 0;
        const wB =
          imgB.naturalWidth || Number.parseInt(imgB.getAttribute("width") ?? "", 10) || 0;
        const hB =
          imgB.naturalHeight || Number.parseInt(imgB.getAttribute("height") ?? "", 10) || 0;

        const fractions = computeBalancedPairFractions(wA, hA, wB, hB);
        if (!fractions) return;

        pairEl.style.setProperty("--pair-ratio-a", fractions.frA);
        pairEl.style.setProperty("--pair-ratio-b", fractions.frB);
      };

      applyBalance();

      for (const img of [imgA, imgB]) {
        if (!img.complete || img.naturalWidth === 0) {
          img.addEventListener("load", applyBalance, { once: true });
          cleanups.push(() => img.removeEventListener("load", applyBalance));
        }
      }
    }

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [preparedHtml]);

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!zoomable) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    if (target.closest("a")) return;

    const src = target.currentSrc || target.getAttribute("src") || "";
    if (!src) return;

    setZoomed({
      src,
      alt: target.getAttribute("alt") ?? "",
    });
  };

  return (
    <>
      <div
        ref={containerRef}
        dir={dir}
        onClick={zoomable ? handleClick : undefined}
        className={cn(
          "editorial-prose",
          zoomable && "editorial-prose-zoomable",
          className
        )}
        dangerouslySetInnerHTML={{ __html: preparedHtml }}
      />

      {zoomable ? (
        <Dialog
          open={Boolean(zoomed)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setZoomed(null);
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="w-fit max-w-[calc(100vw-var(--dialog-inset))] gap-2 border-0 bg-transparent p-0 shadow-none sm:max-w-[calc(100vw-var(--dialog-inset))] sm:p-0"
          >
            <DialogTitle className="sr-only">
              {zoomed?.alt || newsCopy.zoomImageAria}
            </DialogTitle>

            <div className="flex justify-end">
              <DialogClose
                aria-label={newsCopy.closeLightboxAria}
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-navy-deep/90 text-white shadow-lg backdrop-blur-xs transition-colors hover:bg-navy focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-5" />
              </DialogClose>
            </div>

            {zoomed ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={zoomed.src}
                alt={zoomed.alt || newsCopy.zoomImageAria}
                className="mx-auto max-h-[85dvh] max-w-full rounded-xl bg-navy-deep/40 object-contain shadow-2xl"
              />
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
