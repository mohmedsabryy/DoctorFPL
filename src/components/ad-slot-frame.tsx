"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The formats the placement map actually uses (docs/02a §6). Named so pages
 * name a format instead of passing numbers, and so a wrong pair is a type error.
 */
export type AdFormat =
  | "billboard"
  | "leaderboard"
  | "large-leaderboard"
  | "half-page"
  | "rectangle"
  | "mobile-large"
  | "mobile-banner";

/** The dimensions each format reports, for the label and for review. */
const DIMENSIONS: Record<AdFormat, string> = {
  billboard: "970×250",
  leaderboard: "728×90",
  "large-leaderboard": "970×90",
  "half-page": "300×600",
  rectangle: "300×250",
  "mobile-large": "320×100",
  "mobile-banner": "320×50",
};

/**
 * False until the ad network is wired up in Phase 8.
 *
 * It exists so the review styling below has something to switch on and off. The
 * moment a network can actually fill a slot, this becomes true and the debug
 * tint disappears — a reserved box that stays tinted once real ads exist is
 * indistinguishable from a broken ad.
 */
export const NETWORK_CONFIGURED = false;

/**
 * The classes are written out literally, in two maps, because Tailwind scans
 * source text: a class assembled from a template (`md:w-[var(${w})]`) would
 * never be generated. Explicit strings are the price of a JIT scanner, and the
 * explicitness is welcome — every size in the system is visible in one place.
 *
 * They reference the --ad-* tokens rather than px, because an inline px value is
 * exactly what check:tokens fails the build on.
 */
const MOBILE_CLASS: Record<AdFormat, string> = {
  billboard: "w-[var(--ad-billboard-w)] h-[var(--ad-billboard-h)]",
  leaderboard: "w-[var(--ad-leaderboard-w)] h-[var(--ad-leaderboard-h)]",
  "large-leaderboard":
    "w-[var(--ad-large-leaderboard-w)] h-[var(--ad-large-leaderboard-h)]",
  "half-page": "w-[var(--ad-half-page-w)] h-[var(--ad-half-page-h)]",
  rectangle: "w-[var(--ad-rectangle-w)] h-[var(--ad-rectangle-h)]",
  "mobile-large": "w-[var(--ad-mobile-large-w)] h-[var(--ad-mobile-large-h)]",
  "mobile-banner": "w-[var(--ad-mobile-banner-w)] h-[var(--ad-mobile-banner-h)]",
};

const DESKTOP_CLASS: Record<AdFormat, string> = {
  billboard: "md:w-[var(--ad-billboard-w)] md:h-[var(--ad-billboard-h)]",
  leaderboard: "md:w-[var(--ad-leaderboard-w)] md:h-[var(--ad-leaderboard-h)]",
  "large-leaderboard":
    "md:w-[var(--ad-large-leaderboard-w)] md:h-[var(--ad-large-leaderboard-h)]",
  "half-page": "md:w-[var(--ad-half-page-w)] md:h-[var(--ad-half-page-h)]",
  rectangle: "md:w-[var(--ad-rectangle-w)] md:h-[var(--ad-rectangle-h)]",
  "mobile-large": "md:w-[var(--ad-mobile-large-w)] md:h-[var(--ad-mobile-large-h)]",
  "mobile-banner":
    "md:w-[var(--ad-mobile-banner-w)] md:h-[var(--ad-mobile-banner-h)]",
};

/**
 * One reserved box per breakpoint, because the network serves a different unit
 * at each — a desktop leaderboard is a 320x100 on a phone, not a scaled one.
 * The hidden one collapses, so only the visible box claims space.
 *
 * `desktop`/`mobile` are both required rather than defaulted: a slot that
 * silently inherits a size is how a 728x90 ends up rendering on a phone.
 */
export function AdSlotFrame({
  desktop,
  mobile,
  label = "Advertisement",
}: {
  desktop: AdFormat;
  mobile: AdFormat;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  /**
   * The observer gates real ad content only, and there is no content yet. It is
   * kept because the reserved box and the placeholder are a different concern:
   * the box and its label must be in the DOM immediately, while a network's
   * script should only load when the slot is about to be seen, which is what
   * keeps ads off the critical path. `data-ad-ready` exposes the moment so it is
   * observable in a browser rather than merely claimed.
   */
  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px 0px" }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="flex w-full justify-center">
      <div
        data-slot="ad-slot"
        data-ad-format={mobile}
        data-ad-ready={near ? "true" : "false"}
        className={cn("md:hidden", MOBILE_CLASS[mobile])}
      >
        <AdPlaceholder format={mobile} label={label} />
      </div>
      <div
        data-slot="ad-slot"
        data-ad-format={desktop}
        data-ad-ready={near ? "true" : "false"}
        className={cn("hidden md:block", DESKTOP_CLASS[desktop])}
      >
        <AdPlaceholder format={desktop} label={label} />
      </div>
    </div>
  );
}

/**
 * What sits inside a reserved box while there is nothing to put in it.
 *
 * It is deliberately visible rather than invisible. An empty white rectangle
 * cannot be distinguished from a layout bug or from an accidentally deleted
 * slot, which is the whole reason the label and the dimensions are printed — the
 * label is the proof that the space is reserved, so it is never hidden behind
 * the observer. AdSense also requires ads to be identifiable as ads.
 *
 * Until the network exists, the tint is stronger so a slot is unmistakable
 * during review. See NETWORK_CONFIGURED above: it goes away by itself.
 */
function AdPlaceholder({ format, label }: { format: AdFormat; label: string }) {
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed",
        NETWORK_CONFIGURED
          ? "border-border bg-muted/40"
          : "border-sky/50 bg-sky/10"
      )}
    >
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-xs text-muted-foreground/70">
        {DIMENSIONS[format]} {format}
      </span>
    </div>
  );
}
