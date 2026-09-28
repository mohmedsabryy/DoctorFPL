import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Badges carry labels, not data. The four variants use only chrome tokens.
 *
 * For a badge whose colour IS information — an FDR value, a player status — use
 * DataBadge below, which takes a token name explicitly. That split exists so the
 * data palette cannot leak into interface chrome: a "danger" badge and an FDR-4
 * cell may both be red, but they mean different things and are chosen
 * differently.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-transparent bg-muted text-muted-foreground",
        outline: "border-border text-navy",
        accent: "border-transparent bg-primary text-primary-foreground",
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

/**
 * The data palette, as a closed set.
 *
 * Typed as a union rather than a plain string because `var()` on a name that
 * does not exist fails SILENTLY - no error, no fallback, just no colour. That is
 * exactly how three status badges shipped rendering nothing: the real tokens are
 * `--color-status-doubtful`, `-midrisk` and `-highrisk`, and the page asked for
 * invented `-75`, `-50` and `-25`. A union turns that into a build error.
 *
 * Adding a token means adding it here. That is the point.
 */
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
  | "--color-sky"
  | "--color-sky-strong"
  | "--color-pink"
  | "--color-danger";

/** Foregrounds that are actually reachable on the fills above. */
export type DataInk = "--color-white" | "--color-navy";

/**
 * A badge whose fill is a design token chosen by the caller, for values where
 * the colour carries meaning: the FDR ramp, the player status scale.
 *
 * `colour` takes a token NAME, not a colour, so no literal can enter here:
 *
 *   <DataBadge colour="--color-fdr-2">2</DataBadge>
 *
 * `ink` defaults to white because that is the best available foreground at every
 * stop of the FDR ramp. It cannot reach 4.5:1 on the red FDR-4 stop, which tops
 * out below the threshold against both white and navy — which is why the ramp
 * always prints the opponent code as well: the colour is never the only carrier
 * of the meaning.
 */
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
        // A floor, not a fixed width, so a badge can never clip its own content.
        // 40px clears the longest value we expect ("75%" is about 37px at
        // text-xs bold with the 12px of horizontal padding), which is what makes
        // "Fit", "Out" and "75%" render identically wide in a row. A value
        // longer than that would grow its badge, and uniformity would need
        // rethinking — the trade a min-width makes over a hard width.
        "inline-flex min-w-10 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums",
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
