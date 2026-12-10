"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { PasswordInput } from "@/components/ui/password-input";

export function SignInForm({
  nextPath = null,
}: {
  nextPath?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).auth.signIn;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError(
        signInError.status === 429
          ? copy.rateLimited
          : copy.invalidCredentials
      );
      return;
    }

    router.push(localePath(locale, nextPath ?? "/"));
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3.5" noValidate={false}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="signin-email" className="text-xs font-medium text-slate-700 sm:text-sm">
          {copy.email}
        </Label>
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

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="signin-password" className="text-xs font-medium text-slate-700 sm:text-sm">
            {copy.password}
          </Label>
          <Link
            href={localePath(locale, "/forgot-password")}
            className="text-xs font-medium text-sky-strong underline-offset-4 hover:text-navy hover:underline"
          >
            {copy.forgotPassword}
          </Link>
        </div>
        <PasswordInput
          id="signin-password"
          name="password"
          required
          autoComplete="current-password"
          placeholder="••••••••" // i18n-exempt: masked password dots
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>

      <div className="flex items-center gap-2">
        <input
          id="signin-remember"
          name="rememberMe"
          type="checkbox"
          checked={rememberMe}
          onChange={(event) => setRememberMe(event.target.checked)}
          className="size-4 shrink-0 cursor-pointer rounded-sm border-input accent-navy"
        />
        <Label
          htmlFor="signin-remember"
          className="cursor-pointer py-0.5 text-xs font-normal text-muted-foreground sm:text-sm"
        >
          {copy.rememberMe}
        </Label>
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
