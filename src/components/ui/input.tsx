import * as React from "react"
import { cn } from "@/lib/utils"

type InputProps = React.ComponentProps<"input"> & {
  startIcon?: React.ReactNode
}

function Input({ className, type, startIcon, ...props }: InputProps) {
  const control = (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3.5 py-2 text-base font-normal text-navy shadow-2xs transition-[color,border-color,box-shadow] outline-none selection:bg-pitch selection:text-navy file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground/75 hover:border-slate-500/60 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "focus-visible:border-navy focus-visible:ring-3 focus-visible:ring-navy/10",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        startIcon ? "ps-10" : undefined,
        className
      )}
      {...props}
    />
  )

  if (!startIcon) return control

  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-0 flex w-10 items-center justify-center text-muted-foreground [&_svg]:size-4"
      >
        {startIcon}
      </span>
      {control}
    </div>
  )
}

export { Input }
