"use client";

import { useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { PriceChangeTeamOption } from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";

/**
 * Custom Radix Popover Position Filter (replaces ugly native mobile `<select>`).
 */
export function PositionFilterPopover({
  locale,
  value,
  onChange,
}: {
  locale: Locale;
  value: number;
  onChange: (posId: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [open, setOpen] = useState(false);

  const options = [
    { id: 0, label: copy.filterAllPositionsOption, short: "" },
    { id: 1, label: copy.posGkp, short: "GKP" },
    { id: 2, label: copy.posDef, short: "DEF" },
    { id: 3, label: copy.posMid, short: "MID" },
    { id: 4, label: copy.posFwd, short: "FWD" },
  ] as const;

  const activeOpt = options.find((o) => o.id === value) ?? options[0];

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8.5 min-w-0 flex-auto cursor-pointer items-center justify-center gap-0.5 rounded-xl border px-1.5 text-chip-gw font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none sm:h-9 sm:flex-none sm:gap-1.5 sm:px-3 sm:text-xs",
            value !== 0
              ? "border-navy bg-navy text-white shadow-2xs"
              : "border-slate-200 bg-white text-navy hover:border-navy/30 hover:bg-slate-50"
          )}
        >
          <span className="truncate">
            {value === 0 ? copy.filterAllPositions : activeOpt.label}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 opacity-75 transition-transform duration-150 sm:size-3.5",
              open && "rotate-180"
            )}
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-44 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl outline-none"
        >
          <div className="space-y-0.5">
            {options.map((opt) => {
              const selected = opt.id === value;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onChange(opt.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors",
                    selected
                      ? "bg-navy text-white"
                      : "text-navy hover:bg-slate-100"
                  )}
                >
                  <span className="flex items-center gap-2">
                    {opt.id !== 0 ? (
                      <PositionBadge positionId={opt.id} label={opt.short} />
                    ) : null}
                    <span>{opt.label}</span>
                  </span>
                  {selected ? (
                    <Check aria-hidden="true" className="size-3.5 text-pitch" />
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

/**
 * Custom Radix Popover 20-Club Filter with Official Club Crests (`TeamBadge`),
 * replacing ugly native `<select>` popups on Android/iOS.
 */
export function ClubFilterPopover({
  locale,
  teams,
  value,
  onChange,
}: {
  locale: Locale;
  teams: ReadonlyArray<PriceChangeTeamOption>;
  value: number;
  onChange: (teamId: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;
  const [open, setOpen] = useState(false);

  const selectedTeam = teams.find((t) => t.id === value) ?? null;

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8.5 min-w-0 flex-auto cursor-pointer items-center justify-center gap-0.5 rounded-xl border px-1.5 text-chip-gw font-bold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none sm:h-9 sm:flex-none sm:gap-1.5 sm:px-3 sm:text-xs",
            selectedTeam
              ? "border-navy bg-navy text-white shadow-2xs"
              : "border-slate-200 bg-white text-navy hover:border-navy/30 hover:bg-slate-50"
          )}
        >
          {selectedTeam ? (
            <>
              <TeamBadge
                code={selectedTeam.code}
                shortName={selectedTeam.shortName}
                className="size-3.5 shrink-0"
              />
              <span dir="ltr" className="truncate">
                {selectedTeam.shortName}
              </span>
            </>
          ) : (
            <span className="truncate">{copy.filterAllClubs}</span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-3 shrink-0 opacity-75 transition-transform duration-150 sm:size-3.5",
              open && "rotate-180"
            )}
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl outline-none"
        >
          <button
            type="button"
            onClick={() => {
              onChange(0);
              setOpen(false);
            }}
            className={cn(
              "mb-1.5 flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-extrabold transition-colors",
              value === 0
                ? "bg-navy text-white"
                : "bg-slate-50 text-navy hover:bg-slate-100"
            )}
          >
            <span>{copy.filterAllClubsOption}</span>
            {value === 0 ? (
              <Check aria-hidden="true" className="size-3.5 text-pitch" />
            ) : null}
          </button>

          <div className="grid max-h-64 grid-cols-2 gap-1 overflow-y-auto">
            {teams.map((t) => {
              const active = t.id === value;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onChange(t.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-start text-xs font-bold transition-colors",
                    active
                      ? "bg-navy text-white"
                      : "text-navy hover:bg-slate-100"
                  )}
                >
                  <TeamBadge
                    code={t.code}
                    shortName={t.shortName}
                    className="size-4 shrink-0"
                  />
                  <span dir="ltr" className="truncate">
                    {t.shortName}
                  </span>
                </button>
              );
            })}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
