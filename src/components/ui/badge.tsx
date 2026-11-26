import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-transparent bg-muted text-muted-foreground",
        outline: "border-border bg-card text-navy",
        accent: "border-transparent bg-primary text-primary-foreground",
        pitch: "border-pitch-strong/25 bg-pitch-soft text-pitch-strong",
        gold: "border-gold-strong/25 bg-gold-soft text-gold-strong",
        danger: "border-transparent bg-danger text-white",
      },
    },
    defaultVariants: { variant: "neutral" },
  }
);

export function Badge({
  className,
  variant = "neutral",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export type DataColour =
  | "--color-fdr-1"
  | "--color-fdr-2"
  | "--color-fdr-3"
  | "--color-fdr-4"
  | "--color-fdr-5"
  | "--color-status-available"
  | "--color-status-doubtful"
  | "--color-status-midrisk"
  | "--color-status-highrisk"
  | "--color-status-out"
  | "--color-white"
  | "--color-navy"
  | "--color-pitch"
  | "--color-gold"
  | "--color-sky"
  | "--color-sky-strong"
  | "--color-pink"
  | "--color-danger";

export type DataInk = "--color-white" | "--color-navy";

export function DataBadge({
  colour,
  ink = "--color-white",
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { colour: DataColour; ink?: DataInk }) {
  return (
    <span
      data-slot="data-badge"
      className={cn(
        "inline-flex min-w-10 items-center justify-center rounded-md px-2 py-0.5 font-heading text-xs font-extrabold tabular-nums shadow-2xs",
        colour === "--color-fdr-3" ? "border border-slate-300" : "border border-black/10",
        className
      )}
      style={{
        backgroundColor: `var(${colour})`,
        color: `var(${ink})`,
      }}
      {...props}
    >
      {children}
    </span>
  );
}
