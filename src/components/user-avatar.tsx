"use client";

import { useState } from "react";
import { initialsFrom } from "@/lib/profile";
import { cn } from "@/lib/utils";

const SIZES = {
  sm: "size-6 text-xs",
  lg: "size-16 text-2xl",
} as const;

/**
 * Avatar with an initials fallback.
 *
 * A plain <img> rather than next/image on purpose: the URL comes from an OAuth
 * provider we do not control (and Facebook's lookaside URLs expire), so an
 * unlisted host must degrade to initials rather than throw. next/image rejects
 * unknown hostnames at runtime, which would 500 the page; here a failed load
 * just swaps in the fallback.
 *
 * Always decorative: every place it appears has the name beside it, so an
 * accessible name here would only repeat what a screen reader already says.
 */
export function UserAvatar({
  image,
  name,
  email,
  size = "sm",
  className,
}: {
  image: string | null;
  name: string;
  email?: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(image) && !failed;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy font-heading font-bold text-white",
        SIZES[size],
        className
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- see the note above
        <img
          src={image ?? ""}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initialsFrom(name, email)
      )}
    </span>
  );
}
