import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loading surface for /settings, which is the only route doing real database
 * work (session, accounts, profile) so navigating to it can genuinely take a
 * moment. The placeholder mirrors the real card layout on purpose - a skeleton
 * that does not match the content it replaces just moves the layout shift
 * rather than removing it.
 */
export default function SettingsLoading() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-12">
      <Skeleton className="h-9 w-40" />

      <div className="mt-8 flex flex-col gap-6">
        {[0, 1, 2].map((card) => (
          <div
            key={card}
            className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8"
          >
            <Skeleton className="h-6 w-32" />
            <Skeleton className="mt-3 h-4 w-full max-w-md" />
            <Skeleton className="mt-6 h-11 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
