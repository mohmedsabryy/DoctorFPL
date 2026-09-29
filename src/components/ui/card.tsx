import { cn } from "@/lib/utils";

/**
 * The card surface, in one place.
 *
 * This string was hand-rolled in ten places across eight files before this
 * component existed, which meant the surface could drift one file at a time.
 *
 * Renders a `section` because every real usage contains a heading, so the tag is
 * the honest one. Note that a section without an accessible name is not a
 * landmark, so this is about the document outline rather than navigation.
 *
 * The top edge carries a 2px sky line — the same accent the header wears along
 * its bottom edge. It gives the white surface a visible edge on the canvas
 * without shading the card itself.
 */
export function Card({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="card"
      className={cn(
        "rounded-xl border border-border border-t-2 border-t-sky bg-card p-6 shadow-sm sm:p-8",
        className
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="card-title"
      className={cn("font-heading text-lg font-bold text-navy", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("mt-2 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

/** The gap between a card's heading block and its content. */
export function CardContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("mt-6", className)}
      {...props}
    />
  );
}
