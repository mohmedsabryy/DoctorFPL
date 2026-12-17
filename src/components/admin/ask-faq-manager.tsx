"use client";

import { useState, type FormEvent } from "react";
import {
  BookOpen,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDictionary } from "@/i18n/dictionaries";
import type { AskCustomFaqDto, AskFaqCategoryEnum } from "@/lib/ask-types";
import { cn } from "@/lib/utils";

type FormState = {
  id: string | null;
  category: AskFaqCategoryEnum;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  ctaHref: string;
  sortOrder: string;
  active: boolean;
};

const EMPTY_FORM: FormState = {
  id: null,
  category: "SITE_GUIDE",
  questionAr: "",
  questionEn: "",
  answerAr: "",
  answerEn: "",
  ctaLabelAr: "",
  ctaLabelEn: "",
  ctaHref: "",
  sortOrder: "0",
  active: true,
};

export function AskFaqManager({
  initialFaqs,
}: {
  initialFaqs: AskCustomFaqDto[];
}) {
  const copy = getDictionary("ar").admin.askMonitor;

  const [faqs, setFaqs] = useState<AskCustomFaqDto[]>(initialFaqs);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const categoryOptions: Array<{ value: AskFaqCategoryEnum; label: string }> = [
    { value: "SITE_GUIDE", label: copy.faqCatSiteGuide },
    { value: "MY_TEAM", label: copy.faqCatMyTeam },
    { value: "MARKET", label: copy.faqCatMarket },
    { value: "FIXTURES_CLUBS", label: copy.faqCatFixtures },
    { value: "INTEL", label: copy.faqCatIntel },
    { value: "EXCLUSIVE", label: copy.faqCatExclusive },
  ];

  const categoryLabel = (cat: AskFaqCategoryEnum) =>
    categoryOptions.find((o) => o.value === cat)?.label ?? copy.faqCatSiteGuide;

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFeedback(null);
    setFormOpen(true);
  };

  const openEdit = (item: AskCustomFaqDto) => {
    setForm({
      id: item.id,
      category: item.category,
      questionAr: item.questionAr,
      questionEn: item.questionEn,
      answerAr: item.answerAr,
      answerEn: item.answerEn,
      ctaLabelAr: item.ctaLabelAr ?? "",
      ctaLabelEn: item.ctaLabelEn ?? "",
      ctaHref: item.ctaHref ?? "",
      sortOrder: String(item.sortOrder),
      active: item.active,
    });
    setFeedback(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (
      !form.questionAr.trim() ||
      !form.questionEn.trim() ||
      !form.answerAr.trim() ||
      !form.answerEn.trim()
    ) {
      setFeedback({ tone: "error", text: copy.faqRequiredError });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/ask/faqs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: form.id ? "update" : "create",
          id: form.id,
          category: form.category,
          questionAr: form.questionAr,
          questionEn: form.questionEn,
          answerAr: form.answerAr,
          answerEn: form.answerEn,
          ctaLabelAr: form.ctaLabelAr,
          ctaLabelEn: form.ctaLabelEn,
          ctaHref: form.ctaHref,
          sortOrder: Number(form.sortOrder) || 0,
          active: form.active,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        faqs?: AskCustomFaqDto[];
      } | null;

      if (!res.ok || !data?.ok || !data.faqs) {
        setFeedback({ tone: "error", text: copy.faqErrorGeneric });
        return;
      }

      setFaqs(data.faqs);
      setFormOpen(false);
      setForm(EMPTY_FORM);
      setFeedback({ tone: "ok", text: copy.faqSavedSuccess });
    } catch {
      setFeedback({ tone: "error", text: copy.faqErrorGeneric });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: AskCustomFaqDto) => {
    setBusyId(item.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/ask/faqs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "toggle",
          id: item.id,
          active: !item.active,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        faqs?: AskCustomFaqDto[];
      } | null;
      if (res.ok && data?.ok && data.faqs) {
        setFaqs(data.faqs);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: AskCustomFaqDto) => {
    if (typeof window !== "undefined" && !window.confirm(copy.faqDeleteConfirm)) {
      return;
    }
    setBusyId(item.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/ask/faqs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "delete", id: item.id }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        faqs?: AskCustomFaqDto[];
      } | null;
      if (res.ok && data?.ok && data.faqs) {
        setFaqs(data.faqs);
        setFeedback({ tone: "ok", text: copy.faqDeletedSuccess });
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-border/80 bg-white p-4 shadow-2xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch">
            <BookOpen aria-hidden="true" className="size-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-navy sm:text-base">
              {copy.faqSectionTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {copy.faqSectionSubtitle}
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={openCreate}
          className="btn-tactile-pitch h-9 rounded-xl px-3.5 text-xs font-extrabold"
        >
          <Plus aria-hidden="true" className="size-4" />
          <span>{copy.faqAddAction}</span>
        </Button>
      </div>

      {feedback ? (
        <div
          className={cn(
            "rounded-xl px-3.5 py-2.5 text-xs font-bold",
            feedback.tone === "ok"
              ? "bg-pitch-soft text-pitch-strong"
              : "bg-destructive/10 text-destructive"
          )}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Create / Edit Form */}
      {formOpen ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-3.5 rounded-2xl border border-navy/20 bg-canvas/70 p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold text-navy sm:text-sm">
              {form.id ? copy.faqEditTitle : copy.faqNewTitle}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg p-1 text-muted-foreground hover:bg-white hover:text-navy"
              aria-label={copy.faqCancelAction}
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqCategoryLabel}</span>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    category: e.target.value as AskFaqCategoryEnum,
                  }))
                }
                className="flex h-10 w-full rounded-lg border border-input bg-white px-3 text-xs font-semibold text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {categoryOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqSortOrderLabel}</span>
              <Input
                type="number"
                value={form.sortOrder}
                onChange={(e) =>
                  setForm((f) => ({ ...f, sortOrder: e.target.value }))
                }
                className="h-10 bg-white text-xs"
              />
            </label>

            <label className="flex items-center gap-2 self-end pb-2 text-xs font-bold text-navy">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm((f) => ({ ...f, active: e.target.checked }))
                }
                className="size-4 accent-navy"
              />
              <span>{copy.faqActiveLabel}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqQuestionArLabel}</span>
              <Input
                value={form.questionAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, questionAr: e.target.value }))
                }
                className="h-10 bg-white text-xs"
                required
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqQuestionEnLabel}</span>
              <Input
                dir="ltr"
                value={form.questionEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, questionEn: e.target.value }))
                }
                className="h-10 bg-white text-xs"
                required
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqAnswerArLabel}</span>
              <textarea
                rows={4}
                value={form.answerAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, answerAr: e.target.value }))
                }
                className="w-full rounded-lg border border-input bg-white p-3 text-xs leading-relaxed text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                required
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqAnswerEnLabel}</span>
              <textarea
                dir="ltr"
                rows={4}
                value={form.answerEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, answerEn: e.target.value }))
                }
                className="w-full rounded-lg border border-input bg-white p-3 text-xs leading-relaxed text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                required
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqCtaLabelAr}</span>
              <Input
                value={form.ctaLabelAr}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ctaLabelAr: e.target.value }))
                }
                className="h-10 bg-white text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqCtaLabelEn}</span>
              <Input
                dir="ltr"
                value={form.ctaLabelEn}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ctaLabelEn: e.target.value }))
                }
                className="h-10 bg-white text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-bold text-navy">
              <span>{copy.faqCtaHref}</span>
              <Input
                dir="ltr"
                value={form.ctaHref}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ctaHref: e.target.value }))
                }
                className="h-10 bg-white text-xs"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFormOpen(false)}
              className="h-9 rounded-xl px-3.5 text-xs font-bold"
            >
              {copy.faqCancelAction}
            </Button>
            <Button
              type="submit"
              disabled={saving}
              size="sm"
              className="btn-tactile-navy h-9 rounded-xl px-4 text-xs font-extrabold"
            >
              {saving ? copy.faqSavingAction : copy.faqSaveAction}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Saved Custom Q&As List */}
      {faqs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-canvas/50 px-4 py-6 text-center text-xs font-semibold text-muted-foreground">
          {copy.faqEmpty}
        </div>
      ) : (
        <div className="divide-y divide-border/70 rounded-xl border border-border/80">
          {faqs.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-3 p-3.5"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-navy/10 px-2.5 py-0.5 text-micro font-extrabold text-navy">
                    {categoryLabel(item.category)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-micro font-extrabold",
                      item.active
                        ? "bg-pitch-soft text-pitch-strong"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {item.active ? copy.faqStatusActive : copy.faqStatusHidden}
                  </span>
                  {item.ctaHref ? (
                    <span
                      dir="ltr"
                      className="rounded-md bg-canvas px-2 py-0.5 font-mono text-micro text-muted-foreground"
                    >
                      {item.ctaHref}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm font-extrabold text-navy">
                  {item.questionAr}
                </p>
                <p dir="ltr" className="text-xs font-semibold text-muted-foreground">
                  {item.questionEn}
                </p>
                <p className="line-clamp-2 text-xs text-navy/80">
                  {item.answerAr}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => void handleToggleActive(item)}
                  className="h-8 rounded-lg px-2.5 text-xs"
                  aria-label={
                    item.active ? copy.faqStatusHidden : copy.faqStatusActive
                  }
                >
                  {item.active ? (
                    <EyeOff aria-hidden="true" className="size-3.5" />
                  ) : (
                    <Eye aria-hidden="true" className="size-3.5" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => openEdit(item)}
                  className="h-8 rounded-lg px-2.5 text-xs font-bold"
                >
                  <Pencil aria-hidden="true" className="size-3.5" />
                  <span>{copy.faqEditAction}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyId === item.id}
                  onClick={() => void handleDelete(item)}
                  className="h-8 rounded-lg px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  aria-label={copy.faqDeleteAction}
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
