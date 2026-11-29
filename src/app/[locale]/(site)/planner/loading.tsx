import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

export default function PlannerLoading() {
  return (
    <div className="pb-8">
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="flex flex-wrap items-center justify-between gap-3 py-4 md:py-5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-40 bg-white/15" />
            <Skeleton className="h-6 w-24 rounded-full bg-white/12" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-36 rounded-xl bg-white/12" />
            <Skeleton className="h-9 w-28 rounded-xl bg-white/12" />
          </div>
        </Container>
      </section>

      <Container className="mt-5 space-y-5">
        <Skeleton className="h-36 w-full rounded-2xl" />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Skeleton className="h-144 w-full rounded-2xl lg:col-span-7" />
          <Skeleton className="hidden h-144 w-full rounded-2xl lg:col-span-5 lg:block" />
        </div>
      </Container>
    </div>
  );
}
