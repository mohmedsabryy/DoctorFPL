"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ExternalLink,
  FilePlus2,
  Flame,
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
import {
  EDITORIAL_KINDS,
  type EditorialCardItem,
  type EditorialKind,
} from "@/lib/content-types";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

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

  const [statusFilter, setStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">(
    "ALL"
  );
  const [kindFilter, setKindFilter] = useState<"ALL" | EditorialKind>("ALL");
  const [search, setSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<EditorialCardItem | null>(null);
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
      if (kindFilter !== "ALL" && item.kind !== kindFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.titleAr ?? "",
        item.titleEn ?? "",
        item.shortTextAr ?? "",
        item.shortTextEn ?? "",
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
        item.shortTextAr?.slice(0, 75) ||
        item.titleEn ||
        item.shortTextEn?.slice(0, 75) ||
        item.slug
      : item.titleEn ||
        item.shortTextEn?.slice(0, 75) ||
        item.titleAr ||
        item.shortTextAr?.slice(0, 75) ||
        item.slug;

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
  const allKindsActive = kindFilter === "ALL";
  const selectAllKinds = () => setKindFilter("ALL");

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="bg-hero-arena rounded-2xl p-5 text-white md:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-extrabold text-white md:text-3xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-sm text-white/75">{copy.subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              className="shrink-0 gap-1.5 rounded-xl border-white/25 bg-white/10 font-extrabold text-white hover:bg-white/18 hover:text-white"
            >
              <Link href={localePath(locale, "/admin/quick-posts")}>
                <Zap aria-hidden="true" className="size-4 text-pitch" />
                <span>{dict.admin.navQuickPosts}</span>
              </Link>
            </Button>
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
        </div>

        {/* 4 Compact KPI Tiles */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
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

      {/* Filters Toolbar */}
      <div className="fdr-toolbar-card flex flex-col gap-3 rounded-2xl p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="fdr-segmented-track inline-flex rounded-xl p-1">
            {statusTabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                  statusFilter === key
                    ? "fdr-pill-active"
                    : "text-slate-700 hover:text-navy"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="fdr-segmented-track inline-flex flex-wrap rounded-xl p-1">
            <button
              type="button"
              onClick={selectAllKinds}
              className={cn(
                "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all",
                allKindsActive
                  ? "fdr-pill-active-pitch"
                  : "text-slate-700 hover:text-navy"
              )}
            >
              {copy.filterAllKinds}
            </button>
            {EDITORIAL_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={cn(
                  "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all",
                  kindFilter === kind
                    ? "fdr-pill-active-pitch"
                    : "text-slate-700 hover:text-navy"
                )}
              >
                {newsCopy.kinds[kind]}
              </button>
            ))}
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

      {/* Posts Table / Empty State */}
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
        <div className="news-card-shell overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-700">
                  <th className="px-4 py-3 text-start">{copy.colPost}</th>
                  <th className="px-3 py-3 text-start">{copy.colType}</th>
                  <th className="px-3 py-3 text-start">{copy.colStatus}</th>
                  <th className="px-3 py-3 text-center">{copy.colLangs}</th>
                  <th className="px-3 py-3 text-center">{copy.colReactions}</th>
                  <th className="px-3 py-3 text-start">{copy.colUpdated}</th>
                  <th className="px-4 py-3 text-end">{copy.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {filtered.map((item) => {
                  const title = resolveDisplayTitle(item);
                  const isPublished = isItemPublished(item);
                  const isQuick = isQuickPostItem(item);
                  const editHref = isQuick
                    ? `${localePath(locale, "/admin/quick-posts")}?edit=${item.id}`
                    : localePath(locale, `/admin/posts/${item.id}`);
                  const viewHref = isQuick
                    ? `${localePath(locale, "/news")}#${item.slug}`
                    : localePath(locale, `/news/${item.slug}`);
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/75"
                    >
                      <td className="max-w-md px-4 py-3.5">
                        <div className="flex items-start gap-2.5">
                          {item.team ? (
                            <TeamBadge
                              code={item.team.code}
                              shortName={item.team.shortName}
                              className="mt-0.5 size-6.5 shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.isPinned ? (
                                <span className="inline-flex items-center gap-0.5 rounded-md bg-gold-soft px-1.5 py-0.5 text-chip-gw font-extrabold text-gold-strong">
                                  <Pin aria-hidden="true" className="size-3" />
                                  {newsCopy.pinnedBadge}
                                </span>
                              ) : null}
                              {item.showFullInFeed && !isQuick ? (
                                <span className="rounded-md bg-pitch-soft px-1.5 py-0.5 text-chip-gw font-extrabold text-pitch-strong">
                                  {copy.fullFeedBadge}
                                </span>
                              ) : null}
                              {item.gameweekId ? (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-chip-gw font-bold text-slate-700">
                                  {format(newsCopy.gwBadge, {
                                    gw: item.gameweekId,
                                  })}
                                </span>
                              ) : null}
                            </div>
                            <Link
                              href={editHref}
                              className="mt-0.5 line-clamp-1 font-bold text-navy hover:text-action"
                            >
                              {title}
                            </Link>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-navy">
                          {newsCopy.kinds[item.kind]}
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
                          {isPublished ? copy.statusPublished : copy.statusDraft}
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

                      <td className="px-3 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        <LocalTime
                          iso={item.updatedAt}
                          locale={locale}
                          variant="datetime"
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
                              <Pencil aria-hidden="true" className="size-3.5" />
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
                              <Trash2 aria-hidden="true" className="size-3.5" />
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
