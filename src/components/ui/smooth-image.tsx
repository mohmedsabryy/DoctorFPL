"use client";

import {
  useEffect,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type SyntheticEvent,
} from "react";
import { cn } from "@/lib/utils";

type SmoothImageProps = ImgHTMLAttributes<HTMLImageElement> & {
  tone?: "light" | "dark";
  wrapperClassName?: string;
};

/**
 * Lightweight, zero-overhead image wrapper that displays a calm GPU-composited
 * shimmer skeleton while loading and smoothly fades the decoded image in over
 * 240ms. Already-cached images (`img.complete`) reveal instantaneously with
 * zero flash, and the shimmer layer unmounts immediately once loaded.
 */
export function SmoothImage({
  src,
  alt = "",
  tone = "light",
  wrapperClassName,
  className,
  onLoad,
  onError,
  ...rest
}: SmoothImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const srcKey = typeof src === "string" ? src : "";
  const isLoaded = Boolean(srcKey) && loadedSrc === srcKey;

  useEffect(() => {
    const el = imgRef.current;
    if (!el || !srcKey) return;
    if (el.complete && el.naturalWidth > 0) {
      setLoadedSrc(srcKey);
    }
  }, [srcKey]);

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    if (srcKey) setLoadedSrc(srcKey);
    onLoad?.(event);
  };

  const handleError = (event: SyntheticEvent<HTMLImageElement>) => {
    if (srcKey) setLoadedSrc(srcKey);
    onError?.(event);
  };

  return (
    <span
      className={cn(
        "relative block size-full overflow-hidden",
        wrapperClassName
      )}
    >
      {!isLoaded ? (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0",
            tone === "dark" ? "img-shimmer-dark" : "img-shimmer-light"
          )}
        />
      ) : null}

      {/* eslint-disable-next-line @next/next/no-img-element -- Unoptimized R2/CDN images with GPU shimmer + smooth decode fade */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        onLoad={handleLoad}
        onError={handleError}
        className={cn(
          className,
          "transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none",
          isLoaded ? "opacity-100" : "opacity-0"
        )}
        {...rest}
      />
    </span>
  );
}
