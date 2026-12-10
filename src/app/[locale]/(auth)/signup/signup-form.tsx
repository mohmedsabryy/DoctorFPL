"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { PasswordInput } from "@/components/ui/password-input";
import { cn } from "@/lib/utils";

const MIN_PASSWORD_LENGTH = 8;

function passwordBars(value: string): number {
  if (value.length === 0) return 0;
  let score = 1;
  if (value.length >= 6) score = 2;
  if (value.length >= MIN_PASSWORD_LENGTH) score = 3;
  if (
    value.length >= MIN_PASSWORD_LENGTH &&
    (/[A-Z]/.test(value) || /\d/.test(value) || value.length >= 12)
  ) {
    score = 4;
  }
  return score;
}

function friendlySignUpError(
  status: number,
  message: string | undefined,
  copy: ReturnType<typeof getDictionary>["auth"]["signUp"]
) {
  if (status === 429) {
    return copy.rateLimited;
  }
  if (status === 422) {
    return copy.emailTaken;
  }
  if (message && /password/i.test(message)) {
    return copy.passwordTooShort;
  }
  if (message && /email/i.test(message)) {
    return copy.emailInvalid;
  }
  return copy.genericError;
}

export function SignUpForm({
  nextPath = null,
}: {
  nextPath?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).auth.signUp;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError(
        friendlySignUpError(signUpError.status, signUpError.message, copy)
      );
      return;
    }

    router.push(localePath(locale, nextPath ?? "/"));
    router.refresh();
  }

  const bars = passwordBars(password);
  const passwordReady = password.length >= MIN_PASSWORD_LENGTH;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="signup-name" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.name}
        </Label>
        <Input
          id="signup-name"
          name="name"
          type="text"
          required
          autoComplete="name"
          placeholder={copy.namePlaceholder}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="signup-email" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.email}
        </Label>
        <Input
          id="signup-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={copy.emailPlaceholder}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="signup-password" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.password}
        </Label>
        <PasswordInput
          id="signup-password"
          name="password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          placeholder={format(copy.hintPassword, { min: MIN_PASSWORD_LENGTH })}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        {password.length > 0 ? (
          <div className="mt-1 flex items-center gap-2">
            <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden="true">
              {[1, 2, 3, 4].map((step) => (
                <span
                  key={step}
                  className={cn(
                    "h-1.5 rounded-full transition-colors duration-200",
                    step <= bars
                      ? bars >= 3
                        ? "bg-pitch-strong"
                        : bars === 2
                          ? "bg-gold"
                          : "bg-danger"
                      : "bg-muted"
                  )}
                />
              ))}
            </div>
            <span
              className={cn(
                "shrink-0 text-xs font-semibold",
                passwordReady ? "text-pitch-strong" : "text-muted-foreground"
              )}
            >
              {format(copy.hintPassword, { min: MIN_PASSWORD_LENGTH })}
            </span>
          </div>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/35 bg-danger/8 px-3.5 py-2.5 text-xs font-medium text-danger sm:text-sm"
        >
          {error}
        </p>
      ) : null}

      <Button
        type="submit"
        size="default"
        loading={pending}
        className="group mt-1 h-10 w-full rounded-lg text-sm font-semibold"
      >
        <span>{copy.submit}</span>
        <ArrowRight
          aria-hidden="true"
          className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
        />
      </Button>
    </form>
  );
}
