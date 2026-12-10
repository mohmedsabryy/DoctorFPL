"use client";

import { useState, type FormEvent } from "react";
import { ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { parseFplManagerInput } from "@/lib/profile";

/**
 * Clean 1-field pop-up modal for scanning any manager's 15-man FPL squad.
 */
export function InjuriesMyTeamDialog({
  open,
  onClose,
  locale,
  initialId,
  loading,
  error,
  onSubmitId,
  onClearTeam,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  initialId: number | null;
  loading: boolean;
  error: string | null;
  onSubmitId: (managerId: number) => Promise<boolean>;
  onClearTeam?: () => void;
}) {
  const copy = getDictionary(locale).injuries;
  const common = getDictionary(locale).common;
  const [rawInput, setRawInput] = useState(
    initialId ? String(initialId) : ""
  );
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseFplManagerInput(rawInput);
    if (!parsed.ok) {
      setLocalError(copy.myTeamInvalidId);
      return;
    }
    setLocalError(null);
    const ok = await onSubmitId(parsed.id);
    if (ok) onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="grid-cols-1 gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <div className="bg-pitch-card flex items-center justify-between gap-3 px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-xl bg-white/12 text-pitch">
              <ShieldCheck aria-hidden="true" className="size-4.5" />
            </div>
            <DialogTitle className="font-sans text-sm font-extrabold text-white">
              {copy.myTeamDialogTitle}
            </DialogTitle>
          </div>
          <DialogClose asChild>
            <button
              type="button"
              aria-label={common.close}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </DialogClose>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 bg-white p-4">
          <DialogDescription className="text-xs leading-relaxed text-slate-600">
            {copy.myTeamDialogDesc}
          </DialogDescription>

          <Input
            type="text"
            inputMode="numeric"
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder={copy.myTeamPlaceholder}
            disabled={loading}
            className="h-11 rounded-xl text-sm"
            autoFocus
          />

          {localError || error ? (
            <p className="text-xs font-bold text-danger">
              {localError ?? error}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 pt-1">
            {initialId && onClearTeam ? (
              <button
                type="button"
                onClick={() => {
                  onClearTeam();
                  onClose();
                }}
                className="cursor-pointer text-xs font-bold text-danger hover:underline"
              >
                {copy.myTeamClearAria}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="h-10 rounded-xl px-4 text-xs font-bold"
              >
                {common.cancel}
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="btn-tactile-navy h-10 rounded-xl px-5 text-xs font-bold"
              >
                {loading ? (
                  <>
                    <Spinner className="me-1.5 size-3.5" />
                    {copy.myTeamLoading}
                  </>
                ) : (
                  copy.myTeamSubmit
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
