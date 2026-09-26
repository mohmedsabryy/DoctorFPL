import { cn } from "@/lib/utils";

/**
 * Placeholder for content that is still loading. Size it to the shape of the
 * real element so the layout does not shift when the content arrives.
 */
export function Skeleton({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  );
}
