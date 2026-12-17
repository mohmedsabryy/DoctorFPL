import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  Bot,
  ExternalLink,
  MessageSquare,
  ThumbsDown,
  ThumbsUp,
  Wrench,
} from "lucide-react";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import { cn } from "@/lib/utils";
import { getAdminAskQualitySnapshot } from "@/server/services/ask-threads";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: `${dict.admin.askMonitor.title} — ${dict.admin.metaTitle}`,
  };
}

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ filter?: string }>;
};

export default async function AdminAskMonitorPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    redirect(localePath("ar", "/admin"));
  }

  const sp = await searchParams;
  const filter: "all" | "dislikes" | "helpful" =
    sp.filter === "dislikes" || sp.filter === "helpful" ? sp.filter : "all";

  const snapshot = await getAdminAskQualitySnapshot(filter, 45);
  const copy = getDictionary("ar").admin.askMonitor;

  const filterHref = (next: "all" | "dislikes" | "helpful") =>
    next === "all"
      ? localePath("ar", "/admin/ask")
      : `${localePath("ar", "/admin/ask")}?filter=${next}`;

  return (
    <div className="py-6 sm:py-8">
      <Container className="space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pitch/15 text-pitch">
              <Bot aria-hidden="true" className="size-5" />
            </div>
            <div>
              <h1 className="font-sans text-lg font-extrabold sm:text-xl">
                {copy.title}
              </h1>
              <p className="mt-0.5 text-xs text-white/75">{copy.subtitle}</p>
            </div>
          </div>

          <Link
            href={localePath("ar", "/ask")}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-pitch px-3.5 text-xs font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
          >
            <span>{copy.openLiveAsk}</span>
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </Link>
        </header>

        {/* 4 Compact 7-Day KPI Tiles */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
            <p className="text-micro font-bold text-muted-foreground">
              {copy.totalMessages}
            </p>
            <p dir="ltr" className="mt-1 font-heading text-2xl font-black text-navy tabular-nums">
              {snapshot.totalReplies7d}
            </p>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
            <p className="text-micro font-bold text-muted-foreground">
              {copy.helpfulCount}
            </p>
            <p dir="ltr" className="mt-1 font-heading text-2xl font-black text-pitch-strong tabular-nums">
              {snapshot.helpfulCount7d}
            </p>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
            <p className="text-micro font-bold text-muted-foreground">
              {copy.unhelpfulCount}
            </p>
            <p dir="ltr" className="mt-1 font-heading text-2xl font-black text-destructive tabular-nums">
              {snapshot.unhelpfulCount7d}
            </p>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-4 shadow-2xs">
            <p className="text-micro font-bold text-muted-foreground">
              {copy.satisfactionRate}
            </p>
            <p dir="ltr" className="mt-1 font-heading text-2xl font-black text-navy tabular-nums">
              {snapshot.satisfactionPct !== null
                ? `${snapshot.satisfactionPct}%`
                : "—"}
            </p>
          </div>
        </section>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "all", label: copy.filterAll },
              { id: "dislikes", label: copy.filterDislikes },
              { id: "helpful", label: copy.filterHelpful },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <Link
                key={tab.id}
                href={filterHref(tab.id)}
                className={cn(
                  "inline-flex h-9 items-center rounded-xl px-3.5 text-xs font-extrabold transition-colors",
                  active
                    ? tab.id === "dislikes"
                      ? "bg-destructive text-white"
                      : "bg-navy text-white"
                    : "border border-border bg-white text-foreground hover:bg-muted"
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        {/* Review Queue */}
        <section className="space-y-3">
          <h2 className="text-sm font-extrabold text-navy">
            {filter === "dislikes"
              ? copy.dislikesSectionTitle
              : copy.recentSectionTitle}
          </h2>

          {snapshot.rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-white p-8 text-center text-sm text-muted-foreground">
              {filter === "dislikes" ? copy.dislikesEmpty : copy.recentEmpty}
            </div>
          ) : (
            <div className="space-y-3">
              {snapshot.rows.map((row) => (
                <article
                  key={row.id}
                  className={cn(
                    "space-y-2.5 rounded-2xl border bg-white p-4 shadow-2xs",
                    row.feedbackHelpful === false
                      ? "border-destructive/35"
                      : "border-border/80"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-bold">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.feedbackHelpful === false ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/12 px-2 py-0.5 text-destructive">
                          <ThumbsDown aria-hidden="true" className="size-3" />
                          <span>{copy.unhelpfulCount}</span>
                        </span>
                      ) : row.feedbackHelpful === true ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-pitch-soft px-2 py-0.5 text-pitch-strong">
                          <ThumbsUp aria-hidden="true" className="size-3" />
                          <span>{copy.helpfulCount}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                          <MessageSquare aria-hidden="true" className="size-3" />
                          <span dir="ltr">{row.locale.toUpperCase()}</span>
                        </span>
                      )}

                      {row.fplManagerId ? (
                        <span className="rounded-full bg-navy/8 px-2 py-0.5 text-navy tabular-nums">
                          {copy.fplIdLabel}:{" "}
                          <bdi dir="ltr">#{row.fplManagerId}</bdi>
                        </span>
                      ) : null}
                    </div>

                    <time
                      dir="ltr"
                      className="text-muted-foreground tabular-nums"
                    >
                      {/* i18n-exempt */}
                      {new Date(row.createdAt).toLocaleString(
                        // i18n-exempt
                        "en-GB",
                        {
                          month: "short",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        }
                      )}
                    </time>
                  </div>

                  <div className="rounded-xl bg-canvas p-3">
                    <p className="text-micro font-extrabold text-muted-foreground">
                      {copy.questionLabel}
                    </p>
                    <p className="mt-1 text-sm font-bold text-navy">
                      {row.userQuestion}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-white p-3">
                    <p className="text-micro font-extrabold text-muted-foreground">
                      {copy.replyLabel}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-foreground sm:text-sm">
                      {row.assistantReply}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-micro font-bold">
                    <Wrench
                      aria-hidden="true"
                      className="size-3.5 text-muted-foreground"
                    />
                    <span className="text-muted-foreground">
                      {copy.toolsLabel}:
                    </span>
                    {row.toolsUsed.length > 0 ? (
                      row.toolsUsed.map((tool) => (
                        <code
                          key={tool}
                          dir="ltr"
                          className="rounded-md bg-navy/8 px-1.5 py-0.5 font-mono text-micro text-navy"
                        >
                          {tool}
                        </code>
                      ))
                    ) : (
                      <span className="text-destructive">{copy.noTools}</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </Container>
    </div>
  );
}
