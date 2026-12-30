"use client";

import { memo, useRef } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ImagePlus,
  Layers,
  Palette,
  Pencil,
  RotateCcw,
  Shield,
  Shirt,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { getPlayerImage } from "@/lib/player-image";
import {
  formatCompactFixturePill,
  formatFixtureGwLabel,
  formatStudioLine2,
  formatStudioManagerLine2,
  formatStudioPrice,
  resolveStudioManagerName,
  resolveStudioPlayerName,
} from "@/lib/studio-layout";
import {
  hasSlotCustomEdits,
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_CANVAS_FORMATS,
  STUDIO_CARD_THEMES,
  STUDIO_LINE2_OPTIONS,
  STUDIO_MAX_PLAYERS,
  type StudioAvailabilityFlag,
  type StudioBackgroundId,
  type StudioCanvasFormat,
  type StudioCaptainBadge,
  type StudioCardSlot,
  type StudioCardTheme,
  type StudioCustomFixture,
  type StudioFdrDifficulty,
  type StudioFixturesCount,
  type StudioLine2Metric,
  type StudioManagerBadge,
  type StudioManagerItem,
  type StudioPlayerCardState,
  type StudioPlayerItem,
  type StudioSlotVisualMode,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { getTeamBadge } from "@/lib/team-badge";
import { getTeamKit } from "@/lib/team-kit";
import { cn } from "@/lib/utils";

export type StudioInspectorTab = "players" | "card" | "canvas";

type StudioInspectorPanelProps = {
  locale: Locale;
  activeTab: StudioInspectorTab;
  onTabChange: (tab: StudioInspectorTab) => void;
  state: StudioPlayerCardState;
  playerMap: Map<number, StudioPlayerItem>;
  managerMap: Map<number, StudioManagerItem>;
  editingUid: string | null;
  onToggleEditUid: (uid: string | null) => void;
  onUpdateState: (patch: Partial<StudioPlayerCardState>) => void;
  onUpdateSlot: (uid: string, patch: Partial<StudioCardSlot>) => void;
  onUpdateSlotFixture: (
    uid: string,
    index: number,
    value: StudioCustomFixture
  ) => void;
  onUploadSlotPhoto: (uid: string, file: File) => void;
  onClearSlotPhoto: (uid: string) => void;
  onResetSlotDefaults: (uid: string) => void;
  onRestoreAllDefaults: () => void;
  onClearSlots: () => void;
  onRemoveSlot: (uid: string) => void;
  onMoveSlot: (uid: string, delta: -1 | 1) => void;
  onSetCaptain: (uid: string, badge: StudioCaptainBadge) => void;
  onSetManagerBadge: (uid: string, badge: StudioManagerBadge) => void;
  onSetAvailability: (uid: string, flag: StudioAvailabilityFlag) => void;
  onCycleSlotVisual: (uid: string) => void;
  onLoadSampleTrio: () => void;
  onUploadBackground: (file: File) => void;
  onClearCustomBackground: () => void;
  hideTabs?: boolean;
};

function fdrSwatchClass(difficulty: StudioFdrDifficulty): string {
  switch (difficulty) {
    case 1:
      return "bg-fdr-1 text-white";
    case 2:
      return "bg-fdr-2 text-navy-deep";
    case 4:
      return "bg-fdr-4 text-white";
    case 5:
      return "bg-fdr-5 text-white";
    case 3:
    default:
      return "bg-fdr-3 text-navy-deep";
  }
}

function nextDifficulty(curr: number | null | undefined): StudioFdrDifficulty {
  if (curr === 1) return 2;
  if (curr === 2) return 3;
  if (curr === 3) return 4;
  if (curr === 4) return 5;
  return 1;
}

function line2Label(
  metric: StudioLine2Metric,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (metric) {
    case "next_fixture":
      return copy.metricNextFixture;
    case "club_name":
      return copy.metricClubName;
    case "price":
      return copy.metricPrice;
    case "ownership":
      return copy.metricOwnership;
    case "event_points":
      return copy.metricEventPoints;
    case "total_points":
      return copy.metricTotalPoints;
    case "form":
      return copy.metricForm;
    case "xpts":
      return copy.metricXpts;
    case "goals_assists":
      return copy.metricGoalsAssists;
    case "none":
    default:
      return copy.metricNone;
  }
}

function cardThemeLabel(
  theme: StudioCardTheme,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (theme) {
    case "doctor_mint":
      return copy.themeMint;
    case "club_identity":
      return copy.themeClub;
    case "doctor_broadcast":
    default:
      return copy.themeBroadcast;
  }
}

function formatLabel(
  format: StudioCanvasFormat,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (format) {
    case "portrait":
      return copy.formatPortrait;
    case "landscape":
      return copy.formatLandscape;
    case "story":
      return copy.formatStory;
    case "square":
    default:
      return copy.formatSquare;
  }
}

function backgroundLabel(
  bgId: Exclude<StudioBackgroundId, "custom">,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (bgId) {
    case "pl_blue_violet":
      return copy.bgPlBlueViolet;
    case "pl_dark_plum":
      return copy.bgPlDarkPlum;
    case "pl_pink_plum_bold":
      return copy.bgPlPinkPlumBold;
    case "pl_violet_cyan_side":
      return copy.bgPlVioletCyanSide;
    case "pl_mint_plum_bold":
      return copy.bgPlMintPlumBold;
    case "pl_sunset_coral":
      return copy.bgPlSunsetCoral;
    case "pl_crimson_plum":
      return copy.bgPlCrimsonPlum;
    case "pl_gold_plum_sweep":
      return copy.bgPlGoldPlumSweep;
    case "pl_lime_emerald":
      return copy.bgPlLimeEmerald;
    case "pl_mint_cyan":
      return copy.bgPlMintCyan;
    case "pl_teal_lime":
      return copy.bgPlTealLime;
    case "pl_pearl_white":
      return copy.bgPlPearlWhite;
    case "pl_split_cyan":
      return copy.bgPlSplitCyan;
    case "pl_split_coral":
      return copy.bgPlSplitCoral;
    case "pl_split_lime":
      return copy.bgPlSplitLime;
    case "fpl_festive_frost":
      return copy.bgFplFestiveFrost;
    case "fpl_cyber_wave":
      return copy.bgFplCyberWave;
    case "fpl_aurora":
      return copy.bgFplAurora;
    case "fpl_magenta_pulse":
      return copy.bgFplMagentaPulse;
    case "fpl_midnight_neon":
      return copy.bgFplMidnight;
    case "fpl_trophy_gold":
      return copy.bgFplTrophyGold;
    case "pitch_stripes":
      return copy.bgPitchStripes;
    case "pitch_diagonal":
      return copy.bgPitchDiagonal;
    case "pitch_circle":
      return copy.bgPitchCircle;
    case "doctor_navy":
      return copy.bgDoctorNavy;
    case "doctor_silk_teal":
      return copy.bgDoctorSilkTeal;
    case "doctor_lion_shadow":
      return copy.bgDoctorLionShadow;
    case "doctor_navy_bold_curve":
      return copy.bgDoctorNavyBoldCurve;
    case "doctor_navy_plum":
      return copy.bgDoctorNavyPlum;
    case "doctor_mint_wave":
      return copy.bgDoctorMintWave;
    case "doctor_royal_sky":
      return copy.bgDoctorRoyalSky;
    case "doctor_carbon_gold":
      return copy.bgDoctorCarbonGold;
    case "doctor_light":
      return copy.bgDoctorLight;
  }
}

export const StudioInspectorPanel = memo(function StudioInspectorPanel({
  locale,
  activeTab,
  onTabChange,
  state,
  playerMap,
  managerMap,
  editingUid,
  onToggleEditUid,
  onUpdateState,
  onUpdateSlot,
  onUpdateSlotFixture,
  onUploadSlotPhoto,
  onClearSlotPhoto,
  onResetSlotDefaults,
  onRestoreAllDefaults,
  onClearSlots,
  onRemoveSlot,
  onMoveSlot,
  onSetCaptain,
  onSetManagerBadge,
  onSetAvailability,
  onCycleSlotVisual,
  onLoadSampleTrio,
  onUploadBackground,
  onClearCustomBackground,
  hideTabs = false,
}: StudioInspectorPanelProps) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.studio;
  const graphicDict = getDictionary(state.graphicLocale);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const slotPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetUidRef = useRef<string | null>(null);

  const activeSlots = state.slots
    .map((slot) => {
      if (slot.entityKind === "manager") {
        const manager = managerMap.get(slot.entityId);
        if (!manager) return null;
        return {
          slot,
          player: undefined as StudioPlayerItem | undefined,
          manager,
        };
      }
      const player = playerMap.get(slot.entityId);
      if (!player) return null;
      return {
        slot,
        player,
        manager: undefined as StudioManagerItem | undefined,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const anySlotCustomized = activeSlots.some(
    ({ slot }) =>
      hasSlotCustomEdits(slot) ||
      slot.captainBadge !== "none" ||
      slot.managerBadge !== "none" ||
      slot.visualModeOverride !== undefined
  );

  const bgGroups: {
    id: "pl" | "fpl" | "pitch" | "doctor";
    title: string;
    items: typeof STUDIO_BACKGROUND_PRESETS;
  }[] = [
    {
      id: "pl",
      title: copy.bgGroupPl,
      items: STUDIO_BACKGROUND_PRESETS.filter((b) => b.category === "pl"),
    },
    {
      id: "fpl",
      title: copy.bgGroupFpl,
      items: STUDIO_BACKGROUND_PRESETS.filter((b) => b.category === "fpl"),
    },
    {
      id: "pitch",
      title: copy.bgGroupPitch,
      items: STUDIO_BACKGROUND_PRESETS.filter((b) => b.category === "pitch"),
    },
    {
      id: "doctor",
      title: copy.bgGroupDoctor,
      items: STUDIO_BACKGROUND_PRESETS.filter((b) => b.category === "doctor"),
    },
  ];

  const tabs: {
    id: StudioInspectorTab;
    label: string;
    icon: typeof Users;
    badge?: number;
  }[] = [
    {
      id: "players",
      label: copy.tabSelected,
      icon: Users,
      badge: activeSlots.length,
    },
    { id: "card", label: copy.tabCard, icon: Layers },
    { id: "canvas", label: copy.tabCanvas, icon: Palette },
  ];

  return (
    <div className="flex min-h-0 flex-col">
      {/* Shared Hidden File Input for Per-Card Custom Portrait Upload */}
      <input
        ref={slotPhotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const uid = uploadTargetUidRef.current;
          if (file && uid) onUploadSlotPhoto(uid, file);
          e.target.value = "";
        }}
      />

      {!hideTabs ? (
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors",
                  active
                    ? "bg-navy text-white shadow-xs"
                    : "text-slate-700 hover:text-navy"
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {typeof tab.badge === "number" && tab.badge > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-chip-gw leading-none font-black tabular-nums",
                      active
                        ? "bg-pitch text-navy-deep"
                        : "bg-navy/10 text-navy"
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pe-0.5">
        {/* TAB 1: SELECTED PLAYERS & MANAGERS + INLINE EDITOR */}
        {activeTab === "players" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold text-navy-deep">
                  {copy.selectedPlayersTitle}
                </h3>
                <p className="text-micro text-slate-500">
                  {activeSlots.length} / {STUDIO_MAX_PLAYERS}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {anySlotCustomized ? (
                  <button
                    type="button"
                    onClick={onRestoreAllDefaults}
                    title={copy.restoreDefault}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-navy/20 bg-navy/5 px-2 py-1 text-micro font-bold text-navy transition-colors hover:bg-navy/10"
                  >
                    <RotateCcw className="size-3" />
                    <span>{copy.restoreShort}</span>
                  </button>
                ) : null}
                {activeSlots.length > 0 ? (
                  <button
                    type="button"
                    onClick={onClearSlots}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-danger/25 bg-danger/5 px-2 py-1 text-micro font-bold text-danger transition-colors hover:bg-danger/10"
                  >
                    <Trash2 className="size-3" />
                    <span>{copy.clearAll}</span>
                  </button>
                ) : null}
              </div>
            </div>

            {activeSlots.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center">
                <p className="text-xs font-semibold text-slate-600">
                  {copy.emptySlotsHint}
                </p>
                <button
                  type="button"
                  onClick={onLoadSampleTrio}
                  className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-navy px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-transform hover:bg-navy-light active:scale-[0.98]"
                >
                  <Sparkles className="size-3.5 text-pitch" />
                  <span>{copy.loadSampleTrio}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {activeSlots.map(({ slot, player, manager }, idx) => {
                  const isManager = slot.entityKind === "manager" && Boolean(manager);
                  const team = player?.team ?? manager!.team;
                  const effectiveMode: StudioSlotVisualMode =
                    slot.visualModeOverride ?? state.visualMode;

                  const thumbSrc = slot.customPhotoUrl
                    ? slot.customPhotoUrl
                    : effectiveMode === "crest"
                      ? getTeamBadge(team.code)
                      : effectiveMode === "kit"
                        ? getTeamKit(team.code, player?.positionId === 1)
                        : manager
                          ? manager.imageSrc ?? getTeamBadge(team.code)
                          : getPlayerImage(player!.code, 110) ??
                            getTeamKit(team.code, player?.positionId === 1);

                  const isEditing = editingUid === slot.uid;
                  const isCustom = hasSlotCustomEdits(slot);
                  const defaultName = manager
                    ? resolveStudioManagerName(manager, state.graphicLocale)
                    : resolveStudioPlayerName(player!, state.graphicLocale);
                  const defaultLine2 = manager
                    ? formatStudioManagerLine2(
                        manager,
                        state.line2Metric,
                        state.graphicLocale,
                        graphicDict
                      )
                    : formatStudioLine2(
                        player!,
                        state.line2Metric,
                        state.graphicLocale,
                        graphicDict
                      );
                  const entityFixtures = manager
                    ? manager.nextFixtures
                    : player!.nextFixtures;

                  return (
                    <div
                      key={slot.uid}
                      className={cn(
                        "space-y-2 rounded-xl border p-2.5 transition-colors",
                        isEditing
                          ? "border-navy/45 bg-white shadow-xs"
                          : "border-slate-200/90 bg-slate-50/80"
                      )}
                    >
                      {/* Row 1: Identity + Edit Text + Order + Delete */}
                      <div className="flex items-center gap-2">
                        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                          {thumbSrc ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={thumbSrc}
                              alt=""
                              className={cn(
                                "object-contain",
                                effectiveMode === "kit" ||
                                  effectiveMode === "crest" ||
                                  (isManager && !manager?.imageSrc && !slot.customPhotoUrl)
                                  ? "size-8"
                                  : "h-10 w-auto object-top"
                              )}
                            />
                          ) : null}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate text-start text-xs font-bold text-navy-deep">
                              {slot.customName?.trim() ||
                                (manager
                                  ? locale === "ar"
                                    ? manager.nameAr
                                    : manager.displayName
                                  : player!.webName)}
                            </p>
                            {isCustom ? (
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-pitch-strong"
                              />
                            ) : null}
                          </div>
                          <p className="text-micro font-medium tabular-nums text-slate-500">
                            {isManager
                              ? `${copy.managerRoleLabel} · ${clubDisplayName(team, locale, dictionary)}`
                              : `${player!.positionShort} · ${team.shortName} · ${formatStudioPrice(player!.nowCost)}`}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-expanded={isEditing}
                            onClick={() =>
                              onToggleEditUid(isEditing ? null : slot.uid)
                            }
                            title={copy.editCardText}
                            className={cn(
                              "flex size-7 cursor-pointer items-center justify-center rounded-lg border transition-colors",
                              isEditing
                                ? "border-navy bg-navy text-pitch"
                                : isCustom
                                  ? "border-pitch/60 bg-pitch-soft text-pitch-strong"
                                  : "border-slate-200 bg-white text-slate-600 hover:border-navy hover:text-navy"
                            )}
                          >
                            <Pencil className="size-3.5" />
                          </button>

                          {activeSlots.length > 1 ? (
                            <div className="flex flex-col gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => onMoveSlot(slot.uid, -1)}
                                aria-label={copy.moveBack}
                                className="flex size-4.5 cursor-pointer items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:text-navy disabled:opacity-30"
                              >
                                <ArrowUp className="size-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeSlots.length - 1}
                                onClick={() => onMoveSlot(slot.uid, 1)}
                                aria-label={copy.moveForward}
                                className="flex size-4.5 cursor-pointer items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:text-navy disabled:opacity-30"
                              >
                                <ArrowDown className="size-2.5" />
                              </button>
                            </div>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => onRemoveSlot(slot.uid)}
                            aria-label={copy.removePlayer}
                            className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-danger/20 bg-danger/5 text-danger transition-colors hover:bg-danger/15"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Explicit Role Badge Strip (Player C/V/TC OR Manager MGR/AM/★) + Visual Pill */}
                      <div className="flex items-center justify-between gap-2 border-t border-slate-200/75 pt-2">
                        <div className="flex items-center gap-1">
                          <span className="text-chip-gw font-bold text-slate-500">
                            {copy.captaincyShort}
                          </span>
                          <div
                            dir="ltr"
                            className="inline-flex rounded-lg bg-slate-200/75 p-0.5"
                          >
                            {isManager
                              ? (
                                  // i18n-exempt: manager badge enum values
                                  ["none", "MGR", "AM", "STAR"] as StudioManagerBadge[]
                                ).map((badge) => {
                                  const active = slot.managerBadge === badge;
                                  const display =
                                    badge === "none"
                                      ? copy.captainOffShort
                                      : // i18n-exempt: manager badge enum
                                        badge === "STAR"
                                        ? "★" // i18n-exempt: star glyph
                                        : badge;
                                  const titleText =
                                    badge === "none"
                                      ? copy.captainNone
                                      : // i18n-exempt: manager badge enum
                                        badge === "MGR"
                                        ? copy.mgrBadgeMgr
                                        : // i18n-exempt: manager badge enum
                                          badge === "AM"
                                          ? copy.mgrBadgeAm
                                          : copy.mgrBadgeStar;
                                  return (
                                    <button
                                      key={badge}
                                      type="button"
                                      onClick={() =>
                                        onSetManagerBadge(slot.uid, badge)
                                      }
                                      title={titleText}
                                      className={cn(
                                        "cursor-pointer rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold transition-colors",
                                        active
                                          ? // i18n-exempt: manager badge enum
                                            badge === "STAR"
                                            ? "bg-gold text-navy-deep shadow-xs"
                                            : badge === "none"
                                              ? "bg-white text-navy-deep shadow-xs"
                                              : "bg-navy text-pitch shadow-xs"
                                          : "text-slate-600 hover:text-navy-deep"
                                      )}
                                    >
                                      {display}
                                    </button>
                                  );
                                })
                              : (
                                  // i18n-exempt: FPL captaincy enum values
                                  ["none", "C", "V", "TC"] as StudioCaptainBadge[]
                                ).map((badge) => {
                                  const active = slot.captainBadge === badge;
                                  const titleText =
                                    badge === "none"
                                      ? copy.captainNone
                                      : // i18n-exempt: FPL captaincy enum value
                                        badge === "C"
                                        ? copy.captainOption
                                        : // i18n-exempt: FPL captaincy enum value
                                          badge === "V"
                                          ? copy.viceCaptainOption
                                          : copy.tripleCaptainOption;
                                  return (
                                    <button
                                      key={badge}
                                      type="button"
                                      onClick={() =>
                                        onSetCaptain(slot.uid, badge)
                                      }
                                      title={titleText}
                                      className={cn(
                                        "cursor-pointer rounded-md px-2 py-0.5 text-chip-gw font-extrabold transition-colors",
                                        active
                                          ? // i18n-exempt: FPL captaincy enum value
                                            badge === "TC"
                                            ? "bg-gold text-navy-deep shadow-xs"
                                            : badge === "none"
                                              ? "bg-white text-navy-deep shadow-xs"
                                              : "bg-navy text-pitch shadow-xs"
                                          : "text-slate-600 hover:text-navy-deep"
                                      )}
                                    >
                                      {badge === "none"
                                        ? copy.captainOffShort
                                        : badge}
                                    </button>
                                  );
                                })}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onCycleSlotVisual(slot.uid)}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-chip-gw font-bold transition-colors",
                            effectiveMode === "kit" || effectiveMode === "crest"
                              ? "border-navy/25 bg-navy text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:border-navy hover:text-navy"
                          )}
                        >
                          {effectiveMode === "crest" ? (
                            <>
                              <Shield className="size-3 text-gold" />
                              <span>{copy.crestShort}</span>
                            </>
                          ) : effectiveMode === "kit" ? (
                            <>
                              <Shirt className="size-3 text-pitch" />
                              <span>{copy.kitShort}</span>
                            </>
                          ) : (
                            <>
                              <UserRound className="size-3" />
                              <span>{copy.photoShort}</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Row 2b: Per-Card Availability / Injury Status (Auto | Fit | Yellow Doubtful | Red Injured) */}
                      <div className="flex items-center justify-between gap-2 border-t border-slate-200/75 pt-2">
                        <span className="text-chip-gw font-bold text-slate-500">
                          {copy.availabilityShort}
                        </span>
                        <div className="inline-flex rounded-lg bg-slate-200/75 p-0.5">
                          {(
                            ["auto", "none", "doubtful", "injured"] as StudioAvailabilityFlag[]
                          ).map((flag) => {
                            const active = (slot.availabilityFlag ?? "auto") === flag;
                            const label =
                              flag === "auto"
                                ? copy.availabilityAuto
                                : flag === "none"
                                  ? copy.availabilityFit
                                  : flag === "doubtful"
                                    ? copy.availabilityDoubtful
                                    : copy.availabilityInjured;
                            return (
                              <button
                                key={flag}
                                type="button"
                                onClick={() => onSetAvailability(slot.uid, flag)}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-chip-gw font-extrabold transition-colors",
                                  active
                                    ? flag === "doubtful"
                                      ? "bg-fpl-warn-yellow text-navy-deep shadow-xs"
                                      : flag === "injured"
                                        ? "bg-danger text-white shadow-xs"
                                        : "bg-white text-navy-deep shadow-xs"
                                    : "text-slate-600 hover:text-navy-deep"
                                )}
                              >
                                {flag === "doubtful" || flag === "injured" ? (
                                  <AlertTriangle
                                    className={cn(
                                      "size-2.5 shrink-0",
                                      !active &&
                                        (flag === "injured"
                                          ? "text-danger"
                                          : "text-gold")
                                    )}
                                  />
                                ) : null}
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Row 3 (Expandable): Full Custom Card Text, Photo, Next Match & Fixtures Editor */}
                      {isEditing ? (
                        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <div>
                            <label className="mb-1 block text-chip-gw font-bold text-slate-600">
                              {isManager
                                ? copy.customManagerNameLabel
                                : copy.customNameLabel}
                            </label>
                            <input
                              type="text"
                              maxLength={28}
                              value={slot.customName ?? ""}
                              onChange={(e) =>
                                onUpdateSlot(slot.uid, {
                                  customName: e.target.value,
                                })
                              }
                              placeholder={defaultName}
                              className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-chip-gw font-bold text-slate-600">
                              {copy.customLine2Label}
                            </label>
                            <input
                              type="text"
                              maxLength={32}
                              value={slot.customLine2 ?? ""}
                              onChange={(e) =>
                                onUpdateSlot(slot.uid, {
                                  customLine2: e.target.value,
                                })
                              }
                              placeholder={
                                defaultLine2 || copy.customLine2Placeholder
                              }
                              className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                            />
                          </div>

                          {/* Custom Card Portrait Upload (Ideal for Managers or Custom Cuts) */}
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                uploadTargetUidRef.current = slot.uid;
                                slotPhotoInputRef.current?.click();
                              }}
                              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-chip-gw font-bold text-navy transition-colors hover:border-navy"
                            >
                              <ImagePlus className="size-3.5 text-action" />
                              <span>
                                {slot.customPhotoUrl
                                  ? copy.changeCardPhoto
                                  : copy.uploadCardPhoto}
                              </span>
                            </button>
                            {slot.customPhotoUrl ? (
                              <button
                                type="button"
                                onClick={() => onClearSlotPhoto(slot.uid)}
                                aria-label={copy.removeCardPhoto}
                                className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-danger/20 bg-danger/5 text-danger hover:bg-danger/15"
                              >
                                <X className="size-3.5" />
                              </button>
                            ) : null}
                          </div>

                          {state.fixturesCount > 0 ? (
                            <div>
                              <div className="mb-1 flex items-center justify-between">
                                <span className="text-chip-gw font-bold text-slate-600">
                                  {copy.customFixturesLabel}
                                </span>
                                <span className="text-chip-gw text-slate-400">
                                  {copy.tapFdrColorHint}
                                </span>
                              </div>
                              <div
                                dir="ltr"
                                className="grid grid-cols-5 gap-1"
                              >
                                {Array.from({
                                  length: state.fixturesCount,
                                }).map((_, fxIdx) => {
                                  const liveFx = entityFixtures[fxIdx];
                                  const customFx =
                                    slot.customFixtures?.[fxIdx];
                                  const activeDiff = (customFx?.difficulty ??
                                    liveFx?.difficulty ??
                                    3) as StudioFdrDifficulty;
                                  const activeLabel = (
                                    customFx?.label ??
                                    (liveFx
                                      ? formatCompactFixturePill(liveFx)
                                      : "")
                                  ).toUpperCase();
                                  const activeGwLabel =
                                    customFx?.gwLabel ??
                                    formatFixtureGwLabel(
                                      liveFx?.gameweekId,
                                      state.graphicLocale,
                                      graphicDict
                                    );

                                  return (
                                    <div
                                      key={fxIdx}
                                      className="flex flex-col gap-1"
                                    >
                                      {state.showFixtureGw ? (
                                        <input
                                          type="text"
                                          maxLength={5}
                                          value={activeGwLabel}
                                          onChange={(e) =>
                                            onUpdateSlotFixture(
                                              slot.uid,
                                              fxIdx,
                                              {
                                                label: activeLabel,
                                                gwLabel: e.target.value,
                                                difficulty: activeDiff,
                                              }
                                            )
                                          }
                                          className="h-6 w-full rounded-md border border-slate-200 bg-slate-100/80 px-0.5 text-center text-chip-gw font-bold text-slate-700 focus:border-navy focus:bg-white focus:outline-none"
                                        />
                                      ) : null}
                                      <input
                                        type="text"
                                        maxLength={8}
                                        value={activeLabel}
                                        onChange={(e) =>
                                          onUpdateSlotFixture(slot.uid, fxIdx, {
                                            label: e.target.value.toUpperCase(),
                                            gwLabel: activeGwLabel,
                                            difficulty: activeDiff,
                                          })
                                        }
                                        className="h-7 w-full rounded-md border border-slate-200 bg-white px-0.5 text-center text-chip-gw font-extrabold text-navy-deep uppercase focus:border-navy focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateSlotFixture(slot.uid, fxIdx, {
                                            label: activeLabel,
                                            gwLabel: activeGwLabel,
                                            difficulty:
                                              nextDifficulty(activeDiff),
                                          })
                                        }
                                        title={copy.cycleFdrColor}
                                        className={cn(
                                          "h-4 w-full cursor-pointer rounded-sm text-chip-gw leading-none font-black transition-transform active:scale-95",
                                          fdrSwatchClass(activeDiff)
                                        )}
                                      >
                                        {activeDiff}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}

                          <div className="flex items-center justify-end border-t border-slate-200/80 pt-2">
                            <button
                              type="button"
                              disabled={
                                !isCustom &&
                                slot.captainBadge === "none" &&
                                slot.managerBadge === "none" &&
                                slot.visualModeOverride === undefined
                              }
                              onClick={() => onResetSlotDefaults(slot.uid)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-chip-gw font-bold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <RotateCcw className="size-3" />
                              <span>{copy.restoreDefault}</span>
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 2: CARD CUSTOMIZATION */}
        {activeTab === "card" ? (
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-extrabold text-navy-deep">
                {copy.visualModeLabel}
              </p>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                {(["photo", "kit"] as StudioVisualMode[]).map((mode) => {
                  const active = state.visualMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onUpdateState({
                          visualMode: mode,
                          slots: state.slots.map((s) => ({
                            ...s,
                            visualModeOverride: undefined,
                          })),
                        })
                      }
                      className={cn(
                        "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-700 hover:text-navy"
                      )}
                    >
                      {mode === "photo" ? (
                        <UserRound className="size-3.5" />
                      ) : (
                        <Shirt className="size-3.5" />
                      )}
                      <span>
                        {mode === "photo"
                          ? copy.visualPhoto
                          : copy.visualKit3d}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-extrabold text-navy-deep">
                {copy.cardStyleLabel}
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_CARD_THEMES.map((theme) => {
                  const active = state.cardTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => onUpdateState({ cardTheme: theme })}
                      className={cn(
                        "flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-all",
                        active
                          ? "border-navy bg-navy/5 ring-1 ring-navy"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      )}
                    >
                      <span className="flex h-6 w-full overflow-hidden rounded-md border border-slate-200/80">
                        <span
                          className={cn(
                            "h-full w-2/3",
                            theme === "doctor_mint"
                              ? "bg-pitch"
                              : theme === "club_identity"
                                ? "bg-club-ars"
                                : "bg-navy"
                          )}
                        />
                        <span
                          className={cn(
                            "h-full w-1/3",
                            theme === "doctor_mint"
                              ? "bg-navy-deep"
                              : theme === "club_identity"
                                ? "bg-club-mci"
                                : "bg-pitch"
                          )}
                        />
                      </span>
                      <span className="text-micro font-bold leading-tight text-navy-deep">
                        {cardThemeLabel(theme, copy)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-extrabold text-navy-deep">
                {copy.line2Label}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {STUDIO_LINE2_OPTIONS.map((metric) => {
                  const active = state.line2Metric === metric;
                  return (
                    <button
                      key={metric}
                      type="button"
                      onClick={() => onUpdateState({ line2Metric: metric })}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-start text-xs font-semibold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white"
                      )}
                    >
                      <span className="truncate">
                        {line2Label(metric, copy)}
                      </span>
                      {active ? (
                        <Check className="size-3.5 shrink-0 text-pitch" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Upcoming Fixtures (3rd Line FDR Strip) + GW Numbers Toggle */}
            <div className="space-y-2">
              <p className="text-xs font-extrabold text-navy-deep">
                {copy.fixturesStripLabel}
              </p>
              <div className="grid grid-cols-6 gap-1 rounded-xl bg-slate-100 p-1">
                {([0, 1, 2, 3, 4, 5] as StudioFixturesCount[]).map((count) => {
                  const active = state.fixturesCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => onUpdateState({ fixturesCount: count })}
                      className={cn(
                        "cursor-pointer rounded-lg py-1.5 text-center text-micro font-extrabold tabular-nums transition-colors",
                        active
                          ? "bg-navy text-white shadow-xs"
                          : "text-slate-700 hover:text-navy"
                      )}
                    >
                      {count === 0 ? copy.fixturesOff : `${count}`}
                    </button>
                  );
                })}
              </div>

              {state.fixturesCount > 0 ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-2">
                  <span className="text-xs font-bold text-navy-deep">
                    {copy.showFixtureGw}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={state.showFixtureGw}
                    onClick={() =>
                      onUpdateState({ showFixtureGw: !state.showFixtureGw })
                    }
                    className={cn(
                      "relative inline-flex h-5.5 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                      state.showFixtureGw ? "bg-pitch" : "bg-slate-300"
                    )}
                  >
                    <span
                      className={cn(
                        "block size-4.5 rounded-full bg-white shadow-sm transition-transform",
                        state.showFixtureGw
                          ? "translate-x-4.5 rtl:-translate-x-4.5"
                          : "translate-x-0"
                      )}
                    />
                  </button>
                </div>
              ) : null}
            </div>

            {/* Clean Toggles: Club Badge, Header Title, Graphic Language & Card Size */}
            <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.showClubBadge}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.showClubBadge}
                  onClick={() =>
                    onUpdateState({ showClubBadge: !state.showClubBadge })
                  }
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                    state.showClubBadge ? "bg-pitch" : "bg-slate-300"
                  )}
                >
                  <span
                    className={cn(
                      "block size-5 rounded-full bg-white shadow-sm transition-transform",
                      state.showClubBadge
                        ? "translate-x-5 rtl:-translate-x-5"
                        : "translate-x-0"
                    )}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.showAvailabilityFlags}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.showAvailabilityFlags}
                  onClick={() =>
                    onUpdateState({
                      showAvailabilityFlags: !state.showAvailabilityFlags,
                    })
                  }
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                    state.showAvailabilityFlags ? "bg-pitch" : "bg-slate-300"
                  )}
                >
                  <span
                    className={cn(
                      "block size-5 rounded-full bg-white shadow-sm transition-transform",
                      state.showAvailabilityFlags
                        ? "translate-x-5 rtl:-translate-x-5"
                        : "translate-x-0"
                    )}
                  />
                </button>
              </div>

              <div className="space-y-2 border-t border-slate-200/80 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-navy-deep">
                    {copy.showTitle}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={state.showTitle}
                    onClick={() =>
                      onUpdateState({ showTitle: !state.showTitle })
                    }
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors",
                      state.showTitle ? "bg-pitch" : "bg-slate-300"
                    )}
                  >
                    <span
                      className={cn(
                        "block size-5 rounded-full bg-white shadow-sm transition-transform",
                        state.showTitle
                          ? "translate-x-5 rtl:-translate-x-5"
                          : "translate-x-0"
                      )}
                    />
                  </button>
                </div>

                {state.showTitle ? (
                  <input
                    type="text"
                    maxLength={44}
                    value={state.titleText}
                    onChange={(e) =>
                      onUpdateState({ titleText: e.target.value })
                    }
                    placeholder={copy.titlePlaceholder}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                  />
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.graphicLanguage}
                </span>
                <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5">
                  {(["en", "ar"] as Locale[]).map((lang) => {
                    const active = state.graphicLocale === lang;
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => onUpdateState({ graphicLocale: lang })}
                        className={cn(
                          "cursor-pointer rounded-md px-2.5 py-1 text-micro font-extrabold transition-colors",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "text-slate-700 hover:text-navy"
                        )}
                      >
                        {lang === "en"
                          ? "EN" // i18n-exempt: language code
                          : "عربي"}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-200/80 pt-2.5">
                <div className="mb-1 flex items-center justify-between text-xs font-bold text-navy-deep">
                  <span>{copy.cardSizeLabel}</span>
                  <span className="text-micro tabular-nums text-slate-600">
                    {Math.round(state.cardScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.15}
                  step={0.05}
                  value={state.cardScale}
                  onChange={(e) =>
                    onUpdateState({ cardScale: Number(e.target.value) })
                  }
                  className="w-full cursor-pointer accent-navy"
                />
              </div>

              <div className="border-t border-slate-200/80 pt-2.5">
                <button
                  type="button"
                  onClick={onRestoreAllDefaults}
                  className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-navy transition-colors hover:border-navy hover:bg-navy hover:text-white"
                >
                  <RotateCcw className="size-3.5" />
                  <span>{copy.restoreAllDefaults}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 3: CANVAS FORMAT & 30 BACKGROUNDS */}
        {activeTab === "canvas" ? (
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-extrabold text-navy-deep">
                {copy.canvasFormatLabel}
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  Object.keys(STUDIO_CANVAS_FORMATS) as StudioCanvasFormat[]
                ).map((fmt) => {
                  const meta = STUDIO_CANVAS_FORMATS[fmt];
                  const active = state.format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateState({ format: fmt })}
                      className={cn(
                        "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "rounded-xs border-2",
                          active ? "border-pitch" : "border-slate-400",
                          fmt === "square" && "size-4",
                          fmt === "portrait" && "h-4.5 w-3.5",
                          fmt === "landscape" && "h-3 w-5",
                          fmt === "story" && "h-5 w-3"
                        )}
                      />
                      <span className="text-micro font-bold leading-none">
                        {formatLabel(fmt, copy)}
                      </span>
                      <span
                        className={cn(
                          "text-chip-gw leading-none tabular-nums",
                          active ? "text-white/75" : "text-slate-500"
                        )}
                      >
                        {meta.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 30 Curated Procedural Backgrounds (4 Groups) */}
            <div className="space-y-3">
              {bgGroups.map((group) => (
                <div key={group.id}>
                  <p className="mb-1.5 text-micro font-extrabold tracking-wide text-slate-500 uppercase">
                    {group.title}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((bg) => {
                      const active = state.backgroundId === bg.id;
                      return (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() => onUpdateState({ backgroundId: bg.id })}
                          className={cn(
                            "group relative h-[var(--studio-preview-thumb-h)] cursor-pointer overflow-hidden rounded-xl border-2 text-start transition-transform active:scale-[0.98]",
                            active
                              ? "border-pitch ring-2 ring-navy"
                              : "border-slate-200 hover:border-navy/40"
                          )}
                        >
                          <StudioBackgroundSvg
                            backgroundId={bg.id}
                            className="absolute inset-0 size-full"
                          />
                          <span
                            className={cn(
                              "absolute inset-x-1.5 bottom-1 truncate rounded-md px-1.5 py-0.5 text-chip-gw font-bold backdrop-blur-xs",
                              bg.isLightSurface
                                ? "bg-white/88 text-navy-deep"
                                : "bg-navy-deep/65 text-white"
                            )}
                          >
                            {backgroundLabel(bg.id, copy)}
                          </span>
                          {active ? (
                            <span className="absolute top-1 end-1 flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs">
                              <Check className="size-3 stroke-[3]" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Client-Side Custom Background Photo Upload */}
            <div className="border-t border-slate-200/80 pt-3">
              <p className="mb-1.5 text-micro font-extrabold text-slate-500 uppercase">
                {copy.customBackgroundTitle}
              </p>
              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadBackground(file);
                  e.target.value = "";
                }}
              />
              {state.customBgUrl ? (
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                  <button
                    type="button"
                    onClick={() => onUpdateState({ backgroundId: "custom" })}
                    className={cn(
                      "relative h-10 w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2",
                      state.backgroundId === "custom"
                        ? "border-pitch ring-1 ring-navy"
                        : "border-slate-200"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={state.customBgUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => bgFileInputRef.current?.click()}
                    className="flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-navy hover:bg-slate-100"
                  >
                    {copy.changePhoto}
                  </button>
                  <button
                    type="button"
                    onClick={onClearCustomBackground}
                    aria-label={copy.removeCustomBg}
                    className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-danger/20 bg-danger/5 text-danger hover:bg-danger/15"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => bgFileInputRef.current?.click()}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 py-2.5 text-xs font-bold text-navy transition-colors hover:border-navy hover:bg-white"
                >
                  <ImagePlus className="size-4 text-action" />
                  <span>{copy.uploadBackground}</span>
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
});
