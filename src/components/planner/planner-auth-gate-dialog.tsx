"use client";

import Link from "next/link";
import { LogIn, ShieldCheck, UserPlus, X } from "lucide-react";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { dirFor, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Auth-Gate Modal shown when an unauthenticated guest clicks Save, New Plan,
 * Duplicate, Rename, or Compare Plans inside `/planner`.
 * Preserves the guest's active draft in `localStorage` so `syncGuestDraftsAction`
 * automatically saves their exact squad into their account right after sign-in.
 */
export function PlannerAuthGateDialog({
  open,
  onOpenChange,
  locale,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.authGate;
  const nextHref = `/${locale}/planner`;
  const encodedNext = encodeURIComponent(nextHref);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dirFor(locale)}
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-x-hidden rounded-3xl border-white/15 p-0 sm:max-w-md"
      >
        <div className="planner-onboarding-stage p-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-pitch/35 bg-pitch/12 px-2.5 py-1 text-chip-gw font-extrabold text-pitch">
              <DoctorFplLogoMark className="size-3.5 shrink-0" />
              <span>{copy.badge}</span>
            </div>

            <DialogClose className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{dictionary.common.close}</span>
            </DialogClose>
          </div>

          <DialogTitle className="mt-3 font-heading text-lg font-extrabold leading-snug text-white sm:text-xl">
            {copy.title}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-xs leading-relaxed text-white/80">
            {copy.body}
          </DialogDescription>
        </div>

        <div className="space-y-3 bg-card p-5 text-navy">
          <div className="flex items-start gap-2.5 rounded-xl border border-pitch-strong/30 bg-pitch-soft/65 p-3 text-xs font-bold leading-relaxed text-navy">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-pitch-strong"
            />
            <span>{copy.safeNote}</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Link
              href={`/${locale}/signin?next=${encodedNext}`}
              className="btn-tactile-pitch inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold text-navy-deep"
            >
              <LogIn aria-hidden="true" className="size-4" />
              <span>{copy.signInCta}</span>
            </Link>

            <Link
              href={`/${locale}/signup?next=${encodedNext}`}
              className="btn-tactile-navy inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold text-white"
            >
              <UserPlus aria-hidden="true" className="size-4 text-pitch" />
              <span>{copy.signUpCta}</span>
            </Link>
          </div>

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="w-full cursor-pointer rounded-lg py-1.5 text-center text-chip-gw font-bold text-muted-foreground transition-colors hover:text-navy"
          >
            {copy.continueGuest}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
