"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Lock, Pencil } from "lucide-react";
import { updateProfileAction } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { usePathname } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { toastError, toastSuccess } from "@/lib/toast";

const MAX_NAME_LENGTH = 60;

export function ProfileCard({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image: string | null;
}) {
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const copy = getDictionary(locale).settings.profile;

  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  const canSave =
    trimmed.length > 0 && trimmed.length <= MAX_NAME_LENGTH && trimmed !== name;

  function startEditing() {
    setValue(name);
    setError(null);
    setEditing(true);
  }

  function cancel() {
    setValue(name);
    setError(null);
    setEditing(false);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || pending) return;

    setError(null);
    setPending(true);
    const result = await updateProfileAction(trimmed);
    setPending(false);

    if (result.ok) {
      toastSuccess("profile-name", copy.nameUpdated);
      setEditing(false);
      return;
    }

    setError(result.error);
    toastError("profile-name", result.error);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  }

  return (
    <div className="divide-y divide-border">
      <div className="pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar
              image={image}
              name={editing && trimmed ? trimmed : name}
              email={email}
              size="lg"
              className="size-12 shrink-0 text-lg"
            />
            <div className="min-w-0">
              <Label
                htmlFor={editing ? "profile-name" : undefined}
                className="text-xs font-semibold text-muted-foreground"
              >
                {copy.displayName}
              </Label>
              {!editing ? (
                <p className="mt-0.5 truncate font-heading text-lg font-extrabold text-navy">
                  {name}
                </p>
              ) : null}
            </div>
          </div>

          {!editing ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startEditing}
              className="min-h-11 gap-1.5 font-semibold md:min-h-10"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              {copy.editDisplayName}
            </Button>
          ) : null}
        </div>

        {editing ? (
          <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
            <Input
              id="profile-name"
              name="name"
              type="text"
              required
              maxLength={MAX_NAME_LENGTH}
              autoComplete="name"
              autoFocus
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
              onKeyDown={onKeyDown}
              className="h-11 md:h-10"
            />

            {error ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="default"
                loading={pending}
                disabled={!canSave}
                className="min-h-11 md:min-h-10"
              >
                {copy.save}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={cancel}
                className="min-h-11 md:min-h-10"
              >
                {copy.cancel}
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-3 pt-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-muted-foreground">
            {copy.email}
          </p>
          <p className="mt-0.5 text-sm font-medium break-all text-navy md:text-base">
            <span dir="ltr">{email}</span>
          </p>
        </div>
        <Lock
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/60"
        />
      </div>
    </div>
  );
}
