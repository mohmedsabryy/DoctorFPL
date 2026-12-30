"use client";

import { memo, useEffect, useRef } from "react";
import {
  Check,
  ImagePlus,
  Layers,
  Minus,
  Palette,
  Plus,
  RotateCcw,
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
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  hasTeamSlotCustomEdits,
  TEAM_REVEAL_CHIPS,
  TEAM_REVEAL_FORMATIONS,
  TEAM_REVEAL_FORMATS,
  TEAM_REVEAL_SUBLINE_OPTIONS,
  type StudioTeamRevealState,
  type TeamRevealChip,
  type TeamRevealFormat,
  type TeamRevealFormation,
  type TeamRevealSlot,
  type TeamRevealSublineMetric,
} from "@/lib/studio-team-types";
import {
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_CANVAS_FORMATS,
  STUDIO_CARD_THEMES,
  type StudioAvailabilityFlag,
  type StudioBackgroundId,
  type StudioCardTheme,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { cn } from "@/lib/utils";

export type StudioTeamInspectorTab = "squad" | "card" | "canvas";

type StudioTeamInspectorProps = {
  locale: Locale;
  activeTab: StudioTeamInspectorTab;
  onTabChange: (tab: StudioTeamInspectorTab) => void;
  state: StudioTeamRevealState;
  playerMap: Map<number, StudioPlayerItem>;
  editingUid: string | null;
  onCloseEditing: () => void;
  onUpdateState: (patch: Partial<StudioTeamRevealState>) => void;
  onChangeFormation: (formation: TeamRevealFormation) => void;
  onLoadTemplateTeam: () => void;
  onClearPitch: () => void;
  onUpdateSlot: (uid: string, patch: Partial<TeamRevealSlot>) => void;
  onUploadSlotPhoto: (uid: string, file: File) => void;
  onClearSlotPhoto: (uid: string) => void;
  onResetSlotDefaults: (uid: string) => void;
  onUploadBackground: (file: File) => void;
  onClearCustomBackground: () => void;
  /** Incrementing signal to focus the header title input after tapping the stage header. */
  headerFocusSignal?: number;
  hideTabs?: boolean;
};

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

function sublineLabel(
  metric: TeamRevealSublineMetric,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (metric) {
    case "next_fixture":
      return copy.metricNextFixture;
    case "price":
      return copy.metricPrice;
    case "ownership":
      return copy.metricOwnership;
    case "price_ownership":
      return copy.trMetricPriceOwn;
    case "event_points":
      return copy.metricEventPoints;
    case "total_points":
      return copy.metricTotalPoints;
    case "xpts":
      return copy.metricXpts;
    case "none":
    default:
      return copy.metricNone;
  }
}

function formatLabel(
  format: TeamRevealFormat,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (format) {
    case "portrait":
      return copy.formatPortrait;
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

export const StudioTeamInspector = memo(function StudioTeamInspector({
  locale,
  activeTab,
  onTabChange,
  state,
  playerMap,
  editingUid,
  onCloseEditing,
  onUpdateState,
  onChangeFormation,
  onLoadTemplateTeam,
  onClearPitch,
  onUpdateSlot,
  onUploadSlotPhoto,
  onClearSlotPhoto,
  onResetSlotDefaults,
  onUploadBackground,
  onClearCustomBackground,
  headerFocusSignal = 0,
  hideTabs = false,
}: StudioTeamInspectorProps) {
  const copy = getDictionary(locale).studio;
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const slotPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const headerTitleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (headerFocusSignal > 0 && activeTab === "canvas") {
      const id = window.setTimeout(() => {
        headerTitleInputRef.current?.focus();
        headerTitleInputRef.current?.select();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [headerFocusSignal, activeTab]);

  const editingSlot = editingUid
    ? state.slots.find((s) => s.uid === editingUid)
    : undefined;
  const editingPlayer =
    editingSlot && editingSlot.playerId !== null
      ? playerMap.get(editingSlot.playerId)
      : undefined;

  const filledCount = (
    state.showBench
      ? state.slots
      : state.slots.filter((s) => s.zone === "starter")
  ).filter((s) => s.playerId !== null).length;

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
    id: StudioTeamInspectorTab;
    label: string;
    icon: typeof Users;
    badge?: number;
  }[] = [
    {
      id: "squad",
      label: copy.trTabSquad,
      icon: Users,
      badge: filledCount,
    },
    {
      id: "card",
      label: copy.tabCard,
      icon: Layers,
    },
    {
      id: "canvas",
      label: copy.tabCanvas,
      icon: Palette,
    },
  ];

  const availabilityOptions: { id: StudioAvailabilityFlag; label: string }[] = [
    { id: "auto", label: copy.availabilityAuto },
    { id: "none", label: copy.availabilityFit },
    { id: "doubtful", label: copy.availabilityDoubtful },
    { id: "injured", label: copy.availabilityInjured },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Hidden file input for per-slot custom portrait */}
      <input
        ref={slotPhotoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && editingSlot) {
            onUploadSlotPhoto(editingSlot.uid, file);
          }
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
                {tab.badge !== undefined && tab.badge > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-chip-gw font-black tabular-nums",
                      active
                        ? "bg-pitch text-navy-deep"
                        : "bg-slate-200 text-navy"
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
        {/* =================================================================
            TAB 1: SQUAD (Formation · 15 vs 11 · Template / Clear · Edit Card)
            ================================================================= */}
        {activeTab === "squad" ? (
          <div className="space-y-4">
            {/* Inline Single-Card Text / Photo Editor (appears when user taps Pencil) */}
            {editingSlot && editingPlayer ? (
              <div className="space-y-2.5 rounded-xl border border-navy/20 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-extrabold text-navy-deep">
                    {resolveStudioPlayerName(editingPlayer, state.graphicLocale)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {hasTeamSlotCustomEdits(editingSlot) ? (
                      <button
                        type="button"
                        onClick={() => onResetSlotDefaults(editingSlot.uid)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-micro font-bold text-slate-600 hover:text-navy"
                      >
                        <RotateCcw className="size-3" />
                        <span>{copy.restoreShort}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={onCloseEditing}
                      aria-label={copy.closeQuickBar}
                      className="flex size-6.5 cursor-pointer items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-slate-200 hover:text-navy"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.customNameLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={editingSlot.customName ?? ""}
                    onChange={(e) =>
                      onUpdateSlot(editingSlot.uid, {
                        customName: e.target.value,
                      })
                    }
                    placeholder={resolveStudioPlayerName(
                      editingPlayer,
                      state.graphicLocale
                    )}
                    className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.customLine2Label}
                  </label>
                  <input
                    type="text"
                    maxLength={22}
                    value={editingSlot.customSubtext ?? ""}
                    onChange={(e) =>
                      onUpdateSlot(editingSlot.uid, {
                        customSubtext: e.target.value,
                      })
                    }
                    placeholder={copy.customLine2Placeholder}
                    className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                  />
                </div>

                {/* Availability Status Override */}
                <div>
                  <span className="mb-1 block text-micro font-bold text-slate-600">
                    {copy.availabilityShort}
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {availabilityOptions.map((opt) => {
                      const active =
                        (editingSlot.availabilityFlag ?? "auto") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateSlot(editingSlot.uid, {
                              availabilityFlag: opt.id,
                            })
                          }
                          className={cn(
                            "cursor-pointer rounded-lg border py-1 text-micro font-extrabold transition-colors",
                            active
                              ? opt.id === "injured"
                                ? "border-danger bg-danger text-white"
                                : opt.id === "doubtful"
                                  ? "border-fpl-warn-yellow bg-fpl-warn-yellow text-navy-deep"
                                  : "border-navy bg-navy text-white"
                              : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Portrait Upload */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => slotPhotoInputRef.current?.click()}
                    className="flex h-8.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2 text-micro font-bold text-navy transition-colors hover:border-navy"
                  >
                    <ImagePlus className="size-3.5" />
                    <span>
                      {editingSlot.customPhotoUrl
                        ? copy.changeCardPhoto
                        : copy.uploadCardPhoto}
                    </span>
                  </button>
                  {editingSlot.customPhotoUrl ? (
                    <button
                      type="button"
                      onClick={() => onClearSlotPhoto(editingSlot.uid)}
                      aria-label={copy.removeCardPhoto}
                      className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-danger/5 text-danger hover:bg-danger/10"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Quick Start Actions: Template XI + Clear Pitch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onLoadTemplateTeam}
                className="btn-tactile-navy flex h-9.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white"
              >
                <Sparkles className="size-3.5 text-pitch" />
                <span>{copy.trLoadTemplate}</span>
              </button>

              <button
                type="button"
                onClick={onClearPitch}
                disabled={filledCount === 0}
                className="flex h-9.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="size-3.5" />
                <span>{copy.trClearPitch}</span>
              </button>
            </div>

            {/* Squad Size Toggle: 15 With Bench vs 11 Starting XI Only */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.trSquadModeLabel}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateState({ showBench: true })}
                  className={cn(
                    "cursor-pointer rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors",
                    state.showBench
                      ? "border-navy bg-navy text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  )}
                >
                  {copy.trMode15WithBench}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateState({ showBench: false })}
                  className={cn(
                    "cursor-pointer rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors",
                    !state.showBench
                      ? "border-navy bg-navy text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  )}
                >
                  {copy.trMode11Only}
                </button>
              </div>
            </div>

            {/* Formation Selector (All 8 Official FPL Formations) */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.trFormationLabel}
              </span>
              <div dir="ltr" className="grid grid-cols-4 gap-1.5">
                {TEAM_REVEAL_FORMATIONS.map((f) => {
                  const active = state.formation === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => onChangeFormation(f)}
                      className={cn(
                        "cursor-pointer rounded-xl border py-2 text-xs font-black tabular-nums transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subtle 1-Line Usage Hint */}
            <p className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-micro font-medium leading-relaxed text-slate-600">
              {copy.trQuickTip}
            </p>
          </div>
        ) : null}

        {/* =================================================================
            TAB 2: CARDS (Photo/Kit · 3 Styles · Data Strip · Flags · Lang)
            ================================================================= */}
        {activeTab === "card" ? (
          <div className="space-y-4">
            {/* Global Visual Mode: Photo vs 3D Kit */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.visualModeLabel}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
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
                        "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {mode === "photo" ? (
                        <UserRound className="size-3.5" />
                      ) : (
                        <Shirt className="size-3.5" />
                      )}
                      <span>
                        {mode === "photo" ? copy.visualPhoto : copy.visualKit3d}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3 DoctorFPL Card Styles */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.cardStyleLabel}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {STUDIO_CARD_THEMES.map((theme) => {
                  const active = state.cardTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => onUpdateState({ cardTheme: theme })}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2 py-2 text-center text-micro font-bold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {cardThemeLabel(theme, copy)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Data Strip Metric */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.line2Label}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {TEAM_REVEAL_SUBLINE_OPTIONS.map((metric) => {
                  const active = state.sublineMetric === metric;
                  return (
                    <button
                      key={metric}
                      type="button"
                      onClick={() => onUpdateState({ sublineMetric: metric })}
                      className={cn(
                        "cursor-pointer truncate rounded-xl border px-2.5 py-2 text-start text-micro font-bold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {sublineLabel(metric, copy)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clean Toggles: Auto Injury Flags & Club Crest */}
            <div className="space-y-2 border-t border-slate-200/80 pt-3">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.showAvailabilityFlags}
                </span>
                <input
                  type="checkbox"
                  checked={state.showAvailabilityFlags}
                  onChange={(e) =>
                    onUpdateState({ showAvailabilityFlags: e.target.checked })
                  }
                  className="size-4 accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.showClubBadge}
                </span>
                <input
                  type="checkbox"
                  checked={state.showClubBadge}
                  onChange={(e) =>
                    onUpdateState({ showClubBadge: e.target.checked })
                  }
                  className="size-4 accent-navy"
                />
              </label>

              {/* Graphic Language */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.graphicLanguage}
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5">
                  {(["en", "ar"] as Locale[]).map((gl) => {
                    const active = state.graphicLocale === gl;
                    return (
                      <button
                        key={gl}
                        type="button"
                        onClick={() => {
                          const prevDefault = getDictionary(state.graphicLocale).studio.trDefaultHeaderTitle;
                          const nextDefault = getDictionary(gl).studio.trDefaultHeaderTitle;
                          const shouldSwapDefaultTitle =
                            state.titleText.trim() === prevDefault;
                          onUpdateState({
                            graphicLocale: gl,
                            ...(shouldSwapDefaultTitle
                              ? { titleText: nextDefault }
                              : {}),
                          });
                        }}
                        className={cn(
                          "cursor-pointer rounded-md px-2.5 py-1 text-micro font-bold transition-colors",
                          active
                            ? "bg-navy text-white shadow-xs"
                            : "text-slate-600 hover:text-navy"
                        )}
                      >
                        {gl === "en"
                          ? ("EN" /* i18n-exempt: language toggle code */)
                          : ("عربي" /* i18n-exempt: language toggle code */)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* =================================================================
            TAB 3: CANVAS (Formats · Top Broadcast HUD · 30 Studio Canvases)
            ================================================================= */}
        {activeTab === "canvas" ? (
          <div className="space-y-4">
            {/* Format Picker (4:5 Portrait default · 1:1 Square · 9:16 Story) */}
            <div>
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.canvasFormatLabel}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {TEAM_REVEAL_FORMATS.map((fmt) => {
                  const meta = STUDIO_CANVAS_FORMATS[fmt];
                  const active = state.format === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateState({ format: fmt })}
                      className={cn(
                        "flex cursor-pointer flex-col items-center justify-center rounded-xl border py-2 transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      <span dir="ltr" className="text-xs font-black">
                        {meta.ratioLabel}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 text-chip-gw font-semibold",
                          active ? "text-white/80" : "text-slate-500"
                        )}
                      >
                        {formatLabel(fmt, copy)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Top Broadcast Header Strip */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/75 p-3">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-navy-deep">
                  {copy.trHeaderBarLabel}
                </span>
                <input
                  type="checkbox"
                  checked={state.showHeader}
                  onChange={(e) =>
                    onUpdateState({ showHeader: e.target.checked })
                  }
                  className="size-4 accent-navy"
                />
              </label>

              {state.showHeader ? (
                <div className="space-y-2.5 border-t border-slate-200/80 pt-2.5">
                  {/* Editable Header Title (Clearable) */}
                  <div>
                    <label className="mb-1 block text-micro font-bold text-slate-600">
                      {copy.trHeaderTitleLabel}
                    </label>
                    <div className="relative">
                      <input
                        ref={headerTitleInputRef}
                        type="text"
                        maxLength={32}
                        value={state.titleText}
                        onChange={(e) =>
                          onUpdateState({ titleText: e.target.value })
                        }
                        placeholder={copy.trHeaderTitlePlaceholder}
                        className="h-8.5 w-full rounded-lg border border-slate-200 bg-white pe-8 ps-2.5 text-xs font-semibold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                      />
                      {state.titleText.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => onUpdateState({ titleText: "" })}
                          aria-label={copy.trClearHeaderTitle}
                          className="absolute end-1.5 top-1/2 flex size-5.5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-navy"
                        >
                          <X className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Gameweek Badge Toggle + 1..38 Stepper */}
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={state.showGwBadge}
                        onChange={(e) =>
                          onUpdateState({ showGwBadge: e.target.checked })
                        }
                        className="size-3.5 accent-navy"
                      />
                      <span className="text-micro font-bold text-slate-600">
                        {copy.trShowGwBadge}
                      </span>
                    </label>

                    {state.showGwBadge ? (
                      <div
                        dir="ltr"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState({
                              gameweekNumber: Math.max(
                                1,
                                state.gameweekNumber - 1
                              ),
                            })
                          }
                          aria-label={copy.trGwPrev}
                          className="flex size-6.5 cursor-pointer items-center justify-center rounded-md text-navy hover:bg-slate-100"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="min-w-12 text-center text-xs font-black tabular-nums text-navy-deep">
                          {copy.gwChipPrefix} {state.gameweekNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState({
                              gameweekNumber: Math.min(
                                38,
                                state.gameweekNumber + 1
                              ),
                            })
                          }
                          aria-label={copy.trGwNext}
                          className="flex size-6.5 cursor-pointer items-center justify-center rounded-md text-navy hover:bg-slate-100"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Active Chip Badge (`Off | WC | FH | BB | TC`) */}
                  <div>
                    <span className="mb-1 block text-micro font-bold text-slate-600">
                      {copy.trActiveChipLabel}
                    </span>
                    <div dir="ltr" className="grid grid-cols-5 gap-1">
                      {TEAM_REVEAL_CHIPS.map((chip: TeamRevealChip) => {
                        const active = state.activeChip === chip;
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => onUpdateState({ activeChip: chip })}
                            className={cn(
                              "cursor-pointer rounded-lg border py-1 text-micro font-black transition-colors",
                              active
                                ? chip === "none"
                                  ? "border-navy bg-navy text-white"
                                  : "border-gold bg-gold text-navy-deep"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                            )}
                          >
                            {chip === "none" ? copy.fixturesOff : chip}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Optional Stat Pills: Team Value & Bank */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateState({ showTeamValue: !state.showTeamValue })
                      }
                      className={cn(
                        "cursor-pointer rounded-lg border px-2 py-1.5 text-micro font-bold transition-colors",
                        state.showTeamValue
                          ? "border-navy bg-navy text-white"
                          : "border-slate-200 bg-white text-slate-700"
                      )}
                    >
                      {copy.trShowTeamValue}
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateState({ showBank: !state.showBank })}
                      className={cn(
                        "cursor-pointer rounded-lg border px-2 py-1.5 text-micro font-bold transition-colors",
                        state.showBank
                          ? "border-navy bg-navy text-white"
                          : "border-slate-200 bg-white text-slate-700"
                      )}
                    >
                      {copy.trShowBank}
                    </button>
                  </div>

                  {/* Optional Manual Bank Input when Bank Chip is Active */}
                  {state.showBank ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-micro font-bold text-slate-600">
                        {copy.trBankOverrideLabel}
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          dir="ltr"
                          value={
                            state.customBankTenths !== null
                              ? (state.customBankTenths / 10).toFixed(1)
                              : ""
                          }
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            if (!raw) {
                              onUpdateState({ customBankTenths: null });
                              return;
                            }
                            const num = Number.parseFloat(raw);
                            if (Number.isFinite(num) && num >= 0 && num <= 50) {
                              onUpdateState({
                                customBankTenths: Math.round(num * 10),
                              });
                            }
                          }}
                          placeholder={copy.availabilityAuto}
                          className="h-7.5 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-bold tabular-nums text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                        />
                        {state.customBankTenths !== null ? (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateState({ customBankTenths: null })
                            }
                            aria-label={copy.restoreShort}
                            className="flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-navy"
                          >
                            <RotateCcw className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Shared 30 Studio Canvas Backgrounds (100% same as Player Card!) */}
            <div className="space-y-3">
              {bgGroups.map((group) => (
                <div key={group.id}>
                  <span className="mb-1.5 block text-micro font-extrabold uppercase tracking-wider text-slate-500">
                    {group.title}
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {group.items.map((bg) => {
                      const active = state.backgroundId === bg.id;
                      const label = backgroundLabel(bg.id, copy);
                      return (
                        <button
                          key={bg.id}
                          type="button"
                          onClick={() =>
                            onUpdateState({ backgroundId: bg.id })
                          }
                          title={label}
                          className={cn(
                            "group relative h-[var(--studio-preview-thumb-h)] cursor-pointer overflow-hidden rounded-xl border-2 transition-all",
                            active
                              ? "border-pitch ring-2 ring-pitch/35"
                              : "border-slate-200/90 hover:border-navy/50"
                          )}
                        >
                          <StudioBackgroundSvg
                            backgroundId={bg.id}
                            className="size-full"
                          />
                          {active ? (
                            <span className="absolute end-1 top-1 flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-sm">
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

            {/* Custom Background Photo Upload */}
            <div className="border-t border-slate-200/80 pt-3">
              <span className="mb-1.5 block text-xs font-extrabold text-navy-deep">
                {copy.customBackgroundTitle}
              </span>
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
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => bgFileInputRef.current?.click()}
                  className="flex h-9.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-xs font-bold text-navy transition-colors hover:border-navy hover:bg-white"
                >
                  <ImagePlus className="size-4" />
                  <span>
                    {state.customBgUrl ? copy.changePhoto : copy.uploadBackground}
                  </span>
                </button>
                {state.customBgUrl ? (
                  <button
                    type="button"
                    onClick={onClearCustomBackground}
                    aria-label={copy.removeCustomBg}
                    className="flex size-9.5 cursor-pointer items-center justify-center rounded-xl border border-danger/25 bg-danger/5 text-danger hover:bg-danger/10"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
});
