"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { PasswordInput } from "@/components/ui/password-input";

const MIN_PASSWORD_LENGTH = 8;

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
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mirrors the fields' own required/minLength rules, so the button never
  // blocks a submission the browser would have accepted.
  const canSubmit =
    name.trim().length > 0 &&
    email.trim().length > 0 &&
    password.length >= MIN_PASSWORD_LENGTH;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending) return;

    setError(null);
    setPending(true);

    const { error: signUpError } = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
    });

    if (signUpError) {
      setPending(false);
      setError(friendlySignUpError(signUpError.status, signUpError.message));
      return;
    }

    // Signup creates the account and nothing else. The FPL Manager ID is set
    // from settings, where it can be verified against the FPL API first.
    router.push("/");
    router.refresh();
  }

  const passwordHint =
    password.length > 0 && password.length < MIN_PASSWORD_LENGTH
      ? `At least ${MIN_PASSWORD_LENGTH} characters.`
      : null;

  return (
    // gap-6 (24px) between field groups against gap-2 (8px) inside each group.
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-name">Name</Label>
        <Input
          id="signup-name"
          name="name"
          type="text"
          required
          autoComplete="name"
          placeholder="Your name"
          value={name}
          onChange={(event) => setName(event.target.value)}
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
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-password">Password</Label>
        <PasswordInput
          id="signup-password"
          name="password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {/* Shown only while the typed password is too short - the disabled
            button alone does not say why it is disabled. */}
        {passwordHint ? (
          <p className="text-xs text-muted-foreground">{passwordHint}</p>
        ) : null}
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
          loading={pending}
          disabled={!canSubmit}
          className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
        >
          Create account
        </Button>
      </div>
    </form>
  );
}
