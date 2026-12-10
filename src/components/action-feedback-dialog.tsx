"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertCircle, Check } from "lucide-react";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  dismissFeedback,
  getFeedbackSnapshot,
  getServerFeedbackSnapshot,
  subscribeFeedback,
  type FeedbackProvider,
} from "@/lib/toast";
import { cn } from "@/lib/utils";

function TelegramGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M21.6 3.6c-.3-.2-.7-.3-1.1-.1L2.9 10.4c-.5.2-.8.6-.8 1.1 0 .5.3.9.8 1.1l4.5 1.5 1.7 5.2c.1.4.5.7.9.8h.2c.4 0 .7-.2.9-.4l2.5-2.5 4.6 3.4c.3.2.6.3.9.3.2 0 .4 0 .6-.1.4-.2.7-.6.8-1.1L22.2 4.8c.1-.5-.1-1-.6-1.2zM9.2 14.3l8.1-7.1-6.5 8.3-.3 2.7-1.3-3.9z" />
    </svg>
  );
}

function ProviderMark({ provider }: { provider: FeedbackProvider }) {
  if (provider === "google") {
    return <GoogleMark className="size-7" />;
  }
  if (provider === "facebook") {
    return <FacebookMark className="size-7" />;
  }
  return <TelegramGlyph className="size-7 text-sky-strong" />;
}

export function ActionFeedbackDialog({ locale: propLocale }: { locale: Locale }) {
  const locale = useActiveLocale(propLocale);
  const feedback = useSyncExternalStore(
    subscribeFeedback,
    getFeedbackSnapshot,
    getServerFeedbackSnapshot
  );
  const [paused, setPaused] = useState(false);

  const copy = getDictionary(locale).feedback;
  const seq = feedback?.seq ?? 0;
  const durationMs = feedback?.durationMs ?? 0;

  useEffect(() => {
    if (!feedback || paused || durationMs <= 0) return;

    const timerId = window.setTimeout(() => {
      dismissFeedback();
    }, durationMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [feedback, seq, durationMs, paused]);

  const isSuccess = feedback?.kind !== "error";
  const resolvedTitle =
    feedback?.title ?? (isSuccess ? copy.successTitle : copy.errorTitle);

  return (
    <Dialog
      open={feedback !== null}
      onOpenChange={(open) => {
        if (!open) dismissFeedback();
      }}
    >
      <DialogContent
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
        className="z-60 gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-sm sm:p-0"
      >
        {/* Top Broadcast Status Strip */}
        <div
          aria-hidden="true"
          className={cn(
            "h-1.5 w-full",
            isSuccess ? "bg-header-strip" : "bg-danger"
          )}
        />

        <div className="px-6 pt-5 pb-6 text-center">
          {/* Layered Icon Emblem */}
          <div className="mx-auto flex w-fit items-center justify-center">
            {feedback?.provider ? (
              <div className="relative flex size-14 items-center justify-center rounded-2xl border border-border bg-slate-50 shadow-2xs">
                <ProviderMark provider={feedback.provider} />
                <span
                  className={cn(
                    "absolute -end-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-full border-2 border-card text-white shadow-2xs",
                    isSuccess ? "bg-pitch-strong" : "bg-danger"
                  )}
                >
                  {isSuccess ? (
                    <Check
                      aria-hidden="true"
                      className="size-3.5"
                      strokeWidth={3}
                    />
                  ) : (
                    <AlertCircle
                      aria-hidden="true"
                      className="size-3.5"
                      strokeWidth={2.75}
                    />
                  )}
                </span>
              </div>
            ) : (
              <div
                className={cn(
                  "flex size-14 items-center justify-center rounded-2xl border shadow-2xs",
                  isSuccess
                    ? "border-pitch-strong/20 bg-pitch-soft text-pitch-strong"
                    : "border-danger/20 bg-danger/10 text-danger"
                )}
              >
                {isSuccess ? (
                  <Check
                    aria-hidden="true"
                    className="size-7"
                    strokeWidth={2.75}
                  />
                ) : (
                  <AlertCircle
                    aria-hidden="true"
                    className="size-7"
                    strokeWidth={2.5}
                  />
                )}
              </div>
            )}
          </div>

          <DialogHeader className="mt-4 items-center text-center sm:text-center">
            <DialogTitle className="font-heading text-xl font-extrabold tracking-tight text-navy">
              {resolvedTitle}
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-center text-sm leading-relaxed text-slate-700">
              {feedback?.message ?? ""}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5">
            <Button
              type="button"
              variant={isSuccess ? "default" : "outline"}
              className="min-h-11 w-full font-bold sm:min-h-10"
              onClick={dismissFeedback}
            >
              {isSuccess ? copy.gotIt : copy.dismiss}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
