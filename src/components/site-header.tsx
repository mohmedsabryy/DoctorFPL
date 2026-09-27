import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getSession } from "@/lib/session";

/**
 * `minimal` renders the wordmark alone — used on the auth routes, where the
 * account actions would only ever point at the page you are already on.
 *
 * The header is navy on purpose: it is the one piece of chrome on every page,
 * and a white bar over white content made the site read as unbranded. Navy is
 * the structural colour, so the chrome carries it and the content stays light.
 * Both variants share it, so the auth pages do not look like a different site.
 *
 * Focus rings are overridden to white on this surface: the default sky ring
 * does not clear 3:1 against navy (see docs/02d-design-tokens.md §2), and the
 * header is the one place every keyboard user passes through.
 *
 * Every internal link goes through `localePath`, so the header can never emit a
 * locale-less URL. Those still work — the middleware localises them — but each
 * one costs an extra redirect hop.
 */
export async function SiteHeader({
  locale,
  variant = "full",
}: {
  locale: Locale;
  variant?: "full" | "minimal";
}) {
  const minimal = variant === "minimal";
  const session = minimal ? null : await getSession();
  const dictionary = getDictionary(locale);

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-navy">
      <Container className="flex h-[var(--header-height)] items-center justify-between gap-4">
        <Link
          href={localePath(locale, "/")}
          className="flex items-center gap-2 rounded-sm text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
        >
          {/* The mark slot — text-only until the hand-off SVG lands. Drop it at
              public/logo-icon.svg and render it in this link before the
              wordmark; see "Brand mark — hand-off slot" in docs/02d-design-tokens.md. */}
          <span className="font-heading text-xl font-extrabold tracking-tight">
            {dictionary.common.siteName}
          </span>
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          <LanguageSwitcher locale={locale} label={dictionary.common.language} />

          {minimal ? null : session ? (
            <>
              <Link
                href={localePath(locale, "/settings")}
                className="flex items-center gap-2 rounded-md text-white/80 underline-offset-4 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                <UserAvatar
                  image={session.user.image ?? null}
                  name={session.user.name}
                  email={session.user.email}
                  className="bg-white/15"
                />
                <span className="hidden sm:inline">{session.user.name}</span>
              </Link>
              <form action={signOutAction}>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="border-white/30 bg-transparent text-white hover:bg-white/10 hover:text-white focus-visible:ring-white/70 focus-visible:ring-offset-navy"
                >
                  {dictionary.nav.signOut}
                </Button>
              </form>
            </>
          ) : (
            <>
              <Link
                href={localePath(locale, "/signin")}
                className="rounded-sm text-white/90 underline-offset-4 hover:text-white hover:underline focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
              >
                {dictionary.nav.signIn}
              </Link>
              <Button
                asChild
                size="sm"
                className="bg-white text-navy hover:bg-white/90 focus-visible:ring-white/70 focus-visible:ring-offset-navy"
              >
                <Link href={localePath(locale, "/signup")}>
                  {dictionary.nav.signUp}
                </Link>
              </Button>
            </>
          )}
        </nav>
      </Container>
    </header>
  );
}
