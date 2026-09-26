"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/**
 * Tooltips explain a value in place — DEFCON, xPts, an FDR number — without
 * putting a paragraph in a table cell.
 *
 * The surface is navy with white text, which is the highest-contrast pairing we
 * have and needs no border to separate it from the page.
 *
 * Content is for supplementary explanation only. Anything a user must know to
 * act belongs in the page, not behind a hover: tooltips are unreachable on
 * touch and easy to miss on a deadline.
 */
const TooltipProvider = TooltipPrimitive.Provider;
const Tooltip = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "z-50 max-w-64 rounded-md bg-navy px-2.5 py-1.5 text-xs leading-relaxed text-white shadow-md",
          className
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipProvider, TooltipTrigger };
