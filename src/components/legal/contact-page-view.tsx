"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Mail,
  MessageSquare,
  Send,
  CheckCircle2,
} from "lucide-react";
import { Container } from "@/components/container";
import { useActiveLocale } from "@/components/locale-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";

type ContactTopic =
  | "support"
  | "bug"
  | "feature"
  | "partnership"
  | "privacy";

export function ContactPageView({
  locale: initialLocale,
}: {
  locale: Locale;
}) {
  const locale = useActiveLocale(initialLocale);
  const dict = getDictionary(locale);
  const copy = dict.legal.contact;
  const email = dict.legal.contactEmail;

  const [copied, setCopied] = useState(false);
  const [name, setName] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [topic, setTopic] = useState<ContactTopic>("support");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const trimmedName = name.trim();
    const trimmedEmail = senderEmail.trim();
    const trimmedMsg = message.trim();

    if (
      trimmedName.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) ||
      trimmedMsg.length < 10
    ) {
      setError(copy.errorValidation);
      return;
    }

    setError(null);
    setPending(true);

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          topic,
          message: trimmedMsg,
          locale,
          website,
        }),
      });

      if (res.status === 429) {
        setError(copy.errorRateLimit);
        return;
      }

      if (!res.ok) {
        setError(
          res.status === 400
            ? copy.errorValidation
            : format(copy.errorGeneric, { email })
        );
        return;
      }

      setSent(true);
      setName("");
      setSenderEmail("");
      setTopic("support");
      setMessage("");
    } catch {
      setError(format(copy.errorGeneric, { email }));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="bg-canvas min-h-dvh pb-16">
      <section className="relative overflow-hidden border-b border-white/10 bg-navy-deep py-10 text-white md:py-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-15"
        >
          <svg
            viewBox="0 0 1200 320"
            preserveAspectRatio="xMidYMid slice"
            className="h-full w-full"
          >
            <line
              x1="600"
              y1="0"
              x2="600"
              y2="320"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <circle
              cx="600"
              cy="160"
              r="96"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <Container className="relative max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-pitch/30 bg-pitch/12 px-3 py-1 text-xs font-extrabold tracking-wider text-pitch uppercase">
            <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{copy.badge}</span>
          </div>

          <h1 className="font-heading mt-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            {copy.title}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 md:text-base">
            {copy.subtitle}
          </p>
        </Container>
      </section>

      <Container className="mt-8 max-w-4xl">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <div className="space-y-4 md:col-span-5">
            <article className="rounded-2xl border border-pitch/30 bg-card p-5 shadow-xs">
              <div className="flex items-center gap-2.5">
                <Mail
                  className="size-5 shrink-0 text-pitch-strong"
                  aria-hidden="true"
                />
                <h2 className="font-heading text-base font-extrabold text-navy">
                  {copy.directTitle}
                </h2>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {copy.directHint}
              </p>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas/80 px-3.5 py-2.5">
                <a
                  href={`mailto:${email}`}
                  dir="ltr"
                  className="text-sm font-bold text-navy transition-colors hover:text-action"
                >
                  {email}
                </a>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-navy transition-colors hover:border-pitch/50 hover:bg-pitch-soft focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                >
                  {copied ? (
                    <Check
                      className="size-3.5 text-pitch-strong"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? copy.copiedEmail : copy.copyEmail}</span>
                </button>
              </div>

              <p className="mt-3 text-xs font-medium text-muted-foreground">
                {copy.responseNote}
              </p>
            </article>

            <article className="rounded-2xl border border-border bg-card p-5 shadow-xs">
              <h2 className="font-heading text-base font-extrabold text-navy">
                {copy.socialTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {copy.socialBody}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-bold">
                <Link
                  href={localePath(locale, "/privacy")}
                  className="text-action transition-colors hover:underline"
                >
                  {dict.legal.switchToPrivacy}
                </Link>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <Link
                  href={localePath(locale, "/terms")}
                  className="text-action transition-colors hover:underline"
                >
                  {dict.legal.switchToTerms}
                </Link>
              </div>
            </article>
          </div>

          <div className="md:col-span-7">
            <div className="rounded-2xl border border-border bg-card p-5 shadow-xs md:p-6">
              <h2 className="font-heading text-lg font-extrabold text-navy">
                {copy.formTitle}
              </h2>

              {sent ? (
                <div
                  role="status"
                  className="mt-4 rounded-xl border border-pitch-strong/30 bg-pitch-soft/60 p-5"
                >
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2
                      className="size-5 shrink-0 text-pitch-strong"
                      aria-hidden="true"
                    />
                    <h3 className="font-heading text-base font-extrabold text-navy">
                      {copy.successTitle}
                    </h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-navy/85">
                    {copy.successBody}
                  </p>
                  <div className="mt-4">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setSent(false)}
                    >
                      {copy.sendAnother}
                    </Button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="mt-4 flex flex-col gap-4"
                >
                  <div className="sr-only" aria-hidden="true">
                    <input
                      type="text"
                      name="website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label
                        htmlFor="contact-name"
                        className="text-xs font-semibold text-slate-700"
                      >
                        {copy.nameLabel}
                      </Label>
                      <Input
                        id="contact-name"
                        name="name"
                        type="text"
                        required
                        maxLength={100}
                        placeholder={copy.namePlaceholder}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label
                        htmlFor="contact-email"
                        className="text-xs font-semibold text-slate-700"
                      >
                        {copy.emailLabel}
                      </Label>
                      <Input
                        id="contact-email"
                        name="email"
                        type="email"
                        required
                        maxLength={160}
                        placeholder={copy.emailPlaceholder}
                        value={senderEmail}
                        onChange={(e) => setSenderEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="contact-topic"
                      className="text-xs font-semibold text-slate-700"
                    >
                      {copy.topicLabel}
                    </Label>
                    <select
                      id="contact-topic"
                      name="topic"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value as ContactTopic)}
                      className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-navy transition-colors focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/25 focus-visible:outline-none"
                    >
                      <option value="support">{copy.topicSupport}</option>
                      <option value="bug">{copy.topicBug}</option>
                      <option value="feature">{copy.topicFeature}</option>
                      <option value="partnership">
                        {copy.topicPartnership}
                      </option>
                      <option value="privacy">{copy.topicPrivacy}</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="contact-message"
                      className="text-xs font-semibold text-slate-700"
                    >
                      {copy.messageLabel}
                    </Label>
                    <textarea
                      id="contact-message"
                      name="message"
                      required
                      rows={5}
                      maxLength={3000}
                      placeholder={copy.messagePlaceholder}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      className="w-full resize-y rounded-lg border border-input bg-card p-3 text-sm leading-relaxed text-navy placeholder:text-muted-foreground focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/25 focus-visible:outline-none"
                    />
                  </div>

                  {error ? (
                    <p
                      role="alert"
                      className="rounded-xl border border-danger/35 bg-danger/8 px-3.5 py-2.5 text-xs font-medium text-danger sm:text-sm"
                    >
                      {error}
                    </p>
                  ) : null}

                  <Button
                    type="submit"
                    loading={pending}
                    className="btn-tactile-pitch min-h-11 w-full rounded-xl text-sm font-extrabold sm:w-auto sm:self-start"
                  >
                    <Send className="size-4" aria-hidden="true" />
                    <span>{pending ? copy.sendingCta : copy.submitCta}</span>
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}
