"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { updateFplManagerIdAction } from "@/actions/auth";
import { FplIdDialog } from "@/components/fpl-id-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function FplIdForm({ initialValue }: { initialValue: number | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const form = new FormData(event.currentTarget);
    const raw = String(form.get("fplManagerId") ?? "").trim();
    const nextValue = raw === "" ? null : Number(raw);

    // Nothing changed - do not call the server just to report success.
    if (nextValue === initialValue) {
      setMessage({
        kind: "ok",
        text:
          nextValue === null
            ? "No Manager ID saved, so there's nothing to remove."
            : "That's already your saved Manager ID — nothing to change.",
      });
      return;
    }

    setPending(true);
    const result = await updateFplManagerIdAction(nextValue);
    setPending(false);

    if (!result.ok) {
      setMessage({ kind: "error", text: result.error });
      return;
    }

    setMessage({
      kind: "ok",
      text: nextValue === null ? "Manager ID removed." : "Saved.",
    });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="settings-fpl-id">Manager ID</Label>
        <FplIdDialog />
      </div>

      <Input
        id="settings-fpl-id"
        name="fplManagerId"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        defaultValue={initialValue ?? ""}
        placeholder="e.g. 1234567"
      />

      <p className="text-xs text-muted-foreground">
        Leave it empty and save to remove it.
      </p>

      {message ? (
        <p
          role="status"
          className={
            message.kind === "ok"
              ? "rounded-md border border-border bg-muted px-3 py-2 text-sm text-navy"
              : "rounded-md border border-danger/40 bg-danger/5 px-3 py-2 text-sm text-danger"
          }
        >
          {message.text}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? "Saving…" : "Save Manager ID"}
      </Button>
    </form>
  );
}
