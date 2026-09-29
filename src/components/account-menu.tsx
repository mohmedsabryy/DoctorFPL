"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { SignOutConfirmContent } from "@/components/sign-out-button";
import { UserAvatar } from "@/components/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog } from "@/components/ui/dialog";
import { localePath, type Locale } from "@/i18n/config";

/**
 * The header's account menu.
 *
 * The signed-in desktop row used to spell out the name and hold a separate
 * Sign out button; the name was the one thing on the bar that could be
 * arbitrarily long. The avatar carries identity now, the chevron marks it as a
 * menu, and both actions move inside — Profile (the settings page) and Sign out.
 *
 * The trigger wears the same pill as the language switcher beside it
 * (border-white/25, same height) so the two controls read as one family.
 *
 * Sign out still confirms, with the same `SignOutConfirmContent` the drawer
 * renders. It is opened from a menu item rather than a trigger, so the menu's
 * focus restore is suppressed while the dialog opens — otherwise the closing
 * menu would pull focus back to the trigger behind the modal.
 *
 * Mobile does not use this: the avatar stays a plain link to /settings there,
 * and the account actions live in the drawer.
 */
export function AccountMenu({
  locale,
  user,
  labels,
}: {
  locale: Locale;
  user: { name: string; email: string; image: string | null };
  labels: {
    accountMenu: string;
    profile: string;
    signOut: string;
    signOutConfirmTitle: string;
    cancel: string;
  };
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={labels.accountMenu}
            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/25 p-1 pe-2 text-white transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
          >
            <UserAvatar
              image={user.image}
              name={user.name}
              email={user.email}
              className="bg-white/15"
            />
            <ChevronDown aria-hidden="true" className="size-4 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-40"
          onCloseAutoFocus={(event) => {
            if (confirmOpen) event.preventDefault();
          }}
        >
          <DropdownMenuItem asChild>
            <Link href={localePath(locale, "/settings")}>{labels.profile}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setConfirmOpen(true)}>
            {labels.signOut}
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
