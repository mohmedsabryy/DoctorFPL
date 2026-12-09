import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Zero-CLS Broadcast Loading Skeleton matching the exact geometry of `/live`
 * across Mobile (< lg) and Desktop (lg+). Used by both `live/loading.tsx`
 * (instant client-side route transitions) and `<Suspense>` in `live/page.tsx`
 * (Next.js 15 streaming SSR).
 */
export function LivePageSkeleton() {
  return (
    <div aria-busy="true">
      {/* Executive Broadcast Hero Bar Skeleton */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-2.5 md:py-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
            <div className="flex items-center justify-between gap-2 lg:contents">
              <div className="flex items-center gap-2 lg:order-1">
                <Skeleton className="h-7 w-36 rounded-lg bg-white/15 sm:h-8 sm:w-44" />
                <Skeleton className="h-5 w-14 rounded-full bg-white/12" />
              </div>
              <div className="flex items-center gap-1.5 lg:order-3">
                <Skeleton className="h-8 w-20 rounded-xl bg-white/15 sm:w-28" />
                <Skeleton className="size-8 rounded-xl bg-white/15 sm:w-24" />
              </div>
            </div>
            <Skeleton className="h-11 w-full rounded-xl bg-white/10 lg:order-2 lg:h-9 lg:w-96 lg:rounded-full" />
          </div>
        </Container>
      </section>

      {/* Zone 1: Verdict Strip + Scoreboard (8) + Desktop Rank Targets (4) */}
      <Container className="pt-3 pb-2.5 lg:pt-3.5 lg:pb-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-stretch lg:gap-4">
          <div className="flex flex-col gap-3 lg:col-span-8">
            <Skeleton className="h-24 w-full rounded-2xl bg-slate-200/80" />
            <Skeleton className="h-44 w-full rounded-2xl bg-navy/90 sm:h-48" />
          </div>
          <div className="hidden lg:col-span-4 lg:flex">
            <Skeleton className="h-full min-h-72 w-full rounded-2xl bg-navy/90" />
          </div>
        </div>
      </Container>

      {/* Zone 2: Centered 4-Tab Broadcast Pill Dock */}
      <div className="border-b border-slate-200/70 bg-white/95 py-1.5 sm:py-2">
        <Container className="px-2.5 sm:px-6">
          <Skeleton className="h-12 w-full rounded-2xl bg-slate-200/75 lg:mx-auto lg:max-w-2xl" />
        </Container>
      </div>

      {/* Zone 3: Tab 1 Asymmetric 7+5 Grid */}
      <Container className="py-3.5 md:py-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
          <div className="space-y-4 lg:col-span-7">
            <Skeleton className="h-10 w-full rounded-2xl bg-slate-200/75" />
            <Skeleton className="h-96 w-full rounded-2xl bg-slate-200/80 sm:h-120" />
          </div>
          <div className="space-y-4 lg:col-span-5">
            <Skeleton className="h-56 w-full rounded-2xl bg-slate-200/75" />
            <Skeleton className="h-44 w-full rounded-2xl bg-slate-200/75" />
          </div>
        </div>
      </Container>
    </div>
  );
}
