"use client";

import { useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { PasswordInput } from "@/components/ui/password-input";

const MIN_PASSWORD_LENGTH = 8;

function friendlySignUpError(
  status: number,
  message: string | undefined,
  copy: ReturnType<typeof getDictionary>["auth"]["signUp"]
) {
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

export function SignUpForm() {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.signUp;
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
      setError(friendlySignUpError(signUpError.status, signUpError.message, copy));
      return;
    }

    // Signup creates the account and nothing else. The FPL Manager ID is set
    // from settings, where it can be verified against the FPL API first.
    router.push(localePath(locale, "/"));
    router.refresh();
  }

  const passwordHint =
    password.length > 0 && password.length < MIN_PASSWORD_LENGTH
      ? format(copy.hintPassword, { min: MIN_PASSWORD_LENGTH })
      : null;

  return (
    // gap-6 (24px) between field groups against gap-2 (8px) inside each group.
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-name">{copy.name}</Label>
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

      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-email">{copy.email}</Label>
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

      <div className="flex flex-col gap-2">
        <Label htmlFor="signup-password">{copy.password}</Label>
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
          {copy.submit}
        </Button>
      </div>
    </form>
  );
}
