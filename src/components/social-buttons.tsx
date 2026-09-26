"use client";

import { useState } from "react";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type Provider = "google" | "facebook";

const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Continue with Google",
  facebook: "Continue with Facebook",
};

export function SocialButtons({
  callbackURL = "/",
  dividerLabel = "or use your email",
}: {
  callbackURL?: string;
  dividerLabel?: string;
}) {
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      setError(`We couldn't reach ${provider === "google" ? "Google" : "Facebook"}. Please try again.`);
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
          {PROVIDER_LABELS[provider]}
        </Button>
      ))}

      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">{dividerLabel}</span>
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
