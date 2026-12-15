import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DreamTeamHub } from "@/components/dream-team/dream-team-hub";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import type { DreamTeamMode } from "@/lib/dream-team-types";
import { loadDreamTeamBoard } from "@/server/services/dream-team";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string; mode?: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.dreamTeam.metaTitle,
    description: dictionary.dreamTeam.metaDescription,
    alternates: alternatesFor("/dream-team", locale),
    openGraph: {
      title: dictionary.dreamTeam.metaTitle,
      description: dictionary.dreamTeam.metaDescription,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: dictionary.dreamTeam.metaTitle,
      description: dictionary.dreamTeam.metaDescription,
    },
  };
}

async function DreamTeamStreamedContent({
  locale,
  mode,
  gameweekId,
}: {
  locale: Locale;
  mode: DreamTeamMode;
  gameweekId: number | null;
}) {
  const initialBoard = await loadDreamTeamBoard({ mode, gameweekId });
  return <DreamTeamHub initialLocale={locale} initialBoard={initialBoard} />;
}

export default async function DreamTeamPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const resolvedSearch = await searchParams;
  const mode: DreamTeamMode =
    resolvedSearch.mode === "overall" ? "overall" : "gw";
  let gameweekId: number | null = null;
  if (mode === "gw" && resolvedSearch.gw) {
    const parsed = Number.parseInt(resolvedSearch.gw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 38) {
      gameweekId = parsed;
    }
  }

  return (
    <Suspense fallback={<DoctorFplPageLoader scene="dreamTeam" />}>
      <DreamTeamStreamedContent
        locale={raw}
        mode={mode}
        gameweekId={gameweekId}
      />
    </Suspense>
  );
}
