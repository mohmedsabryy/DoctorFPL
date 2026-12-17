"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FplIdDialog } from "@/components/fpl-id-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { parseFplManagerInput } from "@/lib/profile";

/**
 * Open-access FPL Team ID dialog for Ask Doctor — works seamlessly for BOTH
 * guests (no sign-in required) and signed-in managers, reusing the site-wide
 * guest FPL ID cookie/localStorage so the team stays synced across DoctorFPL.
 */
export function AskFplIdDialog({
  locale,
  open,
  onOpenChange,
  currentManagerId,
  canClear,
  onApplyManagerId,
  onClearManagerId,
}: {
  locale: Locale;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentManagerId: number | null;
  canClear: boolean;
  onApplyManagerId: (managerId: number) => Promise<boolean>;
  onClearManagerId: () => Promise<void>;
}) {
  const copy = getDictionary(locale).ask;
  const [rawInput, setRawInput] = useState(
    currentManagerId ? String(currentManagerId) : ""
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRawInput(currentManagerId ? String(currentManagerId) : "");
      setErrorMsg(null);
    }
  }, [open, currentManagerId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = parseFplManagerInput(rawInput);
    if (!parsed.ok) {
      setErrorMsg(copy.fplInvalidError);
      return;
    }

    setLoading(true);
    try {
      const ok = await onApplyManagerId(parsed.id);
      if (ok) {
        onOpenChange(false);
      } else {
        setErrorMsg(copy.fplNotFoundError);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClear = async () => {
    setLoading(true);
    try {
      await onClearManagerId();
      setRawInput("");
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-1 overflow-x-hidden sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-navy">{copy.fplDialogTitle}</DialogTitle>
          <DialogDescription>{copy.fplDialogDesc}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Input
              dir="ltr"
              inputMode="text"
              autoComplete="off"
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={copy.fplInputPlaceholder}
              className="h-11 rounded-xl"
              disabled={loading}
            />
            {errorMsg ? (
              <p className="text-xs font-medium text-destructive">{errorMsg}</p>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2">
            <FplIdDialog />
          </div>

          <DialogFooter className="gap-2 pt-2 sm:justify-between">
            {canClear && currentManagerId ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleClear}
                disabled={loading}
                className="h-10 rounded-xl"
              >
                {copy.fplClearAction}
              </Button>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              disabled={loading || !rawInput.trim()}
              className="btn-tactile-pitch h-10 rounded-xl px-5 font-bold"
            >
              {loading ? copy.fplLoadingAction : copy.fplApplyAction}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
