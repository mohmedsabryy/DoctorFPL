"use client";

import { useEffect, useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import type { DeadlineTier } from "@prisma/client";
import {
  Bell,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Newspaper,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Sliders,
  Terminal,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  checkTelegramLinkStatusAction,
  sendTestTelegramAlertAction,
  startTelegramLinkAction,
  toggleTelegramActiveAction,
  unlinkTelegramAction,
  updateNotificationPreferencesAction,
  type PreferencesInput,
} from "@/actions/notifications";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const ALL_TIERS: readonly DeadlineTier[] = [
  "T24H",
  "T6H",
  "T2H",
  "T1H",
  "T30M",
  "T10M",
];

type TopicFlagKey =
  | "notifyLiveMatchAlerts"
  | "notifyDoctorNotes"
  | "notifyPriceChanges"
  | "notifyPricePredictions"
  | "notifyLeak"
  | "notifyExpert"
  | "notifyCaptaincy"
  | "notifyPressConf"
  | "notifyArticle";

const TOPIC_KEYS: readonly TopicFlagKey[] = [
  "notifyLiveMatchAlerts",
  "notifyDoctorNotes",
  "notifyPriceChanges",
  "notifyPricePredictions",
  "notifyLeak",
  "notifyExpert",
  "notifyCaptaincy",
  "notifyPressConf",
  "notifyArticle",
];

const PREF_LOCALES: readonly ("AR" | "EN")[] = ["AR", "EN"];

function TelegramPaperPlane({ className }: { className?: string }) {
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

export type TelegramStateProps = {
  linked: boolean;
  username: string | null;
  active: boolean;
};

export type TelegramChannelsProps = {
  arUrl: string | null;
  enUrl: string | null;
};

export function NotificationsCard({
  initialTelegram,
  initialPreferences,
  telegramChannels,
}: {
  initialTelegram: TelegramStateProps;
  initialPreferences: PreferencesInput;
  telegramChannels?: TelegramChannelsProps;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.notifications;

  const [telegram, setTelegram] = useState<TelegramStateProps>(initialTelegram);
  const [prefs, setPrefs] = useState<PreferencesInput>(initialPreferences);

  // Connect Telegram dialog state
  const [connectOpen, setConnectOpen] = useState(false);
  const [startingLink, setStartingLink] = useState(false);
  const [handshake, setHandshake] = useState<{
    botUsername: string;
    code: string;
    deepLink: string;
  } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Unlink / Pause / Test busy states
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [togglingActive, setTogglingActive] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  // Customize preferences dialog state
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [draftPrefs, setDraftPrefs] =
    useState<PreferencesInput>(initialPreferences);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Personal Bot (i) benefits modal state
  const [botInfoOpen, setBotInfoOpen] = useState(false);
  // Public Telegram Channels (i) info modal state
  const [channelsInfoOpen, setChannelsInfoOpen] = useState(false);

  // Poll handshake status every 2.5s while the Connect Telegram modal is open
  useEffect(() => {
    if (!connectOpen || !handshake) return;

    let cancelled = false;
    const intervalId = window.setInterval(async () => {
      const status = await checkTelegramLinkStatusAction();
      if (cancelled || !status.ok || !status.linked) return;

      setTelegram({
        linked: true,
        username: status.username,
        active: status.active,
      });
      setConnectOpen(false);
      setHandshake(null);
      toastSuccess("tg-connected", copy.connectedSuccess, {
        title: copy.connectedTitle,
        provider: "telegram",
      });
      router.refresh();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [connectOpen, handshake, copy.connectedSuccess, copy.connectedTitle, router]);

  async function handleStartConnect() {
    if (startingLink) return;
    setStartingLink(true);
    const result = await startTelegramLinkAction();
    setStartingLink(false);

    if (!result.ok) {
      toastError("tg-connect", result.error, { provider: "telegram" });
      return;
    }

    setCopiedCmd(false);
    setHandshake({
      botUsername: result.botUsername,
      code: result.code,
      deepLink: result.deepLink,
    });
    setConnectOpen(true);
  }

  async function handleToggleActive() {
    if (togglingActive) return;
    const nextActive = !telegram.active;
    setTogglingActive(true);
    const result = await toggleTelegramActiveAction(nextActive);
    setTogglingActive(false);

    if (!result.ok) {
      toastError("tg-toggle", result.error, { provider: "telegram" });
      return;
    }

    setTelegram((prev) => ({ ...prev, active: nextActive }));
    toastSuccess("tg-toggle", nextActive ? copy.resumedToast : copy.pausedToast, {
      provider: "telegram",
    });
    router.refresh();
  }

  async function handleConfirmUnlink() {
    if (unlinking) return;
    setUnlinking(true);
    const result = await unlinkTelegramAction();
    setUnlinking(false);

    if (!result.ok) {
      toastError("tg-unlink", result.error, { provider: "telegram" });
      return;
    }

    setTelegram({ linked: false, username: null, active: false });
    setConfirmUnlinkOpen(false);
    toastSuccess("tg-unlink", copy.unlinkedToast, { provider: "telegram" });
    router.refresh();
  }

  async function handleSendTest() {
    if (sendingTest) return;
    setSendingTest(true);
    const result = await sendTestTelegramAlertAction();
    setSendingTest(false);

    if (!result.ok) {
      toastError("tg-test", result.error, { provider: "telegram" });
      return;
    }

    toastSuccess("tg-test", copy.testSentToast, { provider: "telegram" });
  }

  function openPrefsModal() {
    setDraftPrefs(prefs);
    setPrefsOpen(true);
  }

  function toggleTier(tier: DeadlineTier) {
    setDraftPrefs((prev) => {
      const exists = prev.deadlineTiers.includes(tier);
      const nextTiers = exists
        ? prev.deadlineTiers.filter((t) => t !== tier)
        : ALL_TIERS.filter(
            (t) => prev.deadlineTiers.includes(t) || t === tier
          );
      return { ...prev, deadlineTiers: nextTiers };
    });
  }

  async function onSavePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPrefs) return;
    setSavingPrefs(true);
    const result = await updateNotificationPreferencesAction(draftPrefs);
    setSavingPrefs(false);

    if (!result.ok) {
      toastError("prefs-save", result.error);
      return;
    }

    setPrefs(draftPrefs);
    setPrefsOpen(false);
    toastSuccess("prefs-save", copy.prefsSavedToast);
    router.refresh();
  }

  const enabledTopicsCount = [
    prefs.notifyLiveMatchAlerts,
    prefs.notifyDoctorNotes,
    prefs.notifyPriceChanges,
    prefs.notifyPricePredictions,
    prefs.notifyLeak,
    prefs.notifyExpert,
    prefs.notifyCaptaincy,
    prefs.notifyPressConf,
    prefs.notifyArticle,
  ].filter(Boolean).length;

  const tiersShortText = prefs.deadlineTiers
    .map((tier) => copy.tiersShort[tier])
    .join(" · ");

  const summaryText =
    prefs.deadlineTiers.length > 0
      ? format(copy.prefsSummary, {
          tiers: tiersShortText,
          count: enabledTopicsCount,
        })
      : enabledTopicsCount > 0
        ? format(copy.prefsNoneSummary, { count: enabledTopicsCount })
        : copy.noAlertsSummary;

  const manualStartCommand = handshake ? `/start ${handshake.code}` : "";

  const topicLabels: Record<TopicFlagKey, string> = {
    notifyLiveMatchAlerts: copy.topicLiveMatchAlerts,
    notifyDoctorNotes: copy.topicDoctorNotes,
    notifyPriceChanges: copy.topicPriceChanges,
    notifyPricePredictions: copy.topicPricePredictions,
    notifyLeak: copy.topicLeak,
    notifyExpert: copy.topicExpert,
    notifyCaptaincy: copy.topicCaptaincy,
    notifyPressConf: copy.topicPressConf,
    notifyArticle: copy.topicArticle,
  };

  const localeLabels: Record<"AR" | "EN", string> = {
    AR: copy.langAr,
    EN: copy.langEn,
  };

  async function copyManualCommand() {
    if (!manualStartCommand || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(manualStartCommand);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      // Ignore clipboard permission denial
    }
  }

  const orderedChannels: Array<{
    key: "ar" | "en";
    label: string;
    url: string;
    isPrimary: boolean;
  }> = [];

  if (locale === "ar") {
    if (telegramChannels?.arUrl) {
      orderedChannels.push({
        key: "ar",
        label: copy.channelArName,
        url: telegramChannels.arUrl,
        isPrimary: true,
      });
    }
    if (telegramChannels?.enUrl) {
      orderedChannels.push({
        key: "en",
        label: copy.channelEnName,
        url: telegramChannels.enUrl,
        isPrimary: orderedChannels.length === 0,
      });
    }
  } else {
    if (telegramChannels?.enUrl) {
      orderedChannels.push({
        key: "en",
        label: copy.channelEnName,
        url: telegramChannels.enUrl,
        isPrimary: true,
      });
    }
    if (telegramChannels?.arUrl) {
      orderedChannels.push({
        key: "ar",
        label: copy.channelArName,
        url: telegramChannels.arUrl,
        isPrimary: orderedChannels.length === 0,
      });
    }
  }

  return (
    <>
      <div className="divide-y divide-border">
        {/* Row 0: Official Public Telegram Channels (AR & EN) + (i) Info Trigger */}
        {orderedChannels.length > 0 ? (
          <div className="flex flex-col gap-3 pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-pitch-strong/25 bg-pitch-soft text-pitch-strong">
                <TelegramPaperPlane className="size-4.5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-bold text-navy">
                    {copy.channelsLabel}
                  </p>
                  <button
                    type="button"
                    aria-label={copy.channelsInfoAria}
                    title={copy.channelsInfoAria}
                    onClick={() => setChannelsInfoOpen(true)}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-pitch-strong/30 bg-pitch-soft text-pitch-strong transition-colors hover:border-navy hover:bg-navy hover:text-white focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <Info aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {copy.channelJoinSub}
                </p>
              </div>
            </div>

            <div
              className={cn(
                "grid gap-2",
                orderedChannels.length > 1 ? "grid-cols-2" : "grid-cols-1"
              )}
            >
              {orderedChannels.map((ch) => (
                <Button
                  key={ch.key}
                  asChild
                  variant={ch.isPrimary ? "default" : "outline"}
                  size="sm"
                  className={cn(
                    "min-h-10 w-full justify-center gap-1 rounded-xl px-2 text-chip-name font-extrabold whitespace-nowrap sm:gap-1.5 sm:px-3.5 sm:text-xs",
                    ch.isPrimary
                      ? "btn-tactile-pitch text-navy-deep"
                      : "border-slate-300 bg-card text-navy hover:border-navy hover:bg-slate-50"
                  )}
                >
                  <a href={ch.url} target="_blank" rel="noopener noreferrer">
                    <TelegramPaperPlane className="size-3.5 shrink-0" />
                    <span>{ch.label}</span>
                    <ExternalLink
                      aria-hidden="true"
                      className="hidden size-3 shrink-0 opacity-75 sm:inline-block"
                    />
                  </a>
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Row 1: Personal Telegram Bot Connection + (i) Benefits Trigger */}
        <div
          className={cn(
            "flex flex-col gap-3 pb-4",
            orderedChannels.length > 0 && "pt-4"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-sky/25 bg-sky/10 text-sky-strong">
                <TelegramPaperPlane className="size-4.5" />
              </span>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-bold text-navy">
                    {copy.telegramLabel}
                  </p>
                  <button
                    type="button"
                    aria-label={copy.botInfoAria}
                    title={copy.botInfoAria}
                    onClick={() => setBotInfoOpen(true)}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-sky/30 bg-sky/10 text-sky-strong transition-colors hover:border-navy hover:bg-navy hover:text-white focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <Info aria-hidden="true" className="size-3.5" />
                  </button>
                  {telegram.linked ? (
                    telegram.active ? (
                      <Badge
                        variant="pitch"
                        className="border-pitch-strong/25 bg-pitch-soft py-0.5 text-pitch-strong"
                      >
                        <Check aria-hidden="true" className="size-3" />
                        {copy.telegramConnectedBadge}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="border-gold-strong/30 bg-gold-soft py-0.5 text-gold-strong"
                      >
                        {copy.telegramPausedBadge}
                      </Badge>
                    )
                  ) : null}
                </div>

                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {telegram.linked ? (
                    telegram.username ? (
                      <span dir="ltr" className="font-semibold text-navy">
                        @{telegram.username}
                      </span>
                    ) : (
                      copy.telegramConnectedNoUsername
                    )
                  ) : (
                    copy.telegramUnlinkedSub
                  )}
                </p>
              </div>
            </div>

            {!telegram.linked ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                loading={startingLink}
                onClick={handleStartConnect}
                className="min-h-11 font-semibold md:min-h-10"
              >
                {copy.connectAction}
              </Button>
            ) : null}
          </div>

          {telegram.linked ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={sendingTest}
                onClick={handleSendTest}
                className="min-h-11 gap-1.5 text-xs font-semibold md:min-h-9"
              >
                <Send aria-hidden="true" className="size-3.5" />
                {copy.testAction}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={togglingActive}
                onClick={handleToggleActive}
                className="min-h-11 gap-1.5 text-xs font-semibold md:min-h-9"
              >
                {telegram.active ? (
                  <Pause aria-hidden="true" className="size-3.5" />
                ) : (
                  <Play aria-hidden="true" className="size-3.5" />
                )}
                {telegram.active ? copy.pauseAction : copy.resumeAction}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmUnlinkOpen(true)}
                className="ms-auto min-h-11 px-2.5 text-xs font-semibold text-muted-foreground hover:bg-danger/8 hover:text-danger md:min-h-9"
              >
                {copy.unlinkAction}
              </Button>
            </div>
          ) : null}
        </div>

        {/* Row 2: Alert Preferences Summary & Pop-up Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Bell
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <p className="text-sm font-bold text-navy">{copy.prefsLabel}</p>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {summaryText}
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openPrefsModal}
            className="min-h-11 font-semibold md:min-h-10"
          >
            {copy.customizeAction}
          </Button>
        </div>
      </div>

      {/* Pop-up 1: Connect Telegram Handshake Modal */}
      <Dialog open={connectOpen} onOpenChange={setConnectOpen}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          {handshake ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-sans text-lg font-bold text-navy">
                  {copy.connectModalTitle}
                </DialogTitle>
                <DialogDescription>
                  {format(copy.connectModalBody, {
                    bot: handshake.botUsername,
                  })}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-3">
                <Button
                  asChild
                  variant="default"
                  size="lg"
                  className="min-h-11 w-full justify-center gap-2"
                >
                  <a
                    href={handshake.deepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <TelegramPaperPlane className="size-4" />
                    <span>
                      {format(copy.openTelegramButton, {
                        bot: handshake.botUsername,
                      })}
                    </span>
                    <ExternalLink aria-hidden="true" className="size-3.5 opacity-75" />
                  </a>
                </Button>

                <div className="rounded-xl border border-border bg-slate-50 p-3">
                  <p className="text-xs text-muted-foreground">
                    {format(copy.manualCommandHint, {
                      bot: handshake.botUsername,
                    })}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5">
                    <code
                      dir="ltr"
                      className="truncate font-mono text-xs font-semibold text-navy"
                    >
                      {manualStartCommand}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={copyManualCommand}
                      className="min-h-11 shrink-0 gap-1 text-xs font-semibold md:min-h-8"
                    >
                      {copiedCmd ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 text-pitch-strong"
                        />
                      ) : (
                        <Copy aria-hidden="true" className="size-3.5" />
                      )}
                      {copiedCmd ? copy.copiedCommand : copy.copyCommand}
                    </Button>
                  </div>
                </div>

                <div
                  role="status"
                  className="flex items-center justify-center gap-2 rounded-xl border border-sky/20 bg-sky/6 px-3 py-2.5 text-xs font-semibold text-navy"
                >
                  <Spinner className="size-4 text-sky-strong" />
                  <span>{copy.waitingForStart}</span>
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setConnectOpen(false)}
                >
                  {dictionary.common.cancel}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Pop-up 2: Unlink Telegram Confirmation */}
      <Dialog
        open={confirmUnlinkOpen}
        onOpenChange={(open) => {
          if (!open && !unlinking) setConfirmUnlinkOpen(false);
        }}
      >
        <DialogContent
          showCloseButton={!unlinking}
          className="rounded-2xl sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.unlinkModalTitle}
            </DialogTitle>
            <DialogDescription>{copy.unlinkModalBody}</DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={unlinking}
              className="min-h-11 sm:min-h-10"
              onClick={() => setConfirmUnlinkOpen(false)}
            >
              {dictionary.common.cancel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={unlinking}
              className="min-h-11 sm:min-h-10"
              onClick={handleConfirmUnlink}
            >
              {copy.confirmUnlink}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pop-up 3: Customize Deadline Reminders & Content Alerts */}
      <Dialog
        open={prefsOpen}
        onOpenChange={(open) => {
          if (!open && !savingPrefs) setPrefsOpen(false);
        }}
      >
        <DialogContent
          showCloseButton={!savingPrefs}
          className="rounded-2xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.customizeModalTitle}
            </DialogTitle>
            <DialogDescription>{copy.customizeModalBody}</DialogDescription>
          </DialogHeader>

          <form onSubmit={onSavePreferences} className="flex flex-col gap-4">
            {/* Deadline Reminder Tiers (Multi-select pills) */}
            <div>
              <p className="mb-2 text-xs font-bold tracking-wide text-navy">
                {copy.deadlineSectionTitle}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_TIERS.map((tier) => {
                  const selected = draftPrefs.deadlineTiers.includes(tier);
                  return (
                    <button
                      key={tier}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleTier(tier)}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-10",
                        selected
                          ? "border-navy bg-navy text-white shadow-2xs"
                          : "border-border bg-card text-navy hover:border-slate-300 hover:bg-slate-50"
                      )}
                    >
                      <span>{copy.tiers[tier]}</span>
                      {selected ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-pitch"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instant Content Topics */}
            <div>
              <p className="mb-2 text-xs font-bold tracking-wide text-navy">
                {copy.topicsSectionTitle}
              </p>
              <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-slate-50/60">
                {TOPIC_KEYS.map((topicKey) => {
                  const checked = draftPrefs[topicKey];
                  return (
                    <label
                      key={topicKey}
                      className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs font-semibold text-navy transition-colors hover:bg-card select-none"
                    >
                      <span className="leading-snug">
                        {topicLabels[topicKey]}
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          setDraftPrefs((prev) => ({
                            ...prev,
                            [topicKey]: event.target.checked,
                          }))
                        }
                        className="size-4 shrink-0 cursor-pointer rounded-xs accent-navy"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Notification Language */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-slate-50/70 px-3.5 py-2.5">
              <span className="text-xs font-bold text-navy">
                {copy.languageSectionTitle}
              </span>
              <div className="inline-flex rounded-lg border border-border bg-card p-0.5">
                {PREF_LOCALES.map((code) => {
                  const active = draftPrefs.locale === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDraftPrefs((prev) => ({ ...prev, locale: code }))
                      }
                      className={cn(
                        "min-h-11 cursor-pointer rounded-md px-3 text-xs font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9",
                        active
                          ? "bg-navy text-white"
                          : "text-muted-foreground hover:text-navy"
                      )}
                    >
                      {localeLabels[code]}
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter className="mt-1">
              <Button
                type="button"
                variant="outline"
                disabled={savingPrefs}
                className="min-h-11 sm:min-h-10"
                onClick={() => setPrefsOpen(false)}
              >
                {dictionary.common.cancel}
              </Button>
              <Button
                type="submit"
                variant="default"
                loading={savingPrefs}
                className="min-h-11 sm:min-h-10"
              >
                {copy.savePrefs}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* Pop-up 4: Personal Bot (i) Benefits Explainer Modal */}
      <Dialog open={botInfoOpen} onOpenChange={setBotInfoOpen}>
        <DialogContent className="grid-cols-1 overflow-x-hidden rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.botInfoTitle}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {copy.botInfoSubtitle}
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-2.5">
            {[
              { icon: Zap, text: copy.botInfoPerkLiveAlerts },
              { icon: Bell, text: copy.botInfoPerkDoctorNotes },
              { icon: Clock, text: copy.botInfoPerkDeadlines },
              { icon: TrendingUp, text: copy.botInfoPerkSquadPrices },
              { icon: ShieldCheck, text: copy.botInfoPerkSquadCheck },
              { icon: Terminal, text: copy.botInfoPerkCommands },
              { icon: Sliders, text: copy.botInfoPerkControl },
            ].map((perk, idx) => {
              const Icon = perk.icon;
              return (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 text-xs font-semibold leading-relaxed text-navy"
                >
                  <Icon
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-pitch-strong"
                  />
                  <span>{perk.text}</span>
                </li>
              );
            })}
          </ul>

          <DialogFooter className="mt-1">
            <Button
              type="button"
              variant="default"
              className="min-h-10 w-full sm:w-auto"
              onClick={() => setBotInfoOpen(false)}
            >
              {copy.botInfoClose}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Pop-up 5: Official Telegram Channels (i) Info Modal */}
      <Dialog open={channelsInfoOpen} onOpenChange={setChannelsInfoOpen}>
        <DialogContent className="grid-cols-1 overflow-x-hidden rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.channelsInfoTitle}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {copy.channelsInfoSubtitle}
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-2.5">
            {[
              { icon: TrendingUp, text: copy.channelsInfoPerkPrices },
              { icon: Zap, text: copy.channelsInfoPerkPredict },
              { icon: Newspaper, text: copy.channelsInfoPerkContent },
              { icon: Clock, text: copy.channelsInfoPerkDeadlines },
            ].map((perk, idx) => {
              const Icon = perk.icon;
              return (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 text-xs font-semibold leading-relaxed text-navy"
                >
                  <Icon
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-pitch-strong"
                  />
                  <span>{perk.text}</span>
                </li>
              );
            })}
          </ul>

          <DialogFooter className="mt-1">
            <Button
              type="button"
              variant="default"
              className="min-h-10 w-full sm:w-auto"
              onClick={() => setChannelsInfoOpen(false)}
            >
              {copy.botInfoClose}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
