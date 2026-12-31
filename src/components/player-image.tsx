"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  getPlayerImage,
  playerImageChain,
  type PlayerImageSize,
} from "@/lib/player-image";

/**
 * Intrinsic dimensions per size, so the element reserves its box before the
 * image arrives. The 110 asset is portrait; the others are square.
 */
const DIMENSIONS: Record<PlayerImageSize, { width: number; height: number }> = {
  40: { width: 40, height: 40 },
  110: { width: 110, height: 140 },
  500: { width: 500, height: 500 },
};

/**
 * Natural width per size, written literally because Tailwind scans source text
 * and a class assembled from a template would never be generated. `w-10` is
 * exactly 40px; the other two are tokens, since neither is on the scale.
 */
const NATURAL_WIDTH: Record<PlayerImageSize, string> = {
  40: "w-10",
  110: "w-[var(--player-image-110)]",
  500: "w-[var(--player-image-500)]",
};

const PLACEHOLDER_SRC = "/images/player-placeholder.svg";

/** Shared shell for the 40px avatar: a fixed square that clips the photo. */
const AVATAR_BOX =
  "inline-block aspect-square shrink-0 overflow-hidden rounded-sm bg-muted";

/**
 * A player photo that degrades instead of breaking.
 *
 * Walks the fallback chain from docs/02c §6 in onError — the only place a CDN
 * 404 is observable — then falls back to the placeholder asset rather than a
 * broken image.
 *
 * Renders at its NATURAL size by default: 40 for a table row, 110 for a card,
 * 500 only for a large display. That default is the point — the caller should
 * not have to restate a size the component already knows, and a review page
 * that scales a 110px asset up is showing something the product never does.
 * `className` still overrides when a layout genuinely needs something else.
 *
 * THE 40px AVATAR IS ALWAYS CROPPED TO THE FACE, and that is a guarantee
 * rather than a flourish: the CDN asset was inspected at 40 and 500 (a
 * head-and-torso studio portrait — head at the top edge, shoulders below, no
 * legs at any size), so the "full body shrunk into a row" failure cannot come
 * from the source. The fixed square + object-cover + object-top combination
 * makes the component immune to it anyway, and the 1.5x scale — anchored to
 * the TOP, not the centre — enlarges the face while keeping the head's top
 * edge inside the frame; the clip lands below the chest, never on the face.
 * A centre-anchored zoom would be the wrong axis: the head sits at the top of
 * these assets, so scaling about the centre is what would decapitate it.
 *
 * `alt` is REQUIRED, and that is deliberate: it forces each call site to decide.
 * A photo beside the player's name is decorative and should pass `alt=""`, which
 * is a real decision; a photo standing alone needs a name.
 */
export function PlayerImage({
  code,
  alt,
  size = 40,
  priority = false,
  className,
}: {
  code: number | null | undefined;
  alt: string;
  size?: PlayerImageSize;
  priority?: boolean;
  className?: string;
}) {
  const chain = playerImageChain(size);

  // React's documented pattern for resetting state when a prop changes: store
  // the prop alongside the state and correct during render. An effect would
  // paint the previous player's photo for a frame first, which is exactly the
  // wrong player flashing mid-list when a table re-sorts.
  const [state, setState] = useState({ code, step: 0 });
  if (state.code !== code) {
    setState({ code, step: 0 });
  }

  const step = state.code === code ? state.step : 0;
  const activeSize = chain[step];
  const src = activeSize ? getPlayerImage(code, activeSize) : null;
  const dimensions = DIMENSIONS[size];
  const avatar = size === 40;

  if (avatar) {
    // The zoom-to-face is for photographs; the silhouette placeholder is the
    // one exception and stands whole (contain, no scale) — cropping is for
    // faces, not for the placeholder art.
    const placeholder = src === null;
    return (
      <span className={cn(AVATAR_BOX, NATURAL_WIDTH[size], className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- plain <img> on purpose: no optimiser proxy in front of a third-party CDN, and onError is the fallback mechanism. */}
        <img
          src={src ?? PLACEHOLDER_SRC}
          alt={alt}
          width={dimensions.width}
          height={dimensions.height}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          draggable={false}
          onError={
            src ? () => setState({ code, step: step + 1 }) : undefined
          }
          className={
            placeholder
              ? "size-full object-contain"
              : "size-full origin-top scale-150 object-cover object-top"
          }
        />
      </span>
    );
  }

  if (!src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a static SVG asset; the optimiser has nothing to do with it.
      <img
        src={PLACEHOLDER_SRC}
        alt={alt}
        width={dimensions.width}
        height={dimensions.height}
        // object-cover, not contain: the silhouette is drawn square and the 110
        // slot is portrait, so covering keeps it filling the box instead of
        // leaving bars. The artwork is inset far enough to survive the crop.
        className={cn(
          NATURAL_WIDTH[size],
          "h-auto max-w-full rounded-sm bg-muted object-cover",
          className
        )}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- plain <img> on purpose: no optimiser proxy in front of a third-party CDN, and onError is the fallback mechanism, which next/image does not surface as simply.
    <img
      src={src}
      alt={alt}
      width={dimensions.width}
      height={dimensions.height}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      draggable={false}
      onError={() => setState({ code, step: step + 1 })}
      className={cn(NATURAL_WIDTH[size], "h-auto max-w-full", className)}
    />
  );
}
