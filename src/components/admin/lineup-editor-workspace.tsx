"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Eraser,
  NotebookPen,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { savePredictedLineupAction } from "@/actions/admin-lineups";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { ClubLineupPitch } from "@/components/lineups/club-lineup-pitch";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  buildLastMatchAutoFill,
  isPlayerDoubtful,
  isPlayerHardUnavailable,
  remapSlotsToFormation,
} from "@/lib/lineups-autofill";
import {
  getRealFormationSpec,
  REAL_FORMATION_IDS,
} from "@/lib/lineups-formations";
import type {
  AdminLineupEditorData,
  AdminSquadCandidate,
  AutoFillLineupResult,
  LineupPlayerData,
  RealFormationId,
} from "@/lib/lineups-types";
import { availabilityKind } from "@/lib/player-badges";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";

type SquadPosFilter = "ALL" | "GKP" | "DEF" | "MID" | "FWD";

function squadAvailabilityBadge(
  player: AdminSquadCandidate,
  lineupCopy: ReturnType<typeof getDictionary>["lineups"]
): { label: string; className: string } | null {
  const kind = availabilityKind(player.status);
  if (kind === "injured") {
    return {
      label: lineupCopy.statusInjured,
      className: "border-danger/30 bg-danger/10 text-fdr-5",
    };
  }
  if (kind === "suspended") {
    return {
      label: lineupCopy.statusSuspended,
      className: "border-danger/35 bg-danger text-white",
    };
  }
  if (kind === "unavailable") {
    return {
      label: lineupCopy.statusUnavailable,
      className: "border-slate-300 bg-slate-100 text-slate-600",
    };
  }
  if (kind === "doubtful" || isPlayerDoubtful(player)) {
    const label =
      player.chanceOfPlaying !== null && player.chanceOfPlaying < 100
        ? `${lineupCopy.statusDoubtful} ${player.chanceOfPlaying}%`
        : lineupCopy.statusDoubtful;
    return {
      label,
      className: "border-gold/55 bg-gold-soft text-gold-strong",
    };
  }
  return null;
}

function posPillClass(posShort: string): string {
  switch (posShort) {
    case "GKP":
      return "pos-pill-gkp";
    case "DEF":
      return "pos-pill-def";
    case "MID":
      return "pos-pill-mid";
    case "FWD":
      return "pos-pill-fwd";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

export function LineupEditorWorkspace({
  data,
  canPublish,
}: {
  data: AdminLineupEditorData;
  canPublish: boolean;
}) {
  const router = useRouter();
  const dict = getDictionary("ar");
  const copy = dict.admin.lineups;
  const editorCopy = dict.admin.editor;
  const lineupsCopy = dict.lineups;
  const pressCopy = dict.pressConferences;

  const [formation, setFormation] = useState<RealFormationId>(
    data.existing?.formation ?? data.suggestedAutoFill.formation
  );
  const [slots, setSlots] = useState<Record<number, number>>(
    data.existing ? { ...data.existing.slots } : {}
  );
  const [notesAr, setNotesAr] = useState<string>(data.existing?.notesAr ?? "");
  const [notesEn, setNotesEn] = useState<string>(data.existing?.notesEn ?? "");
  const [isTranslatingNotes, setIsTranslatingNotes] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [autoFillInfo, setAutoFillInfo] = useState<AutoFillLineupResult | null>(
    null
  );
  const [status, setStatus] = useState(data.existing?.status ?? null);

  const [squadSearch, setSquadSearch] = useState("");
  const [posFilter, setPosFilter] = useState<SquadPosFilter>("ALL");
  const [mobilePickerOpen, setMobilePickerOpen] = useState(false);
  const [clubMenuOpen, setClubMenuOpen] = useState(false);

  const [isSaving, startSaving] = useTransition();

  const squadById = useMemo(
    () => new Map(data.squad.map((p) => [p.id, p])),
    [data.squad]
  );

  const slotsMap = useMemo(() => {
    const map = new Map<number, LineupPlayerData>();
    for (let slot = 0; slot <= 10; slot += 1) {
      const pid = slots[slot];
      if (pid === undefined) continue;
      const player = squadById.get(pid);
      if (player) map.set(slot, player);
    }
    return map;
  }, [slots, squadById]);

  const placedSlotByPlayerId = useMemo(() => {
    const map = new Map<number, number>();
    for (const [slot, player] of slotsMap.entries()) {
      map.set(player.id, slot);
    }
    return map;
  }, [slotsMap]);

  const spec = useMemo(() => getRealFormationSpec(formation), [formation]);
  const slotRoleByIndex = useMemo(
    () => new Map(spec.slots.map((s) => [s.slot, s.role])),
    [spec]
  );

  const filledCount = slotsMap.size;
  const unavailableInXiCount = useMemo(() => {
    let count = 0;
    for (const p of slotsMap.values()) {
      if (isPlayerHardUnavailable(p)) count += 1;
    }
    return count;
  }, [slotsMap]);

  const filteredSquad = useMemo(() => {
    const q = squadSearch.trim().toLowerCase();
    return data.squad.filter((p) => {
      if (posFilter !== "ALL" && p.positionShort !== posFilter) return false;
      if (!q) return true;
      const hay = [
        p.webName,
        p.webNameAr ?? "",
        p.firstName,
        p.secondName,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [data.squad, posFilter, squadSearch]);

  const currentTeamIdx = data.allTeams.findIndex((t) => t.id === data.team.id);
  const nextTeam =
    currentTeamIdx >= 0 && data.allTeams.length > 1
      ? data.allTeams[(currentTeamIdx + 1) % data.allTeams.length]
      : null;

  const clubName = data.team.nameAr || data.team.nameEn;

  // --- Core Interactive Pitch Actions ---

  const swapSlots = (slotA: number, slotB: number) => {
    if (slotA === slotB) return;
    setSlots((prev) => {
      const next = { ...prev };
      const playerA = prev[slotA];
      const playerB = prev[slotB];
      if (playerB !== undefined) next[slotA] = playerB;
      else delete next[slotA];
      if (playerA !== undefined) next[slotB] = playerA;
      else delete next[slotB];
      return next;
    });
  };

  const placePlayerInSlot = (playerId: number, targetSlot: number) => {
    setSlots((prev) => {
      const next = { ...prev };
      // Check if this player already occupies another slot on the pitch -> clean swap!
      let existingSlotOfPlayer: number | null = null;
      for (let s = 0; s <= 10; s += 1) {
        if (prev[s] === playerId) {
          existingSlotOfPlayer = s;
          break;
        }
      }

      const displacedPlayerId = prev[targetSlot];
      next[targetSlot] = playerId;

      if (existingSlotOfPlayer !== null && existingSlotOfPlayer !== targetSlot) {
        if (displacedPlayerId !== undefined) {
          next[existingSlotOfPlayer] = displacedPlayerId;
        } else {
          delete next[existingSlotOfPlayer];
        }
      }
      return next;
    });
  };

  const handleSelectSlot = (slot: number) => {
    const clickedHasPlayer = slots[slot] !== undefined;

    if (selectedSlot === null) {
      setSelectedSlot(slot);
      // On mobile (< lg), tapping an empty slot opens the squad picker right away
      if (
        !clickedHasPlayer &&
        typeof window !== "undefined" &&
        window.innerWidth < 1024
      ) {
        setMobilePickerOpen(true);
      }
      return;
    }

    if (selectedSlot === slot) {
      setSelectedSlot(null);
      return;
    }

    // Second slot tapped -> instant swap / move!
    swapSlots(selectedSlot, slot);
    setSelectedSlot(null);
  };

  const handlePickFromSquad = (player: AdminSquadCandidate) => {
    let targetSlot = selectedSlot;
    if (targetSlot === null) {
      // Find first empty slot so 1-tap squad filling works smoothly
      for (let s = 0; s <= 10; s += 1) {
        if (slots[s] === undefined) {
          targetSlot = s;
          break;
        }
      }
    }
    if (targetSlot === null) {
      // Pitch full and no slot selected: highlight player's existing slot or slot 10
      const existingSlot = placedSlotByPlayerId.get(player.id);
      if (existingSlot !== undefined) {
        setSelectedSlot(existingSlot);
      }
      return;
    }

    placePlayerInSlot(player.id, targetSlot);
    setSelectedSlot(null);
    setMobilePickerOpen(false);
  };

  const handleRemoveSelectedSlot = () => {
    if (selectedSlot === null) return;
    setSlots((prev) => {
      const next = { ...prev };
      delete next[selectedSlot];
      return next;
    });
    setSelectedSlot(null);
  };

  const handleChangeFormation = (nextFormation: RealFormationId) => {
    if (nextFormation === formation) return;
    setFormation(nextFormation);
    setSlots((prev) =>
      remapSlotsToFormation({
        currentSlots: prev,
        nextFormation,
        squad: data.squad,
      })
    );
    setSelectedSlot(null);
  };

  const handleApplySmartAutoFill = () => {
    const proposal = data.suggestedAutoFill;
    setFormation(proposal.formation);
    setSlots({ ...proposal.slots });
    setAutoFillInfo(proposal);
    setSelectedSlot(null);
  };

  const handleApplyLastMatchAutoFill = () => {
    // Respect currently selected formation when drafting fresh from last PL match
    const proposal = buildLastMatchAutoFill({
      clubShortName: data.team.shortName,
      squad: data.squad,
      formation,
    });
    setFormation(proposal.formation);
    setSlots({ ...proposal.slots });
    setAutoFillInfo(proposal);
    setSelectedSlot(null);
  };

  const handleClearPitch = () => {
    setSlots({});
    setAutoFillInfo(null);
    setSelectedSlot(null);
  };

  const hasArNote = notesAr.trim().length > 0;
  const hasEnNote = notesEn.trim().length > 0;
  const notesIncomplete = hasArNote !== hasEnNote;

  const handleAutoTranslateNotes = async () => {
    if (!notesAr.trim()) {
      toastError("lineup-notes-empty", copy.notesTranslateEmptyError);
      return;
    }

    setIsTranslatingNotes(true);
    try {
      const res = await fetch("/api/admin/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plainTextAr: notesAr }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        textEn?: string;
        message?: string;
      };

      if (!res.ok || !json.ok || typeof json.textEn !== "string") {
        toastError(
          "lineup-notes-translate-error",
          json.message || editorCopy.autoTranslateFailedError
        );
        return;
      }

      setNotesEn(json.textEn);
      toastSuccess("lineup-notes-translate-ok", copy.notesTranslateDoneToast);
    } catch {
      toastError(
        "lineup-notes-translate-error",
        editorCopy.autoTranslateFailedError
      );
    } finally {
      setIsTranslatingNotes(false);
    }
  };

  const handleSave = (intent: "draft" | "publish") => {
    if (notesIncomplete) {
      toastError("lineup-notes-both-langs", copy.validationNotesBothLangs);
      return;
    }

    startSaving(async () => {
      const res = await savePredictedLineupAction({
        gameweekId: data.gameweekId,
        teamId: data.team.id,
        formation,
        slots,
        notesAr,
        notesEn,
        intent,
      });

      if (!res.ok) {
        toastError("lineup-save-error", res.error);
        return;
      }

      setStatus(res.status);
      toastSuccess("lineup-save-ok", res.message);
      router.refresh();
    });
  };

  const selectedPlayer =
    selectedSlot !== null ? (slotsMap.get(selectedSlot) ?? null) : null;
  const selectedRole =
    selectedSlot !== null ? (slotRoleByIndex.get(selectedSlot) ?? "") : "";
  const isPublishedStatus = status === "PUBLISHED";
  const mobilePickerRole = selectedRole || copy.inLineupTag;

  const posFilters: ReadonlyArray<{ id: SquadPosFilter; label: string }> = [
    { id: "ALL", label: copy.squadPosAll },
    { id: "GKP", label: copy.squadPosGkp },
    { id: "DEF", label: copy.squadPosDef },
    { id: "MID", label: copy.squadPosMid },
    { id: "FWD", label: copy.squadPosFwd },
  ];

  const renderSquadListBody = () => (
    <div className="flex flex-col gap-3">
      {/* Search & Position Tabs */}
      <div className="space-y-2">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-400"
          />
          <Input
            type="search"
            value={squadSearch}
            onChange={(e) => setSquadSearch(e.target.value)}
            placeholder={copy.squadSearchPlaceholder}
            className="h-9 rounded-xl ps-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {posFilters.map((tab) => {
            const active = posFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPosFilter(tab.id)}
                className={cn(
                  "h-7.5 flex-1 cursor-pointer rounded-lg px-2 text-micro font-extrabold whitespace-nowrap transition-colors",
                  active
                    ? "bg-navy text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-navy"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Squad Rows */}
      <div className="max-h-96 space-y-1.5 overflow-y-auto pe-1 lg:max-h-[var(--lineup-squad-max-h)]">
        {filteredSquad.length === 0 ? (
          <p className="py-6 text-center text-xs font-semibold text-slate-500">
            {copy.emptySquadSearch}
          </p>
        ) : (
          filteredSquad.map((player) => {
            const placedSlot = placedSlotByPlayerId.get(player.id);
            const isPlaced = placedSlot !== undefined;
            const placedRole =
              placedSlot !== undefined
                ? slotRoleByIndex.get(placedSlot)
                : null;
            const avail = squadAvailabilityBadge(player, lineupsCopy);

            return (
              <button
                key={player.id}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    "application/x-doctorfpl-player",
                    String(player.id)
                  );
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => handlePickFromSquad(player)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-start transition-all active:scale-[0.99]",
                  isPlaced
                    ? "border-pitch-strong/35 bg-pitch-soft/50"
                    : "border-slate-200/90 bg-white hover:border-navy/30 hover:bg-slate-50"
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex size-9.5 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    <PlayerImage
                      code={player.code}
                      alt={player.webName}
                      size={40}
                      className="size-full object-contain object-top"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        dir="ltr"
                        className="truncate font-heading text-xs font-extrabold text-navy"
                      >
                        {player.webName}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "shrink-0 rounded px-1 py-0.5 font-sans text-chip-gw font-extrabold",
                          posPillClass(player.positionShort)
                        )}
                      >
                        {player.positionShort}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-chip-gw text-slate-500">
                      {player.lastMatchMinutes > 0 ? (
                        <span
                          className={cn(
                            "font-bold",
                            player.startedLastMatch
                              ? "text-pitch-strong"
                              : "text-slate-600"
                          )}
                        >
                          {format(copy.lastMatchMins, {
                            mins: player.lastMatchMinutes,
                          })}
                        </span>
                      ) : null}
                      <span>
                        {format(copy.seasonMins, { mins: player.minutes })}
                      </span>
                      {avail ? (
                        <span
                          className={cn(
                            "rounded border px-1.5 py-0.5 text-chip-gw font-extrabold",
                            avail.className
                          )}
                        >
                          {avail.label}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {isPlaced ? (
                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-1 rounded-lg bg-pitch-strong px-2 py-0.5 font-sans text-chip-gw font-extrabold text-white"
                    >
                      <Check aria-hidden="true" className="size-3" />
                      <span>{placedRole ?? copy.inLineupTag}</span>
                    </span>
                  ) : (
                    <span className="inline-flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-navy">
                      <UserPlus aria-hidden="true" className="size-3.5" />
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="fdr-toolbar-card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white text-xs font-extrabold text-navy"
          >
            <Link
              href={localePath("ar", `/admin/lineups?gw=${data.gameweekId}`)}
            >
              <ArrowRight aria-hidden="true" className="size-3.5" />
              <span>{copy.backToBoard}</span>
            </Link>
          </Button>

          {/* Club Quick Switcher Popover */}
          <PopoverPrimitive.Root
            open={clubMenuOpen}
            onOpenChange={setClubMenuOpen}
          >
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label={copy.clubSwitcherLabel}
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-navy/15 bg-navy px-3 text-xs font-extrabold text-white shadow-2xs transition-colors hover:bg-navy-light"
              >
                <TeamBadge
                  code={data.team.code}
                  shortName={data.team.shortName}
                  className="size-5 object-contain"
                />
                <span>{clubName}</span>
                <span className="rounded bg-white/15 px-1.5 py-0.5 text-chip-gw font-bold text-pitch">
                  {format(copy.gwLabel, { gw: data.gameweekId })}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 text-pitch transition-transform",
                    clubMenuOpen && "rotate-180"
                  )}
                />
              </button>
            </PopoverPrimitive.Trigger>

            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content
                dir="rtl"
                align="start"
                sideOffset={6}
                className="z-50 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
              >
                <div className="grid max-h-72 grid-cols-1 gap-1 overflow-y-auto">
                  {data.allTeams.map((t) => {
                    const active = t.id === data.team.id;
                    return (
                      <Link
                        key={t.id}
                        href={localePath(
                          "ar",
                          `/admin/lineups/edit?gw=${data.gameweekId}&team=${t.id}`
                        )}
                        onClick={() => setClubMenuOpen(false)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors",
                          active
                            ? "bg-navy text-white"
                            : "text-navy hover:bg-slate-100"
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <TeamBadge
                            code={t.code}
                            shortName={t.shortName}
                            className="size-5 object-contain"
                          />
                          <span>{t.nameAr || t.nameEn}</span>
                        </span>
                        <span
                          dir="ltr"
                          className={cn(
                            "text-micro font-bold",
                            active ? "text-pitch" : "text-slate-400"
                          )}
                        >
                          {t.shortName}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </PopoverPrimitive.Root>

          {nextTeam ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 gap-1 rounded-xl border-slate-200 bg-white text-xs font-extrabold text-navy"
            >
              <Link
                href={localePath(
                  "ar",
                  `/admin/lineups/edit?gw=${data.gameweekId}&team=${nextTeam.id}`
                )}
              >
                <span>{copy.nextClubAction}</span>
                <ArrowLeft aria-hidden="true" className="size-3.5" />
              </Link>
            </Button>
          ) : null}

          {/* Club's Fixture Chip(s) in this GW */}
          {data.fixtures.map((fx) => {
            const colour = isDifficulty(fx.difficulty)
              ? fdrColour(fx.difficulty)
              : null;
            const ink = isDifficulty(fx.difficulty)
              ? fdrInk(fx.difficulty)
              : "--color-navy";
            return (
              <span
                key={fx.fixtureId}
                dir="ltr"
                className="inline-flex h-7 items-center rounded-lg px-2 font-sans text-micro font-extrabold"
                style={
                  colour
                    ? {
                        backgroundColor: `var(${colour})`,
                        color: `var(${ink})`,
                      }
                    : undefined
                }
              >
                {fx.opponentShort} (
                {fx.isHome ? pressCopy.homeShort : pressCopy.awayShort})
              </span>
            );
          })}
        </div>

        {/* Save / Publish Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            dir="ltr"
            className={cn(
              "inline-flex h-9 items-center rounded-xl border px-2.5 font-heading text-xs font-black tabular-nums",
              filledCount === 11
                ? "border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
                : "border-amber-300 bg-amber-50 text-amber-800"
            )}
          >
            {format(copy.playersCountPill, { count: filledCount })}
          </span>

          <Button
            type="button"
            variant="outline"
            disabled={isSaving || filledCount === 0}
            onClick={() => handleSave("draft")}
            className="h-9 gap-1.5 rounded-xl border-slate-300 bg-white px-3 text-xs font-extrabold text-navy"
          >
            {isSaving ? (
              <Spinner className="size-3.5" />
            ) : (
              <Save aria-hidden="true" className="size-3.5" />
            )}
            <span>{copy.saveDraftBtn}</span>
          </Button>

          {canPublish ? (
            <Button
              type="button"
              disabled={isSaving || filledCount < 11}
              onClick={() => handleSave("publish")}
              className="btn-tactile-pitch h-9 gap-1.5 rounded-xl px-4 text-xs font-extrabold text-navy-deep"
            >
              {isSaving ? (
                <Spinner className="size-3.5 text-navy-deep" />
              ) : (
                <Send aria-hidden="true" className="size-3.5" />
              )}
              <span>
                {isPublishedStatus
                  ? copy.updatePublishedBtn
                  : copy.publishBtn}
              </span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Formation Selector + Smart Auto-Fill Assistant Bar */}
      <div className="fdr-toolbar-card space-y-3 rounded-2xl p-3.5">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Smart Auto-Fill Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={handleApplySmartAutoFill}
              className="btn-tactile-navy h-9 gap-1.5 rounded-xl px-3.5 text-xs font-extrabold text-white"
            >
              <Sparkles aria-hidden="true" className="size-3.5 text-pitch" />
              <span>{copy.smartAutoFillBtn}</span>
            </Button>

            {data.previousLineup ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleApplyLastMatchAutoFill}
                className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white px-3 text-xs font-bold text-navy"
              >
                <RefreshCw aria-hidden="true" className="size-3.5 text-action" />
                <span>{copy.fromLastMatchBtn}</span>
              </Button>
            ) : null}

            {filledCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                onClick={handleClearPitch}
                className="h-9 gap-1 rounded-xl px-2.5 text-xs font-bold text-slate-500 hover:text-danger"
              >
                <Eraser aria-hidden="true" className="size-3.5" />
                <span>{copy.clearPitchBtn}</span>
              </Button>
            ) : null}
          </div>

          {data.previousLineup ? (
            <p className="text-micro font-semibold text-slate-500">
              {format(copy.carryOverHint, {
                gw: data.previousLineup.gameweekId,
              })}
            </p>
          ) : (
            <p className="text-micro font-semibold text-slate-500">
              {copy.tapSlotHint}
            </p>
          )}
        </div>

        {/* Real Football Formations Selector */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
          <span className="me-1 text-micro font-extrabold text-slate-500">
            {copy.formationLabel}:
          </span>
          {REAL_FORMATION_IDS.map((fId) => {
            const active = fId === formation;
            return (
              <button
                key={fId}
                type="button"
                dir="ltr"
                onClick={() => handleChangeFormation(fId)}
                className={cn(
                  "h-8 cursor-pointer rounded-lg px-2.5 font-heading text-xs font-black tabular-nums transition-all",
                  active
                    ? "bg-navy text-pitch shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-navy hover:border-navy/30 hover:bg-white"
                )}
              >
                {fId}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Workspace: Interactive Tactical Pitch + Club Squad Picker */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* Left/Primary: Tactical Pitch + Contextual Banners */}
        <div className="space-y-3 lg:col-span-7">
          {/* Auto-Fill Summary Banner */}
          {autoFillInfo ? (
            <div className="flex items-start justify-between gap-2 rounded-2xl border border-pitch-strong/30 bg-pitch-soft/65 px-3.5 py-2.5 text-xs text-navy">
              <div className="space-y-1">
                <p className="font-extrabold text-pitch-strong">
                  {autoFillInfo.source === "previous_gw" &&
                  autoFillInfo.previousGwId !== null
                    ? autoFillInfo.swaps.length > 0
                      ? format(copy.autoFillNotePreviousSwapped, {
                          gw: autoFillInfo.previousGwId,
                          count: autoFillInfo.swaps.length,
                        })
                      : format(copy.autoFillNotePrevious, {
                          gw: autoFillInfo.previousGwId,
                        })
                    : copy.autoFillNoteLastMatch}
                </p>
                {autoFillInfo.swaps.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {autoFillInfo.swaps.map((sw) => (
                      <span
                        key={`${sw.slot}-${sw.newPlayerName}`}
                        dir="ltr"
                        className="rounded-md border border-pitch-strong/25 bg-white px-2 py-0.5 text-micro font-bold text-navy"
                      >
                        {`${sw.replacedPlayerName} → ${sw.newPlayerName}`}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                aria-label={copy.cancelSelectBtn}
                onClick={() => setAutoFillInfo(null)}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-white/80 hover:text-navy"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : null}

          {/* Live Warning if any player in XI is Injured/Suspended/Unavailable */}
          {unavailableInXiCount > 0 ? (
            <div className="flex items-center gap-2 rounded-2xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs font-extrabold text-fdr-5">
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              <span>
                {format(copy.unavailableInXiWarning, {
                  count: unavailableInXiCount,
                })}
              </span>
            </div>
          ) : null}

          {/* Active Slot Swap / Replacement Banner */}
          {selectedSlot !== null ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pitch bg-navy px-3.5 py-2.5 text-xs text-white shadow-sm">
              <p className="font-bold leading-snug">
                {selectedPlayer
                  ? format(copy.swapBannerSelecting, {
                      player: selectedPlayer.webName,
                      role: selectedRole,
                    })
                  : format(copy.swapBannerEmptySlot, {
                      role: selectedRole,
                    })}
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setMobilePickerOpen(true)}
                  className="h-7.5 gap-1 rounded-lg bg-pitch px-2.5 text-micro font-extrabold text-navy-deep lg:hidden"
                >
                  <UserPlus aria-hidden="true" className="size-3.5" />
                  <span>{copy.squadHeading}</span>
                </Button>
                {selectedPlayer ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleRemoveSelectedSlot}
                    className="h-7.5 gap-1 rounded-lg border-white/25 bg-white/10 px-2.5 text-micro font-bold text-white hover:bg-danger hover:text-white"
                  >
                    <Trash2 aria-hidden="true" className="size-3" />
                    <span>{copy.removeSlotBtn}</span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedSlot(null)}
                  className="h-7.5 rounded-lg px-2 text-micro font-bold text-white/80 hover:bg-white/10 hover:text-white"
                >
                  {copy.cancelSelectBtn}
                </Button>
              </div>
            </div>
          ) : null}

          {/* Interactive Tactical Multi-Line Pitch */}
          <ClubLineupPitch
            team={data.team}
            formation={formation}
            slotsMap={slotsMap}
            locale="ar"
            updatedAt={data.existing?.updatedAt ?? null}
            adminMode
            selectedSlot={selectedSlot}
            onSelectSlot={handleSelectSlot}
            onDropSlotOnSlot={(fromSlot, toSlot) => {
              swapSlots(fromSlot, toSlot);
              setSelectedSlot(null);
            }}
            onDropPlayerOnSlot={(playerId, toSlot) => {
              placePlayerInSlot(playerId, toSlot);
              setSelectedSlot(null);
            }}
          />

          {/* Bilingual Doctor Notes Card (Optional; when filled, both AR & EN are required) */}
          <section className="fdr-toolbar-card space-y-3 rounded-2xl p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch shadow-2xs">
                  <NotebookPen aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h2 className="font-heading text-sm font-extrabold text-navy">
                    {copy.notesCardTitle}
                  </h2>
                  <p className="text-micro font-medium text-slate-500">
                    {copy.notesCardHint}
                  </p>
                </div>
              </div>

              {hasArNote || hasEnNote ? (
                <button
                  type="button"
                  onClick={() => {
                    setNotesAr("");
                    setNotesEn("");
                  }}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-bold text-slate-500 transition-colors hover:border-danger/35 hover:text-danger"
                >
                  <Eraser aria-hidden="true" className="size-3" />
                  <span>{copy.notesClearBtn}</span>
                </button>
              ) : null}
            </div>

            <div className="space-y-3">
              {/* Arabic Notes */}
              <div className="space-y-1.5">
                <label
                  htmlFor="lineup-notes-ar"
                  className="block text-xs font-extrabold text-navy"
                >
                  {copy.notesArLabel}
                </label>
                <textarea
                  id="lineup-notes-ar"
                  dir="rtl"
                  rows={3}
                  maxLength={1500}
                  value={notesAr}
                  onChange={(e) => setNotesAr(e.target.value)}
                  placeholder={copy.notesArPlaceholder}
                  className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-navy placeholder:text-slate-400 focus:border-navy/40 focus:ring-2 focus:ring-navy/15 focus:outline-none"
                />
              </div>

              {/* 1-Click Gemini English Translate Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isTranslatingNotes || !hasArNote}
                  onClick={() => void handleAutoTranslateNotes()}
                  className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3.5 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {isTranslatingNotes ? (
                    <Spinner className="size-3.5 text-pitch" />
                  ) : (
                    <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
                  )}
                  <span>
                    {isTranslatingNotes
                      ? copy.notesTranslatingBtn
                      : copy.notesTranslateBtn}
                  </span>
                </button>

                {notesIncomplete ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-micro font-bold text-amber-800">
                    <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>{copy.notesMissingPairHint}</span>
                  </span>
                ) : null}
              </div>

              {/* English Notes */}
              <div className="space-y-1.5">
                <label
                  htmlFor="lineup-notes-en"
                  className="block text-xs font-extrabold text-navy"
                >
                  {copy.notesEnLabel}
                </label>
                <textarea
                  id="lineup-notes-en"
                  dir="ltr"
                  rows={3}
                  maxLength={1500}
                  value={notesEn}
                  onChange={(e) => setNotesEn(e.target.value)}
                  placeholder={copy.notesEnPlaceholder}
                  className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-navy placeholder:text-slate-400 focus:border-navy/40 focus:ring-2 focus:ring-navy/15 focus:outline-none"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right/Secondary (`lg+`): Sticky Club Squad Panel */}
        <aside className="fdr-toolbar-card hidden rounded-2xl p-3.5 lg:sticky lg:top-6 lg:col-span-5 lg:block">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-extrabold text-navy">
              {copy.squadHeading}
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-bold text-slate-600 tabular-nums">
              {data.squad.length}
            </span>
          </div>
          {renderSquadListBody()}
        </aside>
      </div>

      {/* Mobile Squad Picker Dialog (`< lg`) */}
      <Dialog open={mobilePickerOpen} onOpenChange={setMobilePickerOpen}>
        <DialogContent
          dir="rtl"
          className="grid-cols-1 overflow-x-hidden sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>
              {format(copy.mobilePickerTitle, { role: mobilePickerRole })}
            </DialogTitle>
            <DialogDescription>
              {format(copy.mobilePickerSubtitle, { club: clubName })}
            </DialogDescription>
          </DialogHeader>
          {renderSquadListBody()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
