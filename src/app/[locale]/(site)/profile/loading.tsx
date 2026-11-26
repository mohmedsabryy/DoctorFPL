import { Container } from "@/components/container";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loading surface for /profile, mirroring the Broadcast Stadium banner and
 * full-width 7+5 grid so content arrival causes zero layout shift.
 */
export default function ProfileLoading() {
  return (
    <div>
      <section className="bg-hero-arena border-b border-white/10">
        <Container className="py-4 md:py-6">
          <Skeleton className="h-9 w-44 bg-white/20" />
        </Container>
      </section>

      <Container className="py-5 md:py-8">
        <div className="flex flex-col gap-5 md:gap-6 lg:grid lg:grid-cols-12 lg:items-start">
          <div className="contents lg:col-span-7 lg:flex lg:flex-col lg:gap-6">
            <div className="order-1 overflow-hidden rounded-2xl border border-slate-300/80 bg-card shadow-xs lg:order-none">
              <div className="bg-passport-header px-4 py-4 md:px-6 md:py-6">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-5 w-32 bg-white/15" />
                  <Skeleton className="h-6 w-36 rounded-full bg-white/15" />
                </div>
                <Skeleton className="mt-4 h-8 w-52 bg-white/20" />
                <Skeleton className="mt-2 h-4 w-36 bg-white/15" />
              </div>
              <div className="grid grid-cols-2 gap-px bg-border md:grid-cols-4">
                {[0, 1, 2, 3].map((cell) => (
                  <div key={cell} className="bg-card p-3.5 md:p-4">
                    <Skeleton className="h-3.5 w-20" />
                    <Skeleton className="mt-2 h-7 w-16" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-border bg-slate-50/75 px-3.5 py-3 md:grid-cols-4 md:gap-2.5 md:p-4">
                {[0, 1, 2, 3].map((chip) => (
                  <Skeleton
                    key={chip}
                    className="h-12 w-full rounded-xl md:h-20"
                  />
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-border bg-slate-50/60 px-4 py-3">
                <Skeleton className="h-9 w-40" />
                <Skeleton className="h-9 w-24" />
              </div>
            </div>

            <div className="profile-surface order-3 rounded-2xl p-4 md:p-6 lg:order-none">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="mt-4 h-20 w-full rounded-xl" />
              <Skeleton className="mt-4 h-44 w-full rounded-xl" />
            </div>
          </div>

          <div className="contents lg:col-span-5 lg:flex lg:flex-col lg:gap-6">
            <div className="profile-surface order-2 rounded-2xl p-4 md:p-6 lg:order-none">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="mt-4 h-24 w-full rounded-xl" />
            </div>
            {[4, 5, 6].map((orderNum) => (
              <div
                key={orderNum}
                className={`profile-surface rounded-2xl p-4 md:p-6 lg:order-none ${
                  orderNum === 4
                    ? "order-4"
                    : orderNum === 5
                      ? "order-5"
                      : "order-6"
                }`}
              >
                <Skeleton className="h-5 w-36" />
                <Skeleton className="mt-4 h-20 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      </Container>
    </div>
  );
}
