"use client";

import { useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { PasswordInput } from "@/components/ui/password-input";

export function SignInForm() {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.signIn;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mirrors the fields' own required rule. The button no longer depends on it:
  // the browser blocks an empty submit and shows its own per-field message,
  // and the guard in onSubmit still protects the request path.
  const canSubmit = email.trim().length > 0 && password.length > 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending) return;

    setError(null);
    setPending(true);

    const { error: signInError } = await authClient.signIn.email({
      email: email.trim().toLowerCase(),
      password,
      rememberMe,
    });

    if (signInError) {
      setPending(false);
      // Deliberately one message for every failure cause: distinguishing
      // "no such account" from "wrong password" would let anyone enumerate
      // which email addresses are registered.
      setError(copy.invalidCredentials);
      return;
    }

    router.push(localePath(locale, "/"));
    router.refresh();
  }

  return (
    // gap-5 (20px) between field groups against gap-2 (8px) inside each group:
    // proximity is what tells the eye which label belongs to which field.
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate={false}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="signin-email">{copy.email}</Label>
        <Input
          id="signin-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={copy.emailPlaceholder}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="signin-password">{copy.password}</Label>
          <Link
            href={localePath(locale, "/forgot-password")}
            className="text-xs text-sky-strong underline underline-offset-2"
          >
            {copy.forgotPassword}
          </Link>
        </div>
        <PasswordInput
          id="signin-password"
          name="password"
          required
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>

      {/* py-2 on the label grows the tap target to ~36px without moving the
          checkbox off centre. */}
      <div className="-mt-2 flex items-center gap-2.5">
        <input
          id="signin-remember"
          name="rememberMe"
          type="checkbox"
          checked={rememberMe}
          onChange={(event) => setRememberMe(event.target.checked)}
          className="size-4 shrink-0 cursor-pointer rounded-sm border-input accent-primary"
        />
        <Label
          htmlFor="signin-remember"
          className="cursor-pointer py-2 font-normal text-muted-foreground"
        >
          {copy.rememberMe}
        </Label>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      {/* The button keeps its fill in every state. An empty form is something
          to surface on submit — the browser's per-field messages and the
          inline error below — not a reason to grey out the primary action.

          h-12 (48px) against the fields' height is deliberate: the primary
          action is taller than the inputs it acts on, so the hierarchy is
          legible before you read a word. */}
      <Button
        type="submit"
        size="lg"
        loading={pending}
        className="h-12 w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
      >
        {copy.submit}
      </Button>
    </form>
  );
}
