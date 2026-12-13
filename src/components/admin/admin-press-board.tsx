"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  Check,
  ChevronDown,
  ExternalLink,
  Mic,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { deletePressConferenceAction } from "@/actions/admin-press-conferences";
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
import { clubDisplayName } from "@/lib/club-name";
import { normalizeSearchToken } from "@/lib/player-names";
import type {
  AdminPressBoardData,
  AdminPressClubRow,
} from "@/lib/press-conferences-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type BoardStatusFilter = "ALL" | "PUBLISHED" | "DRAFT" | "EMPTY";

function AdminClubCard({
  row,
  gameweekId,
  canPublish,
  onRequestDelete,
}: {
  row: AdminPressClubRow;
  gameweekId: number;
  canPublish: boolean;
  onRequestDelete: (row: AdminPressClubRow) => void;
}) {
  const dict = getDictionary("ar");
  const copy = dict.admin.press;
  const pressCopy = dict.pressConferences;
  const [imgFailed, setImgFailed] = useState(false);

  const clubName = clubDisplayName(
    {
      name: row.team.nameEn,
      shortName: row.team.shortName,
      nameAr: row.team.nameAr,
    },
    "ar",
    dict
  );
  const visual = getClubManagerVisual(row.team.shortName);
  const showManager = Boolean(visual.imageSrc && !imgFailed);
  const editHref = localePath(
    "ar",
    `/admin/press-conferences/edit?gw=${gameweekId}&team=${row.team.id}`
  );

  const isPublished = row.entry?.status === "PUBLISHED";
  const isDraft = Boolean(row.entry && row.entry.status !== "PUBLISHED");

  return (
    <div className="fdr-toolbar-card flex flex-col overflow-hidden rounded-2xl transition-all hover:border-navy/25 hover:shadow-md">
      {/* Compact Club + Manager Header Strip */}
      <Link
        href={editHref}
        className={cn(
          "press-admin-club-banner group block text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
          visual.gradientClass
        )}
      >
        <div aria-hidden="true" className="press-card-banner-scrim" />

        {showManager && visual.imageSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element -- local manager cutout with graceful fallback */
          <img
            src={visual.imageSrc}
            alt={format(pressCopy.managerAlt, { club: clubName })}
            width={160}
            height={160}
            decoding="async"
            onError={() => setImgFailed(true)}
            className="press-admin-manager-thumb z-10 transition-transform duration-200 group-hover:scale-105"
          />
        ) : null}

        <div className="relative z-20 flex h-full items-center gap-2.5 px-3 pe-16">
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
      </Link>

      {/* Card Body: Status + Actions */}
      <div className="flex flex-1 flex-col justify-between gap-3 p-3">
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

          {row.entry ? (
            <LocalTime
              iso={row.entry.updatedAt}
              locale="ar"
              variant="editorialDate"
              className="text-micro font-medium text-slate-400"
            />
          ) : (
            <span
              dir="ltr"
              className="font-sans text-micro font-bold text-slate-400"
            >
              {row.team.shortName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            asChild
            size="sm"
            variant={row.entry ? "outline" : "default"}
            className={cn(
              "h-8.5 flex-1 gap-1.5 rounded-xl text-xs font-extrabold",
              !row.entry &&
                "bg-navy text-white hover:bg-navy-light"
            )}
          >
            <Link href={editHref}>
              {row.entry ? (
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

          {row.entry && canPublish ? (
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

export function AdminPressBoard({
  board,
  canPublish,
}: {
  board: AdminPressBoardData;
  canPublish: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.press;

  const [gwOpen, setGwOpen] = useState(false);
  const [gwPending, startGwTransition] = useTransition();
  const activeGwRef = useRef<HTMLButtonElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("ALL");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminPressClubRow | null>(
    null
  );
  const [isDeleting, startDelete] = useTransition();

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
      router.push(localePath("ar", `/admin/press-conferences?gw=${nextGwId}`));
    });
  };

  const filteredClubs = useMemo(() => {
    const q = normalizeSearchToken(search);
    return board.clubs.filter((row) => {
      if (statusFilter === "PUBLISHED" && row.entry?.status !== "PUBLISHED") {
        return false;
      }
      if (
        statusFilter === "DRAFT" &&
        (!row.entry || row.entry.status === "PUBLISHED")
      ) {
        return false;
      }
      if (statusFilter === "EMPTY" && row.entry !== null) {
        return false;
      }
      if (!q) return true;
      const arName = clubDisplayName(
        {
          name: row.team.nameEn,
          shortName: row.team.shortName,
          nameAr: row.team.nameAr,
        },
        "ar",
        dict
      );
      const hay = normalizeSearchToken(
        [arName, row.team.nameEn, row.team.shortName].join(" ")
      );
      return hay.includes(q);
    });
  }, [board.clubs, statusFilter, search, dict]);

  const handleConfirmDelete = () => {
    if (!deleteTarget?.entry) return;
    const entryId = deleteTarget.entry.id;
    startDelete(async () => {
      const res = await deletePressConferenceAction(entryId);
      if (!res.ok) {
        toastError("press-delete-error", res.error);
        return;
      }
      setDeleteTarget(null);
      toastSuccess("press-deleted", res.message);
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

  const livePageHref = localePath("ar", "/press-conferences");

  return (
    <div className="space-y-5">
      {/* Top Studio Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-navy text-pitch shadow-xs">
              <Mic aria-hidden="true" className="size-4.5" />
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

          <Button
            asChild
            variant="outline"
            className="h-10 gap-1.5 rounded-xl border-slate-200 bg-white px-3.5 text-xs font-extrabold text-navy hover:bg-slate-50"
          >
            <Link href={livePageHref} target="_blank">
              <span>{copy.openLivePage}</span>
              <ExternalLink aria-hidden="true" className="size-3.5 text-action" />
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
            <AdminClubCard
              key={row.team.id}
              row={row}
              gameweekId={board.gameweekId}
              canPublish={canPublish}
              onRequestDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent dir="rtl" className="grid-cols-1 overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{copy.deleteTitle}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? format(copy.deleteBody, {
                    club: clubDisplayName(
                      {
                        name: deleteTarget.team.nameEn,
                        shortName: deleteTarget.team.shortName,
                        nameAr: deleteTarget.team.nameAr,
                      },
                      "ar",
                      dict
                    ),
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
