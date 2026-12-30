"use client";

import { memo, useRef } from "react";
import {
  ArrowLeftRight,
  Check,
  ImagePlus,
  Layers,
  Palette,
  RefreshCw,
  RotateCcw,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { StudioBackgroundSvg } from "@/components/studio/studio-background-svg";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  resolveCompareDefaultTitle,
  resolveCompareStatLabel,
} from "@/lib/studio-compare-layout";
import {
  COMPARE_ALL_GK_STATS,
  COMPARE_ALL_OUTFIELD_STATS,
  COMPARE_FIXTURES_OPTIONS,
  COMPARE_FORMATS,
  COMPARE_MAX_STATS,
  COMPARE_SURFACE_STYLES,
  isBothKeepersCompare,
  resolveEffectiveCompareStats,
  type CompareFormat,
  type CompareStatId,
  type CompareSurfaceStyle,
  type StudioCompareState,
} from "@/lib/studio-compare-types";
import { resolveStudioPlayerName } from "@/lib/studio-layout";
import {
  STUDIO_BACKGROUND_PRESETS,
  STUDIO_CANVAS_FORMATS,
  type StudioBackgroundId,
  type StudioPlayerItem,
  type StudioVisualMode,
} from "@/lib/studio-types";
import { cn } from "@/lib/utils";

export type StudioCompareInspectorTab = "data" | "style" | "canvas";

function formatLabel(
  format: CompareFormat,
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

function surfaceLabel(
  style: CompareSurfaceStyle,
  copy: ReturnType<typeof getDictionary>["studio"]
): string {
  return style === "split_broadcast"
    ? copy.cmpSurfaceSplit
    : copy.cmpSurfaceGlass;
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

export const StudioCompareInspector = memo(function StudioCompareInspector({
  locale,
  activeTab,
  onTabChange,
  state,
  playerA,
  playerB,
  currentGwId,
  onUpdateState,
  onToggleStat,
  onResetStats,
  onRequestPickSlot,
  onClearSlot,
  onFlipPlayers,
  onLoadSampleDuel,
  onUploadBackground,
  onClearCustomBackground,
  hideTabs = false,
}: {
  locale: Locale;
  activeTab: StudioCompareInspectorTab;
  onTabChange: (tab: StudioCompareInspectorTab) => void;
  state: StudioCompareState;
  playerA: StudioPlayerItem | null;
  playerB: StudioPlayerItem | null;
  currentGwId: number | null;
  onUpdateState: (patch: Partial<StudioCompareState>) => void;
  onToggleStat: (statId: CompareStatId) => void;
  onResetStats: () => void;
  onRequestPickSlot: (slot: "a" | "b") => void;
  onClearSlot: (slot: "a" | "b") => void;
  onFlipPlayers: () => void;
  onLoadSampleDuel: () => void;
  onUploadBackground: (file: File) => void;
  onClearCustomBackground: () => void;
  hideTabs?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.studio;
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const bothKeepers = isBothKeepersCompare(playerA, playerB);
  const availableStats = bothKeepers
    ? COMPARE_ALL_GK_STATS
    : COMPARE_ALL_OUTFIELD_STATS;
  const effectiveStats = resolveEffectiveCompareStats(state, playerA, playerB);
  const effectiveSet = new Set(effectiveStats);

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
    id: StudioCompareInspectorTab;
    label: string;
    icon: typeof SlidersHorizontal;
  }> = [
    { id: "data", label: copy.cmpTabData, icon: SlidersHorizontal },
    { id: "style", label: copy.cmpTabStyle, icon: Layers },
    { id: "canvas", label: copy.tabCanvas, icon: Palette },
  ];

  const resolvedPlaceholderTitle = resolveCompareDefaultTitle(
    state.graphicLocale,
    getDictionary(state.graphicLocale),
    currentGwId
  );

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
            TAB 1: DATA (Selected Players, Selectable Stats, Fixtures, Toggles)
            ================================================================= */}
        {activeTab === "data" ? (
          <div className="space-y-4">
            {/* Selected Players Duel Control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-navy-deep">
                  {copy.cmpPlayersHeading}
                </span>
                <div className="flex items-center gap-1.5">
                  {playerA || playerB ? (
                    <button
                      type="button"
                      onClick={onFlipPlayers}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-micro font-bold text-navy hover:bg-slate-50"
                    >
                      <ArrowLeftRight className="size-3" />
                      <span>{copy.cmpFlipShort}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onLoadSampleDuel}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-pitch/40 bg-pitch/15 px-2 py-1 text-micro font-extrabold text-navy-deep hover:bg-pitch/25"
                    >
                      <Sparkles className="size-3 text-pitch-strong" />
                      <span>{copy.cmpSampleDuel}</span>
                    </button>
                  )}
                </div>
              </div>

              {(["a", "b"] as const).map((side) => {
                const p = side === "a" ? playerA : playerB;
                return (
                  <div
                    key={side}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2",
                      side === "a"
                        ? "border-pitch/45 bg-pitch/8"
                        : "border-sky-bright/45 bg-sky-bright/8"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "size-2.5 shrink-0 rounded-full",
                          side === "a" ? "bg-pitch-strong" : "bg-sky-strong"
                        )}
                      />
                      <span className="min-w-0 truncate text-xs font-extrabold text-navy-deep">
                        {p ? (
                          <bdi dir="ltr">
                            {resolveStudioPlayerName(p, locale)}
                          </bdi>
                        ) : side === "a" ? (
                          copy.cmpPickPlayerA
                        ) : (
                          copy.cmpPickPlayerB
                        )}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onRequestPickSlot(side)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-micro font-bold text-navy hover:bg-slate-50"
                      >
                        <RefreshCw className="size-3" />
                        <span>{p ? copy.swapPlayer : copy.addPlayerShort}</span>
                      </button>
                      {p ? (
                        <button
                          type="button"
                          onClick={() => onClearSlot(side)}
                          aria-label={copy.removePlayer}
                          className="flex size-7 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-white text-danger hover:bg-danger/10"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Upcoming Fixtures Horizon */}
            <div className="space-y-1.5 border-t border-slate-200/80 pt-3">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.fixturesStripLabel}
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {COMPARE_FIXTURES_OPTIONS.map((cnt) => {
                  const active = state.fixturesCount === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => onUpdateState({ fixturesCount: cnt })}
                      className={cn(
                        "cursor-pointer rounded-xl border py-1.5 text-micro font-extrabold tabular-nums transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {cnt === 0
                        ? copy.fixturesOff
                        : format(copy.cmpFixturesCountPill, { count: cnt })}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selectable Statistics Checklist (up to 8) */}
            <div className="space-y-2 border-t border-slate-200/80 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-navy-deep">
                  {copy.cmpStatsSection}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold tabular-nums text-slate-600">
                    {effectiveStats.length}/{COMPARE_MAX_STATS}
                  </span>
                  {state.customStatsActive ? (
                    <button
                      type="button"
                      onClick={onResetStats}
                      title={copy.restoreShort}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-micro font-bold text-slate-600 hover:text-navy"
                    >
                      <RotateCcw className="size-3" />
                      <span>{copy.restoreShort}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {availableStats.map((statId) => {
                  const checked = effectiveSet.has(statId);
                  const disabled =
                    !checked && effectiveStats.length >= COMPARE_MAX_STATS;
                  const label = resolveCompareStatLabel(
                    statId,
                    dictionary,
                    currentGwId
                  );
                  return (
                    <button
                      key={statId}
                      type="button"
                      disabled={disabled}
                      onClick={() => onToggleStat(statId)}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-start text-micro font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                        checked
                          ? "border-navy bg-navy text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      <span className="truncate">{label}</span>
                      {checked ? (
                        <Check className="size-3 shrink-0 text-pitch" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Extra Broadcast Ribbons */}
            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200/80 pt-3">
              <button
                type="button"
                onClick={() =>
                  onUpdateState({ showSetPieces: !state.showSetPieces })
                }
                className={cn(
                  "cursor-pointer rounded-xl border px-2.5 py-2 text-micro font-bold transition-colors",
                  state.showSetPieces
                    ? "border-navy bg-navy text-white"
                    : "border-slate-200 bg-white text-slate-700"
                )}
              >
                {copy.cmpShowSetPieces}
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateState({
                    showAvailabilityFlags: !state.showAvailabilityFlags,
                  })
                }
                className={cn(
                  "cursor-pointer rounded-xl border px-2.5 py-2 text-micro font-bold transition-colors",
                  state.showAvailabilityFlags
                    ? "border-navy bg-navy text-white"
                    : "border-slate-200 bg-white text-slate-700"
                )}
              >
                {copy.showAvailabilityFlags}
              </button>
            </div>
          </div>
        ) : null}

        {/* =================================================================
            TAB 2: STYLE (Surface, Photo/Kit, Language, Title)
            ================================================================= */}
        {activeTab === "style" ? (
          <div className="space-y-4">
            {/* Surface Theme: Split Broadcast vs Broadcast Glass */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.cmpSurfaceSection}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {COMPARE_SURFACE_STYLES.map((style) => {
                  const active = state.surfaceStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      onClick={() => onUpdateState({ surfaceStyle: style })}
                      className={cn(
                        "cursor-pointer rounded-xl border px-2.5 py-2 text-xs font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {surfaceLabel(style, copy)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player Visual: Photo vs 3D Kit */}
            <div className="space-y-1.5 border-t border-slate-200/80 pt-3">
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
                        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-extrabold transition-colors",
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

            {/* Independent Graphic Language */}
            <div className="space-y-1.5 border-t border-slate-200/80 pt-3">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.graphicLanguage}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(["en", "ar"] as const).map((lang) => {
                  const active = state.graphicLocale === lang;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => onUpdateState({ graphicLocale: lang })}
                      className={cn(
                        "cursor-pointer rounded-xl border py-2 text-xs font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      {lang === "ar" ? copy.langArabic : copy.langEnglish}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Custom Header Title */}
            <div className="space-y-2 border-t border-slate-200/80 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-navy-deep">
                  {copy.showTitle}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateState({ showTitle: !state.showTitle })}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1 text-micro font-extrabold transition-colors",
                    state.showTitle
                      ? "bg-pitch text-navy-deep"
                      : "bg-slate-200 text-slate-600"
                  )}
                >
                  {state.showTitle ? copy.toggleOn : copy.toggleOff}
                </button>
              </div>

              {state.showTitle ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={46}
                    value={state.titleText}
                    onChange={(e) =>
                      onUpdateState({ titleText: e.target.value })
                    }
                    placeholder={resolvedPlaceholderTitle}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-navy-deep placeholder:text-slate-400 focus:border-navy focus:outline-none"
                  />
                  {state.titleText ? (
                    <button
                      type="button"
                      onClick={() => onUpdateState({ titleText: "" })}
                      aria-label={copy.restoreShort}
                      className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-navy"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* =================================================================
            TAB 3: CANVAS (4 Formats + 30 Studio Backgrounds + Custom Upload)
            ================================================================= */}
        {activeTab === "canvas" ? (
          <div className="space-y-4">
            {/* Aspect Ratio Selector */}
            <div className="space-y-1.5">
              <span className="block text-xs font-extrabold text-navy-deep">
                {copy.canvasFormatLabel}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {COMPARE_FORMATS.map((fmt) => {
                  const active = state.format === fmt;
                  const meta = STUDIO_CANVAS_FORMATS[fmt];
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => onUpdateState({ format: fmt })}
                      className={cn(
                        "flex cursor-pointer items-center justify-between rounded-xl border px-2.5 py-2 text-xs font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      )}
                    >
                      <span>{formatLabel(fmt, copy)}</span>
                      <span
                        dir="ltr"
                        className={cn(
                          "rounded-md px-1.5 py-0.5 text-micro font-bold tabular-nums",
                          active
                            ? "bg-white/15 text-pitch"
                            : "bg-slate-100 text-slate-500"
                        )}
                      >
                        {meta.ratioLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Shared 30 Studio Canvas Backgrounds */}
            <div className="space-y-3 border-t border-slate-200/80 pt-3">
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

            {/* Custom Background Upload */}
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
                    {state.customBgUrl
                      ? copy.changePhoto
                      : copy.uploadBackground}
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
