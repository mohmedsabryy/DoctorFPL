"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DeadlineTier, NotifyStatus, NotifyType } from "@prisma/client";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  ImageIcon,
  Link2,
  Megaphone,
  Radio,
  RefreshCw,
  Save,
  Send,
  Settings2,
  Users,
  XCircle,
  Zap,
} from "lucide-react";
import {
  registerTelegramWebhookAction,
  saveSocialSettingsAction,
  sendCustomSocialBroadcastAction,
  sendTestDoctorNoteAction,
  sendTestLiveAlertAction,
  testTelegramChannelAction,
  triggerManualPriceAlertAction,
} from "@/actions/admin-social";
import { LocalTime } from "@/components/local-time";
import { TelegramSocialIcon } from "@/components/social-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  ALL_DOCTOR_NOTE_KINDS,
  type DoctorNoteKind,
} from "@/lib/doctor-notes";
import {
  ALL_DEADLINE_TIERS,
  type SocialSettings,
} from "@/lib/social-settings";
import type { TelegramWebhookStatus } from "@/lib/telegram";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type BroadcastLogRow = {
  id: string;
  type: NotifyType;
  target: string;
  locale: "AR" | "EN";
  title: string | null;
  summary: string | null;
  sentCount: number;
  failedCount: number;
  status: NotifyStatus;
  error: string | null;
  createdAt: string;
};

type PriceCaptionsPack = {
  officialAr: string;
  officialEn: string;
  predictionsAr: string;
  predictionsEn: string;
};

const LEAD_HOUR_OPTIONS = [1, 2, 3, 4, 6] as const;

function isBroadcastDelivered(status: NotifyStatus): boolean {
  return status !== "FAILED";
}

export function SocialHubManager({
  initialSettings,
  botUsername,
  webhookStatus,
  subscriberStats,
  captions,
  logs,
}: {
  initialSettings: SocialSettings;
  botUsername: string;
  webhookStatus: TelegramWebhookStatus;
  subscriberStats: { total: number; ar: number; en: number };
  captions: PriceCaptionsPack;
  logs: BroadcastLogRow[];
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.social.adminHub;
  const tiersCopy = dict.settings.notifications.tiers;

  const [settings, setSettings] = useState<SocialSettings>(initialSettings);
  const [webhook, setWebhook] = useState<TelegramWebhookStatus>(webhookStatus);

  const [isSaving, startSave] = useTransition();
  const [testingLocale, setTestingLocale] = useState<"ar" | "en" | null>(null);
  const [isActivatingWebhook, startWebhook] = useTransition();
  const [pushingPriceMode, setPushingPriceMode] = useState<
    "official" | "predictions" | null
  >(null);
  const [isSendingBroadcast, startBroadcast] = useTransition();

  // Price Card Preview Controls
  const [cardLang, setCardLang] = useState<"ar" | "en">("ar");
  const [cardMode, setCardMode] = useState<"official" | "predictions">(
    "official"
  );
  const [cardTick, setCardTick] = useState(0);

  // Live Match Alert Card Preview Controls
  const [liveCardLang, setLiveCardLang] = useState<"ar" | "en">("ar");
  const [liveCardScenario, setLiveCardScenario] = useState<"goal_up" | "cs_down">(
    "goal_up"
  );
  const [liveCardTick, setLiveCardTick] = useState(0);
  const [sendingTestLiveAlert, setSendingTestLiveAlert] = useState(false);

  // Doctor Squad Note Cards Preview Controls (All 9 Types)
  const [noteCardLang, setNoteCardLang] = useState<"ar" | "en">("ar");
  const [noteCardKind, setNoteCardKind] =
    useState<DoctorNoteKind>("blank_streak");
  const [noteCardTick, setNoteCardTick] = useState(0);
  const [sendingTestNote, setSendingTestNote] = useState(false);

  // Urgent Manual Broadcast State
  const [broadcastAr, setBroadcastAr] = useState("");
  const [broadcastEn, setBroadcastEn] = useState("");
  const [broadcastBtnText, setBroadcastBtnText] = useState("");
  const [broadcastBtnUrl, setBroadcastBtnUrl] = useState("");
  const [targetAr, setTargetAr] = useState(true);
  const [targetEn, setTargetEn] = useState(
    Boolean(initialSettings.telegramChannelEnId)
  );
  const [targetBot, setTargetBot] = useState(false);

  const toggleDeadlineTier = (tier: DeadlineTier) => {
    setSettings((prev) => {
      const exists = prev.channelDeadlineTiers.includes(tier);
      const next = exists
        ? prev.channelDeadlineTiers.filter((t) => t !== tier)
        : ALL_DEADLINE_TIERS.filter(
            (t) => prev.channelDeadlineTiers.includes(t) || t === tier
          );
      return { ...prev, channelDeadlineTiers: next };
    });
  };

  const handleSaveAll = () => {
    startSave(async () => {
      const res = await saveSocialSettingsAction(settings);
      if (!res.ok) {
        toastError("social-save-err", res.error);
        return;
      }
      setSettings(res.settings);
      toastSuccess("social-save-ok", res.message);
      router.refresh();
    });
  };

  const handleTestChannel = async (channelLocale: "ar" | "en") => {
    if (testingLocale) return;
    setTestingLocale(channelLocale);
    try {
      const idOverride =
        channelLocale === "ar"
          ? settings.telegramChannelArId
          : settings.telegramChannelEnId;
      const urlOverride =
        channelLocale === "ar"
          ? settings.telegramChannelArUrl
          : settings.telegramChannelEnUrl;
      const res = await testTelegramChannelAction({
        channelLocale,
        channelIdOverride: idOverride,
        channelUrlOverride: urlOverride,
      });
      if (!res.ok) {
        toastError("tg-channel-test-err", res.error, { provider: "telegram" });
        return;
      }
      setSettings((prev) => ({
        ...prev,
        telegramChannelArId:
          channelLocale === "ar"
            ? res.settings.telegramChannelArId
            : prev.telegramChannelArId,
        telegramChannelArUrl:
          channelLocale === "ar"
            ? res.settings.telegramChannelArUrl
            : prev.telegramChannelArUrl,
        telegramChannelEnId:
          channelLocale === "en"
            ? res.settings.telegramChannelEnId
            : prev.telegramChannelEnId,
        telegramChannelEnUrl:
          channelLocale === "en"
            ? res.settings.telegramChannelEnUrl
            : prev.telegramChannelEnUrl,
      }));
      toastSuccess("tg-channel-test-ok", res.message, { provider: "telegram" });
      router.refresh();
    } finally {
      setTestingLocale(null);
    }
  };

  const handleActivateWebhook = () => {
    startWebhook(async () => {
      const res = await registerTelegramWebhookAction();
      if (!res.ok) {
        toastError("tg-webhook-err", res.error, { provider: "telegram" });
        return;
      }
      setWebhook((prev) => ({
        ...prev,
        configured: true,
        url: res.webhookUrl,
        lastErrorMessage: null,
      }));
      toastSuccess("tg-webhook-ok", res.message, { provider: "telegram" });
      router.refresh();
    });
  };

  const handleManualPricePush = async (mode: "official" | "predictions") => {
    if (pushingPriceMode) return;
    setPushingPriceMode(mode);
    try {
      const res = await triggerManualPriceAlertAction(mode);
      if (!res.ok) {
        toastError("tg-price-push-err", res.error, { provider: "telegram" });
        return;
      }
      toastSuccess("tg-price-push-ok", res.message, { provider: "telegram" });
      router.refresh();
    } finally {
      setPushingPriceMode(null);
    }
  };

  const handleSendTestLiveAlert = async () => {
    if (sendingTestLiveAlert) return;
    setSendingTestLiveAlert(true);
    try {
      const res = await sendTestLiveAlertAction({
        locale: liveCardLang,
        scenario: liveCardScenario,
      });
      if (!res.ok) {
        toastError("tg-live-test-err", res.error, { provider: "telegram" });
        return;
      }
      toastSuccess("tg-live-test-ok", res.message, { provider: "telegram" });
    } finally {
      setSendingTestLiveAlert(false);
    }
  };

  const handleSendTestDoctorNote = async () => {
    if (sendingTestNote) return;
    setSendingTestNote(true);
    try {
      const res = await sendTestDoctorNoteAction({
        locale: noteCardLang,
        kind: noteCardKind,
      });
      if (!res.ok) {
        toastError("tg-note-test-err", res.error, { provider: "telegram" });
        return;
      }
      toastSuccess("tg-note-test-ok", res.message, { provider: "telegram" });
    } finally {
      setSendingTestNote(false);
    }
  };

  const noteKindLabels: Record<DoctorNoteKind, string> = {
    blank_streak: copy.doctorNoteKindBlank,
    unlucky_xgi: copy.doctorNoteKindUnlucky,
    rotation_risk: copy.doctorNoteKindRotation,
    cs_drought: copy.doctorNoteKindCsDrought,
    hot_streak: copy.doctorNoteKindHotStreak,
    bench_regret: copy.doctorNoteKindBenchRegret,
    yellow_tightrope: copy.doctorNoteKindYellow,
    sudden_injury: copy.doctorNoteKindInjury,
    five_ft_cap: copy.doctorNoteKindFiveFt,
  };

  const activeCaption =
    cardMode === "official"
      ? cardLang === "ar"
        ? captions.officialAr
        : captions.officialEn
      : cardLang === "ar"
        ? captions.predictionsAr
        : captions.predictionsEn;

  const handleCopyPriceCaption = async () => {
    if (!activeCaption) return;
    try {
      await navigator.clipboard.writeText(activeCaption);
      toastSuccess("fb-caption-copied", copy.captionCopiedToast);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSendCustomBroadcast = () => {
    startBroadcast(async () => {
      const res = await sendCustomSocialBroadcastAction({
        textAr: broadcastAr,
        textEn: broadcastEn,
        buttonText: broadcastBtnText,
        buttonUrl: broadcastBtnUrl,
        targetAr,
        targetEn,
        targetBot,
      });
      if (!res.ok) {
        toastError("tg-broadcast-err", res.error, { provider: "telegram" });
        return;
      }
      setBroadcastAr("");
      setBroadcastEn("");
      setBroadcastBtnText("");
      setBroadcastBtnUrl("");
      toastSuccess("tg-broadcast-ok", res.message, { provider: "telegram" });
      router.refresh();
    });
  };

  const cardPreviewUrl = `/api/social/price-card?locale=${cardLang}&mode=${cardMode}&fallback=1&v=${cardTick}`;
  const cardDownloadUrl = `/api/social/price-card?locale=${cardLang}&mode=${cardMode}&fallback=1&download=1`;
  const liveAlertPreviewUrl = `/api/social/live-alert-card?locale=${liveCardLang}&scenario=${liveCardScenario}&v=${liveCardTick}`;
  const doctorNotePreviewUrl = `/api/social/doctor-note-card?locale=${noteCardLang}&kind=${noteCardKind}&v=${noteCardTick}`;

  const formatLogType = (type: NotifyType): string => {
    switch (type) {
      case "PRICE_CHANGE":
        return copy.logTypeOfficialPrice;
      case "PRICE_PREDICTION":
        return copy.logTypePredictPrice;
      case "LIVE_MATCH_ALERT":
        return copy.logTypeLiveAlert;
      case "DOCTOR_NOTE":
        return copy.logTypeDoctorNote;
      case "DEADLINE_REMINDER":
        return copy.logTypeDeadline;
      case "LEAK":
        return copy.logTypeLeak;
      case "PRESS_CONFERENCE":
        return copy.logTypePress;
      case "CUSTOM_BROADCAST":
        return copy.logTypeCustom;
      default:
        return copy.logTypeArticle;
    }
  };

  const formatLogTarget = (target: string): string => {
    if (target === "CHANNEL_AR") return copy.logTargetAr;
    if (target === "CHANNEL_EN") return copy.logTargetEn;
    return copy.logTargetBot;
  };

  return (
    <div dir="rtl" className="mx-auto max-w-6xl space-y-6 px-3.5 sm:px-6">
      {/* Top Studio Header + Save CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-sans text-xl font-extrabold tracking-tight text-navy sm:text-2xl">
            {copy.title}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
            {copy.subtitle}
          </p>
        </div>

        <Button
          type="button"
          onClick={handleSaveAll}
          disabled={isSaving}
          className="btn-tactile-pitch h-10 shrink-0 gap-2 rounded-xl px-5 text-sm font-extrabold text-navy-deep"
        >
          {isSaving ? (
            <Spinner className="size-4" />
          ) : (
            <Save aria-hidden="true" className="size-4" />
          )}
          <span>{isSaving ? copy.savingSettings : copy.saveSettingsAction}</span>
        </Button>
      </div>

      {/* Live KPI Status Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="news-card-shell rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-muted-foreground">
              {copy.kpiArChannel}
            </span>
            <TelegramSocialIcon className="size-4 text-sky-strong" />
          </div>
          <p
            className={cn(
              "mt-2 text-base font-extrabold",
              settings.telegramChannelArId ? "text-pitch-strong" : "text-slate-500"
            )}
          >
            {settings.telegramChannelArId
              ? copy.statusConnected
              : copy.statusNotSet}
          </p>
          {settings.telegramChannelArId ? (
            <p
              dir="ltr"
              className="mt-0.5 truncate text-xs font-semibold text-navy"
            >
              {settings.telegramChannelArId}
            </p>
          ) : null}
        </div>

        <div className="news-card-shell rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-muted-foreground">
              {copy.kpiEnChannel}
            </span>
            <Globe aria-hidden="true" className="size-4 text-action" />
          </div>
          <p
            className={cn(
              "mt-2 text-base font-extrabold",
              settings.telegramChannelEnId ? "text-pitch-strong" : "text-slate-500"
            )}
          >
            {settings.telegramChannelEnId
              ? copy.statusConnected
              : copy.statusNotSet}
          </p>
          {settings.telegramChannelEnId ? (
            <p
              dir="ltr"
              className="mt-0.5 truncate text-xs font-semibold text-navy"
            >
              {settings.telegramChannelEnId}
            </p>
          ) : null}
        </div>

        <div className="news-card-shell rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-muted-foreground">
              {copy.kpiSubscribers}
            </span>
            <Users aria-hidden="true" className="size-4 text-navy" />
          </div>
          <p className="mt-2 text-base font-extrabold tabular-nums text-navy">
            {subscriberStats.total}
          </p>
          <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
            {format(copy.kpiSubscribersSplit, {
              ar: subscriberStats.ar,
              en: subscriberStats.en,
            })}
          </p>
        </div>

        <div className="news-card-shell rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-muted-foreground">
              {copy.kpiWebhook}
            </span>
            <Radio aria-hidden="true" className="size-4 text-pitch-strong" />
          </div>
          <p
            className={cn(
              "mt-2 text-base font-extrabold",
              webhook.configured ? "text-pitch-strong" : "text-gold-strong"
            )}
          >
            {webhook.configured
              ? copy.statusWebhookLive
              : copy.statusWebhookLocal}
          </p>
          <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
            {format(copy.webhookPendingCount, {
              count: webhook.pendingUpdateCount,
            })}
          </p>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Right Column (7 cols): Channels + Automations + Social Links */}
        <div className="space-y-6 lg:col-span-7">
          {/* Card 1: Arabic & English Telegram Channels */}
          <section className="news-card-shell space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-sky/12 text-sky-strong">
                <TelegramSocialIcon className="size-4" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-navy sm:text-base">
                  {copy.channelsCardTitle}
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {format(copy.channelsCardHint, { bot: botUsername })}
                </p>
              </div>
            </div>

            {/* Arabic Channel Box */}
            <div className="space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-extrabold text-navy">
                  {copy.channelArIdLabel}
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingLocale !== null}
                  onClick={() => void handleTestChannel("ar")}
                  className="h-8 gap-1.5 rounded-lg text-xs font-bold"
                >
                  {testingLocale === "ar" ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Send aria-hidden="true" className="size-3.5 text-sky-strong" />
                  )}
                  <span>
                    {testingLocale === "ar"
                      ? copy.testingChannel
                      : copy.testChannelAction}
                  </span>
                </Button>
              </div>
              <Input
                dir="ltr"
                value={settings.telegramChannelArId}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    telegramChannelArId: e.target.value,
                  }))
                }
                placeholder={copy.channelArIdPlaceholder}
              />
              <div>
                <Label className="text-micro font-bold text-muted-foreground">
                  {copy.channelArUrlLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.telegramChannelArUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      telegramChannelArUrl: e.target.value,
                    }))
                  }
                  placeholder={copy.channelArUrlPlaceholder}
                  className="mt-1"
                />
              </div>
            </div>

            {/* English Channel Box */}
            <div className="space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-extrabold text-navy">
                  {copy.channelEnIdLabel}
                </Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingLocale !== null}
                  onClick={() => void handleTestChannel("en")}
                  className="h-8 gap-1.5 rounded-lg text-xs font-bold"
                >
                  {testingLocale === "en" ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <Send aria-hidden="true" className="size-3.5 text-sky-strong" />
                  )}
                  <span>
                    {testingLocale === "en"
                      ? copy.testingChannel
                      : copy.testChannelAction}
                  </span>
                </Button>
              </div>
              <Input
                dir="ltr"
                value={settings.telegramChannelEnId}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    telegramChannelEnId: e.target.value,
                  }))
                }
                placeholder={copy.channelEnIdPlaceholder}
              />
              <div>
                <Label className="text-micro font-bold text-muted-foreground">
                  {copy.channelEnUrlLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.telegramChannelEnUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      telegramChannelEnUrl: e.target.value,
                    }))
                  }
                  placeholder={copy.channelEnUrlPlaceholder}
                  className="mt-1"
                />
              </div>
            </div>

            {/* Webhook Activation Box */}
            <div className="flex flex-col gap-3 rounded-xl border border-navy/15 bg-navy/4 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-navy">
                  {copy.webhookCardTitle}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {webhook.configured
                    ? format(copy.webhookCurrentUrl, { url: webhook.url })
                    : copy.webhookNotConfigured}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isActivatingWebhook}
                onClick={handleActivateWebhook}
                className="h-9 shrink-0 gap-1.5 rounded-xl text-xs font-extrabold"
              >
                {isActivatingWebhook ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Radio aria-hidden="true" className="size-3.5 text-pitch-strong" />
                )}
                <span>
                  {isActivatingWebhook
                    ? copy.registeringWebhook
                    : copy.registerWebhookAction}
                </span>
              </Button>
            </div>
          </section>

          {/* Card 2: Automations & Channel Deadline Schedule */}
          <section className="news-card-shell space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-pitch-soft text-pitch-strong">
                <Settings2 aria-hidden="true" className="size-4" />
              </span>
              <h2 className="text-sm font-extrabold text-navy sm:text-base">
                {copy.automationCardTitle}
              </h2>
            </div>

            <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/50">
              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.toggleAutoArticles}</span>
                <input
                  type="checkbox"
                  checked={settings.autoSendArticlesToTelegram}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      autoSendArticlesToTelegram: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.toggleOfficialPrices}</span>
                <input
                  type="checkbox"
                  checked={settings.autoSendOfficialPrices}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      autoSendOfficialPrices: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>

              <div className="space-y-2.5 px-3.5 py-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-bold text-navy">
                  <span>{copy.togglePreMidnightPrices}</span>
                  <input
                    type="checkbox"
                    checked={settings.autoSendPreMidnightPrices}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        autoSendPreMidnightPrices: e.target.checked,
                      }))
                    }
                    className="size-4 shrink-0 accent-navy"
                  />
                </label>

                {settings.autoSendPreMidnightPrices ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-micro font-semibold text-muted-foreground">
                      {copy.preMidnightLeadLabel}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {LEAD_HOUR_OPTIONS.map((hrs) => {
                        const active = settings.preMidnightLeadHours === hrs;
                        return (
                          <button
                            key={hrs}
                            type="button"
                            onClick={() =>
                              setSettings((prev) => ({
                                ...prev,
                                preMidnightLeadHours: hrs,
                              }))
                            }
                            className={cn(
                              "cursor-pointer rounded-lg border px-2.5 py-1 text-micro font-extrabold transition-colors",
                              active
                                ? "border-navy bg-navy text-white"
                                : "border-slate-200 bg-white text-navy hover:bg-slate-100"
                            )}
                          >
                            {format(copy.preMidnightHoursOption, { hours: hrs })}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.toggleBotPersonal}</span>
                <input
                  type="checkbox"
                  checked={settings.enableBotPersonalAlerts}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      enableBotPersonalAlerts: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.toggleBotLiveAlerts}</span>
                <input
                  type="checkbox"
                  checked={settings.enableBotLiveAlerts}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      enableBotLiveAlerts: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.toggleBotDoctorNotes}</span>
                <input
                  type="checkbox"
                  checked={settings.enableBotDoctorNotes}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      enableBotDoctorNotes: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-xs font-bold text-navy">
                <span>{copy.togglePostDeadlineUpdates}</span>
                <input
                  type="checkbox"
                  checked={settings.autoSendPostDeadlineUpdates}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      autoSendPostDeadlineUpdates: e.target.checked,
                    }))
                  }
                  className="size-4 shrink-0 accent-navy"
                />
              </label>
            </div>

            {/* Public Channels Deadline Reminder Tiers */}
            <div className="space-y-2">
              <p className="text-xs font-extrabold text-navy">
                {copy.channelDeadlinesLabel}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_DEADLINE_TIERS.map((tier) => {
                  const selected = settings.channelDeadlineTiers.includes(tier);
                  return (
                    <button
                      key={tier}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleDeadlineTier(tier)}
                      className={cn(
                        "flex h-10 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors",
                        selected
                          ? "border-navy bg-navy text-white"
                          : "border-slate-200 bg-white text-navy hover:bg-slate-50"
                      )}
                    >
                      <span>{tiersCopy[tier]}</span>
                      {selected ? (
                        <Check aria-hidden="true" className="size-3.5 text-pitch" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Card 3: Website Social Media Links */}
          <section className="news-card-shell space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-navy/8 text-navy">
                <Link2 aria-hidden="true" className="size-4" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-navy sm:text-base">
                  {copy.linksCardTitle}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {copy.linksCardHint}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.facebookLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.facebookUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: {
                        ...prev.socialLinks,
                        facebookUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={copy.facebookPlaceholder}
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.xLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.xUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: { ...prev.socialLinks, xUrl: e.target.value },
                    }))
                  }
                  placeholder={copy.xPlaceholder}
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.instagramLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.instagramUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: {
                        ...prev.socialLinks,
                        instagramUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={copy.instagramPlaceholder}
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.youtubeLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.youtubeUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: {
                        ...prev.socialLinks,
                        youtubeUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={copy.youtubePlaceholder}
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.whatsappLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.whatsappUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: {
                        ...prev.socialLinks,
                        whatsappUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={copy.whatsappPlaceholder}
                  className="mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.tiktokLabel}
                </Label>
                <Input
                  dir="ltr"
                  value={settings.socialLinks.tiktokUrl}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      socialLinks: {
                        ...prev.socialLinks,
                        tiktokUrl: e.target.value,
                      },
                    }))
                  }
                  placeholder={copy.tiktokPlaceholder}
                  className="mt-1"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                onClick={handleSaveAll}
                disabled={isSaving}
                className="btn-tactile-navy h-10 gap-2 rounded-xl px-5 text-xs font-extrabold text-white"
              >
                {isSaving ? (
                  <Spinner className="size-4" />
                ) : (
                  <Save aria-hidden="true" className="size-4 text-pitch" />
                )}
                <span>
                  {isSaving ? copy.savingSettings : copy.saveSettingsAction}
                </span>
              </Button>
            </div>
          </section>
        </div>

        {/* Left Column (5 cols): Live Price Card Studio + Urgent Broadcast */}
        <div className="space-y-6 lg:col-span-5">
          {/* Card 4: Auto-Generated Price Changes Card Studio */}
          <section className="news-card-shell space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-pitch-soft text-pitch-strong">
                  <ImageIcon aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-navy">
                    {copy.priceCardTitle}
                  </h2>
                  <p className="mt-0.5 text-micro leading-relaxed text-muted-foreground">
                    {copy.priceCardSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={copy.priceCardTitle}
                onClick={() => setCardTick((t) => t + 1)}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-50"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
              </button>
            </div>

            {/* Segmented Mode & Language Switchers */}
            <div className="grid grid-cols-2 gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setCardLang("ar")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    cardLang === "ar"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardLangAr}
                </button>
                <button
                  type="button"
                  onClick={() => setCardLang("en")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    cardLang === "en"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardLangEn}
                </button>
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setCardMode("official")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    cardMode === "official"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardModeOfficial}
                </button>
                <button
                  type="button"
                  onClick={() => setCardMode("predictions")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    cardMode === "predictions"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardModePredictions}
                </button>
              </div>
            </div>

            {/* Live Rendered Card Preview */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-navy-deep/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={cardPreviewUrl}
                alt={copy.priceCardTitle}
                className="block h-auto w-full object-contain"
              />
            </div>

            {/* Download + Copy Facebook Caption + Manual Push */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-9.5 gap-1.5 rounded-xl text-xs font-extrabold"
              >
                <a href={cardDownloadUrl} download>
                  <Download aria-hidden="true" className="size-3.5 text-navy" />
                  <span>{copy.downloadCardAction}</span>
                </a>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyPriceCaption}
                className="h-9.5 gap-1.5 rounded-xl text-xs font-extrabold"
              >
                <Copy aria-hidden="true" className="size-3.5 text-action" />
                <span>{copy.copyCaptionAction}</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                size="sm"
                disabled={pushingPriceMode !== null}
                onClick={() => void handleManualPricePush("official")}
                className="btn-tactile-pitch h-9.5 gap-1.5 rounded-xl text-xs font-extrabold text-navy-deep"
              >
                {pushingPriceMode === "official" ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Send aria-hidden="true" className="size-3.5" />
                )}
                <span>
                  {pushingPriceMode === "official"
                    ? copy.pushingAlert
                    : copy.pushOfficialNowAction}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pushingPriceMode !== null}
                onClick={() => void handleManualPricePush("predictions")}
                className="h-9.5 gap-1.5 rounded-xl text-xs font-extrabold"
              >
                {pushingPriceMode === "predictions" ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <Send aria-hidden="true" className="size-3.5 text-gold-strong" />
                )}
                <span>
                  {pushingPriceMode === "predictions"
                    ? copy.pushingAlert
                    : copy.pushPredictNowAction}
                </span>
              </Button>
            </div>
          </section>

          {/* Card 4B: Live Matchday Squad Alert Card Preview & Test */}
          <section className="news-card-shell space-y-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch">
                  <Zap aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-navy">
                    {copy.liveAlertCardTitle}
                  </h2>
                  <p className="mt-0.5 text-micro leading-relaxed text-muted-foreground">
                    {copy.liveAlertCardSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={copy.liveAlertCardTitle}
                onClick={() => setLiveCardTick((t) => t + 1)}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-50"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setLiveCardLang("ar")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    liveCardLang === "ar"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardLangAr}
                </button>
                <button
                  type="button"
                  onClick={() => setLiveCardLang("en")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    liveCardLang === "en"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.cardLangEn}
                </button>
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setLiveCardScenario("goal_up")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    liveCardScenario === "goal_up"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.liveAlertScenarioGoalUp}
                </button>
                <button
                  type="button"
                  onClick={() => setLiveCardScenario("cs_down")}
                  className={cn(
                    "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                    liveCardScenario === "cs_down"
                      ? "bg-navy text-white"
                      : "text-slate-600 hover:text-navy"
                  )}
                >
                  {copy.liveAlertScenarioCsDown}
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-canvas">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={liveAlertPreviewUrl}
                alt={copy.liveAlertCardTitle}
                className="block h-auto w-full object-contain"
              />
            </div>

            <Button
              type="button"
              size="sm"
              disabled={sendingTestLiveAlert}
              onClick={() => void handleSendTestLiveAlert()}
              className="btn-tactile-pitch h-10 w-full gap-1.5 rounded-xl text-xs font-extrabold text-navy-deep"
            >
              {sendingTestLiveAlert ? (
                <Spinner className="size-3.5" />
              ) : (
                <Send aria-hidden="true" className="size-3.5" />
              )}
              <span>
                {sendingTestLiveAlert
                  ? copy.sendingTestLiveAlert
                  : copy.sendTestLiveAlertAction}
              </span>
            </Button>
          </section>

          {/* Card 4c: Smart Doctor Squad Notes Preview Studio (All 9 Types) */}
          <section className="news-card-shell space-y-3.5 rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex size-8 items-center justify-center rounded-xl bg-navy text-pitch">
                  <ImageIcon aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-navy">
                    {copy.doctorNoteCardTitle}
                  </h2>
                  <p className="mt-0.5 text-micro text-muted-foreground">
                    {copy.doctorNoteCardSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNoteCardTick((n) => n + 1)}
                aria-label={copy.doctorNoteCardTitle}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy transition-colors hover:bg-slate-50"
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
              </button>
            </div>

            <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-100/80 p-0.5">
              <button
                type="button"
                onClick={() => setNoteCardLang("ar")}
                className={cn(
                  "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                  noteCardLang === "ar"
                    ? "bg-navy text-white"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.cardLangAr}
              </button>
              <button
                type="button"
                onClick={() => setNoteCardLang("en")}
                className={cn(
                  "flex-1 cursor-pointer rounded-lg py-1.5 text-xs font-extrabold transition-colors",
                  noteCardLang === "en"
                    ? "bg-navy text-white"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                {copy.cardLangEn}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {ALL_DOCTOR_NOTE_KINDS.map((kind) => {
                const active = noteCardKind === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setNoteCardKind(kind)}
                    className={cn(
                      "cursor-pointer rounded-lg border px-2 py-1.5 text-center text-micro font-bold transition-colors",
                      active
                        ? "border-navy bg-navy text-white"
                        : "border-slate-200 bg-white text-navy hover:bg-slate-50"
                    )}
                  >
                    {noteKindLabels[kind]}
                  </button>
                );
              })}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-canvas">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={doctorNotePreviewUrl}
                alt={copy.doctorNoteCardTitle}
                className="block h-auto w-full object-contain"
              />
            </div>

            <Button
              type="button"
              size="sm"
              disabled={sendingTestNote}
              onClick={() => void handleSendTestDoctorNote()}
              className="btn-tactile-navy h-10 w-full gap-1.5 rounded-xl text-xs font-extrabold text-white"
            >
              {sendingTestNote ? (
                <Spinner className="size-3.5" />
              ) : (
                <Send aria-hidden="true" className="size-3.5 text-pitch" />
              )}
              <span>
                {sendingTestNote
                  ? copy.sendingTestDoctorNote
                  : copy.sendTestDoctorNoteAction}
              </span>
            </Button>
          </section>

          {/* Card 5: Urgent Custom Broadcast */}
          <section className="news-card-shell space-y-3.5 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-8 items-center justify-center rounded-xl bg-danger/10 text-danger">
                <Megaphone aria-hidden="true" className="size-4" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-navy">
                  {copy.broadcastCardTitle}
                </h2>
                <p className="mt-0.5 text-micro text-muted-foreground">
                  {copy.broadcastCardSubtitle}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.broadcastArLabel}
                </Label>
                <textarea
                  rows={3}
                  value={broadcastAr}
                  onChange={(e) => setBroadcastAr(e.target.value)}
                  placeholder={copy.broadcastArPlaceholder}
                  className="mt-1 w-full rounded-xl border border-input bg-white px-3 py-2 text-sm text-navy outline-none focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/20"
                />
              </div>

              <div>
                <Label className="text-xs font-bold text-navy">
                  {copy.broadcastEnLabel}
                </Label>
                <textarea
                  dir="ltr"
                  rows={2}
                  value={broadcastEn}
                  onChange={(e) => setBroadcastEn(e.target.value)}
                  placeholder={copy.broadcastEnPlaceholder}
                  className="mt-1 w-full rounded-xl border border-input bg-white px-3 py-2 text-sm text-navy outline-none focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <Label className="text-micro font-bold text-muted-foreground">
                    {copy.broadcastBtnTextLabel}
                  </Label>
                  <Input
                    value={broadcastBtnText}
                    onChange={(e) => setBroadcastBtnText(e.target.value)}
                    placeholder={copy.broadcastBtnTextPlaceholder}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label className="text-micro font-bold text-muted-foreground">
                    {copy.broadcastBtnUrlLabel}
                  </Label>
                  <Input
                    dir="ltr"
                    value={broadcastBtnUrl}
                    onChange={(e) => setBroadcastBtnUrl(e.target.value)}
                    placeholder={copy.broadcastBtnUrlPlaceholder}
                    className="mt-1"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-navy">
                  <input
                    type="checkbox"
                    checked={targetAr}
                    onChange={(e) => setTargetAr(e.target.checked)}
                    className="size-4 accent-navy"
                  />
                  <span>{copy.broadcastTargetAr}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-navy">
                  <input
                    type="checkbox"
                    checked={targetEn}
                    onChange={(e) => setTargetEn(e.target.checked)}
                    className="size-4 accent-navy"
                  />
                  <span>{copy.broadcastTargetEn}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-navy">
                  <input
                    type="checkbox"
                    checked={targetBot}
                    onChange={(e) => setTargetBot(e.target.checked)}
                    className="size-4 accent-navy"
                  />
                  <span>{copy.broadcastTargetBot}</span>
                </label>
              </div>

              <Button
                type="button"
                onClick={handleSendCustomBroadcast}
                disabled={isSendingBroadcast}
                className="btn-tactile-navy h-10 w-full gap-2 rounded-xl text-xs font-extrabold text-white"
              >
                {isSendingBroadcast ? (
                  <Spinner className="size-4" />
                ) : (
                  <Send aria-hidden="true" className="size-4 text-pitch" />
                )}
                <span>
                  {isSendingBroadcast
                    ? copy.sendingBroadcast
                    : copy.sendBroadcastAction}
                </span>
              </Button>
            </div>
          </section>
        </div>
      </div>

      {/* Bottom Card: Recent Broadcasts Audit Log */}
      <section className="news-card-shell space-y-3 rounded-2xl p-4 sm:p-5">
        <h2 className="text-sm font-extrabold text-navy sm:text-base">
          {copy.logsCardTitle}
        </h2>

        {logs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-8 text-center text-xs font-semibold text-muted-foreground">
            {copy.logsEmpty}
          </p>
        ) : (
          <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            {logs.map((log) => {
              const isDelivered = isBroadcastDelivered(log.status);
              return (
                <div
                  key={log.id}
                  className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    {isDelivered ? (
                      <CheckCircle2
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-pitch-strong"
                      />
                    ) : (
                      <XCircle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-danger"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-navy px-2 py-0.5 text-micro font-extrabold text-white">
                          {formatLogType(log.type)}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-micro font-bold text-navy">
                          {formatLogTarget(log.target)}
                        </span>
                        {log.title ? (
                          <span className="truncate text-xs font-bold text-navy">
                            {log.title}
                          </span>
                        ) : null}
                      </div>
                      {log.summary || log.error ? (
                        <p className="mt-0.5 truncate text-micro text-muted-foreground">
                          {log.error ? log.error : log.summary}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-micro font-bold tabular-nums">
                    <span className="text-pitch-strong">
                      {format(copy.logSentCount, { sent: log.sentCount })}
                    </span>
                    {log.failedCount > 0 ? (
                      <span className="text-danger">
                        {format(copy.logFailedCount, { failed: log.failedCount })}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground">
                      <LocalTime
                        iso={log.createdAt}
                        locale="ar"
                        variant="datetime"
                      />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
