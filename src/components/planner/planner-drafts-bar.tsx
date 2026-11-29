"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  FolderKanban,
  GitCompareArrows,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { SavedPlannerDraftDto } from "@/lib/planner-types";
import { cn } from "@/lib/utils";

type NameDialogMode =
  | { kind: "closed" }
  | { kind: "new_current" }
  | { kind: "rename"; draftId: string; initialName: string };

export function PlannerDraftsBar({
  locale,
  isAuthenticated,
  drafts,
  activeDraftId,
  activeDraftName,
  isDirty,
  saving,
  onSelectDraft,
  onSaveCurrent,
  onSaveAsNew,
  onNewEmptyScratch,
  onRenameDraft,
  onDuplicateDraft,
  onDeleteDraft,
  onOpenCompare,
}: {
  locale: Locale;
  isAuthenticated: boolean;
  drafts: ReadonlyArray<SavedPlannerDraftDto>;
  activeDraftId: string | null;
  activeDraftName: string;
  isDirty: boolean;
  saving: boolean;
  onSelectDraft: (id: string) => void;
  onSaveCurrent: () => void;
  onSaveAsNew: (name: string) => void;
  onNewEmptyScratch: () => void;
  onRenameDraft: (id: string, name: string) => void;
  onDuplicateDraft: (id: string) => void;
  onDeleteDraft: (id: string) => void;
  onOpenCompare: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner;

  const [nameModal, setNameModal] = useState<NameDialogMode>({ kind: "closed" });
  const [nameInput, setNameInput] = useState("");

  function openNewModal() {
    setNameInput("");
    setNameModal({ kind: "new_current" });
  }

  function openRenameModal(id: string, currentName: string) {
    setNameInput(currentName);
    setNameModal({ kind: "rename", draftId: id, initialName: currentName });
  }

  function handleNameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;

    if (nameModal.kind === "new_current") {
      onSaveAsNew(trimmed);
    } else if (nameModal.kind === "rename") {
      onRenameDraft(nameModal.draftId, trimmed);
    }
    setNameModal({ kind: "closed" });
  }

  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:flex-none">
        {/* Saved Drafts Switcher Menu */}
        <DropdownMenu dir={dirFor(locale)}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="btn-lang-toggle inline-flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 text-xs font-extrabold text-white focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none sm:max-w-56 sm:flex-none sm:px-3"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <FolderKanban
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-sky-bright"
                />
                <span className="truncate">{activeDraftName}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="rounded-full bg-white/14 px-1.5 py-px text-chip-gw font-bold text-pitch tabular-nums">
                  {drafts.length}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-3 shrink-0 text-white/70"
                />
              </span>
            </button>
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align="start"
            className="w-72 rounded-2xl p-1.5"
          >
            <div className="px-2.5 py-1.5">
              <p className="font-sans text-xs font-extrabold text-navy">
                {format(copy.drafts.switcherLabel, { count: drafts.length })}
              </p>
              <p className="mt-0.5 text-chip-gw leading-snug text-muted-foreground">
                {isAuthenticated
                  ? copy.drafts.cloudSyncedHint
                  : copy.drafts.guestLocalHint}
              </p>
            </div>

            <DropdownMenuSeparator />

            <div className="max-h-56 overflow-y-auto">
              {drafts.map((d) => {
                const isCurrent = d.id === activeDraftId;
                return (
                  <div
                    key={d.id}
                    className={cn(
                      "flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs",
                      isCurrent ? "bg-pitch-soft/60" : "hover:bg-muted/70"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDraft(d.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start font-bold text-navy"
                    >
                      {isCurrent ? (
                        <Check
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-pitch-strong"
                        />
                      ) : (
                        <span className="size-3.5 shrink-0" />
                      )}
                      <span className="truncate">{d.name}</span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title={copy.drafts.rename}
                        aria-label={copy.drafts.rename}
                        onClick={() => openRenameModal(d.id, d.name)}
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-white hover:text-navy"
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        title={copy.drafts.duplicate}
                        aria-label={copy.drafts.duplicate}
                        onClick={() => onDuplicateDraft(d.id)}
                        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-white hover:text-navy"
                      >
                        <Copy aria-hidden="true" className="size-3.5" />
                      </button>
                      {drafts.length > 1 ? (
                        <button
                          type="button"
                          title={copy.drafts.delete}
                          aria-label={copy.drafts.delete}
                          onClick={() => onDeleteDraft(d.id)}
                          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-danger/10 hover:text-danger"
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <DropdownMenuSeparator />

            <DropdownMenuItem
              onClick={openNewModal}
              className="cursor-pointer gap-2 rounded-xl font-bold text-navy"
            >
              <Plus aria-hidden="true" className="size-4 text-pitch-strong" />
              <span>{copy.drafts.newFromCurrent}</span>
            </DropdownMenuItem>

            <DropdownMenuItem
              onClick={onNewEmptyScratch}
              className="cursor-pointer gap-2 rounded-xl font-semibold text-navy"
            >
              <Sparkles aria-hidden="true" className="size-4 text-sky-strong" />
              <span>{copy.drafts.newScratch}</span>
            </DropdownMenuItem>

            {drafts.length >= 2 ? (
              <DropdownMenuItem
                onClick={onOpenCompare}
                className="cursor-pointer gap-2 rounded-xl font-bold text-navy"
              >
                <GitCompareArrows
                  aria-hidden="true"
                  className="size-4 text-navy"
                />
                <span>{copy.drafts.compareTrigger}</span>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Save / Saved Action Icon Button (icon-only on mobile, text on xl+) */}
        <button
          type="button"
          disabled={saving}
          title={
            saving
              ? copy.actions.savingBadge
              : isDirty || !activeDraftId
                ? copy.actions.saveDraft
                : copy.actions.savedBadge
          }
          aria-label={
            saving
              ? copy.actions.savingBadge
              : isDirty || !activeDraftId
                ? copy.actions.saveDraft
                : copy.actions.savedBadge
          }
          onClick={onSaveCurrent}
          className={cn(
            "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition-all focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none xl:w-auto xl:px-3",
            isDirty || !activeDraftId
              ? "bg-pitch text-navy-deep shadow-xs hover:bg-pitch-hover"
              : "border border-white/20 bg-white/10 text-white/90 hover:bg-white/15"
          )}
        >
          {isDirty || !activeDraftId ? (
            <Save aria-hidden="true" className="size-4 shrink-0" />
          ) : (
            <Check aria-hidden="true" className="size-4 shrink-0 text-pitch" />
          )}
          <span className="hidden xl:inline">
            {saving
              ? copy.actions.savingBadge
              : isDirty || !activeDraftId
                ? copy.actions.saveDraft
                : copy.actions.savedBadge}
          </span>
        </button>

        {/* Prominent Compare Plans Feature Button (Visible on Mobile & Desktop) */}
        <button
          type="button"
          title={copy.drafts.compareTrigger}
          aria-label={copy.drafts.compareTrigger}
          onClick={onOpenCompare}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-pitch/45 bg-pitch/15 px-2.5 text-xs font-extrabold whitespace-nowrap text-pitch transition-colors hover:bg-pitch/25 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none sm:px-3"
        >
          <GitCompareArrows
            aria-hidden="true"
            className="size-3.5 shrink-0 text-pitch"
          />
          <span className="sm:hidden">{copy.drafts.compareShort}</span>
          <span className="hidden sm:inline">{copy.drafts.compareTrigger}</span>
        </button>
      </div>

      {/* Create New / Rename Draft Modal */}
      <Dialog
        open={nameModal.kind !== "closed"}
        onOpenChange={(open) => {
          if (!open) setNameModal({ kind: "closed" });
        }}
      >
        <DialogContent className="grid-cols-1 overflow-x-hidden rounded-2xl sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="font-sans text-base font-extrabold text-navy">
              {nameModal.kind === "rename"
                ? copy.drafts.renameModalTitle
                : copy.drafts.newModalTitle}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {copy.drafts.namePlaceholder}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleNameSubmit} className="space-y-3">
            <Input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder={copy.drafts.namePlaceholder}
              maxLength={60}
              autoFocus
              className="h-10"
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setNameModal({ kind: "closed" })}
              >
                {dictionary.common.cancel}
              </Button>
              <Button type="submit" disabled={!nameInput.trim()}>
                {copy.drafts.confirmSave}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
