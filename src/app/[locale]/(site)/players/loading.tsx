import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the players shell and both list layouts: eight ledger rows on
 * desktop, four cards on mobile. The real header title is the only thing that
 * would be worth keeping, but loading.tsx receives no params; the skeleton
 * keeps the same block size so the swap does not move the page.
 */

const TABLE_GRID =
  "grid-cols-[27%_11%_6%_9%_7%_10%_9%_21%]";

const CHIP =
  "h-[var(--fdr-chip-height)] w-12 rounded-full";

export default function PlayersLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="py-7 md:py-9">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-xl bg-white/15" />
                <Skeleton className="h-9 w-36 bg-white/20" />
              </div>
              <Skeleton className="h-4 w-80 max-w-full bg-white/15" />
            </div>
            <Skeleton className="h-11 w-full rounded-lg bg-white/15 lg:w-[var(--players-search-width)]" />
          </div>
        </Container>
      </section>

      <Container className="py-6 md:py-8">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {[0, 1, 2, 3, 4].map((preset) => (
                <Skeleton key={preset} className="h-11 w-20 rounded-lg" />
              ))}
            </div>
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-36" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-11 w-64 rounded-lg" />
            <Skeleton className="h-11 w-40 rounded-lg" />
          </div>
        </div>

      <div className="mt-4 hidden border-y border-border bg-card lg:block">
        <div
          className={`grid h-10 ${TABLE_GRID} items-center border-b border-border px-4`}
        >
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-10" />
          <Skeleton className="mx-auto h-3 w-6" />
          <Skeleton className="ms-auto h-3 w-10" />
          <Skeleton className="ms-auto h-3 w-8" />
          <Skeleton className="ms-auto h-3 w-12" />
          <Skeleton className="ms-auto h-3 w-10" />
          <Skeleton className="h-3 w-16" />
        </div>

        {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
          <div
            key={row}
            className={`grid h-[var(--players-row-height)] ${TABLE_GRID} items-center border-b border-border px-4 last:border-0`}
          >
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-2.5 w-20" />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Skeleton className="size-5 shrink-0 rounded-full" />
              <Skeleton className="h-3 w-9" />
            </div>

            <Skeleton className="mx-auto h-3 w-6" />
            <Skeleton className="ms-auto h-3 w-10" />
            <Skeleton className="ms-auto h-3 w-8" />
            <Skeleton className="ms-auto h-3 w-12" />
            <Skeleton className="ms-auto h-3 w-10" />

            <div className="flex items-center gap-1">
              {[0, 1, 2].map((chip) => (
                <Skeleton key={chip} className={CHIP} />
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:hidden">
        {[0, 1, 2, 3].map((card) => (
          <div
            key={card}
            className="rounded-xl border border-border bg-card p-3"
          >
            <div className="flex items-start gap-3">
              <Skeleton className="size-14 shrink-0 rounded-md" />

              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-20" />
              </div>

              <Skeleton className="h-7 w-12 shrink-0" />
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2">
              {[0, 1, 2].map((stat) => (
                <div key={stat} className="flex flex-col gap-1">
                  <Skeleton className="h-4 w-14" />
                  <Skeleton className="h-2.5 w-10" />
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <Skeleton className="h-3 w-12" />
              {[0, 1, 2].map((chip) => (
                <Skeleton key={chip} className={CHIP} />
              ))}
            </div>
          </div>
        ))}
      </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-3 w-36" />
          <div className="flex items-center gap-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
          </div>
        </div>
      </Container>
    </div>
  );
}
