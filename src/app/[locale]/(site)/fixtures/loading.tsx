import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the fixture page's real layout — heading, gameweek line, grouped
 * fixture cards — so the swap to content does not move anything.
 */
export default function FixturesLoading() {
  return (
    <Container className="py-8 md:py-10">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="mt-3 h-4 w-80" />

      <div className="mt-8 flex flex-col gap-6">
        {[0, 1].map((group) => (
          <div key={group} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-32" />
            <div className="flex flex-col gap-2">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-20 w-full" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Container>
  );
}
