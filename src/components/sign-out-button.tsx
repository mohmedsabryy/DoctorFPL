"use client";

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

/**
 * Sign-out with a confirmation step.
 *
 * The trigger sits in the header on every page, one click away from everything,
 * and on a touch device a stray tap should not cost a session. Confirming
 * submits the same server action the header used to call directly.
 *
 * The confirm button is the default variant on purpose: it is the action the
 * dialog exists for, and the brand fill marks it as such.
 */
export function SignOutButton({
  title,
  cancelLabel,
  confirmLabel,
}: {
  title: string;
  cancelLabel: string;
  confirmLabel: string;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/70 focus-visible:ring-offset-navy"
        >
          {confirmLabel}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-sm"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {cancelLabel}
            </Button>
          </DialogClose>
          <form action={signOutAction}>
            <Button type="submit">{confirmLabel}</Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
