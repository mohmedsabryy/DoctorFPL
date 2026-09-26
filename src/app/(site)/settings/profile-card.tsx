"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Pencil } from "lucide-react";
import { updateProfileAction } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

const MAX_NAME_LENGTH = 60;

/**
 * Edit in place: the name is text with a pencil until you press it.
 *
 * This replaces the always-editable field, which read as read-only because a
 * disabled input and an editable one look almost identical — so the whole card
 * looked locked. Showing the value as text makes the difference visible.
 *
 * Email is text too, for the same reason, and because it genuinely is not
 * editable: verification is not part of v1, so an unverified change could move
 * an account to an address its owner does not control.
 */
export function ProfileCard({
  name,
  email,
  image,
}: {
  name: string;
  email: string;
  image: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  const canSave =
    trimmed.length > 0 && trimmed.length <= MAX_NAME_LENGTH && trimmed !== name;

  function startEditing() {
    // Always start from the current name, so a cancelled edit cannot leak into
    // the next one.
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
      // An action outcome, so it goes to a toast — there is no field for it to
      // sit beside once the edit closes.
      toastSuccess("profile-name", "Display name updated.");
      setEditing(false);
      return;
    }

    setError(result.error);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  }

  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
      <UserAvatar image={image} name={name} email={email} size="lg" />

      <div className="flex w-full flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor={editing ? "profile-name" : undefined}>
            Display name
          </Label>

          {editing ? (
            <form onSubmit={onSubmit} className="flex flex-col gap-3">
              <Input
                id="profile-name"
                name="name"
                type="text"
                required
                maxLength={MAX_NAME_LENGTH}
                autoComplete="name"
                // eslint-disable-next-line jsx-a11y/no-autofocus -- the field only
                // exists because the user just asked to edit it
                autoFocus
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError(null);
                }}
                onKeyDown={onKeyDown}
              />

              {error ? (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className={cn(
                    (!canSave || pending) && "cursor-not-allowed",
                    "w-fit"
                  )}
                >
                  <Button
                    type="submit"
                    loading={pending}
                    disabled={!canSave}
                    className="font-semibold"
                  >
                    Save
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={cancel}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-base font-medium break-words text-navy">
                {name}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={startEditing}
                aria-label="Edit display name"
                className="shrink-0 text-muted-foreground hover:text-navy"
              >
                <Pencil />
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-navy">Email</p>
          <p className="text-base break-words text-muted-foreground">{email}</p>
          <p className="text-xs text-muted-foreground">
            Your email is your sign-in address. Changing it needs email
            verification, which isn&apos;t available yet.
          </p>
        </div>
      </div>
    </div>
  );
}
