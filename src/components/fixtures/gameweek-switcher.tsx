"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { triggerNavigationProgress } from "@/components/navigation-progress";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Tactile gameweek step button (`Prev` / `Next`).
 */
export function GameweekStepButton({
  locale,
  gameweekId,
  gameweekIds,
  direction,
  label,
}: {
  locale: Locale;
  gameweekId: number;
  gameweekIds: number[];
  direction: "previous" | "next";
  label: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const index = gameweekIds.indexOf(gameweekId);
  const target =
    direction === "previous"
      ? index > 0
        ? gameweekIds[index - 1] ?? null
        : null
      : index >= 0 && index < gameweekIds.length - 1
        ? gameweekIds[index + 1] ?? null
        : null;
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;

  const icon = pending ? (
    <Spinner className="size-4 text-pitch" />
  ) : (
    <Icon
      aria-hidden="true"
      className={
        direction === "previous"
          ? "size-4 transition-transform group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5"
          : "size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
      }
    />
  );

  const buttonClass =
    "group min-h-11 shrink-0 gap-1.5 rounded-xl border border-white/15 bg-white/8 px-2.5 text-xs font-bold text-white shadow-none hover:border-white/30 hover:bg-white/16 hover:text-white focus-visible:ring-white/80 focus-visible:ring-offset-0 disabled:opacity-35 sm:px-3 sm:text-sm";

  if (target === null) {
    return (
      <Button
        variant="ghost"
        className={buttonClass}
        disabled
        aria-label={label}
      >
        {direction === "previous" ? icon : null}
        <span className="hidden sm:inline">{label}</span>
        {direction === "next" ? icon : null}
      </Button>
    );
  }

  return (
    <Button
      variant="ghost"
      className={buttonClass}
      aria-label={label}
      aria-busy={pending}
      disabled={pending}
      onClick={() => {
        triggerNavigationProgress();
        startTransition(() => {
          router.push(localePath(locale, `/fixtures?gw=${target}`));
        });
      }}
    >
      {direction === "previous" ? icon : null}
      <span className="hidden sm:inline">{label}</span>
      {direction === "next" ? icon : null}
    </Button>
  );
}

/**
 * Custom Popover Gameweek Picker.
 *
 * Displays full localized labels (`الجولة 15` / `Gameweek 15`) inside a sleek
 * two-column popover grid on click, while SSR renders only the active gameweek
 * pill so canonical HTML checks stay crisp.
 */
export function GameweekSelect({
  locale,
  gameweekId,
  gameweekIds,
  label,
  activeLabel,
  gameweekTemplate,
}: {
  locale: Locale;
  gameweekId: number;
  gameweekIds: number[];
  label: string;
  activeLabel: string;
  gameweekTemplate: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      activeItemRef.current?.scrollIntoView({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-busy={pending}
          disabled={pending}
          className="gw-switcher-pill flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:opacity-65 sm:min-w-44 sm:flex-initial sm:gap-2 sm:px-4"
        >
          <span className="font-heading text-sm font-extrabold tracking-tight text-white tabular-nums sm:text-base">
            {activeLabel}
          </span>
          {pending ? (
            <Spinner className="size-4 shrink-0 text-pitch" />
          ) : (
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-4 shrink-0 text-pitch transition-transform duration-150",
                open && "rotate-180"
              )}
            />
          )}
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          dir={dirFor(locale)}
          align="center"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-72 rounded-2xl border border-border bg-card p-2 text-navy shadow-xl outline-none sm:w-80"
        >
          <div className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto p-1">
            {gameweekIds.map((id) => {
              const isSelected = id === gameweekId;
              return (
                <button
                  key={id}
                  ref={isSelected ? activeItemRef : undefined}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (id === gameweekId) return;
                    triggerNavigationProgress();
                    startTransition(() => {
                      router.push(localePath(locale, `/fixtures?gw=${id}`));
                    });
                  }}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center justify-between gap-1.5 rounded-xl px-3 py-2 text-start font-sans text-xs font-bold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-sm",
                    isSelected
                      ? "bg-navy text-white shadow-2xs"
                      : "bg-muted/40 text-navy hover:bg-muted"
                  )}
                >
                  <span className="truncate">
                    {format(gameweekTemplate, { gw: id })}
                  </span>
                  {isSelected ? (
                    <Check
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-pitch"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
