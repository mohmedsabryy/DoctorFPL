"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * A password field with a show/hide toggle.
 *
 * One component rather than four hand-rolled toggles, so all four password
 * fields in the app behave identically.
 *
 * Details that matter:
 * - `type="button"` on the toggle. Inside a form the default is `submit`, so
 *   without it, revealing your password would submit the form.
 * - The accessible name describes the ACTION and flips with the state, so it is
 *   never ambiguous about what pressing it will do.
 * - `aria-controls` ties it to the field it affects.
 * - The toggle fills the field's full height (`h-full w-11`, 44px), so the whole
 *   inline-end is a touch target rather than a 16px icon.
 * - It is NOT our Button component on purpose: Button's `size` utilities set
 *   width and height together, which fights `inset-y-0 h-full w-11`. A plain
 *   button with the same focus ring is more predictable here.
 */
export function PasswordInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  const [visible, setVisible] = useState(false);

  // Client component with no server parent passing the locale down, so it comes
  // from the pathname — the same read the auth forms do for their own copy.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const labels = getDictionary(locale).a11y;

  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className={cn("pe-12", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? labels.hidePassword : labels.showPassword}
        aria-controls={props.id}
        className="absolute inset-y-0 end-0 flex h-full w-11 cursor-pointer items-center justify-center rounded-e-md text-muted-foreground outline-none transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {visible ? (
          <EyeOff aria-hidden="true" className="size-5" />
        ) : (
          <Eye aria-hidden="true" className="size-5" />
        )}
      </button>
    </div>
  );
}
