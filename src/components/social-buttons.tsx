"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_LOCALE,
  isLocale,
  switchLocaleInPath,
} from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";

type Provider = "google" | "facebook";

/** Brand names are never translated — they stay Latin in both dictionaries. */
const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Google",
  facebook: "Facebook",
};

const IN_APP_BROWSER_RE = /FBAN|FBAV|FB_IAB|Instagram|Messenger/i;

export function SocialButtons({
  callbackURL = "/",
}: {
  callbackURL?: string;
}) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);

  useEffect(() => {
    if (
      typeof navigator !== "undefined" &&
      IN_APP_BROWSER_RE.test(navigator.userAgent)
    ) {
      setIsInAppBrowser(true);
    }
  }, []);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).auth.social;

  async function start(provider: Provider) {
    setError(null);
    setPending(provider);

    const targetCallback = switchLocaleInPath(callbackURL, locale);

    const { error: signInError } = await authClient.signIn.social({
      provider,
      callbackURL: targetCallback,
    });

    if (signInError) {
      setPending(null);
      setError(format(copy.reachError, { provider: PROVIDER_LABELS[provider] }));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        {(Object.keys(PROVIDER_LABELS) as Provider[]).map((provider) => {
          const providerLabel = PROVIDER_LABELS[provider];
          return (
            <Button
              key={provider}
              type="button"
              variant="outline"
              size="default"
              aria-label={format(copy.continueWith, { provider: providerLabel })}
              className="btn-social h-10 w-full rounded-lg px-3 text-sm font-medium text-navy"
              loading={pending === provider}
              disabled={pending !== null}
              onClick={() => start(provider)}
            >
              {provider === "google" ? (
                <GoogleMark className="size-4" />
              ) : (
                <FacebookMark className="size-4" />
              )}
              <span>{providerLabel}</span>
            </Button>
          );
        })}
      </div>

      {isInAppBrowser ? (
        <p
          role="note"
          className="rounded-xl border border-gold/40 bg-gold/10 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-navy"
        >
          {copy.inAppBrowserNotice}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-medium text-muted-foreground">
          {copy.divider}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-danger/35 bg-danger/8 px-3.5 py-2.5 text-sm font-medium text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
