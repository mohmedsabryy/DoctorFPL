"use client";

import { useState, type FormEvent } from "react";
import { updateProfileAction } from "@/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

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
  const [value, setValue] = useState(name);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<
    { kind: "ok" | "error"; text: string } | null
  >(null);

  const trimmed = value.trim();
  // Only enable Save when something would actually change - a button that is
  // live but does nothing is worse than one that is honestly disabled.
  const canSave =
    trimmed.length > 0 && trimmed.length <= MAX_NAME_LENGTH && trimmed !== name;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || pending) return;

    setMessage(null);
    setPending(true);
    const result = await updateProfileAction(trimmed);
    setPending(false);

    setMessage(
      result.ok
        ? { kind: "ok", text: "Saved." }
        : { kind: "error", text: result.error }
    );
  }

  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
      <UserAvatar image={image} name={name} email={email} size="lg" />

      <form onSubmit={onSubmit} className="flex w-full flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-name">Display name</Label>
          <Input
            id="profile-name"
            name="name"
            type="text"
            required
            maxLength={MAX_NAME_LENGTH}
            autoComplete="name"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setMessage(null);
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="profile-email">Email</Label>
          <Input id="profile-email" type="email" value={email} readOnly disabled />
          <p className="text-xs text-muted-foreground">
            Your email is your sign-in address. Changing it needs email
            verification, which isn&apos;t available yet.
          </p>
        </div>

        {message ? (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={cn(
              "text-sm",
              message.kind === "error" ? "text-danger" : "text-navy"
            )}
          >
            {message.text}
          </p>
        ) : null}

        <div
          className={cn(
            "w-full sm:w-fit",
            (!canSave || pending) && "cursor-not-allowed"
          )}
        >
          <Button
            type="submit"
            size="lg"
            disabled={!canSave || pending}
            className="w-full font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0 sm:w-fit"
          >
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}
