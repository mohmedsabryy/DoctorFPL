"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  FilePlus2,
  Flame,
  Newspaper,
  Pencil,
  Pin,
  Search,
  Trash2,
  Zap,
} from "lucide-react";
import { deleteEditorialPostAction } from "@/actions/admin-content";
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
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialCardItem } from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type AdminTypeFilter = "ALL" | "ARTICLE" | "QUICK_POST" | "PRESS_CONFERENCE";

export function AdminPostsTable({
  locale,
  canPublish,
  kpis,
  items,
}: {
  locale: Locale;
  canPublish: boolean;
  kpis: {
    total: number;
    published: number;
    drafts: number;
    totalReactions: number;
  };
  items: EditorialCardItem[];
}) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const copy = dict.admin.dashboard;
  const newsCopy = dict.news;

  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "PUBLISHED" | "DRAFT"
  >("ALL");
  const [kindFilter, setKindFilter] = useState<AdminTypeFilter>("ALL");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<EditorialCardItem | null>(
    null
  );
  const [isDeleting, startDelete] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === "PUBLISHED" && item.status !== "PUBLISHED") {
        return false;
      }
      if (statusFilter === "DRAFT" && item.status === "PUBLISHED") {
        return false;
      }
      if (kindFilter === "QUICK_POST" && item.kind !== "QUICK_POST") {
        return false;
      }
      if (
        kindFilter === "PRESS_CONFERENCE" &&
        item.kind !== "PRESS_CONFERENCE"
      ) {
        return false;
      }
      if (
        kindFilter === "ARTICLE" &&
        item.kind !== "ARTICLE" &&
        item.kind !== "LEAK" &&
        item.kind !== "TIP"
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.titleAr ?? "",
        item.titleEn ?? "",
        item.shortTextAr ?? "",
        item.shortTextEn ?? "",
        item.excerptAr ?? "",
        item.excerptEn ?? "",
        item.slug,
        item.team?.shortName ?? "",
        item.team?.nameEn ?? "",
        item.team?.nameAr ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, statusFilter, kindFilter, search]);

  const resolveDisplayTitle = (item: EditorialCardItem) =>
    locale === "ar"
      ? item.titleAr ||
        item.shortTextAr?.slice(0, 110) ||
        item.excerptAr?.slice(0, 110) ||
        item.titleEn ||
        item.shortTextEn?.slice(0, 110) ||
        item.excerptEn?.slice(0, 110) ||
        item.slug
      : item.titleEn ||
        item.shortTextEn?.slice(0, 110) ||
        item.excerptEn?.slice(0, 110) ||
        item.titleAr ||
        item.shortTextAr?.slice(0, 110) ||
        item.excerptAr?.slice(0, 110) ||
        item.slug;

  const resolveCleanKindLabel = (item: EditorialCardItem) => {
    if (item.kind === "QUICK_POST") return newsCopy.kinds.QUICK_POST;
    if (item.kind === "PRESS_CONFERENCE") {
      return newsCopy.kinds.PRESS_CONFERENCE;
    }
    return newsCopy.kinds.ARTICLE;
  };

  const isItemPublished = (item: EditorialCardItem) =>
    item.status === "PUBLISHED";
  const isQuickPostItem = (item: EditorialCardItem) =>
    item.kind === "QUICK_POST";

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    startDelete(async () => {
      const res = await deleteEditorialPostAction(deleteTarget.id);
      if (!res.ok) {
        toastError("admin-delete-error", res.error);
        return;
      }
      toastSuccess("admin-deleted", res.message);
      setDeleteTarget(null);
      router.refresh();
    });
  };

  const statusTabs: ReadonlyArray<
    readonly ["ALL" | "PUBLISHED" | "DRAFT", string]
  > = [
    ["ALL", copy.filterAllStatuses],
    ["PUBLISHED", copy.filterPublished],
    ["DRAFT", copy.filterDraft],
  ];

  const typeTabs: ReadonlyArray<readonly [AdminTypeFilter, string]> = [
    ["ALL", copy.filterAllKinds],
    ["ARTICLE", newsCopy.kinds.ARTICLE],
    ["QUICK_POST", newsCopy.kinds.QUICK_POST],
    ["PRESS_CONFERENCE", newsCopy.kinds.PRESS_CONFERENCE],
  ];

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="bg-hero-arena rounded-2xl p-4 text-white sm:p-6">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-xl font-extrabold text-white sm:text-3xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-xs text-white/75 sm:text-sm">
              {copy.subtitle}
            </p>
          </div>
          <Button
            asChild
            variant="pitch"
            className="shrink-0 gap-2 rounded-xl font-extrabold"
          >
            <Link href={localePath(locale, "/admin/posts/new")}>
              <FilePlus2 aria-hidden="true" className="size-4" />
              <span>{copy.newPostAction}</span>
            </Link>
          </Button>
        </div>

        {/* 4 Compact KPI Tiles */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:mt-5 sm:grid-cols-4 sm:gap-3">
          <div className="rounded-xl border border-white/12 bg-white/8 px-3.5 py-2.5">
            <p className="text-chip-gw font-semibold text-white/70">
              {copy.kpiTotal}
            </p>
            <p className="mt-0.5 font-heading text-xl font-extrabold tabular-nums text-white">
              {kpis.total}
            </p>
          </div>
          <div className="rounded-xl border border-pitch/30 bg-pitch/12 px-3.5 py-2.5">
            <p className="text-chip-gw font-semibold text-pitch">
              {copy.kpiPublished}
            </p>
            <p className="mt-0.5 font-heading text-xl font-extrabold tabular-nums text-white">
              {kpis.published}
            </p>
          </div>
          <div className="rounded-xl border border-white/12 bg-white/8 px-3.5 py-2.5">
            <p className="text-chip-gw font-semibold text-white/70">
              {copy.kpiDrafts}
            </p>
            <p className="mt-0.5 font-heading text-xl font-extrabold tabular-nums text-white">
              {kpis.drafts}
            </p>
          </div>
          <div className="rounded-xl border border-sky-bright/30 bg-sky-bright/10 px-3.5 py-2.5">
            <p className="text-chip-gw font-semibold text-sky-bright">
              {copy.kpiReactions}
            </p>
            <p className="mt-0.5 font-heading text-xl font-extrabold tabular-nums text-white">
              {kpis.totalReactions}
            </p>
          </div>
        </div>
      </div>

      {/* Clean Streamlined Filters Toolbar (No Leaks / Tips clutter) */}
      <div className="fdr-toolbar-card space-y-2.5 rounded-2xl p-3 lg:flex lg:items-center lg:justify-between lg:gap-3 lg:space-y-0 lg:p-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="fdr-segmented-track grid grid-cols-3 rounded-xl p-1 sm:inline-flex">
            {statusTabs.map(([key, label]) => {
              const active = statusFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-1.5 text-center text-xs font-extrabold transition-all",
                    active
                      ? "fdr-pill-active"
                      : "text-slate-700 hover:text-navy"
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="fdr-segmented-track grid grid-cols-2 gap-1 rounded-xl p-1 sm:inline-flex sm:flex-wrap">
            {typeTabs.map(([key, label]) => {
              const active = kindFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setKindFilter(key)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1.5 text-center text-xs font-extrabold transition-all",
                    active
                      ? "fdr-pill-active-pitch"
                      : "text-slate-700 hover:text-navy"
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={copy.searchPlaceholder}
            className="ps-9"
          />
        </div>
      </div>

      {/* Posts List / Empty State */}
      {filtered.length === 0 ? (
        <div className="news-card-shell rounded-2xl p-10 text-center">
          <h2 className="font-heading text-lg font-extrabold text-navy">
            {copy.emptyTitle}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
            {copy.emptyBody}
          </p>
          <div className="mt-5">
            <Button asChild variant="default" className="gap-2 rounded-xl">
              <Link href={localePath(locale, "/admin/posts/new")}>
                <FilePlus2 aria-hidden="true" className="size-4" />
                <span>{copy.newPostAction}</span>
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Eye-Friendly Post Cards (< md) */}
          <div className="space-y-3 md:hidden">
            {filtered.map((item) => {
              const title = resolveDisplayTitle(item);
              const kindLabel = resolveCleanKindLabel(item);
              const isPublished = isItemPublished(item);
              const isQuick = isQuickPostItem(item);
              const thumbUrl = item.coverImageUrl ?? item.heroImageUrl;
              const editHref = localePath(locale, `/admin/posts/${item.id}`);
              const viewHref = isQuick
                ? `${localePath(locale, "/news")}#${item.slug}`
                : localePath(locale, `/news/${item.slug}`);

              return (
                <div
                  key={item.id}
                  className="news-card-shell space-y-3 rounded-2xl p-3.5"
                >
                  {/* Top Row: Thumbnail + Clear 2-Line Title */}
                  <div className="flex items-start gap-3">
                    {thumbUrl ? (
                      <Link
                        href={editHref}
                        className="size-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={thumbUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      </Link>
                    ) : (
                      <Link
                        href={editHref}
                        className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-navy"
                      >
                        {item.team ? (
                          <TeamBadge
                            code={item.team.code}
                            shortName={item.team.shortName}
                            className="size-8"
                          />
                        ) : isQuick ? (
                          <Zap
                            aria-hidden="true"
                            className="size-5 text-pitch-strong"
                          />
                        ) : (
                          <Newspaper
                            aria-hidden="true"
                            className="size-5 text-slate-500"
                          />
                        )}
                      </Link>
                    )}

                    <div className="min-w-0 flex-1">
                      <Link
                        href={editHref}
                        className="line-clamp-2 text-sm leading-snug font-extrabold text-navy hover:text-action"
                      >
                        {title}
                      </Link>

                      {/* Calm Status & Meta Strip */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-micro font-extrabold",
                            isPublished
                              ? "bg-pitch-soft text-pitch-strong"
                              : "bg-slate-100 text-slate-700"
                          )}
                        >
                          {isPublished
                            ? copy.statusPublished
                            : copy.statusDraft}
                        </span>

                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-micro font-bold text-navy">
                          {kindLabel}
                        </span>

                        {item.gameweekId ? (
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-slate-700">
                            {format(newsCopy.gwBadge, { gw: item.gameweekId })}
                          </span>
                        ) : null}

                        {item.isPinned ? (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-gold-soft px-1.5 py-0.5 text-micro font-extrabold text-gold-strong">
                            <Pin aria-hidden="true" className="size-2.5" />
                            {newsCopy.pinnedBadge}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Middle Meta Line: Languages + Reactions + Timestamp */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/90 px-2.5 py-1.5 text-micro text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-extrabold",
                          item.hasAr
                            ? "bg-navy text-white"
                            : "bg-slate-200/70 text-slate-500"
                        )}
                      >
                        {copy.langArBadge}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-extrabold",
                          item.hasEn
                            ? "bg-sky-soft text-sky-strong"
                            : "bg-slate-200/70 text-slate-500"
                        )}
                      >
                        {copy.langEnBadge}
                      </span>
                      <span className="ms-1 inline-flex items-center gap-0.5 font-extrabold tabular-nums text-navy">
                        <Flame
                          aria-hidden="true"
                          className="size-3 text-gold-strong"
                        />
                        {item.reactions.total}
                      </span>
                    </div>

                    <LocalTime
                      iso={item.updatedAt}
                      locale={locale}
                      variant="editorialDateTime"
                      className="font-semibold text-slate-500"
                    />
                  </div>

                  {/* Bottom Clear Action Buttons */}
                  <div className="flex items-center gap-2">
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-8.5 flex-1 gap-1.5 rounded-xl text-xs font-extrabold text-navy"
                    >
                      <Link href={editHref}>
                        <Pencil aria-hidden="true" className="size-3.5" />
                        <span>{copy.editAction}</span>
                      </Link>
                    </Button>

                    {isPublished ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8.5 gap-1 rounded-xl px-3 text-xs font-bold text-action"
                      >
                        <Link href={viewHref} target="_blank">
                          <ExternalLink
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          <span>{copy.viewAction}</span>
                        </Link>
                      </Button>
                    ) : null}

                    {canPublish ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={copy.deleteAction}
                        onClick={() => setDeleteTarget(item)}
                        className="h-8.5 rounded-xl border border-danger/20 bg-danger/5 px-2.5 text-danger hover:bg-danger hover:text-white"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Clean Spacious Table (md+) */}
          <div className="news-card-shell hidden overflow-hidden rounded-2xl md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-700">
                    <th className="px-4 py-3 text-start">{copy.colPost}</th>
                    <th className="px-3 py-3 text-start">{copy.colType}</th>
                    <th className="px-3 py-3 text-start">{copy.colStatus}</th>
                    <th className="px-3 py-3 text-center">{copy.colLangs}</th>
                    <th className="px-3 py-3 text-center">
                      {copy.colReactions}
                    </th>
                    <th className="px-3 py-3 text-start">{copy.colUpdated}</th>
                    <th className="px-4 py-3 text-end">{copy.colActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {filtered.map((item) => {
                    const title = resolveDisplayTitle(item);
                    const kindLabel = resolveCleanKindLabel(item);
                    const isPublished = isItemPublished(item);
                    const isQuick = isQuickPostItem(item);
                    const thumbUrl = item.coverImageUrl ?? item.heroImageUrl;
                    const editHref = localePath(
                      locale,
                      `/admin/posts/${item.id}`
                    );
                    const viewHref = isQuick
                      ? `${localePath(locale, "/news")}#${item.slug}`
                      : localePath(locale, `/news/${item.slug}`);
                    return (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-slate-50/75"
                      >
                        <td className="max-w-md px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            {thumbUrl ? (
                              <Link
                                href={editHref}
                                className="size-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={thumbUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              </Link>
                            ) : item.team ? (
                              <TeamBadge
                                code={item.team.code}
                                shortName={item.team.shortName}
                                className="size-8 shrink-0"
                              />
                            ) : null}

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.isPinned ? (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-gold-soft px-1.5 py-0.5 text-micro font-extrabold text-gold-strong">
                                    <Pin
                                      aria-hidden="true"
                                      className="size-3"
                                    />
                                    {newsCopy.pinnedBadge}
                                  </span>
                                ) : null}
                                {item.showFullInFeed && !isQuick ? (
                                  <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 text-micro font-extrabold text-pitch-strong">
                                    {copy.fullFeedBadge}
                                  </span>
                                ) : null}
                                {item.gameweekId ? (
                                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-slate-700">
                                    {format(newsCopy.gwBadge, {
                                      gw: item.gameweekId,
                                    })}
                                  </span>
                                ) : null}
                              </div>
                              <Link
                                href={editHref}
                                className="mt-0.5 line-clamp-2 font-bold text-navy hover:text-action"
                              >
                                {title}
                              </Link>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-navy">
                            {kindLabel}
                          </span>
                        </td>

                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full px-2.5 py-0.5 text-chip-gw font-extrabold",
                              isPublished
                                ? "bg-pitch-soft text-pitch-strong"
                                : "bg-slate-100 text-slate-700"
                            )}
                          >
                            {isPublished
                              ? copy.statusPublished
                              : copy.statusDraft}
                          </span>
                        </td>

                        <td className="px-3 py-3.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <span
                              className={cn(
                                "rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold",
                                item.hasAr
                                  ? "bg-navy text-white"
                                  : "bg-slate-100 text-slate-500"
                              )}
                            >
                              {copy.langArBadge}
                            </span>
                            <span
                              className={cn(
                                "rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold",
                                item.hasEn
                                  ? "bg-sky-soft text-sky-strong"
                                  : "bg-slate-100 text-slate-500"
                              )}
                            >
                              {copy.langEnBadge}
                            </span>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 text-center whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-bold tabular-nums text-navy">
                            <Flame
                              aria-hidden="true"
                              className="size-3.5 text-gold-strong"
                            />
                            {item.reactions.total}
                          </span>
                        </td>

                        <td className="px-3 py-3.5 text-xs whitespace-nowrap text-muted-foreground">
                          <LocalTime
                            iso={item.updatedAt}
                            locale={locale}
                            variant="editorialDateTime"
                          />
                        </td>

                        <td className="px-4 py-3.5 text-end whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                            >
                              <Link href={editHref}>
                                <Pencil
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                <span>{copy.editAction}</span>
                              </Link>
                            </Button>

                            {isPublished ? (
                              <Button
                                asChild
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 rounded-lg px-2 text-xs text-action"
                              >
                                <Link href={viewHref} target="_blank">
                                  <ExternalLink
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                  <span>{copy.viewAction}</span>
                                </Link>
                              </Button>
                            ) : null}

                            {canPublish ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-label={copy.deleteAction}
                                onClick={() => setDeleteTarget(item)}
                                className="h-8 rounded-lg px-2 text-danger hover:bg-danger/10 hover:text-danger"
                              >
                                <Trash2
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="grid-cols-1 overflow-x-hidden sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{copy.deleteConfirmTitle}</DialogTitle>
            <DialogDescription>
              {format(copy.deleteConfirmBody, {
                title: deleteTarget ? resolveDisplayTitle(deleteTarget) : "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
            >
              {dict.common.cancel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {copy.deleteConfirmButton}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
