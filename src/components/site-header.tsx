import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { getSession } from "@/lib/session";

export async function SiteHeader() {
  const session = await getSession();

  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4">
        <Link
          href="/"
          className="font-heading text-xl font-extrabold tracking-tight text-navy"
        >
          DoctorFPL
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          {session ? (
            <>
              <Link
                href="/settings"
                className="hidden text-muted-foreground underline-offset-4 hover:underline sm:inline"
              >
                {session.user.name}
              </Link>
              <form action={signOutAction}>
                <Button type="submit" variant="outline" size="sm">
                  Sign out
                </Button>
              </form>
            </>
          ) : (
            <>
              <Link
                href="/signin"
                className="text-navy underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
              <Button asChild size="sm">
                <Link href="/signup">Create account</Link>
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
