"use client";

import { useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  Link2,
  MousePointerClick,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { CoverCropDialog } from "@/components/admin/cover-crop-dialog";
import { DoctorFplLogoMark } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { format, getDictionary } from "@/i18n/dictionaries";
import { toastError, toastSuccess } from "@/lib/toast";
import type { ShareCardDto } from "@/server/services/share-cards";

export function AdminShareCardsPanel({
  initialCards,
  publicBaseUrl,
}: {
  initialCards: ShareCardDto[];
  publicBaseUrl: string;
}) {
  const dict = getDictionary("ar");
  const copy = dict.admin.shareCards;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cards, setCards] = useState<ShareCardDto[]>(initialCards);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetUrl, setTargetUrl] = useState("/ar/live");
  const [slug, setSlug] = useState("");
  const [imageUrl, setImageUrl] = useState<string>("");

  const [rawCropSourceUrl, setRawCropSourceUrl] = useState<string | null>(null);
  const [cropDialogOpen, setCropDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const cleanBase = publicBaseUrl.replace(/\/+$/, "");

  const presets = [
    { label: copy.presetHome, href: "/ar" },
    { label: copy.presetLive, href: "/ar/live" },
    { label: copy.presetPlanner, href: "/ar/planner" },
    { label: copy.presetPrices, href: "/ar/price-changes" },
    { label: copy.presetExpected, href: "/ar/expected-data" },
    { label: copy.presetInjuries, href: "/ar/injuries" },
    { label: copy.presetNews, href: "/ar/news" },
  ];

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setTargetUrl("/ar/live");
    setSlug("");
    setImageUrl("");
  };

  const handleSelectImageFile = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setRawCropSourceUrl(objectUrl);
    setCropDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toastError("share-card-title", copy.errMissingTitle);
      return;
    }
    if (!imageUrl.trim()) {
      toastError("share-card-image", copy.errMissingImage);
      return;
    }
    if (!targetUrl.trim()) {
      toastError("share-card-target", copy.errInvalidTarget);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/share-cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          slug: slug.trim() || null,
          title: title.trim(),
          description: description.trim() || null,
          imageUrl: imageUrl.trim(),
          targetUrl: targetUrl.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: true; card: ShareCardDto }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !json || !json.ok) {
        const code = json && !json.ok ? json.error : null;
        const msg =
          code === "MISSING_TITLE"
            ? copy.errMissingTitle
            : code === "MISSING_IMAGE"
              ? copy.errMissingImage
              : code === "INVALID_TARGET"
                ? copy.errInvalidTarget
                : copy.errSaveFailed;
        toastError("share-card-save-err", msg);
        return;
      }

      const saved = json.card;
      setCards((prev) => {
        const without = prev.filter((c) => c.id !== saved.id);
        return [saved, ...without];
      });
      toastSuccess(
        "share-card-saved",
        editingId ? copy.updatedToast : copy.savedToast
      );
      resetForm();
    } catch {
      toastError("share-card-save-err", copy.errSaveFailed);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (card: ShareCardDto) => {
    setEditingId(card.id);
    setTitle(card.title);
    setDescription(card.description ?? "");
    setTargetUrl(card.targetUrl);
    setSlug(card.slug);
    setImageUrl(card.imageUrl);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(
        `/api/admin/share-cards?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toastError("share-card-del-err", copy.errSaveFailed);
        return;
      }
      setCards((prev) => prev.filter((c) => c.id !== id));
      if (editingId === id) resetForm();
      toastSuccess("share-card-deleted", copy.deletedToast);
    } catch {
      toastError("share-card-del-err", copy.errSaveFailed);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyShareUrl = async (card: ShareCardDto) => {
    const fullUrl = `${cleanBase}/go/${card.slug}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(card.id);
      toastSuccess("share-card-copied", copy.copiedToast);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === card.id ? null : cur));
      }, 2200);
    } catch {
      toastError("share-card-copy-err", copy.errSaveFailed);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-extrabold text-navy sm:text-3xl">
          {copy.title}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          {copy.subtitle}
        </p>
      </div>

      {/* Builder + Live X Preview Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Card */}
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <h2 className="font-heading text-base font-extrabold text-navy">
              {editingId ? copy.editHeading : copy.createHeading}
            </h2>
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetForm}
                className="h-8 gap-1 rounded-lg text-xs text-muted-foreground"
              >
                <X className="size-3.5" />
                <span>{copy.cancelEdit}</span>
              </Button>
            ) : null}
          </div>

          {/* Image Picker */}
          <div className="space-y-2">
            <Label className="text-xs font-extrabold text-navy">
              {copy.imageLabel}
            </Label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleSelectImageFile(file);
                e.currentTarget.value = "";
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="default"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 gap-2 rounded-xl border-navy/20 font-bold text-navy"
              >
                <ImagePlus className="size-4 text-pitch-strong" />
                <span>{imageUrl ? copy.changeImage : copy.uploadImage}</span>
              </Button>
              <span className="text-xs text-muted-foreground">
                {copy.imageHint}
              </span>
            </div>
          </div>

          {/* Card Headline */}
          <div className="space-y-1.5">
            <Label htmlFor="share-title" className="text-xs font-extrabold text-navy">
              {copy.titleLabel}
            </Label>
            <Input
              id="share-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={copy.titlePlaceholder}
              maxLength={140}
              className="h-11 rounded-xl"
            />
          </div>

          {/* Destination URL + Quick Presets */}
          <div className="space-y-2">
            <Label htmlFor="share-target" className="text-xs font-extrabold text-navy">
              {copy.targetLabel}
            </Label>
            <Input
              id="share-target"
              dir="ltr"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder={copy.targetPlaceholder}
              className="h-11 rounded-xl text-start font-mono text-xs"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-micro font-bold text-muted-foreground">
                {copy.presetsLabel}
              </span>
              {presets.map((p) => (
                <button
                  key={p.href}
                  type="button"
                  onClick={() => setTargetUrl(p.href)}
                  className="rounded-lg border border-border bg-slate-50 px-2.5 py-1 text-micro font-bold text-navy transition-colors hover:border-navy/30 hover:bg-white"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Description + Optional Slug */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="share-desc" className="text-xs font-bold text-navy">
                {copy.descriptionLabel}
              </Label>
              <Input
                id="share-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={copy.descriptionPlaceholder}
                maxLength={240}
                className="h-10 rounded-xl text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-slug" className="text-xs font-bold text-navy">
                {copy.slugLabel}
              </Label>
              <div
                dir="ltr"
                className="flex h-10 items-center overflow-hidden rounded-xl border border-input bg-slate-50"
              >
                <span className="border-e border-border px-2.5 font-mono text-micro text-muted-foreground">
                  {/* i18n-exempt: fixed URL route prefix. */}
                  /go/
                </span>
                <input
                  id="share-slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder={copy.slugPlaceholder}
                  maxLength={48}
                  className="h-full w-full bg-white px-2.5 font-mono text-xs text-navy outline-none"
                />
              </div>
            </div>
          </div>

          <Button
            type="submit"
            variant="pitch"
            size="lg"
            disabled={saving}
            className="h-11 w-full rounded-xl font-extrabold"
          >
            {saving ? <Spinner className="size-4" /> : <Link2 className="size-4" />}
            <span>{editingId ? copy.updateBtn : copy.saveBtn}</span>
          </Button>
        </form>

        {/* Authentic Live X (Twitter) Preview */}
        <div className="space-y-3 rounded-2xl border border-border bg-white p-5 shadow-xs lg:col-span-5">
          <h2 className="font-heading text-sm font-extrabold text-navy">
            {copy.previewHeading}
          </h2>

          <div className="rounded-2xl bg-navy-deep p-4 text-white">
            {/* Mock X Post Header */}
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-navy">
                <DoctorFplLogoMark tone="light" className="size-6" />
              </div>
              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold text-white">
                    {dict.common.siteName}
                  </span>
                  <span
                    dir="ltr"
                    className="text-xs text-white/55"
                  >
                    {/* i18n-exempt: brand X/Twitter handle. */}
                    @DoctorFPL
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-white/90">
                  {copy.previewPostSample}
                </p>

                {/* X Summary Large Image Card (1.91:1) */}
                <div className="overflow-hidden rounded-2xl border border-white/15 bg-navy">
                  <div className="relative aspect-[1200/630] w-full overflow-hidden bg-navy">
                    {imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={imageUrl}
                        alt={title || copy.previewTitlePlaceholder}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-white/45">
                        <ImagePlus className="size-7" />
                        <span className="text-xs font-semibold">
                          {copy.previewImagePlaceholder}
                        </span>
                      </div>
                    )}

                    {/* X-style bottom dark pill title overlay */}
                    <div className="absolute inset-x-3 bottom-3">
                      <span className="inline-block max-w-full truncate rounded-md bg-navy-deep/85 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-xs">
                        {title.trim() || copy.previewTitlePlaceholder}
                      </span>
                    </div>
                  </div>
                </div>

                {/* X "from domain" caption directly under card */}
                <p
                  dir="ltr"
                  className="text-start text-micro font-medium text-white/55"
                >
                  {copy.previewFromDomain}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Created Cards List */}
      <div className="space-y-3 rounded-2xl border border-border bg-white p-5 shadow-xs">
        <h2 className="font-heading text-base font-extrabold text-navy">
          {copy.listHeading} ({cards.length})
        </h2>

        {cards.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-slate-50 px-4 py-8 text-center text-sm text-muted-foreground">
            {copy.listEmpty}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {cards.map((card) => {
              const shortUrl = `${cleanBase}/go/${card.slug}`;
              const isCopied = copiedId === card.id;
              return (
                <div
                  key={card.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-border bg-slate-50/60"
                >
                  <div className="relative aspect-[1200/630] w-full overflow-hidden bg-navy">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.imageUrl}
                      alt={card.title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-x-2.5 bottom-2.5">
                      <span className="inline-block max-w-full truncate rounded-md bg-navy-deep/85 px-2.5 py-1 text-xs font-bold text-white">
                        {card.title}
                      </span>
                    </div>
                    <span className="absolute end-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-navy-deep/85 px-2.5 py-1 text-micro font-extrabold text-pitch tabular-nums">
                      <MousePointerClick className="size-3" />
                      <span>{format(copy.clicksLabel, { count: card.clicks })}</span>
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                    <div className="space-y-1">
                      <p
                        dir="ltr"
                        className="truncate text-start font-mono text-xs font-bold text-navy"
                      >
                        {shortUrl}
                      </p>
                      <p
                        dir="ltr"
                        className="truncate text-start font-mono text-micro text-muted-foreground"
                      >
                        {card.targetUrl}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="pitch"
                        size="sm"
                        onClick={() => handleCopyShareUrl(card)}
                        className="h-9 flex-1 gap-1.5 rounded-xl text-xs font-extrabold"
                      >
                        {isCopied ? (
                          <Check className="size-3.5" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        <span>{copy.copyLink}</span>
                      </Button>

                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-xl px-2.5"
                        title={copy.openTarget}
                      >
                        <a
                          href={card.targetUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleEdit(card)}
                        className="h-9 rounded-xl px-2.5"
                        title={copy.editAction}
                      >
                        <Pencil className="size-3.5" />
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={deletingId === card.id}
                        onClick={() => handleDelete(card.id)}
                        className="h-9 rounded-xl px-2.5 text-danger hover:bg-danger/10"
                        title={copy.deleteAction}
                      >
                        {deletingId === card.id ? (
                          <Spinner className="size-3.5" />
                        ) : (
                          <Trash2 className="size-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 1200x630 JPEG Social Card Cropper */}
      <CoverCropDialog
        open={cropDialogOpen}
        onOpenChange={(open) => {
          setCropDialogOpen(open);
          if (!open && rawCropSourceUrl) {
            URL.revokeObjectURL(rawCropSourceUrl);
            setRawCropSourceUrl(null);
          }
        }}
        sourceUrl={rawCropSourceUrl}
        preset="social"
        onCropped={(uploadedUrl) => {
          setImageUrl(uploadedUrl);
        }}
      />
    </div>
  );
}
