"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { usePathname } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary, format } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { PasswordInput } from "@/components/ui/password-input";

const MIN_PASSWORD_LENGTH = 8;

export function ResetPasswordForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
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
      setError(
        resetError.status === 429 ? copy.rateLimited : copy.invalidToken
      );
      return;
    }

    setDone(true);
  }

  if (done) {
    return (
      <div className="flex flex-col gap-5">
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-pitch-strong/25 bg-pitch-soft/60 p-4"
        >
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-pitch-strong"
          />
          <p className="text-sm font-medium leading-relaxed text-navy">
            {copy.doneBody}
          </p>
        </div>
        <Button asChild size="lg" className="group w-full">
          <Link href={localePath(locale, "/signin")}>
            <span>{copy.doneAction}</span>
            <ArrowRight
              aria-hidden="true"
              className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-password" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.password}
        </Label>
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

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-confirm" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.confirmPassword}
        </Label>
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
        {mismatch ? (
          <p className="text-xs font-semibold text-danger">{copy.mismatch}</p>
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
