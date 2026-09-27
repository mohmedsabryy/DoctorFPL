"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";

type Provider = "google" | "facebook";

/** Brand names are never translated — they stay Latin in both dictionaries. */
const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Google",
  facebook: "Facebook",
};

export function SocialButtons({
  callbackURL = "/",
}: {
  callbackURL?: string;
}) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Shared by /signin and /signup; both live under the locale, so the copy
  // comes from the pathname like every other client component here.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.social;

  async function start(provider: Provider) {
    setError(null);
    setPending(provider);

    const { error: signInError } = await authClient.signIn.social({
      provider,
      callbackURL,
    });

    // Success navigates away to the provider, so reaching here means it failed
    // before leaving the page (network, blocked popup, provider not configured).
    if (signInError) {
      setPending(null);
      setError(format(copy.reachError, { provider: PROVIDER_LABELS[provider] }));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {(Object.keys(PROVIDER_LABELS) as Provider[]).map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          loading={pending === provider}
          disabled={pending !== null}
          onClick={() => start(provider)}
        >
          {provider === "google" ? (
            <GoogleMark className="size-5" />
          ) : (
            <FacebookMark className="size-5" />
          )}
          {format(copy.continueWith, { provider: PROVIDER_LABELS[provider] })}
        </Button>
      ))}

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">{copy.divider}</span>
        <span className="h-px flex-1 bg-border" />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
