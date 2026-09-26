"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

/**
 * Toasts.
 *
 * Written by hand rather than taken from the shadcn registry: that version
 * depends on `next-themes` to follow the OS colour scheme, and v1 has no dark
 * mode, so the theme is pinned to light instead of adding a dependency whose
 * only job is to read a preference we do not honour.
 *
 * The colours are NOT set here. Sonner reads them from CSS variables on the
 * toaster element and defines its own defaults in a stylesheet it injects at
 * runtime — which is unlayered, and unlayered CSS beats anything inside
 * `@layer`, so an override has to be unlayered too and out-specify it. That
 * lives at the end of globals.css, next to the tokens it references.
 */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      closeButton
      className="toaster group"
      {...props}
    />
  );
}
