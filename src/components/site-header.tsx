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
 * Every internal link goes through `localePath`, so the header can never emit a
 * locale-less URL. Those still work — the middleware localises them — but each
 * one costs an extra redirect hop.
 *
 * The language switcher appears in BOTH variants: switching language is useful
 * on a sign-in page too, and it is one small control.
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
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <Container className="flex h-[var(--header-height)] items-center justify-between gap-4">
        <Link
          href={localePath(locale, "/")}
          className="font-heading text-xl font-extrabold tracking-tight text-navy"
        >
          {dictionary.common.siteName}
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          <LanguageSwitcher
            locale={locale}
            label={`${dictionary.common.language}: ${dictionary.common.switchLanguage}`}
            // The label names the locale the switcher will move TO, which is
            // exactly what `switchLanguage` holds in the other dictionary.
            nextLabel={dictionary.common.switchLanguage}
          />

          {minimal ? null : session ? (
            <>
              <Link
                href={localePath(locale, "/settings")}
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
                  {dictionary.nav.signOut}
                </Button>
              </form>
            </>
          ) : (
            <>
              <Link
                href={localePath(locale, "/signin")}
                className="text-navy underline-offset-4 hover:underline"
              >
                {dictionary.nav.signIn}
              </Link>
              <Button asChild size="sm">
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
