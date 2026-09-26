"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

/**
 * Toasts, themed with our own tokens.
 *
 * Written by hand rather than pulled from the shadcn registry: that version
 * depends on `next-themes` to follow the OS colour scheme, and v1 has no dark
 * mode, so the theme is pinned to light instead of adding a dependency whose
 * only job would be to read a preference we do not honour.
 *
 * Colours are the design tokens, so a toast cannot drift from the rest of the
 * system. Success stays neutral navy and only errors take the danger colour -
 * there is no green in the UI palette, because the status scale belongs to FPL
 * player data.
 */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      closeButton
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--card-foreground)",
          "--normal-border": "var(--border)",
          "--success-bg": "var(--card)",
          "--success-text": "var(--foreground)",
          "--success-border": "var(--border)",
          "--error-bg": "var(--card)",
          "--error-text": "var(--danger)",
          "--error-border":
            "color-mix(in srgb, var(--danger) 40%, transparent)",
          "--border-radius": "var(--radius-lg)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
}
