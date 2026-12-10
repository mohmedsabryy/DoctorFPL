"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useActiveLocale } from "@/components/locale-provider";
import { Input } from "@/components/ui/input";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * A password field with an optional leading icon and a full-height show/hide toggle.
 */
export function PasswordInput({
  className,
  startIcon,
  ...props
}: React.ComponentProps<typeof Input> & { startIcon?: ReactNode }) {
  const [visible, setVisible] = useState(false);

  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const pathLocale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const locale = useActiveLocale(pathLocale);
  const labels = getDictionary(locale).a11y;

  return (
    <div className="relative">
      <Input
        {...props}
        startIcon={startIcon}
        type={visible ? "text" : "password"}
        className={cn("pe-10", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? labels.hidePassword : labels.showPassword}
        aria-controls={props.id}
        className="absolute inset-y-0 end-0 flex h-full w-10 cursor-pointer items-center justify-center rounded-e-lg text-muted-foreground outline-none transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {visible ? (
          <EyeOff aria-hidden="true" className="size-4" />
        ) : (
          <Eye aria-hidden="true" className="size-4" />
        )}
      </button>
    </div>
  );
}
