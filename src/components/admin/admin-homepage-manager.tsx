"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  resetHomepageConfigAction,
  saveHomepageConfigAction,
} from "@/actions/admin-homepage";
import { localePath } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeAccentTone,
  HomeCustomSlide,
  HomeLayoutMode,
  HomepageConfig,
  HomeSectionId,
} from "@/lib/homepage-config";
import { cn } from "@/lib/utils";
import type { AdminHomepageEditorBootstrap } from "@/server/services/homepage";

type StudioTab = "layout" | "carousel" | "cards";

const TONE_OPTIONS: readonly HomeAccentTone[] = [
  "pitch",
  "sky",
  "gold",
  "danger",
];

function TogglePill({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all",
        checked
          ? "border-pitch-strong/40 bg-pitch-soft text-pitch-strong"
          : "border-border bg-muted/60 text-muted-foreground hover:text-navy"
      )}
    >
      <span
        className={cn(
          "size-2 rounded-full",
          checked ? "bg-pitch-strong" : "bg-muted-foreground/50"
        )}
      />
      <span>{label}</span>
    </button>
  );
}

export function AdminHomepageManager({
  initialData,
}: {
  initialData: AdminHomepageEditorBootstrap;
}) {
  const dict = getDictionary("ar");
  const enHomeV2 = getDictionary("en").home.v2;
  const arHomeV2 = dict.home.v2;
  const copy = dict.admin.homepageStudio;

  const seedPrompts = (cfg: HomepageConfig): HomepageConfig => {
    if (cfg.toolkit.askPrompts.length > 0) return cfg;
    return {
      ...cfg,
      toolkit: {
        ...cfg.toolkit,
        askPrompts: [
          {
            id: "captain",
            labelAr: arHomeV2.defaultPromptCaptain,
            labelEn: enHomeV2.defaultPromptCaptain,
          },
          {
            id: "transfers",
            labelAr: arHomeV2.defaultPromptTransfers,
            labelEn: enHomeV2.defaultPromptTransfers,
          },
          {
            id: "differentials",
            labelAr: arHomeV2.defaultPromptDifferentials,
            labelEn: enHomeV2.defaultPromptDifferentials,
          },
        ],
      },
    };
  };

  const [config, setConfig] = useState<HomepageConfig>(() =>
    seedPrompts(initialData.config)
  );
  const [activeTab, setActiveTab] = useState<StudioTab>("layout");
  const [uploadingSlideId, setUploadingSlideId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleExpectedTabChange = (val: string) => {
    const next =
      val === "goalProb" || val === "differentials" ? val : "cleanSheet";
    setConfig((prev) => ({
      ...prev,
      intelligence: { ...prev.intelligence, defaultExpectedTab: next },
    }));
  };

  const handlePlayersTabChange = (val: string) => {
    const next = val === "dreamTeam" ? "dreamTeam" : "form";
    setConfig((prev) => ({
      ...prev,
      intelligence: { ...prev.intelligence, defaultPlayersTab: next },
    }));
  };

  const updateAskPromptAr = (idx: number, value: string) =>
    updateAskPrompt(idx, "labelAr", value);
  const updateAskPromptEn = (idx: number, value: string) =>
    updateAskPrompt(idx, "labelEn", value);

  const sectionLabel = (id: HomeSectionId): { title: string; desc: string } => {
    switch (id) {
      case "hero":
        return { title: copy.secHeroTitle, desc: copy.secHeroDesc };
      case "planner":
        return { title: copy.secPlannerTitle, desc: copy.secPlannerDesc };
      case "matchday":
        return { title: copy.secMatchdayTitle, desc: copy.secMatchdayDesc };
      case "intelligence":
        return { title: copy.secIntelTitle, desc: copy.secIntelDesc };
      case "insider":
        return { title: copy.secInsiderTitle, desc: copy.secInsiderDesc };
      case "toolkit":
        return { title: copy.secToolkitTitle, desc: copy.secToolkitDesc };
    }
  };

  const toneLabel = (tone: HomeAccentTone): string => {
    switch (tone) {
      case "pitch":
        return copy.tonePitch;
      case "sky":
        return copy.toneSky;
      case "gold":
        return copy.toneGold;
      case "danger":
        return copy.toneDanger;
    }
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    setConfig((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.sections.length) return prev;
      const next = [...prev.sections];
      const tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      return { ...prev, sections: next };
    });
  };

  const toggleSection = (id: HomeSectionId) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id === id ? { ...s, enabled: !s.enabled } : s
      ),
    }));
  };

  const togglePinnedArticle = (articleId: string) => {
    setConfig((prev) => {
      const current = prev.carousel.pinnedArticleIds;
      const exists = current.includes(articleId);
      const nextIds = exists
        ? current.filter((id) => id !== articleId)
        : [...current, articleId].slice(0, 8);
      return {
        ...prev,
        carousel: { ...prev.carousel, pinnedArticleIds: nextIds },
      };
    });
  };

  const addCustomSlide = () => {
    const id = `slide-${Date.now().toString(36)}`;
    const newSlide: HomeCustomSlide = {
      id,
      enabled: true,
      badgeAr: copy.customSlideDefaultBadgeAr,
      badgeEn: copy.customSlideDefaultBadgeEn,
      titleAr: "",
      titleEn: "",
      subtitleAr: "",
      subtitleEn: "",
      ctaLabelAr: copy.customSlideDefaultCtaAr,
      ctaLabelEn: copy.customSlideDefaultCtaEn,
      href: "/planner",
      imageUrl: null,
      accent: "pitch",
    };
    setConfig((prev) => ({
      ...prev,
      carousel: {
        ...prev.carousel,
        customSlides: [...prev.carousel.customSlides, newSlide].slice(0, 6),
      },
    }));
  };

  const updateCustomSlide = (
    slideId: string,
    patch: Partial<HomeCustomSlide>
  ) => {
    setConfig((prev) => ({
      ...prev,
      carousel: {
        ...prev.carousel,
        customSlides: prev.carousel.customSlides.map((s) =>
          s.id === slideId ? { ...s, ...patch } : s
        ),
      },
    }));
  };

  const removeCustomSlide = (slideId: string) => {
    setConfig((prev) => ({
      ...prev,
      carousel: {
        ...prev.carousel,
        customSlides: prev.carousel.customSlides.filter((s) => s.id !== slideId),
      },
    }));
  };

  const handleUploadSlideImage = async (slideId: string, file: File) => {
    setUploadingSlideId(slideId);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("folder", "covers");
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: form,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        media?: { url?: string };
      };
      if (!res.ok || !json.ok || !json.media?.url) {
        toast.error(copy.uploadFailed);
        return;
      }
      updateCustomSlide(slideId, { imageUrl: json.media.url });
      toast.success(copy.uploadSuccess);
    } catch {
      toast.error(copy.uploadFailed);
    } finally {
      setUploadingSlideId(null);
    }
  };

  const toggleExclusiveSlug = (slug: string) => {
    setConfig((prev) => {
      const cur = prev.insider.pinnedExclusiveSlugs;
      const exists = cur.includes(slug);
      const next = exists
        ? cur.filter((s) => s !== slug)
        : [...cur, slug].slice(0, 4);
      return {
        ...prev,
        insider: { ...prev.insider, pinnedExclusiveSlugs: next },
      };
    });
  };

  const updateAskPrompt = (
    idx: number,
    field: "labelAr" | "labelEn",
    value: string
  ) => {
    setConfig((prev) => ({
      ...prev,
      toolkit: {
        ...prev.toolkit,
        askPrompts: prev.toolkit.askPrompts.map((p, i) =>
          i === idx ? { ...p, [field]: value } : p
        ),
      },
    }));
  };

  const handleSave = () => {
    startTransition(async () => {
      const res = await saveHomepageConfigAction(config);
      if (res.ok) {
        setConfig(res.config);
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  const handleReset = () => {
    startTransition(async () => {
      const res = await resetHomepageConfigAction();
      if (res.ok) {
        setConfig(seedPrompts(res.config));
        toast.success(res.message);
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Studio Header */}
      <div className="rounded-3xl bg-navy-deep p-5 text-white shadow-lg sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-pitch/18 text-pitch">
              <LayoutDashboard aria-hidden="true" className="size-6" />
            </span>
            <div>
              <h1 className="font-heading text-xl font-extrabold text-white sm:text-2xl">
                {copy.pageTitle}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-white/75 sm:text-sm">
                {copy.pageSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={localePath("ar", "/")}
              target="_blank"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/18 bg-white/8 px-3.5 text-xs font-extrabold text-white transition-colors hover:bg-white/15"
            >
              <span>{copy.previewHomeBtn}</span>
              <ExternalLink aria-hidden="true" className="size-3.5 text-pitch" />
            </Link>

            <button
              type="button"
              disabled={isPending}
              onClick={handleReset}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-white/18 bg-white/8 px-3.5 text-xs font-extrabold text-white/90 transition-colors hover:bg-white/15 disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              <span>{copy.resetBtn}</span>
            </button>

            <button
              type="button"
              disabled={isPending}
              onClick={handleSave}
              className="btn-tactile-pitch inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-5 text-xs font-extrabold disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Save aria-hidden="true" className="size-4" />
              )}
              <span>{copy.saveBtn}</span>
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-white/8 p-1.5">
          {(
            [
              {
                key: "layout",
                label: copy.tabLayout,
                icon: LayoutDashboard,
              },
              {
                key: "carousel",
                label: copy.tabCarousel,
                icon: Sparkles,
              },
              {
                key: "cards",
                label: copy.tabCards,
                icon: SlidersHorizontal,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold transition-all sm:text-sm",
                  active
                    ? "bg-pitch text-navy-deep shadow-xs"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Layout Mode & Section Ordering */}
      {activeTab === "layout" ? (
        <div className="space-y-6">
          {/* Smart Layout Mode */}
          <div className="news-card-shell rounded-2xl p-5">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {copy.modeSectionTitle}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {copy.modeSectionDesc}
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  {
                    id: "auto",
                    title: copy.modeAutoTitle,
                    desc: copy.modeAutoDesc,
                  },
                  {
                    id: "pre_deadline",
                    title: copy.modePreTitle,
                    desc: copy.modePreDesc,
                  },
                  {
                    id: "live_matchday",
                    title: copy.modeLiveTitle,
                    desc: copy.modeLiveDesc,
                  },
                  {
                    id: "custom",
                    title: copy.modeCustomTitle,
                    desc: copy.modeCustomDesc,
                  },
                ] as Array<{ id: HomeLayoutMode; title: string; desc: string }>
              ).map((m) => {
                const selected = config.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, mode: m.id }))}
                    className={cn(
                      "flex cursor-pointer flex-col items-start rounded-2xl border p-4 text-start transition-all",
                      selected
                        ? "border-pitch-strong bg-pitch-soft/60 shadow-xs"
                        : "border-border bg-card hover:border-sky-strong/40"
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="font-heading text-sm font-extrabold text-navy">
                        {m.title}
                      </span>
                      {selected ? (
                        <span className="inline-flex size-5 items-center justify-center rounded-full bg-pitch-strong text-white">
                          <Check aria-hidden="true" className="size-3" />
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                      {m.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section Visibility & Custom Order */}
          <div className="news-card-shell rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-base font-extrabold text-navy">
                  {copy.sectionsListTitle}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {copy.sectionsListDesc}
                </p>
              </div>
              {config.mode !== "custom" ? (
                <span className="rounded-full bg-sky/12 px-3 py-1 text-micro font-extrabold text-sky-strong">
                  {copy.sectionsCustomOrderHint}
                </span>
              ) : null}
            </div>

            <div className="mt-4 space-y-2.5">
              {config.sections.map((sec, idx) => {
                const info = sectionLabel(sec.id);
                return (
                  <div
                    key={sec.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors",
                      sec.enabled
                        ? "border-border bg-card"
                        : "border-border/60 bg-muted/40 opacity-75"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        dir="ltr"
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-navy font-heading text-xs font-extrabold text-pitch"
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <p className="font-heading text-sm font-extrabold text-navy">
                          {info.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {info.desc}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        aria-label={copy.moveUpAria}
                        className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-muted/50 text-navy hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowUp aria-hidden="true" className="size-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.sections.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        aria-label={copy.moveDownAria}
                        className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-muted/50 text-navy hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowDown aria-hidden="true" className="size-4" />
                      </button>
                      <TogglePill
                        checked={sec.enabled}
                        onChange={() => toggleSection(sec.id)}
                        label={sec.enabled ? copy.statusEnabled : copy.statusHidden}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: Hero Carousel & Live Ticker */}
      {activeTab === "carousel" ? (
        <div className="space-y-6">
          {/* Top Ticker Settings */}
          <div className="news-card-shell rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-heading text-base font-extrabold text-navy">
                  {copy.tickerCardTitle}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {copy.tickerCardDesc}
                </p>
              </div>
              <TogglePill
                checked={config.ticker.enabled}
                onChange={(enabled) =>
                  setConfig((prev) => ({
                    ...prev,
                    ticker: { ...prev.ticker, enabled },
                  }))
                }
                label={
                  config.ticker.enabled ? copy.statusEnabled : copy.statusHidden
                }
              />
            </div>

            {config.ticker.enabled ? (
              <div className="space-y-4 border-t border-border pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1">
                    {(["auto", "custom"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, mode },
                          }))
                        }
                        className={cn(
                          "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-extrabold",
                          config.ticker.mode === mode
                            ? "bg-navy text-white"
                            : "text-muted-foreground hover:text-navy"
                        )}
                      >
                        {mode === "auto"
                          ? copy.tickerModeAuto
                          : copy.tickerModeCustom}
                      </button>
                    ))}
                  </div>

                  {config.ticker.mode === "custom" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {TONE_OPTIONS.map((tone) => (
                        <button
                          key={tone}
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              ticker: { ...prev.ticker, tone },
                            }))
                          }
                          className={cn(
                            "cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold",
                            config.ticker.tone === tone
                              ? "border-navy bg-navy text-white"
                              : "border-border bg-card text-navy"
                          )}
                        >
                          {toneLabel(tone)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {config.ticker.mode === "custom" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-navy">
                        {copy.tickerTextArLabel}
                      </label>
                      <input
                        type="text"
                        value={config.ticker.textAr}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, textAr: e.target.value },
                          }))
                        }
                        placeholder={copy.tickerTextArPlaceholder}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-navy focus:border-sky-strong focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-navy">
                        {copy.tickerTextEnLabel}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={config.ticker.textEn}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, textEn: e.target.value },
                          }))
                        }
                        placeholder={copy.tickerTextEnPlaceholder}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-navy focus:border-sky-strong focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-navy">
                        {copy.tickerCtaArLabel}
                      </label>
                      <input
                        type="text"
                        value={config.ticker.ctaLabelAr}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: {
                              ...prev.ticker,
                              ctaLabelAr: e.target.value,
                            },
                          }))
                        }
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-navy focus:border-sky-strong focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-navy">
                        {copy.tickerHrefLabel}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={config.ticker.href}
                        onChange={(e) =>
                          setConfig((prev) => ({
                            ...prev,
                            ticker: { ...prev.ticker, href: e.target.value },
                          }))
                        }
                        placeholder={copy.tickerHrefPlaceholder}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-navy focus:border-sky-strong focus:outline-none"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Hero Carousel Config */}
          <div className="news-card-shell rounded-2xl p-5 space-y-5">
            <div>
              <h2 className="font-heading text-base font-extrabold text-navy">
                {copy.carouselCardTitle}
              </h2>
              <p className="text-xs text-muted-foreground">
                {copy.carouselCardDesc}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-navy">
                  {copy.carouselSourceLabel}
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/60 p-1">
                  {(
                    [
                      { id: "auto", label: copy.carouselSourceAuto },
                      { id: "hybrid", label: copy.carouselSourceHybrid },
                      { id: "manual", label: copy.carouselSourceManual },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          carousel: { ...prev.carousel, source: opt.id },
                        }))
                      }
                      className={cn(
                        "cursor-pointer rounded-lg py-1.5 text-micro font-extrabold",
                        config.carousel.source === opt.id
                          ? "bg-navy text-white"
                          : "text-muted-foreground hover:text-navy"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-navy">
                  {copy.carouselMaxSlidesLabel}
                </label>
                <input
                  type="number"
                  min={3}
                  max={8}
                  value={config.carousel.maxSlides}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      carousel: {
                        ...prev.carousel,
                        maxSlides: Number(e.target.value) || 5,
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold tabular-nums text-navy"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-navy">
                  {copy.carouselAutoplayLabel}
                </label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={config.carousel.autoPlaySeconds}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      carousel: {
                        ...prev.carousel,
                        autoPlaySeconds: Number(e.target.value) || 0,
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold tabular-nums text-navy"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <TogglePill
                checked={config.carousel.includeQuickPosts}
                onChange={(includeQuickPosts) =>
                  setConfig((prev) => ({
                    ...prev,
                    carousel: { ...prev.carousel, includeQuickPosts },
                  }))
                }
                label={copy.carouselIncludeQuickPosts}
              />
            </div>

            {/* Pinned Editorial Picker */}
            {config.carousel.source !== "auto" ? (
              <div className="space-y-2.5 border-t border-border pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-navy">
                    {format(copy.carouselPinnedTitle, {
                      count: config.carousel.pinnedArticleIds.length,
                    })}
                  </p>
                </div>
                <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                  {initialData.articles.map((art) => {
                    const idx = config.carousel.pinnedArticleIds.indexOf(art.id);
                    const pinned = idx >= 0;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => togglePinnedArticle(art.id)}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 text-start transition-all",
                          pinned
                            ? "border-pitch-strong bg-pitch-soft/60"
                            : "border-border bg-card hover:border-sky-strong/40"
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-navy">
                            {art.titleAr}
                          </p>
                          <p className="text-micro font-semibold text-muted-foreground">
                            {art.kind}
                          </p>
                        </div>
                        {pinned ? (
                          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-pitch-strong text-micro font-extrabold text-white">
                            {idx + 1}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Custom Promo Slides Builder */}
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-heading text-sm font-extrabold text-navy">
                    {copy.customSlidesTitle}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {copy.customSlidesDesc}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={config.carousel.customSlides.length >= 6}
                  onClick={addCustomSlide}
                  className="btn-tactile-navy inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold disabled:opacity-45"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  <span>{copy.addCustomSlideBtn}</span>
                </button>
              </div>

              {config.carousel.customSlides.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border bg-muted/35 p-4 text-center text-xs font-semibold text-muted-foreground">
                  {copy.customSlidesEmpty}
                </p>
              ) : (
                <div className="space-y-4">
                  {config.carousel.customSlides.map((slide, sIdx) => (
                    <div
                      key={slide.id}
                      className="space-y-3 rounded-2xl border border-border bg-muted/25 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-heading text-xs font-extrabold text-navy">
                          {format(copy.customSlideNumber, { index: sIdx + 1 })}
                        </span>
                        <div className="flex items-center gap-2">
                          <TogglePill
                            checked={slide.enabled}
                            onChange={(enabled) =>
                              updateCustomSlide(slide.id, { enabled })
                            }
                            label={
                              slide.enabled
                                ? copy.statusEnabled
                                : copy.statusHidden
                            }
                          />
                          <button
                            type="button"
                            onClick={() => removeCustomSlide(slide.id)}
                            aria-label={copy.deleteSlideAria}
                            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger hover:bg-danger hover:text-white"
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          value={slide.titleAr}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, {
                              titleAr: e.target.value,
                            })
                          }
                          placeholder={copy.slideTitleArPh}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold text-navy"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={slide.titleEn}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, {
                              titleEn: e.target.value,
                            })
                          }
                          placeholder={copy.slideTitleEnPh}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-bold text-navy"
                        />
                        <input
                          type="text"
                          value={slide.subtitleAr}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, {
                              subtitleAr: e.target.value,
                            })
                          }
                          placeholder={copy.slideSubArPh}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-navy"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={slide.subtitleEn}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, {
                              subtitleEn: e.target.value,
                            })
                          }
                          placeholder={copy.slideSubEnPh}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-navy"
                        />
                        <input
                          type="text"
                          value={slide.badgeAr}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, {
                              badgeAr: e.target.value,
                            })
                          }
                          placeholder={copy.slideBadgeArPh}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-navy"
                        />
                        <input
                          type="text"
                          dir="ltr"
                          value={slide.href}
                          onChange={(e) =>
                            updateCustomSlide(slide.id, { href: e.target.value })
                          }
                          placeholder={copy.slideHrefPlaceholder}
                          className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-navy"
                        />
                      </div>

                      {/* Image Upload & Accent Picker */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-extrabold text-navy hover:bg-muted">
                            {uploadingSlideId === slide.id ? (
                              <Loader2
                                aria-hidden="true"
                                className="size-3.5 animate-spin"
                              />
                            ) : (
                              <ImagePlus aria-hidden="true" className="size-3.5" />
                            )}
                            <span>{copy.uploadCoverBtn}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleUploadSlideImage(slide.id, f);
                              }}
                            />
                          </label>
                          {slide.imageUrl ? (
                            <span className="rounded-lg bg-pitch-soft px-2.5 py-1 text-micro font-extrabold text-pitch-strong">
                              {copy.coverUploadedBadge}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1">
                          {TONE_OPTIONS.map((tone) => (
                            <button
                              key={tone}
                              type="button"
                              onClick={() =>
                                updateCustomSlide(slide.id, { accent: tone })
                              }
                              className={cn(
                                "cursor-pointer rounded-lg border px-2 py-1 text-micro font-bold",
                                slide.accent === tone
                                  ? "border-navy bg-navy text-white"
                                  : "border-border bg-card text-navy"
                              )}
                            >
                              {toneLabel(tone)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: Cards & Data Pinning */}
      {activeTab === "cards" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Live Rank Widget */}
          <div className="news-card-shell space-y-3 rounded-2xl p-5">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {copy.liveWidgetCardTitle}
            </h2>
            <div className="flex flex-wrap gap-2">
              <TogglePill
                checked={config.liveWidget.enabled}
                onChange={(enabled) =>
                  setConfig((prev) => ({
                    ...prev,
                    liveWidget: { ...prev.liveWidget, enabled },
                  }))
                }
                label={copy.liveWidgetEnable}
              />
              <TogglePill
                checked={config.liveWidget.showGlobalStats}
                onChange={(showGlobalStats) =>
                  setConfig((prev) => ({
                    ...prev,
                    liveWidget: { ...prev.liveWidget, showGlobalStats },
                  }))
                }
                label={copy.liveWidgetShowGlobal}
              />
              <TogglePill
                checked={config.liveWidget.allowQuickLookup}
                onChange={(allowQuickLookup) =>
                  setConfig((prev) => ({
                    ...prev,
                    liveWidget: { ...prev.liveWidget, allowQuickLookup },
                  }))
                }
                label={copy.liveWidgetAllowLookup}
              />
            </div>
          </div>

          {/* Planner Spotlight Pinning */}
          <div className="news-card-shell space-y-3 rounded-2xl p-5">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {copy.plannerCardTitle}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.plannerCaptainPinLabel}
                </label>
                <select
                  value={config.plannerCard.pinnedCaptainId ?? ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      plannerCard: {
                        ...prev.plannerCard,
                        pinnedCaptainId: e.target.value
                          ? Number(e.target.value)
                          : null,
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="">{copy.autoByXptsOption}</option>
                  {initialData.topPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.webNameAr ?? p.webName} ({p.teamShort} · {p.gwXpts})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.plannerDiffPinLabel}
                </label>
                <select
                  value={config.plannerCard.pinnedDifferentialId ?? ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      plannerCard: {
                        ...prev.plannerCard,
                        pinnedDifferentialId: e.target.value
                          ? Number(e.target.value)
                          : null,
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="">{copy.autoByXptsOption}</option>
                  {initialData.topPlayers
                    .filter((p) => p.selectedByPercent <= 15)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.webNameAr ?? p.webName} ({p.selectedByPercent}%)
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </div>

          {/* Matchday & Intelligence Defaults */}
          <div className="news-card-shell space-y-4 rounded-2xl p-5">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {copy.dataDefaultsCardTitle}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.matchdayDefaultTabLabel}
                </label>
                <select
                  value={config.matchday.defaultTab}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      matchday: {
                        ...prev.matchday,
                        defaultTab:
                          e.target.value === "fdr" ? "fdr" : "fixtures",
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="fixtures">{copy.optFixtures}</option>
                  <option value="fdr">{copy.optFdr}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.expectedDefaultTabLabel}
                </label>
                <select
                  value={config.intelligence.defaultExpectedTab}
                  onChange={(e) => handleExpectedTabChange(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="cleanSheet">{copy.optCleanSheet}</option>
                  <option value="goalProb">{copy.optGoalProb}</option>
                  <option value="differentials">{copy.optDiffs}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.priceDefaultTabLabel}
                </label>
                <select
                  value={config.intelligence.defaultPriceTab}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      intelligence: {
                        ...prev.intelligence,
                        defaultPriceTab:
                          e.target.value === "fallers" ? "fallers" : "risers",
                      },
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="risers">{copy.optRisers}</option>
                  <option value="fallers">{copy.optFallers}</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-navy">
                  {copy.playersDefaultTabLabel}
                </label>
                <select
                  value={config.intelligence.defaultPlayersTab}
                  onChange={(e) => handlePlayersTabChange(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                >
                  <option value="form">{copy.optHotForm}</option>
                  <option value="dreamTeam">{copy.optDreamTeam}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Insider Hub & Exclusive Teams Pinning */}
          <div className="news-card-shell space-y-4 rounded-2xl p-5">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {copy.insiderCardTitle}
            </h2>

            <div className="flex flex-wrap gap-2">
              <TogglePill
                checked={config.insider.showLineups}
                onChange={(showLineups) =>
                  setConfig((prev) => ({
                    ...prev,
                    insider: { ...prev.insider, showLineups },
                  }))
                }
                label={copy.toggleLineups}
              />
              <TogglePill
                checked={config.insider.showPress}
                onChange={(showPress) =>
                  setConfig((prev) => ({
                    ...prev,
                    insider: { ...prev.insider, showPress },
                  }))
                }
                label={copy.togglePress}
              />
              <TogglePill
                checked={config.insider.showInjuries}
                onChange={(showInjuries) =>
                  setConfig((prev) => ({
                    ...prev,
                    insider: { ...prev.insider, showInjuries },
                  }))
                }
                label={copy.toggleInjuries}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-navy">
                {copy.exclusiveModeLabel}
              </label>
              <select
                value={config.insider.exclusiveMode}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    insider: {
                      ...prev.insider,
                      exclusiveMode: e.target.value as
                        | "auto_mix"
                        | "top_gw"
                        | "manual",
                    },
                  }))
                }
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
              >
                <option value="auto_mix">{copy.optExclAutoMix}</option>
                <option value="top_gw">{copy.optExclTopGw}</option>
                <option value="manual">{copy.optExclManual}</option>
              </select>
            </div>

            {config.insider.exclusiveMode === "manual" ? (
              <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-border p-2">
                {initialData.exclusiveStars.map((star) => {
                  const picked = config.insider.pinnedExclusiveSlugs.includes(
                    star.slug
                  );
                  return (
                    <button
                      key={star.slug}
                      type="button"
                      onClick={() => toggleExclusiveSlug(star.slug)}
                      className={cn(
                        "cursor-pointer truncate rounded-lg border px-2.5 py-1.5 text-start text-xs font-bold",
                        picked
                          ? "border-pitch-strong bg-pitch-soft text-pitch-strong"
                          : "border-border bg-card text-navy hover:bg-muted"
                      )}
                    >
                      {star.nameAr}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Toolkit & Ask Quick Prompts */}
          <div className="news-card-shell space-y-4 rounded-2xl p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-base font-extrabold text-navy">
                {copy.toolkitCardTitle}
              </h2>
              <div className="flex flex-wrap gap-2">
                <TogglePill
                  checked={config.toolkit.showStudio}
                  onChange={(showStudio) =>
                    setConfig((prev) => ({
                      ...prev,
                      toolkit: { ...prev.toolkit, showStudio },
                    }))
                  }
                  label={copy.toggleStudio}
                />
                <TogglePill
                  checked={config.toolkit.showAsk}
                  onChange={(showAsk) =>
                    setConfig((prev) => ({
                      ...prev,
                      toolkit: { ...prev.toolkit, showAsk },
                    }))
                  }
                  label={copy.toggleAsk}
                />
                <TogglePill
                  checked={config.toolkit.showTelegram}
                  onChange={(showTelegram) =>
                    setConfig((prev) => ({
                      ...prev,
                      toolkit: { ...prev.toolkit, showTelegram },
                    }))
                  }
                  label={copy.toggleTelegram}
                />
              </div>
            </div>

            <div className="space-y-2.5 border-t border-border pt-4">
              <p className="text-xs font-extrabold text-navy">
                {copy.askPromptsLabel}
              </p>
              {config.toolkit.askPrompts.map((prompt, idx) => (
                <div
                  key={prompt.id}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  <input
                    type="text"
                    value={prompt.labelAr}
                    onChange={(e) => updateAskPromptAr(idx, e.target.value)}
                    className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={prompt.labelEn}
                    onChange={(e) => updateAskPromptEn(idx, e.target.value)}
                    className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold text-navy"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
