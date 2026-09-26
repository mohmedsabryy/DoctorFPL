"use client";

import { toast } from "sonner";

/**
 * The single entry point for action feedback, so the durations and the
 * one-toast-per-action rule live in one place instead of at every call site.
 *
 * The `id` makes a repeat of the same action replace the previous toast rather
 * than stack another one: saving twice in a row should not produce two
 * messages saying the same thing.
 *
 * Policy (docs/02d-design-tokens.md): field-level problems stay inline next to
 * the field that caused them; action outcomes come here.
 */

const SUCCESS_DURATION_MS = 4000;
/** Errors run longer because they carry information the user has to act on. */
const ERROR_DURATION_MS = 6000;

export function toastSuccess(id: string, message: string) {
  toast.success(message, { id, duration: SUCCESS_DURATION_MS });
}

export function toastError(id: string, message: string) {
  toast.error(message, { id, duration: ERROR_DURATION_MS });
}
