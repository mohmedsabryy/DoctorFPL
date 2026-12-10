"use client";

import { useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, MailCheck } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).auth.forgotPassword;

  const canSubmit = email.trim().length > 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || pending) return;

    setError(null);
    setPending(true);

    const { error: requestError } = await authClient.requestPasswordReset({
      email: email.trim().toLowerCase(),
      redirectTo: localePath(locale, "/reset-password"),
    });

    setPending(false);

    if (requestError) {
      setError(
        requestError.status === 429 ? copy.rateLimited : copy.genericError
      );
      return;
    }

    setSent(true);
  }

  if (sent) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-2xl border border-pitch-strong/25 bg-pitch-soft/60 p-5 text-start"
      >
        <div className="flex items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-pitch-strong text-white shadow-xs">
            <MailCheck aria-hidden="true" className="size-5" />
          </span>
          <h2 className="font-heading text-lg font-extrabold text-navy">
            {copy.sentHeading}
          </h2>
        </div>
        <p className="text-sm leading-relaxed text-navy/85">{copy.sentBody}</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-email" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.email}
        </Label>
        <Input
          id="reset-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={copy.emailPlaceholder}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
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
