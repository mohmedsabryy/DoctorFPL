"use client";

import { useActiveLocale } from "@/components/locale-provider";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

type ProfileHeadingKey =
  | "pageTitle"
  | "notifications"
  | "profile"
  | "linkedAccounts"
  | "security";

export function ProfileHeading({
  initialLocale,
  section,
  as = "h2",
  className,
}: {
  initialLocale: Locale;
  section: ProfileHeadingKey;
  as?: "h1" | "h2";
  className?: string;
}) {
  const locale = useActiveLocale(initialLocale);
  const copy = getDictionary(locale).settings;

  const text =
    section === "pageTitle"
      ? copy.title
      : section === "notifications"
        ? copy.notifications.title
        : section === "profile"
          ? copy.profile.title
          : section === "linkedAccounts"
            ? copy.linkedAccounts.title
            : copy.security.title;

  if (as === "h1") {
    return <h1 className={className}>{text}</h1>;
  }

  return <h2 className={className}>{text}</h2>;
}
