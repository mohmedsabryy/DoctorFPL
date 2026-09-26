import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Inline busy indicator.
 *
 * Under `prefers-reduced-motion` it stops rotating and pulses its opacity
 * instead. A permanently frozen spinner reads as broken - it is indistinguishable
 * from a hung app - so the motion is replaced rather than removed.
 */
export function Spinner({ className }: { className?: string }) {
  return (
    <Loader2
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 animate-spin motion-reduce:animate-pulse",
        className
      )}
    />
  );
}
