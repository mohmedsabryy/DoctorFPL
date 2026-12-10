"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { SignOutConfirmContent } from "@/components/sign-out-button";
import { UserAvatar } from "@/components/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog } from "@/components/ui/dialog";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Header Account Menu (used on both Desktop and signed-in Mobile top bar).
 *
 * - Compact avatar + chevron on mobile (`< sm`), expanding on `sm+` to show the
 *   manager's first name inside a tactile stadium pill matching `LanguageSwitcher`.
 * - Dropdown surfaces the manager's identity header (Name + Email) above clean
 *   icon-paired `Manager Profile` and `Sign out` actions.
 */
export function AccountMenu({
  locale: propLocale,
  user,
  labels: initialLabels,
}: {
  locale: Locale;
  user: {
    name: string;
    email: string;
    image: string | null;
    isStaff?: boolean;
  };
  labels?: {
    accountMenu: string;
    profile: string;
    admin?: string;
    signOut: string;
    signOutConfirmTitle: string;
    cancel: string;
  };
}) {
  const locale = useActiveLocale(propLocale);
  const dict = getDictionary(locale);
  const labels =
    locale === propLocale && initialLabels
      ? initialLabels
      : {
          accountMenu: dict.nav.accountMenu,
          profile: dict.nav.profile,
          admin: dict.nav.admin,
          signOut: dict.nav.signOut,
          signOutConfirmTitle: dict.nav.signOutConfirmTitle,
          cancel: dict.common.cancel,
        };
  const [confirmOpen, setConfirmOpen] = useState(false);
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;

  return (
    <>
      <DropdownMenu dir={dirFor(locale)}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={labels.accountMenu}
            className={cn(
              "inline-flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-full ring-1 ring-white/25 transition-all hover:ring-pitch focus-visible:ring-2 focus-visible:ring-white/75 focus-visible:outline-none md:btn-lang-toggle md:h-9 md:w-auto md:gap-1.5 md:rounded-xl md:ps-1.5 md:pe-2.5 md:ring-0"
            )}
          >
            <UserAvatar
              image={user.image}
              name={user.name}
              email={user.email}
              className="size-8 bg-navy-light text-xs md:size-6 md:ring-1 md:ring-pitch/55"
            />
            <span className="hidden max-w-24 truncate text-xs font-semibold text-white/95 md:inline">
              {firstName}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="hidden size-3.5 text-white opacity-75 md:inline"
            />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          className="w-56 rounded-xl p-1.5"
          onCloseAutoFocus={(event) => {
            if (confirmOpen) event.preventDefault();
          }}
        >
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <UserAvatar
              image={user.image}
              name={user.name}
              email={user.email}
              className="size-8 bg-navy text-xs"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-navy">
                {user.name}
              </p>
              <p
                dir="ltr"
                className="truncate text-start text-chip-gw text-muted-foreground"
              >
                {user.email}
              </p>
            </div>
          </div>

          <DropdownMenuSeparator />

          <DropdownMenuItem asChild className="gap-2 rounded-lg py-2 font-medium">
            <Link href={localePath(locale, "/profile")}>
              <UserRound aria-hidden="true" className="size-4 text-navy/70" />
              <span>{labels.profile}</span>
            </Link>
          </DropdownMenuItem>

          {user.isStaff && labels.admin ? (
            <DropdownMenuItem asChild className="gap-2 rounded-lg py-2 font-bold text-pitch-strong">
              <Link href={localePath(locale, "/admin")}>
                <ShieldCheck aria-hidden="true" className="size-4 text-pitch-strong" />
                <span>{labels.admin}</span>
              </Link>
            </DropdownMenuItem>
          ) : null}

          <DropdownMenuItem
            variant="danger"
            onSelect={() => setConfirmOpen(true)}
            className="gap-2 rounded-lg py-2 font-medium"
          >
            <LogOut aria-hidden="true" className="size-4" />
            <span>{labels.signOut}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <SignOutConfirmContent
          title={labels.signOutConfirmTitle}
          cancelLabel={labels.cancel}
          confirmLabel={labels.signOut}
        />
      </Dialog>
    </>
  );
}
