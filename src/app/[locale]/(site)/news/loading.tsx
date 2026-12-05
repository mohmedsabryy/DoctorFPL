import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

export default function NewsLoading() {
  return (
    <div className="space-y-6">
      <div className="bg-hero-arena py-6">
        <Container>
          <Skeleton className="h-8 w-56 bg-white/15" />
          <Skeleton className="mt-2 h-4 w-80 max-w-full bg-white/10" />
        </Container>
      </div>

      <Container className="space-y-6 pb-10">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </Container>
    </div>
  );
}
