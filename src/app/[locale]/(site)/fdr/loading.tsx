import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

export default function FdrLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-3.5 md:py-5">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-8 w-56 bg-white/15 sm:h-10 sm:w-80" />
            <Skeleton className="h-9 w-24 rounded-xl bg-white/10 sm:w-32" />
          </div>
        </Container>
      </section>

      <Container className="space-y-3.5 py-4 md:space-y-4 md:py-6">
        <div className="fdr-toolbar-card rounded-2xl p-3 sm:px-4 sm:py-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <Skeleton className="h-11 w-full rounded-xl lg:w-56" />
            <Skeleton className="h-11 w-full rounded-xl lg:w-36" />
            <Skeleton className="h-11 w-full rounded-xl lg:w-64" />
            <Skeleton className="h-11 w-full rounded-xl lg:w-52" />
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <Skeleton className="h-11 w-full rounded-none bg-navy/85" />
          <div className="divide-y divide-border/70">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-2 px-3 py-2.5">
                <Skeleton className="h-7 w-24 shrink-0 rounded-lg sm:w-32" />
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
