"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { getTeamBadge } from "@/lib/team-badge";

/**
 * A team crest that degrades to a short-name chip instead of a broken image,
 * so a fixture header can never render the browser's torn-image icon.
 *
 * `alt` is intentionally not a prop: every call site names the team beside the
 * crest, which makes the image decorative — and forcing an empty alt here
 * removes the chance of a screen reader announcing the team twice.
 *
 * `variant="navy"` is the fixture-card look (30 Sep review): the crest sits
 * inside a navy circle, and the fallback initials render white-on-navy so the
 * chip and the circle are the same object in both states. The plain variant
 * stays for larger contexts (team pages, Gate 5).
 *
 * The reset-when-code-changes pattern is PlayerImage's, for the same reason:
 * a row changing team should not inherit the previous crest's failure.
 */
export function TeamBadge({
  code,
  shortName,
  className,
  variant = "plain",
}: {
  code: number | null | undefined;
  shortName: string;
  className?: string;
  variant?: "plain" | "navy";
}) {
  const src = getTeamBadge(code);
  const [state, setState] = useState({ code, failed: false });
  if (state.code !== code) {
    setState({ code, failed: false });
  }

  const failed = state.code === code && state.failed;

  if (!src || failed) {
    if (variant === "navy") {
      return (
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-navy font-heading text-xs font-bold tracking-tight text-white",
            className
          )}
        >
          {shortName}
        </span>
      );
    }
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-muted font-heading text-xs font-bold text-navy",
          className
        )}
      >
        {shortName}
      </span>
    );
  }

  if (variant === "navy") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-navy",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a static CDN asset; onError is the fallback path. */}
        <img
          src={src}
          alt=""
          width={20}
          height={20}
          loading="lazy"
          decoding="async"
          onError={() => setState({ code, failed: true })}
          className="size-5 object-contain"
        />
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a static CDN asset; onError is the fallback path.
    <img
      src={src}
      alt=""
      width={36}
      height={36}
      loading="lazy"
      decoding="async"
      onError={() => setState({ code, failed: true })}
      className={cn("size-9 shrink-0 object-contain", className)}
    />
  );
}
