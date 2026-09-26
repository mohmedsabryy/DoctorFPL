"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  linkFplManagerAction,
  previewFplManagerAction,
  unlinkFplManagerAction,
} from "@/actions/fpl-manager";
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
import { Label } from "@/components/ui/label";
import type { FplManagerSummary } from "@/lib/fpl-api";
import { toastSuccess } from "@/lib/toast";

type Mode = "view" | "editing";

type ModalState =
  | { kind: "closed" }
  | { kind: "loading" }
  | { kind: "confirm"; manager: FplManagerSummary }
  | { kind: "error"; message: string };

const numberFormat = new Intl.NumberFormat("en-US");

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-2 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium text-navy">{children}</dd>
    </div>
  );
}

export function FplIdField({ initialValue }: { initialValue: number | null }) {
  const router = useRouter();
  const [savedId, setSavedId] = useState<number | null>(initialValue);
  const [mode, setMode] = useState<Mode>("view");
  const [modal, setModal] = useState<ModalState>({ kind: "closed" });
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);
  const [busy, setBusy] = useState(false);

  const modalOpen = modal.kind !== "closed";
  const modalLocked = modal.kind === "loading";

  async function onCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInlineError(null);

    const form = new FormData(event.currentTarget);
    const raw = String(form.get("fplManagerId") ?? "").trim();

    if (!raw) {
      setInlineError("Enter a Manager ID first.");
      return;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed)) {
      setInlineError("Manager ID must be numbers only.");
      return;
    }

    setModal({ kind: "loading" });
    const result = await previewFplManagerAction(parsed);
    setModal(
      result.ok
        ? { kind: "confirm", manager: result.manager }
        : { kind: "error", message: result.error }
    );
  }

  async function onConfirm(managerId: number) {
    setModal({ kind: "loading" });
    const result = await linkFplManagerAction(managerId);

    if (!result.ok) {
      setModal({ kind: "error", message: result.error });
      return;
    }

    toastSuccess("fpl-link", "Manager ID linked.");
    setSavedId(managerId);
    setMode("view");
    setConfirmingUnlink(false);
    setModal({ kind: "closed" });
    router.refresh();
  }

  async function onUnlink() {
    setBusy(true);
    const result = await unlinkFplManagerAction();
    setBusy(false);

    if (!result.ok) {
      setInlineError(result.error);
      return;
    }

    toastSuccess("fpl-unlink", "Manager ID removed.");
    setSavedId(null);
    setConfirmingUnlink(false);
    setMode("editing");
    router.refresh();
  }

  if (savedId !== null && mode === "view") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <Label>Manager ID</Label>
          <FplIdDialog />
        </div>

        <p className="text-sm font-medium text-navy">{savedId}</p>

        {confirmingUnlink ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-border px-4 py-3">
            <p className="text-sm text-navy">Remove your Manager ID?</p>
            <Button
              type="button"
              variant="destructive"
              loading={busy}
              size="sm"
              disabled={busy}
              onClick={onUnlink}
            >
              Yes, remove
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmingUnlink(false)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {/* The primary action on this card, so it takes the site's action
                colour rather than the outline weight it had as a secondary. */}
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setInlineError(null);
                setMode("editing");
              }}
            >
              Update FPL ID
            </Button>
            {/* Red, but outlined: "Unlink" only opens the confirmation, so it
                warns without carrying the weight of the action that follows.
                The filled red is reserved for "Yes, remove". */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-danger/40 text-danger hover:bg-danger/5 hover:text-danger"
              onClick={() => setConfirmingUnlink(true)}
            >
              Unlink
            </Button>
          </div>
        )}

        {inlineError ? (
          <p role="alert" className="text-sm text-danger">
            {inlineError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={onCheck} className="flex flex-col gap-3">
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
          defaultValue={savedId ?? ""}
          placeholder="e.g. 1234567"
        />

        {inlineError ? (
          <p role="alert" className="text-sm text-danger">
            {inlineError}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={modalLocked} className="w-fit">
            Check and link
          </Button>

          {savedId !== null ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setInlineError(null);
                setMode("view");
              }}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </form>

      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open && !modalLocked) setModal({ kind: "closed" });
        }}
      >
        <DialogContent
          showCloseButton={!modalLocked}
          onEscapeKeyDown={(event) => {
            if (modalLocked) event.preventDefault();
          }}
        >
          {modal.kind === "loading" ? (
            <DialogHeader>
              <DialogTitle>Checking that ID…</DialogTitle>
              <DialogDescription>Looking up that FPL account.</DialogDescription>
            </DialogHeader>
          ) : null}

          {modal.kind === "confirm" ? (
            <>
              <DialogHeader>
                <DialogTitle>Is this your FPL account?</DialogTitle>
                <DialogDescription>
                  We checked this ID with the FPL API.
                </DialogDescription>
              </DialogHeader>

              <dl className="flex flex-col">
                <DetailRow label="Manager">{modal.manager.managerName}</DetailRow>
                <DetailRow label="Team">{modal.manager.teamName}</DetailRow>
                {modal.manager.countryName ? (
                  <DetailRow label="Country">
                    <span className="flex items-center gap-2">
                      {modal.manager.countryIso ? (
                        <Image
                          src={`https://flagcdn.com/w40/${modal.manager.countryIso}.png`}
                          alt=""
                          width={20}
                          height={15}
                          className="h-4 w-5 rounded-xs object-cover"
                          unoptimized
                        />
                      ) : null}
                      {modal.manager.countryName}
                    </span>
                  </DetailRow>
                ) : null}
                <DetailRow label="Overall rank">
                  {modal.manager.overallRank !== null
                    ? numberFormat.format(modal.manager.overallRank)
                    : "Not ranked yet"}
                </DetailRow>
                <DetailRow label="Total points">
                  {modal.manager.overallPoints !== null
                    ? numberFormat.format(modal.manager.overallPoints)
                    : "—"}
                </DetailRow>
              </dl>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModal({ kind: "closed" })}
                >
                  Not my account
                </Button>
                <Button
                  type="button"
                  onClick={() => onConfirm(modal.manager.id)}
                >
                  That&apos;s me
                </Button>
              </DialogFooter>
            </>
          ) : null}

          {modal.kind === "error" ? (
            <>
              <DialogHeader>
                <DialogTitle>We couldn&apos;t link that account</DialogTitle>
                <DialogDescription>{modal.message}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" onClick={() => setModal({ kind: "closed" })}>
                  Close
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
