"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { usePathname } from "next/navigation";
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
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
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

  // Client component, so the locale comes from the pathname; the server actions
  // it calls resolve the same locale from the cookie for their own messages.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.fplId;

  const modalOpen = modal.kind !== "closed";
  const modalLocked = modal.kind === "loading";

  async function onCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInlineError(null);

    const form = new FormData(event.currentTarget);
    const raw = String(form.get("fplManagerId") ?? "").trim();

    if (!raw) {
      setInlineError(copy.emptyError);
      return;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed)) {
      setInlineError(copy.invalidFormat);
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

    toastSuccess("fpl-link", copy.linkedToast);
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

    toastSuccess("fpl-unlink", copy.removedToast);
    setSavedId(null);
    setConfirmingUnlink(false);
    setMode("editing");
    router.refresh();
  }

  if (savedId !== null && mode === "view") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <Label>{copy.managerId}</Label>
          <FplIdDialog />
        </div>

        <p className="text-sm font-medium text-navy">{savedId}</p>

        {confirmingUnlink ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-border px-4 py-3">
            <p className="text-sm text-navy">{copy.unlinkConfirm}</p>
            <Button
              type="button"
              variant="destructive"
              loading={busy}
              size="sm"
              disabled={busy}
              onClick={onUnlink}
            >
              {copy.yesRemove}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmingUnlink(false)}
            >
              {copy.cancel}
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
              {copy.update}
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
              {copy.unlink}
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
          <Label htmlFor="settings-fpl-id">{copy.managerId}</Label>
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
          placeholder={copy.placeholder}
        />

        {inlineError ? (
          <p role="alert" className="text-sm text-danger">
            {inlineError}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={modalLocked} className="w-fit">
            {copy.check}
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
              {copy.cancel}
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
              <DialogTitle>{copy.checking}</DialogTitle>
              <DialogDescription>{copy.lookingUp}</DialogDescription>
            </DialogHeader>
          ) : null}

          {modal.kind === "confirm" ? (
            <>
              <DialogHeader>
                <DialogTitle>{copy.isThisYou}</DialogTitle>
                <DialogDescription>{copy.checkedBody}</DialogDescription>
              </DialogHeader>

              <dl className="flex flex-col">
                <DetailRow label={copy.managerLabel}>
                  {modal.manager.managerName || copy.unknownManager}
                </DetailRow>
                <DetailRow label={copy.teamLabel}>
                  {modal.manager.teamName || copy.unnamedTeam}
                </DetailRow>
                {modal.manager.countryName ? (
                  <DetailRow label={copy.countryLabel}>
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
                <DetailRow label={copy.rank}>
                  {modal.manager.overallRank !== null
                    ? numberFormat.format(modal.manager.overallRank)
                    : dictionary.common.notRankedYet}
                </DetailRow>
                <DetailRow label={copy.points}>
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
                  {copy.notMe}
                </Button>
                <Button
                  type="button"
                  onClick={() => onConfirm(modal.manager.id)}
                >
                  {copy.verify}
                </Button>
              </DialogFooter>
            </>
          ) : null}

          {modal.kind === "error" ? (
            <>
              <DialogHeader>
                <DialogTitle>{copy.linkFailed}</DialogTitle>
                <DialogDescription>{modal.message}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" onClick={() => setModal({ kind: "closed" })}>
                  {dictionary.common.close}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
