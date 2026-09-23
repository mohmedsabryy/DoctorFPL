"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { updateFplManagerIdAction } from "@/actions/auth";
import { FplIdDialog } from "@/components/fpl-id-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

function friendlySignUpError(status: number, message?: string) {
  if (status === 422) {
    return "That email is already registered. Try signing in instead.";
  }
  if (message && /password/i.test(message)) {
    return "Password must be at least 8 characters.";
  }
  if (message && /email/i.test(message)) {
    return "That email address doesn't look right.";
  }
  return "We couldn't create your account. Please try again.";
}

export function SignUpForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    const rawFplId = String(form.get("fplManagerId") ?? "").trim();

    const { error: signUpError } = await authClient.signUp.email({
      name,
      email,
      password,
    });

    if (signUpError) {
      setPending(false);
      setError(friendlySignUpError(signUpError.status, signUpError.message));
      return;
    }

    if (rawFplId) {
      const parsed = Number(rawFplId);
      const result = await updateFplManagerIdAction(
        Number.isFinite(parsed) ? parsed : null
      );
      if (!result.ok) {
        // The account exists and the user is signed in - the optional ID write
        // is the only thing that failed, so surface it without losing the account.
        router.push("/?fplId=error");
        router.refresh();
        return;
      }
    }

    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-name">Name</Label>
        <Input
          id="signup-name"
          name="name"
          type="text"
          required
          autoComplete="name"
          placeholder="Your name"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-email">Email</Label>
        <Input
          id="signup-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-password">Password</Label>
        <Input
          id="signup-password"
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="At least 8 characters"
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="signup-fpl-id">
            FPL Manager ID{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <FplIdDialog />
        </div>
        <Input
          id="signup-fpl-id"
          name="fplManagerId"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          placeholder="e.g. 1234567"
        />
        <p className="text-xs text-muted-foreground">
          Add it now to import your real squad into the Team Planner later. You
          can also add it from settings at any time.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Creating your account…" : "Create account"}
      </Button>
    </form>
  );
}
