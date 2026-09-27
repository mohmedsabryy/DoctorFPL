"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { PasswordInput } from "@/components/ui/password-input";

const MIN_PASSWORD_LENGTH = 8;

export function ResetPasswordForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Same pathname read as the other client forms: no server parent passes the
  // locale down, and the dictionary is plain data, so importing it is safe.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).auth.resetPassword;

  const bothLongEnough =
    newPassword.length >= MIN_PASSWORD_LENGTH &&
    confirmation.length >= MIN_PASSWORD_LENGTH;
  const mismatch = confirmation.length > 0 && newPassword !== confirmation;
  const canSubmit = bothLongEnough && !mismatch;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending) return;

    setError(null);
    setPending(true);

    const { error: resetError } = await authClient.resetPassword({
      newPassword,
      token,
    });
    setPending(false);

    if (resetError) {
      setError(copy.invalidToken);
      return;
    }

    setDone(true);
  }

  if (done) {
    return (
      <div className="flex flex-col gap-5">
        <p
          role="status"
          className="rounded-md border border-border bg-muted px-4 py-3 text-sm text-navy"
        >
          {copy.doneBody}
        </p>
        <Button asChild size="lg" className="h-12 w-full font-semibold shadow-sm">
          <Link href={localePath(locale, "/signin")}>{copy.doneAction}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor="reset-password">{copy.password}</Label>
        <PasswordInput
          id="reset-password"
          name="password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          placeholder={format(copy.hintPassword, { min: MIN_PASSWORD_LENGTH })}
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="reset-confirm">{copy.confirmPassword}</Label>
        <PasswordInput
          id="reset-confirm"
          name="confirm"
          required
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          placeholder={copy.confirmPlaceholder}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
        {/* The disabled button alone does not say what is wrong. */}
        {mismatch ? (
          <p className="text-xs text-danger">{copy.mismatch}</p>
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
