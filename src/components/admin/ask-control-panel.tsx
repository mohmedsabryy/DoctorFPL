"use client";

import { useState } from "react";
import {
  Bell,
  Bot,
  Compass,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { AskGlobalSettings } from "@/lib/ask-quota";
import type {
  AskExperienceMode,
  AskGlobalControlMode,
  AskServiceStatus,
} from "@/lib/ask-types";
import type { GeminiKeyStatusSnapshot } from "@/lib/gemini-keys";
import { cn } from "@/lib/utils";

const numFmt = new Intl.NumberFormat("en-US");

export function AskControlPanel({
  initialStatus,
  initialSettings,
  initialKeyPool,
  linkedTelegramCount,
}: {
  initialStatus: AskServiceStatus;
  initialSettings: AskGlobalSettings;
  initialKeyPool: GeminiKeyStatusSnapshot[];
  linkedTelegramCount: number;
}) {
  const copy = getDictionary("ar").admin.askMonitor;

  const [status, setStatus] = useState<AskServiceStatus>(initialStatus);
  const [experienceMode, setExperienceMode] = useState<AskExperienceMode>(
    initialSettings.experienceMode
  );
  const [mode, setMode] = useState<AskGlobalControlMode>(initialSettings.mode);
  const [dailyLimit, setDailyLimit] = useState<string>(
    String(initialSettings.dailyLimit)
  );
  const [warnPct, setWarnPct] = useState<string>(String(initialSettings.warnPct));
  const [pausePct, setPausePct] = useState<string>(
    String(initialSettings.pausePct)
  );
  const [keyPool, setKeyPool] =
    useState<GeminiKeyStatusSnapshot[]>(initialKeyPool);

  const [saving, setSaving] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [resettingKeys, setResettingKeys] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const saveSettings = async (
    overrideMode?: AskGlobalControlMode,
    overrideExperience?: AskExperienceMode
  ) => {
    setSaving(true);
    setFeedback(null);
    const nextMode = overrideMode ?? mode;
    const nextExperience = overrideExperience ?? experienceMode;
    try {
      const res = await fetch("/api/admin/ask/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          experienceMode: nextExperience,
          mode: nextMode,
          dailyLimit: Number(dailyLimit),
          warnPct: Number(warnPct),
          pausePct: Number(pausePct),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        settings?: AskGlobalSettings;
        serviceStatus?: AskServiceStatus;
        keyPool?: GeminiKeyStatusSnapshot[];
      } | null;

      if (!res.ok || !data?.ok || !data.serviceStatus || !data.settings) {
        setFeedback({ tone: "error", text: copy.settingsError });
        return;
      }

      setStatus(data.serviceStatus);
      setExperienceMode(data.settings.experienceMode);
      setMode(data.settings.mode);
      setDailyLimit(String(data.settings.dailyLimit));
      setWarnPct(String(data.settings.warnPct));
      setPausePct(String(data.settings.pausePct));
      if (data.keyPool) setKeyPool(data.keyPool);
      setFeedback({ tone: "ok", text: copy.settingsSaved });
    } catch {
      setFeedback({ tone: "error", text: copy.settingsError });
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingAlert(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/ask/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "test_alert" }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        sent?: number;
        error?: string;
      } | null;

      if (res.ok && data?.ok) {
        setFeedback({
          tone: "ok",
          text: format(copy.testAlertSent, { sent: data.sent ?? 1 }),
        });
      } else {
        setFeedback({
          tone: "error",
          text: format(copy.testAlertFailed, {
            reason: data?.error ?? "unknown",
          }),
        });
      }
    } catch {
      setFeedback({
        tone: "error",
        text: format(copy.testAlertFailed, { reason: "network" }),
      });
    } finally {
      setTestingAlert(false);
    }
  };

  const handleResetKeys = async () => {
    setResettingKeys(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/ask/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "reset_key_health" }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        keyPool?: GeminiKeyStatusSnapshot[];
      } | null;
      if (res.ok && data?.ok && data.keyPool) {
        setKeyPool(data.keyPool);
        setFeedback({ tone: "ok", text: copy.keysResetSuccess });
      }
    } finally {
      setResettingKeys(false);
    }
  };

  const barWidthPct = Math.min(100, Math.max(0, status.usagePct));
  const hasCooledKey = keyPool.some((k) => k.status !== "healthy");

  const statusBadge = status.paused
    ? status.reason === "manual_pause"
      ? { label: copy.statusManualPaused, tone: "danger" as const }
      : { label: copy.statusAutoPaused, tone: "danger" as const }
    : status.mode === "force_open"
      ? { label: copy.statusForceOpen, tone: "warn" as const }
      : { label: copy.statusActive, tone: "ok" as const };

  return (
    <section className="space-y-4 rounded-2xl border border-border/80 bg-white p-4 shadow-2xs sm:p-5">
      {/* Public Experience Mode Switch (Guided Zero-AI vs Gemini AI) */}
      <div className="space-y-3 rounded-2xl border border-navy/15 bg-canvas/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-navy sm:text-base">
              {copy.experienceTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {copy.experienceSubtitle}
            </p>
          </div>
          <span
            className={cn(
              "inline-flex items-center rounded-full px-3 py-1 text-micro font-extrabold",
              experienceMode === "guided"
                ? "bg-pitch-soft text-pitch-strong"
                : "bg-gold/25 text-navy"
            )}
          >
            {experienceMode === "guided"
              ? copy.experienceGuidedLabel
              : copy.experienceAiLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveSettings(undefined, "guided")}
            className={cn(
              "flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-start transition-all",
              experienceMode === "guided"
                ? "border-pitch-strong bg-white ring-2 ring-pitch/40"
                : "border-border/80 bg-white/70 hover:border-navy/30"
            )}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-navy">
                <Compass aria-hidden="true" className="size-4 text-pitch-strong" />
                <span>{copy.experienceGuidedLabel}</span>
              </span>
              {experienceMode === "guided" ? (
                <span className="rounded-full bg-pitch px-2 py-0.5 text-micro font-extrabold text-navy-deep">
                  {copy.experienceActiveBadge}
                </span>
              ) : null}
            </div>
            <p className="text-micro leading-relaxed text-muted-foreground">
              {copy.experienceGuidedDesc}
            </p>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void saveSettings(undefined, "ai")}
            className={cn(
              "flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-start transition-all",
              experienceMode === "ai"
                ? "border-navy bg-white ring-2 ring-navy/25"
                : "border-border/80 bg-white/70 hover:border-navy/30"
            )}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-navy">
                <Bot aria-hidden="true" className="size-4 text-navy" />
                <span>{copy.experienceAiLabel}</span>
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-micro font-extrabold",
                  experienceMode === "ai"
                    ? "bg-navy text-pitch"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {experienceMode === "ai"
                  ? copy.experienceActiveBadge
                  : copy.experienceHiddenBadge}
              </span>
            </div>
            <p className="text-micro leading-relaxed text-muted-foreground">
              {copy.experienceAiDesc}
            </p>
          </button>
        </div>
      </div>

      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div
            className={cn(
              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl",
              status.paused
                ? "bg-destructive/12 text-destructive"
                : "bg-pitch-soft text-pitch-strong"
            )}
          >
            {status.paused ? (
              <ShieldOff aria-hidden="true" className="size-4.5" />
            ) : (
              <ShieldCheck aria-hidden="true" className="size-4.5" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-navy sm:text-base">
              {copy.controlTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {copy.controlSubtitle}
            </p>
          </div>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-micro font-extrabold",
            statusBadge.tone === "danger"
              ? "bg-destructive/12 text-destructive"
              : statusBadge.tone === "warn"
                ? "bg-gold/20 text-navy"
                : "bg-pitch-soft text-pitch-strong"
          )}
        >
          {statusBadge.label}
        </span>
      </div>

      {/* Live Daily Usage Progress Bar */}
      <div className="rounded-xl border border-border/70 bg-canvas/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          <span className="text-navy">{copy.usageLabel}</span>
          <span dir="ltr" className="font-heading text-navy tabular-nums">
            {format(copy.usageSummary, {
              used: numFmt.format(status.usedToday),
              limit: numFmt.format(status.dailyLimit),
              pct: status.usagePct,
            })}
          </span>
        </div>

        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              status.usagePct >= status.pausePct
                ? "bg-destructive"
                : status.usagePct >= status.warnPct
                  ? "bg-gold"
                  : "bg-pitch-strong"
            )}
            style={{ width: `${barWidthPct}%` }}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-micro font-semibold text-muted-foreground">
          <span>{format(copy.warnMarker, { pct: status.warnPct })}</span>
          <span>{format(copy.pauseMarker, { pct: status.pausePct })}</span>
        </div>
      </div>

      {/* Mode Switcher + Editable Quota Thresholds */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-border/70 p-3.5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSettings("auto")}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-colors",
                mode === "auto"
                  ? "bg-navy text-white"
                  : "border border-border bg-white text-navy hover:bg-muted"
              )}
            >
              <PlayCircle aria-hidden="true" className="size-3.5" />
              <span>{format(copy.modeAuto, { pct: status.pausePct })}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSettings("paused")}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-colors",
                mode === "paused"
                  ? "bg-destructive text-white"
                  : "border border-destructive/35 bg-white text-destructive hover:bg-destructive/8"
              )}
            >
              <PauseCircle aria-hidden="true" className="size-3.5" />
              <span>{copy.modePaused}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void saveSettings("force_open")}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition-colors",
                mode === "force_open"
                  ? "bg-pitch-strong text-white"
                  : "border border-border bg-white text-navy hover:bg-muted"
              )}
            >
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              <span>{copy.modeForceOpen}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="block text-micro font-bold text-muted-foreground">
                {copy.dailyLimitLabel}
              </span>
              <input
                type="number"
                dir="ltr"
                min={10}
                max={100000}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-canvas px-2.5 text-xs font-bold text-navy tabular-nums focus:border-navy focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-micro font-bold text-muted-foreground">
                {copy.warnPctLabel}
              </span>
              <input
                type="number"
                dir="ltr"
                min={10}
                max={99}
                value={warnPct}
                onChange={(e) => setWarnPct(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-canvas px-2.5 text-xs font-bold text-navy tabular-nums focus:border-navy focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-micro font-bold text-muted-foreground">
                {copy.pausePctLabel}
              </span>
              <input
                type="number"
                dir="ltr"
                min={20}
                max={100}
                value={pausePct}
                onChange={(e) => setPausePct(e.target.value)}
                className="h-9 w-full rounded-lg border border-border bg-canvas px-2.5 text-xs font-bold text-navy tabular-nums focus:border-navy focus:outline-none"
              />
            </label>
          </div>

          <Button
            type="button"
            size="sm"
            disabled={saving}
            onClick={() => void saveSettings()}
            className="btn-tactile-navy h-9 rounded-xl px-4 text-xs font-extrabold"
          >
            {saving ? copy.savingSettings : copy.saveSettings}
          </Button>
        </div>

        {/* Right Column: Gemini API Key Pool + Telegram Alert Test */}
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/70 p-3.5">
          {/* API Keys Pool */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy">
                <KeyRound
                  aria-hidden="true"
                  className="size-3.5 text-pitch-strong"
                />
                <span>{copy.keysTitle}</span>
              </div>
              {hasCooledKey ? (
                <button
                  type="button"
                  disabled={resettingKeys}
                  onClick={() => void handleResetKeys()}
                  className="inline-flex items-center gap-1 text-micro font-bold text-pitch-strong hover:underline"
                >
                  <RefreshCw aria-hidden="true" className="size-3" />
                  <span>{copy.resetKeysAction}</span>
                </button>
              ) : null}
            </div>

            {keyPool.length === 0 ? (
              <p className="text-xs font-semibold text-destructive">
                {copy.keysEmpty}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {keyPool.map((k) => (
                  <div
                    key={k.slot}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-micro font-bold",
                      k.status === "healthy"
                        ? "border-pitch-strong/30 bg-pitch-soft/50 text-navy"
                        : "border-destructive/35 bg-destructive/8 text-destructive"
                    )}
                  >
                    <span>{format(copy.keySlotLabel, { slot: k.slot })}</span>
                    <code dir="ltr" className="font-mono opacity-80">
                      {k.masked}
                    </code>
                    <span>
                      {k.status === "healthy"
                        ? copy.keyHealthy
                        : k.status === "cooldown_auth"
                          ? copy.keyCooldownAuth
                          : copy.keyCooldownQuota}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Telegram Alert Readiness & Test */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="flex min-w-0 items-center gap-1.5 text-micro font-semibold text-muted-foreground">
              <Bell aria-hidden="true" className="size-3.5 shrink-0 text-navy" />
              <span className="truncate">
                {linkedTelegramCount > 0
                  ? format(copy.telegramLinkedCount, {
                      count: linkedTelegramCount,
                    })
                  : copy.telegramNoneLinked}
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={testingAlert}
              onClick={() => void handleTestTelegram()}
              className="h-8 gap-1.5 rounded-lg border-navy/25 text-micro font-extrabold text-navy"
            >
              <Bell aria-hidden="true" className="size-3" />
              <span>
                {testingAlert ? copy.sendingTestAlert : copy.sendTestAlert}
              </span>
            </Button>
          </div>
        </div>
      </div>

      {feedback ? (
        <p
          className={cn(
            "rounded-xl px-3 py-2 text-xs font-bold",
            feedback.tone === "ok"
              ? "bg-pitch-soft text-pitch-strong"
              : "bg-destructive/10 text-destructive"
          )}
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
