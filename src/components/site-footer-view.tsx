"use client";

import Link from "next/link";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import { Container } from "@/components/container";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useActiveLocale } from "@/components/locale-provider";
import {
  FacebookSocialIcon,
  InstagramSocialIcon,
  TelegramSocialIcon,
  TikTokSocialIcon,
  WhatsAppSocialIcon,
  XSocialIcon,
  YouTubeSocialIcon,
} from "@/components/social-icons";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  resolveLocaleTelegramChannels,
  type SocialSettings,
} from "@/lib/social-settings";

export function SiteFooterView({
  initialLocale,
  variant,
  year,
  socialSettings,
}: {
  initialLocale: Locale;
  variant: "full" | "minimal";
  year: number;
  socialSettings: SocialSettings | null;
}) {
  const locale = useActiveLocale(initialLocale);
  const dictionary = getDictionary(locale);
  const copy = dictionary.footer;
  const nav = dictionary.nav;

  if (variant === "minimal") {
    return (
      <footer className="border-t border-border bg-card">
        <Container className="flex flex-col items-center gap-2 py-5 text-center text-xs text-muted-foreground md:flex-row md:flex-wrap md:justify-between">
          <p>{copy.disclaimer}</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              href={localePath(locale, "/about")}
              className="transition-colors hover:text-navy"
            >
              {copy.aboutLink}
            </Link>
            <Link
              href={localePath(locale, "/contact")}
              className="transition-colors hover:text-navy"
            >
              {copy.contactLink}
            </Link>
            <Link
              href={localePath(locale, "/privacy")}
              className="transition-colors hover:text-navy"
            >
              {copy.privacyLink}
            </Link>
            <Link
              href={localePath(locale, "/terms")}
              className="transition-colors hover:text-navy"
            >
              {copy.termsLink}
            </Link>
            <p>{copy.copyright.replace("{year}", String(year))}</p>
          </div>
        </Container>
      </footer>
    );
  }

  const tgChannels = socialSettings
    ? resolveLocaleTelegramChannels(socialSettings, locale)
    : { primary: null, secondary: null };
  const links = socialSettings?.socialLinks;

  const socialItems: Array<{
    key: string;
    label: string;
    href: string;
    icon: typeof TelegramSocialIcon;
  }> = [];

  if (links?.facebookUrl) {
    socialItems.push({
      key: "facebook",
      label: copy.socialFacebook,
      href: links.facebookUrl,
      icon: FacebookSocialIcon,
    });
  }
  if (tgChannels.primary) {
    socialItems.push({
      key: "telegram-primary",
      label: tgChannels.secondary
        ? tgChannels.primary.locale === "ar"
          ? copy.socialTelegramAr
          : copy.socialTelegramEn
        : copy.socialTelegram,
      href: tgChannels.primary.url,
      icon: TelegramSocialIcon,
    });
  }
  if (tgChannels.secondary) {
    socialItems.push({
      key: "telegram-secondary",
      label:
        tgChannels.secondary.locale === "ar"
          ? copy.socialTelegramAr
          : copy.socialTelegramEn,
      href: tgChannels.secondary.url,
      icon: TelegramSocialIcon,
    });
  }
  if (links?.xUrl) {
    socialItems.push({
      key: "x",
      label: copy.socialX,
      href: links.xUrl,
      icon: XSocialIcon,
    });
  }
  if (links?.instagramUrl) {
    socialItems.push({
      key: "instagram",
      label: copy.socialInstagram,
      href: links.instagramUrl,
      icon: InstagramSocialIcon,
    });
  }
  if (links?.youtubeUrl) {
    socialItems.push({
      key: "youtube",
      label: copy.socialYouTube,
      href: links.youtubeUrl,
      icon: YouTubeSocialIcon,
    });
  }
  if (links?.whatsappUrl) {
    socialItems.push({
      key: "whatsapp",
      label: copy.socialWhatsApp,
      href: links.whatsappUrl,
      icon: WhatsAppSocialIcon,
    });
  }
  if (links?.tiktokUrl) {
    socialItems.push({
      key: "tiktok",
      label: copy.socialTikTok,
      href: links.tiktokUrl,
      icon: TikTokSocialIcon,
    });
  }

  return (
    <footer className="mt-auto border-t border-white/10 bg-navy-deep pb-[var(--mobile-nav-height)] text-white lg:pb-0">
      <div aria-hidden="true" className="bg-header-strip h-0.5 w-full opacity-80" />
      <Container className="py-10 md:py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-6">
            <Link
              href={localePath(locale, "/")}
              aria-label={dictionary.common.siteName}
              className="inline-flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
            >
              <DoctorFplLogoMark className="size-9 shrink-0" />
              <DoctorFplWordmark tone="light" />
            </Link>
            <p className="mt-3.5 max-w-md text-sm leading-relaxed text-white/70">
              {copy.tagline}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <LanguageSwitcher
                locale={locale}
                label={dictionary.common.language}
              />
            </div>

            {socialItems.length > 0 ? (
              <div className="mt-5">
                <p className="text-micro font-extrabold tracking-wider text-white/55 uppercase">
                  {copy.followHeading}
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {socialItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.key}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={item.label}
                        title={item.label}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/14 bg-white/6 px-3 text-xs font-bold text-white/85 transition-colors hover:border-pitch/50 hover:bg-pitch/14 hover:text-pitch focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                      >
                        <Icon className="size-4 shrink-0" />
                        <span>{item.label}</span>
                      </a>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className="md:col-span-3">
            <h2 className="font-heading text-sm font-extrabold tracking-wider text-pitch uppercase">
              {copy.exploreHeading}
            </h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm text-white/80">
              <li>
                <Link
                  href={localePath(locale, "/")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.homeLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/ask")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.askDoctor}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/live")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.liveFull}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/planner")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.plannerLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/news")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.doctorContent}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/press-conferences")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.pressConferences}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/lineups")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.predictedLineups}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/fixtures")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.fixtures}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/players")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.players}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/fdr")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.fdrLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/expected-data")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.expectedData}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/price-changes")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.priceChangesFull}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/injuries")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.injuriesFull}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/studio")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.doctorStudio}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/dream-team")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.dreamTeam}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/exclusive-teams")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.exclusiveTeams}
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h2 className="font-heading text-sm font-extrabold tracking-wider text-sky-bright uppercase">
              {copy.accountHeading}
            </h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm text-white/80">
              <li>
                <Link
                  href={localePath(locale, "/profile")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.profile}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/signin")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.signIn}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/signup")}
                  className="transition-colors hover:text-sky-bright focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {nav.signUp}
                </Link>
              </li>
            </ul>

            <h2 className="font-heading mt-6 text-sm font-extrabold tracking-wider text-white/75 uppercase">
              {copy.legalHeading}
            </h2>
            <ul className="mt-3 flex flex-col gap-2.5 text-sm text-white/80">
              <li>
                <Link
                  href={localePath(locale, "/about")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.aboutLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/contact")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.contactLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/privacy")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.privacyLink}
                </Link>
              </li>
              <li>
                <Link
                  href={localePath(locale, "/terms")}
                  className="transition-colors hover:text-pitch focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
                >
                  {copy.termsLink}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 pb-8 text-center text-xs text-white/60 md:flex-row md:pb-0 md:text-start">
          <p>{copy.disclaimer}</p>
          <p className="shrink-0 font-medium text-white/75">
            {copy.copyright.replace("{year}", String(year))}
          </p>
        </div>
      </Container>
    </footer>
  );
}
