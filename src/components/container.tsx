import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Horizontal page gutter and max width. Every full-width section uses this so
 * the content edge is identical on every page — mixing container widths is one
 * of the fastest ways to make a site feel assembled rather than designed.
 */
export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[var(--content-max)] px-4 md:px-6 lg:px-8",
        className
      )}
    >
      {children}
    </div>
  );
}
