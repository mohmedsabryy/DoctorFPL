import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

export default function FdrLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-5">
          <div className="space-y-2">
            <Skeleton className="h-8 w-64 bg-white/15 sm:h-10 sm:w-80" />
            <Skeleton className="h-4 w-52 bg-white/10" />
          </div>
        </Container>
      </section>

      <Container className="space-y-3.5 py-4 md:space-y-4 md:py-6">
        <div className="fdr-toolbar-card rounded-2xl p-3 sm:px-4 sm:py-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <Skeleton className="h-11 w-full rounded-xl lg:w-64" />
            <Skeleton className="h-11 w-full rounded-xl lg:w-72" />
            <Skeleton className="h-11 w-full rounded-xl lg:w-56" />
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <Skeleton className="h-11 w-full rounded-none bg-navy/85" />
          <div className="divide-y divide-border/70">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-2 px-3 py-2.5">
                <Skeleton className="h-7 w-36 shrink-0 rounded-lg sm:w-60" />
                <div className="grid flex-1 grid-cols-5 gap-1.5">
                  {Array.from({ length: 5 }).map((__, colIdx) => (
                    <Skeleton key={colIdx} className="h-8 rounded-sm" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Container>
    </div>
  );
}
