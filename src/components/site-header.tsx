import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import { Container } from "@/components/container";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { getSession } from "@/lib/session";

/**
 * `minimal` renders the wordmark alone — used on the auth routes, where the
 * account actions would only ever point at the page you are already on.
 */
export async function SiteHeader({
  variant = "full",
}: {
  variant?: "full" | "minimal";
}) {
  const minimal = variant === "minimal";
  const session = minimal ? null : await getSession();

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <Container className="flex h-[var(--header-height)] items-center justify-between gap-4">
        <Link
          href="/"
          className="font-heading text-xl font-extrabold tracking-tight text-navy"
        >
          DoctorFPL
        </Link>

        {minimal ? null : (
          <nav className="flex items-center gap-3 text-sm">
            {session ? (
              <>
                <Link
                  href="/settings"
                  className="flex items-center gap-2 text-muted-foreground underline-offset-4 hover:underline"
                >
                  <UserAvatar
                    image={session.user.image ?? null}
                    name={session.user.name}
                    email={session.user.email}
                  />
                  <span className="hidden sm:inline">{session.user.name}</span>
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
        )}
      </Container>
    </header>
  );
}
