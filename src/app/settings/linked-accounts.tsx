"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

const PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "facebook", label: "Facebook" },
] as const;

export function LinkedAccounts({ linked }: { linked: string[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(provider: (typeof PROVIDERS)[number]["id"]) {
    setError(null);
    setPending(provider);

    const { error: linkError } = await authClient.linkSocial({
      provider,
      callbackURL: "/settings",
      // Return to settings with an explanation instead of the generic sign-in
      // error page - the user is signed in and mid-task, and the usual cause is
      // picking a provider account that already belongs to someone else.
      errorCallbackURL: `/settings?linkError=${provider}`,
    });

    // Success redirects to the provider, so arriving back here means it failed
    // before leaving the page.
    if (linkError) {
      setPending(null);
      setError(`We couldn't connect that account. Please try again.`);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {PROVIDERS.map((provider) => {
        const isLinked = linked.includes(provider.id);
        return (
          <div
            key={provider.id}
            className="flex items-center justify-between gap-4 rounded-md border border-border px-4 py-3"
          >
            <div>
              <p className="text-sm font-medium text-navy">{provider.label}</p>
              <p className="text-xs text-muted-foreground">
                {isLinked ? "Connected" : "Not connected"}
              </p>
            </div>

            {isLinked ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() => connect(provider.id)}
              >
                {pending === provider.id ? "Redirecting…" : `Connect ${provider.label}`}
              </Button>
            )}
          </div>
        );
      })}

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
