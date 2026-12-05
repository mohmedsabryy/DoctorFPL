"use client";

import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

export function ImageLightboxDialog({
  src,
  alt,
  locale,
  onClose,
}: {
  src: string | null;
  alt: string;
  locale: Locale;
  onClose: () => void;
}) {
  const copy = getDictionary(locale).news;
  const open = Boolean(src);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) onClose();
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-navy-deep/92 backdrop-blur-md data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 outline-none sm:p-6 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <DialogPrimitive.Title className="sr-only">
            {alt || copy.zoomImageAria}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {copy.closeLightboxAria}
          </DialogPrimitive.Description>

          <DialogPrimitive.Close
            aria-label={copy.closeLightboxAria}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="fixed top-3 end-3 z-10 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-navy/90 text-white shadow-lg transition-colors hover:bg-navy-light focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:top-5 sm:end-5"
          >
            <X aria-hidden="true" className="size-5" />
          </DialogPrimitive.Close>

          {src ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={src}
              alt={alt}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[88dvh] max-w-[95vw] cursor-default rounded-xl object-contain shadow-2xl select-none"
            />
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
