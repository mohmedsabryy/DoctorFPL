"use client";

/**
 * Centralized centered Pop-up feedback store replacing tiny corner toasts.
 *
 * Every action outcome across Profile, OAuth linking, Telegram handshake, and
 * security controls dispatches here so the user gets a prominent, unmistakable
 * centered dialog instead of a missable corner notification.
 */

export type FeedbackKind = "success" | "error";
export type FeedbackProvider = "google" | "facebook" | "telegram";

export type FeedbackOptions = {
  title?: string;
  provider?: FeedbackProvider;
  durationMs?: number;
};

export type FeedbackPayload = {
  id: string;
  seq: number;
  kind: FeedbackKind;
  message: string;
  title?: string;
  provider?: FeedbackProvider;
  durationMs: number;
};

const SUCCESS_DURATION_MS = 4500;
const ERROR_DURATION_MS = 7500;

let activeFeedback: FeedbackPayload | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeFeedback(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFeedbackSnapshot(): FeedbackPayload | null {
  return activeFeedback;
}

export function getServerFeedbackSnapshot(): FeedbackPayload | null {
  return null;
}

export function dismissFeedback() {
  if (activeFeedback === null) return;
  activeFeedback = null;
  notifyListeners();
}

export function toastSuccess(
  id: string,
  message: string,
  options?: FeedbackOptions
) {
  sequence += 1;
  activeFeedback = {
    id,
    seq: sequence,
    kind: "success",
    message,
    title: options?.title,
    provider: options?.provider,
    durationMs: options?.durationMs ?? SUCCESS_DURATION_MS,
  };
  notifyListeners();
}

export function toastError(
  id: string,
  message: string,
  options?: FeedbackOptions
) {
  sequence += 1;
  activeFeedback = {
    id,
    seq: sequence,
    kind: "error",
    message,
    title: options?.title,
    provider: options?.provider,
    durationMs: options?.durationMs ?? ERROR_DURATION_MS,
  };
  notifyListeners();
}
