"use client";

import { useState } from "react";
import { signOutAction } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Sign-out with a confirmation step.
 *
 * The trigger sits in the mobile drawer, one tap away from everything, and on
 * a touch device a stray tap should not cost a session. Confirming submits the
 * same server action the header used to call directly.
 *
 * The dialog body lives in `SignOutConfirmContent` because two callers open the
 * same confirmation: the drawer's button (below) and the header's account menu,
 * where the item lives inside a dropdown and cannot be a DialogTrigger. The
 * menu owns a controlled Dialog and renders the shared body inside it.
 *
 * The trigger's own styling comes from the caller (the drawer wears it in navy
 * on white); `triggerClassName` replaces the default treatment when given.
 *
 * The confirm button is the default variant on purpose: it is the action the
 * dialog exists for, and the brand fill marks it as such.
 */
export function SignOutConfirmContent({
  title,
  cancelLabel,
  confirmLabel,
}: {
  title: string;
  cancelLabel: string;
  confirmLabel: string;
}) {
  return (
    <DialogContent
      aria-describedby={undefined}
      className="max-w-[min(20rem,calc(100%-var(--dialog-inset)))] sm:max-w-sm"
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <DialogFooter className="max-sm:flex-row">
        <DialogClose asChild>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 sm:min-h-10 max-sm:flex-1"
          >
            {cancelLabel}
          </Button>
        </DialogClose>
        <form action={signOutAction} className="max-sm:flex-1">
          <Button type="submit" className="min-h-11 sm:min-h-10 max-sm:w-full">
            {confirmLabel}
          </Button>
        </form>
      </DialogFooter>
    </DialogContent>
  );
}

export function SignOutButton({
  title,
  cancelLabel,
  confirmLabel,
  triggerClassName,
}: {
  title: string;
  cancelLabel: string;
  confirmLabel: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            triggerClassName ??
              "border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/70 focus-visible:ring-offset-navy"
          )}
        >
          {confirmLabel}
        </Button>
      </DialogTrigger>
      <SignOutConfirmContent
        title={title}
        cancelLabel={cancelLabel}
        confirmLabel={confirmLabel}
      />
    </Dialog>
  );
}
