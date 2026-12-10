"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { Check } from "lucide-react";
import { unlinkSocialAccountAction } from "@/actions/profile";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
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
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { toastError, toastSuccess } from "@/lib/toast";

const PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "facebook", label: "Facebook" },
] as const;

type ProviderId = (typeof PROVIDERS)[number]["id"];

export type OauthReturnFeedback = {
  kind: "success" | "error";
  provider: ProviderId;
  title: string;
  message: string;
};

export function LinkedAccounts({
  linked,
  hasPassword,
  oauthFeedback = null,
}: {
  linked: string[];
  hasPassword: boolean;
  oauthFeedback?: OauthReturnFeedback | null;
}) {
  const router = useRouter();
  const [pendingConnect, setPendingConnect] = useState<ProviderId | null>(null);
  const [confirmProvider, setConfirmProvider] = useState<{
    id: ProviderId;
    label: string;
  } | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const shownOauthKeyRef = useRef<string | null>(null);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.linkedAccounts;

  const totalLoginMethods = linked.length + (hasPassword ? 1 : 0);
  const canUnlink = totalLoginMethods >= 2;

  useEffect(() => {
    if (!oauthFeedback) return;
    const key = `${oauthFeedback.kind}:${oauthFeedback.provider}:${oauthFeedback.message}`;
    if (shownOauthKeyRef.current === key) return;
    shownOauthKeyRef.current = key;

    if (oauthFeedback.kind === "success") {
      toastSuccess(`oauth-link-${oauthFeedback.provider}`, oauthFeedback.message, {
        title: oauthFeedback.title,
        provider: oauthFeedback.provider,
        durationMs: 6500,
      });
    } else {
      toastError(`oauth-link-${oauthFeedback.provider}`, oauthFeedback.message, {
        title: oauthFeedback.title,
        provider: oauthFeedback.provider,
        durationMs: 8500,
      });
    }

    window.history.replaceState(null, "", pathname);
  }, [oauthFeedback, pathname]);

  async function connect(provider: ProviderId) {
    setPendingConnect(provider);
    const label = PROVIDERS.find((p) => p.id === provider)?.label ?? provider;

    const { error: linkError } = await authClient.linkSocial({
      provider,
      callbackURL: localePath(locale, `/profile?linked=${provider}`),
      errorCallbackURL: localePath(locale, `/profile?linkError=${provider}`),
    });

    if (linkError) {
      setPendingConnect(null);
      toastError(`link-${provider}`, copy.connectError, {
        title: format(copy.failedTitle, { provider: label }),
        provider,
      });
    }
  }

  async function handleConfirmUnlink() {
    if (!confirmProvider || unlinking) return;
    setUnlinking(true);
    const result = await unlinkSocialAccountAction(confirmProvider.id);
    setUnlinking(false);

    if (!result.ok) {
      toastError(`unlink-${confirmProvider.id}`, result.error, {
        provider: confirmProvider.id,
      });
      setConfirmProvider(null);
      return;
    }

    toastSuccess(
      `unlink-${confirmProvider.id}`,
      format(copy.unlinkedToast, { provider: confirmProvider.label }),
      { provider: confirmProvider.id }
    );
    setConfirmProvider(null);
    router.refresh();
  }

  return (
    <>
      <div className="divide-y divide-border">
        {PROVIDERS.map((provider) => {
          const isLinked = linked.includes(provider.id);
          return (
            <div
              key={provider.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
            >
              <div className="flex items-center gap-3">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-slate-50">
                  {provider.id === "google" ? (
                    <GoogleMark className="size-5" />
                  ) : (
                    <FacebookMark className="size-5" />
                  )}
                </span>
                <div>
                  <p className="text-sm font-bold text-navy">
                    {provider.label}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isLinked
                      ? canUnlink
                        ? copy.connected
                        : copy.primaryLogin
                      : copy.notConnected}
                  </p>
                </div>
              </div>

              {isLinked ? (
                <div className="flex items-center gap-2">
                  <Badge
                    variant="pitch"
                    className="border-pitch-strong/25 bg-pitch-soft py-1 text-pitch-strong"
                  >
                    <Check aria-hidden="true" className="size-3.5" />
                    {copy.connected}
                  </Badge>

                  {canUnlink ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pendingConnect !== null}
                      onClick={() => setConfirmProvider(provider)}
                      className="min-h-11 px-2.5 text-xs font-semibold text-muted-foreground hover:bg-danger/8 hover:text-danger md:min-h-9"
                    >
                      {copy.unlinkAction}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 font-semibold md:min-h-10"
                  loading={pendingConnect === provider.id}
                  disabled={pendingConnect !== null}
                  onClick={() => connect(provider.id)}
                >
                  {format(copy.connect, { provider: provider.label })}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog
        open={confirmProvider !== null}
        onOpenChange={(open) => {
          if (!open && !unlinking) setConfirmProvider(null);
        }}
      >
        <DialogContent
          showCloseButton={!unlinking}
          className="rounded-2xl sm:max-w-sm"
        >
          {confirmProvider ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-sans text-lg font-bold text-navy">
                  {format(copy.unlinkTitle, {
                    provider: confirmProvider.label,
                  })}
                </DialogTitle>
                <DialogDescription>{copy.unlinkBody}</DialogDescription>
              </DialogHeader>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={unlinking}
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setConfirmProvider(null)}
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
                  {format(copy.confirmUnlink, {
                    provider: confirmProvider.label,
                  })}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
