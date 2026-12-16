import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PressConferenceEditorForm } from "@/components/admin/press-conference-editor-form";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminPressConferenceEditorData } from "@/server/services/press-conferences";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: `${dict.admin.press.title} — ${dict.admin.metaTitle}`,
  };
}

export default async function AdminPressConferenceEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string; team?: string }>;
}) {
  const [{ locale: raw }, sp] = await Promise.all([params, searchParams]);
  if (!isLocale(raw)) notFound();

  const parsedGw = sp.gw ? Number.parseInt(sp.gw, 10) : null;
  const parsedTeam = sp.team ? Number.parseInt(sp.team, 10) : null;
  const requestedGw =
    parsedGw && Number.isInteger(parsedGw) && parsedGw >= 1 ? parsedGw : null;
  const requestedTeam =
    parsedTeam && Number.isInteger(parsedTeam) && parsedTeam >= 1
      ? parsedTeam
      : null;

  const [actor, data, socialSettings] = await Promise.all([
    getStaffActor(),
    getAdminPressConferenceEditorData(requestedGw, requestedTeam),
    querySocialSettings(),
  ]);

  return (
    <Container>
      <PressConferenceEditorForm
        key={`gw-${data.gameweekId}-team-${data.teamId}`}
        canPublish={canPublishContent(actor?.role)}
        gameweekId={data.gameweekId}
        teamId={data.teamId}
        fixturesByTeam={data.fixturesByTeam}
        initialEntry={data.existing}
        bootstrap={data.bootstrap}
        defaultSendTelegram={socialSettings.autoSendArticlesToTelegram}
      />
    </Container>
  );
}
