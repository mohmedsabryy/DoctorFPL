import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mirrors the Matchday Broadcast Center layout — dark navy hero header and
 * grouped fixture cards — so content arrival causes zero layout shift.
 */
export default function FixturesLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="py-7 md:py-9">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-xl bg-white/15" />
                <Skeleton className="h-9 w-36 bg-white/20" />
                <Skeleton className="h-7 w-24 rounded-full bg-white/15" />
              </div>
              <Skeleton className="h-4 w-80 max-w-full bg-white/15" />
              <Skeleton className="h-8 w-56 rounded-lg bg-white/10" />
            </div>

            <div className="flex items-center gap-2">
              <Skeleton className="h-11 w-24 rounded-lg bg-white/15" />
              <Skeleton className="h-11 w-28 rounded-lg bg-white/20" />
              <Skeleton className="h-11 w-24 rounded-lg bg-white/15" />
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-6 md:py-8">
        <div className="flex flex-col gap-6">
          {[0, 1].map((group) => (
            <div key={group}>
              <Skeleton className="h-10 w-full rounded-t-lg rounded-b-none" />
              <div className="flex flex-col divide-y divide-border rounded-b-lg border border-t-0 border-border bg-card">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-center justify-between p-4">
                    <Skeleton className="h-6 flex-1" />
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
