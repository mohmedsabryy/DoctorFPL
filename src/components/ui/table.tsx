import { cn } from "@/lib/utils";

/**
 * Table primitives with the density decisions already made, so every stats page
 * does not re-decide them.
 *
 * - 36px rows and a sticky header, so a long player list stays scannable.
 * - `tabular-nums` is applied globally to th/td in globals.css, so digits line
 *   up in every column without each page remembering to ask.
 * - The header is visually quiet: no uppercase, no letterspacing. Those are the
 *   loudest possible treatment for the least important row.
 * - Numeric columns should be right-aligned by the caller with `text-end`;
 *   left-aligned numbers cannot be compared down a column.
 *
 * Sticky headers only bite when the container scrolls, so give
 * `TableContainer` a max height when the list is long. It also owns horizontal
 * overflow, which is why the border and radius live there rather than on the
 * table itself.
 */
export function TableContainer({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="table-container"
      className={cn(
        // min-w-0 is load-bearing: as a flex/grid child the default
        // min-width:auto would let a wide table push the container wider
        // instead of letting overflow-x-auto do its job.
        "w-full min-w-0 overflow-x-auto rounded-lg border border-border",
        className
      )}
      {...props}
    />
  );
}

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <table
      data-slot="table"
      className={cn("w-full border-collapse text-sm", className)}
      {...props}
    />
  );
}

export function TableHeader({
  className,
  ...props
}: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("sticky top-0 z-10 bg-card", className)}
      {...props}
    />
  );
}

export function TableBody({
  className,
  ...props
}: React.ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={cn(className)} {...props} />;
}

export function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "h-9 border-b border-border transition-colors last:border-0 hover:bg-muted/60",
        className
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "border-b border-border px-3 text-start text-xs font-semibold text-muted-foreground",
        className
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn("px-3 text-navy", className)}
      {...props}
    />
  );
}

export function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("px-3 py-2 text-start text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}
