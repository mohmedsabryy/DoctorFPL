import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the unified `/players` Broadcast Header (with dual tool buttons),
 * Single Filter Bar, and Responsive Stats Table across Mobile and Desktop.
 */

const CHIP =
  "h-[var(--fdr-chip-height)] w-[var(--fdr-chip-min-w)] rounded-sm";

export default function PlayersLoading() {
  return (
    <div className="relative min-w-0 w-full max-w-full overflow-x-clip">
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="py-4 md:py-6">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-32 bg-white/20" />
              <Skeleton className="h-6 w-20 rounded-full bg-white/15" />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Skeleton className="h-11 w-full rounded-xl bg-white/15 sm:w-64 lg:w-72" />
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <Skeleton className="h-11 w-full rounded-xl bg-white/20 sm:w-36" />
                <Skeleton className="h-11 w-full rounded-xl bg-white/15 sm:w-36" />
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-5 md:py-7">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
          <Skeleton className="h-10 w-64 rounded-xl" />
          <Skeleton className="h-10 w-32 rounded-xl" />
          <Skeleton className="h-10 w-32 rounded-xl" />
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-card">
          <div className="h-9 bg-navy sm:h-11" />

          {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
            <div
              key={row}
              className="flex h-[var(--players-mobile-row-h)] items-center justify-between gap-3 border-b border-border px-2 last:border-0 sm:h-[var(--players-row-height)] sm:px-4"
            >
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 rounded-full sm:size-8 sm:rounded-lg" />
                <Skeleton className="size-8 rounded-lg sm:size-11 sm:rounded-xl" />
                <div className="space-y-1">
                  <Skeleton className="h-3 w-20 sm:h-3.5 sm:w-28" />
                  <Skeleton className="h-2.5 w-14 sm:h-3 sm:w-20" />
                </div>
              </div>
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-5 w-8 rounded-md" />
              <Skeleton className="h-4 w-6" />
              <Skeleton className="hidden h-4 w-8 md:block" />
              <Skeleton className="hidden h-4 w-10 lg:block" />
              <Skeleton className="hidden h-4 w-12 lg:block" />
              <div className="hidden items-center gap-1 lg:flex">
                {[0, 1, 2].map((chip) => (
                  <Skeleton key={chip} className={CHIP} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Container>
    </div>
  );
}
