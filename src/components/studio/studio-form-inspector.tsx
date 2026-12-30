"use client";

import { memo, useRef } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Check,
  ImagePlus,
  Move,
  Palette,
  RefreshCw,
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
import {
  FORM_BAR_THEMES,
  FORM_END_METRICS,
  FORM_FORMATS,
  FORM_PAST_GW_OPTIONS,
  type FormBarTheme,
  type FormCanvasFormat,
  type FormEndMetric,
  type StudioFormSlotState,
  type StudioFormState,
} from "@/lib/studio-form-types";
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_CANVAS_FORMATS,
  type StudioBackgroundId,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { cn } from "@/lib/utils";

export type StudioFormInspectorTab = "players" | "form" | "canvas";

function formatLabel(
  format: FormCanvasFormat,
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

function barThemeLabel(
  theme: FormBarTheme,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (theme) {
    case "club_color":
      return copy.formBarClub;
    case "tier_glow":
      return copy.formBarTier;
    case "fpl_green":
    default:
      return copy.formBarFplGreen;
  }
}

function endMetricLabel(
  metric: FormEndMetric,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  switch (metric) {
    case "window_total":
      return copy.formEndTotal;
    case "ownership":
      return copy.formEndOwnership;
    case "form":
      return copy.formEndForm;
    case "price":
    default:
      return copy.formEndPrice;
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

export const StudioFormInspector = memo(function StudioFormInspector({
  locale,
  activeTab,
  onTabChange,
  state,
  playerA,
  playerB,
  onUpdateState,
  onUpdateSlot,
  onUploadSlotPhoto,
  onClearSlotPhoto,
  onResetSlotPhotoTransform,
  onRequestPickSlot,
  onClearSlot,
  onFlipPlayers,
  onLoadSampleDuel,
  onUploadBackground,
  onClearCustomBackground,
  hideTabs = false,
}: {
  locale: Locale;
  activeTab: StudioFormInspectorTab;
  onTabChange: (tab: StudioFormInspectorTab) => void;
  state: StudioFormState;
  playerA: StudioPlayerItem | null;
  playerB: StudioPlayerItem | null;
  onUpdateState: (patch: Partial<StudioFormState>) => void;
  onUpdateSlot: (side: "a" | "b", patch: Partial<StudioFormSlotState>) => void;
  onUploadSlotPhoto: (side: "a" | "b", file: File) => void;
  onClearSlotPhoto: (side: "a" | "b") => void;
  onResetSlotPhotoTransform: (side: "a" | "b") => void;
  onRequestPickSlot: (side: "a" | "b") => void;
  onClearSlot: (side: "a" | "b") => void;
  onFlipPlayers: () => void;
  onLoadSampleDuel: () => void;
  onUploadBackground: (file: File) => void;
  onClearCustomBackground: () => void;
  hideTabs?: boolean;
}) {
  const copy = getDictionary(locale).studio;
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const slotAFileInputRef = useRef<HTMLInputElement | null>(null);
  const slotBFileInputRef = useRef<HTMLInputElement | null>(null);

  const bgGroups = [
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
  ] as const;

  const tabs: Array<{
    id: StudioFormInspectorTab;
    label: string;
    icon: typeof Users;
  }> = [
    { id: "players", label: copy.formTabPlayers, icon: Users },
    { id: "form", label: copy.formTabChart, icon: BarChart3 },
    { id: "canvas", label: copy.tabCanvas, icon: Palette },
  ];

  const allSlotsUseCustomPhotos =
    (playerA ? Boolean(state.slotA.customPhotoUrl) : true) &&
    (playerB ? Boolean(state.slotB.customPhotoUrl) : true) &&
    (playerA !== null || playerB !== null);

  const renderSlotCard = (
    side: "a" | "b",
    player: StudioPlayerItem | null,
    slot: StudioFormSlotState
  ) => {
    const fileRef = side === "a" ? slotAFileInputRef : slotBFileInputRef;
    const isSlotA = side === "a";
    const hasCustomPhoto = Boolean(slot.customPhotoUrl);

    return (
      <div
        key={side}
        className={cn(
          "space-y-2.5 rounded-xl border p-2.5",
          isSlotA
            ? "border-pitch/45 bg-pitch/6"
            : "border-sky-bright/45 bg-sky-bright/6"
        )}
      >
        {/* Header Row: Player identity + Pick/Swap/Remove */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "size-2.5 shrink-0 rounded-full",
                isSlotA ? "bg-pitch-strong" : "bg-sky-strong"
              )}
            />
            <span className="min-w-0 truncate text-xs font-extrabold text-navy-deep">
              {player ? (
                <bdi dir="ltr">{resolveStudioPlayerName(player, locale)}</bdi>
              ) : isSlotA ? (
                copy.formPickPlayer1
              ) : (
                copy.formPickPlayer2Optional
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onRequestPickSlot(side)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-micro font-bold text-navy hover:bg-slate-50"
            >
              <RefreshCw className="size-3" />
              <span>{player ? copy.formSwapShort : copy.formPickShort}</span>
            </button>
            {player ? (
              <button
                type="button"
                onClick={() => onClearSlot(side)}
                aria-label={copy.removePlayer}
                className="flex size-6.5 cursor-pointer items-center justify-center rounded-lg text-danger hover:bg-danger/10"
              >
                <Trash2 className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Photo Upload & Framing Controls (Shown once player is selected) */}
        {player ? (
          <div className="space-y-2 border-t border-slate-200/70 pt-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadSlotPhoto(side, file);
                e.target.value = "";
              }}
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={cn(
                  "flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-micro font-extrabold transition-colors",
                  hasCustomPhoto
                    ? "border-navy bg-navy text-white hover:bg-navy-light"
                    : "border-dashed border-navy/30 bg-white text-navy hover:border-navy/60 hover:bg-slate-50"
                )}
              >
                <ImagePlus className="size-3.5 shrink-0" />
                <span className="truncate">
                  {hasCustomPhoto
                    ? copy.formChangePhoto
                    : copy.formUploadPhoto}
                </span>
              </button>

              {hasCustomPhoto ? (
                <button
                  type="button"
                  onClick={() => onClearSlotPhoto(side)}
                  title={copy.formRemovePhoto}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-danger/25 bg-danger/5 px-2 text-micro font-bold text-danger hover:bg-danger/10"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <p className="text-micro font-medium text-slate-500">
              {hasCustomPhoto
                ? copy.formCustomPhotoActiveHint
                : copy.formStudioCanvasActiveHint}
            </p>

            {/* Zoom & Reset Framing Controls for Uploaded Photo */}
            {hasCustomPhoto ? (
              <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white p-2">
                <div className="flex items-center justify-between text-micro font-bold text-navy-deep">
                  <span className="inline-flex items-center gap-1">
                    <Move className="size-3 text-pitch-strong" />
                    <span>{copy.formPhotoZoomLabel}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums text-slate-600">
                      {Math.round(slot.photoZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => onResetSlotPhotoTransform(side)}
                      title={copy.formResetFraming}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-navy hover:bg-slate-200"
                    >
                      <RotateCcw className="size-2.5" />
                      <span>{copy.restoreShort}</span>
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2.2}
                  step={0.05}
                  value={slot.photoZoom}
                  onChange={(e) =>
                    onUpdateSlot(side, {
                      photoZoom: Number.parseFloat(e.target.value),
                    })
                  }
                  className="w-full cursor-pointer accent-navy"
                />
              </div>
            ) : null}

            {/* Optional Custom Name Override */}
            <input
              type="text"
              value={slot.customName ?? ""}
              onChange={(e) =>
                onUpdateSlot(side, { customName: e.target.value })
              }
              placeholder={resolveStudioPlayerName(player, state.graphicLocale)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-micro font-bold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
            />
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!hideTabs ? (
        <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-micro font-extrabold transition-colors",
                  active
                    ? "bg-navy text-white shadow-xs"
                    : "text-slate-600 hover:text-navy"
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pe-0.5">
        {/* =================================================================
            TAB 1: PLAYERS & CUSTOM PHOTOS (1 or 2 Players)
            ================================================================= */}
        {activeTab === "players" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-navy-deep">
                {copy.formPlayersHeading}
              </span>
              {playerA && playerB ? (
                <button
                  type="button"
                  onClick={onFlipPlayers}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-micro font-bold text-navy hover:bg-slate-50"
                >
                  <ArrowLeftRight className="size-3" />
                  <span>{copy.cmpFlipShort}</span>
                </button>
              ) : !playerA && !playerB ? (
                <button
                  type="button"
                  onClick={onLoadSampleDuel}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-pitch/40 bg-pitch/15 px-2 py-1 text-micro font-extrabold text-navy-deep hover:bg-pitch/25"
                >
                  <Sparkles className="size-3 text-pitch-strong" />
                  <span>{copy.formSampleSplit}</span>
                </button>
              ) : null}
            </div>

            {renderSlotCard("a", playerA, state.slotA)}
            {renderSlotCard("b", playerB, state.slotB)}
          </div>
        ) : null}

        {/* =================================================================
            TAB 2: FORM & BARS (GW Window, Next GW ??, Colors, Nameplate)
            ================================================================= */}
        {activeTab === "form" ? (
          <div className="space-y-4">
            {/* Past GWs Count */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.formPastGwsHeading}
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {FORM_PAST_GW_OPTIONS.map((count) => {
                  const active = state.pastGwCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => onUpdateState({ pastGwCount: count })}
                      className={cn(
                        "cursor-pointer rounded-xl border py-1.5 text-xs font-extrabold tabular-nums transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Toggles */}
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.formShowNextGw}
                </span>
                <input
                  type="checkbox"
                  checked={state.showNextGw}
                  onChange={(e) =>
                    onUpdateState({ showNextGw: e.target.checked })
                  }
                  className="size-4 cursor-pointer accent-navy"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.formShowHomeAway}
                </span>
                <input
                  type="checkbox"
                  checked={state.showHomeAway}
                  onChange={(e) =>
                    onUpdateState({ showHomeAway: e.target.checked })
                  }
                  className="size-4 cursor-pointer accent-navy"
                />
              </label>
            </div>

            {/* Bar Color Theme */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.formBarStyleHeading}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FORM_BAR_THEMES.map((theme) => {
                  const active = state.barTheme === theme;
                  return (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => onUpdateState({ barTheme: theme })}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2 py-2 text-micro font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {barThemeLabel(theme, copy)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Nameplate End Metric */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.formEndMetricHeading}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {FORM_END_METRICS.map((metric) => {
                  const active = state.endMetric === metric;
                  return (
                    <button
                      key={metric}
                      type="button"
                      onClick={() => onUpdateState({ endMetric: metric })}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2.5 py-2 text-micro font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {endMetricLabel(metric, copy)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Official Visual Mode (when no custom photo uploaded) */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.visualModeLabel}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["photo", "kit"] as StudioVisualMode[]).map((mode) => {
                  const active = state.visualMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateState({ visualMode: mode })}
                      className={cn(
                        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-micro font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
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

            {/* Graphic Language */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.graphicLanguage}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["ar", "en"] as Locale[]).map((loc) => {
                  const active = state.graphicLocale === loc;
                  return (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => onUpdateState({ graphicLocale: loc })}
                      className={cn(
                        "cursor-pointer rounded-xl border py-1.5 text-xs font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {loc === "ar" ? copy.langArabic : copy.langEnglish}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Top Title */}
            <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-xs font-bold text-navy-deep">
                  {copy.showTitle}
                </span>
                <input
                  type="checkbox"
                  checked={state.showTitle}
                  onChange={(e) =>
                    onUpdateState({ showTitle: e.target.checked })
                  }
                  className="size-4 cursor-pointer accent-navy"
                />
              </label>
              {state.showTitle ? (
                <input
                  type="text"
                  value={state.titleText}
                  onChange={(e) =>
                    onUpdateState({ titleText: e.target.value })
                  }
                  placeholder={copy.formTitlePlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                />
              ) : null}
            </div>
          </div>
        ) : null}

        {/* =================================================================
            TAB 3: CANVAS FORMAT & DOCTOR STUDIO BACKGROUNDS
            ================================================================= */}
        {activeTab === "canvas" ? (
          <div className="space-y-4">
            {/* Canvas Format */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.canvasFormatLabel}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {FORM_FORMATS.map((fmt) => {
                  const active = state.format === fmt;
                  const spec = STUDIO_CANVAS_FORMATS[fmt];
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateState({ format: fmt })}
                      className={cn(
                        "flex cursor-pointer flex-col items-start rounded-xl border px-2.5 py-2 text-start transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-navy hover:bg-slate-50"
                      )}
                    >
                      <span className="text-micro font-extrabold">
                        {formatLabel(fmt, copy)}
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "text-micro font-semibold tabular-nums",
                          active ? "text-pitch" : "text-slate-500"
                        )}
                      >
                        {spec.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {allSlotsUseCustomPhotos ? (
              <div className="rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-micro font-semibold text-navy-deep">
                {copy.formAllCustomPhotoNote}
              </div>
            ) : null}

            {/* Custom Canvas Background Upload */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.customBackgroundTitle}
              </span>
              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadBackground(file);
                  e.target.value = "";
                }}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => bgFileInputRef.current?.click()}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2 text-micro font-bold text-navy hover:border-navy hover:bg-slate-50"
                >
                  <ImagePlus className="size-3.5" />
                  <span>{copy.uploadBackground}</span>
                </button>
                {state.customBgUrl ? (
                  <button
                    type="button"
                    onClick={onClearCustomBackground}
                    className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-danger/25 bg-danger/5 px-2.5 py-2 text-micro font-bold text-danger hover:bg-danger/10"
                    aria-label={copy.removeCustomBg}
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </div>

            {/* 30 Studio Background Presets */}
            {bgGroups.map((group) => (
              <div key={group.id} className="space-y-1.5">
                <span className="block text-micro font-extrabold tracking-wide text-slate-500">
                  {group.title}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {group.items.map((preset) => {
                    const active = state.backgroundId === preset.id;
                    const label = backgroundLabel(preset.id, copy);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateState({ backgroundId: preset.id })
                        }
                        title={label}
                        className={cn(
                          "group relative h-[var(--studio-preview-thumb-h)] cursor-pointer overflow-hidden rounded-xl border-2 transition-transform active:scale-95",
                          active
                            ? "border-pitch ring-2 ring-navy/25"
                            : "border-slate-200 hover:border-navy/40"
                        )}
                      >
                        <StudioBackgroundSvg backgroundId={preset.id} />
                        {active ? (
                          <span className="absolute end-1 top-1 flex size-4.5 items-center justify-center rounded-full bg-pitch text-navy-deep shadow-xs">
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
        ) : null}
      </div>
    </div>
  );
});
