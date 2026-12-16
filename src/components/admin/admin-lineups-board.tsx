"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ExternalLink,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import {
  autoDraftAllLineupsAction,
  deletePredictedLineupAction,
} from "@/actions/admin-lineups";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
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
import { Spinner } from "@/components/ui/spinner";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  AdminLineupClubRow,
  AdminLineupsBoardData,
} from "@/lib/lineups-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type BoardStatusFilter = "ALL" | "PUBLISHED" | "DRAFT" | "EMPTY";

function AdminLineupClubCard({
  row,
  gameweekId,
  canPublish,
  onRequestDelete,
}: {
  row: AdminLineupClubRow;
  gameweekId: number;
  canPublish: boolean;
  onRequestDelete: (row: AdminLineupClubRow) => void;
}) {
  const dict = getDictionary("ar");
  const copy = dict.admin.lineups;
  const pressCopy = dict.pressConferences;

  const clubName = row.team.nameAr || row.team.nameEn;
  const visual = getClubManagerVisual(row.team.shortName);
  const editHref = localePath(
    "ar",
    `/admin/lineups/edit?gw=${gameweekId}&team=${row.team.id}`
  );

  const isPublished = row.lineup?.status === "PUBLISHED";
  const isDraft = Boolean(row.lineup && row.lineup.status !== "PUBLISHED");

  return (
    <div className="fdr-toolbar-card flex flex-col overflow-hidden rounded-2xl transition-all hover:border-navy/25 hover:shadow-md">
      {/* Compact Club Banner + Formation Pill */}
      <Link
        href={editHref}
        className={cn(
          "press-admin-club-banner group block text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
          visual.gradientClass
        )}
      >
        <div aria-hidden="true" className="lineup-club-header-scrim" />

        <div className="relative z-20 flex h-full items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="press-card-crest-halo flex size-9 shrink-0 items-center justify-center rounded-full p-1 shadow-2xs">
              <TeamBadge
                code={row.team.code}
                shortName={row.team.shortName}
                className="size-6.5 object-contain"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate font-heading text-sm font-extrabold text-white">
                {clubName}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {row.fixtures.length > 0 ? (
                  row.fixtures.map((fx, idx) => {
                    const colour = isDifficulty(fx.difficulty)
                      ? fdrColour(fx.difficulty)
                      : null;
                    const ink = isDifficulty(fx.difficulty)
                      ? fdrInk(fx.difficulty)
                      : "--color-navy";
                    return (
                      <span
                        key={`${fx.opponentShort}-${idx}`}
                        dir="ltr"
                        className="inline-flex items-center rounded px-1.5 py-0.5 font-sans text-micro font-extrabold"
                        style={
                          colour
                            ? {
                                backgroundColor: `var(${colour})`,
                                color: `var(${ink})`,
                              }
                            : undefined
                        }
                      >
                        {fx.opponentShort} (
                        {fx.isHome ? pressCopy.homeShort : pressCopy.awayShort})
                      </span>
                    );
                  })
                ) : (
                  <span className="rounded bg-white/15 px-1.5 py-0.5 text-micro font-bold text-white/80">
                    {pressCopy.blankGwBadge}
                  </span>
                )}
              </div>
            </div>
          </div>

          {row.lineup ? (
            <span
              dir="ltr"
              className="shrink-0 rounded-lg border border-white/25 bg-navy-deep/80 px-2 py-0.5 font-heading text-xs font-black text-pitch tabular-nums"
            >
              {row.lineup.formation}
            </span>
          ) : null}
        </div>
      </Link>

      {/* Card Body: Status + Fitness Alerts + Actions */}
      <div className="flex flex-1 flex-col justify-between gap-3 p-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-micro font-extrabold",
                isPublished
                  ? "bg-pitch/15 text-pitch-strong"
                  : isDraft
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-500"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  isPublished
                    ? "bg-pitch-strong"
                    : isDraft
                      ? "bg-amber-500"
                      : "bg-slate-400"
                )}
              />
              <span>
                {isPublished
                  ? copy.statusPublished
                  : isDraft
                    ? copy.statusDraft
                    : copy.statusEmpty}
              </span>
            </span>

            {row.lineup ? (
              <div className="flex items-center gap-1.5">
                <span
                  dir="ltr"
                  className={cn(
                    "rounded-md px-1.5 py-0.5 font-sans text-micro font-extrabold tabular-nums",
                    row.lineup.playerCount === 11
                      ? "bg-slate-100 text-navy"
                      : "bg-amber-100 text-amber-800"
                  )}
                >
                  {format(copy.playersCountPill, {
                    count: row.lineup.playerCount,
                  })}
                </span>
                <LocalTime
                  iso={row.lineup.updatedAt}
                  locale="ar"
                  variant="editorialDate"
                  className="text-micro font-medium text-slate-400"
                />
              </div>
            ) : (
              <span
                dir="ltr"
                className="font-sans text-micro font-bold text-slate-400"
              >
                {row.team.shortName}
              </span>
            )}
          </div>

          {row.lineup &&
          (row.lineup.unavailableCount > 0 ||
            row.lineup.flaggedCount > 0 ||
            row.lineup.hasNotes) ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {row.lineup.hasNotes ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-pitch-strong/30 bg-pitch-soft px-2 py-0.5 text-micro font-extrabold text-pitch-strong">
                  <NotebookPen aria-hidden="true" className="size-3" />
                  <span>{copy.hasNotesPill}</span>
                </span>
              ) : null}
              {row.lineup.unavailableCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-danger/10 px-2 py-0.5 text-micro font-extrabold text-fdr-5">
                  <AlertTriangle aria-hidden="true" className="size-3" />
                  <span>
                    {format(copy.unavailableAlertPill, {
                      count: row.lineup.unavailableCount,
                    })}
                  </span>
                </span>
              ) : null}
              {row.lineup.flaggedCount - row.lineup.unavailableCount > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-gold/45 bg-gold-soft px-2 py-0.5 text-micro font-extrabold text-gold-strong">
                  <span>
                    {format(copy.flaggedAlertPill, {
                      count:
                        row.lineup.flaggedCount - row.lineup.unavailableCount,
                    })}
                  </span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            asChild
            size="sm"
            variant={row.lineup ? "outline" : "default"}
            className={cn(
              "h-8.5 flex-1 gap-1.5 rounded-xl text-xs font-extrabold",
              !row.lineup && "bg-navy text-white hover:bg-navy-light"
            )}
          >
            <Link href={editHref}>
              {row.lineup ? (
                <>
                  <Pencil aria-hidden="true" className="size-3.5" />
                  <span>{copy.editAction}</span>
                </>
              ) : (
                <>
                  <Plus aria-hidden="true" className="size-3.5" />
                  <span>{copy.addAction}</span>
                </>
              )}
            </Link>
          </Button>

          {row.lineup && canPublish ? (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={format(copy.deleteAria, { club: clubName })}
              onClick={() => onRequestDelete(row)}
              className="size-8.5 shrink-0 rounded-xl border-slate-200 text-slate-500 hover:border-danger/30 hover:bg-danger/5 hover:text-danger"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function AdminLineupsBoard({
  board,
  canPublish,
}: {
  board: AdminLineupsBoardData;
  canPublish: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.lineups;

  const [gwOpen, setGwOpen] = useState(false);
  const [gwPending, startGwTransition] = useTransition();
  const activeGwRef = useRef<HTMLButtonElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminLineupClubRow | null>(
    null
  );
  const [isDeleting, startDelete] = useTransition();

  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const [isBatchFilling, startBatchFill] = useTransition();

  useEffect(() => {
    if (!gwOpen) return;
    const frame = window.requestAnimationFrame(() => {
      activeGwRef.current?.scrollIntoView({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [gwOpen]);

  const handleSelectGameweek = (nextGwId: number) => {
    setGwOpen(false);
    if (nextGwId === board.gameweekId) return;
    startGwTransition(() => {
      router.push(localePath("ar", `/admin/lineups?gw=${nextGwId}`));
    });
  };

  const filteredClubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return board.clubs.filter((row) => {
      if (statusFilter === "PUBLISHED" && row.lineup?.status !== "PUBLISHED") {
        return false;
      }
      if (
        statusFilter === "DRAFT" &&
        (!row.lineup || row.lineup.status === "PUBLISHED")
      ) {
        return false;
      }
      if (statusFilter === "EMPTY" && row.lineup !== null) {
        return false;
      }
      if (!q) return true;
      const hay = [
        row.team.nameAr ?? "",
        row.team.nameEn,
        row.team.shortName,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [board.clubs, statusFilter, search]);

  const handleConfirmDelete = () => {
    if (!deleteTarget?.lineup) return;
    const lineupId = deleteTarget.lineup.id;
    startDelete(async () => {
      const res = await deletePredictedLineupAction(lineupId);
      if (!res.ok) {
        toastError("lineup-delete-error", res.error);
        return;
      }
      setDeleteTarget(null);
      toastSuccess("lineup-deleted", res.message);
      router.refresh();
    });
  };

  const handleConfirmBatchAutoFill = () => {
    startBatchFill(async () => {
      const res = await autoDraftAllLineupsAction(board.gameweekId);
      if (!res.ok) {
        toastError("lineup-batch-error", res.error);
        return;
      }
      setBatchDialogOpen(false);
      toastSuccess("lineup-batch-ok", res.message);
      router.refresh();
    });
  };

  const filterPills: ReadonlyArray<{
    id: BoardStatusFilter;
    label: string;
  }> = [
    {
      id: "ALL",
      label: format(copy.filterAll, { count: board.clubs.length }),
    },
    {
      id: "PUBLISHED",
      label: format(copy.filterPublished, { count: board.kpis.published }),
    },
    {
      id: "DRAFT",
      label: format(copy.filterDraft, { count: board.kpis.drafts }),
    },
    {
      id: "EMPTY",
      label: format(copy.filterRemaining, { count: board.kpis.remaining }),
    },
  ];

  const livePageHref = localePath("ar", `/lineups?gw=${board.gameweekId}`);

  return (
    <div className="space-y-5">
      {/* Top Studio Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-navy text-pitch shadow-xs">
              <Users aria-hidden="true" className="size-4.5" />
            </span>
            <h1 className="font-heading text-xl font-extrabold text-navy sm:text-2xl">
              {copy.title}
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            {copy.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Custom Gameweek Popover */}
          <PopoverPrimitive.Root open={gwOpen} onOpenChange={setGwOpen}>
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                disabled={gwPending}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-navy/15 bg-navy px-3.5 text-sm font-extrabold text-white shadow-xs transition-colors hover:bg-navy-light focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none disabled:opacity-65"
              >
                <span className="tabular-nums">
                  {format(copy.gwLabel, { gw: board.gameweekId })}
                </span>
                {gwPending ? (
                  <Spinner className="size-4 text-pitch" />
                ) : (
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-4 text-pitch transition-transform duration-150",
                      gwOpen && "rotate-180"
                    )}
                  />
                )}
              </button>
            </PopoverPrimitive.Trigger>

            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content
                dir="rtl"
                align="end"
                sideOffset={6}
                className="z-50 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
              >
                <div className="grid max-h-72 grid-cols-2 gap-1 overflow-y-auto p-0.5">
                  {board.gameweeks.map((gw) => {
                    const active = gw.id === board.gameweekId;
                    return (
                      <button
                        key={gw.id}
                        ref={active ? activeGwRef : undefined}
                        type="button"
                        onClick={() => handleSelectGameweek(gw.id)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors",
                          active
                            ? "bg-navy text-white"
                            : "text-navy hover:bg-slate-100"
                        )}
                      >
                        <span className="flex items-center gap-1.5">
                          {active ? (
                            <Check
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-pitch"
                            />
                          ) : null}
                          <span className="tabular-nums">
                            {format(copy.gwLabel, { gw: gw.id })}
                          </span>
                        </span>
                        {gw.publishedCount > 0 ? (
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-micro font-extrabold tabular-nums",
                              active
                                ? "bg-pitch/20 text-pitch"
                                : "bg-pitch/15 text-pitch-strong"
                            )}
                          >
                            {gw.publishedCount}
                          </span>
                        ) : gw.isNext ? (
                          <span
                            className={cn(
                              "text-micro font-bold",
                              active ? "text-sky-bright" : "text-action"
                            )}
                          >
                            {copy.gwNextTag}
                          </span>
                        ) : gw.isCurrent ? (
                          <span
                            className={cn(
                              "text-micro font-bold",
                              active ? "text-white/75" : "text-slate-400"
                            )}
                          >
                            {copy.gwCurrentTag}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </PopoverPrimitive.Root>

          {/* 1-Click Auto-Draft Remaining Clubs */}
          {board.kpis.remaining > 0 ? (
            <Button
              type="button"
              onClick={() => setBatchDialogOpen(true)}
              className="btn-tactile-pitch h-10 gap-1.5 rounded-xl px-3.5 text-xs font-extrabold text-navy-deep"
            >
              <Sparkles aria-hidden="true" className="size-4" />
              <span>
                {format(copy.batchAutoFillButton, {
                  count: board.kpis.remaining,
                })}
              </span>
            </Button>
          ) : null}

          <Button
            asChild
            variant="outline"
            className="h-10 gap-1.5 rounded-xl border-slate-200 bg-white px-3.5 text-xs font-extrabold text-navy hover:bg-slate-50"
          >
            <Link href={livePageHref} target="_blank">
              <span>{copy.openLivePage}</span>
              <ExternalLink
                aria-hidden="true"
                className="size-3.5 text-action"
              />
            </Link>
          </Button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="fdr-toolbar-card flex flex-col gap-3 rounded-2xl p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterPills.map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={cn(
                  "inline-flex h-8.5 cursor-pointer items-center rounded-xl px-3 text-xs font-extrabold transition-colors",
                  active
                    ? "bg-navy text-white shadow-2xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy"
                )}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-60">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-400"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={copy.searchClubsPlaceholder}
            className="h-9 rounded-xl ps-9 text-xs"
          />
        </div>
      </div>

      {/* 20-Club Grid */}
      {filteredClubs.length === 0 ? (
        <div className="fdr-toolbar-card rounded-2xl p-10 text-center">
          <p className="text-sm font-bold text-slate-500">
            {copy.emptyBoardSearch}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {filteredClubs.map((row) => (
            <AdminLineupClubCard
              key={row.team.id}
              row={row}
              gameweekId={board.gameweekId}
              canPublish={canPublish}
              onRequestDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      {/* Batch Auto-Fill Confirmation Dialog */}
      <Dialog open={batchDialogOpen} onOpenChange={setBatchDialogOpen}>
        <DialogContent
          dir="rtl"
          className="grid-cols-1 overflow-x-hidden sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{copy.batchAutoFillTitle}</DialogTitle>
            <DialogDescription>
              {format(copy.batchAutoFillBody, {
                count: board.kpis.remaining,
                gw: board.gameweekId,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              type="button"
              disabled={isBatchFilling}
              onClick={handleConfirmBatchAutoFill}
              className="btn-tactile-pitch rounded-xl font-extrabold text-navy-deep"
            >
              {isBatchFilling ? (
                <Spinner className="size-4 text-navy-deep" />
              ) : (
                <Sparkles aria-hidden="true" className="size-4" />
              )}
              <span>{copy.batchAutoFillConfirm}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isBatchFilling}
              onClick={() => setBatchDialogOpen(false)}
              className="rounded-xl font-bold"
            >
              {copy.batchAutoFillCancel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="grid-cols-1 overflow-x-hidden sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{copy.deleteTitle}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? format(copy.deleteBody, {
                    club: deleteTarget.team.nameAr || deleteTarget.team.nameEn,
                    gw: board.gameweekId,
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting}
              onClick={handleConfirmDelete}
              className="rounded-xl font-bold"
            >
              {isDeleting ? <Spinner className="size-4" /> : null}
              <span>{copy.deleteConfirm}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl font-bold"
            >
              {copy.deleteCancel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
