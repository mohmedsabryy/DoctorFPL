import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getSession } from "@/lib/session";

export const metadata = {
  title: "DoctorFPL",
};

/**
 * Placeholder home page. Deliberately not designed beyond consistency: there is
 * no FPL data yet (Phase 1 builds the pipeline), so anything richer would be an
 * invented surface. In particular the fixture-difficulty preview is NOT used
 * here — its data is a frozen snapshot, and the landing page is the worst
 * possible place to show stale fixtures.
 *
 * Phase 2 replaces this with Fixtures of the Gameweek.
 */
export default async function HomePage() {
  const session = await getSession();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-12">
      <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
        DoctorFPL
      </h1>

      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        Premier League Fantasy statistics, fixtures, transfers, leaks, expert
        picks and a team planner — in English and Arabic.
      </p>

      {session ? null : (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button
            asChild
            size="lg"
            className="h-12 px-6 font-semibold shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 active:shadow-sm motion-reduce:hover:translate-y-0"
          >
            <Link href="/signup">Create an account</Link>
          </Button>
          <Link
            href="/signin"
            className="text-sm font-medium text-sky-strong underline underline-offset-4"
          >
            Sign in
          </Link>
        </div>
      )}
    </div>
  );
}
