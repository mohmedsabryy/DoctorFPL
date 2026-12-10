"use client";

import { useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useActiveLocale } from "@/components/locale-provider";
import { MailCheck } from "lucide-react";
import {
  deleteAccountAction,
  revokeOtherSessionsAction,
  setPasswordAction,
} from "@/actions/profile";
import { SignOutButton } from "@/components/sign-out-button";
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
import { PasswordInput } from "@/components/ui/password-input";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth-client";
import { toastSuccess } from "@/lib/toast";

const MIN_PASSWORD_LENGTH = 8;

export function SecurityControls({
  email,
  hasPassword,
  otherSessionsCount,
}: {
  email: string;
  hasPassword: boolean;
  otherSessionsCount: number;
  signOutLabels?: {
    title: string;
    cancel: string;
    confirm: string;
  };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.settings.security;
  const signOutLabels = {
    title: dictionary.nav.signOutConfirmTitle,
    cancel: dictionary.common.cancel,
    confirm: dictionary.nav.signOut,
  };

  // Password modal state
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [sendingResetLink, setSendingResetLink] = useState(false);
  const [resetLinkSent, setResetLinkSent] = useState(false);

  // Active sessions revocation modal state
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [revokePassword, setRevokePassword] = useState("");
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revokingSessions, setRevokingSessions] = useState(false);

  // Delete account modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const mismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  function openPasswordModal() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setRevokeOthers(true);
    setPasswordError(null);
    setResetLinkSent(false);
    setPasswordModalOpen(true);
  }

  function openDeleteModal() {
    setDeleteConfirmation("");
    setDeleteError(null);
    setDeleteModalOpen(true);
  }

  async function onSubmitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy) return;
    setPasswordError(null);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(format(copy.tooShort, { min: MIN_PASSWORD_LENGTH }));
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError(copy.mismatch);
      return;
    }

    if (hasPassword && currentPassword === newPassword) {
      setPasswordError(copy.sameAsCurrentError);
      return;
    }

    setPasswordBusy(true);

    if (hasPassword) {
      const { error } = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthers,
      });
      setPasswordBusy(false);

      if (error) {
        if (error.status === 429) {
          setPasswordError(copy.rateLimited);
        } else if (
          error.code === "INVALID_PASSWORD" ||
          error.status === 400 ||
          error.status === 401
        ) {
          setPasswordError(copy.wrongCurrentPassword);
        } else {
          setPasswordError(copy.updateError);
        }
        return;
      }

      toastSuccess("password-change", copy.passwordSavedToast);
      setPasswordModalOpen(false);
      router.refresh();
      return;
    }

    const result = await setPasswordAction(newPassword);
    setPasswordBusy(false);

    if (!result.ok) {
      setPasswordError(result.error);
      return;
    }

    toastSuccess("password-set", copy.passwordSetToast);
    setPasswordModalOpen(false);
    router.refresh();
  }

  async function onSendInlineResetEmail() {
    if (sendingResetLink || resetLinkSent) return;
    setPasswordError(null);
    setSendingResetLink(true);

    const { error } = await authClient.requestPasswordReset({
      email: email.trim().toLowerCase(),
      redirectTo: localePath(locale, "/reset-password"),
    });

    setSendingResetLink(false);

    if (error) {
      setPasswordError(
        error.status === 429 ? copy.rateLimited : copy.updateError
      );
      return;
    }

    setResetLinkSent(true);
  }

  function openRevokeModal() {
    setRevokePassword("");
    setRevokeError(null);
    setRevokeModalOpen(true);
  }

  async function onConfirmRevokeOthers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (revokingSessions) return;
    setRevokeError(null);

    if (hasPassword && revokePassword.length === 0) {
      setRevokeError(copy.wrongCurrentPassword);
      return;
    }

    setRevokingSessions(true);
    const result = await revokeOtherSessionsAction(
      hasPassword ? revokePassword : undefined
    );
    setRevokingSessions(false);

    if (!result.ok) {
      setRevokeError(result.error);
      return;
    }

    setRevokeModalOpen(false);
    setRevokePassword("");
    toastSuccess("revoke-sessions", copy.revokedOthersToast);
    router.refresh();
  }

  async function onConfirmDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleting) return;
    setDeleteError(null);
    setDeleting(true);

    const result = await deleteAccountAction(deleteConfirmation);
    if (!result.ok) {
      setDeleting(false);
      setDeleteError(result.error);
      return;
    }

    toastSuccess("account-deleted", copy.accountDeletedToast);
    setDeleteModalOpen(false);
    window.location.assign(localePath(locale, "/"));
  }

  const canConfirmDelete = hasPassword
    ? deleteConfirmation.length > 0
    : deleteConfirmation.trim().toUpperCase() === "DELETE" ||
      deleteConfirmation.trim() === "حذف";

  return (
    <>
      <div className="divide-y divide-border">
        {/* Row 1: Password Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-navy">{copy.passwordLabel}</p>
            <p className="text-xs text-muted-foreground">
              {hasPassword ? copy.passwordActive : copy.passwordNotSet}
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openPasswordModal}
            className="min-h-11 font-semibold md:min-h-10"
          >
            {hasPassword ? copy.changeAction : copy.setAction}
          </Button>
        </div>

        {/* Row 2: Active Devices / Sessions */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-navy">{copy.devicesLabel}</p>
            <p className="text-xs text-muted-foreground">
              {otherSessionsCount > 0
                ? format(copy.otherDevicesCount, { count: otherSessionsCount })
                : copy.thisDeviceOnly}
            </p>
          </div>

          {otherSessionsCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openRevokeModal}
              className="min-h-11 font-semibold md:min-h-10"
            >
              {copy.revokeOthersAction}
            </Button>
          ) : null}
        </div>

        {/* Row 3: Sign Out & Quiet Delete Account */}
        <div className="flex flex-col gap-2.5 pt-3.5">
          <SignOutButton
            title={signOutLabels.title}
            cancelLabel={signOutLabels.cancel}
            confirmLabel={signOutLabels.confirm}
            triggerClassName="min-h-11 w-full justify-center border-danger/35 bg-danger/5 font-semibold text-danger hover:bg-danger/12 hover:text-danger"
          />

          <div className="flex justify-center pt-0.5">
            <button
              type="button"
              onClick={openDeleteModal}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-danger hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9"
            >
              {copy.deleteTrigger}
            </button>
          </div>
        </div>
      </div>

      {/* Change / Set Password Pop-up Dialog */}
      <Dialog
        open={passwordModalOpen}
        onOpenChange={(open) => {
          if (!open && !passwordBusy && !sendingResetLink) {
            setPasswordModalOpen(false);
          }
        }}
      >
        <DialogContent
          showCloseButton={!passwordBusy && !sendingResetLink}
          className="rounded-2xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {hasPassword ? copy.changeModalTitle : copy.setModalTitle}
            </DialogTitle>
            <DialogDescription>
              {hasPassword ? copy.changeModalBody : copy.setModalBody}
            </DialogDescription>
          </DialogHeader>

          {resetLinkSent ? (
            <div className="flex flex-col gap-4">
              <div
                role="status"
                className="flex items-start gap-3 rounded-xl border border-pitch-strong/25 bg-pitch-soft/60 p-3.5"
              >
                <MailCheck
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-pitch-strong"
                />
                <p className="text-xs leading-relaxed font-medium text-navy sm:text-sm">
                  {format(copy.resetEmailSent, { email })}
                </p>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setPasswordModalOpen(false)}
                >
                  {dictionary.common.close}
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={onSubmitPassword} className="flex flex-col gap-3.5">
              {hasPassword ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label
                      htmlFor="profile-current-password"
                      className="text-xs font-semibold text-navy sm:text-sm"
                    >
                      {copy.currentPassword}
                    </Label>
                    <button
                      type="button"
                      disabled={sendingResetLink}
                      onClick={onSendInlineResetEmail}
                      className="-my-1 inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-sky-strong underline underline-offset-4 transition-colors hover:text-navy disabled:opacity-50 md:my-0 md:min-h-0"
                    >
                      {copy.forgotInlineAction}
                    </button>
                  </div>
                  <PasswordInput
                    id="profile-current-password"
                    name="currentPassword"
                    required
                    autoComplete="current-password"
                    placeholder={copy.currentPasswordPlaceholder}
                    value={currentPassword}
                    onChange={(event) => {
                      setCurrentPassword(event.target.value);
                      setPasswordError(null);
                    }}
                    className="h-11 md:h-10"
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="profile-new-password"
                  className="text-xs font-semibold text-navy sm:text-sm"
                >
                  {copy.newPassword}
                </Label>
                <PasswordInput
                  id="profile-new-password"
                  name="newPassword"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  placeholder={format(copy.newPasswordPlaceholder, {
                    min: MIN_PASSWORD_LENGTH,
                  })}
                  value={newPassword}
                  onChange={(event) => {
                    setNewPassword(event.target.value);
                    setPasswordError(null);
                  }}
                  className="h-11 md:h-10"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="profile-confirm-password"
                  className="text-xs font-semibold text-navy sm:text-sm"
                >
                  {copy.confirmPassword}
                </Label>
                <PasswordInput
                  id="profile-confirm-password"
                  name="confirmPassword"
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  placeholder={copy.confirmPasswordPlaceholder}
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    setPasswordError(null);
                  }}
                  className="h-11 md:h-10"
                />
                {mismatch ? (
                  <p className="text-xs font-semibold text-danger">
                    {copy.mismatch}
                  </p>
                ) : null}
              </div>

              {hasPassword ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-slate-50/75 px-3 py-2 text-xs font-medium text-navy select-none md:min-h-10">
                  <input
                    type="checkbox"
                    checked={revokeOthers}
                    onChange={(event) => setRevokeOthers(event.target.checked)}
                    className="size-4 cursor-pointer rounded-xs accent-navy"
                  />
                  <span>{copy.revokeOthersOption}</span>
                </label>
              ) : null}

              {passwordError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-danger/35 bg-danger/8 px-3 py-2 text-xs font-semibold text-danger"
                >
                  {passwordError}
                </p>
              ) : null}

              <DialogFooter className="mt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={passwordBusy}
                  className="min-h-11 sm:min-h-10"
                  onClick={() => setPasswordModalOpen(false)}
                >
                  {dictionary.common.cancel}
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  loading={passwordBusy}
                  disabled={mismatch || newPassword.length < MIN_PASSWORD_LENGTH}
                  className="min-h-11 sm:min-h-10"
                >
                  {copy.savePassword}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Protected Sign Out Other Devices Pop-up Dialog */}
      <Dialog
        open={revokeModalOpen}
        onOpenChange={(open) => {
          if (!open && !revokingSessions) setRevokeModalOpen(false);
        }}
      >
        <DialogContent
          showCloseButton={!revokingSessions}
          className="rounded-2xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.revokeModalTitle}
            </DialogTitle>
            <DialogDescription>
              {format(
                hasPassword
                  ? copy.revokeModalBodyPassword
                  : copy.revokeModalBodySocial,
                { count: otherSessionsCount }
              )}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={onConfirmRevokeOthers}
            className="flex flex-col gap-3.5"
          >
            {hasPassword ? (
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor="revoke-sessions-password"
                  className="text-xs font-semibold text-navy sm:text-sm"
                >
                  {copy.currentPassword}
                </Label>
                <PasswordInput
                  id="revoke-sessions-password"
                  name="currentPassword"
                  required
                  autoComplete="current-password"
                  placeholder={copy.currentPasswordPlaceholder}
                  value={revokePassword}
                  onChange={(event) => {
                    setRevokePassword(event.target.value);
                    setRevokeError(null);
                  }}
                  className="h-11 md:h-10"
                />
              </div>
            ) : null}

            {revokeError ? (
              <p
                role="alert"
                className="rounded-lg border border-danger/35 bg-danger/8 px-3 py-2 text-xs font-semibold text-danger"
              >
                {revokeError}
              </p>
            ) : null}

            <DialogFooter className="mt-1">
              <Button
                type="button"
                variant="outline"
                disabled={revokingSessions}
                className="min-h-11 sm:min-h-10"
                onClick={() => setRevokeModalOpen(false)}
              >
                {dictionary.common.cancel}
              </Button>
              <Button
                type="submit"
                variant="default"
                loading={revokingSessions}
                disabled={hasPassword && revokePassword.length === 0}
                className="min-h-11 sm:min-h-10"
              >
                {copy.revokeConfirmAction}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Protected Delete Account Pop-up Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteModalOpen(false);
        }}
      >
        <DialogContent
          showCloseButton={!deleting}
          className="rounded-2xl sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle className="font-sans text-lg font-bold text-navy">
              {copy.deleteTitle}
            </DialogTitle>
            <DialogDescription>{copy.deleteBody}</DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-navy">
            {copy.deleteFplSafeNote}
          </div>

          <form
            onSubmit={onConfirmDeleteAccount}
            className="flex flex-col gap-3.5"
          >
            <div className="flex flex-col gap-1.5">
              <Label
                htmlFor="delete-account-confirm"
                className="text-xs font-semibold text-navy sm:text-sm"
              >
                {hasPassword
                  ? copy.deletePasswordLabel
                  : copy.deleteConfirmWordLabel}
              </Label>

              {hasPassword ? (
                <PasswordInput
                  id="delete-account-confirm"
                  name="deletePassword"
                  required
                  autoComplete="current-password"
                  placeholder={copy.currentPasswordPlaceholder}
                  value={deleteConfirmation}
                  onChange={(event) => {
                    setDeleteConfirmation(event.target.value);
                    setDeleteError(null);
                  }}
                  className="h-11 md:h-10"
                />
              ) : (
                <Input
                  id="delete-account-confirm"
                  name="deleteConfirmWord"
                  dir="ltr"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder={copy.deleteConfirmWordPlaceholder}
                  value={deleteConfirmation}
                  onChange={(event) => {
                    setDeleteConfirmation(event.target.value);
                    setDeleteError(null);
                  }}
                  className="h-11 text-start md:h-10"
                />
              )}
            </div>

            {deleteError ? (
              <p
                role="alert"
                className="rounded-lg border border-danger/35 bg-danger/8 px-3 py-2 text-xs font-semibold text-danger"
              >
                {deleteError}
              </p>
            ) : null}

            <DialogFooter className="mt-1">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                className="min-h-11 sm:min-h-10"
                onClick={() => setDeleteModalOpen(false)}
              >
                {dictionary.common.cancel}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                loading={deleting}
                disabled={!canConfirmDelete}
                className="min-h-11 sm:min-h-10"
              >
                {copy.deleteConfirmAction}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
