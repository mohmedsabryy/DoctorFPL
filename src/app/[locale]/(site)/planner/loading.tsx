import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

export default function PlannerLoading() {
  return (
    <div className="pb-8">
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="flex items-center justify-between gap-2 py-2.5 md:py-3.5">
          <Skeleton className="h-7 w-28 bg-white/15 sm:w-36" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-9 w-32 rounded-xl bg-white/12" />
            <Skeleton className="size-9 rounded-xl bg-white/12" />
            <Skeleton className="size-9 rounded-xl bg-white/12" />
          </div>
        </Container>
      </section>

      <Container className="mt-2.5 space-y-2.5 md:mt-4 md:space-y-4">
        <Skeleton className="h-28 w-full rounded-2xl" />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
          <Skeleton className="h-128 w-full rounded-2xl lg:col-span-7" />
          <Skeleton className="hidden h-128 w-full rounded-2xl lg:col-span-5 lg:block" />
        </div>
      </Container>
    </div>
  );
}
