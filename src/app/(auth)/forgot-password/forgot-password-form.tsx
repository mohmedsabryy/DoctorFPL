"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim().length > 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending) return;

    setError(null);
    setPending(true);

    const { error: requestError } = await authClient.requestPasswordReset({
      email: email.trim().toLowerCase(),
      redirectTo: `${window.location.origin}/reset-password`,
    });

    setPending(false);

    if (requestError && requestError.status === 429) {
      setError("Too many requests. Please wait a moment and try again.");
      return;
    }

    // Every other outcome shows the same confirmation, whether or not the
    // address is registered - otherwise this form is an enumeration oracle.
    setSent(true);
  }

  if (sent) {
    return (
      <p
        role="status"
        className="rounded-md border border-border bg-muted px-4 py-3 text-sm text-navy"
      >
        If an account exists for that email, a reset link is on its way. The link
        works once and expires after one hour — check your spam folder if it
        doesn&apos;t arrive within a few minutes.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="reset-email">Email</Label>
        <Input
          id="reset-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      <div
        className={cn(
          "w-full",
          (!canSubmit || pending) && "cursor-not-allowed"
        )}
      >
        <Button
          type="submit"
          size="lg"
          disabled={!canSubmit || pending}
          className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
        >
          {pending ? "Sending…" : "Send reset link"}
        </Button>
      </div>
    </form>
  );
}
