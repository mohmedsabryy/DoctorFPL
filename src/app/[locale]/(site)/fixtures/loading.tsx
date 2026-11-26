import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the clean Match Center header banner and day-grouped fixture cards
 * so initial navigation causes zero layout shift.
 */
export default function FixturesLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="py-4 md:py-6">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-9 w-44 bg-white/20" />
              <Skeleton className="h-4 w-52 bg-white/12" />
            </div>

            <div className="gw-switcher-shell flex w-full items-center justify-between gap-1.5 rounded-2xl p-1 sm:w-auto">
              <Skeleton className="h-11 w-14 rounded-xl bg-white/12 sm:w-20" />
              <Skeleton className="h-11 flex-1 rounded-xl bg-white/18 sm:w-40 sm:flex-initial" />
              <Skeleton className="h-11 w-14 rounded-xl bg-white/12 sm:w-20" />
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-5 md:py-8">
        <div className="flex flex-col gap-6">
          {[0, 1].map((group) => (
            <div
              key={group}
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
            >
              <Skeleton className="h-12 w-full rounded-none bg-navy/90" />
              <div className="flex flex-col divide-y divide-border">
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-3 px-3.5 py-4 md:px-6"
                  >
                    <Skeleton className="ms-auto h-6 w-24 sm:w-36" />
                    <Skeleton className="h-9 w-20 rounded-xl" />
                    <Skeleton className="h-6 w-24 sm:w-36" />
                    <Skeleton className="size-9 rounded-xl" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Container>
    </div>
  );
}
