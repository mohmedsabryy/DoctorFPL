"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NavLinks } from "@/components/nav-links";
import { SignOutButton } from "@/components/sign-out-button";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

/**
 * Mobile navigation — a hamburger and a drawer.
 *
 * Below `lg` the header cannot hold the wordmark, the section links, the
 * switcher and the account actions without squeezing (Arabic's "تسجيل الدخول"
 * wrapped to two lines at 375px and the Create account button was clipped;
 * four Arabic section links do the same at 768px). The drawer moves everything
 * that is not navigation-essential off the bar: section links, account actions
 * and the language list live here, while the bar keeps the wordmark and the
 * controls that must stay one tap away.
 *
 * The drawer slides in from the inline-START — left in English, right in
 * Arabic, the same edge as its hamburger — which is why the enter and exit
 * animations live in globals.css as direction-aware keyframes rather than a
 * physical slide utility. Both directions share one duration and easing, so
 * the motion reads as the same gesture mirrored. Tap-outside and Escape close
 * it: both are Radix Dialog behaviours, not re-implemented here. The panel is
 * `lg:hidden`, so it can never surface over the desktop header.
 *
 * Every row is at least 44px tall — the mobile touch minimum from
 * docs/02e-responsive-patterns.md.
 */
export function MobileNav({
  user,
}: {
  user: { name: string; email: string; image: string | null } | null;
}) {
  const [open, setOpen] = useState(false);

  // Same pathname read as the other client chrome: no server parent passes the
  // locale down, and the dictionary is plain data.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);
  const copy = dictionary.nav;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          data-slot="mobile-nav-trigger"
          aria-label={copy.menu}
          className="flex size-11 items-center justify-center rounded-md text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none lg:hidden"
        >
          <Menu aria-hidden="true" className="size-6" />
        </button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          data-slot="mobile-nav-overlay"
          className="fixed inset-0 z-50 bg-black/50 duration-[250ms] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 lg:hidden"
        />
        <DialogPrimitive.Content
          data-slot="mobile-nav-panel"
          aria-describedby={undefined}
          className="fixed inset-y-0 start-0 z-50 flex h-full w-80 max-w-[85vw] flex-col gap-6 bg-card p-5 shadow-lg outline-none lg:hidden"
        >
          <div className="flex items-center justify-between gap-3">
            <DialogPrimitive.Title className="flex items-center gap-2">
              <DoctorFplLogoMark className="size-7 shrink-0" />
              <DoctorFplWordmark tone="dark" />
              <span className="sr-only">{copy.menu}</span>
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                aria-label={dictionary.common.close}
                className="flex size-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-6" />
              </button>
            </DialogPrimitive.Close>
          </div>

          <nav className="border-t border-border pt-4">
            <NavLinks variant="drawer" onNavigate={() => setOpen(false)} />
          </nav>

          {user ? (
            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <Link
                href={localePath(locale, "/profile")}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center gap-3 rounded-md px-2 text-sm font-medium text-navy transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <UserAvatar
                  image={user.image}
                  name={user.name}
                  email={user.email}
                  className="bg-navy"
                />
                <span className="min-w-0 flex-1 truncate">{user.name}</span>
              </Link>
              <SignOutButton
                title={copy.signOutConfirmTitle}
                cancelLabel={dictionary.common.cancel}
                confirmLabel={copy.signOut}
                triggerClassName="h-11 w-full justify-start border-border bg-transparent text-navy hover:bg-accent hover:text-navy focus-visible:ring-ring/50 focus-visible:ring-offset-0"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <Button
                asChild
                variant="outline"
                size="lg"
                className="h-11 w-full"
              >
                <Link
                  href={localePath(locale, "/signin")}
                  onClick={() => setOpen(false)}
                >
                  {copy.signIn}
                </Link>
              </Button>
              <Button asChild variant="pitch" size="lg" className="h-11 w-full">
                <Link
                  href={localePath(locale, "/signup")}
                  onClick={() => setOpen(false)}
                >
                  {copy.signUp}
                </Link>
              </Button>
            </div>
          )}

          <div className="border-t border-border pt-4">
            <LanguageSwitcher
              locale={locale}
              label={dictionary.common.language}
              variant="menu"
              onNavigate={() => setOpen(false)}
            />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
