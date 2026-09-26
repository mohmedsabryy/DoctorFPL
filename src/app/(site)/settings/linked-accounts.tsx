"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { toastError } from "@/lib/toast";

const PROVIDERS = [
  { id: "google", label: "Google" },
  { id: "facebook", label: "Facebook" },
] as const;

export function LinkedAccounts({ linked }: { linked: string[] }) {
  const [pending, setPending] = useState<string | null>(null);

  async function connect(provider: (typeof PROVIDERS)[number]["id"]) {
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
    // before leaving the page. There is no field to put this beside, so it is an
    // action outcome and belongs in a toast (docs/02d-design-tokens.md §10).
    if (linkError) {
      setPending(null);
      toastError(
        `link-${provider}`,
        `We couldn't connect that account. Please try again.`
      );
    }
  }

  return (
    // Rows are separated by hairlines rather than each carrying its own box:
    // the section is already a bordered card, and a border inside a border
    // inside a border reads as noise.
    <div className="divide-y divide-border">
      {PROVIDERS.map((provider) => {
        const isLinked = linked.includes(provider.id);
        return (
          <div
            key={provider.id}
            className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
          >
            <div>
              <p className="text-sm font-medium text-navy">{provider.label}</p>
              {/* The icon carries the state as well as the colour does, so the
                  two states differ by more than hue. Sky-strong rather than a
                  green: the status palette is reserved for FPL player facts. */}
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {isLinked ? (
                  <>
                    <Check
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-sky-strong"
                      strokeWidth={3}
                    />
                    <span className="text-navy">Connected</span>
                  </>
                ) : (
                  "Not connected"
                )}
              </p>
            </div>

            {isLinked ? null : (
              <Button
                type="button"
                variant="outline"
                loading={pending === provider.id}
                disabled={pending !== null}
                onClick={() => connect(provider.id)}
              >
                Connect {provider.label}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
